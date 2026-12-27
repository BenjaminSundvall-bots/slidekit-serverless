// menu.js: the one menu (0.6 Toolbars and Menus, docs/PLAN-TOOL-CONTAINERS.md steps 1 and 2): every dropdown, right-click
// menu, submenu and a bar's "⋯", on every page and in an exported file. One open at a time, with its submenus. It answers
// the same keys everywhere: ↑ ↓ Home End to move (a greyed row passed over), a letter to the next row it starts, → into a
// submenu (at the top, the menu bar's next menu), ← back out, Enter or Space to choose, Esc one layer, Tab to close. They
// are taken on the window before the page's own, so the page under it hears none of them (Esc does not drop the
// selection, an arrow does not turn the slide). A click elsewhere closes it.
//
// open(anchor, entries, options): entries (an array, or a function giving one) are the rows: "-" (a line), { heading }, or
// { id, label, tip, icon (an svg), swatch (a colour drawn as the icon) or swatchClass (the classes of a swatch the page
// draws), sample (an svg after the icon), card (an element: a picture beside the words), note (a second line), aside (a
// note at the right), keys (the key's words, at the right), on (ticked), radio (one of a set), enabled, why (said when
// greyed), soon (still to come: stamped SOON, options.soon(row) says what it will be), font and look (the words drawn in
// that font, or with those styles), preview() (unpreview: options.unpreview), sub (a submenu's rows, or a function giving
// them), stay (it stays open after this row, as Undo pressed several times), run(row, event, box) (box: where the row was,
// the menu being gone) }. On and enabled may be functions, read as the menu is drawn.
// options: at ({ x, y, alt }: at the pointer; alt the x to end at where it does not fit to the right), gap (px under its
// button), end (true: ending at its button's right edge, as a ⋯ at a thing's corner opens),
// dark (always light on dark), label, names (a page's own class names on the parts, kept for its checks: menu,
// row, label, keys, tick, icon, head, foot, empty, preview, aside, named, card; tool: false for no data-tool), data (the
// menu's data-*), columns (two, read across), empty (said when no row is left), foot (a quiet line at its foot), focus
// (true: its first row, or the ticked one of a set), sideways(±1) (← and → at the top: the menu bar's next menu), soon(row),
// unpreview(), after(event, row) (once a row was chosen), closed(how) ("chose", "key", "outside", "again" or "other").
// Pressed again from its own button it closes. Returns { el, close, refresh } or null.
(() => {
  if (window.SlideMenu) return;
  const style = document.createElement("style");
  // (The look is the menu bar's, core/chrome.css --menu-*; the fallbacks are for a page without it.)
  style.textContent = `
    .sd-menu { position: fixed; z-index: 200; box-sizing: border-box; display: flex; flex-direction: column; gap: 1px; min-width: 220px;
      max-width: min(440px, calc(100vw - 16px)); max-height: calc(100vh - 16px); overflow-y: auto; margin: 0; padding: var(--menu-pad, 4px);
      background: var(--menu-bg, #292826); color: var(--ui-text, #f3f2ef); border: var(--menu-border, 1px solid rgba(243, 242, 239, 0.12));
      border-radius: var(--menu-radius, 6px); box-shadow: var(--menu-shadow, 0 6px 24px rgba(0, 0, 0, 0.4)); text-align: left;
      font: var(--ui-size-label, 13px)/1.2 var(--ui-font, Cantarell, Inter, system-ui, sans-serif); outline: none; }
    .sd-menu.sd-dark { background: #292826; color: #f3f2ef; border: 1px solid rgba(243, 242, 239, 0.12); }
    .sd-menu > * { flex: none; } /* (a menu held to the window scrolls; its rows keep their height) */
    .sd-menu.sd-columns { display: grid; grid-template-columns: 1fr 1fr; column-gap: 4px; }
    .sd-menu.sd-columns > :is(hr, .sd-head, .sd-empty, .sd-foot) { grid-column: 1 / -1; }
    :is(.sd-menu, .sd-rows) button.sd-row { display: flex; align-items: center; gap: 6px; box-sizing: border-box; width: 100%; min-width: 0; min-height: 0; margin: 0;
      padding: var(--menu-row-pad, 5px 8px); border: 0; border-radius: var(--menu-row-radius, 4px); background: none; box-shadow: none; color: inherit;
      font: inherit; text-align: left; cursor: default; opacity: 1; touch-action: manipulation; }
    :is(.sd-menu, .sd-rows) button.sd-row:has(> .sd-tick:first-child) { padding-left: 4px; }
    :is(.sd-menu, .sd-rows) button.sd-row.on { color: inherit; background: none; }
    :is(.sd-menu, .sd-rows) button.sd-row:is(:hover, :focus) { background: var(--menu-row-hover, rgba(232, 234, 237, 0.1)); outline: none; }
    .sd-menu.sd-dark button.sd-row:is(:hover, :focus) { background: rgba(243, 242, 239, 0.07); }
    :is(.sd-menu, .sd-rows) button.sd-row.off { color: var(--ui-faint, rgba(243, 242, 239, 0.45)); }
    :is(.sd-menu, .sd-rows) button.sd-row.off:hover { background: none; }
    .sd-row.off .sd-icon { opacity: 0.45; }
    .sd-row.soon :is(.sd-label, .sd-icon) { color: var(--ui-faint, rgba(243, 242, 239, 0.45)); }
    .sd-row .soon-tag { margin-left: 4px; }
    .sd-tick { flex: none; width: 14px; text-align: center; color: var(--ui-accent-text, #ffc82e); }
    .sd-icon { flex: none; display: inline-flex; justify-content: center; align-items: center; width: 18px; min-height: 16px; color: var(--ui-text-soft, inherit); }
    .sd-icon svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .sd-swatch::before { content: ""; box-sizing: border-box; width: 16px; height: 16px; border-radius: var(--ui-round, 999px); background: var(--swatch, #888888); border: 2px solid rgba(128, 128, 128, 0.4); }
    .sd-row.on .sd-swatch::before { border-color: currentColor; }
    .sd-label { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sd-preview { line-height: 1.25; }
    .sd-named { flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .sd-named > b { font-weight: 700; }
    .sd-named > small { color: var(--ui-muted, #9aa0a6); font-size: var(--ui-size-caption, 12px); }
    .sd-row.sd-card { padding: 6px 8px; gap: 12px; }
    .sd-row.sd-card.on .theme-swatch { box-shadow: 0 0 0 2px var(--ui-accent, #ffc82e); }
    .sd-menu:has(.sd-card) { min-width: 290px; max-height: min(78vh, 640px); }
    .sd-sample { flex: none; }
    :is(.sd-keys, .sd-aside) { flex: none; margin-left: auto; padding-left: 18px; font-size: var(--ui-size-caption, 12px); color: var(--menu-note, #9aa0a6); white-space: nowrap; }
    .sd-aside + .sd-keys { padding-left: 10px; }
    .sd-menu hr { flex: none; margin: var(--menu-sep-margin, 4px 6px); border: 0; border-top: var(--menu-sep, 1px solid rgba(232, 234, 237, 0.16)); }
    .sd-head { margin: 0; padding: var(--menu-head-pad, 7px 8px 2px); font: var(--menu-head-font, 700 12px/1.3 sans-serif); color: var(--menu-head-ink, #9aa0a6); }
    .sd-head:first-child { padding-top: 3px; }
    .sd-empty { margin: 6px 8px; font-size: var(--menu-note-size, 12px); color: var(--menu-note, #9aa0a6); }
    .sd-foot { margin: 4px 0 0; padding: 5px 10px 3px; border-top: var(--menu-sep, 1px solid rgba(232, 234, 237, 0.16)); font-size: var(--ui-size-caption, 12px); color: var(--menu-note, #9aa0a6); }
    @media (any-pointer: coarse) { :is(.sd-menu, .sd-rows) button.sd-row { min-height: 44px; } }
    /* A phone or a tablet in the hand (the finger is the pointer and nothing hovers): there are no keys to press, so a
       row names none; a submenu keeps its mark. */
    @media (hover: none) and (pointer: coarse) { .sd-keys:not(.sd-sub) { display: none; } }
    @media print { .sd-menu { display: none; } }`;
  document.head.append(style);

  const value = (x) => (typeof x === "function" ? x() : x);
  const make = (tag, cls, text, more) => { const el = document.createElement(tag); el.className = [cls, more].filter(Boolean).join(" "); if (text !== undefined) el.textContent = text; return el; };
  const usable = (panel) => [...panel.querySelectorAll(":scope > button.sd-row:not([aria-disabled='true'])")];
  const opens = (b) => b.getAttribute("aria-haspopup") && b.getAttribute("aria-disabled") !== "true" && !b.classList.contains("soon");
  // No line first, last or twice.
  const tidy = (list) => list.filter((e, k) => e !== "-" || (k > 0 && k < list.length - 1 && list[k - 1] !== "-"));

  let now = null; // { anchor, options, stack: [panels, the menu first], outside, typed }

  // A row: [tick] [icon] [sample] [card] words [SOON] [aside] [keys or ▸ (.sd-sub)]. `ctx`: { names, tick, icon, choose, unpreview }.
  function row(entry, ctx) {
    const names = ctx.names || {}, on = value(entry.on), sub = entry.sub !== undefined;
    const enabled = !entry.soon && value(entry.enabled) !== false;
    const b = make("button", "sd-row" + (on ? " on" : "") + (enabled || entry.soon ? "" : " off") + (entry.soon ? " soon" : "") + (entry.card ? " sd-card" : ""), undefined, [names.row, entry.card && names.card].filter(Boolean).join(" "));
    b.type = "button";
    b.entry = entry;
    b.setAttribute("role", entry.radio ? "menuitemradio" : entry.on !== undefined ? "menuitemcheckbox" : "menuitem");
    if (entry.radio || entry.on !== undefined) b.setAttribute("aria-checked", String(!!on));
    b.dataset.item = entry.id || entry.label;
    b.dataset.label = entry.label;
    if (entry.id && names.tool !== false) b.dataset.tool = entry.id;
    if (entry.soon) { b.title = "Coming soon: " + entry.soon; b.setAttribute("aria-label", `${entry.label}, coming soon: ${entry.soon}`); }
    else { const tip = enabled ? entry.tip : value(entry.why) || entry.tip; if (tip) b.title = tip; }
    if (!enabled && !entry.soon) { b.setAttribute("aria-disabled", "true"); b.tabIndex = -1; }
    if (ctx.tick) { const t = make("span", "sd-tick", on ? "✓" : "", names.tick); t.setAttribute("aria-hidden", "true"); b.append(t); }
    if (ctx.icon) {
      const icon = make("span", "sd-icon" + (entry.swatch ? " sd-swatch" : ""), undefined, names.icon);
      icon.setAttribute("aria-hidden", "true");
      if (entry.swatch) icon.style.setProperty("--swatch", entry.swatch);
      else if (entry.swatchClass !== undefined) icon.append(make("i", entry.swatchClass));
      else if (entry.icon) icon.innerHTML = entry.icon;
      b.append(icon);
    }
    if (entry.sample) b.insertAdjacentHTML("beforeend", entry.sample);
    if (entry.card) b.append(entry.card);
    const label = make(entry.note ? "b" : "span", "sd-label", entry.label, names.label);
    if (entry.font || entry.look) {
      label.classList.add("sd-preview", ...(names.preview ? [names.preview] : []));
      if (entry.look) Object.assign(label.style, entry.look);
      if (entry.font) label.style.fontFamily = `"${entry.font.replace(/["\\]/g, "")}"`;
    }
    if (entry.note) { const named = make("span", "sd-named", undefined, names.named); named.append(label, make("small", "", entry.note)); b.append(named); }
    else b.append(label);
    if (entry.soon) b.append(make("span", "soon-tag", "Soon"));
    if (entry.aside) b.append(make("small", "sd-aside", entry.aside, names.aside));
    const keys = sub ? "▸" : entry.keys || "";
    if (keys || names.keys) b.append(make("small", "sd-keys" + (sub ? " sd-sub" : ""), keys, names.keys));
    if (sub) b.setAttribute("aria-haspopup", "menu");
    b.addEventListener("mousedown", (event) => event.preventDefault()); // (the text cursor stays where it was)
    b.addEventListener("click", (event) => { event.stopPropagation(); ctx.choose(entry, b, event); });
    if (entry.preview) {
      b.addEventListener("pointerenter", entry.preview);
      b.addEventListener("focus", entry.preview);
      if (ctx.unpreview) { b.addEventListener("pointerleave", ctx.unpreview); b.addEventListener("blur", ctx.unpreview); }
    }
    return b;
  }
  // What a list's rows need: a column for ticks if any can be ticked, one for icons if any has one.
  const columns = (list) => { const rows = list.filter((e) => e && e !== "-" && !e.heading); return { tick: rows.some((e) => e.on !== undefined || e.radio), icon: rows.some((e) => e.icon || e.swatch || e.swatchClass !== undefined) }; };

  function panel(entries, depth) {
    const o = now.options, names = o.names || {};
    const el = make("div", "sd-menu" + (o.dark ? " sd-dark" : "") + (o.columns && !depth ? " sd-columns" : ""), undefined, names.menu);
    el.setAttribute("role", "menu");
    el.setAttribute("data-prevent-swipe", "");
    el.dataset.depth = depth;
    el.tabIndex = -1;
    if (!depth) { if (o.label) el.setAttribute("aria-label", o.label); for (const [k, v] of Object.entries(o.data || {})) el.dataset[k] = v; }
    el.draw = () => {
      const had = usable(el).indexOf(document.activeElement);
      const list = tidy((value(entries) || []).filter(Boolean));
      const ctx = { names, ...columns(list), unpreview: o.unpreview, choose: (entry, b, event) => choose(entry, b, event, el) };
      el.replaceChildren(...list.map((e) => {
        if (e === "-") return document.createElement("hr");
        if (!e.heading) return row(e, ctx);
        const head = make("p", "sd-head", e.heading, names.head);
        head.setAttribute("role", "presentation");
        return head;
      }));
      if (!list.some((e) => e !== "-" && !e.heading) && o.empty) el.append(make("p", "sd-empty", o.empty, names.empty));
      if (!depth && o.foot) el.append(make("p", "sd-foot", o.foot, names.foot));
      if (had >= 0) (usable(el)[had] || usable(el).pop() || el).focus({ preventScroll: true });
    };
    el.draw();
    // The row pointed at takes the focus (the keys go on from it), and its submenu opens; another's closes.
    el.addEventListener("pointerover", (event) => {
      const b = event.target.closest && event.target.closest("button.sd-row");
      if (!b || b.parentElement !== el || !now) return;
      if (document.activeElement !== b) b.focus({ preventScroll: true });
      // (A finger does not point, it taps: its submenu opens at the tap's click, below. Opened here, at the press, a
      // submenu that came to lie under the finger took that same tap as a choice of one of its own rows.)
      if (event.pointerType === "touch") return;
      const at = now.stack.indexOf(el);
      if (now.stack[at + 1] && now.stack[at + 1].opener === b) return;
      closeFrom(at + 1);
      if (opens(b)) openSub(b.entry, b, el);
    });
    (document.fullscreenElement && document.fullscreenElement !== document.documentElement ? document.fullscreenElement : document.body).append(el);
    return el;
  }
  function choose(entry, b, event, el) {
    const o = now.options;
    if (entry.soon) { close("chose"); if (o.soon) o.soon(entry); return; }
    if (value(entry.enabled) === false) return;
    if (entry.sub !== undefined) {
      openSub(entry, b, el);
      const next = now && now.stack[now.stack.indexOf(el) + 1], first = next && usable(next)[0];
      if (first) first.focus({ preventScroll: true });
      return;
    }
    const box = b.getBoundingClientRect();
    if (!entry.stay) close("chose");
    if (entry.run) entry.run(b, event, box);
    if (entry.stay && el.isConnected) el.draw();
    if (o.after) o.after(event, b);
  }
  function openSub(entry, b, el) {
    if (!now) return;
    const at = now.stack.indexOf(el);
    if (now.stack[at + 1] && now.stack[at + 1].opener === b) return;
    closeFrom(at + 1);
    const sub = panel(entry.sub, at + 1);
    sub.opener = b;
    now.stack.push(sub);
    const r = b.getBoundingClientRect();
    place(sub, null, { x: r.right - 2, y: r.top - 5, alt: r.left + 2 });
    if (window.SlideCore) window.SlideCore.opened(b, sub); // (the row whose submenu is open stays lit)
  }
  function closeFrom(depth) {
    if (!now) return;
    while (now.stack.length > Math.max(1, depth)) now.stack.pop().remove();
  }
  function close(how = "other") {
    if (!now) return false;
    const was = now;
    now = null;
    for (const p of was.stack) p.remove();
    document.removeEventListener("pointerdown", was.outside, true);
    if (!window.SlideCore && was.anchor && was.anchor.setAttribute) was.anchor.setAttribute("aria-expanded", "false");
    if (was.options.unpreview) was.options.unpreview();
    if (was.options.closed) was.options.closed(how);
    return true;
  }

  function open(anchor, entries, options = {}) {
    const again = now && anchor && now.anchor === anchor && !options.at;
    if (now) close(again ? "again" : "other");
    if (again) return null;
    const outside = (event) => {
      if (!now || now.outside !== outside) return;
      if (now.stack.some((p) => p.contains(event.target)) || (anchor && anchor.contains && anchor.contains(event.target))) return;
      close("outside");
    };
    now = { anchor, options, stack: [], outside, typed: "" };
    const el = panel(entries, 0);
    now.stack.push(el);
    place(el, anchor, options.at, options.gap, options.end);
    if (anchor && anchor instanceof Element) {
      if (window.SlideCore) window.SlideCore.opened(anchor, el);
      else { anchor.setAttribute("aria-haspopup", "menu"); anchor.setAttribute("aria-expanded", "true"); }
    }
    document.addEventListener("pointerdown", outside, true);
    if (options.focus) {
      const rows = usable(el);
      (rows.find((b) => b.classList.contains("on") && b.getAttribute("role") === "menuitemradio") || rows[0] || el).focus({ preventScroll: true });
    }
    return { el, close: () => (now && now.stack[0] === el ? close("other") : false), refresh: () => { if (el.isConnected) { el.draw(); place(el, anchor, options.at, options.gap, options.end); } } };
  }

  // Under its button from its left edge where it fits, else ending at its right edge; below it where there is room, else
  // above, else on the side with more room, scrolling; at the pointer (a right-click, a submenu) moved left where it does
  // not fit. Always inside the window. (Through SlideCore.put where there is one: the editor's menus are zoomed by ui.scale.)
  function place(el, anchor, at, gap = 6, end = false) {
    const C = window.SlideCore;
    const size = () => (C ? C.sizeOf(el) : { w: el.offsetWidth, h: el.offsetHeight });
    const put = (x, y) => { if (C) C.put(el, x, y); else { el.style.left = x + "px"; el.style.top = y + "px"; } };
    el.style.maxHeight = "";
    let { w, h } = size();
    if (at) {
      let x = at.x;
      if (x + w > innerWidth - 8) x = at.alt !== undefined ? at.alt - w : innerWidth - 8 - w;
      put(Math.max(8, x), Math.max(8, Math.min(at.y, innerHeight - 8 - h)));
      return;
    }
    const r = anchor.getBoundingClientRect();
    const x = !end && r.left + w <= innerWidth - 8 ? r.left : Math.min(r.right, innerWidth - 8) - w;
    const under = innerHeight - 8 - (r.bottom + gap), over = r.top - gap - 8;
    const below = h <= under || under >= over;
    // (max-height is in the menu's own pixels: under ui.scale's zoom the window's are those times the zoom)
    if (h > (below ? under : over)) { el.style.maxHeight = Math.max(80, below ? under : over) / (C ? C.zoomOf(el) : 1) + "px"; h = size().h; }
    put(Math.max(8, x), below ? r.bottom + gap : r.top - gap - h);
  }

  // The keys of whichever of its panels has the focus.
  function keys(event, el) {
    const depth = now.stack.indexOf(el), all = usable(el), k = all.indexOf(document.activeElement);
    const go = (i) => { event.preventDefault(); if (all.length) all[((i % all.length) + all.length) % all.length].focus({ preventScroll: true }); };
    const back = () => { const opener = el.opener; closeFrom(depth); if (opener) opener.focus({ preventScroll: true }); };
    const out = () => { const a = now.anchor; close("key"); if (a && a.focus) a.focus({ preventScroll: true }); };
    const here = document.activeElement;
    if (event.key === "ArrowDown") go(k + 1);
    else if (event.key === "ArrowUp") go(k < 0 ? -1 : k - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(-1);
    else if (event.key === "ArrowRight") {
      event.preventDefault();
      if (here && here.parentElement === el && opens(here)) here.click();
      else if (now.options.sideways) now.options.sideways(1);
    } else if (event.key === "ArrowLeft") { event.preventDefault(); if (depth > 0) back(); else if (now.options.sideways) now.options.sideways(-1); }
    else if (event.key === "Escape") { event.preventDefault(); if (depth > 0) back(); else out(); }
    else if (event.key === "Tab") { event.preventDefault(); out(); }
    else if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Typed letters: the next row whose words start with them (a pause starts again).
      event.preventDefault();
      clearTimeout(now.typedAt);
      now.typed += event.key.toLowerCase();
      const typed = now.typed, hold = now;
      now.typedAt = setTimeout(() => { hold.typed = ""; }, 700);
      const from = Math.max(0, k + (typed.length > 1 ? 0 : 1));
      const found = [...all.slice(from), ...all.slice(0, from)].find((b) => (b.dataset.label || "").toLowerCase().startsWith(typed));
      if (found) found.focus({ preventScroll: true });
    }
  }
  window.addEventListener("keydown", (event) => {
    if (!now) return;
    const el = event.target && event.target.closest && event.target.closest(".sd-menu");
    if (!el || !now.stack.includes(el)) return;
    keys(event, el);
    event.stopImmediatePropagation(); // (every key is the menu's: the page's own window listeners, loaded later, hear none)
  }, true);
  window.addEventListener("resize", () => close("outside"));

  window.SlideMenu = {
    open, close: (how) => close(how), isOpen: () => !!now, anchor: () => (now ? now.anchor : null), place,
    // One row in the menus' look outside a menu (the menu bar's search lists its hits so, in a .sd-rows): run(entry, row, event).
    row: (entry, names, run, cols) => row(entry, { names, ...(cols || columns([entry])), choose: (e, b, event) => run(e, b, event) }),
  };
})();
