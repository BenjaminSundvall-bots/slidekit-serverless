#!/usr/bin/env python3
"""A PowerPoint file (.pptx) read into the neutral model (model.py, its docstring is the contract), with the standard
library alone: a .pptx is a zip of XML parts. It knows PowerPoint's XML and nothing of the slide-deck format.

    read(path) -> model.Presentation       NotPptx (a ValueError, its message a sentence) when it is not one

Units: the slide is as high as the tool's (720) and as wide as its proportions make it (1280 for 16:9); a text size is
px of it. Each slide's layout is a key of Presentation.layouts, named for the tool's built-in layout it is nearest
(Title Slide "title", Section Header "section", Two Content, Comparison, Text and Content and Picture with Caption
"two-col", the picture in the column it stood in, the rest "plain"; a layout of its own judged by its placeholders; a second PowerPoint layout
nearest the same one keyed "plain-2" and on, Layout.kind telling them), its areas the PowerPoint layout's placeholders
(title, body or left and right). The theme: its colours, fonts and the master's text sizes (Theme.sizes). A placeholder's Box carries its role and area; a
text box, a shape's words and a picture outside a picture placeholder are placed by hand (no area). Slide ids are
"slide-<n>", and a link to another slide "#slide-<n>": a writer gives slides ids of its own.

A run's look and a paragraph's alignment are carried only where the slide sets them and they differ from what the
text has anyway (its placeholder's on the layout and the master, or the presentation's default), so a placeholder's
own look stays the theme's. A paragraph's line spacing and space before and after are carried as PowerPoint draws them:
its own, else the nearest its level inherits (the shape's lstStyle, the layout's placeholder, the master's, the master's
text styles; a text box the presentation's default), as the theme's (the tool's) differ from PowerPoint's. A colour is #rrggbb, a theme colour resolved through the theme part. Read besides: tables
(merges, the header row, the look: a style or none, banded rows, this tool's own styles by name (DRAWN_STYLES); cells'
fills, column widths, a cell's borders), shapes (PRESETS: PowerPoint's preset → the tool's kind, a round one without a
kind an ellipse (ROUND), any other a rectangle, a freeform as its path (_freeform: arcs as curves), one without a path
left out) and lines with fill and outline, a
picture's rounded corners (roundRect) as Box.radius, a connector's ends on a
side's middle as Box.from_on/to_on, groups (their members placed through the group's frame, each naming it in
Box.group; a group inside one is part of it), a text box's insets as Box.pad and its text size as Box.size (18 pt
where the file gives none), a text box named "Block", "Alert block" or "Example block" as a titled block (Box.block), a picture's crop (an SVG rather than its stand-in), video (its still picture as the
poster; PowerPoint's online video a YouTube watch page) and sound with autoplay and loop, the slide's background (its
own, else its layout's or master's: _background), what the master and layout draw besides their placeholders (a band,
a logo, words) as Slide.frame (_frame), SmartArt as the shapes PowerPoint drew of it in a group (_drawing; without that drawing its words), comments (PowerPoint's own and its threaded ones: Slide.comments, on the thing at whose top left
one stands), a chart or embedded object as the picture the file keeps of it, PowerPoint's equations as TeX
(omml.py) and TeX written as text as an equation, entrances on a click as Box.step, a build by paragraphs as
Paragraph.step, the footer, date and number placeholders as Slide.footer ({n}, {date}), the speaker notes (below
model.SLIDE_NOTES, the slide notes). Then four passes over the whole file: _repeated (footer words copied onto every
slide; a picture on every slide stays on each), _numbered (a slide number written as words, counted without the hidden slides, {n} again), _titled
(a title found where an app writes text boxes only), _grounds (the background most slides show is the theme's, and
says whether it is dark). It writes nothing. Every simplification is said in the report (Presentation.said, in the function
that meets it), once per slide; Presentation.gather() groups them at the end of read().
"""
import colorsys
import math
import os
import posixpath
import re
import zipfile
import xml.etree.ElementTree as ET
from dataclasses import replace

try:
    from . import common, model, omml  # (as app/convert's module)
except ImportError:
    import common  # (app/convert/ on sys.path, as app/backend/deck.py's import hand-off has it)
    import model
    import omml

NS = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main",
      "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "p14": "http://schemas.microsoft.com/office/powerpoint/2010/main",
      "a14": "http://schemas.microsoft.com/office/drawing/2010/main",
      "m": omml.M,
      "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
      "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
      "ct": "http://schemas.openxmlformats.org/package/2006/content-types",
      "dc": "http://purl.org/dc/elements/1.1/",
      "dgm": "http://schemas.openxmlformats.org/drawingml/2006/diagram",
      "asvg": "http://schemas.microsoft.com/office/drawing/2016/SVG/main",
      "c": "http://schemas.openxmlformats.org/drawingml/2006/chart"}
MONO = re.compile(r"(?i)mono|courier|consolas|menlo|monaco|code|source code")  # a monospace family's name: code
FRAMES = {"chart": "A chart", "chartex": "A chart", "ole": "An embedded object"}  # by graphicData's address (tables and SmartArt are read)
OTHER = {"contentPart": "a drawing in ink"}
# PowerPoint's preset shapes that have a counterpart among the tool's shape kinds (theme/deck.js); any other is a rectangle.
PRESETS = {"rect": "rect", "roundRect": "rounded", "snipRoundRect": "rounded", "ellipse": "ellipse", "triangle": "triangle", "rtTriangle": "right-triangle",
           "diamond": "diamond", "parallelogram": "parallelogram", "trapezoid": "trapezoid", "pentagon": "pentagon", "hexagon": "hexagon",
           "octagon": "octagon", "star5": "star", "star6": "star-6", "plus": "plus", "mathPlus": "plus", "heart": "heart", "rightArrow": "arrow",
           "leftArrow": "arrow-left", "upArrow": "arrow-up", "downArrow": "arrow-down", "leftRightArrow": "arrow-left-right", "chevron": "chevron",
           "homePlate": "pointed-box", "wedgeRectCallout": "callout", "wedgeRoundRectCallout": "callout", "flowChartProcess": "rect",
           "flowChartAlternateProcess": "rounded", "flowChartDecision": "diamond", "flowChartConnector": "ellipse"}
ROUND = {"cloud", "cloudCallout", "wedgeEllipseCallout", "donut"}  # (round ones the tool has no kind for: the nearest, an ellipse, said)
LINES = {"line", "straightConnector1", "bentConnector2", "bentConnector3", "bentConnector4", "curvedConnector2", "curvedConnector3", "curvedConnector4"}
DASHES = {"dash": "dash", "lgDash": "dash", "sysDash": "dash", "dashDot": "dash", "lgDashDot": "dash", "lgDashDotDot": "dash", "sysDashDot": "dash",
          "sysDashDotDot": "dash", "dot": "dot", "sysDot": "dot"}
FOOTER = {"dt", "ftr", "sldNum", "hdr"}
ALIGN = {"l": "left", "ctr": "center", "r": "right", "just": "justify", "dist": "justify"}
# PowerPoint's built-in table styles without a look (No Style, No Grid; No Style, Table Grid): a plain table; the one
# most like the theme's table look (Medium Style 2 – Accent 1, PowerPoint's default).
PLAIN_TABLES = {"{2D5ABB26-0587-4C30-8999-92F81FD0307C}", "{5940675A-B579-460E-94D1-54222C63F5DA}"}
THEME_TABLE = "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"
# The names of the table styles pptx_out makes from a table's look as a browser drew it (the file's own styles): the look.
DRAWN_STYLES = {"slide-deck: the theme's table look": "theme", "slide-deck: a plain table": "plain"}
# Wingdings' usual bullets, by the character a file writes (or that plus F000, the font's own place), as what they draw.
WINGDINGS = {"q": "❑", "n": "■", "l": "●", "§": "▪", "Ø": "➢", "v": "❖", "ü": "✔"}
# A text box named so is a titled block (as pptx_out writes one): its first paragraph the title, ": <name>" its own name.
BLOCK_NAMES = re.compile(r"(Block|Alert block|Example block)(?:: (.*))?", re.S)
BLOCK_KINDS = {"Block": "block", "Alert block": "alert", "Example block": "example"}
CONTENTS_NAMES = {"Contents": "all", "Contents, this section marked": "current"}  # a text box named so: a contents list
CHART_KINDS = {"barChart": "bar", "bar3DChart": "bar", "lineChart": "line", "line3DChart": "line", "pieChart": "pie", "pie3DChart": "pie", "doughnutChart": "pie"}  # c:plotArea's first chart: model.Chart.kind
VERTS = {"vert": "down", "vert270": "up", "eaVert": "vertical", "wordArtVert": "stacked", "mongolianVert": "vertical", "wordArtVertRtl": "stacked"}  # bodyPr's vert: model.Box.direction
CROSSREF_TIPS = {"The slide's number": "number", "The slide's title": "title"}  # a link to a slide with this tooltip: a cross reference
# A comment's words: "Resolved: " and "To do: " before its text say its resolution and kind, "Answer: " on a line of its
# own after it its answer; an author named "slide-deck" is nobody.
COMMENT_WORDS = re.compile(r"(Resolved: )?(To do: )?(.*?)(?:\nAnswer: (.*))?", re.S)
NOBODY = "slide-deck"
BLOCK_TONES = {"block": "accent1", "alert": "accent3", "example": "accent4"}  # its title's colour in the theme, as pptx_out writes it
LETTERS = {"a": "alphaLc", "A": "alphaUc", "i": "romanLc", "I": "romanUc"}  # a buAutoNum's type: a numbered list's own numbers
LAYOUTS = {"title": "title", "secHead": "section", "twoObj": "two-col", "twoTxTwoObj": "two-col", "twoColTx": "two-col",
           "txAndObj": "two-col", "objAndTx": "two-col", "picTx": "two-col",
           "obj": "plain", "tx": "plain", "titleOnly": "plain", "blank": "plain"}
ROLES = {"title": "title", "ctrTitle": "title", "pic": "picture"}  # any other placeholder: body
THEME = {"text": "tx1", "background": "bg1", "heading": "tx1", "accent": "accent1", "panel": "bg2", "muted": "tx2"}  # model role: scheme name


class NotPptx(ValueError):
    """The file is not a PowerPoint presentation (the message says so in a sentence)."""


def q(name):
    """"r:embed" as ElementTree names it."""
    prefix, _, name = name.partition(":")
    return f"{{{NS[prefix]}}}{name}"


def local(el):
    return el.tag.rpartition("}")[2]


def _dark(hex_colour):
    """Whether a #rrggbb is a dark ground (its channels' sum under half their most)."""
    return sum(int(hex_colour[i:i + 2], 16) for i in (1, 3, 5)) < 384


def _third(centre, width):
    """The footer slot ("left", "center", "right") of a thing whose middle is at `centre` across a slide `width` wide."""
    return "left" if centre < width / 3 else "center" if centre < width * 2 / 3 else "right"


def _xml(pkg, part):
    if part not in pkg["xml"]:
        pkg["xml"][part] = ET.fromstring(pkg["zip"].read(part)) if part in pkg["names"] else None
    return pkg["xml"][part]


def _rels(pkg, part):
    """{rId: (the part it names, or an address; its type's last word)} of a part."""
    folder, name = posixpath.split(part)
    root, out = _xml(pkg, posixpath.join(folder, "_rels", name + ".rels")), {}
    for rel in root.findall("rel:Relationship", NS) if root is not None else []:
        target = rel.get("Target", "")
        if rel.get("TargetMode") != "External":
            target = target[1:] if target.startswith("/") else posixpath.normpath(posixpath.join(folder, target))
        out[rel.get("Id")] = (target, rel.get("Type", "").rpartition("/")[2])
    return out


def _related(pkg, part, kind):
    return next((target for target, k in _rels(pkg, part).values() if k == kind), None)


def _scheme(pkg, master, over=()):
    """The theme's colours (six hex digits) by every name a slide may use: dk1, accent1, … and tx1, bg1, … through
    the master's colour map, or the nearest p:clrMapOvr that overrides it (`over`: the slide's, then its layout's, root
    elements); its fonts as "+mj-lt" and "+mn-lt" (heading and body)."""
    theme, found = _xml(pkg, _related(pkg, master, "theme") or ""), {}
    for el in theme.find(".//a:clrScheme", NS) if theme is not None else []:
        found[local(el)] = (el[0].get("lastClr") or el[0].get("val") or "000000") if len(el) else "000000"
    cmap = _xml(pkg, master).find("p:clrMap", NS)
    cmap = next((m for m in (el.find("p:clrMapOvr/a:overrideClrMapping", NS) for el in over if el is not None) if m is not None), cmap)
    for name, value in {"bg1": "lt1", "tx1": "dk1", "bg2": "lt2", "tx2": "dk2", **(cmap.attrib if cmap is not None else {})}.items():
        found[name] = found.get(value, found.get(name, "000000"))
    for key, where in (("+mj-lt", ".//a:majorFont/a:latin"), ("+mn-lt", ".//a:minorFont/a:latin")):
        font = theme.find(where, NS) if theme is not None else None
        found[key] = font.get("typeface", "") if font is not None else ""
    return found


