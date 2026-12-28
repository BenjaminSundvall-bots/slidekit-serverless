// tab.js: the library page's one tab component (ROADMAP 0.3.8, Benjamin 2026-12-04). Presentations, Slides,
// Layouts and Themes are each one spec given to define(); this file owns what they share:
// - the top bar: the tab buttons, the one search box (its placeholder, / to reach it, Esc to empty it) and the
//   one New button, worded per tab;
// - the selection as in a file manager: a click selects, a second click (or a double click, or Enter) opens,
//   Shift a range, Ctrl (⌘) one more or less, Ctrl+A all listed, Esc none, the arrow keys move it (by a row in
//   a grid, found from where the items stand), Delete asks the tab; kept per tab while it is drawn again and
//   pruned to what is listed;
// - the bar at the bottom: how many are selected and the tab's actions on them;
// - Grid or List, for a tab that draws its things both ways: the one switch, the choice kept per tab (as()).
// A tab draws its grid or list itself (the Themes and Layouts tabs with core/picker.js's tiles) and marks each
// thing with item(); it says what is listed, in order, with listed(), then calls paint().
// spec: { id, title, hosts: [elements], view: [ids shown with this tab only: View menu entries, Import presentation…], search: [placeholder, label],
//   instant (search at each key, else after a pause), make: [word, hint, run], noun: [one, many],
//   show(), filter(text), actions(keys) -> [[label, hint, run, primary]] (run a list of {label, hint, run}: a menu), remove(keys),
//   views: { key (the preference it is kept as), fallback, label, grid: [label, hint], list: [label, hint] } }
(() => {
  const { h, button, local } = window.SlideCore;
  const keys = () => window.SlideCore.keys;
  const searchEl = document.getElementById("search"), newEl = document.getElementById("new");
  const tabs = new Map();
  let now = "", first = "", timer = 0;
  const coarse = window.matchMedia ? window.matchMedia("(any-pointer: coarse), (max-width: 700px)") : { matches: false };
  const bar = h("div", { id: "picked", className: "picked-bar", role: "toolbar", ariaLabel: "What is selected", hidden: true });
  document.body.append(bar);

  function define(spec) {
    tabs.set(spec.id, Object.assign(spec, { picked: new Set(), anchor: "", cursor: "", order: [], openers: new Map() }));
    first = first || spec.id;
    document.getElementById("tab-" + spec.id).addEventListener("click", () => show(spec.id));
  }
  const tab = () => tabs.get(now);

  function show(id) {
    now = id;
    const t = tab(), shown = new Set(t.hosts), views = new Set(t.view || []);
    for (const [name, each] of tabs) {
      document.getElementById("tab-" + name).classList.toggle("on", name === id);
      for (const el of each.hosts) el.hidden = !shown.has(el);
      for (const v of each.view || []) document.getElementById(v).hidden = !views.has(v);
    }
    address();
    document.title = t.title;
    searchEl.placeholder = t.search[0];
    searchEl.setAttribute("aria-label", t.search[1]);
    newEl.title = t.make[1];
    newEl.replaceChildren("New", h("span", { className: "wide" }, " " + t.make[0]), "…");
    document.getElementById("count").textContent = "";
    paint(); // (each tab keeps its own selection)
    t.show();
  }

  // The address says the tab, and what the tab adds of its own (spec.address(): the Slides tab's folder and filters,
  // "?folder=Diagrams&has=picture"), so a view is a link and a reload keeps it.
  function address() {
    const t = tab(), more = t && t.address ? t.address() : "";
    history.replaceState(null, "", now === first && !more ? location.pathname : "#" + now + (more ? "?" + more : ""));
  }

  // ---------------------------------------------------------------- selection
  const itemOf = (t, key) => t.hosts.map((el) => el.querySelector(`.pickable[data-key="${CSS.escape(key)}"]`)).find(Boolean);
  function pick(t, key, how = {}) {
    const set = t.picked, more = how.ctrlKey || how.metaKey;
    if (how.shiftKey && t.order.includes(t.anchor)) {
      const a = t.order.indexOf(t.anchor), b = t.order.indexOf(key);
      if (!more) set.clear();
      for (const k of t.order.slice(Math.min(a, b), Math.max(a, b) + 1)) set.add(k);
    } else {
      if (!more) set.clear();
      if (more && set.has(key)) set.delete(key); else set.add(key);
      t.anchor = key;
    }
    t.cursor = key;
    paint();
  }
  // ---------------------------------------------------------------- a thing's ⋯ menu
  // The one menu (core/menu.js) under a button (a thing's ⋯, an action of the bar at the bottom), ending at its right edge;
  // `at` (a right-click's {x, y}) puts it at the pointer instead, with no button pressed. entries: {label, hint, run} or "-".
  function menu(anchor, entries, at) {
    window.SlideMenu.open(at ? null : anchor, entries.map((e) => (e === "-" ? e : { label: e.label, tip: e.hint, run: () => e.run() })),
      { at, end: true, gap: 4, focus: true, label: "Menu", names: { menu: "row-menu", tool: false },
        closed: (how) => { if (how === "key" && at && anchor.isConnected) anchor.focus(); } });
  }
  // The View menu's keys (a small form of checkboxes, not a list of commands: core/menu.js is the rest's): ↑ ↓ through items()
  // and round; Esc closes it, the page under it not hearing that Esc.
  function menuKeys(box, items, close) {
    box.addEventListener("keydown", (event) => {
      const all = items(), k = all.indexOf(document.activeElement);
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); all[(k + (event.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus(); }
    });
  }
  // A thing's ⋯ button: a click opens its menu (entries() gives the entries when it opens).
  function more({ className = "row-more", title, label, entries }) {
    const b = h("button", { type: "button", className, title, ariaLabel: label }, "⋯");
    b.setAttribute("aria-haspopup", "menu");
    b.entries = entries;
    b.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); menu(b, entries()); });
    return b;
  }
  // A right-click on the thing opens the same menu at the pointer, as in PowerPoint's and Google Slides' file lists.
  function menuOn(element, button) {
    element.addEventListener("contextmenu", (event) => {
      if (event.target.closest("input, textarea")) return;
      event.preventDefault();
      menu(button, button.entries(), { x: event.clientX, y: event.clientY });
    });
    return element;
  }

  // A thing of the tab's list: the first click selects it, a second click opens it; `button`, its ⋯, also opens
  // on a right-click.
  function item(element, id, key, open, button) {
    const t = tabs.get(id);
    element.classList.add("pickable");
    element.dataset.key = key;
    element.tabIndex = -1;
    element.classList.toggle("selected", t.picked.has(key));
    element.setAttribute("aria-selected", String(t.picked.has(key)));
    t.openers.set(key, open);
    // (Shift+click would select the page's text from the last click; a range of items is meant.)
    element.addEventListener("mousedown", (event) => { if (event.shiftKey) event.preventDefault(); });
    element.addEventListener("click", (event) => {
      const inner = event.target.closest("button, select, input, label, .actions, .export-latest, .lib-uses a");
      if (inner && inner !== element && !(t.adding && inner.matches(".lib-uses a"))) return;  // (while Select more is on, a touch anywhere on the row selects)
      event.preventDefault(); // (the title and picture links: a middle click still opens them in a new tab)
      const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey;
      if (plain && getSelection().toString()) return;
      if (plain && !t.adding && t.picked.size === 1 && t.picked.has(key)) { open(); return; }
      // (Select more, the bar's switch where a finger has no Ctrl: each touch adds one or takes it away.)
      pick(t, key, plain && t.adding ? { ctrlKey: true } : event);
      element.focus({ preventScroll: true });
    });
    // A right-click on one that is not selected selects it alone before its menu opens, as file managers do.
    element.addEventListener("contextmenu", () => { if (!t.picked.has(key)) pick(t, key); });
    return button ? menuOn(element, button) : element;
  }
  // What is listed now, in the order shown; the selection pruned to it.
  function listed(id, order) {
    const t = tabs.get(id), there = new Set(order);
    t.order = order;
    for (const k of [...t.picked]) if (!there.has(k)) t.picked.delete(k);
  }
  // The tab's things marked as selected or not; Tab reaches the list at the one last moved to (or the first).
  function paint() {
    const t = tab();
    if (!t) return;
    const home = t.order.includes(t.cursor) ? t.cursor : [...t.picked][0] || t.order[0];
    for (const el of t.hosts.flatMap((host) => [...host.querySelectorAll(".pickable")])) {
      const on = t.picked.has(el.dataset.key);
      el.classList.toggle("selected", on);
      el.setAttribute("aria-selected", String(on));
      el.tabIndex = el.dataset.key === home ? 0 : -1;
    }
    drawBar(t);
  }
  const clear = (id) => { tabs.get(id).picked.clear(); paint(); };
  const open = (t) => { const fn = t.openers.get([...t.picked][0]); if (fn) fn(); };
  // One step with the arrow keys: by one in a list, by one sideways and a row up and down in a grid (as many to a
  // row as stand level with the first).
  function step(t, event) {
    const order = t.order;
    if (!order.length) return;
    const tops = order.slice(0, 40).map((k) => Math.round((itemOf(t, k) || { getBoundingClientRect: () => ({ top: NaN }) }).getBoundingClientRect().top));
    const across = Math.max(1, tops.filter((y) => y === tops[0]).length);
    let delta = { ArrowUp: -across, ArrowDown: across, ArrowLeft: across > 1 ? -1 : 0, ArrowRight: across > 1 ? 1 : 0 }[event.key] || 0;
    if (event.key === "Home" || event.key === "End") delta = event.key === "Home" ? -order.length : order.length;
    if (!delta) return;
    event.preventDefault();
    const from = order.indexOf(t.cursor);
    const to = order[from < 0 ? 0 : Math.max(0, Math.min(order.length - 1, from + delta))];
    pick(t, to, { shiftKey: event.shiftKey });
    const el = itemOf(t, to);
    if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: "nearest" }); }
  }

  // The bar at the bottom: how many are selected, and what the tab can do to them.
  function drawBar(t) {
    const n = t.picked.size;
    document.body.classList.toggle("picking", n > 0);
    bar.hidden = !n;
    if (!n) { t.adding = false; return; }
    const none = button("✕", "Select none (Esc)", () => clear(t.id), "button picked-clear");
    none.setAttribute("aria-label", "Select none");
    // An action whose `run` is a list of entries is a button with a small menu (as a thing's ⋯ has), so kindred actions share one place.
    const one = ([label, hint, run, primary]) => {
      if (!Array.isArray(run)) return button(label, hint, run, primary ? "button primary" : "button");
      const b = button(label, hint, () => menu(b, run), "button");
      b.setAttribute("aria-haspopup", "menu");
      return b;
    };
    // Where the pointer is a finger there is no Ctrl or Shift: "Select more" makes each touch add to the selection.
    const adding = coarse.matches || t.adding ? h("button", { type: "button", className: "button picked-more", ariaPressed: String(!!t.adding),
      title: "Each slide you touch is added to the selection, or taken out of it" }, "Select more") : null;
    if (adding) adding.addEventListener("click", () => { t.adding = !t.adding; drawBar(t); });
    bar.replaceChildren(h("span", { className: "picked-count" }, `${n} ${t.noun[n === 1 ? 0 : 1]} selected`), ...(adding ? [adding] : []),
      ...t.actions([...t.picked]).map(one), none);
  }

  // ---------------------------------------------------------------- grid or list
  // As Google Slides' recent files: Grid a card with a picture for each thing, List a line for each.
  const ICONS = {
    grid: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1zM9 9h6v6H9z"/></svg>',
    list: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M1 2h14v2.5H1zM1 6.75h14v2.5H1zM1 11.5h14V14H1z"/></svg>',
  };
  const as = (id) => { const v = tabs.get(id).views; return v && window.SlideCore.pref(v.key, v.fallback) === "list" ? "list" : "grid"; };
  // The switch, for the tab to put where it lists; a click keeps the choice, draws the tab again and keeps the focus on it.
  function switcher(id) {
    const t = tabs.get(id), v = t.views;
    return h("span", { className: "view-switch", role: "group", ariaLabel: v.label }, ...["grid", "list"].map((way) => {
      const b = h("button", { type: "button", title: v[way][1], ariaPressed: String(as(id) === way) });
      b.dataset.view = way;
      b.innerHTML = ICONS[way];
      b.append(h("span", {}, v[way][0]));
      b.addEventListener("click", () => {
        window.SlideCore.choose(v.key, way);
        t.show();
        t.hosts.map((el) => el.querySelector(`.view-switch [data-view="${way}"]`)).find(Boolean)?.focus();
      });
      return b;
    }));
  }

  // ---------------------------------------------------------------- keys
  // The selection's keys: not while typing, in a dialog, a menu or another panel.
  document.addEventListener("keydown", (event) => {
    const t = tab(), k = keys();
    if (!t || event.defaultPrevented || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) || event.target.isContentEditable
      || event.target.closest("dialog, .row-menu, .view-menu, .prefs-pop, #other, .coach, .hp")) return;
    if (k.is(event, "library.select-all")) {
      event.preventDefault();
      for (const key of t.order) t.picked.add(key);
      paint();
    } else if (event.key === "Escape" && t.picked.size && !document.querySelector("dialog[open], .row-menu, .coach")) {
      event.preventDefault();
      clear(t.id);
    } else if (k.is(event, "library.open") && t.picked.size === 1 && !event.target.closest("a, button")) {
      event.preventDefault();
      open(t);
    } else if (k.is(event, "library.delete") && t.picked.size && t.remove && !event.target.closest("button")) {
      event.preventDefault();
      t.remove([...t.picked]);
    } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) && !event.altKey && !event.ctrlKey && !event.metaKey
      && (event.target === document.body || event.target.classList.contains("pickable"))) {
      step(t, event);
    }
  });

  // ---------------------------------------------------------------- the search box and New
  const search = () => { clearTimeout(timer); const t = tab(); if (t.instant) t.filter(searchEl.value); else timer = setTimeout(() => t.filter(searchEl.value), 90); };
  searchEl.addEventListener("input", search);
  document.addEventListener("keydown", (event) => {
    if (keys().is(event, "library.search") && !/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) && !event.target.closest(".prefs-pop")) { event.preventDefault(); searchEl.focus(); searchEl.select(); }
    else if (event.key === "Escape" && event.target === searchEl) { searchEl.value = ""; tab().filter(""); searchEl.blur(); }
  });
  newEl.addEventListener("click", () => tab().make[2]());

  window.SlideTab = { define, show, address, item, listed, paint, menu, more, menuOn, menuKeys, as, switcher, now: () => now, picked: (id) => tabs.get(id).picked, open: (id) => open(tabs.get(id)) };
})();
