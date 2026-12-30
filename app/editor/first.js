// first.js: the editor's frame, drawn at once (2026-12-29). The page's first script: before reveal.js, core.js and
// the hundred files of the editor have run, it draws where the bar, the list of slides and the slide will be, in the
// person's colours, so that opening a presentation shows its place straight away and not an empty desk. What it draws
// (.ed-first, first.css) is a picture of the frame, nothing to use: no words for a screen reader, no focus. The real
// page is built behind it, out of sight as before (editor.css), and takes its place in one frame when theme/deck.js
// says deck-ready.
//
//   where things go   as this browser last saw the editor at this window's size (kept below, once it is drawn), so a
//                     panel left open or a taller notes strip is where it was; else as workspace.js's fit() places
//                     them the first time (the numbers below are its numbers).
//   the slide         its picture (/thumbnails/…, as the library shows it), when the page before said which: the
//                     library hands over the presentation's title, size, slide and list (library/warm.js), this page
//                     itself the slide it was on when it is loaded again. With neither, slide 1's picture is asked
//                     for by its address. A picture not drawn yet shows nothing: the empty slide.
//   asked ahead       what the editor asks for first (the presentation, the looks, the fonts) is asked for now, so the
//                     answers are being made while the scripts load (app/server/serve.js, X-Warm).
(() => {
  const root = document.documentElement, params = new URLSearchParams(location.search);
  const talk = params.get("talk") || "", lone = talk ? "" : params.get("slide") || "";
  const HAND = "slide-deck-handover", FRAMES = "slide-deck-editor-frames";
  const read = (store, key) => { try { return JSON.parse(store.getItem(key)); } catch (error) { return null; } };
  const q = encodeURIComponent;

  // ---------------------------------------------------------------- asked ahead
  const ahead = (path) => fetch(path, { cache: "no-store", headers: { "X-Warm": "1" } }).catch(() => {});
  if (typeof window.SLIDE_BASE === "string") {  // (the browser's own server keeps such an answer; the Python one would work it out twice)
    ahead(talk ? `/api/deck/${q(talk)}?edit=1&editor=1` : `/api/slide?slide=${q(lone)}`);
    ahead("/api/looks");
    ahead("/api/fonts");
  }

  // ---------------------------------------------------------------- the colours, as core.js sets them
  const said = getComputedStyle(root);
  const mode = said.getPropertyValue("--ui-mode").trim();
  root.dataset.ui = ["dark", "light", "system"].includes(mode) ? mode : "light";

  // ---------------------------------------------------------------- what the page before handed over
  const nav = (performance.getEntriesByType("navigation")[0] || {}).type;
  let over = read(sessionStorage, HAND);
  try { sessionStorage.removeItem(HAND); } catch (error) { /* no storage */ }
  const mine = over && (talk ? over.id === talk || over.name === talk : over.name === "/" + lone);
  // (The library's is for the opening it was made for; this page's own for the same page loaded again.)
  if (!mine || (over.from === "editor" ? nav !== "reload" : Date.now() - over.t > 30000 || params.has("slide"))) over = null;

  // ---------------------------------------------------------------- where things go
  const W = innerWidth, H = innerHeight, size = `${W}x${H}${talk ? "" : "L"}`;
  const cw = (over && over.w) || 0, ch = (over && over.h) || 0;
  const scale = Number(said.getPropertyValue("--ui-scale")) || 1, coarse = matchMedia("(any-pointer: coarse)").matches;
  // As fit() in workspace.js places them when nothing was changed: the bar and the row of tools, the list, the rail, the
  // status bar, the speaker notes; the slide as large as the room between them allows.
  function reckoned(w, h) {
    const phone = W < 600 || H < 520, upright = W < 600, bands = [];
    let x = 0, top, room = W, tall, pad, low = 0;
    if (phone && !upright) return null; // (a phone on its side: several arrangements; the desk alone until it is drawn)
    if (phone) {
      const bar = 52, tools = 48, strip = talk ? Math.round(72 * scale) : 0;
      top = (bar + tools) * scale; pad = 4;
      const k = (W - 8) / w, stacked = H - top - 8 - h * k >= 110 + strip;
      tall = stacked ? Math.min(H - top - 2 * pad, Math.ceil(h * k)) + 2 * pad : H - top;
      bands.push([0, 0, W, bar, "b"], [0, bar, W, top - bar, "b"]);
      if (stacked) { bands.push([0, top + tall, W, H - top - tall - strip, "t"]); if (strip) bands.push([0, H - strip, W, strip, "t"]); }
    } else {
      const bar = (coarse ? 72 : 64) * scale, foot = (coarse ? 44 : 24) * scale, rail = 68 * scale;
      top = (coarse ? 116 : 104) * scale;
      x = W < 1000 * scale ? 0 : 200 * scale;
      const notes = Math.round(Math.max(44, Math.min(Math.round((H - top) / 3), 76)));
      room = W - x - rail; pad = 16; low = Math.round(14 * scale);
      bands.push([0, 0, W, bar, "b"], [0, bar, W, top - bar, "b"], [W - rail, top, rail, H - top - foot, "l"], [0, H - foot, W, foot, "t"], [x, H - foot - notes, room, notes, "t"]);
      if (x) bands.push([0, top, x, H - top - foot, "r", "list"]);
      top += Math.round(20 * scale); // (the row over the slide: its name)
      tall = H - top - notes - foot;
    }
    const rw = room - 2 * pad, rh = tall - 2 * pad - low, k = Math.max(0.1, Math.min(rw / w, rh / h));
    const sw = Math.floor(w * k), sh = Math.floor(h * k);
    // (The presentation's name where the bar has it on a wide page; elsewhere the bar's other parts decide its place.)
    const title = !phone && !coarse && x && scale === 1 ? [70, 6.9, 0, 0, ""] : null;
    return { bands, slide: [x + pad + (rw - sw) / 2, top + pad + (rh - sh) / 2, sw, sh], title };
  }
  const kept = (read(localStorage, FRAMES) || {})[size];
  // (As it was last seen, when the slide has the proportions it had then; else as reckoned.)
  const frame = kept && (!cw || Math.abs(cw / ch - kept.cw / kept.ch) < 0.001) ? kept : reckoned(cw || 1280, ch || 720);

  // ---------------------------------------------------------------- drawn
  const el = (className, style, text) => { const made = document.createElement("div"); made.className = className; if (style) Object.assign(made.style, style); if (text) made.textContent = text; return made; };
  const px = ([left, top, width, height]) => ({ left: left + "px", top: top + "px", width: width + "px", height: height + "px" });
  const picture = (src, into) => {
    if (!src) return;
    const image = new Image();
    image.alt = ""; image.decoding = "async";
    image.onerror = () => image.remove(); // (not drawn yet, or gone: the empty slide)
    image.src = src;
    into.append(image);
  };
  const first = el("ed-first");
  first.setAttribute("aria-hidden", "true");
  if (frame) {
    const w = cw || frame.cw || 1280, h = ch || frame.ch || 720;
    for (const band of frame.bands) {
      const made = el("ef-band ef-" + band[4], px(band));
      // The list's first slides, where the list will have them (the library's hand-over; a list as it opens, at its top).
      if (band[5] === "list" && over && Array.isArray(over.list) && scale === 1 && !coarse) made.append(listOf(over, w, h));
      first.append(made);
    }
    const slide = el("ef-slide", px(frame.slide));
    const bg = (over && over.bg) || frame.bg;
    if (bg) slide.style.background = bg;
    // The slide's picture, the size reveal.js will draw the slide at: its scale is rounded to hundredths, centred.
    const k = Math.round(Math.min(frame.slide[2] / w, frame.slide[3] / h) * 100) / 100;
    const inner = el("ef-pic", { width: w * k + "px", height: h * k + "px", left: (frame.slide[2] - w * k) / 2 + "px", top: (frame.slide[3] - h * k) / 2 + "px" });
    // (No hand-over: a presentation opens on its first slide, whose picture has this address.)
    picture(over ? over.pic : talk && !params.has("slide") && nav !== "reload" && /^(#\/?0?)?$/.test(location.hash) ? `/thumbnails/${q(talk)}/1.png` : "", inner);
    slide.append(inner);
    first.append(slide);
    if (frame.title && over && over.title) {
      const t = frame.title, title = el("ef-title", { left: t[0] + "px", top: t[1] + "px" }, over.title);
      if (t[4]) title.style.font = t[4];
      if (t[2]) Object.assign(title.style, { width: t[2] + "px", height: t[3] + "px", whiteSpace: t[5] || "nowrap", maxWidth: "none" });
      first.append(title);
    }
  }
  document.body.prepend(first);

  // The list's rows as outline.js lays them out (first.css has its measures): a gap, a row with its number and picture;
  // a section as a band with its name, folded where this browser folded it.
  function listOf(hand, w, h) {
    const scroll = el("ef-scroll"), folded = new Set(read(localStorage, "slide-deck-folded:" + hand.name) || []);
    let n = 0;
    const level = (items, into, depth) => {
      for (const item of items) {
        into.append(el("ef-gap"));
        if (item[0] === "c") {
          const group = el("ef-group" + (depth ? " ef-inner" : "")), shut = folded.has(item[1]);
          const head = el("ef-chapter");
          head.append(el("ef-name" + (depth ? " ef-small" : ""), null, item[1]));
          group.append(head);
          if (shut) { const count = (list) => list.reduce((sum, i) => sum + (i[0] === "c" ? count(i[2]) : 1), 0); n += count(item[2]); } else level(item[2], group, depth + 1);
          into.append(group);
          continue;
        }
        n += 1;
        const width = Math.max(96, 172 - 10 * depth), row = el("ef-row" + (n - 1 === (hand.at || 0) ? " ef-current" : "") + (item[2] ? " ef-hidden" : ""));
        const pic = el("ef-thumb", { width: width + "px", height: width * h / w + "px" });
        picture(item[1], pic);
        pic.append(el("ef-n", null, String(n)));
        row.append(pic);
        into.append(row);
      }
      into.append(el("ef-gap"));
    };
    level(hand.list, scroll, 0);
    return scroll;
  }

  // ---------------------------------------------------------------- once the editor is drawn
  // The picture of the frame is gone with deck-ready (first.css); the node after it. Then, for the next opening: where
  // things are at this window's size, and, when the page is left, the slide it was on (for the same page loaded again).
  const box = (node) => { const b = node.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * 100) / 100); };
  const seen = (node) => node && node.getClientRects().length && getComputedStyle(node).visibility !== "hidden";
  function keepFrame() {
    const stage = document.querySelector("body > .reveal"), view = window.SlideDeck;
    if (!stage || !view || !root.classList.contains("deck-ready") || root.classList.contains("presenting") || stage.style.clipPath || innerWidth !== W || innerHeight !== H) return;
    const bands = [];
    for (const [selector, edge] of [[".edit-bar", "b"], [".edit-context", "b"], ["body > .ws-list", "r"], [".sp-rail", "l"], ["body > .sp-panel", "l"], [".ws-status", "t"], [".edit-notes", "t"], [".ph-strip", "t"]]) {
      const node = document.querySelector(selector);
      if (!seen(node)) continue;
      const at = box(node);
      if (at[0] < 0 || !at[2] || !at[3]) continue; // (the list as a drawer, put away)
      if (selector === ".ph-strip") { at[2] += at[0]; at[0] = 0; } // (the button that opens the list stands before it)
      bands.push(selector === "body > .ws-list" ? [...at, edge, "list"] : [...at, edge]);
    }
    const name = document.querySelector(".edit-bar .ws-talk"), style = seen(name) ? getComputedStyle(name) : null;
    const all = read(localStorage, FRAMES) || {};
    delete all[size];
    for (const old of Object.keys(all).slice(0, -5)) delete all[old]; // (the last six sizes)
    all[size] = { bands, slide: box(stage), cw: view.config.width, ch: view.config.height, bg: getComputedStyle(stage).backgroundColor,
      title: style ? [...box(name), style.font, style.whiteSpace] : null };
    try { localStorage.setItem(FRAMES, JSON.stringify(all)); } catch (error) { /* not remembered, then */ }
  }
  function handOver() {
    const view = window.SlideDeck;
    if (!view || !root.classList.contains("deck-ready")) return;
    const deck = view.deck, at = view.here(), slide = deck.slides[at];
    // (A picture's number is the slide's place among those shown. By its address alone: the server answers with the
    // picture of the slide as it is now, or none.)
    const n = deck.slides.slice(0, at + 1).filter((s) => !s.hidden).length;
    const stage = document.querySelector("body > .reveal");
    try {
      sessionStorage.setItem(HAND, JSON.stringify({ from: "editor", t: Date.now(), name: deck.name || "/" + deck.lone, id: talk, title: (document.querySelector(".edit-bar .ws-talk") || {}).textContent || "",
        w: view.config.width, h: view.config.height, at, bg: stage ? getComputedStyle(stage).backgroundColor : "", pic: deck.name && slide && !slide.hidden ? `/thumbnails/${q(deck.name)}/${n}.png` : "" }));
    } catch (error) { /* no storage */ }
  }
  const watch = new MutationObserver(() => {
    if (!root.classList.contains("deck-ready") && !root.classList.contains("deck-failed")) return;
    watch.disconnect();
    first.remove();
    setTimeout(keepFrame, 1500);
  });
  watch.observe(root, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("pagehide", () => { keepFrame(); handOver(); });
})();
