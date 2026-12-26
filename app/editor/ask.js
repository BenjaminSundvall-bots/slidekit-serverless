// Questions asked in the page instead of the browser's grey prompt box (review item 8):
//   SlideAsk.form(title, fields) → Promise of the answers (an array, trimmed) or null for Cancel;
//     fields are [{ label, value, placeholder }]. Enter answers, Esc cancels.
//   SlideAsk.text(title, value, label) → Promise of one answer or null.
//   SlideAsk.grid(anchor) → Promise of { rows, cols } or null: Insert → Table…'s size grid, as
//     PowerPoint's and Google Slides' (hover, a drag or the arrows; a click, letting go or Enter; the first row is the header).
// Focus, and the text selection where one was typing, go back where they were when it closes.
(function () {
  const h = window.SlideCore.h;
  let open = null;
  function begin(box, resolve) {
    if (open) finish(null);
    const came = document.activeElement;
    const sel = getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    open = { box, resolve, came, range };
    document.body.append(box);
  }
  function finish(value) {
    if (!open) return;
    const { box, resolve, came, range } = open;
    open = null;
    box.remove();
    if (came && came.isConnected && came !== document.body) {
      came.focus({ preventScroll: true });
      if (range && came.contains(range.startContainer)) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range); }
    }
    resolve(value);
  }
  // Keys stay in the question: nothing behind it acts on them (Esc, Delete, the editor's own keys).
  function keep(box, onKey) {
    for (const type of ["keydown", "keyup", "keypress"]) box.addEventListener(type, (event) => { if (type === "keydown") onKey(event); event.stopPropagation(); });
  }

  function form(title, fields) {
    return new Promise((resolve) => {
      const inputs = fields.map((f) => h("input", { type: "text", className: "ask-input", value: f.value || "", placeholder: f.placeholder || "" }));
      const ok = h("button", { type: "button", className: "edit-done" }, "OK");
      const cancel = h("button", { type: "button" }, "Cancel");
      const box = h("div", { className: "edit-ui edit-dialog ask-dialog" },
        h("div", { className: "edit-sheet" }, h("h2", {}, title),
          ...fields.map((f, i) => h("label", { className: "ask-field" }, f.label ? h("span", {}, f.label) : null, inputs[i])),
          h("div", { className: "edit-choices out-first" }, cancel, ok)));
      box.firstChild.setAttribute("role", "dialog");
      const answer = () => finish(inputs.map((input) => input.value.trim()));
      ok.addEventListener("click", answer);
      cancel.addEventListener("click", () => finish(null));
      box.addEventListener("pointerdown", (event) => { if (event.target === box) finish(null); });
      keep(box, (event) => {
        if (event.key === "Escape") { event.preventDefault(); finish(null); }
        else if (event.key === "Enter" && event.target.localName === "input") { event.preventDefault(); answer(); }
      });
      begin(box, resolve);
      if (inputs[0]) { inputs[0].focus(); inputs[0].select(); }
    });
  }
  const text = (title, value, label) => form(title, [{ label: label || "", value }]).then((all) => (all ? all[0] : null));

  // The grid starts at START and grows a row or column at a time as the pointer (or an arrow key) goes past its edge, to
  // MOST or the window's edge; back inside, it is START again. The size is said above it, so its place never moves.
  const START = { rows: 8, cols: 10 }, MOST = 20;
  function grid(anchor) {
    return new Promise((resolve) => {
      let at = { rows: 3, cols: 3 }, dragging = false;
      const size = h("b"), said = h("div", { className: "ask-grid-said" }, size, h("small", {}, "First row is the header"));
      said.setAttribute("role", "status");
      const cells = h("div", { className: "ask-grid-cells", tabIndex: 0, "aria-label": "Table size: rows by columns" });
      cells.setAttribute("role", "grid");
      for (let r = 1; r <= MOST; r += 1) {
        for (let c = 1; c <= MOST; c += 1) cells.append(h("span", { className: "ask-grid-cell", "data-rows": r, "data-cols": c }));
      }
      const pitch = () => { const [a, b] = [cells.children[0], cells.children[1]].map((cell) => cell.getBoundingClientRect().left); return b - a; };
      const show = (rows, cols) => {
        const box = cells.getBoundingClientRect(), step = pitch();
        const most = (start, from, room) => Math.max(start, Math.min(MOST, Math.floor((room - 16 - from) / step)));
        at = { rows: Math.max(1, Math.min(most(START.rows, box.top, innerHeight), rows)), cols: Math.max(1, Math.min(most(START.cols, box.left, innerWidth), cols)) };
        const now = { rows: Math.max(START.rows, at.rows), cols: Math.max(START.cols, at.cols) };
        cells.style.gridTemplateColumns = `repeat(${now.cols}, 18px)`;
        for (const cell of cells.children) {
          const r = +cell.dataset.rows, c = +cell.dataset.cols;
          cell.hidden = r > now.rows || c > now.cols;
          cell.classList.toggle("on", r <= at.rows && c <= at.cols);
        }
        size.textContent = `${at.rows} × ${at.cols}`;
        size.setAttribute("aria-label", `${at.rows} rows, ${at.cols} columns`);
      };
      // The cell under the pointer, or past the grid's edge the one that would be there.
      const follow = (event) => {
        const r = cells.getBoundingClientRect(), step = pitch();
        show(Math.ceil((event.clientY - r.top) / step), Math.ceil((event.clientX - r.left) / step));
      };
      cells.addEventListener("pointerdown", (event) => {
        if (event.button) return;
        event.preventDefault();
        cells.focus();
        dragging = true;
        try { cells.setPointerCapture(event.pointerId); } catch (error) { /* gone already */ }
        follow(event);
      });
      // (After the click that goes with it, so that nothing behind the grid hears that.)
      cells.addEventListener("pointerup", (event) => { if (dragging) { dragging = false; follow(event); setTimeout(() => { if (open && open.box === box) finish({ ...at }); }); } });
      cells.addEventListener("pointercancel", () => { dragging = false; });
      const box = h("div", { className: "edit-ui ask-grid" }, h("div", { className: "ask-grid-title" }, "Insert a table"), said, cells);
      box.setAttribute("role", "dialog");
      box.addEventListener("pointermove", (event) => { if (dragging || event.clientY > cells.getBoundingClientRect().top) follow(event); });
      keep(box, (event) => {
        const step = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[event.key];
        if (step) {
          event.preventDefault();
          show(at.rows + step[0], at.cols + step[1]);
        } else if (event.key === "Enter") { event.preventDefault(); finish({ ...at }); }
        else if (event.key === "Escape") { event.preventDefault(); finish(null); }
      });
      // A click anywhere else closes it, as a menu does.
      const away = (event) => { if (!box.contains(event.target)) { document.removeEventListener("pointerdown", away, true); finish(null); } };
      setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
      begin(box, (value) => { document.removeEventListener("pointerdown", away, true); resolve(value); });
      show(at.rows, at.cols);
      // Under what it was opened from (the row's button), or at the top of the slide.
      const from = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
      const slide = document.querySelector("body > .reveal");
      const room = slide ? slide.getBoundingClientRect() : { left: innerWidth / 2 - 150, top: 80, width: 300 };
      const left = from && from.width ? from.left : room.left + room.width / 2 - window.SlideCore.sizeOf(box).w / 2;
      window.SlideCore.place(box, { left, bottom: from && from.height ? from.bottom + 6 : room.top + 12 }, { gap: 0 });
      cells.focus();
    });
  }

  window.SlideAsk = { form, text, grid, open: () => !!open };
})();
