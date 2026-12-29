"""A presentation of the tool's format (format/SPEC.md) as the neutral model (model.py).

read(name, measured=None) resolves the presentation through app/backend/deck.py (its outline,
sections, hidden slides, the slides' text) and app/backend/looks.py (its theme and layouts), parses
each slide.html with the stdlib's HTMLParser (layers.Children, the parser app/backend/ already has
for a slide's tree, with the text added) and makes a Box of each thing.

Places. A thing placed by hand has its box in its style. A thing the layout places (Auto) has
none in the file: its layout area's box is known (the area's own style or data-box, else the
layout's slot), and place() splits it without a browser: an area's text goes into one box
(a placeholder), and its other things share what is left evenly, top to bottom, a picture drawn
whole inside its share; an area that takes only pictures gives each picture all of it.

Measuring. Every element read into a box has a key, a counter per slide in document order over
those elements ("0", "1" …), kept in Box.key (several, space-separated, for a placeholder made
of several elements). stamped(slide) is the slide's HTML with data-k="<key>" on exactly those
elements; a page that draws it may measure each one, and read(name, measured) with
measured = {slide id: {key: (x, y, w, h, font size px)}} in slide units uses those boxes
instead of the estimate (a placeholder: the union of its elements'). for_measuring(name) is the
presentation as the measuring page draws it (app/viewer/measure.js, served by GET /api/measure);
that page also draws SVG, WebP and AVIF pictures as PNG, read(name, pictures=…) uses them.

Spacing. Each paragraph of a title, body or text box gets the spacing it is drawn with where it has none of its own
(drawn_spacing): the line height the measuring page saw (looks' lines), else the theme's CSS's (looks.spacing), and the
gaps that CSS makes between paragraphs (model.theme_spaced), so a writer draws them as the theme does.

A slide is read in steps (slide_of): its background, notes and clicks (number_clicks), its things
in order and by area (gather), each placed by hand (hand_box) or by its area (area_boxes), one
Box each by its kind (box_of: shape_box, picture_box, media_box, table_box, code_box, text_box),
then the lines' attached ends (attach) and the footer. It writes nothing. Left out, and said in
the report where they are met (p.said, in slide_of, the box functions, footer and read): pictures
not in the slide's folder, the theme's logo, citation footnotes,
a cropped shape (whole). Whether the section bar shows is Presentation.header; a contents list (<div
data-contents>) is made from the sections at the end of read(). What no format here can hold is model.GAPS.
"""
import html
import json
import os
import re
import struct
import zlib

import deck
import layers
import looks

from . import common, model

HEADINGS = ("h1", "h2", "h3", "h4", "h5", "h6")
TEXT = HEADINGS + ("p", "ul", "ol", "dl", "blockquote")
SKIP = ("aside", "script", "style", "template")
LOOKS = ("data-fill", "data-stroke", "data-valign", "data-pad")
BODY = {"name": "body", "kinds": ["any"], "x": 64, "y": 148, "w": 1152, "h": 536}  # the slot of a layout that has none for a thing
BACKGROUNDS = {"bg-accent": "accent", "bg-dark": "#111317", "bg-light": "panel", "bg-white": "#ffffff"}  # a section's background class as a colour
PADS = {"none": 0, "s": 0.2, "m": 0.4, "l": 0.75}  # data-pad's steps, in em of the box's text (deck.css's --pad-*)
BLOCKS = ("block", "alert", "example")  # a titled block's kinds (data-block)
with open(os.path.join(deck.ROOT, "format", "rules", "slide-html.json"), encoding="utf-8") as _f:
    THINGS = json.load(_f)["things"]  # format 2.0's things: the wrapper's classes, its types, what is the wrapper's (SPEC §3)
EL, PREFIX = THINGS["class"], THINGS["prefix"]
PLACE = set(THINGS["wrapper"]["style"])  # what of a wrapper's style is its place and size
# A wrapper's type as the model's kind (a text holding one display formula is text until text_box() finds its display line;
# a contents list is text).
KIND = {"text": "text", "picture": "picture", "video": "video", "audio": "audio", "table": "table", "chart": "chart",
        "qr": "picture", "code": "code", "shape": "shape", "line": "line", "contents": "text"}
# What keeps a text thing a box whatever it holds (deck.css: a thing of one element draws it as that element alone, but
# for these): its own box's settings, and formatting the whole thing carries (in its style or as the theme's classes).
OWN_BOX = ("data-valign", "data-block", "data-direction", "data-columns") + LOOKS


class Tree(layers.Children):
    """layers.Children with the text kept: {"tag": "#text", "text": …} among an element's kids."""

    section = None

    def handle_starttag(self, tag, attrs):
        top = not self.stack
        super().handle_starttag(tag, attrs)
        if top and tag == "section" and self.section is None:
            self.section = self.stack[-1]

    def handle_data(self, data):
        if self.stack:
            self.stack[-1]["kids"].append({"tag": "#text", "text": data, "attrs": {}, "kids": []})


def parse(text):
    """A slide's <section> as a tree of {"tag", "attrs", "kids", "start"} (an empty one without a section)."""
    tree = Tree(text)
    tree.feed(text)
    tree.close()
    return tree.section or {"tag": "section", "attrs": {}, "kids": [], "start": 0}


def css(node):
    return {k.strip().lower(): v.strip() for k, _, v in (p.partition(":") for p in (node["attrs"].get("style") or "").split(";")) if v.strip()}


def px(value, default=None):
    found = re.match(r"\s*(-?[\d.]+)\s*(px)?\s*$", value or "")
    return float(found.group(1)) if found else default


def classes(node):
    return (node["attrs"].get("class") or "").split()


def elements(node):
    return [k for k in node["kids"] if k["tag"] != "#text"]


def descendants(node):
    """Every element inside `node`, in document order."""
    for kid in elements(node):
        yield kid
        yield from descendants(kid)


def words(node):
    return "".join(k["text"] if k["tag"] == "#text" else words(k) for k in node["kids"])


def hand(node):
    return "absolute" in css(node).get("position", "")


# ---------------------------------------------------------------- the things of a slide, keyed

def type_of(node):
    """A wrapper's type (format 2.0: class "el el-<type>", SPEC §3), "" for an element that is no wrapper."""
    said = [c[len(PREFIX):] for c in classes(node) if c.startswith(PREFIX)] if node["tag"] == "div" and EL in classes(node) else []
    return said[0] if len(said) == 1 and said[0] in THINGS["types"] else ""


def is_box(node):
    """A text box: a text thing read as one box of paragraphs (thing_of)."""
    return bool(node.get("box"))


def thing_of(wrapper, kind):
    """A wrapper (format 2.0) as the element read into a box: the thing is the wrapper, so its place, size, id, step,
    name, hidden and box's look are the wrapper's, and what it shows and its formatting are the element's inside. A thing
    of one element is read as that element with the wrapper's attributes on it (its key the element's, which a browser
    measures: its colour, its lines, a table's cells, code's colours); a text thing of several blocks, or one with its
    own box's settings or formatting of the whole thing, is one box of them (node["box"], as a text box). None for a
    wrapper holding nothing but placeholders (it is not drawn). A contents list is its wrapper (data-contents on it)."""
    inner = [k for k in elements(wrapper) if k["tag"] not in SKIP]
    a = wrapper["attrs"]
    if kind == "contents":
        wrapper["type"] = kind
        return wrapper
    if not inner or all("data-placeholder" in k["attrs"] for k in inner):
        return None
    styled = any(p not in PLACE for p in css(wrapper)) or any(c.startswith(("tone-", "size-", "font-")) for c in classes(wrapper))
    if kind == "text" and (len(inner) > 1 or styled or any(k in a for k in OWN_BOX)):
        wrapper["box"], wrapper["type"] = True, kind
        return wrapper
    kid = inner[0]
    own = [c for c in classes(wrapper) if c != EL and not c.startswith(PREFIX)]
    style = "; ".join(s for s in (kid["attrs"].get("style", "").strip().rstrip(";"), a.get("style", "").strip().rstrip(";")) if s)
    attrs = {**kid["attrs"], **{k: v for k, v in a.items() if k not in ("class", "style")},
             "class": " ".join(classes(kid) + own), "style": style}
    return {**kid, "attrs": attrs, "type": kind, "step": max(kid.get("step", 0), wrapper.get("step", 0))}


def things(node, offset=None, group=""):
    """The things inside `node` in document order, as (element, offset of its group or None): a wrapper as thing_of()
    reads it, a group's members moved by its corner, each with node["group"] its group's name (its id, else
    "group-<where it starts>"; inside another group, "<the outer one's>/<its own>": model.groups_of). An element
    standing bare is refused (ValueError) and never read."""
    for kid in elements(node):
        a = kid["attrs"]
        if kid["tag"] in SKIP or "data-area" in a:
            continue
        kind = type_of(kid)
        if kind == "group":
            style, at = css(kid), offset or (0.0, 0.0)
            own = (a.get("id") or f"group-{kid['start']}").replace("/", "-")
            yield from things(kid, (at[0] + px(style.get("left"), 0), at[1] + px(style.get("top"), 0)), f"{group}/{own}" if group else own)
        elif kind:
            got = thing_of(kid, kind)
            if got is not None:
                got["group"] = group
                yield got, offset
        else:
            raise ValueError(f"<{kid['tag']}> stands bare, outside a wrapper")


def keyed(section):
    """[(element, its group's offset, its area's node or None)] in document order; each element's key is its place here."""
    out = []
    for kid in elements(section):
        if "data-area" in kid["attrs"]:
            out += [(t, o, kid) for t, o in things(kid)]
        elif kid["tag"] not in SKIP:
            for t, o in things({"kids": [kid]}):
                t["top"] = kid["start"]  # (the things of one plain <div> share a column: slide_of)
                out.append((t, o, None))
    return out


def stamp(text):
    """A slide's text with data-k="<key>" on each element read into a box (see the module's docstring); a slide with an
    element standing bare as it was (the read refuses it, naming ./slide migrate)."""
    try:
        found = keyed(parse(text))
    except ValueError:
        return text
    marks = sorted(((t["start"], k) for k, (t, _o, _a) in enumerate(found)), reverse=True)
    for start, k in marks:
        end = re.match(r"<[\w:-]+", text[start:]).end() + start
        text = text[:end] + f' data-k="{k}"' + text[end:]
    return text


def stamped(slide):
    """The slide's file (its id or key), stamped."""
    return stamp(deck.read_slide(deck.key_of(slide)))


