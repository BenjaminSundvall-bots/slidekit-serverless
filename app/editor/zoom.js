// zoom.js: zooming the slide in the editor, as PowerPoint and Google Slides do. Ctrl (⌘) and the
// scroll wheel, or a pinch on a trackpad or a touch screen, zoom in and out about the pointer; while
// the slide is larger than its room, the plain wheel moves it about (Shift: sideways). The status
// bar has − 72% + and Fit; View → Zoom the same with keys. Fit is the default and what the slide
// comes back to; the zoom is the page's own (never in the file, the preferences or the viewer).
//
// The zoom is a scale of the slide's own size (100%: one slide pixel to one screen pixel, as
// PowerPoint's percentages), or null for Fit. workspace.js's fit() asks place() where the stage goes
// and clips it to the slide's room, so the list, panels and notes stay where they are.
(() => {
  const core = window.SlideCore;
  const MIN = 0.1, MAX = 8;
  const PRESETS = [0.5, 0.75, 1, 1.5, 2, 3];
  let scale = null, panX = 0, panY = 0, last = null, relayout = () => {}, widget = null, frame = 0;

  // Where the stage goes: `box` the room for the slide less its margin, `k` the scale that fits it.
  function place(box, k, cw, ch) {
    const s = scale === null ? k : scale;
    const width = Math.floor(cw * s), height = Math.floor(ch * s);
    const centred = (start, len, size) => start + (len - size) / 2;
    // Larger than the room: kept so no margin opens inside its edge; smaller: in the middle.
    const axis = (start, len, size, pan) => (size <= len ? centred(start, len, size) : Math.min(start, Math.max(start + len - size, centred(start, len, size) + pan)));
    const left = axis(box.x, box.w, width, panX), top = axis(box.y, box.h, height, panY);
    if (scale !== null) { panX = left - centred(box.x, box.w, width); panY = top - centred(box.y, box.h, height); }
    // (The scale the slide is drawn at: its stage's whole pixels, Reveal fitting the slide into them. At Fit the stage is
    // floored from k, so the scale drawn is a little under k on one side; the pointer's point is reckoned at the scale
    // drawn, or a zoom about it drifts by that difference times the zoom.)
    last = { box, k, s: Math.min(width / cw, height / ch), cw, ch, left, top, width, height };
    show();
    return last;
  }

  // The zoom set to `s`, the slide's point under (x, y) on the screen kept under it.
  function zoomTo(s, x, y) {
    if (!last) return;
    s = Math.max(MIN, Math.min(MAX, s));
    if (x === undefined) { x = last.box.x + last.box.w / 2; y = last.box.y + last.box.h / 2; }
    anchor(s, (x - last.left) / last.s, (y - last.top) / last.s, x, y);
  }
  // The zoom set to `s` with the slide's point (u, v), in slide pixels, at (x, y) on the screen.
  function anchor(s, u, v, x, y) {
    s = Math.max(MIN, Math.min(MAX, s));
    // (Within 3% of Fit it snaps to Fit, so the wheel finds it again.)
    if (Math.abs(s - last.k) / last.k < 0.03) { fit(); return; }
    scale = s;
    panX = x - u * s - (last.box.x + (last.box.w - last.cw * s) / 2);
    panY = y - v * s - (last.box.y + (last.box.h - last.ch * s) / 2);
    // (Taken as placed until the next frame draws it, so several wheel steps in one frame add up.)
    last = { ...last, s, left: x - u * s, top: y - v * s, width: Math.floor(last.cw * s), height: Math.floor(last.ch * s) };
    soon();
  }
  function fit() {
    scale = null; panX = panY = 0;
    if (last) last = { ...last, s: last.k };
    soon();
  }
  const now = () => (last ? last.s : 1);
  // The next step of the presets (and Fit) up or down, about the screen's point (x, y) when given (the wheel's
  // pointer; else the middle). Fit comes back centred, as it opens.
  function step(up, x, y) {
    const s = now(), k = last ? last.k : 1;
    const marks = [...PRESETS, k].sort((a, b) => a - b);
    const next = up ? marks.find((m) => m > s * 1.01) : [...marks].reverse().find((m) => m < s * 0.99);
    if (next === undefined) zoomTo(up ? Math.min(MAX, s * 1.5) : Math.max(MIN, s / 1.5), x, y);
    else if (next === k) fit();
    else zoomTo(next, x, y);
  }
  const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; relayout(); }); };

  // ---------------------------------------------------------------- the wheel, a pinch, the keys
  // Over the slide's room only (not the list, the notes or a panel), and never in the viewer.
  // (What floats over the slide, the selection's box and handles, the floating toolbar, a hint, is the slide's room
  // too: Ctrl and the wheel there zoom the slide, never the page. A menu, a dialog or a panel opened over it is not.)
  const overRoom = (event) => {
    const html = document.documentElement;
    if (!last || !html.classList.contains("workspace") || html.classList.contains("handout-focus")) return false;
    const t = event.target;
    if (t && t.closest && t.closest(".mb-menu, .ws-menu, .tb-menu, .mf-menu, .edit-overflow-menu, .edit-dialog, dialog, .cm-panel, .sp-panel, .ws-list, .edit-notes, .edit-code, .ws-chat")) return false;
    const r = roomRect();
    return r && event.clientX >= r.x && event.clientX <= r.x + r.w && event.clientY >= r.y && event.clientY <= r.y + r.h;
  };
  let room = null; // the slide's whole room, margin included (the clip)
  const roomRect = () => room;
  // Ctrl and the wheel, or a trackpad's pinch (the wheel with Ctrl held, in small steps), go through the status
  // bar's stops (50% 75% 100% 150% 200% 300% and Fit), about the pointer (Benjamin, 2026-12-04): one notch of a
  // wheel is one stop; a pinch's small steps add up to one stop per NOTCH pixels; a pause starts afresh.
  const NOTCH = 50;
  let pinched = 0, pinchedAt = 0;
  function wheel(event) {
    if (!overRoom(event)) return;
    const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? innerHeight : 1;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const d = event.deltaY * unit, t = performance.now();
      if (!d) return;
      if (t - pinchedAt > 350 || Math.sign(d) !== Math.sign(pinched)) pinched = 0;
      pinchedAt = t;
      pinched += d;
      if (Math.abs(d) < NOTCH && Math.abs(pinched) < NOTCH) return;
      pinched = 0;
      step(d < 0, event.clientX, event.clientY);
      return;
    }
    if (scale === null || !last) return; // plain scroll at Fit: as before
    const wide = last.width > last.box.w, tall = last.height > last.box.h;
    let dx = event.deltaX * unit, dy = event.deltaY * unit;
    if (event.shiftKey && !dx) { dx = dy; dy = 0; }
    if (!(wide && dx) && !(tall && dy)) return;
    event.preventDefault();
    panX -= dx; panY -= dy;
    soon();
  }
  // Safari's own pinch on a trackpad.
  let gestureFrom = null;
  function gesture(event) {
    if (event.type === "gesturestart") { if (!overRoom(event)) return; gestureFrom = now(); }
    if (gestureFrom === null) return;
    event.preventDefault();
    if (event.type === "gestureend") { gestureFrom = null; return; }
    zoomTo(gestureFrom * event.scale, event.clientX, event.clientY);
  }
  // Two fingers on a touch screen: pinch to zoom, and move the slide with them; a drag the first
  // finger had begun is put back first (the editor's Esc rule).
  const touches = new Map();
  let pinch = null;
  function touchDown(event) {
    if (event.pointerType !== "touch") return;
    if (!touches.size && !overRoom(event)) return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size === 2) {
      try { window.SlideEditor.internal.cancelDrag(); } catch (error) { /* nothing was being dragged */ }
      const [a, b] = [...touches.values()], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      // (The slide's point between the fingers stays between them.)
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: now(), u: (x - last.left) / last.s, v: (y - last.top) / last.s };
      event.stopPropagation();
      event.preventDefault();
    }
  }
  function touchMove(event) {
    if (!touches.has(event.pointerId)) return;
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!pinch || touches.size < 2) return;
    event.stopPropagation();
    event.preventDefault();
    const [a, b] = [...touches.values()];
    anchor(pinch.s * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), pinch.u, pinch.v, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  function touchUp(event) {
    if (!touches.delete(event.pointerId)) return;
    if (pinch) { event.stopPropagation(); if (touches.size < 2) pinch = null; }
  }
  function keys(event) {
    if (!document.documentElement.classList.contains("workspace")) return;
    const is = (action) => core.keys.is(event, action);
    const act = is("editor.zoom-in") ? () => step(true) : is("editor.zoom-out") ? () => step(false) : is("editor.zoom-fit") ? fit : null;
    if (!act) return;
    // Ctrl+0 at Fit already is the browser's own again (the page's zoom back to 100%): nothing of the slide's to undo.
    if (act === fit && scale === null && !event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    act();
  }

  // ---------------------------------------------------------------- the status bar's − 72% + Fit
  const pct = (s) => Math.round(s * 100) + "%";
  function build() {
    const b = (text, title, run, cls) => core.button(text, title, run, "ws-status-b " + cls);
    const out = b("−", `Zoom out (${core.keys.label("editor.zoom-out")}, or Ctrl and the scroll wheel)`, () => step(false), "zm-out");
    const pick = core.h("select", { className: "zm-pick", title: "Zoom: how large the slide is drawn here (100% is its own size)", "aria-label": "Zoom" });
    pick.addEventListener("change", () => { if (pick.value === "fit") fit(); else zoomTo(Number(pick.value)); pick.blur(); });
    const inn = b("+", `Zoom in (${core.keys.label("editor.zoom-in")}, or Ctrl and the scroll wheel)`, () => step(true), "zm-in");
    const fitB = b("Fit", `Fit the slide to the window (${core.keys.label("editor.zoom-fit")})`, () => fit(), "zm-fit");
    widget = core.h("span", { className: "zm" }, out, pick, inn, fitB);
    widget.pick = pick; widget.fitB = fitB;
    return widget;
  }
  let said = "";
  function show() {
    if (!widget || !last) return;
    // (Only when it changed: nothing is drawn again for nothing.)
    const now1 = (scale === null ? "fit" : "z") + pct(last.s);
    if (now1 === said) return;
    said = now1;
    const pick = widget.pick;
    pick.textContent = "";
    const add = (value, text) => pick.append(core.h("option", { value, textContent: text }));
    add("fit", `Fit (${pct(last.k)})`);
    for (const p of PRESETS) add(String(p), pct(p));
    if (scale === null) pick.value = "fit";
    else if (PRESETS.some((p) => Math.abs(p - scale) < 0.001)) pick.value = String(PRESETS.find((p) => Math.abs(p - scale) < 0.001));
    else { add("now", pct(scale)); pick.value = "now"; pick.lastChild.hidden = true; }
    widget.fitB.classList.toggle("on", scale === null);
    widget.fitB.setAttribute("aria-pressed", String(scale === null));
  }

  function start(options) {
    relayout = options.relayout;
    // (Reveal draws a slide at most twice its size by default.)
    try { window.Reveal.configure({ maxScale: MAX, minScale: 0.05 }); } catch (error) { /* not up yet */ }
    addEventListener("wheel", wheel, { passive: false, capture: true });
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) addEventListener(type, gesture, { passive: false, capture: true });
    addEventListener("pointerdown", touchDown, true);
    addEventListener("pointermove", touchMove, { capture: true, passive: false });
    addEventListener("pointerup", touchUp, true);
    addEventListener("pointercancel", touchUp, true);
    document.addEventListener("keydown", keys, true);
    build();
    show();
    return widget;
  }

  window.SlideZoom = {
    start, place, fit, step, zoomTo,
    setRoom(r) { room = r; },
    // At Fit, the stage where workspace.js's fit() put it in the end (moved down, or made smaller, for a slide's name of
    // several lines over it): the point under the pointer is reckoned from there, so a zoom about it keeps it still.
    placed(at) { if (last && scale === null) last = { ...last, left: at.left, top: at.top, width: at.width, height: at.height, s: Math.min(at.width / last.cw, at.height / last.ch) }; },
    zoomed: () => scale !== null,
    // For the checks and the menus: the scale now (1 is 100%), Fit's, and whether it is Fit.
    state: () => ({ scale: last ? last.s : null, fit: last ? last.k : null, isFit: scale === null, left: last && last.left, top: last && last.top }),
    PRESETS,
  };
})();
