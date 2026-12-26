// code.js: the editor's code pane. The slide file's HTML in a plain text editor beside or under
// the slide, with both edited at once: a change on the slide shows in the code at once, text
// typed here redraws the slide after a moment, and what is chosen on either side is lit up on
// the other. editor.js fetches this file the first time the pane is opened (the Code button,
// Ctrl+/ or Ctrl+E while editing); workspace.js lays the two out and remembers how.
//
// Both views edit the same thing, the slide file's text, which editor.js keeps: undo steps,
// the unsaved mark, Save / Discard / Cancel, one commit per save, the question before a
// shared slide is saved and the history all work as in the visual view. What differs: text
// typed here is saved exactly as typed, not put into the visual editor's one-element-per-line
// form. Half-typed HTML never reaches the slide: while the text does not parse cleanly the
// preview keeps its last good state and a line under the editor says what is wrong.
//
// The text editor is a <textarea> with a painted copy behind it for the colours: no library.
(() => {
  const api = window.SlideEditor.internal;
  const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
  const RAW = new Set(["script", "style", "textarea"]);
  // Tags HTML lets you leave unclosed; they are not reported.
  const IMPLIED = new Set(["p", "li", "td", "th", "tr", "dt", "dd", "option", "tbody", "thead", "tfoot", "colgroup"]);
  const INDENT = "  ";
  const ui = {};
  let tags = [];
  let timer;

  // Reads the text's tags in order: for each element where its start tag begins and ends and
  // where the element ends. `broken` says what does not parse cleanly, or is "". The elements
  // come in the order deck.js numbers them, so the n-th here is the n-th on the slide.
  function scan(text) {
    const found = [], open = [];
    let broken = "";
    const token = /<!--[\s\S]*?-->|<\/([A-Za-z][\w:-]*)\s*>|<([A-Za-z][\w:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>|<!--|</g;
    for (let m = token.exec(text); m; m = token.exec(text)) {
      if (m[0] === "<!--") { broken = broken || "a comment is not closed"; break; }
      if (m[0] === "<") { broken = broken || "a tag is not finished (write &lt; for a < in text)"; continue; }
      if (m[0].startsWith("<!--")) continue;
      if (m[1]) {
        const name = m[1].toLowerCase();
        while (open.length && open[open.length - 1].name !== name && IMPLIED.has(open[open.length - 1].name)) open.pop().end = m.index;
        if (open.length && open[open.length - 1].name === name) open.pop().end = m.index + m[0].length;
        else broken = broken || `</${name}> closes nothing`;
        continue;
      }
      const tag = { name: m[2].toLowerCase(), start: m.index, startEnd: m.index + m[0].length, end: m.index + m[0].length };
      found.push(tag);
      if (VOID.has(tag.name) || /\/\s*$/.test(m[3])) continue;
      if (RAW.has(tag.name)) {
        const close = text.toLowerCase().indexOf("</" + tag.name, token.lastIndex);
        if (close < 0) { broken = broken || `<${tag.name}> is not closed`; break; }
        tag.end = token.lastIndex = text.indexOf(">", close) + 1 || text.length;
        continue;
      }
      open.push(tag);
    }
    for (const tag of open) {
      tag.end = text.length;
      if (!IMPLIED.has(tag.name)) broken = broken || `<${tag.name}> is not closed`;
    }
    return { tags: found, broken };
  }

  // The same text with a little colour: comments, tags, and the quoted values inside tags.
  const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function painted(text) {
    let out = "", last = 0;
    const token = /<!--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^<>]*>?/g;
    for (let m = token.exec(text); m; m = token.exec(text)) {
      out += escape(text.slice(last, m.index));
      out += m[0].startsWith("<!--") ? `<i>${escape(m[0])}</i>`
        : `<b>${escape(m[0]).replace(/("[^"]*"|'[^']*')/g, "<u>$1</u>")}</b>`;
      last = m.index + m[0].length;
    }
    return out + escape(text.slice(last)) + "\n";
  }

  function repaint() {
    const text = ui.area.value;
    ui.paint.innerHTML = painted(text);
    const lines = text.split("\n").length;
    if (ui.lines.childElementCount !== lines) ui.lines.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n");
    ui.paint.scrollTop = ui.lines.scrollTop = ui.area.scrollTop;
    ui.paint.scrollLeft = ui.area.scrollLeft;
    drawMarks();
  }

  // ---------------------------------------------------------------- the line ↔ element map
  // The file is one element per line, so an element is a run of lines: the k-th tag here is the
  // k-th element on the slide (deck.js's deckSrc). What is chosen on the slide lights up its
  // lines here; what the cursor is in is chosen on the slide; hovering either side shows a
  // lighter mark on the other.
  let chosen = [], hovered = -1, fromCode = false;
  const lineOf = (offset) => ui.area.value.slice(0, offset).split("\n").length; // from 1
  const lineHeight = () => parseFloat(getComputedStyle(ui.area).lineHeight) || 20;
  function band(k, className) {
    const tag = tags[k];
    if (!tag) return null;
    const first = lineOf(tag.start), last = lineOf(Math.max(tag.start, tag.end - 1));
    const top = parseFloat(getComputedStyle(ui.area).paddingTop) || 0;
    const mark = api.el("div", { className });
    Object.assign(mark.style, { top: top + (first - 1) * lineHeight() - ui.area.scrollTop + "px", height: (last - first + 1) * lineHeight() + "px" });
    mark.dataset.k = k;
    return mark;
  }
  function drawMarks() {
    if (!ui.marks) return;
    ui.marks.replaceChildren(...[...chosen.map((k) => band(k, "code-mark")), hovered >= 0 && !chosen.includes(hovered) ? band(hovered, "code-mark hover") : null].filter(Boolean));
  }
  // The innermost element at a place in the text, or -1.
  function tagAt(offset) {
    let inside = -1;
    tags.forEach((tag, k) => { if (tag.start <= offset && offset < Math.max(tag.end, tag.startEnd + 1)) inside = k; });
    return inside;
  }
  // The elements a stretch of text chooses: those whose start tag it reaches, the outermost of
  // them (not the ones around the whole stretch, such as the <section>); none, the one it is in.
  function tagsIn(from, to) {
    const hit = tags.map((tag, k) => (tag.start < to && tag.startEnd > from ? k : -1)).filter((k) => k >= 0);
    const outer = hit.filter((k) => !hit.some((o) => o !== k && tags[o].start < tags[k].start && tags[o].end >= tags[k].end));
    return outer.length ? outer : [tagAt(from)].filter((k) => k >= 0);
  }
  function scrollTo(k) {
    const tag = tags[k];
    if (!tag) return;
    const y = (lineOf(tag.start) - 1) * lineHeight();
    if (y < ui.area.scrollTop || y > ui.area.scrollTop + ui.area.clientHeight - 2 * lineHeight()) ui.area.scrollTop = Math.max(0, y - ui.area.clientHeight / 3);
  }
  // A lighter outline on the slide for the element under the mouse in the code.
  function outline(k) {
    const shown = k >= 0 ? api.liveAt(k) : null;
    ui.hoverBox.hidden = !shown || chosen.includes(k);
    if (ui.hoverBox.hidden) return;
    const r = shown.getBoundingClientRect();
    Object.assign(ui.hoverBox.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  }

  // ---------------------------------------------------------------- a drag on the slide, followed
  // While something is dragged on the slide, editor.js hands over the file as it would be if let go now
  // (codeDraft): its lines are lit, kept in view, and their values (and place, when the drag takes it out
  // of the layout) change as it moves. The drop's own text comes through sync() and ends the draft.
  function draft(text, ks) {
    if (!ui.panel || ui.panel.hidden || pending || ld) return;
    const was = ui.area.value;
    if (was !== text) {
      setValue(text);
      tags = scan(text).tags;
    }
    chosen = ks;
    ui.marks.classList.add("dragging");
    if (ks.length) scrollTo(ks[0]);
    // A long line: scrolled sideways so that what changes (the numbers) is in view.
    let at = 0;
    while (at < was.length && was[at] === text[at]) at += 1;
    if (was !== text && at < text.length) {
      const x = (at - text.lastIndexOf("\n", at - 1) - 1) * charWidth(), room = ui.area.clientWidth - 60;
      if (x > ui.area.scrollLeft + room || x < ui.area.scrollLeft) ui.area.scrollLeft = Math.max(0, x - room / 2);
    }
    repaint();
  }
  function charWidth() {
    if (!charWidth.w) {
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = getComputedStyle(ui.area).font;
      charWidth.w = ctx.measureText("0000000000").width / 10 || 8;
    }
    return charWidth.w;
  }
  // A new text shown in the code without moving where it is scrolled to.
  function setValue(text) {
    const { scrollTop, scrollLeft } = ui.area;
    ui.area.value = text;
    ui.area.scrollTop = scrollTop;
    ui.area.scrollLeft = scrollLeft;
  }

  // ---------------------------------------------------------------- lines dragged by their handle
  // A handle in the margin by the line numbers, on the line where an element starts or ends, moves the whole
  // element (a one-line element, an <li> or an <img>, is that line). It drops only between elements: in the
  // slide's own list of things, a list, a text box or a layout area (<div data-area>). An <li> taken out of a
  // list becomes a paragraph, a paragraph put into a list an <li>. The layers' rule holds (TEXT-AND-LAYOUT §3b:
  // hand-placed things behind, the layout's things together, hand-placed things in front): a thing goes to the
  // nearest place it may go. The slide follows while dragging; the drop is one step (Ctrl+Z).
  const startsOf = (text) => { const s = [0]; for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) s.push(i + 1); return s; };
  function lineAt(starts, offset) { // (from 0)
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return lo;
  }
  // The whole lines a tag's element takes, and whether it has them to itself (only spaces before and after it).
  function blockOf(text, starts, tag) {
    const l0 = lineAt(starts, tag.start), l1 = lineAt(starts, Math.max(tag.start, tag.end - 1));
    const from = starts[l0], lineEnd = l1 + 1 < starts.length ? starts[l1 + 1] - 1 : text.length;
    const ok = !text.slice(from, tag.start).trim() && !text.slice(tag.end, lineEnd).trim();
    return { l0, l1, from, to: Math.min(text.length, lineEnd + 1), ok, indent: text.slice(from, tag.start) };
  }
  const containerKind = (el, root) => (el === root ? "root" : /^(ul|ol)$/.test(el.localName) ? "list"
    : el.localName === "div" && el.hasAttribute("data-area") ? "area" : el.localName === "div" && el.classList.contains("el-text") ? "box" : null);
  // Where things can be dropped in a text, and which lines can be dragged: null when it does not parse cleanly.
  function analyze(text) {
    if (analyze.text === text) return analyze.out;
    analyze.text = text;
    analyze.out = null;
    const read = scan(text);
    if (read.broken) return null;
    const frag = api.parse(text), els = [...frag.querySelectorAll("*")];
    if (els.length !== read.tags.length || els.some((el, k) => el.localName !== read.tags[k].name)) return null;
    const starts = startsOf(text), out = { text, tags: read.tags, els, starts, containers: [], items: [] };
    const wrap = frag.children.length === 1 && frag.firstElementChild.localName === "section" ? frag.firstElementChild : null;
    const root = wrap || frag;
    for (const c of [root, ...els.filter((el) => el !== root && containerKind(el, root))]) {
      const kind = containerKind(c, root), ck = els.indexOf(c);
      const kids = [...c.children].filter((x) => !api.unlayered(x));
      const blocks = kids.map((x) => blockOf(text, starts, read.tags[els.indexOf(x)]));
      if (blocks.some((b) => !b.ok)) continue;
      let slots;
      if (kids.length) {
        slots = blocks.map((b) => ({ offset: b.from, indent: b.indent }));
        slots.push({ offset: blocks[blocks.length - 1].to, indent: blocks[blocks.length - 1].indent });
      } else if (ck >= 0) {
        const t = read.tags[ck], b = blockOf(text, starts, { start: t.start, end: t.startEnd });
        if (!b.ok) continue;
        slots = [{ offset: b.to, indent: b.indent + INDENT }];
      } else continue;
      const box = { el: c, kind, kids };
      slots.forEach((s, i) => Object.assign(s, { index: i, line: lineAt(starts, s.offset), kind, container: c, box }));
      box.slots = slots;
      out.containers.push(box);
      kids.forEach((x, i) => out.items.push({ k: els.indexOf(x), ...blocks[i] }));
    }
    analyze.out = out;
    return out;
  }
  // The element a line starts or ends (the outermost), to be dragged by the handle; or null.
  function itemAt(line0) {
    const a = analyze(ui.area.value);
    if (!a) return null;
    return a.items.filter((it) => it.l0 === line0 || it.l1 === line0).sort((p, q) => (q.l1 - q.l0) - (p.l1 - p.l0))[0] || null;
  }
  const padTop = () => parseFloat(getComputedStyle(ui.area).paddingTop) || 0;
  const pointerLine = (y) => Math.floor((y - ui.area.getBoundingClientRect().top - padTop() + ui.area.scrollTop) / lineHeight());
  function placeGrip(item) {
    ui.grip.item = item;
    if (!item || ld) { if (!ld) ui.grip.hidden = true; return; }
    const top = padTop() + item.l0 * lineHeight() - ui.area.scrollTop;
    ui.grip.hidden = top < 0 || top > ui.area.clientHeight - lineHeight() / 2;
    ui.grip.style.top = top + "px";
    ui.grip.style.height = lineHeight() + "px";
    const name = analyze(ui.area.value).tags[item.k].name;
    ui.grip.title = `Drag to move this <${name}>${item.l1 > item.l0 ? `, all ${item.l1 - item.l0 + 1} lines` : ""}`;
  }

  let ld = null; // the line drag going on
  // Whether the dragged element may go to a place (the rules above).
  function fits(s) {
    const { name, hand, toP } = ld;
    if (s.kind === "list") return !hand && (name === "li" || name === "p");
    if (s.kind === "box") return !hand && (/^(p|h[1-6]|blockquote|ul|ol)$/.test(name) || (name === "li" && toP));
    if (s.kind === "area") return !hand && (name !== "li" || toP);
    if (name === "li" && !toP) return false;
    const autos = s.box.kids.map((x, i) => (api.handLayer(x) ? -1 : i)).filter((i) => i >= 0);
    if (!autos.length) return true;
    const lo = autos[0], hi = autos[autos.length - 1] + 1;
    return hand ? s.index <= lo || s.index >= hi : s.index >= lo && s.index <= hi;
  }
  // The text with the dragged lines at a place: indented as their new neighbours, renamed <li> or <p> if they changed
  // kind, and a list they left empty taken out. `start` is where the element's tag now begins.
  function compose(s) {
    const { R, block, name } = ld;
    const base = block.match(/^[ \t]*/)[0];
    let b = block.split("\n").map((line, i, all) => (i === all.length - 1 || !line.startsWith(base) ? line : s.indent + line.slice(base.length))).join("\n");
    const to = s.kind === "list" ? (name === "p" ? "li" : null) : name === "li" ? "p" : null;
    if (to) {
      b = b.replace(new RegExp(`^(\\s*)<${name}\\b`, "i"), `$1<${to}`);
      const close = b.toLowerCase().lastIndexOf(`</${name}`);
      if (close >= 0) b = b.slice(0, close) + `</${to}` + b.slice(close + 2 + name.length);
    }
    // A paragraph, heading or list put among the slide's things (or an area's) is a text of its own: in a wrapper (format 2.0).
    if ((s.kind === "root" || s.kind === "area") && /^(p|h[1-6]|blockquote|ul|ol)$/.test(to || name)) b = b.replace(/^([ \t]*)/, `$1<div class="el el-text">`).replace(/\n$/, "</div>\n");
    let text = R.slice(0, s.offset) + b + R.slice(s.offset), start = s.offset + s.indent.length;
    if (ld.empty && s.container !== ld.empty.el) {
      const { from, to: end } = ld.empty, shift = s.offset <= from ? b.length : 0;
      text = text.slice(0, from + shift) + text.slice(end + shift);
      if (s.offset >= end) start -= end - from;
    }
    return { text, start };
  }
  function lineDown(event) {
    if (event.button !== 0 || !ui.grip.item) return;
    event.preventDefault();
    event.stopPropagation();
    if (pending) { clearTimeout(timer); apply(); }
    const a = analyze(ui.area.value), item = a && a.items.find((it) => it.k === ui.grip.item.k && it.from === ui.grip.item.from);
    if (!item) return;
    const text = a.text, el = a.els[item.k];
    let block = text.slice(item.from, item.to);
    if (!block.endsWith("\n")) block += "\n";
    const R = text.slice(0, item.from) + text.slice(item.to), r = analyze(R);
    if (!r) return;
    ld = { orig: text, R, block, name: el.localName, hand: api.handLayer(el), k: item.k, previewed: false,
      toP: !el.querySelector("ul, ol, p, div, table, blockquote, figure, h1, h2, h3, h4, h5, h6"),
      grab: pointerLine(event.clientY) - item.l0 };
    // A list (or a text) this was the only thing in goes too, if the element is put somewhere else.
    const parent = el.parentElement;
    if (parent && (/^(ul|ol)$/.test(parent.localName) || parent.classList.contains("el-text")) &&[...parent.children].filter((x) => !api.unlayered(x)).length === 1) {
      const pk = r.tags.findIndex((t) => t.start === a.tags[a.els.indexOf(parent)].start);
      const pb = pk >= 0 && blockOf(R, r.starts, r.tags[pk]);
      if (pb && pb.ok) ld.empty = { el: r.els[pk], from: pb.from, to: pb.to };
    }
    ld.slots = r.containers.flatMap((c) => c.slots).filter(fits);
    ld.at = ld.slots.find((s) => s.offset === item.from) || null; // (where it is now: no change yet)
    ld.shown = { text, start: a.tags[item.k].start };
    chosen = [item.k];
    ui.marks.classList.add("dragging");
    ui.panel.classList.add("line-dragging");
    ui.grip.setPointerCapture(event.pointerId);
    drawMarks();
  }
  function lineMove(event) {
    if (!ld) return;
    const box = ui.area.getBoundingClientRect(), lh = lineHeight();
    if (event.clientY < box.top + lh) ui.area.scrollTop -= lh / 2; // (near the edge: the code scrolls)
    else if (event.clientY > box.bottom - lh) ui.area.scrollTop += lh / 2;
    const want = pointerLine(event.clientY) - ld.grab;
    let best = null;
    for (const s of ld.slots) { const d = Math.abs(s.line - want); if (!best || d < best.d) best = { s, d }; }
    if (!best || best.s === ld.at) return;
    ld.at = best.s;
    ld.shown = compose(best.s);
    setValue(ld.shown.text);
    tags = scan(ld.shown.text).tags;
    chosen = [tags.findIndex((t) => t.start === ld.shown.start)].filter((k) => k >= 0);
    repaint();
    ld.previewed = true;
    api.preview(ld.shown.text);
  }
  function lineEnd(cancel) {
    if (!ld) return;
    const done = ld;
    ld = null;
    ui.marks.classList.remove("dragging");
    ui.panel.classList.remove("line-dragging");
    if (!cancel && done.shown.text !== done.orig) {
      api.setText(done.shown.text); // one step: Ctrl+Z puts the lines back
      const k = scan(done.shown.text).tags.findIndex((t) => t.start === done.shown.start);
      if (k >= 0) api.selectMany([k]);
    } else {
      setValue(done.orig);
      tags = scan(done.orig).tags;
      if (done.previewed) api.preview(done.orig);
      chosen = [done.k];
    }
    repaint();
    placeGrip(null);
  }

  // Takes what is typed into the editor's model and, when it parses cleanly, onto the slide.
  function apply() {
    pending = false;
    const text = ui.area.value;
    const read = scan(text);
    tags = read.tags;
    api.setText(text);
    const drawn = !read.broken && api.preview(text);
    ui.hint.hidden = !read.broken && drawn;
    ui.hint.textContent = read.broken ? `HTML doesn't parse cleanly here: ${read.broken}. The slide shows the last good version.`
      : "The slide could not be drawn from this text; it shows the last good version.";
  }
  // Text typed and not yet taken into the model: nothing from outside may write over it (sync).
  let pending = false;
  function typed() {
    pending = true;
    repaint();
    clearTimeout(timer);
    timer = setTimeout(apply, 150);
  }

  // Every change goes through insertText, which keeps the text area's own undo (Ctrl+Z) working.
  const insert = (text) => document.execCommand("insertText", false, text);
  function keyDown(event) {
    const area = ui.area, value = area.value, from = area.selectionStart, to = area.selectionEnd;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); area.blur(); return; }
    // One undo history for both panes: Ctrl+Z here takes back a change made on the slide too, and the other way round.
    // (The keys of editor.undo and editor.redo in the preferences.)
    const keys = window.SlideCore.keys, redo = keys.is(event, "editor.redo");
    if (redo || keys.is(event, "editor.undo")) {
      event.preventDefault();
      event.stopPropagation();
      clearTimeout(timer);
      if (area.value !== api.text()) apply();
      api.travel(redo ? 1 : -1);
      return;
    }
    if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Tab indents the lines of the selection (or adds spaces at the cursor), Shift+Tab takes an indent away.
      event.preventDefault();
      if (from === to && !event.shiftKey) { insert(INDENT); return; }
      const first = value.lastIndexOf("\n", from - 1) + 1;
      const last = value.indexOf("\n", Math.max(from, to - 1));
      const block = value.slice(first, last < 0 ? value.length : last);
      const changed = block.split("\n").map((line) => (event.shiftKey ? line.replace(/^ {1,2}/, "") : INDENT + line)).join("\n");
      area.setSelectionRange(first, first + block.length);
      insert(changed);
      area.setSelectionRange(first, first + changed.length);
      return;
    }
    if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
      // A new line starts where this one does, one step further in after an opening tag.
      event.preventDefault();
      const line = value.slice(value.lastIndexOf("\n", from - 1) + 1, from);
      const indent = line.match(/^ */)[0];
      const opened = line.match(/<([A-Za-z][\w:-]*)(?:[^<>"']|"[^"]*"|'[^']*')*>\s*$/);
      const deeper = opened && !VOID.has(opened[1].toLowerCase()) && !/\/\s*>\s*$/.test(line);
      const closes = deeper && value.slice(to).startsWith("</" + opened[1]);
      insert("\n" + indent + (deeper ? INDENT : "") + (closes ? "\n" + indent : ""));
      if (closes) area.setSelectionRange(area.selectionStart - indent.length - 1, area.selectionStart - indent.length - 1);
      return;
    }
    if (event.key === ">" && from === to) {
      // The simple case of closing a tag: "<p>" typed at the end of a line gets its "</p>".
      const before = value.slice(0, from).match(/<([A-Za-z][\w:-]*)(?:[^<>"']|"[^"]*"|'[^']*')*$/);
      const rest = value.slice(from, (value.indexOf("\n", from) + 1 || value.length + 1) - 1);
      if (before && !VOID.has(before[1].toLowerCase()) && !before[0].endsWith("/") && !rest.trim()) {
        event.preventDefault();
        insert(`></${before[1]}>`);
        area.setSelectionRange(from + 1, from + 1);
      }
    }
  }

  // The element the cursor is in is chosen on the slide; a selection over several chooses them all.
  let lastRange = "";
  function cursorMoved() {
    if (document.activeElement !== ui.area) return;
    const from = ui.area.selectionStart, to = ui.area.selectionEnd;
    // Only when the code's own cursor or selection moved (not a Ctrl let go after Ctrl+click on the slide).
    if (`${from}:${to}:${ui.area.value.length}` === lastRange) return;
    lastRange = `${from}:${to}:${ui.area.value.length}`;
    const ks = from === to ? [tagAt(from)].filter((k) => k >= 0) : tagsIn(from, to);
    if (ks.join() === chosen.join()) return;
    fromCode = true;
    api.selectMany(ks);
    fromCode = false;
  }

  function build() {
    ui.area = api.el("textarea", { className: "code-area", spellcheck: false, wrap: "off", autocapitalize: "off" });
    ui.area.setAttribute("aria-label", "The slide file's HTML");
    ui.paint = api.el("pre", { className: "code-paint" });
    ui.paint.setAttribute("aria-hidden", "true");
    ui.lines = api.el("pre", { className: "code-lines" });
    ui.hint = api.el("div", { className: "code-hint", hidden: true });
    ui.hint.setAttribute("role", "status");
    ui.marks = api.el("div", { className: "code-marks" });
    ui.marks.setAttribute("aria-hidden", "true");
    ui.panel = api.el("div", { className: "edit-ui edit-code" },
      api.el("div", { className: "code-box" }, ui.lines, api.el("div", { className: "code-text" }, ui.marks, ui.paint, ui.area)), ui.hint);
    ui.hoverBox = api.el("div", { className: "code-hover-box", hidden: true });
    // The handle for dragging lines, in the margin by the line numbers (shown on the line the mouse is over).
    ui.grip = api.el("div", { className: "code-grip", hidden: true });
    ui.grip.setAttribute("aria-hidden", "true");
    ui.panel.querySelector(".code-box").append(ui.grip);
    ui.grip.addEventListener("pointerdown", lineDown);
    ui.grip.addEventListener("pointermove", lineMove);
    ui.grip.addEventListener("pointerup", () => lineEnd(false));
    ui.grip.addEventListener("lostpointercapture", () => lineEnd(false));
    const box = ui.panel.querySelector(".code-box");
    box.addEventListener("mousemove", (event) => { if (!ld && event.target !== ui.grip) placeGrip(itemAt(pointerLine(event.clientY))); });
    box.addEventListener("mouseleave", () => { if (!ld) placeGrip(null); });
    ui.area.addEventListener("scroll", () => { if (!ld) placeGrip(null); });
    // Esc while dragging lines: they go back where they were, nothing changed.
    window.addEventListener("keydown", (event) => {
      if (!ld || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      lineEnd(true);
    }, true);
    ui.area.addEventListener("input", typed);
    ui.area.addEventListener("keydown", keyDown);
    ui.area.addEventListener("scroll", repaint);
    for (const name of ["keyup", "click", "select", "mouseup"]) ui.area.addEventListener(name, cursorMoved);
    // Hovering a line outlines its element on the slide, lightly.
    ui.area.addEventListener("mousemove", (event) => {
      const box = ui.area.getBoundingClientRect();
      const line = Math.floor((event.clientY - box.top - (parseFloat(getComputedStyle(ui.area).paddingTop) || 0) + ui.area.scrollTop) / lineHeight());
      const starts = ui.area.value.split("\n").slice(0, Math.max(0, line)).reduce((n, l) => n + l.length + 1, 0);
      const text = ui.area.value.split("\n")[line];
      const k = text === undefined ? -1 : tagAt(starts + (text.length - text.trimStart().length));
      if (k !== hovered) { hovered = k; drawMarks(); outline(k); }
    });
    ui.area.addEventListener("mouseleave", () => { hovered = -1; drawMarks(); outline(-1); });
    // Hovering an element on the slide lights its lines here, lightly.
    document.addEventListener("pointerover", (event) => {
      if (ui.panel.hidden || !event.target.closest || !event.target.closest(".reveal .slides section")) return;
      let node = event.target;
      while (node && node.deckFile === undefined && !(node.matches && node.matches("section"))) node = node.parentElement;
      const k = node && node.deckFile !== undefined ? node.deckFile : -1; // (the file's number: areas count; editor.js)
      if (k !== hovered) { hovered = k; drawMarks(); }
    });
    document.body.append(ui.panel, ui.hoverBox);
  }

  // While the Code tab is open the slide beside it is its preview.
  function split(on) {
    // The editor page (workspace.js) makes room for the panel when the page says the tab is open.
    document.documentElement.classList.toggle("coding", on);
    window.Reveal.layout();
  }

  window.SlideCode = {
    open(text) {
      if (!ui.panel) build();
      ui.panel.hidden = false;
      split(true);
      this.sync(text);
      ui.area.focus();
      ui.area.setSelectionRange(0, 0);
    },
    close() {
      this.flush();
      ui.panel.hidden = true;
      split(false);
    },
    // What was typed in the last instant goes into the model now (before a save, say).
    flush() {
      clearTimeout(timer);
      if (ui.panel && !ui.marks.classList.contains("dragging") && ui.area.value !== api.text()) apply(); // (a drag's draft is not typed)
    },
    // The model changed from outside (the slide, undo, a file changed on disk, another slide):
    // show its text, keeping the place the code was scrolled to and, when it can, the cursor.
    sync(text) {
      if (!ui.panel || ld) return; // (lines being dragged: the drop brings the text)
      ui.marks.classList.remove("dragging"); // (a drag on the slide, if any, is over)
      if (ui.area.value === text || pending) return; // (typing not yet taken in is newer: apply() takes it in)
      const { scrollTop, selectionStart, selectionEnd } = ui.area;
      ui.area.value = text;
      ui.area.scrollTop = scrollTop;
      if (document.activeElement === ui.area) ui.area.setSelectionRange(Math.min(selectionStart, text.length), Math.min(selectionEnd, text.length));
      const read = scan(text);
      tags = read.tags;
      ui.hint.hidden = true;
      repaint();
    },
    // What is chosen on the slide, by the elements' places in the file: their lines light up, and come into view.
    selected(ks) {
      if (!ui.panel || ld) return;
      chosen = ks;
      drawMarks();
      if (!fromCode && ks.length && document.activeElement !== ui.area) scrollTo(ks[0]);
    },
    // (For the checks: the lines lit up, as [first, last] from 1.)
    marks: () => chosen.map((k) => tags[k] && [lineOf(tags[k].start), lineOf(Math.max(tags[k].start, tags[k].end - 1))]).filter(Boolean),
    broken: (text) => scan(text).broken,
    draft,
    // (For the checks: whether lines are being dragged, and the lines a line's handle would take, as [first, last] from 1.)
    lineDragging: () => !!ld,
    handleAt: (line) => { const it = itemAt(line - 1); return it ? [it.l0 + 1, it.l1 + 1] : null; },
    // Show code: the element's block lit up and scrolled to the middle, the slide keeping the keys.
    reveal(k) {
      if (!ui.panel || !tags[k]) return;
      chosen = [k];
      drawMarks();
      scrollTo(k);
    },
  };
})();
