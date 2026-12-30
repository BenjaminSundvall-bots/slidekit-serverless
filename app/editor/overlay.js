// overlay.js: Outlines, one overlay over the slide in the editor (Benjamin, 2026-12-29: the layout overlay of 0.2,
// a developer's view, and the Layout panel's outlines made one thing with one on and off).
//
// What it draws: every thing on the slide outlined in one of two looks, placed by the layout (a solid line) or
// placed by hand (a dashed line in another colour, a pin in its corner), each with its number in the drawing order
// (1 at the back, the highest on top: one sequence for both kinds); the layout's areas named "Area 1", "Area 2"
// (dashed, a third colour), where they really are on this slide (placement.js areasNow, never the layout's own
// numbers); the slide's margins as measured, a faint band, with the margin and gap sizes said in a corner; and
// for the thing under the pointer, or else the one selected, its padding as an inner band and its margin as an outer
// one, with its number, its size and theirs in a small label. While a thing is dragged among the layout's places the
// area it would land in is filled and named. With Details on (the preference editor.outlines.details, off at
// first) also what the developer's view drew: every element's box named by its tag, the elements inside a thing,
// and the text's line boxes.
//
// It is a layer of its own over the page, never in the slide: nothing of it is saved, and Present, Read, exports and
// slide pictures never load this file. One state, from three places that stay in step: Shift+F9
// (editor.layout-overlay) and View → Outlines from anywhere, the button in the bar, and the Layout panel's legend
// (Show outlines, Details). The rule of the panel: opening the Layout panel turns Outlines on while it is open
// (unless its switch was turned off there: editor.layout.outlines), and closing it puts them back as they were
// before. What is switched by the key, the menu or the bar's button with the panel closed is remembered
// (editor.overlay, the preference the developer's view had).
(() => {
  const core = window.SlideCore;
  const KEY = "editor.overlay"; // (on or off as it was left: a preference, kept by core.choose)
  const VIEW = "editor.layout.outlines"; // (whether the Layout panel turns Outlines on while it is open: its legend's switch)
  const DETAILS = "editor.outlines.details"; // (element names and text lines too, as the developer's view drew them)
  const root = document.documentElement;
  // Not slide content: notes, and the editor's own helpers, which it puts inside the slide's
  // <section> (the selection frame and its handles, the marquee, snap guides, connector ports,
  // the places shown while dragging, the frames of things also chosen, line-up previews, drawing
  // ghosts); outlined, they read as "div" and their labels garble the real ones (Benjamin,
  // 2026-12-03). Named one by one: the slide's own elements also get edit- classes while chosen,
  // typed in or dragged (edit-chosen, edit-typing), and those must stay outlined.
  const HELPERS = ".edit-ui, .edit-box, .edit-ports, .edit-marquee, .edit-slot, .edit-standin, .edit-handle, .tb-ghost, .draw-ghost, .ov-box";
  const SKIP = "aside, script, style, .notes, template, " + HELPERS;
  const TEXT = "h1, h2, h3, h4, h5, h6, p, li, td, th, blockquote, figcaption, dt, dd";
  const MATHS = ".katex";
  let on = false, layer = null, button = null, frame = 0;
  let own = false;     // on or off as the person left it with the Layout panel closed (the preference KEY)
  let inPanel = false; // the Layout panel is open: `on` is its own until it closes, then `own` again
  let pointed = null;  // the thing under the pointer (an element of the slide's file)

  const remembered = () => core.pref(KEY, false) === true;
  const editor = () => (window.SlideEditor && window.SlideEditor.internal) || null;
  const details = () => core.pref(DETAILS, false) === true;
  const panelOpen = () => !!window.SlidePanel && window.SlidePanel.now() === "layout" && root.classList.contains("editing");
  // (the layout editor, the panel's second view, draws the areas being edited itself: nothing of this over it)
  const editingLayout = () => !!(window.SlideLayoutPanel && window.SlideLayoutPanel.editing());
  const mark = () => { if (button) { button.classList.toggle("on", on); button.setAttribute("aria-pressed", String(on)); } };
  // The Layout panel opened or closed since last looked: on while it is open (unless its switch was turned off
  // there), and as it was before once it closes.
  function follow() {
    const open = panelOpen();
    if (open === inPanel) return;
    inPanel = open;
    on = open ? own || core.pref(VIEW, true) !== false : own;
    mark();
    if (!on && layer) { layer.hidden = true; layer.replaceChildren(); }
  }
  // The slide's things as the outlines tell them apart: { el, shown, hand } for each top-level thing (a group or
  // a table is one thing; what is inside it is not outlined by itself), `hand` when it is placed by hand
  // (position: absolute in its own style: the editor's `lifted`, the same answer the Manual and Auto buttons give).
  function kinds() {
    const ed = window.SlideEditor && window.SlideEditor.host;
    if (!ed || !ed.things) return [];
    return ed.things().map((el) => ({ el, shown: ed.liveOf(el), hand: !!ed.lifted(el) })).filter((one) => one.shown);
  }

  function box(cls, x, y, w, h, label) {
    const b = core.h("div", { className: "ov-box " + cls }, label ? core.h("span", {}, label) : null);
    Object.assign(b.style, { left: x + "px", top: y + "px", width: Math.max(0, w) + "px", height: Math.max(0, h) + "px" });
    layer.append(b);
    return b;
  }

  // Labels never overlap: each tries its usual place, then the others its kind has, and is left
  // out when none is free (the box itself stays). Earlier labels win: the places first, then the
  // elements in the slide's order.
  const PLACES = { "ov-slot": ["", "at-bottom"], "ov-el": ["", "at-in", "at-below"], "ov-size": null, "ov-target": null };
  function placeLabels() {
    const taken = [], bounds = layer.getBoundingClientRect();
    const legend = layer.querySelector(".ov-legend");
    if (legend) taken.push(legend.getBoundingClientRect());
    const hits = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    for (const label of layer.querySelectorAll(".ov-box > span")) {
      const kind = Object.keys(PLACES).find((c) => label.parentElement.classList.contains(c));
      // (the label of the thing pointed at and of the area a drag lands in stay where they were put)
      if (kind && PLACES[kind] === null) { taken.push(label.getBoundingClientRect()); continue; }
      let free = null;
      for (const place of PLACES[kind] || [""]) {
        label.className = place;
        const r = label.getBoundingClientRect();
        const inside = r.left >= bounds.left - 0.5 && r.right <= bounds.right + 0.5 && r.top >= bounds.top - 0.5 && r.bottom <= bounds.bottom + 0.5;
        if (inside && !taken.some((t) => hits(r, t))) { free = r; break; }
      }
      if (free) taken.push(free); else label.remove();
    }
  }

  // The text's line boxes in `el`: one per line, from its text alone (an inline element's own
  // boxes would outline every span inside it). An equation drawn by KaTeX is one box, its drawing
  // (.katex-html) without the hidden MathML copy beside it. Pieces on one line are joined when
  // they share most of their height, so an equation taller than the words around it joins them.
  function lineBoxes(el) {
    const pieces = [], range = document.createRange();
    const seen = (rects) => pieces.push(...[...rects].filter((r) => r.width && r.height));
    (function walk(node) {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) { if (child.data.trim()) { range.selectNodeContents(child); seen(range.getClientRects()); } }
        else if (child.nodeType !== 1 || child.matches(SKIP)) continue;
        else if (child.matches(MATHS)) {
          // KaTeX's pieces (.base) are inline blocks with the formula's real height; the hidden MathML is left out.
          const bases = child.querySelectorAll(":scope > .katex-html > .base");
          if (bases.length) bases.forEach((b) => seen(b.getClientRects())); else seen((child.querySelector(":scope > .katex-html") || child).getClientRects());
        }
        else if (!child.matches(TEXT)) walk(child); // a list inside a point has lines of its own
      }
    })(el);
    const rows = [];
    for (const r of pieces) {
      const row = rows.find((o) => Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top) > 0.5 * Math.min(o.bottom - o.top, r.height));
      if (row) Object.assign(row, { left: Math.min(row.left, r.left), right: Math.max(row.right, r.right), top: Math.min(row.top, r.top), bottom: Math.max(row.bottom, r.bottom) });
      else rows.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
    return rows;
  }

  const nameOf = (el) => el.localName + (el.classList.length ? "." + [...el.classList].filter((c) => !/^(present|past|future|edit-|selected|chosen)/.test(c))[0] : "").replace(/\.undefined$/, "");

  function draw() {
    frame = 0;
    if (!layer) return;
    layer.replaceChildren();
    const api = editor();
    const section = (api && api.slideShown && api.slideShown()) || document.querySelector(".reveal .slides section.present");
    // While a thing is dragged or resized (never on a plain select: Benjamin, 2026-12-02), the
    // layout's places and margins show faintly, gone on release; the full overlay stays Shift+F9's.
    // Only for a thing placed by the layout (a drag between its places): a thing placed by hand is
    // dragged with the smart guides alone, no areas (Benjamin, 2026-12-03).
    const dragging = document.documentElement.classList.contains("edit-dragging");
    const ed = window.SlideEditor && window.SlideEditor.host;
    const byLayout = dragging && !!ed && ed.dragging === "flow";
    const faint = !on && dragging;
    layer.hidden = !(on || faint) || !section || document.documentElement.classList.contains("presenting") || editingLayout();
    layer.classList.toggle("ov-faint", faint);
    if (layer.hidden) return;
    const rect = section.getBoundingClientRect();
    const view = window.SlideDeck && window.SlideDeck.config;
    const k = rect.width / (section.offsetWidth || (view && view.width) || 1280); // (the slide's own width: one shown whole on a page of another shape is fitted, theme/deck.js)
    Object.assign(layer.style, { left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px" });
    const at = (r) => [r.left - rect.left, r.top - rect.top, r.width, r.height];
    // The layout: the slide's class that names one (the editor's own rule), else plain.
    const names = ((window.SLIDE_LOOKS && window.SLIDE_LOOKS.layouts) || []).map((l) => l.name);
    const layout = names.find((name) => section.classList.contains(name)) || "plain";
    // The layout's areas where they really are on this slide (placement.js areasNow, the one answer: under a theme
    // with other margins the layout's own numbers are not where its things stand; Benjamin, 2026-12-29).
    let areas = [];
    try { areas = (ed && ed.areasNow && ed.slideShown() === section && ed.areasNow()) || []; } catch (error) { areas = []; }
    // The margins: the slide body's own padding as it is drawn (the theme's, with its header's and footer's rows),
    // as a band inside the slide's edge.
    const body = section.querySelector(":scope > .slide-body"), style = getComputedStyle(body || section);
    const pad = ["Top", "Right", "Bottom", "Left"].map((side) => Math.max(0, parseFloat(style["padding" + side]) || 0));
    if (pad.some(Boolean) && (on || byLayout)) {
      const m = box("ov-margin", 0, 0, rect.width, rect.height);
      m.style.borderWidth = pad.map((p) => p * k + "px").join(" ");
    }
    // The areas, each named. (With the Layout panel open and Outlines on they are drawn by layout-edit.js, from the
    // same answer, an empty one saying so: not twice.)
    if (on ? !panelOpen() : byLayout) for (const a of areas) box("ov-slot" + (a.strip ? " strip" : ""), a.x * k, a.y * k, a.w * k, a.h * k, faint ? "" : `Area ${a.name}`);
    // A thing dragged among the layout's places: the area it lands in if let go now, filled and named.
    const landing = byLayout && ed.dropArea ? areas.find((a) => a.name === ed.dropArea) : null;
    if (landing) box("ov-target", landing.x * k, landing.y * k, landing.w * k, landing.h * k, on && panelOpen() ? "" : `Area ${landing.name}`).dataset.area = landing.name; // (the panel's own tag names it there)
    // Smart guides (editor/areas.js) draw while a thing is dragged, with the full outlines on too: each drawer gets the layer, the slide's box and its scale.
    if (document.documentElement.classList.contains("edit-dragging")) for (const fn of dragDrawers) { try { fn({ layer, rect, k, section }); } catch (error) { /* a guide not drawn */ } }
    if (faint) return;
    drawView(section, rect, k);
    // What the numbers are, in slide px (the theme's own units).
    const gap = getComputedStyle(section.querySelector(":scope > .slide-body") || section);
    const gaps = [...new Set([gap.rowGap, gap.columnGap].filter((g) => g && g !== "normal" && parseFloat(g)).map((g) => Math.round(parseFloat(g))))];
    layer.append(core.h("div", { className: "ov-legend" }, `${layout} · margins ${pad.map(Math.round).join(" ")}` + (gaps.length ? ` · gap ${gaps.join(" ")}` : "") + " (slide px)"));
    if (!details()) { placeLabels(); return; }
    // Details: every element's box: the slide's own children and those of its body, one level deeper for a group.
    const elements = [...section.children, ...(body ? body.children : [])].filter((el) => el !== body && !el.matches(SKIP));
    for (const el of elements) {
      const r = el.getBoundingClientRect();
      if (r.width || r.height) box("ov-el", ...at(r), nameOf(el));
      if (el.matches("div, figure")) for (const inner of el.children) {
        if (inner.matches(SKIP)) continue;
        const q = inner.getBoundingClientRect();
        if (q.width || q.height) box("ov-el ov-inner", ...at(q));
      }
    }
    // The text's line boxes.
    let lines = 0;
    for (const el of section.querySelectorAll(TEXT)) {
      if (el.closest(SKIP) || el.closest(MATHS) || lines > 400) continue;
      for (const r of lineBoxes(el)) { box("ov-line", r.left - rect.left, r.top - rect.top, r.right - r.left, r.bottom - r.top); lines += 1; }
    }
    placeLabels();
  }
  // Each thing by how it is placed: an outline for each thing, by its kind; then, for the thing pointed at (else the
  // one selected), its margin and padding as bands and their sizes in slide px.
  function drawView(section, rect, k) {
    const ed = window.SlideEditor.host, all = kinds();
    const at = (r) => [r.left - rect.left, r.top - rect.top, r.width, r.height];
    // Each thing's number in its corner: the order the slide's things are drawn in, 1 first (at the back), the highest
    // on top; one sequence for what the layout places and what is placed by hand (the file's order, which is the
    // drawing order: editor.js layers, and the Layers panel shows the same from the front down). An area has no number
    // of its own: it is not drawn, its things are. A thing by hand has its pin before the number.
    const PIN = '<i class="ov-pin"><svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M6 1.2a2.6 2.6 0 0 1 2.6 2.6C8.600 5.800 6 10.800 6 10.800S3.400 5.800 3.400 3.800A2.600 2.600 0 0 1 6 1.200z" fill="currentColor"/></svg></i>';
    all.forEach((one, n) => {
      const r = one.shown.getBoundingClientRect();
      if (!r.width && !r.height) return;
      const b = box("ov-thing " + (one.hand ? "ov-hand" : "ov-auto"), ...at(r));
      b.dataset.order = String(n + 1);
      b.insertAdjacentHTML("beforeend", `<i class="ov-ord${r.top - rect.top < 15 ? " in" : ""}">${one.hand ? PIN : ""}<b>${n + 1}</b></i>`);
    });
    const chosen = ed.selected && all.find((one) => one.el === ed.selected || one.el.contains(ed.selected));
    const focus = (pointed && all.find((one) => one.el === pointed)) || (ed.dragging ? null : chosen);
    if (!focus) return;
    // (a thing is its wrapper; a text's own padding is on the one element the wrapper holds: whichever has any)
    const spaced = (el) => { const c = getComputedStyle(el); return ["padding", "margin"].some((name) => ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(c[name + side]) > 0)); };
    const only = focus.shown.children.length === 1 ? focus.shown.firstElementChild : null;
    const subject = spaced(focus.shown) || !only || !spaced(only) ? focus.shown : only;
    const r = focus.shown.getBoundingClientRect(), style = getComputedStyle(subject);
    const sides = (name, tail = "") => ["Top", "Right", "Bottom", "Left"].map((side) => parseFloat(style[name + side + tail]) || 0);
    const margin = sides("margin"), padding = sides("padding"), line = sides("border", "Width");
    const [x, y, w, h] = at(subject.getBoundingClientRect());
    if (margin.some((m) => m > 0)) {
      const m = margin.map((v) => Math.max(0, v) * k);
      box("ov-mar", x - m[3], y - m[0], w + m[1] + m[3], h + m[0] + m[2]).style.borderWidth = m.map((v) => v + "px").join(" ");
    }
    if (padding.some(Boolean)) {
      const l = line.map((v) => v * k);
      box("ov-pad", x + l[3], y + l[0], w - l[1] - l[3], h - l[0] - l[2]).style.borderWidth = padding.map((v) => v * k + "px").join(" ");
    }
    // (as CSS writes them: one number when all four are the same, two for top and bottom, then left and right; else top, right, bottom, left)
    const said = (list) => { const n = list.map((v) => Math.round(v)); return n.every((v) => v === n[0]) ? String(n[0]) : n[0] === n[2] && n[1] === n[3] ? `${n[0]} ${n[1]}` : n.join(" "); };
    const words = `${all.indexOf(focus) + 1} · ${Math.round(r.width / k)} × ${Math.round(r.height / k)}` + (padding.some(Boolean) ? ` · padding ${said(padding)}` : " · no padding") + (margin.some(Boolean) ? ` · margin ${said(margin)}` : "");
    const tag = box("ov-size " + (focus.hand ? "ov-hand" : "ov-auto"), ...at(r), words).firstChild;
    // (above the thing; inside its top where there is no room above, or under it for a thing at the slide's top edge)
    const t = tag.getBoundingClientRect(), bounds = layer.getBoundingClientRect();
    if (t.top < bounds.top) tag.className = r.height > 3 * t.height ? "at-in" : "at-below";
    if (t.right > bounds.right) tag.style.left = Math.min(0, bounds.right - t.right - 2) + "px";
  }
  const dragDrawers = [];
  const schedule = () => { follow(); if ((on || (layer && !layer.hidden) || document.documentElement.classList.contains("edit-dragging")) && !frame) frame = requestAnimationFrame(draw); };

  // On or off, by the key, the menu, the bar's button or the Layout panel's switch. With the panel closed it is
  // remembered; with it open it holds until the panel closes (the panel's own switch is remembered apart: setOutlines).
  function toggle(force) {
    follow();
    on = force === undefined ? !on : Boolean(force);
    if (!inPanel) { own = on; core.choose(KEY, own); }
    mark();
    if (on) schedule(); else if (layer) { layer.hidden = true; layer.replaceChildren(); }
    if (inPanel && window.SlideLayoutPanel) window.SlideLayoutPanel.draw(); // (its legend's switch says the same)
  }

  function start() {
    layer = core.h("div", { className: "edit-ui ov-layer", hidden: true, "aria-hidden": "true" });
    document.body.append(layer);
    // The button, beside the bar's other views (before its free room).
    const bar = document.querySelector(".edit-bar");
    button = core.h("button", { type: "button", className: "tb ov-button", "data-tool": "layout-overlay", "aria-label": "Outlines",
      title: `Outlines: what the layout places and what is placed by hand, the layout's areas, margins and gaps, and the padding of the thing pointed at; only here, never when presenting (${core.keys.label("editor.layout-overlay")})` });
    button.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 1.6"><rect x="2.5" y="3.5" width="15" height="13" rx="1"/><rect x="5" y="6" width="5" height="8"/><rect x="12" y="6" width="3" height="4"/></svg>';
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => toggle());
    if (bar) { const gap = bar.querySelector(".tb-gap"); if (gap) gap.before(button); else bar.append(button); }
    document.addEventListener("keydown", (event) => {
      if (core.keys.is(event, "editor.layout-overlay")) { event.preventDefault(); event.stopPropagation(); toggle(); }
    }, true);
    // Drawn again after every change of the slide, a move, typing, a resize of the window, another slide.
    const api = editor();
    if (api && api.onRefresh) api.onRefresh(schedule);
    if (window.Reveal) { window.Reveal.on("slidechanged", schedule); window.Reveal.on("resize", schedule); }
    addEventListener("resize", schedule);
    // While something is dragged (the editor marks the page edit-dragging), drawn again at most once
    // a frame, so the outlines move with it; and once more when it is let go.
    document.addEventListener("pointermove", () => { if (document.documentElement.classList.contains("edit-dragging")) schedule(); }, { capture: true, passive: true });
    document.addEventListener("pointerup", schedule, { capture: true, passive: true });
    // The thing under the pointer (a mouse or a pen; a finger points at nothing until it selects).
    document.addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch" || !layer || !on) { if (pointed) { pointed = null; schedule(); } return; }
      const hit = event.target && event.target.closest ? kinds().find((one) => one.shown.contains(event.target)) : null;
      if ((hit ? hit.el : null) !== pointed) { pointed = hit ? hit.el : null; schedule(); }
    }, { capture: true, passive: true });
    new MutationObserver(schedule).observe(document.querySelector(".reveal") || document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["style", "class"] });
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    own = remembered();
    if (own) { on = true; mark(); }
    schedule();
    // (switched in another window, or in the file; Details too)
    core.onPrefs(() => { if (remembered() !== own) { own = remembered(); if (!inPanel) { on = own; mark(); if (!on && layer) { layer.hidden = true; layer.replaceChildren(); } } } schedule(); });
  }

  // onDrag(fn): smart guides (core 5) draw into the faint layer while a thing is dragged or resized.
  // redraw: after an animation (a glide changes no attribute, so the observers miss its end).
  window.SlideOverlay = { start, toggle, on: () => on, onDrag: (fn) => dragDrawers.push(fn), redraw: () => schedule(),
    // Details (element names, the elements inside a thing, the text's lines), for the menu and the Layout panel's legend.
    details, setDetails(show) { core.choose(DETAILS, !!show); schedule(); },
    // The Layout panel's own switch: on or off now, and whether the panel turns Outlines on when it next opens.
    setOutlines(show) { core.choose(VIEW, !!show); toggle(!!show); },
    kinds };
})();