def for_measuring(name):
    """The presentation as the viewer reads it (deck.bundle, hidden slides too), every slide's text
    stamped: what the measuring page (app/viewer/measure.js) draws and measures, keyed as read() reads it (by slide id,
    whatever their order). The chapter bar is drawn as presented: the hidden slides come after the others, in no chapter
    (a chapter of hidden slides only is none)."""
    data = deck.bundle(name, everything=True)
    for s in data["slides"]:
        s["text"] = stamp(s["text"])
    slides, order, subs = data["slides"], data["order"], data["subs"]
    if len(order) == len(slides) == len(subs):
        at = [i for i, s in enumerate(slides) if not s.get("hidden")] + [i for i, s in enumerate(slides) if s.get("hidden")]
        data["slides"], data["subs"] = [slides[i] for i in at], [subs[i] if not slides[i].get("hidden") else [] for i in at]
        data["order"] = [order[i] if not slides[i].get("hidden") else "" for i in at]
        data["chapters"] = [c for c in data["chapters"] if c["id"] in data["order"]]
    return data


# ---------------------------------------------------------------- text

def look_of(node, look, theme):
    """The run look `look` changed by an inline element or a block's own classes and style."""
    look, tag, cls, style = dict(look), node["tag"], classes(node), css(node)
    steps = theme.get("steps", {})
    if tag in ("b", "strong") or tag in HEADINGS or tag == "th" or tag == "dt":
        look["bold"] = True
    if tag in ("i", "em", "cite", "q"):
        look["italic"] = True
    if tag == "u":
        look["underline"] = True
    if tag in ("s", "del", "strike"):
        look["strike"] = True
    if tag in ("sub", "sup"):
        look["baseline"] = tag
    if tag in ("code", "kbd", "samp", "tt"):
        look["code"] = True
    if tag == "a":
        look["link"] = node["attrs"].get("href", "")
        if node["attrs"].get("data-show") in ("number", "title") and look["link"].startswith("#"):  # (a cross reference)
            look["show"] = node["attrs"]["data-show"]
    if tag == "small":
        look["size"] = (look.get("size") or theme["base"]) * steps.get("s", 0.8)
    if tag == "mark":
        role = next((c[5:] for c in cls if c.startswith("mark-") and c[5:] in model.ROLES), "")
        look["highlight"] = role or model.colour(style.get("background-color", "").lower()) or "#fff3a3"
    for c in cls:
        if c.startswith("tone-") and c[5:] in model.ROLES:
            look["colour"] = c[5:]
        elif c.startswith("size-") and c[5:] in steps:
            look["size"] = (look.get("size") or theme["base"]) * steps[c[5:]]
        elif c in ("font-mono", "font-serif", "font-heading"):
            look["font"] = {"font-mono": "mono", "font-serif": "serif", "font-heading": "heading"}[c]
    named = looks.typefaces.fontfile.families(style.get("font-family", ""))  # (a font of its own, manual formatting: its first family)
    if named:
        look["font"] = named[0]
    if model.HEX.fullmatch(style.get("color", "")):
        look["colour"] = style["color"].lower()
    if px(style.get("font-size")):
        look["size"] = px(style["font-size"])
    weight = style.get("font-weight", "").strip().lower()  # (a header cell not drawn bold: font-weight:normal)
    if weight in ("normal", "bold") or weight.isdigit():
        look["bold"] = weight == "bold" or weight.isdigit() and int(weight) >= 600
    caps = {"uppercase": "all", "none": ""}.get(style.get("text-transform", "").strip().lower())  # (drawn in capitals, typed as they are)
    caps = {"small-caps": "small", "normal": ""}.get(style.get("font-variant", style.get("font-variant-caps", "")).strip().lower(), caps)
    if caps is not None:
        look["caps"] = caps
    return look


def runs(node, look, ctx):
    """The runs of an element's inline content (asides, placeholders and nested lists left out)."""
    out = []
    for kid in node["kids"]:
        a = kid["attrs"]
        if kid["tag"] == "#text":
            out.append(model.Run(kid["text"], **look))
        elif kid["tag"] == "br":
            out.append(model.Run("\n", **look))
        elif kid["tag"] in SKIP + ("ul", "ol", "table", "img", "svg", "video", "audio") or "data-placeholder" in a:
            continue
        elif "data-meta" in a:
            out.append(model.Run(ctx["meta"].get(a["data-meta"], ""), **look_of(kid, look, ctx["theme"])))
        elif kid["tag"] == "cite" and a.get("data-ref", "").strip():  # (the keys kept; the text the citation drawn, the editor's last or simply)
            drawn = re.sub(r"\s+", " ", html.unescape(words(kid))).strip() or cite(a["data-ref"], ctx)
            out.append(model.Run(drawn, **{**look, "cite": a["data-ref"].strip(), "page": a.get("data-page", "").strip()}))
        else:
            out += runs(kid, look_of(kid, look, ctx["theme"]), ctx)
    return out


def cite(keys, ctx):
    """A citation drawn simply: (Family, year) or [n], as the presentation's style says; [key] for one the .bib lacks."""
    refs = ctx.get("refs") or {}
    shown = []
    for key in [k.strip() for k in keys.split(",") if k.strip()]:
        entry = (refs.get("entries") or {}).get(key)
        if refs.get("settings", {}).get("style") == "numeric" and key in refs.get("order", []):
            shown.append(str(refs["order"].index(key) + 1))
        elif entry:
            names = entry.get("author") or entry.get("editor") or []
            family = names[0].get("family", "") if names else entry.get("title", key)
            shown.append(f"{family}{' et al.' if len(names) > 2 else ''}, {entry.get('year', '')}".strip(", "))
        else:
            shown.append(key)
    numeric = refs.get("settings", {}).get("style") == "numeric"
    return ("[" + ", ".join(shown) + "]") if numeric or not refs else "(" + "; ".join(shown) + ")"


def entry(key, ctx):
    """A reference written out plainly: authors, title, where, year."""
    e = ((ctx.get("refs") or {}).get("entries") or {}).get(key)
    if not e:
        return f"[{key}]"
    names = ", ".join(" ".join(filter(None, (n.get("given", ""), n.get("family", "")))) for n in (e.get("author") or e.get("editor") or []))
    where = e.get("journal") or e.get("booktitle") or e.get("publisher") or e.get("howpublished") or ""
    return ". ".join(filter(None, (names, e.get("title", ""), where, str(e.get("year", ""))))) + "."


def tidy(found):
    """Whitespace as HTML draws it: runs collapsed (a no-break space kept), the paragraph's ends trimmed, empty runs gone."""
    for r in found:
        if r.text != "\n":
            r.text = re.sub(r"[ \t\n\r\f]+", " ", r.text)
    while found and found[0].text.strip(" ") == "":
        found.pop(0)
    while found and found[-1].text.strip(" ") == "":
        found.pop()
    if found:
        found[0].text = found[0].text.lstrip(" ")
        found[-1].text = found[-1].text.rstrip(" ")  # (after: with one run, both ends of the same text)
    return [r for r in found if r.text]


def stepped(paragraphs, *nodes):
    """The paragraphs of an element that appears on a click (its step, or its list's: slide_of numbered them) on that click."""
    step = next((n["step"] for n in nodes if n.get("step")), 0)
    for p in paragraphs:
        p.step = p.step or step
    if paragraphs and nodes and nodes[0]["tag"] in ("li", "p", "h1", "h2", "h3", "h4", "h5", "h6") and nodes[0]["attrs"].get("id"):  # (an item, paragraph or heading an event names)
        paragraphs[0].id = paragraphs[0].id or nodes[0]["attrs"]["id"]
    return paragraphs


def spaced(paragraphs, node):
    """A block's own spacing on its paragraphs where they have none of their own (the nearer wins): line-height (a number,
    which the paragraphs inside follow), and a paragraph's or list item's margin-top and margin-bottom (its space before
    and after, px), margin-left and text-indent (its indent and its first line's, px) on its own words' paragraph."""
    s = css(node)
    line = float(s["line-height"]) if re.fullmatch(r"\d+(\.\d+)?", s.get("line-height", "")) else 0.0
    for p in paragraphs:
        p.line = p.line or line
    if paragraphs and node["tag"] in ("p", "li") + HEADINGS:
        first, last = paragraphs[0], paragraphs[-1] if node["tag"] != "li" else paragraphs[0]
        first.before = px(s.get("margin-top"), first.before)
        last.after = px(s.get("margin-bottom"), last.after)
        first.indent, first.first = first.indent or px(s.get("margin-left"), 0.0), first.first or px(s.get("text-indent"), 0.0)
    return paragraphs


NUMBERED = {"lower-alpha": "a", "upper-alpha": "A", "lower-roman": "i", "upper-roman": "I"}  # (a list item's own numbers)


def marked(node):
    """A list's or list item's own mark (Paragraph.mark): list-style-type none or a quoted bullet in its style, an <ol>'s
    type (a, A, i, I); "" for the theme's."""
    said = css(node).get("list-style-type", "")
    if said == "none":
        return "none"
    quoted = re.fullmatch(r"""(["'])(.*)\1""", said)
    if quoted and quoted.group(2).strip():
        return re.sub(r"\\(.)", r"\1", quoted.group(2).strip())
    if said in NUMBERED:
        return NUMBERED[said]
    return node["attrs"].get("type", "") if node["tag"] == "ol" and node["attrs"].get("type") in ("a", "A", "i", "I") else ""


def mark_of(node):
    """A list's or list item's own mark colour (--mark in its style: #rrggbb, or a theme colour as var(--accent)), "" for none."""
    said = css(node).get("--mark", "").lower()
    role = re.fullmatch(r"var\(--([a-z]+)\)", said)
    return said if model.HEX.fullmatch(said) else role.group(1) if role and role.group(1) in model.ROLES else ""


STYLE_DRAWN = {"subtitle": 1.2, "caption": 0.6}  # (deck.css's sizes for them, in the normal text's; their colour the muted)


def style_look(mine, key, ctx):
    """A subtitle's or caption's look as it is drawn where the paragraph says none of its own: the theme's text style
    (its size, colour, bold, italic), else deck.css's."""
    style, base = (ctx["theme"].get("styles") or {}).get(key) or {}, ctx["theme"].get("base") or 32
    size = style.get("size", "")
    px = float(size[:-2]) if size.endswith("px") else float(size[:-2]) * base if size.endswith("em") else STYLE_DRAWN[key] * base
    mine.setdefault("size", px)
    mine.setdefault("colour", style.get("colour") or "muted")
    for k in ("bold", "italic"):
        if isinstance(style.get(k), bool):
            mine.setdefault(k, style[k])


