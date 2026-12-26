// The slide's edge over what sticks out of it (Benjamin, 2026-12-03). In the editor a thing that
// does not fit the slide stays visible outside it, where it can still be seen and grabbed; what
// PowerPoint and Google Slides do not show is where the real edge runs. Here, once a thing crosses
// the edge, the part outside the slide is dimmed toward the desk's colour; while a selected thing
// crosses it, a thin red border is drawn round the whole slide, above every element (Benjamin's
// feedback: not always, only for what one is working on). With nothing outside, none of it is
// drawn. Editor only: presenting, the pictures and exports clip at the edge as before.
(function () {
  const HELPERS = "aside, script, style, .notes, template, .edit-ui, .edit-box, .edit-ports, .edit-marquee, .edit-slot, .edit-handle, .tb-ghost, .draw-ghost, .ov-box, .crop-whole";
  let layer = null, frame = null, frameEl = null, border = null, frameBox = null;

  const host = () => window.SlideEditor && window.SlideEditor.host;
  function section() {
    const api = host();
    return (api && api.slideShown && api.slideShown()) || document.querySelector(".reveal .slides section.present");
  }
  const outside = (el, r) => {
    if (!el || getComputedStyle(el).display === "none") return false;
    // The part shown (Benjamin, 2026-12-03): a cropped picture drawn whole and clipped (deck.js's crops(), where
    // object-view-box is missing) is measured without that transform, so only its visible part counts; a turned
    // thing by the turned box around it.
    const b = window.SlideShapes && window.SlideShapes.screenBox ? window.SlideShapes.screenBox(el) : el.getBoundingClientRect();
    if (!b.width && !b.height) return false;
    return b.top < r.top - 1 || b.right > r.right + 1 || b.bottom > r.bottom + 1 || b.left < r.left - 1;
  };
  // Whether any of the slide's things sticks out of it.
  function anyOutside(slide, r) {
    const body = slide.querySelector(":scope > .slide-body");
    const things = [...slide.children, ...(body ? body.children : [])].filter((el) => el !== body && !el.matches(HELPERS));
    return things.some((el) => outside(el, r));
  }
  // Whether one of the selected things sticks out (while it is dragged too: it is drawn where it is now).
  function selectedOutside(r) {
    const api = host();
    if (!api || !api.selected) return false;
    return [api.selected, ...(api.also || [])].some((el) => outside(api.liveOf && api.liveOf(el), r));
  }
  function draw() {
    frame = null;
    const root = document.documentElement;
    const slide = section();
    const off = !slide || !root.classList.contains("editing") || root.classList.contains("presenting") || root.classList.contains("cropping");
    const r = off ? null : slide.getBoundingClientRect();
    const any = !!(r && r.width && anyOutside(slide, r));
    if (any) sayPast(slide);
    layer.hidden = !any;
    if (!any) { frameBox = null; return; }
    // The layer is the room the slide sits in (the bars and panels lie over its edges anyway).
    const room = layer.getBoundingClientRect();
    Object.assign(frameEl.style, { left: r.left - room.left + "px", top: r.top - room.top + "px", width: r.width + "px", height: r.height + "px" });
    border.hidden = !selectedOutside(r);
    frameBox = r;
  }
  // A slide made at 16:9 shown in a narrower presentation (its size, 4:3 say): what was placed by hand past the new
  // right edge (theme/deck.js narrower(), data-deck-past) is drawn smaller there to fit, and stays as written here,
  // to be moved. Said once per slide and page.
  const told = new Set();
  function sayPast(slide) {
    const past = slide.querySelectorAll(":scope > .slide-body > [data-deck-past]").length, api = window.SlideEditor && window.SlideEditor.internal;
    const key = slide.getAttribute("data-slide-id") || slide.id || "";
    if (!past || told.has(key) || !api || !api.toast) return;
    told.add(key);
    api.toast(`${past === 1 ? "One thing placed by hand runs" : past + " things placed by hand run"} past the right edge of this narrower slide. When presenting ${past === 1 ? "it is" : "they are"} drawn smaller to fit; move ${past === 1 ? "it" : "them"} inside to keep ${past === 1 ? "its" : "their"} size.`);
  }
  const schedule = () => { if (layer && !frame) frame = requestAnimationFrame(draw); };

  function start() {
    layer = document.createElement("div");
    layer.className = "edge-layer";
    layer.hidden = true;
    layer.setAttribute("aria-hidden", "true");
    frameEl = document.createElement("div");
    frameEl.className = "edge-frame";
    border = document.createElement("div");
    border.className = "edge-border";
    border.hidden = true;
    frameEl.append(border);
    layer.append(frameEl);
    document.body.append(layer);
    const api = window.SlideEditor && window.SlideEditor.internal;
    if (api && api.onRefresh) api.onRefresh(schedule);
    if (window.Reveal) { window.Reveal.on("slidechanged", schedule); window.Reveal.on("resize", schedule); }
    addEventListener("resize", schedule);
    // A drag, a resize, typing, the zoom, the wheel and a click (the selection) change what is out: drawn again at most once a frame.
    for (const type of ["pointermove", "pointerup", "keyup", "wheel"]) document.addEventListener(type, schedule, { capture: true, passive: true });
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    schedule();
  }

  // shown(): null with nothing outside the slide, else the slide's box and whether the red border is drawn.
  window.SlideEdge = { start, draw, shown: () => (layer && !layer.hidden && frameBox ? { x: frameBox.x, y: frameBox.y, width: frameBox.width, height: frameBox.height, border: !border.hidden } : null) };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
