// draw.js: shapes, lines and arrows, connectors, and tables, for the editor (queue item 4, 2026-12-01).
//
// A shape or a line is one inline <svg class="shape"> in the slide, placed by hand like any
// moved thing (position:absolute; left; top; width; height, in px of the 1280x720 slide). Its
// settings are data attributes, the file's readable model of it:
//
//   data-shape   rect, rounded, ellipse, triangle, right-triangle, diamond, parallelogram, trapezoid,
//                pentagon, hexagon, octagon, star, star-6, plus, heart, arrow, arrow-left, arrow-up,
//                arrow-down, arrow-left-right, chevron, pointed-box, callout; line, arrow-line, elbow;
//                path, a freeform, its outline in data-path (SVG path data, its points fractions of the box)
//   data-fill    a role of the theme's palette (accent, panel, background, text, heading, muted,
//                alert, ok), "none", or any colour as #rrggbb (set by hand)
//   data-stroke  the same, for the outline or the line
//   data-width   the outline's width in px; data-dash: dash or dot; data-radius: corners in px
//   data-ends    for a line: start, end or both (arrowheads); data-from, data-to: its ends as
//                fractions of its box, "0,1"
//   data-text    the words inside a shape, lines split by "|"
//   data-valign  where those words sit: top or bottom (the middle without it)
//
// Its viewBox is its own size in px, so neither text nor outline is ever stretched; when the
// shape is resized or restyled, normalize() (theme/deck.js; called by editor.js on every change) writes its
// geometry anew from these settings: one element per line, in the theme's colours by CSS
// variables, so a theme change recolours every shape. A table is a plain <table class="deck-table">
// with a header row (<thead>), styled by the theme (deck.css); its tools are in tools/table.js, its cells in tables.js.
(() => {
  // The geometry (geometry, normalize, paint) is theme/deck.js's (window.SlideShapes): one
  // implementation, used by the editor, every viewer, the exported file and ./slide shot alike, so
  // a shape written by hand with only its data-* settings is drawn the same everywhere.
  const { ROLES, isLine, geometry, normalize } = window.SlideShapes;
  // In PowerPoint's order: the basic shapes, then the block arrows, then the callout (review item 20).
  const SHAPES = [["rect", "Rectangle"], ["rounded", "Rounded rectangle"], ["ellipse", "Ellipse"], ["triangle", "Triangle"], ["right-triangle", "Right triangle"],
    ["diamond", "Diamond"], ["parallelogram", "Parallelogram"], ["trapezoid", "Trapezoid"], ["pentagon", "Pentagon"], ["hexagon", "Hexagon"], ["octagon", "Octagon"],
    ["star", "Star"], ["star-6", "Six-pointed star"], ["plus", "Plus"], ["heart", "Heart"],
    ["arrow", "Block arrow"], ["arrow-left", "Block arrow left"], ["arrow-up", "Block arrow up"], ["arrow-down", "Block arrow down"], ["arrow-left-right", "Left-right arrow"],
    ["chevron", "Chevron"], ["pointed-box", "Pointed box"], ["callout", "Callout"]];
  const LINES = [["line", "Line"], ["arrow-line", "Arrow"], ["arrow-both", "Double arrow"], ["elbow", "Elbow arrow"]];
  const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  // A line's box for its two ends, and its ends from its box: theme/deck.js's (window.SlideShapes), shared with every page.
  const { lineBox, lineEnds } = window.SlideShapes;
  // Shift: the end at 0°, 45° or 90° from the other one, as far as the pointer.
  function straight(a, b) {
    const angle = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x + Math.cos(angle) * len, y: a.y + Math.sin(angle) * len };
  }

  // The markup of a new shape or line in a box of the slide.
  function markup(kind, box, extra = {}) {
    const attrs = { class: "shape", "data-shape": kind, ...extra };
    if (isLine(kind)) Object.assign(attrs, { "data-from": box.from || "0,0.5", "data-to": box.to || "1,0.5" });
    else if (!("data-fill" in attrs)) attrs["data-fill"] = "panel";
    const style = `position:absolute; left:${Math.round(box.x)}px; top:${Math.round(box.y)}px; width:${Math.max(4, Math.round(box.w))}px; height:${Math.max(4, Math.round(box.h))}px`;
    return `<svg ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(" ")} style="${style}" aria-hidden="true"></svg>`;
  }

  // ---------------------------------------------------------------- drawing one on the slide
  // As in PowerPoint: choose a shape, then drag on the slide to draw it (Shift keeps it square, or a
  // line at 0°, 45° or 90°); a click without dragging puts one of the usual size there; Esc stops.
  let drawing = null;
  // One of the usual size at a point of the slide: a shape around it, a line from it to the right (a click without
  // dragging, and the insert popup's "at that spot").
  const usual = (kind, at) => (isLine(kind) ? { x: at.x, y: at.y, w: 240, h: 0, dx: 240, dy: 0 } : { x: at.x - 120, y: at.y - 70, w: 240, h: 140 });
  function begin(host, kind) {
    if (kind === "path") { freeform(host); return; }
    stop();
    const slide = host.slideShown();
    if (!slide) return;
    const veil = host.el("div", { className: "edit-ui draw-veil", title: "Drag to draw; Shift keeps it square (a line straight); Esc stops" });
    // A line is shown as the line itself while it is drawn, from where the press was to the pointer.
    const ghost = isLine(kind) ? (() => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "draw-ghost-line");
      svg.innerHTML = '<line x1="0" y1="0" x2="0" y2="0"></line>';
      return svg;
    })() : host.el("div", { className: "draw-ghost" });
    // (On a phone the tap comes first: it puts one of the usual size there.)
    const named = (SHAPES.concat(LINES).find(([k]) => k === kind) || [kind, kind])[1].toLowerCase();
    const hint = host.el("div", { className: "edit-ui draw-hint" }, document.documentElement.classList.contains("ws-phone") ? `Tap the slide to put the ${named} there, or drag on it to draw one.` : `Drag on the slide to draw ${named}. Shift: square or straight. Esc stops.`);
    veil.append(ghost);
    document.body.append(veil, hint);
    const r = slide.getBoundingClientRect();
    Object.assign(veil.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    let start = null, startPx = null, startSnap = null, endSnap = null;
    const box = (event) => {
      const a = start, b = host.point(event);
      let dx = b.x - a.x, dy = b.y - a.y;
      if (event.shiftKey) {
        if (isLine(kind)) {
          const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
          dx = Math.cos(angle) * len; dy = Math.sin(angle) * len;
        } else { const side = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * side; dy = Math.sign(dy || 1) * side; }
      }
      return { x: Math.min(a.x, a.x + dx), y: Math.min(a.y, a.y + dy), w: Math.abs(dx), h: Math.abs(dy), dx, dy };
    };
    const down = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      veil.setPointerCapture(event.pointerId);
      start = host.point(event);
      startPx = [event.clientX, event.clientY];
      // A line begun on an element's place (the middle of a side) is attached there: a connector.
      startSnap = isLine(kind) && host.snapPort ? host.snapPort(start, null, !host.snapping) : null;
      if (startSnap) start = { ...startSnap.point };
    };
    const move = (event) => {
      if (!start) {
        // Before the press: an element's places show where a line may start.
        if (isLine(kind) && host.snapPort) host.snapPort(host.point(event), null, !host.snapping);
        return;
      }
      const b = box(event), s = r.width / (slide.offsetWidth || 1280);
      if (isLine(kind)) {
        endSnap = host.snapPort ? host.snapPort({ x: start.x + b.dx, y: start.y + b.dy }, startSnap ? startSnap.live : null, !host.snapping) : null;
        const end = endSnap ? endSnap.point : { x: start.x + b.dx, y: start.y + b.dy };
        const line = ghost.firstChild;
        ghost.style.display = "block";
        line.setAttribute("x1", start.x * s); line.setAttribute("y1", start.y * s);
        line.setAttribute("x2", end.x * s); line.setAttribute("y2", end.y * s);
        return;
      }
      Object.assign(ghost.style, { display: "block", left: b.x * s + "px", top: b.y * s + "px", width: b.w * s + "px", height: b.h * s + "px" });
    };
    const up = (event) => {
      if (!start) return;
      const dragged = Math.hypot(event.clientX - startPx[0], event.clientY - startPx[1]) > 5;
      let b = dragged ? box(event) : null;
      // A click without dragging: one of the usual size there (a line to the right).
      if (!b) b = usual(kind, start);
      if (isLine(kind)) {
        const end = dragged && endSnap ? endSnap.point : { x: start.x + b.dx, y: start.y + b.dy };
        b = { ...b, line: [start, end], attach: { from: startSnap, to: dragged ? endSnap : null } };
      }
      stop();
      place(host, kind, b);
    };
    const keys = (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); stop(); } };
    veil.addEventListener("pointerdown", down);
    veil.addEventListener("pointermove", move);
    veil.addEventListener("pointerup", up);
    document.addEventListener("keydown", keys, true);
    drawing = { veil, hint, keys };
  }
  function stop() {
    if (!drawing) return;
    const host = window.SlideEditor && window.SlideEditor.host;
    if (host && host.hidePorts) host.hidePorts();
    drawing.veil.remove();
    drawing.hint.remove();
    document.removeEventListener("keydown", drawing.keys, true);
    drawing = null;
  }
  // ---------------------------------------------------------------- drawing a freeform shape
  // As PowerPoint's Freeform (Lines ▸ Freeform): a click puts a corner; a click on the first corner, a double click or
  // Enter closes it, Backspace takes the last corner back, Esc stops. It becomes data-shape="path" with its corners
  // in data-path, fractions of its box (format SPEC), so it stretches with its box as any shape.
  function freeform(host) {
    stop();
    const slide = host.slideShown();
    if (!slide) return;
    const veil = host.el("div", { className: "edit-ui draw-veil", title: "Click each corner; click the first one again, double-click or press Enter to close it; Esc stops" });
    const ghost = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    ghost.setAttribute("class", "draw-ghost-line");
    ghost.innerHTML = "<polyline points=\"\"></polyline>";
    const hint = host.el("div", { className: "edit-ui draw-hint" }, "Click each corner of the shape. Click the first corner again, double-click or press Enter to close it. Backspace takes a corner back. Esc stops.");
    veil.append(ghost);
    document.body.append(veil, hint);
    const r = slide.getBoundingClientRect(), s = r.width / (slide.offsetWidth || 1280);
    Object.assign(veil.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    const corners = [];
    let pointer = null;
    const show = () => {
      ghost.style.display = "block";
      ghost.firstChild.setAttribute("points", corners.concat(pointer ? [pointer] : []).map((p) => `${p.x * s},${p.y * s}`).join(" "));
    };
    const finish = () => {
      stop();
      if (corners.length < 3) return;
      const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys);
      const w = Math.max(4, Math.max(...xs) - x), h = Math.max(4, Math.max(...ys) - y), f = (n) => Math.round(n * 10000) / 10000;
      const d = corners.map((p, k) => `${k ? "L" : "M"} ${f((p.x - x) / w)} ${f((p.y - y) / h)}`).join(" ") + " Z";
      host.insert(host.parse(markup("path", { x, y, w, h }, { "data-path": d })).firstElementChild);
    };
    const down = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const p = host.point(event);
      if (event.detail >= 2 || (corners.length >= 3 && Math.hypot(p.x - corners[0].x, p.y - corners[0].y) * s < 10)) { finish(); return; }
      corners.push(p);
      show();
    };
    const move = (event) => { pointer = host.point(event); if (corners.length) show(); };
    const keys = (event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); stop(); }
      else if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); finish(); }
      else if (event.key === "Backspace") { event.preventDefault(); event.stopPropagation(); corners.pop(); show(); }
    };
    veil.addEventListener("pointerdown", down);
    veil.addEventListener("pointermove", move);
    document.addEventListener("keydown", keys, true);
    drawing = { veil, hint, keys };
  }
  // A drawn box becomes a shape in the file. A line keeps which way it was drawn: its ends are
  // fractions of a box at least 20 px high and wide, so that a level line can still be grabbed.
  function place(host, kind, b) {
    let box = { x: b.x, y: b.y, w: b.w, h: b.h };
    if (isLine(kind)) {
      // Its ends exactly where they were drawn (b.line), or the box's corners in the way it was drawn (dx, dy).
      const dx = b.dx === undefined ? b.w : b.dx, dy = b.dy === undefined ? b.h : b.dy;
      const a = b.line ? b.line[0] : { x: dx >= 0 ? b.x : b.x + b.w, y: dy >= 0 ? b.y : b.y + b.h };
      const z = b.line ? b.line[1] : { x: a.x + dx, y: a.y + dy };
      box = lineBox(a, z);
    }
    // A connector's ends: data-from-on / data-to-on="<id>:<side>" (the element gets an id if it has none).
    const extra = {};
    for (const [end, snap] of Object.entries((b && b.attach) || {})) if (snap && host.idFor) extra[`data-${end}-on`] = `${host.idFor(snap.live)}:${snap.side}`;
    host.insert(host.parse(markup(kind, box, extra)).firstElementChild); // (in its wrapper, el-shape or el-line, which takes its place)
  }

  // ---------------------------------------------------------------- connectors (editor.js asks, with itself as host)
  // Every connector of the slide laid between what its ends are attached to (theme/deck.js: connect),
  // and its place copied into the file. True when the file changed.
  function reconnect(host) {
    const section = host.slideShown(), { sourceOf } = host;
    if (!window.SlideShapes || !section || !section.querySelector("svg.shape[data-from-on], svg.shape[data-to-on]")) return false;
    window.SlideShapes.connect(section);
    let changed = false;
    for (const shown of section.querySelectorAll("svg.shape[data-from-on], svg.shape[data-to-on]")) {
      const el = sourceOf(shown);
      if (!el) continue;
      // (its place is its wrapper's style, <div class="el el-line">; its ends and drawing the <svg>'s)
      const wrapped = host.isThing(el.parentElement) && shown.parentElement && sourceOf(shown.parentElement) === el.parentElement;
      for (const name of ["style", "data-from", "data-to", "viewBox"]) {
        const [from, to] = name === "style" && wrapped ? [shown.parentElement, el.parentElement] : [shown, el];
        if (from.getAttribute(name) !== null && to.getAttribute(name) !== from.getAttribute(name)) { to.setAttribute(name, from.getAttribute(name)); changed = true; }
      }
      if (changed && el.innerHTML !== shown.innerHTML) el.innerHTML = shown.innerHTML;
    }
    return changed;
  }
  // The elements an end may be attached to: what is on the slide, but lines and the line itself.
  function portTargets(host, except) {
    const section = host.slideShown(), { isObject, sourceOf } = host, isLineSvg = host.isLineSvg;
    return [...section.querySelectorAll("*")].filter((node) => node.deckSrc !== undefined && node !== section && node !== except
      && sourceOf(node) && isObject(sourceOf(node)) && !isLineSvg(node) && node.getClientRects().length && !(node.closest && node.closest(".edit-ui")));
  }
  // Near an element, its four places show; within reach of one, the end snaps to it; with View → Snap to guides off, none (the end comes loose).
  function snapPort(host, p, except, loose) {
    const { ui, rectOf, scale } = host;
    ui.ports.hidden = true;
    if (loose) return null;
    // Of every element near the pointer, the place nearest to it; with none within reach, the nearest element's places show.
    let near = null, best = null;
    for (const node of portTargets(host, except)) {
      const r = rectOf(window.SlideShapes.attached(node)); // (a picture's own box, not its wider wrapper's: as deck.js connect meets it)
      const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w)), dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h)), d = Math.hypot(dx, dy);
      if (d > 30) continue;
      if (!near || d < near.d) near = { node, r, d };
      const at = window.SlideShapes.ports(r);
      for (const side of window.SlideShapes.SIDES) {
        const reach = Math.hypot(at[side].x - p.x, at[side].y - p.y);
        if (reach <= 12 && (!best || reach < best.reach)) best = { node, r, side, point: at[side], reach };
      }
    }
    const shown = best || near;
    if (!shown) return null;
    Object.assign(ui.ports.style, { left: shown.r.x + "px", top: shown.r.y + "px", width: shown.r.w + "px", height: shown.r.h + "px" });
    ui.ports.style.setProperty("--k", String(1 / scale()));
    for (const dot of ui.ports.children) dot.classList.toggle("on", !!best && dot.dataset.side === best.side);
    ui.ports.hidden = false;
    return best ? { live: best.node, side: best.side, point: best.point } : null;
  }
  const hidePorts = (host) => { if (host.ui.ports) host.ui.ports.hidden = true; };

  // ---------------------------------------------------------------- tables
  function table(rows, cols) {
    // Empty cells, as PowerPoint's (a click in one types there; theme/deck.css keeps them a line tall).
    const head = "<th></th>".repeat(cols);
    const body = Array.from({ length: rows - 1 }, () => "<tr>" + "<td></td>".repeat(cols) + "</tr>").join("");
    return `<table class="deck-table"><thead><tr>${head}</tr></thead>${body ? `<tbody>${body}</tbody>` : ""}</table>`;
  }
  // One change of a table; the table stays selected. Its look is changed here (the header row, banded rows, the theme's
  // look); its rows, columns, cells and a column's alignment are editor/tables.js's, which knows merged cells and the
  // selected ones.
  function tableChange(host, how) {
    const t = host.selected && host.inner(host.selected); // (the table inside its wrapper)
    if (!t || t.localName !== "table") return;
    if (how !== "header" && how !== "stripes" && how !== "plain") { window.SlideTables.change(how); return; }
    host.endText();
    if (how === "header") {
      const head = t.querySelector("thead"), first = t.querySelector("tr");
      if (head) {
        // The header row becomes an ordinary first row.
        const body = t.querySelector("tbody") || t.appendChild(document.createElement("tbody"));
        for (const r of [...head.children].reverse()) {
          for (const th of [...r.children]) { const td = document.createElement("td"); td.append(...th.childNodes); for (const a of th.attributes) td.setAttribute(a.name, a.value); th.replaceWith(td); }
          body.prepend(r);
        }
        head.remove();
      } else if (first) {
        const made = document.createElement("thead");
        for (const td of [...first.children]) { const th = document.createElement("th"); th.append(...td.childNodes); for (const a of td.attributes) th.setAttribute(a.name, a.value); td.replaceWith(th); }
        // (After a caption and the columns' widths, as the format has them.)
        const before = [...t.querySelectorAll(":scope > caption, :scope > colgroup")].pop();
        if (before) before.after(made); else t.prepend(made);
        made.append(first);
      }
    } else if (how === "stripes") {
      t.classList.toggle("plain-rows");
    } else {
      // The theme's table look (deck-table: its header row filled, banded rows) or plain (lines under the rows only).
      t.classList.toggle("deck-table");
      if (!t.classList.length) t.removeAttribute("class");
    }
    host.commitSelect(t);
  }
  const hasHeader = (t) => !!(t && t.querySelector("thead"));

  // (place: also for the checks, a shape drawn into a box of the slide without the pointer.)
  window.SlideDraw = { SHAPES, LINES, isLine, begin, freeform, stop, place, usual, normalize, geometry, table, tableChange, hasHeader, ROLES, lineBox, lineEnds, straight, reconnect, snapPort, hidePorts };
})();
