// tools/table.js: a table's tools, the row's Rows & columns, Table and Cells groups: rows and columns added and
// deleted, the header row, banded rows, the table's look, the cells' fill, borders, sides, weight and dash, merging and
// splitting. The work is editor/tables.js's and editor/draw.js's (tableChange).
(() => {
  const { openMenu, pickColour, tableChange } = window.SlideToolbar;
  const tables = (c) => (window.SlideTables ? {} : null);
  // (a click in a selected table types in the cell under it, as in any text: editor.js; Enter or a letter, in the cell last clicked)
  window.SlideTools.type("table", { enter: () => window.SlideEditor.host.typeInCell(), letter: true });
  window.SlideTools.register([
    { id: "row-above", name: "Insert a row above", tip: "Insert a row above (the row last clicked)", icon: "rowAdd", ppt: "Insert Above", gs: "Insert row above", run: tableChange("row-above") },
    { id: "row-below", name: "Insert a row below", icon: "rowAdd", ppt: "Insert Below", gs: "Insert row below", run: tableChange("row-below") },
    { id: "col-left", name: "Insert a column to the left", icon: "colAdd", ppt: "Insert Left", gs: "Insert column left", run: tableChange("col-left") },
    { id: "col-right", name: "Insert a column to the right", icon: "colAdd", ppt: "Insert Right", gs: "Insert column right", run: tableChange("col-right") },
    { id: "row-delete", name: "Delete the row", icon: "rowDel", ppt: "Delete Rows", gs: "Delete row", run: tableChange("row-delete") },
    { id: "col-delete", name: "Delete the column", icon: "colDel", ppt: "Delete Columns", gs: "Delete column", run: tableChange("col-delete") },
    { id: "table-header", name: "Header row", icon: "header", type: "toggle", ppt: "Header Row", state: (c) => { const on = window.SlideDraw.hasHeader(c.el); return { on, tip: on ? "Header row: on (the first row is a heading)" : "Header row: off" }; }, run: tableChange("header") },
    { id: "table-stripes", name: "Banded rows", icon: "table", type: "toggle", ppt: "Banded Rows", gs: "Alternating colors",
      state: (c) => { const styled = c.el.classList.contains("deck-table"), on = styled && !c.el.classList.contains("plain-rows");
        return { on, enabled: styled, tip: !styled ? "Banded rows: for a table in the theme's look (Table look)" : on ? "Banded rows: on" : "Banded rows: off" }; }, run: tableChange("stripes") },
    // A table's look (PowerPoint's Table Styles): the theme's (its header row filled, banded rows) or plain (lines under the rows).
    { id: "table-look", name: "Table look", icon: "table", type: "toggle", ppt: "Table Styles", gs: "Table style",
      state: (c) => { const on = c.el.classList.contains("deck-table"); return { on, tip: on ? "Table look: the theme's (the header row filled, banded rows); click for plain" : "Table look: plain (lines under the rows); click for the theme's" }; },
      run: tableChange("plain") },
    // The selected cells' fill and borders (every cell with none selected), in the colour picker; weight and dash as a box's.
    { id: "cell-text", name: "Cell text colour", tip: "Text colour: the selected cells, or every cell", icon: "colour", type: "colour", ppt: "Font Color", gs: "Text color", state: tables,
      run: (c, b) => pickColour(b, { title: "Text colour", now: window.SlideTables.cellColour("text"), tool: "cell-text", write: (v) => window.SlideTables.colourCells("text", v) }) },
    { id: "cell-fill", name: "Cell fill", tip: "Cell fill: the selected cells, or every cell", icon: "fillShape", type: "colour", ppt: "Shading", gs: "Fill color", state: tables,
      run: (c, b) => pickColour(b, { title: "Cell fill", now: window.SlideTables.cellColour("fill"), none: "No fill", tool: "cell-fill", write: (v) => window.SlideTables.colourCells("fill", v) }) },
    { id: "cell-border", name: "Cell borders", tip: "Cell borders: the selected cells, or every cell", icon: "stroke", type: "colour", ppt: "Borders", gs: "Border color", state: tables,
      run: (c, b) => pickColour(b, { title: "Cell borders", now: window.SlideTables.cellColour("border"), none: "No borders", tool: "cell-border", write: (v) => window.SlideTables.colourCells("border", v) }) },
    { id: "cell-width", name: "Cell border weight", tip: "Cell border weight: the selected cells, or every cell", icon: "width", type: "choice", ppt: "Pen Weight", gs: "Border weight", state: tables,
      options: () => [1, 2, 3, 4, 6, 8].map((n) => ({ id: "cell-width-" + n, label: `${n} px`, sample: { width: n }, radio: true, on: window.SlideTables.cellColour("width") === n, run: () => window.SlideTables.colourCells("width", n) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("cell-width").options(c)) },
    { id: "cell-dash", name: "Cell border dash", tip: "Cell border dash: the selected cells, or every cell", icon: "dash", type: "choice", ppt: "Pen Style", gs: "Border dash", state: tables,
      options: () => [["none", "None"], ["", "Solid"], ["dash", "Dashed"], ["dot", "Dotted"], ["double", "Double"]].map(([v, label]) => ({ id: "cell-dash-" + (v || "solid"), label, sample: { width: 2, dash: v }, radio: true, on: window.SlideTables.cellColour("dash") === v, run: () => window.SlideTables.colourCells("dash", v) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("cell-dash").options(c)) },
    { id: "cell-sides", name: "Border sides", tip: "Border sides: which sides of the selected cells (or every cell) have a border: all, outside, inside, one side, none", icon: "table", type: "choice", ppt: "Borders", gs: "Borders",
      state: (c) => (window.SlideTables ? { value: (window.SlideTables.WHICH.find((w) => w[0] === window.SlideTables.sidesNow()) || [, ""])[1] } : null),
      options: () => window.SlideTables.WHICH.map(([v, label]) => ({ id: "cell-sides-" + v, label, radio: true, on: window.SlideTables.sidesNow() === v, run: () => window.SlideTables.borderSides(v) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("cell-sides").options(c)) },
    // Merging and splitting (editor/tables.js): the cells selected by a drag or Shift+click; a merged cell split back.
    { id: "merge-cells", name: "Merge cells", icon: "cellMerge", ppt: "Merge Cells", gs: "Merge cells",
      state: () => { const can = !!(window.SlideTables && window.SlideTables.canMerge()); const several = can && window.SlideTables.ranges().length > 1; return { enabled: can, tip: several ? "Merge the cells of the range selected last into one (cells are merged one range at a time)" : can ? "Merge the selected cells into one" : "Merge cells: select two or more first (drag across them, or Shift+click)" }; }, run: tableChange("merge") },
    { id: "split-cell", name: "Split cell", icon: "cellSplit", ppt: "Split Cells", gs: "Unmerge cells",
      state: () => { const can = !!(window.SlideTables && window.SlideTables.canSplit()); return { enabled: can, tip: can ? "Split the merged cell back into its cells" : "Split cell: only a merged cell splits" }; }, run: tableChange("split") },
    // Distribute columns or rows evenly (editor/tables.js): the ones the selected cells touch, or all of the table's.
    ...[["cols", "columns", "width", "colsEven", "Distribute Columns", "Distribute columns"], ["rows", "rows", "height", "rowsEven", "Distribute Rows", "Distribute rows"]].map(([what, word, size, icon, ppt, gs]) => ({
      id: what + "-even", name: `Distribute ${word} evenly`, icon, ppt, gs,
      state: () => { const can = !!(window.SlideTables && window.SlideTables.canEven(what)), some = can && window.SlideTables.ranges().length > 0;
        return { enabled: can, tip: !can ? `Distribute ${word} evenly: select cells in two or more ${word} first` : some ? `Give the ${word} of the selected cells the same ${size}; together they stay as ${size === "width" ? "wide" : "high"}` : `Give every ${word.slice(0, -1)} of the table the same ${size}` }; },
      run: () => window.SlideTables.even(what) })),
  ]);
})();
