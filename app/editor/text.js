// text.js: how text looks, all of it or a part, as in PowerPoint and Google Slides (Benjamin, 2026-12-03).
//
//   - what is at the cursor: Bold, Italic, Underline and Strikethrough lit, the size in points
//     (state(), asked by toolbar.js for its buttons and the size box);
//   - the size box (sizeBox()): − [24 ▾] +, typed in or chosen from the theme's sizes and a list of
//     sizes; A− and A+ step through that list once a size of one's own is set;
//   - colour, size, highlight, All caps and a font given to the words selected while typing, as bold is (apply());
//     with no words selected, to the word at the cursor, as PowerPoint does;
//   - the colour picker (picker()): core/colour.js, the one picker, for a text's colour and highlight (Default, the
//     theme's as tone-* and mark-* classes, this presentation's own colours, the grid);
//   - the card a link shows when the pointer rests on it: Open link, Edit, Remove.
//
// What it writes (format/SPEC.md, A slide): the theme's sizes and colours stay classes (size-l,
// tone-accent), on the element or on a <span> around part of its text, so a theme can change them;
// a size, colour or font of one's own is style="font-size:48px", "color:#c0392b" or "font-family:'Lato'" there; a
// highlight is <mark style="background-color:#fff176">. Sizes are said in points as PowerPoint
// says them (its widescreen slide is 960 pt wide, ours 1280 px: 1 px is 0.75 pt).
(() => {
  const host = () => window.SlideEditor && window.SlideEditor.host;
  const make = window.SlideCore.h;
  const PT = 0.75;
  const POINTS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96, 120, 144];
  const SIZE_NAMES = [["size-xs", "Smallest"], ["size-s", "Small"], ["", "Normal"], ["size-l", "Large"], ["size-xl", "Larger"], ["size-xxl", "Largest"]];
  const SIZE_CLASSES = SIZE_NAMES.map((s) => s[0]).filter(Boolean);
  // The theme's colours as classes, one per role of the picker's THEME row (core/colour.js); "" is the default.
  const ROLE_KEYS = ["text", "heading", "background", "panel", "accent", "muted", "alert", "ok"];
  const TONES = [["", "Default"], ...ROLE_KEYS.map((r) => ["tone-" + r, r])];
  const TONE_CLASSES = TONES.map((t) => t[0]).filter(Boolean);
  // A highlight in a theme colour: <mark class="mark-accent">.
  const MARK_CLASSES = ROLE_KEYS.map((r) => "mark-" + r);
  const LOOK = ["color", "background-color", "font-size", "text-transform", "font-variant", "font-family"];
  // A font: the theme's (a class, so a theme can change it; "" its body text's) or one of its own by name (font-family,
  // manual formatting, above the text's style and the theme: editor/fontpick.js).
  const FONT_CLASSES = ["font-heading", "font-serif", "font-mono"];
  // A font list as the file keeps it: each family in single quotes ('Open Sans'), the generic ones as they are.
  const fontList = (value) => String(value || "").split(",").map((s) => s.trim().replace(/^["']|["']$/g, "").replace(/["'\\;{}<>]/g, "").trim()).filter(Boolean)
    .map((name) => (/^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+)$/i.test(name) ? name.toLowerCase() : `'${name}'`)).join(", ");
  // Capitals drawn, the letters kept as typed (All caps; small capitals from an import): the values a span may keep.
  const CAPS = { "text-transform": ["uppercase", "none"], "font-variant": ["small-caps", "normal"] };

  // ------------------------------------------------------------------ reading
  // A colour as #rrggbb ("" for none or transparent).
  function hex(value) {
    const v = String(value || "").trim().toLowerCase();
    let m = v.match(/^#([0-9a-f]{3})$/);
    if (m) return "#" + [...m[1]].map((c) => c + c).join("");
    if (/^#[0-9a-f]{6}$/.test(v)) return v;
    m = v.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (!m) return "";
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return "";
    return "#" + m.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("");
  }
  // The style a <span> or <mark> may keep in the file (editor.js, clean): its colour, highlight and size, nothing else.
  // A value the browser wrote that only repeats what the text has anyway (it does so when lines are joined) is left out.
  function lookOf(node) {
    const parts = [], parent = node.isConnected && node.parentElement ? getComputedStyle(node.parentElement) : null;
    for (const prop of LOOK) {
      const raw = node.style.getPropertyValue(prop).trim();
      if (!raw) continue;
      if (prop === "font-size") {
        const m = raw.match(/^([\d.]+)px$/);
        if (!m || !(Number(m[1]) > 0)) continue;
        if (parent && Math.abs(parseFloat(parent.fontSize) - Number(m[1])) < 0.05 && node.localName === "span" && !node.className) continue;
        parts.push(`font-size:${Number(Number(m[1]).toFixed(1))}px`);
      } else if (prop === "font-family") {
        const list = fontList(raw);
        if (!list || (parent && fontList(parent.fontFamily) === list && node.localName === "span" && !node.className)) continue;
        parts.push(`font-family:${list}`);
      } else if (CAPS[prop]) {
        const value = raw.toLowerCase();
        if (!CAPS[prop].includes(value)) continue;
        const drawn = parent && (prop === "text-transform" ? parent.textTransform : parent.fontVariantCaps);
        if (drawn === value && node.localName === "span" && !node.className) continue;
        parts.push(`${prop}:${value}`);
      } else {
        const colour = hex(raw);
        if (!colour) continue;
        if (prop === "color" && parent && hex(parent.color) === colour && node.localName === "span" && !node.className) continue;
        parts.push(`${prop}:${colour}`);
      }
    }
    return parts.join("; ");
  }
  const pointsOf = (px) => Math.round(px * PT * 2) / 2;
  const pxOf = (pt) => Math.round(pt / PT * 10) / 10;
  // A text node counts when it holds words and is not inside maths or a citation (drawn, not typed).
  const counts = (t) => /\S/.test(t.data) && !(t.parentElement && t.parentElement.closest('[contenteditable="false"], .katex'));
  function texts(root, range) {
    const out = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = walk.currentNode;
      if (!counts(t)) continue;
      if (range) {
        if (!range.intersectsNode(t)) continue;
        if (t === range.startContainer && range.startOffset >= t.length) continue;
        if (t === range.endContainer && range.endOffset === 0) continue;
      }
      out.push(t);
    }
    return out;
  }
  const lined = (el, root, what) => {
    for (let x = el; x && x !== root.parentElement; x = x.parentElement) {
      if (x.localName === "a") continue; // (a link's own underline is the link's, not Underline)
      if (getComputedStyle(x).textDecorationLine.includes(what)) return true;
    }
    return false;
  };
  // The range typed in, if the selection is inside the text being typed.
  function rangeIn(live) {
    const sel = getSelection();
    if (!sel.rangeCount) return null;
    const r = sel.getRangeAt(0);
    return live.contains(r.startContainer) && live.contains(r.endContainer) ? r : null;
  }
  // What is at the cursor, or true of all the text selected: {bold, italic, underline, strike, size, mixed, link}.
  function state() {
    const { root, els } = targets();
    if (!els.length) return {};
    const all = (test) => els.every((e) => test(getComputedStyle(e), e));
    const sizes = [...new Set(els.map((e) => pointsOf(parseFloat(getComputedStyle(e).fontSize))))].sort((a, b) => a - b);
    // The font drawn (the first family of its list): one name, or "" with fontMixed when the words have several.
    const fonts = [...new Set(els.map((e) => (getComputedStyle(e).fontFamily || "").split(",")[0].trim().replace(/^["']|["']$/g, "")))];
    return {
      font: fonts.length === 1 ? fonts[0] : "", fontMixed: fonts.length > 1,
      bold: all((s) => Number(s.fontWeight) >= 600), italic: all((s) => s.fontStyle === "italic"),
      underline: all((s, e) => lined(e, root, "underline")), strike: all((s, e) => lined(e, root, "line-through")),
      size: sizes[0], mixed: sizes.length > 1, link: all((s, e) => !!e.closest("a[href]")), caps: all((s) => s.textTransform === "uppercase"),
    };
  }
  // The colour the text has now, as the picker marks it: {colour: "#rrggbb" or "" (no highlight), own: set by hand
  // rather than by the theme}, or null when the words selected have more than one (then no swatch is marked).
  // Read from what is drawn (the computed colour), so an inherited colour, a theme's role and rgb() all count.
  function colourNow(kind) {
    const { root, els } = targets();
    if (!els.length) return null;
    const seen = new Set(), own = new Set();
    for (const e of els) {
      if (kind === "highlight") {
        // A theme colour's mark by its role, one's own by the colour drawn.
        let found = "";
        for (let x = e; x && x !== root && root.contains(x); x = x.parentElement) {
          const role = x.localName === "mark" && MARK_CLASSES.find((c) => x.classList.contains(c));
          if (role) { found = "tone:" + role.slice(5); break; }
          found = hex(getComputedStyle(x).backgroundColor);
          if (found) break;
        }
        seen.add(found);
      } else {
        // Its colour as drawn, and where it comes from: one's own (a style), else a theme's role (a tone class, or
        // none: the theme's colour for that kind of text, which for a heading is not the body text's).
        let mine = false, tone = "";
        for (let x = e; x && root.contains(x); x = x.parentElement) {
          if (x.style && x.style.color) { mine = true; break; }
          tone = TONE_CLASSES.find((c) => x.classList.contains(c)) || "";
          if (tone || x === root) break;
        }
        seen.add(mine ? hex(getComputedStyle(e).color) : "tone:" + tone);
        own.add(mine);
      }
    }
    if (seen.size !== 1) return null;
    const one = [...seen][0];
    return one.startsWith("tone:") ? { tone: one.slice(5), own: false } : { colour: one, own: own.has(true) };
  }
  // The text a look is read from: the words selected while typing (or the run at the cursor), else all of the selected thing's text.
  function targets() {
    const h = host();
    if (!h || !h.selected) return { root: null, els: [] };
    let root, els;
    if (h.editing) {
      root = h.editing.live;
      const r = saved || rangeIn(root);
      if (r && !r.collapsed) els = texts(root, r).map((t) => t.parentElement);
      else if (r) {
        // At the cursor: the text it stands in (at a run's end, the run it would type into).
        let at = r.startContainer;
        if (at.nodeType === 1 && r.startOffset > 0 && at.childNodes[r.startOffset - 1]) { at = at.childNodes[r.startOffset - 1]; while (at.nodeType === 1 && at.lastChild) at = at.lastChild; }
        els = [at.nodeType === 3 ? at.parentElement : at];
      } else els = [root];
    } else {
      root = h.liveOf(h.selected);
      if (!root) return { root: null, els: [] };
      els = texts(root).map((t) => t.parentElement);
      if (!els.length) els = [root];
    }
    return { root, els: els.filter((e) => e && root.contains(e)) };
  }

  // ------------------------------------------------------------------ writing a part of the text
  // The selection while the size box or the picker has the keys (the text keeps its place).
  let saved = null;
  // The last range inside the text being typed: Firefox has moved the selection into the size box by the time its focus
  // comes from Tab (no pointerdown before it, as a click has), so the words are taken from here instead.
  let last = null;
  document.addEventListener("selectionchange", () => {
    const h = host(), r = h && h.editing ? rangeIn(h.editing.live) : null;
    if (r) last = r.cloneRange();
  });
  function keep() {
    const h = host();
    if (!h || !h.editing) { saved = null; return; }
    const live = h.editing.live, lastHere = last && live.contains(last.startContainer) && live.contains(last.endContainer) ? last : null;
    saved = rangeIn(live) || saved || lastHere;
    if (saved) saved = saved.cloneRange();
  }
  function restore(live) {
    const was = saved;
    saved = null; // (taken first: focusing the text may run a size box's change again)
    if (!was || !live.contains(was.startContainer)) return rangeIn(live);
    live.focus({ preventScroll: true });
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(was);
    return sel.getRangeAt(0);
  }
  // The word at a cursor (PowerPoint gives a colour or size to the whole word the cursor stands in).
  function wordAt(r) {
    const n = r.startContainer;
    if (n.nodeType !== 3) return null;
    const w = /[\p{L}\p{N}_'’-]/u, s = n.data;
    let a = r.startOffset, b = a;
    while (a > 0 && w.test(s[a - 1])) a -= 1;
    while (b < s.length && w.test(s[b])) b += 1;
    if (a === b) return null;
    const word = document.createRange();
    word.setStart(n, a);
    word.setEnd(n, b);
    return word;
  }
  // The text nodes of the range, split at its ends so that each is wholly inside it.
  function runsOf(r) {
    let sc = r.startContainer, so = r.startOffset, ec = r.endContainer, eo = r.endOffset;
    if (ec.nodeType === 3 && eo > 0 && eo < ec.length) ec.splitText(eo);
    if (sc.nodeType === 3 && so > 0 && so < sc.length) {
      const rest = sc.splitText(so);
      if (ec === sc) { ec = rest; eo -= so; }
      sc = rest;
      so = 0;
    }
    const whole = document.createRange();
    whole.setStart(sc, so);
    whole.setEnd(ec, eo);
    const root = whole.commonAncestorContainer.nodeType === 3 ? whole.commonAncestorContainer.parentNode : whole.commonAncestorContainer;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), out = [];
    while (walk.nextNode()) {
      const t = walk.currentNode;
      if (!t.length || !whole.intersectsNode(t)) continue;
      if (t === sc && so >= t.length) continue;
      if (t === ec && eo === 0) continue;
      if (t.parentElement && t.parentElement.closest('[contenteditable="false"], .katex')) continue;
      out.push(t);
    }
    return out;
  }
  // The <span> (or <mark>) that holds exactly this text node, made when there is none.
  function holder(t, tag, live) {
    const p = t.parentNode;
    if (p !== live && p.localName === tag && p.childNodes.length === 1 && !p.hasAttribute("data-meta")) return p;
    const made = document.createElement(tag);
    t.before(made);
    made.append(t);
    return made;
  }
  const bare = (x) => !x.getAttribute("style") && !x.className;
  const unwrap = (x) => x.replaceWith(...x.childNodes);
  // Spans and marks left with nothing go; two alike side by side become one.
  function tidy(live) {
    for (const x of [...live.querySelectorAll("span, mark")]) {
      if (x.hasAttribute("data-meta") || x.closest('[contenteditable="false"], .katex') || x.classList.contains("katex")) continue;
      if (x.localName === "span" && bare(x)) unwrap(x);
      else if (!x.textContent) x.remove();
    }
    let merged = true;
    while (merged) {
      merged = false;
      for (const x of live.querySelectorAll("span, mark")) {
        const next = x.nextSibling;
        if (next && next.nodeType === 1 && next.localName === x.localName && next.className === x.className
          && (next.getAttribute("style") || "") === (x.getAttribute("style") || "") && !x.hasAttribute("data-meta") && !next.hasAttribute("data-meta") && !x.closest(".katex")) {
          x.append(...next.childNodes);
          next.remove();
          merged = true;
          break;
        }
      }
    }
    live.normalize();
  }
  // change: {tone: "tone-accent"|""} {colour: "#rrggbb"} {size: "size-l"|""} {px: 48} {highlight: "#rrggbb"|null} {caps: true|false}
  function edit(x, change) {
    if ("tone" in change || "colour" in change) {
      x.classList.remove(...TONE_CLASSES);
      x.style.removeProperty("color");
      if (change.tone) x.classList.add(change.tone);
      if (change.colour) x.style.setProperty("color", change.colour);
    }
    if ("size" in change || "px" in change) {
      x.classList.remove(...SIZE_CLASSES);
      x.style.removeProperty("font-size");
      if (change.size) x.classList.add(change.size);
      if (change.px) x.style.setProperty("font-size", change.px + "px");
    }
    if ("font" in change) {
      // {font: "Lato"} one of its own; {font: "", fontClass: "font-serif"} the theme's (none: its body text's).
      x.classList.remove(...FONT_CLASSES);
      x.style.removeProperty("font-family");
      if (change.fontClass) x.classList.add(change.fontClass);
      if (change.font) x.style.setProperty("font-family", fontList(change.font));
    }
    if ("caps" in change) {
      // In capitals or not: off inside a whole text in capitals says so ("none"), as a colour of one's own does.
      x.style.removeProperty("text-transform");
      const drawn = getComputedStyle(x).textTransform === "uppercase";
      if (change.caps !== drawn) x.style.setProperty("text-transform", change.caps ? "uppercase" : "none");
    }
    if (!x.classList.length) x.removeAttribute("class");
    if (!x.getAttribute("style")) x.removeAttribute("style");
  }
  function applyPart(h, change) {
    const live = h.editing.live;
    let r = restore(live);
    if (!r) return false;
    if (r.collapsed) r = wordAt(r);
    if (!r) { r = document.createRange(); r.selectNodeContents(live); }
    const runs = runsOf(r);
    if (!runs.length) return false;
    if ("highlight" in change) {
      for (const t of runs) {
        // Off: the highlight the words stand in goes (a mark wider than the words loses it as a whole).
        for (let x = t.parentElement; x && x !== live; x = x.parentElement) if (x.localName === "mark") { unwrap(x); break; }
        if (change.highlight && change.highlight.startsWith("mark-")) holder(t, "mark", live).classList.add(change.highlight);
        else if (change.highlight) holder(t, "mark", live).style.setProperty("background-color", change.highlight);
      }
    } else {
      for (const t of runs) edit(holder(t, "span", live), change);
    }
    tidy(live);
    // The same words stay selected, so that another change follows on them.
    const first = runs.find((t) => t.isConnected), last = [...runs].reverse().find((t) => t.isConnected);
    if (first && last) {
      const again = document.createRange();
      again.setStart(first, 0);
      again.setEnd(last, last.length);
      getSelection().removeAllRanges();
      getSelection().addRange(again);
    }
    live.dispatchEvent(new Event("input", { bubbles: true })); // (the box fits its text again, the outline follows)
    h.takeNow();
    h.refresh();
    return true;
  }
  // The whole of the selected things: the look on each, taken off the parts of their text that had their own.
  function applyWhole(h, change) {
    const els = [h.selected, ...h.also].filter(Boolean);
    if ("highlight" in change) {
      // A highlight is a <mark> around the words: the text typed in for a moment, all its words (the
      // text stays selected after, endText). One text at a time.
      // (Cells of a table selected, not typed in: a mark around each of those cells' words, editor/tables.js.)
      if (els.length === 1 && h.inner(els[0]).localName === "table" && window.SlideTables) { window.SlideTables.markCells(change.highlight); return; }
      if (els.length > 1) { h.toast("Highlight one text at a time."); return; }
      const shown = h.liveOf(els[0]);
      if (!shown || !h.typableNow(els[0]) || !h.startText(shown)) return;
      h.chooseAll();
      applyPart(h, change);
      h.endText();
      return;
    }
    for (const el of els) {
      for (const x of [...el.querySelectorAll("span, mark")]) {
        if ("tone" in change || "colour" in change) { x.classList.remove(...TONE_CLASSES); x.style.removeProperty("color"); }
        if ("size" in change || "px" in change) { x.classList.remove(...SIZE_CLASSES); x.style.removeProperty("font-size"); }
        if ("caps" in change) x.style.removeProperty("text-transform");
        if ("font" in change) { x.classList.remove(...FONT_CLASSES); x.style.removeProperty("font-family"); }
        if (!x.classList.length) x.removeAttribute("class");
        if (!x.getAttribute("style")) x.removeAttribute("style");
        if (x.localName === "span" && bare(x) && !x.hasAttribute("data-meta")) unwrap(x);
      }
      if ("tone" in change || "colour" in change) {
        el.classList.remove(...TONE_CLASSES);
        if (change.tone) el.classList.add(change.tone);
        if (!el.classList.length) el.removeAttribute("class");
        h.setStyle(el, { color: change.colour || null });
      }
      if ("size" in change || "px" in change) {
        el.classList.remove(...SIZE_CLASSES);
        if (change.size) el.classList.add(change.size);
        if (!el.classList.length) el.removeAttribute("class");
        h.setStyle(el, { "font-size": change.px ? change.px + "px" : null });
      }
      if ("caps" in change) h.setStyle(el, { "text-transform": change.caps ? "uppercase" : null });
      if ("font" in change) {
        for (const target of [el, h.liveOf(el)]) if (target) { target.classList.remove(...FONT_CLASSES); if (change.fontClass) target.classList.add(change.fontClass); if (!target.classList.length) target.removeAttribute("class"); }
        h.setStyle(el, { "font-family": change.font ? fontList(change.font) : null });
      }
    }
    h.commit(true);
    h.place();
    h.refresh();
  }
  function apply(change) {
    const h = host();
    if (!h || !h.selected) return;
    if (h.editing) applyPart(h, change); else applyWhole(h, change);
  }
  // A− and A+: a step through the list of sizes, from the size the text has now (the words selected
  // while typing; a thing selected whose size is its own). False when the theme's steps are meant.
  function step(d) {
    const h = host();
    if (!h || !h.selected) return false;
    const own = /\d/.test(h.styleOf(h.selected, "font-size") || "");
    // Typing with no words selected: the whole text steps, as with the text selected (the theme's steps, or its own size).
    const r = h.editing && rangeIn(h.editing.live);
    if (h.editing && (!r || r.collapsed)) { if (!own) return false; h.endText(); }
    else if (!h.editing && !own) return false;
    keep();
    const now = state().size;
    if (!now) return false;
    const next = d > 0 ? POINTS.find((p) => p > now + 0.01) : [...POINTS].reverse().find((p) => p < now - 0.01);
    if (next) apply({ px: pxOf(next) });
    return true;
  }

  // ------------------------------------------------------------------ the size box: − [24 ▾] +
  function sizeBox(open, smaller, larger) {
    const s = state();
    const wrap = make("span", { className: "edit-ui tx-size", "aria-label": "Font size" });
    wrap.setAttribute("role", "group");
    const input = make("input", { className: "tx-size-input", inputMode: "decimal", value: s.size ? String(s.size) + (s.mixed ? "+" : "") : "",
      title: "Font size in points", "aria-label": "Font size in points" });
    const was = input.value;
    let taken = false;
    input.addEventListener("pointerdown", () => keep());
    input.addEventListener("focus", () => { if (!saved) keep(); input.select(); });
    // Enter, or leaving the box with a new size: taken once.
    const take = () => {
      if (taken) return;
      const n = parseFloat(input.value.replace(",", "."));
      if (!(n >= 1 && n <= 400)) { input.value = was; return; }
      if (String(n) === was) return;
      taken = true;
      apply({ px: pxOf(n) });
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") { event.preventDefault(); take(); back(); }
      else if (event.key === "Escape") { event.preventDefault(); input.value = was; back(); }
      else if (event.key === "ArrowDown" && event.altKey) { event.preventDefault(); open(arrow); }
    });
    input.addEventListener("change", take);
    const back = () => {
      const h = host();
      if (h && h.editing) { const live = h.editing.live; if (saved) restore(live); else live.focus({ preventScroll: true }); }
      else input.blur();
    };
    const arrow = make("button", { type: "button", className: "tb tx-size-more", title: "Sizes", "aria-label": "Sizes", "aria-haspopup": "true" }, "▾");
    arrow.addEventListener("mousedown", (event) => { event.preventDefault(); keep(); });
    arrow.addEventListener("click", (event) => { event.stopPropagation(); open(arrow); });
    wrap.append(...[smaller, input, arrow, larger].filter(Boolean));
    return wrap;
  }
  // The entries of the sizes' menu: the theme's sizes (classes that follow the theme), then the list.
  function sizeEntries() {
    const h = host(), el = h && h.selected && h.inner(h.selected), shown = el && h.liveOf(el);
    const now = state();
    const cls = el && !h.editing ? (SIZE_CLASSES.find((c) => el.classList.contains(c)) || "") : null;
    // The size each of the theme's steps gives here: the element's own size without a step, times the step.
    let base = 0;
    if (shown) {
      const had = SIZE_CLASSES.filter((c) => shown.classList.contains(c)), inline = shown.style.fontSize;
      shown.classList.remove(...had);
      shown.style.fontSize = "";
      base = parseFloat(getComputedStyle(shown).fontSize);
      shown.classList.add(...had);
      shown.style.fontSize = inline;
    }
    const factor = (c) => { if (!c || !shown) return 1; const probe = document.createElement("span"); probe.className = c; shown.append(probe); const f = parseFloat(getComputedStyle(probe).fontSize) / parseFloat(getComputedStyle(shown).fontSize); probe.remove(); return f; };
    return [
      ...SIZE_NAMES.map(([c, label]) => ({ id: "theme-size-" + (c || "normal"), label: `${label}${base ? " · " + pointsOf(base * factor(c)) : ""}`, note: undefined,
        on: cls === c && !(el && /\d/.test(h.styleOf(el, "font-size") || "")), run: () => apply({ size: c }) })),
      "-",
      ...POINTS.map((p) => ({ id: "size-" + p, label: String(p), on: !now.mixed && now.size === p, run: () => apply({ px: pxOf(p) }) })),
    ];
  }

  // ------------------------------------------------------------------ the colour picker (core/colour.js)
  // kind: "text" (Default, the theme's colours as tone-* classes, Custom, the grid) or "highlight" (No highlight, the
  // theme's as mark-* classes, Custom, the grid). The mark follows what is drawn (colourNow).
  function picker(anchor, kind) {
    if (!window.SlideColour) return;
    keep();
    const h = host();
    const now = colourNow(kind);
    const high = kind === "highlight";
    let value = null;
    if (now && now.tone !== undefined) value = now.tone ? { kind: "role", role: now.tone.replace(/^tone-/, "") } : { kind: "default" };
    else if (now && high && !now.colour) value = { kind: "none" };
    else if (now && high && now.colour.startsWith("tone:")) value = { kind: "role", role: now.colour.slice(5) };
    else if (now) value = { kind: "hex", hex: now.colour };
    let near = null;
    // From a menu (closed by now): under the row's own button, or near the top of the slide.
    if (!anchor || !anchor.getBoundingClientRect || !anchor.getBoundingClientRect().width) {
      const own = document.querySelector(`.tb-context [data-tool="${high ? "text-highlight" : "colour"}"]`), slide = h && h.slideShown();
      near = own && own.getBoundingClientRect().width ? own.getBoundingClientRect() : slide ? slide.getBoundingClientRect() : null;
    }
    let picked = false;
    window.SlideColour.open(anchor, {
      title: high ? "Highlight colour" : "Text colour", value, near,
      defaultLabel: high ? false : "Default", noneLabel: high ? "No highlight" : false,
      pick(v) {
        picked = true;
        if (high) apply({ highlight: v.kind === "none" ? null : v.kind === "role" ? "mark-" + v.role : v.hex });
        else apply(v.kind === "default" ? { tone: "" } : v.kind === "role" ? { tone: "tone-" + v.role } : { colour: v.hex });
      },
      keepFocus: !!(h && h.editing),
      closed() { const hh = host(); if (!picked && hh && hh.editing && saved) restore(hh.editing.live); },
    });
  }

  // ------------------------------------------------------------------ a link's card: Open link, Edit, Remove
  let card = null, cardTimer = null;
  function hideCard() { clearTimeout(cardTimer); if (card) { card.remove(); card = null; } }
  // The thing on the slide that holds the link (its element in the file), typed in for the change, then left.
  function changeLink(a, how) {
    const h = host();
    if (!h) return;
    hideCard();
    const was = !!h.editing;
    if (!was) {
      // (the nearest element typed in: a paragraph alone in its wrapper is typed in as its thing, format 2.0)
      let block = a.parentElement;
      while (block && !block.matches("section") && !(h.sourceOf(block) && h.typableNow(h.sourceOf(block)))) block = block.parentElement;
      if (block && block.matches("section")) block = null;
      const el = block && h.sourceOf(block);
      if (!el || !h.typableNow(el) || !h.startText(block)) { h.toast("This link is drawn from the file. Change it in the Code view."); return; }
    }
    if (!a.isConnected) return;
    if (how === "remove") a.replaceWith(...a.childNodes);
    else a.setAttribute("href", how);
    if (was) { h.editing.live.dispatchEvent(new Event("input", { bubbles: true })); h.takeNow(); h.refresh(); } else h.endText();
  }
  function showCard(a) {
    hideCard();
    const href = a.getAttribute("href") || "";
    card = make("div", { className: "edit-ui tx-link-card" });
    card.setAttribute("role", "tooltip");
    const where = make("span", { className: "tx-link-where", title: href }, href.startsWith("#") ? `Slide ${href.slice(1)}` : href.replace(/^https?:\/\//, "").replace(/\/$/, ""));
    const button = (words, tip, run) => {
      const b = make("button", { type: "button", title: tip }, words);
      b.addEventListener("mousedown", (event) => event.preventDefault());
      b.addEventListener("click", (event) => { event.stopPropagation(); run(); });
      return b;
    };
    // A link to another slide of this presentation: that slide's tile (core/tile.js), and Go to in place of Open link.
    const deck = window.SlideDeck, to = deck && deck.linkTile ? deck.linkTile(a) : null;
    if (to) { card.classList.add("tx-link-slide"); card.append(window.SlideTile({ ...to, caption: true, lazy: false })); }
    card.append(...(to ? (to.missing ? [] : [button("Go to slide", "", () => { hideCard(); deck.go(to.n - 1); })])
      : [where, button("Open link", "Open it in a new tab", () => { hideCard(); window.open(a.href, "_blank", "noopener"); })]),
      button("Edit", "Change the link's address", () => {
        hideCard();
        window.SlideAsk.text("Edit the link", href, "Address (empty removes the link)").then((now) => {
          if (now !== null && a.isConnected) changeLink(a, now || "remove");
        });
      }),
      button("Remove", "Keep the words, without the link", () => changeLink(a, "remove")));
    document.body.append(card);
    window.SlideCore.place(card, a, { flip: true });
    card.addEventListener("pointerleave", () => { cardTimer = setTimeout(hideCard, 300); });
    card.addEventListener("pointerenter", () => clearTimeout(cardTimer));
  }
  document.addEventListener("pointerover", (event) => {
    const a = event.target.closest && event.target.closest(".reveal .slides section a[href]");
    if (!a || a.closest("figure.slide-link, .slide-copy, .edit-ui") || document.querySelector(".edit-dialog")) return;
    clearTimeout(cardTimer);
    cardTimer = setTimeout(() => { if (a.matches(":hover")) showCard(a); }, 450);
    a.addEventListener("pointerleave", () => { clearTimeout(cardTimer); cardTimer = setTimeout(() => { if (card && !card.matches(":hover")) hideCard(); }, 300); }, { once: true });
  });
  document.addEventListener("keydown", (event) => { if (card && event.key === "Escape") hideCard(); }, true);

  window.SlideText = { lookOf, hex, state, apply, step, sizeBox, sizeEntries, picker, keep };
})();
