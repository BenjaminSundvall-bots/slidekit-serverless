// several.js: several things selected at once (Benjamin, 2026-12-22). Each has a thin outline of its own, all alike;
// one box around them all has the handles, the turn handle, the Manual and Auto buttons and the edges that move them.
// What the handles do depends on who places the things:
//   all placed by hand     the set is scaled from the side or corner across: places and sizes both (a corner freely, with
//                          Shift in proportion); a text box pulled in height gets that height, as one alone does. Turned,
//                          they go round the box's middle together.
//   any placed by the layout   only the left and right handles show, since the layout decides the height: what the layout
//                          places has one common width, the widest's, from the moment the drag starts, and it follows the
//                          handle, up to Fill at its area's whole width, a picture in proportion; what is placed by hand
//                          beside them scales by the same share. Turned, they are first placed by hand where they stand
//                          (a turned thing is never the layout's), and go round the box's middle as the others do.
// A drag here changes the page only; the drop writes the file, one step. editor.js draws the box (place) with frame(),
// (3 px out, clear of their own outlines), begins a drag with start(), and hands it on to move() and drop(). `kit` is what is used of editor.js.
window.SlideSeveral = (kit) => {
  const { liveOf, rectOf, boxOf, turnOf, frameOf, lifted, isGroup, isMedia, isLineSvg, inner, px, SNAP } = kit;
  const around = (rects) => {
    const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
    return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
  };
  const bounds = (els) => around(els.map(liveOf).filter(Boolean).map((shown) => (turnOf(shown) ? rectOf(shown) : rectOf(frameOf(shown)))));
  const byHand = (els) => els.every(lifted);

  // Where the box is now, and how far it is turned: while the set turns, the box it began with, turned with it.
  function frame(els) {
    const d = kit.drag();
    if (d && d.several && d.kind === "turn" && d.items) return { r: d.box, turned: d.hand ? d.angle || 0 : 0 };
    return { r: bounds(els), turned: 0 };
  }

  // A handle pressed ("e", "nw" …, or "turn").
  function start(kind, at, els) {
    const box = bounds(els);
    return { kind, several: els, start: at, changed: false, box, c: { x: box.x + box.w / 2, y: box.y + box.h / 2 } };
  }
  // The things as they are when the drag begins to move.
  function begin(d) {
    d.changed = true;
    if (d.kind === "turn") kit.liftAll(d.several); // (the drop's step writes it with the turn)
    d.hand = byHand(d.several);
    d.items = d.several.filter(liveOf).map((el) => {
      const shown = liveOf(el), r = rectOf(shown), b = boxOf(shown), o = kit.originOf(el), hand = lifted(el), line = isLineSvg(shown);
      const item = { el, shown, b, hand, line, group: isGroup(el), turn: turnOf(shown), o: { x: o.x - (r.x - b.x), y: o.y - (r.y - b.y) }, tall: !!kit.styleOf(el, "height") };
      if (line) item.ends = window.SlideDraw.lineEnds(r, inner(shown).getAttribute("data-from"), inner(shown).getAttribute("data-to"));
      if (item.group) item.kids = kit.membersOf(el);
      if (!hand && !item.group && !line && d.kind !== "turn") item.full = kit.fullOf(shown);
      return item;
    });
    d.lines = kit.snapLines(d.items.map((item) => item.shown));
    d.common = Math.max(0, ...d.items.filter((item) => item.full).map((item) => item.b.w)); // (the layout's things: one width)
  }

  function move(d, event, now, dx, dy) {
    if (!d.changed) {
      if (Math.hypot(dx, dy) * kit.scale() < (d.kind === "turn" ? 2 : 4)) return;
      begin(d);
      document.documentElement.classList.add("edit-dragging", ...(d.kind === "turn" ? ["edit-turning"] : []));
    }
    if (d.kind === "turn") turning(d, event, now); else sizing(d, event, dx, dy);
    if (!sizing.frame) sizing.frame = requestAnimationFrame(() => { // (shapes drawn at their live size, once a frame)
      sizing.frame = 0;
      for (const { shown } of d.items) if (shown.isConnected && window.SlideShapes) window.SlideShapes.normalize(shown.matches("svg.shape") ? shown.parentNode : shown);
    });
    if (window.SlideShapes) window.SlideShapes.connect(kit.section());
    kit.place();
  }

  function sizing(d, event, dx, dy) {
    const k = d.kind, R = d.box, corner = k.length === 2;
    const share = (size, by) => (size > 0 ? (size + by) / size : 1);
    // The side pulled, onto a line near it; then how much larger or smaller the set gets, each way.
    const near = (at, lines) => { const hit = kit.snapping(event) && d.hand ? kit.snap([at], lines) : null; return hit ? hit.by : 0; };
    let sx = 1, sy = 1;
    if (k.includes("e")) sx = share(R.w, dx + near(R.x + R.w + dx, d.lines.xs));
    if (k.includes("w")) sx = share(R.w, -dx - near(R.x + dx, d.lines.xs));
    if (d.hand && k.includes("s")) sy = share(R.h, dy + near(R.y + R.h + dy, d.lines.ys));
    if (d.hand && k.includes("n")) sy = share(R.h, -dy - near(R.y + dy, d.lines.ys));
    // (nothing gets smaller than 24, as one thing alone; a line may)
    const solid = d.items.filter((item) => !item.line), least = (side) => Math.max(0.02, ...solid.map(({ b }) => Math.min(1, 24 / Math.max(1, b[side]))));
    const together = corner && event.shiftKey && d.hand;
    if (together) sy = sx;
    sx = Math.max(sx, least("w"), together ? least("h") : 0);
    sy = together ? sx : Math.max(sy, least("h"));
    const ax = k.includes("w") ? R.x + R.w : R.x, ay = k.includes("n") ? R.y + R.h : R.y;
    const to = (p) => ({ x: ax + (p.x - ax) * sx, y: ay + (p.y - ay) * sy });
    let filled = null;
    for (const item of d.items) {
      const { el, shown, b } = item;
      if (!item.hand) { if (inLayout(item, sx, d.common)) filled = item.full; continue; }
      if (item.line) { item.to = kit.drawEnds(shown, to(item.ends[0]), to(item.ends[1]), item.o); continue; }
      const t = item.turn * Math.PI / 180, fw = Math.hypot(sx * Math.cos(t), sy * Math.sin(t)), fh = Math.hypot(sx * Math.sin(t), sy * Math.cos(t));
      const w = Math.max(1, b.w * fw), h = Math.max(1, b.h * fh), free = !isMedia(el) && !item.group;
      item.fixing = free && /[ns]/.test(k) && kit.hasHeight(el);
      const height = item.group || item.fixing || item.tall || (!free && !together) ? h : null;
      shown.style.width = px(w);
      shown.style.height = height ? px(height) : "";
      if (item.kids) kit.scaleMembers(item, fw, fh, false);
      const c = to({ x: b.x + b.w / 2, y: b.y + b.h / 2 }), top = to(b).y;
      const x = c.x - w / 2, y = item.turn ? c.y - (height || boxOf(shown).h) / 2 : top;
      item.to = { left: px(x - item.o.x), top: px(y - item.o.y), width: px(w), height: height ? px(height) : null };
      item.by = [fw, fh];
      Object.assign(shown.style, { left: item.to.left, top: item.to.top });
    }
    d.full = filled || d.full;
    kit.fillGuides(filled ? (k.includes("w") ? filled.left : filled.right) : null, null);
  }
  // A thing the layout places: the common width by the handle's share, Fill at its area's whole width. True when it fills.
  function inLayout(item, sx, common) {
    const { shown, b, full } = item;
    if (item.line) return false;
    if (item.group) {
      item.to = { width: px(b.w * sx), height: px(b.h * sx) };
      item.by = [sx, sx];
      Object.assign(shown.style, item.to);
      kit.scaleMembers(item, sx, sx, false);
      return false;
    }
    const w = Math.max(24, (common || b.w) * sx), fill = w >= full.w - SNAP;
    if (fill) shown.setAttribute("data-w", "fill"); else shown.removeAttribute("data-w");
    shown.style.width = fill ? "" : px(w);
    item.fill = fill;
    item.to = { width: fill ? null : px(w) };
    if (isMedia(item.el)) { shown.removeAttribute("data-h"); shown.style.height = ""; item.to.height = null; } // (its height follows, as one alone)
    return fill;
  }

  function turning(d, event, now) {
    let a = Math.atan2(now.y - d.c.y, now.x - d.c.x) * 180 / Math.PI + 90;
    a = ((event.shiftKey ? Math.round(a / 15) * 15 : Math.round(a)) % 360 + 360) % 360;
    if (a > 180) a -= 360;
    d.angle = a;
    const t = a * Math.PI / 180, round = (p) => {
      const x = p.x - d.c.x, y = p.y - d.c.y;
      return { x: d.c.x + x * Math.cos(t) - y * Math.sin(t), y: d.c.y + x * Math.sin(t) + y * Math.cos(t) };
    };
    for (const item of d.items) {
      const { shown, b } = item;
      if (item.line) { if (d.hand) item.to = kit.drawEnds(shown, round(item.ends[0]), round(item.ends[1]), item.o); continue; }
      let turn = Math.round(((item.turn + a) % 360 + 360) % 360 * 10) / 10;
      if (turn > 180) turn -= 360;
      item.to = { rotate: turn ? turn + "deg" : null };
      if (d.hand) {
        const c = round({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
        Object.assign(item.to, { left: px(c.x - b.w / 2 - item.o.x), top: px(c.y - b.h / 2 - item.o.y) });
        Object.assign(shown.style, { left: item.to.left, top: item.to.top });
      }
      shown.style.rotate = item.to.rotate || "";
    }
    kit.sayAngle(a);
  }

  // Let go: written into the file, one step, the same things selected. (Not moved: nothing.)
  function drop(d) {
    if (!d.changed) return;
    kit.loosen(d.several);
    for (const item of d.items) {
      const { el, shown } = item;
      if (!item.to) continue;
      if (item.line) { kit.writeEnds(el, item.to, item.o); continue; }
      if (item.fill !== undefined) { if (item.fill) el.setAttribute("data-w", "fill"); else el.removeAttribute("data-w"); if ("height" in item.to) el.removeAttribute("data-h"); }
      if (item.fixing && el.getAttribute("data-fit") !== "shrink") for (const one of [el, shown]) one.setAttribute("data-fit", "fixed");
      if (item.kids && item.by) kit.scaleMembers(item, ...item.by, true);
      kit.setStyle(el, item.to);
    }
    kit.commitChosen(d.several);
  }

  return { frame, start, move, drop, byHand };
};
