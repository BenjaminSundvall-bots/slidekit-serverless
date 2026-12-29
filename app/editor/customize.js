// customize.js: Customize toolbars… (the View menu, a right-click on the bars, Preferences; 0.6 Toolbars and Menus,
// docs/PLAN-TOOL-CONTAINERS.md), as Firefox's: the page stays where it is, the row becomes a strip of its tools to
// change in place, and a panel at the right lists every tool there is, with a search. A container is one's own
// arrangement over its defaults (core/bar.js SlideArrange, the preference "bars.<name>"): the row's start, always
// there, and the row for each kind of thing selected (toolbar.js containers()); the menu bar's menus and the
// right-click menus (menubar.js, contextmenu.js); the side panel's rail (panel.js) and the presenter's pen bar
// (theme/markbar.js), which take only their own buttons. One is shown at a time, chosen in the panel or by a menu's
// title. Changes are saved as they are made; Undo takes back the last ones while the mode is on; Reset puts a bar or
// every one back as the tool has it, and what was taken off is listed to put back in its place.
//
// In the strip a tool is a chip: a click opens Move left, Move right and Take off; the keys ← → go from chip to chip,
// Shift+← → move it, Delete takes it off, × too. A line between two chips is a separator, moved and taken off as a tool
// is. In the panel a click on a tool adds it to a row (Add to…) or uses it now: a tool taken off every bar is still here
// and by its key. Dragging does the same: from the panel into the row, within the row, out of it. Esc (or Done) leaves;
// Esc in the search clears it first.
(() => {
  const core = window.SlideCore;
  const A = () => window.SlideArrange, TB = () => window.SlideToolbar, TT = () => window.SlideTools;
  // The panel's groups: the files of editor/tools/ the tools come from, as one says them, in this order.
  const FILES = [["edit", "Edit"], ["insert", "Insert"], ["slide", "Slide"], ["view", "View"], ["text", "Text"], ["box", "Text box"], ["table", "Table"],
    ["picture", "Picture"], ["shape", "Shape and line"], ["chart", "Chart"], ["qr", "QR code"], ["code", "Code"], ["media", "Video and audio"], ["equation", "Maths"],
    ["group", "Group"], ["arrange", "Arrange"], ["notes", "Slide notes"], ["file", "File"], ["help", "Help"]];
  let on = null; // { strip, panel, list, search, view (a kind or "menu.<name>"), undo, query }
  let penBar = null; // (the presenter's pen bar, theme/markbar.js, loaded when the mode first opens)
  const ownOf = (c) => c.own || c.defaults.flat().filter((k) => k !== "-"); // (what a bar of its own buttons takes)

  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };
  // Every container: the row's start, a row per kind, the menu bar's menus (menubar.js containers()).
  const all = () => [...TB().containers(), ...(window.SlideMenubar ? window.SlideMenubar.containers() : []), ...(window.SlideContext && window.SlideContext.containers ? window.SlideContext.containers() : []),
    ...(window.SlidePanel && window.SlidePanel.railContainer ? [window.SlidePanel.railContainer()] : []), ...(penBar ? [penBar] : [])];
  const named = (name) => all().find((c) => c.name === name);
  // What the strip shows: a kind's row with the row's start, or one menu (on.view is a kind or "menu.<name>").
  const isMenu = () => !!(named(on.view) && named(on.view).menu); // (a kind is no container's name: "menu.view", "context.thing", "rail" are)
  const shown = () => (isMenu() ? [named(on.view)] : [named("row.start"), named(TB().rowName(on.view))]).filter(Boolean);
  const nameOf = (c, id) => (id === "-" ? "Separator" : (c.said && c.said(id)) || (toolOf(id) ? toolOf(id).name : id));
  const into = (c) => c.into || (c.name === "row.start" ? "the row's start" : `${c.label}'s row`);
  const flatOf = (c) => A().flat(A().apply(c.name, c.defaults));
  const toolOf = (id) => TT().get(id);
  const iconOf = (t) => { const i = typeof t.icon === "function" ? t.icon({}) : t.icon; return i ? TB().svg(i) : ""; };
  const menu = () => (window.SlideMenu ? Promise.resolve() : core.load("/core/menu.js"));

  // One change, to one container or two at once (a tool dragged from one row to the other), kept for Undo as one.
  const remember = (names) => on.undo.push(names.map((name) => ({ name, before: A().own(name) || null })));
  function change(c, flat, other) {
    const pairs = [[c, flat], ...(other ? [other] : [])];
    remember(pairs.map(([x]) => x.name));
    return core.keepPrefs(Object.fromEntries(pairs.map(([x, f]) => ["bars." + x.name, A().value(A().sections(f), x.defaults)])));
  }
  function undo() {
    const last = on && on.undo.pop();
    if (last) core.keepPrefs(Object.fromEntries(last.map((u) => ["bars." + u.name, u.before])));
  }
  function move(c, i, by) {
    const flat = flatOf(c), j = i + by;
    if (j < 0 || j >= flat.length) return null;
    [flat[i], flat[j]] = [flat[j], flat[i]];
    return change(c, flat).then(() => focusChip(c.name, j));
  }
  const takeOff = (c, i) => { const flat = flatOf(c); flat.splice(i, 1); return change(c, flat).then(() => focusChip(c.name, Math.min(i, flat.length - 1))); };
  // Something taken off goes back where the tool has it: out of the list of what was taken off, placed as a tool a later
  // version adds is (core/bar.js apply).
  // (One never on it, a fourth colour on the pen's bar, is added at its end.)
  function putBack(c, id) {
    const own = A().own(c.name);
    if (!own || !(own.hidden || []).includes(id)) return add(c, id);
    remember([c.name]);
    return core.keepPrefs({ ["bars." + c.name]: { sections: own.sections, hidden: (own.hidden || []).filter((k) => k !== id) } });
  }
  const add = (c, id, at) => { const flat = flatOf(c); flat.splice(at === undefined ? flat.length : at, 0, id); return change(c, flat); };

  // ---------------------------------------------------------------- the strip, over the row
  function place() {
    const row = document.querySelector(".edit-context");
    if (!on || !row) return;
    const box = row.getBoundingClientRect();
    Object.assign(on.strip.style, { left: box.left + "px", top: box.top + "px", width: box.width - (on.panel.offsetWidth || 0) + "px", minHeight: box.height + "px" });
    on.panel.style.top = box.top + "px";
  }
  function drawStrip() {
    const boxes = shown().map((c) => {
      const flat = flatOf(c);
      const chips = flat.map((id, i) => {
        const t = id === "-" ? null : toolOf(id), name = nameOf(c, id);
        const chip = el("button", { type: "button", className: "cz-chip" + (id === "-" ? " cz-sep" : "") + (c.menu ? " cz-worded" : ""), title: name });
        chip.dataset.id = id;
        chip.dataset.at = i;
        chip.setAttribute("aria-label", `${name}, ${i + 1} of ${flat.length} in ${c.label}`);
        // (A menu's entries are words, as the menu shows them; the row's are icons, a tool without one its name.)
        const words = `<span class="cz-chip-name">${name.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`;
        const icon = (c.iconOf && c.iconOf(id)) || (t && iconOf(t)) || "";
        if (id !== "-") chip.innerHTML = c.menu ? icon + words : icon || words;
        const x = el("span", { className: "cz-x", title: "Take off", textContent: "×" });
        x.addEventListener("click", (event) => { event.stopPropagation(); takeOff(c, i); });
        chip.append(x);
        chip.addEventListener("click", () => chipMenu(c, i, chip));
        draggable(chip, () => ({ id, from: c.name, at: i }));
        return chip;
      });
      const box = el("div", { className: "cz-box" }, el("span", { className: "cz-box-name", textContent: c.label }), el("div", { className: "cz-chips" }, ...chips));
      box.dataset.name = c.name;
      return box;
    });
    on.strip.replaceChildren(...boxes);
    place();
  }
  async function chipMenu(c, i, chip) {
    await menu();
    const n = flatOf(c).length;
    window.SlideMenu.open(chip, () => [
      { id: "cz-left", label: "Move left", keys: "Shift+←", enabled: i > 0, run: () => move(c, i, -1) },
      { id: "cz-right", label: "Move right", keys: "Shift+→", enabled: i < n - 1, run: () => move(c, i, 1) },
      "-", { id: "cz-sep-after", label: "Add a separator after it", enabled: i < n - 1 && flatOf(c)[i] !== "-" && flatOf(c)[i + 1] !== "-", run: () => add(c, "-", i + 1) },
      { id: "cz-off", label: "Take off", keys: "Delete", run: () => takeOff(c, i) }], { label: "This tool in the row" });
  }
  function focusChip(name, i) {
    const chips = on && [...on.strip.querySelectorAll(`.cz-box[data-name="${name}"] .cz-chip`)];
    if (chips && chips.length) chips[Math.max(0, Math.min(i, chips.length - 1))].focus();
  }
  function stripKeys(event) {
    const chip = event.target.closest && event.target.closest(".cz-chip");
    if (!chip) return;
    const c = named(chip.closest(".cz-box").dataset.name), i = +chip.dataset.at;
    const chips = [...on.strip.querySelectorAll(".cz-chip")], k = chips.indexOf(chip);
    const stop = () => { event.preventDefault(); event.stopPropagation(); };
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      stop();
      if (event.shiftKey) move(c, i, event.key === "ArrowLeft" ? -1 : 1);
      else if (chips.length) chips[(k + (event.key === "ArrowLeft" ? -1 : 1) + chips.length) % chips.length].focus();
    } else if (event.key === "Home" || event.key === "End") { stop(); chips[event.key === "Home" ? 0 : chips.length - 1].focus(); }
    else if (event.key === "Delete" || event.key === "Backspace") { stop(); takeOff(c, i); }
  }

  // ---------------------------------------------------------------- dragging
  // A chip dragged within the row moves (to the other part of the row too), dragged out of the strip (onto the panel or
  // the page) it is taken off; a tool or the Separator dragged from the panel goes where it is dropped, a tool already in
  // that part moving there. A line between two chips shows where it will go. (The page's own drops, pictures and files
  // onto the slide, are not reached while a tool is dragged.)
  let drag = null; // { id, from: a container's name or null (the panel), at }
  const mark = el("span", { className: "cz-drop" });
  function draggable(node, what) {
    node.draggable = true;
    node.addEventListener("dragstart", (event) => {
      drag = what();
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", drag.id);
      node.classList.add("cz-dragged");
    });
    node.addEventListener("dragend", () => { node.classList.remove("cz-dragged"); mark.remove(); drag = null; });
  }
  // Where in a part of the row the pointer is: before the first chip whose middle is right of it.
  function dropAt(chips, x) {
    const list = [...chips.querySelectorAll(".cz-chip")];
    const k = list.findIndex((chip) => { const r = chip.getBoundingClientRect(); return x < r.left + r.width / 2; });
    return k < 0 ? list.length : k;
  }
  function dragOver(event) {
    if (!drag || !on) return;
    event.preventDefault();
    event.stopPropagation();
    const chips = event.target.closest && event.target.closest(".cz-chips");
    if (!chips) { mark.remove(); event.dataTransfer.dropEffect = drag.from ? "move" : "none"; return; }
    event.dataTransfer.dropEffect = "move";
    const k = dropAt(chips, event.clientX), list = chips.querySelectorAll(".cz-chip");
    if (list[k]) list[k].before(mark); else chips.append(mark);
  }
  function dropped(event) {
    if (!drag || !on) return;
    event.preventDefault();
    event.stopPropagation();
    const d = drag, from = d.from && named(d.from);
    drag = null;
    mark.remove();
    const chips = event.target.closest && event.target.closest(".cz-chips");
    if (!chips) { if (from) takeOff(from, d.at); return; }
    const c = named(chips.closest(".cz-box").dataset.name);
    if (c.fixed && d.id !== "-" && !ownOf(c).includes(d.id)) return; // (the rail and the pen's bar take only their own)
    let k = dropAt(chips, event.clientX);
    const flat = flatOf(c);
    if (from && from.name === c.name) {
      flat.splice(d.at, 1);
      if (k > d.at) k -= 1;
      flat.splice(k, 0, d.id);
      change(c, flat);
      return;
    }
    const j = d.id === "-" ? -1 : flat.indexOf(d.id); // (one tool once in a part)
    if (j >= 0) { flat.splice(j, 1); if (k > j) k -= 1; }
    flat.splice(k, 0, d.id);
    if (!from) { change(c, flat); return; }
    const rest = flatOf(from);
    rest.splice(d.at, 1);
    change(c, flat, [from, rest]);
  }

  // ---------------------------------------------------------------- the panel
  function drawPanel() {
    const q = on.query.trim().toLowerCase();
    const inRow = new Set(shown().flatMap((c) => flatOf(c)));
    const fits = (t) => !q || [t.name, t.tip, t.ppt, t.gs, ...[].concat(t.moved || [])].some((w) => typeof w === "string" && w.toLowerCase().includes(q));
    const tools = TT().all().filter((t) => !t.soon && t.name && fits(t));
    const item = (t) => {
      const b = el("button", { type: "button", className: "cz-tool" + (inRow.has(t.id) ? " in" : ""), title: t.tip || t.name });
      b.dataset.id = t.id;
      b.innerHTML = `<span class="cz-tool-icon">${iconOf(t)}</span>`;
      b.append(el("span", { className: "cz-tool-name", textContent: t.name }), inRow.has(t.id) ? el("span", { className: "cz-tool-in", textContent: "✓", title: isMenu() ? "In this menu" : "In the row" }) : "");
      b.addEventListener("click", () => toolMenu(t, b));
      draggable(b, () => ({ id: t.id, from: null }));
      return b;
    };
    const groups = FILES.map(([file, said]) => [said, tools.filter((t) => TT().fileOf(t.id) === file)]).filter(([, list]) => list.length);
    const rest = tools.filter((t) => !FILES.some(([file]) => TT().fileOf(t.id) === file));
    if (rest.length) groups.push(["Other", rest]);
    const sep = el("button", { type: "button", className: "cz-tool cz-tool-sep", title: "A line between two groups of tools" });
    sep.dataset.id = "-";
    sep.append(el("span", { className: "cz-tool-icon" }, el("i")), el("span", { className: "cz-tool-name", textContent: "Separator" }));
    sep.addEventListener("click", () => toolMenu(null, sep));
    draggable(sep, () => ({ id: "-", from: null }));
    // What the bar shown had and was taken off, put back in its own place by a click: a submenu, a part, the rail's or
    // the pen's own (a tool is in its group below too). A bar of its own things only (the rail, the pen's) lists no tools.
    const off = shown().flatMap((c) => { const now = new Set(flatOf(c)); return [...new Set(ownOf(c))].filter((k) => !now.has(k)).map((k) => ({ c, k, name: nameOf(c, k) })); })
      .filter((o) => !q || o.name.toLowerCase().includes(q));
    const offItem = (o) => {
      const back = o.c.defaults.flat().includes(o.k);
      const b = el("button", { type: "button", className: "cz-tool cz-off", title: back ? `Put ${o.name} back where it was` : `Add ${o.name} at the end` });
      b.dataset.id = o.k;
      b.innerHTML = `<span class="cz-tool-icon">${(o.c.iconOf && o.c.iconOf(o.k)) || (toolOf(o.k) ? iconOf(toolOf(o.k)) : "")}</span>`;
      b.append(el("span", { className: "cz-tool-name", textContent: o.name }), el("span", { className: "cz-tool-in", textContent: back ? "Put back" : "Add" }));
      b.addEventListener("click", () => putBack(o.c, o.k));
      draggable(b, () => ({ id: o.k, from: null }));
      return b;
    };
    const fixed = shown().every((c) => c.fixed);
    const listed = fixed ? [] : groups;
    on.list.replaceChildren(...(!q || "separator".includes(q) ? [sep] : []),
      ...(off.length ? [el("h3", { className: "cz-group", textContent: "Not on this bar" }), ...off.map(offItem)] : []),
      ...listed.flatMap(([said, list]) => [el("h3", { className: "cz-group", textContent: said }), ...list.map(item)]),
      ...(fixed ? [el("p", { className: "cz-none", textContent: "This bar holds only its own buttons: move them, take them off, put them back." })]
        : listed.length || off.length ? [] : [el("p", { className: "cz-none", textContent: "No tool by that name." })]));
    on.kindButton.firstChild.textContent = isMenu() ? named(on.view).label : "Row for " + (TB().kindSaid(on.view) || "Slide").toLowerCase();
    on.undoButton.disabled = !on.undo.length;
    on.resetRow.disabled = !shown().some((c) => A().mine(c.name));
    on.resetAll.disabled = !all().some((c) => A().mine(c.name));
  }
  async function toolMenu(t, anchor) {
    await menu();
    const id = t ? t.id : "-";
    // (A separator needs a place between two tools: a tool's own menu in the row has "Add a separator after it".)
    if (!t) { window.SlideMenu.open(anchor, () => [{ id: "cz-sep-how", label: "Drag it into the row, or use a tool's menu there", enabled: false, run: () => {} }], { label: "Separator" }); return; }
    window.SlideMenu.open(anchor, () => [
      ...shown().filter((c) => !c.fixed).map((c) => ({ id: "cz-add-" + c.name, label: `Add to ${into(c)}`, enabled: !flatOf(c).includes(id), run: () => add(c, id) })),
      ...(t ? ["-", { id: "cz-use", label: "Use it now", run: () => { const ctx = TT().ctx(); if (!TT().state(t, ctx)) return; close(); t.run(ctx, anchor); } }] : [])], { label: t ? t.name : "Separator" });
  }
  async function kindMenu() {
    await menu();
    const rows = all().filter((c) => c.kind), menus = all().filter((c) => c.menu);
    window.SlideMenu.open(on.kindButton, () => [
      ...rows.map((c) => ({ id: "cz-kind-" + c.kind, label: "Row for " + c.label.toLowerCase(), on: !isMenu() && TB().rowName(on.view) === c.name, run: () => show(c.kind) })),
      // (a rule between the kinds of bar: the menu bar's menus, the right-click menus, the rail, the pen's)
      ...menus.flatMap((c, n) => [...(n === 0 || c.name.split(".")[0] !== menus[n - 1].name.split(".")[0] ? ["-"] : []),
        { id: "cz-" + c.name.replace(".", "-"), label: c.label, on: on.view === c.name, run: () => show(c.name) }])], { label: "Which bar" });
  }
  // The strip shows another bar: a kind's row (by its kind) or a menu ("menu.file"; a menu's title clicked, menubar.js).
  function show(view) {
    if (!on) return;
    on.view = view;
    drawStrip();
    drawPanel();
  }

  // ---------------------------------------------------------------- in and out
  function keys(event) {
    if (!on) return;
    if (event.target.closest && event.target.closest(".sd-menu")) return; // (a menu takes its own keys)
    if (on.strip.contains(event.target) && event.key !== "Escape") { stripKeys(event); if (event.defaultPrevented) { event.stopImmediatePropagation(); return; } } // (before the editor's own keys)
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.target === on.search && on.search.value) { on.search.value = ""; on.query = ""; drawPanel(); return; }
      close();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z" && event.target !== on.search) {
      event.preventDefault();
      event.stopImmediatePropagation();
      undo();
    }
  }
  function open(kind) {
    if (on) return;
    if (window.SlideEditor && window.SlideEditor.host && window.SlideEditor.host.editing) window.SlideEditor.host.endText();
    const search = el("input", { type: "search", className: "cz-search", placeholder: "Search tools" });
    search.setAttribute("aria-label", "Search tools");
    const list = el("div", { className: "cz-list" });
    const kindButton = el("button", { type: "button", className: "cz-kind", title: "Which bar is shown: the row for a kind of thing, or a menu (a click on a menu's title shows it too)" }, el("span"), el("span", { className: "cz-more", textContent: "▾", ariaHidden: "true" }));
    const button = (text, tip, run) => { const b = el("button", { type: "button", textContent: text, title: tip }); b.addEventListener("click", run); return b; };
    const done = button("Done", "Leave Customize toolbars (Esc)", () => close());
    done.className = "primary";
    const undoButton = button("Undo", "Take back the last change (Ctrl+Z)", () => undo());
    const resetSome = (list) => { const mine = list.filter((c) => A().mine(c.name)); if (!mine.length) return; remember(mine.map((c) => c.name)); core.keepPrefs(Object.fromEntries(mine.map((c) => ["bars." + c.name, null]))); };
    const resetRow = button("Reset this bar", "The bar shown as the tool has it (a row: its start and this kind's tools)", () => resetSome(shown()));
    const resetAll = button("Reset all", "Every row and menu as the tool has them", () => resetSome(all()));
    const panel = el("aside", { className: "cz-panel edit-ui" },
      el("div", { className: "cz-head" }, el("h2", { textContent: "Customize toolbars" }), done),
      el("div", { className: "cz-which" }, kindButton),
      search, list, el("div", { className: "cz-foot" }, undoButton, resetRow, resetAll));
    panel.setAttribute("aria-label", "Customize toolbars");
    const strip = el("div", { className: "cz-strip edit-ui" });
    strip.setAttribute("role", "toolbar");
    strip.setAttribute("aria-label", "The row's tools, to change");
    on = { strip, panel, list, search, kindButton, undoButton, resetRow, resetAll, view: TB().kindNow() || "slide", undo: [], query: "" };
    if (!named(TB().rowName(on.view))) on.view = "slide";
    search.addEventListener("input", () => { on.query = search.value; drawPanel(); });
    kindButton.addEventListener("click", kindMenu);
    document.documentElement.classList.add("customizing");
    document.body.append(strip, panel);
    window.addEventListener("keydown", keys, true);
    window.addEventListener("resize", place);
    window.addEventListener("dragover", dragOver, true);
    window.addEventListener("drop", dropped, true);
    drawStrip();
    drawPanel();
    search.focus();
    if (!penBar) core.load("/core/icons.js", true).then(() => core.load("/theme/markbar.js", true)).then(() => { penBar = window.SlideMarkBar.container(); if (on) drawPanel(); }, () => {});
  }
  function close() {
    if (!on) return;
    if (window.SlideMenu && window.SlideMenu.close) window.SlideMenu.close();
    on.strip.remove();
    on.panel.remove();
    window.removeEventListener("keydown", keys, true);
    window.removeEventListener("resize", place);
    window.removeEventListener("dragover", dragOver, true);
    window.removeEventListener("drop", dropped, true);
    document.documentElement.classList.remove("customizing");
    on = null;
  }
  // One's own arrangement changed (here, the file, another window): the strip and the panel follow.
  core.onPrefs(() => { if (on) { drawStrip(); drawPanel(); } });
  // A right-click on the bars: Customize toolbars… (the slide's own right-click menu is contextmenu.js's).
  document.addEventListener("contextmenu", async (event) => {
    const t = event.target;
    if (on || !t.closest || !t.closest(".edit-bar, .edit-context") || t.closest("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    await menu();
    const tool = TT().get("customize-bars");
    window.SlideMenu.open(t, () => [{ id: tool.id, label: tool.name, icon: TB().svg(tool.icon), run: () => open() }], { at: { x: event.clientX, y: event.clientY }, label: "The bars" });
  });
  window.SlideCustomize = { open, close, show, isOpen: () => !!on, undo };
})();