def _colour(fill, scheme):
    """#rrggbb of an a:solidFill (srgbClr, schemeClr, sysClr), with lumMod and lumOff; "" without one."""
    c = fill[0] if fill is not None and len(fill) else None
    value = {"srgbClr": c.get("val"), "schemeClr": scheme.get(c.get("val")), "sysClr": c.get("lastClr")}.get(local(c)) if c is not None else None
    if not value or not re.fullmatch(r"[0-9A-Fa-f]{6}", value):
        return ""
    mods = {local(m): int(m.get("val", "0")) / 100000 for m in c}
    if "lumMod" in mods or "lumOff" in mods:
        h, light, s = colorsys.rgb_to_hls(*(int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)))
        light = min(1.0, light * mods.get("lumMod", 1) + mods.get("lumOff", 0))
        value = "".join(f"{round(x * 255):02x}" for x in colorsys.hls_to_rgb(h, light, s))
    return "#" + value.lower()


def _look(rpr, ctx):
    """What an a:rPr or a:defRPr says of the text's look (only what it says), in Run's words; a size in slide px."""
    out = {}
    if rpr is None:
        return out
    for key, attr in (("bold", "b"), ("italic", "i")):
        if rpr.get(attr) is not None:
            out[key] = rpr.get(attr) in ("1", "true")
    if rpr.get("u") is not None:
        out["underline"] = rpr.get("u") != "none"
    if rpr.get("strike") is not None:
        out["strike"] = rpr.get("strike") != "noStrike"
    if rpr.get("baseline"):
        out["baseline"] = "sup" if int(rpr.get("baseline")) > 0 else "sub" if int(rpr.get("baseline")) < 0 else ""
    if rpr.get("cap") is not None:  # (All Caps, Small Caps: "none" undoes an inherited one)
        out["caps"] = {"all": "all", "small": "small"}.get(rpr.get("cap"), "")
    if rpr.get("sz"):
        out["size"] = round(int(rpr.get("sz")) * 127 * ctx["scale"], 1)  # (hundredths of a point; 12700 EMU a point)
    if _colour(rpr.find("a:solidFill", NS), ctx["scheme"]):
        out["colour"] = _colour(rpr.find("a:solidFill", NS), ctx["scheme"])
    latin = rpr.find("a:latin", NS)
    if latin is not None and latin.get("typeface"):
        out["code"] = bool(MONO.search(latin.get("typeface")))
        out["font"] = {"+mj-lt": "heading", "+mn-lt": "body"}.get(latin.get("typeface"), latin.get("typeface"))  # (the theme's two by their roles)
    return out


def _paragraph(p, styles, ctx):
    """One a:p as a model.Paragraph; `styles` the a:lstStyle-like elements it inherits from, nearest first."""
    ppr = p.find("a:pPr", NS)
    level = int(ppr.get("lvl", "0")) if ppr is not None else 0
    chain = [c for c in [ppr] + [s.find(f"a:lvl{level + 1}pPr", NS) for s in styles] if c is not None]
    kind, start, mark = "", 1, ""
    marks = [(c, b) for c in chain for b in c if local(b) in ("buNone", "buAutoNum", "buChar", "buBlip")]
    if marks:
        c, b = marks[0]
        kind = {"buNone": "", "buAutoNum": "number"}.get(local(b), "bullet")
        start = int(b.get("startAt", "1"))
        if c is ppr:  # (a mark of its own: a character but the usual dot (and dash inside), a number's letters, none in a list)
            inherited = next((x for y, x in marks if y is not ppr), None)
            if local(b) == "buNone":
                mark = "none"  # (an item of a list without a mark, at a level of its own, else after a list item: _text)
                if level and inherited is not None and local(inherited) != "buNone":
                    kind = "number" if local(inherited) == "buAutoNum" else "bullet"
            elif local(b) == "buChar" and b.get("char", "").strip() and b.get("char") not in ("•", "–" if level else "•") and not _symbol(c):
                mark = b.get("char").strip()
            elif local(b) == "buChar" and _symbol(c) == "wingdings":  # (Wingdings' usual marks as the characters they draw)
                mark = WINGDINGS.get(chr(ord(b.get("char", " ")[:1] or " ") & 0xFF), "")
            elif local(b) == "buAutoNum":
                mark = next((k for k, v in LETTERS.items() if b.get("type", "").startswith(v)), "")
    base = {"size": round(1800 * 127 * ctx["scale"], 1), "colour": "#" + ctx["scheme"].get("tx1", "000000").lower()}
    for c in reversed(chain):
        base.update(_look(c.find("a:defRPr", NS), ctx))
    shrink = (ctx.get("fitted") or (1.0, 0.0))[0]
    # (shrunk to fit: every run's size its own, at the scale PowerPoint drew it, so that it stays when the theme's differs)
    sized = lambda said: {"size": round((said.get("size") or base["size"]) * shrink, 1)} if shrink != 1 else {}  # noqa: E731
    runs = []
    for r in p:
        if local(r) == "br":
            runs.append(model.Run("\n"))
        elif local(r) == "r":
            rpr = r.find("a:rPr", NS)
            said = _look(rpr, ctx)
            look = {k: v for k, v in said.items() if v and v != base.get(k, False) and k != "caps"}
            if said.get("caps", base.get("caps")):  # (capitals: the run's own, else what it inherits, carried as the run's)
                look["caps"] = said.get("caps", base.get("caps"))
            if "header_bold" in ctx:  # (a header cell's words: bold as its table style draws them, unless the run says)
                look["bold"] = said.get("bold", ctx["header_bold"])
            link = rpr.find("a:hlinkClick", NS) if rpr is not None else None
            if link is not None and link.get(q("r:id")) in ctx["rels"]:
                target, what = ctx["rels"][link.get(q("r:id"))]
                look = {k: v for k, v in look.items() if k not in ("colour", "underline")}  # (a link has a colour and a line of its own)
                look["link"] = (f"#slide-{ctx['numbers'][target]}" if target in ctx["numbers"] else "") if what == "slide" else target
                if what == "slide" and link.get("tooltip") in CROSSREF_TIPS and look["link"]:  # (a cross reference)
                    look["show"] = CROSSREF_TIPS[link.get("tooltip")]
            runs.append(model.Run(r.findtext("a:t", "", NS), **{**({"size": base["size"]} if ctx.get("sized") else {}), **look, **sized(said)}))
        elif r.tag == q("a14:m") and len(r):  # (PowerPoint's own equation: its TeX, a line of its own as \[ \])
            display, rpr = local(r[0]) == "oMathPara", r.find(".//a:rPr", NS)  # (its size and colour: its first run's)
            look = {k: v for k, v in _look(rpr, ctx).items() if k in ("size", "colour") and v != base.get(k)}
            look = {**({"size": base["size"]} if ctx.get("sized") else {}), **look, **sized(_look(rpr, ctx))}
            try:
                runs.append(model.Run(("\\[ {} \\]" if display else "\\( {} \\)").format(omml.to_tex(r[0])), **look))
            except omml.Unknown:
                runs.append(model.Run("".join(t.text or "" for t in r.iter(q("m:t"))), **look))
                ctx.get("said", lambda sentence: None)("An equation the converter cannot read as TeX is its plain text.")
    own = ppr.get("algn") if ppr is not None else None
    inherited = next((c.get("algn") for c in chain if c is not ppr and c.get("algn")), "l")
    made = model.Paragraph(runs, level + 1 if kind else 0, kind, start, ALIGN.get(own, "left") if own and own != inherited else "")
    _spacing(made, ppr, chain, base["size"] * shrink, ctx)
    made.mark = mark
    if kind:  # (its mark's colour: its own (buClr, the nearest along the chain; buClrTx: its words'), else its words', as PowerPoint draws it)
        told = next((b for c in chain for b in c if local(b) in ("buClr", "buClrTx")), None)
        given = _colour(told, ctx["scheme"]) if told is not None and local(told) == "buClr" else ""
        inked = next((r.colour for r in runs if r.text.strip() and r.colour), "") or "text"  # (words of no colour of their own: the text's)
        made.mark_colour = (given or inked).lower()
    made._left = next((int(c.get("marL")) for c in chain if c.get("marL", "").lstrip("-").isdigit()), 0)  # (its left edge, EMU: _text)
    made._size = (_look(p.find("a:endParaRPr", NS), ctx).get("size") or base["size"]) * shrink  # (an empty one's size, its end's: _spaced)
    return made


def _spaced(every):
    """The paragraphs that hold words, each empty one before such a paragraph made space above it: PowerPoint draws an
    empty paragraph as a line of its size (its end's), which pushes the words after it down; trailing ones are left out."""
    out, gap = [], 0.0
    for p in every:
        if any(r.text.strip() for r in p.runs):
            if gap:
                p.before = round((p.before or 0) + gap, 2)
            out.append(p)
            gap = 0.0
        else:
            gap += (p.before or 0) + getattr(p, "_size", 0) * (p.line or 1.2) + (p.after or 0)
    return out


def _symbol(ppr):
    """The picture font a paragraph's own bullet is in (Wingdings, Wingdings 2, Symbol, Webdings …), its name in small
    letters ("" none): its character is not the mark drawn, so the theme's is kept, but for Wingdings' usual marks (WINGDINGS)."""
    font = ppr.find("a:buFont", NS)
    face = font.get("typeface", "").strip() if font is not None else ""
    return face.lower() if re.match(r"(?i)wingdings|symbol|webdings", face) else ""


def _spacing(made, ppr, chain, size, ctx):
    """A paragraph's spacing, its own or the nearest it inherits along `chain` (its a:pPr, then its level's in the shape's
    lstStyle, the layout's and the master's placeholder and the master's text styles: _paragraph's chain): line spacing
    as a multiple of its size (100 % is 1.2), space before and after in px (spcPts, or spcPct of its size); and, its
    a:pPr's alone, outside a list its indents (marL, indent). Outside a placeholder (ctx["sized"]), where nothing along
    the chain says, PowerPoint's own: 100 % and no space before or after (a text box's chain, the presentation's default,
    seldom says), not the theme's; in a placeholder the theme's then. Text shrunk to fit (ctx["fitted"]): `size` the
    shrunk one, and a line in per cent less by lnSpcReduction (90 % less 10 % is 80 %), PowerPoint's own 100 % too."""
    less = (ctx.get("fitted") or (1.0, 0.0))[1]

    def amount(tag, line=False):
        found = next((f for f in (c.find(f"a:{tag}", NS) for c in chain) if f is not None), None)
        pts, pct = (found.find("a:spcPts", NS), found.find("a:spcPct", NS)) if found is not None else (None, None)
        if pts is not None:
            return round(int(pts.get("val", "0")) * 127 * ctx["scale"] / (size if line else 1), 2)
        if pct is not None:
            return round((int(pct.get("val", "0")) / 100000 - (less if line else 0)) * (1.2 if line else size), 2)
        if line and less:
            return round((1 - less) * 1.2, 2)
        return (1.2 if line else 0.0) if ctx.get("sized") else None
    made.line = amount("lnSpc", True) or 0.0
    made.before, made.after = amount("spcBef"), amount("spcAft")
    if ppr is not None and not made.list:
        made.indent, made.first = (round(int(ppr.get(k, "0")) * ctx["scale"], 1) for k in ("marL", "indent"))


def _ph(el):
    ph = el.find("./*/p:nvPr/p:ph", NS)
    return None if ph is None else {"type": ph.get("type", "obj"), "idx": ph.get("idx", "")}


def _match(tree, ph, master=False):
    """The layout's placeholder (by index, else by type) or the master's (by type) that a slide's stands for."""
    if tree is None:
        return None
    on = lambda t: ("title" if t in ("title", "ctrTitle") else t if t in FOOTER else "body") if master else t  # noqa: E731
    found = [(s, _ph(s)) for s in tree.iter() if local(s) in ("sp", "pic") and _ph(s)]
    return (next((s for s, p in found if not master and ph["idx"] and p["idx"] == ph["idx"]), None)
            or next((s for s, p in found if on(p["type"]) == on(ph["type"])), None))


def _xfrm(el):
    """A shape's a:xfrm (a graphic frame's p:xfrm) as EMU (x, y, w, h), or None."""
    xfrm = next((x for x in (el.find(w, NS) for w in ("p:spPr/a:xfrm", "p:xfrm", "p:grpSpPr/a:xfrm")) if x is not None), None)
    off, ext = (xfrm.find("a:off", NS), xfrm.find("a:ext", NS)) if xfrm is not None else (None, None)
    return None if off is None or ext is None else tuple(int(v) for v in (off.get("x"), off.get("y"), ext.get("cx"), ext.get("cy")))


def _box(el, ctx):
    """(x, y, w, h) in slide units, through the groups it stands in, or None."""
    emu = _xfrm(el)
    return None if emu is None else tuple(round(v * ctx["scale"], 2) for v in ctx["group"](*emu))


def _area(layout, role, box, width):
    """The tool's area a placeholder stands in: title, image, or the body (left or right in two columns, by its middle)."""
    if role == "title" or role == "picture" and layout != "two-col":
        return "title" if role == "title" else ""
    return ("left" if not box or box[0] + box[2] / 2 < width / 2 else "right") if layout == "two-col" else "body"


def _placed(el, ctx):
    """A placeholder's box, through the layout and the master, and its chain of elements (the slide's first)."""
    ph = _ph(el)
    chain = [el] + ([s for s in (_match(ctx["layout"], ph), _match(ctx["master"], ph, master=True)) if s is not None] if ph else [])
    return next((b for b in (_box(s, ctx) for s in chain) if b), None), chain


