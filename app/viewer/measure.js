// measure.js: the viewer's measuring mode (?measure), for a file of another format (PowerPoint).
//
// The talk is drawn as the viewer draws it (theme/deck.js: its theme, each slide's layout, the fonts), from
// GET /api/measure, where every element the converter makes a box of carries its key (data-k). Each slide in
// turn is put on show with all its steps shown and its pictures arrived, and each keyed element's place is
// read in the slide's own px: [x, y, w, h, font size]. A rotated thing keeps its own box (its centre on screen,
// its size unturned), as the file has it. Apart from the places, each SVG, WebP and AVIF picture is drawn as a
// PNG (at its own size, at most twice the size it is shown at), which every program reads. And how things are drawn
// where the theme's CSS decides it (looksOf): the slide's background, each keyed element's text colour and line heights, a table's cells,
// as #rrggbb; and what the theme and the talk draw on every slide (frameOf: the footer, the logo, the chapter bar, a
// heading's underline) as texts, pictures and boxes; an element with equations, and the text beside it, as a PNG of it (drawnOf).
// It knows no format: it measures geometry and drawn looks only, and what anything means is read from the files by the server's
// converter, which also made the keys (repo-check keeps the pages from naming it). When done: window.SlideMeasure.done, .result {measured, pictures, looks, slides}, and the
// class deck-measured on the page; core/convert.js reads it from its hidden frame, ./slide export from a
// headless browser (app/backend/thumbnails.py).
window.SlideMeasure = (() => {
  const state = { done: false, result: null, error: "", run };
  const OTHER = /\.(svg|webp|avif)$/i;
  const round = (n) => Math.round(n * 100) / 100;
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  // The slide's pictures arrived and the fonts loaded (at most 15 s for a picture that never comes). Every font the
  // theme declares (its own and the library's, @font-face) is loaded first: a font is otherwise fetched only once
  // text in it is laid out, and document.fonts.ready may come before that.
  async function settled(top) {
    const images = [...top.querySelectorAll("img")];
    images.forEach((img) => { img.loading = "eager"; });
    await Promise.race([Promise.all(images.map((img) => img.decode().catch(() => {}))), wait(15000)]);
    await Promise.all([...document.fonts].map((face) => (face.status === "unloaded" ? face.load().catch(() => {}) : null)));
    await document.fonts.ready;
  }

  // An element's box in the slide's px: on screen over the scale; one turned or moved by a transform (a
  // rotation, a cropped picture's) its own box: the layout's place for an element, the centre kept for a drawing.
  // (Format 2.0: the turn is on the thing's wrapper, the element measured inside it.)
  const turned = (el) => { const cs = getComputedStyle(el); return (cs.rotate && cs.rotate !== "none") || (cs.transform && cs.transform !== "none"); };
  function box(el, frame, scale, slides) {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el), section = el.closest("section");
    let x = (r.left - frame.left) / scale, y = (r.top - frame.top) / scale, w = r.width / scale, h = r.height / scale;
    let any = false;
    for (let at = el; at && at !== section && !any; at = at.parentElement) any = turned(at);
    if (any) {
      if (el.offsetParent !== undefined) {
        let at = el, ox = 0, oy = 0;
        while (at && at !== slides) { ox += at.offsetLeft; oy += at.offsetTop; at = at.offsetParent; }
        if (at === slides) [x, y, w, h] = [ox, oy, el.offsetWidth, el.offsetHeight];
      } else {
        const own = [parseFloat(cs.width) || w, parseFloat(cs.height) || h];
        [x, y, w, h] = [x + (w - own[0]) / 2, y + (h - own[1]) / 2, own[0], own[1]];
      }
    }
    return [x, y, w, h, parseFloat(cs.fontSize) || 0].map(round);
  }

  // Colours as drawn: a CSS colour (any form the browser computes) painted over the colour under it, read back as
  // #rrggbb, so a see-through one comes out as the colour it makes there; the colour under it where it is not drawn.
  const probe = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  const shows = (css) => over(css, [0, 0, 0]).join() !== "0,0,0" || over(css, [255, 255, 255]).join() !== "255,255,255";
  function over(css, under) {
    probe.fillStyle = "#010203";
    probe.fillStyle = css || "transparent";
    if (probe.fillStyle === "#010203" && css !== "#010203") return under;
    probe.clearRect(0, 0, 1, 1);
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    return [r, g, b].map((v, i) => Math.round(v * (a / 255) + under[i] * (1 - a / 255)));
  }

  // The colour a slide is drawn on: the page's, reveal.js's background element for it and the slide's own, one over another.
  function ground(top) {
    const back = top.slideBackgroundElement || (window.Reveal.getSlideBackground && window.Reveal.getSlideBackground(top));
    const layers = [document.documentElement, document.body, document.querySelector(".reveal"), back, back && back.querySelector(".slide-background-content"), top];
    return layers.filter(Boolean).reduce((under, el) => over(getComputedStyle(el).backgroundColor, under), [255, 255, 255]);
  }

  // A table's cells as drawn, row by row in the file's order: each one's fill (what its own, its row's and the table's
  // backgrounds make over the slide; "" where none is drawn), text colour, and the line on each side ([width px, #rrggbb,
  // style]): where two cells, or a cell and the table's outer edge, share an edge, the wider line is the one drawn there.
  function cellsOf(table, under, scale) {
    const rows = [...table.rows].map((tr) => [...tr.cells]);
    const all = rows.flat();
    const at = new Map(all.map((td) => [td, td.getBoundingClientRect()]));
    const own = (el, side) => {
      const cs = getComputedStyle(el), w = parseFloat(cs[`border${side}Width`]) || 0, style = cs[`border${side}Style`];
      return w > 0 && !["none", "hidden"].includes(style) ? [w, hex(over(cs[`border${side}Color`], under)), style] : [0, "", "none"];
    };
    const wider = (a, b) => (b[0] > a[0] ? b : a);
    const whole = table.getBoundingClientRect();
    const SIDES = { top: ["Top", "Bottom"], right: ["Right", "Left"], bottom: ["Bottom", "Top"], left: ["Left", "Right"] };
    const meets = (r, o, side) => {  // (o's opposite edge lies on r's `side`, all along it: a merged cell's line is not a smaller neighbour's)
      const near = (a, b) => Math.abs(a - b) < 1.5;
      if (side === "top") return near(r.top, o.bottom) && o.left <= r.left + 1 && o.right >= r.right - 1;
      if (side === "bottom") return near(r.bottom, o.top) && o.left <= r.left + 1 && o.right >= r.right - 1;
      if (side === "left") return near(r.left, o.right) && o.top <= r.top + 1 && o.bottom >= r.bottom - 1;
      return near(r.right, o.left) && o.top <= r.top + 1 && o.bottom >= r.bottom - 1;
    };
    const outer = { top: (r) => Math.abs(r.top - whole.top) < 1.5 * scale, bottom: (r) => Math.abs(r.bottom - whole.bottom) < 1.5 * scale,
      left: (r) => Math.abs(r.left - whole.left) < 1.5 * scale, right: (r) => Math.abs(r.right - whole.right) < 1.5 * scale };
    return rows.map((cells) => cells.map((td) => {
      const r = at.get(td), cs = getComputedStyle(td);
      const layers = [table, td.parentElement.parentElement, td.parentElement, td];
      const seen = layers.some((el) => shows(getComputedStyle(el).backgroundColor));
      const fill = layers.reduce((below, el) => over(getComputedStyle(el).backgroundColor, below), under);
      const edges = {};
      for (const [side, [mine, theirs]] of Object.entries(SIDES)) {
        let line = own(td, mine);
        for (const o of all) if (o !== td && meets(r, at.get(o), side)) line = wider(line, own(o, theirs));
        if (outer[side](r)) line = wider(line, own(table, mine));
        edges[side] = [round(line[0]), line[1], line[2]];
      }
      return { fill: seen ? hex(fill) : "", colour: hex(over(cs.color, seen ? fill : under)), edges };
    }));
  }

  // A code block as drawn: its background and its lines, each a list of [words, #rrggbb, bold] in the colours the
  // highlighting gave them.
  function codeOf(code, under) {
    const fill = over(getComputedStyle(code).backgroundColor, over(getComputedStyle(code.parentElement).backgroundColor, under));
    const lines = [[]];
    const walk = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const cs = getComputedStyle(node.parentElement), look = [hex(over(cs.color, fill)), (parseInt(cs.fontWeight, 10) || 400) >= 600];
      node.textContent.split("\n").forEach((part, k) => {
        if (k) lines.push([]);
        const line = lines[lines.length - 1], last = line[line.length - 1];
        if (!part) return;
        if (last && last[1] === look[0] && last[2] === look[1]) last[0] += part; else line.push([part, ...look]);
      });
    }
    while (lines.length > 1 && !lines[lines.length - 1].length) lines.pop();
    return { fill: hex(fill), lines };
  }

  // The line height a keyed element's paragraphs, list items and headings are drawn with, over their text's size, each
  // kind's first one that sets none in its own style: { p, li, heading }, the kinds it holds.
  const KINDS = { p: "p", li: "li", heading: "h1, h2, h3, h4, h5, h6" };
  function linesOf(el) {
    const out = {};
    for (const [kind, selector] of Object.entries(KINDS)) {
      const found = [el, ...el.querySelectorAll(selector)].find((x) => x.matches(selector) && !/line-height/.test(x.getAttribute("style") || ""));
      const cs = found && getComputedStyle(found), line = cs && parseFloat(cs.lineHeight), size = cs && parseFloat(cs.fontSize);
      if (line && size) out[kind] = round(line / size);
    }
    return out;
  }

  // How a slide's things are drawn, apart from their places: the slide's background, each keyed element's text colour and
  // line heights (linesOf), a table's cells, a code block's colours, a picture's corners (px, the theme's where it has none of its own).
  function looksOf(top, scale) {
    const under = ground(top);
    const out = { background: hex(under), colours: {}, lines: {}, cells: {}, code: {}, corners: {} };
    for (const el of top.querySelectorAll("[data-k]")) {
      out.colours[el.dataset.k] = hex(over(getComputedStyle(el).color, under));
      out.lines[el.dataset.k] = linesOf(el);
      const img = el.tagName === "IMG" ? el : el.querySelector("img");
      if (img) {
        const r = getComputedStyle(img).borderTopLeftRadius;
        out.corners[el.dataset.k] = round(r.endsWith("%") ? parseFloat(r) / 100 * Math.min(img.offsetWidth, img.offsetHeight) : parseFloat(r) || 0);
      }
      const table = el.tagName === "TABLE" ? el : el.querySelector("table");
      if (table) out.cells[el.dataset.k] = cellsOf(table, under, scale);
      const code = el.tagName === "PRE" ? el.querySelector("code") || el : null;
      if (code) out.code[el.dataset.k] = codeOf(code, under);
    }
    return out;
  }

  // What the theme and the talk draw on a slide besides its own things, as drawn: the frame deck.js adds (.deck-chrome: the
  // footer's words, the logo, the rule, the chapter bar) and a keyed element's ::before or ::after that draws a box (a
  // heading's underline). Each a text, a picture (PNG) or a filled box, at its place in the slide's px, with `part`
  // ("footer" with its `slot`, "header", "logo", "rule", "mark") saying what it is.
  const loaded = new Map(); // (an address → its picture, decoded once)
  function picture(url) {
    if (!loaded.has(url)) {
      const img = new Image();
      img.src = url;
      loaded.set(url, img.decode().then(() => img, () => null));
    }
    return loaded.get(url);
  }
  async function frameOf(top, under, frame, scale) {
    const out = [];
    const at = (r) => [(r.left - frame.left) / scale, (r.top - frame.top) / scale, r.width / scale, r.height / scale].map(round);
    const seen = (el) => { const cs = getComputedStyle(el); return el.getClientRects().length && cs.visibility !== "hidden" && parseFloat(cs.opacity) > 0; };
    const look = (cs) => ({ colour: hex(over(cs.color, under)), size: round(parseFloat(cs.fontSize) || 0), bold: (parseInt(cs.fontWeight, 10) || 400) >= 600,
      caps: cs.textTransform === "uppercase", align: cs.textAlign });
    const chrome = top.querySelector(":scope > .deck-chrome");
    for (const el of chrome ? chrome.querySelectorAll("*") : []) {
      if (!seen(el)) continue;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      const part = el.closest(".chrome-chapters") ? "header" : el.classList.contains("chrome-logo") ? "logo" : el.classList.contains("chrome-rule") ? "rule" : "footer";
      const url = (/^url\(["']?(.*?)["']?\)$/.exec(cs.content || "") || /^url\(["']?(.*?)["']?\)$/.exec(cs.backgroundImage || "") || [])[1] || (el.tagName === "IMG" ? el.currentSrc || el.src : "");
      if (url && r.width > 0 && r.height > 0) {
        const img = await picture(url);
        const made = img && png(img, [r.width / scale, r.height / scale]);
        if (made) out.push({ kind: "picture", part, box: at(r), png: made });
        continue;
      }
      const before = (/^"(.*)"$/.exec(getComputedStyle(el, "::before").content || "") || [])[1] || "";  // (words a ::before adds: "› ")
      const words = (before + [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("")).replace(/\s+/g, " ").trim();
      if (words) {
        const shown = cs.textTransform === "uppercase" ? words.toUpperCase() : words;
        const slot = part === "footer" ? (el.className.match(/footer-(left|center|right)/) || [])[1] : "";
        out.push({ kind: "text", part, slot: slot || "", box: at(r), text: shown, ...look(cs) });
        continue;
      }
      const thin = (parseFloat(cs.borderTopWidth) || 0) && cs.borderTopStyle !== "none" && r.height / scale <= (parseFloat(cs.borderTopWidth) || 0) + 0.5;
      const fill = thin ? cs.borderTopColor : cs.backgroundColor;
      const line = !thin && (parseFloat(cs.borderTopWidth) || 0) && cs.borderTopStyle !== "none" ? cs.borderTopColor : "";
      if ((shows(fill) || (line && shows(line))) && r.width > 0 && r.height > 0) {
        out.push({ kind: "shape", part, box: at(r), fill: shows(fill) ? hex(over(fill, under)) : "", line: line && shows(line) ? hex(over(line, under)) : "",
          width: line ? round(parseFloat(cs.borderTopWidth)) : 0, radius: round(Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / scale / 2, r.height / scale / 2)) });
      }
    }
    for (const el of top.querySelectorAll("[data-k]")) {
      for (const which of ["::before", "::after"]) {
        const cs = getComputedStyle(el, which);
        if (!cs.content || cs.content === "none" || cs.content === "normal" || cs.display === "none" || !shows(cs.backgroundColor)) continue;
        const w = parseFloat(cs.width) || 0, h = parseFloat(cs.height) || 0, own = getComputedStyle(el), r = el.getBoundingClientRect();
        if (!w || !h || cs.position === "absolute" || cs.position === "fixed") continue;  // (a box of its own in the flow, as a heading's underline)
        const x = (r.left - frame.left) / scale + (parseFloat(own.borderLeftWidth) || 0) + (parseFloat(own.paddingLeft) || 0) + (parseFloat(cs.marginLeft) || 0);
        const y = which === "::after" ? (r.bottom - frame.top) / scale - (parseFloat(own.borderBottomWidth) || 0) - (parseFloat(own.paddingBottom) || 0) - (parseFloat(cs.marginBottom) || 0) - h
          : (r.top - frame.top) / scale + (parseFloat(own.borderTopWidth) || 0) + (parseFloat(own.paddingTop) || 0) + (parseFloat(cs.marginTop) || 0);
        out.push({ kind: "shape", part: "mark", box: [x, y, w, h].map(round), fill: hex(over(cs.backgroundColor, under)), line: "", width: 0,
          radius: round(Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2)) });
      }
    }
    return out;
  }

  // A picture as a PNG, or null where the browser cannot draw it.
  function png(img, shown) {
    let w = img.naturalWidth || shown[0] * 2, h = img.naturalHeight || shown[1] * 2;
    const k = Math.min(1, (shown[0] * 2) / w, 4096 / Math.max(w, h));
    [w, h] = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
    try {
      const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      return canvas.toDataURL("image/png");
    } catch (error) { return null; }
  }

  // Text with equations as drawn (KaTeX's), as a PNG of the element's box at twice its size: for programs that show a
  // picture where they cannot show the equations. The browser draws the element again from an SVG holding a copy of it,
  // its looks written on it, with KaTeX's stylesheet and the fonts it uses inside (an SVG drawn as a picture loads nothing).
  const fontData = {};
  async function inlined(url) {
    if (!fontData[url]) {
      fontData[url] = fetch(url).then((r) => r.arrayBuffer()).then((buffer) => {
        const bytes = new Uint8Array(buffer);
        let text = "";
        for (let k = 0; k < bytes.length; k += 0x8000) text += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
        return "data:font/woff2;base64," + btoa(text);
      });
    }
    return fontData[url];
  }
  let maths = null;
  function mathsStyle() {
    const sheet = [...document.styleSheets].find((s) => s.href && /katex(\.min)?\.css/.test(s.href));
    if (!sheet) return Promise.resolve("");
    return (maths = maths || fetch(sheet.href).then((r) => r.text()).then(async (css) => {
      const fonts = {};
      for (const [, url] of css.matchAll(/url\(["']?([^)"']+\.woff2)["']?\)/g)) fonts[url] = fonts[url] || await inlined(new URL(url, sheet.href).href);
      return css.replace(/url\(["']?([^)"']+\.woff2)["']?\)/g, (all, url) => `url(${fonts[url]})`)
        .replace(/,\s*url\(["']?[^)"']+\.(woff|ttf)["']?\)\s*format\(["'][a-z]+["']\)/g, "");
    }).catch(() => ""));
  }
  // The @font-face rules of the families named, their WOFF2 files inside.
  async function facesOf(families) {
    let out = "";
    for (const sheet of document.styleSheets) {
      let rules = [];
      // (inside the cascade's layers too: a theme's faces are in its @layer theme block, deck.css)
      const all = (list) => [...list].flatMap((rule) => (rule instanceof CSSFontFaceRule || !rule.cssRules ? [rule] : all(rule.cssRules)));
      try { rules = all(sheet.cssRules); } catch (error) { continue; }
      for (const rule of rules) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        const family = rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim();
        const src = rule.style.getPropertyValue("src"), url = (src.match(/url\(["']?([^)"']+\.woff2)["']?\)/) || [])[1];
        if (!families.has(family.toLowerCase()) || !url) continue;
        const data = await inlined(new URL(url, sheet.href || location.href).href).catch(() => "");
        if (data) out += `@font-face { font-family: "${family}"; font-weight: ${rule.style.getPropertyValue("font-weight") || "normal"}; font-style: ${rule.style.getPropertyValue("font-style") || "normal"}; src: url(${data}) format("woff2"); }\n`;
      }
    }
    return out;
  }
  const LOOK = ["display", "font-family", "font-size", "font-weight", "font-style", "line-height", "color", "text-align", "text-transform", "text-decoration-line",
    "letter-spacing", "white-space", "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "list-style-type", "list-style-position", "background-color", "border-radius", "vertical-align"];
  async function drawnOf(el, scale) {
    const css = await mathsStyle();
    if (!css) return null;
    const r = el.getBoundingClientRect();
    const [w, h] = [r.width / scale, r.height / scale].map((v) => Math.max(1, Math.ceil(v)));
    const copy = el.cloneNode(true), families = new Set();
    copy.removeAttribute("id");
    const originals = [el, ...el.querySelectorAll("*")], copies = [copy, ...copy.querySelectorAll("*")];
    originals.forEach((from, k) => {
      if (from.closest(".katex") && from !== el) return;  // (KaTeX's own stylesheet draws inside an equation)
      const cs = getComputedStyle(from);
      copies[k].style.cssText = LOOK.map((name) => `${name}:${cs.getPropertyValue(name)}`).join(";");
      cs.fontFamily.split(",").forEach((name) => families.add(name.replace(/["']/g, "").trim().toLowerCase()));
    });
    copy.style.cssText += `;position:absolute;left:0;top:0;margin:0;width:${r.width / scale}px;box-sizing:border-box`;
    const holder = document.createElement("div");
    holder.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    holder.style.cssText = `position:relative;width:${w}px;height:${h}px`;
    holder.append(copy);
    const style = (await facesOf(families)) + css;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">` +
      `<style>${style.replace(/</g, "\\3c ")}</style>${new XMLSerializer().serializeToString(holder)}</foreignObject></svg>`;
    try {
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await img.decode();
      await wait(50);  // (the fonts inside it, once more: a browser may draw the first time before they are ready)
      const canvas = Object.assign(document.createElement("canvas"), { width: w * 2, height: h * 2 });
      const g = canvas.getContext("2d");
      g.drawImage(img, 0, 0, w * 2, h * 2);
      g.clearRect(0, 0, w * 2, h * 2);
      g.drawImage(img, 0, 0, w * 2, h * 2);
      return canvas.toDataURL("image/png");
    } catch (error) { return null; }
  }

  async function run(view) {
    try {
      const Reveal = window.Reveal;
      // Nothing plays or moves while measuring: no transitions, no sound, no outside player.
      Reveal.configure({ transition: "none", backgroundTransition: "none", autoPlayMedia: false, autoSlide: 0 });
      document.head.append(Object.assign(document.createElement("style"), { textContent: ".reveal .slides .fragment { transition: none; }" }));
      document.querySelectorAll(".reveal iframe").forEach((frame) => { delete frame.dataset.deckSrc; frame.removeAttribute("src"); });
      document.querySelectorAll(".reveal video, .reveal audio").forEach((media) => { media.autoplay = false; media.removeAttribute("autoplay"); media.pause(); });
      const slides = document.querySelector(".reveal .slides");
      const width = Reveal.getConfig().width || 1280;
      const measured = {}, pictures = {}, looks = {};
      const list = view.deck.slides;
      for (let at = 0; at < list.length; at++) {
        const id = list[at].id || list[at].file;
        const top = slides.querySelector(`:scope > section[data-at="${at}"]`);
        if (!top || measured[id]) continue;
        view.go(at);
        top.querySelectorAll(".fragment").forEach((step) => step.classList.add("visible"));
        await settled(top);
        const frame = slides.getBoundingClientRect(), scale = frame.width / width || 1;
        const mine = (measured[id] = {});
        for (const el of top.querySelectorAll("[data-k]")) {
          const b = box(el, frame, scale, slides);
          if (b[2] > 0 || b[3] > 0) mine[el.dataset.k] = b;
        }
        looks[id] = looksOf(top, scale);
        looks[id].frame = await frameOf(top, ground(top), frame, scale);
        // (Each keyed element with an equation, and the keyed text beside it: a box may be made of several.)
        looks[id].equations = {};
        const keyed = [...top.querySelectorAll("[data-k]")], other = "img, video, audio, iframe, table, pre, svg:not(.katex svg)";
        const drawn = new Set(keyed.filter((el) => el.querySelector(".katex")).flatMap((el) => [el, ...keyed.filter((k) => k.parentElement === el.parentElement)]));
        for (const el of drawn) {
          const made = el.matches(other) || el.querySelector(other) ? null : await drawnOf(el, scale);
          if (made) looks[id].equations[el.dataset.k] = made;
        }
        for (const img of top.querySelectorAll("img")) {
          const file = decodeURIComponent(new URL(img.currentSrc || img.src, location.href).pathname.split("/").pop() || "");
          if (!OTHER.test(file) || !img.complete) continue;
          const r = img.getBoundingClientRect();
          const made = png(img, [r.width / scale || 400, r.height / scale || 300]);
          if (made) (pictures[id] = pictures[id] || {})[file] = made;
        }
      }
      state.result = { measured, pictures, looks, slides: Object.keys(measured).length };
    } catch (error) {
      state.error = error.message || String(error);
    }
    state.done = true;
    document.documentElement.classList.add("deck-measured");
  }
  return state;
})();
