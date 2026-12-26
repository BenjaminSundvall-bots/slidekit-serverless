// bar.js: the one bar (0.6 Toolbars and Menus, docs/PLAN-TOOL-CONTAINERS.md): a row of tools in sections, drawn from the
// tool registry (core/registry.js), with what does not fit folded behind its last button, "⋯", a menu (core/menu.js).
// The pen's bar is on it now (theme/markbar.js); the editor's bars, the Presenter view's and Read's follow step by step.
// An exported file holds it, and a talk only shown loads it with the pen.
//
// A bar is a container: its sections are lists of tool ids, its defaults given here. One's own arrangement of any
// container (a bar, a menu, a kind's row in the editor) is SlideArrange's, below: the preference "bars.<name>"
// (core/settings.defaults.jsonc), { "sections": [[ids], …], "hidden": [ids] }, kept whole as written, `hidden` what
// one took off. A tool of the defaults in neither list (one a later version added) is shown in its default place:
// after the nearest tool before it in its default section that one's own still has, else before the nearest after
// it, else at the end of the section of the same number. So a tool one removed never comes back, and a new one turns
// up where it would have been. Without one's own, or with it unreadable, the container is as its defaults say.
//
// build(options): ns (the tools' namespace), name, sections (the defaults), fold (groups of ids, the first folded
// first; a tool of the bar in no group folds before them all), keep (ids never folded), ctx (what the tools' run and
// state get), keys(key) (a key's words, "" for none), room() (the width it may take), stay(id) (true: not folded now,
// the tool in hand), end (elements after the "⋯", never folded), label, dark, after(event, button) (once a button of
// it or of its menu was pressed), made(button, tool) (each button as it is made), and the classes of its parts:
// className, rowClass, buttonClass, sepClass. A tool with `text` shows the word (a menu bar's title).
// Returns { el, row, update(), fit(), close(), button(id), onBar(id), folded() }.
//
// SlideArrange: edits work on the flat form, the ids with "-" between sections: flat(sections), sections(flat).
// apply(name, defaults) → the sections as they stand; save(name, sections, defaults) writes one's own (the tools of the
// defaults not in it go into hidden; the defaults themselves write null); reset(name) writes null; mine(name) says
// whether there is one's own.
(() => {
  if (window.SlideArrange) return;
  const ID = /^[a-z0-9][a-z0-9.-]*$/;
  const ids = (list) => Array.isArray(list) && list.every((id) => typeof id === "string" && ID.test(id));
  function own(name) {
    const v = window.SlideCore && window.SlideCore.pref ? window.SlideCore.pref("bars." + name, null) : null;
    return v && typeof v === "object" && Array.isArray(v.sections) && v.sections.every(ids) && (v.hidden === undefined || ids(v.hidden)) ? v : null;
  }
  const flat = (sections) => sections.flatMap((s, i) => (i ? ["-", ...s] : [...s]));
  function sections(list) {
    const out = [[]];
    for (const id of list) { if (id === "-") { if (out[out.length - 1].length) out.push([]); } else out[out.length - 1].push(id); }
    return out.filter((s) => s.length);
  }
  // Each tool once, the first place it has; empty sections gone.
  function once(secs) {
    const seen = new Set();
    return secs.map((s) => s.filter((id) => !seen.has(id) && seen.add(id))).filter((s) => s.length);
  }
  function apply(name, defaults) {
    const mine = own(name);
    if (!mine) return once(defaults);
    const out = once(mine.sections).map((s) => [...s]);
    const placed = new Set(out.flat()), hidden = new Set(mine.hidden || []);
    defaults.forEach((sec, n) => sec.forEach((id, k) => {
      if (placed.has(id) || hidden.has(id)) return;
      const find = (other) => { for (let i = 0; i < out.length; i++) { const j = out[i].indexOf(other); if (j >= 0) return [i, j]; } return null; };
      let at = null;
      for (let b = k - 1; b >= 0 && !at; b--) { const f = find(sec[b]); if (f) at = [f[0], f[1] + 1]; }
      for (let a = k + 1; a < sec.length && !at; a++) at = find(sec[a]);
      if (!at) { if (!out[n]) { out.push([]); at = [out.length - 1, 0]; } else at = [n, out[n].length]; }
      out[at[0]].splice(at[1], 0, id);
      placed.add(id);
    }));
    return out.filter((s) => s.length);
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function value(secs, defaults) {
    const clean = once(secs);
    if (same(clean, once(defaults))) return null;
    const there = new Set(clean.flat());
    return { sections: clean, hidden: [...new Set(defaults.flat())].filter((id) => !there.has(id)) };
  }
  const write = (name, v) => (window.SlideCore && window.SlideCore.keepPrefs ? window.SlideCore.keepPrefs({ ["bars." + name]: v }) : Promise.resolve());
  window.SlideArrange = {
    apply, flat, sections, own, value,
    mine: (name) => !!own(name),
    save: (name, secs, defaults) => write(name, value(secs, defaults)),
    reset: (name) => write(name, null),
  };
})();
(() => {
  if (window.SlideBar) return;
  const style = document.createElement("style");
  style.textContent = ".sd-bar-off, button.sd-bar-off { display: none !important; }";
  document.head.append(style);
  function build(options) {
    const { ns, name, ctx } = options;
    const reg = window.SlideRegistry, icon = (n) => window.SlideIcons.svg(n);
    const keys = (key) => (key && options.keys ? options.keys(key) || "" : "");
    const keep = new Set(options.keep || []);
    const el = document.createElement("div");
    el.className = options.className || "sd-bar";
    el.setAttribute("role", "toolbar");
    if (options.label) el.setAttribute("aria-label", options.label);
    const row = document.createElement("div");
    row.className = options.rowClass || "sd-bar-row";
    el.append(row);
    const more = Object.assign(document.createElement("button"), { type: "button", className: `${options.buttonClass || "sd-bar-b"} more sd-bar-off`, innerHTML: icon("more"), title: "More: what does not fit on the bar" });
    more.dataset.tool = "more";
    more.setAttribute("aria-label", more.title);
    more.setAttribute("aria-haspopup", "menu");
    more.addEventListener("click", (event) => { openMore(event); if (options.after) options.after(event, more); });

    let buttons = new Map(), seps = [], sections = [], extra = [], said = "", last = new Map(), menu = null, folded = "";
    // The sections as they stand (SlideArrange: one's own over the defaults); tools not registered left out.
    function arrange() {
      const real = (id) => !!reg.get(ns, id);
      return { sections: window.SlideArrange.apply(name, options.sections).map((s) => s.filter(real)).filter((s) => s.length), extra: [] };
    }
    function tipOf(t) { return typeof t.tip === "function" ? t.tip(keys) : t.tip || t.name; }
    function draw() {
      const now = arrange(), sign = JSON.stringify(now);
      if (sign === said && buttons.size) return false;
      said = sign;
      close();
      ({ sections, extra } = now);
      buttons = new Map(); seps = []; last = new Map();
      const parts = [];
      sections.forEach((ids, i) => {
        const sep = i ? Object.assign(document.createElement("i"), { className: options.sepClass || "sd-bar-sep" }) : null;
        seps.push(sep);
        if (sep) parts.push(sep);
        for (const id of ids) {
          const t = reg.get(ns, id), tip = tipOf(t);
          const b = Object.assign(document.createElement("button"), { type: "button", className: `${options.buttonClass || "sd-bar-b"} ${id} ${t.className || ""}`.trim(), title: tip });
          b.dataset.tool = id;
          b.setAttribute("aria-label", tip);
          if (t.popup) b.setAttribute("aria-haspopup", "true");
          if (t.icon) b.innerHTML = icon(t.icon);
          if (t.text) b.append(t.text); // (a word for its face: a menu bar's titles)
          b.addEventListener("click", (event) => { t.run(ctx, b, event); if (options.after) options.after(event, b); });
          if (options.made) options.made(b, t); // (what one bar adds to its buttons: the menu bar's keys and hover)
          buttons.set(id, b);
          parts.push(b);
        }
      });
      row.replaceChildren(...parts, more, ...(options.end || []));
      update();
      return true;
    }
    // Each button as its tool's state says, touching only what changed; an open "⋯" follows.
    function update() {
      for (const [id, b] of buttons) {
        const t = reg.get(ns, id), s = (t.state && t.state(ctx)) || {}, was = last.get(id) || {};
        if (s.on !== was.on) { b.classList.toggle("on", !!s.on); if (s.on !== undefined && !t.popup) b.setAttribute("aria-pressed", String(!!s.on)); }
        if (s.enabled !== was.enabled) b.disabled = s.enabled === false;
        if (s.swatch !== was.swatch) b.style.setProperty("--swatch", s.swatch || "");
        if (s.html !== undefined && s.html !== was.html) b.innerHTML = s.html;
        last.set(id, s);
      }
      if (menu) menu.refresh();
    }
    // One row always: what does not fit goes behind "⋯", group by group, but for a tool that stays (the tool in hand).
    function fit() {
      const room = options.room ? options.room() : 0;
      if (!room || !row.offsetWidth) return;
      const off = new Set();
      const lay = () => {
        for (const [id, b] of buttons) b.classList.toggle("sd-bar-off", off.has(id));
        more.classList.toggle("sd-bar-off", !off.size && !extra.length);
        // (a line between two sections only while both show something)
        const shows = sections.map((ids) => ids.some((id) => !off.has(id)));
        seps.forEach((sep, i) => { if (sep) sep.classList.toggle("sd-bar-off", !shows[i] || !shows.slice(0, i).some(Boolean)); });
      };
      lay();
      const on = [...buttons.keys()], grouped = new Set((options.fold || []).flat());
      const groups = [on.filter((id) => !grouped.has(id)), ...(options.fold || []).map((g) => g.filter((id) => buttons.has(id)))];
      for (const group of groups) {
        if (row.offsetWidth <= room) break;
        if (!group.length || group.some((id) => options.stay && options.stay(id))) continue;
        group.forEach((id) => { if (!keep.has(id)) off.add(id); });
        lay();
      }
      if (folded !== (folded = [...off].join(" "))) close();
    }
    // "⋯": what is folded, in the bar's order (extra: none now, a later version's tool being placed in its default place: SlideArrange).
    function openMore(event) {
      const entry = (id) => {
        const t = reg.get(ns, id), s = (t.state && t.state(ctx)) || {};
        return { id, label: t.name, tip: tipOf(t), icon: t.icon ? icon(t.icon) : "", swatch: s.swatch, keys: keys(t.key), on: s.on, enabled: s.enabled, stay: !!t.stay,
          run: (r, e) => t.run(ctx, more, e) };
      };
      const entries = () => {
        const hidden = [...buttons.keys()].filter((id) => buttons.get(id).classList.contains("sd-bar-off")).map(entry);
        return [...hidden, ...(hidden.length && extra.length ? ["-"] : []), ...extra.map(entry)];
      };
      menu = window.SlideMenu.open(more, entries, { dark: options.dark, label: "More", focus: event.detail === 0, after: options.after, closed: () => { menu = null; } });
    }
    function close() { return menu ? menu.close() : false; }
    // The keys inside the bar: ← → Home End from button to button (the talk under it not hearing them).
    row.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || !event.target.closest("button")) return;
      const all = [...row.querySelectorAll("button")].filter((b) => b.offsetParent && !b.disabled), k = all.indexOf(event.target);
      const to = event.key === "Home" ? 0 : event.key === "End" ? all.length - 1 : k + (event.key === "ArrowRight" ? 1 : -1);
      event.preventDefault();
      event.stopPropagation();
      if (all.length) all[(to + all.length) % all.length].focus();
    });
    draw();
    // One's own arrangement changed (the settings file, or another page): drawn again, and fitted.
    if (window.SlideCore && window.SlideCore.onPrefs) window.SlideCore.onPrefs(() => { if (draw()) fit(); });
    return { el, row, update, fit, close, button: (id) => buttons.get(id) || null, onBar: (id) => buttons.has(id), folded: () => !!folded };
  }
  window.SlideBar = { build };
})();