def _paint(el, ctx, said):
    """A shape's fill, outline, its width and dash in the model's words: its own, else its style's (fillRef, lnRef)."""
    pr, style, out, scheme = el.find("p:spPr", NS), el.find("p:style", NS), {}, ctx["scheme"]
    ref = lambda name: next((r for r in ([style.find(f"a:{name}", NS)] if style is not None else []) if r is not None and r.get("idx", "0") != "0"), None)  # noqa: E731
    for key, where, refname in (("fill", pr, "fillRef"), ("outline", pr.find("a:ln", NS) if pr is not None else None, "lnRef")):
        paint = next((k for k in (where if where is not None else []) if local(k) in ("noFill", "solidFill", "gradFill", "blipFill", "pattFill")), None)
        if paint is None:
            out[key] = _colour(ref(refname), scheme) if ref(refname) is not None else "none"  # (neither its own nor its style's: PowerPoint draws none)
        elif local(paint) == "noFill":
            out[key] = "none"
        elif local(paint) == "gradFill":
            # A fill's gradient: its stops, straight at its angle (PowerPoint's ang is CSS's less 90°) or from the middle
            # out (a path's); its fill the first colour. An outline's is its first colour.
            stops = sorted((int(gs.get("pos", "0")) / 100000, _colour(gs, scheme)) for gs in paint.findall("a:gsLst/a:gs", NS))
            stops = [(round(pos, 4), c) for pos, c in stops if c]
            out[key] = stops[0][1] if stops else _colour(paint.find(".//a:gs", NS), scheme)
            way, path = paint.find("a:lin", NS), paint.find("a:path", NS)
            if key == "fill" and len(stops) > 1:
                out["gradient"], out["radial"] = tuple(stops), path is not None
                out["angle"] = round((int(way.get("ang", "0")) / 60000 + 90) % 360, 2) if way is not None else 180.0
                if path is not None and path.get("path") != "circle":
                    said("A gradient from a rectangle's or a shape's outline is drawn from the middle out.")
            else:
                said("A colour gradient is drawn in its first colour.")
        elif local(paint) == "blipFill" and key == "fill":
            # A picture filling the shape: its file (an SVG rather than its stand-in); its crop, tile and offsets are
            # looked at in _drawn, once the shape is known (_picture_fill). Its colour for a reader without picture
            # fills is the panel's.
            target = _blip_target(paint.find("a:blip", NS), ctx)
            if "pkg" in ctx and target in ctx["pkg"]["names"]:
                out["picture"], out["fill"] = model.Media(posixpath.basename(target), ctx["pkg"]["zip"].read(target), ctx["pkg"]["type"](target)), "panel"
            else:
                said("A picture filling a shape whose file is not in the presentation is left out.")
                out["fill"] = "panel"
        elif local(paint) != "solidFill":
            said("A picture or pattern filling a shape's outline is drawn in the theme's colour." if key == "outline" else "A pattern filling a shape is not carried.")
        else:
            out[key] = _colour(paint, scheme)
    ln = pr.find("a:ln", NS) if pr is not None else None
    dash = ln.find("a:prstDash", NS) if ln is not None else None
    out["outline_width"] = round(int(ln.get("w")) * ctx["scale"], 1) if ln is not None and ln.get("w") else 0.0
    out["dash"] = DASHES.get(dash.get("val"), "") if dash is not None else ""
    return {k: v for k, v in out.items() if v}


def _effect(el, ctx, said):
    """A shape's, text box's or picture's own effects (p:spPr/a:effectLst) in the model's words: its shadow (outerShdw:
    its offset by dist and dir, its blur, colour and alpha) and soft edges (softEdge); the rest said. Its style's
    effects (effectRef: the theme's) are not read."""
    lst, out = el.find("p:spPr/a:effectLst", NS), {}
    if lst is None:
        return out
    shadow = lst.find("a:outerShdw", NS)
    if shadow is not None and _colour(shadow, ctx["scheme"]):
        dist, turn = int(shadow.get("dist", "0")) * ctx["scale"], math.radians(int(shadow.get("dir", "0")) / 60000)
        alpha = next((int(a.get("val", "100000")) / 100000 for a in shadow[0] if local(a) == "alpha"), 1.0)
        out["shadow"] = (round(dist * math.cos(turn), 1), round(dist * math.sin(turn), 1), round(int(shadow.get("blurRad", "0")) * ctx["scale"], 1),
                         _colour(shadow, ctx["scheme"]), round(alpha, 2))
    soft = lst.find("a:softEdge", NS)
    if soft is not None and int(soft.get("rad", "0")):
        out["soft_edge"] = round(int(soft.get("rad")) * ctx["scale"], 1)
    for kind, what in (("innerShdw", "An inner shadow"), ("prstShdw", "A preset shadow"), ("glow", "A glow"), ("reflection", "A reflection"), ("blur", "A blur")):
        if lst.find(f"a:{kind}", NS) is not None:
            said(f"{what} is not carried.")
    return out


