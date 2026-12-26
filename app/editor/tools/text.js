// tools/text.js: a text's tools, the row's Style, Paragraph, Size, Colour and Clear groups: bold, italic, underline,
// strikethrough, all caps, a link, a citation, lists and their marks and levels, alignment across and down, spacing,
// the font, the size, the colours, the text style and Clear formatting. What a button writes is meant to read well in
// the file: sizes, colours and fonts are classes of the theme's scale and palette (size-l, tone-accent, font-mono).
// The words themselves are editor/text.js's; the font list editor/fontpick.js's.
(() => {
  const host = window.SlideEditor.host;
  // What the selected thing shows: the text inside its wrapper (host.inner; a text of several, the wrapper). Its box look goes
  // on the text thing (host.textThing), an attribute to its side (attribute, host.attr).
  const chosen = () => host.selected && host.inner(host.selected);
  const { openMenu, isText, classOf, setClass, changed, ask, attribute, tagOf, tableChange, isLine } = window.SlideToolbar;
  // A new text box says "Click to add text", greyed and never presented; typing replaces it (RELAY, 2026-12-02). It has
  // room for a sentence, not only the placeholder's own width.
  window.SlideTools.type("text", { size: { w: 480 }, make: () => host.el("p", { "data-placeholder": "" }, "Click to add text") });
  // The theme's type scale, from small to large ("" is the theme's own size), its colour roles and its font roles.
  const SIZES = ["size-xs", "size-s", "", "size-l", "size-xl", "size-xxl"];
  const TONES = [["", "Text colour"], ["tone-accent", "Accent"], ["tone-muted", "Muted"], ["tone-alert", "Alert"], ["tone-ok", "Good"]];
  const FONTS = [["", "Body (the theme's text)"], ["font-heading", "Heading"], ["font-serif", "Serif"], ["font-mono", "Monospace"]];
  function step(list, d) {
    const el = chosen();
    if (!el) return;
    // Typing in a table's cell: its words chosen (all of them, none being chosen) a size larger or smaller (editor/text.js).
    const e = host.editing;
    if (e && (e.cell || e.inCell) && window.SlideText) {
      const sel = getSelection();
      if (!sel.rangeCount || sel.isCollapsed) host.chooseAll();
      window.SlideText.step(d);
      return;
    }
    // The words selected while typing, or a size of one's own: a step through the list of sizes (editor/text.js).
    if (window.SlideText && window.SlideText.step(d)) return;
    host.endText();
    // A size the slide had as a percentage (from before the scale) gives way to the scale.
    if (host.styleOf(el, "font-size")) host.setStyle(el, { "font-size": null });
    const k = SIZES.indexOf(classOf(el, SIZES));
    const next = SIZES[Math.max(0, Math.min(SIZES.length - 1, (k < 0 ? 2 : k) + d))];
    setClass(el, SIZES, next);
    changed(true);
  }
  // Line and paragraph spacing, indents (PowerPoint's Line Spacing and Paragraph): line-height on the thing selected (its
  // paragraphs follow it), the space before and after and the indents on each of its paragraphs and list items
  // (margin-top, margin-bottom, margin-left, text-indent in px: format/SPEC.md). "" the theme's.
  const LINES = [["", "The theme's"], ["1", "1.0"], ["1.15", "1.15"], ["1.5", "1.5"], ["2", "2.0"]];
  const SPACES = [["", "The theme's"], ["0px", "None"], ["6px", "6 px"], ["12px", "12 px"], ["24px", "24 px"]];
  const INDENTS = [["", "None"], ["first", "First line, 40 px"], ["hanging", "Hanging, 40 px"], ["left", "Whole paragraph, 40 px"]];
  const paragraphsOf = (el) => (/^(p|h[1-6]|li)$/.test(el.localName) ? [el] : [...el.querySelectorAll(":scope > :is(p, h1, h2, h3, h4), li")]);
  const spacingNow = (el, prop) => { const seen = new Set(paragraphsOf(el).map((p) => host.styleOf(p, prop))); return seen.size === 1 ? [...seen][0] : null; };
  function indentNow(el) {
    const at = paragraphsOf(el)[0];
    if (!at) return "";
    const left = host.styleOf(at, "margin-left"), first = host.styleOf(at, "text-indent");
    return first === "40px" && !left ? "first" : first === "-40px" && left === "40px" ? "hanging" : left === "40px" && !first ? "left" : !left && !first ? "" : "own";
  }
  function setSpacing(el, what, value) {
    host.endText();
    if (what === "line") host.setStyle(el, { "line-height": value || null });
    else for (const p of paragraphsOf(el)) {
      if (what === "indent") host.setStyle(p, { "margin-left": value === "left" || value === "hanging" ? "40px" : null, "text-indent": value === "first" ? "40px" : value === "hanging" ? "-40px" : null });
      else host.setStyle(p, { [what === "before" ? "margin-top" : "margin-bottom"]: value || null });
    }
    host.commitSelect(el);
  }
  function spacingEntries(el = host && chosen()) {
    if (!el) return [];
    const line = host.styleOf(el, "line-height"), before = spacingNow(el, "margin-top"), after = spacingNow(el, "margin-bottom"), indent = indentNow(el);
    return [...LINES.map(([v, label]) => ({ id: "line-" + (v || "theme"), label: "Line spacing: " + label, radio: true, on: line === v, run: () => setSpacing(el, "line", v) })), "-",
      ...SPACES.map(([v, label]) => ({ id: "before-" + (v || "theme"), label: "Space before: " + label, radio: true, on: before === v, run: () => setSpacing(el, "before", v) })), "-",
      ...SPACES.map(([v, label]) => ({ id: "after-" + (v || "theme"), label: "Space after: " + label, radio: true, on: after === v, run: () => setSpacing(el, "after", v) })), "-",
      ...INDENTS.map(([v, label]) => ({ id: "indent-" + (v || "none"), label: "Indent: " + label, radio: true, on: indent === v, run: () => setSpacing(el, "indent", v) }))];
  }
  // A list's own marks (PowerPoint's Bullets and Numbering): a bullet of its own or none, on the list or on one item
  // (list-style-type in the style); a numbered list's letters or roman numbers (<ol type>) and its first number (start).
  const BULLETS = [["", "The theme's"], ["–", "– Dash"], ["■", "■ Square"], ["▸", "▸ Arrow"], ["✓", "✓ Tick"], ["★", "★ Star"], ["none", "None: no mark"]];
  const NUMBERS = [["", "1, 2, 3 (the theme's)"], ["a", "a, b, c"], ["A", "A, B, C"], ["i", "i, ii, iii"], ["I", "I, II, III"], ["none", "None: no number"]];
  function markOf(el) {
    const said = host.styleOf(el, "list-style-type").trim();
    if (said === "none") return "none";
    const quoted = said.match(/^(["'])(.*)\1$/);
    return quoted ? quoted[2].trim() : el.localName === "ol" ? el.getAttribute("type") || "" : "";
  }
  function setMark(el, value) {
    // (A list in a text typed in as one, a text thing's or a cell's, on the page: marked there and taken as a step, typing going on.)
    if (host.editing && host.editing.box && host.editing.live.contains(el)) { markIt(el, value); host.stepBox(); host.refresh(); return; }
    // (A table's cell's list, typed in: the mark set as a look of the cell, typing going on.)
    if (host.editing && host.editing.cell && host.editing.cell.contains(el)) { host.styleCell(() => markIt(el, value)); host.refresh(); return; }
    host.endText();
    markIt(el, value);
    host.commitSelect(el);
  }
  function markIt(el, value) {
    const list = el.localName === "li" ? null : el;
    if (list && list.localName === "ol" && value !== "none") {
      host.setStyle(list, { "list-style-type": null });
      for (const target of [list, host.liveOf(list)]) if (target) { if (value) target.setAttribute("type", value); else target.removeAttribute("type"); }
    } else {
      if (list && list.localName === "ol") for (const target of [list, host.liveOf(list)]) if (target) target.removeAttribute("type");
      host.setStyle(el, { "list-style-type": !value ? null : value === "none" ? "none" : `'${value} '` });
    }
    // A list's mark is every item's: the items' own go.
    if (list) for (const item of list.querySelectorAll(":scope > li")) if (host.styleOf(item, "list-style-type")) host.setStyle(item, { "list-style-type": null });
  }
  function startAt(el) {
    ask("Start numbering at (a whole number; empty for 1):", el.getAttribute("start") || "").then((said) => {
      if (said === null) return;
      const n = parseInt(said, 10);
      attribute("start", Number.isFinite(n) && n !== 1 ? String(n) : null, el);
    });
  }
  function markEntries(el = host && chosen()) {
    if (!el) return [];
    const numbered = (el.localName === "li" ? el.parentElement : el).localName === "ol", now = markOf(el);
    const list = (numbered && el.localName !== "li" ? NUMBERS : numbered ? NUMBERS.filter((n) => n[0] === "" || n[0] === "none") : BULLETS);
    return [...list.map(([v, label]) => ({ id: "mark-" + (v || "theme"), label, radio: true, on: now === v, run: () => setMark(el, v) })),
      ...(numbered && el.localName === "ol" ? ["-", { id: "mark-start", label: `Start at… (now ${el.getAttribute("start") || 1})`, run: () => startAt(el) }] : [])];
  }
  function align(side) {
    const el = chosen();
    if (!el) return;
    host.endText();
    host.setStyle(el, { "text-align": side === "left" ? null : side });
    changed(false);
  }
  // Bold, italic and links act on text being typed; with a text only selected, on all of it.
  function format(command) {
    if (window.SlideShapeTools.wordField()) { window.SlideShapeTools.wordField().format(command); return; } // (a shape's words being typed: tools/shape.js shapeText)
    if (command !== "createLink" && host.formatAll(command)) return; // all of a chosen box's text, the box left chosen
    if (!host.editing) {
      const shown = chosen() && host.liveOf(chosen());
      if (!shown || !host.startText(shown)) return;
      getSelection().selectAllChildren(shown);
    }
    host.format(command);
  }
  // A paragraph becomes a list (a point per line), a list a numbered list or paragraphs again.
  function retag(to) {
    const el = chosen();
    if (!el) return;
    host.endText();
    const made = document.createElement(to === "p" ? "p" : to);
    for (const name of ["class", "style"]) if (el.hasAttribute(name)) made.setAttribute(name, el.getAttribute(name));
    if (/^(ul|ol)$/.test(el.localName) && to !== "p") {
      made.append(...el.childNodes);
    } else if (/^(ul|ol)$/.test(el.localName)) {
      [...el.children].forEach((item, k) => { if (k) made.append(document.createElement("br")); made.append(...item.childNodes); });
    } else {
      const parts = [[]];
      for (const node of [...el.childNodes]) { if (node.localName === "br") parts.push([]); else parts[parts.length - 1].push(node); }
      for (const part of parts) { const item = document.createElement("li"); item.append(...part); made.append(item); }
    }
    el.replaceWith(made);
    host.commitSelect(made);
  }
  // Bullets and Numbering per paragraph in a text thing (host.relist: the paragraphs at the cursor, or all of a text thing
  // selected); anything else chosen retagged whole.
  function list(kind) {
    if (host.relist(kind)) return;
    const tag = chosen().localName;
    retag(tag === kind ? "p" : kind);
  }
  // Text styles (Benjamin, 2026-12-09; format SPEC 5): each kind of paragraph is its element, as the theme's styles
  // say. Picking one makes each paragraph chosen that element and clears its direct formatting: on the paragraph its
  // size, font, colour, weight, slant, capitals, spacing and alignment (style and classes; its place by hand stays);
  // on its words their size, colour and font (spans, <font>); bold, italic, underline, a highlight, links, maths and
  // code stay. One step, one Ctrl+Z. A list's points are Normal text (a point given another style leaves its list);
  // a table's cell typed in is restyled as a text thing is (setCellStyle).
  const TEXT_STYLES = [["normal", "Normal text", "p", ""], ["title", "Title", "h1", ""], ["subtitle", "Subtitle", "p", "subtitle"], ["heading", "Heading", "h2", ""],
    ["subheading", "Subheading", "h3", ""], ["small-heading", "Small heading", "h4", ""], ["quote", "Quote", "blockquote", ""], ["caption", "Caption", "p", "caption"]];
  const STYLED = /^(p|h[1-4]|blockquote|li)$/;
  const styleOfPara = (p) => (p.localName === "li" ? "normal" : p.localName === "p" ? (p.classList.contains("subtitle") ? "subtitle" : p.classList.contains("caption") ? "caption" : "normal")
    : (TEXT_STYLES.find((s) => s[2] === p.localName && !s[3]) || [])[0] || "");
  // The paragraphs a style goes to: the thing selected if it is one, a list's points, else a text thing's units (its
  // paragraphs, headings, quotes and points: host.unitsOf).
  const styleParas = (el) => (!el ? [] : STYLED.test(el.localName) ? [el] : /^(ul|ol)$/.test(el.localName) ? [...el.children].filter((kid) => kid.localName === "li")
    : host.textThing(el) ? host.unitsOf(el).filter((kid) => STYLED.test(kid.localName)) : []);
  const TEXT_PROPS = /^(font|font-[a-z-]+|color|line-height|letter-spacing|word-spacing|text-align|text-transform|text-indent|text-decoration[a-z-]*|margin(-[a-z]+)?|-webkit-text-[a-z-]+)$/;
  const PLAIN_CLASS = (name) => SIZES.includes(name) || name.startsWith("tone-") || name.startsWith("font-") || name === "subtitle" || name === "caption" || name === "left";
  function cleanWords(root) {
    for (const node of [...root.querySelectorAll("[style], [class], font")]) {
      if (node.closest(".katex, .katex-display, code, a[href]") && node.localName !== "a") continue; // (maths, code and links as they are)
      if (node.localName === "font") { node.replaceWith(...node.childNodes); continue; }
      if (node.hasAttribute("style")) {
        for (const prop of [...node.style]) if (/^(font-size|font-family|color|line-height|letter-spacing)$/.test(prop)) node.style.removeProperty(prop);
        if (!node.style.length) node.removeAttribute("style");
      }
      const classes = [...node.classList].filter((name) => !PLAIN_CLASS(name));
      if (classes.length) node.className = classes.join(" "); else node.removeAttribute("class");
      if (node.localName === "span" && !node.attributes.length) node.replaceWith(...node.childNodes);
    }
  }
  function restyle(p, key) {
    if (p.localName === "li" && key === "normal") return p; // (a point is Normal text already)
    const [, , tag, cls] = TEXT_STYLES.find((s) => s[0] === key);
    const made = document.createElement(tag);
    for (const a of p.attributes) {
      if (a.name === "class") {
        const keep = [...p.classList].filter((name) => !PLAIN_CLASS(name) && !/^level-[23]$/.test(name));
        if (keep.length) made.setAttribute("class", keep.join(" "));
      } else if (a.name === "style") {
        const probe = document.createElement("i");
        probe.setAttribute("style", a.value);
        for (const prop of [...probe.style]) if (TEXT_PROPS.test(prop)) probe.style.removeProperty(prop);
        if (probe.style.length) made.setAttribute("style", probe.getAttribute("style"));
      } else made.setAttribute(a.name, a.value);
    }
    if (cls) made.classList.add(cls);
    // A quote's paragraphs into one paragraph (a line break between), and back.
    const blocks = [...p.children].filter((kid) => /^(p|h[1-6])$/.test(kid.localName));
    if (blocks.length && blocks.length === p.children.length) blocks.forEach((b, k) => { if (k) made.append(document.createElement("br")); made.append(...b.childNodes); });
    else made.append(...p.childNodes);
    cleanWords(made);
    if (p.localName !== "li") { p.replaceWith(made); return made; }
    // (A point leaves its list, which splits there: the points after it a list of their own, as the list was.)
    const from = p.parentElement, after = [...from.children].slice([...from.children].indexOf(p) + 1);
    if (after.length) { const rest = from.cloneNode(false); rest.removeAttribute("id"); rest.append(...after); from.after(rest); }
    from.after(made);
    p.remove();
    if (!from.children.length) from.remove();
    return made;
  }
  function setTextStyle(key) {
    let el = chosen();
    if (!el) return;
    // While typing: the paragraphs the words selected (or the cursor) touch.
    let only = null;
    const live = host.editing && host.liveOf(el), sel = getSelection();
    if (live && sel.rangeCount && !STYLED.test(el.localName)) {
      const range = sel.getRangeAt(0), shown = (/^(ul|ol)$/.test(live.localName) ? [...live.children] : host.unitsOf(live)).filter((kid) => STYLED.test(kid.localName));
      only = shown.map((kid, k) => (range.intersectsNode(kid) ? k : -1)).filter((k) => k >= 0);
    }
    host.endText();
    el = chosen();
    const all = styleParas(el), targets = only && only.length ? only.map((k) => all[k]).filter(Boolean) : all;
    if (!targets.length) return;
    const made = targets.map((p) => restyle(p, key));
    host.commitSelect(targets.includes(el) ? made[targets.indexOf(el)] : el.isConnected === false || !el.parentNode ? made[0] : el);
  }
  function textStyleNow(el) {
    const seen = new Set(styleParas(el).map(styleOfPara));
    return seen.size === 1 ? [...seen][0] : seen.size ? "mixed" : "";
  }
  // Typing in a table's cell (typed in as a text box is): every style, written as in a text thing (Benjamin, 2026-12-10:
  // all styles are allowed in table cells). The paragraphs the cursor or the words chosen touch, else all of the cell's,
  // restyled on the page and taken into the file as one step; typing goes on. A cell that is one list is its points.
  const cellTyping = (c) => { const e = c.host.editing; return e && e.box && e.cell && !/^(ul|ol)$/.test(e.live.localName) ? e : null; };
  function cellParasAt(e) {
    const sel = getSelection(), range = sel.rangeCount ? sel.getRangeAt(0) : null;
    const units = host.unitsOf(e.live).filter((u) => STYLED.test(u.localName)), at = units.filter((u) => range && range.intersectsNode(u));
    return at.length ? at : units;
  }
  const cellStyleNow = (e) => { const seen = new Set(cellParasAt(e).map(styleOfPara)); return seen.size === 1 ? [...seen][0] : seen.size ? "mixed" : ""; };
  function setCellStyle(e, key) {
    const made = cellParasAt(e).map((p) => restyle(p, key));
    if (!made.length) return;
    const range = document.createRange(), sel = getSelection();
    range.selectNodeContents(made[made.length - 1]);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    host.takeNow();
    host.refresh();
  }
  // Cells of a table selected, not typed in (Benjamin, 2026-12-22: formatting on a range of cells): the style goes to
  // every paragraph of those cells, one step. A cell of bare words is one paragraph of Normal text, and a cell left with
  // one plain paragraph is its bare words again, as a cell typed in is left.
  const cellsPicked = (c) => wholeTable(c) && !!c.el && c.el.localName === "table" && !!window.SlideTables && !!window.SlideTables.range();
  const parasOf = (cell) => host.unitsOf(cell).filter((u) => STYLED.test(u.localName));
  const bareCell = (cell) => !cell.querySelector(":scope > :is(p, h1, h2, h3, h4, blockquote, ul, ol)");
  function cellsStyleNow(table) {
    const seen = new Set(window.SlideTables.cellsFor(table).flatMap((cell) => (bareCell(cell) ? (cell.textContent.trim() ? ["normal"] : []) : parasOf(cell).map(styleOfPara))));
    return seen.size === 1 ? [...seen][0] : seen.size ? "mixed" : "normal";
  }
  function setCellsStyle(table, key) {
    host.endText();
    for (const cell of window.SlideTables.cellsFor(table)) {
      if (bareCell(cell)) {
        if (key === "normal" || !cell.textContent.trim()) continue;
        const p = document.createElement("p");
        p.append(...cell.childNodes);
        cell.append(p);
        restyle(p, key);
        continue;
      }
      const made = parasOf(cell).map((p) => restyle(p, key));
      if (made.length === 1 && cell.children.length === 1 && made[0].localName === "p" && !made[0].attributes.length) made[0].replaceWith(...made[0].childNodes);
    }
    host.commitSelect(table);
  }
  // Each style as the slide draws it (Google Docs' style list): its font, weight, slant, capitals and colour read from a
  // probe of that element in the slide shown, so the theme's own CSS (its styles, the four levels) says it, not a table
  // here; its size in proportion to Normal text's, kept between 12 and 21 px so the menu stays a menu. A colour too
  // close to the menu's own background (a dark theme's white text on a light menu) is left out.
  const RGB = (c) => (String(c).match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  const lum = (c) => { const v = RGB(c).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return v.length < 3 ? 0 : 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  function styleLooks() {
    const into = document.querySelector(".reveal .slides section.present");
    if (!into) return {};
    const shade = host.el("div", { className: "edit-ui tb-menu", style: "position:fixed; left:-9999px; top:0" });
    document.body.append(shade);
    const menuBg = getComputedStyle(shade).backgroundColor;
    shade.remove();
    const probes = TEXT_STYLES.map(([key, , tag, cls]) => {
      const p = document.createElement(tag);
      if (cls) p.className = cls;
      p.textContent = "Ag";
      p.style.cssText = "position:absolute; visibility:hidden; pointer-events:none; left:0; top:0";
      into.append(p);
      return [key, p];
    });
    const read = Object.fromEntries(probes.map(([key, p]) => [key, getComputedStyle(p)]));
    const base = parseFloat(read.normal.fontSize) || 32;
    const out = {};
    for (const [key, cs] of Object.entries(read)) {
      const size = Math.max(12, Math.min(21, Math.round(13.5 * (parseFloat(cs.fontSize) || base) / base)));
      out[key] = { fontFamily: cs.fontFamily, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, textTransform: cs.textTransform, fontSize: size + "px",
        ...(contrast(cs.color, menuBg) >= 3 ? { color: cs.color } : {}) };
    }
    probes.forEach(([, p]) => p.remove());
    return out;
  }
  const textStyleEntries = (el, cell, cells) => {
    const now = cells ? cellsStyleNow(el) : cell ? cellStyleNow(cell) : textStyleNow(el), looks = styleLooks();
    return TEXT_STYLES.map(([key, label]) => ({ id: "style-" + key, label, radio: true, on: now === key, look: looks[key], run: () => (cells ? setCellsStyle(el, key) : cell ? setCellStyle(cell, key) : setTextStyle(key)) }));
  };
  function clear() {
    const el = chosen(), e = host.editing;
    if (e && (e.cell || e.inCell)) {
      // Typing in a table's cell: the words chosen (else all of the cell's) plain, the cell's own size, colour, font and
      // alignment gone; its fill and borders (the table's Cells tools) kept.
      const sel = getSelection();
      if (!sel.rangeCount || sel.isCollapsed) host.chooseAll();
      document.execCommand("removeFormat");
      host.styleCell((cell) => { setClass(cell, [...SIZES, ...TONES.map((t) => t[0]), ...FONTS.map((f) => f[0])], ""); host.setStyle(cell, { "font-size": null, "text-align": null, color: null, "font-family": null }); });
      host.refresh();
      return;
    }
    if (host.editing) document.execCommand("removeFormat");
    host.endText();
    // (A font of its own on some of its words goes too: Clear formatting leaves the text in the theme's font.)
    for (const x of el.querySelectorAll('span[style*="font-family"], span[class*="font-"]')) {
      x.style.removeProperty("font-family");
      x.classList.remove(...FONTS.map((f) => f[0]).filter(Boolean));
      if (!x.getAttribute("style")) x.removeAttribute("style");
      if (!x.classList.length) x.removeAttribute("class");
      if (!x.attributes.length) x.replaceWith(...x.childNodes);
    }
    setClass(el, [...SIZES, ...TONES.map((t) => t[0]), ...FONTS.map((f) => f[0])], "");
    host.setStyle(el, { "font-size": null, "text-align": null, color: null, "font-family": null });
    changed(true);
  }
  // Align text vertically (PowerPoint's Align Text: Top, Middle, Bottom), where the text sits when its box is taller:
  // a text box's data-valign (top without it; a paragraph or list of the slide's own is put in a text box first, the
  // format's rule), a shape's data-valign (middle without it, as PowerPoint's shapes), every cell of a table by its
  // vertical-align (top without it: the theme's baseline, which looks as top, as PowerPoint's tables). One button, as
  // PowerPoint's Align Text in its Paragraph group: its icon the setting now, its menu Top, Middle, Bottom with that
  // one ticked (Format → Align text vertically the same); one commit, one Ctrl+Z.
  const VALIGNS = [["top", "Top", "vTop"], ["middle", "Middle", "vMiddle"], ["bottom", "Bottom", "vBottom"]];
  function valignOf(el) {
    if (!el) return "";
    if (el.localName === "table") {
      // (The selected cells, editor/tables.js, else every cell.)
      const cells = window.SlideTables ? window.SlideTables.cellsFor(el) : [...el.querySelectorAll("td, th")];
      const all = new Set(cells.map((c) => host.styleOf(c, "vertical-align") || "top"));
      return all.size === 1 ? [...all][0] : ""; // (mixed: none lit)
    }
    if (el.localName === "svg") return el.getAttribute("data-valign") || "middle";
    return host.attr(el, "data-valign") || "top";
  }
  // The menu's entries for what is selected (none where it does not apply).
  function valignEntries(el = host && chosen()) {
    const c = window.SlideTools.ctx(), kind = c.kind;
    const can = el && (kind === "shape" || kind === "table" || c.cell || (isText(kind) && host.textThing(el) && !isHeading(el)));
    if (!can) return [];
    const now = valignOf(el);
    return VALIGNS.map(([v, label, icon]) => ({ id: "valign-" + v, label, icon, radio: true, on: now === v, run: () => setValign(v) }));
  }
  // (A heading takes a box's look but not Align text: the layout decides its height, data-valign is the text box's alone.)
  const isHeading = (el) => !!el && /^h[1-4]$/.test(el.localName);
  function setValign(v) {
    host.endText();
    const el = chosen();
    if (!el) return;
    if (el.localName === "table") {
      for (const c of (window.SlideTables ? window.SlideTables.cellsFor(el) : [...el.querySelectorAll("td, th")])) host.setStyle(c, { "vertical-align": v === "top" ? null : v });
      host.commitSelect(el);
      return;
    }
    if (el.localName === "svg") {
      if (v === "middle") el.removeAttribute("data-valign"); else el.setAttribute("data-valign", v);
      host.commitSelect(el);
      return;
    }
    if ((host.attr(el, "data-valign") || "top") === v) return;
    const box = !isHeading(el) && host.textThing(el);
    if (!box) return;
    if (v === "top") box.removeAttribute("data-valign"); else box.setAttribute("data-valign", v);
    host.commitSelect(box);
  }
  // The font a text is drawn in now (the first of its family list), for the font box.
  function fontNow(el) {
    const shown = el && host.liveOf(el);
    const first = shown ? (getComputedStyle(shown).fontFamily || "").split(",")[0].trim().replace(/^["']|["']$/g, "") : "";
    return first || "Font";
  }
  const textAt = () => (window.SlideText ? window.SlideText.state() : {});
  const ownSize = (c) => !!c.host.editing || (!!c.el && /\d/.test(c.host.styleOf(c.el, "font-size") || ""));
  // A text typed in as one (a text thing's units, a cell's) or a text thing selected: the list at the cursor, or the one
  // list it is all of, null for none (host.listAt); undefined where that is not so (an element typed alone).
  const atList = (c) => c.host.listAt();
  const listy = (c) => /^(p|ul|ol)$/.test(tagOf(c)) || atList(c) !== undefined;
  // Typing in a table's cell (its text is text: c.cell, the one tools rule): the list at the cursor, else the list the cell holds, if any.
  const cellList = (c) => (c.cell ? (atList(c) !== undefined ? atList(c) : c.cell.querySelector(":scope > ul, :scope > ol")) : null);
  const listTag = (c) => (c.cell ? (cellList(c) || { localName: "" }).localName : atList(c) !== undefined ? (atList(c) || { localName: "p" }).localName : tagOf(c));
  const marksOn = (c) => cellList(c) || atList(c) || c.el;
  const textEl = (c) => (c.cell ? c.cell : c.el);
  // A table chosen whole, not typed in: the tools for part of a text's words are not for it (typing in a cell they are).
  const wholeTable = (c) => !!c && c.kind === "table" && !(c.host && c.host.editing);
  window.SlideTools.register([
    // Text: what is at the cursor, or true of all the text selected (editor/text.js), lit as in PowerPoint.
    // (A table chosen whole: never lit. Typing in one of its cells: lit by the words at the cursor, as in a text.)
    { id: "bold", name: "Bold", key: "text.bold", icon: "bold", type: "toggle", state: (c) => (c.kind === "table" && !c.host.editing ? {} : { on: !!textAt().bold }), run: () => format("bold") },
    { id: "italic", name: "Italic", key: "text.italic", icon: "italic", type: "toggle", state: (c) => (c.kind === "table" && !c.host.editing ? {} : { on: !!textAt().italic }), run: () => format("italic") },
    // (Underline, Strikethrough, Link and the colours: a table's while typing in one of its cells, not for the table chosen
    // whole. Underline, Strikethrough, Highlight and Text style also with cells of it selected: on those cells' words.)
    { id: "underline", name: "Underline", key: "text.underline", icon: "underline", type: "toggle", state: (c) => (cellsPicked(c) ? {} : wholeTable(c) ? null : { on: !!textAt().underline }), run: () => format("underline") },
    { id: "strike", name: "Strikethrough", key: "text.strikethrough", icon: "strike", type: "toggle", state: (c) => (cellsPicked(c) ? {} : wholeTable(c) ? null : { on: !!textAt().strike }), run: () => format("strikeThrough") },
    // All caps (PowerPoint's, in its Font dialog): drawn in capitals, the letters kept as typed (style text-transform,
    // format/SPEC.md). In Format → Text, not in the row (it would fold the row's Size at 1280 px), as PowerPoint keeps it.
    { id: "caps", name: "All caps", icon: "caps", type: "toggle", ppt: "All Caps", gs: "Capitalization",
      state: (c) => (window.SlideText && isText(c) ? { on: !!textAt().caps, tip: textAt().caps ? "All caps: on (click for the letters as typed)" : "All caps: drawn in capitals, the letters kept as typed" } : null),
      run: () => window.SlideText.apply({ caps: !textAt().caps }) },
    { id: "link", name: "Link", key: "text.link", icon: "link", type: "toggle", ppt: "Hyperlink", gs: "Insert link", state: (c) => (wholeTable(c) ? null : { on: !!textAt().link }), run: () => format("createLink") },
    { id: "cite", name: "Cite", tip: "Cite: a reference at the cursor (search your references, or add one)", icon: "reference", ppt: "Insert Citation", state: (c) => (c.host.editing && window.SlideCite ? {} : null), run: (c) => window.SlideCite.open(c.host) },
    { id: "bullets", name: "Bullets", icon: "bullets", type: "toggle", ppt: "Bullets", gs: "Bulleted list",
      state: (c) => ({ on: listTag(c) === "ul", enabled: c.cell ? !!(c.host.editing && c.host.editing.cell) : listy(c), tip: listTag(c) === "ul" ? "Bullets: on (click for plain text)" : "Bullets: a list with dots, a point per line" }),
      run: (c) => (c.cell ? c.host.cellList("ul") : list("ul")) },
    // A point's level in a list (PowerPoint's Decrease and Increase List Level): the point at the cursor or the points
    // selected while typing, every point of a list selected.
    { id: "level-out", name: "Decrease list level", key: "text.level-out", icon: "level-out", ppt: "Decrease List Level", gs: "Decrease indent", state: (c) => (/^(ul|ol|li)$/.test(listTag(c)) ? {} : null), run: (c) => c.host.listLevel(-1) },
    { id: "level-in", name: "Increase list level", key: "text.level-in", icon: "level-in", ppt: "Increase List Level", gs: "Increase indent", state: (c) => (/^(ul|ol|li)$/.test(listTag(c)) ? {} : null), run: (c) => c.host.listLevel(1) },
    // (A table chosen: the column's alignment; typing in one of its cells: that cell's.)
    ...[["left", "Align left", { key: "editor.align-left" }], ["center", "Centre", { key: "editor.align-center" }], ["right", "Align right", { key: "editor.align-right" }]].map(([side, name, key]) => ({
      id: "align-" + side, name, ...key, icon: side, type: "toggle", ppt: side === "center" ? "Center" : name, gs: side === "center" ? "Center align" : name,
      state: (c) => (c.kind === "table" ? { tip: { left: "Align the column left", center: "Centre the column", right: "Align the column right" }[side] }
        : { on: !!textEl(c) && (side === "left" ? !c.host.styleOf(textEl(c), "text-align") : c.host.styleOf(textEl(c), "text-align") === side),
          tip: c.cell ? { left: "Align the cell's text left", center: "Centre the cell's text", right: "Align the cell's text right" }[side] : undefined }),
      run: (c) => (c.kind === "table" ? tableChange("align-" + side)(c)
        : c.cell ? c.host.styleCell((cell) => c.host.setStyle(cell, { "text-align": side === "left" ? null : side })) : align(side)) })),
    // Align text vertically (PowerPoint's Align Text): its icon the setting now, its menu Top, Middle, Bottom.
    { id: "valign", name: "Align text vertically", icon: (s) => (VALIGNS.find((x) => s.value && s.value.startsWith(x[1])) || [, , "vMiddle"])[2], type: "choice", ppt: "Align Text", gs: "Vertical align",
      state: (c) => {
        if (/^(line|code|picture|video|group|multi)$/.test(c.kind)) return null;
        if (!c.el) return { enabled: false };
        const can = c.kind === "shape" || c.kind === "table" || !!c.cell || (!isHeading(c.el) && !!c.host.textThing(c.el));
        const every = (c.kind === "table" || !!c.cell) && !(window.SlideTables && window.SlideTables.range());
        const now = can ? valignOf(c.el) : "", said = now ? VALIGNS.find((x) => x[0] === now)[1] : "mixed";
        return { enabled: can, value: can ? said + (every ? ", every cell" : "") : "",
          tip: can ? `Align text${every ? " in every cell" : ""}: ${said} (top, middle or bottom: where the text sits when its box is taller)` : "Align text: top, middle or bottom (for text boxes, paragraphs and lists, shapes and tables)" };
      },
      options: (c) => valignEntries(c.el), run: (c, b) => openMenu(b, valignEntries(c.el)) },
    // Line and paragraph spacing, indents (PowerPoint's Line Spacing and Paragraph): a menu of the usual values.
    { id: "spacing", name: "Line and paragraph spacing", icon: "spacing", type: "choice", ppt: "Line Spacing", gs: "Line & paragraph spacing",
      state: (c) => (!isText(c) || c.cell ? null : !c.el ? { enabled: false }
        : { tip: `Line and paragraph spacing: line ${c.host.styleOf(c.el, "line-height") || "the theme's"}; the space before and after a paragraph, and its indent` }),
      options: (c) => spacingEntries(c.el), run: (c, b) => openMenu(b, spacingEntries(c.el)) },
    // The font box (PowerPoint's and Google Slides' font family): the font at the cursor ("Several" for words in more
    // than one), and the one font list (editor/fontpick.js): the theme's, this presentation's, the library's, yours, the
    // tool's, More fonts…. The row's box, Format → Colour and font and the floating toolbar's Aa all open it.
    { id: "font-family", name: "Font", icon: "font", type: "choice", ppt: ["Font", "Font Face"], gs: "Font", text: (s) => s.value || "Font",
      state: (c) => {
        if (!window.SlideFontPick || !(isText(c) || c.kind === "multi" || c.kind === "shape" && !isLine(c))) return null;
        const at = c.kind === "shape" ? { font: fontNow(c.el) } : textAt(), said = at.fontMixed ? "Several" : at.font || fontNow(textEl(c));
        return { value: said, tip: `Font: ${said} (the theme's, or one of its own for the words selected or the whole text)` };
      },
      options: (c) => window.SlideFontPick.entries(window.SlideFontPick.forSelection(c)),
      run: (c, b) => openMenu(b, window.SlideFontPick.entries(window.SlideFontPick.forSelection(c))) },
    { id: "smaller", name: "Smaller", key: "editor.smaller", icon: "smaller", ppt: "Decrease Font Size", gs: "Decrease font size",
      state: (c) => ({ enabled: !isText(c) || ownSize(c) || SIZES.indexOf(classOf(c.el, SIZES)) !== 0,
        tip: isText(c) && ownSize(c) ? "Smaller: the next size down" : "Smaller (a step of the theme's sizes)" }), run: () => step(SIZES, -1) },
    // The size box: the size in points, typed or chosen (the theme's sizes, then a list), as PowerPoint's and Google Slides'.
    { id: "size", name: "Font size", icon: "larger", type: "widget", ppt: "Font Size", gs: "Font size", text: (s) => s.value || "",
      state: () => { if (!window.SlideText) return null; const at = textAt(); return { value: at.size ? String(at.size) + (at.mixed ? "+" : "") : "" }; },
      widget: () => window.SlideText.sizeBox((b) => openMenu(b, window.SlideText.sizeEntries())), run: (c, b) => openMenu(b, window.SlideText.sizeEntries()) },
    { id: "larger", name: "Larger", key: "editor.larger", icon: "larger", ppt: "Increase Font Size", gs: "Increase font size",
      state: (c) => ({ enabled: !isText(c) || ownSize(c) || SIZES.indexOf(classOf(c.el, SIZES)) !== SIZES.length - 1,
        tip: isText(c) && ownSize(c) ? "Larger: the next size up" : "Larger (a step of the theme's sizes)" }), run: () => step(SIZES, 1) },
    // Colour and highlight (editor/text.js): on the words selected while typing, else on all of the text.
    { id: "colour", name: "Text colour", icon: "colour", type: "colour", ppt: "Font Color", gs: "Text color", state: (c) => (wholeTable(c) ? null : {}),
      run: (c, b) => (window.SlideShapeTools.wordField() ? window.SlideShapeTools.wordField().colour(b) : window.SlideText ? window.SlideText.picker(b, "text") : openMenu(b, TONES.map(([name, label]) => ({
        label, swatch: "tone " + (name || "tone-text"), on: classOf(c.el, TONES.map((t) => t[0])) === name, run: () => { host.endText(); setClass(c.el, TONES.map((t) => t[0]), name); changed(true); } })))) },
    { id: "text-highlight", name: "Highlight colour", icon: "marker", type: "colour", ppt: "Text Highlight Color", gs: "Highlight color", state: (c) => (window.SlideText && (!wholeTable(c) || cellsPicked(c)) ? {} : null), run: (c, b) => window.SlideText.picker(b, "highlight") },
    { id: "numbered", name: "Numbering", icon: "numbered", type: "toggle", ppt: "Numbering", gs: "Numbered list",
      state: (c) => ({ on: listTag(c) === "ol", enabled: c.cell ? !!(c.host.editing && c.host.editing.cell) : listy(c), tip: listTag(c) === "ol" ? "Numbering: on (click for plain text)" : "Numbering: a numbered list" }),
      run: (c) => (c.cell ? c.host.cellList("ol") : list("ol")) },
    // A list's own marks (PowerPoint's Bullets and Numbering ▸): a bullet or none, letters or roman numbers, the first number.
    { id: "list-marks", name: "Bullet and number style", icon: "marks", type: "choice", ppt: "Bullets and Numbering", gs: "Bulleted list menu",
      state: (c) => (/^(ul|ol|li)$/.test(listTag(c)) ? { tip: `Bullet and number style: ${markOf(marksOn(c)) || "the theme's"} (a bullet of the list's own or none, letters or roman numbers, the first number)` } : null),
      options: (c) => markEntries(marksOn(c)), run: (c, b) => openMenu(b, markEntries(marksOn(c))) },
    // The text style (the theme's Normal text, Title, Subtitle, Heading … : theme-panel.js); "Heading 1" etc. are
    // words to find it by (Search the menus), as Word's and Google Docs' names.
    // (Its box says the style now, as the font box says the font: "Several" for paragraphs in more than one.)
    { id: "text-style", name: "Text style", icon: "heading", type: "choice", text: (s) => s.value || "Text style",
      ppt: ["Styles", "Paragraph style", "Normal", "Title", "Subtitle", "Heading 1", "Heading 2", "Heading 3", "Heading 4", "Quote", "Caption"],
      gs: ["Styles", "Normal text", "Title", "Subtitle", "Heading 1", "Heading 2", "Heading 3", "Heading 4"],
      state: (c) => {
        // (Cells of a table selected: every style, on all their paragraphs.)
        if (cellsPicked(c)) {
          const now = cellsStyleNow(c.el), said = now === "mixed" ? "Several" : (TEXT_STYLES.find((s) => s[0] === now) || [, ""])[1];
          return { value: said, tip: `Text style: ${said} (the theme's look for this kind of paragraph, in the selected cells)` };
        }
        // (In a table's cell typed in: every style, the paragraphs at the cursor; a cell that is one list is its points.)
        if (c.cell) {
          const e = cellTyping(c);
          if (!e) return { enabled: false, why: "For a cell's paragraphs, while typing in it (a list's points are Normal text)." };
          const now = cellStyleNow(e), said = now === "mixed" ? "Several" : (TEXT_STYLES.find((s) => s[0] === now) || [, ""])[1];
          return { value: said, tip: `Text style: ${said} (the theme's look for this kind of paragraph, in this cell only)` };
        }
        if (!isText(c) || !c.el) return null;
        const paras = styleParas(c.el);
        // (A list's points are Normal text, a point given another style leaving its list.)
        if (!paras.length) return /^(ul|ol|li)$/.test(c.el.localName) || c.el.querySelector("ul, ol") ? null : { enabled: false, why: "For paragraphs and text boxes." };
        const now = textStyleNow(c.el), said = now === "mixed" ? "Several" : (TEXT_STYLES.find((s) => s[0] === now) || [, ""])[1];
        return { value: said, tip: `Text style: ${said} (the theme's look for this kind of paragraph; picking one clears the paragraph's own size, font, colour and spacing)` };
      },
      options: (c) => textStyleEntries(c.el, c.cell && cellTyping(c), cellsPicked(c)), run: (c, b) => openMenu(b, textStyleEntries(c.el, c.cell && cellTyping(c), cellsPicked(c))) },
    { id: "clear", name: "Clear formatting", icon: "clear", ppt: "Clear All Formatting", gs: "Clear formatting", state: (c) => ({ enabled: isText(c) }), run: clear },
  ]);
})();
