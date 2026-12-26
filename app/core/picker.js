// picker.js: the one way to choose a theme or a layout, shared by the editor's Themes and Layout panels
// (editor/panel.js, editor/layout-panel.js), the layout gallery under the row's Layout ▾ (editor/editor.js) and the library page's Themes and Layouts tabs (library/looks.js).
// Benjamin via RELAY, 2026-12-03 and 2026-12-04: learning one teaches the others, so they are one.
//
// The same parts in the same order: a search box (or the page's own, through filter()); the tiles in groups
// (this presentation's or this slide's first where there is one, then Built in, then Your library), each a small
// picture and its name; where it comes from and how many use it on hover; ✎ and a copy icon in a tile's corner on
// hover or keyboard focus (a built-in one has only the copy icon: it is copied to edit, never changed directly);
// the one in use (or selected) lit, or dashed and "…, changed" when this slide changed its copy (layouts), an orange
// dot when the library's is newer; pointing at a tile can show it for a look (preview), nothing saved, and leaving
// puts it back (a moment's pause, so a sweep across the tiles stays smooth); a click calls apply; a link to the
// library's page at the bottom where given.
// spec: { kind ("theme"|"layout"), noun ("themes"), current, changed, outdated, note (beside the current tile),
//   items: [{name, label, source, used, more, pic}], apply(name), open(name) (a double click), preview(name|null),
//   edit(name), copy(name), actions(name) (a tile's own commands, [{label, tip, run}], or null: under ⋯ in its corner
//   and on a right-click, drawn by menu(button, entries, at), `at` a right-click's {x, y}), library: [label, note, href], thisGroup (false: no "In this presentation" group),
//   searchBox (false: the page's own search calls picked.filter(text)), role ("radio" or "option"),
//   arrows (true: ← → by one tile, ↑ ↓ by a row, each looked at; the library page's tabs step with their own) }
(() => {
  const h = window.SlideCore.h;
  const COPY = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h9.5v9.5H7z"/><path d="M13 7V3.5H3.5V13H7"/></svg>';
  let owed = null; // the tile that is to have the focus again once its picker is drawn anew ({ kind, again })
  const queries = {}; // each picker's search, kept while it is drawn again
  const WHERE = { "built-in": "built in, comes with the tool", customised: "built in, changed in your library", library: "your library's own" };
  // (aimed: the tile the pointer is on; settled: the one just clicked, not looked at again until the pointer leaves it)
  let looking = null, lookTimer = 0, lookSpec = null, aimed = null, settled = null;
  function look(spec, name) {
    if (!spec.preview) return;
    if (name !== settled) settled = null; else if (name !== null) return;
    if (name === aimed && (lookTimer || looking === name)) return;
    aimed = name;
    clearTimeout(lookTimer);
    lookTimer = setTimeout(() => { lookTimer = 0; if (looking !== name) { looking = name; lookSpec = spec; spec.preview(name); } }, name === null ? 160 : 110);
  }
  // (a look still on show when the picker closes or changes: put back at once)
  function endLook() {
    clearTimeout(lookTimer);
    lookTimer = 0;
    aimed = null;
    settled = null;
    if (looking !== null && lookSpec) lookSpec.preview(null);
    looking = null;
  }
  // A layout's picture: its areas as plain boxes on a small slide (in a 1280 × 720 slide), and in a box what a new slide
  // has there, sketched: a bar for a heading, lines for text, a frame with a hill for a picture.
  function layoutPicture(look) {
    const pic = h("span", { className: "layout-pic" });
    pic.setAttribute("aria-hidden", "true");
    for (const b of (look && look.boxes) || []) {
      const box = h("i", { className: ["heading", "text", "picture"].includes(b.default) ? "lt-" + b.default : "" });
      Object.assign(box.style, { left: (b.x / 1280 * 100) + "%", top: (b.y / 720 * 100) + "%", width: (b.w / 1280 * 100) + "%", height: (b.h / 720 * 100) + "%" });
      pic.append(box);
    }
    return pic;
  }

  function picker(body, spec) {
    const role = spec.role || "radio";
    const tool = (className, label, glyph, run) => {
      const b = h("button", { type: "button", className, title: label });
      b.setAttribute("aria-label", label);
      if (glyph === "copy") b.insertAdjacentHTML("beforeend", COPY); else b.textContent = glyph;
      b.addEventListener("click", (event) => { event.stopPropagation(); run(); });
      b.addEventListener("dblclick", (event) => event.stopPropagation());
      return b;
    };
    const count = (n) => (spec.kind === "theme" ? `${n} presentation${n === 1 ? "" : "s"}` : `${n} slide${n === 1 ? "" : "s"}`);
    const tile = (t, first) => {
      const on = t.name === spec.current, changed = on && spec.changed;
      const b = h("button", { type: "button", className: "sp-card" + (on && !changed ? " on" : "") + (changed ? " changed" : "") + (first ? " sp-current" : ""),
        title: `${t.label}${changed ? ", changed on this slide" : ""}: ${WHERE[t.source] || WHERE["built-in"]}${t.more ? ", " + t.more : ""} · used by ${count(t.used || 0)}` });
      b.dataset[spec.kind] = t.name;
      b.dataset.item = spec.kind + "-" + t.name;
      b.setAttribute("role", role);
      b.setAttribute(role === "radio" ? "aria-checked" : "aria-selected", String(on));
      b.append(t.pic(), h("span", { className: "sp-card-name" }, t.label + (changed ? ", changed" : "")));
      if (on && spec.outdated) b.append(h("i", { className: "sp-card-dot", title: "Updated in the library since this slide took it" }));
      b.addEventListener("click", () => { clearTimeout(lookTimer); lookTimer = 0; looking = null; aimed = null; settled = t.name; spec.apply(t.name); });
      if (spec.open) b.addEventListener("dblclick", () => spec.open(t.name));
      // (pointermove, not pointerenter: a tile that slides under a resting pointer as the picker is drawn anew,
      // after a click, is not looked at)
      b.addEventListener("pointermove", () => look(spec, t.name));
      b.addEventListener("pointerleave", () => look(spec, null));
      b.addEventListener("focus", () => { if (b.matches(":focus-visible")) look(spec, t.name); });
      // (a tile taken away as the picker is drawn anew is not left: its new self has the focus again)
      b.addEventListener("blur", () => setTimeout(() => { if (b.isConnected) look(spec, null); }, 0));
      const wrap = h("div", { className: "sp-card-wrap" }, b);
      wrap.dataset.find = `${t.label} ${t.name}`.toLowerCase();
      const fixed = t.source === "built-in";
      const tools = h("span", { className: "sp-card-tools" },
        fixed || !spec.edit ? null : tool("sp-card-edit", `Edit ${t.label}`, "✎", () => spec.edit(t.name)),
        spec.copy ? tool("sp-card-copy", fixed ? `Make a copy of ${t.label} to edit (built-in ${spec.noun} are not changed directly)` : `Make a copy of ${t.label} and edit the copy`, "copy", () => spec.copy(t.name)) : null);
      const entries = spec.actions && spec.actions(t.name);
      if (entries && entries.length) {
        const dots = tool("sp-card-more", `More for ${t.label}`, "⋯", () => spec.menu(dots, spec.actions(t.name) || []));
        dots.setAttribute("aria-haspopup", "menu");
        tools.append(dots);
        wrap.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          event.stopPropagation();
          spec.menu(dots, spec.actions(t.name) || [], { x: event.clientX, y: event.clientY });
        });
      }
      tools.querySelectorAll("button").forEach((one) => { one.dataset.edit = t.name; });
      if (tools.childElementCount) wrap.append(tools);
      return wrap;
    };
    const mine = spec.items.find((t) => t.name === spec.current);
    const built = spec.items.filter((t) => t.source === "built-in"), own = spec.items.filter((t) => t.source !== "built-in");
    const said = (text) => h("p", { className: "sp-note" }, text);
    const group = (title, tiles, extra) => h("div", { className: "sp-group" }, h("h4", {}, title), h("div", { className: "sp-cards" }, ...tiles), extra || null);
    const groups = [...(spec.thisGroup === false ? [] : [group(spec.kind === "theme" ? "In this presentation" : "This slide", mine ? [tile(mine, true)] : [said(spec.kind === "theme" ? "The default theme." : "No layout.")], spec.note)]),
      group("Built in", built.map((t) => tile(t))), ...(own.length ? [group(spec.kind === "layout" ? "Yours" : "Your library", own.map((t) => tile(t)))] : [])];
    // (leaving the tiles altogether puts the look back)
    for (const g of groups) g.addEventListener("pointerleave", () => look(spec, null));
    // Search: the tiles whose name holds every word typed; a group with none folds away.
    const none = h("p", { className: "sp-note sp-search-none", hidden: true });
    const filter = (text) => {
      queries[spec.kind] = text;
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const g of groups) {
        let any = false;
        for (const w of g.querySelectorAll(".sp-card-wrap")) { const hit = words.every((word) => w.dataset.find.includes(word)); w.hidden = !hit; any = any || hit; if (hit && !w.querySelector(".sp-current")) shown += 1; }
        g.hidden = words.length > 0 && !any;
      }
      none.hidden = !words.length || shown > 0;
      none.textContent = `No ${spec.kind} is called “${text.trim()}”.`;
    };
    let search = null;
    if (spec.searchBox !== false) {
      search = h("input", { type: "search", className: "sp-search", placeholder: `Search ${spec.noun}`, value: queries[spec.kind] || "", spellcheck: false });
      search.setAttribute("aria-label", `Search ${spec.noun} by name`);
      search.addEventListener("input", () => filter(search.value));
      search.addEventListener("search", () => filter(search.value)); // (the browser's own Esc and ✕ in a search field)
      // (Esc empties the search first, then leaves it; the panel stays, as Esc's rule says.)
      search.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (search.value) { search.value = ""; filter(""); } else search.blur(); } });
    }
    let lib = null;
    if (spec.library) {
      const [text, note, href] = spec.library;
      lib = h("button", { type: "button", className: "sp-row sp-library" });
      lib.insertAdjacentHTML("beforeend", '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 4.5h13v11h-13zM3.5 8h13M9 8v7.5"/></svg>');
      lib.append(h("span", { className: "sp-row-text" }, h("b", {}, text), note ? h("small", {}, note) : null));
      lib.addEventListener("click", () => { location.href = href; });
    }
    const picked = h("div", { className: "sp-picker" }, search, none, ...groups, lib);
    picked.dataset.kind = spec.kind;
    picked.filter = (text) => filter(text || "");
    if (search) filter(search.value); // (without its box the host filters: another picker's search is not this one's)
    // The arrow keys: ← → one tile, ↑ ↓ a row of this group's grid, among the tiles shown, and on across the groups
    // (→ ↓ from a group's end into the next one shown, ↓ and ↑ keeping the column); the tile reached is looked at as a
    // pointed one is (after the old tile's blur has put its look back). Esc on a tile takes a look back first, the
    // panel and the focus kept: a layer of its own (the gallery's Esc, closing it, comes first: editor.js).
    if (spec.arrows) picked.addEventListener("keydown", (event) => {
      const card = event.target.closest(".sp-card"), move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }[event.key];
      if (!card || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === "Escape" && (looking !== null || (lookTimer && aimed !== null))) { event.preventDefault(); event.stopPropagation(); endLook(); settled = card.dataset[spec.kind]; return; } // (settled: not looked at again as the panel, drawn anew, focuses it)
      if (!move) return;
      event.preventDefault();
      event.stopPropagation();
      const lists = [...picked.querySelectorAll(".sp-group:not([hidden]) .sp-cards")].map((g) => [...g.querySelectorAll(".sp-card-wrap:not([hidden]) > .sp-card")]).filter((l) => l.length);
      const g = lists.findIndex((l) => l.includes(card)), list = lists[g], i = list.indexOf(card);
      const across = (l) => getComputedStyle(l[0].closest(".sp-cards")).gridTemplateColumns.split(" ").length;
      const n = across(list), before = lists[g - 1], after = lists[g + 1];
      let next = null;
      if (move === 1) next = list[i + 1] || (after && after[0]);
      else if (move === -1) next = list[i - 1] || (before && before[before.length - 1]);
      else if (move === 2) next = list[i + n] || (Math.floor(i / n) < Math.floor((list.length - 1) / n) ? list[list.length - 1] : after && after[Math.min(i % n, after.length - 1, across(after) - 1)]);
      else next = list[i - n] || (before && before[Math.min(Math.floor((before.length - 1) / across(before)) * across(before) + i % n, before.length - 1)]);
      if (next) { next.focus(); setTimeout(() => look(spec, next.dataset[spec.kind]), 0); }
    });
    // (drawn anew while the keyboard is on a tile, its search or a corner icon, as a look redraws it: the same one
    // has the focus again; not when that one is still there, in another picker: the gallery opened beside the panel)
    const was = document.activeElement, old = was && was.closest && was.closest(`.sp-picker[data-kind="${spec.kind}"]`);
    // (As soon as the caller has put the picker in the page, before any key can land on no tile: a moment later, an arrow
    // went to the slide. Drawn anew twice in one go, the focus is on no tile the second time: the first one is still owed.)
    const owes = owed && owed.kind === spec.kind && was === document.body ? owed : null;
    const again = !old ? owes && owes.again : was.matches(".sp-search") ? ".sp-search" : was.dataset.item ? `[data-item="${was.dataset.item}"]${was.matches(".sp-current") ? ".sp-current" : ":not(.sp-current)"}`
      : was.dataset.edit ? `.${was.classList[0]}[data-edit="${was.dataset.edit}"]` : null;
    body.append(picked);
    const debt = again ? (owed = { kind: spec.kind, again }) : null;
    if (again) queueMicrotask(() => { if (owed === debt) owed = null; const one = (owes || !was.isConnected) && picked.isConnected && picked.querySelector(again); if (one && document.activeElement !== one) one.focus({ preventScroll: true }); });
    return picked;
  }

  window.SlidePicker = { picker, endLook, looking: () => looking, layoutPicture };
})();
