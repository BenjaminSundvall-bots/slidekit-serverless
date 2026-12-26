// comment-marks.js: the marks drawn with comments (format/SPEC.md 3, Comments: "marks" and "area"),
// drawn as one <svg> in the slide's own coordinates. Shared by the editor's Comments panel
// (editor/comments.js puts it in a layer over the slide, only while the comments are shown) and by
// `./slide shot --comments` (theme/deck.js loads this file in a picture of a slide asked with
// ?comments=1, so Claude sees the marks with the comments' numbers). Never loaded when presenting,
// in Read or in an export.
//
// A pen stroke is drawn as the Pen draws it when presenting (theme/annotate.js): a smooth line
// through the middles of its points. An arrow goes from its first point to its last; a box has those
// two as corners; an area is a dashed box. Each comment's marks carry its number (c3 → 3) at their
// first point, so a picture says which comment they belong to.
window.SlideCommentMarks = (() => {
  const RED = "#e5193c";
  const el = window.SlideShapes.svgEl; // (theme/deck.js, on every page that loads this one)
  const size = () => {
    const c = (window.SlideDeck && window.SlideDeck.config) || {};
    return { W: c.width || 1280, H: c.height || 720 };
  };
  const number = (id) => String(id || "").replace(/^c/, "");

  // A pen, an arrow (its head 18 long) or a box (theme/deck.js).
  const path = (kind, p) => window.SlideShapes.markPath(kind, p, 18);
  // One mark (also one being drawn) as a <path>.
  function mark(m, extra) {
    return el("path", { d: path(m.kind, m.points), fill: "none", stroke: m.colour || RED, "stroke-width": m.kind === "pen" ? 5 : 4,
      "stroke-linecap": "round", "stroke-linejoin": "round", ...(extra || {}) });
  }
  function label(text, x, y) {
    const g = el("g", { class: "cmk-label" });
    g.append(el("circle", { cx: x, cy: y, r: 15, fill: RED, stroke: "#ffffff", "stroke-width": 2.5 }),
      Object.assign(el("text", { x, y: y + 6, "text-anchor": "middle", "font-size": 17, "font-weight": 700, fill: "#ffffff", "font-family": "system-ui, sans-serif" }), { textContent: text }));
    return g;
  }
  // One comment's area and marks, as a <g data-comment="c3">.
  function group(c, options) {
    const g = el("g", { class: "cmk-comment", "data-comment": c.id });
    let first = null;
    if (Array.isArray(c.area) && c.area.length === 4) {
      const [x, y, w, h] = c.area;
      g.append(el("rect", { x, y, width: w, height: h, fill: "rgba(229, 25, 60, 0.08)", stroke: RED, "stroke-width": 3, "stroke-dasharray": "12 8", rx: 6 }));
      first = [x, y];
    }
    for (const m of c.marks || []) {
      if (!m || !Array.isArray(m.points) || m.points.length < 2) continue;
      g.append(mark(m));
      if (!first) first = m.points[0];
    }
    if (first && (!options || options.numbers !== false)) g.append(label(number(c.id), first[0], first[1]));
    return first ? g : null;
  }
  // The svg for these comments (only those with marks or an area are drawn).
  function svg(comments, options) {
    const { W, H } = size();
    const made = el("svg", { class: "cmk-sheet", viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
    for (const c of comments || []) { const g = group(c, options); if (g) made.append(g); }
    return made;
  }
  const hasMarks = (c) => !!(c && ((c.marks && c.marks.length) || (c.area && c.area.length === 4)));

  // A picture of a slide with its open comments' marks (./slide shot --comments): drawn over the
  // slide on show, then html.comment-marks-drawn tells app/backend/thumbnails.py it may take the picture.
  async function forShot() {
    const root = document.documentElement;
    try {
      const section = document.querySelector(".reveal .slides section.present") || document.querySelector(".reveal .slides > section");
      const holder = section && section.closest("[data-file]");
      const file = holder ? holder.dataset.file : "";
      if (file) {
        const got = await (await fetch("/api/comments?slide=" + encodeURIComponent(file))).json();
        const open = (got.comments || []).filter((c) => !c.resolved && hasMarks(c));
        if (open.length) {
          const { W, H } = size();
          const sheet = svg(open);
          Object.assign(sheet.style, { position: "absolute", left: "0", top: "0", width: W + "px", height: H + "px", zIndex: 60, pointerEvents: "none", overflow: "visible" });
          section.append(sheet);
        }
      }
    } catch (error) { /* the picture without marks, then */ }
    root.classList.add("comment-marks-drawn");
  }

  return { svg, group, mark, path, hasMarks, size, forShot, RED };
})();