def blocks(node, look, ctx, level=0, kind=""):
    """The paragraphs of a block element or a container of blocks (a text box, an area, notes)."""
    out, loose = [], []

    def flush():
        if loose:
            got = tidy(runs({"kids": list(loose)}, look, ctx))
            if got:
                out.append(model.Paragraph(got, level, kind))
            loose.clear()
    for kid in node["kids"]:
        tag = kid["tag"]
        if tag in SKIP or "data-placeholder" in kid["attrs"]:
            continue
        if "data-meta" in kid["attrs"] and tag != "span":  # a block filled with the presentation's value (its title, its date)
            flush()
            said = ctx["meta"].get(kid["attrs"]["data-meta"], "")
            out += [model.Paragraph([model.Run(said, **look_of(kid, look, ctx["theme"]))], level, kind)] if said else []
            continue
        if tag in ("ul", "ol", "dl", "p", "div", "blockquote", "figure", "figcaption", "pre", "li", "dt", "dd") + HEADINGS:
            flush()
            mine = look_of(kid, look, ctx["theme"])
            if tag in HEADINGS:
                mine.setdefault("size", ctx["theme"].get(tag))
                mine.setdefault("colour", "heading")
            if tag == "p" and {"subtitle", "caption"} & set(kid["attrs"].get("class", "").split()):
                style_look(mine, "subtitle" if "subtitle" in kid["attrs"].get("class", "").split() else "caption", ctx)
            if tag in ("ul", "ol"):
                for li in elements(kid):
                    # (its mark's colour: its own (--mark), else the item's it is inside (--mark inherits), else the theme's;
                    # in a table's cell the item's own colour, deck.css: "")
                    inked = mark_of(li) or ("" if ctx.get("in_cell") else mark_of(kid) or ctx.get("mark_from", ""))
                    got = blocks(li, look_of(li, mine, ctx["theme"]), {**ctx, "mark_from": inked}, level + 1, "number" if tag == "ol" else "bullet")
                    if got and tag == "ol" and kid["attrs"].get("start", "").isdigit():
                        got[0].start = int(kid["attrs"]["start"])
                    if got and got[0].list and got[0].level == level + 1:
                        got[0].mark = marked(li) or marked(kid)
                        got[0].mark_colour = inked or ("" if ctx.get("in_cell") else ctx["theme"].get("mark", ""))
                    out += stepped(spaced(spaced(got, li), kid), li, kid)
                continue
            if tag == "pre":
                mine["code"] = True
                out += [model.Paragraph([model.Run(line, **mine)], level, kind) for line in words(kid).strip("\n").split("\n")]
                continue
            got = blocks(kid, mine, ctx, level, kind if tag in ("li", "p") else "")
            align = css(kid).get("text-align", "") or ("center" if model.DISPLAY.fullmatch(words(kid)) else "")
            # (its text style of its own: a subtitle or caption, a quote; format SPEC 5)
            classes = kid["attrs"].get("class", "").split()
            style = "quote" if tag == "blockquote" else next((c for c in ("subtitle", "caption") if tag == "p" and c in classes), "")
            for p in got:
                p.align = p.align or (align if align in ("left", "center", "right", "justify") else "")
                p.style = p.style or style
            out += stepped(spaced(got, kid), kid)
        else:
            loose.append(kid)
    flush()
    # A list item's own words and its nested list: the item's paragraph keeps the list kind, its other paragraphs none.
    for i, p in enumerate(out):
        if i and p.level == level and kind and node["tag"] == "li":
            p.list = ""
    return out


# ---------------------------------------------------------------- pictures

def media(name, folder, sn, p, drawn=None):
    """A file of the slide's folder as Media (an address as a link); None, and said, when it is not there.
    drawn: {file name: PNG bytes} the measuring page drew of the slide's SVG, WebP and AVIF pictures,
    which every program reads: used in their place."""
    if not name:
        return None
    if re.match(r"^[a-z]+:", name):
        return model.Media(name.rsplit("/", 1)[-1], url=name)
    path = os.path.normpath(os.path.join(folder, name))
    if not folder or not path.startswith(folder + os.sep) or not os.path.isfile(path):
        p.said(sn, f"Slide {sn}: {name} is used but is not in the slide's folder, so it is left out.")
        return None
    base, ext = os.path.splitext(os.path.basename(path))
    if (drawn or {}).get(base + ext) and ext.lower() in (".svg", ".webp", ".avif"):
        return model.Media(base + ".png", drawn[base + ext], "image/png")
    with open(path, "rb") as f:
        data = f.read()
    return model.Media(base + ext, data, common.TYPES.get(ext.lower(), "application/octet-stream"))


def inside(box, size):
    """A picture of `size` drawn whole in a box: (x, y, w, h)."""
    x, y, w, h = box
    if not size or not size[0] or not size[1]:
        return x, y, w, h
    ratio = size[0] / size[1]
    if w / h > ratio:
        return x + (w - h * ratio) / 2, y, h * ratio, h
    return x, y + (h - w / ratio) / 2, w, w / ratio


# ---------------------------------------------------------------- one thing, one box

def kind_of(node):
    """A thing's kind: its wrapper's type."""
    return KIND[node["type"]]


def box_of(node, kind, at, ctx, sn, p):
    """The Box of one element at `at` (x, y, w, h; h None: not said), its look from the file; None for a picture, video
    or sound whose file is not there."""
    a, style = node["attrs"], css(node)
    x, y, w, h = at
    b = model.Box(kind, x, y, w, h or 0, name=a.get("data-name", ""), hidden="data-hidden" in a, id=a.get("id", ""), group=node.get("group", ""))
    turn = re.match(r"\s*(-?[\d.]+)deg", style.get("rotate", ""))
    b.rotation = float(turn.group(1)) if turn else 0.0
    mirror = style.get("scale", "").split()
    b.flip = ("h" if mirror[:1] == ["-1"] else "") + ("v" if mirror[1:2] == ["-1"] else "")
    made = {"shape": shape_box, "line": shape_box, "picture": picture_box, "video": media_box, "audio": media_box, "table": table_box, "code": code_box, "chart": chart_box}
    b = made.get(kind, text_box)(b, node, at, ctx, sn, p)
    # A shadow and soft edges (SPEC: on a shape, a picture or a text box; a picture's on its <img>).
    img = node if node["tag"] != "figure" else next((n for n in descendants(node) if n["tag"] == "img"), node)
    if b is not None and (kind in ("shape", "picture") or is_box(node) or kind == "text" and node.get("type")):
        b.shadow, b.soft_edge = model.shadow_of(img["attrs"].get("data-shadow")), px(img["attrs"].get("data-soft-edge"), 0)
    return b


def number(text):
    """A chart's number as the format writes it ("12.5", "1 234", "1,234"), None for an empty or other cell (theme/chart.js's number())."""
    t = re.sub(r",(?=\d{3}(\D|$))", "", re.sub(r"\s", "", text or ""))
    return float(t) if re.fullmatch(r"[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?", t) else None


def chart_box(b, node, at, ctx, sn, p):
    """A chart (<figure class="chart">, format SPEC, Charts): its data from its table, its title the figcaption."""
    a = node["attrs"]
    rows = [[words(c).strip() for c in elements(tr) if c["tag"] in ("th", "td")] for tr in descendants(node) if tr["tag"] == "tr"]
    head, body = (rows[0] if rows else []), rows[1:]
    caption = next((words(k).strip() for k in elements(node) if k["tag"] == "figcaption"), "")
    b.chart = model.Chart(a.get("data-chart") if a.get("data-chart") in model.CHARTS else "bar", caption, a.get("data-x", ""), a.get("data-y", ""),
                          [r[0] if r else "" for r in body], [(name, [number(r[k + 1]) if k + 1 < len(r) else None for r in body]) for k, name in enumerate(head[1:])])
    if at[3] is None:  # (placed by the layout: drawn 800 × 480 and scaled to its width)
        b.h = b.w * 0.6 + (52 if caption else 0)
    return b


def shape_box(b, node, at, ctx, sn, p):
    """A shape or a line (<svg class="shape">) from its data- settings."""
    a, (x, y, w, h), line = node["attrs"], at, b.kind == "line"
    b.shape = a.get("data-shape") or "rect"
    b.path = model.path_of(a.get("data-path")) if b.shape == "path" else ()
    b.fill = "" if line else (model.colour(a.get("data-fill")) or "panel")
    b.gradient, b.angle, b.radial = model.gradient_of(a.get("data-gradient")) if not line else ((), 180.0, False)
    filled = model.picture_of(a.get("data-picture")) if not line else ""  # (a picture fill: the file, as a picture's)
    b.picture = media(filled, ctx["folder"], sn, p, ctx.get("drawn")) if filled else None
    b.outline = model.colour(a.get("data-stroke")) or ("text" if line else "accent")
    b.outline_width = px(a.get("data-width"), 4 if line else 3)
    b.dash = a.get("data-dash", "")
    b.radius = px(a.get("data-radius"), 18 if b.shape == "rounded" else 0)
    b.size = px(a.get("data-size"), 24 if line else 28)
    b.valign = a.get("data-valign", "") or "middle"
    b.h = h or 140
    text = [t for t in (a.get("data-text") or "").split("|")]
    tone = model.colour(a.get("data-color")) or ("background" if b.fill == "accent" else "text")
    sized = b.size if a.get("data-size") else None  # (a size of its own is its words', as a run's)
    look = {"colour": tone, "bold": a.get("data-weight") != "normal", "size": sized}
    # (words that look different in part: the inline elements a paragraph holds, SPEC; else plain words)
    said = lambda t: runs(parse(f"<section>{t}</section>"), look, ctx) if common.MARKED.search(t) else [model.Run(t, **look)]  # noqa: E731
    b.paragraphs = [model.Paragraph(said(t) or [model.Run("", **look)], align="center") for t in text if "".join(text).strip()]
    b.from_on, b.to_on = (a.get(k, "") if re.fullmatch(r"[^:\s]+:(top|right|bottom|left)", a.get(k, "")) else "" for k in ("data-from-on", "data-to-on"))
    if a.get("data-crop") and not line:
        p.said(sn, f"Slide {sn}: a cropped shape is drawn whole in its box.")
    if line:
        (x1, y1), (x2, y2) = [tuple(float(v) for v in (a.get(k) or d).split(",")) for k, d in (("data-from", "0,0.5"), ("data-to", "1,0.5"))]
        b.ends = (x + x1 * w, y + y1 * b.h, x + x2 * w, y + y2 * b.h)
        b.heads = a.get("data-ends") or {"arrow-line": "end", "elbow": "end", "arrow-both": "both"}.get(b.shape, "")
        b.elbow = b.shape == "elbow"
    return b


