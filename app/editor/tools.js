// tools.js: the editor's one registry of tools (ROADMAP 0.3 item 7). Every command is defined once, in the file of
// its type of thing (editor/tools/: text.js, box.js, table.js…, each calling SlideTools.register as it loads), and
// every surface (the menu bar, the right-click menus, Search the menus, Preferences → Keys, the row, the floating
// toolbar, the Format panel) is a list of ids that decides how a tool looks there.
//
// A tool's fixed parts: { id, name (short, as a menu says it), tip (a longer hover text), icon, key (a named action,
// core/settings.defaults.jsonc) or keysSaid (a key said as is: Delete, Ctrl+C), kinds (what it is for: text, image,
// shape…), ppt and gs (the words PowerPoint and Google Slides use for it), moved (the names of commands that are now
// part of this one, so Search the menus still finds them: Download as PowerPoint → Export), type (action, toggle, choice, colour,
// panel, widget), soon (what it will do and when, for a tool still to come) }.
// Its live parts take a ctx, passed explicitly (SlideTools.ctx() makes one): state(ctx) answers { on, enabled, why
// (greyed: the reason), value (what it is set to now, the row's text) , tip } or null where it does not apply now;
// run(ctx, anchor); options(ctx) a choice's entries; widget(ctx) its own element; preview(ctx).
//
// The one tools rule (docs/PLAN-0.5.md, "Tools follow the type and its parents"; Benjamin, 2026-12-09): which tools a
// selection gets follows its type and its parents', and nothing else. chain() reads them: the selected thing's type
// (its wrapper's el-TYPE, read through SlideSource.THINGS.typeOf), then each group
// it sits in; typing in a table's cell, the cell's text first (a cell's content is text, with no wrapper), then the
// table. The row, the Format panel and menu, the right-click menu and the docs take each type's tools in that order,
// nearest first, a tool shown once, each parent's folded into one button (fold, with each type's groups: toolbar.js
// GROUPS); no tool asks for a tag or a kind of its own. Each tool acts on the nearest thing of its own type (ctx's
// `of`; a cell's text: ctx's `cell`). Not a type: nothing selected (slide), several things (multi), the Slide notes'
// row (handout), and a thing no type holds (other: an element in no wrapper). A tool names the types it serves
// (`kinds`, made from GROUPS); problems() reports a name that is no type.
(() => {
  const tools = new Map(), twice = [], from = new Map();
  function register(...defs) {
    // (The script registering them, as it loads: a tool belongs in a file of editor/tools/, problems() below.)
    const script = (document.currentScript && document.currentScript.src) || "";
    for (const def of defs.flat()) {
      if (!def) continue;
      if (tools.has(def.id)) { twice.push(def.id); console.error(`tools.js: the id "${def.id}" is registered twice`); }
      tools.set(def.id, def);
      from.set(def.id, script);
    }
  }
  // A surface (the row, the floating toolbar, the menus…) says where it shows which tools: places() answers
  // [{ id, path }] for every place it has, whatever is selected (path: the menu, or the kind and group).
  const surfaces = new Map();
  const surface = (name, places) => surfaces.set(name, places);
  const where = (id) => [...surfaces].flatMap(([name, places]) => places().filter((p) => p.id === id).map((p) => ({ surface: name, path: p.path })));
  const get = (id) => tools.get(id);
  // What a type of thing says of itself, beside its tools: { make (its element, new), size (the size it comes in with,
  // px of the slide) }, so that every way in (the menu, the insert popup, a file, a paste) makes the same thing. Two that
  // are no types say it too, "youtube" and "equation". A table and a shape are made by editor/draw.js (table, markup, usual).
  // And what edits it: { open (a second click, and Enter), double (a double click only), enter (Enter only), letter: true (a
  // letter typed does as Enter) }, each called with { el (what it shows), event (the click's), word (a double click: the
  // word under it chosen) }; false says it did nothing, and the click or key goes on. A text's are the editor's own typing.
  // type(name, says) gives it, type(name) reads it.
  const said = new Map();
  const type = (name, says) => { if (says) said.set(name, { ...said.get(name), ...says }); return said.get(name) || {}; };

  // ---------------------------------------------------------------- the one tools rule (above)
  // What is not a type of thing but has tools of its own.
  const CONTEXTS = ["slide", "multi", "handout", "other"];
  const THINGS = () => window.SlideSource && window.SlideSource.THINGS;
  // The types `el` stands for, nearest first: [{ type, thing }]. `cell`: a table's cell typed in, its text first (no thing:
  // a cell's text has no wrapper). Its parents are the groups it sits in (a thing stands in the slide, an area or a group).
  function chain(el, cell) {
    const T = THINGS(), out = cell ? [{ type: "text", thing: null }] : [];
    if (!el) return out;
    out.push({ type: (T && T.typeOf(el)) || "other", thing: el });
    for (let up = el.parentElement; up && up.localName !== "section"; up = up.parentElement) if (T && T.typeOf(up) === "group") out.push({ type: "group", thing: up });
    return out;
  }
  const cellOf = (host) => { const e = host && host.editing; return (e && (e.cell || e.inCell)) || null; };
  // What is selected now: its kind (a context, or its nearest type: what the row is for) and its chain.
  function selection(host = window.SlideEditor && window.SlideEditor.host) {
    if (!host) return { kind: "slide", chain: [] };
    const kind = (k) => ({ kind: k, chain: [] });
    if (host.focus && host.focus() === "handout") return kind("handout");
    if (host.also && host.also.length) return kind("multi");
    if (!host.selected) return kind("slide");
    const made = chain(host.selected, cellOf(host));
    return { kind: made[0].type, chain: made };
  }
  // Each type's groups of tools in turn, nearest first (`groupsOf(type)`: [[name, use, ids, more]], toolbar.js GROUPS): the
  // nearest type's groups as they are; then each parent's, folded: its tools not shown already, in one group named as the
  // parent (`said(type)`), folded from the start (its icon and ▾: `parent: type`) and the first to go under "…" when the
  // row is short. A tool shows once, in the nearest place (a cell's Bold is its text's; the table's Arrange is the text's
  // Arrange, acting on the table).
  function fold(types, groupsOf, said = (type) => type) {
    const seen = new Set(), out = [];
    types.forEach((type, depth) => {
      const parent = depth ? [said(type), -0.5, [], { folded: true, bare: true, parent: type }] : null;
      for (const [name, use, ids, more] of groupsOf(type) || []) {
        const fresh = ids.filter((id) => !seen.has(id));
        fresh.forEach((id) => seen.add(id));
        if (parent) parent[2].push(...fresh);
        else out.push([name, use, fresh, more]);
      }
      if (parent) out.push(parent);
    });
    return out.filter((group) => group[2].length);
  }

  // What the tools act on, read once per drawing: the editor, the workspace, what is selected, its kind and its chain (the
  // one tools rule, above), and the table's cell being typed in.
  function ctx() {
    const host = window.SlideEditor && window.SlideEditor.host;
    const mb = window.SlideMenubar, now = selection(host);
    // el: what the thing shows (the element its wrapper holds alone, or the wrapper of a text of several or a group); thing: the
    // wrapper, the thing itself (slidetext.js THINGS). An attribute read or written goes to its side: SlideToolbar.attribute, host.attr.
    const sel = host && host.selected, inner = sel && THINGS() ? THINGS().inner(sel) : sel;
    // of(type): the nearest thing of that type the selection is or sits in (a tool acts on it), null where there is none.
    const of = (type) => (now.chain.find((x) => x.type === type && x.thing) || {}).thing || null;
    return { host, el: inner, thing: sel, kind: now.kind, types: now.chain.map((x) => x.type), of, cell: cellOf(host),
      ws: mb && mb.ws(), lone: !!(mb && mb.lone()) };
  }
  // A tool's state now, every field there: null where it does not apply.
  function state(tool, c) {
    if (typeof tool === "string") tool = get(tool);
    if (!tool) return null;
    // (A tool still to come is neither greyed nor off: the surfaces draw it with its SOON stamp.)
    if (tool.soon) return { on: undefined, enabled: true, why: "", value: undefined, soon: tool.soon };
    const s = tool.state ? tool.state(c) : {};
    if (s === null || s === false) return null;
    return { on: s.on, enabled: s.enabled !== false, why: s.enabled === false ? s.why || "" : "", value: s.value, tip: s.tip, soon: "" };
  }
  const keys = (tool) => (tool.key ? window.SlideCore.keys.label(tool.key) : tool.keysSaid || "");
  // One key inserts (keys.editor.insert-…): the tool whose key this is, or the choice of one (a shape, a line: its entry's
  // `key`), as something to run; null when the key is none of them or the tool cannot act now.
  function inserts(event) {
    const mine = (x) => /^editor\.insert-/.test((x && x.key) || "") && window.SlideCore.keys.is(event, x.key);
    for (const tool of tools.values()) {
      const choice = !mine(tool) && tool.type === "choice" && /^ins-/.test(tool.id) ? tool.options({}).find(mine) : null;
      if (!choice && !mine(tool)) continue;
      const c = ctx(), now = state(tool, c);
      return now && now.enabled ? () => (choice ? choice.run() : tool.run(c)) : null;
    }
    return null;
  }
  // The words other programs use for it, as { app, word }.
  const aliases = (tool) => [...[].concat(tool.ppt || []).map((word) => ({ app: "PowerPoint", word })), ...[].concat(tool.gs || []).map((word) => ({ app: "Google Slides", word }))];
  // Each type's groups (toolbar.js GROUPS, given once as it loads), for problems() to hold them to the rule.
  let typeGroups = {};
  const groups = (byType) => { typeGroups = byType; };
  // The types of things (format/rules/slide-html.json's "things") and what has tools without being one (CONTEXTS).
  const known = () => [...Object.keys(((window.SLIDE_RULES || {}).things || {}).types || {}), ...CONTEXTS];
  // What tests/tools-check.py fails on: an id registered twice, a tool registered from a script outside
  // editor/tools/ (or not as a script loads), a surface naming no tool, a tool no surface shows, a key action without
  // a default (core/settings.defaults.jsonc), one key action on two tools; and against the one tools rule: a tool
  // serving a type that is no type, groups given for one, a type of thing with no tools.
  function problems() {
    const out = twice.map((id) => `the id "${id}" is registered twice`), keyed = new Map(), types = known();
    for (const tool of tools.values()) for (const type of tool.kinds || []) if (!types.includes(type)) out.push(`"${tool.id}" serves "${type}", which is no type of thing (format/rules/slide-html.json) and not one of ${CONTEXTS.join(", ")}`);
    for (const type of Object.keys(typeGroups)) if (!types.includes(type)) out.push(`toolbar.js GROUPS gives tools to "${type}", which is no type of thing`);
    for (const type of types) if (!typeGroups[type]) out.push(`the type "${type}" has no tools (toolbar.js GROUPS)`);
    for (const [id, script] of from) if (!/\/editor\/tools\/[\w-]+\.js(\?|#|$)/.test(script)) out.push(`"${id}" is registered from ${script ? new URL(script).pathname : "no script loading"}, not from a file of editor/tools/`);
    for (const [name, places] of surfaces) for (const p of places()) if (!tools.has(p.id)) out.push(`${name} (${p.path.join(" › ")}) lists "${p.id}", which no tool has`);
    const choices = [...tools.values()].filter((t) => t.type === "choice" && /^ins-/.test(t.id)).flatMap((t) => t.options({})).filter((x) => x.key);
    for (const tool of [...tools.values(), ...choices]) {
      if (!choices.includes(tool) && !where(tool.id).length) out.push(`no surface shows "${tool.id}"`);
      if (!tool.key) continue;
      if (!Array.isArray(window.SlideCore.pref("keys." + tool.key))) out.push(`"${tool.id}"'s key action ${tool.key} has no default`);
      if (keyed.has(tool.key)) out.push(`the key action ${tool.key} is on both "${keyed.get(tool.key)}" and "${tool.id}"`);
      keyed.set(tool.key, tool.id);
    }
    return out;
  }
  // Every tool as data, for the docs (./slide tools --json): its fixed parts and where it shows.
  const iconOf = (tool) => (typeof tool.icon === "function" ? tool.icon({}) : tool.icon) || null;
  const dump = () => [...tools.values()].map((tool) => ({
    id: tool.id, label: tool.name, icon: iconOf(tool), iconSvg: iconOf(tool) && window.SlideToolbar ? window.SlideToolbar.svg(iconOf(tool)) : null,
    description: tool.tip || tool.name, keys: tool.key || null, keysSaid: keys(tool) || null, type: tool.type || "action", kinds: tool.kinds || [],
    where: where(tool.id), aliases: aliases(tool), moved: [].concat(tool.moved || []), soon: tool.soon || null }));
  // The file of editor/tools/ a tool was registered from, by its name ("text", "box"…): how Customize toolbars… groups them.
  const fileOf = (id) => (from.get(id) || "").replace(/^.*\/|\.js.*$/g, "");
  window.SlideTools = { register, type, get, all: () => [...tools.values()], ctx, state, keys, inserts, aliases, surface, where, problems, dump, fileOf,
    // The one tools rule: a thing's chain of types, what is selected now, each type's groups folded, the groups given.
    chain, selection, fold, groups, CONTEXTS };
})();
