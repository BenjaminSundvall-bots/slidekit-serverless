// tools/box.js: a text box's look, the row's Box group (fill, border, corners, padding, a titled block, the way its
// lines run and its columns), its size mode (Box size), and a shadow and soft edges, which a shape and a picture take
// too. The box look's helpers live here once; boxCan, which the right-click menu asks too, stays in toolbar.js.
(() => {
  const host = window.SlideEditor.host;
  const { openMenu, attribute, pickColour, isLine, boxCan } = window.SlideToolbar;
  // The theme's palette roles a drawn shape may take (editor/draw.js), by the names people use.
  const ROLE_NAMES = [["accent", "Accent"], ["panel", "Panel"], ["background", "Background"], ["text", "Text"], ["heading", "Heading"],
    ["muted", "Muted"], ["alert", "Alert"], ["ok", "Good"]];
  // A text box's fill and padding (docs/TEXT-AND-LAYOUT.md §1, step 4): data-fill (a theme role or #rrggbb, none without
  // it) and data-pad (none, s, m, l; without it Automatic: m with a fill, none without, deck.css). As Align text, they go
  // on the box only, the text thing's wrapper (host.textThing); one commit, one Ctrl+Z.
  const PADS = [["", "Automatic", "medium with a fill, none without"], ["none", "None", ""], ["s", "Small", ""], ["m", "Medium", ""], ["l", "Large", ""]];
  function setBoxData(name, value) {
    host.endText();
    const el = host.selected;
    if (!el || (el.getAttribute(name) || null) === (value || null)) return;
    const box = host.textThing(el);
    if (!box) return;
    if (value) box.setAttribute(name, value); else box.removeAttribute(name);
    host.commitSelect(box);
  }
  // The box's fill in the colour picker: No fill (none in the file), the theme's colours, Custom, the grid.
  function boxFill(anchor, el = host && host.selected) {
    if (!boxCan(el)) return;
    const now = el.getAttribute("data-fill") || "";
    pickColour(anchor, { title: "Box fill", now: !now || now === "none" ? "none" : now, none: "No fill", defaultLabel: false, tool: "box-fill",
      write: (v) => setBoxData("data-fill", v === "none" ? null : v) });
  }
  // The box's border and corners (2026-12-04), as a shape's outline: data-stroke (a role, #rrggbb; none or without it no
  // border), data-width (px, 2 without it), data-dash (dash, dot, double; solid without it), data-radius (px; 10 without
  // it while there is a fill or a border). Several at once in one commit: a width or style chosen without a border gives
  // it the text's colour, and No border takes the width and style with it.
  const BORDER_WIDTHS = [1, 2, 3, 4, 6, 8];
  const BORDER_STYLES = [["none", "None"], ["", "Solid"], ["dash", "Dashed"], ["dot", "Dotted"], ["double", "Double"]];
  const RADII = [["", "Automatic (10 px with a fill or border)"], ["0", "Square"], ["6", "6 px"], ["18", "18 px"], ["30", "30 px"]];
  function setBoxAll(values) {
    host.endText();
    const el = host.selected;
    if (!el || Object.entries(values).every(([name, v]) => (el.getAttribute(name) || null) === (v || null))) return;
    const box = host.textThing(el);
    if (!box) return;
    for (const [name, v] of Object.entries(values)) if (v) box.setAttribute(name, v); else box.removeAttribute(name);
    host.commitSelect(box);
  }
  const bordered = (el) => !!el && !!el.getAttribute("data-stroke") && el.getAttribute("data-stroke") !== "none";
  function boxBorder(anchor, el = host && host.selected) {
    if (!boxCan(el)) return;
    const now = el.getAttribute("data-stroke") || "";
    pickColour(anchor, { title: "Border colour", now: !now || now === "none" ? "none" : now, none: "No border", defaultLabel: false, tool: "box-stroke",
      write: (v) => setBoxAll(v === "none" ? { "data-stroke": null, "data-width": null, "data-dash": null } : { "data-stroke": v }) });
  }
  function boxWidthEntries(el = host && host.selected) {
    if (!boxCan(el)) return [];
    const now = bordered(el) ? Number(el.getAttribute("data-width") || 2) : 0;
    return BORDER_WIDTHS.map((n) => ({ id: "box-width-" + n, label: `${n} px`, sample: { width: n }, radio: true, on: now === n,
      run: () => setBoxAll({ "data-width": n === 2 ? null : String(n), ...(bordered(el) ? {} : { "data-stroke": "text" }) }) }));
  }
  function boxDashEntries(el = host && host.selected) {
    if (!boxCan(el)) return [];
    const now = bordered(el) ? el.getAttribute("data-dash") || "" : "none";
    return BORDER_STYLES.map(([v, label]) => ({ id: "box-dash-" + (v || "solid"), label, sample: { width: 2, dash: v }, radio: true, on: now === v,
      run: () => setBoxAll(v === "none" ? { "data-stroke": null, "data-width": null, "data-dash": null } : { "data-dash": v || null, ...(bordered(el) ? {} : { "data-stroke": "text" }) }) }));
  }
  function boxRadiusEntries(el = host && host.selected) {
    if (!boxCan(el)) return [];
    const now = el.getAttribute("data-radius") || "";
    return RADII.map(([v, label]) => ({ id: "box-radius-" + (v || "auto"), label, radio: true, on: now === v, run: () => setBoxAll({ "data-radius": v || null }) }));
  }
  function boxPadEntries(el = host && host.selected) {
    if (!boxCan(el)) return [];
    const now = el.getAttribute("data-pad") || "";
    return PADS.map(([v, label, said]) => ({ id: "box-pad-" + (v || "auto"), label: said ? `${label} (${said})` : label, radio: true, on: now === v, run: () => setBoxData("data-pad", v || null) }));
  }
  // A titled block (the format's data-block, Beamer's block, alertblock, exampleblock): the box's first paragraph is its
  // title. Making one of a box of a single paragraph puts a title "Title" above it; None leaves the words as they are.
  const BLOCKS = [["", "None"], ["block", "Block"], ["alert", "Alert block"], ["example", "Example block"]];
  function blockEntries(el = host && host.selected) {
    if (!boxCan(el)) return [];
    const now = el.getAttribute("data-block") || "";
    return BLOCKS.map(([v, label]) => ({ id: "box-block-" + (v || "none"), label, radio: true, on: now === v, run: () => setBlock(v) }));
  }
  function setBlock(value) {
    host.endText();
    const el = host.selected;
    if (!el || (el.getAttribute("data-block") || "") === value) return;
    const box = host.textThing(el);
    if (!box) return;
    if (value && !box.hasAttribute("data-block") && box.children.length < 2) {
      const title = document.createElement("p");
      title.textContent = "Title";
      box.insertBefore(title, box.firstChild);
    }
    if (value) box.setAttribute("data-block", value); else box.removeAttribute("data-block");
    host.commitSelect(box);
  }
  // The way a text box's lines run (data-direction, PowerPoint's Text Direction) and its columns (data-columns, 2 or 3;
  // PowerPoint's Columns), 2026-12-06. Turning a box placed by hand from across keeps its place and gives it the turned
  // shape, its width and height swapped (a label 400 wide becomes 400 high), its size kept (data-fit fixed: the lines
  // run along its height); turning it back across swaps them again and lets it grow with its text. One commit, one Ctrl+Z.
  const DIRECTIONS = [["", "Across", "the usual"], ["down", "Turned down", "read from top to bottom"], ["up", "Turned up", "read from bottom to top"],
    ["vertical", "Vertical (East Asian)", "lines from right to left, Chinese, Japanese and Korean letters upright"], ["stacked", "Stacked letters", "one under another"]];
  const COLUMNS = [["", "One column"], ["2", "Two columns"], ["3", "Three columns"]];
  const byHand = (el) => /(^|;)\s*position\s*:\s*absolute/.test(el.getAttribute("style") || "");
  function directionEntries(el = host && host.selected) {
    if (!boxCan(el)) return [];
    const now = el.getAttribute("data-direction") || "";
    return DIRECTIONS.map(([v, label, said]) => ({ id: "text-direction-" + (v || "across"), label: `${label} (${said})`, radio: true, on: now === v, run: () => setDirection(v) }));
  }
  function setDirection(value) {
    host.endText();
    const el = host.selected;
    if (!el || (el.getAttribute("data-direction") || "") === value) return;
    const was = el.getAttribute("data-direction") || "", shown = host.liveOf(el), r = shown ? host.rectOf(shown) : null;
    const box = host.textThing(el);
    if (!box) return;
    if (value) box.setAttribute("data-direction", value); else box.removeAttribute("data-direction");
    if (byHand(box) && r && !was !== !value) {
      if (value) { // (its height kept inside the slide: a line as long as the slide is high at most)
        const top = parseFloat((box.getAttribute("style") || "").match(/(?:^|;)\s*top\s*:\s*(-?[\d.]+)px/)?.[1] || "0");
        host.setStyle(box, { width: Math.round(r.h) + "px", height: Math.round(Math.max(Math.min(r.w, host.H - top), Math.min(r.w, 120))) + "px" });
        box.setAttribute("data-fit", "fixed");
      } else {
        host.setStyle(box, { width: Math.round(r.h) + "px", height: null });
        box.removeAttribute("data-fit");
      }
    }
    host.commitSelect(box);
  }
  function columnEntries(el = host && host.selected) {
    if (!boxCan(el)) return [];
    const now = el.getAttribute("data-columns") || "";
    return COLUMNS.map(([v, label]) => ({ id: "text-columns-" + (v || "1"), label, radio: true, on: now === v, run: () => setBoxData("data-columns", v || null) }));
  }
  // The Box group's tools (registered below): each says its setting now.
  const roleSaid = (v) => (!v || v === "none" ? "none" : (ROLE_NAMES.find((r) => r[0] === v) || [, v])[1]);
  // (A box look is a text thing's, its wrapper's: a table cell's text, which has none, is not offered it.)
  const boxState = (said, tip, none) => (c) => {
    if (c.cell) return null;
    const can = boxCan(c.thing);
    if (!can) return { enabled: false, tip: none };
    const value = said(c.host.textThing(c.thing) || c.thing);
    return { value, tip: tip ? tip(value) : undefined };
  };
  function boxTools() {
    return [
      { id: "box-fill", name: "Box fill", icon: "fillShape", type: "colour", ppt: "Shape Fill", gs: "Fill color",
        state: boxState((el) => roleSaid(el.getAttribute("data-fill")), (v) => `Box fill: ${v} (a colour of the theme behind the text, none, or any colour)`, "Box fill: a colour behind a text box (for text boxes, paragraphs and lists)"),
        run: (c, b) => boxFill(b, c.host.textThing(c.thing) || c.thing) },
      { id: "box-stroke", name: "Border colour", icon: "stroke", type: "colour", ppt: "Shape Outline", gs: "Border color",
        state: boxState((el) => roleSaid(bordered(el) ? el.getAttribute("data-stroke") : ""), (v) => `Border colour: ${v} (a colour of the theme, none, or any colour)`, "Border colour: a line around a text box or heading"),
        run: (c, b) => boxBorder(b, c.host.textThing(c.thing) || c.thing) },
      { id: "box-width", name: "Border weight", tip: "Border weight: how thick the line around the box is", icon: "width", type: "choice", ppt: "Weight", gs: "Border weight",
        state: boxState((el) => (bordered(el) ? `${el.getAttribute("data-width") || 2} px` : "")), options: (c) => boxWidthEntries(c.thing), run: (c, b) => openMenu(b, boxWidthEntries(c.thing)) },
      { id: "box-dash", name: "Border dash", tip: "Border dash: none, solid, dashed, dotted or double", icon: "dash", type: "choice", ppt: "Dashes", gs: "Border dash",
        state: boxState(() => ""), options: (c) => boxDashEntries(c.thing), run: (c, b) => openMenu(b, boxDashEntries(c.thing)) },
      { id: "box-radius", name: "Corners", tip: "Corners: how round the box's corners are (seen with a fill or a border)", icon: "corners", type: "choice",
        state: boxState((el) => { const r = el.getAttribute("data-radius") || ""; return r === "" ? "automatic" : r === "0" ? "square" : r + " px"; }),
        options: (c) => boxRadiusEntries(c.thing), run: (c, b) => openMenu(b, boxRadiusEntries(c.thing)) },
      { id: "box-pad", name: "Padding", icon: "pad", type: "choice", ppt: "Internal margin", gs: "Padding",
        state: boxState((el) => (PADS.find((p) => p[0] === (el.getAttribute("data-pad") || "")) || PADS[0])[1], (v) => `Padding: ${v} (the room between the box's edge and its text)`, "Padding: the room between a text box's edge and its text"),
        options: (c) => boxPadEntries(c.thing), run: (c, b) => openMenu(b, boxPadEntries(c.thing)) },
      { id: "box-block", name: "Titled block", icon: "block", type: "choice", gs: "Titled block",
        state: boxState((el) => (BLOCKS.find((k) => k[0] === (el.getAttribute("data-block") || "")) || BLOCKS[0])[1], (v) => `Titled block: ${v} (the first line a title in a coloured bar, as Beamer's blocks)`, "Titled block: a text box with its first line as a title in a coloured bar"),
        options: (c) => blockEntries(c.thing), run: (c, b) => openMenu(b, blockEntries(c.thing)) },
      { id: "text-direction", name: "Text direction", icon: "textDir", type: "choice", ppt: "Text Direction", gs: "Text direction",
        state: boxState((el) => (DIRECTIONS.find((k) => k[0] === (el.getAttribute("data-direction") || "")) || DIRECTIONS[0])[1].toLowerCase(), (v) => `Text direction: ${v} (lines across, turned down or up, or written vertically as in Chinese and Japanese)`, "Text direction: a text box's lines turned or written vertically"),
        options: (c) => directionEntries(c.thing), run: (c, b) => openMenu(b, directionEntries(c.thing)) },
      { id: "text-columns", name: "Columns in the box", icon: "textCols", type: "choice", ppt: "Columns", gs: "Columns",
        state: boxState((el) => (COLUMNS.find((k) => k[0] === (el.getAttribute("data-columns") || "")) || COLUMNS[0])[1].toLowerCase(), (v) => `Columns in the box: ${v} (its text runs on from one column into the next)`, "Columns in the box: a text box's text in two or three columns"),
        options: (c) => columnEntries(c.thing), run: (c, b) => openMenu(b, columnEntries(c.thing)) },
    ];
  }
  const SHADOWS = [["None", ""], ["Soft, below", "0 4 12 #000000 35%"], ["Close", "2 3 4 #000000 50%"], ["Far and soft", "8 12 24 #000000 30%"], ["Solid, offset", "6 6 0 muted"]];
  // (a shadow and soft edges: on a shape, a picture or a text box placed by hand)
  // (a text thing: its wrapper, <div class="el el-text">)
  const effectable = (c) => !!c.el && (c.el.matches("img") || (c.el.matches("svg.shape") && !isLine(c))
    || (window.SlideSource.THINGS.isThing(c.thing) && window.SlideSource.THINGS.typeOf(c.thing) === "text"));
  window.SlideTools.register([
    // A text box's look (fill, border, corners, padding): the row's Box group.
    ...boxTools(),
    // The box's size mode (the format's data-fit): fit to text, fixed, or shrinking its text to fit.
    { id: "box-fit", name: "Box size", tip: "Box size: fit to text, a fixed size, or text shrunk to fit", icon: "fit", type: "choice", text: (s) => s.value, ppt: "Autofit", gs: "Autofit",
      // (a title or other text alone in its layout's place, which has a size: its text as set, or shrunk to fit the place)
      state: (c) => (c.el && !c.cell && c.host.fits(c.el) && (c.host.lifted(c.el) || c.host.slotted(c.el))
        ? { value: { fit: c.host.lifted(c.el) ? "Fit text" : "As set", fixed: "Fixed", shrink: "Shrink" }[c.thing.getAttribute("data-fit") || "fit"] } : null),
      options: (c) => { const now = c.thing.getAttribute("data-fit") || "fit"; return !c.host.lifted(c.el) ? [
        { id: "fit-text", label: "As set: the text keeps its size (it may run over its place)", on: now !== "shrink", run: () => c.host.setFit("fit") },
        { id: "fit-shrink", label: "Shrink text to fit: its text gets smaller until it fits its place", on: now === "shrink", run: () => c.host.setFit("shrink") }] : [
        { id: "fit-text", label: "Fit text: the box's height follows its text", on: now === "fit", run: () => c.host.setFit("fit") },
        { id: "fit-fixed", label: "Fixed size: never resizes (a mark shows when text runs over)", on: now === "fixed", run: () => c.host.setFit("fixed") },
        { id: "fit-shrink", label: "Shrink text to fit: the box keeps its size, its text gets smaller", on: now === "shrink", run: () => c.host.setFit("shrink") }]; },
      run: (c, b) => openMenu(b, window.SlideTools.get("box-fit").options(c)) },
    // A shadow (data-shadow) under a shape, a picture or a text box placed by hand, and soft edges (data-soft-edge):
    // PowerPoint's Shadow and Soft Edges, a few of each.
    { id: "shadow", name: "Shadow", tip: "Shadow: under the thing, soft or sharp", icon: "shadow", type: "choice", ppt: "Shadow", gs: "Drop shadow",
      state: (c) => (effectable(c) ? { value: (SHADOWS.find((s) => s[1] === (c.host.attr(c.el, "data-shadow") || "")) || ["Your own"])[0] } : null),
      options: (c) => SHADOWS.map(([label, v]) => ({ id: "shadow-" + label.toLowerCase().replace(/\W+/g, "-"), label, radio: true, on: (c.host.attr(c.el, "data-shadow") || "") === v, run: () => attribute("data-shadow", v || null) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("shadow").options(c)) },
    { id: "soft-edge", name: "Soft edges", tip: "Soft edges: the thing fading out at its edges", icon: "softEdge", type: "choice", ppt: "Soft Edges",
      state: (c) => (effectable(c) ? { value: c.host.attr(c.el, "data-soft-edge") ? `${c.host.attr(c.el, "data-soft-edge")} px` : "None" } : null),
      options: (c) => [0, 4, 8, 16, 24].map((n) => ({ id: "soft-" + n, label: n ? `${n} px` : "None", radio: true, on: Number(c.host.attr(c.el, "data-soft-edge") || 0) === n, run: () => attribute("data-soft-edge", n ? String(n) : null) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("soft-edge").options(c)) },
  ]);
})();
