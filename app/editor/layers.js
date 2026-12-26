// layers.js: the Layers panel (Benjamin via RELAY, 2026-12-04; PowerPoint's Selection pane, Figma's layers): the
// slide's things top to bottom as they are drawn, the first row in front. With a layout, in three parts as the file
// keeps them (SPEC: Layers): In front (placed by hand after the layout's things), The layout (its things, one layer
// together, in their stack's order) and Behind (placed by hand before them). A group's members are nested under it.
//
// A click on a row selects the thing (also a locked or hidden one); a row is dragged, or moved with Ctrl+↑ ↓, to
// reorder it within the rule: a hand-placed thing among the hand-placed ones, in front of or behind the layout; one
// of the layout's things within its stack (its area's, with areas); a member within its group. One Ctrl+Z each.
// Double click on the name, or F2, renames it (data-name; empty takes the name away). Per row three buttons:
// Hide on the slide (data-hidden: never shown when presenting, kept in its place), Hide while editing (this visit
// only, nothing written: to reach what is behind it), Lock (data-locked: a click on the slide passes through it, and
// drag-to-select and Ctrl+A leave it; chosen here alone).
window.SlideLayers = (() => {
  const core = window.SlideCore;
  const host = () => window.SlideEditor.host;
  const h = core.h;
  core.load("/editor/layers.css");
  const svg = (name) => window.SlideToolbar.svg(name);

  // ------------------------------------------------------------------ hidden while editing (this visit, per slide)
  // Kept by what the thing is in the file (its markup): the page and the file are drawn anew after every change, and a
  // thing hidden cannot be changed on the slide. Changed from here (a name, a lock), it is followed (change()).
  const unseenBySlide = new Map();
  const unseen = () => { const key = host().slideFile(); if (!unseenBySlide.has(key)) unseenBySlide.set(key, new Map()); return unseenBySlide.get(key); };
  const sig = (el) => el.outerHTML;
  // Every thing and group member of the slide, in the file's order.
  function all() {
    const out = [];
    const walk = (parent) => { for (const el of kidsOf(parent)) { out.push(el); if (host().isGroup(el)) walk(el); } };
    walk(host().content());
    return out;
  }
  const kidsOf = (parent) => [...parent.children].filter((c) => !c.matches("aside, script, style, template") && host().liveOf(c));
  const isUnseen = (el) => { const shown = host().liveOf(el); return !!shown && shown.classList.contains("edit-unseen"); };
  // The class on the page's things, after every drawing of the slide.
  function paint() {
    if (!document.documentElement.classList.contains("editing") || !host().slideShown()) return;
    const want = new Map(unseen());
    for (const el of all()) {
      const shown = host().liveOf(el), s = sig(el), n = want.get(s) || 0;
      if (shown) shown.classList.toggle("edit-unseen", n > 0);
      if (n > 0) want.set(s, n - 1);
    }
  }
  function setUnseen(el, on) {
    const map = unseen(), s = sig(el), n = map.get(s) || 0;
    if (on) map.set(s, n + 1); else if (n > 1) map.set(s, n - 1); else map.delete(s);
    paint();
  }

  // ------------------------------------------------------------------ the model
  // The rows of a parent (the slide, or a group): families, each a list of parts whose rows can be reordered
  // among themselves, and a way to write the parent's things back from the parts.
  function plan(parent) {
    const layers = host().layersOf(parent).map((l) => ({ ...l, els: l.els.filter((el) => host().liveOf(el)) })).filter((l) => l.els.length);
    const first = layers.findIndex((l) => !l.hand), last = layers.length - 1 - [...layers].reverse().findIndex((l) => !l.hand);
    const layout = first < 0 ? [] : layers.slice(first, last + 1).flatMap((l) => l.els);
    const behind = (first < 0 ? [] : layers.slice(0, first)).flatMap((l) => l.els);
    const front = (first < 0 ? layers : layers.slice(last + 1)).flatMap((l) => l.els);
    // Shown top to bottom: in front first, the frontmost first; behind likewise.
    return { parent, layout, front: front.slice().reverse(), behind: behind.slice().reverse(), hasLayout: first >= 0 && parent === host().content() };
  }
  // The file's order from the parts as shown.
  const fileOrder = (p) => [...p.behind.slice().reverse(), ...p.layout, ...p.front.slice().reverse()];
  const areaOf = (el) => el.getAttribute("data-in-area") || "";

  // One step: change the file, keep what was selected selected.
  function change(fn, keep) {
    const h0 = host();
    if (h0.editing) h0.endText();
    const before = [...unseen().keys()];
    const was = all().filter(isUnseen).map((el) => [el, sig(el)]);
    fn();
    // (a thing hidden while editing and changed from here stays hidden)
    for (const [el, old] of was) { if (sig(el) !== old && before.includes(old)) { setUnseen({ outerHTML: old }, false); unseen().set(sig(el), (unseen().get(sig(el)) || 0) + 1); } }
    const target = keep || h0.selected;
    if (target && target.isConnected) h0.commitSelect(target); else h0.commit(true);
  }
  function rename(el, name) {
    const now = el.getAttribute("data-name") || "";
    if (name.trim() === now) return;
    change(() => { if (name.trim()) el.setAttribute("data-name", name.trim()); else el.removeAttribute("data-name"); });
    host().toast(name.trim() ? `Named "${name.trim()}".` : "Its own name taken away.");
  }
  function flag(el, name) {
    const on = !el.hasAttribute(name);
    change(() => { if (on) el.setAttribute(name, ""); else el.removeAttribute(name); });
    host().toast(name === "data-hidden" ? (on ? "Hidden on the slide: not shown when presenting. Ctrl+Z brings it back." : "Shown on the slide again.")
      : on ? "Locked: a click on the slide passes through it. Choose it here." : "Unlocked.");
  }
  // A row moved within its family to `to` (an index into that part, shown order).
  function move(p, el, part, to) {
    const from = p[part].indexOf(el), here = ["front", "behind", "layout"].find((k) => p[k].includes(el));
    if (here === part && (to === from || to === from + 1)) return false;
    const next = { front: p.front.slice(), behind: p.behind.slice(), layout: p.layout.slice() };
    const at = next[here].indexOf(el);
    next[here].splice(at, 1);
    next[part].splice(here === part && to > at ? to - 1 : to, 0, el);
    change(() => host().writeOrder(p.parent, fileOrder(next)), el);
    return true;
  }

  // ------------------------------------------------------------------ the panel
  let shown = null; // the rows drawn: [{li, el, p, part}]
  function draw(body) {
    const h0 = host();
    shown = [];
    if (!h0.slideShown()) return;
    body.append(h("p", { className: "sp-note" }, "As they are drawn, the top row in front. Click to select, drag to reorder, double-click a name to rename."));
    const p = plan(h0.content());
    if (!p.front.length && !p.layout.length && !p.behind.length) { body.append(h("p", { className: "sp-note" }, "Nothing on this slide yet.")); return; }
    if (!p.hasLayout) { body.append(list(p, "front", "Things, front to back")); return; }
    body.append(head("In front", "placed by hand"), list(p, "front", "In front of the layout"));
    body.append(head("The layout", "one layer, in order"), list(p, "layout", "The layout's things"));
    body.append(head("Behind", "placed by hand"), list(p, "behind", "Behind the layout"));
    requestAnimationFrame(() => {
      const on = shown.find((r) => r.el === host().selected);
      if (on && focusAfter && !(document.activeElement && document.activeElement.closest && document.activeElement.closest(".ly-name input"))) on.li.focus();
      focusAfter = false;
      if (on) on.li.scrollIntoView({ block: "nearest" });
    });
  }
  let focusAfter = false;
  const head = (title, small) => h("h4", { className: "ly-head" }, title, h("small", {}, small));
  function list(p, part, label) {
    const ol = h("ol", { className: "ly-list", "aria-label": label, "data-part": part });
    if (!p[part].length) ol.append(h("li", { className: "ly-empty" }, part === "front" ? "Nothing in front" : part === "behind" ? "Nothing behind" : "Nothing"));
    // (a group's members under it, a group inside it with its own under it, a step further in)
    const add = (el, p, part, depth) => {
      ol.append(row(el, p, part, depth > 0, depth));
      if (host().isGroup(el)) {
        const g = plan(el);
        for (const member of g.front) add(member, g, "front", depth + 1);
      }
    };
    for (const el of p[part]) add(el, p, part, 0);
    return ol;
  }
  function row(el, p, part, member, depth = 0) {
    const h0 = host(), what = window.SlideBuilds ? window.SlideBuilds.describe(el) : { kind: el.localName, said: "" };
    const own = el.getAttribute("data-name");
    const chosen = el === h0.selected || h0.also.includes(el);
    const gone = el.hasAttribute("data-hidden") || isUnseen(el);
    const title = own || what.said || what.kind;
    const name = h("span", { className: "ly-name", title: `${what.kind}${what.said ? ": " + what.said : ""}` }, h("b", {}, title), own || what.said ? h("small", {}, what.kind) : null);
    const button = (icon, set, tip, run) => {
      const b = h("button", { type: "button", className: "ly-b" + (set ? " set" : ""), title: tip, "aria-label": tip, "aria-pressed": String(!!set) });
      b.insertAdjacentHTML("beforeend", svg(icon));
      b.addEventListener("click", (event) => { event.stopPropagation(); focusAfter = true; run(); });
      return b;
    };
    const hidden = el.hasAttribute("data-hidden"), locked = el.hasAttribute("data-locked"), off = isUnseen(el);
    const li = h("li", { className: "ly-row" + (chosen ? " on" : "") + (member ? " member" : "") + (gone ? " gone" : ""), tabIndex: 0, "data-depth": String(depth),
      "aria-label": `${title}, ${what.kind}${hidden ? ", hidden on the slide" : ""}${off ? ", hidden while editing" : ""}${locked ? ", locked" : ""}` },
      h("span", { className: "ly-grip", ariaHidden: "true" }, "⋮⋮"), name,
      button(hidden ? "hide" : "eye", hidden, hidden ? "Show on the slide" : "Hide on the slide (not shown when presenting)", () => flag(el, "data-hidden")),
      button("eyeDim", off, off ? "Show while editing" : "Hide while editing only (this visit, nothing saved)", () => { setUnseen(el, !off); window.SlidePanel.draw(); }),
      button(locked ? "lock" : "unlock", locked, locked ? "Unlock" : "Lock (a click on the slide passes through it)", () => flag(el, "data-locked")));
    li.addEventListener("pointerdown", (event) => startDrag(event, li, el, p, part));
    li.addEventListener("mouseenter", () => mark(el, true));
    li.addEventListener("mouseleave", () => mark(el, false));
    shown.push({ li, el, p, part, member });
    return li;
  }
  function mark(el, on) {
    const s = host().liveOf(el);
    if (s && s.classList) s.classList.toggle("edit-bo-hover", on);
  }
  // The name typed in place: Enter keeps it, Esc puts the old one back (one layer, the editor's Esc rule).
  function renaming(li, el, title) {
    const name = li.querySelector(".ly-name"), field = h("input", { type: "text", value: el.getAttribute("data-name") || "", placeholder: title, "aria-label": "Name" });
    name.replaceChildren(field);
    field.focus();
    field.select();
    let done = false;
    const end = (keep) => { if (done) return; done = true; focusAfter = true; if (keep) rename(el, field.value); else window.SlidePanel.draw(); };
    field.lyEnd = end; // (its keys taken at the window, before the editor's: rowKeys)
    field.addEventListener("blur", () => end(true));
    field.addEventListener("pointerdown", (event) => event.stopPropagation());
  }
  // Where a row may go: the slots of its family, each a part and an index, with its line's place on the page.
  function slots(row) {
    const out = [], parts = row.member ? ["front"] : row.part === "layout" ? ["layout"] : row.p.hasLayout ? ["front", "behind"] : ["front"];
    for (const part of parts) {
      const rows = shown.filter((r) => r.p === row.p && r.part === part && !r.member === !row.member && (part !== "layout" || areaOf(r.el) === areaOf(row.el)));
      const list = row.p[part];
      if (!rows.length) {
        const empty = document.querySelector(`.sp-panel .ly-list[data-part="${part}"]`);
        if (empty) out.push({ part, to: 0, y: empty.getBoundingClientRect().top + 2, list: empty });
        continue;
      }
      for (const r of rows) out.push({ part, to: list.indexOf(r.el), y: r.li.getBoundingClientRect().top, list: r.li.parentElement });
      const lastRow = rows[rows.length - 1], lastLi = groupEnd(lastRow);
      out.push({ part, to: list.indexOf(lastRow.el) + 1, y: lastLi.getBoundingClientRect().bottom, list: lastRow.li.parentElement });
    }
    return out;
  }
  // A group's last member row, a group's inside it counted (the group's rows end there), else the row itself.
  function groupEnd(r) {
    if (!host().isGroup(r.el)) return r.li;
    const members = shown.filter((m) => m.member && m.el !== r.el && r.el.contains(m.el));
    return members.length ? members[members.length - 1].li : r.li;
  }
  function startDrag(event, li, el, p, part) {
    if (event.button !== 0 || event.target.closest("button, input")) return;
    const me = shown.find((r) => r.li === li);
    const startY = event.clientY;
    let moved = false, best = null;
    const line = h("div", { className: "ly-line" });
    const where = slots(me);
    const go = (e) => {
      if (!moved && Math.abs(e.clientY - startY) < 4) return;
      if (!moved) { moved = true; li.classList.add("dragging"); try { li.setPointerCapture(event.pointerId); } catch (error) { /* gone */ } }
      e.preventDefault();
      best = where.reduce((a, s) => (!a || Math.abs(s.y - e.clientY) < Math.abs(a.y - e.clientY) ? s : a), null);
      if (!best) return;
      best.list.append(line);
      line.style.top = `${(best.y - best.list.getBoundingClientRect().top) / core.zoomOf(line) - 1}px`; // (the panel zoomed by ui.scale)
    };
    const up = () => {
      window.removeEventListener("pointermove", go);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      line.remove();
      li.classList.remove("dragging");
      if (!moved) { pick(el, event); return; }
      if (best) { focusAfter = true; move(p, el, best.part, best.to); }
    };
    const cancel = () => { moved = false; best = null; window.removeEventListener("pointermove", go); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); line.remove(); li.classList.remove("dragging"); };
    window.addEventListener("pointermove", go);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  }
  // A click on a row: that thing selected (Ctrl or Shift adds it, as in a file list).
  // (a double click on the name renames: the row is drawn anew by the first click's selection, so the second click
  // is matched by time and thing, not by the browser's dblclick)
  let lastPick = { el: null, t: 0 };
  function pick(el, event) {
    const h0 = host();
    focusAfter = true;
    const again = lastPick.el === el && Date.now() - lastPick.t < 500 && event && event.target && event.target.closest && event.target.closest(".ly-name");
    lastPick = { el, t: again ? 0 : Date.now() };
    if (again) {
      const r = shown.find((one) => one.el === el);
      if (r) { renaming(r.li, el, r.li.querySelector(".ly-name b").textContent); return; }
    }
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey) && h0.selected && h0.selected !== el) {
      const now = [h0.selected, ...h0.also];
      h0.selectThese(now.includes(el) ? now.filter((one) => one !== el) : [...now, el]);
      return;
    }
    h0.select(el);
  }
  // A focused row's keys, taken at the window before the editor's: ↑ ↓ between rows, Ctrl+↑ ↓ moves it within its
  // family, F2 renames, Enter or Space selects. Ctrl+Z, Esc and the rest go on to the editor.
  function rowKeys(event) {
    const field = event.target && event.target.closest && event.target.closest(".sp-panel .ly-name input");
    if (field && field.lyEnd) {
      event.stopPropagation();
      if (event.key === "Enter") { event.preventDefault(); field.lyEnd(true); }
      else if (event.key === "Escape") { event.preventDefault(); field.lyEnd(false); }
      return;
    }
    const li = event.target && event.target.closest && event.target.closest(".sp-panel .ly-row");
    if (!li || event.target !== li || !shown) return;
    const r = shown.find((one) => one.li === li);
    if (!r) return;
    const is = (action) => core.keys.is(event, action), stop = () => { event.preventDefault(); event.stopPropagation(); };
    const lis = shown.map((one) => one.li), k = lis.indexOf(li);
    if (is("outline.move-up") || is("outline.move-down")) {
      stop();
      const up = is("outline.move-up"), list = r.p[r.part], i = list.indexOf(r.el);
      // Within its part, one place; from the end of In front past the layout to the top of Behind, and back. One of the
      // layout's things only past one of its own area.
      let target = null;
      if (r.part === "layout") {
        const mates = list.filter((one) => areaOf(one) === areaOf(r.el)), j = mates.indexOf(r.el), other = mates[j + (up ? -1 : 1)];
        if (other) target = { part: "layout", to: list.indexOf(other) + (up ? 0 : 1) };
      } else if (up) target = i > 0 ? { part: r.part, to: i - 1 } : r.part === "behind" ? { part: "front", to: r.p.front.length } : null;
      else target = i < list.length - 1 ? { part: r.part, to: i + 2 } : r.part === "front" && r.p.hasLayout && !r.member ? { part: "behind", to: 0 } : null;
      if (target) { focusAfter = true; move(r.p, r.el, target.part, target.to); }
    }
    else if (is("outline.up")) { stop(); if (lis[k - 1]) lis[k - 1].focus(); }
    else if (is("outline.down")) { stop(); if (lis[k + 1]) lis[k + 1].focus(); }
    else if (is("outline.rename")) { stop(); renaming(li, r.el, li.querySelector(".ly-name b").textContent); }
    else if (event.key === "Enter" || event.key === " ") { stop(); pick(r.el, event); }
    else if (/^Arrow/.test(event.key)) stop();
  }

  function start() {
    if (!window.SlidePanel || !window.SlidePanel.add) return;
    window.SlidePanel.add("layers", {
      label: "Layers", short: "Layers", icon: "layers",
      tip: "Layers (as PowerPoint's Selection pane): the slide's things front to back; select, rename, hide, lock and reorder them",
      draw: (body) => draw(body),
    });
    window.addEventListener("keydown", rowKeys, true);
    if (window.SlideEditor.internal.onRefresh) window.SlideEditor.internal.onRefresh(paint);
  }
  start();

  return { open: () => window.SlidePanel.open("layers") };
})();
