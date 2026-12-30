// Pictures of slides, drawn by the page: SlidePictures.draw(image, src), used by core.js (pictures.load) where the
// tool runs without a server (app/server/ in the browser, which says by: "page"). With a server, a headless
// browser draws them (app/backend/thumbnails.py) and this file is never fetched.
//
// A picture that is missing (the backend answers 410) is drawn as the server's drawer drew it: the slide is shown
// alone and inert at the address the drawer opened (the viewer's ?thumb=N, which runs none of the slide's code), in
// a frame nobody sees, of the pictures' size; once it says it is ready (html.deck-ready) the frame's page is copied
// into an SVG picture (a <foreignObject> holding the page's elements and style sheets), which a canvas turns into
// a PNG. The backend keeps it where the server's drawer kept its own (POST /api/pictures/draw), and the <img> that
// asked is then given its address again. There is no way to photograph a page from inside a browser; this is the
// nearest thing, and it is the browser's own drawing of the same elements with the same styles and fonts.
//
// An SVG drawn as a picture may load nothing: every file the copy needs is put into it as a data: address. The
// fonts are large, so only the faces the slide uses go in (those its page loaded), read once per page visit; the
// style sheets are worked through once per sheet. What cannot be put in (a picture from another site, which the
// drawer never fetched either; a video, an embedded page) is a neutral box of its size, and the rest is drawn.
//
// One picture at a time, when the page has nothing else to do (requestIdleCallback) and nobody has typed for a
// moment; a picture in view goes before the others; at most MOST per page visit (the rest on the next one). A
// picture that cannot be drawn is told to the backend, which does not hand it out again (pictures.js, RENDER.failed).
window.SlidePictures = (function () {
  "use strict";
  const MOST = 300;     // drawings per page visit
  const QUIET = 1500;   // ms without a key pressed before one is begun
  const READY = 15000;  // ms a slide is given to show itself (the server's drawer gave as long)
  const NEUTRAL = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8" preserveAspectRatio="none"><rect width="8" height="8" fill="#808080" fill-opacity="0.25"/></svg>');
  // What the server's drawer never drew: a box's scroll bars (a headless browser has none).
  const NO_BARS = "* { scrollbar-width: none !important; }\n*::-webkit-scrollbar { display: none !important; }\n";
  const stats = { drawn: 0, failed: 0, ms: 0 };  // (for the checks and the curious)
  const jobs = new Map();  // "talk=…&n=…" or "slide=…" → { what, images, done, tell }
  let waiting = [], running = false, typed = -QUIET, able = null;
  window.addEventListener("keydown", () => { typed = performance.now(); }, { capture: true, passive: true });

  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const inView = (image) => {
    if (!image.isConnected) return false;
    const box = image.getBoundingClientRect();
    return box.width > 0 && box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth;
  };
  // When the page has nothing to do, is looked at, and nobody is typing.
  const rest = () => new Promise((done) => {
    const go = () => {
      if (document.hidden) { document.addEventListener("visibilitychange", go, { once: true }); return; }
      const left = QUIET - (performance.now() - typed);
      if (left > 0) { setTimeout(go, left); return; }
      if (window.requestIdleCallback) window.requestIdleCallback(() => done(), { timeout: 1000 }); else setTimeout(done, 50);
    };
    go();
  });

  // ---------------------------------------------------------------- files as data: addresses
  const asData = (blob) => new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.onerror = () => done(null);
    reader.readAsDataURL(blob);
  });
  // Only this site's files: the server's drawer let a slide fetch nothing else either.
  const fetched = (url) => (new URL(url, location.href).origin !== location.origin ? Promise.resolve(null)
    : fetch(url).then((answer) => (answer.ok ? answer.blob().then(asData) : null), () => null));
  const kept = new Map();  // a font's or a style sheet's file → its data: address, for this page visit
  const keptData = (url) => { if (!kept.has(url)) kept.set(url, fetched(url)); return kept.get(url); };

  // ---------------------------------------------------------------- style sheets
  const URLS = /url\((?:"([^"]*)"|'([^']*)'|([^)"']*))\)/g;
  const plain = (said) => String(said || "").toLowerCase().replace(/["'\s]/g, "");
  const said = (block, name, none) => { const m = new RegExp("(?:^|[{;\\s])" + name + ":\\s*([^;}]+)").exec(block); return m ? m[1].trim() : none; };
  // What names a font face, the same from its rule and from the page's list of faces (document.fonts).
  const faceName = (family, weight, style, range) => [plain(family), plain(weight).replace(/^normal$/, "400").replace(/^bold$/, "700"), plain(style), plain(range)].join("|");

  const sheets = new Map();  // a sheet's text and address → Promise of { css, faces: [{ name, block, url }] }
  // A sheet's rules as text the copy can use: its font faces taken out (only those in use are put back, embedded),
  // the files it names as data: addresses, and :root, which is the SVG in the copy, as the copied <html>.
  function sheetText(sheet) {
    let text = "";
    try { for (const rule of sheet.cssRules) text += rule.cssText + "\n"; } catch (error) { return Promise.resolve({ css: "", faces: [] }); }
    const base = sheet.href || sheet.ownerNode && sheet.ownerNode.baseURI || location.href, key = base + "\n" + text;
    if (!sheets.has(key) && sheets.size >= 40) sheets.clear();  // (a theme edited over and over: its old texts go)
    if (!sheets.has(key)) sheets.set(key, (async () => {
      const faces = [], files = new Map();
      const whole = (url) => { try { return new URL(url, base).href; } catch (error) { return url; } };
      let css = text.replace(/@font-face\s*\{[^}]*\}/g, (block) => {
        const urls = [...(said(block, "src", "")).matchAll(URLS)].map((m) => m[1] || m[2] || m[3] || "");
        const url = urls.find((u) => /\.woff2(\?|$)/i.test(u)) || urls[0];
        if (url) faces.push({ name: faceName(said(block, "font-family", ""), said(block, "font-weight", "400"), said(block, "font-style", "normal"), said(block, "unicode-range", "U+0-10FFFF")), block, url: /^data:/i.test(url) ? url : whole(url) });
        return "";
      });
      css.replace(URLS, (all, a, b, c) => { const url = a || b || c || ""; if (url && !/^(data:|#|about:)/i.test(url)) files.set(url, null); return all; });
      for (const url of files.keys()) files.set(url, await keptData(whole(url)));
      css = css.replace(URLS, (all, a, b, c) => { const data = files.get(a || b || c || ""); return data ? `url("${data}")` : all; }).replace(/:root\b/g, "[data-picture-root]");
      const media = sheet.media && sheet.media.mediaText;
      return { css: media && media !== "all" ? `@media ${media} {\n${css}}\n` : css, faces };
    })());
    return sheets.get(key);
  }

  // The page's style sheets as one text, with the font faces the page has loaded (so: uses) embedded.
  async function styleOf(doc) {
    const used = new Set([...doc.fonts].filter((face) => face.status === "loaded").map((face) => faceName(face.family, face.weight, face.style, face.unicodeRange)));
    let css = "", fonts = "";
    for (const sheet of doc.styleSheets) {
      if (sheet.disabled) continue;
      const made = await sheetText(sheet);
      css += made.css;
      for (const face of made.faces) {
        if (!used.has(face.name)) continue;
        const data = /^data:/i.test(face.url) ? face.url : await keptData(face.url);
        if (data) fonts += face.block.replace(/([{;\s])src:\s*[^;}]+/, (all, before) => `${before}src: url("${data}")`) + "\n";
      }
    }
    return fonts + css + NO_BARS;
  }

  // ---------------------------------------------------------------- the copy
  const GONE = /^(script|link|style|meta|title|base|noscript|template)$/;
  const BOXES = /^(video|audio|iframe|object|embed)$/;
  // What a picture of a page cannot hold (a canvas, which is drawn by code; a video, an embedded page) is a picture
  // element of its own: placed and sized as that element is, by what the style sheets came to for it (they would
  // not find the new element as they found the old one), showing `src`.
  const PLACED = ["display", "position", "top", "right", "bottom", "left", "float", "width", "height", "min-width", "min-height", "max-width", "max-height",
    "margin", "padding", "border-top", "border-right", "border-bottom", "border-left", "border-radius", "box-sizing", "box-shadow", "background", "opacity",
    "visibility", "transform", "transform-origin", "z-index", "vertical-align", "flex", "align-self", "justify-self", "order", "grid-area", "clip-path", "filter"];
  function standIn(doc, was, src) {
    const image = doc.createElement("img"), style = was.ownerDocument.defaultView.getComputedStyle(was);
    for (const name of PLACED) image.style.setProperty(name, style.getPropertyValue(name));
    image.style.objectFit = "fill";
    image.setAttribute("src", src);
    image.setAttribute("alt", "");
    return image;
  }

  // A picture that cannot be had (another site's, or gone): the same element, of the size it had, a neutral box.
  function noPicture(was, is) {
    for (const name of ["srcset", "sizes", "loading"]) is.removeAttribute(name);
    is.setAttribute("src", NEUTRAL);
    is.style.width = was.offsetWidth + "px";
    is.style.height = was.offsetHeight + "px";
    is.style.objectFit = "fill";
  }

  // The frame's page as an SVG picture's text, `width` × `height` as the frame is.
  async function copyOf(doc, width, height) {
    const from = [...doc.documentElement.querySelectorAll("*")], copy = doc.documentElement.cloneNode(true), to = [...copy.querySelectorAll("*")];
    const css = await styleOf(doc);
    const inStyle = async (text) => {
      const files = new Map();
      text.replace(URLS, (all, a, b, c) => { const url = a || b || c || ""; if (url && !/^(data:|#|about:)/i.test(url)) files.set(url, null); return all; });
      for (const url of files.keys()) files.set(url, await fetched(new URL(url, doc.baseURI).href));
      return text.replace(URLS, (all, a, b, c) => { const data = files.get(a || b || c || ""); return data ? `url("${data}")` : all; });
    };
    for (let i = 0; i < from.length; i += 1) {
      const was = from[i], is = to[i], tag = was.localName;
      if (GONE.test(tag)) { is.remove(); continue; }
      if (tag === "canvas") {
        let pixels = NEUTRAL;
        try { pixels = was.toDataURL(); } catch (error) { /* a canvas holding another site's picture cannot be read */ }
        is.replaceWith(standIn(doc, was, pixels));
      } else if (BOXES.test(tag)) {
        is.replaceWith(standIn(doc, was, NEUTRAL));
      } else if (tag === "img" && was instanceof was.ownerDocument.defaultView.HTMLImageElement) {
        const address = was.currentSrc || was.src;
        const data = !address ? null : /^data:/i.test(address) ? address : await fetched(address);
        if (data) { for (const name of ["srcset", "sizes", "loading"]) is.removeAttribute(name); is.setAttribute("src", data); } else noPicture(was, is);
      } else if (tag === "image") {  // (a picture inside a drawing: SVG's <image>)
        const address = was.href && was.href.baseVal, data = !address ? null : /^data:/i.test(address) ? address : await fetched(new URL(address, doc.baseURI).href);
        is.removeAttribute("xlink:href");
        if (data) is.setAttribute("href", data); else is.removeAttribute("href");
      }
      const style = is.getAttribute("style");
      if (style && style.includes("url(") && copy.contains(is)) is.setAttribute("style", await inStyle(style));
    }
    const head = copy.querySelector("head"), sheet = doc.createElement("style");
    sheet.textContent = css;
    if (head) head.replaceChildren(sheet); else copy.prepend(sheet);
    copy.setAttribute("data-picture-root", "");
    copy.style.width = width + "px";
    copy.style.height = height + "px";
    // (rem counts from the root's font size, and the root is the SVG.)
    const text = new XMLSerializer().serializeToString(copy).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="font-size: ${getComputedStyle(doc.documentElement).fontSize}">`
      + `<foreignObject x="0" y="0" width="${width}" height="${height}">${text}</foreignObject></svg>`;
  }

  // An SVG picture's text as a PNG of that size, on white as a page is. Null where this browser will not let a
  // canvas that drew such a picture be read (Safari).
  async function pngOf(svg, width, height) {
    const image = new Image();
    image.decoding = "sync";
    await new Promise((done, fail) => { image.onload = done; image.onerror = () => fail(new Error("the copy could not be drawn")); image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
    if (image.decode) await image.decode().catch(() => {});
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#ffffff";
    pen.fillRect(0, 0, width, height);
    pen.drawImage(image, 0, 0, width, height);
    try { return await new Promise((done) => canvas.toBlob(done, "image/png")); } catch (error) { return null; }
  }

  // Whether this browser can do it at all: asked once, with a picture of nothing.
  const can = () => able || (able = pngOf('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><foreignObject width="2" height="2"><div xmlns="http://www.w3.org/1999/xhtml">.</div></foreignObject></svg>', 2, 2).then((png) => !!png, () => false));

  // ---------------------------------------------------------------- one picture
  // The slide shown alone in a frame nobody sees, as the server's drawer showed it in its window; its page once ready.
  async function shown(frame, job) {
    const started = performance.now();
    let hidden = document.hidden;
    for (;;) {
      const doc = frame.contentDocument, state = doc && doc.documentElement && doc.location.href !== "about:blank" ? doc.documentElement.classList : null;
      if (state && state.contains("deck-ready")) break;
      if (state && state.contains("deck-failed")) throw new Error("the slide could not be shown");
      hidden = hidden || document.hidden;
      // (a page nobody looks at is slowed down by the browser: that is not the slide's fault, and is tried again)
      if (performance.now() - started > READY) throw Object.assign(new Error("the slide did not show itself in time"), { later: hidden });
      await sleep(30);
    }
    const view = frame.contentWindow, doc = frame.contentDocument;
    const frames = () => new Promise((done) => { const end = setTimeout(done, 300); view.requestAnimationFrame(() => view.requestAnimationFrame(() => { clearTimeout(end); done(); })); });
    // The frame as the slide's proportions, as high as asked (a 4:3 slide's picture is 4:3: thumbnails.py, sized).
    const config = view.Reveal && view.Reveal.getConfig(), ratio = config && config.width / config.height || job.width / job.height;
    const width = Math.max(1, Math.round(job.height * ratio));
    if (width !== job.width) { frame.style.width = width + "px"; if (view.Reveal) view.Reveal.layout(); }
    await Promise.all([...doc.images].map((image) => image.decode().catch(() => {})));
    await doc.fonts.ready;
    await frames();
    return [doc, width, job.height];
  }

  async function picture(job) {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = `position: fixed; left: -10000px; top: 0; width: ${job.width}px; height: ${job.height}px; border: 0; visibility: hidden; pointer-events: none;`;
    frame.src = (window.SLIDE_BASE || "/") + job.show.replace(/^\//, "");
    document.body.append(frame);  // (a new frame each time: its page then adds nothing to what Back goes through)
    try {
      const [doc, width, height] = await shown(frame, job);
      const png = await pngOf(await copyOf(doc, width, height), width, height);
      if (!png) throw new Error("the picture could not be read");
      return png;
    } finally { frame.remove(); }
  }

  // Draws what `what` names and has it kept: true when the picture is there to be asked for.
  async function one(what) {
    const job = await fetch("/api/pictures/draw?" + what, { cache: "no-store" }).then((answer) => answer.json());
    if (job.drawn) return true;
    if (!job.show) return false;
    const started = performance.now();
    let png = null;
    try { png = await picture(job); } catch (error) { if (error && error.later) return false; }
    stats[png ? "drawn" : "failed"] += 1;
    stats.ms += performance.now() - started;
    const sent = await fetch(`/api/pictures/draw?${what}&key=${encodeURIComponent(job.key)}${png ? "" : "&failed=1"}`, { method: "POST", ...(png ? { body: png, headers: { "Content-Type": "image/png" } } : {}) });
    return !!png && sent.ok;
  }

  // Up to LANES at once: most of a picture's time is waiting for its slide's files, not drawing. (One at a time, a
  // new library's five pictures took about ten seconds on Benjamin's computer, 2026-12-30.)
  const LANES = 3;
  let lanes = 0;
  async function lane() {
    try {
      while (waiting.length) {
        // (the first of a run is not waited for: the page is asking for it now; the rest wait for a quiet moment)
        if (stats.drawn + stats.failed >= LANES) await rest();
        // Those whose pictures have left the page are dropped; one in view goes first.
        waiting = waiting.filter((job) => job.images.some((image) => image.isConnected) || (jobs.delete(job.what), job.tell(false), false));
        if (!waiting.length) break;
        const at = waiting.findIndex((job) => job.images.some(inView));
        const job = waiting.splice(Math.max(0, at), 1)[0];
        let made = false;
        try { made = stats.drawn + stats.failed < MOST && await can() && await one(job.what); } catch (error) { made = false; }
        jobs.delete(job.what);
        job.tell(made);
      }
    } finally { lanes -= 1; }
  }
  function run() { while (lanes < Math.min(LANES, waiting.length)) { lanes += 1; lane(); } }

  // What a picture's address names, as the backend is asked for it: a talk's slide n, or a slide's own.
  function named(src) {
    const talk = /\/thumbnails\/([^/?#]+)\/(\d+)\.png/.exec(src), own = /\/api\/slide-thumb\?(?:[^#]*&)?slide=([^&#]+)/.exec(src);
    return talk ? `talk=${talk[1]}&n=${talk[2]}` : own ? `slide=${own[1]}` : null;
  }

  // The picture at `src` (/thumbnails/<talk>/<n>.png, /api/slide-thumb?slide=…), which `image` asked for and did
  // not get: a Promise of true once it is drawn and kept, false when it is not to be had.
  function draw(image, src) {
    const what = named(src);
    if (!what) return Promise.resolve(false);
    let job = jobs.get(what);
    if (!job) {
      job = { what, images: [] };
      job.done = new Promise((tell) => { job.tell = tell; });
      jobs.set(what, job);
      waiting.push(job);
    }
    job.images.push(image);
    run();
    return job.done;
  }

  // waits(src): whether that picture is in line already (a list drawn again asks for the same pictures: core.js
  // then waits with the others instead of asking for what is known to be missing).
  return { draw, waits: (src) => jobs.has(named(src)), stats };
})();