def qr_png(svg, scale=12):
    """A QR code's drawing (format SPEC, QR codes: one <rect>, the plate, and one <path> of rectangles, the dark
    modules) as a PNG, `scale` pixels a module, with the standard library only; None for a drawing that is not that."""
    box = [float(v) for v in re.split(r"[\s,]+", (svg["attrs"].get("viewbox") or svg["attrs"].get("viewBox") or "").strip()) if v]
    plate = next((n for n in descendants(svg) if n["tag"] == "rect"), None)
    path = next((n for n in descendants(svg) if n["tag"] == "path"), None)
    colours = [n["attrs"].get("fill", "") if n else "" for n in (plate, path)]
    if len(box) != 4 or box[2] != box[3] or not 1 <= box[2] <= 200 or not all(re.fullmatch(r"#[0-9a-fA-F]{6}", c) for c in colours):
        return None
    side = int(box[2])
    light, dark = (bytes.fromhex(c[1:]) for c in colours)
    rows = [[False] * side for _ in range(side)]
    runs = re.findall(r"M(\d+) (\d+)h(\d+)v(\d+)h-\d+z", path["attrs"].get("d", ""))
    if not runs or "".join(f"M{x} {y}h{w}v{h}h-{w}z" for x, y, w, h in runs) != path["attrs"]["d"].strip():
        return None
    for x, y, w, h in ((int(v) for v in run) for run in runs):
        for r in range(y, min(side, y + h)):
            rows[r][x:min(side, x + w)] = [True] * (min(side, x + w) - x)
    lines = [b"\x00" + b"".join((dark if on else light) * scale for on in row) for row in rows]
    raw = b"".join(line * scale for line in lines)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", side * scale, side * scale, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


QR_ALT = "QR code: "  # (how a QR code's picture begins its alt text: measure() keeps such a picture square)


def qr_box(b, node, at, sn, p):
    """A QR code (<figure class="qr">, format SPEC, QR codes) as a picture: PowerPoint and Beamer have no such thing,
    and the drawing kept in the file is drawn here as a PNG, a module 12 pixels, so every program shows it and a camera
    reads it. Its address is the picture's words (alt); the address shown under the code is not carried over, and said."""
    x, y, w, h = at
    svg = next((n for n in descendants(node) if n["tag"] == "svg"), None)
    png = qr_png(svg) if svg else None
    said = node["attrs"].get("data-qr", "")
    if not png:
        p.said(sn, f"Slide {sn}: the QR code{' for ' + said if said else ''} has no drawing this converter reads, so it is left out.")
        return None
    b.media, b.alt, b.radius = model.Media(f"qr-{sn}-{node.get('start', 0)}.png", png, "image/png"), QR_ALT + said, 0
    b.w = b.h = min(w, h) if h else w  # (square, at the thing's width; a caption's room under it is left empty)
    if any(n["tag"] == "figcaption" for n in descendants(node)):
        p.said(sn, f"Slide {sn}: the address under the QR code is not carried over: the code is a picture there, with the address as its alt text.")
    return b


def picture_box(b, node, at, ctx, sn, p):
    """A picture: its file, words and crop; drawn whole inside a layout's box, at its own proportions
    where its height is not said."""
    x, y, w, h = at
    if node.get("type") == "qr":
        return qr_box(b, node, at, sn, p)
    img = node if node["tag"] == "img" else next((n for n in descendants(node) if n["tag"] == "img"), None)
    b.media = media((img or {"attrs": {}})["attrs"].get("src", ""), ctx["folder"], sn, p, ctx.get("drawn"))
    b.alt = (img or {"attrs": {}})["attrs"].get("alt", "")
    corners = ((ctx.get("look") or {}).get("corners") or {}).get(node.get("k", "")) if isinstance((ctx.get("look") or {}).get("corners"), dict) else None
    theirs = float(corners) if isinstance(corners, (int, float)) else 10  # (the theme's as drawn, else deck.css's 10 px)
    b.radius = px((img or {"attrs": {}})["attrs"].get("data-radius"), theirs)  # (its own corners, else the theme's)
    cut = re.search(r"inset\(\s*([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%", css(img or node).get("object-view-box", ""))
    if b.media and b.media.data:
        size = common.picture_size(b.media.data, b.media.content_type)
        if cut and size:  # a cropped picture: the box is the part shown, the picture's own proportions the part's
            b.crop = tuple(float(v) / 100 for v in cut.groups())
            size = (size[0] * (1 - b.crop[1] - b.crop[3]), size[1] * (1 - b.crop[0] - b.crop[2]))
        if h is None:
            b.h = w * size[1] / size[0] if size else w * 0.75
        elif ctx.get("fit") != "stretch":  # placed by the layout: whole inside its box; by hand: as its box says
            b.x, b.y, b.w, b.h = inside((x, y, w, h), size)
    return b if b.media else None


def media_box(b, node, at, ctx, sn, p):
    """A video or a sound: its file (a YouTube video its watch page), words, still picture, and how it plays."""
    a, (_x, _y, w, h) = node["attrs"], at
    src = a.get("src") or a.get("data-src") or next((s["attrs"].get("src") or s["attrs"].get("data-src") for s in elements(node) if s["tag"] == "source"), "")
    b.media = media(src, ctx["folder"], sn, p) if src else None
    if node["tag"] == "youtube-video" and deck.youtube_id(src):  # the watch page, from the slide's start time
        b.media.url = common.watch(deck.youtube_id(src), deck.seconds(a.get("start")) if a.get("start") else 0)
        b.media.name = "the video on YouTube"
    b.alt = a.get("aria-label") or a.get("title") or ""
    b.autoplay, b.loop = any(k in a for k in ("data-autoplay", "autoplay")), "loop" in a
    b.poster = media(a["poster"], ctx["folder"], sn, p, ctx.get("drawn")) if b.kind == "video" and a.get("poster") else None
    b.h = h or (54 if b.kind == "audio" else w * 9 / 16)  # (a sound is its player, a bar about 54 px tall)
    return b if b.media else None


def table_box(b, node, at, ctx, sn, p):
    """A table: its grid, its column widths (<colgroup>), no taller than its rows in a share of an area."""
    rule = (ctx["theme"].get("spacing") or {}).get("table", {})
    # (its text's size: its own, else the theme's for tables, as drawn: deck.css's 0.85 em of the slide's text)
    sized = px(css(node).get("font-size")) or any(c.startswith("size-") for c in classes(node))
    b.rows, b.size = table(node, ctx), ctx["size"](node) if sized else ctx["theme"]["base"] * rule.get("size", 0.85)
    b.plain, b.bands = "deck-table" not in classes(node), "plain-rows" not in classes(node)  # (the theme's table look, its bands)
    shares = [px(css(c).get("width", "").rstrip("%")) for g in elements(node) if g["tag"] == "colgroup" for c in elements(g) if c["tag"] == "col"]
    if shares and all(shares) and len(shares) == len(b.rows[0] if b.rows else []):  # (<colgroup><col style="width:…%">: the editor's widths)
        b.columns = [s / sum(shares) for s in shares]
    b.h = min(at[3] or 1e9, len(b.rows) * b.size * 2.2)
    # Its rows' own heights (height in a <tr>'s style, as deck_out writes a PowerPoint row's): shares of the table's
    # height when every row says one, the table at least as tall as they are (a row's height is its least, as in CSS).
    tall = [px(css(tr).get("height")) for tr in descendants(node) if tr["tag"] == "tr"]
    if tall and len(tall) == len(b.rows) and all(tall):
        b.heights, b.h = [round(t / sum(tall), 4) for t in tall], max(b.h, sum(tall))
    # Its cells' line height: the table's own (line-height in its style), else the theme's for tables (looks.spacing), on
    # each cell paragraph without one of its own, so a writer draws its lines as the theme does.
    own = css(node).get("line-height", "")
    line = float(own) if re.fullmatch(r"\d+(\.\d+)?", own) else (ctx["theme"].get("spacing") or {}).get("table", {}).get("line", 0.0)
    for p in (p for row in b.rows for c in row for p in c.paragraphs):
        p.line = p.line or line
    # Its cells' padding: a cell's own (padding), else the table's (--cell-pad in its style), else the theme's at its size.
    pad = pads(css(node).get("--cell-pad", "")) or looks.cell_pad_px(rule, b.size)
    for c in (c for row in b.rows for c in row if not c.covered):
        c.pad = c.pad or pad
    return b


def code_box(b, node, at, ctx, sn, p):
    """Code: its text and language, on the theme's panel, no taller than its lines."""
    b.code = html.unescape(words(node)).strip("\n")
    b.language = next((c.split("-", 1)[1] for k in [node] + elements(node) for c in classes(k) if c.startswith("language-")), "")
    b.size, b.fill = ctx["theme"]["base"] * 0.62, "panel"
    b.h = min(at[3] or 1e9, (b.code.count("\n") + 1) * b.size * 1.35 + b.size * 1.4)
    drawn_code = (ctx.get("look") or {}).get("code", {}).get(node.get("k", ""))
    if drawn_code and "".join(t for line in drawn_code["lines"] for t, _c, _b in line).strip() == "".join(b.code.split("\n")).strip():
        b.fill = drawn(drawn_code["fill"], ctx["palette"], "panel") or "panel"
        b.paragraphs = [model.Paragraph([model.Run(t, code=True, colour=drawn(c, ctx["palette"], "text"), bold=bold) for t, c, bold in line]
                                        or [model.Run(" ", code=True)]) for line in drawn_code["lines"]]
    return b


