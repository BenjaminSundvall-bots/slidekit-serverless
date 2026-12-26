// quickinsert.js: the insert popup (Benjamin, 2026-12-03). A small list of what can be inserted
// (the Insert menu's commands, submenus unfolded) opens near the pointer, or near the text cursor
// while typing; typing searches it (core/fuzzy.js), ↑ ↓ choose, Enter inserts, Esc or a click
// elsewhere closes it. Keys: editor.quick-insert, "/" where it would type nothing and Ctrl+Shift+Space
// anywhere on the slide (Preferences → Keys).
//
// "At that spot": a shape or line is drawn there at its usual size; anything else that the command
// adds to the slide (a text box, a picture once picked, a table, an equation…) is placed by hand with
// its top left corner where the pointer was. While typing, the command acts at the text cursor, as the
// Insert menu does (a reference or a link goes into the text). A shape or text box is one step; anything
// else is added, then moved to the spot as a second step (Ctrl+Z once puts it where the menu would have).
window.SlideQuickInsert = (() => {
  const core = window.SlideCore;
  const host = () => window.SlideEditor.host;
  let box = null, pointer = null, pending = null;

  // Where the pointer last was over the slide, in slide px and on screen.
  document.addEventListener("pointermove", (event) => {
    const h = window.SlideEditor && window.SlideEditor.host, s = h && h.slideShown();
    if (!s) return;
    const r = s.getBoundingClientRect();
    const inside = event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
    pointer = inside ? { slide: h.point(event), x: event.clientX, y: event.clientY } : null;
  }, true);

  // The text cursor as characters from the start of the text being typed in, and back: the text's
  // nodes may be drawn anew while the popup has the keys, so a saved Range could point at nothing.
  function caretOffset(live, range) {
    const before = document.createRange();
    before.selectNodeContents(live);
    before.setEnd(range.startContainer, range.startOffset);
    return before.toString().length;
  }
  function putCaret(live, offset) {
    const walker = document.createTreeWalker(live, NodeFilter.SHOW_TEXT);
    let left = offset, node = walker.nextNode(), last = null;
    while (node) {
      if (left <= node.data.length) break;
      left -= node.data.length;
      last = node;
      node = walker.nextNode();
    }
    const range = document.createRange();
    if (node) range.setStart(node, left);
    else if (last) range.setStart(last, last.data.length);
    else range.setStart(live, live.childNodes.length);
    range.collapse(true);
    live.focus();
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function items() {
    const all = window.SlideMenubar && window.SlideMenubar.insertItems ? window.SlideMenubar.insertItems() : [];
    return all.filter((x) => x.enabled || x.soon).map((x) => ({ ...x, name: x.label.toLowerCase(), where: x.path.join(" ").toLowerCase() }));
  }
  // A shape or line from the Insert menu's Shape and Line or arrow (its choice's id: shape-rect, line-elbow): its kind for
  // SlideDraw; null for anything else (a freeform is drawn by its corners, not put at a spot).
  function drawKind(item) {
    const d = window.SlideDraw, kind = (/^(?:shape|line)-(.+)$/.exec(item.id) || [])[1];
    return d && kind && [...d.SHAPES, ...d.LINES].some(([k]) => k === kind) ? kind : null;
  }

  function open() {
    const h = host();
    if (!h || !h.slideShown() || box) return;
    if (window.SlideCrop && window.SlideCrop.active()) return;
    const typing = !!h.editing;
    // The spot: the text cursor while typing, else the pointer over the slide, else the slide's middle (no spot).
    let at = null, spot = null, range = null, caret = 0;
    if (typing) {
      const sel = getSelection();
      range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      caret = range && h.editing.live.contains(range.startContainer) ? caretOffset(h.editing.live, range) : 0;
      const r = range && (range.getClientRects()[0] || range.getBoundingClientRect());
      const live = h.editing.live.getBoundingClientRect();
      at = r && (r.width || r.height) ? { x: r.left, y: r.bottom } : { x: live.left, y: live.bottom };
    } else if (pointer) {
      at = { x: pointer.x, y: pointer.y };
      spot = pointer.slide;
    } else {
      const r = h.slideShown().getBoundingClientRect();
      at = { x: r.left + r.width / 2 - 140, y: r.top + r.height / 3 };
    }
    const all = items();
    const input = core.h("input", { type: "search", className: "qi-input", placeholder: "Insert: type to search", "aria-label": "What to insert" });
    const list = core.h("div", { className: "qi-list" });
    list.setAttribute("role", "listbox");
    box = core.h("div", { className: "edit-ui qi-pop" }, input, list);
    let found = [], k = 0;
    const draw = () => {
      const words = window.SlideFuzzy ? window.SlideFuzzy.words(input.value) : input.value.toLowerCase().split(/\s+/).filter(Boolean);
      found = !input.value.trim() ? all.filter((x) => !x.soon)
        : all.map((x) => ({ x, s: window.SlideFuzzy ? ((window.SlideFuzzy.score(x, words, [["name", 2, true], ["where", 1, false]]) || {}).score || 0) : (x.name.includes(input.value.toLowerCase()) ? 1 : 0) }))
          .filter((r) => r.s > 0).sort((a, b) => (a.x.soon ? 1 : 0) - (b.x.soon ? 1 : 0) || b.s - a.s).map((r) => r.x);
      k = 0;
      list.replaceChildren(...found.map((x, n) => {
        const row = core.h("button", { type: "button", className: "qi-row" + (n === k ? " at" : "") + (x.soon ? " soon" : ""), "data-item": x.label });
        row.setAttribute("role", "option");
        if (x.icon && window.SlideToolbar) row.insertAdjacentHTML("beforeend", window.SlideToolbar.svg(x.icon));
        row.append(...[core.h("span", {}, x.label), x.path.length && core.h("small", {}, x.path.join(" › ")), x.keys && core.h("small", { className: "qi-keys" }, x.keys), x.soon && core.h("span", { className: "soon-tag" }, "Soon")].filter(Boolean));
        if (x.soon) row.title = "Coming soon: " + x.soon;
        row.addEventListener("mousedown", (event) => event.preventDefault()); // (the text being typed in keeps its cursor)
        row.addEventListener("click", () => choose(x));
        return row;
      }));
      if (!found.length) list.append(core.h("p", { className: "qi-empty" }, "Nothing to insert by that name."));
    };
    const mark = () => list.querySelectorAll(".qi-row").forEach((row, n) => { row.classList.toggle("at", n === k); if (n === k) row.scrollIntoView({ block: "nearest" }); });
    function choose(x) {
      close();
      if (x.soon) { window.SlideEditor.internal.toast(`${x.label} ${x.soon.charAt(0).toLowerCase() + x.soon.slice(1)}`); return; }
      restore(); // back into the text, the cursor where it was: the command acts there
      const kind = drawKind(x);
      if (kind && spot) { window.SlideDraw.place(h, kind, window.SlideDraw.usual(kind, spot)); return; }
      if (x.id === "ins-text" && spot) {
        h.addText(spot); // (placed there as it is made: it is typed in at once, as from the menu)
        return;
      }
      // Whatever the command adds next (now, or once a picture is picked) goes to the spot.
      pending = spot ? { spot, before: h.selected, text: window.SlideEditor.state().text, until: Date.now() + 60000 } : null;
      x.run(box);
      follow();
    }
    function keys(event) {
      // While typing on the slide the text keeps the focus (it would end its typing otherwise): the
      // search's letters are taken here and written into the popup's field instead of the text.
      if (typing && document.activeElement !== input && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key.length === 1) { event.preventDefault(); event.stopPropagation(); input.value += event.key; draw(); return; }
        if (event.key === "Backspace") { event.preventDefault(); event.stopPropagation(); input.value = input.value.slice(0, -1); draw(); return; }
      }
      if (event.key === "Escape") { event.preventDefault(); close(); restore(); }
      else if (event.key === "ArrowDown") { event.preventDefault(); k = Math.min(found.length - 1, k + 1); mark(); }
      else if (event.key === "ArrowUp") { event.preventDefault(); k = Math.max(0, k - 1); mark(); }
      else if (event.key === "Enter") { event.preventDefault(); if (found[k]) choose(found[k]); }
      else if (event.key === "Tab" || typing) event.preventDefault(); // (nothing else reaches the text while the popup is open)
      event.stopPropagation();
    }
    // Esc or a click elsewhere: back to the text being typed, its cursor where it was.
    function restore() {
      if (typing && h.editing) putCaret(h.editing.live, caret);
    }
    const outside = (event) => { if (box && !box.contains(event.target)) close(); };
    input.addEventListener("input", draw);
    box.keys = keys; // (taken at the window, before the editor's own keys: below)
    box.typing = typing;
    if (typing) { input.readOnly = true; input.addEventListener("mousedown", (event) => event.preventDefault()); }
    document.addEventListener("pointerdown", outside, true);
    box.close = () => document.removeEventListener("pointerdown", outside, true);
    document.body.append(box);
    draw();
    // Near the spot, inside the window.
    const { w, h: ht } = core.sizeOf(box);
    core.put(box, Math.max(8, Math.min(innerWidth - w - 8, at.x)), at.y + ht + 8 > innerHeight ? Math.max(8, at.y - ht - 8) : at.y + 6);
    if (!typing) input.focus();
  }
  function close() {
    if (!box) return;
    box.close();
    box.remove();
    box = null;
  }

  // The thing a command added, once it is there and selected (and no longer being typed in): put by hand at the spot, one more step.
  function follow() {
    if (!pending) return;
    const h = host(), el = h.selected;
    if (Date.now() > pending.until) { pending = null; return; }
    if (!el || el === pending.before || window.SlideEditor.state().text === pending.text || h.editing || h.whenPictures(follow, [])) return;
    const { spot } = pending;
    pending = null;
    const shown = h.liveOf(el);
    if (!shown || !shown.closest(".slide-body")) return;
    h.lift(el);
    const r = h.rectOf(shown), o = h.originOf(el);
    const x = Math.max(0, Math.min(h.W - r.w, spot.x)), y = Math.max(0, Math.min(h.H - r.h, spot.y));
    h.setStyle(el, { left: Math.round(x - o.x) + "px", top: Math.round(y - o.y) + "px" });
    h.commit(false);
    h.reselect();
  }
  if (window.SlideEditor.internal.onRefresh) window.SlideEditor.internal.onRefresh(() => { if (pending) setTimeout(follow, 0); });

  // The key: "/" only where it would type nothing (nothing being typed, no field focused), Ctrl+Shift+Space anywhere.
  window.addEventListener("keydown", (event) => {
    if (box) { if (box.contains(event.target) || box.typing) box.keys(event); return; }
    if (!core.keys.is(event, "editor.quick-insert")) return;
    const root = document.documentElement;
    if (!root.classList.contains("editing") || root.classList.contains("presenting")) return;
    const h = host(), t = event.target;
    const field = t && (/^(input|textarea|select)$/i.test(t.tagName) || t.isContentEditable);
    const typed = event.key.length === 1 && event.key !== " ";
    if (typed && (field || (h && h.editing))) return; // ("/" types a slash there)
    if (field && !(h && h.editing && h.editing.live.contains(t))) return; // (Ctrl+Shift+Space: on the slide's text, not in other fields)
    if (document.querySelector(".edit-dialog, .mb-menu, .mb-search, .tb-menu")) return;
    if (h && h.focus() !== "slide") return;
    event.preventDefault();
    event.stopPropagation();
    open();
  }, true);

  return { open, close, isOpen: () => !!box };
})();
