// shell.js: what Study mode (study.js) and the cockpit (present.js) share, so that the two look
// and work as one viewer: the bar along the top (the talk's name, where one is, the Study/Present
// switch in the middle, the mode's own tools at the right, the keys and the cog), the contents
// (chapters and slides, the one shown lit, those seen and those with a note of one's own marked),
// small menus and a list of keys. The tool and an exported file run it alike (it is inlined there).
// Colours are the pages' (--ui-*), as in the editor and on the library page; styles in shell.css.
window.SlideShell = (() => {
  const core = window.SlideCore;
  const h = core.h;
  // Icons are lines on a 20 by 20 grid, drawn in the button's colour, as in the cockpit's bar.
  const ICONS = {
    contents: '<path d="M3.5 4.5h13v11h-13z"/><path d="M8 4.5v11M5 7.5h1.5M5 10h1.5M5 12.5h1.5"/>',
    back: '<path d="M11.5 4.5 6 10l5.5 5.5"/>',
    search: '<circle cx="8.6" cy="8.6" r="4.6"/><path d="m12.1 12.1 4.4 4.4"/>',
    overview: '<path d="M3.5 3.5h13v13h-13zM3.5 7.8h13M3.5 12.2h13M7.8 3.5v13M12.2 3.5v13"/>',
    reading: '<path d="M10 5.5c-1.6-1.2-3.9-1.6-6.5-1.3v11c2.6-.3 4.9.1 6.5 1.3 1.6-1.2 3.9-1.6 6.5-1.3v-11c-2.6-.3-4.9.1-6.5 1.3zM10 5.5v11"/>',
    notes: '<path d="M4.5 3.5h8l3 3v10h-11z"/><path d="M7 9h6M7 11.5h6M7 14h3.5"/>',
    print: '<path d="M6 7.5v-4h8v4M6 13.5H4a.5.5 0 0 1-.5-.5V8a.5.5 0 0 1 .5-.5h12a.5.5 0 0 1 .5.5v5a.5.5 0 0 1-.5.5h-2"/><path d="M6 11h8v5.5H6z"/>',
    link: '<path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1"/>',
    more: '<circle cx="5" cy="10" r=".9"/><circle cx="10" cy="10" r=".9"/><circle cx="15" cy="10" r=".9"/>',
    help: '<path d="M7.2 7.4a2.9 2.9 0 1 1 4.6 2.4c-1 .7-1.7 1.2-1.7 2.5"/><path d="M10.1 15.6v.2"/>',
    close: '<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>',
    note: '<path d="M11.8 4.2l4 4-7.6 7.6H4.2v-4z"/>',
    follow: '<circle cx="10" cy="10" r="1.6"/><path d="M6.6 6.6a4.8 4.8 0 0 0 0 6.8M13.4 6.6a4.8 4.8 0 0 1 0 6.8M4.2 4.2a8.2 8.2 0 0 0 0 11.6M15.8 4.2a8.2 8.2 0 0 1 0 11.6"/>',
  };
  const svg = (name, size) => `<svg viewBox="0 0 20 20" width="${size || 20}" height="${size || 20}" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  // A button of the bar: an icon, a word when there is room, and its hover text (with the key).
  function button(icon, tip, run, options) {
    const o = options || {};
    const b = h("button", { type: "button", className: "vw-btn" + (o.label ? " vw-labelled" : "") + (o.className ? " " + o.className : ""), title: tip });
    b.innerHTML = icon ? svg(icon) : "";
    if (o.label) b.append(h("span", { className: "vw-label" }, o.label));
    b.setAttribute("aria-label", o.label ? `${o.label}: ${tip}` : tip);
    if (o.pressed !== undefined) b.setAttribute("aria-pressed", String(!!o.pressed));
    // A click leaves the keys with the page: the button does not keep the focus.
    b.addEventListener("click", (event) => { run(event); if (event.detail > 0) b.blur(); });
    return b;
  }
  const press = (b, on) => { b.setAttribute("aria-pressed", String(!!on)); b.classList.toggle("on", !!on); };
  const keyName = (action) => core.keys.label(action);

  // ---------------------------------------------------------------- the bar
  // Left: the contents' button, the way back (the tool only), the talk's name and where one is.
  // Middle: Read | Present, both always shown, the one in use lit. Right: what the mode adds.
  function bar({ mode, title, back, contents, onSwitch, switchKey, right }) {
    const name = h("span", { className: "vw-title" }, title || "");
    const where = h("span", { className: "vw-where" });
    const study = h("button", { type: "button", className: "vw-mode" }, "Read");
    const present = h("button", { type: "button", className: "vw-mode" }, "Present");
    study.dataset.mode = "study";
    present.dataset.mode = "present";
    const key = switchKey ? keyName(switchKey) : "";
    study.title = "Read: each slide with its slide notes, the contents, and your notes if you want them" + (mode === "present" ? `. The audience sees nothing of it${key ? ` (${key})` : ""}` : "");
    present.title = "Present: the presenter view, with the presentation in a window of its own for the audience" + (mode === "study" && key ? ` (${key})` : "");
    for (const b of [study, present]) {
      const on = b.dataset.mode === mode;
      b.setAttribute("aria-pressed", String(on));
      b.classList.toggle("on", on);
      b.addEventListener("click", (event) => { if (b.dataset.mode !== mode) onSwitch(b.dataset.mode); if (event.detail > 0) b.blur(); });
    }
    const modes = h("div", { className: "vw-modes", role: "group" }, study, present);
    modes.setAttribute("aria-label", "Read or present");
    const left = h("div", { className: "vw-left" }, contents || null,
      back ? h("a", { className: "vw-btn vw-back", href: back, title: "Back to all presentations", innerHTML: svg("back") }) : null,
      h("div", { className: "vw-name" }, name, where));
    const el = h("header", { className: "vw-bar" }, left, modes, h("div", { className: "vw-right" }, ...(right || [])));
    el.setAttribute("role", "banner");
    return { el, setTitle: (t) => { name.textContent = t; name.title = t; }, setWhere: (t) => { where.textContent = t; }, modes };
  }

  // ---------------------------------------------------------------- the contents
  // Chapters and their slides. items: [{ key, n (its number; 0 for a hidden one), title, chapter
  // ("Outer › Inner"), hidden }]; go(key) goes there. The slide shown is lit and kept in sight;
  // mark(key, "seen" | "noted", on) marks a slide (a filled dot for seen, a pencil for a note).
  function outline({ items, go, label, tip }) {
    const list = h("div", { className: "vw-ol-list" });
    const count = h("span", { className: "vw-ol-count" });
    const el = h("nav", { className: "vw-outline" }, h("div", { className: "vw-ol-head" }, h("span", {}, label || "Contents"), count), list);
    el.setAttribute("aria-label", label || "Contents");
    const rows = new Map();
    let key = null;
    for (const item of items) {
      const chapter = item.chapter || "";
      if (chapter !== key) {
        key = chapter;
        if (chapter) {
          const parts = chapter.split(" › ");
          list.append(h("div", { className: "vw-ol-chap", title: chapter }, parts.length > 1 ? h("small", {}, parts.slice(0, -1).join(" › ") + " › ") : null, parts[parts.length - 1]));
        }
      }
      const row = h("button", { type: "button", className: "vw-ol-item" + (item.hidden ? " hidden" : "") + (chapter ? " in" : ""),
        title: item.hidden ? `Hidden: ${item.title} (skipped when presenting)` : `${item.n}. ${item.title}` + (tip ? ` (${tip})` : "") },
      h("i", { className: "vw-ol-dot" }), h("span", { className: "vw-ol-n" }, item.n ? String(item.n) : ""), h("span", { className: "vw-ol-t" }, item.title),
      h("i", { className: "vw-ol-note", innerHTML: svg("note", 14), title: "You have a note on this slide" }));
      if (item.hidden) row.disabled = true;
      else row.addEventListener("click", (event) => { go(item.key); if (event.detail > 0) row.blur(); });
      row.dataset.key = String(item.key);
      rows.set(String(item.key), row);
      list.append(row);
    }
    let lit = null;
    return {
      el,
      here(k) {
        if (lit) { lit.classList.remove("here"); lit.removeAttribute("aria-current"); }
        lit = rows.get(String(k)) || null;
        if (!lit) return;
        lit.classList.add("here");
        lit.setAttribute("aria-current", "true");
        // Kept in sight, without moving the page around it.
        const box = list.getBoundingClientRect(), at = lit.getBoundingClientRect();
        if (box.height && (at.top < box.top + 24 || at.bottom > box.bottom - 24)) list.scrollTop += at.top - box.top - box.height / 3;
      },
      mark(k, what, on) { const row = rows.get(String(k)); if (row) row.classList.toggle(what, !!on); },
      count(text) { count.textContent = text; },
    };
  }

  // ---------------------------------------------------------------- a small menu under a button
  // items: [[label, hover text, run, small text (a key)] or null for a line]. Esc or a click elsewhere closes it.
  function menu(anchor, items) {
    const open = document.querySelector(".vw-menu");
    if (open) { open.remove(); if (open.anchor === anchor) return; }
    const pop = h("div", { className: "vw-menu", role: "menu" });
    pop.anchor = anchor;
    for (const item of items) {
      if (!item) { pop.append(h("hr")); continue; }
      const [text, tip, run, small] = item;
      const b = h("button", { type: "button", role: "menuitem", title: tip || "" }, text, small ? h("small", {}, small) : null);
      b.addEventListener("click", () => { pop.remove(); run(); });
      pop.append(b);
    }
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = Math.round(r.bottom + 6) + "px";
    pop.style.right = Math.max(8, Math.round(innerWidth - r.right)) + "px";
    if (window.SlideCore) window.SlideCore.opened(anchor, pop); // (its button pressed while it is open)
    pop.querySelector("button").focus();
    const away = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const all = [...pop.querySelectorAll("button")], at = all.indexOf(document.activeElement);
          all[(at + (event.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus();
        }
        return;
      }
      if (event.type === "pointerdown" && (pop.contains(event.target) || anchor.contains(event.target))) return;
      if (event.type === "keydown") { event.preventDefault(); event.stopPropagation(); anchor.focus(); }
      pop.remove();
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", away, true);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", away, true);
    return pop;
  }

  // (The keys and what is where: core/coach.js, SlideCore.coach.)
  return { h, svg, button, press, bar, outline, menu, keyName };
})();
