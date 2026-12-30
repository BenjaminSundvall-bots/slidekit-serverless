// menubar.js: the editor's menu bar, File Edit View Insert Format Slide Arrange Tools Help, as
// PowerPoint and Google Slides have one. It is the full index of what the
// editor does: every command is in one menu, with its keys beside it; the row of tools, the side
// panel and the right-click menu are shortcuts to the same commands.
//
// The menus are data (menus() below), read anew each time one opens, so what is greyed is what
// does not apply now (Format → Picture with no picture chosen). Items still to come are there too,
// so the whole layout is planned at once: greyed, with a small red SOON stamp (the pitch's "coming
// soon"), and a click or hover says what it will do and roughly when (ROADMAP.md). Preferences →
// Editor → "Coming soon" hides them. A greyed item and a SOON item look different on purpose: one
// does not apply now, the other does not exist yet.
//
// Keys (named actions, core/settings.defaults.jsonc): F10 puts the keys on the menu bar, Alt+F,
// E, V, I, O, S, A, T, H open a menu, Alt+/ searches every item by name (core/fuzzy.js). In a menu:
// ↑ ↓ choose, → opens a submenu or the next menu, ← goes back, Enter runs, Esc closes one layer.
(() => {
  const core = window.SlideCore;
  let ctx = null, bar = null, open = null, searchKeys = null; // open: { name, title, stack: [menu elements] }
  const svg = (name) => (window.SlideToolbar ? window.SlideToolbar.svg(name) : "");
  const say = (action) => core.keys.label(action);
  const soonShown = () => core.pref("editor.soon", true) !== false;

  // ---------------------------------------------------------------- the commands
  // Each command a registered tool (tools.js), defined once in its type's file (editor/tools/: file.js, edit.js,
  // view.js, insert.js, slide.js, arrange.js, help.js…, with the helpers below); the menus below are lists of their ids. A menu's own
  // entries: an id, { id, dots: true } (said with "…": it asks or opens something first), "-" (a rule), or a group
  // { label, icon, enabled, sub } whose sub is ids again or content (layouts, shapes, zoom stops: data, not tools).
  const T = (id, name, more) => ({ id, name, ...more });
  const soon = (id, name, note, more) => T(id, name, { soon: note, ...more });
  const chosen = (c) => !!c.el;
  const onSlide = (c) => c.host.focus() === "slide";
  const outline = () => window.SlideOutline;
  const ok = (yes) => ({ enabled: !!yes });
  const notLone = (c) => ok(!c.lone);
  const dots = (id) => ({ id, dots: true });
  // A group of the menus: a submenu of its own, greyed when none of it can act.
  const group = (label, icon, sub, enabled) => ({ label, icon, sub, enabled });
  // Format's parts: the row's tools for a type of thing (toolbar.js KINDS), greyed unless what is selected is of that type or
  // sits in one (the one tools rule, tools.js: a table's cell typed in has Text and Table).
  const kind = () => (window.SlideToolbar ? window.SlideToolbar.kindOf() : "slide");
  const types = () => (window.SlideToolbar ? window.SlideToolbar.typesNow() : ["slide"]);
  const host = () => window.SlideEditor.host;
  // (Greyed too where none of its tools applies now: a cell's text has no Text fitting.)
  const partIds = (kinds, ids) => (ids || window.SlideToolbar.toolIds(kinds[0]).filter((id) => id !== "format-options"))
    .filter((id) => !kinds.some((k) => types().includes(k)) || window.SlideTools.state(id, window.SlideTools.ctx()) !== null);
  const formatPart = (label, kinds, ids, icon) => group(label, icon, () => partIds(kinds, ids), () => kinds.some((k) => types().includes(k)) && partIds(kinds, ids).length > 0);
  const TEXTUAL = () => window.SlideToolbar.TEXT_TYPES;

  function defaultMenus() {
    const h = host();
    const layouts = ((window.SLIDE_LOOKS || {}).layouts || []).filter((l) => l.name);
    const multi = () => kind() === "multi";
    return [
      { name: "File", letter: "F", items: [dots("new-presentation"), dots("open"), "rename", "-", "save",
        group("Version history", "history", ["recent-versions", "slide-history", "library-history"]), "-",
        dots("export"), dots("print"), dots("share"), dots("open-web"), dots("slide-size"), "-",
        dots("preferences"), "all-presentations"] },
      { name: "Edit", letter: "E", items: ["undo", "redo", "undo-older", "-", "cut", "copy", "paste", "paste-in-place", "paste-plain", "duplicate", "painter", "paste-format", "delete", "select-all", "select-matching", "-", "find", "replace-text"] },
      { name: "View", letter: "V", items: ["present", "present-here", "present-single", "read", "rehearse", "whiteboard", "-",
        "slide-notes", "speaker-notes", "side-panel", "layout-view", "layout-overlay", "outline-details", "code-view", "comments-view", "slide-sorter", "ruler", "-",
        "edit-theme", "edit-layout", "customize-bars", "-", "smart-guides", "snap",
        // As the status bar's − 72% + Fit (zoom.js); the stops are data.
        group("Zoom", "find", () => ["zoom-in", "zoom-out", "zoom-fit", "-", ...window.SlideZoom.PRESETS.map((p) => ({ label: Math.round(p * 100) + "%",
          on: () => !window.SlideZoom.state().isFit && Math.abs(window.SlideZoom.state().scale - p) < 0.001, run: () => window.SlideZoom.zoomTo(p) }))], () => !!window.SlideZoom)] },
      { name: "Insert", letter: "I", items: ["ins-text", dots("ins-picture"), dots("ins-video"), dots("ins-audio"), dots("ins-table"), "ins-shape", "ins-line", dots("ins-chart"), "-",
        "ins-maths", "ins-code", "ins-quote", group("Contents and cross references", "numbered", ["ins-contents", "ins-crossref"]), dots("ins-link"), dots("ins-reference"), dots("header-footer"), dots("special-characters"), "comment", dots("qr-code"), dots("live-slide"), dots("quiz"), "-",
        "new-slide", dots("reuse-slides")] },
      { name: "Format", letter: "O", items: [
        formatPart("Text", TEXTUAL(), ["bold", "italic", "underline", "strike", "caps", "link", "smaller", "size", "larger", "clear"], "bold"),
        "text-style",
        formatPart("Paragraph", TEXTUAL(), ["bullets", "numbered", "align-left", "align-center", "align-right"], "bullets"),
        "valign", dots("box-fill"), dots("box-stroke"), "box-width", "box-dash", "box-radius", "box-pad", "spacing", "box-block", "text-direction", "text-columns",
        formatPart("Colour and font", TEXTUAL(), ["colour", "text-highlight", "font-family"], "colour"),
        formatPart("Text fitting", TEXTUAL(), ["box-fit"], "fit"), "-",
        formatPart("Picture", ["picture"], null, "figure"), formatPart("Video", ["video"], null, "play"), formatPart("Audio", ["audio"], null, "sound"), formatPart("Shape", ["shape"], null, "shape"),
        formatPart("Line", ["line"], null, "line"), formatPart("Table", ["table"], null, "table"), formatPart("Chart", ["chart"], null, "chart"), formatPart("QR code", ["qr"], null, "qr"), formatPart("Code", ["code"], null, "code"),
        "contents-current", "appear-on-click", "show-live", dots("animation-effects"), "-", "clear", "format-options"] },
      { name: "Slide", letter: "S", items: ["new-slide",
        group("New slide in a layout", null, () => layouts.map((l) => { if (outline().starter) outline().starter(l.name); /* (drawn at once when chosen: outline.js quickNew) */ return { label: l.label || l.name, run: () => outline().newSlide(l.name) }; }), () => !ctx.lone && layouts.length > 0),
        "duplicate-slide", "delete-slide", "hide", "-", dots("layout"), dots("background-panel"), "use-theme", "transition-panel", dots("slide-fit"), "columns-top", "columns-flow", "-",
        "move-up", "move-down", "-", dots("move-to-folder"), "copy-path", "show-in-library", dots("uses"), "-", "builds", dots("audiences")] },
      { name: "Arrange", letter: "A", items: ["front", "forward", "backward", "back", dots("layers"), "-",
        group("Line up", "aLeft", ["a-left", "a-center", "a-right", "a-top", "a-middle", "a-bottom"], () => !!h.selected && h.focus() === "slide"),
        group("Distribute", "spreadX", ["spread-x", "spread-y"], () => multi() && h.also.length > 1),
        "tidy", "column", "row", "-", "group", "ungroup",
        // Turning (rotate in the style; the handle above the frame does it by dragging) and flipping pictures and shapes.
        group("Rotate", "redo", ["rotate-right", "rotate-left", dots("rotate-by"), "straighten", "-", "flip-x", "flip-y"], () => !!h.selected && h.focus() === "slide"), "-",
        "reset-place", "area"] },
      { name: "Tools", letter: "T", items: ["menu-search", "chat", "-", dots("theme-panel"), dots("use-theme-all"), "edit-theme", "edit-layout", dots("all-looks"), dots("translate"), dots("spelling"), "voice-typing", dots("manage-references"), "-",
        dots("preferences"), dots("add-ons")] },
      { name: "Help", letter: "H", items: ["help", "shortcuts", "differences", "tips", "-", dots("feedback"), "about"] },
    ];
  }
  // The menus as one has arranged them (Customize toolbars…, customize.js): each menu is a container "menu.<name>" of
  // core/bar.js SlideArrange over the lists above, the right-click menus are too (contextmenu.js). An entry's key is its
  // tool's id, a submenu's its name ("group.zoom", "group.version-history"), a part that changes with what is selected
  // its slot's ({ slot: "own", label, items }: "part.own", its items in its place). A tool added from another menu or the
  // panel is its id; a tool a later version adds shows in its place unless taken off.
  const slugOf = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const menuKey = (entry) => (typeof entry === "string" ? entry : entry.id ? entry.id : entry.slot ? "part." + entry.slot : "group." + slugOf(entry.label));
  const defaultsOf = (list) => window.SlideArrange.sections(list.filter(Boolean).map((e) => (e === "-" ? "-" : menuKey(e))));
  const unslot = (list) => list.flatMap((e) => (e && e.slot ? e.items || [] : [e]));
  function arrangeList(name, list) {
    if (!window.SlideArrange || !window.SlideArrange.mine(name)) return unslot(list);
    const byKey = new Map(list.filter((e) => e && e !== "-").map((e) => [menuKey(e), e]));
    return unslot(window.SlideArrange.flat(window.SlideArrange.apply(name, defaultsOf(list)))
      .map((k) => (k === "-" ? k : byKey.get(k) || (window.SlideTools.get(k) ? k : null))).filter(Boolean));
  }
  // What a key of a list is called where it is changed: a submenu's name with ▸, a part's label; a tool's is its own.
  const saidIn = (list) => (k) => { const e = !window.SlideTools.get(k) && list.find((x) => x && x !== "-" && typeof x !== "string" && !x.id && menuKey(x) === k); return e ? e.label + (e.slot ? "" : " ▸") : null; };
  // A list as a container for customize.js.
  const container = (name, label, into, list) => ({ name, label, into, menu: true, defaults: defaultsOf(list), said: saidIn(list) });
  const menuName = (m) => "menu." + m.name.toLowerCase();
  // The menu bar's titles as a container too, "menubar" (core/bar.js draws them): one tool per menu, by its name's id
  // (file, edit…), so one's own order of the menus, or a menu taken off, is kept as any bar's is.
  const TITLES = () => [defaultMenus().map((m) => slugOf(m.name))];
  function menus() {
    const all = defaultMenus(), order = window.SlideArrange ? window.SlideArrange.apply("menubar", TITLES()).flat() : TITLES()[0];
    return order.map((id) => all.find((m) => slugOf(m.name) === id)).filter(Boolean)
      .map((m) => { const list = arrangeList(menuName(m), m.items); return { ...m, ids: list, items: itemsOf(list) }; });
  }
  const containers = () => [{ name: "menubar", label: "The menu bar", into: "the menu bar", menu: true, fixed: true, defaults: TITLES(),
    said: (k) => (defaultMenus().find((m) => slugOf(m.name) === k) || {}).name || k, iconOf: () => "" },
  ...defaultMenus().map((m) => container(menuName(m), m.name + " menu", `the ${m.name} menu`, m.items))];
  // A menu's entries made items to draw: a tool by its id, its state read when drawn (tools.js), a group's sub
  // made the same way, content as it is.
  function itemsOf(list) {
    return list.map((entry) => {
      if (entry === "-" || !entry) return entry;
      if (typeof entry === "string" || entry.id) return toolItem(entry.id || entry, entry.dots);
      if (entry.sub === undefined) return entry;
      return { ...entry, sub: Array.isArray(entry.sub) ? itemsOf(entry.sub) : () => itemsOf(value(entry.sub)), enabled: entry.enabled || (() => itemsOf(value(entry.sub)).some((x) => x && x !== "-" && !x.soon && value(x.enabled) !== false)) };
    }).filter(Boolean);
  }
  function toolItem(id, dotted) {
    const t = window.SlideTools.get(id);
    if (!t) { console.error(`menubar.js: no tool "${id}"`); return null; }
    const now = () => window.SlideTools.state(t, window.SlideTools.ctx());
    const icon = typeof t.icon === "function" ? t.icon(now() || {}) : t.icon;
    return { id, label: t.name + (dotted ? "…" : ""), keys: t.key, keysSaid: t.key ? undefined : t.keysSaid, icon, soon: t.soon,
      enabled: () => !!now() && now().enabled, why: () => (now() || {}).why || "", on: t.type === "toggle" ? () => !!(now() || {}).on : undefined,
      ...(t.options ? { sub: () => entriesOf(t.options(window.SlideTools.ctx())) } : { run: (anchor) => t.run(window.SlideTools.ctx(), anchor) }) };
  }
  // Where a list of entries shows which tools (tools.js surfaces), its groups unfolded: [{ id, path }].
  const placesIn = (list, path) => list.flatMap((entry) => (!entry || entry === "-" ? []
    : typeof entry === "string" || entry.id ? [{ id: entry.id || entry, path: [...path, ((window.SlideTools.get(entry.id || entry) || {}).name || "") + (entry.dots ? "…" : "")] }]
    : entry.sub !== undefined ? placesIn(value(entry.sub) || [], [...path, entry.label]) : []));
  window.SlideTools.surface("menu", () => menus().flatMap((m) => placesIn(m.ids, [m.name])));
  // A tool's choices (the row's menu entries) as menu items.
  const entriesOf = (list) => list.filter(Boolean).map((e) => (e === "-" ? e : { ...e, keys: undefined, keysSaid: e.keysSaid || e.keys,
    on: typeof e.on === "function" ? () => !!e.on() : e.on, why: e.why || (e.tip ? () => e.tip : undefined) }));

  // ---------------------------------------------------------------- drawing a menu (core/menu.js, the one menu)
  const value = (x) => (typeof x === "function" ? x() : x);
  const visible = (items) => items.filter((item) => item === "-" || !item.soon || soonShown());
  function keysOf(item) {
    if (item.keysSaid) return item.keysSaid;
    if (!item.keys) return "";
    return say(item.keys);
  }
  // The menu bar's class names on the one menu's parts, kept for the checks that find them so.
  const NAMES = { menu: "edit-ui mb-menu", row: "mb-item", label: "mb-label", keys: "mb-keys", tick: "mb-check", icon: "mb-icon", head: "mb-head", foot: "mb-foot", empty: "mb-empty", tool: false };
  // (A command run once the menu is gone: one that opens a menu of its own, a colour say, anchors it where the item was.)
  const ghost = (box) => ({ getBoundingClientRect: () => box, focus() {}, getAttribute: () => null, setAttribute() {}, contains: () => false });
  // A menu's items as the one menu's rows: an icon by its name, the keys said, a submenu's rows made as it opens.
  const rowsOf = (items) => visible(items).map((item) => (item === "-" || item.heading ? item : {
    ...window.SlideToolbar.rowOf(item), keys: keysOf(item),
    sub: item.sub !== undefined ? () => rowsOf(value(item.sub) || []) : undefined,
    run: item.run && ((row, event, box) => item.run(ghost(box))) }));
  const say1 = (text) => { try { window.SlideEditor.internal.toast(text); } catch (error) { /* not ready */ } };
  // open: { name, title, handle, closed } (name: a menu's, "*" for the narrow window's Menu, "context").
  function show(name, anchor, title, items, more = {}) {
    const handle = window.SlideMenu.open(anchor, () => rowsOf(items), { names: NAMES, gap: 2, focus: true, label: name === "context" ? "Menu" : name,
      empty: "Nothing here for what is selected now.", soon: (item) => say1(`${item.label}: coming soon. ${item.soon}`), ...more,
      // (Its `closed` hears Esc, Tab and a choice; not a click elsewhere, nor another menu opening.)
      closed: (how) => {
        if (!open || open.handle !== handle) return;
        const was = open;
        open = null;
        if (was.title) was.title.classList.remove("open");
        if ((how === "key" || how === "chose") && was.closed) was.closed();
      } });
    open = { name, title, handle, closed: more.closed };
    if (title) title.classList.add("open");
    return handle;
  }
  function openMenu(name) {
    const all = menus(), which = all.find((m) => m.name === name);
    if (!which) return;
    close(true);
    if (window.SlideToolbar) window.SlideToolbar.closeMenu();
    const title = bar.querySelector(`[data-menu="${name}"]`);
    // (In a narrow window the bar is one Menu button: the menu opens under it.)
    const anchor = title && title.offsetParent ? title : bar.querySelector(".mb-fold") || bar;
    const names = all.map((m) => m.name);
    show(name, anchor, title, which.items, { data: { menu: name }, sideways: (step) => openMenu(names[(names.indexOf(name) + step + names.length) % names.length]) });
  }
  // A right-click menu (contextmenu.js): the same look and keys at the pointer, with no menu bar title
  // behind it (← and → do not step to the next menu). Closed as any menu: Esc, a click elsewhere, a choice.
  // `note`: a quiet line at its foot; `closed`: called when it closes by Esc, Tab or a choice (not by a click elsewhere).
  function context(items, x, y, { note, closed } = {}) {
    close(true);
    if (window.SlideToolbar) window.SlideToolbar.closeMenu();
    return show("context", null, null, items, { at: { x: x + 2, y: y + 2, alt: x - 2 }, foot: note, closed, names: { ...NAMES, menu: NAMES.menu + " mb-context" } }).el;
  }
  function close(quiet) {
    if (!open) return;
    const was = open;
    was.handle.close();
    if (!quiet && was.closed) was.closed();
  }
  // A command chosen outside a menu (a hit of the search): one still to come says what it will be.
  function choose(item) {
    if (item.soon) { say1(`${item.label}: coming soon. ${item.soon}`); return; }
    if (value(item.enabled) === false || !item.run) return;
    close(true);
    item.run(ghost({ left: innerWidth / 2, right: innerWidth / 2, top: 60, bottom: 60, width: 0, height: 0 }));
  }

  // ---------------------------------------------------------------- search the menus (Alt+/)
  function flat(only) {
    const out = [];
    const walk = (items, path) => {
      for (const item of visible(items)) {
        if (item === "-" || item.heading) continue; // (a group's heading is not a command)
        if (item.sub !== undefined) { if (value(item.enabled) !== false) walk(value(item.sub) || [], [...path, item.label]); else out.push({ item, path }); }
        else out.push({ item, path });
      }
    };
    for (const m of menus()) if (!only || m.name === only) walk(m.items, [m.name]);
    return out;
  }
  function search() {
    close(true);
    document.querySelectorAll(".mb-search").forEach((old) => old.remove());
    // (Scored by core/fuzzy.js as Reuse slides is: the command's name counts more than its menu's.)
    // (A tool is found by the words PowerPoint and Google Slides use for it too: Format Painter finds Copy format.)
    const all = flat().map((x) => {
      // (and by the names of commands that became part of it: Download as PowerPoint finds Export…, "Moved here")
      const tool = x.item.id && window.SlideTools.get(x.item.id);
      const aliases = tool ? [...window.SlideTools.aliases(tool), ...[].concat(tool.moved || []).map((word) => ({ app: tool.movedSay || "Moved here", word }))] : [];
      return { ...x, aliases, name: x.item.label.toLowerCase(), also: aliases.map((a) => a.word).join(" ").toLowerCase(), where: x.path.join(" ").toLowerCase(), text: [...x.path, x.item.label].join(" ") };
    });
    const input = Object.assign(document.createElement("input"), { type: "search", placeholder: "Search the menus: a command's name (Alt+/)", className: "mb-search-input" });
    input.setAttribute("aria-label", "Search the menus");
    const list = document.createElement("div");
    list.className = "mb-results sd-rows";
    list.setAttribute("role", "listbox");
    const box = document.createElement("div");
    box.className = "edit-ui mb-search";
    box.append(input, list);
    let found = [], at = 0;
    const draw = () => {
      const words = window.SlideFuzzy ? window.SlideFuzzy.words(input.value) : input.value.toLowerCase().split(/\s+/).filter(Boolean);
      found = input.value.trim()
        ? all.map((x) => ({ x, s: window.SlideFuzzy ? ((window.SlideFuzzy.score(x, words, [["name", 2, true], ["also", 1.5, true], ["where", 1, false]]) || {}).score || 0) : (x.text.toLowerCase().includes(input.value.toLowerCase()) ? 1 : 0) }))
          .filter((r) => r.s > 0).sort((a, b) => b.s - a.s).slice(0, 12).map((r) => r.x)
        : [];
      at = 0;
      list.replaceChildren(...found.map((x, k) => {
        const row = window.SlideMenu.row(rowsOf([x.item])[0], NAMES, () => { box.remove(); choose(x.item); }, { tick: true, icon: true });
        row.classList.add("mb-hit");
        if (k === at) row.classList.add("at");
        const path = document.createElement("small");
        path.className = "mb-path";
        // (Found by another program's word: said beside its place, "PowerPoint: Format Painter".)
        // (The word that holds all of what was typed first: "Download as PowerPoint" is said by its own name, not by "Save As".)
        const has = (a, test) => test.call(words, (w) => a.word.toLowerCase().includes(w));
        const by = !words.every((w) => x.name.includes(w)) && (x.aliases.find((a) => has(a, words.every)) || x.aliases.find((a) => has(a, words.some)));
        path.textContent = x.path.join(" › ") + (by ? ` · ${by.app}: ${by.word}` : "");
        row.querySelector(".mb-label").after(path);
        return row;
      }));
      if (input.value.trim() && !found.length) list.append(Object.assign(document.createElement("p"), { className: "mb-empty", textContent: "No command by that name." }));
    };
    const mark = () => list.querySelectorAll(".mb-hit").forEach((row, k) => row.classList.toggle("at", k === at));
    input.addEventListener("input", draw);
    // (Called from the window's listener below, before the editor's keys.)
    searchKeys = (event) => {
      if (event.key === "Escape") { event.preventDefault(); box.remove(); searchKeys = null; document.removeEventListener("pointerdown", outside, true); }
      else if (event.key === "ArrowDown") { event.preventDefault(); at = Math.min(found.length - 1, at + 1); mark(); }
      else if (event.key === "ArrowUp") { event.preventDefault(); at = Math.max(0, at - 1); mark(); }
      else if (event.key === "Enter") { event.preventDefault(); const row = list.querySelectorAll(".mb-hit")[at]; if (row) row.click(); }
    };
    const outside = (event) => { if (!box.contains(event.target)) { box.remove(); document.removeEventListener("pointerdown", outside, true); } };
    document.addEventListener("pointerdown", outside, true);
    document.body.append(box);
    input.focus();
  }

  // ---------------------------------------------------------------- Help: the keys' list and What is where (its dialogs: tools/help.js)
  function keyRows() {
    const rows = [];
    const more = [["Open a menu", ["menu.file", "menu.edit", "menu.view", "menu.insert"].map(say).filter(Boolean).join(", ") + "…"], ["The menu bar", say("menu.open")],
      ["Search the menus", say("menu.search")], ["Insert near the pointer or text cursor (type to search)", say("editor.quick-insert")], ["Nudge what is selected", "← → ↑ ↓ (Shift: 10 px)"], ["Move only across or down", "Shift while dragging"], ["Keep the proportions (a picture's or shape's corner)", "Shift while resizing"],["No snapping", "Ctrl while dragging or resizing"], ["Placed by hand (Manual) or by the layout (Auto)", say("editor.placement")], ["Manual or Auto while dragging", say("editor.drag-placement")], ["Edit what is selected", say("editor.edit-text")],
      ["The next thing on the slide, or the one before", [say("editor.next-object"), say("editor.prev-object")].filter(Boolean).join(", ")],
      ["Out of editing, then out of the selection", "Esc"], ["What is where, and these keys", say("editor.help")]];
    for (const [what, keys] of more) rows.push({ group: "Anywhere", what, keys });
    // (Insert's shapes and lines with a key of their own are in its submenus.)
    const inside = (m, item) => (m.name === "Insert" && ["ins-shape", "ins-line"].includes(item.id) ? value(item.sub) : [item]);
    for (const m of menus()) for (const item of visible(m.items).flatMap((x) => inside(m, x))) if (item !== "-" && !item.soon && keysOf(item)) rows.push({ group: m.name, what: item.label, keys: keysOf(item) });
    const text = [["text.bold", "Bold"], ["text.italic", "Italic"], ["text.underline", "Underline"], ["text.link", "Link"], ["text.indent", "One level in (in a list)"], ["text.outdent", "One level out (in a list)"], ["text.next-box", "On to the next text box (from the last, a new slide)"], ["text.level-in", "A point one level in"], ["text.level-out", "A point one level out"]];
    for (const [action, what] of text) rows.push({ group: "While typing", what, keys: say(action) });
    const list = [["outline.up", "The slide above"], ["outline.down", "The slide below"], ["outline.move-up", "Move the slide up"], ["outline.move-down", "Move the slide down"],
      ["outline.new-slide", "A new slide after this one"], ["outline.duplicate", "Duplicate the slide"], ["outline.hide", "Hide or show the slide"],
      ["outline.rename", "Rename (a section)"], ["outline.delete", "Delete the slide"], ["outline.menu", "The slide's menu"]];
    for (const [action, what] of list) rows.push({ group: "In the slide list", what, keys: say(action) });
    // A table's keys are actions of their own, no tool's (editor/tables.js hears them with a cell selected), so they are
    // listed here as the two groups above are.
    const table = [[["table.left", "table.right", "table.up", "table.down"], "The cell beside the selected one (Shift: a range of cells)"], [["table.next-cell"], "The next cell, row after row (from the last, a new row)"],
      [["table.prev-cell"], "The cell before"], [["table.cell-below"], "Into the selected cell; while typing, on to the cell below"], [["table.edit-cell"], "Type in the selected cell, after its words"]];
    for (const [actions, what] of table) rows.push({ group: "In a table", what, keys: actions.map(say).filter(Boolean).join(" ") });
    return rows;
  }
  // What is where: the editor's areas, a few at a time (core/coach.js).
  core.coach.guide("editor", {
    title: "The editor",
    // Pages by task (Benjamin, 2026-12-03): what one does, not where things happen to sit.
    steps: [
      { title: "Editing a slide", areas: [
        { at: "body > .reveal", say: "The slide. One click selects a thing, a second click edits it." },
        { at: ".edit-context", say: "Tools: Insert at the left, then what fits what is selected." },
        { at: ".edit-notes", say: "Speaker notes: only you see them, in the Presenter view." }] },
      { title: "The presentation's slides", areas: [
        { at: ".ws-list", say: "Your slides, by section. Drag to reorder; right-click for more." },
        { at: ".tb-new", say: "A new slide after this one; ▾ chooses its layout. A click between two slides in the list adds there." },
        { at: ".ws-present", say: "Present the talk. ▾ for the other ways to show it." }] },
      { title: "Menus, panels and zoom", areas: [
        { at: ".mb-bar", say: `The menus: every command, with its keys. ${say("menu.search") || "Alt+/"} searches them.` },
        { at: ".sp-rail", say: "The side panel: one at a time beside the slide. Click again to close it." },
        { at: '.sp-rail [data-panel="layout"]', say: "Layout: choose how the slide's things are arranged, or edit the layout itself." },
        { at: ".ws-status .zm", say: `Zoom: Ctrl and the wheel, or ${say("editor.zoom-fit") || "Ctrl+Alt+0"} to fit.` }] },
      { title: "Versions and settings", areas: [
        { at: '.sp-rail [data-panel="history"]', say: "Version history, on the rail: go back to how a slide or the presentation was." },
        { at: ".edit-bar .ui-cog", say: "Preferences: colours, fonts, keys." },
        { at: ".ws-status", say: "Which slide this is, its layout, and where else it is used. Where its file is kept is under the slide, at the right." }] },
    ],
    keys: keyRows,
  });
  // ? opens it only where it would type nothing: no text field, nothing being typed in or selected (F1 always).
  function helpKey(event) {
    if (!core.keys.is(event, "editor.help")) return false;
    if (event.key !== "?") return true;
    const t = event.target;
    if (t && (/^(input|textarea|select)$/i.test(t.tagName) || t.isContentEditable)) return false;
    const host = window.SlideEditor && window.SlideEditor.host;
    return !(host && (host.editing || host.selected));
  }

  // ---------------------------------------------------------------- the bar and its keys
  function start(given) {
    ctx = given;
    // In a narrow window one Menu button holds them all (after the titles, which it stands in for: only one shows).
    const fold = document.createElement("button");
    fold.type = "button";
    fold.className = "mb-fold";
    // ("Menu ▾" under the title in a narrow window; on a phone ⋮ at the bar's right end, layout.css.)
    fold.innerHTML = '<span class="mb-fold-text">Menu ▾</span><span class="mb-fold-dots" aria-hidden="true">⋮</span>';
    fold.setAttribute("aria-label", "Menu");
    fold.title = "Menu: every menu, Export, Save now and Preferences";
    fold.setAttribute("aria-haspopup", "menu");
    fold.addEventListener("mousedown", (event) => event.preventDefault());
    fold.addEventListener("click", (event) => {
      event.stopPropagation();
      if (open && open.name === "*") { close(); return; }
      close(true);
      show("Menu", fold, null, menus().map((m) => ({ label: m.name, sub: m.items })));
      open.name = "*";
    });
    // The titles: a bar (core/bar.js) of the registry's "menubar" tools, one per menu, in one's own order of them.
    window.SlideRegistry.register("menubar", ...defaultMenus().map((m) => ({ id: slugOf(m.name), name: m.name, text: m.name, key: "menu." + m.name.toLowerCase(), popup: true,
      tip: (keys) => `${m.name} (${keys("menu." + m.name.toLowerCase())})`,
      // (While the bars are customized, a title shows its menu there to change: customize.js.)
      run: (c, t, event) => { event.stopPropagation(); if (window.SlideCustomize && window.SlideCustomize.isOpen()) { window.SlideCustomize.show(menuName(m)); return; } if (open && open.name === m.name) close(); else openMenu(m.name); } })));
    const titles = window.SlideBar.build({ ns: "menubar", name: "menubar", ctx: {}, sections: TITLES(), keys: say, label: "Menus", end: [fold],
      className: "mb-bar", rowClass: "mb-titles", buttonClass: "mb-title", made: (t, tool) => {
        const name = tool.name;
        t.dataset.menu = name;
        t.removeAttribute("aria-label"); // (its name is its words)
        t.setAttribute("role", "menuitem");
        t.setAttribute("aria-haspopup", "menu");
        t.setAttribute("aria-expanded", "false");
        t.addEventListener("mousedown", (event) => event.preventDefault());
        // Once a menu is open, moving across the titles opens each, as in every menu bar.
        t.addEventListener("pointerenter", () => { if (open && open.name !== name && open.name !== "*" && open.name !== "context") openMenu(name); });
        // (Called from the window's listener below, before the editor's keys: Esc here must not drop the selection.)
        t.keys = (event) => {
          const all = [...bar.querySelectorAll(".mb-title")], k = all.indexOf(t);
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); all[(k + (event.key === "ArrowRight" ? 1 : -1) + all.length) % all.length].focus(); }
          else if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); openMenu(name); }
          else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); t.blur(); }
        };
      } });
    bar = titles.el;
    bar.setAttribute("role", "menubar");
    // (It never folds behind its "⋯": a narrow window has the one Menu ▾ instead, so that button is no title.)
    bar.querySelector('[data-tool="more"]').classList.remove("mb-title");
    // The menus' keys, before the editor's own (a capture listener on window runs first). (In an open menu every key is
    // core/menu.js's, taken on the window before this.)
    window.addEventListener("keydown", (event) => {
      if (event.target.closest && event.target.closest(".prefs-pop, .ws-presenter")) return;
      if (document.documentElement.classList.contains("presenting")) return;
      // In the search box every key is its own: the editor's (taken at the document) would act on the slide.
      if (event.target.closest && event.target.closest(".mb-search")) { if (searchKeys) searchKeys(event); event.stopPropagation(); return; }
      const onTitle = event.target.closest && event.target.closest(".mb-title");
      if (onTitle && onTitle.keys) { onTitle.keys(event); if (event.defaultPrevented) return; }
      const is = (action) => core.keys.is(event, action);
      if (helpKey(event)) { event.preventDefault(); event.stopPropagation(); close(true); core.coach.toggle("editor"); return; }
      if (is("menu.search")) { event.preventDefault(); event.stopPropagation(); search(); return; }
      if (is("menu.open")) {
        event.preventDefault(); event.stopPropagation();
        const first = bar.querySelector(".mb-title");
        if (first && first.offsetParent) first.focus(); else fold.click();
        return;
      }
      for (const m of menus()) {
        if (is("menu." + m.name.toLowerCase())) {
          event.preventDefault(); event.stopPropagation();
          if (window.SlideEditor.host.editing && m.name !== "Insert") window.SlideEditor.host.endText();
          openMenu(m.name, true);
          return;
        }
      }
    }, true);
    return bar;
  }

  window.SlideMenubar = { start, open: (name) => openMenu(name, true), close: () => close(), search, isOpen: () => !!open, containers, arrangeList, container,
    // For the tool files (editor/tools/): a tool written as T(id, name, more), one still to come, and the states the
    // commands of several types share.
    T, soon, chosen, onSlide, ok, notLone, outline,
    // For the right-click menus (contextmenu.js): a menu at the pointer, a menu's items as data, and what the menus act through.
    context, itemsOf, menuItems: (name) => ((menus().find((m) => m.name === name) || {}).items || []), placesIn,
    // (A menu's list as it is written above, tool ids and groups: the row's Insert ▾ shows the Insert menu's, tools/insert.js.)
    menuIds: (name) => ((menus().find((m) => m.name === name) || {}).ids || []), ws: () => ctx && ctx.ws, lone: () => !!(ctx && ctx.lone),
    // For tests/menubar-check.py: every menu's items as they are now.
    items: () => menus().map((m) => ({ name: m.name, items: visible(m.items).filter((x) => x !== "-").map((x) => ({ label: x.label, soon: !!x.soon, note: x.soon || "", enabled: !x.soon && value(x.enabled) !== false, keys: keysOf(x), sub: x.sub !== undefined })) })),
    // For the insert popup (quickinsert.js): the Insert menu's commands, submenus unfolded, each with its id (a tool's, or
    // a choice's: shape-rect) and its run.
    insertItems: () => flat("Insert").filter((x) => x.item.sub === undefined).map((x) => ({ id: x.item.id || "", label: x.item.label, path: x.path.slice(1), icon: x.item.icon,
      soon: x.item.soon || "", enabled: !x.item.soon && value(x.item.enabled) !== false, keys: keysOf(x.item), run: x.item.run })) };
})();
