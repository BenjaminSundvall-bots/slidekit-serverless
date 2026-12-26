// panel.js: the side panel at the right of the editor and its rail of icons,
// as Google Slides' Themes and Format options panels and PowerPoint's Design pane.
//
// The rail, down the right edge, opens a panel each: Themes, Layout, Background, Transition and
// Format options first (what PowerPoint and Google Slides have), then ours below a rule: Lecture
// notes, Chat and Comments, each said where it differs from PowerPoint (DESIGN.md principle 8).
// Slide notes, Chat and Comments keep their own places (the Slide notes view, the chat
// panel, the Comments panel); the rail is their way in. History is a panel on the rail, its only
// button (Benjamin, 2026-12-03: first the top bar's clock alone, then moved here as a panel). Code is
// on the rail too (Benjamin, 2026-12-03: beside the slide, not under it): the slide's HTML in a panel
// of its own width (code.js, laid out by workspace.js), also View → Code, View → Layout view and
// right-click → Show code. Items still to come stand on the rail too, stamped SOON (menubar.js says why).
//
// One thing beside the slide at a time (THINGS below): a panel (300 px, html.paneling), the Lecture
// notes view, the chat, the Comments panel or History; whatever opens last, from the rail, a menu or
// a key, closes the others, and the rail lights the open one. Each rail button is a toggle: pressed
// again it closes what it opened. The panel opens by itself on Themes when a presentation is new
// (?themes in the address); × closes it; Esc leaves it open (a side mode, CLAUDE.md's Esc rule).
(() => {
  const core = window.SlideCore;
  let ctx = null, rail = null, panel = null, now = null;
  const host = () => window.SlideEditor.host;
  const svg = (name) => window.SlideToolbar.svg(name);
  const h = core.h;
  const root = document.documentElement;
  const soonShown = () => core.pref("editor.soon", true) !== false;

  const PANELS = {
    themes: { label: "Themes", icon: "theme", tip: "Themes: how the whole presentation looks (as PowerPoint's Design)" },
    layout: { label: "Layout", icon: "layout", tip: "Layout: where this slide's things go", file: "layout-panel" },
    background: { label: "Background", short: "Back\u00ADground", icon: "background", tip: "Background: this slide's", file: "background" },
    transition: { label: "Transition", icon: "transition", tip: "Transition: how this slide comes in when presenting" },
    format: { label: "Format", icon: "fit", tip: "Format options: everything for what is selected" },
  };

  // ---------------------------------------------------------------- the panels
  // A row of a panel: an icon, its words and a note under them (builds.js's too).
  function row(label, note, on, run, icon) {
    const b = h("button", { type: "button", className: "sp-row" + (on ? " on" : "") });
    if (icon) b.insertAdjacentHTML("beforeend", svg(icon));
    b.append(h("span", { className: "sp-row-text" }, h("b", {}, label), note ? h("small", {}, note) : null));
    b.addEventListener("click", (event) => run(b, event));
    return b;
  }
  const said = (text) => h("p", { className: "sp-note" }, text);
  // A part of the editor loaded when first used, as core/prefs.js is (main.js leaves it out): editor/<file>.js,
  // asked for once; resolves to the window's `global`. A panel in such a file has `file` in its spec here until
  // its file adds it (add() below): the rail and the menus have it from the start, its first open waits for it.
  // A file that does not come (the server stopped, the page on its way out) is said once and its callers left
  // waiting: nothing of it runs, and no error is thrown where nobody catches it.
  // (The Layout panel is two files: its second view, the layout editor, first.)
  const fetched = (file) => (file === "layout-panel" ? core.load("/editor/layout-edit.js") : Promise.resolve()).then(() => core.load(`/editor/${file}.js`));
  const later = (file, global) => fetched(file).then(() => window[global], () => {
    window.SlideEditor.internal.toast("A part of the editor did not load. Reload the page to try again.", true);
    return new Promise(() => {});
  });

  // ---------------------------------------------------------------- the picker: Themes and Layout alike
  // One way to choose a look, shared with the library page's Themes and Layouts tabs: core/picker.js (its spec there);
  // here the arrow keys go from tile to tile (the library page's tabs step with their own).
  const picker = (body, spec) => window.SlidePicker.picker(body, { arrows: true, menu: tileMenu, ...spec });
  // A tile's own commands: under its ⋯, or at the pointer on a right-click.
  const tileMenu = (button, entries, at) => (at ? window.SlideMenubar.context(entries, at.x, at.y) : window.SlideToolbar.openMenu(button, entries));
  const endLook = () => window.SlidePicker.endLook();
  function themes(body) {
    // A theme being edited (theme-panel.js, the one theme editor): its settings in place of the tiles.
    if (window.SlideThemePanel && window.SlideThemePanel.editing()) { window.SlideThemePanel.draw(body); return; }
    const looks = window.SLIDE_LOOKS || {}, list = looks.themes || [];
    const tp = (fn) => (name) => later("theme-panel", "SlideThemePanel").then((m) => m[fn](name));
    // Pointing at a tile draws the presentation in that theme for a look (theme/deck.js retheme, nothing saved).
    let chain = Promise.resolve();
    const preview = (name) => {
      chain = chain.then(() => (window.SlideDeck && window.SlideDeck.retheme ? window.SlideDeck.retheme(name ? { ...(window.SlideDeck.deck.theme || {}), name, colour: undefined } : window.SlideDeck.deck.theme || {}, { look: true }) : null)).catch(() => {});
      root.classList.toggle("sp-looking", !!name);
    };
    picker(body, {
      kind: "theme", noun: "themes", current: ctx.ws.themeNow(),
      items: list.map((t) => ({ ...t, used: (t.used || []).length, more: [t.scheme === "dark" ? "dark" : "", t.extends ? `extends ${t.extends}` : ""].filter(Boolean).join(", "), pic: () => core.themeSwatch(t) })),
      // (after any look on its way, so the one chosen is the one left drawn)
      apply: (name) => { root.classList.remove("sp-looking"); chain = chain.then(() => (name !== ctx.ws.themeNow() ? ctx.ws.setTheme({ name }) : window.SlideDeck.retheme(window.SlideDeck.deck.theme || {}, { look: true }))).catch(() => {}); },
      preview,
      edit: tp("edit"),
      copy: tp("copy"),
      library: ["Open themes library", "Every theme on the library page", core.urls.library("themes")],
    });
    // (Under the tiles: slides that set their own look, an import's, made to take the theme chosen; menubar.js's tool.)
    const all = window.SlideTools.get("use-theme-all");
    if (all) {
      const b = row(all.name + "…", "Takes each slide's own colours, text sizes and backgrounds away", false, () => all.run(window.SlideTools.ctx()), "theme");
      b.dataset.tool = all.id;
      body.append(b);
    }
  }
  // (The Layout panel, editor/layout-panel.js with the layout editor in layout-edit.js, adds itself here when first opened; background.js too.)
  const missing = (body) => body.append(said(`The ${PANELS[now].label} panel did not load.`));
  function transition(body) {
    const h0 = host(), at = h0.occurrence();
    if (!at) { body.append(said("A slide opened by itself has no transition: it belongs to its place in a presentation.")); return; }
    body.append(said("How this slide comes in, at this place in the presentation."),
      ...window.SlideSlideTools.TRANSITIONS.map((name) => {
        // (Plain names, a word on each and an icon of its own: cohesion audit item 14; the file keeps reveal.js's names.)
        const [label, note, icon] = window.SlideSlideTools.transitionSaid(name);
        const b = row(label, note, (at.transition || "") === name, () => h0.setTransition(name), icon);
        b.dataset.transition = name || "default";
        return b;
      }));
  }
  function format(body) {
    if (!host().selected) { body.append(said("Select something on the slide: its options show here.")); return; }
    // (What is selected now: its type's tools and its parents', as the row has them: tools.js, the one tools rule.)
    const tools = (window.SlideToolbar.toolsFor() || []).filter((t) => t.id !== "format-options" && (!t.soon || soonShown()));
    body.append(...tools.map((t) => {
      const b = row(t.label || t.name, (t.value !== undefined && t.value !== "" ? String(t.value) : "") || t.keys || "", t.on, (button) => t.run(button), t.icon);
      b.dataset.tool = t.id;
      if (t.enabled === false) b.disabled = true;
      if (t.soon) { b.classList.add("soon"); b.append(h("span", { className: "soon-tag" }, "Soon")); b.title = "Coming soon: " + t.soon; }
      return b;
    }));
  }
  // History (Benjamin, 2026-12-03: on the rail as a panel, no longer the clock in the top bar): the
  // clock's list (core/history.js, embed()): this slide's versions, each shown in the slide's place with
  // Restore, the presentation's with Restore…, Show all versions…. Closing the panel puts the current slide back.
  const HISTORY = { label: "Version history", short: "History", icon: "history", tip: "Version history: this slide's and this presentation's recent versions, to look at and restore; Show all versions for the library's, with syncing" };
  function versions(body) {
    core.historyModule().then((m) => { if (body.isConnected) m.embed(body, () => open(null)); });
  }
  const DRAW = { themes, transition, format, history: versions };
  // A panel kept in a file of its own (builds.js): {label, short, icon, tip, draw(body)}; on the rail
  // after these, before start().
  function add(id, spec) { PANELS[id] = spec; DRAW[id] = spec.draw; }

  function draw() {
    if (!panel || !now) return;
    const body = h("div", { className: "sp-body" });
    (DRAW[now] || missing)(body);
    const shut = h("button", { type: "button", className: "sp-close", title: "Close the panel", "aria-label": "Close the panel" }, "×");
    shut.addEventListener("click", () => open(null));
    const title = now === "themes" && window.SlideThemePanel && window.SlideThemePanel.editing() ? "Edit theme" : PANELS[now].label === "Format" ? "Format options" : PANELS[now].label;
    // (A panel in a view of its own has its own head: the layout editor's back arrow, name and Done.)
    panel.replaceChildren((PANELS[now].head && PANELS[now].head()) || h("div", { className: "sp-head" }, h("h3", {}, title), shut), body);
    panel.dataset.panel = now;
  }
  function open(name) {
    if (name && !PANELS[name]) return;
    const spec = name && PANELS[name];
    if (spec && spec.file) { fetched(spec.file).catch(() => {}).then(() => { delete spec.file; open(name); }); return; }
    const was = now;
    if (was !== name) endLook();
    now = name || null;
    if (was === "history" && now !== "history" && window.SlideHistory) window.SlideHistory.unembed();
    if (was === "themes" && now !== "themes" && window.SlideThemePanel) window.SlideThemePanel.closed();
    // One thing beside the slide at a time: the chat, or the code, give way to the panel.
    if (now) {
      if (window.SlideChat && window.SlideChat.open && window.SlideChat.open()) window.SlideChat.toggle(false);
      if (host().coding) host().toggleCode();
      if (host().focus() === "handout") host().setFocus("slide");
    }
    panel.hidden = !now;
    root.classList.toggle("paneling", !!now);
    // (Opened from a menu too: History, the Comments panel or the Slide notes view give way.)
    if (now) closeAll(now);
    sync();
    draw();
    window.dispatchEvent(new Event("resize"));
  }

  // ---------------------------------------------------------------- one thing beside the slide at a time
  // Each: whether it is open, and how it opens and closes. The panels, the Slide notes view, the chat,
  // the Comments panel, and the rest of History (the whole History panel behind Show all versions, or
  // this slide's versions and recent steps) take turns; the rail's History button lights for those too.
  const THINGS = {
    lecture: { on: () => root.classList.contains("handout-focus"), open: () => host().setFocus("handout"), close: () => host().setFocus("slide") },
    chat: { on: () => !!(window.SlideChat && window.SlideChat.open()), open: () => window.SlideChat.toggle(true), close: () => window.SlideChat.toggle(false) },
    code: { on: () => !!host().coding, open: () => { if (!host().coding) host().toggleCode(); }, close: () => { if (host().coding) host().toggleCode(); } },
    comments: { on: () => root.classList.contains("commenting"), open: () => window.SlideComments.toggle(true), close: () => window.SlideComments.toggle(false) },
    allhistory: {
      on: () => !!document.querySelector("aside.hp") || !!(host().ui.history && !host().ui.history.hidden),
      open: () => {},
      close: () => { if (window.SlideHistory) window.SlideHistory.close(); if (host().ui.history && !host().ui.history.hidden) host().toggleHistory(); },
    },
  };
  const thing = (id) => THINGS[id] || (PANELS[id] ? { on: () => now === id, open: () => open(id), close: () => open(null) } : null);
  const ids = () => [...Object.keys(PANELS), ...Object.keys(THINGS)];
  function closeAll(except) {
    for (const id of ids()) {
      if (id === except || (PANELS[id] && PANELS[except])) continue; // (a panel replaces a panel by itself)
      const one = thing(id);
      try { if (one.on()) { closing.add(id); one.close(); } } catch (error) { /* not on this page */ }
    }
  }
  // (`closing`: asked to close and maybe not closed yet, the Slide notes view saving first: never taken for just opened.)
  let wasOn = new Set();
  const closing = new Set();
  function sync() {
    if (!rail) return;
    const isOn = ids().filter((id) => { try { return thing(id).on(); } catch (error) { return false; } });
    for (const id of [...closing]) if (!isOn.includes(id)) closing.delete(id);
    // Two open at once: the one that has just opened stays.
    const fresh = isOn.filter((id) => !wasOn.has(id) && !closing.has(id));
    if (isOn.length > 1 && fresh.length) { closeAll(fresh[fresh.length - 1]); wasOn = new Set([fresh[fresh.length - 1]]); }
    else wasOn = new Set(isOn.filter((id) => !closing.has(id)));
    layoutDot();
    for (const b of rail.querySelectorAll(".sp-rail-b:not(.soon)")) {
      const id = b.dataset.panel || b.dataset.rail;
      if (!id) continue;
      const lit = wasOn.has(id) || (id === "history" && wasOn.has("allhistory"));
      b.classList.toggle("on", lit);
      b.setAttribute("aria-pressed", String(lit));
    }
  }

  // ---------------------------------------------------------------- a slide's layout, and the Layout button's dot
  // A slide's text as the Layout panel (layout-panel.js read()) and the dot read it: its <section>, its layout's name
  // (`name` given: the draft's in the layout editor) and the library's layout; a slide without areas in its file yet (a library not
  // migrated to areas) read as written with its layout's areas (editor.js relaid), `virtual`. `outdated`: the layout
  // changed in the library since the slide took it (its data-layout's version is not the layout's).
  const sectionOf = (tree) => (tree && tree.children.length === 1 && tree.firstElementChild.localName === "section" ? tree.firstElementChild : null);
  function layoutOf(text, name) {
    const it = window.SlideEditor.internal, hasAreas = (s) => [...s.children].some((c) => c.hasAttribute("data-area"));
    let tree = it.parse(text), sec = sectionOf(tree), virtual = false;
    if (!sec) return null;
    const test = !!name;
    name = name || (host().layouts() || []).find((n) => n !== "plain" && sec.classList.contains(n)) || "plain";
    const look = ((window.SLIDE_LOOKS || {}).layouts || []).find((l) => l.name === name) || null;
    if (!test && !hasAreas(sec) && look && (look.slots || []).length && it.areasText) {
      const made = it.areasText(name), t2 = made && it.parse(made), s2 = sectionOf(t2);
      if (s2 && hasAreas(s2)) { tree = t2; sec = s2; virtual = true; }
    }
    const [taken, version] = (sec.getAttribute("data-layout") || "").split(/\s+/);
    return { tree, sec, name, look, virtual, outdated: !!(look && taken === name && version && look.version && version !== look.version) };
  }
  // The dot on the rail's Layout button, for the slide on show; on every change of
  // the slide, the page's classes and the layout editor's own drawing (layout-edit.js paint()).
  let dotFrame = 0;
  const layoutDot = () => { if (!dotFrame) dotFrame = requestAnimationFrame(markLayout); };
  function markLayout() {
    dotFrame = 0;
    const b = rail && rail.querySelector('[data-panel="layout"]');
    if (!b) return;
    let old = false;
    try { old = root.classList.contains("editing") && layoutOf(window.SlideEditor.internal.text(), "").outdated; } catch (error) { old = false; }
    b.classList.toggle("lp-updated", old);
    b.title = old ? "Layout: this slide's layout was updated in the library since it took it (a dot)" : PANELS.layout.tip;
  }

  // ---------------------------------------------------------------- the rail
  // The rail stays narrow, as Google Slides': one short word under the icon, the full name on hover
  // and for screen readers.
  function railButton(id, label, icon, tip, run, short) {
    const b = h("button", { type: "button", className: "sp-rail-b", title: tip, "aria-label": label, ...(id ? { "data-panel": id } : {}) });
    b.insertAdjacentHTML("beforeend", svg(icon));
    b.append(h("span", {}, short || label));
    b.addEventListener("mousedown", (event) => event.preventDefault());
    b.addEventListener("click", run);
    return b;
  }
  // `ours`: the editor's own buttons for Slide notes and this slide's versions (toolbar.js), moved here.
  function start(given) {
    ctx = given;
    panel = h("aside", { className: "edit-ui sp-panel", hidden: true, "aria-label": "Side panel" });
    rail = h("nav", { className: "edit-ui sp-rail", "aria-label": "Panels" });
    const lone = ctx.lone;
    // The Layers panel (layers.js, loaded when first opened) after the Build order (builds.js), where it added itself.
    PANELS.layers = PANELS.layers || { file: "layers", label: "Layers", short: "Layers", icon: "layers", tip: "Layers (as PowerPoint's Selection pane): the slide's things front to back; select, rename, hide, lock and reorder them" };
    for (const [id, p] of Object.entries(PANELS)) {
      if (lone && (id === "themes" || id === "transition")) continue;
      rail.append(railButton(id, p.label, p.icon, p.tip, () => open(now === id ? null : id), p.short));
    }
    rail.append(h("hr"));
    const label = (b, text, tip, full) => {
      if (!b) return null;
      const said = b.querySelector(":scope > span:not(.cm-count)");
      if (said) said.textContent = text; else b.append(h("span", {}, text));
      b.classList.add("sp-rail-b"); b.title = tip; b.setAttribute("aria-label", full || text);
      return b;
    };
    const ours = ctx.ours;
    // History: one way in, here (the top bar has no clock in the editor since 2026-12-03). Pressed while
    // the whole History panel or this slide's versions are open (lit for them too), it closes them.
    PANELS.history = HISTORY;
    const historyB = railButton("history", HISTORY.label, HISTORY.icon, HISTORY.tip + " (" + core.keys.label("editor.history") + ": this slide's versions)", () => {
      if (THINGS.allhistory.on()) { THINGS.allhistory.close(); sync(); return; }
      open(now === "history" ? null : "history");
    }, HISTORY.short);
    rail.append(historyB);
    const lecture = label(ours.handout, "Slide notes", "Slide notes (not in PowerPoint): the text readers get with each slide, in Read and the handout, written as one document; the speaker notes under the slide are only for you (" + core.keys.label("editor.focus") + ")", "Slide notes");
    if (lecture) lecture.dataset.rail = "lecture";
    const chat = !lone && window.SlideChat ? railButton("", "Chat", "chat", "Chat (not in PowerPoint): ask Claude Code to make or change slides in this presentation", () => {}) : null;
    if (chat) chat.dataset.rail = "chat";
    const code = railButton("", "Code", "code", "Code (not in PowerPoint): this slide's HTML beside it, both edited at once; what is selected is lit up in the code (" + core.keys.label("editor.code") + ")", () => {});
    code.dataset.rail = "code";
    rail.append(...[lecture, code, chat].filter(Boolean));
    // Comments (comments.js, started after this) puts its button in the bar: the rail takes it in, with its count.
    const comments = () => {
      const b = document.querySelector('.edit-bar [data-tool="comments"]');
      if (!b) return false;
      label(b, "Comments", "Comments (as PowerPoint's): notes on a slide's elements, for yourself or for the chat to carry out; never presented or exported (" + core.keys.label("editor.comment") + ")");
      b.dataset.rail = "comments";
      rail.append(b);
      arrangeRail();
      sync();
      return true;
    };
    if (!comments()) { const watch = new MutationObserver(() => { if (comments()) watch.disconnect(); }); watch.observe(document.body, { subtree: true, childList: true }); }
    document.body.append(panel, rail);
    arrangeRail();
    // Every rail button is a toggle of one thing beside the slide, and one is open at a time: a click
    // on the open one closes it, a click on another closes the open one first (also the whole History
    // panel's). The rail answers the click before the button's own handler (capture), so each
    // button does just that, whichever file made it.
    rail.addEventListener("click", (event) => {
      const b = event.target.closest(".sp-rail-b");
      if (!b || b.classList.contains("soon")) return;
      const id = b.dataset.panel || b.dataset.rail;
      const one = id && THINGS[id];
      if (!one) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (one.on()) one.close();
      else { closeAll(id); one.open(); }
      sync();
    }, true);
    // What the panel shows follows the slide and the selection.
    if (window.SlideEditor.internal.onRefresh) window.SlideEditor.internal.onRefresh(() => { layoutDot(); if (now && now !== "themes" && now !== "history") draw(); });
    window.Reveal.on("slidechanged", () => setTimeout(() => { layoutDot(); if (now) draw(); }, 0));
    // Whatever opened last wins, however it was opened (a menu, a key, the rail): the others close,
    // and the rail lights the one that is open.
    new MutationObserver(() => sync()).observe(root, { attributes: true, attributeFilter: ["class"] });
    // The whole History panel (core/history.js) and the slide's own versions are one of them too.
    new MutationObserver(() => sync()).observe(document.body, { childList: true });
    if (host().ui && host().ui.history) new MutationObserver(() => sync()).observe(host().ui.history, { attributes: true, attributeFilter: ["hidden"] });
    sync();
    // A new presentation: its themes first, as Google Slides opens its Themes panel.
    const params = new URLSearchParams(location.search);
    if (params.has("themes") && !lone) {
      params.delete("themes");
      history.replaceState(null, "", location.pathname + (params.toString() ? "?" + params : "") + location.hash);
      open("themes");
    }
  }

  // The Chat panel (chat.js), loaded when first opened (main.js loads it with the rest when it was left open): until
  // then whether it is open and the ways in, the start's `given` kept for its own start.
  let chatGiven = null, chatStarted = null;
  const chat = () => chatStarted || (chatStarted = later("chat", "SlideChat").then((c) => { c.start(chatGiven); return c; }));
  if (!window.SlideChat) window.SlideChat = { start: (given) => { chatGiven = given; }, open: () => root.classList.contains("chatting"),
    toggle: (on) => (on === false ? Promise.resolve() : chat().then((c) => c.toggle(on))), prefill: (text) => chat().then((c) => c.prefill(text)) };

  // ---------------------------------------------------------------- one's own rail
  // The rail's order, and which of its buttons it shows, are one's own (Customize toolbars…, customize.js): "bars.rail"
  // (core/bar.js SlideArrange) over the rail as built, the panels first and then the rest, each button by its panel's or
  // its own name (data-panel, data-rail). A button taken off is hidden; its panel still opens from the menus and keys.
  const railKey = (b) => b.dataset.panel || b.dataset.rail;
  const RAIL_REST = ["history", "lecture", "code", "chat", "comments"];
  const railDefaults = () => [Object.keys(PANELS).filter((id) => !RAIL_REST.includes(id)), RAIL_REST];
  function arrangeRail() {
    if (!rail || !window.SlideArrange || (!window.SlideArrange.mine("rail") && !rail.dataset.arranged)) return; // (as built until one's own)
    rail.dataset.arranged = "1";
    const buttons = new Map([...rail.querySelectorAll(":scope > .sp-rail-b")].filter(railKey).map((b) => [railKey(b), b]));
    const sections = window.SlideArrange.apply("rail", railDefaults()).map((s) => s.filter((k) => buttons.has(k))).filter((s) => s.length);
    const shown = new Set(sections.flat());
    rail.querySelectorAll(":scope > hr").forEach((hr) => hr.remove());
    sections.forEach((s, n) => { if (n) rail.append(h("hr")); s.forEach((k) => rail.append(buttons.get(k))); });
    for (const [k, b] of buttons) { b.classList.toggle("sp-rail-off", !shown.has(k)); if (!shown.has(k)) rail.append(b); }
  }
  core.onPrefs(() => arrangeRail());
  const railContainer = () => ({ name: "rail", label: "The side panel's rail", into: "the rail", menu: true, fixed: true, defaults: railDefaults(),
    said: (k) => { const b = rail && [...rail.querySelectorAll(".sp-rail-b")].find((x) => railKey(x) === k); return (b && b.getAttribute("aria-label")) || (PANELS[k] || {}).label || k; },
    iconOf: (k) => { const b = rail && [...rail.querySelectorAll(".sp-rail-b")].find((x) => railKey(x) === k), s = b && b.querySelector("svg"); return s ? s.outerHTML : ""; } });

  window.SlidePanel = { start, open, add, draw, row, picker, tileMenu, later, layoutOf, sectionOf, markLayout, close: () => open(null), now: () => now, shown: () => !!now, ws: () => (ctx ? ctx.ws : null), railContainer };
})();
