// tables.js: a table's cells as PowerPoint's (review item 9). A table is a grid whose cells may span several rows
// or columns (colspan, rowspan, in the format); every change here works on that grid, so merged cells stay whole.
// Three levels, each click one deeper and each Esc one back out (Benjamin, 2026-12-22). 1, a click: the table as a thing
// (the editor's: moved by its frame's edge, resized, deleted). 2, a click in a cell of the selected table: that cell
// selected as a spreadsheet's (arrows, ranges, a letter typed replaces its words; Delete empties). 3, a double click,
// Enter or F2: the cursor in the cell's text, where the arrows stay. The frame is dashed at 2 and 3 (editor.css).
// With the table selected (or typed in), a drag from one cell to another selects the cells between (lit, in the page
// only), as does Shift+click; Esc lets them go; Delete empties them. The selected cells, or the cell last clicked:
// Merge cells and Split cell, rows and columns inserted or deleted (a merged cell grows or shrinks across them), Align
// text in those cells only. A column's edge dragged sets the columns' widths (<colgroup><col style="width:…%">). The
// right-click menu has Rows ▸, Columns ▸, Merge cells, Split cell. Each change is one step, the table kept selected.
window.SlideTables = (() => {
  const host = () => window.SlideEditor && window.SlideEditor.host;
  const isCell = (el) => !!el && /^t[dh]$/.test(el.localName);
  const span = (cell, name) => Math.max(1, parseInt(cell.getAttribute(name) || "1", 10) || 1);
  const setSpan = (cell, name, n) => { if (n > 1) cell.setAttribute(name, String(n)); else cell.removeAttribute(name); };
  const rowsOf = (t) => [...t.querySelectorAll(":scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr")];

  // The grid: g[r][c] = { cell, r, c } (the cell's own top-left place), for every place a cell covers.
  function grid(t) {
    const rows = rowsOf(t), g = rows.map(() => []);
    rows.forEach((tr, r) => {
      let c = 0;
      for (const cell of [...tr.children].filter(isCell)) {
        while (g[r][c]) c += 1;
        const cs = span(cell, "colspan"), rs = span(cell, "rowspan");
        for (let i = 0; i < rs && r + i < rows.length; i += 1) for (let j = 0; j < cs; j += 1) g[r + i][c + j] = { cell, r, c };
        c += cs;
      }
    });
    return { rows, g, width: Math.max(0, ...g.map((row) => row.length)) };
  }
  const placeOf = (t, cell) => { const { g } = grid(t); for (const row of g) for (const at of row) if (at && at.cell === cell) return { r: at.r, c: at.c, rs: span(cell, "rowspan"), cs: span(cell, "colspan") }; return null; };
  // A range grown until no merged cell crosses its edge.
  function whole(t, a) {
    const { g } = grid(t);
    let { r0, c0, r1, c1 } = a, grown = true;
    while (grown) {
      grown = false;
      for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) {
        const at = g[r] && g[r][c];
        if (!at) continue;
        const rs = span(at.cell, "rowspan"), cs = span(at.cell, "colspan");
        if (at.r < r0) { r0 = at.r; grown = true; }
        if (at.c < c0) { c0 = at.c; grown = true; }
        if (at.r + rs - 1 > r1) { r1 = at.r + rs - 1; grown = true; }
        if (at.c + cs - 1 > c1) { c1 = at.c + cs - 1; grown = true; }
      }
    }
    return { r0, c0, r1, c1 };
  }
  const cellsIn = (t, a) => { const { g } = grid(t), out = new Set(); for (let r = a.r0; r <= a.r1; r += 1) for (let c = a.c0; c <= a.c1; c += 1) if (g[r] && g[r][c]) out.add(g[r][c].cell); return [...out]; };

  // ---------------------------------------------------------------- what is selected: a range of cells, the cell last clicked
  let range = null;   // { which (the table's place among the slide's tables), r0, c0, r1, c1 }, in the grid
  let more = [];      // the ranges selected before it and kept (Ctrl held), on the same table: { r0, c0, r1, c1 } each
  let last = null;    // { which, r, c }: the cell last clicked or typed in
  const tablesShown = () => { const h = host(); return h && h.slideShown() ? [...h.slideShown().querySelectorAll("table")] : []; };
  const liveTable = (which) => tablesShown()[which] || null;
  const whichOf = (liveT) => tablesShown().indexOf(liveT);
  const sourceTable = (which) => { const h = host(), shown = liveTable(which); return shown && h ? h.sourceOf(shown) : null; };
  // (the table a thing shows: inside its wrapper, host.inner)
  const tbl = (h) => h && h.selected && h.inner(h.selected);
  const selectedWhich = () => { const h = host(); if (!h || !tbl(h) || tbl(h).localName !== "table") return -1; const shown = h.liveOf(tbl(h)); return shown ? whichOf(shown) : -1; };
  // The range now, if it is on the selected table.
  const rangeNow = () => (range && range.which === selectedWhich() && range.which >= 0 ? range : null);
  // The range is drawn as a spreadsheet draws it (tables.css): one outline around it, made of the outer sides of the
  // cells at its edge, and an even tint inside; the cell it was started from (fr, fc) has no tint.
  const LIT = ["edit-cell-on", "edit-cell-from", "edit-cell-top", "edit-cell-right", "edit-cell-bottom", "edit-cell-left"];
  // Every range selected: the ones kept with Ctrl, then the last, which holds the cell typed in or moved from.
  const rangesNow = () => (rangeNow() ? [...more, range] : []);
  function paint() {
    document.querySelectorAll(".edit-cell-on").forEach((c) => c.classList.remove(...LIT));
    const now = rangeNow(), shown = now && liveTable(now.which);
    if (!shown) return;
    const { g } = grid(shown), from = g[now.fr] && g[now.fr][now.fc] ? g[now.fr][now.fc].cell : null;
    // (Each range has its own outline; a cell in two of them draws the sides of both.)
    for (const a of rangesNow()) for (let r = a.r0; r <= a.r1; r += 1) for (let c = a.c0; c <= a.c1; c += 1) {
      const at = g[r] && g[r][c];
      if (!at || at.r !== r || at.c !== c) continue;
      const list = at.cell.classList;
      list.add("edit-cell-on");
      if (at.cell === from) list.add("edit-cell-from");
      if (r <= a.r0) list.add("edit-cell-top");
      if (c <= a.c0) list.add("edit-cell-left");
      if (r + span(at.cell, "rowspan") - 1 >= a.r1) list.add("edit-cell-bottom");
      if (c + span(at.cell, "colspan") - 1 >= a.c1) list.add("edit-cell-right");
    }
  }
  // What is left of range `a` with the box `b` taken out of it: up to four ranges (above, below, left and right of b).
  function without(a, b) {
    if (b.r1 < a.r0 || b.r0 > a.r1 || b.c1 < a.c0 || b.c0 > a.c1) return [a];
    const out = [], top = Math.max(a.r0, b.r0), bottom = Math.min(a.r1, b.r1);
    if (b.r0 > a.r0) out.push({ r0: a.r0, c0: a.c0, r1: b.r0 - 1, c1: a.c1 });
    if (b.c0 > a.c0) out.push({ r0: top, c0: a.c0, r1: bottom, c1: b.c0 - 1 });
    if (b.c1 < a.c1) out.push({ r0: top, c0: b.c1 + 1, r1: bottom, c1: a.c1 });
    if (b.r1 < a.r1) out.push({ r0: b.r1 + 1, c0: a.c0, r1: a.r1, c1: a.c1 });
    return out;
  }
  const holds = (a, p) => p.r >= a.r0 && p.r <= a.r1 && p.c >= a.c0 && p.c <= a.c1;
  // `from`: the cell the range was started from ({ r, c }); without one, the one it had if still inside, else its first.
  // `to`: the place the range runs to from there (tr, tc), which Shift with an arrow moves; without one, the far corner.
  function setRange(which, a, from, to) {
    const was = range && range.which === which ? { r: range.fr, c: range.fc } : null;
    const inside = (p) => p && p.r >= a.r0 && p.r <= a.r1 && p.c >= a.c0 && p.c <= a.c1;
    const f = a && (inside(from) ? from : inside(was) ? was : { r: a.r0, c: a.c0 });
    const t = a && (inside(to) ? to : { r: f.r === a.r0 ? a.r1 : a.r0, c: f.c === a.c0 ? a.c1 : a.c0 });
    if (!a || !range || range.which !== which) more = []; // (the ranges kept are this table's)
    range = a ? { which, ...a, fr: f.r, fc: f.c, tr: t.r, tc: t.c } : null;
    paint();
    const h = host();
    if (h) h.refresh();
  }
  const clear = () => { if (range) { range = null, more = []; paint(); const h = host(); if (h) h.refresh(); } };
  // Remembered from the page: the cell under the pointer, or where the cursor is.
  function remember(cell) {
    const t = cell && cell.closest("table");
    if (!t || !t.closest(".reveal")) return;
    const which = whichOf(t), at = placeOf(t, cell);
    if (which >= 0 && at) last = { which, r: at.r, c: at.c };
  }
  document.addEventListener("selectionchange", () => {
    const node = getSelection().anchorNode, el = node && (node.nodeType === 1 ? node : node.parentElement);
    const cell = el && el.closest && el.closest(".reveal td, .reveal th");
    if (cell) remember(cell);
  });
  const cellAt = (x, y) => document.elementsFromPoint(x, y).map((el) => el.closest && el.closest(".reveal td, .reveal th")).find(Boolean) || null;
  // What a change acts on: the range, else the cell last clicked (else the first cell), as a range of the source's grid.
  function target(t, which) {
    const a = rangeNow();
    if (a && a.which === which) return whole(t, a);
    const { g } = grid(t);
    const at = last && last.which === which && g[last.r] && g[last.r][last.c] ? g[last.r][last.c] : g[0] && g[0][0];
    if (!at) return { r0: 0, c0: 0, r1: 0, c1: 0 };
    return { r0: at.r, c0: at.c, r1: at.r + span(at.cell, "rowspan") - 1, c1: at.c + span(at.cell, "colspan") - 1 };
  }

  // ---------------------------------------------------------------- the grid's changes
  // A cell into row r at grid column c (before the first cell of that row that starts after c).
  function putInRow(t, r, c, cell) {
    const { rows, g } = grid(t), tr = rows[r];
    const after = [...tr.children].filter(isCell).find((x) => { const at = (g[r] || []).find((e) => e && e.cell === x && e.r === r); return at && at.c > c; });
    if (after) after.before(cell); else tr.append(cell);
  }
  const fresh = (tr) => document.createElement(tr && tr.parentElement && tr.parentElement.localName === "thead" ? "th" : "td");
  function insertRow(t, a, below) {
    const { rows, g, width } = grid(t), R = below ? a.r1 + 1 : a.r0;
    const tr = document.createElement("tr");
    const ref = rows[R];
    // (A row added at the header row's place goes first in the body, as before: the header stays one row.)
    if (ref && ref.parentElement.localName === "thead") { const body = t.querySelector(":scope > tbody") || t.appendChild(document.createElement("tbody")); body.prepend(tr); }
    else if (ref) ref.before(tr);
    else rows[rows.length - 1].after(tr);
    for (let c = 0; c < width;) {
      const up = g[R - 1] && g[R - 1][c], here = g[R] && g[R][c];
      if (up && here && up.cell === here.cell && !(ref && ref.parentElement.localName === "thead")) { setSpan(up.cell, "rowspan", span(up.cell, "rowspan") + 1); c += span(up.cell, "colspan"); continue; }
      tr.append(document.createElement("td"));
      c += 1;
    }
  }
  function deleteRows(t, a) {
    const { rows, g, width } = grid(t);
    if (a.r1 - a.r0 + 1 >= rows.length) return false;
    const seen = new Set();
    for (let r = a.r0; r <= a.r1; r += 1) for (let c = 0; c < width; c += 1) {
      const at = g[r] && g[r][c];
      if (!at || seen.has(at.cell)) continue;
      seen.add(at.cell);
      const rs = span(at.cell, "rowspan"), top = at.r, bottom = at.r + rs - 1;
      const inside = Math.min(bottom, a.r1) - Math.max(top, a.r0) + 1;
      if (inside >= rs) continue; // (goes with its rows)
      setSpan(at.cell, "rowspan", rs - inside);
      if (top >= a.r0) putInRow(t, a.r1 + 1, at.c, at.cell); // (it began in a deleted row: it moves down, below them)
    }
    for (let r = a.r0; r <= a.r1; r += 1) rows[r].remove();
    return true;
  }
  function insertCol(t, a, right) {
    const { rows, g } = grid(t), C = right ? a.c1 + 1 : a.c0;
    const seen = new Set();
    rows.forEach((tr, r) => {
      const left = g[r][C - 1], here = g[r][C];
      if (left && here && left.cell === here.cell) { if (!seen.has(left.cell)) { seen.add(left.cell); setSpan(left.cell, "colspan", span(left.cell, "colspan") + 1); } return; }
      putInRow(t, r, C - 0.5, fresh(tr));
    });
    // (Columns' widths set by dragging an edge: the new column takes half of its neighbour's.)
    const cols = [...t.querySelectorAll(":scope > colgroup > col")];
    if (cols.length) {
      const near = cols[Math.min(right ? a.c1 : a.c0, cols.length - 1)], w = parseFloat((near.getAttribute("style") || "").replace(/^.*width:\s*/, "")) || 0;
      const made = document.createElement("col");
      if (w) { near.setAttribute("style", `width:${Math.round(w * 5) / 10}%`); made.setAttribute("style", `width:${Math.round(w * 5) / 10}%`); }
      if (right) near.after(made); else near.before(made);
    }
  }
  function deleteCols(t, a) {
    const { rows, g, width } = grid(t);
    if (a.c1 - a.c0 + 1 >= width) return false;
    const seen = new Set();
    rows.forEach((tr, r) => {
      for (let c = a.c0; c <= a.c1; c += 1) {
        const at = g[r][c];
        if (!at || seen.has(at.cell)) continue;
        seen.add(at.cell);
        const cs = span(at.cell, "colspan"), inside = Math.min(at.c + cs - 1, a.c1) - Math.max(at.c, a.c0) + 1;
        if (inside >= cs) at.cell.remove(); else setSpan(at.cell, "colspan", cs - inside);
      }
    });
    // (The columns' widths, if set, lose theirs.)
    const cols = [...t.querySelectorAll(":scope > colgroup > col")];
    if (cols.length) cols.slice(a.c0, a.c1 + 1).forEach((col) => col.remove());
    return true;
  }
  function merge(t, a) {
    const cells = cellsIn(t, a);
    if (cells.length < 2) return false;
    const first = cells[0];
    for (const other of cells.slice(1)) {
      if (other.textContent.trim() || other.querySelector("img, svg, math")) {
        if (first.textContent.trim() || first.querySelector("img, svg, math")) first.append(document.createElement("br"));
        first.append(...other.childNodes);
      }
      other.remove();
    }
    setSpan(first, "colspan", a.c1 - a.c0 + 1);
    setSpan(first, "rowspan", a.r1 - a.r0 + 1);
    return true;
  }
  function split(t, a) {
    const { g } = grid(t), done = new Set();
    let any = false;
    for (let r = a.r0; r <= a.r1; r += 1) for (let c = a.c0; c <= a.c1; c += 1) {
      const at = g[r] && g[r][c];
      if (!at || done.has(at.cell)) continue;
      done.add(at.cell);
      const rs = span(at.cell, "rowspan"), cs = span(at.cell, "colspan");
      if (rs === 1 && cs === 1) continue;
      any = true;
      // Its other places get empty cells of their own: in each row it covered, before the first cell to its right
      // (found before the spans go, while the grid still says where everything is).
      const now = grid(t), spots = [];
      for (let i = 1; i < rs; i += 1) {
        const r = at.r + i, tr = now.rows[r];
        if (!tr) continue;
        const after = [...tr.children].filter(isCell).find((x) => { const e = (now.g[r] || []).find((p) => p && p.cell === x && p.r === r); return e && e.c > at.c; });
        spots.push({ tr, after });
      }
      at.cell.removeAttribute("rowspan");
      at.cell.removeAttribute("colspan");
      const make = () => document.createElement(at.cell.localName);
      for (let j = 1; j < cs; j += 1) at.cell.after(make());
      for (const { tr, after } of spots) for (let j = 0; j < cs; j += 1) { if (after) after.before(make()); else tr.append(make()); }
    }
    return any;
  }
  const mergedIn = (t, a) => cellsIn(t, a).some((cell) => span(cell, "rowspan") > 1 || span(cell, "colspan") > 1);

  // One change of the selected table, by name; the table stays selected (draw.js's tableChange comes here too).
  function change(how) {
    const h = host(), t = tbl(h);
    if (!t || t.localName !== "table") return false;
    h.endText();
    const t2 = tbl(h); // (ending the typing may have drawn the slide anew)
    if (!t2 || t2.localName !== "table") return false;
    const which = selectedWhich(), a = target(t2, which);
    let done = true;
    if (how === "row-above" || how === "row-below") insertRow(t2, a, how === "row-below");
    else if (how === "col-left" || how === "col-right") insertCol(t2, a, how === "col-right");
    else if (how === "row-delete") done = deleteRows(t2, a);
    else if (how === "col-delete") done = deleteCols(t2, a);
    else if (how === "merge") done = merge(t2, a);
    else if (how === "split") done = split(t2, a);
    else if (how === "clear") { for (const cell of (rangeNow() ? cellsFor(t2) : cellsIn(t2, a))) cell.replaceChildren(); } // (every range's cells)
    else if (/^align-/.test(how)) {
      // (The selected cells alone; with none selected, the whole column of the cell last clicked, as before.)
      const side = how.slice(6), { rows, g } = grid(t2), seen = new Set();
      if (rangeNow()) for (const cell of cellsFor(t2)) h.setStyle(cell, { "text-align": side === "left" ? null : side });
      else rows.forEach((tr, r) => { for (let c = a.c0; c <= a.c1; c += 1) { const at = g[r][c]; if (at && !seen.has(at.cell)) { seen.add(at.cell); h.setStyle(at.cell, { "text-align": side === "left" ? null : side }); } } });
    } else return false;
    if (!done) { h.toast(how === "merge" ? "Select two or more cells to merge them: drag across them, or Shift+click." : how === "split" ? "This cell is not merged." : "A table keeps at least one row and one column."); return false; }
    if (how !== "clear" && !/^align-/.test(how)) range = null, more = [];
    // (As PowerPoint, the new row or column is where the next change acts.)
    if (how === "merge") last = { which, r: a.r0, c: a.c0 };
    else if (how === "row-above") last = { which, r: a.r0, c: a.c0 };
    else if (how === "row-below") last = { which, r: a.r1 + 1, c: a.c0 };
    else if (how === "col-left") last = { which, r: a.r0, c: a.c0 };
    else if (how === "col-right") last = { which, r: a.r0, c: a.c1 + 1 };
    else if (how === "row-delete") last = { which, r: Math.max(0, a.r0 - (grid(t2).rows.length <= a.r0 ? 1 : 0)), c: a.c0 };
    else if (how === "col-delete") last = { which, r: a.r0, c: Math.max(0, Math.min(a.c0, grid(t2).width - 1)) };
    h.commitSelect(t2);
    paint();
    return true;
  }
  // A highlight on the words of the range's cells (else every cell's), as the text's own: a <mark> around the words of
  // each cell, paragraph by paragraph and point by point; `value` a theme colour's class ("mark-accent"), #rrggbb, or
  // null for none. The marks those cells had go first. One commit.
  function markCells(value) {
    const h = host(), t = tbl(h);
    if (!t || t.localName !== "table") return false;
    h.endText();
    const t2 = tbl(h);
    if (!t2 || t2.localName !== "table") return false;
    const block = (n) => n.nodeType === 1 && /^(p|h[1-6]|blockquote|ul|ol|li|div|table)$/.test(n.localName), blank = (n) => n.nodeType === 3 && !n.data.trim();
    for (const cell of cellsFor(t2)) {
      for (const old of [...cell.querySelectorAll("mark")]) old.replaceWith(...old.childNodes);
      cell.normalize();
      if (!value) continue;
      for (const holder of [cell, ...cell.querySelectorAll("p, h1, h2, h3, h4, blockquote, li")]) {
        let run = [];
        const close = () => {
          while (run.length && blank(run[0])) run.shift();
          while (run.length && blank(run[run.length - 1])) run.pop();
          if (run.length) {
            const mark = t2.ownerDocument.createElement("mark");
            if (value.startsWith("mark-")) mark.className = value; else mark.setAttribute("style", `background-color:${value}`);
            run[0].before(mark);
            mark.append(...run);
          }
          run = [];
        };
        for (const n of [...holder.childNodes]) { if (block(n)) close(); else run.push(n); }
        close();
      }
    }
    h.commitSelect(t2);
    paint();
    return true;
  }
  // The cells Align text acts on: the range's, else every cell (as before, review item 9: "valign per cell then").
  // (With several ranges selected: the cells of all of them, each once.)
  function cellsFor(t) { const all = rangesNow(); return all.length ? [...new Set(all.flatMap((a) => cellsIn(t, whole(t, a))))] : [...t.querySelectorAll("td, th")]; }

  // Cell fill and borders (the colour picker, core/colour.js), on the range's cells, else every cell. A setting is null
  // (the theme's look), "none", a role (written var(--accent), so it follows the theme) or #rrggbb; one commit.
  const FALLBACK = { alert: "#e5484d", ok: "#30a46c" };
  const cssOf = (v) => (/^#/.test(v) ? v : FALLBACK[v] ? `var(--${v}, ${FALLBACK[v]})` : `var(--${v})`);
  function settingOf(css) {
    const v = String(css || "").trim();
    if (!v) return "";
    if (/^(transparent|none|0(px)?)$/.test(v)) return "none";
    const role = v.match(/var\(--([a-z]+)/);
    if (role) return role[1];
    const hex = v.match(/#[0-9a-f]{6}/i);
    return hex ? hex[0].toLowerCase() : "";
  }
  // A cell's border as the file has it (style="border: 2px dashed var(--accent)"): {w (px), s (solid, dashed, dotted,
  // double), c (the CSS colour)}, null without one, {none} for border: 0.
  function borderOf(cell, side) {
    // (From the attribute as written: the browser's style object would say a #rrggbb as rgb().) Without `side` the
    // border all round, else the first side said by itself; with it, that side's (its own, else the border all round).
    const said = (name) => (String(cell.getAttribute("style") || "").match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i")) || [])[1];
    const m = side ? said("border-" + side) || said("border") : said("border") || SIDES.map((s) => said("border-" + s)).find((v) => v && !/^(0(px)?|none)$/.test(v.trim()));
    const v = m ? m.trim() : "";
    if (!v) return null;
    if (/^(0(px)?|none)$/.test(v)) return { none: true };
    const w = v.match(/(\d+(?:\.\d+)?)px/), s = v.match(/\b(solid|dashed|dotted|double)\b/);
    const c = v.replace(/(\d+(?:\.\d+)?)px/, "").replace(/\b(solid|dashed|dotted|double)\b/, "").trim();
    return { w: w ? Number(w[1]) : 1, s: s ? s[1] : "solid", c: c || "var(--text)" };
  }
  const DASH_CSS = { "": "solid", dash: "dashed", dot: "dotted", double: "double" };
  function colourCells(what, value) {
    const h = host(), t = tbl(h);
    if (!t || t.localName !== "table") return false;
    h.endText();
    const t2 = tbl(h);
    if (!t2 || t2.localName !== "table") return false;
    for (const cell of cellsFor(t2)) {
      if (what === "text") { h.setStyle(cell, { color: !value || value === "none" ? null : cssOf(value) }); continue; }
      if (what === "fill") { h.setStyle(cell, { "background-color": !value ? null : value === "none" ? "transparent" : cssOf(value) }); continue; }
      // A border's colour keeps its width and dash; a width or dash keeps its colour (the text's when there was none).
      const now = borderOf(cell);
      const was = now && !now.none ? now : { w: 1, s: "solid", c: "var(--text)" };
      let css;
      if (what === "border") css = !value ? null : value === "none" ? "0" : `${was.w}px ${was.s} ${cssOf(value)}`;
      else if (what === "width") css = `${value}px ${was.s} ${was.c}`;
      else css = value === "none" ? "0" : `${was.w}px ${DASH_CSS[value || ""]} ${was.c}`;
      h.setStyle(cell, { border: css, ...Object.fromEntries(SIDES.map((s) => ["border-" + s, null])) });
    }
    h.commitSelect(t2);
    paint();
    return true;
  }
  // Which sides of the cells carry a border (PowerPoint's Borders): every side, the selection's outside or inside, one
  // side, or none, drawn with the cells' border now (else 1 px solid in the text's colour). A side left out keeps what it
  // had. Written border all round where the four sides agree, else border-top, -right, -bottom, -left (format/SPEC.md).
  const SIDES = ["top", "right", "bottom", "left"];
  const WHICH = [["all", "All borders"], ["outside", "Outside borders"], ["inside", "Inside borders"], ["top", "Top border"], ["bottom", "Bottom border"],
    ["left", "Left border"], ["right", "Right border"], ["none", "No borders"]];
  function sideCss(cell, side) {
    const b = borderOf(cell, side);
    return !b ? null : b.none ? "0" : `${b.w}px ${b.s} ${b.c}`;
  }
  function borderSides(which) {
    const h = host(), t = tbl(h);
    if (!t || t.localName !== "table") return false;
    h.endText();
    const t2 = tbl(h);
    if (!t2 || t2.localName !== "table") return false;
    // (Outside and inside are each range's own: with several ranges selected, each is given its sides.)
    const { rows, width } = grid(t2), areas = rangesNow().length ? rangesNow().map((a) => whole(t2, a)) : [{ r0: 0, c0: 0, r1: rows.length - 1, c1: width - 1 }];
    const pens = cellsFor(t2).map((cell) => borderOf(cell)).filter((b) => b && !b.none);
    const pen = pens.length ? `${pens[0].w}px ${pens[0].s} ${pens[0].c}` : "1px solid var(--text)";
    for (const area of areas) for (const cell of cellsIn(t2, area)) {
      const at = placeOf(t2, cell), out = { top: at.r === area.r0, bottom: at.r + at.rs - 1 === area.r1, left: at.c === area.c0, right: at.c + at.cs - 1 === area.c1 };
      const now = Object.fromEntries(SIDES.map((s) => [s, sideCss(cell, s)]));
      for (const s of SIDES) {
        const on = which === "all" || which === s || (which === "outside" && out[s]) || (which === "inside" && !out[s]);
        if (which === "none") now[s] = "0"; else if (on) now[s] = pen;
      }
      const same = SIDES.every((s) => now[s] === now.top);
      h.setStyle(cell, { border: same ? now.top : null, ...Object.fromEntries(SIDES.map((s) => ["border-" + s, same ? null : now[s]])) });
    }
    h.commitSelect(t2);
    paint();
    return true;
  }
  // The sides set now, as WHICH's word where every cell agrees on one ("" otherwise).
  function sidesNow() {
    const h = host(), t = tbl(h);
    if (!t || t.localName !== "table") return "";
    const seen = new Set(cellsFor(t).map((cell) => { const on = SIDES.filter((s) => { const v = sideCss(cell, s); return v && v !== "0"; }); return on.length === 4 ? "all" : on.length ? on.join(" ") : "none"; }));
    return seen.size === 1 ? [...seen][0] : "";
  }
  // What the cells have now, as a setting: one for all of them, or null when they differ. "width" in px (0 without a
  // border), "dash" as the format's names ("" solid, dash, dot, double, none).
  function cellColour(what) {
    const h = host(), t = tbl(h);
    if (!t || t.localName !== "table") return null;
    const one = (cell) => {
      if (what === "fill") return settingOf(cell.style.getPropertyValue("background-color"));
      if (what === "text") return settingOf(cell.style.getPropertyValue("color"));
      const b = borderOf(cell);
      if (what === "width") return b && !b.none ? b.w : 0;
      if (what === "dash") return !b || b.none ? "none" : Object.keys(DASH_CSS).find((k) => DASH_CSS[k] === b.s) || "";
      return settingOf(cell.style.getPropertyValue("border") || cell.style.getPropertyValue("border-color"));
    };
    const seen = new Set(cellsFor(t).map(one));
    return seen.size === 1 ? [...seen][0] : null;
  }
  const canMerge = () => { const a = rangeNow(), t = a && sourceTable(a.which); return !!t && cellsIn(t, whole(t, a)).length > 1; };
  const canSplit = () => { const h = host(), t = tbl(h); if (!t || t.localName !== "table") return false; return mergedIn(t, target(t, selectedWhich())); };

  // ---------------------------------------------------------------- the pointer: cells by dragging, Shift+click, column edges
  let press = null; // { which, cell (in the page), x, y, cells: true once a range started }
  let edgeTwice = null; // (the column edge last pressed, for its double click)
  let edge = null;  // { which, k (the column edge after column k), x0, widths (px), left (px of the table), guide }
  // (A press on one of the box's handles or its frame is the editor's: the top and bottom handles sit on a column's edge.)
  const onHandle = (event) => !!(event.target.closest && event.target.closest(".edit-handle, .edit-edge"));
  // The column edge near a point of the selected table, if any: { k, x } (client px), between columns k and k+1.
  function edgeNear(shown, x, y) {
    const r = shown.getBoundingClientRect();
    if (y < r.top || y > r.bottom) return null;
    const { g, width } = grid(shown);
    const bounds = [];
    for (let c = 0; c < width - 1; c += 1) {
      for (const row of g) { const at = row[c]; if (at && at.c + span(at.cell, "colspan") - 1 === c) { bounds.push({ k: c, x: at.cell.getBoundingClientRect().right }); break; } }
    }
    // (Not inside a merged cell that lies across the edge: there is no edge to take hold of there.)
    const under = cellAt(x, y), box = under && under.closest("table") === shown ? under.getBoundingClientRect() : null;
    const col = bounds.find((b) => Math.abs(b.x - x) <= 4);
    if (col) return box && box.left < col.x - 4 && box.right > col.x + 4 ? null : col;
    if (x < r.left || x > r.right) return null;
    // (Else the edge between two rows: { k, y, row: true }, between rows k and k+1.)
    for (let k = 0; k < g.length - 1; k += 1) {
      const at = g[k].find((p) => p && p.r + span(p.cell, "rowspan") - 1 === k), line = at ? at.cell.getBoundingClientRect().bottom : 0;
      if (at && Math.abs(line - y) <= 4) return box && box.top < line - 4 && box.bottom > line + 4 ? null : { k, y: line, row: true };
    }
    return null;
  }
  // The columns' widths written: shares of the table's width in <colgroup> (in the format), so the table keeps its own
  // width and the columns share any change of it in proportion.
  function writeCols(t, widths) {
    const total = widths.reduce((s, w) => s + w, 0);
    let group = t.querySelector(":scope > colgroup");
    if (!group) { group = document.createElement("colgroup"); const cap = t.querySelector(":scope > caption"); if (cap) cap.after(group); else t.prepend(group); }
    group.replaceChildren(...widths.map((w) => { const col = document.createElement("col"); col.setAttribute("style", `width:${Math.round((w / total) * 1000) / 10}%`); return col; }));
  }
  // The rows' heights written (px of the slide, one per row; `only` the rows that changed). A table whose box has a
  // height fills it, so every row is written as its share of it (a body row in per cent, a header row in px: see
  // shareRows); a table as high as its rows need has each changed row's height in px, which a row's words can exceed.
  const boxOf = (t) => t.parentElement;
  const filled = (t) => { const box = boxOf(t); return !!box && (!!box.style.height || box.getAttribute("data-h") === "fill"); };
  function writeRows(h, t, heights, only) {
    const rows = trsOf(t), total = heights.reduce((s, v) => s + v, 0), full = filled(t);
    rows.forEach((tr, i) => {
      if (!full && !only.includes(i)) return;
      const head = tr.parentElement.localName === "thead";
      h.setStyle(tr, { height: full && !head ? Math.round((heights[i] / total) * 1000) / 10 + "%" : Math.round(heights[i]) + "px" });
    });
  }
  const rowHeights = (shown) => trsOf(shown).map((tr) => tr.offsetHeight);
  // Distribute columns or rows evenly, as PowerPoint's: the columns (rows) the selected cells touch, or all of the
  // table's with no cells selected, each get the same width (height); their total stays.
  function touched(what) {
    const which = selectedWhich(), shown = which >= 0 ? liveTable(which) : null;
    if (!shown) return [];
    const { rows, width } = grid(shown), n = what === "rows" ? rows.length : width, all = rangesNow(), on = new Set();
    if (!all.length) return [...Array(n).keys()];
    for (const a of all) { const b = whole(shown, a); for (let i = what === "rows" ? b.r0 : b.c0; i <= (what === "rows" ? b.r1 : b.c1); i += 1) on.add(i); }
    return [...on].sort((x, y) => x - y);
  }
  const canEven = (what) => touched(what).length > 1;
  function even(what) {
    const h = host(), which = selectedWhich(), set = touched(what);
    if (!h || set.length < 2) return false;
    h.endText();
    const shown = liveTable(which), t = sourceTable(which);
    if (!shown || !t) return false;
    const sizes = what === "rows" ? rowHeights(shown) : columnWidths(shown), each = set.reduce((s, i) => s + sizes[i], 0) / set.length;
    for (const i of set) sizes[i] = each;
    if (what === "rows") writeRows(h, t, sizes, set); else writeCols(t, sizes);
    h.commitSelect(t);
    paint();
    return true;
  }
  // A column as wide as its widest cell's words need (a double click on its right edge, as a spreadsheet's): the table
  // gets wider or narrower by the difference, the other columns keep their widths; it grows no further than its room.
  function fitColumn(which, k) {
    const h = host(), shown = liveTable(which), t = sourceTable(which);
    if (!h || !shown || !t) return false;
    const { g } = grid(shown), zoom = shown.getBoundingClientRect().width / (shown.offsetWidth || 1);
    let need = 0;
    for (const row of g) {
      const at = row[k];
      if (!at || at.c !== k || span(at.cell, "colspan") !== 1) continue;
      const had = at.cell.style.whiteSpace, words = document.createRange(), css = getComputedStyle(at.cell);
      at.cell.style.whiteSpace = "nowrap";
      words.selectNodeContents(at.cell);
      const side = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) + parseFloat(css.borderLeftWidth) + parseFloat(css.borderRightWidth);
      need = Math.max(need, words.getBoundingClientRect().width / zoom + side);
      at.cell.style.whiteSpace = had;
    }
    if (!need) return false;
    const widths = columnWidths(shown).map((w) => w / zoom);
    let by = Math.ceil(need) + 1 - widths[k];
    // (It stops where the table has no more room: its area's width, or the slide's right edge for one placed by hand.)
    const frame = h.liveOf(boxOf(t)), into = frame && frame.parentElement;
    if (by > 0 && into) {
      const css = getComputedStyle(into), total = widths.reduce((sum, w) => sum + w, 0);
      const room = h.lifted(boxOf(t)) ? window.Reveal.getConfig().width - frame.offsetLeft : into.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      by = Math.min(by, Math.max(0, Math.floor(room - total)));
    }
    if (Math.abs(by) < 1) return false;
    widths[k] += by;
    writeCols(t, widths);
    h.setStyle(boxOf(t), { width: Math.round(widths.reduce((s, w) => s + w, 0)) + "px" });
    h.commitSelect(t);
    return true;
  }
  function columnWidths(shown) {
    const { g, width } = grid(shown), out = [];
    for (let c = 0; c < width; c += 1) {
      let w = 0;
      for (const row of g) { const at = row[c]; if (at && span(at.cell, "colspan") === 1) { w = at.cell.getBoundingClientRect().width; break; } }
      out.push(w);
    }
    // (A column with only merged cells: shares what is left of the table's width.)
    const total = shown.getBoundingClientRect().width, known = out.filter(Boolean).reduce((s, w) => s + w, 0), unknown = out.filter((w) => !w).length;
    return out.map((w) => w || Math.max(8, (total - known) / Math.max(1, unknown)));
  }
  window.addEventListener("pointermove", (event) => {
    const h = host();
    if (!h) return;
    if (edge) {
      event.preventDefault();
      event.stopPropagation();
      const min = edge.row ? 12 : 24, by = edge.row ? event.clientY - edge.y0 : event.clientX - edge.x0, a = edge.sizes[edge.k], b = edge.sizes[edge.k + 1];
      const d = Math.max(min - a, Math.min(b - min, by));
      edge.d = d;
      if (edge.row) edge.guide.style.top = edge.y0 + d + "px"; else edge.guide.style.left = edge.x0 + d + "px";
      return;
    }
    if (press && (event.buttons & 1)) {
      let cell = cellAt(event.clientX, event.clientY);
      const shown = liveTable(press.which);
      // (Inside the cells of the selected table a drag selects, as PowerPoint's: the table moves by its frame's edge.)
      if (!press.cells && (!cell || cell === press.cell || cell.closest("table") !== shown)) { event.stopPropagation(); return; }
      event.preventDefault();
      event.stopPropagation();
      if (!press.cells) {
        // From one cell into another: cells are being selected, not words, and the table does not move.
        press.cells = true;
        if (h.editing) h.endText();
        h.dropDrag();
        getSelection().removeAllRanges();
        document.documentElement.classList.add("edit-cells-dragging");
        // (Ending the typing draws the slide anew: the cell under the pointer is found again in the table drawn now, or
        // the first move into the next cell lights nothing, and a drag that stops there selects no cells.)
        cell = cellAt(event.clientX, event.clientY);
      }
      const now = liveTable(press.which), from = now && placeOf(now, cellAt(press.x, press.y) || press.cell), to = now && cell && cell.closest("table") === now ? placeOf(now, cell) : null;
      if (!from || !to) return;
      setRange(press.which, whole(now, { r0: Math.min(from.r, to.r), c0: Math.min(from.c, to.c), r1: Math.max(from.r + from.rs - 1, to.r + to.rs - 1), c1: Math.max(from.c + from.cs - 1, to.c + to.cs - 1) }), from);
      return;
    }
    // The column edge under the pointer, on the selected table: the resize cursor.
    const which = selectedWhich(), shown = which >= 0 && liveTable(which);
    const near = shown && !h.editing && !event.buttons && !onHandle(event) ? edgeNear(shown, event.clientX, event.clientY) : null;
    document.documentElement.classList.toggle("edit-col-edge", !!near && !near.row);
    document.documentElement.classList.toggle("edit-row-edge", !!near && !!near.row);
  }, true);
  // A table made higher or lower by a handle: its rows share the change in proportion to their heights. The table fills
  // its box (theme/deck.css: height 100% where the box has a height), and each row keeps the share of the height it
  // had when the drag began, as plain CSS in the file: a body row its share in per cent (<tr style="height:46%">), a
  // header row in px, since a browser gives a <thead> none of a table's spare height and no per cent. While the box
  // moves the shares are drawn in the page only; the slide gets them when the button is let go, which this file hears
  // before the editor does (window, capture), so the editor's end of the drag writes them in the same step. (Written
  // into the slide while the drag was under way, they stopped the editor's drag in Firefox.)
  let pulled = null; // { which, shares (of each row), y, old (the page's rows' heights as they were, for Esc), moved }
  const trsOf = (t) => [...t.rows];
  const shareOf = (tr, share, high) => (tr.parentElement.localName === "thead" ? Math.round(share * high) + "px" : Math.round(share * 1000) / 10 + "%");
  function shareRows(p, y) {
    const shown = liveTable(p.which), live = shown ? trsOf(shown) : [];
    if (live.length !== p.shares.length) return;
    if (!p.old) p.old = live.map((tr) => tr.style.height);
    // (The header's px from the height the box is being given, not the one it has: Firefox reckons a table's least
    // height from a row in px and the others' per cents together, so a header left high keeps the box from getting
    // lower, and the editor's drag, which measures the box, then changes nothing. While the pointer moves that height
    // is reckoned from the pointer; let go, it is the one the editor gave the box.)
    const box = shown.parentElement, high = y === undefined ? parseFloat(box.style.height) || shown.offsetHeight : Math.max(1, p.start + p.sign * (y - p.y) / p.zoom);
    p.shares.forEach((share, i) => { live[i].style.height = shareOf(live[i], share, high); });
  }
  window.addEventListener("pointerdown", (event) => {
    const handle = event.button === 0 && event.target.closest && event.target.closest(".edit-handle"), which = handle ? selectedWhich() : -1;
    const shown = which >= 0 ? liveTable(which) : null;
    pulled = null;
    if (!shown || !/[ns]/.test(handle.dataset.h || "")) return;
    const heights = trsOf(shown).map((tr) => tr.offsetHeight), total = heights.reduce((s, v) => s + v, 0);
    if (total) pulled = { which, shares: heights.map((v) => v / total), y: event.clientY, old: null, moved: false,
      start: shown.offsetHeight, sign: /n/.test(handle.dataset.h) ? -1 : 1, zoom: shown.getBoundingClientRect().height / (shown.offsetHeight || 1) || 1 };
  }, true);
  window.addEventListener("pointermove", (event) => {
    if (!pulled || !(event.buttons & 1)) return;
    if (!pulled.moved && Math.abs(event.clientY - pulled.y) < 2) return;
    pulled.moved = true;
    shareRows(pulled, event.clientY);
  }, true);
  window.addEventListener("pointerup", () => {
    const p = pulled, h = host();
    pulled = null;
    if (!p || !p.moved || !h) return;
    shareRows(p);
    const shown = liveTable(p.which), t = sourceTable(p.which), rows = t ? trsOf(t) : [], live = shown ? trsOf(shown) : [];
    if (rows.length !== p.shares.length || live.length !== rows.length) return;
    rows.forEach((tr, i) => h.setStyle(tr, { height: live[i].style.height || null }));
  }, true);
  // (Esc ends a drag with nothing changed: the page's rows as they were.)
  window.addEventListener("keydown", (event) => {
    const p = pulled, shown = p && p.old && event.key === "Escape" ? liveTable(p.which) : null;
    if (!shown) return;
    pulled = null;
    trsOf(shown).forEach((tr, i) => { tr.style.height = p.old[i] || ""; });
  }, true);
  let downed = null; // { which, r, c, t }: the cell last pressed in, for a double click
  window.addEventListener("pointerdown", (event) => {
    const h = host();
    press = null;
    if (!h || event.button !== 0 || !event.target.closest || event.target.closest(".edit-ui")) return;
    // (A press on a handle or the frame is the editor's own. A handle sits on the table's edge, and Firefox counts the
    // cell under that edge as under the pointer: the press was taken for one in a cell, and its moves never reached the
    // editor's drag.)
    if (onHandle(event)) return;
    const which = selectedWhich(), shown = which >= 0 ? liveTable(which) : null;
    const cell = cellAt(event.clientX, event.clientY), anchor = last;
    if (cell && !event.shiftKey) remember(cell);
    // A column's edge of the selected table: dragged, the widths of the two columns beside it.
    const near = shown && !h.editing && !onHandle(event) ? edgeNear(shown, event.clientX, event.clientY) : null;
    if (near) {
      event.preventDefault();
      event.stopPropagation();
      // (A second press on the same column edge soon after: a double click, the column fits its words.)
      const twice = !near.row && edgeTwice && edgeTwice.k === near.k && edgeTwice.which === which && event.timeStamp - edgeTwice.t < 450;
      edgeTwice = twice || near.row ? null : { k: near.k, which, t: event.timeStamp };
      if (twice) { fitColumn(which, near.k); return; }
      const r = shown.getBoundingClientRect(), guide = h.el("div", { className: near.row ? "edit-col-guide edit-row-guide" : "edit-col-guide" });
      if (near.row) Object.assign(guide.style, { top: near.y + "px", left: r.left + "px", width: r.width + "px" });
      else Object.assign(guide.style, { left: near.x + "px", top: r.top + "px", height: r.height + "px" });
      document.body.append(guide);
      edge = near.row ? { which, row: true, k: near.k, y0: near.y, sizes: trsOf(shown).map((tr) => tr.getBoundingClientRect().height), guide, d: 0 }
        : { which, k: near.k, x0: near.x, sizes: columnWidths(shown), guide, d: 0 };
      return;
    }
    const inSelected = cell && shown && cell.closest("table") === shown;
    const typingIn = cell && h.editing && h.editing.live && (h.editing.live === cell || h.editing.live.contains(cell) || cell.contains(h.editing.live));
    if (inSelected && event.shiftKey && !h.editing && anchor && anchor.which === which) {
      // Shift+click: the cells from the one last clicked to this one (which stays the anchor).
      event.preventDefault();
      event.stopPropagation();
      const from = range && range.which === which ? { r: range.fr, c: range.fc, rs: 1, cs: 1 } : { r: anchor.r, c: anchor.c, rs: 1, cs: 1 }, to = placeOf(shown, cell);
      setRange(which, whole(shown, { r0: Math.min(from.r, to.r), c0: Math.min(from.c, to.c), r1: Math.max(from.r, to.r + to.rs - 1), c1: Math.max(from.c, to.c + to.cs - 1) }), from);
      return;
    }
    if (inSelected && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
      // Ctrl+click (⌘ on a Mac), as a spreadsheet's: the ranges selected are kept and this cell starts one more (a drag
      // from here grows it); on a cell already selected, that cell is taken out of the selection. A cell typed in is
      // the first range.
      event.preventDefault();
      event.stopPropagation();
      let typed = null;
      if (h.editing) { const c = h.editing.cell || h.editing.inCell, live = c && h.liveOf(c); typed = live && live.closest("table") === shown ? placeOf(shown, live) : null; h.endText(); }
      const now = liveTable(which), hit = now && cellAt(event.clientX, event.clientY), to = hit && hit.closest("table") === now ? placeOf(now, hit) : null;
      if (!to || selectedWhich() !== which) return;
      const box = { r0: to.r, c0: to.c, r1: to.r + to.rs - 1, c1: to.c + to.cs - 1 }, plain = ({ r0, c0, r1, c1 }) => ({ r0, c0, r1, c1 });
      const all = rangeNow() ? rangesNow().map(plain) : typed ? [{ r0: typed.r, c0: typed.c, r1: typed.r + typed.rs - 1, c1: typed.c + typed.cs - 1 }] : [];
      last = { which, r: to.r, c: to.c };
      if (all.some((a) => holds(a, to))) {
        const left = all.flatMap((a) => without(a, box));
        if (!left.length) { clear(); return; }
        const end = left.pop();
        more = left;
        range = { which, ...end, fr: end.r0, fc: end.c0, tr: end.r1, tc: end.c1 };
        paint();
        h.refresh();
        return;
      }
      more = all;
      range = { which, ...box }; // (so that setRange keeps the others: they are this table's)
      setRange(which, box, { r: to.r, c: to.c }, { r: to.r, c: to.c });
      press = { which, cell: hit, x: event.clientX, y: event.clientY, cells: false };
      return;
    }
    // (only: the press is in the one cell selected, level 2 already: the click goes one level deeper, the editor types in it.)
    const now = rangeNow(), here = inSelected && !typingIn ? placeOf(shown, cell) : null;
    const only = !!now && !!here && !more.length && now.r0 === here.r && now.c0 === here.c && now.r1 === here.r + span(cell, "rowspan") - 1 && now.c1 === here.c + span(cell, "colspan") - 1;
    // (A press on the slide lets the cells go; one on a bar, a menu or a panel does not: it is about to act on them.)
    if (rangeNow() && !(event.shiftKey && inSelected) && event.target.closest(".reveal")) { range = null, more = []; paint(); }
    // (pick: a press in a cell of the selected table, not the one typed in and not the one selected: let go there, that
    // cell is the one selected, level 2. A second press on the same cell, soon after or later, and the editor types in
    // it, level 3.)
    const at = inSelected && !typingIn && !event.shiftKey && !only ? placeOf(shown, cell) : null;
    const twice = !!at && !!downed && downed.which === which && downed.r === at.r && downed.c === at.c && event.timeStamp - downed.t < 450;
    const table = cell && cell.closest("table"), first = table && table.closest(".reveal") ? placeOf(table, cell) : null;
    downed = twice || !first ? null : { which: whichOf(table), r: first.r, c: first.c, t: event.timeStamp };
    if (inSelected || typingIn) press = { which: whichOf(cell.closest("table")), cell, x: event.clientX, y: event.clientY, cells: false, pick: twice ? null : at };
  }, true);
  window.addEventListener("pointerup", (event) => {
    const h = host();
    if (edge) {
      event.preventDefault();
      event.stopPropagation();
      const e = edge;
      edge = null;
      e.guide.remove();
      if (Math.abs(e.d) < 1 || !h) return;
      const sizes = e.sizes.slice();
      sizes[e.k] += e.d;
      sizes[e.k + 1] -= e.d;
      const t = sourceTable(e.which), shown = liveTable(e.which);
      if (!t || !shown) return;
      if (e.row) {
        // The two rows beside the edge: the upper one higher or lower, the lower one by as much the other way.
        const zoom = shown.getBoundingClientRect().height / (shown.offsetHeight || 1);
        writeRows(h, t, sizes.map((v) => v / zoom), [e.k, e.k + 1]);
      } else writeCols(t, sizes);
      h.commitSelect(t);
      return;
    }
    if (press && press.cells) {
      event.preventDefault();
      event.stopPropagation();
      document.documentElement.classList.remove("edit-cells-dragging");
    } else if (press && press.pick && h) {
      // A click in a cell of the selected table: the cell is selected, not typed in (the editor's own second click, which
      // types, is not let through); typing in another cell of the table ends first.
      const p = press;
      press = null;
      event.preventDefault();
      event.stopPropagation();
      h.dropDrag();
      if (h.editing) h.endText();
      pick(p.which, p.pick.r, p.pick.c);
      return;
    }
    press = null;
  }, true);
  // A right-click on a cell: the cell the menu's rows and columns are about (a range it is in is kept).
  window.addEventListener("contextmenu", (event) => {
    const cell = event.target.closest && event.target.closest(".reveal td, .reveal th");
    if (!cell) return;
    const a = rangeNow(), shown = cell.closest("table"), at = placeOf(shown, cell);
    if (a && at && !rangesNow().some((one) => holds(one, at))) { range = null, more = []; paint(); }
    remember(cell);
  }, true);
  // ---------------------------------------------------------------- keys with cells selected, as a spreadsheet's
  // One cell selected and not typed in: the range is that cell (a merged cell: all its places).
  function pick(which, r, c) {
    const h = host(), t = liveTable(which), at = t && grid(t).g[r] && grid(t).g[r][c];
    if (!h || !at) return false;
    if (selectedWhich() !== which && h.sourceOf(t)) h.select(h.sourceOf(t));
    last = { which, r: at.r, c: at.c };
    more = []; // (one cell alone: an arrow, Tab or Enter starts over)
    setRange(which, { r0: at.r, c0: at.c, r1: at.r + span(at.cell, "rowspan") - 1, c1: at.c + span(at.cell, "colspan") - 1 }, { r: at.r, c: at.c }, { r: at.r, c: at.c });
    return true;
  }
  // An arrow: the cell beside the one the range started from (nowhere at the table's edge); with Shift, the range's far
  // end moves and the cell it started from stays.
  function step(dr, dc, extend) {
    const a = rangeNow(), t = a && liveTable(a.which);
    if (!t) return;
    const { g, rows, width } = grid(t);
    if (extend) {
      const to = { r: Math.max(0, Math.min(rows.length - 1, a.tr + dr)), c: Math.max(0, Math.min(width - 1, a.tc + dc)) };
      setRange(a.which, whole(t, { r0: Math.min(a.fr, to.r), c0: Math.min(a.fc, to.c), r1: Math.max(a.fr, to.r), c1: Math.max(a.fc, to.c) }), { r: a.fr, c: a.fc }, to);
      return;
    }
    const at = g[a.fr] && g[a.fr][a.fc];
    if (!at) return;
    const r = dr > 0 ? at.r + span(at.cell, "rowspan") : dr < 0 ? at.r - 1 : a.fr, c = dc > 0 ? at.c + span(at.cell, "colspan") : dc < 0 ? at.c - 1 : a.fc;
    if (g[r] && g[r][c]) pick(a.which, r, c); else pick(a.which, at.r, at.c);
  }
  // Tab: the next cell, row after row; from the last cell a row is added and its first cell is the one (as Word and
  // PowerPoint). Shift+Tab: the cell before (from the first: nowhere). From `from` ({ which, r, c }), else the range's.
  function tab(back, from) {
    const a = from || (rangeNow() && { which: range.which, r: range.fr, c: range.fc }), t = a && liveTable(a.which);
    if (!t) return;
    const at = grid(t).g[a.r] && grid(t).g[a.r][a.c], cells = [...t.querySelectorAll("td, th")];
    const k = cells.indexOf(at && at.cell) + (back ? -1 : 1);
    if (!at) return;
    if (k < 0) { pick(a.which, at.r, at.c); return; }
    if (k >= cells.length) {
      const n = grid(t).rows.length, h = host();
      if (selectedWhich() !== a.which && h.sourceOf(t)) h.select(h.sourceOf(t));
      last = { which: a.which, r: n - 1, c: 0 };
      range = null, more = [];
      change("row-below");
      pick(a.which, n, 0);
      return;
    }
    const p = placeOf(t, cells[k]);
    pick(a.which, p.r, p.c);
  }
  // Typing starts in the cell the range started from: its words chosen, so what is typed replaces them (a letter), or
  // the cursor at their end (F2).
  function type(replace) {
    const a = rangeNow(), h = host(), t = a && liveTable(a.which), at = t && grid(t).g[a.fr] && grid(t).g[a.fr][a.fc];
    if (!at) return false;
    last = { which: a.which, r: at.r, c: at.c };
    range = null, more = [];
    paint();
    if (!h.startText(at.cell)) return false;
    if (replace) { h.chooseAll(); return true; }
    const text = h.editing.live, end = document.createRange();
    end.selectNodeContents(text.lastElementChild || text);
    end.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(end);
    return true;
  }
  // Each key is a named action (keys.table.…, core/settings.defaults.jsonc). Esc lets the cells go (one layer: the table
  // stays selected); Delete empties them. Esc while typing in a cell ends the typing (the editor's own) and the cell is
  // then the one selected.
  window.addEventListener("keydown", (event) => {
    const h = host(), keys = window.SlideCore && window.SlideCore.keys;
    if (!h || !keys) return;
    if (h.editing) {
      const cell = h.editing.cell || h.editing.inCell, live = cell && keys.is(event, "editor.back") && h.liveOf(cell);
      const t = live && live.closest("table"), at = t && placeOf(t, live), which = t ? whichOf(t) : -1;
      if (at) setTimeout(() => { if (!h.editing && selectedWhich() === which && !rangeNow()) pick(which, at.r, at.c); }, 0);
      return;
    }
    if (!rangeNow() || event.target.closest && event.target.closest("input, textarea, select, [contenteditable='true'], .edit-ui")) return;
    const take = () => { event.preventDefault(); event.stopPropagation(); };
    const is = (name, how) => keys.is(event, "table." + name, how);
    if (event.key === "Escape") { take(); clear(); return; }
    if (keys.is(event, "editor.delete")) { take(); change("clear"); return; }
    for (const [name, dr, dc] of [["left", 0, -1], ["right", 0, 1], ["up", -1, 0], ["down", 1, 0]]) {
      if (is(name, { shift: true })) { take(); step(dr, dc, event.shiftKey); return; }
    }
    if (is("next-cell")) { take(); tab(false); return; }
    if (is("prev-cell")) { take(); tab(true); return; }
    // (Enter, the key that goes to the cell below while typing: with a cell selected it goes into the cell, as F2 does.)
    if (is("edit-cell") || is("cell-below")) { take(); type(false); return; }
    // A letter, a digit or a sign: typing starts in the cell and the key is typed there by the browser, over its words.
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && type(true)) event.stopPropagation();
  }, true);

  // ---------------------------------------------------------------- keys while typing in a cell (editor.js's keyDown asks)
  // Tab and Shift+Tab end the typing and select the next cell or the one before, as a spreadsheet does (Tab in the last
  // cell adds a row; Shift+Tab in the first stays there); Enter ends it and selects the cell below. Ctrl+A: the cell's
  // words; again: all the cells. The arrows move in the cell's text as anywhere, and stop at its ends. True when the
  // key was taken here.
  let allWords = null; // the typing whose cell's words a Ctrl+A chose
  function typingKey(event) {
    const h = host(), e = h && h.editing;
    if (!e || !(e.cell || e.inCell)) return false;
    const live = h.liveOf(e.cell || e.inCell), shown = live && live.closest("table");
    const at = shown && placeOf(shown, live);
    if (!at) return false;
    const which = whichOf(shown), mod = event.ctrlKey || event.metaKey, sel = getSelection();
    const plain = !mod && !event.altKey && !event.shiftKey && !!e.cell; // (a paragraph of a cell typed in alone: Tab only)
    if (e.cell && window.SlideCore.keys.is(event, "editor.select-all")) {
      const words = sel.toString().replace(/\s+/g, "") === e.live.textContent.replace(/[\s​]+/g, "");
      if (allWords === e && words) {
        allWords = null;
        h.endText();
        const again = liveTable(which);
        if (!again || !h.sourceOf(again)) return true;
        h.select(h.sourceOf(again));
        const { rows, width } = grid(again);
        setRange(which, { r0: 0, c0: 0, r1: rows.length - 1, c1: width - 1 });
        return true;
      }
      h.chooseAll();
      allWords = e;
      return true;
    }
    const keys = window.SlideCore.keys, from = { which, r: at.r, c: at.c };
    // Typing ends (a step, if the cell changed; the slide may be drawn anew) and a cell is the one selected.
    const leave = (go) => { h.endText(); const again = liveTable(which); if (again && h.sourceOf(again)) { h.select(h.sourceOf(again)); go(); } return true; };
    if (keys.is(event, "table.next-cell")) return leave(() => tab(false, from));
    if (keys.is(event, "table.prev-cell")) return leave(() => tab(true, from));
    // Enter: the cell below (the last row's: that cell). Only in a cell typed as one text: in a paragraph or a list's
    // point inside a cell, Enter is the next paragraph or point, or a list could not be written there.
    const inside = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    const block = inside && inside.closest("li, td, th"), listed = !!block && block.localName === "li" && live.contains(block); // (a cell's paragraphs are left as a plain cell is: an imported cell holds one)
    if (plain && !listed && keys.is(event, "table.cell-below")) return leave(() => { const t = liveTable(which), g = t && grid(t).g, r = at.r + at.rs; pick(which, g && g[r] && g[r][at.c] ? r : at.r, at.c); });
    // (Shift+Enter is a new line in the cell: the editor's own. The arrows move in the cell's text and stop at its ends:
    // they never go on into the next cell, Benjamin 2026-12-22. Esc, then an arrow, does.)
    return false;
  }
  // A range of cells pasted (from a spreadsheet, a table of a page or a document) while typing in a cell fills the
  // table's cells from that cell on, right and down, as PowerPoint and Google Slides do: what the cells said is
  // replaced, rows and columns are added where the range runs past the table, and it is one step; the cells filled are
  // then the ones selected. `rows`: each row's cells as HTML. (A place a merged cell covers takes nothing.)
  function fill(rows) {
    const h = host(), e = h && h.editing, cell = e && (e.cell || e.inCell);
    const shown = cell && h.liveOf(cell) && h.liveOf(cell).closest("table");
    if (!shown || !rows.length) return false;
    const at = placeOf(shown, h.liveOf(cell));
    return !!at && fillAt(whichOf(shown), at, rows);
  }
  function fillAt(which, at, rows) {
    const h = host();
    h.endText();
    const again = liveTable(which), t = again && h.sourceOf(again);
    if (!t) return false;
    const height = rows.length, width = Math.max(...rows.map((r) => r.length));
    while (grid(t).rows.length < at.r + height) { const n = grid(t).rows.length; insertRow(t, { r0: n - 1, c0: 0, r1: n - 1, c1: 0 }, true); }
    while (grid(t).width < at.c + width) { const n = grid(t).width; insertCol(t, { r0: 0, c0: n - 1, r1: 0, c1: n - 1 }, true); }
    const { g } = grid(t);
    rows.forEach((cells, i) => cells.forEach((html, j) => {
      const place = g[at.r + i] && g[at.r + i][at.c + j];
      if (place && place.r === at.r + i && place.c === at.c + j) place.cell.innerHTML = html;
    }));
    h.select(t);
    h.commitSelect(t);
    const now = liveTable(which);
    if (now) setRange(which, whole(now, { r0: at.r, c0: at.c, r1: at.r + height - 1, c1: at.c + width - 1 }));
    return true;
  }

  // Cells selected and not typed in, as a spreadsheet's (Benjamin, 2026-12-22). Copy and cut take the range as a block:
  // a table for whoever reads HTML (this tool, a spreadsheet, a document) and lines of tab-parted words for the rest;
  // cut empties the cells and keeps the rows and columns. Paste fills from the range's first cell, right and down: a
  // block of cells, tab-parted lines, or plain lines as one column; one cell's worth goes into every cell selected.
  // A block that runs past the table's edge adds the rows and columns it needs (a spreadsheet has no edge to meet; fill
  // above does the same while typing). With several ranges selected, the one made last is the one copied.
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const cellsNow = (event) => {
    const h = host(), a = h && !h.editing && rangeNow(), on = event.target && event.target.closest ? event.target : document.body;
    return a && !on.closest("input, textarea, select, [contenteditable='true'], .edit-ui") ? a : null;
  };
  function block(t, a) {
    const { g } = grid(t), rows = [];
    for (let r = a.r0; r <= a.r1; r += 1) {
      const row = [];
      for (let c = a.c0; c <= a.c1; c += 1) { const at = g[r] && g[r][c]; row.push(at && at.r === r && at.c === c ? at.cell : null); } // (a place a merged cell covers: empty)
      rows.push(row);
    }
    return { html: "<table>" + rows.map((row) => "<tr>" + row.map((cell) => "<td>" + (cell ? cell.innerHTML.trim() : "") + "</td>").join("") + "</tr>").join("") + "</table>",
      text: rows.map((row) => row.map((cell) => (cell ? cell.textContent.replace(/\s+/g, " ").trim() : "")).join("\t")).join("\n") };
  }
  function copyCells(event, cut) {
    const a = cellsNow(event), t = a && sourceTable(a.which);
    if (!t || !event.clipboardData) return;
    const out = block(t, whole(t, a)), n = cellsIn(t, whole(t, a)).length;
    event.clipboardData.setData("text/html", out.html);
    event.clipboardData.setData("text/plain", out.text);
    event.preventDefault();
    event.stopPropagation();
    if (cut) { const keep = more; more = []; change("clear"); more = keep; } // (the range copied alone is emptied)
    host().toast(`${cut ? "Cut" : "Copied"} ${n === 1 ? "the cell" : n + " cells"}.`);
  }
  function pasteCells(event) {
    const a = cellsNow(event), t = a && sourceTable(a.which), data = event.clipboardData;
    if (!t || !data || [...data.files].length) return;
    const text = data.getData("text/plain"), read = window.SlideRichPaste ? window.SlideRichPaste.read(data.getData("text/html")) : null;
    const blocks = read ? read.filter((b) => !(b.tag === "p" && !b.html.replace(/<br\s*\/?>|&nbsp;|\s/g, ""))) : [];
    const rows = blocks.length === 1 && blocks[0].tag === "table" ? blocks[0].rows
      : text.trim() ? text.replace(/(\r?\n)+$/, "").split(/\r?\n/).map((line) => line.split("\t").map((one) => esc(one.trim()))) : null;
    if (!rows || !rows.length) return;
    event.preventDefault();
    event.stopPropagation();
    const box = whole(t, a);
    // (one cell's worth with more than one cell selected: every cell of the range takes it)
    const all = rows.length === 1 && rows[0].length === 1 && (box.r1 > box.r0 || box.c1 > box.c0)
      ? Array.from({ length: box.r1 - box.r0 + 1 }, () => Array.from({ length: box.c1 - box.c0 + 1 }, () => rows[0][0])) : rows;
    more = [];
    fillAt(a.which, { r: box.r0, c: box.c0 }, all);
  }
  window.addEventListener("copy", (event) => copyCells(event, false), true);
  window.addEventListener("cut", (event) => copyCells(event, true), true);
  window.addEventListener("paste", pasteCells, true);

  // The right-click menu's entries for a table (editor.js's contextMenu).
  function menu(open, at) {
    const run = (how) => () => change(how);
    return [
      { id: "table-rows", label: "Rows ▸", run: () => open(at, [
        { id: "row-above", label: "Insert row above", run: run("row-above") },
        { id: "row-below", label: "Insert row below", run: run("row-below") },
        { id: "row-delete", label: rangeNow() && rangeNow().r1 > rangeNow().r0 ? "Delete these rows" : "Delete row", run: run("row-delete") },
      ]) },
      { id: "table-cols", label: "Columns ▸", run: () => open(at, [
        { id: "col-left", label: "Insert column to the left", run: run("col-left") },
        { id: "col-right", label: "Insert column to the right", run: run("col-right") },
        { id: "col-delete", label: rangeNow() && rangeNow().c1 > rangeNow().c0 ? "Delete these columns" : "Delete column", run: run("col-delete") },
      ]) },
      { id: "merge-cells", label: "Merge cells", enabled: canMerge(), tip: canMerge() ? "" : "Select two or more cells first: drag across them, or Shift+click", run: run("merge") },
      { id: "split-cell", label: "Split cell", enabled: canSplit(), tip: canSplit() ? "" : "Only a merged cell splits", run: run("split") },
      { id: "cols-even", label: "Distribute columns evenly", enabled: canEven("cols"), tip: canEven("cols") ? "" : "Select cells in two or more columns first", run: () => even("cols") },
      { id: "rows-even", label: "Distribute rows evenly", enabled: canEven("rows"), tip: canEven("rows") ? "" : "Select cells in two or more rows first", run: () => even("rows") },
    ];
  }
  // After the editor shows the slide anew: the cells lit again, if the range is still on the selected table.
  // A change of the table (bold, a colour, undo) draws the slide anew and selects the table again in the same turn: the
  // range is let go only if the table is still not the selected one a moment later, so formatting keeps its cells. A
  // range that no longer fits the table (rows or columns gone by an undo) is let go.
  const fits = (a) => { const t = liveTable(a.which), size = t && grid(t); return !!size && a.r1 < size.rows.length && a.c1 < size.width; };
  const sync = () => {
    if (range && rangeNow() && !rangesNow().every((a) => fits({ ...a, which: range.which }))) range = null, more = [];
    if (range && !rangeNow()) { const was = range; setTimeout(() => { if (range === was && !rangeNow()) { range = null, more = []; paint(); } }, 0); }
    paint();
  };
  // (Hooked in once the editor is there; refresh runs after every change and every new drawing of the slide.)
  const hook = () => { const x = window.SlideEditor && window.SlideEditor.internal; if (x && x.onRefresh) x.onRefresh(sync); else setTimeout(hook, 200); };
  hook();
  // For draw.js's Tab in the last cell: the row added below that cell.
  const setLast = (liveT, r, c) => { const which = whichOf(liveT); if (which >= 0) last = { which, r, c }; };
  return { grid, change, menu, cellsFor, canMerge, canSplit, canEven, even, sync, clear, setLast, typingKey, fill, range: () => rangeNow(), ranges: () => rangesNow().map(({ r0, c0, r1, c1 }) => [r0, c0, r1, c1]), lastCell: () => last, colourCells, markCells, cellColour, borderSides, sidesNow, WHICH };
})();
