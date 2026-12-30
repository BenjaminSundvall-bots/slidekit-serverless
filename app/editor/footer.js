// Headers and footers in the editor (0.2, Library track): a click on a footer slot of the slide
// edits what that slot says in THIS PRESENTATION (presentation.json "footer"), never the theme's
// default, and a small panel says where the text comes from: the theme, this presentation, or
// this slide alone. From the panel: Reset to the theme's default, Use for the theme… (every
// presentation in the theme), and, rarely, an own text for this slide or the footer left off it
// (<section data-footer-right="…">, data-footer="none"). A click on the section bar at the top
// (the header) offers the same for it: off on this slide, off or on for the presentation.
// The three layers are drawn by theme/deck.js (finish()); the format says them (SPEC.md 4).
(() => {
  "use strict";
  const SLOTS = { left: "left", center: "middle", right: "right" };
  const TOKENS = [["Slide number", "{n}"], ["Number of slides", "{total}"], ["Title", "{title}"], ["Short title", "{short_title}"],
    ["Date", "{date}"], ["Author", "{author}"], ["Event", "{event}"], ["Section", "{chapter}"], ["Logo", "logo"]];
  let pop = null;
  let enter = null; // what Enter in the panel's field does

  // The panel's field shows each {token} as a chip with its name ("Short title"), never the token itself
  // (cohesion audit 15); its value is still the text with tokens, as the file keeps it. One line, plain text.
  const NAMES = Object.fromEntries(TOKENS.filter(([, token]) => token !== "logo").map(([label, token]) => [token, label]));
  function tokenField(el, value, label) {
    const field = el("div", { className: "ft-text", contentEditable: "true", spellcheck: false });
    field.setAttribute("role", "textbox");
    field.setAttribute("aria-label", label);
    const chip = (token) => { const c = el("span", { className: "ft-token-chip", contentEditable: "false", title: token }, NAMES[token]); c.dataset.token = token; return c; };
    const read = () => [...field.childNodes].map((n) => (n.dataset && n.dataset.token ? n.dataset.token : n.textContent)).join("").replace(/\u200b/g, "");
    const write = (text) => field.replaceChildren(...String(text || "").split(/(\{[a-z_]+\})/).filter(Boolean).map((part) => (NAMES[part] ? chip(part) : document.createTextNode(part))));
    Object.defineProperty(field, "value", { get: read, set: write });
    field.select = () => { const r = document.createRange(); r.selectNodeContents(field); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); };
    field.put = (token) => {
      field.focus();
      const sel = getSelection();
      let r = sel.rangeCount && field.contains(sel.getRangeAt(0).startContainer) ? sel.getRangeAt(0) : null;
      if (!r) { r = document.createRange(); r.selectNodeContents(field); r.collapse(false); }
      r.deleteContents();
      const made = chip(token);
      r.insertNode(made);
      r.setStartAfter(made);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    };
    field.addEventListener("paste", (event) => { event.preventDefault(); document.execCommand("insertText", false, (event.clipboardData.getData("text/plain") || "").replace(/\s+/g, " ")); });
    write(value);
    return field;
  }

  const editor = () => window.SlideEditor && window.SlideEditor.internal;
  const deck = () => window.SlideDeck.deck;
  const lone = () => !deck().name;
  const root = document.documentElement;
  const themed = (slot) => getComputedStyle(root).getPropertyValue("--deck-footer-" + slot).trim().replace(/^["']|["']$/g, "");
  const looks = () => window.SLIDE_LOOKS || {};
  const themeName = () => { const t = deck().theme || {}; return !t.name || t.name === "neutral" ? looks().default_theme || "generic" : t.name; };
  const themeLabel = () => ((looks().themes || []).find((t) => t.name === themeName()) || {}).label || themeName();

  // The slide being edited: its file's text as a tree, and its top <section>.
  function sectionOf(text) {
    const tree = window.SlideSource.parse(text);
    return { tree, top: tree.querySelector("section") };
  }
  const slideText = () => editor().text();
  function slideAttr(name) {
    const { top } = sectionOf(slideText() || "");
    return top ? top.getAttribute(name) : null;
  }
  // One step of the slide's history: an attribute of its section set (or taken away with null).
  function setSlideAttr(name, value) {
    const { tree, top } = sectionOf(slideText() || "");
    if (!top) return;
    if (value === null) top.removeAttribute(name); else top.setAttribute(name, value);
    editor().setText(editor().write(tree), true);
  }

  // What this slide sets itself (it travels with the slide into other presentations): footer text, the footer or header on or off.
  const FOOTER_OWN = ["data-footer", "data-footer-left", "data-footer-center", "data-footer-right"];
  const ownFooter = () => FOOTER_OWN.some((name) => slideAttr(name) !== null);
  const ownHeader = () => slideAttr("data-header") !== null;
  // Back to the presentation's: every footer (or header) setting of this slide taken away, one step.
  function backToTalk(names) {
    const { tree, top } = sectionOf(slideText() || "");
    if (!top) return;
    names.forEach((name) => top.removeAttribute(name));
    editor().setText(editor().write(tree), true);
  }
  // Whether the slide's layout shows the header or the footer (layouts decide; the layout's file says "header" and "footer").
  function layoutShows(part) {
    // (the layout from the slide's text, not the slide drawn: the Layout panel's look on a tile draws another for a moment)
    const section = sectionOf(slideText() || "").top || shown();
    const all = looks().layouts || [];
    const mine = section && all.find((l) => section.classList.contains(l.name) && typeof l[part] === "boolean");
    return mine ? mine[part] : true;
  }
  // The choice at the top of both panels: what Apply changes.
  function scopeSwitch(now, pick) {
    const el = editor().el;
    const make = (key, label, title) => {
      const b = el("button", { type: "button", className: "ft-btn" + (now === key ? " on" : ""), title }, label);
      b.setAttribute("aria-pressed", String(now === key));
      b.addEventListener("click", () => { if (now !== key) pick(key); });
      return b;
    };
    const box = el("div", { className: "ft-scope", role: "group" },
      make("presentation", "Whole presentation", "Every slide of this presentation (the slides stay as they are)"),
      make("slide", "Only this slide", "This slide alone; it keeps this when it is used in another presentation"));
    box.setAttribute("aria-label", "What to change");
    return box;
  }

  // Where the slot's text comes from now, and what it is.
  function layers(slot) {
    const own = slideAttr("data-footer-" + slot);
    const talk = (deck().footer || {})[slot];
    if (own !== null) return { from: "slide", text: own };
    if (typeof talk === "string" && !lone()) return { from: "presentation", text: talk };
    return { from: "theme", text: themed(slot) };
  }
  const CHIP = { slide: "This slide only", presentation: "This presentation", theme: "The theme's default" };

  function close() {
    if (pop) pop.remove();
    pop = null;
    enter = null;
    document.removeEventListener("pointerdown", away, true);
  }
  // (A press on an edge button is left to its click, which closes the panel it opened.)
  function away(event) { if (pop && !pop.contains(event.target) && !(edges && edges.layer.contains(event.target))) close(); }
  function place(anchor) {
    document.body.append(pop);
    const box = anchor.getBoundingClientRect();
    const { w, h: ht } = window.SlideCore.sizeOf(pop), top = box.top - ht - 10;
    window.SlideCore.put(pop, Math.max(8, Math.min(box.left + box.width / 2 - w / 2, innerWidth - w - 8)), Math.max(8, top < 8 ? box.bottom + 10 : top));
    setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
  }

  // The presentation's footer written, and the talk drawn again in place on the same slide.
  async function setTalkSlot(slot, text) {
    const api = editor();
    if (!(await api.settle())) return;
    const footer = { ...(deck().footer || {}) };
    if (text === null || text === themed(slot)) delete footer[slot]; else footer[slot] = text;
    try {
      await api.post("/api/settings", { deck: deck().name, set: { footer: Object.keys(footer).length ? footer : null } });
    } catch (error) { api.toast("The footer was not changed: " + error.message, true); return; }
    await window.SlideOutline.refresh(api.index, text === null ? `The ${SLOTS[slot]} of the footer is the theme's again.` : `The footer's ${SLOTS[slot]} changed for this presentation.`);
  }
  async function useForTheme(slot, text) {
    const api = editor();
    const choice = await api.ask(`Use this for the theme ${themeLabel()}?`, [
      `The footer's ${SLOTS[slot]} will say "${text || "(nothing)"}" in every presentation in ${themeLabel()} that does not set its own.`,
    ], [["cancel", "Cancel"], ["theme", "Use for the theme"]], "cancel");
    if (choice !== "theme" || !(await api.settle())) return;
    try {
      await api.post("/api/look/footer", { kind: "theme", name: themeName(), slot, text });
      // This presentation then takes the theme's text (its own would hide the change).
      const footer = { ...(deck().footer || {}) };
      if (!lone() && slot in footer) {
        delete footer[slot];
        await api.post("/api/settings", { deck: deck().name, set: { footer: Object.keys(footer).length ? footer : null } });
      }
    } catch (error) { api.toast("The theme was not changed: " + error.message, true); return; }
    const url = new URL(location.href);
    url.searchParams.set("slide", (deck().slides[api.index] || {}).file || "");
    location.href = url.toString(); // (the theme's CSS is read again)
  }

  // The footer's panel. At its top, what Apply changes: the whole presentation (presentation.json "footer") or only
  // this slide (data-footer-<slot> on its <section>, which goes with the slide when it is reused). A slide that sets
  // anything itself opens on "Only this slide", with Back to the presentation's.
  function openFooter(slot, anchor, wanted) {
    const api = editor();
    const el = api.el;
    const by = pop && pop.dataset.by; // (opened by an edge button: switching slots keeps that)
    close();
    const now = layers(slot);
    const scope = lone() ? "slide" : wanted || (ownFooter() ? "slide" : "presentation");
    const talkText = typeof (deck().footer || {})[slot] === "string" ? deck().footer[slot] : themed(slot);
    const input = tokenField(el, scope === "slide" ? now.text : talkText, `What the footer's ${SLOTS[slot]} says`);
    const apply = () => {
      const text = input.value;
      close();
      if (scope === "slide") { if (text !== now.text || now.from !== "slide") setSlideAttr("data-footer-" + slot, text); }
      else if (text !== talkText || (deck().footer || {})[slot] === undefined) setTalkSlot(slot, text);
    };
    enter = apply;
    const insert = (token) => {
      if (token === "logo") { input.value = "logo"; input.focus(); } else input.put(token);
    };
    const btn = (label, title, run, cls) => { const b = el("button", { type: "button", className: "ft-btn" + (cls ? " " + cls : ""), title }, label); b.addEventListener("click", run); return b; };
    const actions = [btn("Apply", "Use this text (Enter)", apply, "primary")];
    if (scope === "presentation") {
      if (now.from === "presentation" || (deck().footer || {})[slot] !== undefined) actions.push(btn("Reset to the theme's default", `The theme says "${themed(slot) || "(nothing)"}"`, () => { close(); setTalkSlot(slot, null); }));
      if (looks().editable) actions.push(btn("Use for the theme…", `Make this the default of the theme ${themeLabel()}, for every presentation in it`, () => { const text = input.value; close(); useForTheme(slot, text); }));
    } else if (ownFooter() && !lone()) {
      actions.push(btn("Back to the presentation's", "Take away everything this slide sets for its footer: its text and on or off", () => { close(); backToTalk(FOOTER_OWN); }));
    }
    // On or off for this slide: its layout decides, the slide may say otherwise.
    const said = slideAttr("data-footer"), layoutOn = layoutShows("footer");
    const slideRow = [];
    if (said === "none") slideRow.push(btn("Show the footer on this slide", "The footer is off on this slide; its layout shows it", () => { close(); setSlideAttr("data-footer", null); }));
    else if (said === "show") slideRow.push(btn("Leave it off, as the layout does", "This slide shows the footer though its layout leaves it off", () => { close(); setSlideAttr("data-footer", null); }));
    else if (!layoutOn) slideRow.push(btn("Show the footer on this slide", "This slide's layout leaves the footer off; show it here anyway", () => { close(); setSlideAttr("data-footer", "show"); }));
    else slideRow.push(btn("Hide the footer on this slide", "Leave the footer off this slide only (a full picture, say)", () => { close(); setSlideAttr("data-footer", "none"); }));
    // The three slots side by side: the panel switches between them in place, keeping the scope.
    const slots = el("div", { className: "ft-slots", role: "group" }, ...Object.entries(SLOTS).map(([key, name]) => {
      const b = btn(name[0].toUpperCase() + name.slice(1), `The footer's ${name}`, () => openFooter(key, anchor, scope), key === slot ? "on" : "");
      b.setAttribute("aria-pressed", String(key === slot));
      return b;
    }));
    slots.setAttribute("aria-label", "Which part of the footer");
    const note = scope === "slide"
      ? (lone() ? "Apply changes it on this slide; in a presentation it keeps this text." : "Apply changes it on this slide only. The slide keeps it when it is used in another presentation.")
      : "Apply changes it on every slide of this presentation; the theme and the slides stay as they are.";
    const why = said === null && !layoutOn ? "This slide's layout leaves the footer off." : said === "none" ? "Off on this slide." : said === "show" ? "Shown on this slide; its layout leaves it off." : "";
    pop = el("div", { className: "edit-ui ft-pop", role: "dialog" },
      el("div", { className: "ft-head" }, el("b", {}, "Footer"), slots, el("span", { className: "ft-chip ft-" + now.from, title: "Where this slide's text comes from" }, CHIP[now.from])),
      lone() ? el("span") : scopeSwitch(scope, (to) => openFooter(slot, anchor, to)),
      input,
      el("p", { className: "ft-note" }, note),
      el("div", { className: "ft-tokens" }, el("span", {}, "Insert:"), ...TOKENS.map(([label, token]) => {
        const b = btn(label, token === "logo" ? "The theme's logo, in place of text" : `${label}: filled in for each slide`, () => insert(token), "ft-token");
        b.addEventListener("mousedown", (event) => event.preventDefault()); // (the field keeps its cursor: the chip goes there)
        return b;
      })),
      el("div", { className: "ft-actions" }, ...actions),
      el("div", { className: "ft-slide" }, el("span", {}, why || "On this slide:"), ...slideRow));
    if (by) pop.dataset.by = by;
    place(anchor);
    input.focus();
    input.select();
  }

  // The header's panel (the section bar): the same choice at its top. The presentation turns it on or off for
  // every slide ("header": false); this slide may hide it, or show it where its layout leaves it off.
  function openHeader(anchor, wanted) {
    const api = editor();
    const el = api.el;
    const by = pop && pop.dataset.by;
    close();
    const said = slideAttr("data-header");
    const scope = lone() ? "slide" : wanted || (ownHeader() ? "slide" : "presentation");
    const talkOff = deck().header === false && !lone();
    const sections = (deck().chapters || []).length > 0;
    const layoutOn = layoutShows("header");
    const btn = (label, title, run) => { const b = el("button", { type: "button", className: "ft-btn", title }, label); b.addEventListener("click", () => { close(); run(); }); return b; };
    const setTalk = (value, message) => async () => {
      if (!(await api.settle())) return;
      try { await api.post("/api/settings", { deck: deck().name, set: { header: value } }); } catch (error) { api.toast("Not changed: " + error.message, true); return; }
      await window.SlideOutline.refresh(api.index, message);
    };
    const actions = [];
    if (scope === "presentation") {
      actions.push(talkOff
        ? btn("Turn it on for this presentation", "Every slide of this presentation shows the section bar again (where its layout shows it)", setTalk(null, "The section bar is on again in this presentation."))
        : btn("Turn it off for this presentation", "Every slide of this presentation, without the section bar", setTalk(false, "The section bar is off in this presentation (the theme's footer and look stay).")));
    } else {
      if (said === "none") actions.push(btn("Show it on this slide", "It is off on this slide; its layout shows it", () => setSlideAttr("data-header", null)));
      else if (said === "show") actions.push(btn("Leave it off, as the layout does", "This slide shows it though its layout leaves it off", () => setSlideAttr("data-header", null)));
      else if (!layoutOn) actions.push(btn("Show it on this slide", "This slide's layout leaves the section bar off; show it here anyway", () => setSlideAttr("data-header", "show")));
      else actions.push(btn("Hide it on this slide", "This slide only; it keeps this when it is used in another presentation", () => setSlideAttr("data-header", "none")));
      if (ownHeader() && !lone()) actions.push(btn("Back to the presentation's", "Take away what this slide says about its header", () => backToTalk(["data-header"])));
    }
    // Why there may be nothing to see at the top of the slide.
    const why = lone() ? "A slide on its own has no sections; in a presentation the bar names them."
      : talkOff ? "It is off for this whole presentation."
        : said === "none" ? "Off on this slide."
          : said !== "show" && !layoutOn ? "This slide's layout leaves the section bar off."
            : !sections ? "This presentation has no sections yet, so the bar is empty. Sections are made in the slide list."
              : "It names the presentation's sections and marks where this slide is. Sections are made in the slide list.";
    const chip = talkOff ? "Off in this presentation" : said === "none" ? "Off on this slide" : said === "show" ? "On, this slide only" : "This presentation";
    pop = el("div", { className: "edit-ui ft-pop", role: "dialog" },
      el("div", { className: "ft-head" }, el("b", {}, "Header: the section bar"), el("span", { className: "ft-chip " + (said !== null ? "ft-slide" : "ft-presentation") }, chip)),
      lone() ? el("span") : scopeSwitch(scope, (to) => openHeader(anchor, to)),
      el("p", { className: "ft-note" }, why),
      el("div", { className: "ft-actions" }, ...actions));
    if (by) pop.dataset.by = by;
    place(anchor);
  }

  // The two small groups at the slide's edges, "Header ✎ 👁" just above it and "Footer ✎ 👁"
  // just below, so one need not guess where to click (Benjamin, 2026-12-03; the eye 2026-12-04). They sit in the gap
  // between the bars and the slide when there is room for them, else just inside its edge.
  // Pointing at one outlines what it edits on the slide.
  let edges = null, framed = 0;
  const shown = () => { const api = editor(); return (api && api.slideShown && api.slideShown()) || document.querySelector(".reveal .slides section.present"); };
  function editFooter(anchor) {
    const span = shown() && shown().querySelector(".chrome-footer .footer-center");
    openFooter("center", anchor || (span && span.offsetParent ? span : edges && edges.foot));
  }
  function editHeader(anchor) {
    const bar = shown() && shown().querySelector(".chrome-chapters");
    openHeader(anchor || (bar && bar.offsetParent ? bar : edges && edges.head));
  }
  // Each edge (Benjamin, 2026-12-04): its name, a pen that opens its panel, and an eye that hides or shows it on
  // this slide (the slide's data-header / data-footer, "none" or "show" only where it differs from the layout,
  // as the Layout panel's Header and Footer ticks write it, so the two always agree). One Ctrl+Z each.
  const PEN = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10.5 2.5l3 3-8 8H2.5v-3z"/></svg>';
  const EYE = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5l11-11"/></svg>';
  // Whether this slide shows its header or footer: its own "show" or "none", else its layout's say.
  function slideShows(part) {
    const said = slideAttr("data-" + part);
    return said === "show" ? true : said === "none" ? false : layoutShows(part);
  }
  // Hide or show it on this slide, one step; nothing is written where the layout already says so.
  function toggleShown(part) {
    const on = !slideShows(part);
    close();
    setSlideAttr("data-" + part, on === layoutShows(part) ? null : on ? "show" : "none");
  }
  window.SlideTools.surface("edges", () => [["edit-header", "Header"], ["header-shown", "Header"], ["header-footer", "Footer"], ["footer-shown", "Footer"]].map(([id, edge]) => ({ id, path: [edge] })));
  const runTool = (id, anchor) => window.SlideTools.get(id).run(window.SlideTools.ctx(), anchor);
  function edgeButton(label, title, pens, which) {
    const part = which;
    const group = document.createElement("div");
    group.className = "ft-edge ft-edge-" + which;
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);
    const name = document.createElement("span");
    name.className = "ft-edge-label";
    name.textContent = label;
    const pen = document.createElement("button");
    pen.type = "button";
    pen.className = "ft-edge-pen";
    pen.title = title;
    pen.setAttribute("aria-label", "Edit " + part);
    pen.innerHTML = PEN;
    pen.addEventListener("click", (event) => {
      event.stopPropagation();
      const again = pop && pop.dataset.by === which;
      close();
      if (again) return; // a second press closes what the first opened
      runTool(pens, pen);
      if (pop) pop.dataset.by = which;
    });
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "ft-edge-eye";
    eye.addEventListener("click", (event) => { event.stopPropagation(); runTool(part + "-shown"); });
    for (const b of [pen, eye]) b.addEventListener("mousedown", (event) => event.preventDefault());
    group.append(name, pen, eye);
    group.addEventListener("pointerenter", () => root.classList.add("ft-hint-" + which));
    group.addEventListener("pointerleave", () => root.classList.remove("ft-hint-" + which));
    group.pen = pen;
    group.eye = eye;
    return group;
  }
  // The eye and the label as this slide has it now.
  function markShown(group, part) {
    const on = slideShows(part);
    if (group.classList.contains("off") === !on && group.eye.dataset.on === String(on)) return;
    group.classList.toggle("off", !on);
    group.eye.dataset.on = String(on);
    group.eye.innerHTML = on ? EYE : EYE_OFF;
    const tip = `${on ? "Hide" : "Show"} the ${part} on this slide`;
    group.eye.title = tip;
    group.eye.setAttribute("aria-label", tip);
    group.eye.setAttribute("aria-pressed", String(!on));
  }
  function placeEdges() {
    framed = 0;
    if (!edges) return;
    const section = shown();
    const visible = section && root.classList.contains("editing") && !root.classList.contains("presenting") && !root.classList.contains("handout-focus");
    // (the page: a slide made for a page of another shape and shown whole is a box inside it, theme/deck.js fit();
    // the header and the footer are the page's, and the page's box is the one .deck-chrome fills)
    const pageBox = visible && section.hasAttribute("data-deck-fit") ? section.querySelector(":scope > .deck-chrome") : null;
    const rect = visible ? (pageBox || section).getBoundingClientRect() : null;
    edges.layer.hidden = !rect || rect.width < 120;
    if (edges.layer.hidden) return;
    const bottomOf = (selector) => { const e = document.querySelector(selector); const r = e && e.offsetParent !== null ? e.getBoundingClientRect() : null; return r && r.height ? r.bottom : 0; };
    const ceiling = Math.max(bottomOf(".edit-bar"), bottomOf(".edit-context"));
    const notes = document.querySelector(".edit-notes");
    const floor = notes && notes.offsetParent !== null && notes.getBoundingClientRect().height ? notes.getBoundingClientRect().top : innerHeight;
    const H = edges.head.offsetHeight || 18; // the buttons' height (44 by touch, as every control)
    const fitsAbove = rect.top - ceiling >= H + 1, fitsBelow = floor - rect.bottom >= H + 1;
    // Where the header's does not fit above (by touch, the gap is smaller than the button), it goes
    // below beside the footer's when there is room there, rather than over the slide.
    const headBelow = !fitsAbove && fitsBelow;
    // (Over the slide it stands on the bottom line of the row there, beside the slide's name, which grows upward: editor.js.)
    const above = fitsAbove ? rect.top - H - 1 : headBelow ? rect.bottom + 1 : rect.top + 2;
    const below = fitsBelow ? rect.bottom + 1 : rect.bottom - H - 2;
    Object.assign(edges.foot.style, { left: rect.left + "px", top: Math.round(below) + "px" });
    Object.assign(edges.head.style, { left: (headBelow ? rect.left + edges.foot.offsetWidth + 8 : rect.left) + "px", top: Math.round(above) + "px" });
    // Where the slide is: at the right end of the footer's row, in what room the buttons at its left leave.
    const taken = edges.foot.offsetWidth + (headBelow ? edges.head.offsetWidth + 8 : 0) + 12;
    stored.draw(edges.place, rect.width - taken);
    edges.place.hidden = edges.place.hidden || !fitsBelow || rect.width - taken < 60 || edges.place.offsetWidth > rect.width - taken;
    Object.assign(edges.place.style, { right: Math.round(document.documentElement.clientWidth - rect.right) + "px", top: Math.round(below) + "px" });
    // The slide's size where it is not the page's (workspace.js slideFit): a chip at the right end of the header's row.
    const fitted = window.SlideWorkspace && window.SlideWorkspace.fitSaid ? window.SlideWorkspace.fitSaid() : "";
    edges.fit.hidden = !fitted || lone();
    if (!edges.fit.hidden) {
      // In the band over the slide, at the slide's own corner, when that band has the room; else in the header's row,
      // in what room the header's button leaves (short of it only the shapes, "16:9 on a 4:5 page"; with none, no chip).
      const tall = edges.fit.offsetHeight || H; // (taller by touch: phone.css)
      const own = section.getBoundingClientRect(), band = !!pageBox && own.top - rect.top >= tall + 4;
      const room = band ? own.width : fitsAbove ? rect.width - (headBelow ? 0 : edges.head.offsetWidth + 8) - 8 : 0;
      for (const words of [fitted, fitted.split(" · ")[0]]) {
        if (edges.fit.firstChild.textContent !== words) edges.fit.firstChild.textContent = words;
        if (edges.fit.offsetWidth <= room) break;
      }
      if (edges.fit.offsetWidth > room) edges.fit.hidden = true;
      Object.assign(edges.fit.style, { right: Math.round(document.documentElement.clientWidth - (band ? own.right : rect.right)) + "px", top: Math.round(band ? own.top - tall - 3 : rect.top - tall - 1) + "px" });
    }
    edges.head.classList.toggle("inside", !fitsAbove && !headBelow);
    edges.foot.classList.toggle("inside", !fitsBelow);
    // A small mark on the button when this slide sets its own footer or header (it travels with the slide).
    const own = { foot: !lone() && ownFooter(), head: !lone() && ownHeader() };
    for (const [which, part] of [["foot", "footer"], ["head", "header"]]) {
      const b = edges[which];
      markShown(b, part);
      if (b.classList.contains("own") === own[which]) continue;
      b.classList.toggle("own", own[which]);
      b.pen.title = own[which] ? `Edit the ${part}: this slide has its own ${part}, which goes with it into other presentations`
        : which === "foot" ? "Edit the footer: what its left, middle and right say in this presentation" : "Edit the header: the section bar at the top of the slide";
    }
  }
  // ---------------------------------------------------------------- where the slide is (Benjamin, 2026-12-28)
  // Under the slide, at its right end: the slide's folder and its id ("Diagrams / cocoa-hub"; one in no folder only
  // its id), quiet, the whole path its tooltip. A click opens a menu of the Slide menu's own tools (tools/slide.js):
  // Move to folder… (core/folders.js: the picker the library page uses), Copy the path, Show in the library. A folder
  // that is a presentation's own (named by its id) reads by that presentation's title, as everywhere.
  const stored = {
    known: null, readonly: false, asked: null,
    file: () => { const api = window.SlideEditor && window.SlideEditor.host; return (api && api.slideFile && api.slideFile()) || ""; },
    // (the presentations' titles, and whether this library may be changed: read once, and again after a move)
    read() {
      stored.asked = Promise.all([window.SlideCore.folders(), window.SlideCore.get("/api/presentations").catch(() => ({}))]).then(([folders, answer]) => {
        const lib = answer.library || {};
        stored.readonly = !!(lib.readonly || (lib.shared && lib.shared.readonly));
        stored.known = folders.names(answer.presentations || []);
        scheduleEdges();
      }, () => {});
      return stored.asked;
    },
    at: () => (window.SlideFolders ? window.SlideFolders.place(stored.file(), stored.known) : null),
    canMove: () => !!stored.file() && !stored.readonly && !!window.SLIDE_BASE,
    async move() {
      const api = editor(), file = stored.file();
      if (!file) return;
      if (stored.readonly) { api.toast("This library is read only for you: you can copy from it into your own", true); return; }
      if (!(await api.settle())) return;
      const folders = await window.SlideCore.folders();
      try {
        const answer = await folders.move([{ slide: file, id: (deck().slides.find((x) => x.file === file) || {}).id }]);
        if (!answer) return;
        const to = (answer.files || [])[0];
        if (to && to !== file) {
          deck().slides.forEach((x) => { if (x.file === file) x.assets = to.replace(/\/slide\.html$/, ""); });
          api.follow({ [file]: to });
          document.querySelectorAll(".ws-row").forEach((row) => { if (row.dataset.slide === file) { row.dataset.slide = to; row.title = to; } });
        }
        await stored.read();
        api.toast(answer.said);
      } catch (error) { api.toast("Not moved: " + error.message, true); }
    },
    async copyPath() {
      const at = stored.at();
      if (!at) return;
      try { await navigator.clipboard.writeText(at.path); editor().toast(`Copied ${at.path}`); } catch (error) { editor().toast(at.path); }
    },
    // The library page's Slides tab at this slide's folder, the slide selected there.
    showInLibrary() {
      const at = stored.at();
      if (at) location.href = `${window.SlideCore.urls.library()}#slides?folder=${encodeURIComponent(at.folder || "-")}&slide=${encodeURIComponent(at.id)}`;
    },
    menu(anchor) {
      const tools = window.SlideTools, c = tools.ctx();
      const entries = ["move-to-folder", "copy-path", "show-in-library"].map((id) => tools.get(id)).filter((t) => { const st = t.state ? t.state(c) : {}; return st && st.enabled !== false; })
        .map((t) => ({ id: t.id, label: t.name + (t.id === "move-to-folder" ? "…" : ""), icon: t.icon, tip: t.tip, run: () => t.run(c, anchor) }));
      window.SlideToolbar.openMenu(anchor, entries);
    },
    // The button's words: the folder cut in its middle when it is long, the id always whole.
    draw(button, room) {
      const at = stored.at();
      button.hidden = !at || !at.id;
      if (button.hidden) return;
      const key = at.words + "|" + stored.readonly + "|" + Math.floor(room);
      if (button.dataset.key === key) return;
      button.dataset.key = key;
      const folder = at.label ? el("span", { className: "ft-place-folder" }, at.label) : null;
      button.replaceChildren(...(folder ? [folder, el("span", { className: "ft-place-sep" }, "/")] : []), el("span", { className: "ft-place-id" }, at.id));
      button.title = `Where this slide is kept: ${at.path}\n${at.folder ? "In the folder " + at.label : "In no folder"}. Click to ${stored.canMove() ? "move it, " : ""}copy its path or show it in the library.`;
      button.setAttribute("aria-label", `The slide's place: ${at.label ? at.label + ", " : ""}${at.id}`);
      // (a long folder name gives way from its middle, a few letters at a time, until the line fits its room)
      for (let keep = at.label.length - 1; folder && button.offsetWidth > room && keep >= 2; keep -= 1) {
        const head = Math.ceil(keep / 2);
        folder.textContent = at.label.slice(0, head).trimEnd() + "…" + at.label.slice(at.label.length - (keep - head)).trimStart();
      }
    },
  };
  const el = (tag, props, ...kids) => window.SlideCore.h(tag, props, ...kids);
  const scheduleEdges = () => { if (!framed) framed = requestAnimationFrame(placeEdges); };
  function startEdges() {
    const layer = document.createElement("div");
    layer.className = "edit-ui ft-edges";
    const head = edgeButton("Header", "Edit the header: the section bar at the top of the slide", "edit-header", "header");
    const foot = edgeButton("Footer", "Edit the footer: what its left, middle and right say in this presentation", "header-footer", "footer");
    const where = document.createElement("button");
    where.type = "button";
    where.className = "ft-place";
    where.hidden = true;
    where.setAttribute("aria-haspopup", "menu");
    where.addEventListener("click", () => stored.menu(where));
    // "16:9 on a 4:5 page · shown whole": opens Slide size… (Slide menu), where the choice is made.
    const fit = document.createElement("button");
    fit.type = "button";
    fit.className = "ft-place ft-fit";
    fit.hidden = true;
    fit.title = "This slide was made for a page of another shape than this presentation's. Click to choose how it is shown here";
    fit.append(document.createElement("span"), " ▾");
    fit.addEventListener("click", () => { if (window.SlideWorkspace && window.SlideWorkspace.slideFit) window.SlideWorkspace.slideFit(); });
    layer.append(head, foot, where, fit);
    document.body.append(layer);
    edges = { layer, head, foot, place: where, fit };
    stored.read();
    const api = editor();
    if (api && api.onRefresh) api.onRefresh(scheduleEdges);
    if (window.Reveal) { window.Reveal.on("slidechanged", scheduleEdges); window.Reveal.on("resize", scheduleEdges); }
    addEventListener("resize", scheduleEdges);
    document.addEventListener("edit-name-placed", scheduleEdges); // (the row over the slide laid out: editor.js placeName)
    new MutationObserver(scheduleEdges).observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    // The slide's box moves when the panels beside it open, close or are dragged wider.
    const box = document.querySelector("body > .reveal");
    if (box && window.ResizeObserver) new ResizeObserver(scheduleEdges).observe(box);
    scheduleEdges();
  }

  // The clicks: a footer slot or the section bar of the slide being edited, before the editor
  // takes the click as one on the slide (and before the bar's own links go anywhere).
  function hit(event) {
    if (!root.classList.contains("editing") || event.button > 0) return null;
    const target = event.target instanceof Element ? event.target : null;
    const slide = target && target.closest(".reveal .slides section.present");
    if (!slide) return null;
    const slot = target.closest(".chrome-footer > span");
    if (slot) return { kind: "footer", slot: slot.className.match(/footer-(left|center|right)/)?.[1], anchor: slot };
    const bar = target.closest(".chrome-chapters");
    if (bar) return { kind: "header", anchor: bar };
    return null;
  }
  function start() {
    startEdges();
    for (const type of ["pointerdown", "mousedown", "click", "dblclick"]) {
      document.addEventListener(type, (event) => {
        const found = hit(event);
        if (!found) return;
        event.preventDefault();
        event.stopPropagation();
        if (type !== "click") return;
        if (found.kind === "footer" && found.slot) openFooter(found.slot, found.anchor);
        else if (found.kind === "header") openHeader(found.anchor);
      }, true);
    }
    // A slot this slide sets itself says so on hover.
    document.addEventListener("pointerover", (event) => {
      const found = hit(event);
      if (!found || !found.anchor || found.anchor.title) return;
      found.anchor.title = found.kind === "header" ? "The section bar: click to hide it on this slide or turn it off"
        : found.anchor.hasAttribute("data-own") ? "This slide's own footer text: click to change it"
          : lone() ? "Footer: click to change it on this slide or for the theme" : "Footer: click to change what it says in this presentation";
    }, true);
    // Keys in the panel are the panel's (before the editor's own shortcuts, which listen on the
    // document): Enter applies, Esc closes it and changes nothing, the rest types in the field.
    window.addEventListener("keydown", (event) => {
      if (!pop) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (!pop.contains(event.target)) return;
      event.stopPropagation();
      if (event.key === "Enter" && event.target.closest(".ft-text")) { event.preventDefault(); if (enter) enter(); }
    }, true);
  }

  // For the menus (Insert → Header and footer…): editFooter() opens the panel as
  // the buttons at the slide's edges do.
  window.SlideFooter = { start, open: openFooter, close, isOpen: () => !!pop, editFooter: () => editFooter(),
    // For the edges' tools (tools/slide.js).
    editHeader: () => editHeader(), slideShows, toggleShown,
    // Where the slide is kept, and moving it (the Slide menu's tools and the line under the slide).
    place: stored };
})();
