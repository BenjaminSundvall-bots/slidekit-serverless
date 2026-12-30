// tile.js: the one slide tile (window.SlideTile, also SlideCore.slideTile) and the popup that shows one beside a
// link to another slide. Every place that shows a slide small draws it with this: the library's cards, the reuse
// dialog, the "used in" list, the editor's slide list, the Presenter's filmstrip, the popup. Styles: tile.css.
// It needs no other file (the plain Slides view loads it without core.js); with core.js it fetches pictures
// through SlideCore.pictures.
//
// The corners, the same everywhere (docs/DESIGN-LANGUAGE.md, Slide tile):
//   top left      the slide's number            top right     the place's own buttons (on hover; always by touch)
//   bottom left   how it is shown: hidden,      bottom right  counts: comments, presentations it is in
//                 shown whole, runs over
// The title is under the picture where the place has room (`caption`), and always the tile's tooltip, with the folder.
//
// SlideTile({ title, n, src | picture, words, ratio, caption, sub, folder, href, hint, marks, actions,
//             selected, current, disabled, missing, id })  →  the tile's element
//   src: the picture's address; picture: an element drawn by the place (a live copy); words: shown where no picture comes
//   marks: { hidden, whole, over, comments: n, used: n }, each `true`, a number, or { n, tip, el: the place's own button }
//   actions: the place's buttons; missing: the slide is gone (the tile says "Missing" and its `id`)
// SlideTile.set(tile, { n, title, marks, selected, current, … })   the same tile brought up to date (marks are added)
// SlideTile.hover(root, find, o)   a tile in a popup beside what `find(element)` gives options for (links to slides)
window.SlideTile = (function () {
  "use strict";
  const icon = (d) => `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    hidden: icon('<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><path d="M2.5 13.5l11-11"/>'),
    whole: icon('<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><rect x="5.5" y="4.5" width="5" height="7"/>'),
    over: icon('<path d="M2.5 10.5h11M8 2.5v11M5.5 11l2.5 2.5 2.5-2.5"/>'),
    comments: icon('<path d="M2.5 3.5h11v7.5H7l-3 2.5v-2.5H2.5z"/>'),
    used: icon('<path d="M6.6 9.4a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7l-.9.9"/><path d="M9.4 6.6a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9"/>'),
  };
  // Each mark: its corner, and its tooltip (one to three words).
  const MARKS = {
    hidden: ["bl", () => "Hidden"],
    whole: ["bl", () => "Shown whole"],
    over: ["bl", () => "Runs over"],
    comments: ["br", (n) => (n === 1 ? "1 comment" : `${n} comments`)],
    used: ["br", (n) => `In ${n} presentations`],
  };
  const make = (tag, className, ...children) => {
    const made = document.createElement(tag);
    if (className) made.className = className;
    made.append(...children.filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
    return made;
  };

  function marksOf(tile, marks) {
    const pic = tile.querySelector(".tile-pic");
    pic.querySelectorAll(":scope > .tile-marks").forEach((old) => old.remove());
    const corners = {};
    // (the number first in the bottom left corner: a slide's own title is top left, its page number at the bottom)
    if (tile.tileN || tile.tileN === 0) corners.bl = make("span", "tile-marks tile-bl", make("b", "tile-n", String(tile.tileN)));
    for (const [name, [corner, say]] of Object.entries(MARKS)) {
      let m = marks[name];
      if (!m) continue;
      if (typeof m !== "object") m = { n: m };
      const n = typeof m.n === "number" ? m.n : 0;
      if (corner === "br" && !n) continue;
      const mark = m.el || make("span");
      mark.classList.add("tile-mark", "tile-" + name);
      mark.innerHTML = ICONS[name];
      if (n) mark.append(String(n));
      mark.title = m.tip || say(n);
      if (!m.el) mark.setAttribute("role", "img");
      mark.setAttribute("aria-label", mark.title);
      (corners[corner] = corners[corner] || make("span", "tile-marks tile-" + corner)).append(mark);
    }
    pic.append(...Object.values(corners));
    tile.classList.toggle("is-hidden", !!marks.hidden);
  }

  function pictureOf(tile, o) {
    const pic = tile.querySelector(".tile-pic");
    pic.querySelectorAll(":scope > :is(img, .tile-words, .tile-own)").forEach((old) => old.remove());
    const words = () => make("span", "tile-words", o.missing ? make("b", null, "Missing") : (o.title ? make("b", null, o.title) : null), o.missing ? (o.id || "") : (o.words || ""));
    const core = window.SlideCore;
    if (o.picture === false) return; // (the place puts its own picture in: the editor's list, drawn as it scrolls into sight)
    if (o.picture && !o.missing) { o.picture.classList.add("tile-own"); pic.prepend(o.picture); return; }
    if (!o.src || o.missing || (core && core.pictures.known() === false)) { pic.prepend(words()); return; }
    // Its words until the picture is there (never a broken picture), and for good where none comes.
    const image = make("img"), held = words();
    Object.assign(image, { alt: "", decoding: "async", draggable: false });
    if (o.lazy !== false) image.loading = "lazy";
    const none = () => { image.remove(); if (o.instead) o.instead(pic, held); };
    image.addEventListener("load", () => { held.remove(); tile.classList.add("is-drawn"); });
    pic.prepend(image, held);
    if (core) core.pictures.load(image, o.src, none);
    else { image.addEventListener("error", none); image.src = o.src; }
  }

  // The tooltip: the whole title, and the folder where the place gives it.
  const tipOf = (o) => o.hint || [o.missing ? `Missing: ${o.id || ""}` : o.title, o.folder].filter(Boolean).join("\n");

  function set(tile, o) {
    const pic = tile.querySelector(".tile-pic");
    if ("n" in o) tile.tileN = o.n === "" ? null : o.n;
    if (o.marks) tile.tileMarks = { ...(tile.tileMarks || {}), ...o.marks }; // (the marks given are added to those it has)
    if ("n" in o || o.marks) marksOf(tile, tile.tileMarks || {});
    for (const state of ["selected", "current", "disabled", "missing", "dragged"]) if (state in o) tile.classList.toggle("is-" + state, !!o[state]);
    if ("title" in o) { const t = tile.querySelector(":scope > .tile-title"); if (t) t.textContent = o.title || ""; }
    if ("title" in o || "folder" in o || "hint" in o) tile.title = tipOf(o);
    return tile;
  }

  function tile(o) {
    // (spans throughout: a tile may stand inside a button or a link)
    const pic = make(o.href ? "a" : "span", "tile-pic");
    if (o.href) { pic.href = o.href; pic.draggable = false; }
    if (o.ratio) pic.style.setProperty("--tile-ratio", Array.isArray(o.ratio) ? `${o.ratio[0]} / ${o.ratio[1]}` : String(o.ratio));
    const made = make(o.tag || "div", "slide-tile", pic);
    if (o.actions && o.actions.length) made.append(make("span", "tile-actions", ...o.actions));
    if (o.caption) made.append(make("span", "tile-title", o.captionNode || o.title || (o.missing ? "Missing" : "")));
    if (o.sub) made.append(make("span", "tile-sub", o.sub));
    pictureOf(made, o);
    return set(made, { ...o, marks: o.marks || {} });
  }

  // ---------------------------------------------------------------- the popup beside a link to a slide
  // After `delay` ms with the pointer on it, or with the keyboard's focus on it, what `find(element)` gives options
  // for shows that slide's tile in a small popup near it. The popup takes no pointer and no focus; it goes when the
  // pointer or the focus leaves, on Esc, a press or a scroll. A finger gets none: a tap follows the link.
  let pop = null, anchor = null, timer = 0;
  function hide() {
    clearTimeout(timer);
    if (anchor) anchor.classList.remove("tile-anchor");
    if (pop) pop.remove();
    pop = anchor = null;
  }
  function show(el, o, how) {
    if (!el.isConnected || document.fullscreenElement || (how.off && how.off())) return;
    pop = make("div", "tile-pop" + (how.bare && how.bare() ? " tile-pop-bare" : ""), tile({ ...o, caption: true, lazy: false }));
    pop.setAttribute("role", "tooltip");
    document.body.append(pop);
    el.classList.add("tile-anchor");
    const a = el.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, gap = 8;
    const above = how.above || a.bottom + gap + h > innerHeight - 8;
    pop.style.left = Math.round(Math.max(8, Math.min(a.left + a.width / 2 - w / 2, innerWidth - w - 8))) + "px";
    pop.style.top = Math.round(above ? Math.max(8, a.top - gap - h) : a.bottom + gap) + "px";
  }
  function hover(root, find, how = {}) {
    const on = (target) => (target && target.closest ? target.closest(how.match || "a[href^='#']") : null);
    const start = (el, wait) => {
      if (!el || el === anchor) return;
      const o = find(el);
      hide();
      if (!o) return;
      anchor = el;
      timer = setTimeout(() => { if (anchor === el) show(el, find(el) || o, how); }, wait);
    };
    root.addEventListener("pointerover", (event) => { if (event.pointerType !== "touch") start(on(event.target), how.delay || 350); });
    root.addEventListener("pointerout", (event) => { if (anchor && on(event.target) === anchor && !anchor.contains(event.relatedTarget)) hide(); });
    root.addEventListener("focusin", (event) => { const el = on(event.target); if (el && el.matches(":focus-visible")) start(el, 0); });
    root.addEventListener("focusout", (event) => { if (anchor && on(event.target) === anchor) hide(); });
    for (const name of ["pointerdown", "wheel", "scroll"]) window.addEventListener(name, hide, { capture: true, passive: true });
    window.addEventListener("keydown", (event) => { if (event.key === "Escape") hide(); }, true); // (not taken: Esc goes on to what is under it)
    window.addEventListener("blur", hide);
  }

  const api = Object.assign(tile, { set, hover, hide, icon: (name) => ICONS[name], shown: () => pop });
  if (window.SlideCore) window.SlideCore.slideTile = api;
  return api;
})();
