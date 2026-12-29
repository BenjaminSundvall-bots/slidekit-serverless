// looks.js: the library page's Themes and Layouts tabs (library.js fetches this file when one of them is first
// opened). Each is the editor's picker (core/picker.js, the Themes and Layout panels' tiles: Built in, then Your
// library; a picture and a name; where it comes from and how many use it on hover; ✎ and a copy icon in the
// corner, a built-in copy-only), narrowed by the page's search box, with the selection of every tab (tab.js): a
// click selects a tile, a second click, a double click or Enter opens it. Opening goes to the editor: its Themes
// panel on that theme on a presentation in it (or the library's first one), its Layout panel on a slide in that
// layout. Everything that changes a look is there (editor/theme-panel.js, editor/layout-panel.js); this page makes
// a new theme or layout (the top bar's New button), or a copy, and opens it there.
// The search over everything (library.js, results) shows the same tiles under its own headings: found(kind, el, text, most).
(() => {
  const { get, post, h, urls } = window.SlideCore;
  const page = window.SlideLibraryPage, tabs = window.SlideTab;
  const F = window.SlideLookForms; // (a new look's file name, a new layout's start)
  let host = null, kind = "theme", looks = null, picked = null, query = "";
  const tabId = (k = kind) => k + "s";
  const list = (k = kind) => (k === "theme" ? looks.themes : looks.layouts);
  const byName = (name, k = kind) => list(k).find((l) => l.name === name);
  const read = async () => { looks = await get("/api/looks"); };

  async function show(which, el) {
    host = el;
    kind = which;
    try { await read(); } catch (error) { host.replaceChildren(h("p", { className: "empty" }, "The themes could not be read: " + error.message)); return; }
    draw();
  }
  // A theme's or layout's name as the pickers show it ("Generic light"), never the file's name.
  function labelOf(name) {
    const found = [...(looks.themes || []), ...(looks.layouts || [])].find((l) => l.name === name);
    return found ? F.shown(found) : name;
  }
  // "generic@8c7642c" in the file is the built-in and the tool's version it was copied at: said as "the built-in Generic light".
  function basedOn(value, self) {
    const base = String(value || "").split("@")[0];
    if (!base) return "";
    return base === self ? `the built-in ${labelOf(base)}` : labelOf(base);
  }
  // Where a look opens in the editor: a theme on a presentation drawn in it (else the library's
  // first), a layout on a slide laid out in it, by itself (else the first presentation's first slide).
  function where(item, kind) {
    if (kind === "theme") {
      const talk = item.used[0] || looks.talk;
      return talk ? urls.editor(talk) + "&look=theme:" + item.name : "";
    }
    if (item.used[0]) return urls.editor("", item.used[0]) + "&look=layout:" + item.name;
    return looks.talk ? urls.editor(looks.talk) + "&look=layout:" + item.name : "";
  }
  function open(item, k = kind) {
    const kind = k, url = where(item, kind);
    if (!url) { page.toast([`There is no slide in this library to show the ${kind} on yet. Make a presentation or a slide first.`], true); return; }
    location.href = url;
  }

  // The tiles are the editor's; their selection is tab.js's (each tile one of the tab's things), so the picker's
  // own click does nothing more here.
  // The tiles of one kind in `gallery`: the editor's picker, each tile one of that section's things (tab.js).
  function tiles(gallery, kind) {
    const what = kind === "theme" ? "presentation" : "slide";
    const items = list(kind).map((item) => {
      const more = [kind === "theme" && item.scheme === "dark" ? "dark" : "", kind === "theme" && item.extends ? `builds on ${labelOf(item.extends)}` : "",
        basedOn(item.based_on, item.name) ? `based on ${basedOn(item.based_on, item.name)}` : "",
        kind === "theme" && item.name === looks.default_theme ? `new ${what}s start with it` : ""].filter(Boolean).join(", ");
      return { name: item.name, label: item.label, source: item.source, used: item.used.length, more, pic: () => (kind === "theme" ? window.SlideCore.themeSwatch(item) : window.SlidePicker.layoutPicture(item)) };
    });
    gallery.setAttribute("role", "listbox");
    gallery.setAttribute("aria-label", kind === "theme" ? "Themes" : "Layouts");
    const made = window.SlidePicker.picker(gallery, {
      kind, noun: tabId(kind), current: "", items, thisGroup: false, searchBox: false, role: "option", apply: () => {},
      edit: looks.editable ? (name) => open(byName(name, kind), kind) : null,
      copy: looks.editable ? (name) => copy(name, kind) : null,
      actions: (name) => ownActions(name, kind).map(([label, tip, run]) => ({ label: label + "…", hint: tip, run })), menu: tabs.menu,
    });
    for (const card of gallery.querySelectorAll(".sp-card")) { const name = card.dataset[kind]; tabs.item(card, tabId(kind), name, () => open(byName(name, kind), kind)); }
    return made;
  }
  function draw() {
    const hint = h("p", { className: "look-hint" }, kind === "theme"
      ? "Click a theme to select it, click again to open it in the editor: there you change it, duplicate it or make a dark copy, on real slides."
      : "Click a layout to select it, click again to open it in the layout editor.");
    const own = looks.editable ? null : h("div", { className: "look-note look-own" },
      h("p", {}, `These are the examples that come with the tool. To change a ${kind}, or make one of your own, make a library of your own first.`), page.makeOwn());
    const gallery = h("div", { className: "look-gallery" });
    host.replaceChildren(h("div", { className: "looks" }, h("div", { className: "look-top" }, hint), own, gallery));
    picked = tiles(gallery, kind);
    filter(query);
  }
  // The search over everything: the tiles of `which` whose name holds every word of `text`, the first `most` of them,
  // in `el` (the picker's own narrowing: one matcher). Resolves to how many there are in all.
  async function found(which, el, text, most) {
    if (!looks) await read();
    const gallery = h("div", { className: "look-gallery" });
    el.replaceChildren(h("div", { className: "looks looks-found" }, gallery));
    const made = tiles(gallery, which);
    made.filter(text);
    const hits = [...gallery.querySelectorAll(".sp-card-wrap:not([hidden])")];
    hits.slice(most).forEach((w) => { w.hidden = true; });
    for (const g of gallery.querySelectorAll(".sp-group")) g.hidden = !g.querySelector(".sp-card-wrap:not([hidden])");
    tabs.listed(tabId(which), hits.slice(0, most).map((w) => w.querySelector(".sp-card").dataset.key));
    return hits.length;
  }
  // The page's search box, on this tab: the tiles whose name holds every word; the selection follows what is shown.
  function filter(text) {
    query = text || "";
    if (!picked || !picked.isConnected) return;
    picked.filter(query);
    tabs.listed(tabId(), [...host.querySelectorAll(".sp-card-wrap:not([hidden]) .sp-card")].map((b) => b.dataset.key));
    tabs.paint();
  }
  // The bar at the bottom for one selected: Open, and Make a copy where the library can be changed.
  // (a layout of the library's own is renamed and deleted here too: core/looks-forms.js, as in the editor)
  const ownActions = (name, k = kind) => (k !== "layout" || !looks.editable || byName(name, k).source !== "library" ? [] : [
    ["Rename", "The name people see; its file keeps its name", () => changed(F.renameLayout(byName(name, k), looks.layouts, say))],
    ["Delete", "Out of the library, with a list of the slides that use it", () => changed(F.deleteLayout(byName(name, k), say))]]);
  const say = (text, bad) => page.toast([text], bad);
  // (Changed from the search's results, the results are made again: the page's redraw.)
  const changed = async (done) => { if ((await done) === null) return; await read(); if (host && !host.hidden) draw(); page.redraw(); };
  const actions = (keys, k = kind) => (keys.length !== 1 ? [] : [["Open", `Open it in the editor (Enter, or click it again)`, () => tabs.open(tabId(k)), true],
    ...(looks.editable ? [["Make a copy", `A copy in your library, opened in the editor to change it`, () => copy(keys[0], k)], ...ownActions(keys[0], k).map(([label, tip, run]) => [label + "…", tip, run])] : [])]);

  // The copy icon: "Generic light (copy)" in the library, opened in the editor to change it (as the editor's panels do).
  async function copy(name, k = kind) {
    const item = byName(name, k);
    const label = freeLabel(`${item ? item.label : name} (copy)`, k);
    made("/api/look/duplicate", { kind: k, name, to: F.fileName(looks, label, k), label });
  }
  const freeLabel = (wanted, k = kind) => window.SlideCore.freeName(wanted, list(k).map((l) => l.label), " ");
  // A new or copied look made by the server, then opened in the editor.
  async function made(path, body) {
    let said;
    try { said = await post(path, body); } catch (error) { page.toast(["Not made: " + error.message], true); return; }
    const name = said.name || body.to || body.name, k = body.kind || kind;
    await read();
    open(byName(name, k) || { name, used: [] }, k);
  }

  // New theme…: asked for by its name; it starts as a copy of the theme new presentations get, and opens in the
  // editor's Themes panel to be changed there. New layout…: asked for by its name, a heading and a body to begin with.
  async function make(which) {
    kind = which;
    if (!looks) { try { await read(); } catch (error) { page.toast(["The library could not be read: " + error.message], true); return; } }
    if (!looks.editable) { page.toast([`This library is read only here: make a library of your own first, then make ${tabId()} in it.`], true); return; }
    const theme = which === "theme", base = looks.default_theme || "generic";
    const answer = await window.SlideCore.ask({ title: theme ? "New theme" : "New layout",
      text: theme ? `A theme of this library's own. It starts as a copy of ${labelOf(base)}, and opens in the editor to change its colours, fonts and the rest.`
        : "A layout of this library's own, with a heading and a body to begin with. It opens in the editor on a test slide, to split and size its areas.",
      fields: [{ name: "label", label: "Name", value: theme ? freeLabel("My theme") : "My layout", hint: theme ? "As the theme pickers will show it" : "As the Layout menu will show it" }],
      action: "Make it", check: (v) => (v.label ? "" : "Give it a name.") });
    if (!answer) return;
    const name = F.fileName(looks, answer.label, which);
    if (theme) made("/api/look/duplicate", { kind: "theme", name: base, to: name, label: answer.label });
    else made("/api/look/save", { kind: "layout", name, data: F.newLayoutData(name, answer.label) });
  }

  // A theme or layout changed elsewhere (the editor's modes, Claude in the chat): the gallery is read again.
  try {
    new BroadcastChannel("slide-deck-looks").onmessage = () => { if (host && !host.hidden) show(kind, host); };
  } catch (error) { /* no channel: the tab shows the change when it is opened again */ }

  window.SlideLooks = { show, filter, found, make, actions, forget: () => { looks = null; picked = null; } };
})();
