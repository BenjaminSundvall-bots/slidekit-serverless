// painter.js: the format painter (review item 19), as PowerPoint's. The brush in the row's start (or Ctrl+Alt+C)
// copies the format of what is selected and is armed for one click: the next thing clicked on the slide gets that
// format, or, while typing in a text, the words selected next. A double click on the brush keeps it armed until Esc
// (or the brush again). Ctrl+Alt+Shift+V gives the format copied to what is selected now. Each paint is one step.
//
// What a format is, by kind (never the words, the place or the size of the box):
//   text     the size and colour classes (size-*, tone-*), its own colour, size, alignment, line height, weight,
//            slant and lines in its style, bold, italic, underline and strikethrough over the whole text, and a
//            text box's or heading's box: fill, border (colour, weight, dash), corners, padding, a box's vertical alignment;
//            a box's fill, border and corners go onto a shape and a shape's onto a text box or heading (a lone
//            paragraph put in a text box to take them; a double dash stays off shapes);
//   shape    fill, outline colour, width, dashes, corners, the words' colour, size and vertical alignment;
//   line     colour, width, dashes, arrowheads, the words' colour and size (a shape's outline goes on a line and back);
//   picture  opacity, rounded corners, shadow, border and filter in its style;
//   table    its size and banded rows.
window.SlidePainter = (() => {
  const host = () => window.SlideEditor && window.SlideEditor.host;
  const TEXT_STYLE = ["color", "font-size", "text-align", "line-height", "font-weight", "font-style", "text-decoration", "background-color"];
  const PICTURE_STYLE = ["opacity", "border-radius", "box-shadow", "border", "filter"];
  const SHAPE_DATA = ["fill", "stroke", "width", "dash", "radius", "color", "size", "valign"];
  const LINE_DATA = ["stroke", "width", "dash", "ends", "color", "size"];
  const OUTLINE = ["stroke", "width", "dash", "color", "size"]; // (what a shape and a line share)
  const BOX_DATA = ["fill", "stroke", "width", "dash", "radius", "pad", "valign"]; // (a text box's; a heading's without valign)
  const BOX_SHAPE = ["fill", "stroke", "width", "dash", "radius"]; // (what a text box's look and a shape's mean alike)
  const MARKS = [["bold", "b", "b, strong"], ["italic", "i", "i, em"], ["underline", "u", "u"], ["strike", "s", "s, strike, del"]];
  const COMMANDS = { bold: "bold", italic: "italic", underline: "underline", strike: "strikeThrough" };
  const LOOKS = /^(size|tone)-/;

  let look = null;   // the format copied
  let armed = null;  // { sticky } while the brush waits for a click
  const familyOf = (kind) => ({ text: "text", contents: "text", other: "text", shape: "shape", line: "line", picture: "picture", video: "picture", table: "table" })[kind] || null;
  // The selected thing's own type (tools.js: a table's cell typed in is the table's), or what is selected when it is no thing.
  const kindNow = () => { const now = window.SlideTools.selection(), own = now.chain.find((x) => x.thing); return own ? own.type : now.kind; };

  // The blocks whose own words carry bold and the rest: a list's items, a box's paragraphs, else the thing itself.
  const blocksOf = (el) => (el.matches("ul, ol") ? [...el.querySelectorAll("li")] : el.matches("div, blockquote, figure") ? [...el.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, figcaption")] : [el]);
  // (An item's own: not those of a list inside it, which is an item of its own.)
  const mine = (node, block) => block.localName !== "li" || node.closest("li") === block;
  const ownTexts = (block) => {
    const out = [], walk = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) { const t = walk.currentNode; if (t.nodeValue.trim() && mine(t.parentElement, block)) out.push(t); }
    return out;
  };
  // Whether every word of the thing has a mark (bold…), in the file.
  function marksOf(el) {
    const texts = blocksOf(el).flatMap(ownTexts), out = {};
    for (const [name, , alike] of MARKS) out[name] = texts.length > 0 && texts.every((t) => { for (let p = t.parentElement; p && p !== el.parentElement; p = p.parentElement) if (p.matches(alike)) return true; return false; });
    return out;
  }

  // ---------------------------------------------------------------- copying
  function copy() {
    // (what the thing shows, inside its wrapper; an attribute read from its side: host.attr)
    const h = host(), el = h && h.selected && h.inner(h.selected);
    if (!el || h.also.length) { if (h) h.toast(h.also.length ? "Select one thing to copy its format." : "Select something first: its format is what the brush copies."); return false; }
    const kind = kindNow(), family = familyOf(kind);
    if (!family) { h.toast("This has no format the brush copies (it works on text, shapes, lines, pictures and tables)."); return false; }
    const style = (props) => Object.fromEntries(props.map((p) => [p, h.styleOf(el, p) || null]));
    const data = (names) => Object.fromEntries(names.map((n) => [n, h.attr(el, "data-" + n)]));
    look = { family, from: h.selected };
    if (family === "text") {
      Object.assign(look, { classes: [...el.classList].filter((c) => LOOKS.test(c)), style: style(TEXT_STYLE), marks: marksOf(el), box: h.textThing(el) ? data(BOX_DATA) : null });
      // While typing, the words at the cursor give their own look (bold, a colour of their own…) as PowerPoint's brush does.
      if (h.editing && window.SlideText) {
        const st = window.SlideText.state(), node = getSelection().anchorNode, at = node && (node.nodeType === 1 ? node : node.parentElement);
        look.marks = { bold: !!st.bold, italic: !!st.italic, underline: !!st.underline, strike: !!st.strike };
        if (at && h.editing.live.contains(at)) {
          // The words' colour as given: a theme colour by its class (it follows the theme), one's own by its style, read
          // from the run they stand in (not the bold or link around them, which the theme draws in its own colour).
          let tone = null, colour = null, highlight = null;
          for (let x = at; x && x !== h.editing.live; x = x.parentElement) {
            if (!tone && !colour) {
              const cls = [...x.classList].find((c) => /^tone-/.test(c));
              if (cls) tone = cls; else if (x.style && x.style.color) colour = window.SlideText.hex(x.style.color) || x.style.color;
            }
            if (!highlight && x.localName === "mark") highlight = [...x.classList].find((c) => /^mark-/.test(c)) || window.SlideText.hex(getComputedStyle(x).backgroundColor);
          }
          look.run = { tone, colour, highlight };
        }
      }
    } else if (family === "shape") look.data = data(SHAPE_DATA);
    else if (family === "line") look.data = data(LINE_DATA);
    else if (family === "picture") { look.style = style(PICTURE_STYLE); look.data = data(["radius"]); } // (a picture's own corners)
    else if (family === "table") look.classes = [...el.classList].filter((c) => /^size-/.test(c) || c === "plain-rows");
    return true;
  }

  // ---------------------------------------------------------------- painting
  // (each on its side: a box look on the wrapper, a shape's on its <svg>: slidetext.js THINGS.sideOf)
  function setData(el, name, value) { el = window.SlideSource.THINGS.sideOf(el, "data-" + name); if (value === null || value === undefined || value === "") el.removeAttribute("data-" + name); else el.setAttribute("data-" + name, value); }
  function paintWhole(thing) {
    const h = host(), el = h.inner(thing), kind = kindNow(), family = familyOf(kind);
    const shapeLine = (family === "shape" || family === "line") && (look.family === "shape" || look.family === "line");
    const boxShape = (family === "text" && look.family === "shape") || (family === "shape" && look.family === "text");
    if (!family || (family !== look.family && !shapeLine && !boxShape)) {
      h.toast(`The format copied is a ${look.family}'s; it goes on ${look.family === "text" ? "texts" : look.family === "picture" ? "pictures and videos" : look.family + "s"}.`);
      return false;
    }
    if (boxShape) {
      // A box's fill, border and corners onto a shape, or a shape's onto a text box or heading (nothing else crosses).
      if (family === "shape") {
        if (!look.box || !BOX_SHAPE.some((n) => look.box[n])) { h.toast("The text copied has no box look (fill, border, corners) to give a shape."); return false; }
        for (const n of BOX_SHAPE) setData(el, n, n === "dash" && look.box[n] === "double" ? null : look.box[n]);
        h.commitSelect(el);
        return true;
      }
      const values = Object.fromEntries(BOX_SHAPE.map((n) => [n, look.data[n]]));
      const target = h.textThing(el);
      if (!target) { h.toast("This text cannot take a box's look: a text box, a paragraph or list of its own, or a heading can."); return false; }
      for (const n of BOX_SHAPE) setData(target, n, values[n]);
      h.commitSelect(target);
      return true;
    }
    if (family === "text") {
      el.classList.remove(...[...el.classList].filter((c) => LOOKS.test(c)));
      el.classList.add(...look.classes);
      if (!el.classList.length) el.removeAttribute("class");
      h.setStyle(el, look.style);
      // The words' own colour and size go (the whole takes the copied one), and bold and the rest as the copy has them.
      for (const x of [...el.querySelectorAll("span")]) { x.style.removeProperty("color"); x.style.removeProperty("font-size"); if (!x.getAttribute("style")) x.removeAttribute("style"); if (!x.attributes.length) x.replaceWith(...x.childNodes); }
      for (const block of blocksOf(el)) {
        for (const [name, tag, alike] of MARKS) {
          for (const m of [...block.querySelectorAll(alike)]) if (mine(m, block)) m.replaceWith(...m.childNodes);
          if (look.marks[name]) {
            const kids = [...block.childNodes].filter((n) => !(n.nodeType === 1 && /^(ul|ol)$/.test(n.localName)));
            if (!kids.some((n) => n.textContent.trim())) continue;
            const wrap = document.createElement(tag);
            kids[0].before(wrap);
            wrap.append(...kids);
          }
        }
        block.normalize();
      }
      if (look.run && look.run.tone) { el.classList.remove(...[...el.classList].filter((c) => /^tone-/.test(c))); el.classList.add(look.run.tone); }
      else if (look.run && look.run.colour) h.setStyle(el, { color: look.run.colour });
      // The box's look: onto a text box or heading, its text thing's wrapper (a heading takes no valign).
      if (look.box) {
        const target = h.textThing(el);
        if (target) for (const n of BOX_DATA) if (!(n === "valign" && /^h[1-4]$/.test(h.inner(target).localName))) setData(target, n, look.box[n]);
        if (target && target !== el) { h.commitSelect(target); return true; }
      }
    } else if (shapeLine && family !== look.family) {
      for (const n of OUTLINE) setData(el, n, look.data[n]);
    } else if (family === "shape" || family === "line") {
      for (const n of family === "shape" ? SHAPE_DATA : LINE_DATA) setData(el, n, look.data[n]);
    } else if (family === "picture") {
      h.setStyle(el, look.style);
      if (el.localName === "img") setData(el, "radius", (look.data || {}).radius);
    } else if (family === "table") {
      el.classList.remove(...[...el.classList].filter((c) => /^size-/.test(c) || c === "plain-rows"));
      el.classList.add(...look.classes);
      if (!el.classList.length) el.removeAttribute("class");
    }
    h.commitSelect(el);
    return true;
  }
  // The words selected while typing: bold, italic, underline, strikethrough, colour and highlight as copied.
  function paintWords() {
    const h = host();
    if (look.family !== "text") { h.toast("The format copied is not a text's: select a whole thing to give it that format."); return false; }
    const st = window.SlideText.state();
    for (const [name] of MARKS) if (!!st[name] !== !!look.marks[name]) h.format(COMMANDS[name]);
    // A theme colour stays a class (it follows the theme), one's own a colour.
    const tone = look.run ? look.run.tone : (look.classes || []).find((c) => /^tone-/.test(c));
    const colour = look.run ? look.run.colour : look.style && look.style.color;
    if (tone) window.SlideText.apply({ tone });
    else if (colour) window.SlideText.apply({ colour: window.SlideText.hex(colour) || colour });
    if (look.run && look.run.highlight) window.SlideText.apply({ highlight: look.run.highlight });
    h.takeNow();
    h.refresh();
    return true;
  }
  // The format copied, given to what is selected now (or the words selected while typing).
  function paste() {
    const h = host();
    if (!look) { h.toast("Copy a format first: select something and press the brush (or Ctrl+Alt+C)."); return false; }
    if (!h.selected || h.also.length) { h.toast("Select one thing to give it the format."); return false; }
    const r = h.editing && getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
    if (r && !r.collapsed && h.editing.live.contains(r.commonAncestorContainer)) return paintWords();
    if (h.editing) h.endText();
    return paintWhole(h.selected);
  }

  // ---------------------------------------------------------------- the brush
  function show() {
    document.documentElement.classList.toggle("edit-painting", !!armed);
    const b = document.querySelector('[data-tool="painter"]');
    if (b) { b.classList.toggle("on", !!armed); b.setAttribute("aria-pressed", String(!!armed)); }
  }
  function toggle(sticky) {
    const h = host();
    if (!h) return;
    if (armed && !sticky) { stop(); return; }
    if (!armed || h.selected !== (look && look.from)) { if (!copy()) return; }
    armed = { sticky: !!sticky };
    show();
    h.toast(sticky ? "Format copied: click each thing to give it this format; Esc stops." : "Format copied: click a thing to give it this format (Esc stops).");
  }
  function stop() { armed = null; show(); }
  // After a click on the slide (the editor has selected what was clicked, or the words are selected while typing).
  window.addEventListener("pointerup", (event) => {
    if (!armed || event.button !== 0 || !event.target.closest || !event.target.closest(".reveal .slides") || event.target.closest(".edit-ui")) return;
    setTimeout(() => {
      const h = host();
      if (!armed || !h || !h.selected) return;
      const r = h.editing && getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
      const done = r && !r.collapsed && h.editing.live.contains(r.commonAncestorContainer) ? paintWords() : h.selected === look.from && !h.editing ? false : (h.editing && h.endText(), h.selected ? paintWhole(h.selected) : false);
      if (done && !armed.sticky) stop();
    }, 0);
  });
  window.addEventListener("keydown", (event) => {
    const h = host(), keys = window.SlideCore && window.SlideCore.keys;
    if (!h || !keys || (event.target.closest && event.target.closest("input, textarea, select, .edit-ui, .ws-ui, .prefs-pop, .edit-code"))) return;
    if (armed && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); stop(); return; } // (one layer: the selection stays)
    if (keys.is(event, "editor.copy-format")) { event.preventDefault(); event.stopPropagation(); toggle(false); return; }
    if (keys.is(event, "editor.paste-format")) { event.preventDefault(); event.stopPropagation(); paste(); }
  }, true);
  return { toggle, stop, copy, paste, armed: () => !!armed, copied: () => !!look };
})();