def text_box(b, node, at, ctx, sn, p):
    """Text: a paragraph, a list, a heading or a text box with its look (fill, border, padding, fit); one display
    equation alone a box of kind maths."""
    a, (_x, _y, w, h) = node["attrs"], at
    b.paragraphs = blocks({"kids": [node]} if not is_box(node) and node["tag"] != "div" else node, {}, ctx)
    if node["tag"] == "div":  # (a text box's own line spacing, which its paragraphs follow)
        spaced(b.paragraphs, node)
    b.fill, b.outline = model.colour(a.get("data-fill")), model.colour(a.get("data-stroke"))
    b.outline_width = px(a.get("data-width"), 2) if b.outline and b.outline != "none" else 0
    b.dash, b.valign = a.get("data-dash", ""), a.get("data-valign", "")
    b.block = a.get("data-block", "") if a.get("data-block") in BLOCKS and is_box(node) else ""  # (its first paragraph the title)
    b.contents = ("current" if a["data-contents"] == "current" else "all") if "data-contents" in a and node["tag"] == "div" else ""  # (its list made in read())
    boxed = (b.fill and b.fill != "none") or (b.outline and b.outline != "none") or bool(b.block)
    b.radius = px(a.get("data-radius"), 10 if boxed else 0)
    b.fit = {"fixed": "fixed", "shrink": "shrink"}.get(a.get("data-fit"), "" if h is None else "fixed")
    if is_box(node):  # (the way its lines run, its columns: the text box's own)
        b.direction = a.get("data-direction", "") if a.get("data-direction") in model.DIRECTIONS else ""
        b.text_columns = int(a["data-columns"]) if a.get("data-columns") in ("2", "3") else 1
    b.size = ctx["size"](node)
    b.pad = PADS.get(a.get("data-pad") or ("m" if boxed else "none"), 0) * b.size  # (in em of the box's text, as deck.css's --pad-*)
    if model.TEX.search(words(node)):
        b.kind = "maths" if model.DISPLAY.fullmatch(words(node)) else b.kind
        b.maths, b.display = words(node).strip(), b.kind == "maths"
    if h is None:
        b.h = estimate(b.paragraphs, w, b.size) + 2 * b.pad
    return b


