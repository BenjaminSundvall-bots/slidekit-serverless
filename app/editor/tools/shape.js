// tools/shape.js: a drawn shape's and a line's tools (editor/draw.js draws them), the row's Draw, Shape and Text groups,
// and the words inside a shape typed on the shape itself (shapeText: the tool, a double click and Enter or a letter on a
// selected shape, toolbar.js).
(() => {
  const host = window.SlideEditor.host;
  const { openMenu, toolButton, asTool, attribute, attributes, pickColour, isLine, floatEl } = window.SlideToolbar;
  // The words inside a shape, typed on the shape itself as in PowerPoint (Benjamin via RELAY, 2026-12-03; it was
  // a small window under the row): a field laid over the shape in the slide, in the label's size and colour, the
  // drawn words hidden meanwhile. Enter starts a new line; Esc, Ctrl+Enter or a click outside keeps what was typed
  // (the Esc rule), one step Ctrl+Z undoes. `typed`: a letter typed on the selected shape, which starts its
  // words anew (review item 10).
  // Part of the words may look different (2026-12-06): bold, italic, underline, strikethrough, a colour and a link, with
  // the text toolbar's own tools on a bar over the field and its keys; the file's data-text then holds the inline
  // elements a paragraph holds (deck.js runsOf), plain words when every part looks alike.
  const WORD_TOOLS = ["bold", "italic", "underline", "strike", "colour", "link"];
  const MARKED = /<(b|strong|i|em|u|s|a|span)(\s[^<>]*)?>/i; // (deck.js's: a data-text holding an element)
  let wordField = null; // the field open on a shape: { format(command), colour(anchor) }
  const escText = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // A run ({ text, bold, italic, underline, strike, colour, link }) as the format's inline elements.
  function runHtml(r) {
    let out = escText(r.text);
    if (r.colour) out = r.colour.startsWith("#") ? `<span style="color:${r.colour}">${out}</span>` : `<span class="tone-${r.colour}">${out}</span>`;
    for (const [on, tag] of [[r.strike, "s"], [r.underline, "u"], [r.italic, "i"], [r.bold, "b"]]) if (on) out = `<${tag}>${out}</${tag}>`;
    return r.link ? `<a href="${escText(r.link).replace(/"/g, "&quot;")}">${out}</a>` : out;
  }
  const hexOf = (rgb) => "#" + (rgb.match(/\d+/g) || [0, 0, 0]).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
  // The field's words as the file says them: { text: data-text, weight: "normal" when not every word is bold, else "" }.
  function wordsFrom(root) {
    const items = [];
    const runAt = (t) => {
      const el = t.parentElement, cs = getComputedStyle(el);
      const up = (sel) => { const x = el.closest(sel); return x && x !== root && root.contains(x) ? x : null; };
      let colour = "";
      for (let x = el; x && x !== root; x = x.parentElement) {
        const tone = [...x.classList].find((name) => name.startsWith("tone-"));
        if (tone) { colour = tone.slice(5); break; }
        if (x.style.color || (x.localName === "font" && x.getAttribute("color"))) { colour = hexOf(cs.color); break; }
      }
      const a = up("a[href]");
      return { text: t.data.replace(/ /g, " ").replace(/\|/g, "/"), bold: Number(cs.fontWeight) >= 600, italic: cs.fontStyle === "italic",
        underline: !!up("u"), strike: !!up("s, strike, del"), colour, link: a ? a.getAttribute("href") : "" };
    };
    const walk = (node) => {
      for (const kid of node.childNodes) {
        if (kid.nodeType === 3) { if (kid.data) items.push(runAt(kid)); continue; }
        if (kid.nodeType !== 1) continue;
        if (kid.localName === "br") { items.push("\n"); continue; }
        const block = /^(div|p)$/.test(kid.localName);
        if (block && items.length && items[items.length - 1] !== "\n") items.push("\n");
        walk(kid);
        if (block && items.length && items[items.length - 1] !== "\n") items.push("\n");
      }
    };
    walk(root);
    const lines = [[]];
    for (const item of items) if (item === "\n") lines.push([]); else lines[lines.length - 1].push(item);
    for (const line of lines) { // (each line without the spaces at its end)
      while (line.length && !line[line.length - 1].text.trimEnd()) line.pop();
      if (line.length) line[line.length - 1] = { ...line[line.length - 1], text: line[line.length - 1].text.trimEnd() };
    }
    while (lines.length && !lines[lines.length - 1].length) lines.pop();
    const all = lines.flat().filter((r) => r.text.trim()), allBold = all.every((r) => r.bold);
    // (Plain words that would read as an element, "<b>" typed, are written as words inside a <span>.)
    const plain = allBold && all.every((r) => !r.italic && !r.underline && !r.strike && !r.colour && !r.link && !MARKED.test(r.text));
    const same = (a, b) => ["bold", "italic", "underline", "strike", "colour", "link"].every((k) => (allBold && k === "bold") || a[k] === b[k]);
    const text = lines.map((line) => {
      if (plain) return line.map((r) => r.text).join("");
      const merged = [];
      for (const r of line) if (merged.length && same(merged[merged.length - 1], r)) merged[merged.length - 1].text += r.text; else merged.push({ ...r, bold: !allBold && r.bold });
      const made = merged.map(runHtml).join("");
      return MARKED.test(made) || !/[&<>]/.test(made) ? made : `<span>${made}</span>`; // (a line is read alone: one without an element is plain words)
    }).join("|");
    return { text, weight: allBold ? "" : "normal" };
  }
  function shapeText(el, typed) {
    if (!el) return;
    host.endText();
    const shown = host.liveOf(el), section = shown && shown.closest("section");
    if (!section) return;
    const r = host.rectOf(shown), label = shown.querySelector("text.label"), look = label ? getComputedStyle(label) : null;
    const words = host.el("div", { className: "tb-shape-words", contentEditable: "true", spellcheck: true });
    words.setAttribute("role", "textbox");
    words.setAttribute("aria-multiline", "true");
    words.setAttribute("aria-label", "Text in the shape: Enter for a new line, Esc when done");
    const onLine = window.SlideDraw.isLine(el.getAttribute("data-shape") || "");
    const field = host.el("div", { className: "edit-ui tb-shape-text" + (onLine ? " tb-line-text" : "") }, words);
    const size = parseFloat(el.getAttribute("data-size")) || (onLine ? 24 : 28);
    if (onLine) {
      // A line's words: a field centred on the middle of the line, as wide as a short phrase and four lines tall
      // (centred, so its words stay where they will be drawn).
      const mid = window.SlideShapes.lineMiddle(el), W = Math.max(260, size * 12), H = size * 1.2 * 4 + 8;
      Object.assign(field.style, { left: r.x + mid.x - W / 2 + "px", top: r.y + mid.y - H / 2 + "px", width: W + "px", height: H + "px", fontSize: size + "px" });
    } else Object.assign(field.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px", fontSize: size + "px" });
    if (look) Object.assign(field.style, { color: look.fill, fontFamily: look.fontFamily });
    words.style.fontWeight = el.getAttribute("data-weight") === "normal" ? "400" : "600"; // (the words' own weight, drawn or not yet: deck.css's label)
    // The words as typed: a line a <div>, each part in its own look (bold, italic, underline, strikethrough, colour, link).
    const was = el.getAttribute("data-text") || "";
    if (was) words.innerHTML = was.split("|").map((line) => `<div>${window.SlideShapes.runsOf(line).map(runHtml).join("") || "<br>"}</div>`).join("");
    // A few of the text tools, over the field: bold, italic, underline, strikethrough, colour and link, the row's own.
    const bar = host.el("div", { className: "edit-ui tb-shape-bar" });
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "The words' look");
    const c = { ...window.SlideTools.ctx(), kind: "text" };
    bar.append(...WORD_TOOLS.map((id) => toolButton(asTool(window.SlideTools.get(id), c))));
    if (label) label.style.visibility = "hidden";
    let open = true;
    const close = () => {
      if (!open) return;
      open = false;
      field.remove();
      bar.remove();
      wordField = null;
      if (label) label.style.visibility = "";
      document.removeEventListener("pointerdown", outside, true);
    };
    const keep = () => {
      if (!open) return;
      const made = wordsFrom(words);
      close();
      if (made.text === before.text && made.weight === before.weight) return;
      for (const target of [el, host.liveOf(el)]) if (target) { if (made.weight) target.setAttribute("data-weight", made.weight); else target.removeAttribute("data-weight"); }
      attribute("data-text", made.text || null, el);
    };
    // B, I, U, S and a link on the words selected (Ctrl+B and the rest as in a text box); a colour from the picker.
    const run = (command) => {
      words.focus({ preventScroll: true });
      if (command !== "createLink") { document.execCommand("styleWithCSS", false, false); document.execCommand(command); return; }
      const range = getSelection().rangeCount ? getSelection().getRangeAt(0).cloneRange() : null;
      const a = range && (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement).closest("a[href]");
      window.SlideAsk.text("Link address (empty removes the link)", a ? a.getAttribute("href") : "", "Address").then((address) => {
        if (address === null || !open) return;
        words.focus({ preventScroll: true });
        if (range) { getSelection().removeAllRanges(); getSelection().addRange(range); }
        document.execCommand(address ? "createLink" : "unlink", false, address && !/^[a-z][a-z0-9+.-]*:|^[#/]/i.test(address) ? "https://" + address : address);
      });
    };
    const colour = (anchor) => {
      const range = getSelection().rangeCount ? getSelection().getRangeAt(0).cloneRange() : null;
      window.SlideColour.open(anchor, { title: "Text colour", value: null, defaultLabel: "Default", keepFocus: true,
        pick(v) {
          if (!open || !range) return;
          words.focus({ preventScroll: true });
          getSelection().removeAllRanges();
          getSelection().addRange(range);
          // (The browser marks the words with <font color>; a colour of its own finds them, each made the format's span.)
          document.execCommand("styleWithCSS", false, false);
          document.execCommand("foreColor", false, "#010203");
          for (const font of words.querySelectorAll("font[color]")) {
            if (!/^#?010203$/i.test(font.getAttribute("color"))) continue;
            const span = document.createElement("span");
            if (v.kind === "role") span.className = "tone-" + v.role; else if (v.kind === "hex") span.style.color = v.hex;
            span.append(...font.childNodes);
            if (v.kind === "default") font.replaceWith(...span.childNodes); else font.replaceWith(span);
          }
        } });
    };
    wordField = { format: run, colour };
    if (floatEl()) floatEl().hidden = true;
    words.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) { event.preventDefault(); keep(); return; }
      const keys = window.SlideCore.keys;
      const command = [["text.bold", "bold"], ["text.italic", "italic"], ["text.underline", "underline"], ["text.strikethrough", "strikeThrough"], ["text.link", "createLink"]].find(([action]) => keys.is(event, action));
      if (command) { event.preventDefault(); run(command[1]); }
    });
    // (A click on the bar, the colour picker or the link's question keeps the field open.)
    const outside = (event) => { if (!field.contains(event.target) && !bar.contains(event.target) && !event.target.closest(".cp-picker, .ask-dialog")) keep(); };
    document.addEventListener("pointerdown", outside, true);
    section.append(field);
    const before = wordsFrom(words); // (as the file would have them before any typing: no step when nothing changed)
    document.body.append(bar);
    const placed = field.getBoundingClientRect();
    Object.assign(bar.style, { left: Math.max(4, placed.left) + "px", top: Math.max(4, placed.top - 46) + "px" });
    words.focus();
    const range = document.createRange();
    if (typed) { words.textContent = typed; range.selectNodeContents(words); range.collapse(false); } // (what was typed replaces the words, PowerPoint's way; Esc keeps it)
    else range.selectNodeContents(words);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
  const shapeData = (c, name) => (c.el && c.el.getAttribute("data-" + name)) || "";
  // A shape's gradient as the tools change it: its stops (the middle ones kept), first and last colour, way.
  const gradientNow = (c) => {
    const g = window.SlideShapes && window.SlideShapes.gradientOf(shapeData(c, "gradient"));
    return g && { stops: g.stops, first: g.stops[0].colour, last: g.stops[g.stops.length - 1].colour, angle: g.angle, radial: g.radial };
  };
  function gradientText({ stops, first, last, angle = 180, radial = false }) {
    const all = stops && stops.length > 1 ? stops.map((s, k) => ({ ...s, colour: k === 0 ? first : k === stops.length - 1 ? last : s.colour })) : [{ at: 0, colour: first }, { at: 1, colour: last }];
    return [radial ? "radial" : `${Math.round(angle * 10) / 10}deg`, ...all.map((s) => `${s.colour} ${Math.round(s.at * 1000) / 10}%`)].join(", ");
  }
  const GRADIENT_WAYS = [["Down", 180, false], ["Across", 90, false], ["Corner to corner", 135, false], ["From the middle", 180, true]];
  const gradientWay = (c) => {
    const g = gradientNow(c), way = g && GRADIENT_WAYS.find(([, a, r]) => r === g.radial && (r || Math.abs(a - g.angle) < 0.5));
    return !g ? "None" : way ? way[0] : `${g.angle}°`;
  };
  // A picture chosen and stored in the slide's folder becomes the selected shape's fill (data-picture, over a gradient:
  // one step). (The selection is held: the file dialog may take a while.)
  const pictureFill = () => {
    const el = host.selected;
    host.pickFile("image/*", async (blob) => {
      const path = await host.uploadAs(blob);
      if (path && el) attributes([["data-picture", /\s/.test(path) ? `url('${path}')` : `url(${path})`], ["data-gradient", null]], el);
    });
  };
  window.SlideTools.register([
    // Drawn shapes and lines (editor/draw.js): colours of the theme's palette, or any colour by hand; widths, dashes,
    // corners; a shape's words; a line's arrowheads. Each a data attribute, from which the shape is drawn anew.
    // A shape's fill is a colour (the picker), a gradient (Gradient…, the Gradient tool's menu) or a picture (Picture…,
    // the Picture fill tool's): PowerPoint's Shape Fill. A colour chosen makes it a colour again.
    { id: "shape-fill", name: "Fill", tip: "Fill: a colour of the theme, none, any colour, a gradient or a picture", icon: "fillShape", type: "colour", ppt: "Shape Fill", gs: "Fill color", state: (c) => (isLine(c) ? null : {}),
      run: (c, b) => pickColour(b, { title: "Fill", now: shapeData(c, "fill"), none: "No fill", tool: "shape-fill",
        extras: [["Gradient…", () => openMenu(b, window.SlideTools.get("shape-gradient").options(c)), "Gradient: the fill going from its colour to a second one"],
          ["Picture…", () => pictureFill(), "Picture: a picture of your own filling the shape, cut to its outline"]],
        // (with a gradient, its first colour too; no fill takes the gradient away; a colour takes a picture away)
        write: (v) => { const g = gradientNow(c); attributes([["data-fill", v], ...(g ? [["data-gradient", v && v !== "none" ? gradientText({ ...g, first: v }) : null]] : []), ...(shapeData(c, "picture") ? [["data-picture", null]] : [])]); } }) },
    // A gradient (data-gradient): from the fill colour to a second one, down, across, corner to corner or from the
    // middle out (PowerPoint's Gradient fill, its Linear and Radial). The second colour from the picker.
    { id: "shape-gradient", name: "Gradient", tip: "Gradient: the fill going from its colour to a second one", icon: "gradient", type: "choice", ppt: "Gradient Fill", gs: "Gradient",
      state: (c) => (isLine(c) ? null : { value: gradientWay(c) }),
      options: (c) => {
        const g = gradientNow(c), way = gradientWay(c);
        const set = (angle, radial) => () => attributes([["data-gradient", gradientText({ stops: g && g.stops, first: shapeData(c, "fill") && shapeData(c, "fill") !== "none" ? shapeData(c, "fill") : "panel", last: g ? g.last : "background", angle, radial })],
          ...(shapeData(c, "fill") && shapeData(c, "fill") !== "none" ? [] : [["data-fill", "panel"]]), ...(shapeData(c, "picture") ? [["data-picture", null]] : [])]);
        return [{ id: "gradient-none", label: "None (one colour)", radio: true, on: !g, run: () => attribute("data-gradient", null) },
          ...GRADIENT_WAYS.map(([label, angle, radial]) => ({ id: "gradient-" + label.toLowerCase().replace(/\W+/g, "-"), label, radio: true, on: way === label, run: set(angle, radial) })),
          { id: "gradient-second", label: "Second colour…", run: () => pickColour(null, { title: "The gradient's second colour", now: g ? g.last : "background", tool: "shape-gradient",
            write: (v) => attributes([["data-gradient", v && v !== "none" ? gradientText({ first: shapeData(c, "fill") || "panel", angle: 180, ...g, last: v }) : null], ...(v && v !== "none" && shapeData(c, "picture") ? [["data-picture", null]] : [])]) }) }];
      },
      run: (c, b) => openMenu(b, window.SlideTools.get("shape-gradient").options(c)) },
    // A picture filling the shape (data-picture="url(<file>)", the file stored in the slide's folder as any picture):
    // it covers the shape, cut to its outline (PowerPoint's Picture fill). Only chosen here or from Fill ▸ Picture…: a
    // picture dropped on a selected shape is a picture of its own, as before.
    { id: "shape-picture", name: "Picture fill", tip: "Picture fill: a picture of your own filling the shape, cut to its outline", icon: "poster", type: "choice", ppt: "Picture Fill", gs: "Fill: Image",
      state: (c) => (isLine(c) ? null : { on: !!shapeData(c, "picture"), value: shapeData(c, "picture") ? "Picture" : "None" }),
      options: (c) => [{ id: "picture-fill-choose", label: shapeData(c, "picture") ? "Another picture…" : "Picture…", run: () => pictureFill() },
        { id: "picture-fill-none", label: "None (its colour again)", radio: true, on: !shapeData(c, "picture"), run: () => attribute("data-picture", null) }],
      run: (c, b) => openMenu(b, window.SlideTools.get("shape-picture").options(c)) },
    { id: "shape-stroke", name: "Outline colour", icon: "stroke", type: "colour", ppt: "Shape Outline", gs: "Border color", state: (c) => (isLine(c) ? { tip: "Line colour" } : {}),
      run: (c, b) => pickColour(b, { title: isLine(c) ? "Line colour" : "Outline colour", now: shapeData(c, "stroke"), none: isLine(c) ? false : "No outline", tool: "shape-stroke", write: (v) => attribute("data-stroke", v) }) },
    { id: "shape-width", name: "Weight", icon: "width", type: "choice", ppt: "Weight", gs: "Border weight", state: (c) => ({ value: `${shapeData(c, "width") || (isLine(c) ? 4 : 3)} px` }),
      options: (c) => [0, 1, 2, 3, 4, 6, 8, 12].filter((n) => n || !isLine(c)).map((n) => ({ id: "w" + n, label: n ? `${n} px` : "No outline", sample: { width: n, dash: n ? "" : "none" },
        on: Number(shapeData(c, "width") || (isLine(c) ? 4 : 3)) === n, run: () => attribute("data-width", n === (isLine(c) ? 4 : 3) ? null : String(n)) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("shape-width").options(c)) },
    { id: "shape-dash", name: "Dash", icon: "dash", type: "choice", ppt: "Dashes", gs: "Border dash",
      options: (c) => [["", "Solid"], ["dash", "Dashed"], ["dot", "Dotted"]].map(([v, label]) => ({ id: "dash-" + (v || "solid"), label, sample: { width: 2, dash: v }, on: shapeData(c, "dash") === v, run: () => attribute("data-dash", v || null) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("shape-dash").options(c)) },
    { id: "line-ends", name: "Arrowheads", icon: "ends", type: "choice", ppt: "Arrows", gs: "Line start / Line end", state: (c) => (isLine(c) ? {} : null),
      options: (c) => [["none", "None"], ["end", "At the end"], ["start", "At the start"], ["both", "At both ends"]].map(([v, label]) => ({ id: "ends-" + v, label,
        on: (shapeData(c, "ends") || (/arrow-line|elbow/.test(shapeData(c, "shape")) ? "end" : shapeData(c, "shape") === "arrow-both" ? "both" : "none")) === v, run: () => attribute("data-ends", v) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("line-ends").options(c)) },
    { id: "shape-corners", name: "Corners", icon: "corners", type: "choice", state: (c) => (!isLine(c) && /^(rect|rounded)$/.test(shapeData(c, "shape")) ? {} : null),
      options: (c) => [0, 6, 12, 18, 30].map((n) => ({ id: "r" + n, label: n ? `Rounded, ${n} px` : "Square", on: Number(shapeData(c, "radius") || (shapeData(c, "shape") === "rounded" ? 18 : 0)) === n, run: () => attribute("data-radius", String(n)) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("shape-corners").options(c)) },
    { id: "shape-text", name: "Text in the shape", keysSaid: "Enter", icon: "textInShape", ppt: "Edit Text",
      state: (c) => ({ tip: isLine(c) ? "Text on the line (double-click it too, or just type)" : "Text in the shape (double-click it too)" }), run: (c) => shapeText(c.el) },
    { id: "shape-kind", name: "Change the shape", icon: "shape", type: "choice", ppt: "Change Shape", state: (c) => (isLine(c) ? null : {}),
      options: (c) => window.SlideDraw.SHAPES.map(([k, label]) => ({ id: "kind-" + k, label, icon: "shape-" + k, on: shapeData(c, "shape") === k, run: () => attribute("data-shape", k) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("shape-kind").options(c), { columns: true }) },
  ]);
  // (A shape's words: the tool here, a second click on it, a double click on a line, whose single clicks take the line, and
  // Enter or a letter on either, toolbar.js.)
  const words = (c) => { if (!wordField) shapeText(c.el); };
  window.SlideTools.type("shape", { open: words });
  window.SlideTools.type("line", { double: words });
  window.SlideShapeTools = { shapeText, wordField: () => wordField };
})();
