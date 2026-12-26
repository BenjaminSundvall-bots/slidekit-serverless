// coach.js: the help as coach marks (ROADMAP 0.2, core 7), on every page: the library page, the
// editor, the Presenter view and Read. ? (F1 in the editor, Help → What is where) dims the page,
// outlines its main areas a few at a time and names each with a short line and an arrow; Next (or
// Enter, →, a click) steps through them. Typing, or "All keys", turns the card into a list of the
// page's keys as the preferences bind them, searched as one types, with a link to Preferences → Keys.
// Esc takes away one layer at a time: the search's text, the list, then the coach marks.
//
// A page says what it has with SlideCore.coach.guide(mode, guide) (core.js), where guide is
//   { title: "The editor", steps: [[area, …], …], keys: () => [{ group, keys, what }, …] }
// and an area is { at: "a CSS selector" or a function giving the element, say: "a short line" }. A step
// may be a page grouped by task, { title: "Editing a slide", areas: [area, …] }: the card names the task
// and shows "2 of 4" with a dot per page (a click on one goes there), Back and Next.
// An area whose element is missing or not shown is left out, and so is a step left empty.
// point(target, say, options) outlines one area alone with its line: 0.18 The Journey's hints use it.
//
// Never on the audience's screen: only the pages above ask for it (not ?audience, ?single, or the
// talk shown), and nothing of it is sent to another window. This file is loaded on first use by
// SlideCore.coach; an exported file has it inline. Styles: core/coach.css.
(() => {
  const core = window.SlideCore;
  const h = core.h;
  const SVG = "http://www.w3.org/2000/svg";
  const svgEl = (tag, attrs) => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v); return el; };
  const PAD = 5; // room between an area and its outline
  const GAP = 34; // from an outline to its label: the arrow's length, roughly

  let now = null; // what is open: { root, svg, layer, card, guide, step, steps, view, query, single, done, back }

  // ---------------------------------------------------------------- areas
  function elementOf(area) {
    try { return typeof area.at === "function" ? area.at() : area.at instanceof Element ? area.at : document.querySelector(area.at); } catch (error) { return null; }
  }
  // The area's box on screen, cut to the window; null when it is not shown.
  function boxOf(area) {
    const el = elementOf(area);
    if (!el) return null;
    if (el instanceof Element) { // (else a box of several, from SlideCore.coach.span)
      if (!el.isConnected || el.closest("[hidden]")) return null;
      if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return null;
    }
    const r = el.getBoundingClientRect();
    const left = Math.max(2, r.left), top = Math.max(2, r.top);
    const right = Math.min(innerWidth - 2, r.right), bottom = Math.min(innerHeight - 2, r.bottom);
    if (right - left < 6 || bottom - top < 6) return null;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  const grow = (b, d) => ({ left: b.left - d, top: b.top - d, right: b.right + d, bottom: b.bottom + d, width: b.width + 2 * d, height: b.height + 2 * d });
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const inView = (b) => b.left >= 6 && b.top >= 6 && b.right <= innerWidth - 6 && b.bottom <= innerHeight - 6;
  // A step is a list of areas, or a page grouped by task: { title: "Editing a slide", areas: [...] }.
  const pageOf = (step) => (Array.isArray(step) ? { title: "", areas: step } : { title: step.title || "", areas: step.areas || [] });
  const shown = (steps) => steps.map(pageOf).map((p) => ({ title: p.title, areas: p.areas.filter((a) => boxOf(a)) })).filter((p) => p.areas.length);
  const areasNow = () => (now.steps[now.step] ? now.steps[now.step].areas : []);

  // ---------------------------------------------------------------- drawing
  // The dim with a hole per area, an outline round each, and a label with an arrow to it. Labels
  // go below, above, right or left of their area, wherever they fit without covering another area
  // or label; a large area (the slide) takes its label inside, near its top.
  function draw(areas) {
    const { svg, layer } = now;
    layer.replaceChildren();
    const holes = [];
    for (const area of areas) { const b = boxOf(area); if (b) holes.push({ area, box: grow(b, PAD) }); }
    const mask = svgEl("mask", { id: "coach-holes" });
    mask.append(svgEl("rect", { x: 0, y: 0, width: innerWidth, height: innerHeight, fill: "white" }));
    for (const { box } of holes) mask.append(svgEl("rect", { x: box.left, y: box.top, width: box.width, height: box.height, rx: 8, fill: "black" }));
    const defs = svgEl("defs");
    const head = svgEl("marker", { id: "coach-head", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" });
    head.append(svgEl("path", { d: "M0 0L10 5L0 10z", class: "coach-head" }));
    defs.append(mask, head);
    svg.replaceChildren(defs, svgEl("rect", { x: 0, y: 0, width: innerWidth, height: innerHeight, class: "coach-dim", mask: "url(#coach-holes)" }));
    for (const { box } of holes) svg.append(svgEl("rect", { x: box.left, y: box.top, width: box.width, height: box.height, rx: 8, class: "coach-ring" }));
    const placed = [];
    for (const { area, box } of holes) {
      const label = h("div", { className: "coach-label" }, area.say);
      layer.append(label);
      const w = label.offsetWidth, hgt = label.offsetHeight;
      const cx = Math.max(8, Math.min(innerWidth - w - 8, (box.left + box.right) / 2 - w / 2));
      const cy = Math.max(8, Math.min(innerHeight - hgt - 8, (box.top + box.bottom) / 2 - hgt / 2));
      const at = (x, y, side) => ({ left: x, top: y, right: x + w, bottom: y + hgt, width: w, height: hgt, side });
      const big = box.width > innerWidth * 0.45 && box.height > innerHeight * 0.4;
      // Each side near first, then further out (a longer arrow) past what is in the way.
      const tries = [];
      for (const d of [GAP, GAP + 44, GAP + 100]) {
        tries.push(at(cx, box.bottom + d, "below"), at(cx, box.top - d - hgt, "above"), at(box.right + d, cy, "right"), at(box.left - d - w, cy, "left"));
      }
      const inside = at(cx, box.top + Math.min(box.height / 4, 90), "inside");
      if (big) tries.unshift(inside); else tries.push(inside);
      const onLabels = (t) => placed.reduce((s, p) => s + overlap(t, grow(p, 6)), 0);
      const clash = (t) => onLabels(t) + holes.reduce((s, o) => s + (o.box === box && t.side === "inside" ? 0 : overlap(t, o.box)), 0);
      // Where nothing is free: over another area rather than over another label.
      const fit = tries.find((t) => inView(t) && clash(t) === 0)
        || tries.filter((t) => inView(t) && onLabels(t) === 0).sort((a, b) => clash(a) - clash(b))[0]
        || tries.filter(inView).sort((a, b) => clash(a) - clash(b))[0] || tries[tries.length - 1];
      label.style.left = fit.left + "px";
      label.style.top = fit.top + "px";
      label.dataset.side = fit.side;
      placed.push(fit);
      if (fit.side !== "inside") svg.append(arrow(fit, box));
    }
    now.placed = placed;
    now.holes = holes.map((x) => x.box);
  }
  // From the label's edge nearest the area to the area's outline.
  function arrow(label, box) {
    const mid = (a, b) => (a + b) / 2;
    const clamp = (v, a, b) => Math.max(a + 10, Math.min(b - 10, v));
    let from, to;
    if (label.side === "below") { const x = clamp(mid(label.left, label.right), box.left, box.right); from = [mid(label.left, label.right), label.top]; to = [x, box.bottom + 2]; }
    else if (label.side === "above") { const x = clamp(mid(label.left, label.right), box.left, box.right); from = [mid(label.left, label.right), label.bottom]; to = [x, box.top - 2]; }
    else if (label.side === "right") { const y = clamp(mid(label.top, label.bottom), box.top, box.bottom); from = [label.left, mid(label.top, label.bottom)]; to = [box.right + 2, y]; }
    else { const y = clamp(mid(label.top, label.bottom), box.top, box.bottom); from = [label.right, mid(label.top, label.bottom)]; to = [box.left - 2, y]; }
    return svgEl("line", { x1: from[0], y1: from[1], x2: to[0], y2: to[1], class: "coach-arrow", "marker-end": "url(#coach-head)" });
  }
  // The card: at the bottom in the middle, or wherever it covers the least of what is outlined.
  function placeCard() {
    const { card } = now;
    card.style.left = card.style.top = "";
    if (now.view === "keys") { card.dataset.place = "middle"; return; }
    const w = card.offsetWidth, hgt = card.offsetHeight;
    const x = (innerWidth - w) / 2;
    const spots = [[x, innerHeight - hgt - 24], [x, 24], [x, (innerHeight - hgt) / 2], [24, innerHeight - hgt - 24], [innerWidth - w - 24, innerHeight - hgt - 24]];
    const cost = ([l, t]) => { const r = { left: l, top: t, right: l + w, bottom: t + hgt }; return [...now.holes, ...now.placed].reduce((s, b) => s + overlap(r, b), 0); };
    const best = spots.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    card.dataset.place = "free";
    card.style.left = Math.max(8, best[0]) + "px";
    card.style.top = Math.max(8, best[1]) + "px";
  }

  // ---------------------------------------------------------------- the card
  function button(text, title, run, className) {
    const b = h("button", { type: "button", className: "coach-b" + (className ? " " + className : ""), title: title || "" }, text);
    b.addEventListener("click", (event) => { event.stopPropagation(); run(); });
    return b;
  }
  function drawCard() {
    const { card, guide } = now;
    if (now.single) {
      card.replaceChildren(button(now.single.done || "Got it", "", () => close(), "primary"));
      return;
    }
    const keysView = now.view === "keys";
    const search = h("input", { type: "search", className: "coach-search", placeholder: "Search the keys", value: now.query, spellcheck: false });
    search.setAttribute("aria-label", "Search the keys");
    search.addEventListener("input", () => { now.query = search.value; if (now.view !== "keys") show("keys"); else drawKeys(); });
    const page = keysView ? null : now.steps[now.step];
    const head = h("div", { className: "coach-head" },
      h("b", {}, keysView ? `Keys: ${guide.title}` : guide.title),
      h("span", { className: "coach-gap" }), button("✕", "Close (Esc)", () => close(), "coach-x"));
    // The page's task in words, and where it stands: "2 of 4" and a dot per page (a click goes there).
    const count = keysView || !now.steps.length ? null : h("div", { className: "coach-pages" },
      h("span", { className: "coach-task" }, page && page.title ? page.title : ""),
      h("span", { className: "coach-gap" }),
      now.steps.length > 1 ? h("span", { className: "coach-dots", role: "group" }, ...now.steps.map((p, k) => {
        const dot = button("", `Page ${k + 1}${p.title ? ": " + p.title : ""}`, () => { now.step = k; show("tour"); }, "coach-dot" + (k === now.step ? " on" : ""));
        dot.setAttribute("aria-label", `Page ${k + 1} of ${now.steps.length}${p.title ? ": " + p.title : ""}`);
        if (k === now.step) dot.setAttribute("aria-current", "step");
        dot.tabIndex = -1;
        return dot;
      })) : null,
      h("span", { className: "coach-count" }, `${now.step + 1} of ${now.steps.length}`));
    const prefsLink = window.SLIDE_DECK ? null : button("Change keys in Preferences", "Preferences → Keys: any key can be changed", () => toPrefs(), "coach-link");
    const last = now.step >= now.steps.length - 1;
    // Back is always there (greyed on the first page), so Next never moves under the pointer.
    const back = button("Back", "The page before (←)", () => go(-1));
    back.disabled = now.step === 0;
    const nav = keysView
      ? h("div", { className: "coach-nav" }, prefsLink, h("span", { className: "coach-gap" }),
        now.steps.length ? button("What is where", "Back to the outlined areas", () => show("tour")) : null)
      : h("div", { className: "coach-nav" }, button("All keys", "The keys of this page, searched as you type", () => show("keys")), h("span", { className: "coach-gap" }),
        now.steps.length > 1 ? back : null,
        button(last ? "Done" : "Next", last ? "Close (Enter)" : "The next page (Enter or →)", () => go(1), "primary"));
    const list = keysView ? h("div", { className: "coach-keys", role: "list" }) : null;
    card.replaceChildren(...[head, count, search, list, nav].filter(Boolean));
    card.classList.toggle("keys", keysView);
    now.search = search;
    now.list = list;
    if (keysView) drawKeys();
  }
  const norm = (s) => String(s || "").toLowerCase();
  function drawKeys() {
    const { list, guide } = now;
    if (!list) return;
    const words = norm(now.query).split(/\s+/).filter(Boolean);
    const rows = (guide.keys ? guide.keys() : []).filter((r) => r && r.keys && r.what);
    const hits = rows.filter((r) => words.every((w) => norm(`${r.group} ${r.what} ${r.keys}`).includes(w)));
    list.replaceChildren();
    let group = null;
    for (const r of hits) {
      if ((r.group || "") !== group) { group = r.group || ""; if (group) list.append(h("div", { className: "coach-group" }, group)); }
      const row = h("div", { className: "coach-row", role: "listitem" }, h("span", {}, r.what), h("kbd", {}, r.keys));
      list.append(row);
    }
    if (!hits.length) list.append(h("p", { className: "coach-none" }, rows.length ? `No key for "${now.query}".` : "This page has no keys of its own."));
  }
  function toPrefs() {
    const cog = [...document.querySelectorAll(".ui-cog")].find((b) => b.offsetParent);
    close();
    core.openPrefs(cog || null).then(() => { if (window.SlidePrefs && window.SlidePrefs.tab) window.SlidePrefs.tab("keys"); });
  }

  // ---------------------------------------------------------------- opening, stepping, closing
  function show(view) {
    now.view = view;
    drawCard();
    if (view === "keys") { draw([]); now.search.focus(); now.search.setSelectionRange(now.query.length, now.query.length); }
    else { draw(areasNow()); now.card.querySelector(".coach-b.primary").focus({ preventScroll: true }); }
    placeCard();
  }
  function go(by) {
    if (now.view === "keys") return;
    const to = now.step + by;
    if (to >= now.steps.length) { close(); return; }
    now.step = Math.max(0, to);
    show("tour");
  }
  function build(dim) {
    const root = h("div", { className: "coach" + (dim ? "" : " quiet"), role: "dialog" });
    root.setAttribute("aria-modal", dim ? "true" : "false");
    const svg = svgEl("svg", { class: "coach-svg", width: "100%", height: "100%" });
    const layer = h("div", { className: "coach-layer" });
    const card = h("div", { className: "coach-card", tabIndex: -1 });
    root.append(svg, layer, card);
    return { root, svg, layer, card };
  }
  function listen() {
    window.addEventListener("keydown", keys, true);
    window.addEventListener("resize", redraw);
    document.addEventListener("scroll", redraw, true);
  }
  function open(guide, options) {
    options = options || {};
    if (now) close();
    if (!guide) return;
    const steps = shown(guide.steps || []);
    now = { ...build(true), guide, steps, step: 0, view: options.keys || !steps.length ? "keys" : "tour", query: options.query || "", back: document.activeElement };
    now.entry = now.view;
    now.root.setAttribute("aria-label", guide.title);
    now.root.addEventListener("click", (event) => { if (!now.card.contains(event.target) && !now.single && now.view === "tour") go(1); });
    document.body.append(now.root);
    listen();
    show(now.view);
  }
  // One area alone, with its line and a Got it button; {dim: false} leaves the page as it is
  // around it (a quiet hint), {done: "OK"} names the button, {onClose} is told when it goes.
  function point(target, say, options) {
    options = options || {};
    if (now) close();
    const area = { at: target, say };
    if (!boxOf(area)) return false;
    now = { ...build(options.dim !== false), guide: { title: "" }, steps: [{ title: "", areas: [area] }], step: 0, view: "tour", query: "", single: options, back: document.activeElement };
    if (options.dim === false) now.root.classList.add("quiet");
    now.root.setAttribute("aria-label", say);
    document.body.append(now.root);
    listen();
    drawCard();
    draw([area]);
    placeCard();
    if (options.dim !== false) now.card.querySelector(".coach-b").focus({ preventScroll: true });
    return true;
  }
  function close() {
    if (!now) return;
    const was = now;
    now = null;
    was.root.remove();
    window.removeEventListener("keydown", keys, true);
    window.removeEventListener("resize", redraw);
    document.removeEventListener("scroll", redraw, true);
    if (was.back && was.back.isConnected && was.back.focus) was.back.focus({ preventScroll: true });
    if (was.single && was.single.onClose) was.single.onClose();
  }
  let pending = 0;
  function redraw() {
    if (!now || pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (!now) return;
      if (now.view === "keys") draw([]); else draw(areasNow());
      placeCard();
    });
  }
  // While it is open every key is the coach's; the page's own wait (Esc in particular). A quiet hint
  // takes only Esc.
  function keys(event) {
    if (!now) return;
    if (event.target.closest && event.target.closest(".prefs-pop")) return;
    const quiet = now.single && now.single.dim === false;
    if (quiet && event.key !== "Escape") return;
    const take = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    const inSearch = event.target === now.search;
    if (event.key === "Escape") {
      take();
      if (inSearch && now.query) { now.query = ""; now.search.value = ""; drawKeys(); return; }
      if (now.view === "keys" && now.entry === "tour") { show("tour"); return; }
      close();
      return;
    }
    if (event.key === "Tab") { event.stopImmediatePropagation(); trap(event); return; }
    if (inSearch) { event.stopImmediatePropagation(); return; } // typing in the search: the input's own
    if (now.single) { if (event.key === "Enter") { take(); close(); } else take(); return; }
    const help = event.key === "?" || event.key === "F1";
    if (help) { take(); close(); return; }
    if (event.target.closest && event.target.closest(".coach-card button") && (event.key === "Enter" || event.key === " ")) { event.stopImmediatePropagation(); return; }
    if (event.key === "ArrowRight" || event.key === "Enter" || event.key === "PageDown") { take(); go(1); return; }
    if (event.key === "ArrowLeft" || event.key === "PageUp") { take(); go(-1); return; }
    // A letter or digit starts a search of the keys.
    if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
      take();
      now.query += event.key;
      show("keys");
      return;
    }
    take();
  }
  // Tab stays in the card.
  function trap(event) {
    const stops = [...now.card.querySelectorAll("button, input")].filter((b) => b.offsetParent);
    if (!stops.length) { event.preventDefault(); return; }
    const k = stops.indexOf(document.activeElement);
    event.preventDefault();
    stops[(k + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
  }

  window.SlideCoach = { open, point, close, isOpen: () => !!now,
    // For the checks (tests/coach-check.py): what is shown now.
    state: () => (now ? { view: now.view, step: now.step, steps: now.steps.length, pages: now.steps.map((p) => p.title), labels: [...now.layer.querySelectorAll(".coach-label")].map((l) => l.textContent),
      rings: now.svg.querySelectorAll(".coach-ring").length, rows: now.list ? now.list.querySelectorAll(".coach-row").length : 0, query: now.query } : null) };
})();
