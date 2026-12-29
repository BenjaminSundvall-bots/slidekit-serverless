// contextmenu.js: the editor's right-click menus, as Google Slides and PowerPoint have them, in the menu
// bar's look (menubar.js: icons, keys at the right, groups, submenus, the same keys). editor.js decides
// what a right-click is on and selects it; this file says what its menu holds:
//
// - the slide's background (and the room around the slide): Paste, Change background…, Layout ▸, Theme…,
//   Transition…, New slide, Hide slide, Header and footer…, Select all;
// - a thing, or several: Cut, Copy, Paste, Duplicate, Delete, Copy and Paste format, its type's own and its group's (Crop,
//   Replace picture, Alt text, Text in the shape, Change the shape, Chart data, Rows ▸ and Columns ▸, Edit the TeX), Arrange ▸ (the menu
//   bar's own), Select matching ▸ (Same fill, outline, text style, kind: matching.js), Placement ▸ (Manual or Auto, Move to area ▸), Format options…, Comment, Show code;
// - typing: Cut, Copy, Paste, Paste without formatting, Link…, Bold, Italic, Text colour; a table's cell
//   adds its rows and columns. The browser's spelling is Shift+right-click's, said at the menu's foot.
//
// Every entry runs a command that exists elsewhere (the menu bar, the row, the panels); the commands are
// the registry's (tools.js); this file holds only lists of their ids. The speaker notes, the panels and other text fields keep the browser's menu.
(() => {
  const core = window.SlideCore;
  const host = () => window.SlideEditor.host;
  const mb = () => window.SlideMenubar;
  const tb = () => window.SlideToolbar;
  const dots = (id) => ({ id, dots: true });
  // A menu's entries without the tools that do not apply here (their state null), as menu items.
  const items = (list) => { const c = window.SlideTools.ctx(); return mb().itemsOf(list.filter((e) => !(e && (e.id || (typeof e === "string" && e !== "-"))) || window.SlideTools.state(e.id || e, c) !== null)); };

  // (The right-click menus' own commands, Edit text, Show code and Placement, are in tools/edit.js and tools/arrange.js.)

  // The table's entries (tables.js, kept in the toolbar's menu form): "Rows ▸" a submenu here.
  function tableItems() {
    if (!window.SlideTables) return [];
    const convert = (entries) => entries.filter(Boolean).map((e) => (e === "-" ? "-" : {
      label: e.label.replace(/ ▸$/, ""), icon: e.icon, keysSaid: e.keys, enabled: e.enabled !== false, why: e.tip ? () => e.tip : undefined,
      ...(/ ▸$/.test(e.label) ? { sub: () => convert(e.run() || []) } : { run: () => e.run() }),
    }));
    // (Its submenus are asked of an "open" that hands back their entries.)
    return convert(window.SlideTables.menu((at, entries) => entries, null));
  }
  // The Arrange menu and Insert's, as the menu bar has them.
  const arrange = { label: "Arrange", icon: "forward", sub: () => mb().menuItems("Arrange") };

  // ---------------------------------------------------------------- the slide's background
  function slideItems() {
    const h = host();
    const names = (h.layouts() || []).filter(Boolean);
    return [{ label: "Insert", icon: "insert", sub: () => mb().menuItems("Insert").filter((item) => item === "-" || !/slide/i.test(item.label)) }, "-",
      "paste", "paste-in-place", "-", dots("background-panel"), "use-theme",
      { label: "Layout", icon: "layout", sub: () => [...names.map((name) => ({ label: h.layoutLabel(name), on: () => h.layoutNow() === name, run: () => h.setLayout(name) })), "-",
        ...window.SlideSlideTools.LAYOUT_SWITCHES.filter((id) => window.SlideTools.state(id, window.SlideTools.ctx())), dots("edit-layout")] },
      dots("theme-panel"), dots("transition-panel"), "-", "new-slide", "hide", dots("header-footer"), "-", "select-all", "comment"];
  }

  // ---------------------------------------------------------------- a thing, or several
  // What only this type of thing has (the row's own tools, under the words of the menus). A selection has its types'
  // in turn, nearest first (the one tools rule, tools.js: a picture in a group, the picture's and then Ungroup).
  const OWN = { picture: ["crop", dots("replace"), dots("alt")], video: [dots("replace-video")], shape: ["shape-text", "shape-kind", "crop"], chart: ["chart-data"], qr: ["qr-address", "qr-open"], group: ["ungroup"],
    text: ["edit-text", "text-style", { label: "Box", icon: "fillShape", sub: [dots("box-fill"), dots("box-stroke"), "box-width", "box-dash", "box-radius", "box-pad"] }] };
  for (const type of tb().TEXT_TYPES) OWN[type] = OWN.text;
  function ownItems(types, target) {
    const h = host(), el = h.selected;
    const out = [];
    // The drawing of an equation in a text: straight into its TeX.
    const piece = target && target.closest && target.closest(".katex-display, .katex, .katex-error");
    if (piece && window.SlideMaths) out.push({ label: "Edit the equation", icon: "tex", run: () => { const shown = h.liveOf(el); if (h.startText(shown)) window.SlideMaths.pickIn(shown, piece, "end"); } });
    // (The box's look only where it applies: a text box, a paragraph or list of its own, a heading.)
    const own = [...new Set(types.flatMap((type) => OWN[type] || []))];
    out.push(...own.filter((x) => x.label !== "Box" || tb().boxCan(el)));
    if (types.includes("table")) out.push(...tableItems());
    return out;
  }
  // (What this kind has is one part, moved or taken off whole in Customize toolbars…: menubar.js arrangeList.)
  function thingItems(target, bare) {
    const own = bare ? [] : ownItems(tb().typesNow(), target);
    return ["cut", "copy", "paste", "duplicate", "delete", "-", "painter", "paste-format", "-", { slot: "own", label: "What this kind of thing has", items: own }, "-",
      arrange, "select-matching", "placement", dots("format-options"), "-", "comment", "show-code"];
  }

  // ---------------------------------------------------------------- typing
  function typingItems(target) {
    const h = host();
    const live = h.editing && h.editing.live;
    const selection = getSelection();
    const range = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    // The menu takes the focus for its keys: the words and the cursor are put back before each command.
    const back = () => {
      if (!live || !live.isConnected) return;
      live.focus({ preventScroll: true });
      if (range) { const now = getSelection(); now.removeAllRanges(); now.addRange(range); }
    };
    const words = !!range && !range.collapsed;
    const cell = target && target.closest && target.closest("td, th");
    // (Cut and Copy act on the words selected; each command runs with the text's cursor put back.)
    const typed = (item) => (item && item.run ? { ...item, run: (anchor) => { back(); item.run(anchor); } } : item);
    const list = items(window.SlideMenubar.arrangeList("context.typing", typingList(words, cell && tb().typesNow().includes("table")))).map(typed);
    list.back = back;
    return list;
  }
  // (Cut and Copy of the words, and a cell's rows and columns, are parts of their own: menubar.js arrangeList.)
  const typingList = (words, inTable) => [
    { slot: "cut", label: "Cut", items: [{ label: "Cut", keysSaid: core.keys.say("Mod+X"), enabled: words, run: () => document.execCommand("cut") }] },
    { slot: "copy", label: "Copy", items: [{ label: "Copy", keysSaid: core.keys.say("Mod+C"), icon: "duplicate", enabled: words, run: () => document.execCommand("copy") }] },
    // (Text style: a cell's text has none yet, its state null there; a cell's text is text, then the table's rows and columns.)
    "paste", "paste-plain", "-", dots("ins-link"), "bold", "italic", "colour", "text-style", "-",
    { slot: "table", label: "A table's rows and columns", items: inTable ? tableItems() : [] }];

  // ---------------------------------------------------------------- opening
  function open(x, y, target) {
    const which = host().selected ? "thing" : "slide";
    const menu = mb().context(items(mb().arrangeList("context." + which, which === "thing" ? thingItems(target) : slideItems())), x, y);
    menu.dataset.context = which;
  }
  // For customize.js: the three right-click menus as containers.
  const containers = () => [mb().container("context.slide", "Slide's right-click menu", "the slide's right-click menu", slideItems()),
    mb().container("context.thing", "A thing's right-click menu", "a thing's right-click menu", thingItems(null, true)),
    mb().container("context.typing", "Typing's right-click menu", "the right-click menu while typing", typingList(false, false))];
  function typing(x, y, target) {
    const list = typingItems(target);
    // (Esc or a choice: the keys go back into the text, where they were.)
    const menu = mb().context(list, x, y, { note: "Shift+right-click: the browser's own menu, with spelling", closed: list.back });
    menu.dataset.context = "typing";
  }
  // Where the right-click menus show which tools (tools.js surfaces): the slide's, a thing's for each kind, typing's.
  window.SlideTools.surface("context", () => [
    ...mb().placesIn(["paste", "paste-in-place", dots("background-panel"), "use-theme", dots("edit-layout"), dots("theme-panel"), dots("transition-panel"), "new-slide", "hide", dots("header-footer"), "select-all", "comment"], ["The slide"]),
    ...mb().placesIn(["cut", "copy", "paste", "duplicate", "delete", "painter", "paste-format", "select-matching", "placement", dots("format-options"), "comment", "show-code"], ["A thing"]),
    ...Object.entries(OWN).filter(([kind, list], n, all) => all.findIndex((o) => o[1] === list) === n).flatMap(([kind, list]) => mb().placesIn(list, ["A thing", tb().kindSaid(kind)])),
    ...mb().placesIn(["paste", "paste-plain", dots("ins-link"), "bold", "italic", "colour", "text-style"], ["Typing"]),
  ]);

  window.SlideContext = { open, typing, containers };
})();