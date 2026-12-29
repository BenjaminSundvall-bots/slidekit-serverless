// manuscript.js: the two texts a slide carries besides what it shows, where they are written.
//
// Speaker notes (<aside class="notes">) are short cues for the person presenting, shown only in
// the speaker view: plain lines, simple lists, bold and italic. In the Slide focus they are a
// strip under the slide, which can be folded away.
//
// The handout text (<aside class="lecture-notes">) is what is said on the slide written out for
// readers: paragraphs, headings, bold and italic, lists, quotes, links, pictures, boxes
// (definition, theorem, proof, note), and maths typed as TeX between \( \) or \[ \]. It is
// shown in Read mode, on the handout page and in the PDF, never on the slide. It is written in
// the Handout focus (Ctrl+M or the Slide | Handout switch in the bar): the whole talk's
// handout as one document, a section per slide in the talk's order, each with a small picture
// of its slide and its title, set as it will be read (theme/deck.css: .handout-text). A
// section shows its text drawn, maths and all; a click into it shows the text to write, its
// maths still drawn and edited in place as on the slide (editor/maths.js: a click, an arrow or
// Backspace into it opens its TeX; $…$ types maths). Writing in section N changes only slide N's aside: the editor goes to that
// slide, and leaving the section saves it (a slide other talks show asks first, as always).
// A slide the talk shows twice has its text once; its later places say where the text is.
//
// Both texts edit the slide file's text, which editor.js keeps: undo, the unsaved mark, one
// commit per save (quick saves merged), the question before a shared slide is saved and the
// history all work as for the slide. Each area rewrites only its own <aside>, in the editor's
// form, makes it when something is first typed and takes it out when it is emptied.
(() => {
  const api = window.SlideEditor.internal;
  const view = window.SlideDeck;
  const deck = view.deck;
  const root = document.documentElement;
  const aside = (kind) => new RegExp(`(^[ \\t]*|)<aside\\b[^>]*\\bclass\\s*=\\s*["'][^"']*(?<![\\w-])${kind}(?![\\w-])[^"']*["'][^>]*>[\\s\\S]*?<\\/aside>[ \\t]*\\n?`, "mi");
  // The slide notes: <aside class="lecture-notes"> (the older class "manuscript" is no longer read: the validator names it).
  const ASIDE = { notes: aside("notes"), manuscript: aside("lecture-notes") };
  const WHOLE = /^\s*(?:<!--[\s\S]*?-->\s*)*<section[\s>]/i;
  const INLINE = { b: "strong", strong: "strong", i: "em", em: "em", a: "a", code: "code", sub: "sub", sup: "sup", br: "br" };
  const BLOCK = { p: "p", div: "p", h1: "h3", h2: "h3", h3: "h3", h4: "h4", blockquote: "blockquote", ul: "ul", ol: "ol" };
  const BOXES = ["definition", "theorem", "proof", "note"];
  const MATHS = { throwOnError: false, delimiters: [{ left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true }, { left: "\\(", right: "\\)", display: false }] };
  const h = window.SlideCore.h;
  const PREFS = "slide-deck-texts";
  // The dragged height stays in this browser (it depends on the screen); folded and the speaker notes shown are preferences.
  const prefs = { height: (window.SlideCore.local.get(PREFS, null) || {}).height, folded: window.SlideCore.pref("editor.notes.folded", false) === true, docNotes: window.SlideCore.pref("editor.notes.speaker", false) === true };
  const keep = () => {
    window.SlideCore.local.set(PREFS, { height: prefs.height });
    window.SlideCore.choose("editor.notes.folded", !!prefs.folded);
    window.SlideCore.choose("editor.notes.speaker", !!prefs.docNotes);
  };
  const ui = {};
  let focusNow = "slide";

  const blockOf = (text, kind) => (text.match(ASIDE[kind]) || [""])[0];
  // A slide's pictures lie in its folder and are written by name relative to it ("robot.svg");
  // they are shown from the library ("/slides/<topic>/<name>/robot.svg").
  const folderBase = (folder) => `/slides/${String(folder || "").split("/").map(encodeURIComponent).join("/")}/`;
  const own = (src) => !!src && !/^(?:[A-Za-z][A-Za-z0-9+.-]*:|[/#?{\\])/.test(src) && !src.split("/").includes("..");
  const shownSrc = (src, folder) => (folder && own(src) ? folderBase(folder) + src : src);
  // Back to the name in the file: the slide's folder taken off, the one given or, where the
  // text was taken out of its area, the folder of whichever slide of the talk it is in.
  const fileSrc = (src, folder) => {
    const bare = (src || "").replace(/^https?:\/\/[^/]+(?=\/)/, "");
    const folders = [folder, ...((window.SlideDeck && window.SlideDeck.deck && window.SlideDeck.deck.slides) || []).map((s) => s.assets)].filter(Boolean);
    const found = folders.find((f) => bare.startsWith(folderBase(f)));
    return found ? decodeURIComponent(bare.slice(folderBase(found).length)) : src || "";
  };

  // ---------------------------------------------------------------- typed text <-> the file's aside
  // What was typed, as the few elements these texts are made of. Whatever else a browser or a
  // paste puts into the text (spans, fonts, styles) is dropped and only its words are kept.
  function inline(node, into) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { into.append(child.data.replace(/\u200b/g, "").replace(/ /g, " ")); continue; } // a browser types no-break spaces around bold words
      if (child.nodeType !== 1) continue;
      // Drawn maths is written back as its TeX (editor/maths.js), the rest of KaTeX's drawing never.
      const tex = window.SlideMaths ? window.SlideMaths.texOf(child) : null;
      if (tex != null) { into.append(tex); continue; }
      if (child.classList.contains("katex")) continue;
      const name = INLINE[child.localName];
      if (name === "br") into.append(document.createElement("br"));
      else if (name) {
        const made = document.createElement(name);
        if (name === "a" && child.getAttribute("href") && !window.SlideSanitize.unsafeUrl(child.getAttribute("href"))) made.setAttribute("href", child.getAttribute("href"));
        inline(child, made);
        if (made.textContent.trim()) into.append(made);
      } else inline(child, into);
    }
  }
  const trimmed = (made) => {
    while (made.lastChild && made.lastChild.localName === "br") made.lastChild.remove();
    return made.textContent.trim() ? made : null;
  };
  const picture = (img) => {
    const area = img.closest("[data-folder]");
    return h("img", { src: fileSrc(img.getAttribute("src"), area ? area.dataset.folder : ""), alt: img.getAttribute("alt") || "" });
  };
  function blocks(node, out) {
    let run = null;
    const flush = () => { if (run && trimmed(run)) out.append(run); run = null; };
    for (const child of node.childNodes) {
      const tag = child.nodeType === 1 ? child.localName : "";
      const box = tag === "div" && BOXES.find((kind) => child.classList.contains(kind));
      const name = tag ? BLOCK[tag] : null;
      if (tag === "img") { flush(); out.append(picture(child)); continue; }
      if (box) {
        flush();
        const made = h("div", { className: "box " + box });
        blocks(child, made);
        if (made.childNodes.length) out.append(made);
      } else if (!name) {
        if (child.nodeType !== 3 && child.nodeType !== 1) continue;
        run = run || document.createElement("p");
        const holder = document.createElement("div");
        holder.append(child.cloneNode(true));
        inline(holder, run);
      } else if (name === "ul" || name === "ol") {
        flush();
        const list = document.createElement(name);
        for (const entry of child.children) {
          if (entry.localName !== "li") continue;
          const item = document.createElement("li");
          inline(entry, item);
          if (trimmed(item)) list.append(item);
        }
        if (list.children.length) out.append(list);
      } else if (child.querySelector("p, div, ul, ol, h1, h2, h3, h4, blockquote, img")) {
        flush();
        blocks(child, out);
      } else {
        flush();
        const made = document.createElement(name);
        inline(child, made);
        if (trimmed(made)) out.append(made);
      }
    }
    flush();
  }

  // The slide file's text with what is in `area` now as its <aside> of `kind`.
  function withAside(text, kind, area) {
    const made = h("aside", { className: kind === "manuscript" ? "lecture-notes" : kind });
    // A cue's chip is written back as the marker it stands for; one shown as its text, as that text.
    const plain = area.querySelector(".pause-chip, .cue-src") ? area.cloneNode(true) : area;
    if (plain !== area) {
      plain.querySelectorAll(".pause-chip").forEach((chip) => chip.replaceWith(chip.dataset.pause || "[pause]"));
      plain.querySelectorAll(".cue-src").forEach((source) => source.replaceWith(source.textContent));
    }
    blocks(plain, made);
    // Speaker notes of a single paragraph are written the short way: <aside class="notes">the words</aside>.
    if (kind === "notes" && made.children.length === 1 && made.firstChild.localName === "p") made.append(...made.firstChild.childNodes), made.firstChild.remove();
    const holder = document.createDocumentFragment();
    holder.append(made);
    const found = text.match(ASIDE[kind]);
    if (!made.textContent.trim() && !made.querySelector("img")) return found ? text.replace(ASIDE[kind], "") : text;
    const lines = (indent) => api.write(holder).trimEnd().split("\n").map((line) => indent + line).join("\n") + "\n";
    if (found) return text.replace(ASIDE[kind], () => lines(found[1] || ""));
    // A new manuscript goes before the speaker notes; otherwise a new aside goes last in the slide.
    const notes = kind === "manuscript" ? text.match(ASIDE.notes) : null;
    if (notes && (notes.index === 0 || text[notes.index - 1] === "\n")) return text.slice(0, notes.index) + lines(notes[1]) + text.slice(notes.index);
    const close = WHOLE.test(text) ? text.toLowerCase().lastIndexOf("</section>") : -1;
    if (close >= 0) {
      const before = text.slice(0, close).replace(/[ \t]+$/, "");
      return before + (before.endsWith("\n") ? "" : "\n") + lines("  ") + text.slice(close);
    }
    return text + (text.endsWith("\n") || !text ? "" : "\n") + lines("");
  }
  // An area shows the aside of `kind` in `text`: drawn (maths rendered) or to write (TeX as typed).
  function load(area, text, kind, topic, drawn) {
    const found = window.SlideSource.parse(text).querySelector(kind === "manuscript" ? "aside.lecture-notes" : "aside." + kind);
    area.textContent = "";
    area.dataset.folder = topic || ""; // the slide's folder, for writing its pictures' names back
    if (found) window.SlideSanitize.clean(found); // (a copy, parsed inert: what the notes hold that the tool does not run stays out of the page)
    if (found) blocks(found, area);
    area.querySelectorAll("img").forEach((img) => img.setAttribute("src", shownSrc(img.getAttribute("src"), topic)));
    if (kind === "notes") chips(area);
    if (drawn && window.renderMathInElement && /\\\(|\\\[|\$\$/.test(area.textContent)) {
      try { window.renderMathInElement(area, MATHS); } catch (error) { /* half-typed TeX stands as typed */ }
    }
    if (!drawn && !area.children.length) area.append(h("p", {}, document.createElement("br")));
    area.dataset.placeholder = PLACEHOLDER[kind] || "";
    blank(area);
  }
  // Cues in speaker notes, the format's markers (format/SPEC.md): "[pause]" (the Teleprompter holds 2 s), "[pause 5s]",
  // "[pause 1.5s]", "[pause 2m]" (a length; a bare number is seconds and is written back with its s), "[next]" (it holds
  // until the slide changes), "[step]" (a fragment step moves the notes on to it), "[step auto]" (the Teleprompter does
  // that click as it scrolls past). In the field they are drawn as small chips, and as their own text, tinted, while the
  // text cursor is on or against one, as Obsidian draws its marks (Benjamin, 2026-12-23): that text is edited as letters,
  // and read again when the cursor leaves it, a chip if it is a cue, plain words if not. The file keeps the text.
  const PAUSE = /\[(?:pause(?:\s+(\d+(?:\.\d+)?)\s*(s|m)?)?|next|step(?:\s+auto)?)\]/gi;
  const lengthOf = (n, unit) => (n === undefined ? "" : unit && unit.toLowerCase() === "m" ? n + "m" : n + "s");
  const markerOf = (m) => (/^\[pause/i.test(m[0]) ? (m[1] === undefined ? "[pause]" : `[pause ${lengthOf(m[1], m[2])}]`) : m[0].toLowerCase().replace(/\s+/g, " "));
  const chipOf = (m) => {
    if (/^\[next\]$/i.test(m[0])) return ["→ next slide", "Next slide: the Teleprompter holds here until you move on"];
    if (/^\[step\]$/i.test(m[0])) return ["▸ click", "A click (a step): the press that shows the slide's next item; the Teleprompter shows the cue, and the notes move on to here"];
    if (/^\[step\s+auto\]$/i.test(m[0])) return ["⚡ auto", "An auto cue: the Teleprompter does the click (the slide's next step) as it scrolls past here, without a press"];
    const said = m[1] === undefined ? "2 s" : m[2] && m[2].toLowerCase() === "m" ? m[1] + " min" : m[1] + " s";
    return ["⏸ " + said, `A pause for the Teleprompter (${said}); put the text cursor on it to change its length`];
  };
  const isChip = (node) => !!node && node.nodeType === 1 && node.classList.contains("pause-chip");
  const isSource = (node) => !!node && node.nodeType === 1 && node.classList.contains("cue-src");
  // Every cue written in the text of `area` drawn as a chip; but one the text cursor `keep` ({node, offset}) is on or
  // against stays its text, tinted (a .cue-src). Returns where that cursor is afterwards, or null when it did not move.
  function chips(area, keep) {
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
    const found = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest(".pause-chip, .cue-src")) continue;
      PAUSE.lastIndex = 0;
      if (PAUSE.test(node.data)) found.push(node);
    }
    let moved = null;
    for (const node of found) {
      PAUSE.lastIndex = 0;
      const parts = document.createDocumentFragment(), pieces = []; // ([text node, its start in node.data])
      const text = (from, to) => { if (to <= from) return; const t = document.createTextNode(node.data.slice(from, to)); parts.append(t); pieces.push([t, from]); };
      let at = 0;
      for (const m of node.data.matchAll(PAUSE)) {
        text(at, m.index);
        const end = m.index + m[0].length;
        if (keep && keep.node === node && keep.offset >= m.index && keep.offset <= end) {
          // (being typed: plain text until the cursor moves on; Firefox typed after a span's end in the wrong place)
          text(m.index, end);
        } else {
          const [said, tip] = chipOf(m);
          const chip = h("span", { className: "pause-chip" + (/auto/i.test(m[0]) ? " auto" : ""), contentEditable: "false", title: tip }, said);
          chip.dataset.pause = markerOf(m);
          parts.append(chip);
        }
        at = end;
      }
      text(at, node.data.length);
      if (keep && keep.node === node && pieces.length) {
        // (the text the cursor was in, or at the end of: a kept cue's text where it is against one)
        const [t, from] = pieces.find(([p, start]) => keep.offset >= start && keep.offset <= start + p.data.length && isSource(p.parentNode))
          || pieces.find(([p, start]) => keep.offset >= start && keep.offset <= start + p.data.length) || pieces[pieces.length - 1];
        moved = { node: t, offset: Math.max(0, Math.min(keep.offset - from, t.data.length)) };
      }
      node.replaceWith(parts);
    }
    return moved;
  }
  // The nodes on each side of a place, past empty texts (and out of a text at its ends).
  const past = (node, back) => { let n = back ? node.previousSibling : node.nextSibling; while (n && n.nodeType === 3 && !n.data) n = back ? n.previousSibling : n.nextSibling; return n; };
  function sides(container, offset) {
    if (container.nodeType === 3) return [offset > 0 ? container : past(container, true), offset < container.data.length ? container : past(container, false)];
    let before = container.childNodes[offset - 1] || null, after = container.childNodes[offset] || null;
    if (before && before.nodeType === 3 && !before.data) before = past(before, true);
    if (after && after.nodeType === 3 && !after.data) after = past(after, false);
    return [before, after];
  }
  // Whether a selection, or a text cursor, is on or against `node` (in it, over it, or right beside it).
  const touches = (range, node) => node.contains(range.startContainer) || node.contains(range.endContainer) || (!range.collapsed && range.intersectsNode(node))
    || sides(range.startContainer, range.startOffset).includes(node) || sides(range.endContainer, range.endOffset).includes(node);
  // The field drawn for where the text cursor is: a cue it leaves read again (a chip, or plain words), every cue typed
  // elsewhere made a chip, and a chip it comes on or against shown as its text, the cursor staying where it stood.
  // A place in the notes as a count of the characters before it, a chip counted as its text, and back: a place that
  // lasts while the field is drawn again (chips made and opened, texts joined).
  function placeOf(container, offset) {
    const r = document.createRange();
    r.selectNodeContents(ui.notes);
    r.setEnd(container, offset);
    const holder = document.createElement("div");
    holder.append(r.cloneContents());
    holder.querySelectorAll(".pause-chip").forEach((chip) => chip.replaceWith(chip.dataset.pause || "[pause]"));
    return holder.textContent.length;
  }
  function placeAt(count) {
    const r = document.createRange();
    const walk = document.createTreeWalker(ui.notes, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.parentElement && n.parentElement.closest(".pause-chip") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (isChip(n)) {
        const length = (n.dataset.pause || "[pause]").length;
        if (count <= 0) { r.setStartBefore(n); r.collapse(true); return r; }
        if (count <= length) { r.setStartAfter(n); r.collapse(true); return r; }
        count -= length;
      } else if (n.nodeType === 3) {
        if (count <= n.data.length) { r.setStart(n, count); r.collapse(true); return r; }
        count -= n.data.length;
      }
    }
    r.selectNodeContents([...ui.notes.children].filter((n) => n.localName !== "br").pop() || ui.notes); // (never into a <br>)
    r.collapse(false);
    return r;
  }
  // Up and Down onto a line that holds only cues (Benjamin, 2026-12-23: Up "skips over the cue row completely"): the
  // browsers pass over a line with no text to stand in. After the key has moved the cursor, a line of cues next to the
  // one it started on and passed over gets it, at the chip edge nearest where it stood (the selection's end, with
  // Shift); the cue there then shows as its text (settle), and the next Up or Down goes on from it.
  const lineOf = (node) => { let n = node; while (n && n.parentNode !== ui.notes) n = n.parentNode; return n && n.nodeType === 1 ? n : null; };
  const onlyCues = (line) => {
    if (!line || !line.querySelector(".pause-chip, .cue-src")) return false;
    const copy = line.cloneNode(true);
    copy.querySelectorAll(".pause-chip, .cue-src").forEach((c) => c.remove());
    return !copy.textContent.trim();
  };
  function lineOfCues(event) {
    if (!/^Arrow(Up|Down)$/.test(event.key) || event.ctrlKey || event.altKey || event.metaKey) return;
    const selection = getSelection();
    if (!selection.rangeCount || !ui.notes.contains(selection.focusNode)) return;
    const from = lineOf(selection.focusNode);
    const next = from && (event.key === "ArrowUp" ? from.previousElementSibling : from.nextElementSibling);
    if (!onlyCues(next)) return;
    const probe = document.createRange();
    probe.setStart(selection.focusNode, selection.focusOffset);
    probe.collapse(true);
    const box = probe.getClientRects()[0] || (selection.focusNode.nodeType === 1 ? selection.focusNode : selection.focusNode.parentElement).getBoundingClientRect();
    const x = box.left, extend = event.shiftKey;
    setTimeout(() => {
      if (!selection.rangeCount || lineOf(selection.focusNode) === next) return; // (the browser went there itself)
      // (the chip edge nearest x: before or after one of its chips, in a text beside it, made when there is none)
      let best = null;
      for (const chip of next.querySelectorAll(".pause-chip, .cue-src")) {
        const r = chip.getBoundingClientRect();
        for (const [edge, after] of [[r.left, false], [r.right, true]]) if (!best || Math.abs(edge - x) < best[0]) best = [Math.abs(edge - x), chip, after];
      }
      if (!best) return;
      const [, chip, after] = best;
      let t = after ? chip.nextSibling : chip.previousSibling;
      if (!t || t.nodeType !== 3) { t = document.createTextNode(""); if (after) chip.after(t); else chip.before(t); }
      const offset = after ? 0 : t.data.length;
      if (extend) selection.extend(t, offset);
      else { const r = document.createRange(); r.setStart(t, offset); r.collapse(true); selection.removeAllRanges(); selection.addRange(r); }
      settle();
    }, 0);
  }
  let pointerX = null, settling = false;
  function settle() {
    if (!ui.notes || settling) return;
    settling = true;
    try {
      const selection = getSelection();
      const inside = document.activeElement === ui.notes && selection.rangeCount && ui.notes.contains(selection.anchorNode) && ui.notes.contains(selection.focusNode);
      let range = inside ? selection.getRangeAt(0) : null;
      // (a selection made backwards, Shift+Up, stays so: its moving end is still the one Shift moves next)
      const backward = !!range && !range.collapsed && (selection.anchorNode !== range.startContainer || selection.anchorOffset !== range.startOffset);
      const put = (r) => {
        if (backward && !r.collapsed) { selection.setBaseAndExtent(r.endContainer, r.endOffset, r.startContainer, r.startOffset); range = selection.getRangeAt(0); return; }
        selection.removeAllRanges(); selection.addRange(r); range = r;
      };
      // (a click on a chip: Firefox puts the cursor in it or selects its words, Chromium selects the chip; it goes to
      // the chip's side nearer the pointer, so that what is typed next goes beside it, never over it)
      if (range) {
        const inChip = (n) => n && (n.nodeType === 1 ? n : n.parentElement).closest(".pause-chip");
        let chip = inChip(range.startContainer);
        if (!chip && !range.collapsed) { const [, after] = sides(range.startContainer, range.startOffset); if (isChip(after) && range.toString().trim() === after.textContent.trim()) chip = after; }
        if (chip && (range.collapsed || inChip(range.endContainer) === chip || !inChip(range.endContainer))) {
          const box = chip.getBoundingClientRect(), r = document.createRange();
          if (pointerX !== null && pointerX < box.left + box.width / 2) r.setStartBefore(chip); else r.setStartAfter(chip);
          r.collapse(true);
          put(r);
        }
      }
      // A cue's text the cursor has left: plain text again, read below.
      // (and one that is no longer just one bracketed word, as when typing goes on after its "]": read again, so only
      // the cue itself stays tinted)
      for (const source of [...ui.notes.querySelectorAll(".cue-src")]) {
        if (range && touches(range, source) && /^\[[^[\]]*\]?$/.test(source.textContent)) continue;
        // (Chromium moves a cursor in a text that is moved out to the paragraph: it is put back in its text)
        const at = range && source.contains(range.startContainer) && range.startContainer.nodeType === 3 ? [range.startContainer, range.startOffset, range.collapsed] : null;
        source.replaceWith(...source.childNodes);
        if (at && at[2]) { const r = document.createRange(); r.setStart(at[0], at[1]); r.collapse(true); put(r); }
      }
      if (!range) ui.notes.normalize(); // (left: a cue typed in pieces is one text again, to be read whole)
      // Cues written in the text drawn as chips (one the cursor is against kept as its text); the cursor kept.
      if (!range || range.collapsed) {
        const moved = chips(ui.notes, range ? { node: range.startContainer, offset: range.startOffset } : null);
        if (moved) { const r = document.createRange(); r.setStart(moved.node, moved.offset); r.collapse(true); put(r); }
      }
      // A chip the cursor is on or against, shown as its text; the cursor stays where it was beside it.
      // (the cursor goes into the cue's text at the end it stood at: a place beside a node that is replaced would slide)
      if (range) {
        for (const chip of [...ui.notes.querySelectorAll(".pause-chip")]) {
          if (!touches(range, chip)) continue;
          const where = (c, o) => (chip.contains(c) ? (pointerX !== null && pointerX < chip.getBoundingClientRect().left + chip.getBoundingClientRect().width / 2 ? "start" : "end")
            : sides(c, o)[0] === chip ? "end" : sides(c, o)[1] === chip ? "start" : null);
          const from = where(range.startContainer, range.startOffset), to = range.collapsed ? from : where(range.endContainer, range.endOffset);
          const source = h("span", { className: "cue-src" }, chip.dataset.pause || "[pause]");
          chip.replaceWith(source);
          // (beside the span, in the text there: Firefox types after a span's last letter in the wrong place)
          const beside = (side) => {
            let t = past(source, side === "start");
            if (!t || t.nodeType !== 3) { t = document.createTextNode(""); if (side === "start") source.before(t); else source.after(t); }
            return [t, side === "start" ? t.data.length : 0];
          };
          if (from || to) {
            const r = range.cloneRange();
            if (from) r.setStart(...beside(from));
            if (to) r.setEnd(...beside(to));
            if (range.collapsed || r.collapsed) r.collapse(true);
            put(r);
          }
        }
      }
    } finally { settling = false; }
  }
  // An area with nothing in it shows grey words that say so (CSS, from data-placeholder): they
  // are not text, so they are never written to the file, never exported, and go on typing.
  const PLACEHOLDER = { notes: "Click to add speaker notes", manuscript: "No slide notes — click to add" };
  const blank = (area) => area.classList.toggle("empty", !area.textContent.trim() && !area.querySelector("img, .katex"));
  const pasteText = (event) => {
    const plain = event.clipboardData && event.clipboardData.getData("text/plain");
    if (!plain) return;
    event.preventDefault();
    // (one address and nothing else: a link, on the words selected or else the address itself, as on the slide: smartpaste.js)
    const smart = window.SlideSmartPaste, href = smart && !smart.plain() && smart.linkOf(plain);
    if (href && smart.putLink(href, plain.trim())) return;
    document.execCommand("insertText", false, plain);
  };
  // (SlideAsk gives the focus and the selection back before it answers, so the link goes on the words chosen.)
  function link(typed) {
    window.SlideAsk.text("Link", "https://", "Address (empty removes the link)").then((address) => {
      if (address === null) return;
      document.execCommand(address && address !== "https://" ? "createLink" : "unlink", false, address);
      typed();
    });
  }
  function formatKeys(event, typed) {
    const keys = window.SlideCore.keys;
    const run = (act) => { event.preventDefault(); event.stopPropagation(); act(); typed(); return true; };
    if (keys.is(event, "text.bold")) return run(() => document.execCommand("bold"));
    if (keys.is(event, "text.italic")) return run(() => document.execCommand("italic"));
    if (keys.is(event, "text.link")) { event.preventDefault(); event.stopPropagation(); link(typed); return true; }
    return false;
  }

  // ---------------------------------------------------------------- the notes strip (Slide focus)
  let notesTimer = null, notesBlock = "", caret = null;
  // A marker ("[step auto]") put where the text cursor was last in this slide's speaker notes, a chip there, and written
  // to the file as one step: true; false when there is no such place (the notes not clicked into since they were shown).
  // (`orEnd`, the notes' own Insert cue: with no such place, at the end of the notes. The text cursor is left after the
  // cue, so the next one, or the next word, follows it.)
  function cueAtCaret(marker, orEnd) {
    if (!ui.notes || ui.under.hidden) return false;
    // (notes emptied by hand hold only the browser's line break: the cue goes in on its own, not into the break)
    const empty = !ui.notes.textContent.trim() && !ui.notes.querySelector(".pause-chip");
    if (empty && !(caret || orEnd)) return false;
    if (empty) ui.notes.replaceChildren();
    let range = !empty && caret && ui.notes.contains(caret.endContainer) ? caret.cloneRange() : null;
    if (!range && !orEnd && !empty) return false;
    if (!range) {
      const last = ui.notes.lastElementChild || ui.notes;
      if (last.lastChild && last.lastChild.localName === "br") last.lastChild.remove(); // (an empty line's own break)
      range = document.createRange();
      range.selectNodeContents(last);
    }
    range.collapse(false);
    // (A space on each side where words, or another cue, stand right beside it.)
    const beside = (back) => { const r = document.createRange(); r.selectNodeContents(ui.notes); if (back) r.setEnd(range.endContainer, range.endOffset); else r.setStart(range.endContainer, range.endOffset); const s = r.toString(); return back ? s.slice(-1) : s.slice(0, 1); };
    const before = beside(true), after = beside(false);
    const mark = document.createComment("");
    range.insertNode(mark);
    range.insertNode(document.createTextNode((before && !/\s/.test(before) ? " " : "") + marker + (after && !/\s/.test(after) ? " " : "")));
    caret = null;
    ui.notes.normalize();
    chips(ui.notes);
    // (the cursor after the cue: it shows as its text there, so its length can be typed at once)
    const spot = document.createTextNode("");
    mark.replaceWith(spot);
    const next = document.createRange();
    next.setStart(spot, 0);
    next.collapse(true);
    if (orEnd) { ui.notes.focus(); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(next); settle(); }
    caret = next;
    blank(ui.notes);
    clearTimeout(notesTimer);
    notesTimer = -1; // (flushNotes writes only what waits)
    flushNotes();
    return true;
  }
  const CUES = [
    ["cue-pause", "Pause", "[pause]", "The Teleprompter holds here for 2 seconds (type [pause 5s] for another length)"],
    ["cue-next", "Next slide", "[next]", "Where you move on to the next slide: the Teleprompter holds here until the slide changes"],
    ["cue-click", "Click", "[step]", "Where you press for the slide's next item: the Teleprompter shows a reminder here"],
    ["cue-auto", "Auto click", "[step auto]", "The Teleprompter does the click itself as it scrolls past here"],
  ];
  function cueMenu() {
    if (!window.SlideToolbar || !window.SlideToolbar.openMenu) return;
    window.SlideToolbar.openMenu(ui.cue, CUES.map(([id, label, marker, note]) => ({ id, label, note, tip: note, run: () => cueAtCaret(marker, true) })));
  }
  function buildStrip() {
    ui.notes = h("div", { className: "notes-area", contentEditable: "true", spellcheck: true, "aria-multiline": "true", "aria-label": "Speaker notes: only you see these, in the presenter view" });
    ui.notes.setAttribute("role", "textbox");
    ui.notes.addEventListener("input", notesTyped);
    // Where the text cursor was last in these notes (a cue goes there: SlideManuscript.cue); gone with the notes shown anew.
    document.addEventListener("selectionchange", () => {
      const selection = getSelection();
      // (only while the field has focus: a selection left in it after a click on + Cue is not where the cursor was)
      if (document.activeElement === ui.notes && selection.rangeCount && ui.notes.contains(selection.anchorNode) && ui.notes.contains(selection.focusNode)) { settle(); caret = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null; }
    });
    // Maths typed and edited in place, as on the slide (editor/maths.js).
    ui.notes.addEventListener("focus", () => { if (window.SlideMaths) window.SlideMaths.typing(ui.notes, true); });
    ui.notes.addEventListener("paste", pasteText);
    // (where a click on a chip was, for the side of it the cursor goes to: settle)
    ui.notes.addEventListener("pointerdown", (event) => { pointerX = event.clientX; });
    // (and the field drawn for the cursor before a key acts: keys pressed fast come before selectionchange, and a
    // Backspace against a chip not yet shown as its text is spent on the chip in Chromium)
    ui.notes.addEventListener("keydown", () => { pointerX = null; settle(); });
    ui.notes.addEventListener("keydown", lineOfCues);
    // Leaving the field: every cue a chip again; the place the cursor was kept, for the next + Cue.
    ui.notes.addEventListener("blur", () => {
      const at = caret && ui.notes.contains(caret.endContainer) ? placeOf(caret.endContainer, caret.endOffset) : null;
      settle();
      caret = at === null ? caret : placeAt(at);
      notesTimer = notesTimer || -1; flushNotes(); // (written: a length typed as a bare number gets its s)
    });
    ui.notes.addEventListener("keydown", (event) => {
      if (formatKeys(event, notesTyped)) return;
      if (window.SlideCore.keys.is(event, "text.insert-cue")) { event.preventDefault(); event.stopPropagation(); cueMenu(); return; }
      if (event.key === "Escape") { event.preventDefault(); ui.notes.blur(); }
    });
    // Insert cue, the strip's one button, in its top right corner: the four cues the Teleprompter reads (the format's
    // markers, format/SPEC.md), put where the text cursor is in the notes, or at their end.
    ui.cue = h("button", { type: "button", className: "notes-cue", title: `Insert a cue for the Teleprompter where the text cursor is in the speaker notes (${window.SlideCore.keys.label("text.insert-cue")})` }, "+ Cue");
    ui.cue.addEventListener("pointerdown", (event) => event.preventDefault()); // (the text cursor stays in the notes)
    ui.cue.addEventListener("click", cueMenu);
    const fold = h("button", { type: "button", className: "notes-fold", title: "Fold the speaker notes away, or open them" });
    fold.addEventListener("click", () => { prefs.folded = !prefs.folded; keep(); place(); });
    ui.fold = fold;
    // The strip's top edge is dragged to make it taller or shorter; a double-click on it folds the
    // strip away or opens it again at the height it had. The height is remembered in this browser.
    const grip = h("div", { className: "notes-grip", title: "Drag to make the speaker notes taller or shorter; double-click to fold them away or open them again" });
    grip.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      const move = (now) => {
        prefs.height = Math.round(innerHeight - now.clientY);
        if (prefs.folded) prefs.folded = false;
        place();
      };
      const up = () => { grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); prefs.height = notesHeight(); keep(); };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
    });
    grip.addEventListener("dblclick", () => { prefs.folded = !prefs.folded; keep(); place(); });
    ui.under = h("div", { className: "edit-ui edit-notes" }, grip, ui.cue,
      h("div", { className: "script-head" }, h("b", {}, "Speaker notes"), h("span", {}, "only you see these, in the presenter view"), fold),
      ui.notes);
    document.body.append(ui.under);
  }
  // The open strip's height: as dragged (at least one line, at most half of the room under the
  // bars); until it is dragged, a steady strip of about three lines ("Click to add speaker notes",
  // as PowerPoint's and Google Slides' notes pane), so the slide stays put from slide to slide.
  function notesHeight() {
    const top = parseFloat(getComputedStyle(root).getPropertyValue("--ws-top")) || 104; // under the bars (workspace.css: --ws-top)
    const room = innerHeight - top, least = 44, most = Math.max(least, Math.round(room * 0.5));
    if (prefs.height) return Math.round(Math.max(least, Math.min(most, prefs.height)));
    return Math.round(Math.max(least, Math.min(Math.round(room / 3), 76)));
  }
  function notesTyped() {
    clearTimeout(notesTimer);
    notesTimer = setTimeout(flushNotes, 200);
  }
  function flushNotes() {
    if (!notesTimer) return;
    clearTimeout(notesTimer);
    notesTimer = null;
    const text = withAside(api.text(), "notes", ui.notes);
    notesBlock = blockOf(text, "notes");
    if (text !== api.text()) api.setText(text, true);
  }
  function place() {
    const open = focusNow === "slide"; // (with the code pane open too: it goes beside the strip, or above it)
    ui.under.hidden = !open;
    root.classList.toggle("noting", open && !prefs.folded);
    root.classList.toggle("notes-folded", open && !!prefs.folded);
    ui.fold.textContent = prefs.folded ? "▴ Show" : "▾ Fold";
    window.dispatchEvent(new Event("resize")); // the editor page makes room for the strip
  }

  // ---------------------------------------------------------------- the Handout focus
  const sections = [];
  let active = null;      // { i, area, kind } being written in
  let timer = null;
  let following = false;  // the editor's slide changes because a section was entered: no scrolling
  const titleOf = (i) => {
    const section = view.slide(i), heading = section && section.querySelector(".slide-body :is(h1, h2, h3)");
    return window.SlideCore.slideName(deck.slides[i].text) || (heading && heading.textContent.trim().replace(/\s+/g, " ")) || window.SlideCore.slideTitle(deck.slides[i].text); // (core.js: its name, then the first text, the layout; never the id)
  };
  const textAt = (i) => (i === api.index ? api.text() : deck.slides[i].text);
  const numbers = () => { let n = 0; return deck.slides.map((s) => (s.hidden ? "–" : String(n += 1))); };

  function buildDoc() {
    ui.doc = h("div", { className: "edit-ui hd-doc", "aria-label": "The slide notes: the whole presentation's text, a section per slide" });
    ui.page = h("div", { className: "hd-page" });
    ui.doc.append(ui.page);
    ui.doc.addEventListener("keydown", (event) => {
      if (!active) return;
      if (formatKeys(event, typed)) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); active.area.blur(); }
    });
    document.body.append(ui.doc);
  }
  // After a change of the outline the document is filled again in the talk's new order; it stays
  // where it was read, and scrolls only if the current slide's section went out of sight.
  function refill() {
    if (!ui.doc || focusNow !== "handout") return;
    const top = ui.doc.scrollTop;
    if (active) { flush(); active = null; }
    fillDoc();
    ui.doc.scrollTop = top;
    const part = sections[api.index];
    if (part) {
      const box = part.getBoundingClientRect(), room = ui.doc.getBoundingClientRect();
      if (box.bottom < room.top || box.top > room.bottom) part.scrollIntoView({ block: "nearest" });
    }
  }
  function fillDoc() {
    ui.page.textContent = "";
    sections.length = 0;
    const no = numbers();
    ui.page.append(h("header", { className: "hd-head" }, h("h1", {}, deck.title || deck.name || deck.lone || ""),
      h("p", {}, "The slide notes: each slide's text, in the presentation's order, as readers get it in Read mode and in the PDF. Click a text to write it.")));
    deck.slides.forEach((slide, i) => {
      const first = deck.slides.findIndex((s) => s.file === slide.file);
      const copy = view.copyOf(view.slide(i), 200);
      copy.removeAttribute("href");
      copy.querySelectorAll("[data-file]").forEach((c) => c.removeAttribute("data-file"));
      copy.querySelectorAll("section").forEach((c) => c.classList.remove("present"));
      const shot = h("button", { type: "button", className: "hd-shot reveal", title: "Work on this slide (the Slide focus)" }, copy);
      shot.addEventListener("click", () => { focus("slide"); view.go(i); });
      const history = h("button", { type: "button", className: "hd-history", title: "This slide's history: earlier versions, with their slide notes" }, "History");
      history.addEventListener("click", () => { focus("slide"); view.go(i); setTimeout(() => api.toggleHistory && api.toggleHistory(), 50); });
      const head = h("div", { className: "hd-title" }, h("b", {}, `${no[i]}. ${titleOf(i)}`),
        slide.hidden ? h("small", {}, "hidden in this presentation") : "", history);
      const part = h("section", { className: "hd-section" + (slide.hidden ? " hidden" : "") + (i === api.index ? " current" : ""), "data-i": i });
      if (first !== i) {
        // One file shown at two places: its text is written once, at the first.
        part.append(h("div", { className: "hd-side" }, shot), h("div", { className: "hd-main" }, head,
          h("p", { className: "hd-again" }, `This is slide ${no[first]} again (one file, shown at two places); its text is with slide ${no[first]}.`)));
        part.classList.add("again");
      } else {
        const text = h("div", { className: "hd-text handout-text", contentEditable: "true", spellcheck: true, "aria-multiline": "true", "aria-label": `Slide notes of slide ${no[i]}` });
        text.setAttribute("role", "textbox");
        const notes = h("div", { className: "hd-notes notes-area", contentEditable: "true", spellcheck: true, "aria-label": `Speaker notes of slide ${no[i]}` });
        for (const [area, kind] of [[text, "manuscript"], [notes, "notes"]]) {
          area.addEventListener("focus", () => enter(i, area, kind));
          area.addEventListener("input", typed);
          area.addEventListener("paste", pasteText);
          area.addEventListener("blur", () => setTimeout(() => leaveIf(area), 0));
        }
        load(text, textAt(i), "manuscript", slide.assets, true);
        load(notes, textAt(i), "notes", slide.assets, !!window.SlideMaths);
        part.append(h("div", { className: "hd-side" }, shot), h("div", { className: "hd-main" }, head, text,
          h("div", { className: "hd-notes-box" }, h("small", {}, "Speaker notes"), notes)));
      }
      sections.push(part);
      ui.page.append(part);
    });
    ui.doc.classList.toggle("with-notes", !!prefs.docNotes);
  }
  // Writing begins in a section: the editor goes to that slide first (saving the one it was on).
  async function enter(i, area, kind) {
    if (active && active.area === area) return;
    if (i !== api.index) {
      if (window.SlideEditor.state().dirty && !(await window.SlideEditor.save())) { area.blur(); return; }
      following = true;
      view.go(i);
      following = false;
      if (api.index !== i) { area.blur(); return; }
    }
    active = { i, area, kind };
    sections.forEach((part) => part.classList.toggle("current", Number(part.dataset.i) === i));
    if (kind === "manuscript") { area.classList.remove("empty"); load(area, api.text(), kind, deck.slides[i].assets, !!window.SlideMaths); }
    // Its maths drawn and edited in place, $…$ typing maths (editor/maths.js); without it, the TeX as typed.
    if (window.SlideMaths) window.SlideMaths.typing(area, true);
    // The text was shown anew to be written: the caret goes into it (at the end) unless the click has put it there.
    const caret = () => {
      const selection = getSelection();
      if (active && active.area === area && document.activeElement === area && !area.contains(selection.anchorNode)) {
        const range = document.createRange();
        range.selectNodeContents(area);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    };
    caret();
    setTimeout(caret, 0);
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (error) { /* lines become <div>, read as paragraphs all the same */ }
    window.SlideToolbar.update();
  }
  function typed() {
    clearTimeout(timer);
    timer = setTimeout(flush, 200);
  }
  function flush() {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    if (!active) return;
    api.setText(withAside(api.text(), active.kind, active.area), true);
  }
  // Leaving a section: its text is shown drawn again and saved.
  async function leaveIf(area) {
    if (!active || active.area !== area || area.contains(document.activeElement) || (ui.doc.contains(document.activeElement) && document.activeElement.closest(".tb-menu"))) return;
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest(".edit-bar, .edit-context, .tb-menu, .tb-pop")) return; // a tool of the bar was used
    flush();
    const { i, kind } = active;
    active = null;
    if (kind === "manuscript") {
      load(area, api.text(), kind, deck.slides[i].assets, true);
      if (!area.textContent.trim() && !area.querySelector("img")) area.classList.add("empty");
    }
    if (window.SlideEditor.state().dirty) await window.SlideEditor.save();
    window.SlideToolbar.update();
  }

  // The tools of the context zone in this focus: a document's, nothing of a slide's layout.
  const act = (run) => () => { if (!active) return; active.area.focus(); run(); typed(); };
  const blockNow = () => {
    const node = getSelection().anchorNode;
    let el = node && (node.nodeType === 1 ? node : node.parentElement);
    while (el && el.parentElement !== active.area) el = el.parentElement;
    return el;
  };
  function box(kind) {
    const el = blockNow();
    if (!el) return;
    if (el.localName === "div" && el.classList.contains("box")) { el.className = kind ? "box " + kind : ""; if (!kind) el.replaceWith(...el.childNodes); return; }
    const made = h("div", { className: "box " + kind });
    el.replaceWith(made);
    made.append(el);
  }
  // The Slide notes' row (toolbar.js GROUPS.handout): registered tools, ids "notes-…" (the slide's row has bold, link…).
  const typing = () => ({ enabled: !!active && active.kind === "manuscript" });
  const t = (id, name, icon, run, keysSaid) => ({ id: "notes-" + id, name, icon, keysSaid, kinds: ["handout"], state: typing, run: act(run) });
  const say = (keys) => window.SlideCore.keys.say(keys);
  // (Registered by tools/notes.js: they act on this file's own state, the field being typed in and the view's settings.)
  const noteTools = () => ([
    t("heading", "A heading in this slide's text", "heading", () => document.execCommand("formatBlock", false, (blockNow() || {}).localName === "h3" ? "p" : "h3")),
    t("bold", "Bold", "bold", () => document.execCommand("bold"), say("Mod+B")),
    t("italic", "Italic", "italic", () => document.execCommand("italic"), say("Mod+I")),
    t("link", "Link", "link", link, say("Mod+K")),
    t("bullets", "A list with dots", "bullets", () => document.execCommand("insertUnorderedList")),
    t("numbered", "A numbered list", "numbered", () => document.execCommand("insertOrderedList")),
    t("maths", "Maths in the line", "tex", () => (window.SlideMaths ? window.SlideMaths.atCursor() : document.execCommand("insertText", false, "\\( x^2 \\)"))),
    { ...t("box", "A box: definition, theorem, proof, note", "box"), type: "choice", run: (c, b) => window.SlideToolbar.openMenu(b, [...BOXES.map((kind) => ({
      label: kind[0].toUpperCase() + kind.slice(1), run: act(() => box(kind)) })), { label: "No box", run: act(() => box("")) }]) },
    { ...t("speaker", "Speaker notes in the document", "notes"), type: "toggle",
      state: () => ({ on: !!prefs.docNotes, tip: prefs.docNotes ? "Hide the speaker notes" : "Show each slide's speaker notes too" }),
      run: () => { prefs.docNotes = !prefs.docNotes; keep(); ui.doc.classList.toggle("with-notes", prefs.docNotes); window.SlideToolbar.update(); } },
    t("quote", "A quote", "quote", () => document.execCommand("formatBlock", false, (blockNow() || {}).localName === "blockquote" ? "p" : "blockquote")),
    t("display", "Maths on a line of its own", "tex", () => {
      if (window.SlideMaths) { window.SlideMaths.atCursor(true); return; }
      document.execCommand("insertParagraph"); document.execCommand("insertText", false, "\\[ E = m c^2 \\]");
    }),
    { ...t("figure", "A picture in the text", "figure"), run: () => {
      const at = active;
      window.SlideEditor.internal.pickPicture(async (blob) => {
        const path = await window.SlideEditor.internal.uploadAs(blob);
        if (!path || !at) return;
        at.area.focus();
        document.execCommand("insertHTML", false, `<img src="${shownSrc(path, deck.slides[at.i].assets)}" alt="">`);
        active = at;
        typed();
      });
    } },
  ]);

  function focus(to) {
    if (to === focusNow) return;
    if (to === "handout") {
      if (root.classList.contains("coding")) api.toggleCode();
      flushNotes();
      // What was selected on the slide is selected again when the slide is back.
      ui.kept = { i: api.index, at: api.selectedAt() };
      if (!ui.doc) buildDoc();
      fillDoc();
      focusNow = "handout";
      root.classList.add("handout-focus");
      place();
      api.setFocusState("handout");
      const here = sections[api.index];
      if (here) here.scrollIntoView({ block: "start" });
    } else {
      if (active) { flush(); active.area.blur(); active = null; }
      focusNow = "slide";
      root.classList.remove("handout-focus");
      place();
      api.show(api.text());
      if (ui.kept && ui.kept.i === api.index) api.selectAt(ui.kept.at);
      api.setFocusState("slide");
    }
  }

  function start() {
    buildStrip();
    document.addEventListener("input", (event) => { const area = event.target.closest && event.target.closest(".notes-area, .hd-text"); if (area) blank(area); });
    place();
    // The Code tab takes the strip's place while it is open.
    let coding = root.classList.contains("coding");
    new MutationObserver(() => { if (root.classList.contains("coding") !== coding) { coding = !coding; place(); } }).observe(root, { attributes: true, attributeFilter: ["class"] });
    sync(api.text());
    window.Reveal.on("slidechanged", () => {
      // In the Handout focus a slide chosen in the outline brings its section into view.
      if (focusNow !== "handout" || following) return;
      const part = sections[api.index];
      sections.forEach((s) => s.classList.toggle("current", s === part));
      if (part) part.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }
  // The model changed from outside (undo, discard, another slide): the areas show its texts.
  let notesOf = -1; // the slide the strip shows the notes of
  function sync(text) {
    if (!ui.notes) return;
    // Another slide always brings its own notes; the same slide only when its notes changed from elsewhere (undo, the Code tab).
    if (api.index !== notesOf || (document.activeElement !== ui.notes && blockOf(text, "notes") !== notesBlock)) {
      notesOf = api.index;
      clearTimeout(notesTimer);
      notesTimer = null;
      notesBlock = blockOf(text, "notes");
      load(ui.notes, text, "notes", (deck.slides[api.index] || {}).assets, !!window.SlideMaths);
      // (A strip that follows its text takes this slide's notes' height.)
    }
  }

  window.SlideManuscript = {
    start, sync, notesHeight, noteTools,
    flush() { flushNotes(); flush(); },
    // The Events panel's "At a cue in the speaker notes" (builds.js): the cue where the text cursor was in the notes.
    cue: cueAtCaret,
    // The status bar's Notes and View → Speaker notes: the strip folded away, or open again.
    fold() { prefs.folded = !prefs.folded; keep(); place(); },
    // For tests/editor-check.py: the text of a slide file with this text (HTML) as its manuscript or notes.
    with(text, html, kind = "manuscript") {
      const area = document.createElement("div");
      area.append(window.SlideSanitize.fragment(html));
      return withAside(text, kind, area);
    },
  };
  window.SlideHandout = { focus, refill };
})();
