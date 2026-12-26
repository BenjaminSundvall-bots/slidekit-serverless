// format/sanitize.py carried over: what a reader must not run (format/SPEC.md, "What a reader must not run"), taken
// out of a slide's HTML text.
//
//     S.sanitize.clean(text) → [text, how many were taken out]
//     S.sanitize.clean(text, true) → the same with the slide's own code left in (below)
//
// The same rules as the pages' app/core/sanitize.js, which cleans every slide before it is drawn; this one is for
// what is written without a page: the export's one file (html_out.js) holds its slides cleaned.
//
// Taken out: <script> (an SVG one too), <iframe>, <object>, <embed>, <frame>, <frameset>, <applet>, <portal>,
// <fencedframe>, <base>, <link> and <meta http-equiv>, each with what it holds; every attribute whose name starts with
// "on"; srcdoc; data-background-iframe; a javascript: or vbscript: address, or a data: one that is HTML or script, in an
// attribute that holds an address; a style or srcset holding a javascript: address; an SVG animation setting one. A slide
// without any of it comes back byte for byte; a tag that loses an attribute is written again with the rest, values
// escaped.
//
// Python read the tags with its standard library's html.parser.HTMLParser (3.13). That reader is carried over here as
// far as the cleaner used it (start tags with their attributes, end tags, comments, declarations and the elements
// whose content is text: script, style, textarea …), with the same patterns, so that the two find the same tags in
// the same places. What it did with text and character references between tags is left out: the cleaner had no use
// for them, and a reference never hides a "<".
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  const sanitize = S.sanitize = S.sanitize || {};

  sanitize.DROP = new Set(["script", "iframe", "object", "embed", "frame", "frameset", "applet", "portal", "fencedframe", "base", "link"]);
  sanitize.VOID = new Set(["embed", "frame", "base", "link", "meta"]);  // (no end tag: the tag alone is taken out)
  sanitize.ADDRESS = new Set(["href", "xlink:href", "src", "action", "formaction", "poster", "data", "data-src", "codebase", "background",
    "lowsrc", "dynsrc", "cite", "longdesc", "ping", "data-background-image", "data-background-video", "data-preview-link"]);
  sanitize.LISTS = new Set(["srcset", "style"]);
  sanitize.ATTRIBUTES = new Set(["srcdoc", "data-background-iframe"]);
  sanitize.ANIMATION = new Set(["animate", "set", "animatetransform", "animatemotion"]);
  sanitize.ANIMATED = ["to", "from", "values", "by"];
  sanitize.FOREIGN = new Set(["svg", "math"]);
  // (Python's \s and \b, which know every language's spaces and letters.)
  const SPACE = "[\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
  sanitize.BAD_DATA = new RegExp("^data:" + SPACE + "*(?:text/html|application/xhtml\\+xml|(?:text|application)/xml|(?:text|application)/(?:x-)?(?:java|ecma|vb)script)(?![\\p{L}\\p{N}_])", "u");

  /** Whether an address runs code: javascript: or vbscript:, or data: that is HTML or script. As the browser reads
   *  it: tabs and line breaks anywhere and leading control characters and spaces do not count; any case. */
  sanitize.unsafe_url = (value) => {
    const v = String(value || "").replace(/[\t\n\r]/g, "").replace(/^[\x00-\x20]+/, "").toLowerCase();
    return v.startsWith("javascript:") || v.startsWith("vbscript:") || sanitize.BAD_DATA.test(v);
  };

  /** A value holding several addresses (srcset, a style's url()): a javascript: or vbscript: one anywhere in it. */
  sanitize.holds_script = (value) => /(?:java|vb)script:/i.test(String(value || "").replace(/[\x00-\x20]/g, ""));

  sanitize.bad_attribute = (name, value) => {
    name = name.toLowerCase();
    return name.startsWith("on") || sanitize.ATTRIBUTES.has(name) || (sanitize.ADDRESS.has(name) && sanitize.unsafe_url(value)) ||
      (sanitize.LISTS.has(name) && sanitize.holds_script(value));
  };

  /** Whether the element goes, with what it holds. */
  sanitize.dropped = (tag, attrs) => sanitize.DROP.has(tag) || (tag === "meta" && attrs.some(([n]) => n === "http-equiv")) ||
    (sanitize.ANIMATION.has(tag) && attrs.some(([n, v]) => sanitize.ANIMATED.includes(n) && sanitize.holds_script(v)));

  // ---- html.parser's patterns (Lib/html/parser.py), each matched at one place ("y") ----
  const starttagopen = /<[a-zA-Z]/y, endtagopen = /<\/[a-zA-Z]/y;
  const commentclose = /--!?>/g, commentabruptclose = /-?>/y;
  const attr_charref = /&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*)[;=]?/g;
  const tagfind_tolerant = /([a-zA-Z][^\t\n\r\f />]*)(?:[\t\n\r\f ]|\/(?!>))*/y;
  const attrfind_tolerant = /((?<=['"\t\n\r\f /])[^\t\n\r\f />][^\t\n\r\f /=>]*)([\t\n\r\f ]*=[\t\n\r\f ]*('[^']*'|"[^"]*"|(?!['"])[^>\t\n\r\f ]*))?(?:[\t\n\r\f ]|\/(?!>))*/y;
  const locatetagend = /[a-zA-Z][^\t\n\r\f />]*[\t\n\r\f /]*(?:(?<=['"\t\n\r\f /])[^\t\n\r\f />][^\t\n\r\f /=>]*(?:[\t\n\r\f ]*=[\t\n\r\f ]*(?:'[^']*'|"[^"]*"|(?!['"])[^>\t\n\r\f ]*))?[\t\n\r\f /]*)*>?/y;
  const CDATA_CONTENT_ELEMENTS = ["script", "style", "xmp", "iframe", "noembed", "noframes"];
  const RCDATA_CONTENT_ELEMENTS = ["textarea", "title"];
  const at = (pattern, text, i) => { pattern.lastIndex = i; return pattern.exec(text); };
  const strip = (text) => text.replace(new RegExp("^" + SPACE + "+|" + SPACE + "+$", "g"), "");

  // Character references in an attribute's value: a numeric one always; a named one only when it is exactly a name
  // HTML knows and no "=" follows it (_replace_attr_charref).
  const _unescape_attrvalue = (s) => s.replace(attr_charref, (ref) => {
    if (ref.startsWith("&#")) return py.html_unescape(ref);
    const table = S.entities || { named: {}, legacy: [] }, name = ref.slice(1);
    const known = name.endsWith(";") ? Object.prototype.hasOwnProperty.call(table.named, name.slice(0, -1)) : !name.endsWith("=") && table.legacy.includes(name);
    return known ? py.html_unescape(ref) : ref;
  });

  /** The slide's text without what a reader must not run, and how many elements were cleaned (0: the text as it was). */
  /** `code` (added here, not in sanitize.py: the preference slides.scripts, Benjamin 2026-12-26): the slide's own code
   *  stays, a <script>, the on… attributes and a javascript: address; everything else goes as before. */
  sanitize.clean = (text, code = false) => {
    const javascript = (v) => String(v || "").replace(/[\t\n\r]/g, "").replace(/^[\x00-\x20]+/, "").toLowerCase().startsWith("javascript:");
    const dropped = (tag, attrs) => !(code && tag === "script") && sanitize.dropped(tag, attrs);
    const bad_attribute = (name, v) => !(code && (name.startsWith("on") || (sanitize.ADDRESS.has(name) && javascript(v)))) && sanitize.bad_attribute(name, v);
    // (_Cleaner: the reader and what it does at each tag, in one place.)
    const cuts = [], n = text.length;
    let removed = 0, skip = null /* [tag, depth, start offset] while inside an element that goes */, foreign = 0;
    let cdata_elem = null, interesting = null;

    const set_cdata_mode = (elem) => {
      // Inside <svg> or <math> a <style> is not raw text for a browser: what is in it is read as tags, and is cleaned.
      if (elem === "style" && foreign) return;
      cdata_elem = elem.toLowerCase();
      interesting = cdata_elem === "plaintext" ? null : new RegExp("</" + cdata_elem + "(?=[\\t\\n\\r\\f />])", "gi");
    };
    const clear_cdata_mode = () => { cdata_elem = null; interesting = null; };

    const _start = (start, source, tag, attrs, closed) => {
      const end = start + source.length;
      if (skip) {
        if (tag === skip[0] && !closed) skip[1] += 1;
        return;
      }
      if (dropped(tag, attrs)) {
        removed += 1;
        if (closed || sanitize.VOID.has(tag)) cuts.push([start, end, ""]);
        else skip = [tag, 1, start];
        return;
      }
      if (sanitize.FOREIGN.has(tag) && !closed) foreign += 1;
      if (attrs.some(([name, v]) => bad_attribute(name, v))) {
        removed += 1;
        const kept = attrs.filter(([name, v]) => !bad_attribute(name, v)).map(([name, v]) => v === null ? ` ${name}` : ` ${name}="${py.html_escape(v, true)}"`).join("");
        cuts.push([start, end, `<${source.slice(1, 1 + tag.length)}${kept}${closed ? " /" : ""}>`]);
      }
    };
    const handle_endtag = (start, tag) => {
      if (skip) {
        if (tag === skip[0]) {
          skip[1] -= 1;
          if (!skip[1]) {
            const close = text.indexOf(">", start);
            cuts.push([skip[2], close < 0 ? n : close + 1, ""]);
            skip = null;
          }
        }
        return;
      }
      if (sanitize.FOREIGN.has(tag) && foreign) foreign -= 1;
    };

    // A start tag at i: where it ends, or -1 when it is not whole.
    const parse_starttag = (i) => {
      const whole = at(locatetagend, text, i + 1), endpos = i + 1 + whole[0].length;
      if (text[endpos - 1] !== ">") return -1;
      const source = text.slice(i, endpos);
      // Now the text between i+1 and endpos, as a tag and its attributes.
      const attrs = [];
      let match = at(tagfind_tolerant, text, i + 1), k = i + 1 + match[0].length;
      const tag = match[1].toLowerCase();
      while (k < endpos) {
        const m = at(attrfind_tolerant, text, k);
        if (!m) break;
        let attrvalue = m[3];
        if (!m[2]) attrvalue = null;
        else if ((attrvalue[0] === "'" && attrvalue[attrvalue.length - 1] === "'") || (attrvalue[0] === '"' && attrvalue[attrvalue.length - 1] === '"')) attrvalue = attrvalue.slice(1, -1);
        if (attrvalue) attrvalue = _unescape_attrvalue(attrvalue);
        attrs.push([m[1].toLowerCase(), attrvalue]);
        k += m[0].length;
        if (!m[0].length) break;  // (cannot happen: a name is at least one character)
      }
      const end = strip(text.slice(k, endpos));
      if (end !== ">" && end !== "/>") return endpos;  // (text, not a tag)
      if (end.endsWith("/>")) _start(i, source, tag, attrs, true);  // XHTML-style empty tag: <span attr="value" />
      else {
        _start(i, source, tag, attrs, false);
        if (CDATA_CONTENT_ELEMENTS.includes(tag) || tag === "plaintext" || RCDATA_CONTENT_ELEMENTS.includes(tag)) set_cdata_mode(tag);
      }
      return endpos;
    };
    const parse_bogus_comment = (i) => { const pos = text.indexOf(">", i + 2); return pos === -1 ? -1 : pos + 1; };
    const parse_endtag = (i) => {
      if (text.indexOf(">", i + 2) < 0) return -1;
      if (!at(endtagopen, text, i)) return text[i + 2] === ">" ? i + 3 : parse_bogus_comment(i);  // (</> is ignored)
      const whole = at(locatetagend, text, i + 2), j = i + 2 + whole[0].length;
      if (text[j - 1] !== ">") return -1;
      handle_endtag(i, at(tagfind_tolerant, text, i + 2)[1].toLowerCase());
      clear_cdata_mode();
      return j;
    };
    const parse_comment = (i) => {
      // An empty comment is abruptly closed by the first ">" or "->", before a later "-->" or "--!>".
      let match = at(commentabruptclose, text, i + 4);
      if (!match) match = at(commentclose, text, i + 4);
      return match ? match.index + match[0].length : -1;
    };
    const parse_pi = (i) => { const pos = text.indexOf(">", i + 2); return pos < 0 ? -1 : pos + 1; };
    const parse_html_declaration = (i) => {
      if (text.startsWith("<![CDATA[", i)) { const j = text.indexOf("]]>", i + 9); return j < 0 ? -1 : j + 3; }
      if (text.slice(i, i + 9).toLowerCase() === "<!doctype") { const gtpos = text.indexOf(">", i + 9); return gtpos === -1 ? -1 : gtpos + 1; }
      return parse_bogus_comment(i);
    };

    // (goahead, fed the whole text and closed.)
    let i = 0;
    while (i < n) {
      let j;
      if (cdata_elem) {
        const match = interesting && at(interesting, text, i);
        if (!match) break;  // (no end tag: the rest is the element's text)
        j = match.index;
      } else j = text.indexOf("<", i);
      if (j < 0) break;
      i = j;
      let k;
      if (at(starttagopen, text, i)) k = parse_starttag(i);  // < + letter
      else if (text.startsWith("</", i)) k = parse_endtag(i);
      else if (text.startsWith("<!--", i)) k = parse_comment(i);
      else if (text.startsWith("<?", i)) k = parse_pi(i);
      else if (text.startsWith("<!", i)) k = parse_html_declaration(i);
      else k = i + 1;
      i = k < 0 ? n : k;  // (never closed: it runs to the end)
    }

    if (skip) cuts.push([skip[2], n, ""]);  // (never closed: everything after it goes, as a browser would hold it inside)
    if (!removed) return [text, 0];
    const out = [];
    let done = 0;
    for (const [start, end, instead] of py.sorted(cuts)) {
      if (start < done) continue;
      out.push(text.slice(done, start), instead);
      done = end;
    }
    out.push(text.slice(done));
    return [out.join(""), removed];
  };
})(typeof self !== "undefined" ? self : globalThis);
// Added: clean's `code` (the preference slides.scripts: the export keeps the slides' own code, html_out.js).
// Not carried over: nothing of sanitize.py. Of html.parser: what it did with text, character references between
// tags, comments' and declarations' words (handle_data, handle_comment, handle_decl …), which the cleaner did not use.
