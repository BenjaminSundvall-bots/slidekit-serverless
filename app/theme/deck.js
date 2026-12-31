// deck.js: draws one presentation with reveal.js. It is what the pages share: ./run serves the
// viewer (viewer/index.html) for every presentation that is shown (to an audience, in a
// thumbnail, in a speaker view's previews, in Study mode) and this script fills it; the editor
// page loads it too and builds on what it draws; ./slide export writes the same viewer into one file.
//
// It gets the presentation as one object (the presentation file plus the text of every slide
// its outline names, in that order), turns each file into a slide, and loads only what those
// slides need: the code highlighter when there is code, KaTeX when there is maths. Nothing comes
// from the internet except a YouTube player on the slide that is on screen.
//
// A page that builds on it says so before this script runs, in window.SLIDE_HOST:
//   { app: "editor" | "study" | "present" | "single", talk: "<name>", api: "<address of the presentation>",
//     reading: "student" | "", draw: false (draw nothing: the cockpit), single: true, start(view) }
// start() is called with window.SlideDeck when the talk is drawn. This script knows nothing
// else about those pages and fetches none of their files.
//
// A slide file is HTML and holds just the slide's content. A file that picks a layout or needs
// another attribute on the slide itself is instead one whole <section class="two-col">…</section>.
// Shapes and lines (<svg class="shape" data-shape="…">, editor/draw.js makes them): their geometry is
// drawn from their data-* settings and their size here, for every page and the exported file alike
// (5c, 2026-12-01): a shape written by hand with only its settings shows everywhere. The editor
// writes the same geometry into the file, so a file read without the tool shows it too.
window.SlideShapes = (() => {
  const ROLES = ["accent", "panel", "background", "text", "heading", "muted", "alert", "ok"];
  const isLine = (kind) => /^(line|arrow-line|arrow-both|elbow)$/.test(kind);
  const r1 = (n) => Math.round(n * 10) / 10;
  const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  // A colour setting as CSS: a role of the theme, none, or a colour set by hand.
  function paint(value, fallback) {
    if (value === "none") return "none";
    if (/^#[0-9a-f]{3,8}$/i.test(value || "")) return value;
    return `var(--${ROLES.includes(value) ? value : fallback})`;
  }
  const numberOf = (svg, name, fallback) => { const n = parseFloat(svg.getAttribute(name)); return Number.isFinite(n) ? n : fallback; };
  // A value in px from a style attribute's text (`signed`: a negative one too), NaN without one.
  const px = (style, name, signed) => parseFloat((style.match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*(${signed ? "-?" : ""}[\\d.]+)px`)) || [])[1]);
  // What holds a shape's place and size: its wrapper, <div class="el el-shape"> or el-line (format 2.0, docs/PLAN-0.5.md).
  const holderOf = (svg) => svg.parentElement || svg;
  const sizeOf = (svg) => { const style = holderOf(svg).getAttribute("style") || ""; return { w: px(style, "width") || 240, h: px(style, "height") || 140 }; };

  // A crop, data-crop="top right bottom left" in percent of the whole shape (or a picture's
  // object-view-box: inset(…)), as four numbers; [0, 0, 0, 0] for none.
  function cropOf(text) {
    const n = String(text || "").match(/-?[\d.]+/g);
    const four = n && n.length === 4 ? n.map(Number).map((v) => Math.max(0, Math.min(95, v))) : [0, 0, 0, 0];
    return four[0] + four[2] >= 98 || four[1] + four[3] >= 98 ? [0, 0, 0, 0] : four;
  }
  // The outlines of the shapes that are polygons, as points of a 1 × 1 box (stretched to the shape's box). A regular
  // polygon or a star is made to fill the box, as PowerPoint's do.
  const filled = (pts) => {
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), dx = Math.max(...xs) - x0 || 1, dy = Math.max(...ys) - y0 || 1;
    return pts.map(([x, y]) => [Math.round(((x - x0) / dx) * 1000) / 1000, Math.round(((y - y0) / dy) * 1000) / 1000]);
  };
  const around = (n, inner) => filled(Array.from({ length: inner ? n * 2 : n }, (_, k) => {
    const a = -Math.PI / 2 + (k * Math.PI * 2) / (inner ? n * 2 : n), r = inner && k % 2 ? inner : 1;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }));
  const POLYGONS = {
    triangle: [[0.5, 0], [1, 1], [0, 1]],
    "right-triangle": [[0, 0], [1, 1], [0, 1]],
    diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
    parallelogram: [[0.22, 0], [1, 0], [0.78, 1], [0, 1]],
    trapezoid: [[0.2, 0], [0.8, 0], [1, 1], [0, 1]],
    pentagon: around(5),
    hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
    octagon: [[0.293, 0], [0.707, 0], [1, 0.293], [1, 0.707], [0.707, 1], [0.293, 1], [0, 0.707], [0, 0.293]],
    star: around(5, 0.382),
    "star-6": around(6, 0.577),
    plus: [[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]],
    arrow: [[0, 0.3], [0.62, 0.3], [0.62, 0], [1, 0.5], [0.62, 1], [0.62, 0.7], [0, 0.7]],
    "arrow-left": [[1, 0.3], [0.38, 0.3], [0.38, 0], [0, 0.5], [0.38, 1], [0.38, 0.7], [1, 0.7]],
    "arrow-up": [[0.3, 1], [0.3, 0.38], [0, 0.38], [0.5, 0], [1, 0.38], [0.7, 0.38], [0.7, 1]],
    "arrow-down": [[0.3, 0], [0.3, 0.62], [0, 0.62], [0.5, 1], [1, 0.62], [0.7, 0.62], [0.7, 0]],
    "arrow-left-right": [[0, 0.5], [0.22, 0], [0.22, 0.3], [0.78, 0.3], [0.78, 0], [1, 0.5], [0.78, 1], [0.78, 0.7], [0.22, 0.7], [0.22, 1]],
    chevron: [[0, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0, 1], [0.25, 0.5]],
    "pointed-box": [[0, 0], [0.8, 0], [1, 0.5], [0.8, 1], [0, 1]],
    callout: [[0, 0], [1, 0], [1, 0.72], [0.42, 0.72], [0.2, 1], [0.26, 0.72], [0, 0.72]],
  };
  // A heart, as a path in the 1 × 1 box.
  // (Its lobes' tops, sides and point are where the curves turn, so it touches the box's four sides.)
  const HEART = [["M", 0.5, 0.22], ["C", 0.44, 0.08, 0.36, 0, 0.23, 0], ["C", 0.09, 0, 0, 0.12, 0, 0.28], ["C", 0, 0.52, 0.25, 0.72, 0.5, 1],
    ["C", 0.75, 0.72, 1, 0.52, 1, 0.28], ["C", 1, 0.12, 0.91, 0, 0.77, 0], ["C", 0.64, 0, 0.56, 0.08, 0.5, 0.22]];
  // A freeform shape's outline (data-path; format SPEC): SVG path data of M, L, C, Q and Z, absolute, its points
  // fractions of the box; [[command, ...numbers]], or null for one it cannot read (drawn as a rectangle). The model
  // reads it the same way (model.path_of).
  const PATH_ARGS = { M: 2, L: 2, C: 6, Q: 4, Z: 0 };
  function pathOf(text) {
    const tokens = String(text || "").match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)/g) || [], out = [];
    for (let k = 0; k < tokens.length;) {
      const n = PATH_ARGS[tokens[k]], args = tokens.slice(k + 1, k + 1 + (n || 0));
      if (n === undefined || args.length < n || args.some((a) => /[A-Za-z]/.test(a))) return null;
      out.push([tokens[k], ...args.map(Number)]);
      k += 1 + n;
    }
    return out.length > 1 && out[0][0] === "M" ? out : null;
  }
  // One shape's outline drawn in a box of w × h (its style given): the shape's geometry, and its picture in the menus.
  function outline(kind, w, h, style, radius = 0, x0 = 0, y0 = 0, path = null) {
    const at = (x, y) => `${r1(x0 + x * w)},${r1(y0 + y * h)}`;
    if (kind === "path" && path) return `<path class="geom" d="${path.map(([c, ...n]) => c + n.reduce((out, v, k) => (k % 2 ? out.concat(at(n[k - 1], v)) : out), []).join(" ")).join(" ")}" style="${style}"></path>`;
    if (kind === "ellipse") return `<ellipse class="geom" cx="${r1(x0 + w / 2)}" cy="${r1(y0 + h / 2)}" rx="${r1(w / 2)}" ry="${r1(h / 2)}" style="${style}"></ellipse>`;
    if (POLYGONS[kind]) return `<polygon class="geom" points="${POLYGONS[kind].map(([x, y]) => at(x, y)).join(" ")}" style="${style}"></polygon>`;
    if (kind === "heart") return `<path class="geom" d="${HEART.map(([c, ...n]) => c + n.reduce((out, v, k) => (k % 2 ? out.concat(at(n[k - 1], v)) : out), []).join(" ")).join(" ")} Z" style="${style}"></path>`;
    return `<rect class="geom" x="${r1(x0)}" y="${r1(y0)}" width="${r1(w)}" height="${r1(h)}"${radius ? ` rx="${r1(radius)}"` : ""} style="${style}"></rect>`;
  }
  // A shape's small picture for a 20 × 20 icon (the menus' Shape lists): its outline in the current colour.
  const WIDE = new Set(["rect", "rounded", "parallelogram", "trapezoid", "arrow", "arrow-left", "arrow-left-right", "chevron", "pointed-box", "callout"]);
  const icon = (kind) => (WIDE.has(kind) ? outline(kind, 16, 11, "", kind === "rounded" ? 3 : 0, 2, 4.5) : outline(kind, 15, 15, "", 0, 2.5, 2.5)).replace(' style=""', "");

  // The point halfway along a route (a line, or an elbow's three legs), by its length.
  function middleOf(route) {
    const legs = route.slice(1).map((p, k) => Math.hypot(p[0] - route[k][0], p[1] - route[k][1]));
    let left = legs.reduce((s, d) => s + d, 0) / 2;
    for (let k = 0; k < legs.length; k += 1) {
      if (left <= legs[k] || k === legs.length - 1) { const t = legs[k] ? Math.min(1, left / legs[k]) : 0, a = route[k], b = route[k + 1]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
      left -= legs[k];
    }
    return route[0];
  }
  // A line's route in px of its box: its two ends, or an elbow's four corners.
  function routeOf(svg, w, h) {
    const kind = svg.getAttribute("data-shape") || "line";
    const [p, q] = lineEnds({ x: 0, y: 0, w, h }, svg.getAttribute("data-from"), svg.getAttribute("data-to")), a = [p.x, p.y], b = [q.x, q.y];
    // An elbow leaves a side of a box square to it: up or down first from a top or bottom, else sideways first.
    const upright = /:(top|bottom)$/.test(svg.getAttribute("data-from-on") || "");
    return kind !== "elbow" ? [a, b] : upright ? [a, [a[0], (a[1] + b[1]) / 2], [b[0], (a[1] + b[1]) / 2], b] : [a, [(a[0] + b[0]) / 2, a[1]], [(a[0] + b[0]) / 2, b[1]], b];
  }
  // The middle of a line, in px of its box (the editor lays its typing field there).
  const lineMiddle = (svg) => { const s = sizeOf(svg), m = middleOf(routeOf(svg, s.w, s.h)); return { x: m[0], y: m[1] }; };
  // A shape's words (data-text, lines split by "|"), and them drawn centred at (x, y), a <tspan> a line.
  // Words that look different in part (2026-12-06): data-text holding the inline elements a paragraph holds (b, i, u,
  // s, a, a span with a tone- class or a color), escaped as an attribute is; without one of them, plain words.
  const MARKED = /<(b|strong|i|em|u|s|a|span)(\s[^<>]*)?>/i;
  const wordsOf = (svg) => (svg.getAttribute("data-text") || "").split("|").filter((line, k, all) => line.trim() || all.length > 1);
  // A line of words as runs, { text, bold, italic, underline, strike, colour, link }.
  function runsOf(line) {
    if (!MARKED.test(line)) return [{ text: line }];
    const out = [], parsed = document.createElement("template");
    parsed.innerHTML = line;
    const walk = (node, look) => {
      for (const kid of node.childNodes) {
        if (kid.nodeType === 3) { if (kid.data) out.push({ ...look, text: kid.data }); continue; }
        if (kid.nodeType !== 1) continue;
        const tag = kid.localName, own = { ...look };
        if (tag === "b" || tag === "strong") own.bold = true;
        if (tag === "i" || tag === "em") own.italic = true;
        if (tag === "u") own.underline = true;
        if (tag === "s") own.strike = true;
        if (tag === "a" && kid.getAttribute("href") && !window.SlideSanitize.unsafeUrl(kid.getAttribute("href"))) own.link = kid.getAttribute("href"); // (core/sanitize.js)
        const tone = [...kid.classList].find((c) => c.startsWith("tone-") && ROLES.includes(c.slice(5)));
        if (tone) own.colour = tone.slice(5);
        const hex = (kid.getAttribute("style") || "").match(/(?:^|;)\s*color\s*:\s*(#[0-9a-f]{3,8})\b/i);
        if (hex) own.colour = hex[1].toLowerCase();
        walk(kid, own);
      }
    };
    walk(parsed.content, {});
    return out;
  }
  // A run drawn: a tspan with its own look (a link underlined in the words' colour, as it stands out on any fill, inside an <a>).
  function runSvg(run) {
    const look = [run.bold ? "font-weight:700" : "", run.italic ? "font-style:italic" : "", run.colour ? `fill:${paint(run.colour, "text")}` : "",
      run.underline || run.strike || run.link ? `text-decoration:${[run.underline || run.link ? "underline" : "", run.strike ? "line-through" : ""].filter(Boolean).join(" ")}` : ""].filter(Boolean).join("; ");
    const span = look ? `<tspan style="${look}">${esc(run.text)}</tspan>` : esc(run.text);
    return run.link ? `<a href="${esc(run.link)}">${span}</a>` : span;
  }
  const label = (words, className, x, y, size, style) => `<text class="${className}" x="${r1(x)}" y="${r1(y)}" text-anchor="middle" dominant-baseline="central" style="font-size:${size}px; ${style}">`
    + words.map((line, k) => `<tspan x="${r1(x)}" dy="${k ? r1(size * 1.2) : 0}">${runsOf(line).map(runSvg).join("")}</tspan>`).join("") + "</text>";
  // The words' own weight: bold (the shape's words' look) unless data-weight="normal", then only what <b> marks.
  const weightOf = (svg) => (svg.getAttribute("data-weight") === "normal" ? "; font-weight:400" : "");
  // A fill's gradient (data-gradient="<angle>deg, <colour> <n>%, …" or "radial, …"; format SPEC): {stops, angle, radial},
  // null for none or one it cannot read. The model reads it the same way (model.gradient_of).
  function gradientOf(text) {
    const parts = String(text || "").split(",").map((p) => p.trim()), head = (parts[0] || "").toLowerCase();
    const turn = head.match(/^(-?[\d.]+)\s*(deg)?$/);
    if (!(turn || head === "radial") || parts.length < 3) return null;
    const stops = [];
    for (const [k, part] of parts.slice(1).entries()) {
      const m = part.match(/^(\S+)(?:\s+(-?[\d.]+)%)?$/);
      if (!m || m[1] === "none" || !(ROLES.includes(m[1]) || /^#[0-9a-f]{3,8}$/i.test(m[1]))) return null;
      stops.push({ at: m[2] !== undefined ? Math.min(1, Math.max(0, parseFloat(m[2]) / 100)) : k / (parts.length - 2), colour: m[1] });
    }
    return { stops, angle: turn ? ((parseFloat(turn[1]) % 360) + 360) % 360 : 180, radial: head === "radial" };
  }
  // A name of its own for a gradient or a filter in the shape's <defs>, the same for the same settings (two shapes
  // alike share it, drawn alike), unlike any other.
  const nameOf = (prefix, text) => { let n = 5381; for (const c of String(text)) n = ((n * 33) ^ c.charCodeAt(0)) >>> 0; return `${prefix}-${n.toString(36)}`; };
  function gradientSvg(id, g) {
    const stops = g.stops.map((s) => `<stop offset="${r1(s.at * 100)}%" style="stop-color:${paint(s.colour, "panel")}"></stop>`).join("");
    if (g.radial) return `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.71">${stops}</radialGradient>`;
    // (as CSS's angle: 0 up, 90 to the right; from one side of the box through its middle to the other)
    const a = (g.angle * Math.PI) / 180, dx = Math.sin(a) / 2, dy = -Math.cos(a) / 2;
    const f = (n) => Math.round(n * 10000) / 10000;
    return `<linearGradient id="${id}" x1="${f(0.5 - dx)}" y1="${f(0.5 - dy)}" x2="${f(0.5 + dx)}" y2="${f(0.5 + dy)}">${stops}</linearGradient>`;
  }
  // A shape's picture fill (data-picture="url(<file>)", the file in the slide's folder as any other it names; format
  // SPEC): the file, "" for none. The model reads it the same way (model.picture_of).
  function pictureOf(text) {
    const m = String(text || "").trim().match(/^url\(\s*(["']?)([^"')]+)\1\s*\)$/i);
    return m ? m[2].trim() : "";
  }
  // The picture covering the shape's whole box, cut to its outline (the outline's fill), its middle kept where its
  // proportions differ: PowerPoint's Picture fill as it shows one, stretched to the box and cropped to keep its shape.
  const pictureSvg = (id, href, w, h) => `<pattern id="${id}" patternUnits="userSpaceOnUse" x="0" y="0" width="${r1(w)}" height="${r1(h)}">`
    + `<image href="${esc(href)}" x="0" y="0" width="${r1(w)}" height="${r1(h)}" preserveAspectRatio="xMidYMid slice"></image></pattern>`;
  // Soft edges (data-soft-edge, px): the shape fades out over that much inside its outline, as PowerPoint's Soft Edges.
  const softSvg = (id, r) => `<filter id="${id}"><feMorphology in="SourceAlpha" operator="erode" radius="${r1(r / 2)}" result="inside"></feMorphology>`
    + `<feGaussianBlur in="inside" stdDeviation="${r1(r / 3)}" result="faded"></feGaussianBlur><feComposite in="SourceGraphic" in2="faded" operator="in"></feComposite></filter>`;

  // The shape's insides for its settings and size: the geometry, then its text. A cropped shape is drawn
  // whole, as large as its box and the crop make it, and its viewBox shows the part its box holds.
  function geometry(svg) {
    const kind = svg.getAttribute("data-shape") || "rect";
    const shown = sizeOf(svg);
    const crop = isLine(kind) ? [0, 0, 0, 0] : cropOf(svg.getAttribute("data-crop"));
    const w = shown.w / (1 - (crop[1] + crop[3]) / 100), h = shown.h / (1 - (crop[0] + crop[2]) / 100);
    const width = numberOf(svg, "data-width", isLine(kind) ? 4 : 3);
    const dash = svg.getAttribute("data-dash");
    const stroke = paint(svg.getAttribute("data-stroke"), isLine(kind) ? "text" : "accent");
    const look = `stroke:${stroke}; stroke-width:${width}` + (dash === "dash" ? `; stroke-dasharray:${width * 3} ${width * 2}` : dash === "dot" ? `; stroke-dasharray:0 ${width * 2}; stroke-linecap:round` : "");
    const parts = [];
    if (isLine(kind)) {
      const route = routeOf(svg, w, h);
      parts.push(`<polyline class="geom" points="${route.map((p) => p.map(r1).join(",")).join(" ")}" style="fill:none; ${look}; stroke-linejoin:round"></polyline>`);
      const ends = svg.getAttribute("data-ends") || (kind === "arrow-line" || kind === "elbow" ? "end" : kind === "arrow-both" ? "both" : "");
      const head = (tip, from) => {
        const len = Math.max(10, width * 3.2), wide = Math.max(7, width * 2.2);
        const dx = tip[0] - from[0], dy = tip[1] - from[1], d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
        const back = [tip[0] - ux * len, tip[1] - uy * len];
        const pts = [tip, [back[0] - uy * wide, back[1] + ux * wide], [back[0] + uy * wide, back[1] - ux * wide]];
        return `<polygon class="head" points="${pts.map((p) => p.map(r1).join(",")).join(" ")}" style="fill:${stroke}; stroke:none"></polygon>`;
      };
      if (ends === "end" || ends === "both") parts.push(head(route[route.length - 1], route[route.length - 2]));
      if (ends === "start" || ends === "both") parts.push(head(route[0], route[1]));
      // Words on the line (data-text, lines split by "|"): level, centred on the middle of its length, so they follow
      // the line when it or its ends move; a halo of the slide's background breaks the line behind them.
      const words = wordsOf(svg);
      if (words.length && words.join("").trim()) {
        const at = middleOf(route), size = numberOf(svg, "data-size", 24), tall = (words.length - 1) * size * 1.2;
        parts.push(label(words, "label line-label", at[0], at[1] - tall / 2, size, `fill:${paint(svg.getAttribute("data-color"), "text")}; stroke:var(--background); stroke-width:${r1(size * 0.5)}px; stroke-linejoin:round; paint-order:stroke${weightOf(svg)}`));
      }
    } else {
      const fill = paint(svg.getAttribute("data-fill"), "panel");
      // A gradient (data-gradient) in the shape's own <defs>, named for its settings; soft edges (data-soft-edge) a
      // filter there on the outline alone (its words stay sharp, as PowerPoint's; the outline a child of the svg, where
      // every reader of the geometry finds it).
      // A picture (data-picture) the same way, as a pattern of the box's size; it is the fill over a gradient.
      const picture = pictureOf(svg.getAttribute("data-picture"));
      const pid = picture && nameOf("deck-picture", `${picture} ${r1(w)} ${r1(h)}`);
      const gradient = !picture && gradientOf(svg.getAttribute("data-gradient"));
      const gid = gradient && nameOf("deck-fill", svg.getAttribute("data-gradient"));
      const soft = numberOf(svg, "data-soft-edge", 0), sid = soft > 0 && nameOf("deck-soft", soft);
      const blur = sid ? `; filter:url(#${sid})` : "";
      const style = `fill:${picture ? `url(#${pid})` : gradient ? `url(#${gid})` : fill}; ${look}${blur}`;
      const radius = Math.min(numberOf(svg, "data-radius", kind === "rounded" ? 18 : 0), w / 2, h / 2);
      parts.push(outline(kind, w, h, style, radius, 0, 0, kind === "path" ? pathOf(svg.getAttribute("data-path")) : null));
      const words = wordsOf(svg);
      if (words.length && words.join("").trim()) {
        const middle = kind === "callout" ? h * 0.36 : kind === "triangle" ? h * 0.66 : h / 2;
        const size = numberOf(svg, "data-size", 28), tall = (words.length - 1) * size * 1.2;
        // data-valign (top, bottom; the middle without it): the text against the shape's top or bottom, inside its
        // body (a callout's above its tail, a triangle's below its point), a little in from the edge.
        const valign = svg.getAttribute("data-valign"), inset = Math.max(8, size * 0.35) + size * 0.6;
        const top = kind === "triangle" ? h * 0.45 : 0, bottom = kind === "callout" ? h * 0.72 : h;
        const first = valign === "top" ? top + inset : valign === "bottom" ? bottom - inset - tall : middle - tall / 2;
        parts.push(label(words, "label", w / 2, first, size, `fill:${paint(svg.getAttribute("data-color"), fill === "var(--accent)" ? "background" : "text")}${weightOf(svg)}`));
      }
      if (picture || gradient || sid) parts.unshift(`<defs>${picture ? pictureSvg(pid, picture, w, h) : ""}${gradient ? gradientSvg(gid, gradient) : ""}${sid ? softSvg(sid, soft) : ""}</defs>`);
    }
    return { box: `${r1(crop[3] / 100 * w)} ${r1(crop[0] / 100 * h)} ${r1(shown.w)} ${r1(shown.h)}`, inner: parts.join("") };
  }

  // A cropped picture (object-view-box: inset(…), with the width and height of the part shown) in a
  // browser without object-view-box (Firefox, Safari in 2026): the whole picture in the box, cut to the
  // crop with clip-path and scaled and moved so that the part fills the box. Only on the page, never
  // in the file; the editor's crop mode takes it off while it shows the whole picture.
  const viewBoxes = (() => { try { return CSS.supports("object-view-box", "inset(1% 1% 1% 1%)"); } catch (error) { return true; } })();
  function crops(root) {
    if (viewBoxes || !root) return;
    for (const img of root.localName === "img" ? [root] : root.querySelectorAll("img")) {
      const style = img.getAttribute("style") || "";
      const m = style.match(/object-view-box\s*:\s*inset\(([^)]*)\)/);
      const [t, r, b, l] = cropOf(m && m[1]);
      if (!m || !(t || r || b || l)) { if (img.dataset.deckCrop) { img.style.clipPath = img.style.transform = img.style.transformOrigin = img.style.aspectRatio = ""; delete img.dataset.deckCrop; } continue; }
      const sx = 1 / (1 - (l + r) / 100), sy = 1 / (1 - (t + b) / 100);
      // The picture's own box has the part's proportions, as object-view-box gives it: its height follows its width in its
      // wrapper, and without this it kept the whole picture's proportions (the part was drawn too low; toolbar-check, 2026-12-22).
      img.dataset.deckCrop = [t, r, b, l].join(" "); // (kept here: the browser drops object-view-box from the style once another is set)
      shaped(img);
      img.style.clipPath = `inset(${t}% ${r}% ${b}% ${l}%)`;
      img.style.transformOrigin = "0 0";
      img.style.transform = `translate(${-l * sx}%, ${-t * sy}%) scale(${sx}, ${sy})`;
    }
  }

  // A picture not yet loaded has no size of its own: it is shaped when it arrives (on the document and while the event is
  // caught, before the editor's own listener measures the picture for its frame).
  function shaped(img) {
    const [t, r, b, l] = (img.dataset.deckCrop || "").split(" ").map(Number);
    if (img.naturalWidth && img.naturalHeight) img.style.aspectRatio = `${img.naturalWidth * (1 - (l + r) / 100)} / ${img.naturalHeight * (1 - (t + b) / 100)}`;
  }
  if (!viewBoxes) document.addEventListener("load", (event) => { if (event.target.localName === "img" && event.target.dataset.deckCrop) shaped(event.target); }, true);

  // Every shape of the slide's file with the geometry its settings and size ask for; true when one changed.
  function normalize(source) {
    let changed = false;
    for (const svg of source.querySelectorAll("svg.shape[data-shape]")) {
      const made = geometry(svg);
      const now = [...svg.children].map((child) => child.outerHTML).join("");
      const probe = svg.cloneNode(false);
      probe.innerHTML = made.inner;
      if (svg.getAttribute("viewBox") !== made.box || [...probe.children].map((child) => child.outerHTML).join("") !== now) {
        svg.setAttribute("viewBox", made.box);
        svg.setAttribute("preserveAspectRatio", "none");
        svg.innerHTML = made.inner;
        changed = true;
      }
    }
    return changed;
  }

  // ---------------------------------------------------------------- lines and connectors
  // A line's box for its two ends (slide px): the ends exactly there, in a box padded on every side
  // (a level line can be grabbed, its heads are not cut), written as fractions of it to four places.
  const PAD = 12;
  const r4 = (n) => Math.round(n * 10000) / 10000;
  function lineBox(a, b) {
    // (In whole px, as the editor writes a box; the fractions are of that box, so the ends stay exact.)
    const x = Math.floor(Math.min(a.x, b.x) - PAD), y = Math.floor(Math.min(a.y, b.y) - PAD);
    const w = Math.ceil(Math.max(a.x, b.x) + PAD) - x, h = Math.ceil(Math.max(a.y, b.y) + PAD) - y;
    return { x, y, w, h, from: `${r4((a.x - x) / w)},${r4((a.y - y) / h)}`, to: `${r4((b.x - x) / w)},${r4((b.y - y) / h)}` };
  }
  function lineEnds(box, from, to) {
    const [x1, y1] = String(from || "0,0.5").split(",").map(Number), [x2, y2] = String(to || "1,0.5").split(",").map(Number);
    return [{ x: box.x + x1 * box.w, y: box.y + y1 * box.h }, { x: box.x + x2 * box.w, y: box.y + y2 * box.h }];
  }
  // Where a connector meets a box: the middle of each side.
  const SIDES = ["top", "right", "bottom", "left"];
  function ports(r) {
    return { top: { x: r.x + r.w / 2, y: r.y }, right: { x: r.x + r.w, y: r.y + r.h / 2 }, bottom: { x: r.x + r.w / 2, y: r.y + r.h }, left: { x: r.x, y: r.y + r.h / 2 } };
  }
  // What a connector's end attached to a thing meets: the thing, or the picture or video its wrapper holds (a picture
  // the layout places has a wrapper as wide as the place, deck.css, the picture in it no wider than itself).
  const attached = (el) => (el.matches(".el-picture, .el-video") && el.children.length === 1 && el.firstElementChild.getClientRects().length ? el.firstElementChild : el);
  // An element's box in the slide's own px, wherever the slide is drawn and however it is scaled.
  // The element's box on screen; a picture cropped by crops() below is measured without its transform.
  function screenBox(el) {
    if (!el.dataset || !el.dataset.deckCrop) return el.getBoundingClientRect();
    const was = el.style.transform;
    el.style.transform = "none";
    const r = el.getBoundingClientRect();
    el.style.transform = was;
    return r;
  }
  function boxIn(el, section) {
    const base = section.getBoundingClientRect(), k = base.width / (section.offsetWidth || 1280) || 1, r = screenBox(el);
    return { x: (r.left - base.left) / k, y: (r.top - base.top) / k, w: r.width / k, h: r.height / k };
  }
  // A connector's end attached to an element: data-from-on / data-to-on="<the element's id>:<side>".
  // The line is laid anew between where its ends are attached (an end not attached stays where it is).
  // The file keeps the line's own geometry too, so it reads without the tool; every page redraws a
  // connector from its attachments when the slide is shown, the editor writes it back when it changes.
  // Answers the lines that moved.
  // A text box with data-fit="shrink" keeps its height: its text is made smaller, in steps of 5%,
  // down to 40%, until it fits (the format's sizing rule). Done when a slide shows, as connect is.
  // A text box's (or heading's) look that deck.css cannot read from an attribute: a fill or border colour given as
  // #rrggbb (--box-fill, --box-stroke; a role is deck.css's), the border's width and the corners' radius in px
  // (--box-width, --box-radius). One rule per value in a stylesheet of the page's own (never the box's style
  // attribute, which the editor writes again from the file on every move). A picture's own corners (data-radius on an
  // <img>) the same way.
  // Where each kind of rule lands, `%` standing for the attribute and its value: a thing's wrapper sets the values (they
  // reach what it holds); a shadow and soft edges are drawn on the wrapper of text, on a picture's <img> (its wrapper
  // holds the picture's margins: deck.css), and on a shape's <svg>, which keeps its own look.
  const BOX = [".reveal .el%"], EFFECTS = [".reveal svg.shape%", ".reveal .el:not(.el-picture, .el-shape, .el-line)%", ".reveal .el-picture% img"];
  const SOFT = [".reveal .el:not(.el-picture, .el-shape, .el-line)%", ".reveal .el-picture% img"];
  const LOOKED = ".el:is([data-shadow], [data-soft-edge])", BOXED = ".el:is([data-fill], [data-stroke], [data-width], [data-radius])";
  const fillsDone = new Set();
  let fillSheet = null;
  function fills(section) {
    const add = (attr, value, rule, on = BOX) => {
      const key = attr + "=" + value;
      if (fillsDone.has(key)) return;
      if (!fillSheet) { fillSheet = document.createElement("style"); fillSheet.id = "deck-fills"; document.head.append(fillSheet); }
      fillsDone.add(key);
      fillSheet.append(`@layer manual { ${on.map((s) => s.replace("%", `[${attr}="${value}"]`)).join(", ")} { ${rule} } }\n`); // (the slide's own, deck.css's cascade)
    };
    // A shadow (data-shadow="<x> <y> <blur> <colour> [<n>%]") under a shape, a picture or a text box, as CSS's
    // drop-shadow(), which follows what is drawn (a shape's outline, a text box's fill or, without one, its words);
    // soft edges (data-soft-edge, px) on a picture or a text box, a mask fading its box's edges (a shape's are in its
    // geometry, which follows its outline).
    for (const el of section.querySelectorAll(`${LOOKED}, svg.shape[data-shadow]`)) {
      const shadow = (el.getAttribute("data-shadow") || "").trim(), s = shadow.match(/^(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+(#[0-9a-f]{3,8}|[a-z]+)(?:\s+([\d.]+)%)?$/i);
      if (s && (ROLES.includes(s[4]) || s[4].startsWith("#"))) {
        const ink = s[5] !== undefined && parseFloat(s[5]) < 100 ? `color-mix(in srgb, ${paint(s[4], "text")} ${parseFloat(s[5])}%, transparent)` : paint(s[4], "text");
        add("data-shadow", shadow, `filter: drop-shadow(${parseFloat(s[1])}px ${parseFloat(s[2])}px ${parseFloat(s[3])}px ${ink});`, EFFECTS);
      }
      const soft = el.localName === "svg" ? "" : (el.getAttribute("data-soft-edge") || "").trim();
      if (/^\d+(\.\d+)?$/.test(soft) && parseFloat(soft) > 0) {
        const fade = (way) => `linear-gradient(to ${way}, transparent, #000 ${soft}px, #000 calc(100% - ${soft}px), transparent)`;
        add("data-soft-edge", soft, `mask-image: ${fade("right")}, ${fade("bottom")}; mask-composite: intersect;`, SOFT);
      }
    }
    for (const box of section.querySelectorAll(BOXED)) {
      for (const [attr, prop] of [["data-fill", "--box-fill"], ["data-stroke", "--box-stroke"]]) {
        const value = box.getAttribute(attr) || "";
        if (/^#[0-9a-f]{3,8}$/i.test(value)) add(attr, value, `${prop}: ${value};`);
      }
      for (const [attr, prop] of [["data-width", "--box-width"], ["data-radius", "--box-radius"]]) {
        const value = box.getAttribute(attr) || "";
        if (/^\d+(\.\d+)?$/.test(value)) add(attr, value, `${prop}: ${value}px;`);
      }
    }
  }
  // Linked areas (theme/flow.js, loaded when a slide has them): what runs past an area's bottom goes on in the next.
  let flowAsked = null;
  function flow(section) {
    if (window.SlideFlow) { window.SlideFlow.flow(section); return; }
    // (a slide that got its first linked areas after the page was drawn)
    if (!section.dataset.flow || flowAsked) return;
    flowAsked = document.head.appendChild(Object.assign(document.createElement("script"), { src: "/theme/flow.js", onload: () => { if (section.isConnected) fit(section); } }));
  }
  function fit(section) {
    if (!section) return;
    flow(section);
    fills(section);
    shrink(section);
  }
  // Every data-fit="shrink" in `root` (a slide, or a still copy of one: Read, the overview) made as small as it needs.
  function shrink(root) {
    for (const box of root.querySelectorAll('[data-fit="shrink"]')) {
      // The box is measured; its text made smaller: a thing holding one element (a title), that element, so its size
      // stays its own text style's times the step (format 2.0); else the box itself, as a text box of several.
      const text = box.classList.contains("el") && box.children.length === 1 ? box.firstElementChild : box;
      // (from its own size, the one its style gives, not one shrunk before: a size written since is its own)
      const was = shrunk.get(text);
      if (was && text.style.fontSize === was[1]) text.style.fontSize = was[0];
      shrunk.delete(text);
      if (!box.getClientRects().length || box.scrollHeight <= box.clientHeight + 1) continue;
      const own = text.style.fontSize, full = parseFloat(getComputedStyle(text).fontSize);
      for (let k = 0.95; k >= 0.4 && box.scrollHeight > box.clientHeight + 1; k -= 0.05) text.style.fontSize = (full * k).toFixed(1) + "px";
      shrunk.set(text, [own, text.style.fontSize]);
    }
  }
  // A box shrunk to fit: [its own font-size in its style ("" for none), the one fit() gave it].
  const shrunk = new WeakMap();
  function connect(section) {
    const moved = [];
    if (!section || !section.getClientRects().length) return moved;
    fit(section);
    for (const svg of section.querySelectorAll("svg.shape[data-from-on], svg.shape[data-to-on]")) {
      if (!isLine(svg.getAttribute("data-shape") || "")) continue;
      const holder = holderOf(svg), style = holder.getAttribute("style") || "";
      const box = { x: px(style, "left", true), y: px(style, "top", true), w: px(style, "width", true), h: px(style, "height", true) };
      if (![box.x, box.y, box.w, box.h].every(Number.isFinite)) continue;
      const ends = lineEnds(box, svg.getAttribute("data-from"), svg.getAttribute("data-to"));
      // A line in a group (<div class="el el-group">) is placed from the group's corner, not the slide's.
      const o = holder.parentElement && holder.parentElement.matches(".el-group") ? boxIn(holder.parentElement, section) : { x: 0, y: 0 };
      const meet = (attr, keep) => {
        const [id, side] = String(svg.getAttribute(attr) || "").split(":");
        if (!id || !SIDES.includes(side)) return keep;
        let target = null;
        try { target = section.querySelector("#" + CSS.escape(id)); } catch (error) { target = null; }
        if (!target || !target.getClientRects().length) return keep;
        const p = ports(boxIn(attached(target), section))[side];
        return { x: p.x - o.x, y: p.y - o.y }; // (in the line's own frame)
      };
      const a = meet("data-from-on", ends[0]), b = meet("data-to-on", ends[1]);
      const made = lineBox(a, b);
      const same = Math.abs(made.x - box.x) < 0.5 && Math.abs(made.y - box.y) < 0.5 && Math.abs(made.w - box.w) < 0.5 && Math.abs(made.h - box.h) < 0.5
        && made.from === svg.getAttribute("data-from") && made.to === svg.getAttribute("data-to");
      if (same) continue;
      const set = (text, name, v) => text.replace(new RegExp(`((?:^|;)\\s*${name}\\s*:\\s*)-?[\\d.]+px`), `$1${v}px`);
      holder.setAttribute("style", [["left", made.x], ["top", made.y], ["width", made.w], ["height", made.h]].reduce((text, [name, v]) => set(text, name, v), style));
      svg.setAttribute("data-from", made.from);
      svg.setAttribute("data-to", made.to);
      const g = geometry(svg);
      svg.setAttribute("viewBox", g.box);
      svg.innerHTML = g.inner;
      moved.push(svg);
    }
    return moved;
  }

  // ---------------------------------------------------------------- marks (theme/annotate.js, theme/comment-marks.js)
  const svgEl = (name, attributes) => {
    const made = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes || {})) made.setAttribute(key, value);
    return made;
  };
  // A mark as a path's d: a pen's smooth line through the middles of its points (the points its curve's handles), an
  // arrow from its first point to its last with a head `head` long, an ellipse or a box with those two as corners.
  function markPath(kind, p, head) {
    const a = p[0], b = p[p.length - 1];
    if (kind === "pen") {
      if (p.length < 3) return `M${a[0]} ${a[1]} L${b[0]} ${b[1]}`;
      let d = `M${a[0]} ${a[1]}`;
      for (let i = 1; i < p.length - 1; i += 1) d += ` Q${p[i][0]} ${p[i][1]} ${(p[i][0] + p[i + 1][0]) / 2} ${(p[i][1] + p[i + 1][1]) / 2}`;
      return d + ` L${b[0]} ${b[1]}`;
    }
    if (kind === "arrow") {
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const wing = (turn) => `${(b[0] - head * Math.cos(angle + turn)).toFixed(1)} ${(b[1] - head * Math.sin(angle + turn)).toFixed(1)}`;
      return `M${a[0]} ${a[1]} L${b[0]} ${b[1]} M${wing(0.45)} L${b[0]} ${b[1]} L${wing(-0.45)}`;
    }
    const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
    if (kind !== "ellipse") return `M${x} ${y} h${w} v${h} h${-w} Z`;
    const rx = w / 2, ry = h / 2;
    return `M${x} ${y + ry} a${rx} ${ry} 0 1 0 ${w} 0 a${rx} ${ry} 0 1 0 ${-w} 0 Z`;
  }

  // The pen follows the pointer to `to`, freehand (a point each `least` or more apart); while Shift is held, one straight
  // segment runs from where it went down to the pointer, level or upright when within 3 degrees of it, and is fixed when
  // Shift is let go. A segment's ends are in the points twice, which is what makes markPath draw it straight, corners sharp.
  // A snapped segment may end off the pointer: the freehand after it starts at its end and eases back under the pointer
  // (stroke.off, gone after a way of five times itself), so nothing jumps.
  const LEVEL = Math.tan(3 * Math.PI / 180);
  const apart = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  function penTo(stroke, to, shift, least) {
    const was = stroke.at || stroke.points[0];
    const ink = (p) => {
      const off = stroke.off, left = off ? 1 - stroke.run / Math.max(40, 5 * Math.hypot(off[0], off[1])) : 0;
      return left > 0 ? [0, 1].map((i) => Math.round((p[i] + off[i] * left) * 10) / 10) : p;
    };
    stroke.at = to;
    if (shift && !stroke.base) { // Shift went down, at `was`
      const from = ink(was), points = stroke.points;
      if (apart(from, points[points.length - 1])) points.push(from);
      stroke.base = points.length > 1 ? [...points, from] : points;
    } else if (!shift && stroke.base) { // and up: the segment stays as it was last shown
      const { base, points } = stroke, end = points[points.length - 1];
      if (points.length > base.length) Object.assign(stroke, { points: [...base, end, end], off: [end[0] - was[0], end[1] - was[1]], run: 0 });
      else stroke.points = base.length > 1 ? base.slice(0, -1) : base; // (only pressed and let go: no segment)
      stroke.base = null;
    }
    if (shift) {
      const a = stroke.base[stroke.base.length - 1], dx = Math.abs(to[0] - a[0]), dy = Math.abs(to[1] - a[1]);
      stroke.points = apart(a, to) < least ? stroke.base : [...stroke.base, dy <= dx * LEVEL ? [to[0], a[1]] : dx <= dy * LEVEL ? [a[0], to[1]] : to];
      return;
    }
    stroke.run = (stroke.run || 0) + apart(was, to);
    const p = ink(to);
    if (apart(p, stroke.points[stroke.points.length - 1]) >= least) stroke.points.push(p);
  }

  return { ROLES, isLine, geometry, icon, lineMiddle, runsOf, gradientOf, pictureOf, pathOf, normalize, lineBox, lineEnds, ports, attached, connect, fit, shrink, flow, SIDES, cropOf, crops, screenBox, svgEl, markPath, penTo };
})();

(() => {
  const exported = window.SLIDE_DECK || null; // set by ./slide export: everything is already in the page
  const VENDOR = "/vendor/";
  const params = new URLSearchParams(location.search);
  // Messages from another origin or from a window that is not the tool's own (core/sanitize.js fromOurs) go no further:
  // this listener is the page's first, so neither ours below, the cockpit's (viewer/present.js) nor reveal.js's
  // postMessage API hears them. A YouTube player's own say passes; its listeners check its origin and frame.
  window.addEventListener("message", (event) => {
    if (event.origin !== "https://www.youtube.com" && !window.SlideSanitize.fromOurs(event)) event.stopImmediatePropagation();
  });
  // ?thumb=N shows slide N alone and inert, for the library page's thumbnails.
  const thumb = !exported && params.has("thumb") ? Number(params.get("thumb")) : null;
  // ?receiver is one of the previews inside the viewer's cockpit; the one that also has
  // postMessageEvents is its "current slide", where the speaker's keys arrive.
  const receiver = params.has("receiver");
  const leading = receiver && params.get("postMessageEvents") === "true";
  // The presenter page's preview of the current slide (?receiver&relay) is where the speaker
  // draws and what the presenter page's controls steer: the cockpit.
  const cockpit = leading && params.has("relay");
  const printing = /[?&]print-pdf\b/.test(location.search) || params.get("view") === "print";
  // ---------------------------------------------------------------- the control bar (window.SlideControls)
  // One bar for the three ways a presentation is shown: Slides (the talk on this screen), Presenter (the cockpit,
  // viewer/present.js) and Read (viewer/study.js). The same buttons in the same order with the same look in all three:
  // back and forward in the jump history (only once there is one), previous, the place ("12 / 49": a click types a
  // number or copies a link to the slide), next, overview, pen, full screen, help, then the switch between the three
  // modes; what only one mode has comes after a line (`extras`). The page says what each button does (`run`) and where
  // the talk is (`set`); the bar knows nothing else of it. Styles: deck.css, .deck-controls.
  const BAR_ICONS = {
    back: '<path d="M8 6.5 4.5 10 8 13.5"/><path d="M4.5 10h7a4 4 0 0 1 4 4v1"/>',
    forward: '<path d="M12 6.5l3.5 3.5-3.5 3.5"/><path d="M15.5 10h-7a4 4 0 0 0-4 4v1"/>',
    prev: '<path d="M12.5 4.5 7 10l5.5 5.5"/>',
    next: '<path d="M7.5 4.5 13 10l-5.5 5.5"/>',
    overview: '<path d="M3.5 3.5h13v13h-13zM3.5 7.8h13M3.5 12.2h13M7.8 3.5v13M12.2 3.5v13"/>',
    annotate: '<path d="M11.5 3.5l5 5-6.3 6.3H7.4l-1.9-1.9v-2.8zM5.5 12.9l-2 3.6h3.9"/><path d="M12.5 16.5h4"/>',
    edit: '<path d="M4 16l.7-3.4 8.6-8.6a1.5 1.5 0 0 1 2.1 0l.6.6a1.5 1.5 0 0 1 0 2.1L7.4 15.3zM12.2 5.1l2.7 2.7"/>',
    fullscreen: '<path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"/>',
    help: '<path d="M7.2 7.4a2.9 2.9 0 1 1 4.6 2.4c-1 .7-1.7 1.2-1.7 2.5"/><path d="M10.1 15.6v.2"/>',
    link: '<path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1"/>',
    single: '<path d="M3.5 4.5h13v11h-13z"/><path d="M8.5 7.5l4 2.5-4 2.5z"/>',
    present: '<path d="M3.5 4.5h13v11h-13zM11.5 4.5v11"/><path d="M13.5 7.5h1M13.5 10h1M5.5 12.5h4"/>',
    read: '<path d="M10 5.5c-1.6-1.2-3.9-1.6-6.5-1.3v11c2.6-.3 4.9.1 6.5 1.3 1.6-1.2 3.9-1.6 6.5-1.3v-11c-2.6-.3-4.9.1-6.5 1.3zM10 5.5v11"/>',
  };
  const BAR_MODES = [["single", "Slides", "Slides: on this screen"], ["present", "Presenter", "Presenter view"], ["read", "Read", "Read"]];
  window.SlideControls = {
    icon: (name) => `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${BAR_ICONS[name] || name}</svg>`,
    // A button of the bar: an icon (a name above, or an svg's paths), its name on hover, and a word beside it if given.
    button(icon, tip, run, word) {
      const button = document.createElement("button");
      button.type = "button";
      if (icon) button.innerHTML = window.SlideControls.icon(icon);
      if (word) { const said = document.createElement("span"); said.textContent = word; button.append(said); button.classList.add("worded"); }
      button.dataset.tip = tip;
      button.setAttribute("aria-label", tip);
      // After a mouse click the button would keep the focus, and Space would press it again.
      button.addEventListener("click", (event) => { run(event); if (event.detail > 0) button.blur(); });
      return button;
    },
    // o: { mode: "single" | "present" | "read", run: { prev, next, overview, annotate, fullscreen, help, number(n), back, forward,
    // link() (the address of the slide on show), mode(to) }, modes (the switch: false where there is one mode only),
    // floating (fades two seconds after the pointer rests; `stay`: always shown), extras: [elements] }.
    // The bar is the same pill at the window's bottom right corner in every mode (2026-12-30, Benjamin). What one mode
    // adds stands left of it: inside the pill where it floats, in a row along the bottom (.deck-dock) where it is docked.
    build(o) {
      const { button, icon } = window.SlideControls, run = o.run;
      const bar = document.createElement("div");
      bar.className = "deck-controls floating" + (o.floating && !o.stay ? "" : " stay");
      const line = () => { const made = document.createElement("i"); made.className = "deck-sep"; return made; };
      let dock = null;
      if (!o.floating) {
        dock = document.createElement("div");
        dock.className = "deck-dock";
        dock.append(...(o.extras || []), bar);
      } else if ((o.extras || []).length) bar.append(...o.extras, line());
      bar.dataset.mode = o.mode;
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", "Presentation controls");
      const buttons = {};
      const add = (name, tip, act, word) => { buttons[name] = button(name, tip, act, word); buttons[name].dataset.action = name; bar.append(buttons[name]); return buttons[name]; };
      add("back", "Back (Ctrl+←)", () => run.back()).hidden = true;
      add("forward", "Forward (Ctrl+→)", () => run.forward()).hidden = true;
      add("prev", "Previous (←)", () => run.prev());
      const place = document.createElement("button");
      place.type = "button";
      place.className = "deck-place";
      place.dataset.action = "place";
      place.dataset.tip = "Go to slide, copy link";
      place.setAttribute("aria-label", "Go to a slide by its number, or copy a link to this slide");
      place.setAttribute("aria-haspopup", "dialog");
      bar.append(place);
      add("next", "Next (→)", () => run.next());
      add("overview", "Overview (O)", () => run.overview());
      if (run.annotate) add("annotate", "Pen (P)", () => run.annotate());
      add("fullscreen", "Full screen (F)", () => run.fullscreen());
      add("help", "Help (?)", () => run.help());
      if (o.modes !== false) {
        const modes = document.createElement("div");
        modes.className = "deck-modes";
        modes.setAttribute("role", "group");
        modes.setAttribute("aria-label", "Slides, Presenter view or Read");
        for (const [name, word, tip] of BAR_MODES) {
          const on = name === o.mode;
          const one = button(name, tip + ((o.modeKeys || {})[name] ? ` (${o.modeKeys[name]})` : ""), () => { if (!on) run.mode(name); }, word);
          one.dataset.mode = name;
          one.setAttribute("aria-pressed", String(on));
          one.classList.toggle("on", on);
          modes.append(one);
        }
        bar.append(line(), modes);
      }
      // Enter and Space on a focused button press it; they must not also turn the slide.
      bar.addEventListener("keydown", (event) => { if (event.key === " " || event.key === "Enter") event.stopPropagation(); });

      // The place: a click opens a small box above it, a number to go to and the link to this slide.
      let pop = null, now = { n: 0, total: 0 };
      const shut = () => { if (!pop) return; pop.remove(); pop = null; place.classList.remove("on"); document.removeEventListener("pointerdown", away, true); };
      const away = (event) => { if (pop && !pop.contains(event.target) && !place.contains(event.target)) shut(); };
      async function copyLink() {
        const link = run.link();
        let ok = false;
        try { await navigator.clipboard.writeText(link); ok = true; } catch (error) { /* no clipboard here: the link is shown to copy by hand */ }
        return { link, ok };
      }
      place.addEventListener("click", () => {
        if (pop) { shut(); return; }
        pop = document.createElement("div");
        pop.className = "deck-go";
        pop.setAttribute("role", "dialog");
        pop.setAttribute("aria-label", "Go to slide");
        const field = Object.assign(document.createElement("input"), { type: "text", inputMode: "numeric", value: String(now.n || ""), size: 4 });
        field.setAttribute("aria-label", "Slide number");
        const of = document.createElement("span");
        of.textContent = "/ " + now.total;
        const copy = button("link", "Copy link to this slide", async () => {
          const { link, ok } = await copyLink();
          if (!pop) return;
          if (ok) { copy.lastChild.textContent = "Copied"; setTimeout(shut, 900); return; }
          const shown = Object.assign(document.createElement("input"), { type: "text", readOnly: true, value: link, className: "deck-link" });
          shown.setAttribute("aria-label", "Link to this slide");
          copy.replaceWith(shown);
          shown.select();
        }, "Copy link");
        copy.dataset.action = "link";
        // (The keys typed here are the field's, never the talk's.)
        pop.addEventListener("keydown", (event) => {
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); shut(); place.focus(); }
          else if (event.key === "Enter" && event.target === field) {
            event.preventDefault();
            const n = Number(field.value);
            shut();
            if (Number.isFinite(n) && field.value.trim()) run.number(Math.max(1, Math.min(now.total || 1, Math.round(n))));
          }
        });
        pop.append(field, of, copy);
        bar.append(pop);
        pop.style.left = Math.max(0, Math.min(place.offsetLeft + place.offsetWidth / 2 - pop.offsetWidth / 2, bar.clientWidth - pop.offsetWidth)) + "px";
        place.classList.add("on");
        document.addEventListener("pointerdown", away, true);
        field.select();
      });

      // Where there is little room the switch is icons only (their names on hover), then the buttons narrower and no Help.
      // (The same widths in every mode, so the pill is the same size in each. A docked row drops its words when
      // the pill would otherwise go to a row of its own.)
      const room = () => {
        const w = (bar.parentElement || bar).clientWidth;
        bar.classList.toggle("compact", w < 760); bar.classList.toggle("tiny", w < 500);
        if (!dock || !dock.isConnected) return;
        dock.classList.toggle("tiny", w < 500);
        dock.classList.remove("compact");
        if (bar.offsetTop > dock.firstElementChild.offsetTop + 12) dock.classList.add("compact");
      };
      if (window.ResizeObserver) requestAnimationFrame(() => { if (!bar.parentElement) return; new ResizeObserver(room).observe(bar.parentElement); room(); });

      // Floating: it fades in when the pointer moves over `o.area` (the page) or the screen is tapped, and out two
      // seconds after, but stays while the pointer rests on it, a button has the keyboard, or its box is open.
      if (o.floating && !o.stay) {
        let timer;
        const held = () => bar.matches(":hover") || bar.querySelector(":focus-visible") || pop;
        const hide = () => { if (held()) timer = setTimeout(hide, 500); else bar.classList.remove("shown"); };
        const show = () => { bar.classList.add("shown"); clearTimeout(timer); timer = setTimeout(hide, 2000); };
        const area = o.area || document;
        area.addEventListener("pointermove", show);
        area.addEventListener("pointerdown", show); // a tap on a touch screen
        bar.addEventListener("focusin", show);
      }
      const jumpTip = (word, key, to) => `${word}${to ? ` to ${to.n}${to.title ? ": " + to.title : ""}` : ""} (${key})`;
      return {
        el: dock || bar, pill: bar, buttons, copyLink,
        // What the page knows now: { n, total, first, last, overview, full, marking, back, forward } (any of them).
        set(state) {
          now = { ...now, ...state };
          place.textContent = now.total ? `${now.n} / ${now.total}` : "";
          buttons.prev.disabled = !!now.first;
          buttons.next.disabled = !!now.last;
          buttons.overview.classList.toggle("on", !!now.overview);
          buttons.fullscreen.classList.toggle("on", !!now.full);
          if (buttons.annotate) buttons.annotate.classList.toggle("on", !!now.marking);
          for (const [name, word, key] of [["back", "Back", "Ctrl+←"], ["forward", "Forward", "Ctrl+→"]]) {
            buttons[name].hidden = !now[name];
            buttons[name].dataset.tip = jumpTip(word, key, now[name]);
            buttons[name].setAttribute("aria-label", buttons[name].dataset.tip);
          }
          if (dock) room();
        },
      };
    },
  };

  // The page around the talk: the editor, or a mode of the viewer (viewer/viewer.js), in the tool
  // and in an exported file alike. The viewer's cockpit draws no talk of its own.
  const host = window.SLIDE_HOST || null;
  if (host && host.draw === false) return;
  // On the editor page the slide is narrow beside its panels and is being worked on.
  const workspace = !!host && host.app === "editor";
  // A slide's pictures load when it comes near (loading="lazy" on the page, never in the file): in the tool's
  // viewer and the editor, not an exported file (its pictures are inside it), a thumbnail or a print.
  const lazy = !exported && thumb === null && !printing;
  // A slide drawn anew on screen or beside it keeps its pictures eager (the editor draws its slide anew at every
  // step and measures it at once; the two either side stay fetched ahead).
  const nearby = (at) => {
    const now = window.Reveal && window.Reveal.isReady && window.Reveal.isReady() && window.Reveal.getCurrentSlide();
    return !!now && Math.abs(Number((now.closest("[data-at]") || now).dataset.at) - at) <= 2;
  };
  // Presenting with a speaker view (the presenter page): the talk is shown to the audience in
  // a window of its own, opened with ?audience. That window and the speaker view find each
  // other on the presenter channel, by the talk's name, so neither needs to have opened the
  // other. The speaker view's preview of the current slide (?receiver&relay) is a frame inside
  // it and talks to it directly.
  const audience = thumb === null && !receiver && params.has("audience");
  // The audience's window keeps one title, whatever slide it shows: a meeting app's share list finds it by that name.
  if (audience) document.title = "Audience View";
  const upstream = () => (params.has("relay") ? window.parent : window.parent && window.parent.opener);
  const tell = (target, message) => { try { target.postMessage(JSON.stringify(message), "*"); } catch (error) { /* that window is gone */ } };
  const parsed = (event) => { try { return JSON.parse(event.data); } catch (error) { return null; } }; // a message's JSON, or null
  // reveal.js's state, with the things' events done on the slide on show (theme/events.js) where there are any.
  const withThings = (state) => { const done = window.SlideEvents ? window.SlideEvents.things() : []; return done.length ? { ...state, things: done } : state; };
  // An exported file (./slide export) is the viewer compiled into one file: its modes (Study, Present,
  // on this screen only) are viewer/viewer.js's, as on the served pages; only where the data
  // comes from differs. Printed, ?page shows the whole talk as one page to read, and ?pairs the
  // pages of the paired PDF (each slide, then its text).
  const snapshot = !!(exported && exported.snapshot);
  const asked = snapshot && (["page", "pairs"].find((mode) => params.has(mode))
    || (exported.start === "page" && !["study", "read", "present", "single", "audience", "receiver"].some((p) => params.has(p)) ? "page" : undefined));
  const READING = { page: "handout", pairs: "pairs" };
  // A talk for reading: "handout" (one page), "student" (Study mode: the talk with text and own notes) or "pairs" (the PDF's pages).
  const reading = (host && host.reading) || (asked ? READING[asked] : "");
  // The overview by chapter, which can be searched, also for a talk without chapters: in the
  // cockpit's preview (reveal's own would move the audience) and in Study mode.
  const searchable = cockpit || reading === "student";
  const paper = reading === "handout" || reading === "pairs"; // a page to read or print, without the talk's controls
  // A slide's events list (format/SPEC.md, Events), and how theme/events.js plays it here: its last state where the slide
  // is read or printed (and in a picture of it as it ends), its first in a thumbnail, each step at once in the Presenter
  // view's previews, and as presented everywhere else.
  const EVENTS = /<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\w-])events(?![\w-])/i;
  const eventsMode = reading || printing || (thumb !== null && params.get("final") === "1") ? "final" : thumb !== null ? "initial" : receiver ? "still" : "live";

  // The languages a code block without one is guessed among (highlight.js names; see start()).
  const DETECT = ["python", "javascript", "typescript", "java", "c", "cpp", "csharp", "go", "rust", "kotlin", "swift", "ruby", "php",
    "bash", "shell", "sql", "json", "yaml", "xml", "css", "latex", "r", "matlab", "julia", "haskell", "lua", "markdown", "diff"];

  // The shared reveal.js settings. A deck overrides single keys with "reveal" in its deck.json.
  // Slides are laid out by the theme's CSS (deck.css), not by reveal.js, hence center: false.
  const SIDE = 1280; // the width a box placed in px is written for (16:9's; app/backend/deck.py SIDE)
  const CONFIG = {
    width: 1280,
    height: 720,
    margin: 0.04,
    hash: true,
    slideNumber: "c/t",
    transition: "slide",
    transitionSpeed: "fast",
    controls: false, // the control bar (SlideControls above) replaces reveal's corner arrows
    progress: true,
    center: false,
    pdfSeparateFragments: false,
    hideCursorTime: 2000, // the pointer goes away together with the bar
  };
  const THUMB_CONFIG = {
    hash: false, slideNumber: false, controls: false, progress: false, keyboard: false, touch: false,
    transition: "none", autoPlayMedia: false, help: false,
  };
  // Maths: \( … \) inline, \[ … \] or $$ … $$ displayed. A single $ is left alone on purpose,
  // so a slide can mention prices.
  const MATHS = {
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "\\[", right: "\\]", display: true },
      { left: "\\(", right: "\\)", display: false },
    ],
    ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"], // code shows TeX as written, never as maths
    throwOnError: false,
  };
  // A file that is one whole <section …>, possibly after comments.
  const WHOLE = /^\s*(?:<!--[\s\S]*?-->\s*)*<section[\s>]/i;
  let deckFiles = null; // an exported file's own files, by hash (see filesShown)
  // A slide's own code (the preference slides.scripts; the server says it with the presentation, an exported file in
  // its data: `scripts`). It runs where a slide is shown: presenting, the presenter view's windows, Read, a page to
  // print. Never in the editor (its page is the file being written: what a script changed would be in the way of the
  // editing, and the script is kept in the file untouched), in a picture of a slide, or where slides are measured.
  const codePlace = !workspace && thumb === null && !(host && host.app === "measure");
  let deckCode = false; // whether this presentation's slides run their code here (set where the slides are filled in)
  let codeReady = null; // settled once reveal.js has started: a slide's script finds window.Reveal ready
  const started = new Promise((done) => { codeReady = done; });
  // The scripts of sections just put into the page, run: once for each drawing of a slide. One parsed through a
  // <template> never runs, so each is made again as a new element with the same attributes and text, in the same
  // place (inside its <section>: document.currentScript.closest("section") is the script's own slide), in the order of
  // the file. One with a src is waited for before the next, as a page read from a file does; a module runs when it is
  // ready, as modules do. A script written in the slide runs in a block of its own, so two slides (or one slide drawn
  // twice) may both say `const canvas = …`; a function it declares is still the page's, for a button's onclick.
  // A script already run is never run again (a section kept and moved, fill's `keep`); a slide drawn anew runs anew.
  // Whether a script is in the page, waited for up to two seconds: reveal.js takes the slides out for a moment as it
  // lays out the pages to print, and a script runs only in the page.
  const inPage = (el, tries = 40) => (el.isConnected || !tries ? Promise.resolve(el.isConnected)
    : new Promise((done) => setTimeout(done, 50)).then(() => inPage(el, tries - 1)));
  function runCode(sections) {
    if (!deckCode || !codePlace) return;
    const found = sections.flatMap((section) => [...section.querySelectorAll("script")]).filter((old) => !old.deckRan && window.SlideSanitize.runs(old));
    found.forEach((old) => { old.deckRan = true; });
    let line = started;
    for (const old of found) {
      line = line.then(() => inPage(old)).then((there) => new Promise((done) => {
        if (!there) { done(); return; } // (the slide was drawn again meanwhile: that drawing runs its own)
        const made = document.createElementNS(old.namespaceURI, "script");
        for (const { name, value } of old.attributes) made.setAttribute(name, value);
        const outside = made.hasAttribute("src") || made.hasAttribute("href") || made.hasAttribute("xlink:href");
        const module = (made.getAttribute("type") || "").trim().toLowerCase() === "module";
        made.textContent = outside || module ? old.textContent : "{" + old.textContent + "\n}";
        made.deckRan = true;
        made.deckSrc = old.deckSrc;
        if (outside) made.onload = made.onerror = () => done();
        old.replaceWith(made); // (a script written in the slide runs here, at once)
        if (!outside) done();
      }));
    }
  }

  const css = (href) => new Promise((resolve, reject) => {
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href });
    link.onload = resolve;
    link.onerror = () => reject(new Error("could not load " + href));
    document.head.append(link);
  });
  // A slide's own fonts (font-family in a style: manual formatting, format/SPEC.md): the families named, once each.
  // needFonts declares those of the library, your folder or the tool (/theme/looks/fonts.css, looks.slide_font_faces;
  // an installed one needs nothing), each family asked for once; the editor's font list calls it for a font just picked.
  // (An exported file has them inside already.)
  const GENERIC_FONT = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|inherit|initial)$/i;
  function slideFonts(text) {
    const out = new Map();
    for (const m of String(text || "").replace(/&quot;/g, '"').matchAll(/font-family\s*:\s*([^;"'}>]*(?:["'][^"']*["'][^;"'}>]*)*)/gi))
      for (const part of m[1].split(",")) { const name = part.trim().replace(/^["']|["']$/g, "").trim(); if (name && !GENERIC_FONT.test(name)) out.set(name.replace(/[\s_-]/g, "").toLowerCase(), name); }
    return [...out.values()];
  }
  const fontsAsked = new Set();
  function needFonts(names) {
    const fresh = (names || []).filter((n) => !fontsAsked.has(n.replace(/[\s_-]/g, "").toLowerCase()));
    if (!fresh.length || exported) return Promise.resolve();
    fresh.forEach((n) => fontsAsked.add(n.replace(/[\s_-]/g, "").toLowerCase()));
    return css("/theme/looks/fonts.css?names=" + encodeURIComponent(fresh.join("|"))).catch(() => {});
  }
  const js = (src) => new Promise((resolve, reject) => {
    const script = Object.assign(document.createElement("script"), { src });
    script.onload = resolve;
    script.onerror = () => reject(new Error("could not load " + src));
    document.head.append(script);
  });
  // The code highlighter comes with the languages in DETECT (app/backend/fetch-vendor.py split reveal.js's plugin);
  // any other that a block's classes name (language-…, lang-… or the bare name, as highlight.js reads them) is
  // fetched once, before the block is coloured. An exported file has the ones its slides name inside
  // (./slide export). Answers a promise when something is fetched, else null (the caller colours at once).
  const fetched = new Map();
  const languages = (classes) => {
    const later = window.SlideHighlightLater || {};
    const hljs = window.RevealHighlight && window.RevealHighlight().hljs;
    const names = new Set(classes.map((c) => later[c.toLowerCase().replace(/^lang(?:uage)?-/, "")]).filter((name) => name && hljs && !hljs.getLanguage(name)));
    if (!names.size) return null;
    return Promise.all([...names].map((name) => {
      if (!fetched.has(name)) fetched.set(name, js(VENDOR + "highlight/languages/" + name + ".js").catch(() => {})); // (not there: the block stays plain)
      return fetched.get(name);
    }));
  };
  const codeClasses = (html) => [...html.matchAll(/<code\b[^>]*?\sclass\s*=\s*["']([^"']*)["']/gi)].flatMap((m) => m[1].split(/\s+/));
  const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // A code block as it is shown: the line break after its <code> is not a line of it, and with data-trim neither are the
  // empty lines around it, nor the indentation its lines share. (reveal.js's plugin trims only once, when the page
  // opens; a slide drawn again, as the editor does after each change, had them.)
  function trimCode(code) {
    const first = code.firstChild, last = code.lastChild, trim = code.hasAttribute("data-trim"), text = Node.TEXT_NODE;
    if (first && first.nodeType === text) first.data = first.data.replace(trim ? /^(?:[ \t]*\n)+/ : /^\n/, "");
    if (trim && last && last.nodeType === text) last.data = last.data.trimEnd();
    if (!trim || code.children.length) return;
    const lines = code.textContent.split("\n"), indents = lines.filter((line) => line.trim()).map((line) => /^[ \t]*/.exec(line)[0]);
    const shared = indents.reduce((a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n += 1; return a.slice(0, n); }, indents[0] || "");
    if (shared) code.textContent = lines.map((line) => line.slice(line.startsWith(shared) ? shared.length : 0)).join("\n");
  }
  // An element with its class (none for null) and its text, when given.
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className !== null) el.className = className; if (text !== undefined) el.textContent = text; return el; };

  function fail(message, hint) {
    document.documentElement.classList.add("deck-failed"); // (the editor page keeps itself hidden until deck-ready: editor.css)
    document.body.innerHTML =
      `<div style="font:18px/1.5 system-ui,sans-serif;color:#e8eaed;background:#111317;min-height:100vh;padding:48px">
         <h1 style="font-size:26px">This presentation could not start</h1>
         <p>${escapeHtml(message)}</p><p style="color:#9aa0a6">${escapeHtml(hint || "")}</p></div>`;
  }

  // "4526", "75:26" or "1:15:26" -> seconds.
  function seconds(value) {
    value = String(value || "").trim().replace(/s$/, "");
    if (!/^\d+(:\d{1,2}){0,2}$/.test(value)) return 0;
    return value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  }
  function clock(total) {
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
  }

  // <youtube-video src="https://youtu.be/ID" start="1:15:26"></youtube-video> becomes a 16:9
  // player. It is lazy: reveal.js gives it its address only while its slide is on screen, so
  // one video at most is loaded, and leaving the slide stops it. Where a player cannot work
  // (an exported file, a PDF) it becomes a picture that links to the video at that time, and
  // where a still is wanted (a thumbnail, the editor) a dark box with a play mark. Its poster
  // (poster="still.jpg", a file of the slide: format SPEC) is that picture and that still, and
  // while presenting it covers the player until the video plays (covered(), below); without one
  // nothing is fetched for it but in an exported file or a PDF (YouTube's own picture).
  function expandVideos(scope, still) {
    scope.querySelectorAll("youtube-video").forEach((el) => {
      const src = el.getAttribute("src") || "";
      const own = el.getAttribute("poster") || "";
      const pictured = own ? `<img class="poster" src="${escapeHtml(own)}" alt="">` : "";
      const id = (src.match(/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/) || src.match(/^\s*([\w-]{11})\s*$/) || [])[1];
      const start = seconds(el.getAttribute("start") || (src.match(/[?&](?:t|start)=(\d+)/) || [])[1]);
      const end = seconds(el.getAttribute("end"));
      // The player is drawn in the video's wrapper (<div class="el el-video">, format 2.0), which becomes its box.
      const wrapper = boxOf(el);
      const box = wrapper || make("div", "video-box");
      if (wrapper) { wrapper.classList.add("video-box"); el.remove(); }
      if (!id) {
        box.textContent = "youtube-video: src is not a YouTube address";
      } else if (still) {
        box.innerHTML = pictured + '<span class="play"></span>'; // no player, and no picture but its own poster: nothing is fetched
      } else if (exported || printing) {
        const poster = own || (exported ? (exported.posters || {})[id] || "" : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
        const link = document.createElement("a");
        link.href = `https://www.youtube.com/watch?v=${id}` + (start ? `&t=${start}s` : "");
        link.target = "_blank";
        link.rel = "noopener";
        link.innerHTML = (poster ? `<img src="${escapeHtml(poster)}" alt="">` : "") + '<span class="play"></span>' +
          `<span class="caption">Watch on YouTube${start ? " from " + clock(start) : ""}<br><small>${escapeHtml(link.href)}</small></span>`;
        box.append(link);
      } else {
        // enablejsapi: the speaker view can play, pause and seek it through YouTube's own messages (see the videos below).
        const query = new URLSearchParams({ rel: "0", enablejsapi: "1", origin: location.origin });
        if (start) query.set("start", String(start));
        if (end) query.set("end", String(end));
        if (el.hasAttribute("autoplay")) query.set("autoplay", "1");
        const frame = document.createElement("iframe");
        frame.dataset.deckSrc = `https://www.youtube.com/embed/${id}?${query}`; // loaded when the slide has settled, see settling()
        frame.title = "YouTube video";
        frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
        frame.allowFullscreen = true;
        frame.referrerPolicy = "strict-origin-when-cross-origin";
        box.append(frame);
        if (own && !el.hasAttribute("autoplay")) covered(box, frame, pictured);
      }
      if (!wrapper) el.replaceWith(box);
    });
  }
  // The wrapper a video or sound is the one thing of (<div class="el el-video">, el-audio): its box when drawn; null else.
  const boxOf = (el) => (el.parentElement && el.parentElement.matches(".el-video, .el-audio") && el.parentElement.children.length === 1 ? el.parentElement : null);
  // A YouTube player under its poster: a button over it, the poster and the play mark, until it plays. A click on it plays
  // (the player loaded now if the slide has not settled yet); whatever else plays it (the speaker view, an event) is heard
  // from the player itself, which this window asks to tell it its state once it has loaded. When the slide is left the
  // player is unloaded (settling) and the poster is back.
  const YOUTUBE_ORIGIN = "https://www.youtube.com";
  function covered(box, frame, pictured) {
    const cover = make("button", "poster-cover");
    cover.type = "button";
    frame.dataset.unplayed = frame.dataset.deckSrc; // (its address before a click asked it to play at once: settling)
    cover.setAttribute("aria-label", "Play the video");
    cover.innerHTML = pictured + '<span class="play"></span>';
    cover.addEventListener("click", (event) => {
      event.stopPropagation();
      box.classList.add("played");
      if (frame.getAttribute("src")) { try { frame.contentWindow.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), YOUTUBE_ORIGIN); } catch (error) { /* not loaded */ } return; }
      const address = new URL(frame.dataset.deckSrc);
      address.searchParams.set("autoplay", "1");
      frame.dataset.deckSrc = String(address);
      frame.src = frame.dataset.deckSrc;
    });
    frame.addEventListener("load", () => {
      if (!frame.getAttribute("src")) return;
      for (const wait of [0, 500, 1500]) setTimeout(() => { try { frame.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), YOUTUBE_ORIGIN); } catch (error) { /* gone */ } }, wait);
    });
    box.prepend(cover);
  }
  window.addEventListener("message", (event) => {
    if (event.origin !== YOUTUBE_ORIGIN) return;
    const frame = [...document.querySelectorAll(".video-box iframe")].find((f) => f.contentWindow === event.source);
    if (!frame || !frame.parentElement.querySelector(".poster-cover")) return;
    let data = null;
    try { data = typeof event.data === "string" ? JSON.parse(event.data) : event.data; } catch (error) { return; }
    const info = data && data.info;
    const playing = (data && data.event === "onStateChange" && info === 1) || (data && data.event === "infoDelivery" && info && info.playerState === 1);
    if (playing) frame.parentElement.classList.add("played");
  });

  // What a sound's bar says: its file's name (an exported file holds the sound inside it and says the name as its title).
  function soundName(el) {
    const address = el.getAttribute("data-src") || el.getAttribute("src") || "";
    return el.getAttribute("title") || (/^(data|blob|deck-file):/i.test(address) ? "" : decodeURIComponent(address.split(/[?#]/)[0].split("/").pop())) || "Sound";
  }
  // A sound where it plays (Present, Read, an exported file) is the same bar as where it cannot (freeze, below), so that
  // it looks as it does in the editor: the bar with the file's name, its player kept inside it out of sight. A click on the
  // bar, or Enter or Space with the keys in it, plays it and stops it; while it plays the bar's mark is a pause mark.
  function soundBars(scope) {
    scope.querySelectorAll("audio").forEach((el) => {
      if (el.closest(".audio-box")) return; // (drawn already: a slide is finished more than once)
      const wrapper = boxOf(el), box = wrapper || make("div", "audio-box"), name = soundName(el);
      if (wrapper) wrapper.classList.add("audio-box"); else el.replaceWith(box);
      box.replaceChildren(el, name);
      box.classList.add("plays");
      box.setAttribute("role", "button");
      box.tabIndex = 0;
      const said = () => { const on = !el.paused && !el.ended; box.classList.toggle("playing", on); box.setAttribute("aria-label", `${on ? "Stop" : "Play"} the sound ${name}`); };
      const toggle = () => { if (!el.paused) { el.pause(); return; } const started = el.play(); if (started && started.catch) started.catch(() => {}); };
      box.addEventListener("click", (event) => { event.stopPropagation(); toggle(); });
      box.addEventListener("keydown", (event) => { if (event.key !== "Enter" && event.key !== " ") return; event.preventDefault(); event.stopPropagation(); toggle(); });
      for (const type of ["play", "playing", "pause", "ended"]) el.addEventListener(type, said);
      said();
    });
  }

  // A thumbnail is a still picture: a video becomes a dark box with a play mark, an embedded
  // page an empty box, and nothing of either is loaded.
  function freeze(scope) {
    scope.querySelectorAll("video, iframe, audio").forEach((el) => {
      const sound = el.tagName === "AUDIO"; // (a sound: its player's bar with the file's name, as a PDF shows it; nothing loaded or heard)
      // (a video's or sound's wrapper is its box: expandVideos; an iframe, or one not alone in its wrapper, gets a box in its place)
      const wrapper = el.localName === "iframe" ? null : boxOf(el);
      const box = wrapper || make("div", sound ? "audio-box" : "video-box");
      if (wrapper) wrapper.classList.add(sound ? "audio-box" : "video-box");
      if (el.tagName === "VIDEO") box.innerHTML = (el.getAttribute("poster") ? `<img class="poster" src="${escapeHtml(el.getAttribute("poster"))}" alt="">` : "") + '<span class="play"></span>'; // (its poster: a file of the slide)
      if (sound) box.textContent = soundName(el);
      if (!wrapper) el.replaceWith(box);
    });
    for (const section of [scope, ...scope.querySelectorAll("section")]) {
      section.removeAttribute("data-background-video");
      section.removeAttribute("data-background-iframe");
    }
  }

  // Another mode of the viewer, with the talk at the same slide (the same page or file, another address).
  // (Inside the editor's frame no step is added to the browser's history: its Back goes back to the editor.)
  const switchMode = (to) => { const url = location.pathname + "?" + to + location.hash; if (window.parent !== window) location.replace(url); else location.href = url; };

  // One slide file becomes its slide: the file's content inside a new <section>, or the
  // file's own <section>. A talk may show a slide at several places, so a slide in the page is
  // known by its place in the talk (data-at), and by its file (data-file) only for what
  // belongs to the file. Every element remembers its place in the file (deckSrc, its number
  // among the file's elements); the editor uses that to write a change back to the right one.
  // A slide is a folder of the library, and its text names the files beside it relative to the
  // folder ("robot.svg"), in a tag's src, href, data-src, poster, data-background… or url(…) (a shape's data-picture). For
  // showing it they are read from the folder ("/slides/<topic>/<name>/robot.svg"); an exported
  // file holds each file once, by its hash, and the text names it "deck-file:<hash>". Only real
  // tags count, as in app/backend/deck.py (rewrite_files): "&lt;img src=…&gt;" as text is left alone.
  const FILE_TAG = /<[A-Za-z][\w:-]*(?:\s[^<>]*)?>/g;
  const FILE_ATTRIBUTE = /(\s(?:src|href|data-src|poster|data-background|data-background-image|data-background-video)\s*=\s*)(["'])(.*?)\2/gi;
  const FILE_URL = /(url\(\s*)(["']?)([^"')]+)\2(\s*\))/gi;
  const NOT_RELATIVE = /^(?:[A-Za-z][A-Za-z0-9+.-]*:|[/#?{\\]|\s*$)/;
  // `change(value)` for every file reference in a real tag; it returns what to write instead, or null.
  function rewriteFiles(text, change) {
    return text.replace(FILE_TAG, (tag) => tag
      .replace(FILE_ATTRIBUTE, (all, head, quote, value) => { const made = change(value); return made === null || made === undefined ? all : head + quote + made + quote; })
      .replace(FILE_URL, (all, head, quote, value, tail) => { const made = change(value); return made === null || made === undefined ? all : head + quote + made + quote + tail; }));
  }
  // Whether a reference names a file of the slide's own folder ("robot.svg", "data/runs.csv").
  const ownFile = (value) => !NOT_RELATIVE.test(value) && !value.split("/").includes("..") && !/^deck-file:/.test(value);
  function filesShown(text, base, files) {
    return rewriteFiles(text, (value) => {
      if (files && /^deck-file:[0-9a-f]+$/.test(value)) return files[value.slice(10)] || value;
      return base && ownFile(value) ? base + value.replace(/^\.\//, "") : null;
    });
  }

  function sectionsOf(file, text, assets, transition, at) {
    // Only what is shown changes: the editor works on the text as written.
    if (assets || deckFiles) text = filesShown(text, assets, deckFiles);
    if (lazy && !nearby(at)) text = text.replace(/<img\b(?![^>]*\sloading\s*=)/gi, '<img loading="lazy"');
    // Parsed inert (nothing in it runs or loads yet) and made safe in the same pass that numbers it (core/sanitize.js:
    // no script, no handler, no javascript: address); numbered first, so the numbers stay the file's.
    // Where the slides run their code (runCode above) its scripts, handlers and javascript: addresses stay, except
    // in its notes, whose text other pages show (the presenter view, Read).
    const parsed = document.createElement("template");
    parsed.innerHTML = text;
    const content = parsed.content;
    const keep = deckCode && codePlace;
    let removed = 0, code = 0;
    content.querySelectorAll("*").forEach((el, k) => {
      el.deckSrc = k;
      if (deckCode && window.SlideSanitize.code(el)) code += 1;
      if (window.SlideSanitize.element(el, keep && !el.closest("aside.notes, aside.lecture-notes"))) removed += 1;
    });
    let made = [...content.children];
    if (!WHOLE.test(text)) {
      made = [document.createElement("section")];
      made[0].append(content);
    }
    made.forEach((section) => {
      section.deckRemoved = removed; // (the editor says so: the slide holds what the tool does not run)
      section.deckCode = code; // (and, with the slides' code on: this slide has code, which runs where it is shown)
      section.dataset.file = file;
      section.dataset.at = at;
      // The slide's id is its identity in the library, not an anchor of the page: reveal.js
      // would put it in the address, and a slide shown twice would have it twice. It is kept as
      // data-slide-id; the file keeps its id as written.
      if (section.id) { section.dataset.slideId = section.id; section.removeAttribute("id"); }
      // A transition the talk gives this slide (on its reference in the presentation file), unless the slide names its own.
      if (transition && !section.hasAttribute("data-transition")) section.setAttribute("data-transition", transition);
    });
    return made;
  }

  async function start() {
    let deck = exported;
    // Where the presentation is read from: the page that builds on this one says, or the address names the talk.
    const source = host && host.api ? host.api
      : `/api/deck/${encodeURIComponent(decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || ""))}` + (thumb !== null ? `?thumb=${thumb}` : "")
        // A thumbnail of Claude's suggestion (./slide shot --staged): the same slide as it would be, or a slide named by its path.
        + (thumb !== null && params.get("staged") === "1" ? "&staged=1" : "") + (thumb !== null && params.get("slide") ? "&slide=" + encodeURIComponent(params.get("slide")) : "")
        // The theme editor's preview: real slides in the theme being edited.
        + (thumb !== null && params.get("theme") ? "&theme=" + encodeURIComponent(params.get("theme")) : "");
    // The presenter's windows (its previews and the audience's) read the hidden slides too, marked: the
    // presenter may show them for a run (runView below); nobody else sees them.
    const runWindow = thumb === null && !workspace && (receiver || audience);
    const read = async () => (await fetch(source + (runWindow && !host ? (source.includes("?") ? "&" : "?") + "edit=1" : ""), { cache: "no-store" })).json();
    if (!deck) {
      try {
        deck = await read();
      } catch (error) {
        return fail("The presentation could not be read (" + error.message + ").", "Open presentations through ./run.");
      }
      if (deck.error) return fail(deck.error, "./slide lists the presentations and their slides.");
    }
    // A run of the presentation (the presenter view's, 0.1): which slides are shown this time. The
    // presentation file says which are hidden; the presenter may hide more, show hidden ones, or stop
    // after a section, for this run only (viewer/present.js keeps that and tells these windows). `full`
    // is everything this window has; `deck` is what is shown, every place numbered as shown.
    // run.shown: {index in full: true|false}, run.stop: the last index in full shown (-1: none).
    const full = runWindow ? deck : null;
    // run.visit: a hidden slide gone to on demand (a backup slide pulled up from the filmstrip): in the
    // page while it is on show, still hidden (no number of its own), gone again once one moves on.
    let run = { shown: {}, stop: -1, visit: -1 };
    function runView() {
      const keep = full.slides.map((s, i) => (Object.prototype.hasOwnProperty.call(run.shown, i) ? !!run.shown[i] : !s.hidden));
      if (run.stop >= 0) keep.forEach((_, i) => { if (i > run.stop) keep[i] = false; });
      const visiting = run.visit >= 0 && run.visit < keep.length && !keep[run.visit];
      if (visiting) keep[run.visit] = true;
      if (!keep.some(Boolean) && keep.length) keep[0] = true; // never nothing at all
      const pick = (list) => (Array.isArray(list) ? list.filter((_, i) => keep[i]) : list);
      const view = { ...full, slides: pick(full.slides.map(({ hidden: _hidden, ...s }, i) => (visiting && i === run.visit ? { ...s, hidden: true } : s))), order: pick(full.order), subs: pick(full.subs) };
      if (Array.isArray(full.chapters) && Array.isArray(view.order)) view.chapters = full.chapters.filter((c) => view.order.includes(c.id));
      view.places = keep.map((k, i) => (k ? i : -1)).filter((i) => i >= 0);
      return view;
    }
    if (full) deck = runView();
    const theme = deck.theme || {};
    const root = document.documentElement;
    document.title = (audience ? "Audience View: " : "") + (deck.title || "Presentation");
    // "theme": {"name": "liu"} picks a theme: the library's own of that name, else the tool's
    // (app/backend/looks.py resolves it); without a name the generic one. Light and dark are themes of
    // their own (generic, generic-dark).
    const themeName = /^[a-z0-9-]+$/.test(theme.name || "") && theme.name !== "neutral" ? theme.name : "generic";
    root.dataset.theme = themeName;
    if (/^[a-z]+$/.test(theme.colour || "")) root.dataset.colour = theme.colour;
    root.classList.remove("light", "dark");
    root.classList.toggle("thumb", thumb !== null);
    root.classList.toggle("workspace", workspace);
    if (theme.accent) root.style.setProperty("--accent", theme.accent);
    root.classList.toggle("own-accent", !!theme.accent);  // (a theme may draw differently for a talk's own accent: generic/theme.css)

    const all = (full || deck).slides.map((s) => s.text).join("\n"); // (a hidden slide the run may show needs its plugins too)
    const wants = {
      code: /<pre[\s>]/.test(all),
      maths: all.includes("\\(") || all.includes("\\[") || all.includes("$$"),
      // A slide's events list (format/SPEC.md, Events; theme/events.js plays it): never on the editor's page, which shows every thing.
      events: !workspace && EVENTS.test(all),
    };
    if (!exported) {
      const katex = VENDOR + "katex/dist/";
      try {
        // The layouts, then the theme, after deck.css: each may build on what came before. A
        // picture drawn for the theme or layout editor names its unsaved draft (?draft=).
        const draft = thumb !== null && /^[0-9a-f]{12}$/.test(params.get("draft") || "") ? "?draft=" + params.get("draft") : "";
        await Promise.all([
          css("/theme/looks/layouts.css" + draft),
          css(`/theme/looks/theme/${themeName}.css` + draft),
          needFonts(slideFonts(all)),
          wants.code && js(VENDOR + "highlight/highlight.js").then(() => languages(codeClasses(all))),
          wants.maths && css(katex + "katex.min.css?layer=vendor"),
          wants.maths && js(katex + "katex.min.js").then(() => js(katex + "contrib/auto-render.min.js")),
          // Citations and the References slide (format/SPEC.md, References), when the talk cites anything.
          (full || deck).references && css("/theme/references.css"),
          (full || deck).references && !window.SlideReferences && js("/theme/references.js"),
          // A slide or presentation shown live in a slide (theme/embed.js), when one is, or may be made (the editor).
          (all.includes('data-embed="live"') || (host && host.app === "editor")) && !window.SlideEmbed && js("/theme/embed.js"),
          wants.events && !window.SlideEvents && js("/theme/events.js"),
          // Linked areas (theme/flow.js), when a slide has them, or may get them (the editor).
          (all.includes("data-continues=") || (host && host.app === "editor")) && !window.SlideFlow && js("/theme/flow.js"),
          // A chart drawn from its table (theme/chart.js), when the talk has one, or may get one (the editor).
          (/<figure\b[^>]*\bdata-chart=/.test(all) || (host && host.app === "editor")) && !window.SlideCharts && js("/theme/chart.js"),
        ]);
      } catch (error) {
        return fail(error.message, "reveal.js and KaTeX live in vendor/, which ./install fetches (run ./install, then reload). "
          + "A theme named in a presentation file must exist, in the library's themes/ or the tool's app/theme/themes/.");
      }
    }
    if (!window.Reveal) return fail("reveal.js is not loaded.", "Run ./install, then reload.");

    // A theme that draws a frame on every slide (header, rule, logo) says so in its CSS with
    // --deck-frame: 1. Its slides fill the window without reveal's margin and number.
    const framed = getComputedStyle(root).getPropertyValue("--deck-frame").trim() === "1";
    root.classList.toggle("framed", framed);
    // A dark theme (Generic dark, say) says so with --theme-scheme: dark; its own CSS and reveal's
    // overlays read the class.
    if (getComputedStyle(root).getPropertyValue("--theme-scheme").trim() === "dark") { root.classList.add("dark"); root.classList.remove("light"); }
    const config = { ...CONFIG, slideNumber: false, ...(framed ? { margin: 0 } : {}), ...(deck.reveal || {}) };
    // reveal.js turns a narrow window into a scrolling page of slides. On the editor page the slide
    // is narrow whenever the panel beside it is wide, and must stay the one slide being edited.
    // The same goes for the small previews of a speaker view.
    // So in Study mode, where on a phone the slide sits above its text and notes and is swiped through.
    if (workspace || receiver || reading === "student") config.scrollActivationWidth = null;
    // A video or sound set to start with its slide (data-autoplay) starts only where the slide is shown to an audience or a
    // reader: never while it is edited (its second click plays it there), nor in a speaker view's preview.
    if (workspace || receiver) config.autoPlayMedia = false;
    // Loaded out of sight before Present is pressed (viewer.js, &warm; the editor's makeReady): nothing starts by itself
    // until the editor says go, which is when it is shown.
    const waiting = !!(host && host.warm);
    const autoPlay = config.autoPlayMedia;
    if (waiting) config.autoPlayMedia = false;
    root.style.setProperty("--slide-width", config.width + "px");
    root.style.setProperty("--slide-height", config.height + "px");
    // The slide's size (the presentation's "size", format SPEC): its proportions for the pages' frames (Presenter,
    // Read, the filmstrip), and --slide-x, its width over the 1280 px a box placed in px is written for.
    root.style.setProperty("--slide-ratio", String(config.width / config.height));
    root.style.setProperty("--slide-x", String(config.width / SIDE));

    // What a talk says about itself, and where it is shown. Nothing talk-specific is ever in a
    // slide file, because a slide may be used by several talks: number, total, date, title,
    // author, event and chapter are worked out here for the talk on screen and drawn by the
    // chrome. The values come from the presentation file's "meta" (the server fills in defaults; the date
    // is today's when it is absent or "auto"). The tokens, usable in the footer's slots and,
    // as <span data-meta="date"></span>, inside a slide:
    //   {title} {short_title} {author} {date} {event}   from "meta" (and any other key it holds)
    //   {n} {total}                                    the slide's number and the number of slides
    //   {chapter} {chapter_n} {chapters}               its chapter's title and number, and how many there are
    // Which tokens the footer shows is the theme's choice, stated in its CSS as three strings,
    // --deck-footer-left, -center and -right ("logo" stands for the theme's logo); a talk
    // replaces single slots with "footer": {"right": "{n}"} in the presentation file. The header holds the
    // chapter bar and nothing else (--deck-header: "chapters"; "header": false turns it off).
    // Three layers, the nearest winning: the theme's slots, the presentation's "footer", and a slide's
    // own (rare): <section data-footer-right="{n}"> replaces one slot on that slide, data-footer="none"
    // and data-header="none" leave the footer or the chapter bar off it (finish() below). Whether they show
    // is the layout's ("header", "footer" in its file; "show" on a slide shows one its layout leaves off).
    const themed = (name) => getComputedStyle(root).getPropertyValue(name).trim().replace(/^["']|["']$/g, "");
    let footer = {};
    const footerSlots = () => ({ left: themed("--deck-footer-left"), center: themed("--deck-footer-center"), right: themed("--deck-footer-right"), ...(deck.footer || {}) });
    const meta = { title: deck.title || "", short_title: deck.title || "", author: "", event: "", date: deck.date || "", ...(deck.meta || {}) };
    if (theme.header && meta.short_title === meta.title) meta.short_title = theme.header; // the older place for the short title
    const shownDate = (() => {
      const day = new Date(meta.date + "T00:00");
      if (!meta.date || Number.isNaN(day.getTime())) return meta.date || "";
      return day.toLocaleDateString(theme.locale || "en-GB", { day: "numeric", month: "short", year: "numeric" });
    })();

    const reveal = make("div", "reveal"), slides = make("div", "slides");
    reveal.append(slides);
    document.body.append(reveal);
    const leaves = (scope) => [...scope.querySelectorAll("section")].filter((s) => !s.querySelector("section"));

    // Chapters. A chapter is an item of the talk's outline with items of its own; `order` names the chapter of every
    // slide file of the talk ("" for a slide in no chapter), also in a thumbnail that holds one
    // slide. A talk with chapters gets the chapter bar on its slides (unless the presentation file says
    // "header": false), the overview by chapter, and ↑ ↓ to move between chapters. Presenting
    // itself stays one line of slides: → always goes to the next one.
    // (These are worked out again when the editor page has changed the outline: arrange() below.)
    let order, chapters, chaptered, header, unseen;
    const groups = [];
    function arrange() {
      order = deck.order || deck.slides.map(() => "");
      footer = footerSlots(); // (again after the editor changed the presentation's footer)
      chapters = deck.chapters || [];
      chaptered = chapters.length > 0;
      header = chaptered && deck.header !== false && (themed("--deck-header") || "chapters") === "chapters";
      root.classList.toggle("chapters", chaptered);
      // reveal's own overview stacks the other way; chapterOverview() below replaces it. The speaker
      // view's preview always uses that one (one row when there are no chapters): it can be searched,
      // and moving its mark does not move the audience.
      config.overview = !chaptered && !searchable;
      // In the editor a hidden slide is there but has no number: the others count as they will when presented.
      unseen = deck.slides.length === order.length ? deck.slides.map((s) => !!s.hidden) : [];
      // Runs of slides: each chapter, and each stretch of slides between chapters.
      groups.length = 0;
      order.forEach((id, i) => {
        const last = groups[groups.length - 1];
        if (last && last.id === id) last.items.push(i);
        else groups.push({ id, title: id ? (chapters.find((c) => c.id === id) || {}).title || id : "", items: [i] });
      });
    }
    arrange();
    // The place in the talk (and in `order`) of the slide a section belongs to, and the sections at a place.
    const placeOf = (section) => (thumb !== null ? thumb - 1 : Math.max(0, Number((section.closest("[data-at]") || section).dataset.at) || 0));
    const topsAt = (i) => [...slides.children].filter((s) => s.dataset.at === String(i));
    // The slide at place `i` as it is in the page (the first, where a file holds several).
    const leafAt = (i) => { const top = topsAt(i)[0]; return top && top.querySelector("section") ? leaves(top)[0] : top; };
    // The values of the tokens for the slide at place `at` of this talk, and a template filled
    // with them. A separator left hanging by an empty value ("{date} · {n}" without a date) goes.
    const valuesAt = (at) => {
      const c = chapters.findIndex((chapter) => chapter.id === order[at]);
      const before = unseen.slice(0, at).filter(Boolean).length, gone = unseen.filter(Boolean).length;
      return { ...meta, date: shownDate, n: unseen[at] ? "–" : at + 1 - before, total: (order.length || 1) - gone, chapter: c < 0 ? "" : chapters[c].title,
        chapter_n: c < 0 ? "" : c + 1, chapters: chapters.length || "" };
    };
    const filled = (template, values) => String(template || "").replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "")
      .replace(/^[\s·|,–-]+|[\s·|,–-]+$/g, "").replace(/\s*([·|,–])(\s*[·|,–])+\s*/g, " $1 ");

    // The chapter bar of the slide at place `at`: every chapter's title, the current one
    // emphasised, and under each a dot per slide: filled for the slides before this one, marked
    // for this one, hollow for those to come. A click on a title or a dot goes there (data-go).
    // So that a long talk still fits: a chapter of more than 15 slides shows one thin line
    // filled as far as the talk has come instead of dots; with more than 8 chapters, or more
    // than 60 slides in all, only the current chapter keeps its dots; and with more than 8
    // chapters the other chapters show their number instead of their title.
    function chapterBar(at) {
      const sizes = chapters.map((chapter) => order.filter((id) => id === chapter.id).length);
      const many = chapters.length > 8;
      const crowded = many || sizes.reduce((sum, size) => sum + size, 0) > 60;
      const bar = make("nav", "chrome-chapters el el-header" + (many ? " many" : ""));
      chapters.forEach((chapter, c) => {
        const first = order.indexOf(chapter.id), size = sizes[c];
        const state = order[at] === chapter.id ? "current" : at > first ? "done" : "";
        const item = make("a", "chapter " + state);
        item.dataset.go = first;
        item.title = chapter.title;
        // A chapter may have chapters of its own: the bar names the top level, and beside the current one the part the slide is in.
        const part = state === "current" ? ((deck.subs || [])[at] || []).join(" · ") : "";
        const name = make("span", "name", many && state !== "current" ? String(c + 1) : chapter.title);
        if (part) name.append(make("small", "part", part));
        const marks = document.createElement("span");
        if (size > 15 || (crowded && state !== "current")) {
          marks.className = "line";
          const filled = document.createElement("i");
          filled.style.width = (state === "current" ? (at - first + 1) / size : state === "done" ? 1 : 0) * 100 + "%";
          marks.append(filled);
        } else {
          marks.className = "dots";
          for (let n = first; n < first + size; n += 1) {
            const dot = make("i", n < at ? "done" : n === at ? "current" : "");
            dot.dataset.go = n;
            marks.append(dot);
          }
        }
        item.append(name, marks);
        bar.append(item);
      });
      return bar;
    }

    // A contents list (<div data-contents>, format SPEC): the presentation's sections as a numbered list, a section's own
    // sections nested, each a way to its first slide (data-go); data-contents="current" marks the slide's own section
    // and dims the others. It replaces what the div holds, the list as last made by a writer.
    function contentsOf(at, current) {
      const list = make("ol", "contents-list");
      chapters.forEach((chapter) => {
        const first = order.indexOf(chapter.id);
        if (first < 0) return;
        const item = make("li", current ? (order[at] === chapter.id ? "current" : "other") : "");
        const link = make("a", "", chapter.title);
        link.dataset.go = first;
        item.append(link);
        const parts = [];
        order.forEach((id, i) => { const sub = id === chapter.id && ((deck.subs || [])[i] || [])[0]; if (sub && !parts.some((p) => p.title === sub)) parts.push({ title: sub, first: i }); });
        if (parts.length) {
          const inner = make("ol", "");
          for (const part of parts) { const a = make("a", "", part.title); a.dataset.go = part.first; const li = make("li", ""); li.append(a); inner.append(li); }
          item.append(inner);
        }
        list.append(item);
      });
      return list;
    }
    const contents = (section, at) => section.querySelectorAll("div[data-contents]").forEach((el) => {
      const next = contentsOf(at, el.dataset.contents === "current");
      if (el.innerHTML !== next.outerHTML) el.replaceChildren(next);
    });
    // A cross reference (<a href="#<slide id>" data-show="number|title">, format SPEC): that slide's number as this
    // presentation counts it, or its title, in place of the words as last written; a slide not shown keeps them.
    const crossrefs = (section) => section.querySelectorAll("a[data-show][href^='#']").forEach((el) => {
      const at = deck.slides.findIndex((s) => (s.id || "") === el.getAttribute("href").slice(1).replace(/^\//, ""));
      if (at < 0 || unseen[at]) return;
      const heading = el.dataset.show === "title" && leafAt(at) && leafAt(at).querySelector("h1, h2, h3, h4");
      // (Its name first, data-name on its section: format SPEC §3, A slide's name; then its heading.)
      const named = el.dataset.show === "title" && leafAt(at) ? (leafAt(at).dataset.name || "").replace(/\s+/g, " ").trim() : "";
      const shown = el.dataset.show === "title" ? deck.slides[at].title || named || (heading ? heading.textContent.trim() : "") : String(valuesAt(at).n);
      if (shown && el.textContent !== shown) el.textContent = shown;
    });

    // Finishes freshly made slides: players, maths, and the chrome. Every slide gets its content
    // wrapped in .slide-body, which the theme lays out, and beside it .deck-chrome: the footer
    // with its three slots (.footer-left, -center, -right), a rule (.chrome-rule) for themes
    // that draw one, and the chapter bar when the talk has chapters. The theme's CSS places and
    // styles these. Elements in the slide that carry data-meta get that value of this talk.
    // An area with a box of its own: left and top in its style (slide px).
    const boxed = (area) => /(^|;)\s*(left|top)\s*:/.test(area.getAttribute("style") || "");
    // A slide of another width than 16:9's (the presentation's size: format SPEC). An area's box in px is the 1280 px
    // slide's: its left and width scaled to this one, narrower or wider. A thing placed by hand keeps its place, unless
    // it would run past a narrower slide's right edge: then it is drawn smaller to fit (zoom: its place, size and text
    // times width / 1280), except while it is edited, where the editor says so (editor.js) and it stays as written.
    // (`wide`: the width the slide is laid out at: the page's, or its own where it is shown whole, fitOf() below)
    const PLACED = /(^|;)\s*position\s*:\s*absolute/;
    function narrower(el, placed, wide) {
      const k = wide / SIDE;
      if (k === 1 || (placed && k > 1)) return;
      const px = (side) => { const m = (el.getAttribute("style") || "").match(new RegExp(`(?:^|;)\\s*${side}\\s*:\\s*(-?[\\d.]+)px`)); return m ? +m[1] : null; };
      const left = px("left"), width = px("width");
      if (!placed) {
        if (left !== null) el.style.left = left * k + "px";
        if (width !== null) el.style.width = width * k + "px";
      } else if (left !== null && width !== null && left + width > wide + 0.5) {
        el.dataset.deckPast = "";
        if (!workspace) el.style.zoom = String(k);
      }
    }
    // An area's proportional box (the layout editor's, editor/layout-panel.js): data-box="x y w h", fractions of
    // the room inside the theme's margins (--pad-*), so it fits every theme; an edge inside that room keeps half
    // the theme's gap (--gap) from its neighbour. Made its style here, as a box in px would be.
    function proportional(area) {
      const f = (area.getAttribute("data-box") || "").trim().split(/\s+/).map(Number);
      if (f.length !== 4 || f.some((v) => !Number.isFinite(v))) return;
      const [x, y, w, h] = f, e = 0.001, half = " var(--gap, 48px) / 2";
      const room = { x: "(var(--slide-width, 1280px) - var(--pad-left) - var(--pad-right))", y: "(var(--slide-height, 720px) - var(--pad-top) - var(--pad-bottom))" };
      const side = (pad, size, at, len) => {
        const near = at > e && at < 1 - e, far = at + len > e && at + len < 1 - e;
        return [`calc(var(--pad-${pad}) + ${size} * ${at}${near ? " +" + half : ""})`, `calc(${size} * ${len}${near ? " -" + half : ""}${far ? " -" + half : ""})`];
      };
      const [left, width] = side("left", room.x, x, w), [top, height] = side("top", room.y, y, h);
      Object.assign(area.style, { left, top, width, height });
    }
    // A slide's own size (format SPEC §3, A slide's size). A slide says the size it was made for (data-size on its
    // <section>, a presentation's "size" said the same way; the server says it for a slide from before the attribute,
    // slide.size). On a page of the same shape it is laid out at the page's size, as ever. On a page of another shape
    // it is shown whole: laid out at its own size, scaled to fit and centred (the section is the slide's own box, so
    // everything measured from the section's corner, here and in the editor, is the slide's own px), with the page's
    // footer and section bar at the page's size around it. "fit": "adapt" at its place in the outline (slide.fit)
    // lays it out at the page's size instead. Every page that draws a slide draws it through here.
    const SIZE_WIDTHS = { "16:9": 1280, "4:3": 960, "16:10": 1152, a4: 1018 };
    const sizeWidth = (name) => {
      if (Object.hasOwn(SIZE_WIDTHS, name || "")) return SIZE_WIDTHS[name];
      const m = /^([1-9][0-9]{1,3})x([1-9][0-9]{1,3})$/.exec(name || "");
      return m ? Math.round(720 * m[1] / m[2]) : 0;
    };
    function fitOf(section) {
      const top = section.closest("[data-at]") || section, slide = deck.slides[Number(top.dataset.at) || 0] || {};
      const holder = section.closest("[data-size]"), said = holder && sizeWidth(holder.getAttribute("data-size")) ? holder.getAttribute("data-size") : "";
      const name = said || slide.size || "", w = sizeWidth(name), h = 720;
      const P = { w: config.width, h: config.height };
      const same = !w || Math.abs(w / h - P.w / P.h) <= 0.01 * Math.max(w / h, P.w / P.h);
      // (the PowerPoint and Beamer writers measure a page laid out at the presentation's size, viewer/measure.js: they
      // know one size a file, and text sizes that are the page's)
      if (same || slide.fit === "adapt" || (host && host.app === "measure")) return { name, whole: false, differs: !same, w: P.w, h: P.h, k: 1, x: 0, y: 0 };
      const k = Math.min(P.w / w, P.h / h);
      return { name, whole: true, differs: true, w, h, k, x: (P.w - w * k) / 2, y: (P.h - h * k) / 2 };
    }
    const fits = new WeakMap(); // a slide's section -> how it is fitted (fitOf)
    function fit(section) {
      const f = fitOf(section);
      fits.set(section, f);
      if (!f.whole) {
        if (section.hasAttribute("data-deck-fit")) { section.removeAttribute("data-deck-fit"); for (const name of FIT_VARS) section.style.removeProperty(name); }
        return f;
      }
      dress(section, f);
      return f;
    }
    function dress(section, f) {
      section.setAttribute("data-deck-fit", "whole");
      const vars = { "--slide-width": f.w + "px", "--slide-height": f.h + "px", "--slide-x": String(f.w / SIDE), "--fit-k": String(f.k), "--fit-x": f.x + "px", "--fit-y": f.y + "px", "--fit-w": f.w * f.k + "px", "--fit-h": f.h * f.k + "px",
        "--page-width": config.width + "px", "--page-height": config.height + "px" };
      for (const name of FIT_VARS) section.style.setProperty(name, vars[name]);
    }
    const FIT_VARS = ["--slide-width", "--slide-height", "--slide-x", "--fit-k", "--fit-x", "--fit-y", "--fit-w", "--fit-h", "--page-width", "--page-height"];
    // A fitted slide's background picture or video covers the slide's own box, not the page: the bands beside it
    // show the slide's background colour (its own or the theme's), else the page's. reveal.js makes the backgrounds
    // anew whenever the slides are read again, so this is done whenever they change.
    function fitBackgrounds() {
      document.querySelectorAll(".reveal .slides section[data-deck-fit]").forEach((section) => {
        const f = fits.get(section), bg = section.slideBackgroundElement, content = bg && bg.querySelector(".slide-background-content");
        if (!f || !content) return;
        const pc = (v, of) => (v / of * 100) + "%";
        Object.assign(content.style, { left: pc(f.x, config.width), top: pc(f.y, config.height), width: pc(f.w * f.k, config.width), height: pc(f.h * f.k, config.height) });
      });
    }
    function finish(sections, still) {
      for (const section of sections) {
        // Shapes written by hand with only their settings: their geometry, whenever a slide is drawn (also
        // drawn again in the editor, and after a run changed), not only when the page starts.
        if (window.SlideShapes) { window.SlideShapes.normalize(section); window.SlideShapes.crops(section); }
        expandVideos(section, still || receiver); // no players in the speaker view's previews
        if (still || receiver) freeze(section); // nor a video file: a preview never plays, and never makes a sound
        else soundBars(section); // (a sound that plays: the same bar, with its player inside)
        // An embedded page a slide brings along loads like a player: once the slide has settled.
        section.querySelectorAll("iframe[data-src]").forEach((frame) => {
          frame.dataset.deckSrc = frame.dataset.src;
          frame.removeAttribute("data-src");
        });
        // Maths also once KaTeX came later (the editor loads it for a first equation): no reload needed.
        if (window.renderMathInElement && (wants.maths || /\\\(|\\\[|\$\$/.test(section.textContent))) window.renderMathInElement(section, MATHS);
      }
      for (const section of sections.flatMap((s) => (s.querySelector("section") ? leaves(s) : [s]))) {
        const values = valuesAt(placeOf(section));
        section.querySelectorAll("[data-meta]").forEach((el) => { el.textContent = values[el.dataset.meta] ?? ""; });
        contents(section, placeOf(section));
        crossrefs(section);
        // Layout areas (docs/TEXT-AND-LAYOUT.md §7): an area without a box of its own is the layout's, drawn by the
        // layout's and the theme's rules, so its things stand in the slide body as they always did (each says
        // its area in data-in-area, for the rules that place by area: two columns); an area with a box
        // (a positioned layout's, or one dragged on this slide) is a stack in that box.
        // A boxed area holding one thing draws that thing in the box itself (as a positioned layout's slot always
        // did), so the theme's rules for the slide body's children (a heading's underline) still reach it.
        const links = [];
        const wide = fit(section).w; // (the width it is laid out at: its own where it is shown whole)
        const all = [...section.querySelectorAll(":scope > [data-area]")];
        // (linked areas, flow(): a boxed area in a link keeps its box as a wrapper, even holding one thing or none, for what runs on)
        const linked = new Set(all.flatMap((a) => (a.dataset.continues ? [a.dataset.area, a.dataset.continues] : [])));
        for (const area of all) {
          if (area.hasAttribute("data-box")) proportional(area);
          const box = boxed(area);
          if (box && !area.hasAttribute("data-box")) narrower(area, false, wide); // (a box in px is the 1280 px slide's: format SPEC)
          if (area.dataset.continues) links.push(`${area.dataset.area}>${area.dataset.continues}`); // (linked areas: flow())
          if (box && (area.children.length > 1 || linked.has(area.dataset.area))) { area.classList.add("deck-area"); continue; }
          for (const kid of area.children) {
            kid.dataset.inArea = area.dataset.area;
            if (box) {
              kid.classList.add("deck-slot");
              for (const side of ["left", "top", "width", "height"]) if (area.style[side]) kid.style.setProperty(`--slot-${side}`, area.style[side]);
            }
          }
          area.replaceWith(...area.childNodes);
        }
        if (links.length) section.dataset.flow = links.join(" ");
        for (const el of section.children) if (PLACED.test(el.getAttribute("style") || "")) narrower(el, true, wide);
        const body = make("div", "slide-body");
        body.append(...section.childNodes);
        section.append(body);
        body.querySelectorAll("pre code").forEach(trimCode);
        if (window.SlideReferences && (full || deck).references) window.SlideReferences.draw(section, body, (full || deck).references); // theme/references.js
        if (window.SlideEmbed && thumb === null && !receiver && !printing) window.SlideEmbed.draw(body, (full || deck).name || ""); // live slide links (theme/embed.js)
        if (window.SlideCharts) window.SlideCharts.drawAll(body); // charts drawn from their tables (theme/chart.js)
        if (window.SlideEvents && !workspace) window.SlideEvents.prepare(section, eventsMode, receiver ? "presenter" : "audience"); // its events list's steps, and its first state (theme/events.js)
        // The manuscript (<aside class="lecture-notes">: the slide's text written out, for the
        // handout and the student file) is never shown on the slide. The speaker view gets it
        // under the notes, folded: a second notes element that exists only in the page.
        const manuscript = body.querySelector(":scope > aside.lecture-notes");
        if (manuscript && !reading && !still && manuscript.textContent.trim()) {
          const folded = make("aside", "notes");
          folded.innerHTML = '<details style="margin-top:1em"><summary style="cursor:pointer;opacity:.7">Slide notes, as readers get them</summary></details>';
          folded.firstChild.append(...manuscript.cloneNode(true).childNodes);
          body.append(folded);
        }
        // A slide is a title slide only by its layout (class="title"), never by the text it holds: a text
        // style changes only how that text looks (Benjamin, 2026-12-10; docs/DECISIONS.md).
        themeFill(section);
        section.append(chromeOf(section, values));
      }
    }
    // The theme's fill copied onto a slide without a background of its own (themeFilled), so that a change of theme
    // in place can work it out again: another fill, or none.
    const themeFilled = new WeakSet();
    // (Under a picture too: it shows beside one that does not fill the slide, and through one with a veil.)
    const OWN_BACKGROUND = ["data-background", "data-background-color", "data-background-video", "data-background-iframe"];
    function themeFill(section) {
      const fill = getComputedStyle(section).getPropertyValue("--slide-background").trim();
      if (themeFilled.has(section)) {
        if (fill) section.setAttribute("data-background-color", fill); else { section.removeAttribute("data-background-color"); themeFilled.delete(section); }
      } else if (fill && !OWN_BACKGROUND.some((name) => section.hasAttribute(name))) { section.setAttribute("data-background-color", fill); themeFilled.add(section); }
    }
    // A slide's footer and chapter bar, from the theme's slots, the presentation's and the slide's own.
    function chromeOf(section, values) {
        const chrome = make("div", "deck-chrome");
        chrome.setAttribute("aria-hidden", "true");
        // The footer and the header are things the reader draws (format 2.0: el el-footer, el el-header), so a theme
        // styles them as any thing; chrome-footer and chrome-chapters stay, the names every theme styles them by.
        const rule = make("span", "chrome-rule"), foot = make("div", "chrome-footer el el-footer");
        // The slide's own layer: its section (or the file's outer one) may hide the footer or the
        // header, or replace one slot; the nearest attribute wins.
        const mine = (name) => { const holder = section.closest(`[data-${name}]`); return holder ? holder.getAttribute(`data-${name}`) : null; };
        section.classList.toggle("no-footer", mine("footer") === "none");
        const noHeader = mine("header") === "none";
        section.classList.toggle("no-header", noHeader);
        // ("show": shown on this slide though its layout leaves it off; the layout's rule says :not(.show-…), looks.py frame_css)
        section.classList.toggle("show-footer", mine("footer") === "show");
        section.classList.toggle("show-header", mine("header") === "show");
        for (const slot of ["left", "center", "right"]) {
          const el = make("span", "footer-" + slot);
          const own = mine("footer-" + slot);
          const template = own !== null ? own : footer[slot];
          if (own !== null) el.dataset.own = ""; // (the editor marks a slot this slide sets itself)
          if (template === "logo") el.append(make("span", "chrome-logo"));
          else el.textContent = filled(template, values);
          foot.append(el);
        }
        chrome.append(rule, foot);
        section.classList.toggle("has-header", !!(header && !noHeader));
        if (header && !noHeader) chrome.append(chapterBar(placeOf(section)));
        return chrome;
    }

    // Where a slide's own files are: its folder in the library ("" in an exported file, which holds them itself).
    deckFiles = exported && deck.files ? deck.files : null;
    const assetsOf = (slide) => (!exported && slide.assets ? `/slides/${slide.assets.split("/").map(encodeURIComponent).join("/")}/` : "");
    // ?preview shows a change that is not saved yet: the editor of another talk leaves the new
    // text of a shared slide in this browser's storage and opens this talk to show it here.
    let preview = null;
    if (!exported && params.has("preview")) {
      try { preview = JSON.parse(localStorage.getItem("slide-deck-preview") || "null"); } catch (error) { preview = null; }
    }
    const NONE = "<section><h2>No slides yet</h2><p>This presentation's outline names no slide. Add one in the editor, or with <code>./slide new</code>.</p></section>";
    // What a slide's sections were made from: the same key, the same sections (fill's `keep`).
    const keyOf = (slide, text) => [text, assetsOf(slide), slide.transition || "", slide.size || "", slide.fit || ""].join("\u0000");
    const drawnFrom = new WeakMap(); // the first top section of a slide -> { key, tops }
    const keepAs = (tops, slide, text) => drawnFrom.set(tops[0], { key: keyOf(slide, text), tops });
    // `keep` (the editor's outline changed: a new slide, a move): the sections of slides whose text did not
    // change are kept as they are and only told their new place (number, footer, chapter bar), so a new slide
    // in a long presentation costs one slide drawn, not all of them. The slide on show is made again (the
    // editor works in it), and so is everything when citations are drawn (their numbers follow the order).
    function fill(keep) {
      deckCode = (full || deck).scripts === true;
      const pool = new Map();
      if (keep && !(full || deck).references) {
        const shown = window.Reveal && window.Reveal.getCurrentSlide && window.Reveal.getCurrentSlide();
        const on = shown && shown.closest(".slides > section");
        for (const top of slides.children) {
          const was = drawnFrom.get(top);
          if (!was || was.tops.includes(on)) continue;
          if (!pool.has(was.key)) pool.set(was.key, []);
          pool.get(was.key).push(was.tops);
        }
      }
      if (!pool.size) slides.textContent = "";
      const fresh = [], kept = [], want = [];
      deck.slides.forEach((slide, at) => {
        if (preview && preview.source === slide.file) { slide.text = preview.text; slide.previewed = true; }
        const key = keyOf(slide, slide.text), again = (pool.get(key) || []).shift();
        if (again) {
          again.forEach((top) => { if (top.dataset.at !== String(at)) top.dataset.at = at; });
          want.push(...again);
          kept.push(...again);
          return;
        }
        const tops = sectionsOf(slide.file, slide.text, assetsOf(slide), slide.transition, at);
        if (tops.length) keepAs(tops, slide, slide.text);
        want.push(...tops);
        fresh.push(...tops);
      });
      // Into the page with as few moves as can be: a kept section that is already in its place stays there (one
      // taken out and put back would be styled and laid out again, the whole slide).
      const wanted = new Set(want);
      [...slides.children].forEach((child) => { if (!wanted.has(child)) child.remove(); });
      let next = slides.firstElementChild;
      for (const node of want) {
        if (node === next) { next = next.nextElementSibling; continue; }
        slides.insertBefore(node, next);
      }
      if (!deck.slides.length) slides.innerHTML = NONE;
      finish(deck.slides.length ? fresh : [...slides.children], thumb !== null);
      placed(kept);
      runCode(fresh);
    }
    // Sections kept by fill(keep) at another place: what depends on the place is worked out again (the
    // data-meta values, the footer and the chapter bar); a footer that comes out the same is left alone.
    function placed(tops) {
      for (const section of tops.flatMap((s) => (s.querySelector("section") ? leaves(s) : [s]))) {
        const values = valuesAt(placeOf(section));
        section.querySelectorAll("[data-meta]").forEach((el) => { const v = String(values[el.dataset.meta] ?? ""); if (el.textContent !== v) el.textContent = v; });
        contents(section, placeOf(section));
        crossrefs(section);
        const chrome = section.querySelector(":scope > .deck-chrome"), next = chromeOf(section, values);
        if (!chrome) section.append(next);
        else if (chrome.outerHTML !== next.outerHTML) chrome.replaceWith(next);
      }
    }
    fill();
    if (preview) {
      document.body.append(make("div", "deck-preview-note", deck.slides.some((s) => s.previewed)
        ? "Preview: a change that is not saved yet. Close this tab when you have seen it."
        : "Preview: the changed slide is not part of this presentation."));
    }

    // The speaker view's preview of the current slide tells the audience's window at once where
    // it is (told() below). That window answers every change with its state a moment later;
    // while keys are still arriving here that answer is already out of date and would pull this
    // preview back, so it is let pass. This listener must be added before reveal.js adds its own,
    // hence here. (reveal.js's own notes window, the old minimal speaker view, is gone: the
    // viewer's cockpit replaces it, in the tool and in an exported file.)
    let keyed = 0;
    if (leading) {
      window.addEventListener("message", (event) => {
        const data = window.SlideSanitize.fromOurs(event, [window.parent]) && parsed(event);
        if (!data) return;
        if (data.method === "triggerKey") keyed = performance.now();
        else if (data.method === "setState" && performance.now() - keyed < 600) event.stopImmediatePropagation();
      });
    }

    const plugins = [];
    if (wants.code) plugins.push(window.RevealHighlight);
    // A code block without a language has it guessed, among the languages a talk is likely to
    // show: guessing among all of highlight.js's takes a short Python function for PowerShell.
    // A talk may name its own list ("reveal": {"detect": [...]}); a block's language-* class wins.
    const detect = Array.isArray(config.detect) ? config.detect : DETECT;
    // Shapes written by hand with only their settings get their geometry (the editor's are drawn already; drawn again, they come out the same).
    window.SlideShapes.normalize(document.querySelector(".reveal .slides") || document);
    // A link to one slide by its id (#formal-note, also #/formal-note): reveal.js is given the place the
    // slide has in this presentation now, so a link holds when slides are moved about. (Ids are not on the
    // sections themselves: a slide shown twice would have one id twice; they are data-slide-id.)
    // Also when the address changes on an open page (a link to another slide, an address typed): reveal.js
    // knows no slide ids, so it stayed on its slide and wrote that slide's number over the address a moment later.
    // (Listened to before reveal.js listens, so that it reads the place.)
    const byId = () => {
      const linked = /^#\/?([a-z0-9][a-z0-9-]*)$/i.exec(location.hash);
      if (!linked || /^\d+$/.test(linked[1])) return;
      const at = deck.slides.findIndex((s) => (s.id || "") === linked[1]);
      if (at >= 0) history.replaceState(history.state, "", location.pathname + location.search + "#/" + at);
    };
    if (thumb === null && !workspace) {
      byId();
      // (An address typed on an open page is a jump: the place it left goes into the jump history, once reveal.js has moved.)
      window.addEventListener("hashchange", () => {
        byId();
        const ready = window.Reveal.isReady && window.Reveal.isReady(), from = ready ? here() : -1;
        if (ready) setTimeout(() => jumped(from), 0);
      });
    }
    // Connectors follow what they are attached to, as the slide on screen is drawn (theme/deck.js: connect).
    const reconnect = () => { const shown = window.Reveal.getCurrentSlide && window.Reveal.getCurrentSlide(); if (shown) window.SlideShapes.connect(shown); };
    window.Reveal.on("ready", reconnect);
    window.Reveal.on("ready", () => {
      fitBackgrounds();
      const backgrounds = document.querySelector(".reveal > .backgrounds");
      if (backgrounds) new MutationObserver(fitBackgrounds).observe(backgrounds, { childList: true });
    });
    // (printed, every slide is on the page at once: each one's text shrunk to fit, not only the first's)
    if (printing) window.Reveal.on("ready", () => document.querySelectorAll(".reveal .slides section").forEach((s) => { if (!s.querySelector("section")) window.SlideShapes.fit(s); }));
    window.Reveal.on("slidechanged", reconnect);
    await window.Reveal.initialize({
      ...config,
      ...(thumb !== null ? THUMB_CONFIG : {}),
      // The presenter view's preview of the current slide changes at once: the speaker sees where the
      // talk is without waiting, and the Pen draws on the slide that is there, not one still sliding in
      // (a stroke begun during a transition landed on the background and was lost). The audience keeps them.
      ...(cockpit ? { transition: "none", backgroundTransition: "none" } : {}),
      // Read: one card is one slide, every step of it shown (steps matter only when presenting), and
      // swipes belong to Read's strip of cards, not to reveal.js (viewer/study.js).
      // No transition either: a card that slides in is the slide, and it must not move again once there.
      // And the slide fills its place (no margin, no progress bar: the bar above says where one is), as its copies do.
      // The address is the slide's id, written below (reveal.js's own number, written up to a second late, came after it).
      // In the editor a finger on the slide chooses, moves and resizes things: it never changes slide.
      ...(host && host.app === "editor" ? { touch: false } : {}),
      ...(reading === "student" ? { fragments: false, touch: false, transition: "none", backgroundTransition: "none", margin: 0, progress: false, hash: false } : {}),
      // reveal.js's postMessage API (any window may call Reveal's methods) only where the cockpit steers its previews
      // with it (viewer/present.js: setState, slide, triggerKey); the guard at the top lets only the tool's windows in.
      postMessage: receiver,
      highlight: { ...(config.highlight || {}), beforeHighlight: (hljs) => hljs.configure({ languages: detect.filter((l) => hljs.getLanguage(l)) }) },
      plugins,
    });
    codeReady(); // (the slides' own scripts run from here on: runCode)
    // Slides with an events list follow reveal.js's steps from here on (theme/events.js).
    if (window.SlideEvents && !workspace) window.SlideEvents.start(window.Reveal, { steering: leading });
    // Read keeps the address on the slide's id as one moves (#formal-note): copying the address shares
    // this slide, and the link holds when slides are moved about.
    if (reading === "student") {
      const idHere = () => {
        const s = deck.slides[placeOf(window.Reveal.getCurrentSlide() || slides.firstElementChild)];
        if (s && s.id && location.hash !== "#" + s.id) history.replaceState(history.state, "", location.pathname + location.search + "#" + s.id);
      };
      for (const name of ["slidechanged", "fragmentshown", "fragmenthidden"]) window.Reveal.on(name, () => setTimeout(idHere, 0));
      setTimeout(idHere, 0);
    }
    // A picture of a slide as it ends (./slide shot --final): every step of it shown.
    // (Without their fade: a picture taken at once never catches a step half shown. Done by a rule,
    // not the step's own style: writing to that made the browser write the attribute back as
    // "position: absolute", and a picture placed full-slide lost its place's rules and was squashed.)
    if (thumb !== null && params.get("final") === "1") {
      document.head.append(Object.assign(document.createElement("style"), { textContent: ".reveal .slides .fragment { transition: none; }" }));
      document.querySelectorAll(".reveal .slides .fragment").forEach((step) => step.classList.add("visible"));
    }
    // A picture of a slide with its comments' marks (./slide shot --comments; theme/comment-marks.js).
    if (thumb !== null && params.get("comments") === "1") {
      const script = Object.assign(document.createElement("script"), { src: "/theme/comment-marks.js" });
      script.onload = () => window.SlideCommentMarks.forShot();
      script.onerror = () => document.documentElement.classList.add("comment-marks-drawn");
      document.head.append(script);
    }

    const Reveal = window.Reveal;
    const editing = () => root.classList.contains("editing");
    // "[pause]", "[pause 5s]", "[pause 1.5s]" and "[pause 2m]" (a bare number is seconds) in speaker notes are marks for the speaker view's Teleprompter:
    // never shown as text.
    // "[next]" (hold until the slide changes), "[step]" (where a fragment step moves the notes) and "[step auto]" (the
    // Teleprompter does that step as it scrolls past) likewise.
    for (const aside of document.querySelectorAll(".reveal aside.notes")) {
      if (/\[(?:pause|next|step)/i.test(aside.innerHTML)) aside.innerHTML = aside.innerHTML.replace(/\[pause(?:\s+(\d+(?:\.\d+)?)\s*(s|m)?)?\]/gi, (m, n, unit) => `<span class="tp-pause" data-seconds="${n === undefined ? 2 : /m/i.test(unit || "") ? Number(n) * 60 : Number(n)}"></span>`)
        .replace(/\[next\]/gi, '<span class="tp-next"></span>').replace(/\[step\s+auto\]/gi, '<span class="tp-step tp-auto"></span>').replace(/\[step\]/gi, '<span class="tp-step"></span>');
    }
    // B (or ".") makes the screen black, W (or ",") white, as in PowerPoint: the same key again brings
    // the slide back, the other one switches the colour. It is reveal.js's pause, drawn white by
    // .deck-white (deck.css). The keys are taken here, before reveal.js sees them: a paused reveal.js
    // hears only B and ".", so W made the screen white and could never bring the slide back. In the
    // presenter view's preview they are the audience's screen, never the preview's own (present.js).
    const SCREEN_KEYS = { b: "black", ".": "black", w: "white", ",": "white" };
    let screenSwitched = () => {}; // (the audience's window says so: a colour switched while paused fires no reveal.js event)
    const screen = (colour) => {
      const white = colour === "white";
      if (Reveal.isPaused() && root.classList.contains("deck-white") === white) { Reveal.togglePause(false); return; }
      root.classList.toggle("deck-white", white);
      if (Reveal.isPaused()) screenSwitched(); else Reveal.togglePause(true);
    };
    if (thumb === null && !printing) {
      window.addEventListener("keydown", (event) => {
        const colour = SCREEN_KEYS[(event.key || "").toLowerCase()];
        if (!colour || event.ctrlKey || event.metaKey || event.altKey || editing() || Reveal.getConfig().keyboard === false) return;
        if (event.target.closest && event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
        if (overview.isOpen()) return; // (typing there searches)
        event.preventDefault();
        event.stopImmediatePropagation();
        if (cockpit) tell(upstream(), { namespace: "deck-present", kind: "key", key: colour === "white" ? "w" : "b" });
        else screen(colour);
      }, true);
      Reveal.registerKeyboardShortcut("B  .", "Black screen, and back");
      Reveal.registerKeyboardShortcut("W  ,", "White screen, and back");
    }
    Reveal.on("resumed", () => root.classList.remove("deck-white"));

    // The presenter channel, in the window the audience sees (the same channel as core.js's
    // channel(); this file is also the whole of an exported talk and loads nothing else). The
    // window says where it is and what is marked on it, and does what a speaker view says.
    let pipe = null, obeying = false, videos = null, dismissed = false;
    let trailNow = () => ({ back: null, forward: null }); // (the jump history's two ends, once it is there: below)
    // Q here asks in the presenter view, never on the audience's screen (viewer/present.js, askEnd); until that is
    // answered, Enter and Esc here answer it too. With no presenter view to ask, Q closes this window.
    const quitting = { alone: null, asked: false };
    function quit(key) {
      if (!pipe) { window.close(); return; }
      pipe.postMessage({ kind: "quit", key });
      quitting.asked = key === "q";
      clearTimeout(quitting.alone);
      if (key === "q") quitting.alone = setTimeout(() => window.close(), 1000);
    }
    if (audience) document.addEventListener("keydown", (event) => {
      if (!quitting.asked || (event.key !== "Enter" && event.key !== "Escape")) return;
      event.preventDefault();
      event.stopPropagation();
      quit(event.key);
    }, true);
    const fileNow = () => { const now = Reveal.getCurrentSlide(), top = now && (now.closest("[data-file]") || now); return (top && top.dataset.file) || ""; };
    if (audience && window.BroadcastChannel) {
      // (Named by the address, the id or the name, as the presenter view that opened it at the same address names it: viewer.js, talk.)
      pipe = new BroadcastChannel("slide-deck-present:" + (exported ? deck.name : decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || "")));
      const say = (kind, more) => { try { pipe.postMessage({ kind, ...(more || {}) }); } catch (error) { /* closed */ } };
      // The overview is each window's own business, and so is a black screen, which goes as "blank".
      // A thing's events done on the slide (a click on it, the pointer over it) go with the steps (theme/events.js).
      const state = () => { const { overview: _overview, paused: _paused, ...rest } = Reveal.getState(); return withThings(rest); };
      pipe.onmessage = (event) => {
        const data = event.data || {};
        if (data.kind === "go") { obeying = true; Reveal.setState(data.state); if (window.SlideEvents) window.SlideEvents.follow(data.state); obeying = false; }
        else if (data.kind === "who") say("here", { state: state(), file: fileNow(), blank: Reveal.isPaused() });
        // The presenter's Pre-flight asks where this window is: full screen, and on which screen.
        else if (data.kind === "where") say("placed", { full: !!document.fullscreenElement || (innerWidth >= screen.width - 2 && innerHeight >= screen.height - 2),
          left: window.screenX, top: window.screenY, screenLeft: screen.availLeft || 0, width: screen.width, height: screen.height, extended: "isExtended" in screen ? !!screen.isExtended : null });
        else if (data.kind === "end") window.close();
        // The Audience button in the presenter view: only this window goes, and says so as it does ("closed", asked).
        else if (data.kind === "close") { dismissed = true; window.close(); }
        else if (data.kind === "asked") { clearTimeout(quitting.alone); if (!data.on) quitting.asked = false; }
        else if (data.kind === "blank") { root.classList.toggle("deck-white", !!data.on && !!data.white); if (Reveal.isPaused() !== !!data.on) Reveal.togglePause(!!data.on); else say("blanked", { on: !!data.on, white: !!data.on && !!data.white }); }
        else if (data.kind === "video") videos.act(data.i, data.op, data.by);
        else if (data.kind === "run") applyRun(data.run); // the presenter view's run: what is shown this time
        else if (data.kind === "marks" && canMark && (data.data.op !== "hello" || marker)) mark("message", data.data);
        if (data.kind === "who") videos.again();
      };
      for (const name of ["slidechanged", "fragmentshown", "fragmenthidden"]) Reveal.on(name, () => { if (!obeying) say("state", { state: state() }); });
      document.addEventListener("deck-things", () => { if (!obeying) say("state", { state: state() }); });
      // B (or a clicker's blank key) in this window still works, and the speaker view hears of it.
      Reveal.on("paused", () => say("blanked", { on: true, white: root.classList.contains("deck-white") }));
      Reveal.on("resumed", () => say("blanked", { on: false }));
      screenSwitched = () => say("blanked", { on: true, white: root.classList.contains("deck-white") });
      say("here", { state: state(), file: fileNow() });
      window.addEventListener("pagehide", () => say("closed", { asked: dismissed }));
      // The audience sees the slides and nothing else: no bar, no strip, and no pointer once it rests.
      let resting = null;
      const stir = () => { root.classList.remove("deck-idle"); clearTimeout(resting); resting = setTimeout(() => root.classList.add("deck-idle"), 2000); };
      document.addEventListener("pointermove", stir);
      document.addEventListener("pointerdown", stir);
      root.classList.add("deck-audience");
      stir();

      // The videos of the slide on show, played from the speaker view. Only this window has
      // players; the speaker view's previews are stills. A YouTube player is steered with
      // YouTube's own messages (the embed has enablejsapi=1): this window says it is listening,
      // the player answers with onReady and then its state and time; a command given before
      // that waits, and the speaker view shows it waiting. A video file is an HTMLMediaElement.
      // What each video does, however it was started (a click on it here too), goes back as
      // "videos": its kind, whether it is ready, playing, its time and length, and its sound.
      const YOUTUBE = "https://www.youtube.com";
      videos = (() => {
        let said = "";
        const here = () => { const now = Reveal.getCurrentSlide(); return now ? [...now.querySelectorAll("video, .video-box iframe[data-deck-src]")] : []; };
        const record = (el) => {
          if (el.deckVideo) return el.deckVideo;
          const youtube = el.tagName === "IFRAME";
          const address = youtube ? el.dataset.deckSrc : el.getAttribute("src") || el.dataset.src || "";
          const start = youtube ? Number(new URL(address).searchParams.get("start") || 0) : Number((address.match(/#t=(\d+(?:\.\d+)?)/) || [])[1] || 0);
          const made = { youtube, start, ready: false, playing: false, time: start, duration: 0, muted: false, waiting: [], sent: [], blocked: false,
            name: youtube ? "YouTube" : decodeURIComponent(address.split(/[?#]/)[0].split("/").pop() || "video") };
          if (!youtube) for (const name of ["play", "pause", "ended", "timeupdate", "volumechange", "loadedmetadata", "seeked"]) el.addEventListener(name, tellSoon);
          el.deckVideo = made;
          return made;
        };
        const post = (el, message) => { try { el.contentWindow.postMessage(JSON.stringify(message), YOUTUBE); } catch (error) { /* not loaded */ } };
        function command(el, func, args) {
          const r = record(el);
          if (!r.ready) { r.waiting.push([func, args || []]); return; }
          r.sent.push(func);
          post(el, { event: "command", func, args: args || [] });
        }
        function readyNow(el) {
          const r = record(el);
          if (r.ready) return;
          r.ready = true;
          for (const [func, args] of r.waiting.splice(0)) { r.sent.push(func); post(el, { event: "command", func, args }); }
        }
        // YouTube's player speaks first only when spoken to.
        window.addEventListener("message", (event) => {
          if (event.origin !== YOUTUBE) return;
          const el = here().find((v) => v.tagName === "IFRAME" && v.contentWindow === event.source);
          const data = parsed(event);
          if (!el || !data) return;
          const r = record(el), info = data.info;
          if (data.event === "onReady" || data.event === "initialDelivery") readyNow(el);
          if (data.event === "onStateChange" && typeof info === "number") { readyNow(el); r.playing = info === 1 || info === 3; }
          if (data.event === "infoDelivery" && info) {
            readyNow(el);
            if (typeof info.playerState === "number") r.playing = info.playerState === 1 || info.playerState === 3;
            if (typeof info.currentTime === "number") r.time = info.currentTime;
            if (typeof info.duration === "number" && info.duration > 0) r.duration = info.duration;
            if (typeof info.muted === "boolean") r.muted = info.muted;
          }
          tellSoon();
        });
        function state() {
          return here().map((el) => {
            const r = record(el);
            if (r.youtube) return { kind: "youtube", name: r.name, ready: r.ready, waiting: r.waiting.length > 0, playing: r.playing, time: Math.round(r.time * 10) / 10, duration: Math.round(r.duration), muted: r.muted, start: r.start };
            const ready = el.readyState >= 1;
            return { kind: "file", name: r.name, ready, waiting: !ready && r.waiting.length > 0, playing: !el.paused && !el.ended, time: Math.round(el.currentTime * 10) / 10,
              duration: Math.round(el.duration || 0), muted: el.muted, start: r.start, blocked: r.blocked };
          });
        }
        function tell() {
          const list = state(), text = JSON.stringify(list);
          if (text === said) return;
          said = text;
          say("videos", { list, h: Reveal.getIndices().h });
        }
        let soon = null;
        function tellSoon() { if (!soon) soon = setTimeout(() => { soon = null; tell(); }, 120); }
        // A file plays from a script only when the browser allows sound; when it does not
        // (nothing was clicked or pressed in this window yet), it plays without sound and says so.
        function play(el) {
          const r = record(el);
          const going = el.play();
          if (going && going.catch) going.catch((error) => {
            if (error && error.name === "NotAllowedError") { r.blocked = true; el.muted = true; el.play().catch(() => {}); }
            tellSoon();
          });
        }
        function act(i, op, by) {
          const el = here()[i || 0];
          if (!el) return;
          const r = record(el);
          if (r.youtube) {
            if (op === "toggle") command(el, r.playing ? "pauseVideo" : "playVideo");
            else if (op === "restart") { command(el, "seekTo", [r.start, true]); command(el, "playVideo"); }
            else if (op === "seek") command(el, "seekTo", [Math.max(0, r.time + (by || 0)), true]);
            else if (op === "mute") { command(el, r.muted ? "unMute" : "mute"); if (r.ready) r.muted = !r.muted; }
          } else {
            if (el.readyState < 1) r.waiting.push([op]);
            if (op === "toggle") { if (el.paused || el.ended) play(el); else el.pause(); }
            else if (op === "restart") { el.currentTime = r.start; play(el); }
            else if (op === "seek") el.currentTime = Math.max(0, Math.min((el.duration || Infinity) - 0.1, el.currentTime + (by || 0))); // short of the end, where a looping video would start again
            else if (op === "mute") { el.muted = !el.muted; r.blocked = false; }
          }
          tellSoon();
        }
        // A player that has come since: say that this window listens, until it answers; a file
        // that has loaded drops what waited. Every half second while the slide has videos.
        setInterval(() => {
          const list = here();
          list.forEach((el, k) => {
            const r = record(el);
            if (r.youtube && !r.ready && el.getAttribute("src")) post(el, { event: "listening", id: k + 1, channel: "widget" });
            if (!r.youtube && el.readyState >= 1) r.waiting = [];
          });
          if (list.length || said !== "[]") tell();
        }, 500);
        // A player is unloaded when its slide is left (see settling): it starts again unready.
        Reveal.on("slidechanged", () => {
          slides.querySelectorAll("iframe[data-deck-src]").forEach((el) => { if (el.deckVideo) Object.assign(el.deckVideo, { ready: false, playing: false, waiting: [], time: el.deckVideo.start }); });
          tellSoon();
        });
        // V plays or pauses the slide's first video here too, as a clicker's fallback.
        Reveal.addKeyBinding({ keyCode: 86, key: "V", description: "Play or pause the slide's video" }, () => act(0, "toggle"));
        return { act, again: () => { said = ""; tell(); }, state, records: () => here().map((el) => ({ ...record(el), el: undefined })) };
      })();
      window.SlideVideos = videos; // for tests/workspace-check.py
    }
    if (leading) {
      const told = () => {
        const { overview: _overview, paused: _paused, ...shown } = Reveal.getState(), state = withThings(shown);
        // The preview the speaker steers tells the window above it what to show.
        // (reveal.js itself obeys a bare "setState" message; a speaker view must not, so what goes to it is addressed to it.)
        tell(upstream(), !params.has("relay") ? { method: "setState", args: [state] } : { namespace: "deck-present", kind: "state", state });
        if (params.has("relay")) {
          // The speaker view also wants to know which slide this is and what its notes say.
          const now = Reveal.getCurrentSlide();
          tell(upstream(), { namespace: "deck-present", kind: "at", file: fileNow(), id: (deck.slides[placeOf(now)] || {}).id || "", trail: trailNow(), n: placeOf(now) + 1, total: order.length, full: (deck.places || [])[placeOf(now)] ?? placeOf(now), notes: Reveal.getSlideNotes(now) || "",
            step: Reveal.getIndices().f === undefined ? -1 : Reveal.getIndices().f, // (the fragment shown: a step within the slide is not a new slide)
            chapters: chaptered, first: Reveal.isFirstSlide() && !Reveal.availableFragments().prev, last: Reveal.isLastSlide() && !Reveal.availableFragments().next });
        }
      };
      for (const name of ["slidechanged", "fragmentshown", "fragmenthidden"]) Reveal.on(name, told);
      document.addEventListener("deck-things", told); // (a thing's event done here: the audience's window does it too)
      // What the audience's window says comes as reveal.js's "setState", which reveal.js obeys itself; its things after it.
      window.addEventListener("message", (event) => {
        const data = window.SlideSanitize.fromOurs(event, [window.parent]) && parsed(event);
        // (said back once, so that the Presenter view keeps where the talk is, things and all, for a window opened again)
        if (data && data.method === "setState" && window.SlideEvents) setTimeout(() => { if (window.SlideEvents.follow((data.args || [])[0])) told(); }, 0);
      });
      document.addEventListener("deck-run", told); // (a run changed: the place and the total are said again)
      document.addEventListener("deck-trail", told); // (a jump, or back from one: the bar's Back and Forward)
      // Moved on from a hidden slide gone to on demand: the visit is over (the presenter view takes it out of every window).
      if (params.has("relay")) Reveal.on("slidechanged", () => { if (run.visit >= 0 && (deck.places || [])[placeOf(Reveal.getCurrentSlide())] !== run.visit) tell(upstream(), { namespace: "deck-present", kind: "visit-left" }); });
      if (params.has("relay")) told();
    }

    // Marking on the slides while presenting: laser, pen, arrow, box, circle, eraser
    // (theme/annotate.js, fetched the first time a tool is asked for). Here are only the keys
    // and the link between the main window and the speaker view's current-slide preview, which
    // show each other's marks. The tool keys are reveal.js key bindings, so they also work when
    // typed in the speaker window. L, P and N are thereby the laser, the pen and the numbered marker, no longer
    // reveal.js's second spellings of "next" and "previous" (arrows, Space and PageUp/Down stay).
    // This block stands before the chapter keys below so that Esc puts a tool away first.
    const canMark = (!exported || snapshot) && !printing && !paper && thumb === null && (!receiver || leading);
    // The audience's window sends its marks over the presenter channel; the others to the window that last sent them some.
    let marker = null, markPeer = pipe ? { postMessage: (text) => pipe.postMessage({ kind: "marks", data: JSON.parse(text) }) } : null;
    const marking = () => !!(window.SlideMarks && window.SlideMarks.active());
    const mark = (...what) => {
      if (!canMark) return;
      // A snapshot holds the marking tools as text, run the first time they are asked for, as the served pages fetch them.
      if (!marker) {
        const held = document.getElementById("deck-annotate");
        const load = held ? Promise.resolve().then(() => { const run = document.createElement("script"); run.textContent = held.textContent; document.head.append(run); }) : (window.SlideMarkBar ? Promise.resolve() : Promise.all(["/core/icons.js", "/core/registry.js", "/core/menu.js", "/core/bar.js", "/theme/markbar.js"].map(js))).then(() => js("/theme/annotate.js"));
        marker = load.then(() => window.SlideMarks);
      }
      marker.then((marks) => marks.act(...what), () => { marker = null; });
    };
    // Esc never opens the overview; O does. Esc closes what is open (the help, the overview; a
    // marking tool is put away by the listener above) and leaves full screen. Q ends a
    // presentation given with the speaker view: in the audience's window it does what End does
    // there. Anywhere else Q only leaves full screen, so it is harmless in a shown talk and in
    // an exported file. These bindings replace reveal.js's own Esc, which toggles the overview.
    if (thumb === null && !printing) {
      Reveal.addKeyBinding({ keyCode: 27 }, () => {
        if (Reveal.isOverlayOpen()) { Reveal.hidePreview(); return; } // (the help is one of reveal.js's overlays)
        if (Reveal.isOverview()) Reveal.toggleOverview(false);
        else if (document.fullscreenElement) document.exitFullscreen();
      });
      Reveal.addKeyBinding({ keyCode: 81, key: "Q", description: audience ? "End the presentation" : "Leave full screen" }, (event) => {
        if (audience) { if (!(event && event.repeat)) quit("q"); return; }
        if (cockpit) { tell(upstream(), { namespace: "deck-present", kind: "key", key: "q" }); return; } // the speaker view ends it
        if (document.fullscreenElement) document.exitFullscreen();
      });
      // (B . W , in the speaker view's preview are the audience's screen: taken above, with screen().)
      // V plays or pauses the video in the audience's window.
      if (cockpit) Reveal.addKeyBinding({ keyCode: 86 }, () => tell(upstream(), { namespace: "deck-present", kind: "key", key: "v" }));
      Reveal.registerKeyboardShortcut("ESC, O", "O: overview; type in it to search. Esc closes what is open");
    }
    if (!canMark) Reveal.addKeyBinding({ keyCode: 78 }, () => {}); // (N is never next, also where nothing can be drawn)
    if (canMark) {
      for (const [keyCode, key, description, tool] of [[76, "L", "Laser pointer", "laser"], [80, "P", "Pen (Shift: a straight segment)", "pen"], [65, "A", "Arrow", "arrow"],
        [82, "R", "Box", "rect"], [67, "C", "Circle", "ellipse"], [78, "N", "Numbered marker", "number"], [88, "X", "Eraser: click or drag over a mark", "eraser"]]) {
        Reveal.addKeyBinding({ keyCode, key, description: description + " (again, or Esc, puts it away)" }, () => mark("tool", tool));
      }
      // The settings' keys mean something only while a tool is in hand.
      const set = (keyCode, ...what) => Reveal.addKeyBinding({ keyCode }, () => { if (marking()) mark(...what); });
      for (let i = 0; i < 6; i += 1) set(49 + i, "colour", i);
      set(219, "thinner"); set(221, "thicker"); set(68, "dash"); set(85, "undo"); set(46, "clear"); // (Backspace is Previous, a tool in hand or not)
      Reveal.registerKeyboardShortcut("1 – 6 , [ ] , D", "With the pen: colour, width, line type");
      Reveal.registerKeyboardShortcut("Ctrl+Z , Ctrl+Y", "Undo and redo the pen's marks");
      Reveal.registerKeyboardShortcut("U , Delete", "Undo the last mark, clear the slide's marks");
      document.addEventListener("keydown", (event) => {
        if (!window.SlideMarks || editing()) return;
        const mod = event.ctrlKey || event.metaKey;
        const redo = mod && (event.key.toLowerCase() === "y" || (event.shiftKey && event.key.toLowerCase() === "z"));
        const undo = mod && !redo && event.key.toLowerCase() === "z";
        if (undo || redo ? !(marking() || window.SlideMarks.open()) || event.target.closest("input, textarea, [contenteditable]") : event.key !== "Escape" || !marking()) return;
        event.preventDefault();
        event.stopPropagation();
        mark(redo ? "redo" : undo ? "undo" : "off");
      }, true);
      window.addEventListener("message", (event) => {
        const data = window.SlideSanitize.fromOurs(event) && parsed(event); // (the peer it marks with is a window of the tool's own)
        if (!data || data.namespace !== "deck-annotate") return;
        if (!leading) markPeer = event.source;
        if (data.op !== "hello" || marker) mark("message", data);
      });
      if (leading) tell(upstream(), { namespace: "deck-annotate", op: "hello" });
    }

    // Moving through slides quickly must stay quick. Two things make it so. A player or an
    // embedded page is loaded only when its slide has been on screen for 300 ms, so slides
    // that are passed over load nothing, and it is unloaded when the slide is left. And when
    // slide changes come faster than 150 ms apart, the transitions are skipped (the class
    // deck-rushing, see deck.css) so that they do not pile up.
    let settle = null, calm = null, last = 0;
    const embedded = () => [...slides.querySelectorAll("iframe[data-deck-src]")];
    const settled = () => {
      // (Never on the editor's page, which shows a video as a still box and presents in windows of their own: opened at
      // a slide with a YouTube video it asked YouTube for the player, before the editor had drawn that slide still.)
      if (workspace) return;
      const now = Reveal.getCurrentSlide();
      for (const frame of embedded()) if (now && now.contains(frame) && frame.getAttribute("src") !== frame.dataset.deckSrc) frame.src = frame.dataset.deckSrc;
    };
    const settling = (wait) => {
      const now = Reveal.getCurrentSlide();
      for (const frame of embedded()) {
        if (frame.hasAttribute("src") && !(now && now.contains(frame))) {
          frame.src = "about:blank";
          frame.removeAttribute("src");
          if (frame.dataset.unplayed) { frame.dataset.deckSrc = frame.dataset.unplayed; frame.parentElement.classList.remove("played"); } // (its poster again)
        }
      }
      clearTimeout(settle);
      settle = setTimeout(settled, wait);
    };
    if (thumb === null && !printing && !receiver) {
      Reveal.on("slidechanged", () => {
        const now = performance.now();
        if (now - last < 150) {
          root.classList.add("deck-rushing");
          clearTimeout(calm);
          calm = setTimeout(() => root.classList.remove("deck-rushing"), 220);
        }
        last = now;
        settling(300);
      });
      settling(0);
    }
    // The pictures of the two slides either side of the one on screen are fetched ahead (eager), so a picture is
    // there when its slide arrives, even sliding in from off the screen; the rest wait until shown, as in Read,
    // where every slide is on the page. The overview fetches them all (its slides reach past the window's edges).
    // (In the editor once it has gone to the slide it opens at: host.start below.)
    const eager = (slides) => slides.forEach((slide) => slide.querySelectorAll('img[loading="lazy"]').forEach((img) => { img.loading = "eager"; }));
    const ahead = () => {
      if (!lazy) return;
      const all = Reveal.getSlides(), at = Math.max(0, all.indexOf(Reveal.getCurrentSlide()));
      eager(all.slice(Math.max(0, at - 2), at + 3));
    };
    if (lazy) {
      Reveal.on("slidechanged", ahead);
      Reveal.on("overviewshown", () => eager(Reveal.getSlides()));
      if (!workspace) ahead();
    }
    // Going to the slide at place `i` of the talk, and the place of the slide on screen.
    // `move` is a step like any other; `go` is a jump, kept in the jump history below.
    const move = (i) => {
      const target = topsAt(i)[0];
      if (target) Reveal.slide(Reveal.getIndices(target).h, 0);
    };
    const here = () => placeOf(Reveal.getCurrentSlide());
    // The jump history: the viewer's own, never the browser's (one Back there still leaves the presentation). A jump is
    // a link from one slide to another, a slide chosen in the overview or a contents list, a slide's number, a search
    // result in Read; next and previous are not. Ctrl+← goes back to where one jumped from, Ctrl+→ forward again; a new
    // jump after going back drops the forward part, as in a browser. The bar shows both as buttons (SlideControls).
    const trail = { back: [], forward: [] };
    const trailSaid = () => document.dispatchEvent(new CustomEvent("deck-trail"));
    const jumped = (from) => {
      if (from < 0 || from === here()) return;
      trail.back.push(from);
      if (trail.back.length > 100) trail.back.shift();
      trail.forward.length = 0;
      trailSaid();
    };
    const go = (i) => { const from = here(); move(i); jumped(from); };
    const travel = (by) => {
      const from = by < 0 ? trail.back : trail.forward, to = by < 0 ? trail.forward : trail.back;
      if (!from.length) return false;
      to.push(here());
      move(from.pop());
      trailSaid();
      return true;
    };
    const nameAt = (i) => {
      const top = topsAt(i)[0], heading = top && top.querySelector("h1, h2, h3");
      return ((top && top.dataset.name) || (heading ? heading.textContent : "")).replace(/\s+/g, " ").trim();
    };
    const titleAt = (i) => { const title = nameAt(i); return title.length > 40 ? title.slice(0, 39) + "…" : title; };
    // The slide at place `at` as a tile's options (core/tile.js): a still copy of it as it stands in the page (nothing
    // is fetched, started or run for it), its title, its number, and whether it is hidden or shown whole here.
    const tileAt = (at, width = 236) => {
      const section = leafAt(at), fitted = section && fits.get(section), picture = make("span", "reveal");
      if (!section) return null;
      picture.append(copyOf(section, width));
      picture.querySelectorAll("[data-file]").forEach((copy) => copy.removeAttribute("data-file")); // (a copy is a picture, not the slide of that file)
      picture.querySelectorAll("[contenteditable]").forEach((one) => one.removeAttribute("contenteditable"));
      return { title: nameAt(at), n: at + 1, picture, ratio: [config.width, config.height], marks: { hidden: !!(deck.slides[at] || {}).hidden, whole: !!(fitted && fitted.whole) } };
    };
    // A link on a slide to another slide of this presentation: #<its id>, or #/<its number from 0>.
    const SLIDE_LINK = /^#\/?([a-z0-9][a-z0-9-]*)$/i;
    const linkPlace = (to) => (/^\d+$/.test(to) ? Number(to) : deck.slides.findIndex((s) => (s.id || "") === to));
    // What such a link shows on hover (the tile of the slide it goes to, or "Missing" for a slide this presentation
    // lacks); null for any other link. Also the bar's Back and Forward: the slide they go to.
    const linkTile = (link) => {
      if (link.dataset.action === "back" || link.dataset.action === "forward") { const list = trail[link.dataset.action]; return list.length ? tileAt(list[list.length - 1]) : null; }
      const to = !link.dataset.go && link.closest(".slides") && SLIDE_LINK.exec(link.getAttribute("href") || "");
      if (!to) return null;
      const at = linkPlace(to[1]);
      if (at >= 0 && leafAt(at)) return tileAt(at);
      return /^\d+$/.test(to[1]) || document.getElementById(to[1]) ? null : { missing: true, id: to[1] };
    };
    trailNow = () => { const say = (list) => (list.length ? { n: list[list.length - 1] + 1, title: titleAt(list[list.length - 1]) } : null); return { back: say(trail.back), forward: say(trail.forward) }; };
    document.addEventListener("deck-run", () => { trail.back.length = trail.forward.length = 0; trailSaid(); }); // (another run: the places are other slides)
    if (thumb === null && !printing && !workspace) {
      document.addEventListener("keydown", (event) => {
        if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
        if (/^(input|textarea|select)$/i.test(event.target.tagName) || event.target.isContentEditable || editing()) return;
        event.preventDefault();
        event.stopPropagation();
        travel(event.key === "ArrowLeft" ? -1 : 1);
      }, true);
      Reveal.registerKeyboardShortcut("Ctrl + ← , →", "Back to where you jumped from, and forward again");
      // A link on a slide to another slide of this presentation (#<its id>, #/<its number from 0>): gone to here, as a
      // jump, without a new entry in the browser's history.
      slides.addEventListener("click", (event) => {
        const link = event.target.closest && event.target.closest("a[href^='#']");
        const to = link && !link.dataset.go && !editing() && SLIDE_LINK.exec(link.getAttribute("href"));
        if (!to || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const at = linkPlace(to[1]);
        if (at < 0 || !topsAt(at)[0]) return;
        event.preventDefault();
        go(at);
      });
      // Hovering such a link (or the bar's Back and Forward) shows the slide it goes to, as a tile in a small popup
      // (core/tile.js, fetched when the page is idle). Not in the audience's window, not in full screen (tile.js), not
      // in an exported file (it has no tile.js), not in the Presenter's small preview of the next slide.
      if (!audience && !exported && !paper && (!receiver || cockpit)) (window.requestIdleCallback || setTimeout)(() => {
        Promise.all([window.SlideTile ? null : js("/core/tile.js"), document.querySelector('link[href="/core/tile.css"]') ? null : css("/core/tile.css")])
          .then(() => window.SlideTile.hover(document, linkTile, { match: "a[href^='#'], .deck-controls [data-action='back'], .deck-controls [data-action='forward']",
            bare: () => !getComputedStyle(root).getPropertyValue("--ui-accent").trim() }), () => {});
      });
      // reveal.js's own overview (a presentation without sections): the slide it closes on is the one chosen.
      let before = -1;
      Reveal.on("overviewshown", () => { before = here(); });
      Reveal.on("overviewhidden", () => { jumped(before); before = -1; });
    }
    // The overview: reveal.js's own for a talk without chapters, the one by chapter for a talk with them.
    const plain = { toggle: () => Reveal.toggleOverview(), isOpen: () => Reveal.isOverview(), close: () => Reveal.toggleOverview(false), key: () => false };
    const byChapter = thumb === null && !printing ? chapterOverview() : plain;
    const pick = () => (chaptered || searchable ? byChapter : plain);
    const overview = { toggle: () => pick().toggle(), isOpen: () => pick().isOpen(), close: () => pick().close(), key: (name) => pick().key(name),
      searching: () => !!(pick().searching && pick().searching()) };

    let chapterKey = () => false;
    const numbered = { typed: "" }; // (a slide's number being typed: Enter and Backspace are its own then)
    if (thumb === null && !printing) {
      // A click on the chapter bar: a title goes to its chapter's first slide, a dot to its slide.
      slides.addEventListener("click", (event) => {
        const mark = event.target.closest("[data-go]");
        if (!mark || editing()) return;
        event.preventDefault();
        go(Number(mark.dataset.go));
      });
      // Shift+↑ and Shift+↓ go to the first slide of the chapter before and after; O opens the
      // overview, where the arrows move the mark and Enter opens the marked slide.
      chapterKey = (raw, shift) => {
        if ((!chaptered && !searchable) || editing()) return false;
        if (document.querySelector(".r-overlay")) return false; // reveal's help is open: Esc closes that
        const key = raw.length === 1 ? raw.toLowerCase() : raw;
        return overview.isOpen() ? overview.key(key)
          : key === "o" ? (overview.toggle(), true) // Esc never opens it (see the Esc binding above)
          : chaptered && shift && (key === "ArrowUp" || key === "ArrowDown") ? (chapterStep(key === "ArrowDown" ? 1 : -1), true) : false;
      };
      document.addEventListener("keydown", (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (/^(input|textarea|select)$/i.test(event.target.tagName) || event.target.isContentEditable) return;
        if (event.defaultPrevented) return; // (Enter answering Q's question, in the audience's window)
        if (toPresenter(event) || chapterKey(event.key, event.shiftKey) || (!event.shiftKey && stepKey(event))) { event.preventDefault(); event.stopPropagation(); }
      }, true);
      // With the mouse last on the slide of the presenter view the keyboard is this frame's. A slide's number is typed on the
      // page around it, and Enter may answer that page's question: these keys go there, and are heard as if pressed there.
      const toPresenter = (event) => {
        if (!cockpit || overview.isOpen() || document.querySelector(".r-overlay") || !/^([0-9]|Enter|Backspace)$/.test(event.key)) return false;
        tell(upstream(), { namespace: "deck-present", kind: "typed", key: event.key, repeat: event.repeat });
        return true;
      };
      // Next and previous as in PowerPoint, Google Slides and Keynote: ↓ and Enter, ↑ and Backspace too (→ ← Space,
      // PageUp, PageDown, Home and End are reveal.js's own; the presenter view's are in the preferences, the same). Told to
      // reveal.js as PageDown and PageUp, so that a black screen, the help and the steps count as with those.
      const STEPS = { ArrowDown: 34, Enter: 34, ArrowUp: 33, Backspace: 33 };
      const stepKey = (event) => {
        if (!STEPS[event.key] || editing() || overview.isOpen() || (host && host.app === "editor") || Reveal.getConfig().keyboard === false || document.querySelector(".r-overlay")) return false;
        if (numbered.typed && (event.key === "Enter" || event.key === "Backspace")) return false;
        // (a player, an open menu or question, and Enter on anything it would press, keep their keys)
        const at = event.target.closest ? event.target : document.body;
        if (at.closest("video, audio, [role=menu], [role=dialog], [role=listbox], .vw-menu, .coach") || (event.key === "Enter" && at.closest("a[href], button, summary, [role=button], [tabindex]:not(.reveal)"))) return false;
        Reveal.triggerKey(STEPS[event.key]);
        return true;
      };
      Reveal.registerKeyboardShortcut("→ , ↓ , Space , Enter , Page Down", "Next");
      Reveal.registerKeyboardShortcut("← , ↑ , Backspace , Page Up", "Previous");
      Reveal.registerKeyboardShortcut("Home , End", "First or last slide");
      if (chaptered) Reveal.registerKeyboardShortcut("Shift + ↑ , ↓", "First slide of the section before or after");
      // (reveal.js's own lines on the same keys, some of which are not what they do here, off its list)
      new MutationObserver(() => document.querySelectorAll(".r-overlay-help tr").forEach((row) => {
        if (/^([NP←→↑↓] {2},|(Alt|Shift) \+ ←)/.test(row.cells[0].textContent)) row.remove();
      })).observe(document.querySelector(".reveal"), { childList: true });
    }
    // The presenter page's controls and keys, said to its preview of the current slide. What is
    // done here reaches the audience's window the usual way: the preview says where it is now.
    if (cockpit) {
      window.addEventListener("message", (event) => {
        if (!window.SlideSanitize.fromOurs(event, [window.parent])) return;
        const data = parsed(event);
        if (!data || data.namespace !== "deck-cockpit") return;
        const [first] = data.args || [];
        if (data.act === "prev") Reveal.prev();
        else if (data.act === "next") Reveal.next();
        else if (data.act === "chapter") { if (chaptered) chapterStep(first); }
        else if (data.act === "overview") overview.toggle();
        else if (data.act === "goto") go(Math.max(0, Number(first) - 1)); // a slide chosen in the speaker view, or its number typed there: a jump
        else if (data.act === "travel") travel(Number(first)); // back and forward in the jump history
        else if (data.act === "mark") mark(...data.args);
        else if (data.act === "key") {
          if (first.key === "Escape") { if (marking()) mark("off"); else if (overview.isOpen()) { if (!overview.key("Escape")) overview.close(); } else if (Reveal.isOverlayOpen()) Reveal.hidePreview(); }
          else if (!chapterKey(first.key)) Reveal.triggerKey(first.keyCode);
        }
      });
      const opened = () => tell(upstream(), { namespace: "deck-present", kind: "overview", open: overview.isOpen(), searching: overview.searching() });
      for (const name of ["overviewshown", "overviewhidden"]) Reveal.on(name, opened);
      document.addEventListener("deck-overview", opened);
    }
    // A still copy of a slide, `width` px wide: its section inside a box that stands in for
    // reveal's .slides and is scaled down (deck.css, .slide-copy). The overview is made of
    // these, and the editor shows two side by side to compare versions.
    function copyOf(original, width) {
      const copy = original.cloneNode(true);
      for (const name of ["hidden", "style", "aria-hidden", "id", "data-at"]) copy.removeAttribute(name); // a copy is a picture, not the slide at that place
      copy.classList.remove("past", "future");
      copy.classList.add("present");
      const fitted = fits.get(original); // (shown whole on a page of another shape: the copy too)
      if (fitted && fitted.whole) dress(copy, fitted);
      copy.querySelectorAll("iframe, video, audio").forEach((el) => el.removeAttribute("src")); // a copy must not start a second player
      copy.querySelectorAll(".edit-box, .edit-ports, .crop-whole, .edit-overflow, .edit-slot").forEach((el) => el.remove());
      const stage = make("div", "slides");
      stage.style.transform = `scale(${width / config.width})`;
      stage.append(copy);
      const box = make("a", "slide-copy");
      box.style.width = width + "px";
      box.style.height = width * config.height / config.width + "px";
      box.style.background = original.getAttribute("data-background-color") || "";
      // (the picture behind the slide, as reveal.js draws it)
      const image = original.getAttribute("data-background-image");
      if (image) {
        const back = make("div", "slide-copy-back");
        Object.assign(back.style, { backgroundImage: `url("${encodeURI(decodeURI(image))}")`, backgroundSize: original.getAttribute("data-background-size") || "", backgroundPosition: original.getAttribute("data-background-position") || "", opacity: original.getAttribute("data-background-opacity") || "" });
        if (fitted && fitted.whole) { const pc = (v, of) => (v / of * 100) + "%"; Object.assign(back.style, { inset: "auto", left: pc(fitted.x, config.width), top: pc(fitted.y, config.height), width: pc(fitted.w * fitted.k, config.width), height: pc(fitted.h * fitted.k, config.height) }); }
        box.append(back);
      }
      box.append(stage);
      // (a slide not shown yet: what runs over a linked area sent on and text shrunk to fit in the copy, once it is on the
      // page; the scale does not change the measure. One shown already is copied as it was drawn.)
      const flows = copy.dataset.flow && !copy.querySelector("[data-flowed]");
      if (flows || copy.querySelector('[data-fit="shrink"]')) requestAnimationFrame(() => {
        if (!copy.isConnected || !window.SlideShapes) return;
        if (flows) window.SlideShapes.flow(copy);
        window.SlideShapes.shrink(copy);
      });
      return box;
    }
    function chapterStep(step) {
      const now = groups.findIndex((group) => group.items.includes(here()));
      if (groups[now + step]) move(groups[now + step].items[0]);
    }

    // The overview of a talk with chapters: one band per chapter, its title at the left and its
    // slides in a grid that wraps; slides between chapters get a band without a title. Each slide
    // is a copy of its section, scaled down, so it shows what the slide shows and needs no
    // server. As PowerPoint's slide sorter and Google Slides' grid: ← → go in reading order (on to
    // the next row at a row's end), ↑ ↓ go to the slide straight above or below on screen (across a
    // chapter's band too: the nearest column where that row is shorter), Home and End to the first
    // and last slide; the marked slide is kept in sight, scrolled gently. A click marks a slide, a
    // double click (or a tap on the marked one) opens it, Enter opens the marked one; O or Esc
    // leaves with the talk where it was. It opens with the slide on show marked, and the slide on
    // show keeps its own mark (white, "now") apart from the marked one (the accent).
    //
    // Typing searches it (core/fuzzy.js, the scorer Reuse slides uses): a letter starts a search,
    // shown in a field at the top; after that every key typed goes into it, Backspace takes one
    // back. The slides that match stay lit with their title under them, the matched letters
    // marked, and the others dim; nothing moves, so the grid stays where one remembers it. Ranked
    // as Reuse slides ranks: title, then chapter, then the slide's words, then its notes; the mark
    // starts on the best, and the arrows go from match to match in the grid's order. Enter goes
    // to the marked slide and closes; Esc clears the search first, then closes. O with nothing
    // typed closes, as before. Nothing of this reaches the audience: only Enter moves the talk.
    function chapterOverview() {
      const WIDTH = 208;
      const FIELDS = [["t", 10, true], ["d", 6, true], ["c", 5, true], ["x", 2, false], ["n", 1, false]];  // (d: its id)
      let panel = null, cells = [], mark = 0, query = "", found = null, index = null, field = null, fuzzyLoading = null;
      const show = (instant) => {
        cells.forEach((cell, i) => {
          cell.classList.toggle("marked", i === mark);
          cell.classList.toggle("here", i === here());
        });
        const calm = instant || matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (cells[mark]) cells[mark].scrollIntoView({ block: "nearest", inline: "nearest", behavior: calm ? "instant" : "smooth" });
      };
      // ↑ ↓ on screen: the row straight above or below (whichever band it is in), and in it the slide
      // whose middle is nearest the marked one's.
      const vertical = (down) => {
        const from = cells[mark] && cells[mark].getBoundingClientRect();
        if (!from) return mark;
        const placed = cells.map((cell, i) => cell && { i, r: cell.getBoundingClientRect() }).filter(Boolean);
        const beyond = placed.filter(({ r }) => (down ? r.top > from.top + from.height / 2 : r.top < from.top - from.height / 2));
        if (!beyond.length) return mark;
        const rowTop = down ? Math.min(...beyond.map(({ r }) => r.top)) : Math.max(...beyond.map(({ r }) => r.top));
        const middle = from.left + from.width / 2;
        const row = beyond.filter(({ r }) => Math.abs(r.top - rowTop) < from.height / 2);
        row.sort((a, b) => Math.abs(a.r.left + a.r.width / 2 - middle) - Math.abs(b.r.left + b.r.width / 2 - middle));
        return row[0].i;
      };
      // What is searched, per place of the talk: its title, its chapter, its words and its notes.
      const indexed = () => groups.flatMap((group) => group.items.map((i) => {
        const section = leafAt(i);
        if (!section) return null;
        const heading = section.querySelector("h1, h2, h3");
        const notes = [...section.querySelectorAll("aside.notes")].map((a) => a.textContent).join(" ");
        // The slide's words: neither its notes nor the frame the talk draws on it (header, footer).
        // Read off its text nodes; a copy of the slide would start loading its videos.
        let words = "";
        const walk = document.createTreeWalker(section, NodeFilter.SHOW_TEXT, {
          acceptNode: (node) => (node.parentElement && node.parentElement.closest("aside.notes, [class*='chrome']") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
        while (walk.nextNode()) words += walk.currentNode.nodeValue + " ";
        // (Its name first, data-name on its section: format SPEC §3; the search matches its id too.)
        const title = (section.dataset.name || (heading ? heading.textContent : words)).replace(/\s+/g, " ").trim().slice(0, 120) || `Slide ${i + 1}`;
        const chapter = [group.title, ...((deck.subs || [])[i] || [])].filter(Boolean).join(" · ");
        return { i, title, t: title.toLowerCase(), d: String((deck.slides[i] || {}).id || section.id || "").toLowerCase(), c: chapter.toLowerCase(), x: words.replace(/\s+/g, " ").toLowerCase(), n: notes.replace(/\s+/g, " ").toLowerCase() };
      })).filter(Boolean);
      const search = () => {
        if (!panel) return;
        // The scorer (core/fuzzy.js) is fetched when the first search starts, so pages that never
        // search (the audience's window, a thumbnail) never load it; an exported file holds it.
        if (!window.SlideFuzzy && !exported && !fuzzyLoading) fuzzyLoading = js("/core/fuzzy.js").catch(() => { fuzzyLoading = null; });
        const fuzzy = window.SlideFuzzy;
        if (!fuzzy && fuzzyLoading) { fuzzyLoading.then(search); return; } // typed before the scorer arrived: searched when it has
        if (!index) index = indexed();
        found = new Map();
        const words = fuzzy ? fuzzy.words(query) : [];
        let best = null;
        for (const entry of index) {
          const got = words.length ? fuzzy.score(entry, words, FIELDS, ["t"]) : null;
          if (!got) continue;
          found.set(entry.i, { ...got, entry });
          if (!best || got.score > best.score) best = { score: got.score, i: entry.i };
        }
        panel.classList.toggle("searching", !!query);
        cells.forEach((cell, i) => {
          if (!cell) return;
          const hit = found.get(i);
          cell.classList.toggle("dim", !!query && !hit);
          cell.classList.toggle("hit", !!hit);
          const caption = cell.querySelector(".overview-caption");
          caption.replaceChildren();
          if (hit) {
            caption.append(fuzzy.marked(hit.entry.title, hit.marks.t));
            if (!hit.marks.t.size) {
              const where = make("small", null, words.some((w) => fuzzy.match(hit.entry.d, w, true)) ? " · its id" : words.some((w) => fuzzy.match(hit.entry.x, w, false)) ? " · in its words" : words.some((w) => fuzzy.match(hit.entry.c, w, true)) ? " · in its section" : " · in its notes");
              caption.append(where);
            }
          }
        });
        if (best) mark = best.i;
        field.classList.toggle("empty", !query);
        field.querySelector(".overview-query").textContent = query;
        field.querySelector(".overview-found").textContent = !query ? "Type to search titles, sections, words and notes" : found.size ? `${found.size} of ${index.length} slides · ← → · Enter goes there · Esc clears`
          : "No slide matches · Backspace or Esc";
        show();
        document.dispatchEvent(new Event("deck-overview"));
      };
      const close = () => {
        if (!panel) return;
        panel.remove();
        panel = null;
        query = "";
        found = null;
        root.classList.remove("overview");
        document.dispatchEvent(new Event("deck-overview"));
      };
      const open = () => {
        panel = make("div", "deck-overview" + (groups.length === 1 && !groups[0].title ? " flat" : ""));
        // The field keeps its room while empty, so the grid never moves when a search starts.
        field = make("div", "overview-search empty");
        field.setAttribute("role", "search");
        field.innerHTML = '<span class="overview-label">Search</span><span class="overview-query"></span><span class="overview-caret"></span>'
          + '<span class="overview-found" aria-live="polite">Type to search</span>';
        panel.append(field);
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", "Overview of the slides by section");
        cells = [];
        for (const group of groups) {
          const row = make("div", "overview-row"), title = make("div", "overview-title", group.title), strip = make("div", "overview-strip");
          let part = "";
          for (const i of group.items) {
            // Where a chapter's own chapter begins, the row says so before that slide.
            const now = ((deck.subs || [])[i] || []).join(" · ");
            if (now !== part) strip.append(make("span", "overview-part", now || "·"));
            part = now;
            const cell = copyOf(leafAt(i), WIDTH);
            cell.classList.add("overview-cell");
            cell.dataset.place = i;
            cell.append(make("b", null, String(i + 1)), make("span", "overview-caption"));
            cell.title = nameAt(i); // (its title on hover, as a slide tile's)
            cells[i] = cell;
            strip.append(cell);
          }
          row.append(title, strip);
          panel.append(row);
        }
        // A click marks a slide; a double click opens it, and so does a tap on the slide already marked
        // (a touch screen has no double click to speak of). A click beside the slides does nothing.
        panel.addEventListener("click", (event) => {
          const cell = event.target.closest(".overview-cell");
          if (!cell) return;
          event.preventDefault();
          const at = Number(cell.dataset.place);
          if (event.pointerType === "touch" && at === mark) { close(); go(at); return; }
          mark = at;
          show(true);
        });
        panel.addEventListener("dblclick", (event) => {
          const cell = event.target.closest(".overview-cell");
          if (!cell) return;
          event.preventDefault();
          close();
          go(Number(cell.dataset.place));
        });
        reveal.append(panel);
        root.classList.add("overview");
        mark = Math.max(0, here());
        query = "";
        index = null; // made when a search starts
        show(true);
        document.dispatchEvent(new Event("deck-overview"));
      };
      const letter = (name) => name.length === 1 && /\p{L}/u.test(name);
      const key = (name) => {
        // The search: any letter starts it, O too (Esc, the bar's button or the cockpit's close it); then every key typed goes in.
        if (letter(name) || (query && name.length === 1)) { query += name; search(); return true; }
        if (query) {
          if (name === "Backspace") { query = query.slice(0, -1); search(); return true; }
          if (name === "Escape") { query = ""; search(); return true; }
          if (name === "Enter") { if (found && found.size) { close(); go(mark); } return true; }
          if (/^Arrow/.test(name) || name === "Home" || name === "End") {
            const hits = [...found.keys()].sort((a, b) => a - b);
            if (!hits.length) return true;
            const k = hits.indexOf(mark);
            mark = name === "Home" ? hits[0] : name === "End" ? hits[hits.length - 1]
              : name === "ArrowRight" || name === "ArrowDown" ? hits[k < 0 ? 0 : Math.min(hits.length - 1, k + 1)] : hits[k < 0 ? 0 : Math.max(0, k - 1)];
            show();
            return true;
          }
          return true;
        }
        const order = groups.flatMap((group) => group.items), k = order.indexOf(mark);
        if (name === "ArrowRight") mark = order[Math.min(order.length - 1, k + 1)];
        else if (name === "ArrowLeft") mark = order[Math.max(0, k - 1)];
        else if (name === "ArrowDown") mark = vertical(true);
        else if (name === "ArrowUp") mark = vertical(false);
        else if (name === "Home") mark = order[0];
        else if (name === "End") mark = order[order.length - 1];
        else if (name === "Enter" || name === " ") { close(); go(mark); return true; }
        else if (name === "Escape") { close(); return true; }
        else return true; // nothing else reaches the talk while the overview is open
        show();
        return true;
      };
      return { toggle: () => (panel ? close() : open()), isOpen: () => !!panel, close, key, searching: () => !!query };
    }

    // The code blocks in `scopes` highlighted, but for those in `skip`.
    // A block naming a language not fetched yet is coloured once it is.
    const highlight = (scopes, skip) => {
      const highlighter = window.Reveal.getPlugin("highlight");
      if (!highlighter) return;
      const blocks = scopes.flatMap((scope) => [...scope.querySelectorAll("pre code")]).filter((block) => !skip || !skip.has(block));
      const colour = () => blocks.forEach((block) => { if (block.isConnected) highlighter.highlightBlock(block); });
      const waiting = languages(blocks.flatMap((block) => [...block.classList]));
      if (waiting) waiting.then(colour); else colour();
    };
    // The page's presentation replaced by `given` and drawn again in place; `keep`: fill(keep), and the overview
    // option configured only when it changes (configure draws every slide's background again, as sync does).
    function redraw(given, keep) {
      for (const key of Object.keys(deck)) delete deck[key];
      Object.assign(deck, given);
      // (The name may be what changed: a new presentation named in the editor.)
      Object.assign(meta, { title: deck.title || "", short_title: deck.title || "", date: deck.date || "", ...(deck.meta || {}) });
      if (theme.header && meta.short_title === meta.title) meta.short_title = theme.header;
      overview.close();
      arrange();
      const before = new Set(slides.querySelectorAll("pre code"));
      fill(keep);
      highlight([slides], before);
      if (!keep || window.Reveal.getConfig().overview !== !chaptered) window.Reveal.configure({ overview: !chaptered });
      window.Reveal.sync();
    }

    // Editing happens on the editor page, which has its own files and works through
    // window.SlideDeck. A talk that is only shown does not edit: E and the pencil there go to
    // the editor page at the slide on screen. In the window that shows the talk to an audience
    // E ends the presentation instead, and says on the presenter channel which slide to edit.
    // An exported file, a PDF and a thumbnail have neither.
    // The presenter view changed the run (shown, hidden, stop after a section): drawn again in place,
    // on the same slide when it is still shown, else the next one shown (or the last).
    function applyRun(given) {
      if (!full || !given) return;
      const was = (deck.places || [])[placeOf(Reveal.getCurrentSlide() || slides.firstElementChild)] ?? 0;
      const visitBefore = run.visit;
      run = { shown: given.shown || {}, stop: Number.isInteger(given.stop) ? given.stop : -1, visit: Number.isInteger(given.visit) ? given.visit : -1 };
      redraw(runView());
      // A visit just asked for goes there; else the same slide as before, or the next one shown.
      let at = run.visit >= 0 && run.visit !== visitBefore ? deck.places.indexOf(run.visit) : deck.places.indexOf(was);
      if (at < 0) at = deck.places.findIndex((p) => p > was);
      if (at < 0) at = deck.places.length - 1;
      obeying = true;
      window.Reveal.slide(Math.max(0, at), 0);
      obeying = false;
      settling(0);
      document.dispatchEvent(new CustomEvent("deck-run", { detail: { places: deck.places.slice() } }));
    }
    if (receiver) {
      // The presenter view's run, said to both its previews (the current slide and the next).
      window.addEventListener("message", (event) => {
        if (!window.SlideSanitize.fromOurs(event, [window.parent])) return;
        const data = parsed(event);
        if (data && data.namespace === "deck-cockpit" && data.act === "run") {
          applyRun((data.args || [])[0]);
          if (cockpit) tell(upstream(), { namespace: "deck-present", kind: "ran", places: deck.places.length });
        }
      });
      // The preview of the next slide says it is ready, so that the run in force reaches it.
      if (!leading) tell(window.parent, { namespace: "deck-present", kind: "ready" });
    }
    window.SlideRun = { apply: applyRun, places: () => (deck.places || []).slice(), full: () => (full ? full.slides.length : deck.slides.length) };

    let edit = null;
    if (!exported && !printing && thumb === null) {
      if (audience) edit = () => { if (pipe) pipe.postMessage({ kind: "edit", file: fileNow() }); window.close(); };
      else if (!host && !receiver) edit = () => { location.href = `/editor/?talk=${encodeURIComponent(deck.name)}&slide=${encodeURIComponent(fileNow())}`; };
      // Shown over the editor (Present there): Edit goes back to it, at this slide. The one way out: Esc never ends a
      // presentation (Benjamin, 2026-12-30: "esc when presenting shouldn't close the presentation").
      else if (host && host.single && window.parent !== window) edit = () => tell(window.parent, { namespace: "deck-single", kind: "leave" });
      window.SlideDeck = {
        deck,
        config,
        groups,
        overview,
        needFonts, slideFonts, // (a slide's own fonts declared: the editor's font list, editor/fontpick.js)
        // The presentation read again and drawn again in place, after the outline changed: the
        // page stays, and with it everything around the slides. Answers false when the new
        // slides need something this page has not loaded (then the page must be loaded again).
        // `given`: the presentation as the page already knows it will be (the editor's new slide, drawn before the
        // server has written it); else it is read. The slides whose text did not change keep their sections.
        async reload(given) {
          const fresh = given || await read();
          if (fresh.error) throw new Error(fresh.error);
          const text = fresh.slides.map((s) => s.text).join("\n");
          if ((/<pre[\s>]/.test(text) && !wants.code) || ((text.includes("\\(") || text.includes("\\[") || text.includes("$$")) && !wants.maths)) return false;
          needFonts(slideFonts(text));
          redraw(fresh, true);
          // (The audience's window, and the editor's with the presenter view over it, keep saying which they are.)
          document.title = (/^(?:Audience|Presenter) View: /.exec(document.title) || [""])[0] + (deck.title || "Presentation");
          return true;
        },
        // Another theme drawn in place (the editor's Themes panel): its stylesheet swapped, then what the page
        // worked out from the theme at load (framed, dark, the title slides' fill, each slide's footer and
        // chapter bar) worked out again. The slides themselves stay, and with them the editor's selection.
        // Themes are CSS and pictures only (a theme has no script), so no theme needs the page loaded again.
        // ({look: true}: drawn for a look only, the Themes panel's hover: the presentation's theme stays what it was.)
        async retheme(given, opts) {
          const next = { ...(given || {}) };
          const name = /^[a-z0-9-]+$/.test(next.name || "") && next.name !== "neutral" ? next.name : "generic";
          const pattern = /\/theme\/looks\/theme\/[a-z0-9-]+\.css(\?|$)/;
          const olds = [...document.querySelectorAll("link[rel=stylesheet]")].filter((l) => pattern.test(l.getAttribute("href") || ""));
          const link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = `/theme/looks/theme/${name}.css?v=${Date.now()}`;
          await new Promise((resolve, reject) => {
            link.onload = resolve;
            link.onerror = () => reject(new Error(`the theme ${name} could not be loaded`));
            if (olds.length) olds[olds.length - 1].after(link); else document.head.append(link);
          }).catch((error) => { link.remove(); throw error; });
          olds.forEach((l) => l.remove());
          if (!(opts && opts.look)) deck.theme = next;
          root.dataset.theme = name;
          if (/^[a-z]+$/.test(next.colour || "")) root.dataset.colour = next.colour; else delete root.dataset.colour;
          if (next.accent) root.style.setProperty("--accent", next.accent); else root.style.removeProperty("--accent");
          root.classList.toggle("own-accent", !!next.accent);
          const wasFramed = root.classList.contains("framed");
          const isFramed = getComputedStyle(root).getPropertyValue("--deck-frame").trim() === "1";
          root.classList.toggle("framed", isFramed);
          const dark = getComputedStyle(root).getPropertyValue("--theme-scheme").trim() === "dark";
          root.classList.toggle("dark", dark);
          root.classList.remove("light");
          arrange(); // (the footer's slots and the chapter bar are the theme's)
          for (const section of slides.querySelectorAll("section")) {
            if (section.querySelector("section")) continue;
            themeFill(section);
            const chrome = section.querySelector(":scope > .deck-chrome");
            const made = chromeOf(section, valuesAt(placeOf(section)));
            if (chrome) chrome.replaceWith(made); else section.append(made);
          }
          if (wasFramed !== isFramed) window.Reveal.configure({ margin: isFramed ? 0 : (deck.reveal && "margin" in deck.reveal ? deck.reveal.margin : CONFIG.margin) });
          window.Reveal.sync();
          window.Reveal.layout();
          document.dispatchEvent(new CustomEvent("deck-themed", { detail: { name } }));
          return name;
        },
        // The code highlighter fetched after all, for a first code block in a talk that had none (the editor's Insert →
        // Code): registered with reveal.js, which colours every block on the page as it starts; no reload. Where it is
        // loaded already, the blocks not yet coloured.
        async needCode() {
          if (window.Reveal.getPlugin("highlight")) { highlight([slides], new Set(slides.querySelectorAll("pre code.hljs"))); return; }
          await js(VENDOR + "highlight/highlight.js");
          wants.code = true;
          if (!window.Reveal.getPlugin("highlight")) window.Reveal.registerPlugin(window.RevealHighlight);
        },
        closeOverview: () => { if (overview.isOpen()) overview.close(); },
        // A slide's references to its own files, as app/backend/deck.py reads them (the editor's paste uses it).
        rewriteFiles,
        ownFile,
        leading,
        cockpit, // the marking tools report to the presenter page instead of showing their strip
        bare: audience, // the audience's window: no strip either
        upstream,
        peer: () => markPeer,
        copyOf,
        go,
        here,
        slide: leafAt,
        linkTile, // (a link to another slide as a tile's options: the editor's link card shows it)
        // How a slide's section is fitted on the page (fitOf above): { name, whole, differs, w, h, k, x, y }.
        fit: (section) => fits.get(section) || fitOf(section),
        // Shows slide `index` from new text, in place of what is there; `still` as in a thumbnail.
        render(index, text, still) {
          const file = deck.slides[index].file;
          const old = topsAt(index);
          const at = window.Reveal.getIndices();
          const made = sectionsOf(file, text, assetsOf(deck.slides[index]), deck.slides[index].transition, index);
          old[0].before(...made);
          old.forEach((s) => s.remove());
          finish(made, still);
          if (made.length && !still) keepAs(made, deck.slides[index], text);
          highlight(made);
          runCode(made);
          window.Reveal.sync();
          window.Reveal.slide(at.h, at.v, Infinity);
          ahead(); // (the editor's slide, drawn when it is opened: its neighbours fetched ahead from then on)
          if (!still) settling(0);
          document.dispatchEvent(new CustomEvent("deck-rendered", { detail: { index } }));
          return made;
        },
      };
      // (No key for it: a letter pressed by mistake must not leave a presentation. Benjamin, 2026-12-30: "e should not go
      // back to editor". The bar's Edit button is the way.)
    }
    // In a snapshot the marking tools find what they need here (they never talk to another window there).
    if (snapshot && !window.SlideDeck) window.SlideDeck = { deck, config, overview, leading: false, upstream, peer: () => null, copyOf, go, here };
    const view = {
      deck, config, copyOf, go, move, here, groups, mode: reading, overview, switchMode: window.SlideViewer ? switchMode : null, slide: leafAt, fit: (section) => fits.get(section) || fitOf(section),
    };
    if (host && host.start) {
      // A page that builds on this one (the editor, the handout) takes over from here.
      try { await host.start(host.app === "editor" ? window.SlideDeck || view : view); } catch (error) { return fail(error.message, "The page's own files are in its folder beside theme/."); }
      if (workspace) ahead();
    }
    // The bar of buttons: not in the speaker view's previews, and not in the window an audience
    // watches while a speaker view steers it (the controls are in the speaker view). A talk that
    // is only shown, and an exported file's Present mode, are the only window: they keep it.
    if (thumb === null && !printing && !paper && !receiver && !audience) {
      const viewport = Reveal.getViewportElement() || document.documentElement, read = reading === "student";
      const idNow = () => (deck.slides[here()] || {}).id || "";
      const bar = window.SlideControls.build({
        // (In Read the bar stays shown, at the window's corner as in the other modes.)
        mode: read ? "read" : "single", floating: true, stay: read, modes: !!window.SlideViewer, area: document, modeKeys: view.modeKeys,
        run: {
          prev: () => Reveal.prev(), next: () => Reveal.next(), overview: () => overview.toggle(), annotate: canMark ? () => mark("strip") : null,
          // (In Read, the slide alone: viewer/study.js. Elsewhere the page.)
          fullscreen: () => (read && window.SlideReadFull ? window.SlideReadFull() : document.fullscreenElement ? document.exitFullscreen() : viewport.requestFullscreen()),
          help: () => (view.help ? view.help() : Reveal.toggleHelp()),
          number: (n) => go(n - 1), back: () => travel(-1), forward: () => travel(1),
          // The slide by its id, in this mode: the link holds when slides are moved about.
          link: () => location.href.split(/[?#]/)[0] + (read ? "?read" : host && host.single ? "?single" : "") + "#" + (idNow() || "/" + Reveal.getIndices().h),
          // The viewer's other modes (viewer/viewer.js), the same in the tool and in an exported file.
          mode: (to) => (view.toMode ? view.toMode(to) : switchMode(to)),
        },
        extras: edit ? [Object.assign(window.SlideControls.button("edit", "Edit", edit), { className: "deck-edit" })] : [],
      });
      (read ? document.body : document.querySelector(".reveal")).append(bar.el);
      view.bar = bar;
      // A snapshot says what it is: when it was made, from which version, and whether it holds the speaker notes.
      if (snapshot && exported.about) {
        const about = make("div", "deck-about" + (exported.about.notes ? " private" : ""), exported.about.line);
        about.title = exported.about.version || ""; // (git's version on hover only)
        document.querySelector(".reveal").append(about);
      }
      const refresh = () => {
        const steps = Reveal.availableFragments();
        bar.set({ n: here() + 1, total: order.length, first: Reveal.isFirstSlide() && !steps.prev, last: Reveal.isLastSlide() && !steps.next, overview: overview.isOpen(),
          full: !!document.fullscreenElement || root.classList.contains("st-full"), marking: root.classList.contains("marking"), ...trailNow() });
      };
      for (const name of ["slidechanged", "fragmentshown", "fragmenthidden", "overviewshown", "overviewhidden"]) Reveal.on(name, refresh);
      for (const name of ["deck-marking", "fullscreenchange", "deck-overview", "deck-trail", "deck-run"]) document.addEventListener(name, refresh);
      refresh();
    }
    // A page for reading or printing (?page, ?pairs); Study mode is started by the viewer as its host.
    if (reading && window.SlideReading && !(host && host.start)) window.SlideReading.start(view);
    // A slide's number typed, then Enter, goes there (as in PowerPoint): 0 to the first slide, a number past the end to the
    // last. In the audience's window it is typed unseen. With a marking tool in hand the digits are its colours. (The
    // presenter view has its own, on the page: toPresenter above. Read and the editor have none.)
    if (thumb === null && !printing && !paper && !receiver && !reading && !(host && ["editor", "study", "measure"].includes(host.app))) {
      let timer = null;
      const tip = make("div", "deck-jump");
      tip.hidden = true;
      document.body.append(tip);
      document.addEventListener("keydown", (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || overview.isOpen()) return;
        if (editing() || /^(input|textarea|select)$/i.test(event.target.tagName) || event.target.isContentEditable) return;
        if (/^[0-9]$/.test(event.key) && !marking()) {
          numbered.typed = (numbered.typed + event.key).slice(0, 4);
          tip.textContent = `Go to slide ${numbered.typed}: Enter`;
          tip.hidden = audience;
          clearTimeout(timer);
          timer = setTimeout(() => { numbered.typed = ""; tip.hidden = true; }, 3000);
          event.preventDefault();
          event.stopPropagation();
        } else if (numbered.typed && event.key === "Backspace") {
          numbered.typed = numbered.typed.slice(0, -1);
          tip.textContent = `Go to slide ${numbered.typed}: Enter`;
          tip.hidden = audience || !numbered.typed;
          event.preventDefault();
          event.stopPropagation();
        } else if (numbered.typed && (event.key === "Enter" || event.key === "Escape")) {
          if (event.key === "Enter") go(Math.max(0, Math.min(order.length, Number(numbered.typed)) - 1));
          numbered.typed = "";
          tip.hidden = true;
          event.preventDefault();
          event.stopPropagation();
        }
      }, true);
      if (host && host.single) root.classList.add("deck-single");
    }
    if (host && host.single && window.parent !== window) {
      // The editor around this page: told when the slide is drawn (it shows the slide's picture until then), and
      // heard when a presentation loaded ahead is shown.
      if (waiting) window.addEventListener("message", (event) => {
        const data = window.SlideSanitize.fromOurs(event, [window.parent]) && parsed(event);
        if (!data || data.namespace !== "deck-single" || data.kind !== "go") return;
        window.Reveal.configure({ autoPlayMedia: autoPlay === undefined ? null : autoPlay });
        window.focus();
      });
      tell(window.parent, { namespace: "deck-single", kind: "ready" });
    }
    root.classList.add("deck-ready");
    window.deckReadyAt = performance.now();
  }

  start();
})();
