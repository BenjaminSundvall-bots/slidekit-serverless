// areas.js: line up with the layout (the tool sweep's idea 4) and smart guides (0.2 core 5).
//
// Put in the layout's area: the selected things go into one of the layout's areas (the left column,
// the picture area, the title) in one click, from Arrange → Put in the layout's area or the floating
// toolbar's Area. They become placed by the layout (Auto) at the place in the file that the layout
// gives that area, so they follow when the layout or the theme moves its areas. Several things put
// into one area (a column too) stand one after the other in it, in their order, each its own thing
// in the area's <div data-area> (2026-12-10: no wrapping <div>, which format 2.0 refuses); a slide
// whose file has no areas yet gets them first, each thing keeping the area it is drawn in. One
// step, one Ctrl+Z.
// Pointing at an area in the floating toolbar's menu shows where the thing will land.
//
// Smart guides (Benjamin, 2026-12-03; drawn as Figma's since 2026-12-11): while a thing is moved or resized by hand
// it snaps to the edges and middles of other things and of the slide (editor.js snapLines), and to equal gaps
// (gaps()), and while resizing to another thing's width or height (sizes()). What it snapped to is drawn in one
// colour (--edit-guide): a thin line from it to what it lines up with, an x at each point that lines up, that
// thing outlined lightly (the slide's lines, and an area's edge an Auto thing's side reaches, span the slide or
// the area); equal gaps marked with their size; while resizing a W × H pill under it. The distances to its
// neighbours show only while Alt is held (alone: Alt+click and Alt+drag are a plain click and drag), or always
// with Preferences → Show distances while dragging (editor.show-distances). The layout's areas show only while an
// Auto thing moves among the layout's places (overlay.js). View → Snap to guides (editor.snap) turns the snapping
// off, Ctrl held while dragging for that moment. Drawn through the layout overlay's drag hook (SlideOverlay.onDrag)
// in its layer, so nothing reaches the slide's file. Preferences → Smart guides turns the lines and marks off.
window.SlideAreas = (() => {
  const core = window.SlideCore;
  const host = () => (window.SlideEditor && window.SlideEditor.host) || null;
  const internal = () => window.SlideEditor && window.SlideEditor.internal;
  const h = core.h;
  core.load("/editor/areas.css");
  const guidesOn = () => core.pref("editor.smart-guides", true) !== false;
  // The distances to the neighbours: while Alt is held alone (`alt`, below), or always with the preference.
  let alt = false;
  const measuring = () => alt || core.pref("editor.show-distances", false) === true;

  // ------------------------------------------------------------------ the layout's areas
  const named = (name) => `Area ${name}`;
  const cache = {};
  let looks;
  // The layout's places from its file (x, y, w, h in slide px), fetched once per layout.
  function slotsOf(name) {
    if (window.SLIDE_LOOKS !== looks) { looks = window.SLIDE_LOOKS; for (const key of Object.keys(cache)) delete cache[key]; }
    if (cache[name] === undefined) {
      cache[name] = null;
      core.get(`/api/look?kind=layout&name=${encodeURIComponent(name)}`)
        .then((answer) => { cache[name] = ((answer && answer.data) || {}).slots || []; })
        .catch(() => { cache[name] = []; });
    }
    return cache[name] || [];
  }
  const layoutNow = () => { const ed = host(); return (ed && ed.layoutNow && ed.layoutNow()) || "plain"; };
  const placed = (s) => [s.x, s.y, s.w, s.h].every((v) => typeof v === "number");
  const places = () => slotsOf(layoutNow()).filter(placed);
  // The slide's areas, in the layout's order.
  const areaNames = () => (((window.SLIDE_LOOKS || {}).layouts || []).find((l) => l.name === layoutNow()) || {}).slots || [];

  // ------------------------------------------------------------------ Put in the layout's area
  const chosen = () => { const ed = host(); return ed ? [ed.selected, ...ed.also].filter(Boolean) : []; };
  const inOrder = (els) => els.slice().sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  // Why the selection cannot go into an area, or "" when it can.
  function blocked(els) {
    const ed = host();
    if (!ed || !els.length) return "Select something on the slide first.";
    if (ed.focus && ed.focus() !== "slide") return "Only the slide's things go into the layout's areas.";
    const kit = ed.areaKit;
    for (const el of els) {
      const shown = ed.liveOf(el);
      if (el.parentNode !== kit.content() || !shown || !shown.parentElement || !shown.parentElement.classList.contains("slide-body")) return "Only things placed on the slide itself go into the layout's areas, not things inside a group or a box.";
    }
    return "";
  }
  // Where `shown` could stand in the flow, measured as the layout places it (its own place by hand
  // set aside for the measuring, then put back): the first place of each area, its home marked.
  function placesFor(shown) {
    const kit = host().areaKit, was = shown.getAttribute("style"), el = host().sourceOf(shown);
    for (const name of Object.keys(el ? kit.unplaced(el) : { position: 1, left: 1, top: 1, width: 1, height: 1, "z-index": 1 })) shown.style.removeProperty(name);
    let found = [];
    try { found = kit.slotsFor(shown); } finally { if (was === null) shown.removeAttribute("style"); else shown.setAttribute("style", was); kit.reflow(); }
    return found;
  }
  // The place for `shown` in area `name`: where it is now if that is in the area, else the one nearest it.
  function landing(found, name, near) {
    const mine = found.filter((slot) => slot.name === name);
    if (!mine.length) return null;
    const home = mine.find((slot) => slot.home);
    if (home) return home;
    const d = (slot) => Math.hypot(slot.r.x + slot.r.w / 2 - near.x, slot.r.y + slot.r.h / 2 - near.y);
    return mine.reduce((best, slot) => (d(slot) < d(best) ? slot : best));
  }
  // The areas offered for what is selected: [{ name, label, can, now }]. An area is offered when
  // each of the selected things could stand in it; several go into it one after the other.
  function offered() {
    const ed = host(), els = inOrder(chosen());
    const names = areaNames();
    if (!names.length || blocked(els)) return names.map((name) => ({ name, label: named(name), can: false, now: false }));
    const found = els.map((el) => placesFor(ed.liveOf(el)));
    const home = found[0].find((slot) => slot.home);
    const many = els.length > 1;
    return names.map((name) => ({
      name, label: named(name),
      can: found.every((places) => places.some((slot) => slot.name === name)),
      now: !many && !ed.lifted(els[0]) && !!home && home.name === name,
    }));
  }
  // Cheap, for greying the commands (the areas themselves are measured when the menu opens).
  const can = () => !blocked(chosen()) && areaNames().length > 0;

  function putIn(name) {
    const ed = host(), kit = ed.areaKit, api = internal();
    if (ed.whenPictures(putIn, [name])) return true; // (measures: not before the slide's pictures are here, editor.js)
    if (ed.endText) ed.endText();
    let els = inOrder(chosen());
    const why = blocked(els);
    if (why) { ed.toast(why); return false; }
    const indexOf = (el) => [...el.getRootNode().querySelectorAll("*")].indexOf(el);
    const before = els.map(api.numberOf);
    const fail = (message) => { api.show(api.text()); api.selectMany(before); ed.toast(message); return false; };
    // Several things stand one after the other in the area, each its own thing: on a slide whose file has no areas the
    // layout decides a column by order alone (two columns: first left, second right), so the slide gets its areas first.
    if (els.length > 1) {
      els = kit.giveAreas(els);
      if (!els) return fail(`These cannot go in the ${named(name).toLowerCase()} together: this slide's layout has no areas the editor knows.`);
    }
    let last = null;
    for (const el of els) {
      const shown = ed.liveOf(el), r = ed.rectOf(shown), found = placesFor(shown);
      // The first where it lands nearest; each next one right after the one before it, so they keep their order.
      const to = last ? (found.some((slot) => slot.name === name) ? { ref: ed.liveOf(last).nextElementSibling, area: name } : null)
        : landing(found, name, { x: r.x + r.w / 2, y: r.y + r.h / 2 });
      if (!to) return fail(`${kindSaid(el)} cannot go in the ${named(name).toLowerCase()}: the layout has no place there it could stand.`);
      ed.setStyle(el, kit.unplaced(el));
      if (last) { last.after(el); if (to.area) el.setAttribute("data-in-area", to.area); } else kit.moveTo(el, to.ref, to.area);
      shown.parentElement.insertBefore(shown, to.ref); // (the page follows, so the next thing is measured beside it)
      if (to.area) shown.dataset.inArea = to.area;
      last = el;
    }
    // (Selected again by their places in the area: the file is written area by area, so their numbers may change.
    // Without areas the file keeps the tree's order, and a number in the tree is the one in the file.)
    const inArea = !!els[0].getAttribute("data-in-area");
    const spots = inArea ? els.map((el) => kit.flowIn(name).indexOf(el)) : els.map(indexOf);
    if (ed.commit(true) === false) { api.selectMany(before); ed.toast(`Already in the ${named(name).toLowerCase()}.`); return true; }
    api.selectMany(inArea ? spots.map((k) => api.numberOf(kit.flowIn(name)[k])) : spots);
    return true;
  }
  const kindSaid = (el) => (/^h[1-6]$/.test(el.localName) ? "A heading" : /^(img|figure|svg|picture)$/.test(el.localName) ? "A picture" : /^(ul|ol)$/.test(el.localName) ? "A list" : "This");

  // Where the selection would land, shown before the click (the editor's place outlines).
  function preview(name) {
    const ed = host(), els = inOrder(chosen());
    if (blocked(els)) return;
    const found = placesFor(ed.liveOf(els[0])), r = ed.rectOf(ed.liveOf(els[0]));
    const to = landing(found, name, { x: r.x + r.w / 2, y: r.y + r.h / 2 });
    if (to) { ed.areaKit.showSlots([to], to); previewing = true; }
  }
  let previewing = false;
  // (Only its own outlines: a drag between the layout's places shows the same kind.)
  function unpreview() { const ed = host(); if (previewing && ed && ed.areaKit) ed.areaKit.hideSlots(); previewing = false; }

  // The menu's entries, for Arrange → Put in the layout's area (menubar.js) and the floating toolbar's Area.
  function entries() {
    return offered().map((area) => ({
      id: "area-" + area.name, label: area.label, on: area.now, enabled: area.can,
      run: () => { unpreview(); putIn(area.name); }, preview: () => preview(area.name),
    }));
  }

  // ------------------------------------------------------------------ smart guides
  // The other things on the slide (not what is being dragged), in slide px.
  function others(section, moving) {
    const ed = host(), body = section.querySelector(":scope > .slide-body");
    return [...section.children, ...(body ? body.children : [])]
      .filter((el) => el !== body && el.deckSrc !== undefined && !el.matches("aside, script, style, .notes") && !moving.some((m) => m === el || m.contains(el) || el.contains(m)))
      .map((el) => ed.rectOf(el)).filter((r) => r.w > 0 && r.h > 0);
  }
  const box = (rs) => { const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y)); return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y }; };
  const across = (a, b) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0; // side by side (share some height)
  const above = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0; // one over the other (share some width)
  // Turns the horizontal case into the vertical one and back.
  const flip = (r) => ({ x: r.y, y: r.x, w: r.h, h: r.w });

  // Equal spacing along x for `r` among `os`: its neighbours left and right in its row, and their own neighbours.
  function neighbours(r, os) {
    const row = os.filter((o) => across(o, r));
    const mid = r.x + r.w / 2;
    const L = row.filter((o) => o.x + o.w / 2 < mid).sort((a, b) => b.x + b.w - (a.x + a.w))[0] || null;
    const R = row.filter((o) => o.x + o.w / 2 >= mid).sort((a, b) => a.x - b.x)[0] || null;
    const LL = L ? os.filter((o) => o !== L && across(o, L) && o.x + o.w <= L.x + 0.5).sort((a, b) => b.x + b.w - (a.x + a.w))[0] || null : null;
    const RR = R ? os.filter((o) => o !== R && across(o, R) && o.x >= R.x + R.w - 0.5).sort((a, b) => a.x - b.x)[0] || null : null;
    return { L, R, LL, RR };
  }
  // Where r.x would make a gap equal to one beside it: [{ at, gaps: [[from, to, other]] }].
  function spacings(r, os) {
    const { L, R, LL, RR } = neighbours(r, os), out = [];
    if (L && R && R.x - (L.x + L.w) > r.w) out.push((L.x + L.w + R.x - r.w) / 2);
    if (L && LL && L.x - (LL.x + LL.w) > 0.5) out.push(L.x + L.w + (L.x - (LL.x + LL.w)));
    if (R && RR && RR.x - (R.x + R.w) > 0.5) out.push(R.x - (RR.x - (R.x + R.w)) - r.w);
    return out;
  }
  // The shift that gives `r` equal spacing, on the directions allowed: { x, y } or null (editor.js's drag asks).
  function gaps(r, freeX, freeY) {
    const ed = host();
    if (!guidesOn() || !ed || !ed.slideShown()) return null;
    const moving = [ed.selected, ...ed.also].filter(Boolean).map(ed.liveOf).filter(Boolean);
    const os = others(ed.slideShown(), moving), reach = ed.areaKit.SNAP;
    const best = (at, now) => at.reduce((b, v) => (Math.abs(v - now) <= reach && (b === null || Math.abs(v - now) < Math.abs(b)) ? v - now : b), null);
    const dx = freeX ? best(spacings(r, os), r.x) : null;
    const dy = freeY ? best(spacings(flip(r), os.map(flip)), r.y) : null;
    return dx === null && dy === null ? null : { x: dx || 0, y: dy || 0 };
  }
  // More lines to snap to (editor.js snapLines). The layout's areas were among them until 2026-12-03: a thing
  // placed by hand now snaps to other things and the slide only (Benjamin); the areas show while an Auto thing moves among the layout's places.
  function lines() {}
  // While resizing: the widths and heights of the other things, to snap a size to and mark as equal.
  function sizes(moving) {
    const ed = host();
    if (!guidesOn() || !ed || !ed.slideShown()) return { ws: [], hs: [] };
    const os = others(ed.slideShown(), moving);
    return { ws: os.map((o) => o.w), hs: os.map((o) => o.h) };
  }

  // add(cls, x, y, w, h, label): a mark in `layer` (slide px scaled by k), with its words; for the guides and the measures.
  // (On whole px of the page, where the layer itself may start between two (`at`, its box on the page): a 1 px line is
  // never spread faint over two.)
  const marker = (layer, k, at) => (cls, x, y, w, hgt, label) => {
    const made = h("div", { className: cls }, label ? h("span", {}, label) : null);
    const left = Math.round(at.left + x * k), top = Math.round(at.top + y * k);
    Object.assign(made.style, { left: left - at.left + "px", top: top - at.top + "px", width: Math.max(0, Math.round(at.left + (x + w) * k) - left) + "px", height: Math.max(0, Math.round(at.top + (y + hgt) * k) - top) + "px" });
    layer.append(made);
    return made;
  };
  // Drawn each frame of a drag into the overlay's layer (SlideOverlay.onDrag).
  function draw({ layer, k, rect }) {
    const ed = host(), kind = (ed && ed.dragging) || "";
    // Moved or resized by hand (a drag through the layout's places is "flow": its places show instead).
    const resizing = /^(n|s|e|w|ne|nw|se|sw)$/.test(kind);
    if (!ed || !(/^(move|many)$/.test(kind) || resizing)) return;
    const section = ed.slideShown(), moving = [ed.selected, ...ed.also].filter(Boolean).map(ed.liveOf).filter(Boolean);
    if (!section || !moving.length) return;
    const M = box(moving.map(ed.rectOf)), os = others(section, moving), W = ed.areaKit.W, H = ed.areaKit.H;
    const add = marker(layer, k, rect), full = measuring();
    const sameW = resizing && full ? os.filter((o) => Math.abs(o.w - M.w) < 0.75) : [], sameH = resizing && full ? os.filter((o) => Math.abs(o.h - M.h) < 0.75) : [];
    // (under the Manual and Auto buttons under the selection, when they show)
    const buttons = document.querySelector(".edit-box:not(.also) .edit-mode");
    const under = buttons && buttons.offsetParent ? (buttons.getBoundingClientRect().bottom - rect.top) / k - (M.y + M.h) : 0;
    if (resizing) sizePill(add, M, H, k, Math.max(0, under * k) + (sameW.length ? 22 : 0));
    const gapped = new Set();
    if (guidesOn()) {
      aligned(add, ed.guide, M, kind, resizing, W, H, k);
      if (!resizing) for (const side of [...gapMarks(add, M, os, false), ...gapMarks(add, flip(M), os.map(flip), true)]) gapped.add(side);
    }
    if (!full) return;
    // With Alt held, or the preference: equal sizes while resizing (a bar along it and along each thing as wide, or as tall),
    if (sameW.length) for (const r of [M, ...sameW]) add("ag-size h", r.x, r.y + r.h + 6, r.w, 0, String(Math.round(r.w)));
    if (sameH.length) for (const r of [M, ...sameH]) add("ag-size v", r.x + r.w + 6, r.y, 0, r.h, String(Math.round(r.h)));
    // and the distances to what is nearest on each side, where no equal gap says it already.
    paint(add, distances(M, os, W, H).filter((d) => !gapped.has(d.side)));
  }
  // While resizing: its size, W × H in slide px, in a pill centred under it (over it when the slide ends first).
  function sizePill(add, M, H, k, lower) {
    const below = M.y + M.h + (8 + lower) / k;
    const pill = add("ag-pill", M.x + M.w / 2, below + 18 / k <= H ? below : Math.max(0, M.y - 26 / k), 0, 0);
    pill.textContent = `${Math.round(M.w)} × ${Math.round(M.h)}`;
    pill.style.width = pill.style.height = "";
  }
  // The alignment guides (as Figma's): for each edge or middle of the dragged thing on a line the snapping matched (on a
  // move, each direction that snapped; resizing, the side the handle moves), a line along it from the thing to what it
  // lines up with, an x at each point on that line (a side's two ends, a middle's one), that thing outlined lightly. The
  // lines and whose each is are the snapping's own (editor.js snapLines); the slide's span the slide, and an area's edge an
  // Auto thing's side reached (Fill) spans the area.
  function aligned(add, g, M, kind, resizing, W, H, k) {
    if (!g) return;
    const crosses = new Set(), outlined = new Set();
    for (const axis of ["x", "y"]) {
      const v = axis === "x"; // (x: an up-and-down line at an x; y: a line across at a y)
      const at = (r) => (v ? [r.x, r.x + r.w / 2, r.x + r.w] : [r.y, r.y + r.h / 2, r.y + r.h]);
      const span = (r) => (v ? [r.y, r.y + r.h] : [r.x, r.x + r.w]);
      const point = (pos, along) => (v ? [pos, along] : [along, pos]);
      const cross = (pos, along) => { const [x, y] = point(pos, along), key = Math.round(x * 4) + "," + Math.round(y * 4); if (!crosses.has(key)) { crosses.add(key); add("ag-x", x, y, 0, 0); } };
      const outline = (r) => { if (!outlined.has(r)) { outlined.add(r); add("ag-target", r.x, r.y, r.w, r.h); } };
      // (a line on the slide's far edge drawn just inside it, where the layer still shows it)
      const line = (pos, lo, hi) => (v ? add("ag-line x", Math.min(pos, W - 1 / k), lo, 0, hi - lo) : add("ag-line y", lo, Math.min(pos, H - 1 / k), hi - lo, 0));
      const lines = g.lines && (v ? g.lines.xs : g.lines.ys);
      const moves = v ? (kind.includes("e") ? [2] : kind.includes("w") ? [0] : []) : (kind.includes("s") ? [2] : kind.includes("n") ? [0] : []);
      const which = !lines ? [] : resizing ? moves : g.hit && g.hit[axis] ? [0, 1, 2] : [];
      const mine = at(M);
      for (const j of which) {
        const pos = mine[j], hits = [];
        lines.forEach((value, i) => { if (Math.abs(value - pos) < 0.75) hits.push(i); });
        if (!hits.length) continue;
        const ends = (r, middle) => { const [a, b] = span(r); return middle ? [(a + b) / 2] : [a, b]; };
        const all = ends(M, j === 1);
        for (const i of hits) {
          const r = g.lines.of[Math.floor(i / 3)]; // (three lines a thing: its start, middle and end)
          if (r.slide) { all.push(0, v ? H : W); continue; }
          for (const along of ends(r, i % 3 === 1)) { all.push(along); cross(pos, along); }
          outline(r);
        }
        for (const along of ends(M, j === 1)) cross(pos, along);
        line(pos, Math.min(...all), Math.max(...all));
      }
      const edge = g.fill && g.fill[axis];
      if (edge !== null && edge !== undefined && g.area) {
        const [a, b] = span(g.area);
        line(edge, a, b);
        for (const along of span(M)) cross(edge, along);
        outline(g.area);
      }
    }
  }
  // Equal gaps beside r, each drawn with its size. Answers the sides of r a gap is drawn on.
  // (the equal spacing the snapping found, gaps() above; `flipped`: r and list turned, for a column)
  function gapMarks(add, r, list, flipped) {
    const { L, R, LL, RR } = neighbours(r, list);
    const gap = (a, b) => b.x - (a.x + a.w);
    const pairs = [];
    if (L && R && gap(L, r) > 0.5 && Math.abs(gap(L, r) - gap(r, R)) < 1) pairs.push([L, r], [r, R]);
    else if (L && LL && gap(L, r) > 0.5 && Math.abs(gap(L, r) - gap(LL, L)) < 1) pairs.push([LL, L], [L, r]);
    else if (R && RR && gap(r, R) > 0.5 && Math.abs(gap(r, R) - gap(R, RR)) < 1) pairs.push([r, R], [R, RR]);
    const sides = new Set();
    for (const [a, b] of pairs) {
      const from = a.x + a.w, to = b.x, mid = (Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2, said = String(Math.round(to - from));
      if (flipped) add("ag-gap v", mid, from, 0, to - from, said); else add("ag-gap h", from, mid, to - from, 0, said);
      if (b === r) sides.add(flipped ? "top" : "left");
      if (a === r) sides.add(flipped ? "bottom" : "right");
    }
    return sides;
  }

  // ------------------------------------------------------------------ distances (Figma's measures)
  // Benjamin (2026-12-04; only with Alt or the preference since 2026-12-11): thin lines with their
  // length in slide px go from each of its sides to the nearest thing on that side, else to the edge of
  // what holds it (a shape it lies on wholly), else to the slide's edge: a moment after a nudge, while Alt is
  // held (during a drag too), and with Preferences → Show distances while dragging on. With a thing selected and Alt
  // held (or the preference on), pointing at another thing shows them between the two; Alt alone, from the
  // selection all round. Nothing of it is in the file.
  // What a thing lies on wholly (the smallest), else the slide.
  function holder(M, os, W, H) {
    const holds = os.filter((o) => o.x <= M.x + 0.5 && o.y <= M.y + 0.5 && o.x + o.w >= M.x + M.w - 0.5 && o.y + o.h >= M.y + M.h - 0.5 && o.w * o.h > M.w * M.h + 1);
    return holds.sort((a, b) => a.w * a.h - b.w * b.h)[0] || { x: 0, y: 0, w: W, h: H };
  }
  // The four sides' measures: [{ side, x1, y1, x2, y2, length }] (a line along x or y, in slide px).
  function distances(M, os, W, H) {
    const out = [], hold = holder(M, os, W, H);
    const inside = os.filter((o) => o !== hold && o.x >= hold.x - 0.5 && o.y >= hold.y - 0.5 && o.x + o.w <= hold.x + hold.w + 0.5 && o.y + o.h <= hold.y + hold.h + 0.5);
    const midY = M.y + M.h / 2, midX = M.x + M.w / 2;
    const overlapY = (o) => (Math.max(M.y, o.y) + Math.min(M.y + M.h, o.y + o.h)) / 2;
    const overlapX = (o) => (Math.max(M.x, o.x) + Math.min(M.x + M.w, o.x + o.w)) / 2;
    const nearest = (list, key) => list.sort((a, b) => key(a) - key(b))[0] || null;
    const right = nearest(inside.filter((o) => across(o, M) && o.x >= M.x + M.w - 0.5), (o) => o.x);
    const left = nearest(inside.filter((o) => across(o, M) && o.x + o.w <= M.x + 0.5), (o) => -(o.x + o.w));
    const below = nearest(inside.filter((o) => above(o, M) && o.y >= M.y + M.h - 0.5), (o) => o.y);
    const over = nearest(inside.filter((o) => above(o, M) && o.y + o.h <= M.y + 0.5), (o) => -(o.y + o.h));
    const push = (side, x1, y1, x2, y2) => { const length = Math.abs(x2 - x1) + Math.abs(y2 - y1); if (length >= 0.5) out.push({ side, x1, y1, x2, y2, length }); };
    if (right) push("right", M.x + M.w, overlapY(right), right.x, overlapY(right)); else if (hold.x + hold.w > M.x + M.w) push("right", M.x + M.w, midY, hold.x + hold.w, midY);
    if (left) push("left", left.x + left.w, overlapY(left), M.x, overlapY(left)); else if (hold.x < M.x) push("left", hold.x, midY, M.x, midY);
    if (below) push("bottom", overlapX(below), M.y + M.h, overlapX(below), below.y); else if (hold.y + hold.h > M.y + M.h) push("bottom", midX, M.y + M.h, midX, hold.y + hold.h);
    if (over) push("top", overlapX(over), over.y + over.h, overlapX(over), M.y); else if (hold.y < M.y) push("top", midX, hold.y, midX, M.y);
    return out;
  }
  // Between the selection S and another thing T: inside one another, the four sides to the outer one's
  // edges; apart, the gap across and the gap down, with a dashed line along T's edge when it does not reach.
  function between(S, T) {
    const contains = (a, b) => a.x <= b.x + 0.5 && a.y <= b.y + 0.5 && a.x + a.w >= b.x + b.w - 0.5 && a.y + a.h >= b.y + b.h - 0.5;
    if (contains(T, S)) return distances(S, [T], 0, 0);
    if (contains(S, T)) return distances(T, [S], 0, 0);
    const out = [];
    const span = (lo1, hi1, lo2, hi2, own) => (Math.min(hi1, hi2) > Math.max(lo1, lo2) ? (Math.max(lo1, lo2) + Math.min(hi1, hi2)) / 2 : own);
    const y = span(S.y, S.y + S.h, T.y, T.y + T.h, S.y + S.h / 2), x = span(S.x, S.x + S.w, T.x, T.x + T.w, S.x + S.w / 2);
    const reach = (at, lo, hi) => (at < lo ? [at, lo] : at > hi ? [hi, at] : null);
    if (T.x >= S.x + S.w) out.push({ side: "right", x1: S.x + S.w, y1: y, x2: T.x, y2: y, length: T.x - S.x - S.w, dashed: reach(y, T.y, T.y + T.h) && { x: T.x, span: reach(y, T.y, T.y + T.h) } });
    if (T.x + T.w <= S.x) out.push({ side: "left", x1: T.x + T.w, y1: y, x2: S.x, y2: y, length: S.x - T.x - T.w, dashed: reach(y, T.y, T.y + T.h) && { x: T.x + T.w, span: reach(y, T.y, T.y + T.h) } });
    if (T.y >= S.y + S.h) out.push({ side: "bottom", x1: x, y1: S.y + S.h, x2: x, y2: T.y, length: T.y - S.y - S.h, dashed: reach(x, T.x, T.x + T.w) && { y: T.y, span: reach(x, T.x, T.x + T.w) } });
    if (T.y + T.h <= S.y) out.push({ side: "top", x1: x, y1: T.y + T.h, x2: x, y2: S.y, length: S.y - T.y - T.h, dashed: reach(x, T.x, T.x + T.w) && { y: T.y + T.h, span: reach(x, T.x, T.x + T.w) } });
    return out.filter((d) => d.length >= 0.5);
  }
  // Each measure as a line with its length, through `add` (the overlay's while dragging, the measure layer's else).
  function paint(add, list) {
    for (const d of list) {
      const said = String(Math.round(d.length));
      if (d.y1 === d.y2) add("ag-dist h", Math.min(d.x1, d.x2), d.y1, Math.abs(d.x2 - d.x1), 0, said);
      else add("ag-dist v", d.x1, Math.min(d.y1, d.y2), 0, Math.abs(d.y2 - d.y1), said);
      if (d.dashed && d.dashed.x !== undefined) add("ag-reach x", d.dashed.x, d.dashed.span[0], 0, d.dashed.span[1] - d.dashed.span[0]);
      if (d.dashed && d.dashed.y !== undefined) add("ag-reach y", d.dashed.span[0], d.dashed.y, d.dashed.span[1] - d.dashed.span[0], 0);
    }
  }

  // The measure layer: over the slide, for a nudge (a moment after the last arrow), and with Alt held (or the preference).
  let measureLayer = null, nudgedUntil = 0, hoverAt = null, measureFrame = 0, measureTimer = 0;
  function measure() {
    measureFrame = 0;
    const ed = host();
    if (!measureLayer) { measureLayer = h("div", { className: "edit-ui ag-measure", "aria-hidden": "true" }); document.body.append(measureLayer); }
    measureLayer.replaceChildren();
    measureLayer.hidden = true;
    const section = ed && ed.slideShown();
    if (!guidesOn() || !section || gapDrag || ed.dragging || ed.editing || document.documentElement.classList.contains("presenting") || document.documentElement.classList.contains("edit-dragging")) return;
    const moving = [ed.selected, ...ed.also].filter(Boolean).map(ed.liveOf).filter(Boolean);
    if (!moving.length) return;
    const rect = section.getBoundingClientRect(), W = ed.areaKit.W, H = ed.areaKit.H, k = rect.width / W;
    Object.assign(measureLayer.style, { left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px" });
    const add = marker(measureLayer, k, rect);
    const S = box(moving.map(ed.rectOf)), os = others(section, moving);
    // The thing pointed at: the smallest one under the pointer, not the selection.
    let T = null;
    if (hoverAt) {
      const p = { x: (hoverAt.x - rect.left) / k, y: (hoverAt.y - rect.top) / k };
      T = os.filter((o) => p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h).sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;
    }
    if (!measuring()) T = null;
    const list = T ? between(S, T) : (alt || Date.now() < nudgedUntil) ? distances(S, os, W, H) : [];
    if (!list.length) return;
    if (T) add("ag-target", T.x, T.y, T.w, T.h);
    paint(add, list);
    measureLayer.hidden = false;
  }
  const measureSoon = () => { if (!measureFrame) measureFrame = requestAnimationFrame(measure); };
  // editor.js tells after each nudge; the measures stay a moment after the last.
  function nudged() {
    nudgedUntil = Date.now() + 1200;
    measureSoon();
    clearTimeout(measureTimer);
    measureTimer = setTimeout(measureSoon, 1250);
  }
  // Pointing: over the slide (or the selection's frame on it), not over the bars, menus and panels.
  document.addEventListener("pointermove", (event) => {
    const ed = host(), section = ed && ed.slideShown();
    const was = hoverAt;
    hoverAt = null;
    if (section && event.pointerType !== "touch" && ed.selected && !ed.editing) {
      const r = section.getBoundingClientRect(), over = event.target instanceof Element && (event.target.closest(".reveal .slides") || event.target.closest(".edit-box"));
      if (over && event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) hoverAt = { x: event.clientX, y: event.clientY };
    }
    if ((hoverAt || was) && measuring()) measureSoon();
  }, { capture: true, passive: true });
  // Alt held alone shows the distances, while dragging too, as Figma's; any other key with it (Alt+F, Alt+/) hides them
  // until Alt is pressed again. A lone Alt let go never moves the focus to the browser's menu bar (Firefox's). Alt+click
  // and Alt+drag are a plain click and drag: Alt is no part of the pointer's handling (editor.js).
  let altAlone = false;
  const setAlt = (now) => {
    if (now === alt) return;
    alt = now;
    measureSoon();
    if (window.SlideOverlay) window.SlideOverlay.redraw(); // (a drag's guides drawn again with them, or without)
  };
  document.addEventListener("keydown", (event) => {
    if (event.key === "Alt") { if (!event.repeat) altAlone = !event.ctrlKey && !event.metaKey && !event.shiftKey; setAlt(altAlone); }
    else { altAlone = false; setAlt(false); }
  }, true);
  document.addEventListener("keyup", (event) => {
    if (event.key !== "Alt") return;
    if (altAlone && document.documentElement.classList.contains("editing")) event.preventDefault();
    altAlone = false;
    setAlt(false);
  }, true);
  addEventListener("blur", () => { altAlone = false; alt = false; hoverAt = null; measureSoon(); });
  document.addEventListener("pointerdown", () => { nudgedUntil = 0; altAlone = false; measureSoon(); }, true);
  // ------------------------------------------------------------------ dragging the gap (Figma's spacing handles)
  // Benjamin (2026-12-04): things placed by hand, selected together, that stand evenly spaced in a row
  // or a column (as Tidy up leaves them, or the equal gaps marked) get a handle in each gap; dragging
  // one changes every gap at once (never below 0), the first thing staying put, the gaps' size said in
  // a pill while dragging; one step, one Ctrl+Z; Esc puts them back.
  let gapLayer = null, gapFrame = 0, gapDrag = null;
  // The selection as an evenly spaced row or column: { across, order: [el], rects, gap } or null.
  function spaced() {
    const ed = host();
    if (!ed || !ed.slideShown() || !ed.selected || !ed.also.length || ed.editing || ed.dragging) return null;
    const els = [ed.selected, ...ed.also];
    if (!els.every((el) => ed.liveOf(el) && ed.lifted(el))) return null;
    const rects = els.map((el) => ed.rectOf(ed.liveOf(el)));
    for (const across of [true, false]) {
      const r = across ? rects : rects.map(flip);
      const order = els.map((el, k) => k).sort((a, b) => r[a].x - r[b].x);
      const lined = order.every((k) => order.every((j) => across ? (Math.min(rects[k].y + rects[k].h, rects[j].y + rects[j].h) > Math.max(rects[k].y, rects[j].y)) : (Math.min(rects[k].x + rects[k].w, rects[j].x + rects[j].w) > Math.max(rects[k].x, rects[j].x))));
      if (!lined) continue;
      const gaps = order.slice(1).map((k, i) => r[k].x - (r[order[i]].x + r[order[i]].w));
      if (gaps.some((g) => g < -0.5) || Math.max(...gaps) - Math.min(...gaps) > 1) continue;
      return { across, order: order.map((k) => els[k]), rects: order.map((k) => rects[k]), gap: gaps.reduce((s, g) => s + g, 0) / gaps.length };
    }
    return null;
  }
  // Where each goes for a gap of `gap`: the first stays.
  const spacedAt = (s, gap) => {
    let at = s.across ? s.rects[0].x : s.rects[0].y;
    return s.rects.map((r) => { const here = Math.round(at); at += (s.across ? r.w : r.h) + gap; return here; });
  };
  function gapHandles() {
    gapFrame = 0;
    const ed = host();
    if (!gapLayer) { gapLayer = h("div", { className: "edit-ui ag-gaps", "aria-hidden": "true" }); document.body.append(gapLayer); }
    if (gapDrag) return;
    gapLayer.replaceChildren();
    gapLayer.hidden = true;
    const section = ed && ed.slideShown();
    const s = section && !document.documentElement.classList.contains("presenting") && !document.documentElement.classList.contains("edit-dragging") ? spaced() : null;
    if (!s) return;
    const rect = section.getBoundingClientRect(), k = rect.width / ed.areaKit.W;
    Object.assign(gapLayer.style, { left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px" });
    const band = s.across
      ? [Math.max(...s.rects.map((r) => r.y)), Math.min(...s.rects.map((r) => r.y + r.h))]
      : [Math.max(...s.rects.map((r) => r.x)), Math.min(...s.rects.map((r) => r.x + r.w))];
    const mid = (band[0] + band[1]) / 2;
    s.rects.slice(1).forEach((r, i) => {
      const a = s.rects[i], from = s.across ? a.x + a.w : a.y + a.h, to = s.across ? r.x : r.y;
      const handle = h("div", { className: "ag-gap-handle " + (s.across ? "h" : "v"), title: `Drag to change every gap at once (now ${Math.round(s.gap)} px)` });
      const cx = s.across ? (from + to) / 2 : mid, cy = s.across ? mid : (from + to) / 2;
      Object.assign(handle.style, { left: cx * k + "px", top: cy * k + "px" });
      handle.dataset.gap = String(i);
      handle.addEventListener("pointerdown", (event) => startGap(event, s, k));
      for (const type of ["mousedown", "click", "dblclick"]) handle.addEventListener(type, (event) => { event.preventDefault(); event.stopPropagation(); });
      gapLayer.append(handle);
    });
    gapLayer.hidden = false;
  }
  const gapsSoon = () => { if (!gapFrame) gapFrame = requestAnimationFrame(gapHandles); };
  function startGap(event, s, k) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const ed = host();
    const lives = s.order.map((el) => ed.liveOf(el));
    gapDrag = { s, k, start: s.across ? event.clientX : event.clientY, gap: s.gap, now: s.gap, was: lives.map((el) => [el.style.left, el.style.top]), lives, origins: s.order.map((el) => ed.originOf(el)) };
    document.documentElement.classList.add("ag-gap-dragging", s.across ? "ag-gap-h" : "ag-gap-v");
    const move = (e) => {
      const d = gapDrag;
      d.now = Math.max(0, Math.round(d.gap + ((d.s.across ? e.clientX : e.clientY) - d.start) / d.k));
      const at = spacedAt(d.s, d.now);
      d.lives.forEach((el, i) => { el.style[d.s.across ? "left" : "top"] = at[i] - (d.s.across ? d.origins[i].x : d.origins[i].y) + "px"; });
      ed.place(); // (the selection's frames follow)
      // The gaps said, as the measures are.
      gapLayer.querySelectorAll(".ag-dist").forEach((m) => m.remove());
      const kk = d.k, rects = d.lives.map((el) => ed.rectOf(el));
      rects.slice(1).forEach((r, i) => {
        const a = rects[i], tag = h("div", { className: "ag-dist " + (d.s.across ? "h" : "v") }, h("span", {}, String(d.now)));
        if (d.s.across) Object.assign(tag.style, { left: (a.x + a.w) * kk + "px", top: (a.y + a.h / 2) * kk + "px", width: (r.x - a.x - a.w) * kk + "px", height: "0px" });
        else Object.assign(tag.style, { left: (a.x + a.w / 2) * kk + "px", top: (a.y + a.h) * kk + "px", width: "0px", height: (r.y - a.y - a.h) * kk + "px" });
        gapLayer.append(tag);
      });
      gapLayer.querySelectorAll(".ag-gap-handle").forEach((hd) => { hd.hidden = true; });
    };
    const stop = (keep) => {
      removeEventListener("pointermove", move, true);
      removeEventListener("pointerup", up, true);
      removeEventListener("keydown", esc, true);
      document.documentElement.classList.remove("ag-gap-dragging", "ag-gap-h", "ag-gap-v");
      const d = gapDrag;
      gapDrag = null;
      if (keep && Math.abs(d.now - d.gap) >= 0.5) {
        const at = spacedAt(d.s, d.now);
        d.s.order.forEach((el, i) => { ed.setStyle(el, { [d.s.across ? "left" : "top"]: Math.round(at[i] - (d.s.across ? d.origins[i].x : d.origins[i].y)) + "px" }); });
        ed.commit(false);
        ed.place();
        ed.refresh();
      } else d.lives.forEach((el, i) => { el.style.left = d.was[i][0]; el.style.top = d.was[i][1]; });
      gapsSoon();
    };
    const up = () => stop(true);
    const esc = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stop(false); } };
    addEventListener("pointermove", move, true);
    addEventListener("pointerup", up, true);
    addEventListener("keydown", esc, true);
  }
  {
    const api0 = internal();
    if (api0 && api0.onRefresh) { api0.onRefresh(measureSoon); api0.onRefresh(gapsSoon); }
  }
  document.addEventListener("pointerup", gapsSoon, true);
  addEventListener("resize", gapsSoon);
  new MutationObserver(gapsSoon).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  if (window.SlideOverlay) window.SlideOverlay.onDrag(draw);
  // The layout's places fetched ahead, so the first drag already snaps to them.
  setTimeout(() => { try { slotsOf(layoutNow()); } catch (error) { /* fetched on the first drag, then */ } }, 0);
  const api = internal();
  if (api && api.onRefresh) api.onRefresh(() => { try { slotsOf(layoutNow()); } catch (error) { /* later */ } });

  return { putIn, entries, can, offered, preview, unpreview, gaps, lines, sizes, named, nudged, distances, between };
})();
