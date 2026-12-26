// tools/arrange.js: what every thing has (its size in the layout, its layer, Duplicate, Reset to layout, Delete,
// Format options: the row's Arrange group) and several things at once: lined up, spread, tidied, as a column or a row,
// each shown as faint outlines while pointed at (preview) and taken when clicked (arrange); the floating toolbar's
// Line up and Distribute menus of them.
(() => {
  const host = window.SlideEditor.host;
  const { openMenu, openRows, asTool, asEntry } = window.SlideToolbar;
  const { T, chosen, onSlide, ok } = window.SlideMenubar;
  // Ctrl+D: the editor makes the copies (an Auto one after its original, a Manual one a step away, the step repeated).
  function duplicate() { if (host.selected) host.duplicate(); }
  // Several things at once: lined up by their edges or middles, spread evenly, or arranged as a
  // column or a row (lined up on one axis and spread on the other, so nothing lands on anything).
  // plan() says where each will go without moving anything: the same places are shown as faint
  // outlines while the pointer is on the tool (preview) and taken when it is clicked (arrange).
  const ACROSS = new Set(["aLeft", "aCenter", "aRight"]), DOWN = new Set(["aTop", "aMiddle", "aBottom"]);
  function plan(how) {
    const all = [host.selected, ...host.also].filter((el) => el && host.liveOf(el));
    // One thing alone is lined up with the slide (PowerPoint's Align to slide); spreading needs several.
    const alone = all.length === 1 && (ACROSS.has(how) || DOWN.has(how));
    if (all.length < 2 && !alone) return null;
    const rects = all.map((el) => host.rectOf(host.liveOf(el)));
    const config = window.Reveal && Reveal.getConfig ? Reveal.getConfig() : {};
    let minX = Math.min(...rects.map((r) => r.x)), maxX = Math.max(...rects.map((r) => r.x + r.w));
    let minY = Math.min(...rects.map((r) => r.y)), maxY = Math.max(...rects.map((r) => r.y + r.h));
    if (alone) { minX = 0; minY = 0; maxX = Number(config.width) || 1280; maxY = Number(config.height) || 720; }
    const to = rects.map((r) => ({ ...r }));
    const order = (key) => to.map((r, k) => k).sort((a, b) => rects[a][key] - rects[b][key]);
    // Spread along one axis: from the first's start to the last's end with even gaps; for a column
    // or a row, at least a small gap, so that the things never overlap.
    const spread = (horizontal, least) => {
      const ks = order(horizontal ? "x" : "y"), size = (k) => (horizontal ? rects[k].w : rects[k].h);
      const total = ks.reduce((sum, k) => sum + size(k), 0);
      const gap = Math.max(least, ((horizontal ? maxX - minX : maxY - minY) - total) / (ks.length - 1));
      let at = horizontal ? minX : minY;
      for (const k of ks) { to[k][horizontal ? "x" : "y"] = at; at += size(k) + gap; }
    };
    if (how === "tidy") return { all, rects, ...tidy(rects, minX, minY) };
    if (how === "spreadX" || how === "spreadY") spread(how === "spreadX", -Infinity);
    else if (how === "column") { to.forEach((r) => { r.x = minX; }); spread(false, 16); }
    else if (how === "row") { to.forEach((r) => { r.y = minY; }); spread(true, 16); }
    else {
      to.forEach((r, k) => {
        const w = rects[k].w, h = rects[k].h;
        if (how === "aLeft") r.x = minX; else if (how === "aCenter") r.x = (minX + maxX) / 2 - w / 2; else if (how === "aRight") r.x = maxX - w;
        else if (how === "aTop") r.y = minY; else if (how === "aMiddle") r.y = (minY + maxY) / 2 - h / 2; else if (how === "aBottom") r.y = maxY - h;
      });
    }
    return { all, rects, to };
  }
  // Tidy up (Figma's): roughly placed things made a neat row, column or grid, which one read from where
  // they stand. Things whose middles fall within one another's height are a row of the grid, within
  // one another's width a column; one row is a row (tops lined up), one column a column (left edges),
  // else a grid with a cell per thing in reading order, each column as wide as its widest, each row as
  // tall as its tallest. The gaps are the average of the gaps there were (16 where they overlapped),
  // whole px; it starts at the top left of the things. Answers { to, kind: "row" | "column" | "grid" }.
  function tidy(rects, minX, minY) {
    const ks = rects.map((r, k) => k);
    const bands = (key, size) => {
      const mid = (k) => rects[k][key] + rects[k][size] / 2, out = [];
      for (const k of [...ks].sort((a, b) => mid(a) - mid(b))) {
        const band = out.find((b) => b.some((j) => Math.abs(mid(j) - mid(k)) <= Math.max(rects[j][size], rects[k][size]) / 2));
        if (band) band.push(k); else out.push([k]);
      }
      return out;
    };
    const rows = bands("y", "h"), cols = bands("x", "w");
    const kind = rows.length === 1 ? "row" : cols.length === 1 ? "column" : "grid";
    const gapOf = (pairs) => {
      const gs = pairs.map(([a, b]) => Math.round(b - a)).filter((g) => g > 0);
      return gs.length ? Math.round(gs.reduce((s, g) => s + g, 0) / gs.length) : 16;
    };
    const to = rects.map((r) => ({ ...r }));
    if (kind !== "grid") {
      const across = kind === "row", key = across ? "x" : "y", size = across ? "w" : "h";
      const order = [...ks].sort((a, b) => rects[a][key] - rects[b][key]);
      const gap = gapOf(order.slice(1).map((k, i) => [rects[order[i]][key] + rects[order[i]][size], rects[k][key]]));
      let at = across ? minX : minY;
      for (const k of order) { to[k][key] = at; to[k][across ? "y" : "x"] = across ? minY : minX; at += rects[k][size] + gap; }
      return { to, kind };
    }
    // A grid: rows top to bottom, each left to right; a thing's column is its place in its row.
    const grid = rows.map((row) => row.sort((a, b) => rects[a].x - rects[b].x));
    const width = Math.max(...grid.map((row) => row.length));
    const colW = [...Array(width)].map((_, c) => Math.max(...grid.filter((row) => row[c] !== undefined).map((row) => rects[row[c]].w)));
    const rowH = grid.map((row) => Math.max(...row.map((k) => rects[k].h)));
    const gapX = gapOf(grid.flatMap((row) => row.slice(1).map((k, i) => [rects[row[i]].x + rects[row[i]].w, rects[k].x])));
    const gapY = gapOf(grid.slice(1).map((row, i) => [Math.max(...grid[i].map((k) => rects[k].y + rects[k].h)), Math.min(...row.map((k) => rects[k].y))]));
    let y = minY;
    grid.forEach((row, r) => {
      let x = minX;
      row.forEach((k, c) => { to[k].x = x; to[k].y = y; x += colW[c] + gapX; });
      y += rowH[r] + gapY;
    });
    return { to, kind };
  }
  const overlaps = (rs) => rs.some((a, i) => rs.some((b, j) => j > i && a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1));
  let ghosts = [];
  function unpreview() { ghosts.forEach((g) => g.remove()); ghosts = []; if (window.SlideAreas) window.SlideAreas.unpreview(); }
  function preview(how) {
    unpreview();
    const made = plan(how), holder = host.ui.box && host.ui.box.parentElement;
    if (!made || !holder) return;
    ghosts = made.to.map((r) => {
      const g = host.el("div", { className: "edit-ui tb-ghost" });
      Object.assign(g.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
      g.style.setProperty("--k", host.ui.box.style.getPropertyValue("--k") || getComputedStyle(host.ui.box).getPropertyValue("--k") || "1");
      holder.append(g);
      return g;
    });
  }
  function arrange(how) {
    unpreview();
    if (host.whenPictures(arrange, [how])) return;
    host.endText();
    const made = plan(how);
    if (!made) return;
    const px = (n) => Math.round(n) + "px";
    // Both sides from the plan, measured before anything moved: lifting one thing out of the layout
    // can move the next, and each must land where the preview showed it.
    made.all.forEach((el, k) => {
      host.lift(el);
      const o = host.originOf(el); // (members of a group: from its corner)
      host.setStyle(el, { left: px(made.to[k].x - o.x), top: px(made.to[k].y - o.y) });
    });
    host.commit(false);
    host.place();
    host.refresh();
    if (how === "tidy") host.toast(`Tidied up as a ${made.kind}. Ctrl+Z puts them back.`);
    // Lined up on one axis, things that stood apart on it can land on each other (Benjamin aligned
    // left edges, then tops, and everything stacked): said, with the way out.
    if ((ACROSS.has(how) || DOWN.has(how)) && overlaps(made.to) && !overlaps(made.rects)) {
      host.toast("These now overlap. Ctrl+Z undoes it, or try Arrange as a column or as a row.");
    }
  }

  // (Bring to front and Send to back are in the right-click menu and on keys: the row has no room for them.)
  // Size, for a thing the layout places (docs/TEXT-AND-LAYOUT.md §3): its width and its height each Fit, Fill or Fixed.
  // The stack-size tool's state: null unless the thing selected stands in the layout's stack.
  const SIZE_SAID = { fit: "Fit", fill: "Fill", fixed: "Fixed" };
  function stackSize(c) {
    const el = c.thing;
    if (!el || c.host.also.length || !c.host.inStack(el)) return null;
    const now = c.host.stackSizeOf(el);
    // (row and part: its place in the Size popup, a row per axis; a menu says the label.)
    const entry = (axis, mode, tip) => {
      const row = axis === "w" ? "Width" : "Height", part = SIZE_SAID[mode];
      return { id: `size-${axis}-${mode}`, label: `${row}: ${part}`, row, part, tip, radio: true, on: now[axis] === mode, run: () => c.host.stackSize(axis, mode) };
    };
    // Each axis's state said, a Fixed one with its size (also on the button's tip); the handles change them too.
    const stateOf = (axis) => (now[axis] === "fixed" && now[axis + "px"] ? `Fixed, ${now[axis + "px"]} px` : SIZE_SAID[now[axis]]);
    const fixed = (axis, word) => (now[axis] === "fixed" && now[axis + "px"] ? `Fixed: ${now[axis + "px"]} px; drag a handle to change it` : `Fixed: keeps the ${word} it has now`);
    const value = `width ${stateOf("w")}, height ${stateOf("h")}`;
    return { value, tip: `Size in the layout: ${value}. A side handle sets one, a corner both, a double click on a handle back to Fit`, options: [
      entry("w", "fit", "Fit: as wide as what it holds"),
      entry("w", "fill", "Fill: the whole width of its area"),
      entry("w", "fixed", fixed("w", "width")),
      "-",
      entry("h", "fit", "Fit: as tall as what it holds"),
      entry("h", "fill", "Fill: shares the room left in its area"),
      entry("h", "fixed", fixed("h", "height")),
    ] };
  }
  window.SlideTools.register([
    // What every thing has (ARRANGE).
    { id: "stack-size", name: "Size in the layout", icon: "fit", text: "Size", type: "choice", state: (c) => stackSize(c), options: (c) => stackSize(c).options, run: (c, b) => openRows(b, "Size", () => { const now = stackSize(window.SlideTools.ctx()); return now && now.options; }) },
    { id: "forward", name: "Bring forward", key: "editor.bring-forward", tip: "Bring forward (right-click: to front)", icon: "forward", ppt: "Bring Forward", gs: "Bring forward",
      state: (c) => ({ enabled: !!c.thing && !c.host.also.length && c.host.lifted(c.thing), why: c.thing && !c.host.lifted(c.thing) ? c.host.oneLayer : "" }), run: (c) => c.host.order(1) },
    { id: "backward", name: "Send backward", key: "editor.send-backward", tip: "Send backward (right-click: to back)", icon: "backward", ppt: "Send Backward", gs: "Send backward",
      state: (c) => ({ enabled: !!c.thing && !c.host.also.length && c.host.lifted(c.thing), why: c.thing && !c.host.lifted(c.thing) ? c.host.oneLayer : "" }), run: (c) => c.host.order(-1) },
    { id: "duplicate", name: "Duplicate", key: "editor.duplicate", icon: "duplicate", ppt: "Duplicate", gs: "Duplicate", state: (c) => ({ enabled: !!c.thing }), run: duplicate },
    { id: "reset-place", name: "Reset to layout", tip: "Reset to layout: back to the layout's place for it", icon: "reset", ppt: "Reset", state: (c) => ({ enabled: !!c.thing && c.host.lifted(c.thing) }), run: (c) => c.host.resetPlace() },
    { id: "delete", name: "Delete", keysSaid: "Delete", icon: "remove", ppt: "Delete", gs: "Delete", state: (c) => (c.kind === "multi" ? { tip: `Delete these ${c.host.also.length + 1}` } : { enabled: !!c.thing }), run: (c) => c.host.remove() },
    // Everything for what is selected, in the side panel (as Google Slides' Format options).
    { id: "format-options", name: "Format options", tip: "Format options: everything for what is selected, in the side panel", icon: "fit", text: "Format options", type: "panel", ppt: "Format Pane", gs: "Format options",
      state: (c) => ({ enabled: !!c.thing }), run: () => window.SlidePanel && window.SlidePanel.open("format") },

    // Several things at once: lined up, spread, tidied, grouped (plan() says where each goes; shown while pointed at).
    ...[["a-left", "Line up the left edges", "aLeft", "Align Left", "Left"], ["a-center", "Line up the middles, across", "aCenter", "Align Center", "Center"], ["a-right", "Line up the right edges", "aRight", "Align Right", "Right"],
      ["a-top", "Line up the tops", "aTop", "Align Top", "Top"], ["a-middle", "Line up the middles, down", "aMiddle", "Align Middle", "Middle"], ["a-bottom", "Line up the bottoms", "aBottom", "Align Bottom", "Bottom"]]
      .map(([id, name, how, ppt, gs]) => ({ id, name, icon: how, ppt, gs: "Align: " + gs, run: () => arrange(how), preview: () => preview(how) })),
    { id: "spread-x", name: "Distribute horizontally", icon: "spreadX", ppt: "Distribute Horizontally", gs: "Distribute horizontally", state: (c) => ({ enabled: c.host.also.length > 1 }), run: () => arrange("spreadX"), preview: () => preview("spreadX") },
    { id: "spread-y", name: "Distribute vertically", icon: "spreadY", ppt: "Distribute Vertically", gs: "Distribute vertically", state: (c) => ({ enabled: c.host.also.length > 1 }), run: () => arrange("spreadY"), preview: () => preview("spreadY") },
    { id: "tidy", name: "Tidy up", tip: "Tidy up: a neat row, column or grid with even gaps, which one read from where they stand", icon: "spreadX", text: "Tidy up", state: (c) => ({ enabled: c.host.also.length > 0 }), run: () => arrange("tidy"), preview: () => preview("tidy") },
    { id: "column", name: "Arrange as a column", tip: "Arrange as a column: left edges lined up, one under the other with even gaps", icon: "spreadY", text: "Column", state: (c) => ({ enabled: c.host.also.length > 0 }), run: () => arrange("column"), preview: () => preview("column") },
    { id: "row", name: "Arrange as a row", tip: "Arrange as a row: tops lined up, side by side with even gaps", icon: "spreadX", text: "Row", state: (c) => ({ enabled: c.host.also.length > 0 }), run: () => arrange("row"), preview: () => preview("row") },
  ]);
  // The floating toolbar's own two for several things: menus of the row's line-up and spreading tools.
  const subTools = (c, b, ids) => ids.map((id) => (id === "-" ? "-" : asTool(window.SlideTools.get(id), c))).filter(Boolean).map((t) => (t === "-" ? t : asEntry(t, b)));
  window.SlideTools.register([
    { id: "line-up", name: "Line up", tip: "Line up: edges or middles", icon: "aLeft", text: "Line up", type: "choice", ppt: "Align", gs: "Align",
      run: (c, b) => openMenu(b, subTools(c, b, ["a-left", "a-center", "a-right", "a-top", "a-middle", "a-bottom", "-", "tidy", "column", "row"])) },
    { id: "distribute", name: "Distribute", tip: "Distribute: evenly across or down", icon: "spreadX", text: "Distribute", type: "choice", ppt: "Distribute", gs: "Distribute",
      state: (c) => ({ enabled: c.host.also.length > 1 }), run: (c, b) => openMenu(b, subTools(c, b, ["spread-x", "spread-y"])) },
  ]);
  // The menu bar's Arrange: to front and back, the layers, turning and flipping (editor.js does the work).
  window.SlideTools.register([
    ...[["front", "Bring to front", "editor.bring-to-front", "front"], ["back", "Send to back", "editor.send-to-back", "back"]].map(([id, name, key, how]) => T(id, name, { key, ppt: name, gs: name,
      state: (c) => ({ enabled: chosen(c) && !c.host.also.length && c.host.lifted(c.thing), why: chosen(c) && !c.host.lifted(c.thing) ? c.host.oneLayer : "" }), run: (c) => c.host.order(how) })),
    T("layers", "Layers", { icon: "layers", type: "panel", ppt: "Selection Pane", state: (c) => ({ enabled: !!window.SlidePanel, on: c.ws.panelShown() && window.SlidePanel.now() === "layers" }), run: () => window.SlidePanel.open("layers") }),
    T("rotate-right", "Rotate right 90°", { ppt: "Rotate Right 90°", gs: "Rotate clockwise 90°", state: (c) => ok(chosen(c) && onSlide(c)), run: (c) => c.host.turn(undefined, 90) }),
    T("rotate-left", "Rotate left 90°", { ppt: "Rotate Left 90°", gs: "Rotate counter-clockwise 90°", state: (c) => ok(chosen(c) && onSlide(c)), run: (c) => c.host.turn(undefined, -90) }),
    T("rotate-by", "Rotate by an angle", { ppt: "More Rotation Options", state: (c) => ok(chosen(c) && onSlide(c)), run: (c) => c.host.askTurn() }),
    T("straighten", "Straighten (0°)", { state: (c) => ok([c.thing, ...c.host.also].some((one) => one && c.host.turnOf(c.host.liveOf(one)))), run: (c) => c.host.turn(0) }),
    ...[["x", "Flip left to right", "Flip Horizontal", "Flip horizontally"], ["y", "Flip top to bottom", "Flip Vertical", "Flip vertically"]].map(([axis, name, ppt, gs]) => T("flip-" + axis, name, { ppt, gs,
      state: (c) => ok([c.thing, ...c.host.also].some((one) => one && /^(img|svg)$/.test(c.host.inner(one).localName))), run: (c) => c.host.flip(axis) })),
    // Who places it (the badge under the selection): by hand where it is, or the layout.
    { id: "placement", name: "Placement", key: "editor.placement", icon: "layout", type: "choice", state: (c) => (c.thing && c.host.chosenMode() ? {} : null),
      options: (c) => { const areas = c.host.also.length ? [] : c.host.areaChoices(c.thing) || []; return [
        { label: "Manual: placed by hand", on: c.host.chosenMode() === "manual", run: () => c.host.setMode("manual") },
        { label: "Auto: the layout places it", on: c.host.chosenMode() === "auto", run: () => c.host.setMode("auto") },
        ...(areas.length ? ["-", { label: "Move to area", sub: () => (c.host.areaChoices(c.thing) || []).map((a) => ({ label: a.label, enabled: a.enabled !== false, why: a.tip ? () => a.tip : undefined, run: a.run })) }] : [])]; } },
  ]);
  // The floating toolbar's Area (tools.js), for a thing selected on the slide (not while typing in it): the layout's
  // areas it may go in (areas.js, loaded after the tool files: read when the tool is drawn).
  const can = () => window.SlideAreas.can(), entries = () => window.SlideAreas.entries();
  window.SlideTools.register({ id: "area", name: "Put in the layout's area", tip: "Put in the layout's area: the left column, the picture area, the title… (it then follows the layout)",
    icon: "layout", text: "Area", type: "choice",
    state: (c) => (!c.host.editing && c.host.focus() === "slide" ? { enabled: can() } : null), options: () => entries(), run: (c, b) => window.SlideToolbar.openMenu(b, entries()) });
  window.SlideArrangeTools = { unpreview };
})();