def estimate(paragraphs, width, size):
    """A text's height without a browser: its characters at half their size in width, 1.35 lines."""
    lines = 0.0
    for para in paragraphs:
        big = max([r.size or size for r in para.runs] or [size])
        chars = sum(len(r.text) for r in para.runs) * (big / size)
        lines += max(1, -(-chars * size * 0.5 // max(width - 40 * para.level, 40))) * big / size + 0.3
    return max(size * 1.35, lines * size * 1.35)


def paint_of(value):
    """A CSS colour as the editor writes one (#rrggbb, var(--role, …), transparent) as a model colour."""
    v = value.strip().lower()
    role = re.match(r"var\(--([a-z]+)", v)
    return "none" if v in ("transparent", "none") else role.group(1) if role and role.group(1) in model.ROLES else v[:7] if model.HEX.match(v) else ""


def border_of(value):
    """A cell's `border` as the editor writes it (2px dashed var(--accent); 0 for none) as Cell's border fields."""
    v = value.strip()
    if not v:
        return {}
    if re.fullmatch(r"0(px)?|none", v):
        return {"border": "none"}
    width, style = re.search(r"([\d.]+)px", v), re.search(r"\b(solid|dashed|dotted|double)\b", v)
    rest = re.sub(r"([\d.]+)px|\b(solid|dashed|dotted|double)\b", "", v)
    return {"border": paint_of(rest) or "text", "border_width": float(width.group(1)) if width else 1.0,
            "border_dash": {"dashed": "dash", "dotted": "dot", "double": "double"}.get(style.group(1) if style else "", "")}


def drawn_cell(cell, look, ctx):
    """A cell with the table's look as a browser drew it (looks' cells: fill, text colour, edges) in Cell.edges, drawn_fill
    and drawn_colour, apart from its own fill and lines (a writer gives that look as the table's, not as the cell's)."""
    if not isinstance(look, dict):
        return cell
    cell.drawn_fill = drawn(look.get("fill"), ctx["palette"], "panel", "background")
    cell.drawn_colour = drawn(look.get("colour"), ctx["palette"], "text")
    edges = look.get("edges") if isinstance(look.get("edges"), dict) else {}
    if all(isinstance(edges.get(s), list) and len(edges[s]) == 3 for s in model.SIDES):
        cell.edges = {s: (drawn(edges[s][1], ctx["palette"]) if edges[s][0] else "", float(edges[s][0] or 0),
                          {"dashed": "dash", "dotted": "dot", "double": "double"}.get(edges[s][2], "")) for s in model.SIDES}
    return cell


def borders_of(style):
    """A cell's border all round and its sides said by themselves (border-top …, each winning over border) as Cell's fields."""
    said = {s: border_of(style["border-" + s]) for s in model.SIDES if style.get("border-" + s, "").strip()}
    whole = border_of(style.get("border", ""))
    if not said:
        return whole
    line = lambda b: (b["border"], b.get("border_width", 0.0), b.get("border_dash", "")) if b else None  # noqa: E731
    return model.cell_border({s: line(said[s]) if s in said else line(whole) for s in model.SIDES})


def pads(value):
    """CSS padding in px (one to four lengths, as CSS's shorthand) as Cell.pad (top, right, bottom, left); None for none."""
    parts = [px(v) if v != "0" else 0.0 for v in str(value or "").split()]
    if not 1 <= len(parts) <= 4 or any(v is None for v in parts) or not all(v == "0" or v.endswith("px") for v in str(value).split()):
        return None
    return tuple(round(parts[i], 2) for i in ((0, 0, 0, 0), (0, 1, 0, 1), (0, 1, 2, 1), (0, 1, 2, 3))[len(parts) - 1])


def table(node, ctx):
    """The full grid of a table: one Cell per column in each row, the covered ones marked; each cell as drawn where a
    browser measured the table (drawn_cell)."""
    grid, taken = [], {}
    looks = (ctx.get("look") or {}).get("cells", {}).get(node.get("k"), []) if isinstance((ctx.get("look") or {}).get("cells"), dict) else []
    for r, tr in enumerate(n for n in descendants(node) if n["tag"] == "tr"):
        row, c = [], 0
        mine = looks[r] if r < len(looks) and isinstance(looks[r], list) else []
        for d, td in enumerate(k for k in elements(tr) if k["tag"] in ("td", "th")):
            while (r, c) in taken:
                row.append(taken.pop((r, c)))
                c += 1
            span = [max(1, int(td["attrs"].get(k, "1") or 1)) if str(td["attrs"].get(k, "1")).isdigit() else 1 for k in ("rowspan", "colspan")]
            look = look_of(td, {}, ctx["theme"])
            cell = model.Cell(blocks(td, look, {**ctx, "in_cell": True}), span[0], span[1], header=td["tag"] == "th", valign=css(td).get("vertical-align", ""),
                              fill=paint_of(css(td).get("background-color", "")), **borders_of(css(td)), pad=pads(css(td).get("padding", "")))
            row.append(drawn_cell(cell, mine[d] if d < len(mine) else None, ctx))
            for dr in range(span[0]):
                for dc in range(span[1]):
                    if dr or dc:
                        if dr:
                            taken[(r + dr, c + dc)] = model.Cell(covered=True)
                        else:
                            row.append(model.Cell(covered=True))
            c += span[1]
        while (r, c) in taken:
            row.append(taken.pop((r, c)))
            c += 1
        grid.append(row)
    width = max((len(r) for r in grid), default=0)
    return [r + [model.Cell() for _ in range(width - len(r))] for r in grid]


# ---------------------------------------------------------------- layouts and places

def layout(name, cache):
    """The layout's tidy data (looks.tidy_layout: every slot's px box), plain's when it cannot be read."""
    if name not in cache:
        try:
            data, _where, _src = looks.resolve("layout", name)
            cache[name] = looks.tidy_layout(data, name)
            for s in cache[name]["slots"]:  # (the neutral model's word for an area: the one made for the heading, or any)
                s["kinds"] = ["heading"] if s.get("default") == "heading" else ["any"]
            cache[name]["frame"] = looks.frame_of({**data, "name": name})
        except deck.DeckError:
            cache[name] = layout("plain", cache) if name != "plain" else {"name": "plain", "slots": [], "frame": {}}
    return cache[name]


def layout_kind(name, lay):
    """The layout in a neutral word (model.Layout.kind), from its name or its copy's, else its slots."""
    base = looks.base_of(lay) or name
    known = {"title": "title", "section": "section", "two-col": "columns", "statement": "plain"}
    if base in known:
        return known[base]
    return "columns" if sum(1 for s in lay["slots"] if "any" in s["kinds"]) > 1 else "plain"


def slot_for(node, lay, turn):
    """The slot a thing without an area goes to (a slide written without areas), as areas.assign has it: the heading to the
    heading's, the others one to each of the other areas in order, the last taking the rest; in two columns in turn."""
    title = next((s for s in lay["slots"] if s["kinds"] == ["heading"]), None)
    if title and node["tag"] in HEADINGS and not turn.get("title"):
        turn["title"] = True
        return title
    free = [s for s in lay["slots"] if s is not title] or lay["slots"]
    turn["n"] = turn.get("n", -1) + 1
    return free[turn["n"] % len(free) if lay["name"] == "two-col" else min(turn["n"], len(free) - 1)] if free else BODY


def area_box(area, slot, wide=deck.SIDE, positioned=True):
    """An area's box on a slide `wide` px wide: its own style or data-box on the slide, else its layout slot's."""
    if area is not None:
        style = css(area)
        if all(px(style.get(k)) is not None for k in ("left", "top", "width", "height")):
            return across(*(px(style[k]) for k in ("left", "top", "width", "height")), wide, True)
        try:
            got = looks.box_px([float(v) for v in area["attrs"].get("data-box", "").split()], wide)
            return got["x"], got["y"], got["w"], got["h"]
        except (ValueError, IndexError):
            pass
    return across(slot["x"], slot["y"], slot["w"], slot["h"], wide, positioned)


def across(x, y, w, h, wide, positioned):
    """A box written for the 1280 px slide on one `wide` px wide (the presentation's size, format SPEC; the height is
    720 at every size). A box (a positioned layout's slot, an area's own px box) is drawn times wide / 1280; a flowing
    layout's slot describes the theme's flow at the default margins, which keep their width: its edges inside them
    move with the room between them, an edge at the slide's edge stays there."""
    if wide == deck.SIDE:
        return x, y, w, h
    if positioned:
        return x * wide / deck.SIDE, y, w * wide / deck.SIDE, h
    pad = looks.PADS["left"]
    edge = lambda e: e if e <= 0 else wide + e - deck.SIDE if e >= deck.SIDE else pad + (e - pad) * (wide - 2 * pad) / (deck.SIDE - 2 * pad)  # noqa: E731
    return edge(x), y, edge(x + w) - edge(x), h


def place(box, items, pictures_only=False):
    """The estimate: each of `items` (kinds, the area's text counted once) gets an even share of the
    area's box, top to bottom; in an area for pictures alone each gets all of it."""
    if pictures_only:
        return [box] * len(items)
    x, y, w, h = box
    share = h / max(1, len(items))
    return [(x, y + k * share, w, share) for k in range(len(items))]


# ---------------------------------------------------------------- a slide and a presentation

def slide_of(s, n, p, ctx, cache, measured):
    """One slide of the bundle as a model.Slide; Auto things placed by place() or `measured`."""
    sn = n + 1
    text = s["text"]
    section = parse(text)
    name = deck.layout_of(text) or "plain"
    lay = layout(name, cache)
    ctx["positioned"] = bool(lay.get("positioned"))
    if name not in p.layouts:  # (its areas at this presentation's size)
        p.layouts[name] = model.Layout(name, lay.get("label", name), [model.Area(t["name"], t["kinds"], *across(t["x"], t["y"], t["w"], t["h"], p.width, ctx["positioned"]))
                                                                      for t in lay["slots"]],
                                       lay["frame"].get("header") is not False, lay["frame"].get("footer") is not False, layout_kind(name, lay))
    out = model.Slide(s.get("id") or s["file"], name, bool(s.get("hidden")), name=deck.name_in(text))  # (its own name: data-name, format SPEC §3)
    if deck.PRESENTER_ONLY.match(text):  # (an ordinary slide, shown: read() says so once; --no-presenter leaves it out before)
        ctx["presenter"]["slides"] += 1
    ctx["folder"] = os.path.join(deck.slides_dir(), s["assets"]) if s.get("assets") else ""
    ctx["drawn"] = ctx["pictures"].get(out.id) or {}
    ctx["look"] = look = ctx["looks"].get(out.id) or {}
    out.background = background(section, ctx, sn, p)
    if isinstance(out.background, model.Media):
        a = section["attrs"]
        out.fit = "contain" if a.get("data-background-size") == "contain" else ""
        out.ground = ground(section) or "background"
        shown = re.fullmatch(r"0?\.\d+|0", (a.get("data-background-opacity") or "").strip())
        out.veil = round(1 - float(shown.group(0)), 2) if shown else 0.0
    if not out.background and drawn(look.get("background"), ctx["palette"], "background") not in ("", "background"):
        out.background = drawn(look["background"], ctx["palette"], "background")  # (the theme's fill for this layout, as drawn)
    for aside in (k for k in elements(section) if k["tag"] == "aside"):
        if "lecture-notes" in classes(aside):
            out.slide_notes = blocks(aside, {}, ctx)
        elif "notes" in classes(aside):
            out.notes = blocks(aside, {}, ctx)
    # Its clicks: its events list when it has one (the whole truth: fragments beside it are not steps), else its fragments.
    events, problems = deck.eventlist().read(text)
    if events or problems:
        out.events = [model.event_of(e) for e in events]
        if problems:
            p.said(sn, f"Slide {sn}: a line of its events list that does not read is left out.")
    else:
        number_clicks(section)
    try:
        order, groups = gather(section, lay)
    except ValueError as refused:
        folder = "slides/" + os.path.dirname(s.get("file", "")) if s.get("file") else s.get("id", "")
        raise ValueError(f"slide {sn} ({folder}) is in the old form, format 1 ({refused}), which a library in format 2 does not read: "
                         f"./slide migrate {folder} brings it to 2.0") from None
    mine = measured.get(out.id, {}) if measured else {}
    flowed(section, order, groups, lay, ctx, sn, p, mine)
    estimated = False
    for what, node, offset in order:
        if what == "hand":
            hand_box(out, node, offset, ctx, sn, p, mine)
        else:
            estimated = area_boxes(out, node, groups[node], name, ctx, sn, p, mine) or estimated
    if estimated and not mine:
        p.estimated.append(sn)
    for b in out.boxes:
        drawn_spacing(b, ctx)
    attach(out.boxes)
    frame_of(out, ctx)
    for b in out.boxes:  # (a paragraph standing for its whole box: the id is the box's)
        for para in b.paragraphs:
            para.id = "" if para.id == b.id else para.id
    footer(out, s, lay, ctx, section)
    out.comments = comments_of(ctx["folder"], {b.id for b in out.boxes if b.id})
    return out


def drawn_spacing(b, ctx):
    """A title's, body's or text box's paragraphs with the spacing they are drawn with where they have none of their own
    (model.theme_spaced): the theme's line height as the measuring page saw it (looks' lines: {tag: line height over
    size}, per element), else as the theme's CSS says it (looks.spacing, an estimate), and its paragraphs' and list
    items' margins as that CSS says them; so that a writer draws the lines and gaps as the theme does."""
    if b.kind not in ("title", "body", "text") or not b.paragraphs:
        return
    sizes, measured = ctx["theme"], ctx["look"].get("lines") if isinstance(ctx["look"].get("lines"), dict) else {}
    seen = next((measured[k] for k in (b.key or "").split() if isinstance(measured.get(k), dict)), {})
    drawn = []
    for p in b.paragraphs:
        tag = "heading" if b.kind == "title" else "li" if p.list else "p"
        size = max([r.size for r in p.runs if r.size] or [b.size or (sizes["h2"] if b.kind == "title" else sizes["base"])])
        line, before, after = looks.spaced_px(sizes["spacing"][tag], size)
        drawn.append((seen.get(tag) if isinstance(seen.get(tag), (int, float)) and seen.get(tag) > 0 else line, before, after))
    for p, (line, before, after) in zip(b.paragraphs, model.theme_spaced(b.paragraphs, drawn)):
        p.line, p.before, p.after = round(line, 3), before, after


def comments_of(folder, ids):
    """The slide's comments.json (format SPEC, Comments) as model.Comments; one on a thing no box stands for is on the slide."""
    try:
        with open(os.path.join(folder, "comments.json"), encoding="utf-8") as f:
            found = json.load(f).get("comments") if folder else None
    except (OSError, ValueError, AttributeError):
        return []
    out = []
    for c in found if isinstance(found, list) else []:
        if not isinstance(c, dict) or not str(c.get("text") or "").strip():
            continue
        area = c.get("area")
        out.append(model.Comment(str(c["text"]), "todo" if c.get("kind") == "todo" else "note", c.get("resolved") is True, str(c.get("answer") or ""),
                                 str(c.get("by") or ""), str(c.get("made") or ""), c.get("on") if c.get("on") in ids else "",
                                 tuple(float(v) for v in area) if isinstance(area, list) and len(area) == 4 and all(isinstance(v, (int, float)) for v in area) else None,
                                 c.get("marks") if isinstance(c.get("marks"), list) and c.get("marks") else None))
    return out


def role_of(drawn, palette, *prefer):
    """A colour measured as drawn (#rrggbb) as the theme's role of that colour (those in `prefer` first), so that it
    follows a change of theme; the colour itself where no role has it."""
    drawn = drawn.lower()
    return next((r for r in (*prefer, *model.ROLES) if r in palette and palette[r].lower() == drawn), drawn)


def drawn(value, palette, *prefer):
    """A colour from looks (a #rrggbb) as role_of() makes it, "" when it is not a colour."""
    return role_of(value, palette, *prefer) if isinstance(value, str) and model.HEX.fullmatch(value) else ""


def tint(paragraphs, colour, ctx):
    """The text colour an element was drawn in (looks' colours) on the runs that take the element's colour (none of their own,
    or a heading's), unless it is the one they have anyway; a link keeps its own."""
    for r in (r for para in paragraphs for r in para.runs if r.colour in ("", "heading") and not r.link and not r.cite):
        got = drawn(colour, ctx["palette"], r.colour or "text")
        if got and got != (r.colour or "text"):
            r.colour = got
    return paragraphs


def background(section, ctx, sn, p):
    """The slide's background: a picture of its folder, a colour, or its bg-* class's colour; "" for none."""
    a = section["attrs"]
    back = a.get("data-background-image") or a.get("data-background") or ""
    got = (media(back, ctx["folder"], sn, p, ctx.get("drawn")) if os.path.splitext(back)[1].lower() in common.TYPES else model.colour(back.lower())) or ""
    return got or ground(section)


def ground(section):
    """The slide's own background colour: data-background-color, else its bg-* class's; "" for none."""
    return model.colour((section["attrs"].get("data-background-color") or "").lower()) or BACKGROUNDS.get(next((c for c in classes(section) if c.startswith("bg-")), ""), "")


def number_clicks(section):
    """node["step"] on whatever appears on a click (a thing, or a paragraph or list item inside one), in reveal.js's
    order: those with a data-fragment-index by it (one index, one click), then the others in the file's order."""
    steps = [n for n in descendants({"kids": [k for k in elements(section) if k["tag"] not in SKIP]}) if "fragment" in classes(n)]
    indexed = {}
    for node in steps:
        i = node["attrs"].get("data-fragment-index", "").strip()
        if i.isdigit():
            indexed.setdefault(int(i), []).append(node)
    clicks = [indexed[i] for i in sorted(indexed)] + [[n] for n in steps if not n["attrs"].get("data-fragment-index", "").strip().isdigit()]
    for step, together in enumerate(clicks, 1):
        for node in together:  # (what is inside one shows once it and every one around it has: the latest of their clicks)
            for inside in [node, *descendants(node)]:
                inside["step"] = max(inside.get("step", 0), step)


def gather(section, lay):
    """The slide's things keyed (node["k"]) and in order: [("hand", node, offset) or ("area", key, None)], and the
    Auto ones grouped by area, {key: (area node or None, slot, [nodes])} (an area of the file, or the slot the layout's rule gives).
    A bare element: things()'s ValueError."""
    order, groups, turn = [], {}, {}
    for k, (node, offset, area) in enumerate(keyed(section)):
        node["k"] = str(k)
        if hand(node) or offset is not None:
            order.append(("hand", node, offset))
            continue
        held = turn.setdefault("held", {})
        slot = next((t for t in lay["slots"] if area is not None and t["name"] == area["attrs"]["data-area"]), None) if area is not None \
            else held.get(node.get("top")) or held.setdefault(node.get("top"), slot_for(node, lay, turn))
        slot = slot or next(reversed(lay["slots"]), BODY)
        key = area["attrs"]["data-area"] if area is not None else slot["name"]
        if key not in groups:
            groups[key] = (area, slot, [])
            order.append(("area", key, None))
        groups[key][2].append(node)
    return order, groups


def flowed(section, order, groups, lay, ctx, sn, p, mine):
    """Linked areas (data-continues, theme/flow.js): the things the slide draws in the next area are moved to that
    area's group, before its own, in their order: the first whole thing that runs past its area's bottom and every
    one after it (the first thing of an area stays, however tall), link by link along a chain, the last area running
    over as on the slide. With the page's measurements a thing is where the page drew it (the area of the chain its
    middle is nearest); without them its height is estimated (estimate(): text only, other things an even share)."""
    areas = {k["attrs"]["data-area"]: k for k in elements(section) if "data-area" in k["attrs"]}
    links = [(name, a["attrs"]["data-continues"]) for name, a in areas.items() if a["attrs"].get("data-continues") in areas]
    if not links:
        return
    slot = lambda name: next((t for t in lay["slots"] if t["name"] == name), None) or next(reversed(lay["slots"]), BODY)  # noqa: E731
    box = lambda name: area_box(areas[name], slot(name), p.width, ctx["positioned"])  # noqa: E731
    onward = dict(links)

    def away(point, name):  # (how far a point is from an area's box; 0 inside it)
        x, y, w, h = box(name)
        return max(x - point[0], 0, point[0] - x - w) + max(y - point[1], 0, point[1] - y - h)

    for src, dst in links:
        members = groups[src][2] if src in groups else []
        chain, seen = [src], {src}
        while onward.get(chain[-1]) in areas and onward[chain[-1]] not in seen:
            chain.append(onward[chain[-1]])
            seen.add(chain[-1])
        x, y, w, h = box(src)
        if mine:
            middles = [(mine[m["k"]][0] + mine[m["k"]][2] / 2, mine[m["k"]][1] + mine[m["k"]][3] / 2) if m["k"] in mine else None for m in members]
            gone = [at is not None and min(chain, key=lambda name: away(at, name)) != src for at in middles]
        else:
            size, bottom, gone = ctx["theme"]["base"], 0.0, []
            for m in members:
                tall = (estimate(box_of(m, "text", (x, y, w, None), ctx, sn, p).paragraphs, w, size) if kind_of(m) == "text"
                        else px(css(m).get("height")) or h / max(1, len(members)))
                bottom += tall + (0.5 * size if gone else 0)
                gone.append(bottom > h + 1)
        first = next((i for i, g in enumerate(gone) if g and i > 0), None)
        if first is None:
            continue
        moving = members[first:]
        del members[first:]
        if dst not in groups:
            groups[dst] = (areas[dst], slot(dst), [])
            order.insert(order.index(("area", src, None)) + 1, ("area", dst, None))
        groups[dst][2][:0] = moving


def hand_box(out, node, offset, ctx, sn, p, mine):
    """A thing placed by hand (or in a group) at its style's box, moved by its group's corner."""
    alone, style, offset = not offset, css(node), offset or (0.0, 0.0)
    at = (px(style.get("left"), 0) + offset[0], px(style.get("top"), 0) + offset[1], px(style.get("width"), 240), px(style.get("height")))
    if alone and p.width < deck.SIDE and px(style.get("width")) is not None and at[0] + at[2] > p.width + 0.5:
        k = p.width / deck.SIDE  # (past a narrower slide's right edge: drawn smaller to fit, as theme/deck.js narrower() does)
        at = tuple(None if v is None else v * k for v in at)
    ctx["fit"] = "stretch"
    b = box_of(node, kind_of(node), at, ctx, sn, p)
    ctx["fit"] = ""
    if b:
        if b.kind in ("text", "maths"):
            tint(b.paragraphs, (ctx["look"].get("colours") or {}).get(node["k"]), ctx)
        b.key, b.step = node["k"], node.get("step", 0)
        for para in b.paragraphs:  # (the box's own click is the box's, not its paragraphs')
            para.step = 0 if para.step == b.step else para.step
        out.boxes.append(drawn_equation(measure(b, [node["k"]], mine), node["k"], ctx, mine))


def area_boxes(out, key, group, name, ctx, sn, p, mine):
    """The Auto things of one area: its text one placeholder, the rest in shares (place()); True when estimated."""
    area, slot, members = group
    role = "title" if slot["kinds"] == ["heading"] else "body"
    alone = lambda m: (kind_of(m) != "text" or m["attrs"].get("data-block") in BLOCKS and is_box(m)  # noqa: E731 (a titled block is a box of its own,
                       or "data-contents" in m["attrs"] and m["tag"] == "div")  # a contents list too)
    texts = [m for m in members if not alone(m)]
    shares = []
    for m in members:
        if alone(m):
            shares.append([m])
        elif m is texts[0]:
            shares.append(texts)
    boxes = place(area_box(area, slot, p.width, ctx["positioned"]), shares, role == "picture")
    for share, at in zip(shares, boxes):
        if not alone(share[0]):
            b = model.Box("title" if role == "title" else "body", *at, role=role if role != "picture" else "", area=key)
            for m in share:
                b.paragraphs += tint(box_of(m, "text", at, ctx, sn, p).paragraphs, (ctx["look"].get("colours") or {}).get(m["k"]), ctx)
            b.size = ctx["theme"].get(next((m["tag"] for m in share if m["tag"] in HEADINGS), "h2")) if role == "title" else ctx["theme"]["base"]
            b.fit = "shrink" if any(m["attrs"].get("data-fit") == "shrink" for m in share) else ""  # (its text made smaller to fit its area)
            b.step = 0  # (its paragraphs carry their clicks: Paragraph.step)
        else:
            # (A picture is fitted into its element's measured box as into its share: the element may be larger than what it draws.)
            b = box_of(share[0], kind_of(share[0]), model.outer([mine[share[0]["k"]]] if share[0]["k"] in mine else []) or at, ctx, sn, p)
            if not b:
                continue
            b.area, b.step = key, share[0].get("step", 0)
            b.role = "picture" if role == "picture" and b.kind == "picture" and not any(x.role == "picture" and x.area == key for x in out.boxes) else ""
        b.key = " ".join(m["k"] for m in share)
        out.boxes.append(b if b.kind == "picture" else drawn_equation(measure(b, [m["k"] for m in share], mine, b.kind in ("title", "body")), b.key, ctx, mine))
    return len(shares) > 1


def attach(boxes):
    """Each line's attached ends where the reader draws them (the middle of that side); an end on nothing shown let go."""
    shown = {b.id: b for b in boxes if b.id and b.kind != "line"}
    for b in (b for b in boxes if b.kind == "line" and b.ends):
        ends = list(b.ends)
        for k, on in ((0, b.from_on), (2, b.to_on)):
            if on.rpartition(":")[0] in shown:
                ends[k:k + 2] = model.side_of(shown[on.rpartition(":")[0]], on.rpartition(":")[2])
            elif on:
                b.from_on, b.to_on = (("", b.to_on) if k == 0 else (b.from_on, ""))
        b.ends = tuple(round(v, 2) for v in ends)


def measure(b, keys, mine, across=False):
    """A box at its measured place (the union of its elements' boxes) where the page measured them.
    across: a placeholder of the layout's text keeps its area's width too (the union across): a heading
    drawn only as wide as its words would wrap in a program whose font is wider, and is typed on there."""
    got = [mine[k] for k in keys if k in mine]
    if got:
        x, y, w, h = model.outer(got)
        if across:
            x, w = min(x, b.x), max(x + w, b.x + b.w) - min(x, b.x)
        b.x, b.y, b.w, b.h = x, y, w, h
        if b.kind == "picture" and b.alt.startswith(QR_ALT):  # (a QR code is its square: the measured box has its caption too)
            b.w = b.h = min(w, h)
        if len(got) == 1 and len(got[0]) > 4 and got[0][4]:
            b.size = got[0][4]
    return b


def drawn_equation(b, keys, ctx, mine):
    """Box.drawn for a box with equations: the pictures the measuring page drew of the elements it was made of (looks'
    equations), each at its measured place, when there is one of each."""
    made = ctx["look"].get("equations") or {}
    keys = keys.split()
    if keys and all(isinstance(made.get(k), bytes) and k in mine for k in keys) and any(model.EQUATION.search(r.text) for para in b.paragraphs for r in para.runs):
        b.drawn = [model.Box("picture", *mine[k][:4], media=model.Media(f"equation-{k}.png", made[k], "image/png")) for k in keys]
    return b


FRAME = {"header": "Section bar", "logo": "Logo", "rule": "Rule", "mark": "Underline", "footer": "Footer"}  # (what looks' frame parts are named)


def frame_of(out, ctx):
    """The slide's frame as the measuring page drew it (looks' frame): Boxes in Slide.frame, a footer slot's look a box of
    role "footer" (its words stay Slide.footer's), the section bar's things one group."""
    ctx["caps"] = {}
    for item in (i for i in ctx["look"].get("frame") or [] if isinstance(i, dict)):
        at = item.get("box")
        if not (isinstance(at, list) and len(at) == 4 and all(isinstance(v, (int, float)) for v in at)):
            continue
        part = item.get("part") if item.get("part") in FRAME else "footer"
        b = model.Box("text", *at, name=FRAME[part], group="section-bar" if part == "header" else "")
        if item.get("kind") == "picture" and isinstance(item.get("png"), bytes):
            b.kind, b.media = "picture", model.Media("logo.png" if part == "logo" else "frame.png", item["png"], "image/png")
        elif item.get("kind") == "shape":
            b.kind, b.fill = "shape", drawn(item.get("fill"), ctx["palette"]) or "none"
            b.outline, b.outline_width = drawn(item.get("line"), ctx["palette"]) or "none", float(item.get("width") or 0)
            r = float(item.get("radius") or 0)
            b.shape, b.radius = ("ellipse" if r >= min(b.w, b.h) / 2 - 0.5 and abs(b.w - b.h) < 1 else "rounded" if r else "rect"), r
        elif item.get("kind") == "text" and str(item.get("text", "")).strip():
            run = model.Run(str(item["text"]), bold=bool(item.get("bold")), colour=drawn(item.get("colour"), ctx["palette"], "muted", "text"),
                            size=float(item.get("size") or 0) or None)
            b.paragraphs, b.size, b.fit = [model.Paragraph([run], align=item.get("align") if item.get("align") in ("left", "center", "right") else "")], run.size, "fixed"
            if part == "footer" and item.get("slot") in ("left", "center", "right"):  # (its words are Slide.footer's, in capitals where so drawn: footer())
                b.role, b.area, b.name = "footer", item["slot"], "Footer"
                ctx["caps"][item["slot"]] = bool(item.get("caps"))
        else:
            continue
        out.frame.append(b)


def footer(out, s, lay, ctx, section):
    """The slide's footer text per slot, from the theme, the presentation and the slide; none where the layout or slide leaves it off.
    Measured (Slide.frame): the slots drawn, whatever the layout says, in capitals where so drawn, and no other."""
    a = section["attrs"]
    shown = lay["frame"].get("footer") is not False
    shown = (shown or a.get("data-footer") == "show") and a.get("data-footer") != "none"
    drawn_slots = {b.area: b for b in out.frame if b.role == "footer"}
    if not shown and not drawn_slots:
        return
    for slot in ("left", "center", "right"):
        said = a.get(f"data-footer-{slot}", ctx["footer"].get(slot, ""))
        if said.strip() == "logo":
            if ctx["look"].get("frame") is None:  # (measured: the logo is in the frame where it is drawn)
                ctx["p"].said(0, "The theme's logo in the footer is left out: it is carried when a browser measures the slides.")
            said = ""
        if ctx["look"].get("frame") is not None and slot not in drawn_slots:  # (measured: what the page did not draw is not there)
            said = ""
        fill = {**ctx["meta"], "chapter": s.get("section", ""), "chapters": str(len(ctx["sections"]))}
        out.footer[slot] = re.sub(r"\{(\w+)\}", lambda m: m.group(0) if m.group(1) in ("n", "total") else fill.get(m.group(1), ""), said)
        if ctx["caps"].get(slot):
            out.footer[slot] = re.sub(r"\{(?:n|total)\}|[^{]+", lambda m: m.group(0) if m.group(0) in ("{n}", "{total}") else m.group(0).upper(), out.footer[slot])
        if slot in drawn_slots:
            drawn_slots[slot].paragraphs[0].runs[0].text = out.footer[slot]


def family(stack, fonts):
    """The first named family of a CSS font stack ("sans" and the like name another stack)."""
    stack = fonts.get(stack, stack) if stack in ("sans", "serif", "mono") else stack
    for name in (n.strip().strip("\"'") for n in (stack or "").split(",")):
        if name and not name.startswith(("ui-", "system-ui", "-apple", "BlinkMac")) and name not in ("sans-serif", "serif", "monospace"):
            return name
    return "Arial"


def theme_of(data):
    """The model's Theme and the sizes the reader works with (base, h1…h4 and the size steps, px)."""
    name = str(data["theme"].get("name") or "")
    t = looks.effective(name)
    kind = t.get("type") or {}
    sizes = looks.text_sizes(name)
    sizes["h5"] = sizes["h6"] = sizes["h4"]
    sizes["spacing"] = looks.spacing(name)  # (how its CSS spaces text: drawn_spacing)
    sizes["mark"] = looks.mark_colour(name)  # (the colour it draws list marks in: a role, #rrggbb, or "" their words')
    sizes["styles"] = looks.tidy_styles(t.get("styles")) if isinstance(t.get("styles"), dict) else {}  # (its text styles: style_look)
    fonts = t.get("fonts") or {}
    out = model.Theme(t.get("name", ""), {r: v.lower() for r, v in looks.palette_of(t).items()},
                      {"heading": family(fonts.get("heading", "sans"), fonts), "body": family(fonts.get("body", "sans"), fonts), "mono": family(fonts.get("mono", "monospace"), fonts),
                       "serif": family(fonts.get("serif", "serif"), fonts)},
                      {k: sizes[k] for k in ("base", "h1", "h2", "h3", "h4")}, looks.scheme_of(t) == "dark")
    return out, {**sizes, "steps": {k: float(v) for k, v in (kind.get("steps") or {"xs": 0.62, "s": 0.8, "l": 1.25, "xl": 1.6, "xxl": 2.1}).items()}}, t


MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")  # (as the browser writes them in en-GB)


def shown_date(value):
    """The presentation's date as the viewer shows it (theme/deck.js: the day, the month short, the year, en-GB: "6 Dec
    2026"); a value that is not a day (YYYY-MM-DD) as it is."""
    day = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", value.strip())
    if not day or not 1 <= int(day.group(2)) <= 12:
        return value
    return f"{int(day.group(3))} {MONTHS[int(day.group(2)) - 1]} {day.group(1)}"


def read(name, measured=None, speaker_notes=True, pictures=None, looks=None, presenter=True):
    """The presentation `name` (its id or folder) as a model.Presentation, hidden slides marked.
    Without `speaker_notes` (--no-notes) the speaker notes are left out (deck.for_readers). The parts for the
    presenter only, a slide marked presenter-only (data-export), an event for the Presenter view (if presenter) and
    what only such events show, are ordinary content (Benjamin, 2026-12-08: a file to share and edit hides nothing),
    said once; without `presenter` (--no-presenter, Leave out presenter-only parts) they are left out, said with how
    many of each (presenter_left). `pictures`: {slide id: {file name: PNG bytes}}, the measuring page's drawings of
    SVG, WebP and AVIF pictures; `looks`: {slide id: {...}}, how it saw things drawn where the theme's CSS decides
    (convert.looks; drawn())."""
    data = deck.bundle(name, everything=True)
    left = 0 if speaker_notes and presenter else deck.for_readers(data, keep_notes=speaker_notes, keep_presenter=presenter)
    theme, sizes, t = theme_of(data)
    reveal = data.get("reveal") or {}
    _, wide, high = deck.slide_size(data)  # (the presentation's size; a "reveal" of its own as before where it names none)
    wide, high = (wide, high) if data.get("size") else (reveal.get("width") or wide, reveal.get("height") or high)
    p = model.Presentation(name, data["title"], float(wide), float(high), theme, meta=dict(data["meta"]))
    p.px = deck.custom_size(data.get("size"))  # (a size of its own: the page an export makes, PowerPoint's in EMU)
    titles = {c["id"]: c["title"] for c in data["chapters"]}
    shown = {**data["meta"], "date": shown_date(str(data["meta"].get("date") or ""))}  # (the values as the slides show them)
    ctx = {"theme": sizes, "meta": shown, "refs": data.get("references"), "p": p, "sections": titles, "pictures": pictures or {},
           "looks": looks or {}, "palette": theme.palette(), "presenter": {"slides": 0},
           "footer": {**{k: v for k, v in (t.get("footer") or {}).items() if isinstance(v, str)}, **data["footer"]}}
    ctx["size"] = lambda node: look_of(node, {}, sizes).get("size") or sizes.get(node["tag"], sizes["base"])
    cache, last = {}, None
    for n, s in enumerate(data["slides"]):
        title = ": ".join([titles.get(s.get("chapter"), "")] + list(s.get("sub") or [])) if s.get("chapter") else "No section"
        s["section"] = titles.get(s.get("chapter"), "")
        if s.get("generated") == "references":  # the References slide: its entries written out plainly
            s["text"] = re.sub(r'(data-refs="([^"]*)"[^>]*>)', lambda m: m.group(1) + "".join(
                f"<li>{html.escape(entry(k, ctx))}</li>" for k in html.unescape(m.group(2)).split()), s["text"])
        if title != last:
            p.sections.append(model.Section(title, n))
            last = title
        p.slides.append(slide_of(s, n, p, ctx, cache, measured))
    if not looks and any(lay.kind in ("title", "section") for lay in p.layouts.values()):
        p.said(0, "The colours a theme gives its title and section slides (a filled background, light words) are drawn by a browser only: without one they are the theme's plain colours.")
    if len(p.sections) == 1 and p.sections[0].title == "No section":
        p.sections = []
    listed = list(dict.fromkeys(t for s in p.sections if s.title != "No section" for t in (s.title.split(": ")[0], s.title)))  # (each outer section before its inner ones)
    for b in (b for s in p.slides for b in s.boxes if b.contents):  # (a contents list: the sections as they are now)
        b.paragraphs = [model.Paragraph([model.Run(t.split(": ", 1)[-1])], level=1 + (": " in t), list="number") for t in listed]
    shown = [s for s in p.slides if not s.hidden]  # (a cross reference: the slide's number or title as they are now)
    now = {s.id: (str(n), next(("".join(r.text for para in b.paragraphs for r in para.runs) for b in s.boxes if b.kind == "title"), ""))
           for n, s in enumerate(shown, 1)}
    for r in (r for s in p.slides for b in s.boxes for para in b.paragraphs for r in para.runs if r.show and r.link[1:] in now):
        r.text = now[r.link[1:]][r.show == "title"] or r.text
    p.header = bool(data.get("header") and any(lay.header for lay in p.layouts.values())) if titles else None  # (the section bar shown on the slides)
    if (data.get("references") or {}).get("settings", {}).get("show") in ("footnotes", "both"):
        p.said(0, "Citations are written as (author, year); their footnotes are left out.")
    if any(r.cite for s in p.slides for b in s.boxes for para in b.paragraphs for r in para.runs):  # (the works cited: the library's .bib, then the presentation's own)
        try:
            own = os.path.join(deck.presentation_dir(name), "references.bib")
        except deck.DeckError:
            own = ""
        p.meta["bibliography"] = [f for f in (os.path.join(deck.HOME, "references.bib"), own) if f and os.path.isfile(f)]
        p.meta["references"] = {k: v for k, v in ((data.get("references") or {}).get("settings") or {}).items() if k in ("style", "show", "order", "title")}
    if presenter:
        held = ctx["presenter"]["slides"] + sum(e.condition == "presenter" for s in p.slides for e in s.events)
        if held:
            p.said(0, "Presenter-only parts are ordinary content in the file: every screen shows them, and they are not presenter-only "
                      "when the file is imported again; Leave out presenter-only parts (--no-presenter) takes them out.")
    else:
        presenter_left(p, left)
    return p


def presenter_left(p, slides):
    """--no-presenter: what only the Presenter view shows taken out of the slides read (the slides marked presenter-only
    were left out before, `slides` of them): the events for it (model.for_audience: the event after one left out takes its
    trigger and delay), and what only they show, a box or a paragraph (the paragraph out of its box, the box kept);
    how many of each said in one line."""
    counts = {"slide": slides, "box": 0, "paragraph": 0, "event": 0}
    for s in p.slides:
        secret = model.presenter_things(s.events)
        s.events, gone = model.for_audience(s.events)
        counts["event"] += gone
        kept = [b for b in s.boxes if not (b.id and b.id in secret)]
        counts["box"] += len(s.boxes) - len(kept)
        s.boxes = kept
        for b in kept:
            paras = [para for para in b.paragraphs if not (para.id and para.id in secret)]
            counts["paragraph"] += len(b.paragraphs) - len(paras)
            b.paragraphs = paras
    words = {"slide": ("slide", "slides"), "box": ("box", "boxes"), "paragraph": ("paragraph", "paragraphs"), "event": ("event", "events")}
    parts = [f"{n} {words[k][n != 1]}" for k, n in counts.items() if n]
    if parts:
        p.said(0, "Presenter-only parts are left out (Leave out presenter-only parts, --no-presenter): " + ", ".join(parts) + ".")
