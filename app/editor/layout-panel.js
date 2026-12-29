// layout-panel.js: the Layout panel (the rail's Layout button). It has two views, one job at a time (Benjamin, 2026-12-22).
// This file is the first, choosing a layout: the tiles (core/picker.js, as the Themes panel and the library page: a look on
// hover, a click takes it, Rename… and Delete… on a tile of one's own), the switches of the slide's layout, one line when the
// slide's areas are not as its layout has them (Reset, or Apply when the library's is newer), Edit layout… and All layouts….
// Nothing here changes areas. The second view, the layout editor, is layout-edit.js; how the library keeps what is edited
// there (Save changes to X, Save as new layout…, the slides using it updated or left) is here too.
(() => {
  const core = window.SlideCore;
  const root = document.documentElement;
  const h = core.h;
  const internal = () => window.SlideEditor.internal;
  const host = () => window.SlideEditor.host;
  const looks = () => window.SLIDE_LOOKS || { layouts: [] };
  const toast = (text, bad) => internal().toast(text, bad);
  const edit = window.SlideLayoutEdit; // (layout-edit.js, loaded just before: panel.js)
  const { read, fractions, fracOf, pxOf, write4, hasBoxes, shows, layoutShows, slotOf, lookOf, label, isOpen } = edit;

  // ---------------------------------------------------------------- this slide's copy against the layout's
  // What the layout gives an area (editor.js relaid's attrs): a proportional box, a positioned layout's px box, or nothing.
  function expected(slide, area) {
    const slot = slotOf(slide.look, area.name);
    if (slot && Array.isArray(slot.box)) return { box: write4(slot.box) };
    if (slide.look && slide.look.positioned && slot && "x" in slot) return { style: `left:${slot.x}px; top:${slot.y}px; width:${slot.w}px; height:${slot.h}px` };
    return {};
  }
  function ownCopy(slide) {
    if (!slide || !slide.look) return false;
    const names = (slide.look.slots || []);
    if (names.length && (names.length !== slide.areas.length || slide.areas.some((a) => !names.includes(a.name)))) return true;
    if (["header", "footer"].some((part) => shows(slide, part) !== layoutShows(slide.look, part))) return true;
    return slide.areas.some((a) => {
      // (Two columns' own switch, tools/slide.js columns-flow, is no change of the layout)
      if (a.continues !== (((slide.look && slide.look.continues) || {})[a.name] || "") && !(slide.name === "two-col" && a.name === "2" && a.continues === "3")) return true;
      const want = expected(slide, a), box = a.el.getAttribute("data-box");
      if (want.box) return !box || write4(fracOf(a.el) || []) !== want.box;
      if (box) return true;
      const px = pxOf(a.el);
      if (want.style) { const s = slotOf(slide.look, a.name); return !px || px.x !== s.x || px.y !== s.y || px.w !== s.w || px.h !== s.h; }
      return !!px;
    });
  }

  // ---------------------------------------------------------------- the library
  async function postRaw(path, body) {
    const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let answer = {};
    try { answer = await response.json(); } catch (error) { /* said below */ }
    return { ok: response.ok && !answer.error, answer };
  }
  async function reloadLooks() {
    try { window.SLIDE_LOOKS = await core.get("/api/looks"); internal().setLooks(window.SLIDE_LOOKS); } catch (error) { /* the old lists */ }
    try { const pipe = new BroadcastChannel("slide-deck-looks"); pipe.postMessage("changed"); pipe.close(); } catch (error) { /* no other tab */ }
  }
  // The layout's data as the draft (or this slide) has it: its areas (boxes when the slide has them, else the layout's),
  // in the order of their numbers, what a new slide has in each, and the header and footer as shown here.
  function dataFrom(slide, base, allBoxes) {
    const boxes = allBoxes || hasBoxes(slide) ? fractions(slide) : null;
    const old = (base.slots || []);
    const slots = slide.areas.map((a, k) => [a, k]).sort((p, q) => p[0].name - q[0].name).map(([a, k]) => {
      // (a draft says itself what a new slide has in each: its areas may be split, or their order changed)
      const slot = edit.draft() ? (edit.defaultOf(a) ? { default: edit.defaultOf(a) } : {}) : { ...(old.find((s) => s.name === a.name) || {}) };
      delete slot.name;
      if (a.continues) slot.continues = Number(a.continues); else delete slot.continues;
      if (boxes) { slot.box = boxes[k]; for (const n of ["x", "y", "w", "h"]) delete slot[n]; }
      return slot;
    });
    return { ...base, slots, header: shows(slide, "header") ? (typeof base.header === "object" ? base.header : true) : false, footer: shows(slide, "footer") ? (typeof base.footer === "object" ? base.footer : true) : false };
  }
  // A built-in layout comes with the tool and is not changed directly (Benjamin, 2026-12-03): a tile's copy icon
  // makes "<name> (copy)" in the library, and Save as new layout… keeps a slide's changes to one as a new layout.
  const builtIn = (name) => (lookOf(name) || {}).source === "built-in";
  function copyLabel(name) {
    return core.freeName(`${label(name)} (copy)`, (looks().layouts || []).map((l) => label(l.name)), (n) => `${label(name)} (copy ${n})`);
  }
  // From the pen: a plain copy of `name` (no slide's areas), opened in the layout editor.
  async function copyLayout(name) {
    if (looks().editable === false) { toast(`${label(name)} is built in, and this library is read only here: layouts are copied and changed in a library of your own.`, true); return; }
    const text = copyLabel(name), to = window.SlideLookForms.fileName(looks(), text, "layout");
    const sent = await postRaw("/api/look/duplicate", { kind: "layout", name, to, label: text });
    if (!sent.ok) { toast("The copy was not made: " + (sent.answer.error || "the library said no"), true); return; }
    await reloadLooks();
    edit.start(sent.answer.name || to);
  }
  // What the library has now of layout `n` given to this slide, when it has that layout or was edited on it: one step.
  function give(n, mine) {
    edit.stop(false);
    if (mine) { if (host().layoutNow() === n) internal().applyLayout(n); else host().setLayout(n); }
    draw();
  }
  // Save as new layout… of the layout editor, and the Layout menu's Save this slide's arrangement as a layout….
  async function saveAsNew() {
    const slide = read();
    if (!slide || !(await internal().settle())) return;
    if (!slide.areas.length) { toast("This slide has no layout areas to save: what is on it is placed by hand. Choose a layout with areas first (Plain, say).", true); return; }
    const names = looks().layouts || [];
    const now = edit.draft(), mine = !now || now.mine;
    const byHand = now ? 0 : [...slide.sec.children].filter((c) => !c.hasAttribute("data-area") && /position\s*:\s*absolute/.test(c.getAttribute("style") || "")).length;
    const answer = await core.ask({ title: "Save as a layout", text: [mine ? "A layout of your own with these areas. This slide takes it; the others keep theirs." : "A layout of your own with these areas.",
      ...(byHand ? [`${byHand === 1 ? "One thing on the slide is placed by hand (Manual) and is" : `${byHand} things on the slide are placed by hand (Manual) and are`} not part of the layout.`] : [])],
      fields: [{ name: "label", label: "Name", value: core.freeName(`${label(slide.name)} (mine)`, names.map((l) => label(l.name)), " "), hint: "As the Layout menu will show it. The name of a layout of yours overwrites it, after a question." }], action: "Save",
      check: (v) => { const same = v.label && window.SlideLookForms.taken(names, v.label); return !v.label ? "Give it a name." : v.label.length > 60 ? "At most 60 letters." : same && same.source !== "library" ? `${label(same.name)} is a built-in layout. Choose another name.` : ""; } });
    if (!answer) return;
    // (a name another one has: that layout is overwritten, after a question of its own)
    const same = window.SlideLookForms.taken(looks().layouts, answer.label);
    if (same) { await saveInto(same.name); return; }
    const to = window.SlideLookForms.fileName(looks(), answer.label, "layout");
    // A copy first (its CSS follows the original's), then this slide's areas, each with a box of its own.
    let sent = await postRaw("/api/look/duplicate", { kind: "layout", name: slide.name, to, label: answer.label });
    if (!sent.ok) { toast("Not saved: " + (sent.answer.error || "the library said no"), true); return; }
    const made = sent.answer.name || to;
    let base;
    try { base = (await core.get(`/api/look?kind=layout&name=${encodeURIComponent(made)}`)).data || {}; } catch (error) { base = { name: made, label: answer.label }; }
    sent = await postRaw("/api/look/save", { kind: "layout", name: made, data: { ...dataFrom(slide, base, true), label: answer.label } });
    if (!sent.ok) { toast("Not saved: " + (sent.answer.error || "the library said no"), true); return; }
    await reloadLooks();
    give(made, mine);
    toast(`Saved the layout ${answer.label}${mine ? "; this slide has it now" : ""}.`);
  }
  // Back to the layout as the library has it: areas changed on this slide alone, or taken before the library's changed.
  function resetToLayout() {
    const slide = read();
    if (slide) internal().applyLayout(slide.name);
  }
  async function resetBuiltIn(name) {
    if (!(await core.ask({ title: `Back to the tool's own ${label(name)}?`, text: "This library's changed copy is thrown away and the tool's own layout is used again. The library's history keeps the copy.", action: "Use the tool's own" }))) return;
    const sent = await postRaw("/api/look/reset", { kind: "layout", name });
    if (!sent.ok) { toast("Not reset: " + (sent.answer.error || "the library said no"), true); return; }
    await reloadLooks();
    give(name, (edit.draft() || {}).mine);
    toast(`${label(name)} is the tool's own again.`);
  }
  // Rename… and Delete… of a layout of the library's own (core/looks-forms.js, shared with the library page).
  async function renameLayout(name) {
    const done = await window.SlideLookForms.renameLayout(lookOf(name), looks().layouts, toast);
    if (done) { await reloadLooks(); draw(); }
    return done;
  }
  async function deleteLayout(name) {
    if (!(await internal().settle())) return;
    const users = await window.SlideLookForms.deleteLayout(lookOf(name), toast);
    if (users === null) return;
    await reloadLooks();
    await edit.stop(false);
    // (what this page drew in it is drawn again as a plain slide)
    if (users || internal().layoutNow() === name) setTimeout(() => location.reload(), 900); else { internal().preview(internal().text()); draw(); }
  }
  // Apply to all slides using it…: the list first (a dialog with a tick for each), then one commit for all.
  async function applyToAll() {
    const slide = read();
    if (!slide || !(await internal().settle())) return;
    const name = slide.name;
    const listed = await postRaw("/api/look/apply", { kind: "layout", name, dry: true });
    if (!listed.ok) { toast("Not applied: " + (listed.answer.error || "the library said no"), true); return; }
    const slides = listed.answer.slides || [];
    if (!slides.length) { toast(`Every slide in ${label(name)} has the layout as the library has it.`); return; }
    const files = await chooseSlides(slides, { title: `Apply ${label(name)} to the slides using it?`,
      text: "These slides have an older copy of its areas. Each gets the layout's areas as the library has them, its things in the area of the same number; what they changed on their own is lost (the History panel can restore it).",
      action: (k) => `Apply to ${k} slide${k === 1 ? "" : "s"}` });
    if (!files || !files.length) return;
    const n = await applyTo(name, files);
    if (n === null) return;
    toast(`Applied ${label(name)} to ${n} slide${n === 1 ? "" : "s"}: one version in the History panel, which can restore them.`);
    draw();
  }
  // The library's layout given to `files` (one version), those open here shown so: how many changed, or null when it failed.
  async function applyTo(name, files) {
    const sent = await postRaw("/api/look/apply", { kind: "layout", name, files });
    if (!sent.ok) { toast("Not applied: " + (sent.answer.error || "the library said no"), true); return null; }
    const texts = sent.answer.texts || {};
    for (const [file, text] of Object.entries(texts)) internal().fromDisk(file, text);
    return Object.keys(texts).length;
  }
  // A list of slides with a tick each (all ticked), the question's title and words, and the button's words for k ticked.
  function chooseSlides(slides, say) {
    return new Promise((resolve) => {
      const ticks = slides.map((s) => h("input", { type: "checkbox", checked: true, value: s.file }));
      const list = h("ul", { className: "lp-apply-list" }, ...slides.map((s, k) => h("li", {}, h("label", {}, ticks[k], " ", h("b", {}, s.title || s.file), s.title ? h("small", {}, " " + s.file) : null))));
      const go = h("button", { type: "submit", className: "primary", value: "apply" }, say.action(slides.length));
      const sync = () => { const n = ticks.filter((t) => t.checked).length; go.textContent = say.action(n); go.disabled = !n; };
      ticks.forEach((t) => t.addEventListener("change", sync));
      const dialog = h("dialog", { className: "core-ask lp-apply" },
        h("form", { method: "dialog" },
          h("h3", {}, say.title),
          h("p", {}, say.text),
          list,
          h("div", { className: "core-ask-buttons" }, h("button", { type: "submit", value: "cancel" }, "Cancel"), go)));
      document.body.append(dialog);
      dialog.addEventListener("close", () => {
        const files = dialog.returnValue === "apply" ? ticks.filter((t) => t.checked).map((t) => t.value) : null;
        dialog.remove();
        resolve(files);
      });
      dialog.showModal();
      go.focus();
    });
  }

  // Save changes to X, and Save as new layout… given the name of a layout of one's own: the library's takes these areas,
  // this slide with it, and the other slides in it are updated or left, asked in the one question.
  async function saveInto(n) {
    const slide = read();
    if (!slide || !(await internal().settle())) return;
    const now = edit.draft(), its = !now || now.mine, whose = now ? "these" : "this slide's", mine = its ? host().slideFile() : "", own = n === slide.name;
    const others = ((lookOf(n) || {}).used || []).filter((f) => f !== mine), k = others.length, slides = `${k} ${mine && own ? "other " : ""}slide${k === 1 ? "" : "s"}`;
    const text = [`${label(n)} in your library takes ${whose} areas and whether the header and footer show.${own && !now && slide.outdated ? " It was changed after this slide took it, and those changes are replaced." : ""} The library's history keeps the old one.`];
    if (k) text.push(`${slides} use${k === 1 ? "s" : ""} it. Updated, ${k === 1 ? "its things move" : "their things move"} into the new areas, and areas changed on ${k === 1 ? "that slide" : "those slides"} alone are lost. Left as ${k === 1 ? "it is, it shows" : "they are, they show"} a dot.`);
    const title = own ? `Save changes to ${label(n)}?` : `Overwrite ${label(n)} with ${whose} areas?`, verb = own ? "Save" : "Overwrite";
    const answer = await core.ask(k ? { title, text, wide: true, choices: [{ key: "save", label: `${verb}, leave the slides`, safe: true }, { key: "all", label: `${verb} and update ${k} slide${k === 1 ? "" : "s"}` }] } : { title, text, action: verb });
    if (!answer) return;
    let base;
    try { base = (await core.get(`/api/look?kind=layout&name=${encodeURIComponent(n)}`)).data || {}; } catch (error) { toast("Not saved: " + error.message, true); return; }
    const sent = await postRaw("/api/look/save", { kind: "layout", name: n, data: { ...dataFrom(slide, base, !own), label: base.label || label(n) } });
    if (!sent.ok) { toast("Not saved: " + (sent.answer.error || "the library said no"), true); return; }
    await reloadLooks();
    const updated = answer === "all" ? await applyTo(n, others) : 0;
    give(n, its);
    if (updated === null) return;
    toast(`Saved ${label(n)}${updated ? ` and updated ${updated} slide${updated === 1 ? "" : "s"}` : ""}.`);
  }

  // ---------------------------------------------------------------- choosing a layout
  const link = (text, tip, run, cls = "sp-reset") => { const b = h("button", { type: "button", className: cls, title: tip }, text); b.addEventListener("click", run); return b; };
  // A tile clicked: that layout, always (Benjamin): another one taken (its things in the area of the same number), this
  // slide's own one again when it was changed (back to it as the library has it); one Ctrl+Z either way.
  function take(n, name, changed) {
    peekShown = null;
    root.classList.remove("sp-looking");
    if (n !== name) { host().setLayout(n); return; }
    if (changed) resetToLayout(); else internal().preview(internal().text());
  }
  // Pointing at a tile: this slide's own things drawn in that layout, for a look (nothing saved, no step); null puts it back.
  let peekShown = null, peeking = false;
  function peek(n, name) {
    if (edit.draft()) return;
    if (n === peekShown) return;
    peekShown = n;
    root.classList.toggle("sp-looking", !!n);
    peeking = true;
    try { internal().preview(n ? internal().layoutText(n, n === name) : internal().text()); } catch (error) { /* the slide as it is */ } finally { peeking = false; }
  }
  let body = null;
  function draw(into) {
    if (into) body = into; // (handed over before the panel puts it in the page)
    if (edit.draft()) { edit.draw(into); return; }
    if (!body || (!into && !body.isConnected)) return;
    const slide = read();
    if (!slide) { body.replaceChildren(h("p", { className: "sp-note" }, "This slide is not one <section>, so it has no layout.")); return; }
    const name = slide.name, old = slide.outdated, own = !old && ownCopy(slide);
    const top = h("div", { className: "lp-top" }), names = host().layouts();
    window.SlidePanel.picker(top, {
      kind: "layout", noun: "layouts", current: name, outdated: old, thisGroup: false, searchBox: names.length > 12,
      items: names.map((n) => { const l = lookOf(n) || {}; return { name: n, label: label(n), source: l.source || "built-in", used: (l.used || []).length, pic: () => window.SlidePicker.layoutPicture(l) }; }),
      apply: (n) => take(n, name, own || old),
      preview: (n) => peek(n, name),
      edit: (n) => edit.start(n),
      copy: (n) => copyLayout(n),
      actions: (n) => ((lookOf(n) || {}).source !== "library" || looks().editable === false ? null : [{ label: "Rename…", run: () => renameLayout(n) }, { label: "Delete…", run: () => deleteLayout(n) }]),
    });
    // What belongs to the slide's layout: its own switches (Two columns'; tools/slide.js), the header and the footer.
    const ctx = window.SlideTools.ctx();
    const switches = window.SlideSlideTools.LAYOUT_SWITCHES.map((id) => [window.SlideTools.get(id), window.SlideTools.state(id, ctx)]).filter(([, now]) => now).map(([tool, now]) => {
      const box = h("input", { type: "checkbox", checked: !!now.on });
      box.dataset.tool = tool.id;
      box.addEventListener("change", () => tool.run(window.SlideTools.ctx()));
      return h("label", { className: "lp-tick", title: now.tip || tool.name }, box, " " + tool.name);
    });
    const users = ((slide.look && slide.look.used) || []).length;
    const note = old ? h("p", { className: "sp-changed-note" }, h("span", {}, "The layout has changed since this slide took it."), link("Apply", "This slide takes the layout as it is now", resetToLayout),
      users > 1 && looks().editable !== false ? link("Apply to all…", "Every slide with an older copy, listed first", applyToAll) : null)
      : own ? h("p", { className: "sp-changed-note" }, h("span", {}, "This slide differs from the layout."), link("Reset", "The areas as the layout has them", resetToLayout)) : null;
    // The legend of Outlines (overlay.js draws them on the slide; the same on and off as Shift+F9 and the bar's button):
    // the switch, Details, what the three looks mean and how many things are placed each way.
    if (window.SlideOverlay) window.SlideOverlay.redraw(); // (it learns here that this panel is open, and turns on)
    const kinds = window.SlideOverlay ? window.SlideOverlay.kinds() : [], hand = kinds.filter((one) => one.hand);
    const held = new Set(kinds.filter((one) => !one.hand).map((one) => one.el.getAttribute("data-in-area")));
    const empty = slide.areas.filter((a) => !held.has(a.name)).length;
    const show = h("input", { type: "checkbox", checked: !!window.SlideOverlay && window.SlideOverlay.on() });
    show.dataset.tool = "layout-overlay";
    show.addEventListener("change", () => { if (window.SlideOverlay) window.SlideOverlay.setOutlines(show.checked); });
    const more = h("input", { type: "checkbox", checked: !!window.SlideOverlay && window.SlideOverlay.details(), disabled: !show.checked });
    more.dataset.tool = "outline-details";
    more.addEventListener("change", () => { if (window.SlideOverlay) window.SlideOverlay.setDetails(more.checked); });
    const key = (cls, words, count, extra) => h("li", {}, h("i", { className: "lp-key " + cls, "aria-hidden": "true" }), h("span", {}, words), h("b", {}, count), extra || null);
    const pick = hand.length ? link("Select", "Select the things placed by hand: the Auto button under them puts them back in the layout", () => host().selectThese(hand.map((one) => one.el))) : null;
    const legend = h("div", { className: "lp-legend" + (show.checked ? "" : " off") },
      h("label", { className: "lp-tick", title: `Outlines on the slide: what the layout places, what is placed by hand, the layout's areas, and the padding of the thing pointed at. On while this panel is open; ${core.keys.label("editor.layout-overlay")} turns them on and off anywhere. Only in the editor, never when presenting.` }, show, " Show outlines"),
      h("label", { className: "lp-tick", title: "Also every element's box with its name, the elements inside a thing, and the lines of the text" }, more, " Details: element names and text lines"),
      h("ul", {}, key("auto", "Placed by the layout", String(kinds.length - hand.length)), key("hand", "Placed by hand", String(hand.length), pick),
        key("area", "Layout areas", String(slide.areas.length) + (empty ? ` (${empty} empty)` : ""))),
      h("p", { className: "lp-order", title: "Each thing's number is its place in the order the slide's things are drawn in, as the Layers panel has them: 1 is at the back. A thing placed by hand has a pin before its number." }, "Numbers: drawing order, higher is on top"));
    const all = link("All layouts…", "The library page's Layouts", () => { location.href = core.urls.library("layouts"); }, "sp-reset lp-all");
    body.replaceChildren(...[top, h("div", { className: "lp-switches" }, ...switches, edit.ticks(slide, "on this slide")), note, legend,
      h("div", { className: "lp-end" }, link("Edit layout…", "Its areas, on the slide", () => edit.start(), "lp-btn lp-edit"), all)].filter(Boolean));
  }

  function start() {
    if (!window.SlidePanel || !window.SlidePanel.add) return;
    window.SlidePanel.add("layout", { label: "Layout", icon: "layout", tip: "Layout: where this slide's things go", head: () => edit.head(), draw: (into) => { draw(into); edit.later(); } });
    edit.begin({ saveInto, saveAsNew, resetBuiltIn, post: postRaw, reload: reloadLooks, redraw: () => draw(), differs: () => { const now = edit.draft(), slide = read(internal().text(), true); return !!(now && now.mine && slide && !slide.outdated && ownCopy(slide)); } });
    // (a look at a tile is drawn without a step: the panel is not drawn again under the pointer for it)
    if (internal().onRefresh) internal().onRefresh(() => {
      if (edit.dragging() || peeking) return;
      if (peekShown && !root.classList.contains("sp-looking")) peekShown = null;
      if (edit.draft()) { if (!edit.showing()) edit.refresh(); return; }
      if (isOpen()) draw();
      edit.later();
    });
    if (window.Reveal) window.Reveal.on("slidechanged", () => { peekShown = null; root.classList.remove("sp-looking"); });
  }
  start();

  window.SlideLayoutPanel = { setContinues: edit.setContinues, open: () => window.SlidePanel.open("layout"), draw: () => { draw(); edit.later(); }, outdated: () => !!(read() || {}).outdated, own: () => ownCopy(read()),
    // The Layout menu's (editor.js openGallery), and View → Edit this slide's layout; the library's Layouts tab (&look=layout:name).
    rename: renameLayout, remove: deleteLayout, saveAsNew: () => saveAsNew(),
    edit: (name) => { window.SlidePanel.open("layout"); edit.start(name); },
    editing: () => !!edit.draft(), step: edit.step, draftText: () => (edit.draft() ? edit.draft().text : null), room: () => edit.room() };
})();
