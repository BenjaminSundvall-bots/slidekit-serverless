// placement.js: where the layout puts a thing on a slide: the places a layout has (its areas, or on a slide without areas in
// its file the order of its things), which one a thing gets, and what a drag among them shows (the thing's stand-in, the
// outline of the place, the others gliding aside). Only the editor page loads it (editor/main.js, before editor.js), and
// editor.js makes it once with its own helpers and its state read fresh each time (`now`); it keeps nothing of its own but
// the outlines (ui.slots) and, during a drag, what it writes on `now.drag` (slots, stand, stands, at, auto).
window.SlidePlacement = (kit) => {
  const { now, el, ui, deck, scale, liveOf, sourceOf, rectOf, lifted, content, isObject, setStyle, unplaced, layoutNow, planLayout, place, guides, commitChosen } = kit;
  const { headingArea, mainArea } = window.SlideSource;
  const { inner } = window.SlideSource.THINGS;

  // ------------------------------------------------------------------ the layout's slots
  //
  // By default an element is placed by the slide's layout ("auto"): it has no position of its
  // own and stands where the layout's CSS puts a thing of its kind and order. The regions a
  // layout fills are its areas, each a number (1, 2, … in the layout's order).
  // A drag always moves a thing freely and places it by hand ("manual": position:absolute in its style),
  // an auto element too (RELAY for Benjamin, 2026-12-03). Dragged in the layout's mode (an Auto thing; Shift for a Manual one) it is tried in
  // every place it could take among the slide's other things, those places shown as outlines, and it
  // stands in the one nearest the pointer; still in that mode at the drop it stays there (auto).
  const flowing = (el) => !!el && !lifted(el) && el.parentNode === content() && !!liveOf(el) && liveOf(el).parentElement.classList.contains("slide-body");
  // In the source alone (no page needed): a thing the layout places, and the layout's things in one area (or, on a
  // slide without areas, all of them) in the file's order. Pasting and Ctrl+D place an Auto copy by these.
  const autoThing = (one) => !!one && one.parentNode === content() && isObject(one) && !lifted(one) && !one.matches("aside");
  const flowIn = (area) => [...content().children].filter((c) => autoThing(c) && (c.getAttribute("data-in-area") || null) === (area || null));
  const flowMates = (shown) => [...shown.parentElement.children].filter((c) => c !== shown && c.deckSrc !== undefined && !c.matches("aside, script, style") && !lifted(sourceOf(c)));
  // The area a thing of a slide without areas in its file is drawn in (areas.py assign says the same): the heading that
  // opens it (in a positioned layout, its first) in the heading's, the others one to each of the other areas in order,
  // the rest in the last; in Two columns left and right in turn.
  function slotName(shown) {
    const look = now.LOOKS.find((l) => l.name === layoutNow()) || {}, title = headingArea(look.name), others = (look.slots || []).filter((n) => n !== title);
    const things = [...shown.parentElement.children].filter((c) => c === shown || flowMates(shown).includes(c));
    const head = title ? (look.positioned ? things : things.slice(0, 1)).find((c) => /^h[1-4]$/.test(inner(c).localName)) : null;
    if (shown === head || !others.length) return title;
    const k = things.filter((c) => c !== head).indexOf(shown);
    return others[look.name === "two-col" ? k % others.length : Math.min(k, others.length - 1)];
  }
  // Linked areas (theme/flow.js flow) are laid out by measuring, not by the layout's CSS: whatever moves, comes or goes
  // on the page is followed by this, before a place is measured and after a drop.
  const reflow = () => { if (now.section && now.section.dataset.flow && window.SlideShapes) { now.section.querySelectorAll(".slide-body > .el").forEach(endGlide); window.SlideShapes.flow(now.section); } };
  // The area a thing on the page has in the file (what ran on into the next area is drawn there, and stays its own area's).
  const areaIn = (c) => (c && c.dataset && (c.dataset.flowed || c.dataset.inArea)) || null;
  // A thing on the page (or a stand-in) put before `ref`, in the area it has there, the page laid out again. What flow()
  // took into an area's box left a mark where it stood: that is the spot.
  function standAt(shown, body, ref, area) {
    if (shown.flowMark) { shown.flowMark.remove(); shown.flowMark = null; }
    delete shown.dataset.flowed;
    if (area) shown.dataset.inArea = area; else delete shown.dataset.inArea;
    const spot = ref && ref.flowMark && ref.flowMark.parentNode === body ? ref.flowMark : ref && ref.parentNode === body ? ref : null;
    body.insertBefore(shown, spot || (ref ? [...body.children].find((c) => c !== shown && c.matches("aside")) || null : null));
    reflow();
  }
  // Every place `shown` can take in the slide's flow: { ref (what it then stands before, null
  // for last), r (where it then is), name (the slot), home (true for where it is now) }.
  function slotsFor(shown) {
    const body = shown.parentElement, back = shown.nextSibling, mates = flowMates(shown);
    const end = [...body.children].find((c) => c !== shown && c.matches("aside")) || null; // new things stand before the notes
    let next = shown.nextElementSibling;
    while (next && !mates.includes(next) && next !== end) next = next.nextElementSibling;
    const home = next || end, found = [];
    // Nothing but another heading goes above the slide's title.
    const title = mates[0] && /^h[1-3]$/.test(inner(mates[0]).localName) && !/^h[1-3]$/.test(inner(shown).localName) ? mates[0] : undefined;
    // A slide with its areas in its file (§7): each place is also in an area, the one of the thing before it or of
    // the thing after it (both where two areas meet), and an empty area is a place of its own.
    const own = areaIn(shown), areaOf = areaIn;
    const tries = now.plan && own ? [{ ref: home, area: own }] : []; // (where it is now, also when it is the only thing in its area)
    for (const ref of [home, ...[...mates, end].filter((c) => c !== home && c !== title)]) {
      if (!now.plan) { tries.push({ ref }); continue; }
      const k = ref ? [...body.children].indexOf(ref) : body.children.length;
      const before = [...mates].reverse().find((c) => [...body.children].indexOf(c) < k), after = mates.includes(ref) ? ref : null;
      // (its own area first, then that of the thing after it: where two areas meet at one spot, top of the text rather than end of the title)
      const areas = [...new Set([areaOf(after), areaOf(before)].filter(Boolean))].sort((a, b) => (b === own) - (a === own));
      for (const area of areas.length ? areas : [own || mainArea(now.plan, planLayout())]) tries.push({ ref, area });
    }
    if (now.plan) for (const a of now.plan) if (!mates.some((c) => areaOf(c) === a.name) && a.name !== own) tries.push({ ref: end, area: a.name });
    for (const t of tries) {
      standAt(shown, body, t.ref, t.area || own);
      const r = rectOf(shown);
      // (two areas may meet at one spot: each kept, the first tried the one a drop there takes)
      if (found.some((f) => f.area === t.area && Math.abs(f.r.x - r.x) < 2 && Math.abs(f.r.y - r.y) < 2 && Math.abs(f.r.w - r.w) < 2 && Math.abs(f.r.h - r.h) < 2)) continue;
      // The place's whole width, its column's: what a short thing leaves free beside it belongs to it too (nearest).
      const was = shown.getAttribute("style");
      for (const [name, value] of [["width", "100%"], ["max-width", "none"], ["justify-self", "stretch"], ["align-self", "stretch"]]) shown.style.setProperty(name, value, "important");
      const full = now.plan ? rectOf(shown) : r;
      if (was === null) shown.removeAttribute("style"); else shown.setAttribute("style", was);
      const wide = { x: Math.min(r.x, full.x), w: Math.max(r.x + r.w, full.x + full.w) - Math.min(r.x, full.x) };
      found.push({ ref: t.ref, area: t.area, r, wide, name: t.area || slotName(shown), home: t.ref === home && (!t.area || t.area === own) });
    }
    standAt(shown, body, back, own);
    return found;
  }
  // The place nearest the point: first the column it is over, then the nearest place up or down in it (a place beside
  // counts ten times as far, so a short column's free end is its own and not the longer column's next to it). Over two at
  // once, the narrower: a tall thing under the title reaches down over the columns, and there a column is meant.
  const nearest = (found, p) => found.reduce((best, slot) => {
    const d = Math.hypot(10 * Math.max(slot.wide.x - p.x, 0, p.x - slot.wide.x - slot.wide.w), Math.max(slot.r.y - p.y, 0, p.y - slot.r.y - slot.r.h));
    return !best || d < best.d - 0.5 || d < best.d + 0.5 && slot.wide.w < best.slot.wide.w * 0.8 ? { slot, d } : best;
  }, null).slot;
  // ------------------------------------------------------------------ the layout's areas, where they really are
  //
  // The one answer to "where is area N on this slide right now" (Benjamin, 2026-12-29: the outlines drew an area's box
  // from the layout's data, and under a theme with other margins the list stood above the box said to hold it): read
  // from the slide as it is drawn. [{ name, x, y, w, h (slide px), empty, strip, boxed }] in the areas' order.
  //   An area with a box of its own (a positioned layout's, or one dragged in the layout editor): the box theme/deck.js
  //   made for it (.deck-area, or the one thing drawn in it, .deck-slot); an empty one is not on the page at all, so
  //   its box is worked out as deck.js would (boxPx).
  //   An area of a flow layout (the built-in ones: the layout's and the theme's CSS stack the things) has no box
  //   anywhere: the room inside the slide body's real padding is cut into rows in the areas' order, each from where the
  //   things before it end to where its own end, the first from the room's top, the last to its bottom; areas the
  //   layout has side by side (Two columns) share a row, each its column (the grid's own tracks). The layout's
  //   numbers (`slots` x y w h) only say which areas are side by side.
  //   An empty area between others has no height of its own there: it gets a strip (STRIP px tall, `strip`) where its
  //   first thing would come, over the top of what follows, so that it can be seen and dropped into.
  // During a drag among the layout's places the answer is the one taken when it began (now.drag.areas): the things
  // move aside for the stand-in, and a target that moved under the pointer would never be hit.
  const STRIP = 44;
  const byHand = (c) => /(^|;)\s*position\s*:\s*absolute/.test(c.getAttribute("style") || "");
  // The room inside the theme's margins and its gap (--pad-*, --gap), and an area's proportional box in it, in slide px:
  // theme/deck.js proportional()'s sum, as layout-edit.js toPx has it (that file is loaded with its panel only).
  function roomOf(section) {
    const cs = getComputedStyle(section), v = (name, fallback) => { const n = parseFloat(cs.getPropertyValue(name)); return Number.isFinite(n) ? n : fallback; };
    const l = v("--pad-left", 64), r = v("--pad-right", 64), t = v("--pad-top", 36), b = v("--pad-bottom", 36), whole = rectOf(section);
    return { x: l, y: t, w: whole.w - l - r, h: whole.h - t - b, gap: v("--gap", 48), W: whole.w };
  }
  function boxPx(f, R) {
    const e = 0.001, half = R.gap / 2;
    const side = (o, size, at, len) => { const near = at > e && at < 1 - e, far = at + len > e && at + len < 1 - e; return [o + size * at + (near ? half : 0), size * len - (near ? half : 0) - (far ? half : 0)]; };
    const [x, w] = side(R.x, R.w, f[0], f[2]), [y, h] = side(R.y, R.h, f[1], f[3]);
    return { x, y, w, h };
  }
  const four = (text) => { const f = (text || "").trim().split(/\s+/).map(Number); return f.length === 4 && f.every(Number.isFinite) ? f : null; };
  const pxBox = (style) => {
    const v = (k) => { const m = (style || "").match(new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*(-?[\\d.]+)px`)); return m ? +m[1] : null; };
    const box = { x: v("left"), y: v("top"), w: v("width"), h: v("height") };
    return Object.values(box).every((n) => n !== null) ? box : null;
  };
  function areasNow(fresh) {
    if (!fresh && now.drag && now.drag.areas) return now.drag.areas;
    const section = now.section, body = section && section.querySelector(":scope > .slide-body");
    if (!body) return [];
    // The slide's areas: those in its file (with a box of their own, where one has it), else its layout's; and what the
    // layout's data says of each (only which stand side by side is taken from it).
    const look = now.LOOKS.find((l) => l.name === (now.plan ? planLayout() : layoutNow())) || now.LOOKS.find((l) => l.name === layoutNow()) || {};
    const attr = (a, name) => (a.attrs.find(([n]) => n === name) || [])[1];
    const listed = now.plan ? now.plan.map((a) => ({ name: a.name, frac: four(attr(a, "data-box")), px: pxBox(attr(a, "style")) })) : (look.slots || []).map((name) => ({ name }));
    if (!listed.length) return [];
    const R = roomOf(section), style = getComputedStyle(body), b = rectOf(body);
    const said = (name) => {
      const box = (look.boxes || []).find((o) => o.name === name);
      return !box ? null : Array.isArray(box.box) && box.box.length === 4 ? box.box : [(box.x - 64) / 1152, (box.y - 36) / 648, box.w / 1152, box.h / 648]; // (px written for the default margins: looks PADS)
    };
    const pad = ["Top", "Right", "Bottom", "Left"].map((side) => parseFloat(style["padding" + side]) || 0);
    const C = { x: b.x + pad[3], y: b.y + pad[0], w: b.w - pad[1] - pad[3], h: b.h - pad[0] - pad[2] };
    // The layout's things on the page by the area each is drawn in (a stand-in of a drag is not one of them).
    const mine = new Map(listed.map((a) => [a.name, []]));
    for (const c of body.children) {
      if (c.deckSrc === undefined || c.matches("aside, script, style, template, .edit-standin, .deck-area, .deck-slot") || byHand(c)) continue;
      const name = areaIn(c) || (now.plan ? null : slotName(c));
      if (mine.has(name)) mine.get(name).push(c);
    }
    const out = listed.map((a) => {
      const wrap = [...body.children].find((c) => c.classList.contains("deck-area") && c.dataset.area === a.name);
      const slot = wrap ? null : [...body.children].find((c) => c.classList.contains("deck-slot") && c.dataset.inArea === a.name && !byHand(c) && c.deckSrc !== undefined);
      const own = a.frac ? boxPx(a.frac, R) : a.px ? { ...a.px, x: a.px.x * R.W / 1280, w: a.px.w * R.W / 1280 } : null;
      const one = { name: a.name, boxed: !!(wrap || slot || own), empty: wrap ? ![...wrap.children].some((c) => c.deckSrc !== undefined && !c.matches(".edit-standin")) : !slot && !mine.get(a.name).length, strip: false, f: said(a.name) };
      return Object.assign(one, wrap ? rectOf(wrap) : slot ? rectOf(slot) : own);
    });
    // The flow areas in rows: one beside another (the layout's numbers: the same height, apart across) share a row.
    const rows = [];
    for (const a of out.filter((o) => !o.boxed)) {
      const row = rows[rows.length - 1], first = row && row[0].f, f = a.f;
      const level = first && f && Math.min(first[1] + first[3], f[1] + f[3]) - Math.max(first[1], f[1]) > 0.5 * Math.min(first[3], f[3]);
      const apart = level && row.every((o) => Math.min(o.f[0] + o.f[2], f[0] + f[2]) - Math.max(o.f[0], f[0]) < 0.01);
      if (apart) row.push(a); else rows.push([a]);
    }
    const thingsOf = (row) => row.flatMap((a) => mine.get(a.name)).map(rectOf);
    const tracks = style.display.includes("grid") ? style.gridTemplateColumns.split(/\s+/).map(parseFloat).filter(Number.isFinite) : [];
    const gap = parseFloat(style.columnGap) || 0;
    let edge = C.y, before = false; // (where the row begins; whether a thing stands in a row before it)
    rows.forEach((row, k) => {
      const rs = thingsOf(row), top = rs.length ? Math.min(...rs.map((r) => r.y)) : null;
      if (k > 0 && !before && top !== null) edge = Math.max(edge, top); // (nothing above it: an empty area before it has the room above)
      if (top !== null) edge = Math.min(edge, top);
      const y = edge;
      if (rs.length) { edge = Math.max(edge, ...rs.map((r) => r.y + r.h)); before = true; }
      const across = row.slice().sort((p, q) => (p.f ? p.f[0] : 0) - (q.f ? q.f[0] : 0));
      row.forEach((a) => {
        const n = across.indexOf(a), px = row.length > 1 ? boxPx(a.f, R) : null;
        const x = row.length === 1 ? C.x : tracks.length === row.length ? C.x + tracks.slice(0, n).reduce((sum, t) => sum + t + gap, 0) : px.x;
        Object.assign(a, { x, y, w: row.length === 1 ? C.w : tracks.length === row.length ? tracks[n] : px.w, h: 0 });
      });
    });
    // Each row down to where the next begins, the last to the room's bottom; too low to see or hit, a strip.
    rows.forEach((row, k) => {
      const next = rows[k + 1], end = next ? next[0].y : Math.max(C.y + C.h, row[0].y);
      for (const a of row) {
        a.h = end - a.y;
        if (a.h < STRIP && a.empty) { a.strip = true; a.h = STRIP; a.y = Math.max(C.y, Math.min(a.y, C.y + C.h - STRIP)); }
      }
    });
    return out.map(({ f, ...a }) => a);
  }
  // The area at a point: the one it is in (a strip before the area it lies over, else the smaller), else the nearest.
  function areaAt(areas, p) {
    const d = (a) => Math.hypot(Math.max(a.x - p.x, 0, p.x - a.x - a.w), Math.max(a.y - p.y, 0, p.y - a.y - a.h));
    return areas.slice().sort((a, b) => d(a) - d(b) || (b.strip - a.strip) || a.w * a.h - b.w * b.h)[0] || null;
  }
  // The place a thing takes at a point: among its places in the area the point is in (areasNow), the nearest; a thing
  // with no place there (nothing goes above the slide's title), or a slide whose layout has no areas, the nearest of all.
  function placeAt(found, p, areas = areasNow()) {
    const area = areaAt(areas, p), there = area ? found.filter((slot) => (slot.area || slot.name) === area.name) : [];
    return nearest(there.length ? there : found, p);
  }
  function hideSlots() {
    (ui.slots || []).forEach((mark) => mark.remove());
    ui.slots = null;
  }
  function showSlots(found, current) {
    hideSlots();
    const alike = (a, b) => ["x", "y", "w", "h"].every((n) => Math.abs(a.r[n] - b.r[n]) < 2);
    ui.slots = found.filter((slot, k) => slot === current || (!(current && alike(slot, current)) && !found.slice(0, k).some((o) => alike(o, slot)))).map((slot) => {
      const mark = el("div", { className: "edit-slot" + (slot === current ? " on" : "") });
      mark.dataset.slot = slot.name;
      Object.assign(mark.style, { left: slot.r.x + "px", top: slot.r.y + "px", width: slot.r.w + "px", height: slot.r.h + "px" });
      mark.style.setProperty("--k", String(1 / scale()));
      now.section.append(mark);
      return mark;
    });
  }
  // The last thing in an area or in those before it, but `el`: a new last thing of the area goes after it, where the file
  // will have it, not at the slide's end (after the hand-placed things, its number would be another thing's).
  const lastUpTo = (area, el) => { for (let k = now.plan.findIndex((a) => a.name === area); k >= 0; k--) { const last = flowIn(now.plan[k].name).filter((c) => c !== el).pop(); if (last) return last; } return null; };
  // The area a new thing goes in (areas rework, 2026-12-22): the first empty one, in the areas' order, not the heading's and not
  // one that only takes what runs over from another. With none empty it is placed by hand (byHand), unless it is the
  // layout's anyway (`auto`): then the area last worked in, last there. { area, empty } or null.
  function areaForNew(auto) {
    if (!now.plan) return null;
    const names = now.plan.map((a) => a.name).sort((a, b) => a - b), title = headingArea(planLayout());
    const linked = now.plan.flatMap((a) => a.attrs.filter(([n]) => n === "data-continues").map(([, v]) => v));
    const empty = names.find((n) => n !== title && !linked.includes(n) && !flowIn(n).length);
    if (empty) return { area: empty, empty: true };
    const was = now.worked && now.worked.file === deck.slides[now.index].file && now.worked.area !== title && names.includes(now.worked.area) ? now.worked.area : null;
    return auto ? { area: was || mainArea(now.plan, planLayout()), empty: false } : null;
  }
  // In the file: the element goes before what `ref` shows, or last (before notes and manuscript).
  // With an area (a slide with its areas in its file), it goes in that area.
  function moveTo(el, ref, area) {
    const before = ref && ref.deckSrc !== undefined ? sourceOf(ref) : null;
    const last = !before && now.plan && area ? lastUpTo(area, el) : null;
    const notes = [...content().children].find((c) => c !== el && c.matches("aside.lecture-notes, aside.notes"));
    if (before) before.before(el); else if (last) last.after(el); else if (notes) notes.before(el); else content().append(el);
    if (now.plan && area) el.setAttribute("data-in-area", area);
    return [...now.source.querySelectorAll("*")].indexOf(el);
  }
  // Where the layout would put the selected element, which is placed by hand now: in the area its middle is over, the
  // nearest of its possible places there (placeAt).
  function autoPlace(el = now.selected) {
    const shown = liveOf(el), was = shown.getAttribute("style"), r = rectOf(shown);
    for (const name of ["position", "left", "top", "width", "height"]) shown.style[name] = "";
    const areas = areasNow(true); // (before it stands in the flow for the measuring: the areas as they are without it)
    const to = placeAt(slotsFor(shown), { x: r.x + r.w / 2, y: r.y + r.h / 2 }, areas);
    if (was === null) shown.removeAttribute("style"); else shown.setAttribute("style", was);
    reflow();
    return to;
  }
  // The layout's mode during a drag: the layout's places for it are measured (with it in the flow for a moment,
  // nothing painted meanwhile), and a stand-in, an invisible copy of it as the layout would draw it, takes
  // the place nearest the pointer, so the other things move aside (animated) and an outline shows where it lands.
  // The thing itself keeps following the pointer.
  function enterAuto(shown) {
    clearStands();
    now.drag.areas = null;
    now.drag.areas = areasNow(true); // (the thing itself follows the pointer, by hand for now: the areas without it)
    const free = shown.getAttribute("style");
    if (now.drag.wasStyle === null) shown.removeAttribute("style"); else shown.setAttribute("style", now.drag.wasStyle);
    for (const name of Object.keys(unplaced(now.selected))) shown.style.removeProperty(name);
    const flowStyle = shown.getAttribute("style");
    if (now.drag.home0 && now.drag.home0.parent && shown.parentElement !== now.drag.home0.parent) now.drag.home0.parent.insertBefore(shown, now.drag.home0.next);
    now.drag.slots = slotsFor(shown);
    shown.setAttribute("style", free);
    const stand = shown.cloneNode(true);
    stand.removeAttribute("id");
    stand.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    if (flowStyle === null) stand.removeAttribute("style"); else stand.setAttribute("style", flowStyle);
    stand.style.visibility = "hidden";
    stand.classList.add("edit-standin");
    stand.setAttribute("aria-hidden", "true");
    now.drag.stand = stand;
    now.drag.auto = true;
    now.drag.at = null;
    guides(null, null);
  }
  // The other things' places before and after a change of the flow, animated from the one to the other (short).
  function aside(change) {
    const body = now.drag.stand ? now.drag.home0.parent : null, mates = body ? [...body.children].filter((c) => c.deckSrc !== undefined && c !== liveOf(now.selected)) : [];
    glideAside(mates, change);
  }
  const endGlide = (el) => { if (el.gliding) { el.gliding.finish(); el.gliding = null; } };
  // `change` made, and the things it moved glide there from where they were. A glide adds to the thing's own translate
  // (linked areas stack with it), and one still running is ended first: the change measures where things stand.
  const glide = (el, dx, dy, ms) => { el.gliding = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: ms, easing: "ease-out", composite: "add" }); const mine = el.gliding; mine.finished.then(() => { if (el.gliding === mine) el.gliding = null; }, () => {}); glided(mine); };
  function glideAside(mates, change) {
    const before = new Map(mates.map((m) => [m, rectOf(m)]));
    mates.forEach(endGlide);
    change();
    for (const m of mates) {
      const a = before.get(m), b = rectOf(m), dx = a.x - b.x, dy = a.y - b.y;
      if ((Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) && m.animate) glide(m, dx, dy, 160);
    }
  }
  // When a glide ends, what was measured during it is measured again: the selection frame, and the layout
  // overlay (a glide changes no attribute, so its observers miss the end; Benjamin saw a box left where a thing was let go).
  function glided(animation) {
    if (!animation || !animation.finished) return;
    animation.finished.then(() => { if (now.on && now.selected) place(); if (window.SlideOverlay && window.SlideOverlay.redraw) window.SlideOverlay.redraw(); }, () => {});
  }
  function clearStands() {
    now.section.querySelectorAll(".edit-standin").forEach((n) => { if (n.flowMark) n.flowMark.remove(); n.remove(); });
    reflow();
  }
  // The stand-in into the place `to`; the outline drawn round it.
  function autoAt(to) {
    if (!to || to === now.drag.at) return;
    now.drag.at = to;
    aside(() => standAt(now.drag.stand, now.drag.home0.parent, to.ref, to.area));
    const r = rectOf(now.drag.stand);
    showSlots([{ ...to, r }], null);
    if (ui.slots && ui.slots[0]) ui.slots[0].classList.add("on");
    place();
  }
  // Shift let go: the stand-in goes, the others come back; the thing stays under the pointer, by hand.
  function leaveAuto() {
    hideSlots();
    if (now.drag.stand) aside(() => clearStands());
    clearStands();
    now.drag.stand = null;
    now.drag.auto = false;
    now.drag.at = null;
    now.drag.areas = null;
    place();
  }
  // The set's stand-ins: an invisible copy of each as the layout would draw it, all together at the place nearest the
  // pointer, so the others move aside; the places are measured with the first of them.
  function enterManyAuto() {
    const stands = now.drag.order.map((one) => {
      const shown = liveOf(one), stand = shown.cloneNode(true), wasStyle = now.drag.wasStyles[now.drag.many.indexOf(one)];
      stand.removeAttribute("id");
      stand.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
      if (wasStyle === null) stand.removeAttribute("style"); else stand.setAttribute("style", wasStyle);
      for (const name of Object.keys(unplaced(one))) stand.style.removeProperty(name);
      stand.style.visibility = "hidden";
      stand.classList.add("edit-standin");
      stand.classList.remove("edit-chosen");
      stand.setAttribute("aria-hidden", "true");
      return stand;
    });
    const first = liveOf(now.drag.order[0]), body = first.parentElement;
    now.drag.areas = null;
    now.drag.areas = areasNow(true);
    body.insertBefore(stands[0], first);
    now.drag.slots = slotsFor(stands[0]);
    stands[0].remove();
    now.drag.stands = stands;
    now.drag.body = body;
    now.drag.at = null;
  }
  function leaveManyAuto() {
    hideSlots();
    now.drag.stands = null;
    now.drag.at = null;
    now.drag.areas = null;
    manyAside(clearStands);
  }
  // The other things' places before and after the stand-ins move, animated from the one to the other (short).
  function manyAside(change) {
    const body = now.drag.body, mates = [...body.children].filter((c) => c.deckSrc !== undefined && !now.drag.many.some((one) => liveOf(one) === c));
    glideAside(mates, change);
  }
  function manyAt(to) {
    if (!to || to === now.drag.at) return;
    now.drag.at = to;
    manyAside(() => now.drag.stands.forEach((stand) => standAt(stand, now.drag.body, to.ref, to.area)));
    // One outline round the whole set where it would land; its top edge is where it goes in.
    const rs = now.drag.stands.map(rectOf), x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
    const r = { x, y, w: Math.max(...rs.map((q) => q.x + q.w)) - x, h: Math.max(...rs.map((q) => q.y + q.h)) - y };
    showSlots([{ ...to, r }], null);
    if (ui.slots && ui.slots[0]) ui.slots[0].classList.add("on", "many");
  }
  // Let go in the layout's mode: each into the layout, after one another in the set's order, where the outline was.
  function dropManyAuto(done) {
    hideSlots();
    clearStands();
    for (const one of done.order) { setStyle(one, unplaced(one)); moveTo(one, done.at.ref, done.at.area); }
    commitChosen([now.selected, ...now.also]);
  }

  return { flowing, autoThing, flowIn, slotsFor, nearest, areasNow, areaAt, placeAt, reflow, areaIn, hideSlots, showSlots, lastUpTo, areaForNew, moveTo, autoPlace, slotName, enterAuto, leaveAuto, autoAt, clearStands, glide, enterManyAuto, leaveManyAuto, manyAt, dropManyAuto };
};
