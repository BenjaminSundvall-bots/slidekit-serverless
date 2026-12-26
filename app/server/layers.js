// A slide's layers in the file's order (format SPEC §3, Layers; docs/TEXT-AND-LAYOUT.md §4). app/backend/layers.py,
// carried over.
//
// Lower in the file is on top, and the layout is one layer: the things the layout places stand together,
// things placed by hand before them (behind) or after them (in front), and no z-index. `rewrite(text)`
// puts an older slide so, drawn as it was: a thing placed by hand keeps its depth (a z-index above 0, or
// standing after the first of the layout's things: in front; a negative z-index, or before them all:
// behind), its z-index is taken out, and the lines of the file are moved whole, never rewritten. Used
// by areas.js.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  const layers = S.layers = S.layers || {};

  layers.VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
  layers.HAND = /(?:^|;)\s*position\s*:\s*absolute/i;
  layers.Z = /(;\s*)?\bz-index\s*:\s*(-?\d+)\s*(;\s*)?/i;
  layers.UNLAYERED = new Set(["aside", "script", "style", "template"]);

  /** str.rfind(sub, 0, end): the last place `sub` stands wholly before `end` (a negative end counts from the text's
   *  end, as Python's does), or -1. */
  layers.rfind = (text, sub, end) => {
    if (end < 0) end = Math.max(0, end + text.length);
    return end - sub.length < 0 ? -1 : text.lastIndexOf(sub, end - sub.length);
  };

  // ---- Python's html.parser.HTMLParser (3.13), as far as Children used it: where each tag starts and ends, its name
  // and attributes. Its patterns are carried over as they are (the same tags must be found in the same places); text,
  // comments, declarations and processing instructions are passed over. One difference in kind: Python fed the text
  // and then closed the parser; here feed() reads to the end at once, which finds the same tags.
  const STARTTAGOPEN = /<[a-zA-Z]/y, ENDTAGOPEN = /<\/[a-zA-Z]/y;
  const COMMENTCLOSE = /--!?>/g, COMMENTABRUPTCLOSE = /-?>/y;
  const TAGFIND = /([a-zA-Z][^\t\n\r\f />]*)(?:[\t\n\r\f ]|\/(?!>))*/y;
  const ATTRFIND = /((?<=['"\t\n\r\f /])[^\t\n\r\f />][^\t\n\r\f /=>]*)([\t\n\r\f ]*=[\t\n\r\f ]*('[^']*'|"[^"]*"|(?!['"])[^>\t\n\r\f ]*))?(?:[\t\n\r\f ]|\/(?!>))*/y;
  const LOCATETAGEND = /[a-zA-Z][^\t\n\r\f />]*[\t\n\r\f /]*(?:(?<=['"\t\n\r\f /])[^\t\n\r\f />][^\t\n\r\f /=>]*(?:[\t\n\r\f ]*=[\t\n\r\f ]*(?:'[^']*'|"[^"]*"|(?!['"])[^>\t\n\r\f ]*))?[\t\n\r\f /]*)*>?/y;
  const ATTR_CHARREF = /&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*)[;=]?/g;
  const CDATA_CONTENT_ELEMENTS = ["script", "style", "xmp", "iframe", "noembed", "noframes"];
  const RCDATA_CONTENT_ELEMENTS = ["textarea", "title"];
  /** pattern.match(text, at): the match that starts just there, or null (the patterns above are sticky). */
  const match_at = (pattern, text, at) => { pattern.lastIndex = at; return pattern.exec(text); };
  // (a named reference is turned into its character only when it is not followed by "="; py.html_unescape knows the
  // references slides hold, Python knew all of HTML's)
  const unescape_attrvalue = (value) => value.replace(ATTR_CHARREF, (ref) => ref.startsWith("&#") || !ref.endsWith("=") ? py.html_unescape(ref) : ref);

  class HTMLParser {
    constructor() { this.rawdata = ""; this.cdata_elem = null; this.interesting = null; this.starttag_text = null; this.pos = 0; }
    get_starttag_text() { return this.starttag_text; }
    set_cdata_mode(elem) {
      this.cdata_elem = elem.toLowerCase();
      this.interesting = this.cdata_elem === "plaintext" ? null : new RegExp("</" + this.cdata_elem + "(?=[\\t\\n\\r\\f />])", "gi");
    }
    clear_cdata_mode() { this.interesting = null; this.cdata_elem = null; }
    feed(data) {
      const rawdata = this.rawdata = data, n = rawdata.length;
      let i = 0;
      while (i < n) {
        if (!this.cdata_elem) {
          i = rawdata.indexOf("<", i);
          if (i < 0) break;  // (text to the end)
        } else {
          if (!this.interesting) break;  // (plaintext: all the rest)
          this.interesting.lastIndex = i;
          const found = this.interesting.exec(rawdata);
          if (!found) break;  // (the element is not closed: text to the end)
          i = found.index;
        }
        this.pos = i;
        let k;
        if (match_at(STARTTAGOPEN, rawdata, i)) k = this.parse_starttag(i);
        else if (rawdata.startsWith("</", i)) k = this.parse_endtag(i);
        else if (rawdata.startsWith("<!--", i)) k = this.parse_comment(i);
        else if (rawdata.startsWith("<?", i)) k = rawdata.indexOf(">", i + 2) < 0 ? -1 : rawdata.indexOf(">", i + 2) + 1;
        else if (rawdata.startsWith("<!", i)) k = this.parse_html_declaration(i);
        else k = i + 1;  // (a "<" that opens nothing is text)
        if (k < 0) break;  // (not finished at the text's end: the rest is passed over)
        i = k;
      }
    }
    close() { /* (feed read to the end) */ }
    parse_html_declaration(i) {
      const rawdata = this.rawdata;
      if (rawdata.slice(i, i + 9) === "<![CDATA[") { const j = rawdata.indexOf("]]>", i + 9); return j < 0 ? -1 : j + 3; }
      const gt = rawdata.indexOf(">", rawdata.slice(i, i + 9).toLowerCase() === "<!doctype" ? i + 9 : i + 2);
      return gt < 0 ? -1 : gt + 1;
    }
    parse_comment(i) {
      // An empty comment is abruptly closed by the first ">" or "->", taking priority over a later "-->" or "--!>" close.
      let match = match_at(COMMENTABRUPTCLOSE, this.rawdata, i + 4);
      if (!match) { COMMENTCLOSE.lastIndex = i + 4; match = COMMENTCLOSE.exec(this.rawdata); }
      return match ? match.index + match[0].length : -1;
    }
    parse_starttag(i) {
      const rawdata = this.rawdata;
      this.starttag_text = null;
      const whole = match_at(LOCATETAGEND, rawdata, i + 1), endpos = whole.index + whole[0].length;
      if (rawdata[endpos - 1] !== ">") return -1;
      this.starttag_text = rawdata.slice(i, endpos);
      const attrs = [], named = match_at(TAGFIND, rawdata, i + 1);
      let k = named.index + named[0].length;
      const tag = named[1].toLowerCase();
      while (k < endpos) {
        const m = match_at(ATTRFIND, rawdata, k);
        if (!m) break;
        let value = m[3];
        if (!m[2]) value = null;
        else if ((value[0] === "'" && value[value.length - 1] === "'") || (value[0] === '"' && value[value.length - 1] === '"')) value = value.slice(1, -1);
        if (value) value = unescape_attrvalue(value);
        attrs.push([m[1].toLowerCase(), value]);
        k = m.index + m[0].length;
      }
      const end = rawdata.slice(k, endpos).trim();
      if (end !== ">" && end !== "/>") return endpos;  // (not a tag after all: text)
      if (end.endsWith("/>")) this.handle_startendtag(tag, attrs);  // XHTML-style empty tag: <span attr="value" />
      else {
        this.handle_starttag(tag, attrs);
        if (CDATA_CONTENT_ELEMENTS.includes(tag) || tag === "plaintext" || RCDATA_CONTENT_ELEMENTS.includes(tag)) this.set_cdata_mode(tag);
      }
      return endpos;
    }
    parse_endtag(i) {
      const rawdata = this.rawdata;
      if (rawdata.indexOf(">", i + 2) < 0) return -1;
      if (!match_at(ENDTAGOPEN, rawdata, i)) return rawdata[i + 2] === ">" ? i + 3 : rawdata.indexOf(">", i + 2) + 1;  // "</>", or a bogus comment
      const whole = match_at(LOCATETAGEND, rawdata, i + 2), j = whole.index + whole[0].length;
      if (rawdata[j - 1] !== ">") return -1;
      this.handle_endtag(match_at(TAGFIND, rawdata, i + 2)[1].toLowerCase());
      this.clear_cdata_mode();
      return j;
    }
    handle_startendtag(tag, attrs) { this.handle_starttag(tag, attrs); this.handle_endtag(tag); }
    handle_starttag() {}
    handle_endtag() {}
  }
  layers.HTMLParser = HTMLParser;

  /** The children of the <section>, with where each starts and ends in the text. `kids` is a Map: a section (its
   *  node) → [the section, its children]; Python's was a dict by the node's id(), so `parser.kids[id(section)][1]` is
   *  `parser.kids.get(section)[1]` here. */
  class Children extends HTMLParser {
    constructor(text) { super(); this.text = text; this.stack = []; this.kids = new Map(); }
    at() { return this.pos; }
    container() {
      if (this.stack.length && this.stack[this.stack.length - 1].tag === "section") return this.stack[this.stack.length - 1];
      return null;
    }
    node(tag, attrs) {
      const start = this.at();
      const node = { tag, attrs: Object.fromEntries(attrs), start, end: start + this.get_starttag_text().length, kids: [] };
      if (this.stack.length) this.stack[this.stack.length - 1].kids.push(node);
      const parent = this.container();
      if (parent !== null) {
        if (!this.kids.has(parent)) this.kids.set(parent, [parent, []]);
        this.kids.get(parent)[1].push(node);
      }
      return node;
    }
    handle_starttag(tag, attrs) {
      const node = this.node(tag, attrs), top = this.stack[this.stack.length - 1];
      if (!layers.VOID.has(tag) && !(top && top.tag === "svg" && !["g", "text", "defs", "marker"].includes(tag))) this.stack.push(node);
    }
    handle_startendtag(tag, attrs) { this.node(tag, attrs); }
    handle_endtag(tag) {
      for (let k = this.stack.length - 1; k >= 0; k--) {
        if (this.stack[k].tag === tag) {
          this.stack[k].end = this.text.indexOf(">", this.at()) + 1;
          this.stack.length = k;
          return;
        }
      }
    }
  }
  layers.Children = Children;

  /** Placed by hand: position:absolute, or a wrapper (a click step's <div class="fragment">) holding only such things. */
  layers.by_hand = (node) => {
    if (layers.HAND.test(node.attrs.style || "")) return true;
    return node.kids.length > 0 && node.kids.every((k) => layers.HAND.test(k.attrs.style || ""));
  };

  /** The new order of a container's things (indexes into `children`), and those whose z-index goes: [order, zs]. */
  layers.plan = (children) => {
    const things = children.map((c, k) => k).filter((k) => !layers.UNLAYERED.has(children[k].tag));
    const hand = {}, z = {};
    for (const k of things) {
      hand[k] = layers.by_hand(children[k]);
      const found = layers.Z.exec(children[k].attrs.style || "");
      z[k] = found ? parseInt(found[2], 10) : 0;
    }
    const autos = things.filter((k) => !hand[k]);
    let order;
    if (!autos.length) {
      // Everything placed by hand: the order it was drawn in (z-index, then the file's).
      order = py.sorted(things, (k) => [z[k], things.indexOf(k)]);
    } else {
      const first = autos[0];
      const behind = [...py.sorted(things.filter((k) => hand[k] && z[k] < 0), (k) => [z[k], k]), ...things.filter((k) => hand[k] && z[k] === 0 && k < first)];
      const front = [...things.filter((k) => hand[k] && z[k] === 0 && k > first), ...py.sorted(things.filter((k) => hand[k] && z[k] > 0), (k) => [z[k], k])];
      order = [...behind, ...autos, ...front];
    }
    return [order, things.filter((k) => layers.Z.test(children[k].attrs.style || ""))];
  };

  /** The element's first tag without its z-index (the rest of the chunk as it was). */
  layers.unz = (chunk) => {
    const end = chunk.indexOf(">") + 1;
    let tag = chunk.slice(0, end);
    const style = /\bstyle\s*=\s*"([^"]*)"/.exec(tag);
    if (!style) return chunk;
    const start = style.index + style[0].length - 1 - style[1].length;  // (where the value starts)
    const cleaned = style[1].replace(new RegExp(layers.Z.source, "gi"), (all, before, number, after) => before && after ? "; " : "").trim().replace(/;+$/, "").trim();
    tag = tag.slice(0, start) + cleaned + tag.slice(start + style[1].length);
    if (!cleaned) tag = tag.replace(/\s+style\s*=\s*""/g, "");
    return tag + chunk.slice(end);
  };

  /** The element's span widened to whole lines (its indent and newline): [start, end], or null when it shares a line. */
  layers.whole_lines = (text, node) => {
    const start = layers.rfind(text, "\n", node.start) + 1;
    let end = text.indexOf("\n", node.end);
    end = end < 0 ? text.length : end + 1;
    if (text.slice(start, node.start).trim() || text.slice(node.end, end).trim()) return null;
    return [start, end];
  };

  /** The section put in order: [the text, what was said], or null. `skip`: a Set. */
  layers.once = (text, skip) => {
    const parser = new Children(text);
    parser.feed(text);
    parser.close();
    for (const [parent, children] of py.sorted([...parser.kids.values()], (pc) => -pc[0].start)) {
      if (skip.has(parent.start)) continue;
      const [order, zs] = layers.plan(children);
      const things = children.map((c, k) => k).filter((k) => !layers.UNLAYERED.has(children[k].tag));
      if (order.length === things.length && order.every((k, i) => k === things[i]) && !zs.length) continue;
      const name = "<section>";
      const line = text.slice(0, parent.start).split("\n").length;
      const spans = things.map((k) => layers.whole_lines(text, children[k]));
      if (spans.some((s) => s === null)) {
        skip.add(parent.start);
        return [text, `${name} (line ${line}): two things share a line; left as it is`];
      }
      const chunks = {};
      things.forEach((k, i) => { chunks[k] = text.slice(spans[i][0], spans[i][1]); });
      for (const k of zs) chunks[k] = layers.unz(chunks[k]);
      // Each thing's lines take the thing that now stands there; what lies between (notes, blank lines) stays.
      const out = [];
      let at = 0;
      spans.forEach(([s, e], i) => { out.push(text.slice(at, s), chunks[order[i]]); at = e; });
      out.push(text.slice(at));
      const moved = things.map((slot, i) => [slot, order[i]]).filter(([slot, k]) => slot !== k).map(([, k]) => children[k].tag);
      const said = `${name} (line ${line}): ` + [
        moved.length ? "in the order they are drawn in (" + moved.map((t) => "<" + t + ">").join(", ") + ")" : "",
        zs.length ? `${zs.length} z-index taken out` : ""].filter(Boolean).join(", ");
      return [out.join(""), said];
    }
    return null;
  };

  /** The slide's text with its layers in order, and a list of what changed (or why it could not): [text, said]. */
  layers.rewrite = (text) => {
    const said = [], skip = new Set();
    for (let n = 0; n < 100; n++) {
      const done = layers.once(text, skip);
      if (done === null) break;
      text = done[0];
      said.push(done[1]);
    }
    return [text, said];
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: the command line (`layers.py SLIDE.html...`, which printed what would change).
