// annotate.js: marking on the slides while presenting. A laser pointer, a pen, arrows,
// rectangles and ellipses, numbered markers, an eraser, undo and clear, in six colours or one's own, any width from
// thin to thick and three line types. deck.js fetches this file the first time a tool is asked for (its key, or the
// marker button in the control bar). An exported snapshot holds it as text and runs it then; a PDF and a thumbnail never have it.
//
// Marks are never saved. They live in this page's memory, per slide, for as long as the page
// is open: going to another slide and back shows them again, reloading clears them. Nothing
// is written to a slide file, nothing reaches git.
//
// A mark is drawn in an <svg> that lies over its slide and uses the slide's own 1280x720
// coordinates, so it stays glued to the slide whatever the window does. The svg takes the
// mouse only while a tool is active; otherwise a video under it stays clickable.
//
// With the speaker view open (S), the speaker's "current slide" preview and the main window
// send each other every change, so marks and the laser made in one show in the other; a mark
// being drawn is sent as it grows, once per frame and only its new points ("drawing").
(() => {
  const host = window.SlideDeck;
  const Reveal = window.Reveal;
  const root = document.documentElement;
  const W = host.config.width, H = host.config.height;
  const { COLOURS, WIDTH, DASHES } = window.SlideMarkBar; // (the bar, loaded before this: markbar.js)
  const marks = new Map(); // slide file -> the marks on it, oldest first
  // Undo and redo, per slide, step by step (2026-12-01): each change (a mark drawn, one erased, the
  // slide cleared) keeps the marks as they were before it, so Ctrl+Z (or U) brings them back and
  // Ctrl+Y (or Ctrl+Shift+Z) goes forward again; clearing the slide is one step.
  const undone = new Map(), before = new Map();
  function remember(file) {
    before.set(file, [...(before.get(file) || []), marks.get(file) || []].slice(-200));
    undone.set(file, []);
  }
  // (colour: its place in COLOURS, or a colour of one's own as #rrggbb; width: in the slide's px)
  const state = { tool: null, colour: 0, width: WIDTH.start, dash: 0, open: false, folded: true };
  let drawing = null, strip = null, serial = 0;
  const laser = { points: [], frame: 0 };

  const style = document.createElement("style");
  style.textContent = `
    .deck-marks { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 20; overflow: visible; pointer-events: none; touch-action: none; }
    :root.marking .reveal .slides section.present > .deck-marks { pointer-events: all; cursor: crosshair; }
    :root.marking[data-mark-tool="laser"] .reveal .slides section.present > .deck-marks { cursor: none; }
    :root.marking[data-mark-tool="eraser"] .reveal .slides section.present > .deck-marks { cursor: cell; }
    :root.marking .reveal, :root.marking .reveal .slides section.present > .deck-marks { touch-action: none; }
    :root.editing .deck-marks { display: none; }
    /* (Without this a mark took the sheet's own pointer-events: all, and with it the whole area a curve encloses.) */
    .deck-marks [data-mark] { pointer-events: none; }
    .deck-marks .hit { stroke: transparent; fill: none; pointer-events: none; }
    :root[data-mark-tool="eraser"] .deck-marks .hit { pointer-events: stroke; }
    :root[data-mark-tool="eraser"] .deck-marks .spot { pointer-events: all; }
    .deck-marks text { user-select: none; -webkit-user-select: none; }
    .deck-annotate {
      position: fixed; right: 16px; bottom: 62px; z-index: 41;
      box-sizing: border-box; padding: var(--ui-space-1, 4px) 6px; background: rgba(41, 40, 38, 0.92); border: var(--ui-line-width, 1px) solid rgba(243, 242, 239, 0.12);
      border-radius: var(--ui-radius-dialog, 10px); box-shadow: 0 4px 18px rgba(0, 0, 0, 0.28);
      opacity: 0; visibility: hidden; transition: opacity 0.25s, visibility 0.25s;
    }
    .deck-controls.shown ~ .deck-annotate.open, .deck-annotate.active { opacity: 1; visibility: visible; }
    /* Folded, as it starts: one small button in the corner, the tool in hand on it, which unfolds it. */
    .deck-annotate .deck-fold { display: none; place-items: center; box-sizing: border-box; width: 44px; height: 44px; margin: 0; padding: 0; border: 0; border-radius: var(--ui-round, 999px); background: transparent; color: #f3f2ef; cursor: pointer; touch-action: manipulation; }
    .deck-annotate .deck-fold svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .deck-annotate .deck-fold::after { content: ""; position: absolute; left: 50%; bottom: 6px; width: 16px; height: 3px; margin-left: -8px; border-radius: var(--ui-radius-small, 3px); background: var(--in-hand, transparent); }
    .deck-annotate.folded { padding: 0; border-radius: var(--ui-round, 999px); }
    .deck-annotate.folded .deck-fold { display: grid; }
    .deck-annotate.folded .mk-row { display: none; }
    /* While a stroke is drawn it is out of the way, so that one can draw where it sits. */
    .deck-annotate.drawing, .deck-controls.shown ~ .deck-annotate.drawing { opacity: 0; visibility: hidden; transition-duration: 0.1s; }
    @media print { .deck-marks { display: none; } }`;
  document.head.append(style);

  const section = () => Reveal.getCurrentSlide();
  // Marks belong to a place in the talk: a slide shown at two places is marked at each on its own.
  const fileOf = (slide) => (slide && slide.closest("[data-at]") ? slide.closest("[data-at]").dataset.at : "");
  const dark = (slide) => slide.classList.contains("has-dark-background");
  const el = window.SlideShapes.svgEl;

  // ------------------------------------------------------------------ drawing a mark

  // (theme/deck.js draws it; an arrow's head grows with the line's width.)
  function path(mark) {
    const head = Math.max(14, mark.width * 3.5);
    if (mark.kind !== "number") return window.SlideShapes.markPath(mark.kind, mark.points, head);
    // A numbered marker's pointer line: an arrow from its circle's edge; none while it would be shorter than its head.
    const a = mark.points[0], b = mark.points[mark.points.length - 1], long = Math.hypot(b[0] - a[0], b[1] - a[1]), r = radius(mark);
    return long < r + head ? "" : window.SlideShapes.markPath("arrow", [[a[0] + (b[0] - a[0]) * r / long, a[1] + (b[1] - a[1]) * r / long], b], head);
  }
  // A numbered marker's circle in the slide's px: with the stroke's width, never less than what reads from the back of a room.
  const radius = (mark) => Math.max(22, 13 + mark.width * 1.8);
  // White or black, whichever reads on a colour.
  function readsOn(colour) {
    const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(colour.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return 1.05 / (light + 0.05) >= (light + 0.05) / 0.055 ? "#ffffff" : "#111317";
  }
  // The next number on a slide: one more than its highest, so what Undo took away is given again.
  const nextNumber = () => Math.max(0, ...(marks.get(fileOf(section())) || []).map((mark) => mark.n || 0)) + 1;
  function shape(mark, slide) {
    const group = el("g", { "data-mark": mark.id, "data-kind": mark.kind });
    const d = path(mark);
    const dash = window.SlideMarkBar.dashes(mark.dash, mark.width);
    const colour = mark.colour === "ink" ? (dark(slide) ? "#ffffff" : "#111317") : mark.colour;
    const line = el("path", { d, fill: "none", stroke: colour,
      "stroke-width": mark.width, "stroke-linecap": "round", "stroke-linejoin": "round" });
    if (dash) line.setAttribute("stroke-dasharray", dash);
    group.append(line, el("path", { d, class: "hit", "stroke-width": Math.round(mark.width + Math.max(18, 16 / (Reveal.getScale() || 1))) })); // (the eraser's reach: 8 px of the screen at least on each side, for a finger)
    if (mark.kind === "number") {
      const [x, y] = mark.points[0], r = radius(mark), over = readsOn(colour), words = String(mark.n);
      const text = el("text", { x, y, fill: over, "text-anchor": "middle", "dominant-baseline": "central", "font-size": Math.round(r * (words.length > 1 ? 1.05 : 1.3)), "font-weight": 700, "font-family": "system-ui, sans-serif" });
      text.textContent = words;
      group.append(el("circle", { class: "spot", cx: x, cy: y, r, fill: colour, stroke: over, "stroke-width": 2 }), text);
    }
    return group;
  }
  // The svg over a slide, made when first needed and filled from what is remembered for it.
  function sheet(slide) {
    let svg = slide.querySelector(":scope > .deck-marks");
    if (!svg) {
      svg = el("svg", { class: "deck-marks", viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
      for (const [name, handler] of [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", up], ["pointerleave", left]]) svg.addEventListener(name, handler);
      slide.append(svg);
    }
    return svg;
  }
  function redraw(slide) {
    if (!slide) return;
    const kept = marks.get(fileOf(slide)) || [];
    if (!kept.length && !slide.querySelector(":scope > .deck-marks") && !state.tool) return;
    const svg = sheet(slide);
    svg.replaceChildren(...kept.map((mark) => shape(mark, slide)));
    if (drawing && drawing.group) svg.append(drawing.group); // (the other window changed something meanwhile)
    showFar();
  }

  // ------------------------------------------------------------------ the other window

  // The main window and the speaker view's current-slide preview tell each other what changed.
  function tell(message) {
    const other = host.leading ? host.upstream() : host.peer();
    try { if (other) other.postMessage(JSON.stringify({ namespace: "deck-annotate", ...message }), "*"); } catch (error) { /* it is gone */ }
  }
  const changed = (file) => { tell({ op: "marks", file, marks: marks.get(file) || [] }); steps(); };
  // The mark being drawn here, told as it grows: at most once per frame, and only the points from the first that is not
  // as it was last told (Shift's segment changes the last ones). Without one: it came to nothing.
  const near = { frame: 0, id: "", points: [] };
  function growing() {
    if (!near.frame) near.frame = requestAnimationFrame(() => {
      near.frame = 0;
      if (!drawing || !drawing.mark) return;
      const { points, ...mark } = drawing.mark;
      if (near.id !== mark.id) Object.assign(near, { id: mark.id, points: [] });
      let keep = 0;
      while (keep < points.length && points[keep] === near.points[keep]) keep += 1;
      if (keep === points.length && keep === near.points.length) return;
      near.points = [...points];
      tell({ op: "drawing", file: fileOf(section()), mark, keep, points: points.slice(keep) });
    });
  }
  function dropped() {
    if (near.id) tell({ op: "drawing" });
    near.id = "";
  }
  // The one being drawn in the other window, over the marks of its slide until it comes as a mark, or as nothing.
  let far = null;
  function showFar() {
    if (!far || !section() || fileOf(section()) !== far.file) return;
    if (!far.group || !far.group.isConnected) {
      far.group = shape(far.mark, section());
      far.group.removeAttribute("data-mark"); // (not a mark yet: the eraser leaves it)
      far.group.setAttribute("data-drawing", "");
      sheet(section()).append(far.group);
    } else for (const part of far.group.children) part.setAttribute("d", path(far.mark));
  }
  function farGrows(data) {
    if (!data.mark || (far && far.mark.id !== data.mark.id)) { if (far && far.group) far.group.remove(); far = null; }
    if (!data.mark || (!far && data.keep)) return; // (this window opened in the middle of it: the whole mark comes at its end)
    far = far || { file: data.file, mark: { ...data.mark, points: [] } };
    far.mark.points = [...far.mark.points.slice(0, data.keep), ...data.points];
    showFar();
  }
  // Whether there is anything to undo or redo on this slide: the buttons are greyed when not.
  const canUndo = () => !!(before.get(fileOf(section())) || []).length;
  const canRedo = () => !!(undone.get(fileOf(section())) || []).length;
  function steps() { if (strip || host.cockpit) refresh(); }
  function heard(data) {
    if (data.op === "hello") { for (const [file, kept] of marks) tell({ op: "marks", file, marks: kept }); return; }
    if (data.op === "marks") {
      // (A mark made in the other window is a new one here too: a redo would put back marks without it.)
      if (JSON.stringify(data.marks) !== JSON.stringify(marks.get(data.file) || [])) undone.set(data.file, []);
      marks.set(data.file, data.marks);
      steps();
      if (far && data.marks.some((mark) => mark.id === far.mark.id)) far = null;
      if (fileOf(section()) === data.file) redraw(section());
    } else if (data.op === "drawing") {
      farGrows(data);
    } else if (data.op === "laser" && fileOf(section()) === data.file) {
      spot(data.at);
    }
  }

  // ------------------------------------------------------------------ the laser

  // A bright dot with a short tail that fades within a quarter of a second. Nothing is kept.
  function spot(at) {
    if (at) laser.points.push({ at, time: performance.now() });
    else laser.points = [];
    if (!laser.frame) laser.frame = requestAnimationFrame(glow);
  }
  function glow() {
    laser.frame = 0;
    const svg = section() && sheet(section());
    const now = performance.now();
    laser.points = laser.points.filter((p) => now - p.time < 260);
    if (!svg) return;
    svg.querySelectorAll(".laser").forEach((old) => old.remove());
    const last = laser.points[laser.points.length - 1];
    if (!last) return;
    if (laser.points.length > 1) {
      svg.append(el("polyline", { class: "laser", points: laser.points.map((p) => p.at.join(",")).join(" "), fill: "none", stroke: "#ff2a2a",
        "stroke-width": 7, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0.45, "pointer-events": "none" }));
    }
    svg.append(el("circle", { class: "laser", cx: last.at[0], cy: last.at[1], r: 9, fill: "#ff2a2a", stroke: "#ffffff", "stroke-width": 2, "pointer-events": "none",
      style: "filter: drop-shadow(0 0 6px #ff2a2a)" }));
    laser.frame = requestAnimationFrame(glow);
  }

  // ------------------------------------------------------------------ the mouse, a finger, a pen

  function point(event) {
    const box = event.currentTarget.getBoundingClientRect();
    return [Math.round((event.clientX - box.left) / box.width * W * 10) / 10, Math.round((event.clientY - box.top) / box.height * H * 10) / 10];
  }
  // With Shift: an arrow keeps to 0, 45 or 90 degrees, a box becomes a square and an ellipse a circle
  // (the pen's straight segments are SlideShapes.penTo, theme/deck.js).
  function constrained(mark, to, shift) {
    if (!shift) return to;
    const from = mark.points[0], dx = to[0] - from[0], dy = to[1] - from[1];
    if (mark.kind === "arrow" || mark.kind === "number") {
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), length = Math.hypot(dx, dy);
      return [Math.round(from[0] + length * Math.cos(angle)), Math.round(from[1] + length * Math.sin(angle))];
    }
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return [from[0] + side * Math.sign(dx || 1), from[1] + side * Math.sign(dy || 1)];
  }
  function erase(event) {
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const group = hit && hit.closest("[data-mark]");
    if (!group) return;
    const file = fileOf(section());
    remember(file);
    marks.set(file, (marks.get(file) || []).filter((mark) => mark.id !== group.dataset.mark));
    redraw(section());
    changed(file);
  }
  function down(event) {
    if (!state.tool || root.classList.contains("editing") || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (event.pointerType === "touch" && !event.isPrimary) return; // a second finger, or the palm, draws nothing
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (state.tool === "laser") { spot(point(event)); return; }
    if (state.tool === "eraser") { drawing = { erasing: true }; aside(); erase(event); return; }
    const mark = { id: `${host.leading ? "s" : "m"}${Date.now().toString(36)}${serial += 1}`, kind: state.tool, colour: colourOf(state.colour),
      width: state.width, dash: DASHES[state.dash], points: [point(event)] };
    if (mark.kind === "number") mark.n = nextNumber();
    if (bar) bar.close();
    drawing = { mark, points: mark.points, group: shape({ ...mark, points: [mark.points[0], mark.points[0]] }, section()) };
    event.currentTarget.append(drawing.group);
    aside();
    if (host.cockpit) report(); // (its popups close)
  }
  function move(event) {
    if (state.tool === "laser") {
      const at = point(event);
      spot(at);
      tell({ op: "laser", file: fileOf(section()), at });
      return;
    }
    if (!drawing) return;
    if (drawing.erasing) { erase(event); return; }
    if (drawing.mark.kind === "pen") { penned(point(event), event.shiftKey); return; }
    drawing.mark.points[1] = constrained(drawing.mark, point(event), event.shiftKey);
    shown();
  }
  function shown() {
    const d = path(drawing.mark);
    for (const part of drawing.group.children) part.setAttribute("d", d);
    growing();
  }
  // The pen's stroke with the pointer at `at`: freehand, or with Shift a straight segment.
  function penned(at, shift) {
    window.SlideShapes.penTo(drawing, at, shift, 2.5);
    drawing.mark.points = drawing.points;
    shown();
  }
  // Shift pressed or let go with the pointer still: a straight segment begins or is fixed, there.
  // (In the presenter view the keyboard is the page's around this one, which passes it on: act "shift".)
  function shifted(down) {
    if (drawing && drawing.mark && drawing.mark.kind === "pen") penned(drawing.at || drawing.points[0], down);
  }
  function up(event) {
    if (drawing && drawing.mark && drawing.mark.kind === "pen") penned(drawing.at || drawing.points[0], event.shiftKey);
    const done = drawing;
    drawing = null;
    aside();
    if (!done || done.erasing) return;
    done.group.remove();
    const mark = done.mark;
    if (mark.kind === "number" && !path(mark)) mark.points.length = 1; // (a tap, or a drag too short to point: the number alone)
    else if (mark.kind !== "pen" && mark.points.length < 2) { dropped(); return; } // a click without a drag
    const [a, b] = [mark.points[0], mark.points[mark.points.length - 1]];
    if (mark.kind !== "pen" && mark.kind !== "number" && Math.hypot(b[0] - a[0], b[1] - a[1]) < 4) { dropped(); return; }
    if (mark.kind === "pen" && mark.points.length < 2) mark.points.push([a[0] + 0.1, a[1]]); // a dot
    const file = fileOf(section());
    remember(file);
    marks.set(file, [...(marks.get(file) || []), mark]);
    redraw(section());
    changed(file);
    near.id = "";
    if (event) event.preventDefault();
  }
  function left() {
    if (state.tool === "laser") { spot(null); tell({ op: "laser", file: fileOf(section()), at: null }); }
  }

  // ------------------------------------------------------------------ the strip above the control bar

  let bar = null, handle = null; // markbar.js's, and the button it is folded to
  const aside = () => { if (strip) strip.classList.toggle("drawing", !!drawing); };
  function fold(folded) {
    state.folded = folded;
    refresh();
    if (!folded) bar.fit();
  }
  function build() {
    const into = document.querySelector(".reveal");
    bar = window.SlideMarkBar.build({ act, dark: true, fold: () => fold(true), room: () => innerWidth - 46, scale: () => Reveal.getScale(), after: (event, b) => { if (event.detail > 0) b.blur(); } });
    strip = bar.el;
    strip.classList.add("deck-annotate");
    strip.setAttribute("aria-label", "Annotation tools");
    strip.setAttribute("data-prevent-swipe", "");
    strip.addEventListener("keydown", (event) => { if (event.key === " " || event.key === "Enter") event.stopPropagation(); });
    handle = Object.assign(document.createElement("button"), { type: "button", className: "deck-fold", title: "Open the pen's tools" });
    handle.setAttribute("aria-label", handle.title);
    handle.addEventListener("click", (event) => { fold(false); if (event.detail > 0) handle.blur(); });
    strip.append(handle);
    into.append(strip);
    window.addEventListener("resize", () => { bar.close(); bar.fit(); });
    // Esc closes an open popup, before it would put the tool away.
    window.addEventListener("keydown", (event) => { if (event.key === "Escape" && bar.close()) { event.preventDefault(); event.stopPropagation(); } }, true);
    bar.fit();
  }
  // The presenter page's preview has no strip: the page has the tools in its own bar and is
  // told what is in hand. The window the audience watches has none either.
  const stripless = !!(host.cockpit || host.bare);
  const colourOf = (colour) => (typeof colour === "number" ? COLOURS[colour] : colour);
  // What is in hand, as the bar draws it (busy: a mark is being drawn).
  function inHand() {
    const ink = section() && dark(section()) ? "#ffffff" : "#111317";
    return { tool: state.tool, colour: state.colour, width: state.width, dash: state.dash, undo: canUndo(), redo: canRedo(), busy: !!drawing, colours: COLOURS.map((c) => (c === "ink" ? ink : c)) };
  }
  function report() {
    try {
      host.upstream().postMessage(JSON.stringify({ namespace: "deck-present", kind: "marking",
        state: inHand() }), "*");
    } catch (error) { /* the page is gone */ }
  }
  function refresh() {
    root.classList.toggle("marking", !!state.tool);
    // In full screen a browser takes Esc for itself; where it can be asked not to (Chromium), Esc puts the tool away first.
    if (navigator.keyboard && navigator.keyboard.lock && !stripless) { if (state.tool) navigator.keyboard.lock(["Escape"]).catch(() => {}); else navigator.keyboard.unlock(); }
    // With a tool in hand a finger is the tool's: reveal.js, which takes swipes from the whole of .reveal, leaves them.
    document.querySelector(".reveal").toggleAttribute("data-prevent-swipe", !!state.tool);
    if (state.tool) root.dataset.markTool = state.tool; else delete root.dataset.markTool;
    if (state.tool && section()) sheet(section());
    if (host.cockpit) report();
    if (stripless) { document.dispatchEvent(new Event("deck-marking")); return; }
    if (!strip) build();
    strip.classList.toggle("open", state.open);
    strip.classList.toggle("active", !!state.tool);
    strip.classList.toggle("folded", state.folded);
    aside();
    const now = inHand(), shown = now.tool || "pen";
    if (handle.dataset.icon !== shown) { handle.dataset.icon = shown; handle.innerHTML = window.SlideMarkBar.icon(shown); }
    handle.style.setProperty("--in-hand", !now.tool || now.tool === "laser" || now.tool === "eraser" ? "transparent" : typeof now.colour === "number" ? now.colours[now.colour] : now.colour);
    bar.show(now);
    document.dispatchEvent(new Event("deck-marking"));
  }

  // ------------------------------------------------------------------ what can be asked of it

  function act(what, value) {
    if (what === "message") { heard(value); return; }
    if (what === "shift") { shifted(value); return; }
    if (root.classList.contains("editing")) return; // the editor has the mouse
    const file = fileOf(section());
    const kept = marks.get(file) || [];
    if (what === "tool") state.tool = state.tool === value ? null : value;
    else if (what === "off") state.tool = null;
    else if (what === "strip") { state.open = !state.open; if (state.open) state.folded = false; else state.tool = null; } // (asked for by its button: unfolded)
    // (the settings' keys belong to a tool in hand; what the bar's popup says, a width or a type by its value, does not)
    else if (!state.tool && !["undo", "redo", "clear", "pick"].includes(what) && !(value !== undefined && ["width", "dash"].includes(what))) return;
    // A colour by its key only changes the colour; one pressed on the bar (pick) takes the pen too, unless a tool that
    // draws in it is in hand already: with none, the laser or the eraser.
    else if (what === "colour" || what === "pick") {
      if (what === "pick" && (!state.tool || state.tool === "laser" || state.tool === "eraser")) state.tool = "pen";
      state.colour = /^#[0-9a-f]{6}$/.test(value) ? value : Math.max(0, Math.min(COLOURS.length - 1, Number(value) || 0));
    } else if (what === "width") state.width = Math.max(WIDTH.min, Math.min(WIDTH.max, Number(value) || WIDTH.start));
    // (to the next step of the keys, from wherever the slider left it)
    else if (what === "thinner") state.width = Math.max(WIDTH.min, WIDTH.min + (Math.ceil((state.width - WIDTH.min) / WIDTH.step - 0.001) - 1) * WIDTH.step);
    else if (what === "thicker") state.width = Math.min(WIDTH.max, WIDTH.min + (Math.floor((state.width - WIDTH.min) / WIDTH.step + 0.001) + 1) * WIDTH.step);
    else if (what === "dash") state.dash = value === undefined ? (state.dash + 1) % DASHES.length : value;
    else if (what === "clear" && kept.length) {
      remember(file);
      marks.set(file, []);
      redraw(section());
      changed(file);
    } else if (what === "undo" || what === "redo") {
      const from = what === "undo" ? before : undone, to = what === "undo" ? undone : before;
      const steps = from.get(file) || [];
      if (steps.length) {
        to.set(file, [...(to.get(file) || []), kept]);
        marks.set(file, steps[steps.length - 1]);
        from.set(file, steps.slice(0, -1));
        redraw(section());
        changed(file);
      }
    }
    if (state.tool !== "laser") spot(null);
    refresh();
  }

  for (const type of ["keydown", "keyup"]) window.addEventListener(type, (event) => { if (event.key === "Shift") shifted(type === "keydown"); }, true);
  Reveal.on("slidechanged", (event) => {
    drawing = null;
    dropped();
    spot(null);
    redraw(event.currentSlide);
    if (strip || host.cockpit) refresh(); // the ink colour follows the slide
  });
  document.addEventListener("deck-editing", () => {
    if (root.classList.contains("editing")) { state.tool = null; refresh(); } else redraw(section());
  });
  if (host.leading) tell({ op: "hello" });
  if (host.cockpit) report();

  window.SlideMarks = {
    act,
    active: () => !!state.tool,
    open: () => state.open || !!host.cockpit, // its buttons are in sight: Ctrl+Z and Ctrl+Y work without a tool too
    // For tests/browser-check.py.
    state: () => ({ ...state, marks: (marks.get(fileOf(section())) || []).map((mark) => mark.kind), all: [...marks.values()].reduce((sum, kept) => sum + kept.length, 0) }),
  };
})();
