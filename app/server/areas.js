// A slide's layout areas in its own file (docs/TEXT-AND-LAYOUT.md §7; format SPEC §3, Areas). app/backend/areas.py,
// carried over.
//
// Each slide says its layout and the version it was applied from (`data-layout="two-col 5c1e"` on the
// section) and holds the layout's areas, `<div data-area="…">`, each with the things the layout places
// there in their order. A built-in (flow) layout's areas carry no box: the reader draws their things in
// the slide body as before (theme/deck.js), so `rewrite(text, layouts)` puts each thing in the area the
// layout's CSS draws it in and keeps the things in their order wherever that order is what places them
// (a column of text); two columns say their column by area, and a positioned layout's areas (made in the
// layout editor) carry the slot's box in slide px. Things placed by hand stay outside the areas, before
// (behind) or after (in front), as the layers rule has them (layers.js runs first). Lines of the
// file are moved whole; a thing's lines are indented two more, except where that would change what it
// shows (a <pre>, a <textarea>). Used for a new slide (deck.with_areas) and by looks.js.
//
// Async here: load_layouts (files), version (the hash), ready, rewrite and relayout. The rest works on its arguments.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const areas = S.areas = S.areas || {};

  areas.HEADINGS = new Set(["h1", "h2", "h3"]);

  // A thing is its wrapper, <div class="el el-<type>"> (format 2.0, format/SPEC.md §3): its type is read from the wrapper,
  // the class names from the format's rules (format/rules/slide-html.json, "things"), where they stand once.
  // Python read the rules while the file loaded; here ready() reads them once (the tool's own files do not change),
  // and load_layouts, rewrite and relayout do that themselves. thing_type, shown, heading and assign need them read:
  // called alone, `await S.areas.ready()` first.
  areas.THINGS = null;
  areas.ready = async () => {
    if (!areas.THINGS) areas.THINGS = py.json_loads(await fs.read_text(py.path.join(S.deck.ROOT, "format", "rules", "slide-html.json"))).things;
    return areas.THINGS;
  };
  const things_rules = () => {
    if (!areas.THINGS) throw new Error("areas: the format's rules are not read yet (await S.areas.ready() first)");
    return areas.THINGS;
  };

  const has = (object, key) => object != null && Object.prototype.hasOwnProperty.call(object, key);
  const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
  const words = (text) => String(text).split(/\s+/).filter(Boolean);
  /** str.splitlines(True): the lines, each with its line end. */
  const splitlines = (text) => text.match(/[^\n\r\v\f\x1c-\x1e\x85\u2028\u2029]*(?:\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029])|[^\n\r\v\f\x1c-\x1e\x85\u2028\u2029]+$/g) || [];
  const parsed = (text) => { const parser = new S.layers.Children(text); parser.feed(text); parser.close(); return parser; };
  const slots_of = (data) => (truthy(data.slots) ? data.slots : []);

  areas.classes = (node) => words(node.attrs.class || "");

  /** A wrapper's type (text, picture, video…), null for an element that is no wrapper. */
  areas.thing_type = (node) => {
    const THINGS = things_rules(), said = areas.classes(node);
    if (node.tag !== "div" || !said.includes(THINGS.class)) return null;
    const prefix = THINGS.prefix;
    const found = said.find((c) => c.startsWith(prefix) && has(THINGS.types, c.slice(prefix.length)));
    return found === undefined ? null : found.slice(prefix.length);
  };

  /** What a thing shows: the element its wrapper holds alone; the node itself for a wrapper of several, a group, and an
   *  element that is no wrapper (rewrite() hands the assigners a wrapper's first element). */
  areas.shown = (node) => {
    const kind = areas.thing_type(node);
    return kind && kind !== "group" && node.kids.length === 1 ? node.kids[0] : node;
  };

  /** A title's heading (h1 to h3): a text thing holding one, or the heading element itself. */
  areas.heading = (node, tags = areas.HEADINGS) => {
    const kind = areas.thing_type(node);
    return kind === null || kind === "text" ? [...tags].includes(areas.shown(node).tag) : false;
  };

  /** Every layout by name: the tool's, then the library's own (which win, as looks.js has it), its
   *  areas numbered (deck.areas_numbered). */
  areas.load_layouts = async (library = null) => {
    await areas.ready();
    const found = {};
    for (const folder of [py.path.join(S.deck.APP, "theme", "layouts"), ...(library ? [py.path.join(library, "layouts")] : [])]) {
      if (!(await fs.isdir(folder))) continue;
      for (const name of await fs.listdir(folder)) {
        if (!name.endsWith(".json")) continue;
        // (read by looks.js, which remembers where the file says a number as a float: 64.0 is 64 here, and Python
        // wrote "64.0" into a slide's box and into the hash of the layout's version)
        const data = await S.looks._read_json(py.path.join(folder, name));
        if (data === null) continue;  // (not there, not JSON; Python failed on a file that holds no object, here it is left out)
        found[truthy(data.name) ? data.name : name.slice(0, -5)] = await S.looks._numbered(data);
      }
    }
    return found;
  };

  /** The first four hex digits of a hash of a layout's areas (their boxes, order and links). */
  areas.version = async (data) => {
    // json.dumps({"slots": …, "positioned": …}, sort_keys=True), written out: a number the layout's file says as a
    // float ("x": 64.0) is hashed as Python wrote it, "64.0".
    const value = (s, i, k) => typeof s[k] === "number" ? S.looks.num[S.looks._is_float(data, "slots", i, k) ? "repr" : "str"](s[k]) : py.json_dumps(s[k] === undefined ? null : s[k]);
    const slots = [];
    slots_of(data).forEach((s, i) => {
      if (!py.is_dict(s)) return;
      slots.push("{" + [...(truthy(s.continues) ? [`"continues": ${py.json_dumps(typeof s.continues === "string" ? s.continues : S.looks.num.str(s.continues))}`] : []),
        ...["h", "w", "x", "y"].map((k) => `"${k}": ${value(s, i, k)}`)].join(", ") + "}");
    });
    const said = `{"positioned": ${truthy(data.positioned) ? "true" : "false"}, "slots": [${slots.join(", ")}]}`;
    return (await py.sha1(said)).slice(0, 4);
  };

  /** The number of the layout's area for the slide's heading (the one whose default is a heading), null without one. */
  areas.title_of = (data) => {
    const found = slots_of(data).find((s) => s.default === "heading");
    return found ? found.name : null;
  };

  /** The layout a section is drawn in: the first of its classes that names one, else plain. */
  areas.layout_of = (section, layouts) => {
    for (const name of areas.classes(section)) if (has(layouts, name)) return name;
    return "plain";
  };

  /** Each thing's area on a slide written without areas (a list of numbers, one per thing), as its layout draws it:
   *  the heading that opens it (in a positioned layout, its first heading) in the heading's area, the others one in
   *  each of the other areas in order, the last one taking all that is left. In Two columns they go left and right in
   *  turn. An area that takes what runs over from another starts empty. */
  areas.assign = (name, data, things) => {
    const slots = slots_of(data);
    const title = areas.title_of(data), onto = new Set(slots.filter((s) => truthy(s.continues)).map((s) => s.continues));
    let first = null;
    if (truthy(data.positioned)) { const i = things.findIndex((n) => areas.heading(n)); first = i < 0 ? null : i; }
    else if (things.length && areas.heading(things[0])) first = 0;
    let free = slots.filter((s) => s.name !== title && !onto.has(s.name)).map((s) => s.name);
    if (!free.length) free = slots.map((s) => s.name);
    const out = [];
    let k = 0;
    for (let i = 0; i < things.length; i++) {
      if (title && i === first) { out.push(title); continue; }
      out.push(free.length ? (name === "two-col" ? free[k % free.length] : free[Math.min(k, free.length - 1)]) : null);
      k += 1;
    }
    return out;
  };

  /** Each line one step further in, but the text inside a <pre> or <textarea> (its line breaks and spaces are its
   *  content): the line a <pre> starts on is indented, the lines after it up to its end are not (as the editor writes). */
  areas.indented = (chunk, by = "  ") => areas._outside_pre(chunk, (line) => line.trim() ? by + line : line);

  /** indented's inverse: one step less in, but the text inside a <pre> or <textarea>. */
  areas.dedented = (chunk, by = "  ") => areas._outside_pre(chunk, (line) => line.startsWith(by) ? line.slice(by.length) : line);

  /** The chunk with `change` made to each line that does not start inside a <pre> or <textarea>. */
  areas._outside_pre = (chunk, change) => {
    const out = [];
    let inside = null;
    for (const line of splitlines(chunk)) {
      out.push(inside === null ? change(line) : line);
      let at = 0;
      for (;;) {
        const pattern = inside === null ? /<(pre|textarea)\b/gi : new RegExp(`</${inside}\\s*>`, "gi");
        pattern.lastIndex = at;
        const m = pattern.exec(line);
        if (!m) break;
        inside = inside === null ? m[1].toLowerCase() : null;
        at = m.index + m[0].length;
      }
    }
    return out.join("");
  };

  /** Whether the slide already names its layout's version (data-layout on its <section>) or holds an area (a
   *  <div data-area> directly in the section), read as HTML: the words in a comment, in a code block or in an
   *  attribute's value are not an area. */
  areas.has_areas = (text) => {
    const top = S.deck.SECTION.exec(text || "");
    if (top && /\sdata-layout\s*=/.test(top[2])) return true;
    const parser = parsed(text);
    return [...parser.kids.values()].some(([parent, kids]) => parent.tag === "section" && kids.some((kid) => has(kid.attrs, "data-area")));
  };

  /** The slide's text with its layout's areas, and what was said (or why it was left): [text, said]. `given(name, data,
   *  things)`, when there, says each thing's area and the order they are written in ([areas, order], order null: the
   *  file's); else the layout's own rule (as its CSS draws it: the migration's parity). */
  areas.rewrite = async (text, layouts, given = null) => {
    await areas.ready();
    if (areas.has_areas(text)) return [text, []];
    let said;
    [text, said] = S.layers.rewrite(text);
    const parser = parsed(text);
    const sections = [...parser.kids.values()].map(([p]) => p).filter((p) => p.tag === "section");
    if ((text.replace(/<!--.*?-->/gs, "").match(/<section\b/g) || []).length > 1) return [text, [...said, "more than one <section>: left as it is"]];
    if (sections.length !== 1) return [text, said];  // (an empty slide: nothing to place)
    const section = sections[0];
    const children = parser.kids.get(section)[1];
    const name = areas.layout_of(section, layouts);
    const data = (has(layouts, name) && truthy(layouts[name]) && layouts[name]) || (has(layouts, "plain") && truthy(layouts.plain) && layouts.plain) || { slots: [{ name: "1", default: "heading" }, { name: "2" }] };
    const positioned = truthy(data.positioned);
    const items = children.map((c, k) => k).filter((k) => !S.layers.UNLAYERED.has(children[k].tag) && !S.layers.by_hand(children[k]));
    // (a wrapper by what it holds: its first element tells its area)
    const things = items.map((k) => children[k]).map((c) => areas.classes(c).includes("el") && c.kids.length ? c.kids[0] : c);
    let [placed, turn] = given ? await given(name, data, things) : [areas.assign(name, data, things), null];
    const slots = slots_of(data).filter(py.is_dict);
    if (turn === null || turn === undefined) turn = items.map((k, j) => j);
    const order = slots.map((s) => s.name);  // (the areas in their numbers' order)
    const inside = items.filter((k, j) => j < placed.length && truthy(placed[j]));
    const spans = inside.map((k) => S.layers.whole_lines(text, children[k]));
    if (spans.some((s) => s === null)) return [text, [...said, "two things share a line: left as it is"]];
    // The opening tag of the section gets data-layout.
    const tag_end = text.indexOf(">", section.start) + 1;
    const open_tag = text.slice(section.start, tag_end);
    const new_open = open_tag.slice(0, -1).trimEnd() + ` data-layout="${name} ${await areas.version(data)}">`;
    let first, last, indent;
    if (inside.length) {
      first = spans[0][0];
      last = Math.max(...spans.map(([, e]) => e));
      indent = /^[ \t]*/.exec(text.slice(first))[0];
    } else {
      // No thing for the layout: its (empty) areas go where the layout's layer would stand, before the
      // things placed by hand (behind them all; nothing of theirs is drawn) or at the section's end.
      const rest = children.filter((c) => !S.layers.UNLAYERED.has(c.tag)).map((c) => S.layers.whole_lines(text, c)).filter(Boolean);
      first = last = rest.length ? rest[0][0] : S.layers.rfind(text, "\n", text.lastIndexOf("</section")) + 1;
      indent = rest.length ? /^[ \t]*/.exec(text.slice(first))[0] : "  ";
    }
    const chunks = {};
    inside.forEach((k, i) => { chunks[k] = text.slice(spans[i][0], spans[i][1]); });
    // What lies between the things that are moved (notes, a comment) stays, after the areas.
    const between = [];
    if (inside.length) {
      const covered = py.sorted(spans);
      for (let i = 0; i + 1 < covered.length; i++) {
        const gap = text.slice(covered[i][1], covered[i + 1][0]);
        if (gap.trim()) between.push(gap.endsWith("\n") ? gap : gap + "\n");
      }
    }
    // (a number the layout's file says as a float, "x": 64.0, is written as Python's str() had it)
    const px = (slot, k) => typeof slot[k] === "number" && S.looks._is_float(data, "slots", slots_of(data).indexOf(slot), k) ? S.looks.num.repr(slot[k]) : S.looks.num.str(slot[k]);
    const block = [];
    for (const a of order) {
      const slot = slots.find((s) => s.name === a) || {};
      // A proportional box (the layout editor's) fits every theme; a positioned layout's px box is its own.
      let box = Array.isArray(slot.box) && slot.box.length === 4 ? ` data-box="${slot.box.map(areas._frac).join(" ")}"`
        : positioned && has(slot, "x") ? ` style="left:${px(slot, "x")}px; top:${px(slot, "y")}px; width:${px(slot, "w")}px; height:${px(slot, "h")}px"` : "";
      // An area may continue in another (linked areas), with a box of its own or without (theme/flow.js flow()).
      if (truthy(slot.continues)) box += ` data-continues="${slot.continues}"`;
      const mine = turn.filter((j) => placed[j] === a).map((j) => items[j]);
      if (!mine.length) { block.push(`${indent}<div data-area="${a}"${box}></div>\n`); continue; }
      block.push(`${indent}<div data-area="${a}"${box}>\n`);
      for (const k of mine) {
        const chunk = chunks[k];
        block.push(areas.indented(chunk.endsWith("\n") ? chunk : chunk + "\n"));
      }
      block.push(`${indent}</div>\n`);
    }
    let made = text.slice(0, first) + block.join("") + between.join("") + text.slice(last);
    made = made.slice(0, section.start) + new_open + made.slice(tag_end);
    const moved = inside.length;
    said.push(`${name}: ${order.length} areas (${order.join(", ")}), ${moved} thing${moved !== 1 ? "s" : ""} in them`);
    return [made, said];
  };

  /** A fraction as a slide's data-box writes it: at most four decimals, no trailing zeros (0.5, 0.1667, 1). */
  areas._frac = (value) => {
    const text = S.looks.num.fixed(S.looks.num.float(value), 4).replace(/0+$/, "").replace(/\.+$/, "");
    return text === "-0" || text === "" ? "0" : text;
  };

  /** The slide's text with its areas taken out (each thing back in the section, one step less in) and the
   *  section's data-layout taken off, with the area each of the layout's things was in, in the file's order
   *  ([text, olds]); null when it has no areas, or one of them shares a line with something. */
  areas.unwrap = (text) => {
    const parser = parsed(text);
    const sections = [...parser.kids.values()].map(([p]) => p).filter((p) => p.tag === "section");
    if (sections.length !== 1) return null;
    const section = sections[0];
    const edits = [], olds = [];
    for (const child of parser.kids.get(section)[1]) {
      if (!has(child.attrs, "data-area") || child.attrs["data-area"] === null) continue;
      const area = child.attrs["data-area"];
      const span = S.layers.whole_lines(text, child);
      if (span === null) return null;
      let inner = "";
      for (const kid of child.kids) {
        const lines = S.layers.whole_lines(text, kid);
        if (lines === null) return null;
        inner += areas.dedented(text.slice(lines[0], lines[1]));
        olds.push(area);
      }
      edits.push([span[0], span[1], inner]);
    }
    if (!edits.length) return null;
    for (const [start, end, inner] of edits.reverse()) text = text.slice(0, start) + inner + text.slice(end);
    const tag_end = text.indexOf(">", section.start) + 1;
    const opening = text.slice(section.start, tag_end).replace(/\s+data-layout\s*=\s*"[^"]*"/g, "");
    return [text.slice(0, section.start) + opening + text.slice(tag_end), olds];
  };

  /** Choosing a layout (docs/TEXT-AND-LAYOUT.md §7, Benjamin's rule of 2026-12-22; editor.js relaid says the same): a
   *  `given` for rewrite that keeps each thing in the area of its number, counted in the layout's order. The heading of
   *  the old layout's heading area goes to the new one's. With fewer areas, what was in those that are gone goes last in
   *  the last one, in order; with more, the others are empty. `plan`: the slide's areas in its file's order (ones the
   *  old layout lacks count after its own). */
  areas.by_number = (olds, old_data, new_data, plan) => {
    const headed = (slots) => { const i = slots.findIndex((s) => s.default === "heading"); return i < 0 ? null : i; };

    const given = (_name, _data, things) => {
      const [old_slots, slots] = [old_data, new_data].map((d) => slots_of(d).filter(py.is_dict));
      const before = [...new Set([...old_slots.map((s) => s.name), ...plan])];
      const came = things.map((n, i) => {
        if (i >= olds.length) return 0;
        const at = before.indexOf(olds[i]);
        if (at < 0) throw new S.ValueError(`${olds[i]} is not in list`);
        return at;
      });
      if (!slots.length) return [things.map(() => null), null];
      const old_title = headed(old_slots), title = headed(slots);
      let pick = null;
      if (title !== null) { const i = things.findIndex((n, j) => areas.heading(n, ["h1", "h2", "h3", "h4"]) && came[j] === old_title); pick = i < 0 ? null : i; }
      const to = came.map((c, i) => i === pick ? title : Math.min(c, slots.length - 1));
      // (a heading come from another area stands before what is there)
      const turn = py.sorted(things.map((n, i) => i), (i) => [to[i], i === pick && to[i] !== came[i] ? -1 : came[i], i]);
      return [to.map((t) => slots[t].name), turn];
    };
    return given;
  };

  /** The slide in layout `name` with that layout's areas, its things in them number for number (by_number).
   *  A slide without areas comes back with its areas made by the layout's own rule. */
  areas.relayout = async (text, name, layouts) => {
    await areas.ready();
    const runs_on = /<div\b[^>]*data-area="2"[^>]*data-continues="3"/.test(text);
    const flat = areas.unwrap(text);
    let old_name = null, olds = [], plan = [];
    if (flat) {
      const parser = parsed(text);
      const section = [...parser.kids.values()].map(([p]) => p).find((p) => p.tag === "section");
      old_name = areas.layout_of(section, layouts);
      plan = parser.kids.get(section)[1].filter((c) => has(c.attrs, "data-area") && c.attrs["data-area"] !== null).map((c) => c.attrs["data-area"]);
      [text, olds] = flat;
    }
    const top = S.deck.SECTION.exec(text);  // (the section's own tag: a comment above it may say "<section" too)
    let tag_start;
    if (top) tag_start = top.index + top[1].length;
    else { tag_start = text.indexOf("<section"); if (tag_start < 0) throw new S.ValueError("substring not found"); }
    const tag_end = text.indexOf(">", tag_start) + 1;
    let opening = text.slice(tag_start, tag_end);
    const found = /\sclass\s*=\s*"([^"]*)"/.exec(opening);
    const kept = (found ? words(found[1]) : []).filter((c) => !has(layouts, c));
    const wanted = [...(name !== "plain" ? [name] : []), ...kept];
    opening = opening.replace(/\sclass\s*=\s*"[^"]*"/g, "");
    if (wanted.length) opening = opening.slice(0, -1).trimEnd() + ` class="${wanted.join(" ")}">`;
    text = text.slice(0, tag_start) + opening + text.slice(tag_end);
    if (!flat) return (await areas.rewrite(text, layouts))[0];
    const pick = (key) => has(layouts, key) && truthy(layouts[key]) ? layouts[key] : null;
    const new_data = pick(name) || pick("plain") || {};
    let [made] = await areas.rewrite(text, layouts, areas.by_number(olds, pick(old_name) || {}, new_data, [...plan]));
    if (name === old_name && old_name === "two-col" && runs_on) {  // (its switch stays: the text runs on into the right column)
      made = made.replace(/(<div data-area="2")(?![^>]*data-continues)/, '$1 data-continues="3"');
    }
    return made;
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: the command line (`areas.py [--library DIR] SLIDE.html...`, which printed what would change).
