// slidetext.js: a slide file's text and its parsed tree, both ways: parse() makes the tree, write() the text
// (one element a line, two spaces of indentation, attributes as they were), and a slide's layout areas taken out
// of the tree and put back (flatten, withAreas), as window.SlideSource (SlideText is text.js's, how text looks).
// Only the editor page loads it (editor/main.js, before editor.js); it knows nothing of the editor: no slide
// being edited, no selection, no history, no page.
(() => {
  // Tags written inside a line of text, tags with no end tag, and tags whose content is kept as typed.
  const INLINE = new Set(["a", "abbr", "b", "br", "cite", "code", "em", "i", "img", "kbd", "mark", "q", "s", "small", "span", "strong", "sub", "sup", "time", "u", "wbr"]);
  const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
  const RAW = new Set(["pre", "script", "style", "textarea"]);
  const BOOLEAN = new Set(["allowfullscreen", "autoplay", "checked", "controls", "default", "disabled", "hidden", "loop", "muted", "open", "playsinline", "reversed"]);

  // ---------------------------------------------------------------- things (format 2.0: the thing is the wrapper)
  // Every thing on a slide is one <div class="el el-<type>">, its wrapper: its place, size, fit, id, step and box look are
  // said there, what it shows and its formatting inside (format/SPEC.md §3, docs/PLAN-0.5.md step 4b). The class names,
  // the types and which side each attribute and style goes on are format/rules/slide-html.json's "things", fetched by
  // main.js as window.SLIDE_RULES: they stand in one place. Without them (the file not served) nothing is a wrapper.
  const RULES = () => (window.SLIDE_RULES && window.SLIDE_RULES.things) || null;
  const typeIn = (el) => {
    const t = RULES();
    if (!t || !el || el.nodeType !== 1 || el.localName !== "div" || !el.classList.contains(t.class)) return null;
    const name = [...el.classList].find((c) => c.startsWith(t.prefix) && t.types[c.slice(t.prefix.length)]);
    return name ? name.slice(t.prefix.length) : null;
  };
  const isThing = (el) => !!typeIn(el);
  // An element a type holds (its "holds" and "not"; a group holds things).
  function holds(type, el) {
    const spec = RULES().types[type];
    if (spec.holds === "things") return isThing(el);
    return spec.holds.some((m) => el.matches(m)) && !(spec.not || []).some((m) => el.matches(m));
  }
  // The type a bare element made for the slide stands for (the rules' "bare", in their order; before them format 1's two
  // classed forms, for one pasted from an old file): asThing below.
  function typeFor(el) {
    const t = RULES();
    if (!t || !el || el.nodeType !== 1) return null;
    for (const form of [...t["format-1"].list, ...t.bare.list]) {
      if (!el.matches(form.match)) continue;
      if (form["data-shape-of"] && !(t.types[form["data-shape-of"]]["data-shape"] || []).includes(el.getAttribute("data-shape"))) continue;
      if (form["if-holds"] && !(el.children.length && [...el.children].every((kid) => holds(form["if-holds"], kid)))) continue;
      return form.type;
    }
    return null;
  }
  // A thing's type: its wrapper's.
  const typeOf = typeIn;
  // What a thing shows: the element its wrapper holds alone; the wrapper itself when it holds several (text) or things (a group).
  const inner = (el) => (isThing(el) && typeIn(el) !== "group" && el.children.length === 1 ? el.firstElementChild : el);
  // The thing an element is: its wrapper when it is all the wrapper holds; else itself (a wrapper, a paragraph among
  // others).
  const thingOf = (el) => {
    const up = el && el.parentElement;
    return up && isThing(up) && typeIn(up) !== "group" && up.children.length === 1 ? up : el;
  };
  // Where a thing's attribute `name` is written: on the wrapper the thing's own (id, step, name, hidden, locked, fit, the box
  // look; a shape and a line keep their look on their <svg>), else on the element inside, what it shows. `el` is either.
  // (data-in-area: the editor's own mark of a thing's area, flatten below.)
  function sideOf(el, name) {
    const thing = thingOf(el);
    if (!isThing(thing)) return el;
    const t = RULES(), w = t.wrapper, own = inner(thing);
    const outside = name === "data-in-area" || name.startsWith("aria-")
      || (w.attributes.includes(name) && !(t.types[typeIn(thing)]["own-look"] && w.look.includes(name)));
    return outside || own === thing ? thing : own;
  }
  // Where a style property of a thing is written: its place and size on the wrapper (the rules' wrapper.style); a picture's
  // crop and a table's cell padding (content.style) and formatting (size, alignment, colour, a picture's fit) inside.
  function styleSideOf(el, prop) {
    const thing = thingOf(el);
    if (!isThing(thing)) return el;
    return RULES().wrapper.style.includes(prop) ? thing : inner(thing);
  }
  // `el` (made for the slide, or in the tree) in a new wrapper of `type`: what is the thing's goes out to the wrapper
  // (sideOf, styleSideOf, its step's classes). Answers the wrapper; `el` itself when the rules are not there.
  const STEP_CLASSES = /^(fragment|fade-[a-z-]+|semi-fade-out|grow|shrink|strike|highlight-[a-z-]+|current-visible|custom)$/;
  function wrap(type, el) {
    const t = RULES();
    if (!t || isThing(el)) return el;
    const w = el.ownerDocument.createElement("div");
    w.className = `${t.class} ${t.prefix}${type}`;
    if (el.parentNode) el.replaceWith(w);
    w.append(el);
    for (const { name, value } of [...el.attributes]) {
      if (name === "class" || name === "style" || sideOf(el, name) !== w) continue;
      w.setAttribute(name, value);
      el.removeAttribute(name);
    }
    const kept = [], out = [];
    for (const part of (el.getAttribute("style") || "").split(";")) {
      const prop = part.split(":")[0].trim().toLowerCase();
      if (prop) (styleSideOf(el, prop) === w ? out : kept).push(part.trim());
    }
    if (out.length) w.setAttribute("style", out.join("; "));
    if (kept.length) el.setAttribute("style", kept.join("; ")); else el.removeAttribute("style");
    if (el.classList.contains("fragment")) for (const c of [...el.classList]) if (STEP_CLASSES.test(c)) { w.classList.add(c); el.classList.remove(c); }
    if (el.hasAttribute("class") && !el.classList.length) el.removeAttribute("class");
    return w;
  }
  // A new empty wrapper of `type` (a group, a contents list).
  function make(type, doc = document) {
    const t = RULES(), w = doc.createElement("div");
    if (t) w.className = `${t.class} ${t.prefix}${type}`;
    return w;
  }
  // `el` made a thing: wrapped as the type it stands for (a wrapper answers itself, so does what no type holds).
  // A <div> of paragraphs (data-contents, one placed by hand) takes the classes in place, as ./slide migrate does; a
  // format 1 text box or group pasted in (copied from an old tool or file) loses its old class there.
  function asThing(el) {
    const t = RULES();
    if (!t || isThing(el)) return el;
    const type = typeFor(el);
    if (!type) return el;
    if (el.localName !== "div") return wrap(type, el);
    const rest = [...el.classList].filter((c) => c !== "text-box" && c !== "group");
    const others = [...el.attributes].filter((a) => a.name !== "class").map((a) => [a.name, a.value]);
    for (const [name] of others) el.removeAttribute(name);
    el.className = [t.class, t.prefix + type, ...rest].join(" "); // (the class first on the tag, as a wrapper is written)
    for (const [name, value] of others) el.setAttribute(name, value);
    return el;
  }
  // The classes a reader puts on a wrapper to draw it (theme/deck.js: a video's or a sound's player box) are left out of
  // the file's text, and so are the wrappers a reader draws (the rules' "drawn": the section bar, the footer).
  const DRAWN_CLASSES = new Set(["video-box", "audio-box"]);
  const isDrawn = (el) => { const t = RULES(); return !!t && el.localName === "div" && Object.keys(t.drawn || {}).some((k) => el.classList.contains(t.prefix + k)); };
  const THINGS = { rules: RULES, isThing, typeOf, typeIn, typeFor, inner, thingOf, sideOf, styleSideOf, wrap, asThing, holds, make };

  const escapeText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
  const escapeAttribute = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/ /g, "&nbsp;");
  function openTag(el) {
    let out = "<" + el.localName;
    for (const { name, value: was } of el.attributes) {
      const value = name === "class" ? was.split(/\s+/).filter((c) => c && !DRAWN_CLASSES.has(c)).join(" ") : was;
      if (name === "class" && !value) continue;
      out += " " + name + (value === "" && (BOOLEAN.has(name) || name.startsWith("data-")) ? "" : `="${escapeAttribute(value)}"`);
    }
    return out + ">";
  }
  // Content kept exactly as typed: inside <pre>, <script>, <style>.
  function asTyped(node, literal) {
    if (node.nodeType === 3) return literal ? node.data : escapeText(node.data);
    if (node.nodeType === 8) return `<!--${node.data}-->`;
    if (node.nodeType !== 1) return "";
    if (VOID.has(node.localName)) return openTag(node);
    const plain = literal || node.localName === "script" || node.localName === "style";
    // The parser drops a line break right after <pre>, so one that is there must be doubled.
    const lead = /^(pre|textarea)$/.test(node.localName) && node.firstChild && node.firstChild.nodeType === 3 && node.firstChild.data.startsWith("\n") ? "\n" : "";
    return openTag(node) + lead + [...node.childNodes].map((child) => asTyped(child, plain)).join("") + `</${node.localName}>`;
  }
  // Content on one line: runs of white space become one space.
  function onOneLine(node) {
    if (node.nodeType === 3) return escapeText(node.data.replace(/[ \t\r\n\f]+/g, " "));
    if (node.nodeType === 8) return `<!--${node.data}-->`;
    if (node.nodeType !== 1) return "";
    if (VOID.has(node.localName)) return openTag(node);
    if (RAW.has(node.localName)) return asTyped(node);
    return openTag(node) + [...node.childNodes].map(onOneLine).join("") + `</${node.localName}>`;
  }
  const lineOf = (el) => [...el.childNodes].map(onOneLine).join("").trim();
  // True when an element holds only text and inline tags, so that it is written on one line.
  const flat = (el) => [...el.children].every((child) => INLINE.has(child.localName) && flat(child));
  function writeLines(parent, indent, out) {
    let run = "";
    const flush = () => { if (run.trim()) out.push(indent + run.trim()); run = ""; };
    for (const node of parent.childNodes) {
      const tag = node.localName;
      if (node.nodeType === 3 || (node.nodeType === 1 && INLINE.has(tag) && tag !== "img" && flat(node))) { run += onOneLine(node); continue; }
      flush();
      if (node.nodeType === 8) out.push(indent + `<!--${node.data}-->`);
      else if (node.nodeType !== 1 || isDrawn(node)) continue;
      else if (VOID.has(tag)) out.push(indent + openTag(node));
      // A wrapper holding one element written on one line (a paragraph, a heading, a picture), as ./slide migrate writes it;
      // a code block of several lines has its wrapper on lines of its own, as migrate writes that (its lines as typed).
      else if (isThing(node) && typeIn(node) !== "group" && node.children.length === 1 && [...node.childNodes].every((n) => n.nodeType === 1 || (n.nodeType === 3 && !n.data.trim()))
        && (RAW.has(node.firstElementChild.localName) ? !node.firstElementChild.textContent.includes("\n") : VOID.has(node.firstElementChild.localName) || flat(node.firstElementChild))) out.push(indent + openTag(node) + onOneLine(node.firstElementChild) + `</${tag}>`);
      else if (RAW.has(tag)) out.push(indent + asTyped(node));
      // An SVG <text> (a shape's label, editor/draw.js) on one line with its <tspan>s: a line break
      // and indent inside it would be drawn as a space and shift centred text.
      else if (tag === "text" && node.namespaceURI === "http://www.w3.org/2000/svg") out.push(indent + onOneLine(node));
      // (A layout area holding things is written one thing a line, as a picture alone in it too.)
      else if (flat(node) && !(node.hasAttribute("data-area") && node.children.length)) out.push(indent + openTag(node) + lineOf(node) + `</${tag}>`);
      else {
        out.push(indent + openTag(node));
        writeLines(node, indent + "  ", out);
        out.push(indent + `</${tag}>`);
      }
    }
    flush();
  }
  function write(source) {
    source.normalize();
    const out = [];
    writeLines(source, "", out);
    return out.join("\n") + "\n";
  }
  function parse(text) {
    const template = document.createElement("template");
    template.innerHTML = text;
    return template.content;
  }
  // Layout areas (docs/TEXT-AND-LAYOUT.md §7): a slide's file may hold its layout's areas, <div data-area> in the
  // section holding the things the layout places there. The editor works on the slide as deck.js draws it: the
  // areas taken out, each thing a child of the section saying its area (data-in-area), so everything that knows
  // "the slide's things" keeps working; the file is written with its areas again (withAreas). An area never moves
  // a thing by itself (Benjamin, 2026-12-03): a thing keeps its area until it is moved to another by hand.
  const sectionIn = (tree) => (tree.children.length === 1 && tree.firstElementChild.localName === "section" ? tree.firstElementChild : null);
  const HAND = /(?:^|;)\s*position\s*:\s*absolute/;
  // Outside the areas: placed by hand (its own style, or a wrapper, a click step's <div class="fragment">, holding
  // only such things), notes and scripts.
  const byHandEl = (el) => HAND.test(el.getAttribute("style") || "") || (el.children.length > 0 && [...el.children].every((kid) => HAND.test(kid.getAttribute("style") || "")));
  const outsideAreas = (el) => byHandEl(el) || el.matches("aside, script, style, template");
  // The tree flat, and the areas as they were ({ name, attrs }), or null for a slide without areas.
  function flatten(tree) {
    const slide = sectionIn(tree);
    const areas = slide ? [...slide.children].filter((child) => child.hasAttribute("data-area")) : [];
    if (!areas.length) return null;
    const plan = areas.map((area) => ({ name: area.getAttribute("data-area"), attrs: [...area.attributes].filter((a) => a.name !== "data-area").map((a) => [a.name, a.value]) }));
    for (const area of areas) {
      for (const kid of area.children) kid.setAttribute("data-in-area", area.getAttribute("data-area"));
      area.replaceWith(...area.childNodes);
    }
    return plan;
  }
  // An area is a number, its place in the layout's order. The area a layout made for the heading (its default element),
  // or "" when it has none; and of a slide's areas the first that is not that one: where a thing goes that has no other.
  const headingArea = (layout) => { const look = ((window.SLIDE_LOOKS || {}).layouts || []).find((l) => l.name === layout) || {}; return Object.keys(look.defaults || {}).find((n) => look.defaults[n] === "heading") || ""; };
  function mainArea(plan, layout) {
    const names = plan.map((a) => a.name).sort((a, b) => a - b), title = headingArea(layout);
    return names.find((n) => n !== title) || names[0];
  }
  const layoutSaid = (tree) => ((sectionIn(tree) || { getAttribute: () => "" }).getAttribute("data-layout") || "").split(" ")[0];
  // The area a thing without one goes in: the area of the layout's thing before it, else after it, else the main one.
  function areaFor(kid, autos, plan, layout) {
    const names = new Set(plan.map((a) => a.name)), k = autos.indexOf(kid);
    const known = (one) => one && names.has(one.getAttribute("data-in-area")) ? one.getAttribute("data-in-area") : null;
    for (let j = k - 1; j >= 0; j--) if (known(autos[j])) return known(autos[j]);
    for (let j = k + 1; j < autos.length; j++) if (known(autos[j])) return known(autos[j]);
    return mainArea(plan, layout);
  }
  // The file's text of a flat tree: its things back in their areas, in the order of the slide's areas; things placed
  // by hand, notes and scripts stay outside, the areas standing where the layout's things stood (layers, §3b).
  function withAreas(tree, plan) {
    if (!plan) return write(tree);
    const copy = tree.cloneNode(true), slide = sectionIn(copy);
    if (!slide) return write(tree);
    const kids = [...slide.children];
    const autos = kids.filter((el) => !outsideAreas(el));
    const names = new Set(plan.map((a) => a.name));
    const areaOf = new Map(autos.map((el) => [el, names.has(el.getAttribute("data-in-area")) ? el.getAttribute("data-in-area") : null]));
    for (const el of autos) if (!areaOf.get(el)) areaOf.set(el, areaFor(el, autos, plan, layoutSaid(tree)));
    const blocks = plan.map((area) => {
      const div = document.createElement("div");
      div.setAttribute("data-area", area.name);
      for (const [name, value] of area.attrs) div.setAttribute(name, value);
      return div;
    });
    const where = autos[0] || kids.find((el) => !byHandEl(el)) || null;
    const mark = document.createComment("areas");
    slide.insertBefore(mark, where);
    for (const el of autos) blocks[plan.findIndex((a) => a.name === areaOf.get(el))].append(el);
    mark.replaceWith(...blocks);
    for (const el of slide.querySelectorAll("[data-in-area]")) el.removeAttribute("data-in-area");
    return write(copy);
  }

  // Slide → Use the presentation's theme (Benjamin, 2026-12-08): what a slide sets for itself in place of the theme
  // taken out of a tree (a slide file's, parsed, flat or not), so that it is drawn in the presentation's theme. For a
  // slide imported from PowerPoint with the file's own look (./slide import) these are all it carries of that
  // look; the rest is the per-file theme and layouts, which the presentation names, not the slide. Taken out: the
  // slide's own background (data-background-*), the things the file's master and layouts drew on it (data-name
  // FROM_MASTER, and a group left empty), and each text's own colour, size and font in its style (a highlight's own
  // colour too, and a list mark's, --mark). Kept: a theme's classes (tone-, size-, font-, bg-: they follow the theme already), words, pictures,
  // places, spacing, layouts and areas, shapes whole (their fills, lines and words' look are their drawing), a table's
  // cells and their fills, a text box's fill and border, notes and events; a text's colour on a fill of its own (a text
  // box's or a cell's), so that it stays readable. A <span> left with nothing is unwrapped. Answers how many things it
  // changed (0: the slide already takes the theme).
  const FROM_MASTER = "From the slide master";
  const BACKGROUND = ["data-background", "data-background-color", "data-background-image", "data-background-size", "data-background-position", "data-background-opacity"];
  const OWN_TEXT = /^\s*(font-size|font-family)\s*:/i, OWN_COLOUR = /^\s*color\s*:/i, OWN_MARK = /^\s*background(-color)?\s*:/i;
  const OWN_BULLET = /^\s*--mark\s*:/i; // (a list item's mark in a colour of its own: the theme's mark colour comes back)
  const FILLED = '[data-fill]:not([data-fill="none"]), td[style*="background"], th[style*="background"]';
  function themeOnly(tree) {
    let n = 0;
    const slide = sectionIn(tree);
    // (A thing taken out with the line break and indent before it, so that a file written as it was read stays tidy.)
    const out = (el) => { const gap = el.previousSibling; if (gap && gap.nodeType === 3 && !gap.data.trim()) gap.remove(); el.remove(); };
    for (const name of slide ? BACKGROUND : []) if (slide.hasAttribute(name)) { slide.removeAttribute(name); n += 1; }
    for (const el of [...tree.querySelectorAll("[data-name]")]) if (el.getAttribute("data-name") === FROM_MASTER) { out(el); n += 1; }
    for (const group of [...tree.querySelectorAll("div.el")].reverse()) if (!group.children.length && typeIn(group) === "group") out(group);
    for (const el of [...tree.querySelectorAll("[style]")]) {
      if (el.closest("svg, pre")) continue; // (a shape's drawing, a code block's own)
      const parts = el.getAttribute("style").split(";");
      const onFill = !!(el.parentElement && el.parentElement.closest(FILLED)) || el.matches(FILLED);
      const kept = parts.filter((p) => !OWN_TEXT.test(p) && !(OWN_COLOUR.test(p) && !onFill) && !(el.localName === "mark" && OWN_MARK.test(p)) && !OWN_BULLET.test(p));
      if (kept.length === parts.length) continue;
      n += 1;
      const rest = kept.join(";").trim().replace(/^;\s*/, "");
      if (rest.replace(/;/g, "").trim()) el.setAttribute("style", rest); else el.removeAttribute("style");
      if (el.localName === "span" && !el.attributes.length) el.replaceWith(...el.childNodes);
    }
    return n;
  }

  window.SlideSource = { INLINE, VOID, RAW, flat, lineOf, write, parse, sectionIn, HAND, outsideAreas, flatten, withAreas, headingArea, mainArea, FROM_MASTER, themeOnly, THINGS };
})();