def _text(pkg, el, chain, ph, ctx):
    """A shape's paragraphs, every one in the file's order (the empty too: a build counts them), with what they inherit
    (its placeholder's on the layout and master, or the defaults); outside a placeholder each run with its size."""
    group = ("titleStyle" if ph["type"] in ("title", "ctrTitle") else "bodyStyle") if ph else None
    styles = [s.find("p:txBody/a:lstStyle", NS) for s in chain]
    styles.append(_xml(pkg, ctx["master_part"]).find(f"p:txStyles/p:{group}", NS) if group else pkg["defaults"])
    own = next((p for s in chain[1:] for p in s.iterfind("p:txBody/a:p", NS) if p.find("a:endParaRPr", NS) is not None), None)
    if group and styles[-1] is None and own is not None:  # (a master without text styles, as LibreOffice writes one: its placeholder's own look)
        ppr, rpr = own.find("a:pPr", NS), own.find("a:endParaRPr", NS)
        styles[-1] = ET.Element("lst")
        level = ET.SubElement(styles[-1], q("a:lvl1pPr"), {"algn": ppr.get("algn")} if ppr is not None and ppr.get("algn") else {})
        ET.SubElement(level, q("a:defRPr"), rpr.attrib).extend(list(rpr))
    body = el.find("p:txBody", NS)
    # Its text shrunk to fit as PowerPoint last laid it out (Shrink text on overflow: normAutofit's fontScale and
    # lnSpcReduction): drawn at those sizes and lines. Without a fontScale (never laid out) as the file's own sizes.
    shrunk = body.find("a:bodyPr/a:normAutofit", NS) if body is not None else None
    fitted = (int(shrunk.get("fontScale", "100000")) / 100000, int(shrunk.get("lnSpcReduction", "0")) / 100000) if shrunk is not None and shrunk.get("fontScale") else None
    made = [_paragraph(p, [s for s in styles if s is not None], {**ctx, "sized": not ph, "fitted": fitted}) for p in (body.findall("a:p", NS) if body is not None else [])]
    if made:  # (PowerPoint draws no space before a body's first paragraph)
        made[0].before = None
    for before, p in zip([None] + made, made):
        # A paragraph without a mark of its own right after a list item, its left edge the item's: an item of that list
        # without a mark (as PowerPoint's None on one point); else a paragraph.
        if p.mark == "none" and not p.list:
            if before is not None and before.list and before.level == 1 and p._left > 0 and abs(p._left - before._left) <= max(1, before._left // 100):
                p.list, p.level, p.indent, p.first = before.list, 1, 0.0, 0.0
            else:
                p.mark = ""
    return made


def _media(pkg, el, kind, nvpr, fields, ctx, said):
    """A video or a sound: its file (embedded: p14:media, else the link) carried, or a link to where it is."""
    embed = nvpr.find(".//p14:media", NS)
    rid = embed.get(q("r:embed")) if embed is not None else nvpr.find(f"a:{kind}File", NS).get(q("r:link"))
    target = ctx["rels"].get(rid, ("", ""))[0]
    if target in pkg["names"]:
        media = model.Media(posixpath.basename(target), pkg["zip"].read(target), pkg["type"](target))
    elif not target:
        said(f"A {'video' if kind == 'video' else 'sound'} whose file is not in the presentation is left out.")
        return None
    elif kind == "video" and common.youtube(target):  # (PowerPoint's online video: the watch page, from its start)
        media = model.Media("the video on YouTube", url=common.watch(*common.youtube(target)))
    else:
        said(f"A {'video' if kind == 'video' else 'sound'} kept outside the file is a link to it.")
        media = model.Media(posixpath.basename(target) or kind, url=target)
    blip = el.find("p:blipFill/a:blip", NS)
    still = ctx["rels"].get(blip.get(q("r:embed")) if blip is not None else None, ("", ""))[0]
    data = pkg["zip"].read(still) if kind == "video" and still in pkg["names"] else b""
    poster = model.Media(posixpath.basename(still), data, pkg["type"](still)) if data[12:24] not in (b"", b"IHDR" + bytes([0, 0, 0, 1, 0, 0, 0, 1])) else None  # (not a one-pixel stand-in)
    if blip is not None and kind == "audio":
        said("The sound's picture is not kept: the player stands in its place.")
    return model.Box("video" if kind == "video" else "audio", **fields, media=media, poster=poster)


def _line(el, box, fields, preset, paint, said):
    """A line or a connector, its ends from its box and its flips, its heads from the outline's ends."""
    x, y, w, h = box
    flip = fields["flip"]
    ln = el.find("p:spPr/a:ln", NS)
    head = lambda tag: ln is not None and ln.find(f"a:{tag}", NS) is not None and ln.find(f"a:{tag}", NS).get("type", "none") != "none"  # noqa: E731
    if preset.startswith("curved"):
        said("A curved connector is drawn straight.")
    if fields["rotation"]:
        said("A turned line is drawn unturned.")
    ends = (x + w if "h" in flip else x, y + h if "v" in flip else y, x if "h" in flip else x + w, y if "v" in flip else y + h)
    return model.Box("line", **{**fields, "flip": "", "rotation": 0.0}, ends=ends, heads={(True, True): "both", (True, False): "start", (False, True): "end"}.get(
        (head("headEnd"), head("tailEnd")), ""), elbow=preset.startswith("bent"), **paint)


def _table(el, fields, ctx, said):
    """A table's rows of cells, merges, header row, fills and alignment."""
    tbl = el.find(".//a:tbl", NS)
    pr, rows = tbl.find("a:tblPr", NS), []
    # Its look: a style (the theme's table look, banded or not) or none (plain); a style's own colours are the theme's.
    # (This tool's own export names a style made from the look as drawn: DRAWN_STYLES, the look it was.)
    style = (pr.findtext("a:tableStyleId", "", NS) if pr is not None else "").strip().upper()
    own = DRAWN_STYLES.get(ctx.get("table_styles", {}).get(style, ""))
    fields = {**fields, "plain": own == "plain" if own else not style or style in PLAIN_TABLES, "bands": pr is not None and pr.get("bandRow") in ("1", "true")}
    if style and style not in PLAIN_TABLES and style != THEME_TABLE and not own:
        said("A table's own style is drawn in the theme's table look (its header row filled, banded rows); its cells' own fills are kept.")
    # Its first row a header row where firstRow says so and its style draws one: a style of the file's own with a firstRow
    # part, any built-in one but the two without a look (PowerPoint draws their first row as the others); none without
    # a style. Its words bold where that style draws them so (a built-in one does), each run's own b over it.
    headed = bool(style) and pr is not None and pr.get("firstRow") in ("1", "true") and (
        style in ctx.get("headed_styles", ()) if style in ctx.get("table_styles", {}) else style not in PLAIN_TABLES)
    heavy = style in ctx.get("bold_headers", ()) if style in ctx.get("table_styles", {}) else True
    widths = [int(c.get("w", "0")) for c in tbl.findall("a:tblGrid/a:gridCol", NS)]
    shares = [w / sum(widths) for w in widths] if widths and sum(widths) and max(widths) - min(widths) > 0.01 * max(widths) else None
    heights = [int(tr.get("h", "0")) * ctx["scale"] for tr in tbl.findall("a:tr", NS)]
    if sum(heights) > fields["h"]:  # (its rows' heights, where they say more than its frame: the least it is drawn)
        fields["h"] = round(sum(heights), 2)
    for r, tr in enumerate(tbl.findall("a:tr", NS)):
        row = []
        for tc in tr.findall("a:tc", NS):
            tcpr = tc.find("a:tcPr", NS)
            body = tc.find("a:txBody", NS)
            # (each run with its size, PowerPoint's 18 pt where the file gives none: the table's own size below)
            cell_ctx = {**ctx, "sized": True, **({"header_bold": heavy} if r == 0 and headed else {})}
            paragraphs = [p for p in (_paragraph(p, [], cell_ctx) for p in (body.findall("a:p", NS) if body is not None else [])) if any(x.text.strip() for x in p.runs)]
            row.append(model.Cell(paragraphs, int(tc.get("rowSpan", "1")), int(tc.get("gridSpan", "1")), tc.get("hMerge") == "1" or tc.get("vMerge") == "1",
                                  r == 0 and headed, _colour(tcpr.find("a:solidFill", NS), ctx["scheme"]) if tcpr is not None else "",
                                  {"ctr": "middle", "b": "bottom"}.get(tcpr.get("anchor", "") if tcpr is not None else "", ""), **_border(tcpr, ctx, said),
                                  pad=_margins(tcpr, ctx)))
        rows.append(row)
    runs = [x for row in rows for c in row for p in c.paragraphs for x in p.runs]
    weights = {}
    for x in (x for x in runs if x.text.strip()):  # (the table's text size: most of its words', by their letters; a run of another keeps its own)
        weights[x.size] = weights.get(x.size, 0) + len(x.text.strip())
    size = max(weights, key=weights.get) if weights else None
    for x in runs:
        x.size = None if x.size == size else x.size
    return model.Box("table", **fields, rows=rows, columns=shares, size=size, heights=[h / sum(heights) for h in heights] if all(heights) else None)


CELL_MARGINS = (("marT", 45720), ("marR", 91440), ("marB", 45720), ("marL", 91440))  # (PowerPoint's own: 0.05 inch, 0.1 inch)


def _margins(tcpr, ctx):
    """A cell's margins as Cell.pad (top, right, bottom, left) in px: its own, else PowerPoint's."""
    return tuple(round(int((tcpr.get(k) if tcpr is not None else None) or d) * ctx["scale"], 2) for k, d in CELL_MARGINS)


def _border(tcpr, ctx, said):
    """A cell's own lines as Cell's border fields: all round where its four sides agree, else per side (model.cell_border)."""
    look = lambda ln: (("none", 0.0, "") if ln.find("a:noFill", NS) is not None else  # noqa: E731
                       (_colour(ln.find("a:solidFill", NS), ctx["scheme"]), round(int(ln.get("w", "12700")) * ctx["scale"], 1),
                        "double" if ln.get("cmpd") == "dbl" else DASHES.get((ln.find("a:prstDash", NS).get("val") if ln.find("a:prstDash", NS) is not None else ""), "")))
    sides = {side: tcpr.find(f"a:{tag}", NS) if tcpr is not None else None for tag, side in (("lnL", "left"), ("lnR", "right"), ("lnT", "top"), ("lnB", "bottom"))}
    return model.cell_border({side: look(ln) for side, ln in sides.items() if ln is not None})


def _diagram(pkg, el, fields, ctx, said):
    """SmartArt as its words, a list in a text box at its place."""
    found = el.find(".//dgm:relIds", NS)
    data = _xml(pkg, ctx["rels"].get(found.get(q("r:dm")) if found is not None else None, ("", ""))[0])
    words = [w for w in ("".join(t.text or "" for t in pt.iter(q("a:t"))) for pt in (data.iter(q("dgm:pt")) if data is not None else [])
                         if pt.get("type", "node") == "node") if w.strip()]
    said("A SmartArt diagram is carried as its words, in a list." if words else "A SmartArt diagram without words is left out.")
    return model.Box("text", **fields, paragraphs=[model.Paragraph([model.Run(w.strip())], 1, "bullet") for w in words]) if words else None


def _chart(pkg, el, fields, ctx, said):
    """A chart's part read for its data (the values the file keeps with it, c:strCache and c:numCache): bars side by side
    or stacked, lines and a pie as a model.Box of kind chart; None for another kind or a chart without its part (the
    caller then takes the picture the file keeps, if any)."""
    found = el.find(".//c:chart", NS)
    part = ctx["rels"].get(found.get(q("r:id")) if found is not None else None, ("", ""))[0]
    root = _xml(pkg, part) if part else None
    plot = root.find("c:chart/c:plotArea", NS) if root is not None else None
    kinds = [k for k in (plot if plot is not None else []) if local(k).endswith("Chart")]
    if not kinds or local(kinds[0]) not in CHART_KINDS:
        return None
    first = kinds[0]
    kind = CHART_KINDS[local(first)]
    grouping = (first.find("c:grouping", NS).get("val", "") if first.find("c:grouping", NS) is not None else "")
    if kind == "bar" and grouping in ("stacked", "percentStacked"):
        kind = "stacked"
        if grouping == "percentStacked":
            said("A chart of bars stacked to 100 % is stacked bars of its numbers.")
    if local(first) in ("bar3DChart", "line3DChart", "pie3DChart"):
        said("A 3-D chart is drawn flat.")
    if local(first) == "doughnutChart":
        said("A doughnut chart is a pie.")
    if first.find("c:barDir", NS) is not None and first.find("c:barDir", NS).get("val") == "bar":
        said("A chart of bars across is drawn with its bars upright.")
    if len(kinds) > 1:
        said("A chart of two kinds at once keeps its first kind, with that kind's series.")

    def cache(ref):  # (a series' name, categories or values: {index: text} from the cache kept with them)
        pts = (ref.findall(".//c:pt", NS) if ref is not None else [])
        return {int(pt.get("idx", 0)): (pt.findtext("c:v", "", NS) or "") for pt in pts}
    categories, series = {}, []
    for ser in first.findall("c:ser", NS):
        name = " ".join(cache(ser.find("c:tx", NS)).values()) or (ser.findtext("c:tx/c:v", "", NS) or "")
        cats = cache(ser.find("c:cat", NS))
        categories.update({i: v for i, v in cats.items() if i not in categories})
        values = {i: _number(v) for i, v in cache(ser.find("c:val", NS)).items()}
        series.append((name or f"Series {len(series) + 1}", values))
    count = max([len(categories)] + [max(v, default=-1) + 1 for _, v in series])
    titled = root.find("c:chart/c:title", NS)
    title = "".join(t.text or "" for t in titled.iter(q("a:t"))) if titled is not None else ""
    axis = lambda tag: "".join(t.text or "" for t in (plot.find(f"c:{tag}/c:title", NS).iter(q("a:t")) if plot.find(f"c:{tag}/c:title", NS) is not None else []))  # noqa: E731
    chart = model.Chart(kind, title, axis("catAx"), axis("valAx"), [categories.get(i, "") for i in range(count)],
                        [(name, [values.get(i) for i in range(count)]) for name, values in series])
    if kind == "pie" and len(series) > 1:
        said("A pie chart shows its first series.")
    if any(first.find(f".//c:{t}", NS) is not None for t in ("trendline", "errBars")) or plot.find("c:dTable", NS) is not None:
        said("A chart's trend lines, error bars and data table are left out.")
    return model.Box("chart", **fields, chart=chart)


def _number(text):
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


DSP ="http://schemas.microsoft.com/office/drawing/2008/diagram"


def _drawing(pkg, el, ctx):
    """The shapes PowerPoint drew of a SmartArt diagram (its drawing part, named by the data's dataModelExt through the
    slide's relationships) as the elements of a slide's shape tree, its dsp: names made p: ones; None without one."""
    found = el.find(".//dgm:relIds", NS)
    data = _xml(pkg, ctx["rels"].get(found.get(q("r:dm")), ("", ""))[0]) if found is not None and _xfrm(el) else None
    ext = next((e for e in data.iter(f"{{{DSP}}}dataModelExt")), None) if data is not None else None
    part = ctx["rels"].get(ext.get("relId"), ("", ""))[0] if ext is not None else ""
    tree = _xml(pkg, part) if part else None
    held = tree.find(f"{{{DSP}}}spTree") if tree is not None else None
    if held is None or not any(local(k) in ("sp", "grpSp") for k in held):
        return None

    def slide_names(node):
        made = ET.Element(node.tag.replace(f"{{{DSP}}}", f"{{{NS['p']}}}"), node.attrib)
        made.text = node.text
        made.extend(slide_names(k) for k in node)
        return made
    return slide_names(held)


def _title_look(ctx):
    """The master's title as it draws a title's words (titleStyle's first level): {size, colour, bold, font …}."""
    el = ctx["master"].find("p:txStyles/p:titleStyle/a:lvl1pPr/a:defRPr", NS)
    return _look(el, ctx) if el is not None else {}


def _styled(made, ph, ctx, said):
    """Text styles from the file (Benjamin, 2026-12-09; format SPEC 5): a subtitle placeholder's paragraphs a Subtitle;
    a text box of the slide's own whose every word looks exactly like the master's title (its size, font, colour and
    weight) a Heading, its words then the theme's (the theme's Heading is the master's title)."""
    if made is None or made.kind not in ("text", "body") or not made.paragraphs:
        return
    if ph and ph["type"] == "subTitle":
        for p in made.paragraphs:
            p.style = p.style or ("" if p.list else "subtitle")
        return
    if ph:
        return
    look = _title_look(ctx)
    runs = [r for p in made.paragraphs for r in p.runs if r.text.strip()]
    if not look.get("size") or not runs or any(p.list for p in made.paragraphs if p.runs):
        return
    for r in runs:
        if abs((r.size or made.size or 0) - look["size"]) > 0.6 or bool(r.bold) != bool(look.get("bold")) or (r.font or "") != (look.get("font") or r.font or "") \
                or (look.get("colour") and (r.colour or "").lower() != str(look["colour"]).lower()) or r.italic or r.underline or r.link:
            return
    if made.size and abs(made.size - look["size"]) <= 0.6:
        made.size = None
    for p in made.paragraphs:
        p.style = "heading"
        p.runs = [replace(r, size=None, colour="", bold=False, font="") for r in p.runs]
    said("A text box drawn exactly as the master's title is a Heading (the theme's text style).")


def _autofit(chain):
    """A shape's Autofit as PowerPoint reads it: its own bodyPr's, else its placeholder's on the layout, else the
    master's: "normAutofit" (Shrink text on overflow), "spAutoFit" (Resize shape to fit text), "noAutofit" or ""."""
    for s in chain:
        said = next((local(c) for c in (s.find("p:txBody/a:bodyPr", NS) if s is not None and s.find("p:txBody/a:bodyPr", NS) is not None else [])
                     if local(c) in ("normAutofit", "spAutoFit", "noAutofit")), "")
        if said:
            return said
    return ""


def _shape(pkg, el, ctx, said):
    """A p:sp, p:cxnSp, p:pic or p:graphicFrame as a model.Box, or None for what is left out."""
    ph = _ph(el)
    if ph and ph["type"] in FOOTER:
        return None
    box, chain = _placed(el, ctx)
    role = ROLES.get(ph["type"], "body") if ph else ""
    nv, xfrm = el.find("./*/p:cNvPr", NS), el.find("p:spPr/a:xfrm", NS)
    fields = dict(zip("xywh", box or (0, 0, 0, 0)), role=role, area=_area(ctx["kind"], role, box, ctx["width"]) if ph else "", name=nv.get("name", "") if nv is not None else "",
                  alt=nv.get("descr", "") if nv is not None else "", rotation=int(xfrm.get("rot", 0)) / 60000 if xfrm is not None else 0.0,
                  flip=("h" if xfrm is not None and xfrm.get("flipH") == "1" else "") + ("v" if xfrm is not None and xfrm.get("flipV") == "1" else ""))
    made, kind, every = None, local(el), []
    if kind == "graphicFrame":
        what = (el.find(".//a:graphicData", NS).get("uri", "") if el.find(".//a:graphicData", NS) is not None else "").rpartition("/")[2]
        stored = el.find(".//p:pic", NS)  # (an embedded object keeps a picture of itself)
        made = _chart(pkg, el, fields, ctx, said) if what == "chart" else None  # (bars, lines and pies: their data)
        made = made or (_table(el, fields, ctx, said) if what == "table" else _diagram(pkg, el, fields, ctx, said) if what == "diagram"
                        else _shape(pkg, stored, {**ctx, "frame": box}, said) if stored is not None else None)
        if what not in ("table", "diagram") and not (made is not None and made.kind == "chart"):
            said(f"{FRAMES.get(what, 'An embedded object')} is " + ("carried as the picture PowerPoint keeps of it." if made else "not carried: the file keeps no picture of it."))
    elif kind == "pic":
        made = _picture(pkg, el, box, fields, ctx, said)
    else:
        every = _text(pkg, el, chain, ph, ctx)
        made = _drawn(pkg, el, kind, ph, box, fields, every, ctx, said)
        _styled(made, ph, ctx, said)
        if made is not None and ph and made.kind in ("title", "body") and _autofit(chain) == "normAutofit":  # (Shrink text on overflow: the tool's own shrink to fit)
            made.fit = "shrink"
    if made is not None and kind in ("sp", "pic") and made.kind in ("shape", "picture", "text"):  # (a shadow, soft edges)
        for k, v in _effect(el, ctx, said).items():
            setattr(made, k, v)
    if made is not None and nv is not None:
        ctx["byid"][nv.get("id")] = made
        ctx["paras"][nv.get("id")] = every if kind in ("sp", "cxnSp") else []
    return made


def _blip_target(blip, ctx):
    """The part an a:blip shows (an SVG beside its stand-in picture: the SVG), "" for none."""
    svg = blip.find(".//asvg:svgBlip", NS) if blip is not None else None
    return ctx["rels"].get((svg if svg is not None else blip).get(q("r:embed")) if blip is not None else None, ("", ""))[0]


def _picture_fill(el, picture, box, said):
    """A shape's picture fill (its a:blipFill) as the model draws it, covering the shape's box (x, y, w, h) with its
    middle: a tile, a picture placed off the box (fillRect's offsets) or cut otherwise than to the box's proportions is
    drawn so, and said."""
    paint = el.find("p:spPr/a:blipFill", NS)
    if paint is None:
        return
    if paint.find("a:tile", NS) is not None:
        said("A picture tiled in a shape is drawn once, covering the shape.")
        return
    rect = paint.find("a:stretch/a:fillRect", NS)
    if rect is not None and any(int(rect.get(k, "0") or 0) for k in "ltrb"):
        said("A picture placed off a shape's edges is drawn covering the shape.")
        return
    crop = paint.find("a:srcRect", NS)
    cut = tuple(int(crop.get(k, "0") or 0) / 100000 for k in "trbl") if crop is not None else (0.0, 0.0, 0.0, 0.0)
    cover = model.cover_crop(common.picture_size(picture.data, picture.content_type), box[2], box[3])
    if any(abs(u - v) > 0.01 for u, v in zip(cut, cover)):
        said("A picture stretched or cut to fill a shape is drawn at its own proportions, covering the shape with its middle.")


def _picture(pkg, el, box, fields, ctx, said):
    """A p:pic: a picture (an SVG rather than its stand-in), cropped as the file says, or a video or a sound."""
    nvpr = el.find("p:nvPicPr/p:nvPr", NS)
    media = next((k for k in ("video", "audio") if nvpr is not None and nvpr.find(f"a:{k}File", NS) is not None), None)
    blip = el.find("p:blipFill/a:blip", NS)
    target = _blip_target(blip, ctx)
    place = box or ctx.get("frame") or (0, 0, 0, 0)
    fields.update(zip("xywh", place))
    crop = el.find("p:blipFill/a:srcRect", NS)
    cut = tuple(int(crop.get(k, "0")) / 100000 for k in "trbl") if crop is not None else ()
    if media:
        return _media(pkg, el, media, nvpr, fields, ctx, said)
    if target not in pkg["names"]:
        said("A picture whose file is not in the presentation is left out.")
    elif not any(place) and not fields["area"]:
        said("A picture without a place of its own is left out.")
    else:
        geom = el.find("p:spPr/a:prstGeom", NS)  # (its corners: a rounded rectangle's, else square)
        adjust = {g.get("name"): int(re.sub(r"\D", "", g.get("fmla", "")) or 0) for g in (geom.iter(q("a:gd")) if geom is not None else [])}
        radius = adjust.get("adj", 16667) / 100000 * min(place[2], place[3]) if geom is not None and geom.get("prst") == "roundRect" else 0.0
        if geom is not None and geom.get("prst") not in ("rect", "roundRect"):
            said("A picture cut to a shape is drawn as a rectangle.")
        return model.Box("picture", **fields, media=model.Media(posixpath.basename(target), pkg["zip"].read(target), pkg["type"](target)), crop=cut if any(cut) else None,
                         radius=round(radius, 2))
    return None


def _drawn(pkg, el, kind, ph, box, fields, every, ctx, said):
    """A p:sp or p:cxnSp with its paragraphs `every`: a placeholder's text, a line, code, a text box, or a shape;
    words that are TeX the equation they are."""
    role = fields["role"]
    paragraphs = _spaced(every)
    tone = _colour(el.find("p:style/a:fontRef", NS), ctx["scheme"]) if not ph else ""  # (a shape's words in its style's colour, white on an accent often)
    for r in (r for p in paragraphs for r in p.runs if tone and not r.colour and not r.link):
        r.colour = tone
    geom = el.find("p:spPr/a:prstGeom", NS)
    preset = geom.get("prst", "rect") if geom is not None else "custom" if el.find("p:spPr/a:custGeom", NS) is not None else "rect"
    anchor = el.find("p:txBody/a:bodyPr", NS)
    valign = {"ctr": "middle", "b": "bottom"}.get(anchor.get("anchor", "t") if anchor is not None else "t", "top")
    adjust = {g.get("name"): int(re.sub(r"\D", "", g.get("fmla", "")) or 0) for g in (geom.iter(q("a:gd")) if geom is not None else [])}
    look = _paint(el, ctx, said) if not ph and kind != "cxnSp" and preset not in LINES else {}
    if preset == "roundRect" and box:
        look["radius"] = adjust.get("adj", 16667) / 100000 * min(box[2], box[3])
    boxed = look.get("fill", "none") != "none" or look.get("outline", "none") != "none"
    texted = el.find("p:nvSpPr/p:cNvSpPr", NS) is not None and el.find("p:nvSpPr/p:cNvSpPr", NS).get("txBox") == "1"
    words = "\n".join("".join(r.text for r in p.runs) for p in paragraphs)
    if ph:
        made = model.Box("title" if role == "title" else "body", **fields, paragraphs=paragraphs) if paragraphs else None
    elif not box:
        made = None
    elif kind == "cxnSp" or preset in LINES:
        paint = _paint(el, ctx, said)
        if paint.pop("picture", None):
            said("A picture filling a line is not carried.")
        made = _line(el, box, fields, preset, paint, said)
        joins = [(end, el.find(f".//a:{tag}", NS)) for end, tag in ((0, "stCxn"), (1, "endCxn"))]
        ctx["joins"] += [(made, end, c.get("id")) for end, c in joins if c is not None]
    elif paragraphs and boxed and all(r.code or not r.text.strip() for p in paragraphs for r in p.runs):  # (a filled box all in a monospace font: code, as the tool's export writes it)
        lines = ["".join(t.text or "" for t in p.iter(q("a:t"))) for p in el.findall("p:txBody/a:p", NS)]  # (its empty lines too)
        made = model.Box("code", **fields, code="\n".join(line if line.strip() else "" for line in lines).strip("\n"), fill=look.get("fill", ""))
    elif paragraphs and preset in ("rect", "roundRect") and (texted or not boxed and (not pkg["marked"] or (anchor.get("wrap") if anchor is not None else "") != "none")):
        # (a text box: PowerPoint's flag; else a rectangle with words and nothing drawn: in a file that never sets the flag,
        # as LibreOffice writes them, any; in one that does, one whose words wrap, as slide generators write them (a
        # shape's words that do not wrap, as pptx_out writes the tool's shapes, stay a shape's))
        sizes = [r.size for p in paragraphs for r in p.runs if r.text.strip()]
        size = max(sizes, key=sizes.count) if sizes else None  # (the box's text size, said where the file gives none: 18 pt, not the theme's)
        for r in (r for p in paragraphs for r in p.runs if r.size == size):
            r.size = None
        ins = {k: int(anchor.get(k, d)) * ctx["scale"] for k, d in (("lIns", 91440), ("rIns", 91440), ("tIns", 45720), ("bIns", 45720))} if anchor is not None else {}
        pad = ((ins["tIns"] + ins["bIns"]) / 2 + (ins["lIns"] + ins["rIns"]) / 3.5) / 2 if ins else 0.0  # (the tool's padding is 1.75 times wider at the sides)
        if [look.pop(k, None) for k in ("gradient", "angle", "radial")][0]:  # (a text box's fill is one colour: the gradient's first)
            said("A colour gradient is drawn in its first colour.")
        if look.pop("picture", None):  # (a text box's fill is a colour: a shape's may be a picture)
            said("A picture filling a text box is not carried: the box has the panel colour.")
        made = model.Box("text", **fields, paragraphs=paragraphs, valign=valign, size=size, pad=round(pad, 2), **look)
        if anchor is not None and anchor.find("a:normAutofit", NS) is not None:  # (PowerPoint's Shrink text on overflow)
            made.fit = "shrink"
        if made.name in CONTENTS_NAMES:  # (a contents list as pptx_out writes it: made again from the sections by a reader that can)
            made.contents, made.name = CONTENTS_NAMES[made.name], ""
        named = BLOCK_NAMES.fullmatch(made.name)
        if named and len(paragraphs) > 0:  # (a titled block: its title's bold and the block's colour are the block's own look)
            made.block, made.name = BLOCK_KINDS[named[1]], named[2] or ""
            theme = lambda name: "#" + ctx["scheme"].get(name, "").lower()  # noqa: E731
            made.fill = "" if made.fill.lower() == theme("bg2") else made.fill
            for r in paragraphs[0].runs:
                r.bold, r.colour = False, "" if r.colour.lower() == theme(BLOCK_TONES[made.block]) else r.colour
    elif preset == "custom" and el.find("p:spPr/a:custGeom/a:pathLst/a:path", NS) is None:  # (no outline to draw: PowerPoint shows nothing there)
        said("A freeform shape without a path, which draws nothing, is left out.")
        made = None
    else:
        drawn, lost = _freeform(el) if preset == "custom" else ((), False)
        if lost:
            said("A freeform shape's point worked out by a formula is left out.")
        if preset not in PRESETS and not drawn:
            said("A freeform shape is drawn as a rectangle." if preset == "custom" else f"A shape PowerPoint calls {preset} is drawn as "
                 + ("an ellipse." if preset in ROUND else "a rectangle."))
        if len({r.size for p in paragraphs for r in p.runs if r.text.strip()}) > 1 or any(r.highlight or r.baseline for p in paragraphs for r in p.runs):
            said("A shape's words are one size, without highlights, raised or lowered letters.")  # (bold, italic, colours and links are kept)
        for p in paragraphs:  # (a shape's words are lines, data-text: no spacing of their own)
            p.line, p.before, p.after, p.indent, p.first = 0.0, None, None, 0.0, 0.0
        if preset in ("wedgeRectCallout", "wedgeRoundRectCallout") and box:  # (the tool's callout holds its tail inside its box)
            fields["h"] = box[3] * max(1.0, 0.5 + adjust.get("adj2", 62500) / 100000)
        made = model.Box("shape", **fields, shape="path" if drawn else PRESETS.get(preset) or ("ellipse" if preset in ROUND else "rect"), path=drawn,
                         paragraphs=paragraphs, valign=valign, **look) if paragraphs or boxed else None
        if made is not None and made.picture:  # (a picture filling it: drawn covering its box)
            _picture_fill(el, made.picture, box, said)
        # (each run has its size: PowerPoint's own when the file gives none, 18 pt, not the tool's 28 px)
    if made is not None and made.kind in ("text", "body") and model.TEX.search(words):  # (TeX written as text: the equation it is)
        made.maths, made.display = words.strip(), bool(model.DISPLAY.fullmatch(words))
        made.kind = "maths" if made.display and not ph else made.kind
    if made is not None and made.kind in ("text", "body", "title") and anchor is not None:  # (the way its lines run, its columns)
        vert, cols = anchor.get("vert", "horz"), int(anchor.get("numCol", "1") or 1)
        made.direction = VERTS.get(vert, "")
        if vert in ("mongolianVert", "wordArtVertRtl"):
            said("Mongolian vertical text is written from right to left, as Chinese and Japanese; stacked letters whose lines run from right to left run from left to right.")
        made.text_columns = min(cols, 3) if cols > 1 else 1
        if cols > 3:
            said(f"A text box in {cols} columns is in three: the format has three at most.")
        if cols > 1 and anchor.get("spcCol") and abs(int(anchor.get("spcCol")) * ctx["scale"] - (made.size or 32)) > 0.5 * (made.size or 32):
            said("A text box's own gap between its columns is the usual gap, as wide as a letter.")
    return made


def _number(value):
    """A coordinate of a freeform's path: a number, None for a guide's name (its formula is not worked out)."""
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _freeform(el):
    """A freeform shape's outline (a:custGeom's paths) as model.path_of's commands, its points fractions of the shape's
    box, an arc as curves: (outline, whether a point named by a guide's formula was left out)."""
    out, lost = [], False
    for path in el.findall("p:spPr/a:custGeom/a:pathLst/a:path", NS):
        w, h = _number(path.get("w")) or 0.0, _number(path.get("h")) or 0.0
        if not w or not h:  # (a path in the shape's own units: its box's)
            ext = el.find("p:spPr/a:xfrm/a:ext", NS)
            w, h = (float(ext.get("cx") or 1) or 1.0, float(ext.get("cy") or 1) or 1.0) if ext is not None else (1.0, 1.0)
        here = start = (0.0, 0.0)
        for step in path:
            kind, pts = local(step), [(_number(p.get("x")), _number(p.get("y"))) for p in step.findall("a:pt", NS)]
            if any(v is None for p in pts for v in p):
                lost = True
                continue
            pts = [(x / w, y / h) for x, y in pts]
            if kind == "moveTo" and pts:
                here = start = pts[0]
                out.append(("M", pts[0]))
            elif kind == "lnTo" and pts:
                here = pts[0]
                out.append(("L", pts[0]))
            elif kind == "cubicBezTo" and len(pts) == 3:
                here = pts[2]
                out.append(("C", pts[0] + pts[1] + pts[2]))
            elif kind == "quadBezTo" and len(pts) == 2:
                here = pts[1]
                out.append(("Q", pts[0] + pts[1]))
            elif kind == "arcTo":  # (an ellipse's arc from here, wR × hR, from stAng turning swAng, 60000ths of a degree)
                rx, ry, a0, turn = (_number(step.get(k)) for k in ("wR", "hR", "stAng", "swAng"))
                if None in (rx, ry, a0, turn):
                    lost = True
                    continue
                rx, ry, a0, turn = rx / w, ry / h, math.radians(a0 / 60000), math.radians(turn / 60000)
                cx, cy = here[0] - rx * math.cos(a0), here[1] - ry * math.sin(a0)
                parts = max(1, math.ceil(abs(turn) / (math.pi / 2) - 1e-9))
                for k in range(parts):  # (each a quarter turn at most, as a cubic curve)
                    t0, t1 = a0 + turn * k / parts, a0 + turn * (k + 1) / parts
                    f = 4 / 3 * math.tan((t1 - t0) / 4)
                    p0, p3 = (cx + rx * math.cos(t0), cy + ry * math.sin(t0)), (cx + rx * math.cos(t1), cy + ry * math.sin(t1))
                    out.append(("C", (p0[0] - f * rx * math.sin(t0), p0[1] + f * ry * math.cos(t0), p3[0] + f * rx * math.sin(t1), p3[1] - f * ry * math.cos(t1)) + p3))
                    here = p3
            elif kind == "close":
                here = start
                out.append(("Z", ()))
    return (tuple(out) if len(out) > 1 and out[0][0] == "M" else ()), lost


def _shapes(pkg, tree, ctx, out, said):
    for el in tree:
        kind = local(el)
        if kind == "AlternateContent":  # (what newer PowerPoint wrote with a plainer form beside it, a chart's picture among them: the plainer one;
            # a text with PowerPoint's own equations (a14:m) the richer one, its equations read as TeX)
            what = {g.get("uri", "").rpartition("/")[2] for g in el.iter(q("a:graphicData"))} & set(FRAMES)
            had, choice = len(out), el.find("mc:Choice", NS)
            maths = choice is not None and "a14" in choice.get("Requires", "").split() and choice.find(".//a14:m", NS) is not None
            _shapes(pkg, choice if maths else el.find("mc:Fallback", NS) if el.find("mc:Fallback", NS) is not None else [], ctx, out, said)
            for w in what:
                said(f"{FRAMES[w]} is " + ("carried as the picture PowerPoint keeps of it." if len(out) > had else "not carried: the file keeps no picture of it."))
        elif kind == "graphicFrame" and (drawn := _drawing(pkg, el, ctx)) is not None:
            # SmartArt with the drawing PowerPoint keeps of it: its shapes with their words, placed from the frame's
            # corner, as a group (no longer a diagram that lays itself out: said).
            (ox, oy, _, _), outer, had, nv = _xfrm(el), ctx["group"], len(out), el.find("p:nvGraphicFramePr/p:cNvPr", NS)
            _shapes(pkg, drawn, {**ctx, "group": lambda x, y, w, h: outer(ox + x, oy + y, w, h)}, out, said)
            for b in out[had:]:
                own = f"smartart-{nv.get('id') if nv is not None else had}"
                b.group = f"{own}/{b.group}" if b.group else own
            said("A SmartArt diagram is carried as the shapes PowerPoint drew of it, in a group: no longer a diagram that lays itself out.")
        elif kind in ("sp", "pic", "cxnSp", "graphicFrame"):
            box = _shape(pkg, el, ctx, said)
            out += [box] if box else []
        elif kind == "grpSp":
            # A group's members, each placed through the group's transform (its children's frame chOff/chExt onto its own box).
            xfrm, inner = el.find("p:grpSpPr/a:xfrm", NS), ctx
            parts = [xfrm.find(f"a:{k}", NS) if xfrm is not None else None for k in ("off", "ext", "chOff", "chExt")]
            if all(p is not None for p in parts):
                (ox, oy), (ew, eh), (cx, cy), (cw, ch) = [(int(p.get(a)), int(p.get(b))) for p, (a, b) in zip(parts, (("x", "y"), ("cx", "cy"), ("x", "y"), ("cx", "cy")))]
                sx, sy, outer = (ew / cw if cw else 1), (eh / ch if ch else 1), ctx["group"]
                inner = {**inner, "group": lambda x, y, w, h: outer(ox + (x - cx) * sx, oy + (y - cy) * sy, w * sx, h * sy)}
            had, nv = len(out), el.find("p:nvGrpSpPr/p:cNvPr", NS)
            _shapes(pkg, el, inner, out, said)
            for b in out[had:]:  # (a group's members name it: Box.group, the outer one's name first for a group inside it)
                own = f"group-{nv.get('id') if nv is not None else had}"
                b.group = f"{own}/{b.group}" if b.group else own
        elif kind in OTHER:
            said(f"{OTHER[kind][0].upper()}{OTHER[kind][1:]} is not carried.")


def _joins(joins, byid, said):
    """A connector's ends on shapes (stCxn, endCxn) as Box.from_on/to_on: the side whose middle the end is at, where it
    is at one of an unturned shape's four (the side's middle is the one point the tool's format joins at); else a plain end."""
    for line, end, spid in joins:
        target, (x, y) = byid.get(spid), (line.ends[:2], line.ends[2:])[end]
        sides = {s: model.side_of(target, s) for s in model.SIDES} if target is not None and target.kind != "line" and not target.rotation else {}
        side = min(sides, key=lambda s: abs(sides[s][0] - x) + abs(sides[s][1] - y), default="")
        if not side or abs(sides[side][0] - x) + abs(sides[side][1] - y) > max(6, 0.04 * max(target.w, target.h)):
            said("A connector's end is a plain end where it does not meet the middle of a shape's side: it no longer follows the shapes it joined.")
            continue
        target.id = target.id or f"shape-{spid}"
        setattr(line, ("from_on", "to_on")[end], f"{target.id}:{side}")


def _steps(root, byid, paras, said, whole=None):
    """Things that appear on a click (the main sequence's entrances) as Box.step, a paragraph's (a build by paragraphs)
    as Paragraph.step where the box keeps its paragraphs; any other animation said (`whole`: said once for the file)."""
    seq = next((c for c in root.iter(q("p:cTn")) if c.get("nodeType") == "mainSeq"), None)
    triggered = any(c.get("nodeType") == "interactiveSeq" for c in root.iter(q("p:cTn")))  # (a trigger: its own sequence, with or without clicks)
    if seq is None and not triggered:
        if root.find("p:timing//p:par", NS) is not None:
            said("Animations are not carried.")
        return
    for node in root.iter(q("p:cMediaNode")):  # (Playback → Loop until Stopped)
        box = byid.get(node.find("p:tgtEl/p:spTgt", NS).get("spid") if node.find("p:tgtEl/p:spTgt", NS) is not None else None)
        if box is not None and node.find("p:cTn", NS) is not None and node.find("p:cTn", NS).get("repeatCount") == "indefinite":
            box.loop = True
    if seq is None or _rich(root, seq):
        return _events(root, seq, byid, paras, said, whole or said)
    step = 0
    for click in seq.findall("p:childTnLst/p:par", NS):
        conds = click.findall("p:cTn/p:stCondLst/p:cond", NS)  # (a click waits (delay indefinite); one that starts with the slide is none:
        step += (not conds or any(c.get("delay") == "indefinite" for c in conds)) and not any(c.get("evt") == "onBegin" for c in conds)  # PowerPoint's onBegin, LibreOffice's delay 0)
        for ctn in click.iter(q("p:cTn")):
            target = ctn.find(".//p:spTgt", NS) if ctn.get("presetClass") else None
            if target is None:
                continue
            box = byid.get(target.get("spid"))
            if ctn.get("presetClass") == "mediacall":  # (Playback → Start Automatically; one started on a click plays on a click of its player)
                if box is not None and box.kind in ("video", "audio"):
                    box.autoplay = box.autoplay or not step
                continue
            if ctn.get("presetClass") != "entr" or box is None:
                said("Animations other than appearing on a click (exits, emphasis, paths) are not carried.")
                continue
            if ctn.get("presetID") != "1":
                said("An animated entrance (a fade, a fly-in) is a plain appearance on its click.")
            rg = target.find("p:txEl/p:pRg", NS)
            every = paras.get(target.get("spid"), [])
            para = every[int(rg.get("st", "0"))] if rg is not None and int(rg.get("st", "0")) < len(every) else None
            if para is not None and box.kind in ("title", "body", "text") and any(para is p for p in box.paragraphs):
                para.step = para.step or step
            else:
                box.step = box.step or step
    return []


def _effects(par):
    """The effects of a par of the timing (an effect: a cTn with a presetClass), in order."""
    return [c for c in par.iter(q("p:cTn")) if c.get("presetClass")]


def _rich(root, seq):
    """Whether the slide's animations say more than things appearing on clicks (model.Slide.events then): an exit, an
    emphasis, a media call on a click, an effect after another or with a delay, a click on a shape."""
    if any(c.get("nodeType") == "interactiveSeq" for c in root.iter(q("p:cTn"))):
        return True
    for click in seq.findall("p:childTnLst/p:par", NS):
        conds = click.findall("p:cTn/p:stCondLst/p:cond", NS)
        on_click = (not conds or any(c.get("delay") == "indefinite" for c in conds)) and not any(c.get("evt") == "onBegin" for c in conds)
        for ctn in _effects(click):
            if ctn.get("presetClass") in ("exit", "emph", "path") or ctn.get("nodeType") == "afterEffect" or (ctn.get("presetClass") == "mediacall" and on_click):
                return True
            if any(c.get("delay") not in (None, "0", "indefinite") for c in ctn.findall("p:stCondLst/p:cond", NS)):
                return True
    return False


def _events(root, seq, byid, paras, said, whole=None):
    """The slide's animations as events (format/SPEC.md, Events): each click group of the main sequence a click (one
    that starts with the slide: the slide opening), With and After it (its delay) inside it, an interactive sequence a
    click on its shape; entrances Show, exits Hide (Appear: no effect, Fade: fade, any other: a fade), every emphasis
    preset (Pulse, Spin, Teeter, a colour change, …) a Highlight, a stand-in said once for the whole file (`whole`),
    media calls Play and Pause."""
    whole = whole or said
    out = []

    def thing(target):
        spid = target.get("spid")
        box = byid.get(spid)
        if box is None:
            return ""
        rg = target.find("p:txEl/p:pRg", NS)
        every = paras.get(spid, [])
        if rg is not None and int(rg.get("st", "0")) < len(every) and any(every[int(rg.get("st", "0"))] is p for p in box.paragraphs):
            para = every[int(rg.get("st", "0"))]
            para.id = para.id or f"shape-{spid}-p{rg.get('st', '0')}"
            return para.id
        box.id = box.id or f"shape-{spid}"
        return box.id

    def action(ctn):
        kind, preset = ctn.get("presetClass"), ctn.get("presetID")
        target = ctn.find(".//p:spTgt", NS)
        where = thing(target) if target is not None else ""
        if not where:
            return None
        if kind in ("entr", "exit"):
            if preset not in ("1", "10"):
                said("An entrance's or exit's own effect (a fly-in, a wipe) is a fade.")
            return model.Action("show" if kind == "entr" else "hide", where, "none" if preset == "1" else "")
        if kind == "emph":
            whole("Emphasis effects (Pulse, Spin, Teeter, a colour change and the others) are a highlight in the theme's accent colour.")
            return model.Action("highlight", where)
        if kind == "mediacall":
            cmd = (ctn.find(".//p:cmd", NS).get("cmd", "") if ctn.find(".//p:cmd", NS) is not None else "")
            return model.Action("pause" if "Pause" in cmd or cmd == "pause" else "play", where)
        said("Motion paths are not carried.")
        return None

    def group(click, trigger, on=""):
        last = 0
        for k, inner in enumerate(click.findall("p:cTn/p:childTnLst/p:par", NS)):
            cond = inner.find("p:cTn/p:stCondLst/p:cond", NS)
            at = int(cond.get("delay", "0")) if cond is not None and cond.get("delay", "0").isdigit() else 0
            for j, ctn in enumerate(_effects(inner)):
                a = action(ctn)
                own = next((int(c.get("delay")) for c in ctn.findall("p:stCondLst/p:cond", NS) if (c.get("delay") or "").isdigit()), 0)
                if a is None:
                    continue
                if trigger == "open" and a.verb == "play" and not out and a.thing in [b.id for b in byid.values() if b.kind in ("video", "audio")]:
                    next(b for b in byid.values() if b.id == a.thing).autoplay = True  # (Playback → Start Automatically)
                    continue
                if k == 0 and j == 0:
                    out.append(model.Event(trigger, on, actions=[a]))
                elif j == 0 or ctn.get("nodeType") == "afterEffect":
                    out.append(model.Event("after", time=(at - last + own) / 1000 if j == 0 else own / 1000, actions=[a]))
                elif ctn.get("nodeType") == "withEffect" and out:
                    out[-1].actions.append(a)
                else:
                    out.append(model.Event("with", actions=[a]))
            last = at
    for click in (seq.findall("p:childTnLst/p:par", NS) if seq is not None else []):
        conds = click.findall("p:cTn/p:stCondLst/p:cond", NS)
        on_click = (not conds or any(c.get("delay") == "indefinite" for c in conds)) and not any(c.get("evt") == "onBegin" for c in conds)
        group(click, "click" if on_click else "open")
    # A trigger (an interactive sequence on a shape): each of its clicks an event on a click on that shape, in order; the
    # tool's player runs them as the shape's own sequence, apart from the slide's clicks, as PowerPoint does.
    for s in root.iter(q("p:seq")):
        ctn = s.find("p:cTn", NS)
        if ctn is None or ctn.get("nodeType") != "interactiveSeq":
            continue
        trig = ctn.find("p:stCondLst/p:cond/p:tgtEl/p:spTgt", NS)
        on = thing(trig) if trig is not None else ""
        if not on:
            continue
        for click in ctn.findall("p:childTnLst/p:par", NS):
            group(click, "click", on)
    return out


def _background(pkg, root, ctx, said):
    """The slide's background as PowerPoint draws it: its own, else its layout's, else its master's (p:bg, the first of
    the three that has one), as (a colour, a picture (model.Media) or "", whether it is the slide's own)."""
    for tree, part in ((root, None), (ctx["layout"], ctx["layout_part"]), (ctx["master"], ctx["master_part"])):
        bg = tree.find("p:cSld/p:bg", NS) if tree is not None else None
        if bg is None:
            continue
        rels = ctx["rels"] if part is None else _rels(pkg, part)
        paint = bg.find("p:bgRef", NS) if bg.find("p:bgRef", NS) is not None else next(iter(bg.find("p:bgPr", NS) if bg.find("p:bgPr", NS) is not None else []), None)
        if paint is not None and local(paint) == "blipFill":
            blip = paint.find("a:blip", NS)
            target = rels.get(blip.get(q("r:embed")) if blip is not None else None, ("", ""))[0]
            if target in pkg["names"]:
                return model.Media(posixpath.basename(target), pkg["zip"].read(target), pkg["type"](target)), part is None
        if paint is not None and local(paint) == "gradFill":
            said("A colour gradient is drawn in its first colour.")
            paint = paint.find(".//a:gs", NS)
        colour = _colour(paint, ctx["scheme"]) if paint is not None and local(paint) in ("solidFill", "bgRef", "gs") else ""
        if not colour:
            said("The slide's own background is not carried." if part is None else "The background its layout or the slide master gives it is not carried.")
        return colour, part is None
    return "", False


def _layout(pkg, part, ctx, deck):
    """(The layout key of a slide's PowerPoint layout, the tool's layout it is nearest), its model.Layout added to the
    presentation the first time: one per PowerPoint layout, the first of each nearest layout keyed by its name, another
    by its name and a number ("plain-2"), so that each keeps its own placeholders' places."""
    keys = pkg.setdefault("layout keys", {})
    tree = _xml(pkg, part)
    phs = [_ph(s) for s in tree.iter() if local(s) in ("sp", "pic") and _ph(s)] if tree is not None else []
    types = [p["type"] for p in phs]
    name = LAYOUTS.get(tree.get("type", "cust") if tree is not None else "blank") or (
        "title" if "ctrTitle" in types else "two-col" if "pic" in types or sum(t in ("body", "obj") for t in types) > 1 else "plain")
    if part not in keys:
        keys[part] = name if name not in deck.layouts else next(f"{name}-{k}" for k in range(2, 999) if f"{name}-{k}" not in deck.layouts)
        areas = []
        for s in (s for s in tree.iter() if local(s) in ("sp", "pic") and _ph(s) and _ph(s)["type"] not in FOOTER) if tree is not None else []:
            box, _ = _placed(s, {**ctx, "layout": None})
            role = ROLES.get(_ph(s)["type"], "body")
            area = _area(name, role, box, deck.width)
            if area and area not in [a.name for a in areas]:
                areas.append(model.Area(area, ["heading"] if area == "title" else ["any"], *(box or (0, 0, deck.width, deck.height))))
        label = tree.find("p:cSld", NS).get("name", "") if tree is not None and tree.find("p:cSld", NS) is not None else ""
        deck.layouts[keys[part]] = model.Layout(keys[part], label, areas, header=name not in ("title", "section"), footer=name not in ("title", "section"),
                                                kind="columns" if name == "two-col" else name)
    return keys[part], name


def _sizes(pkg, ctx):
    """The theme's text sizes (px of the slide) as the master's text styles set them: the body's first level ("base"), the
    title's ("h2"), and a title slide's own title ("h1") where the master's Title Slide layout sets one."""
    px = lambda el: round(int(el.get("sz")) / 100 * 12700 * ctx["scale"], 1) if el is not None and (el.get("sz") or "").isdigit() else None  # noqa: E731
    out = {"base": px(ctx["master"].find("p:txStyles/p:bodyStyle/a:lvl1pPr/a:defRPr", NS)),
           "h2": px(ctx["master"].find("p:txStyles/p:titleStyle/a:lvl1pPr/a:defRPr", NS))}
    for part, kind in _rels(pkg, ctx["master_part"]).values():
        tree = _xml(pkg, part) if kind == "slideLayout" else None
        if tree is not None and tree.get("type") == "title":
            title = next((s for s in tree.iter(q("p:sp")) if (_ph(s) or {}).get("type") == "ctrTitle"), None)
            out["h1"] = px(title.find("p:txBody/a:lstStyle/a:lvl1pPr/a:defRPr", NS)) if title is not None else None
            break
    return {k: v for k, v in out.items() if v}


def _footer(root, ctx, deck):
    """The slide's footer, date and number placeholders as Slide.footer {slot: text}: the slot by where it stands, the
    slide number field {n}, a date field {date} (the presentation's date, said once), other words as they are."""
    out = {}
    for sp in root.iter(q("p:sp")):
        ph = _ph(sp)
        if not ph or ph["type"] not in ("ftr", "sldNum", "dt"):
            continue
        words = ""
        for el in (el for p in sp.iter(q("a:p")) for el in p):
            dated = local(el) == "fld" and (el.get("type", "").startswith("datetime") or ph["type"] == "dt" and el.get("type") != "slidenum")
            words += {"r": el.findtext("a:t", "", NS), "br": " "}.get(local(el), "") if local(el) != "fld" else "{n}" if el.get("type") == "slidenum" else "{date}" if dated else el.findtext("a:t", "", NS)
            if dated:
                deck.said(0, "The date in the footer is the presentation's date ({date}), not the day it is shown: set it in the presentation's details.")
        box, _ = _placed(sp, ctx)
        slot = _third(box[0] + box[2] / 2, ctx["width"]) if box else {"dt": "left", "ftr": "center", "sldNum": "right"}[ph["type"]]
        if words.strip():
            out[slot] = (out.get(slot, "") + " " + words.strip()).strip()
    return out


def _numbered(deck):
    """A slide number written as words, not as PowerPoint's field (an app that counts without the hidden slides, as the
    tool's export): where every shown slide's footer holds its place among the shown slides as a number of its own, that
    number is {n} (two such slides at least, all in one slot)."""
    if any("{n}" in text for s in deck.slides for text in s.footer.values()):
        return
    for slot in ("right", "center", "left"):
        shown, made = 0, []  # (the slide, the words with each place the number could be as {n})
        for s in deck.slides:
            shown += 0 if s.hidden else 1
            if not s.hidden and s.footer.get(slot, "").strip():
                text = s.footer[slot]
                made.append((s, {text[:m.start()] + "{n}" + text[m.end():] for m in re.finditer(rf"(?<!\d){shown}(?!\d)", text)}))
        common = {}
        for _s, ways in made:
            for way in ways:
                common[way] = common.get(way, 0) + 1
        best = max(common, key=common.get, default="")
        if len(made) >= 2 and best and common[best] == len(made):  # (the same words around the number on every slide: the date, the count)
            for s, _ways in made:
                s.footer[slot] = best
            return


def _frame(pkg, root, ctx, said):
    """What the slide master and the slide's layout draw on it besides their placeholders (a band, a logo, a line of
    words), as boxes placed by hand for Slide.frame, in the order PowerPoint draws them behind the slide's own things:
    the master's first unless the layout hides them, none where the slide hides them (showMasterSp). A group's name is
    marked with where it came from, apart from the slide's own groups."""
    if root.get("showMasterSp") in ("0", "false"):
        return []
    parts = [(ctx["layout_part"], ctx["layout"], "layout")]
    if ctx["layout"] is None or ctx["layout"].get("showMasterSp") not in ("0", "false"):
        parts.insert(0, (ctx["master_part"], ctx["master"], "master"))
    out = []
    for part, tree, tag in parts:
        spread = tree.find("p:cSld/p:spTree", NS) if tree is not None else None
        if spread is None:
            continue
        drawn = ET.Element("drawn")
        drawn.extend(el for el in spread if local(el) in ("sp", "pic", "cxnSp", "grpSp", "graphicFrame", "AlternateContent") and not _ph(el))
        boxes = []
        _shapes(pkg, drawn, {**ctx, "rels": _rels(pkg, part), "byid": {}, "paras": {}, "joins": []}, boxes, said)
        for b in boxes:
            b.group = "/".join(f"{tag}-{g}" for g in model.groups_of(b))
        out += boxes
    return out


def _grounds(deck):
    """The presentation's usual background (Theme.colours["background"], and dark or not by it): the colour more than
    half the slides show, their own or the one their layout or master gives them; a slide keeps a background only where
    it is its own or differs from that one."""
    shown = [s.background for s in deck.slides if isinstance(s.background, str) and model.HEX.fullmatch(s.background)]
    usual = max(shown, key=shown.count) if shown else ""
    usual = usual if shown.count(usual) * 2 > len(deck.slides) else ""
    if usual and deck.theme.colours:
        deck.theme.colours["background"] = usual
    for s in deck.slides:
        if not getattr(s, "_own_ground", True) and s.background == usual:
            s.background = ""
    if usual:
        deck.theme.dark = _dark(usual)
    elif len(shown) * 2 > len(deck.slides) and sum(_dark(c) for c in shown) * 2 > len(shown):
        deck.theme.dark = True  # (most slides on dark grounds, not all one colour)


def _contrast(a, b):
    """The contrast ratio of two #rrggbb colours (WCAG's: 1 the same, 21 black on white)."""
    def light(c):
        ch = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        ch = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in ch]
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
    hi, lo = sorted((light(a), light(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def _inks(deck):
    """The theme's text, heading and muted colours drawn on its background (_grounds: the one the slides show) as the
    file draws its words there. The colour map (tx1 → dk1 or lt1, and a layout's or slide's own) is the theme's first
    answer; where that colour does not stand out from the background (a master's map turned round for a dark ground
    while the layout every slide uses paints a light one, its words given colours of their own), the colour most of the
    slides' words of that kind are drawn in, else the scheme's other one of the pair (dk1 for lt1, dk2 for lt2), else
    the text's; words that were drawn in the old colour are given it as their own, so the slides look as they did. The
    panel (bg2) takes the other of its pair where the text would not show on it. The accent is the scheme's (a colour
    map does not move it)."""
    colours, scheme = deck.theme.colours, getattr(deck, "_scheme", {}) or {}
    ground = colours.get("background", "") if colours else ""
    if not model.HEX.fullmatch(ground):
        return
    pairs = {"#" + scheme[a].lower(): "#" + scheme[b].lower() for a, b in (("lt1", "dk1"), ("dk1", "lt1"), ("lt2", "dk2"), ("dk2", "lt2")) if a in scheme and b in scheme}

    def drawn(titles, now):  # (the colours that kind of words are drawn in, most first: a run's own, else the role's now)
        count = {}
        for s in deck.slides:
            for b in s.boxes:
                if (b.role == "title") != titles:
                    continue
                for r in (r for p in b.paragraphs for r in p.runs if r.text.strip()):
                    c = r.colour.lower() if model.HEX.fullmatch(r.colour or "") else now if not r.colour else ""
                    if c:
                        count[c] = count.get(c, 0) + len(r.text.strip())
        return sorted(count, key=count.get, reverse=True)

    for role, titles in (("text", False), ("heading", True), ("muted", None)):
        now = (colours.get(role) or "").lower()
        if not model.HEX.fullmatch(now) or _contrast(now, ground) >= 3:
            continue
        choices = (drawn(titles, now) if titles is not None else []) + [pairs.get(now, ""), colours.get("text", "")]
        colours[role] = next((c for c in choices if model.HEX.fullmatch(c or "") and _contrast(c, ground) >= 3), now)
        if titles is None or colours[role] == now:
            continue
        for b in (b for s in deck.slides for b in s.boxes if (b.role == "title") == titles):  # (words drawn in the old colour keep it)
            for r in (r for p in b.paragraphs + [p for row in (b.rows or []) for c in row for p in c.paragraphs] for r in p.runs):
                r.colour = r.colour or now
    panel, text = (colours.get("panel") or "").lower(), colours.get("text", "")
    if model.HEX.fullmatch(panel) and model.HEX.fullmatch(text) and _contrast(panel, text) < 3 and _contrast(pairs.get(panel, panel), text) >= 3:
        colours["panel"] = pairs[panel]  # (a panel the text is drawn on: the other of its pair where the text would not show on it)


def _repeated(deck):
    """Words at the same place at the bottom of most slides (three or more), the slide's number among them, as apps that
    copy the master's things onto each slide write them: the presentation's footer (Slide.footer, {n} for the number).
    A slide's own picture stays on the slide wherever it is, the same on every slide or not, with or without the file's
    look (2026-12-08: such a picture was once taken for a copied logo and left out of every slide)."""
    if len(deck.slides) < 3:
        return
    seen = {}
    for n, s in enumerate(deck.slides, 1):
        for b in s.boxes:
            text = "\n".join("".join(r.text for r in p.runs) for p in b.paragraphs).strip()
            if b.kind == "text" and text and b.y > deck.height * 0.85:
                key = (round(b.x), round(b.y), round(b.w), "{n}" if text == str(n) else text)
                seen.setdefault(key, []).append((s, b))
    for key, where in seen.items():
        if len({id(s) for s, _ in where}) < max(3, 0.6 * len(deck.slides)):
            continue
        for s, b in where:
            s.boxes.remove(b)
            s.footer.setdefault(_third(b.x + b.w / 2, deck.width), key[3])
        deck.said(0, "Words at the same place at the bottom of every slide are the presentation's footer.")


def _titled(deck):
    """In a file whose slides have no title placeholder at all (an app that writes text boxes only): each slide's title the
    text box at its top, wide, of one short paragraph, above the rest or set apart (bold, larger); a slide without
    placeholders on the plain layout, its one other wide text box its body."""
    if any(b.role == "title" for s in deck.slides for b in s.boxes):
        return
    for s in deck.slides:
        if any(b.role for b in s.boxes):
            continue
        texts = sorted((b for b in s.boxes if b.kind == "text" and not b.step and b.paragraphs), key=lambda b: b.y)
        top = texts[0] if texts else None
        words = "".join(r.text for p in top.paragraphs for r in p.runs).strip() if top else ""
        sizes = [r.size or b.size or 0 for b in texts[1:] for p in b.paragraphs for r in p.runs]
        apart = top is not None and (all(r.bold for p in top.paragraphs for r in p.runs if r.text.strip())
                                     or (top.size or 0) > 1.2 * max(sizes, default=top.size or 0))
        below = top is not None and any(b is not top and b.y >= top.y + top.h * 0.8 for b in s.boxes)
        if top is None or not words or len(top.paragraphs) != 1 or len(words) > 100 or top.y > deck.height * 0.25 or top.w < deck.width * 0.5 or not (below or apart):
            continue
        if "plain" not in deck.layouts:
            deck.layouts["plain"] = model.Layout("plain", "Title and Content", kind="plain")
        s.layout = "plain"
        top.kind, top.role, top.area = "title", "title", "title"
        for r in (r for p in top.paragraphs for r in p.runs):
            r.size, r.bold = None, False
        rest = [b for b in s.boxes if b is not top and b.kind != "picture"]  # (a picture beside them stays where it is)
        if len(rest) == 1 and rest[0].kind == "text" and rest[0].w >= deck.width * 0.5 and rest[0].fill in ("", "none") and rest[0].outline in ("", "none"):
            rest[0].kind, rest[0].role, rest[0].area = "body", "body", "body"


def _authors(pkg, main):
    """{(kind, id): name} of the comments' authors: PowerPoint's own list (commentAuthors.xml) and its newer one (authors.xml)."""
    out = {}
    for target, kind in _rels(pkg, main).values():
        root = _xml(pkg, target) if kind in ("commentAuthors", "authors") else None
        for el in root if root is not None else []:
            if local(el) in ("cmAuthor", "author"):
                out[(kind, el.get("id"))] = el.get("name", "")
    return out


def _comments(pkg, part, boxes, ctx):
    """The slide's comments: PowerPoint's own (a p:cmLst, placed at a point) and its newer threaded ones (their status
    and replies: resolved, and the answer). One standing at the top left of a thing is about that thing."""
    out = []
    for target, kind in _rels(pkg, part).values():
        root = _xml(pkg, target) if kind == "comments" else None
        for cm in (el for el in (root if root is not None else []) if local(el) == "cm"):
            own = {local(el): el for el in cm}
            if "text" in own:
                words, who, resolved, replies = own["text"].text or "", pkg["authors"].get(("commentAuthors", cm.get("authorId")), ""), False, []
                pos = own.get("pos")
                at = (int(pos.get("x", 0)) * 1587.5 * ctx["scale"], int(pos.get("y", 0)) * 1587.5 * ctx["scale"]) if pos is not None else (0, 0)
            else:
                def said(body):
                    return "\n".join("".join(t.text or "" for t in p.iter(q("a:t"))) for p in body.iter(q("a:p"))) if body is not None else ""
                words, who, resolved = said(own.get("txBody")), pkg["authors"].get(("authors", cm.get("authorId")), ""), cm.get("status") == "resolved"
                replies = [said(next((el for el in r if local(el) == "txBody"), None)) for r in cm.iter() if local(r) == "reply"]
                at = (0, 0)
            m = COMMENT_WORDS.fullmatch(words.strip())
            if not m or not m.group(3).strip():
                continue
            box = next((b for b in boxes if at != (0, 0) and abs(b.x - at[0]) <= 1 and abs(b.y - at[1]) <= 1), None)
            if box is not None and not box.id:
                box.id = f"commented-{len(out) + 1}"
            answer = "\n".join([m.group(4) or ""] + replies).strip()
            out.append(model.Comment(m.group(3).strip(), "todo" if m.group(2) else "note", bool(m.group(1)) or resolved, answer,
                                     "" if who == NOBODY else who, cm.get("dt") or cm.get("created") or "", box.id if box is not None else ""))
    return out


def _slide(pkg, part, n, ctx, deck):
    said = lambda sentence: deck.said(n, sentence)  # noqa: E731
    root, ctx = _xml(pkg, part), {**ctx, "rels": _rels(pkg, part)}
    layout_part = ctx["layout_part"] = _related(pkg, part, "slideLayout") or ""
    ctx["master_part"] = _related(pkg, layout_part, "slideMaster") or ""
    ctx["layout"], ctx["master"] = _xml(pkg, layout_part), _xml(pkg, ctx["master_part"])
    ctx["scheme"] = _scheme(pkg, ctx["master_part"], (root, ctx["layout"])) if ctx["master"] is not None else {}
    key, ctx["kind"] = _layout(pkg, layout_part, ctx, deck)
    ctx.update(byid={}, paras={}, joins=[], said=said, pkg=pkg)
    ground, own = _background(pkg, root, ctx, said)
    slide = model.Slide(f"slide-{n}", key, hidden=root.get("show") in ("0", "false"), background=ground, frame=_frame(pkg, root, ctx, said))
    slide._own_ground = own  # (read(): a background its layout or master gives it is the theme's where most slides have it)
    tree = root.find("p:cSld/p:spTree", NS)
    # Its name (docs/PLAN-0.5.md, a slide's name): a title placeholder wholly off the slide is a title only navigation and
    # screen readers see (PowerPoint's "Add Hidden Slide Title", as pptx_out writes a slide without a heading): the
    # slide's name, and nothing on it. A title on the slide is its heading, which stands for the slide by itself.
    shapes = list(tree if tree is not None else [])
    titles = [el for el in shapes if local(el) == "sp" and (_ph(el) or {}).get("type") in ("title", "ctrTitle")]
    off = [el for el in titles if (at := _box(el, ctx)) and (at[0] + at[2] <= 0 or at[1] + at[3] <= 0 or at[0] >= deck.width or at[1] >= deck.height)]
    words = [" ".join(" ".join("".join(t.text or "" for t in p.iter(q("a:t"))) for p in el.iter(q("a:p"))).split()) for el in off]
    slide.name = next((w for w in words if w), "")
    veil = next((el for el in shapes if local(el) == "sp" and isinstance(ground, model.Media) and any(c.get("name") == model.VEIL for c in el.iter(q("p:cNvPr")))), None)
    if veil is not None:  # (the tool's own export of a background picture's veil: the slide's again, no rectangle on it)
        paint, alpha = veil.find("p:spPr/a:solidFill", NS), next(veil.iter(q("a:alpha")), None)
        slide.ground, slide.veil = _colour(paint, ctx["scheme"]) if paint is not None else "", int(alpha.get("val", "0")) / 100000 if alpha is not None else 0.0
        off.append(veil)
    _shapes(pkg, [el for el in shapes if not any(el is o for o in off)], ctx, slide.boxes, said)
    _joins(ctx["joins"], ctx["byid"], said)
    slide.events = _steps(root, ctx["byid"], ctx["paras"], said, lambda sentence: deck.said(0, sentence)) or []
    if any(local(el) == "transition" and len(el) for el in root.iter()):
        said("The transition to this slide is not carried.")
    slide.footer = _footer(root, ctx, deck)
    slide.comments = _comments(pkg, part, slide.boxes, ctx)
    notes = _related(pkg, part, "notesSlide")
    spots = [sp for sp in (_xml(pkg, notes).iter(q("p:sp")) if notes and _xml(pkg, notes) is not None else [])]
    body = [sp for sp in spots if (_ph(sp) or {}).get("type") == "body"] or [sp for sp in spots if not _ph(sp)]  # (no notes placeholder: its text boxes)
    for sp in body:
        slide.notes += [model.Paragraph([model.Run(t.strip())]) for t in ("".join(x.text or "" for x in p.iter(q("a:t"))) for p in sp.iter(q("a:p"))) if t.strip()]
    line = next((k for k, p in enumerate(slide.notes) if p.runs[0].text.startswith(model.SLIDE_NOTES)), None)
    if line is not None:  # (the tool's export puts the slide notes under this line: they are slide notes again)
        slide.notes, slide.slide_notes = slide.notes[:line], slide.notes[line + 1:]
    if not deck.theme.colours and ctx["scheme"]:
        deck.theme = model.Theme(ctx["scheme"].get("name", ""), {role: "#" + ctx["scheme"].get(name, "000000").lower() for role, name in THEME.items()},
                                 {k: v for k, v in (("heading", ctx["scheme"]["+mj-lt"]), ("body", ctx["scheme"]["+mn-lt"])) if v}, _sizes(pkg, ctx))
        deck.theme.dark = _dark(deck.theme.colours["background"])
        deck._scheme = ctx["scheme"]  # (its colours by name: _inks)
    return slide


def read(path):
    """The presentation at `path` as a model.Presentation; NotPptx when it is not one."""
    shown, extension = os.path.basename(path), os.path.splitext(path)[1].lower()
    if extension == ".ppt":
        raise NotPptx(f"{shown} is an old PowerPoint file (.ppt): open it in PowerPoint or LibreOffice and save it as .pptx first")
    if extension != ".pptx":
        raise NotPptx(f"{shown} is not a PowerPoint file (.pptx)")
    try:
        with zipfile.ZipFile(path) as z:
            names = set(z.namelist())
            ct = ET.fromstring(z.read("[Content_Types].xml")) if "[Content_Types].xml" in names else None
            over = {o.get("PartName", "").lstrip("/"): o.get("ContentType", "") for o in (ct.findall("ct:Override", NS) if ct is not None else [])}
            default = {d.get("Extension", "").lower(): d.get("ContentType", "") for d in (ct.findall("ct:Default", NS) if ct is not None else [])}
            pkg = {"zip": z, "names": names, "xml": {}, "type": lambda part: over.get(part) or default.get(part.rpartition(".")[2].lower(), "application/octet-stream")}
            main = _related(pkg, "", "officeDocument") or ""
            if main not in names or "presentationml" not in pkg["type"](main):
                raise NotPptx(f"{shown} is not a PowerPoint presentation: it holds none")
            pres, rels = _xml(pkg, main), _rels(pkg, main)
            pkg["defaults"] = pres.find("p:defaultTextStyle", NS)
            pkg["authors"] = _authors(pkg, main)
            size = pres.find("p:sldSz", NS)
            cx, cy = (int(size.get("cx")), int(size.get("cy"))) if size is not None else (9144000, 6858000)
            deck = model.Presentation(os.path.splitext(shown)[0], width=round(720 * cx / cy, 2), height=720.0, px=(cx / 9525, cy / 9525))
            order = [(s.get("id"), rels.get(s.get(q("r:id")), ("", ""))[0]) for s in pres.findall("p:sldIdLst/p:sldId", NS)]
            order = [(n, part) for n, part in order if part in names]
            pkg["marked"] = any(b'txBox="1"' in z.read(part) for _, part in order)  # (whether this file's writer marks its text boxes)
            styles = _xml(pkg, _related(pkg, main, "tableStyles") or "")  # (the file's own table styles, by id: their names)
            own = styles.findall("a:tblStyle", NS) if styles is not None else []
            ctx = {"scale": 720 / cy, "width": deck.width, "group": lambda *box: box, "numbers": {part: i for i, (_, part) in enumerate(order, 1)},
                   "table_styles": {s.get("styleId", "").strip().upper(): s.get("styleName", "") for s in own},
                   "headed_styles": {s.get("styleId", "").strip().upper() for s in own if s.find("a:firstRow", NS) is not None},  # (those that draw a header row)
                   "bold_headers": {s.get("styleId", "").strip().upper() for s in own if (s.find("a:firstRow/a:tcTxStyle", NS) is not None
                                                                                        and s.find("a:firstRow/a:tcTxStyle", NS).get("b") == "on")}}  # (and in bold)
            deck.slides = [_slide(pkg, part, n, ctx, deck) for n, (_, part) in enumerate(order, 1)]
            _repeated(deck)
            _numbered(deck)
            _titled(deck)
            _grounds(deck)  # (most slides on a ground of their own, as apps that write the master's background onto each slide, or their master's)
            _inks(deck)  # (the theme's text colours readable on that ground, as the slides' words are drawn)
            at = {n: i for i, (n, _) in enumerate(order)}
            for s in pres.iter(q("p14:section")):
                first = min((at[i.get("id")] for i in s.iter(q("p14:sldId")) if i.get("id") in at), default=None)
                deck.sections += [model.Section(s.get("name", "") or "Section", first)] if first is not None else []
            carried = list(dict.fromkeys(f.get("typeface") for f in pres.findall("p:embeddedFontLst/p:embeddedFont/p:font", NS) if f.get("typeface")))
            if carried:  # (PowerPoint's embedded fonts, Embedded OpenType often compressed: named, not unpacked)
                deck.said(0, f"The file carries {', '.join(carried)} inside it (PowerPoint's embedded fonts); they are not taken out: put "
                             f"{'their files' if len(carried) > 1 else 'its file'} in the library's fonts folder to draw with {'them' if len(carried) > 1 else 'it'} where not installed.")
            core = _xml(pkg, "docProps/core.xml")
            deck.title = ((core.findtext("dc:title", "", NS) if core is not None else "") or "").strip() or next(
                (" ".join(r.text for p in b.paragraphs for r in p.runs).split("\n")[0].strip() for s in deck.slides for b in s.boxes if b.role == "title"), "")
            deck.gather()
            return deck
    except (zipfile.BadZipFile, ET.ParseError, KeyError, ValueError, OSError) as error:
        if isinstance(error, NotPptx):
            raise
        raise NotPptx(f"{shown} is not a PowerPoint presentation: it could not be read as one ({error})") from error
