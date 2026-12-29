// emoji.js: emoji names while typing (Benjamin, 2026-12-29). A ":" followed by two letters or more opens a small list
// of the emojis whose short name matches (":ta" → 🎉 :tada:), at the text cursor, as in Discord, Slack and GitHub.
// ↓ ↑ choose, Enter or Tab inserts, Esc closes it and leaves what was typed; a click on a row inserts it; the closing
// colon of a whole name (":tada:") inserts it at once. What goes into the text is the character itself, drawn by the
// device's own emoji font (none comes with the tool), so the slide's file simply holds it.
//
// The names are GitHub's (github/gemoji, MIT): emoji-names.json, made by scripts/emoji-names.mjs, fetched when a
// ":" and a letter are first typed, never when the editor starts. The preference editor.emoji.names turns it off.
//
// One undo step: on the slide what was typed so far is taken as a step, then the emoji as the next (host.takeNow),
// so Ctrl+Z brings ":ta" back; in the notes and in a comment the browser's own undo does the same (the text is
// replaced through execCommand). Right after an insert made by the closing colon, Backspace once puts ":tada:" back.
//
// Its hooks: one listener each on the window (keys, before every other) and the document (input, the cursor moving,
// a click elsewhere, the focus leaving); nothing in editor.js or manuscript.js knows of it.
window.SlideEmoji = (() => {
  const core = window.SlideCore;
  const h = core.h;
  const FILE = "/editor/emoji-names.json";
  const ROWS = 8, RECENT = "slide-deck-emoji-recent", RECENT_MOST = 24;
  // Ranked up among equal matches, after one's own recent ones: the names most people reach for (a short list by
  // hand; the data's own order, faces first and flags last, decides the rest).
  const COMMON = ["+1", "heart", "tada", "joy", "fire", "smile", "thinking", "rocket", "white_check_mark", "eyes", "pray", "100", "sparkles", "wave",
    "clap", "ok_hand", "star", "warning", "x", "bulb", "sob", "grin", "wink", "sunglasses", "muscle", "raised_hands", "-1", "point_right", "question", "heart_eyes",
    "heavy_check_mark", "zap", "boom", "bug", "memo", "book", "calendar", "clock1", "hourglass", "lock", "key", "mag", "link", "chart_with_upwards_trend",
    "rainbow", "sunny", "coffee", "beer", "cake", "gift", "trophy", "medal_sports", "dart", "moneybag", "email", "phone", "computer", "robot", "skull", "ghost", "rock"];
  let data = null, loading = null;      // [{ e, names: [...], words: [...], i, common }] once fetched
  let open = null;                      // { field, at: { node, start, end } | { start, end }, query, found, k, box, list, said }
  let own = false;                      // an input event of this file's own making
  let armed = null;                     // { field, emoji, typed }: the insert a closing colon just made, for Backspace
  const enabled = () => core.pref("editor.emoji.names", true) !== false;

  // ------------------------------------------------------------------ where
  // The text field emoji names work in, or null. A list of the places it is wanted, not of the places it is not:
  //   - a slide's text being typed in (titles, text boxes, lists, cells, captions), never its code (a ":" there is
  //     the language's own, and the block is drawn anew at every key);
  //   - the speaker notes and the slide notes (manuscript.js);
  //   - a comment's text (comments.js, a <textarea>).
  // Everything else is left alone because a ":name" there is meant as typed: the Code panel, a theme's CSS, an
  // equation's TeX, an entry's BibTeX, search, name and address fields, keys and passwords, the chat with Claude.
  function fieldOf(target) {
    if (!target || !target.closest) return null;
    if (target.matches("textarea.cm-box")) return target;
    const host = window.SlideEditor && window.SlideEditor.host, editing = host && host.editing;
    if (editing && editing.live.contains(target)) return editing.code ? null : editing.live;
    return target.closest(".notes-area[contenteditable=true], .hd-text[contenteditable=true]");
  }
  // Inside the field, not in inline code, drawn maths or anything else not typed in as words.
  const wordsAt = (node, field) => {
    const el = node.nodeType === 1 ? node : node.parentElement;
    return !!el && field.contains(el) && !el.closest("code, pre, kbd, samp, .katex, .katex-display, [contenteditable=false]");
  };

  // ------------------------------------------------------------------ the names
  function load() {
    if (data) return Promise.resolve(data);
    if (!loading) {
      loading = core.get(FILE).then((file) => {
        const common = new Map(COMMON.map((name, n) => [name, n]));
        data = (file.list || []).map(([e, names, words], i) => {
          const all = names.split(" ");
          return { e, names: all, words: words ? words.split(" ") : [], i, common: Math.min(...all.map((name) => (common.has(name) ? common.get(name) : Infinity))) };
        });
        data.byName = new Map(data.flatMap((one) => one.names.map((name) => [name, one])));
        return data;
      }).catch(() => { loading = null; return null; }); // (offline before it was ever fetched: tried again at the next ":x")
    }
    return loading;
  }
  const recent = () => { const kept = core.local.get(RECENT, []); return Array.isArray(kept) ? kept : []; };
  function used(one) {
    const name = one.names[0];
    core.local.set(RECENT, [name, ...recent().filter((n) => n !== name)].slice(0, RECENT_MOST));
  }
  // The emojis for what was typed, best first: a name that is the query, then names that start with it, names with a
  // word that starts with it ("heart" in :broken_heart:), names that hold it anywhere, and keywords that start with
  // it. Among equals: one's own recent ones, the common ones, then the data's order.
  function match(query) {
    const lately = new Map(recent().map((name, n) => [name, n]));
    const out = [];
    for (const one of data) {
      let tier = 9, shown = one.names[0];
      for (const name of one.names) {
        const at = name.indexOf(query);
        if (at < 0) continue;
        const t = name === query ? 0 : at === 0 ? 1 : /[_-]/.test(name[at - 1]) || name.includes("_" + query) || name.includes("-" + query) ? 2 : 3;
        if (t < tier) { tier = t; shown = name; }
      }
      if (tier === 9 && one.words.some((word) => word.startsWith(query))) tier = 4;
      if (tier === 9) continue;
      const late = Math.min(...one.names.map((name) => (lately.has(name) ? lately.get(name) : Infinity)));
      out.push({ one, shown, tier, late });
    }
    out.sort((a, b) => a.tier - b.tier || a.late - b.late || a.one.common - b.one.common || a.one.i - b.one.i);
    return out.slice(0, ROWS);
  }

  // ------------------------------------------------------------------ what is typed at the cursor
  const INLINE = /^(a|b|i|u|s|em|strong|span|sub|sup|mark|small|font|cite|q|abbr|del|ins)$/;
  // The character before a place in the field's text, "" at the start of a line or paragraph.
  function charBefore(node, field) {
    let at = node;
    for (;;) {
      let prev = at.previousSibling;
      while (!prev) {
        at = at.parentNode;
        if (!at || at === field || at.nodeType !== 1 || !INLINE.test(at.localName)) return "";
        prev = at.previousSibling;
      }
      if (prev.nodeType === 3) { if (prev.data) return prev.data.slice(-1); at = prev; continue; }
      if (prev.nodeType !== 1 || !INLINE.test(prev.localName)) return ""; // (a line break, a paragraph, a picture)
      const text = prev.textContent;
      if (text) return text.slice(-1);
      at = prev;
    }
  }
  // A colon opens a name where a word could begin: at the start, after a space, an opening bracket or quote, or
  // straight after another emoji; never after a letter, a digit or other punctuation ("10:30", "Note:the", "http://").
  const opens = (before) => !before || /[\s\u00a0([{"'“‘«„¿¡\ufe0f\u200d]|\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(before);
  const TYPED = /:([A-Za-z0-9_+-]{1,40})(:?)$/;
  // What stands before the cursor: { field, at, query, closed } when it is ":name" or ":name:", else null.
  function read() {
    const target = document.activeElement, field = fieldOf(target);
    if (!field) return null;
    if (field.localName === "textarea") {
      if (field.selectionStart !== field.selectionEnd) return null;
      const end = field.selectionStart, text = field.value.slice(Math.max(0, end - 48), end), m = TYPED.exec(text);
      if (!m) return null;
      const start = end - m[0].length;
      const before = field.value.slice(Math.max(0, start - 2), start);
      if (!opens(/[\udc00-\udfff]$/.test(before) ? before.slice(-2) : before.slice(-1))) return null;
      return { field, at: { start, end }, query: m[1].toLowerCase(), closed: !!m[2] };
    }
    const sel = getSelection();
    if (!sel.rangeCount || !sel.isCollapsed) return null;
    const node = sel.focusNode, end = sel.focusOffset;
    if (!node || node.nodeType !== 3 || !wordsAt(node, field)) return null;
    const m = TYPED.exec(node.data.slice(Math.max(0, end - 48), end));
    if (!m) return null;
    const start = end - m[0].length;
    // (an emoji is two code units, or ends in a variation selector: both halves are handed to the test)
    const before = start > 0 ? node.data.slice(Math.max(0, start - 2), start) : charBefore(node, field);
    const last = /[\udc00-\udfff]$/.test(before) ? before.slice(-2) : before.slice(-1);
    if (!opens(last)) return null;
    return { field, at: { node, start, end }, query: m[1].toLowerCase(), closed: !!m[2] };
  }

  // ------------------------------------------------------------------ the popup
  function draw() {
    const { list, found, query } = open;
    list.replaceChildren(...found.map((hit, n) => {
      const row = h("div", { className: "em-row" + (n === open.k ? " at" : ""), id: "em-row-" + n },
        h("span", { className: "em-char", "aria-hidden": "true" }, hit.one.e), h("span", { className: "em-name" }, ":" + hit.shown + ":"));
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", n === open.k ? "true" : "false");
      row.setAttribute("aria-label", hit.shown.replace(/[_-]/g, " "));
      return row;
    }));
    list.setAttribute("aria-label", `Emojis for ${query}`);
    say();
  }
  // (The text keeps the focus, and a text being typed in cannot point at a row of a list elsewhere on the page in a
  // way screen readers follow; a polite line says what the list holds and which row is chosen.)
  function say() {
    const { found, k, said } = open, name = found[k] ? found[k].shown.replace(/[_-]/g, " ") : "";
    said.textContent = `${found.length} ${found.length === 1 ? "emoji" : "emojis"}, ${name} chosen`;
  }
  function mark() {
    open.list.querySelectorAll(".em-row").forEach((row, n) => { row.classList.toggle("at", n === open.k); row.setAttribute("aria-selected", n === open.k ? "true" : "false"); if (n === open.k) row.scrollIntoView({ block: "nearest" }); });
    say();
  }
  // The line the cursor is on, in the window: under it, or above it where there is no room below; inside the part of
  // the window seen (a phone's keyboard covers the rest), and never over the line itself.
  function lineOf() {
    const { field, at } = open;
    if (!at.node) { const r = field.getBoundingClientRect(); return { left: r.left, top: r.top, bottom: r.bottom }; } // (a comment's box: under the whole field)
    const range = document.createRange();
    range.setStart(at.node, at.start);
    range.setEnd(at.node, Math.min(at.end, at.node.data.length));
    const rects = [...range.getClientRects()].filter((r) => r.height);
    if (!rects.length) { const r = field.getBoundingClientRect(); return { left: r.left, top: r.top, bottom: r.bottom }; }
    const line = rects[rects.length - 1]; // (the cursor's own line, when the name wrapped)
    return { left: rects.length > 1 ? line.left : rects[0].left, top: line.top, bottom: line.bottom };
  }
  function place() {
    if (!open) return;
    const { box, list } = open, vv = window.visualViewport, GAP = 6, EDGE = 8;
    const seen = vv && Math.abs(vv.scale - 1) < 0.01 ? { left: vv.offsetLeft, top: vv.offsetTop, right: vv.offsetLeft + vv.width, bottom: vv.offsetTop + vv.height } : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const line = lineOf();
    list.style.maxHeight = "";
    let { w, h: tall } = core.sizeOf(box);
    const below = seen.bottom - EDGE - (line.bottom + GAP), above = line.top - GAP - (seen.top + EDGE);
    const under = tall <= below || below >= above;
    const room = under ? below : above;
    if (tall > room) {
      // (neither side holds the whole list: the roomier one, its rows scrolling)
      const z = tall / (box.offsetHeight || 1);
      list.style.maxHeight = Math.max(44, (room - (tall - list.offsetHeight * z)) / z) + "px";
      ({ w, h: tall } = core.sizeOf(box));
    }
    box.classList.toggle("above", !under);
    core.put(box, Math.max(seen.left + EDGE, Math.min(seen.right - w - EDGE, line.left)), under ? line.bottom + GAP : line.top - GAP - tall);
  }
  function show(state, found) {
    if (!open) {
      const list = h("div", { className: "em-list", id: "em-list" }), said = h("div", { className: "em-said" });
      list.setAttribute("role", "listbox");
      said.setAttribute("aria-live", "polite");
      const box = h("div", { className: "edit-ui em-pop" }, list, said);
      // A click or a tap on a row inserts it; the text keeps its focus and its cursor.
      box.addEventListener("pointerdown", (event) => event.preventDefault());
      box.addEventListener("mousedown", (event) => event.preventDefault());
      box.addEventListener("click", (event) => {
        const row = event.target.closest(".em-row");
        if (!row || !open) return;
        open.k = [...open.list.children].indexOf(row);
        choose();
      });
      document.body.append(box);
      open = { box, list, said, k: 0 };
    }
    const same = open.query === state.query;
    Object.assign(open, { field: state.field, at: state.at, query: state.query, found, k: same ? Math.min(open.k, found.length - 1) : 0 });
    draw();
    place();
  }
  function close() {
    if (!open) return;
    open.box.remove();
    open = null;
  }

  // ------------------------------------------------------------------ inserting
  // The typed ":name" (and its closing colon) replaced by `text`, the cursor after it, as one step to undo.
  function replace(field, at, text) {
    const host = window.SlideEditor && window.SlideEditor.host;
    const onSlide = host && host.editing && host.editing.live === field;
    if (onSlide) host.takeNow(); // (what was typed so far is a step of its own: Ctrl+Z comes back to it)
    own = true;
    try {
      if (at.node) {
        const range = document.createRange();
        range.setStart(at.node, at.start);
        range.setEnd(at.node, Math.min(at.end, at.node.data.length));
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        if (!document.execCommand("insertText", false, text)) { range.deleteContents(); range.insertNode(document.createTextNode(text)); sel.collapseToEnd(); field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText" })); }
      } else {
        field.setSelectionRange(at.start, at.end);
        if (!document.execCommand("insertText", false, text)) { field.setRangeText(text, at.start, at.end, "end"); field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText" })); }
      }
    } finally { own = false; }
    if (onSlide && host.editing && host.editing.live === field) host.takeNow();
  }
  function insert(state, one, typed) {
    close();
    replace(state.field, state.at, one.e);
    used(one);
    armed = typed ? { field: state.field, emoji: one.e, typed } : null;
  }
  function choose() {
    const hit = open && open.found[open.k];
    if (!hit) return;
    insert({ field: open.field, at: open.at }, hit.one, null);
  }
  // Backspace straight after an emoji the closing colon made: the name as it was typed comes back.
  function unmake() {
    const made = armed, field = fieldOf(document.activeElement);
    armed = null;
    if (!made || field !== made.field) return false;
    const n = made.emoji.length;
    if (field.localName === "textarea") {
      const end = field.selectionStart;
      if (end !== field.selectionEnd || field.value.slice(end - n, end) !== made.emoji) return false;
      replace(field, { start: end - n, end }, made.typed);
      return true;
    }
    const sel = getSelection(), node = sel.focusNode, end = sel.focusOffset;
    if (!sel.isCollapsed || !node || node.nodeType !== 3 || node.data.slice(end - n, end) !== made.emoji) return false;
    replace(field, { node, start: end - n, end }, made.typed);
    return true;
  }

  // ------------------------------------------------------------------ typing
  // Only typing opens it: a letter typed or taken back, never a paste, a drop, an undo or a change made by a tool. An
  // input method composing a word in another script, or a dead key waiting for its letter, is left alone; a phone's
  // keyboard that composes plain letters (most do, for their suggestions) counts as typing.
  const typing = (event) => {
    if (own || !(event instanceof InputEvent)) return false;
    if (event.inputType === "deleteContentBackward") return !event.isComposing;
    if (event.inputType !== "insertText" && event.inputType !== "insertCompositionText") return false;
    return !event.isComposing || /^[A-Za-z0-9_+:-]*$/.test(event.data || "");
  };
  function typed(event) {
    if (own) return;
    armed = null;
    if (!enabled() || !typing(event)) { close(); return; }
    const state = read();
    if (!state) { close(); return; }
    if (!data) { load().then((got) => { if (got && !open) again(state); }); close(); return; }
    act(state, event.inputType !== "deleteContentBackward");
  }
  // (the names arrived after the keys: what stands at the cursor now, if it is still what was being typed)
  function again(before) {
    const state = read();
    if (state && state.field === before.field && state.query.startsWith(before.query.slice(0, 1))) act(state, true);
  }
  function act(state, forward) {
    if (state.closed) {
      // The closing colon: a whole name becomes its emoji; anything else stays as typed.
      const one = forward && data.byName.get(state.query);
      close();
      if (one) insert(state, one, ":" + state.query + ":");
      return;
    }
    if (state.query.length < 2) { close(); return; }
    const found = match(state.query);
    if (!found.length) { close(); return; }
    show(state, found);
  }

  function keys(event) {
    if (event.isComposing || event.keyCode === 229) return;
    const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!open) {
      if (armed && event.key === "Backspace" && plain && !event.shiftKey) { if (unmake()) { event.preventDefault(); event.stopImmediatePropagation(); } }
      else if (armed && !/^(Shift|Control|Alt|Meta)$/.test(event.key)) armed = null;
      return;
    }
    const taken = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    if (!plain) { if (!/^(Shift|Control|Alt|Meta)$/.test(event.key)) close(); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { taken(); open.k = (open.k + (event.key === "ArrowDown" ? 1 : -1) + open.found.length) % open.found.length; mark(); }
    else if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) { taken(); choose(); }
    else if (event.key === "Escape") { taken(); close(); } // (this layer only: the text is still being typed in)
    else if (/^(ArrowLeft|ArrowRight|Home|End|PageUp|PageDown|Enter|Tab)$/.test(event.key)) close(); // (and the key does what it does)
  }

  window.addEventListener("keydown", keys, true);
  document.addEventListener("input", typed, true);
  // The cursor moved away from the name (a click in the text, a tool): closed.
  let tick = 0;
  document.addEventListener("selectionchange", () => {
    if (!open || tick) return;
    tick = requestAnimationFrame(() => {
      tick = 0;
      if (!open) return;
      const state = read();
      if (!state || state.closed || state.field !== open.field || state.query !== open.query) close();
    });
  });
  document.addEventListener("pointerdown", (event) => { armed = null; if (open && !open.box.contains(event.target)) close(); }, true);
  document.addEventListener("focusout", (event) => { if (open && event.target === open.field) close(); }, true);
  window.addEventListener("resize", place);
  document.addEventListener("scroll", () => { if (open) place(); }, true);
  if (window.visualViewport) { window.visualViewport.addEventListener("resize", place); window.visualViewport.addEventListener("scroll", place); }
  core.load("/editor/emoji.css");

  return { isOpen: () => !!open, close, fieldOf, match: (query) => (data ? match(query).map((hit) => [hit.one.e, hit.shown]) : null), load };
})();
