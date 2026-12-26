"""The neutral model (model.py) as a PowerPoint file (.pptx, ECMA-376 / ISO 29500), with the
standard library alone (zipfile and XML written as text, every value escaped).

One theme from the presentation's colours and fonts, one slide master, a slide layout for each of
the presentation's layouts with a placeholder at each area (title, body, picture) and the footer's
three, the slides (placeholders where the model says a role, the rest at their own place), notes
slides under one notes master, the pictures as their files, sections (the p14 extension) and
hidden slides. Elements are written in the order the schema requires: PowerPoint refuses or
"repairs" a file that LibreOffice opens. What has no word in PowerPoint is simplified and said in
the model's report (Presentation.said).

Choices: slide notes (for readers) are added to the speaker notes under a line "Slide notes";
a video or a sound of the slide's folder is inside the .pptx as PowerPoint embeds one (its poster as the
still picture, else a plain dark one), one on the web a box with a link to it; what appears on a click appears
on that click (PowerPoint's plain Appear entrance, whole things and paragraphs); a group's members in a
p:grpSp; a line's attached end (Box.from_on/to_on) a connection site where the shape has one there (a
rectangle's or an ellipse's four sides), else a plain end; a table's column widths and a cell's own border
on each side, the table's look its table style (built-in, or one of the file's own made from the look as drawn:
table_style), never each cell's; a picture's rounded corners its geometry (roundRect); a text box's padding its insets (the sides 1.75 times the top, as the tool's); an SVG picture
is kept as SVG with a plain grey stand-in for apps that cannot draw SVG; a WebP or AVIF picture
is kept as it is (recent PowerPoint shows WebP), and said; an equation is PowerPoint's own (omml.py) inside
mc:AlternateContent with its picture as a browser drew it as the fallback (Box.drawn; its TeX text without one,
LibreOffice shows the fallback); a YouTube video PowerPoint's online video; a video or sound
that starts with the slide or plays again as PowerPoint's Playback settings; the theme's heading and body fonts its
major and minor fonts and a run's own font by name; a font PowerPoint does not come with (STANDARD) put inside the file
as PowerPoint embeds fonts (embed_fonts: each face an Embedded OpenType part, from the library's or the tool's TrueType
file, else this computer's, where its licence allows; the report says which and why not); what the theme draws on a slide (Slide.frame,
measured: the logo, a rule, a heading's underline, the section bar) on the slide layout where it is alike on every slide
of that layout (shared_frames), else on the slide, its words unwrapped; the footer's placeholders at their drawn place in
their drawn look; the slide number as the tool counts it (numbers(): the number field where that is PowerPoint's own).

write(p, out) writes the theme, master and layouts, each slide (slide_part), then the presentation part, and zips
them (package). It reads nothing but the model. The report's sentences are said where they are met (box_xml and
the functions it calls, site, background_xml, notes_xml) and, for the whole file, in told().
"""
import datetime
import hashlib
import io
import itertools
import math
import os
import re
import struct
import sys
import uuid
import zipfile
import zlib
from dataclasses import replace
from xml.sax.saxutils import escape

from . import common, model, omml

BACKEND = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "app", "backend")
if BACKEND not in sys.path:  # (as deck_out finds the tool's own Python)
    sys.path.insert(0, BACKEND)
import fonts as typefaces  # noqa: E402  (app/backend/fonts.py: the library's, the tool's and this computer's font files)

A = "http://schemas.openxmlformats.org/drawingml/2006/main"
P = "http://schemas.openxmlformats.org/presentationml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = f'xmlns:a="{A}" xmlns:r="{R}" xmlns:p="{P}"'
MC = "http://schemas.openxmlformats.org/markup-compatibility/2006"
A14 = "http://schemas.microsoft.com/office/drawing/2010/main"
REL = R + "/"
CT = "application/vnd.openxmlformats-officedocument.presentationml."
HEIGHT = 6858000  # EMU: every slide is 7.5 inches high, as PowerPoint's own sizes are; its width follows the model's
# proportions (13.333 in at 16:9, 10 in at 4:3: PowerPoint's Widescreen and Standard, sldSz); a size of one's own
# (Presentation.px) is its width and height at 96 px an inch, 9525 EMU a px (page()).


def page(p):
    """The slide's size in EMU (sldSz's cx, cy)."""
    if p.px:
        return int(round(p.px[0] * 9525)), int(round(p.px[1] * 9525))
    return int(round(HEIGHT * p.width / p.height)), HEIGHT
SCHEME = {"text": "tx1", "background": "bg1", "heading": "tx2", "panel": "bg2", "accent": "accent1", "muted": "accent2", "alert": "accent3", "ok": "accent4"}
PRESET = {"rect": "rect", "rounded": "roundRect", "ellipse": "ellipse", "triangle": "triangle", "right-triangle": "rtTriangle", "diamond": "diamond",
          "parallelogram": "parallelogram", "trapezoid": "trapezoid", "pentagon": "pentagon", "hexagon": "hexagon", "octagon": "octagon", "star": "star5",
          "star-6": "star6", "plus": "plus", "heart": "heart", "arrow": "rightArrow", "arrow-left": "leftArrow", "arrow-up": "upArrow", "arrow-down": "downArrow",
          "arrow-left-right": "leftRightArrow", "chevron": "chevron", "pointed-box": "homePlate", "callout": "wedgeRectCallout"}
SHOWN = {"image/png": "png", "image/jpeg": "jpeg", "image/gif": "gif", "image/svg+xml": "svg", "image/webp": "webp", "image/avif": "avif"}
DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
FOOT = (("left", "dt", 10), ("center", "ftr", 11), ("right", "sldNum", 12))
# The fonts PowerPoint comes with on Windows and macOS (Office's own and the systems' common ones), in small letters: any
# other font a file names is said in the report, since a computer without it shows another.
STANDARD = {"arial", "arial black", "arial narrow", "aptos", "aptos display", "aptos narrow", "calibri", "calibri light", "cambria", "cambria math",
            "candara", "comic sans ms", "consolas", "constantia", "corbel", "courier new", "franklin gothic medium", "garamond", "georgia",
            "gill sans mt", "impact", "lucida console", "palatino linotype", "tahoma", "times new roman", "trebuchet ms", "verdana"}
BLOCK_NAMES = {"block": "Block", "alert": "Alert block", "example": "Example block"}  # a titled block's shape name (pptx_in reads it back)
CONTENTS_NAMES = {"all": "Contents", "current": "Contents, this section marked"}  # a contents list's shape name (pptx_in reads it back)
CROSSREF_TIPS = {"number": "The slide's number", "title": "The slide's title"}  # a cross reference's tooltip (pptx_in reads it back)
# A comment's kind and resolution as words before its text, its answer after it (pptx_in reads them back); who wrote it
# where nobody is named.
COMMENT_WORDS = {"resolved": "Resolved: ", "todo": "To do: ", "answer": "\nAnswer: ", "nobody": "slide-deck"}
# A table's look as PowerPoint's built-in table styles: the theme's (its header filled, banded rows) is Medium Style 2 –
# Accent 1, plain is No Style, No Grid. Where a browser drew the table (Cell.edges, drawn_fill, drawn_colour) its look is
# a table style of the file's own (ppt/tableStyles.xml) under a name in DRAWN_STYLES, which pptx_in reads back as that look.
TABLE_STYLES = {"theme":"{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}", "plain": "{2D5ABB26-0587-4C30-8999-92F81FD0307C}"}
DRAWN_STYLES = {"theme": "slide-deck: the theme's table look", "plain": "slide-deck: a plain table"}
NUMBERS = {"a": "alphaLcPeriod", "A": "alphaUcPeriod", "i": "romanLcPeriod", "I": "romanUcPeriod"}  # (a numbered list's own numbers: model.Paragraph.mark)
VERTS = {"down": "vert", "up": "vert270", "vertical": "eaVert", "stacked": "wordArtVert"}  # (model.Box.direction as bodyPr's vert)
# PowerPoint's embedded fonts (ECMA-376 Part 1, PresentationML's embeddedFont): presentation.xml's p:embeddedFontLst names each
# font and its four faces, each face a part related to the presentation by the font relationship and of the type
# application/x-fontdata (ppt/fonts/fontN.fntdata, as PowerPoint names them). The part is an Embedded OpenType file (the
# W3C member submission EOT, 2008), written here as version 0x00020001, uncompressed and not XOR-ed, the whole TrueType
# font inside (eot()). PresentationML has no font key: Word's obfuscated .odttf (w:fontKey, the GUID's XOR) is not its form.
FONT_FACES = (("regular", 400, "normal"), ("bold", 700, "normal"), ("italic", 400, "italic"), ("boldItalic", 700, "italic"))
FACE_WORDS = {"regular": "regular", "bold": "bold", "italic": "italic", "boldItalic": "bold italic"}


def emu(v, scale):
    """Slide units to EMU: the one place the model's coordinates are scaled."""
    return int(round(v * scale))


def esc(text):
    """Text for XML: escaped, and without the control characters XML 1.0 does not allow."""
    return escape("".join(c for c in str(text) if c in "\t\n\r" or ord(c) >= 32), {'"': "&quot;"})


def guid(*parts):
    return "{" + str(uuid.uuid5(uuid.NAMESPACE_URL, "slide-deck:" + ":".join(map(str, parts)))).upper() + "}"


def grey_png(rgb=b"\xd8\xdc\xe0"):
    """A one-pixel PNG, light grey: the stand-in for an SVG where SVG cannot be drawn (dark: a video's still picture)."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"\x00" + rgb)) + chunk(b"IEND", b"")


def colour(c):
    """A model colour as DrawingML: a role as the theme's colour (it follows a change of theme), own colours as they are."""
    if c in SCHEME:
        return f'<a:schemeClr val="{SCHEME[c]}"/>'
    return f'<a:srgbClr val="{c[1:].upper()}"/>' if model.HEX.fullmatch(c or "") else ""


def fill(c, default=""):
    c = c or default
    return "<a:noFill/>" if c == "none" else f"<a:solidFill>{colour(c)}</a:solidFill>" if colour(c) else ""


class Out:
    """The parts written so far, each part's relationships, and what the zip needs to say about them."""

    def __init__(self, p):
        self.p, self.parts, self.rels, self.types, self.media, self.odd = p, {}, {}, {}, {}, {}
        self.authors = {}  # {a comment's author: [their id, their comments so far]}
        self.table_styles = {}  # {style id: its tblStyle}: the tables' looks as drawn (table_style)
        self.scale = page(p)[1] / p.height
        self.pt = 540.0 * (page(p)[1] / HEIGHT) / p.height  # points per slide unit (7.5 in = 540 pt; a size of one's own in proportion)
        self.faces = []  # the fonts runs name of their own (not the theme's two), for the report
        self.charts = 0  # the chart parts written so far (ppt/charts/chartN.xml)

    def part(self, name, xml, kind):
        self.parts[name], self.types[name] = DECL + xml, kind

    def rel(self, part, kind, target, external=False):
        mine = self.rels.setdefault(part, [])
        for rid, k, t, _e in mine:
            if k == kind and t == target:
                return rid
        mine.append((f"rId{len(mine) + 1}", kind, target, external))
        return mine[-1][0]

    def medium(self, data, ext, mime=""):
        """A file in ppt/media/ once by its content; its name there. mime: its content type (a picture's is image/<ext>)."""
        key = hashlib.sha256(data).hexdigest()
        if key not in self.media:
            self.media[key] = (f"media/file{len(self.media) + 1}.{ext}", data, mime or ("image/svg+xml" if ext == "svg" else "image/" + ext))
        return self.media[key][0]


# ---------------------------------------------------------------- text

def run_xml(o, r, base, ctx, tag="r"):
    size = r.size or base
    attrs = ' lang="en-US"' + (f' sz="{max(100, int(round(size * o.pt * 100)))}"' if size else "") + (' b="1"' if r.bold else ' b="0"' if ctx.get("header") else "") + (' i="1"' if r.italic else "")
    attrs += (' u="sng"' if r.underline or r.link else "") + (' strike="sngStrike"' if r.strike else "") + {"sub": ' baseline="-25000"', "sup": ' baseline="30000"'}.get(r.baseline, "")
    attrs += {"all": ' cap="all"', "small": ' cap="small"'}.get(r.caps, "")
    font = "mono" if r.code else r.font
    face = {"heading": "+mj-lt", "body": "+mn-lt"}.get(font) or o.p.theme.fonts.get(font) or (font if font not in ("mono", "serif") else "")
    if face and not face.startswith("+") and face not in o.faces:
        o.faces.append(face)
    inner =fill(r.colour) + (f"<a:highlight>{colour(r.highlight)}</a:highlight>" if colour(r.highlight) else "") + (f'<a:latin typeface="{esc(face)}"/>' if face else "")
    if r.link.startswith("#") and r.link[1:] in ctx["ids"]:
        inner += f'<a:hlinkClick r:id="{o.rel(ctx["part"], REL + "slide", "slide" + str(ctx["ids"][r.link[1:]]) + ".xml")}" action="ppaction://hlinksldjump"'
        inner += (f' tooltip="{CROSSREF_TIPS[r.show]}"/>' if r.show in CROSSREF_TIPS else "/>")
    elif r.link and not r.link.startswith("#"):
        inner += f'<a:hlinkClick r:id="{o.rel(ctx["part"], REL + "hyperlink", r.link, True)}"/>'
    rpr = f"<a:rPr{attrs}>{inner}</a:rPr>" if inner else f"<a:rPr{attrs}/>"
    if r.text == "\n":
        return f"<a:br>{rpr}</a:br>"
    if tag == "fld":
        return f'<a:fld id="{guid("slidenum")}" type="slidenum">{rpr}<a:t>{esc(r.text)}</a:t></a:fld>'
    return f"<a:r>{rpr}<a:t>{esc(r.text)}</a:t></a:r>"


def para_xml(o, para, base, ctx, first=False, bullets=True):
    """One paragraph: its level, its bullet or number (or none), its alignment, then its runs."""
    size = base or o.p.theme.sizes.get("base", 32)
    attrs = ""
    if para.level:
        attrs = f' marL="{emu(size * 1.1 * para.level + para.indent, o.scale)}" indent="{emu(para.first - size * 0.9, o.scale)}" lvl="{min(8, para.level - 1)}"'
    elif bullets or para.indent or para.first:
        attrs = f' marL="{emu(para.indent, o.scale)}" indent="{emu(para.first, o.scale)}"'
    attrs += {"left": ' algn="l"', "center": ' algn="ctr"', "right": ' algn="r"', "justify": ' algn="just"'}.get(para.align, "")
    # (Its own spacing; the box's usual space before a paragraph is in its lstStyle (body_xml), and none before the first,
    # which PowerPoint does not draw anyway. A line spacing of 100 % is 1.2 times the text size.)
    inner = f'<a:lnSpc><a:spcPct val="{int(round(para.line / 1.2 * 100000))}"/></a:lnSpc>' if para.line else ""
    inner += (f'<a:spcBef><a:spcPts val="{int(round(para.before * o.pt * 100))}"/></a:spcBef>' if para.before is not None
              else '<a:spcBef><a:spcPts val="0"/></a:spcBef>' if first else "")
    inner += f'<a:spcAft><a:spcPts val="{int(round(para.after * o.pt * 100))}"/></a:spcAft>' if para.after is not None else ""
    if bullets and para.list and para.mark != "none" and colour(para.mark_colour):  # (its mark's colour as the slide draws it; none: its words')
        inner += f"<a:buClr>{colour(para.mark_colour)}</a:buClr>"
    if bullets:
        if para.list and para.mark == "none":  # (an item of the list without a mark: in its place, as PowerPoint's None)
            inner += "<a:buNone/>"
        elif para.list == "number":
            kind = NUMBERS.get(para.mark, "arabicPeriod")
            inner += f'<a:buFont typeface="+mj-lt"/><a:buAutoNum type="{kind}"{f" startAt={chr(34)}{para.start}{chr(34)}" if para.start != 1 else ""}/>'
        elif para.list == "bullet":
            inner += '<a:buFont typeface="Arial"/><a:buChar char="' + escape(para.mark or ("•" if para.level < 2 else "–"), {chr(34): "&quot;"}) + '"/>'
        else:
            inner += "<a:buNone/>"
    ppr = f"<a:pPr{attrs}>{inner}</a:pPr>" if attrs or inner else ""
    end = f'<a:endParaRPr lang="en-US" sz="{int(round(size * o.pt * 100))}"/>' if base else ""
    return f"<a:p>{ppr}{runs_xml(o, para, base, ctx)}{end}</a:p>"


def runs_xml(o, para, base, ctx):
    """A paragraph's runs. While ctx["omml"] (a box's mc:Choice), each equation in them is PowerPoint's own (a14:m, an
    m:oMathPara when it is the paragraph's only content and a line of its own); one omml cannot write stays TeX text (ctx["kept"])."""
    if not ctx.get("omml"):
        return "".join(run_xml(o, r, base, ctx) for r in para.runs)
    alone = model.EQUATION.fullmatch("".join(r.text for r in para.runs).strip())
    out = ""
    for r in para.runs:
        at, size = 0, r.size or base
        look = f'<a:rPr lang="en-US"{f" sz={chr(34)}{max(100, int(round(size * o.pt * 100)))}{chr(34)}" if size else ""} b="{int(r.bold)}" i="{{}}">{fill(r.colour)}<a:latin typeface="Cambria Math"/></a:rPr>'
        for m in model.EQUATION.finditer(r.text):
            tex = next(g for g in m.groups() if g is not None)
            made = omml.to_omml(tex, bool(alone) and m[0][:2] in ("\\[", "$$"), lambda italic: look.format(int(italic)))
            if made is None:
                ctx["kept"].append(m[0])
                continue
            before = r.text[at:m.start()]
            out += run_xml(o, replace(r, text=before), base, ctx) if before and not (alone and before.isspace()) else ""
            out += f"<a14:m>{made}</a14:m>"
            at = m.end()
        rest = r.text[at:]
        out += run_xml(o, replace(r, text=rest), base, ctx) if (rest or not at) and not (alone and at and rest.isspace()) else ""
    return out


def with_equations(o, b, ctx, write):
    """A box written by write(), twice when it holds an equation, as PowerPoint writes one: in mc:Choice with its equations
    PowerPoint's own (a14:m), in mc:Fallback for apps without them the box's picture (Box.drawn) or, without one, the
    box with them as TeX text; the same shape id in both."""
    if not any(model.EQUATION.search(r.text) for para in b.paragraphs for r in para.runs):
        return write()
    n = ctx["n"]
    # (With a picture of it as a browser drew it, the plain form is that picture, as PowerPoint's own is: a program that
    # shows no a14:m shows the equation as drawn, not its TeX.)
    tex = " ".join("".join(r.text for r in para.runs).strip() for para in b.paragraphs)
    if b.drawn:
        pictures = "".join(picture_xml(o, replace(d, alt=tex, hidden=b.hidden, name=b.name), ctx) for d in b.drawn)
        plain = pictures if len(b.drawn) == 1 else group_open(o, ctx, b.drawn) + pictures + "</p:grpSp>"
    else:
        plain = write()
    after, ctx["n"], ctx["omml"] = ctx["n"], n, True
    try:
        rich = write()
    finally:
        ctx["omml"] = False
    ctx["n"] = max(ctx["n"], after)  # (the pictures may take more ids than the box: none used twice)
    return plain if rich == plain else (f'<mc:AlternateContent xmlns:mc="{MC}"><mc:Choice xmlns:a14="{A14}" Requires="a14">{rich}</mc:Choice>'
                                         f"<mc:Fallback>{plain}</mc:Fallback></mc:AlternateContent>")


def body_xml(o, b, ctx, tag="p:txBody", bullets=True, anchor=None, fit=None):
    """A box's text: bodyPr (insets, anchor, how it fits), then its paragraphs (one empty one at least)."""
    pad, side = emu(b.pad, o.scale), emu(b.pad * 1.75, o.scale)  # (the tool's padding is wider at the sides, as deck.css's --pad-*)
    v = {"middle": "ctr", "bottom": "b", "top": "t"}.get(anchor or b.valign, "t")
    fit = fit or {"": "<a:spAutoFit/>", "fixed": "<a:noAutofit/>", "shrink": "<a:normAutofit/>"}.get(b.fit, "<a:noAutofit/>")
    paras = "".join(para_xml(o, para, b.size, ctx, k == 0, bullets) for k, para in enumerate(b.paragraphs)) or "<a:p/>"
    # (The frame's words are one line each, as drawn; so are a shape's, which the tool breaks only where its text says,
    # and which stay whole and centred even where the shape's own text area is narrower, as in a heart.)
    wrap = "none" if ctx.get("frame") or b.kind == "shape" else "square"
    if b.kind == "shape":  # (nor does a shape grow to its words: LibreOffice would break them to keep it its size)
        pad, side, fit = 0, 0, "<a:noAutofit/>"
    usual = f'<a:spcBef><a:spcPts val="{int((b.size or o.p.theme.sizes.get("base", 32)) * o.pt * 40)}"/></a:spcBef>'  # (the space before a paragraph, as the tool's: its own in para_xml)
    styles = "<a:lstStyle>" + "".join(f"<a:lvl{k}pPr>{usual}</a:lvl{k}pPr>" for k in range(1, 10)) + "</a:lstStyle>"
    # (the way its lines run, and its columns 1 em apart: the text box's own)
    vert = f' vert="{VERTS[b.direction]}"' if b.direction in VERTS else ""
    cols = f' numCol="{b.text_columns}" spcCol="{emu(b.size or o.p.theme.sizes.get("base", 32), o.scale)}"' if b.text_columns in (2, 3) else ""
    return f'<{tag}><a:bodyPr{vert} wrap="{wrap}" lIns="{side}" tIns="{pad}" rIns="{side}" bIns="{pad}"{cols} anchor="{v}" rtlCol="0">{fit}</a:bodyPr>{styles}{paras}</{tag}>'


# ---------------------------------------------------------------- shapes on a slide

def xfrm(o, b, tag="a:xfrm", x=None, y=None, w=None, h=None):
    x, y, w, h = (b.x if x is None else x), (b.y if y is None else y), (b.w if w is None else w), (b.h if h is None else h)
    attrs = (f' rot="{int(round(b.rotation * 60000)) % 21600000}"' if b.rotation else "") + (' flipH="1"' if "h" in b.flip else "") + (' flipV="1"' if "v" in b.flip else "")
    return f'<{tag}{attrs}><a:off x="{emu(x, o.scale)}" y="{emu(y, o.scale)}"/><a:ext cx="{max(1, emu(w, o.scale))}" cy="{max(1, emu(h, o.scale))}"/></{tag}>'


def line_xml(o, b, default="accent"):
    """A box's outline (a:ln): width, colour, dash."""
    if (b.outline or default) == "none" or (not b.outline and not default):
        return "<a:ln><a:noFill/></a:ln>"
    dash = {"dash": '<a:prstDash val="dash"/>', "dot": '<a:prstDash val="sysDot"/>'}.get(b.dash, "")
    return f'<a:ln w="{emu(b.outline_width or 1, o.scale)}"{" cmpd=" + chr(34) + "dbl" + chr(34) if b.dash == "double" else ""}>{fill(b.outline, default)}{dash}</a:ln>'


def gradient_xml(b):
    """A shape's gradient (Box.gradient) as a:gradFill: its stops, straight at its angle (CSS's, PowerPoint's ang is 90°
    less) or from the middle out; "" for none."""
    stops = [(pos, colour(c)) for pos, c in b.gradient if colour(c)]
    if len(stops) < 2:
        return ""
    way = ('<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' if b.radial
           else f'<a:lin ang="{int(round((b.angle - 90) % 360 * 60000))}" scaled="0"/>')
    return f'<a:gradFill rotWithShape="1"><a:gsLst>{"".join(f"<a:gs pos={chr(34)}{int(round(pos * 100000))}{chr(34)}>{c}</a:gs>" for pos, c in stops)}</a:gsLst>{way}</a:gradFill>'


def effect_xml(o, b):
    """A box's shadow and soft edges (Box.shadow, soft_edge) as a:effectLst, "" for neither."""
    inner = ""
    if b.shadow and colour(b.shadow[3]):
        x, y, blur, c, alpha = b.shadow
        shade = colour(c).replace("/>", f'><a:alpha val="{int(round(alpha * 100000))}"/></a:{"schemeClr" if c in SCHEME else "srgbClr"}>') if alpha < 1 else colour(c)
        inner += (f'<a:outerShdw blurRad="{emu(blur, o.scale)}" dist="{emu(math.hypot(x, y), o.scale)}" dir="{int(round(math.degrees(math.atan2(y, x)) % 360 * 60000))}"'
                  f' algn="ctr" rotWithShape="0">{shade}</a:outerShdw>')
    if b.soft_edge:
        inner += f'<a:softEdge rad="{emu(b.soft_edge, o.scale)}"/>'
    return f"<a:effectLst>{inner}</a:effectLst>" if inner else ""


def nv(ctx, b, kind, ph="", extra="", alt="", click=""):
    ctx["n"] += 1
    name = esc(b.name or f"{b.kind.title()} {ctx['n']}")
    hidden = ' hidden="1"' if b.hidden else ""
    descr = f' descr="{esc(alt)}"' if alt else ""
    attrs = f'id="{ctx["n"]}" name="{name}"{descr}{hidden}'
    return f'<p:nv{kind}Pr>{f"<p:cNvPr {attrs}>{click}</p:cNvPr>" if click else f"<p:cNvPr {attrs}/>"}{extra}<p:nvPr>{ph}</p:nvPr></p:nv{kind}Pr>'


def placeholder(ctx, b):
    """The <p:ph> of a box the layout has a place for, "" for one placed by hand."""
    slots = ctx["slots"]
    if not b.role or b.area not in slots:
        return ""
    kind, idx = slots[b.area]
    if b.role == "picture" and kind != "pic" or b.role != "picture" and kind == "pic":
        return ""
    return '<p:ph type="title"/>' if kind == "title" else f'<p:ph type="{kind}" idx="{idx}"/>'


def freeform_xml(b):
    """A freeform shape's outline (Box.path, fractions of its box) as a:custGeom, one path of 100000 × 100000."""
    pt = lambda x, y: f'<a:pt x="{round(x * 100000)}" y="{round(y * 100000)}"/>'  # noqa: E731
    tags = {"M": "moveTo", "L": "lnTo", "C": "cubicBezTo", "Q": "quadBezTo"}
    steps = "".join("<a:close/>" if c == "Z" else f"<a:{tags[c]}>" + "".join(pt(*args[k:k + 2]) for k in range(0, len(args), 2)) + f"</a:{tags[c]}>" for c, args in b.path)
    return ('<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/>'
            f'<a:pathLst><a:path w="100000" h="100000">{steps}</a:path></a:pathLst></a:custGeom>')


def sp_xml(o, b, ctx, geometry="rect", adjust="", default_outline="", ph="", tx=True, fill_default=""):
    nvsp = nv(ctx, b, "Sp", ph, "<p:cNvSpPr/>" if ph or b.kind == "shape" else '<p:cNvSpPr txBox="1"/>')  # (every text box marked, filled or not)
    painted = (picture_fill_xml(o, b, ctx) or gradient_xml(b) if b.kind == "shape" else "") or fill(b.fill, fill_default) or ("" if ph else "<a:noFill/>")
    outline = freeform_xml(b) if b.kind == "shape" and b.shape == "path" and b.path else f'<a:prstGeom prst="{geometry}"><a:avLst>{adjust}</a:avLst></a:prstGeom>'
    sppr = xfrm(o, b) + outline + painted
    sppr += line_xml(o, b, default_outline) if (b.outline or default_outline or not ph) else ""
    sppr += effect_xml(o, b)
    text = body_xml(o, b, ctx) if tx else ""
    return f"<p:sp>{nvsp}<p:spPr>{sppr}</p:spPr>{text}</p:sp>"


def blip_xml(o, m, ctx):
    """A picture of the slide (Media) as a:blip, the file in ppt/media/ (an SVG beside a grey stand-in, as PowerPoint
    keeps one); "" for a kind PowerPoint does not show."""
    ext = SHOWN.get(m.content_type)
    if not ext:
        return ""
    blip_ext = ""
    if ext == "svg":
        svg = o.rel(ctx["part"], REL + "image", "../" + o.medium(m.data, "svg"))
        target = o.medium(grey_png(), "png")
        blip_ext = f'<a:extLst><a:ext uri="{{96DAC541-7B7A-43D3-8B79-37D633B846F1}}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="{svg}"/></a:ext></a:extLst>'
        o.odd.setdefault("svg", []).append(ctx["sn"])
    else:
        target = o.medium(m.data, ext)
        if ext in ("webp", "avif"):
            o.odd.setdefault(ext, []).append(ctx["sn"])
    rid = o.rel(ctx["part"], REL + "image", "../" + target)
    return f'<a:blip r:embed="{rid}">{blip_ext}</a:blip>'


def picture_fill_xml(o, b, ctx):
    """A shape's picture fill (Box.picture) as a:blipFill: stretched to the shape's box, the picture first cut to the
    box's proportions (srcRect, model.cover_crop), so that it covers the box with its middle and is not squeezed; ""
    for none, or one PowerPoint does not show (the shape keeps its colour, said)."""
    m = b.picture
    if not m or not m.data:
        return ""
    blip = blip_xml(o, m, ctx)
    if not blip:
        o.p.said(ctx["sn"], f"Slide {ctx['sn']}: the picture {m.name} filling a shape is of a kind PowerPoint does not show: the shape keeps its colour.")
        return ""
    cut = model.cover_crop(common.picture_size(m.data, m.content_type), b.w, b.h)
    crop = '<a:srcRect t="{}" r="{}" b="{}" l="{}"/>'.format(*(int(round(v * 100000)) for v in cut)) if any(cut) else ""
    return f'<a:blipFill dpi="0" rotWithShape="1">{blip}{crop}<a:stretch><a:fillRect/></a:stretch></a:blipFill>'


def picture_xml(o, b, ctx, ph=""):
    m = b.media
    blip = blip_xml(o, m, ctx)
    if not blip:
        o.p.said(ctx["sn"], f"Slide {ctx['sn']}: the picture {m.name} is of a kind PowerPoint does not show, so it is left out.")
        return ""
    crop = b.crop and '<a:srcRect t="{}" r="{}" b="{}" l="{}"/>'.format(*(int(round(v * 100000)) for v in b.crop)) or ""
    nvpic = nv(ctx, b, "Pic", ph, '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>', b.alt)
    # (Rounded corners, Box.radius, as PowerPoint rounds a picture: its outline a rounded rectangle; pptx_in reads it back.)
    geometry = f'<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val {int(min(50000, b.radius / max(1, min(b.w, b.h)) * 100000))}"/></a:avLst></a:prstGeom>' \
        if b.radius > 0 else '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
    return (f'<p:pic>{nvpic}<p:blipFill>{blip}{crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill>'
            f'<p:spPr>{xfrm(o, b)}{geometry}{effect_xml(o, b)}</p:spPr></p:pic>')


def media_xml(o, b, ctx):
    """A video or a sound of the slide's folder inside the file, as PowerPoint embeds one: a picture (its still,
    a plain dark one) with the file twice related (videoFile/audioFile, and the p14:media extension), played by a click.
    A YouTube video as PowerPoint's online video (Insert → Online Video): the still with videoFile linking the video's
    embed address (its start kept), outside the file."""
    kind = "video" if b.kind == "video" else "audio"
    online = common.youtube(b.media.url) if kind == "video" and not b.media.data else None
    if online:
        link = o.rel(ctx["part"], REL + "video", f"https://www.youtube.com/embed/{online[0]}" + (f"?start={online[1]}" if online[1] else ""), True)
        held = f'<a:videoFile r:link="{link}"/>'
    else:
        ext = b.media.name.rsplit(".", 1)[-1].lower() if "." in b.media.name else "bin"
        target = "../" + o.medium(b.media.data, ext, b.media.content_type or "application/octet-stream")
        embed = o.rel(ctx["part"], "http://schemas.microsoft.com/office/2007/relationships/media", target)
        link = o.rel(ctx["part"], REL + kind, target)
        held = (f'<a:{kind}File r:link="{link}"/><p:extLst><p:ext uri="{{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}}">'
                f'<p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="{embed}"/></p:ext></p:extLst>')
    poster = b.poster if kind == "video" and b.poster and b.poster.data and SHOWN.get(b.poster.content_type) in ("png", "jpeg", "gif") else None
    still = o.rel(ctx["part"], REL + "image", "../" + (o.medium(poster.data, SHOWN[poster.content_type]) if poster else o.medium(grey_png(b"\x20\x22\x26"), "png")))
    named = replace(b, name=b.name or ("Online Media" if online else ""))
    nvpic = nv(ctx, named, "Pic", held, f'<p:cNvPicPr><a:picLocks{" noRot=" + chr(34) + "1" + chr(34) if online else ""} noChangeAspect="1"/></p:cNvPicPr>', b.alt,
               '<a:hlinkClick r:id="" action="ppaction://media"/>')
    if online:
        o.p.said(ctx["sn"], f"Slide {ctx['sn']}: the YouTube video is PowerPoint's online video, played from YouTube"
                 + ("" if poster else "; before it plays it shows a plain dark picture") + ".")
    elif not poster:
        o.p.said(ctx["sn"], f"Slide {ctx['sn']}: the {'video' if kind == 'video' else 'sound'} is inside the file; before it plays it shows a plain dark picture.")
    return (f'<p:pic>{nvpic}<p:blipFill><a:blip r:embed="{still}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'
            f'<p:spPr>{xfrm(o, b)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>')


def connector_xml(o, b, ctx):
    """A line or an arrow: a connector from its first end to its second, arrowheads as PowerPoint's."""
    x1, y1, x2, y2 = b.ends
    flip = ("h" if x2 < x1 else "") + ("v" if y2 < y1 else "")
    at = model.Box(b.kind, *model.extent(b), b.rotation, flip, name=b.name, hidden=b.hidden)
    heads = ('<a:headEnd type="triangle"/>' if b.heads in ("start", "both") else "") + ('<a:tailEnd type="triangle"/>' if b.heads in ("end", "both") else "")
    dash = {"dash": '<a:prstDash val="dash"/>', "dot": '<a:prstDash val="sysDot"/>'}.get(b.dash, "")
    ln = f'<a:ln w="{emu(b.outline_width or 4, o.scale)}">{fill(b.outline, "text")}{dash}<a:round/>{heads}</a:ln>'
    joined = "".join(f'<a:{tag} ref="{esc(end)}"/>' for tag, end in (("stCxn", b.from_on), ("endCxn", b.to_on)) if end)  # (settled by write once every shape has its id)
    out = (f'<p:cxnSp>{nv(ctx, at, "CxnSp", "", f"<p:cNvCxnSpPr>{joined}</p:cNvCxnSpPr>" if joined else "<p:cNvCxnSpPr/>")}<p:spPr>{xfrm(o, at)}<a:prstGeom prst="{"bentConnector3" if b.elbow else "line"}">'
           f'<a:avLst/></a:prstGeom><a:noFill/>{ln}</p:spPr></p:cxnSp>')
    if b.paragraphs:  # words on a line: a box of their own at its middle
        words = model.Box("text", (x1 + x2) / 2 - 150, (y1 + y2) / 2 - b.size * 0.8, 300, b.size * 1.6, paragraphs=b.paragraphs, size=b.size, fill="background", valign="middle", fit="fixed")
        out += sp_xml(o, words, ctx)
        o.p.said(ctx["sn"], f"Slide {ctx['sn']}: the words on a line are a text box over its middle.")
    return out


def cell_line(o, side, colour_, width, dash):
    """One side of a cell (a:lnL, lnR, lnT, lnB): its colour, width (px) and dash; none drawn for "none" or no width."""
    if colour_ == "none" or not colour(colour_) or not width:
        return f'<a:{side} w="0"><a:noFill/></a:{side}>'
    dashed = {"dash": '<a:prstDash val="dash"/>', "dot": '<a:prstDash val="sysDot"/>'}.get(dash, "")
    return f'<a:{side} w="{emu(width, o.scale)}"' + (' cmpd="dbl"' if dash == "double" else "") + f">{fill(colour_)}{dashed}</a:{side}>"


def table_style(o, b, header):
    """The id of the table style a table is drawn with: where a browser drew it (Cell.edges, drawn_fill, drawn_colour), a
    style of the file's own made from that look (the header row, the bands, the whole table: their fill, text colour and
    lines, each the one most cells share), named in DRAWN_STYLES; else PowerPoint's built-in one for the look. A plain
    table with a header row has one of its own too: PowerPoint's built-in plain style draws no header row."""
    rows = [[c for c in row if not c.covered] for row in b.rows or []]
    if not any(c.edges for row in rows for c in row) and not (b.plain and header):
        return TABLE_STYLES["plain" if b.plain else "theme"]

    def most(values):
        values = [v for v in values if v is not None]
        return max(set(values), key=values.count) if values else None

    def edge(cells, side):  # (the line most of these cells were drawn with on that side, their own lines left out)
        return most(tuple(c.edges[side]) for c in cells if c.edges and side in c.edges and side not in model.cell_lines(c))

    def ln(line):
        if not line or not line[1] or not colour(line[0]):
            return "<a:ln><a:noFill/></a:ln>"
        dashed = {"dash": '<a:prstDash val="dash"/>', "dot": '<a:prstDash val="sysDot"/>'}.get(line[2], "")
        return f'<a:ln w="{emu(line[1], o.scale)}"' + (' cmpd="dbl"' if line[2] == "double" else "") + f">{fill(line[0])}{dashed}</a:ln>"

    def part(tag, cells, borders, bold=False):
        shade = most(c.drawn_fill for c in cells if not c.fill and c.edges)
        ink = most(c.drawn_colour for c in cells if c.drawn_colour)
        txt = f'<a:tcTxStyle{" b=" + chr(34) + "on" + chr(34) if bold else ""}>{colour(ink or "")}</a:tcTxStyle>' if ink or bold else ""
        bdr = "".join(f"<a:{side}>{ln(line)}</a:{side}>" for side, line in borders)
        return f'<a:{tag}>{txt}<a:tcStyle>{"<a:tcBdr>" + bdr + "</a:tcBdr>" if bdr else ""}<a:fill>{fill(shade) or "<a:noFill/>"}</a:fill></a:tcStyle></a:{tag}>'

    top, body = (rows[:1], rows[1:]) if header else ([], rows)
    cells = [c for row in rows for c in row]
    inner = [c for row in rows[:-1] for c in row]
    whole = [("left", edge([row[0] for row in rows if row], "left")), ("right", edge([row[-1] for row in rows if row], "right")),
             ("top", edge(rows[0] if rows else [], "top")), ("bottom", edge(rows[-1] if rows else [], "bottom")),
             ("insideH", edge([c for row in body[:-1] for c in row] or inner, "bottom")),
             ("insideV", edge([c for row in rows for c in row[:-1]], "right"))]
    banded = b.bands and not b.plain and len(body) > 1
    xml = part("wholeTbl", [c for k, row in enumerate(body) for c in row if not banded or k % 2] or cells, whole)
    if banded:
        xml += part("band1H", [c for row in body[0::2] for c in row], [])
    if top:
        xml += part("firstRow", top[0], [("bottom", edge(top[0], "bottom"))], bold=True)
    name = DRAWN_STYLES["plain" if b.plain else "theme"]
    sid = guid("table style", name, xml)
    o.table_styles[sid] = f'<a:tblStyle styleId="{sid}" styleName="{esc(name)}">{xml}</a:tblStyle>'
    return sid


def table_xml(o, b, ctx):
    rows = b.rows or []
    cols = max((len(r) for r in rows), default=1)
    merged, origin = {}, {}  # (r, c) → "h", "v" or "hv": which merge covers it; the merged cell covering it
    for r, row in enumerate(rows):
        for c, cell in enumerate(row):
            for dr in range(cell.rowspan if not cell.covered else 1):
                for dc in range(cell.colspan if not cell.covered else 1):
                    if dr or dc:
                        merged[(r + dr, c + dc)] = ("v" if dr else "") + ("h" if dc else "")
                        origin[(r + dr, c + dc)] = cell
    out = []
    header = bool(rows) and all(c.header or c.covered for c in rows[0])
    for r, row in enumerate(rows):
        cells = []
        here = {**ctx, "header": True} if header and r == 0 else ctx  # (its style draws the header bold: a word not bold says b="0")
        for c, cell in enumerate(row):
            how = merged.get((r, c), "")
            if cell.covered and (r, c) in origin:  # (a covered cell is drawn as the merged cell's part: its own lines and fill)
                mine = origin[(r, c)]
                cell = replace(cell, fill=cell.fill or mine.fill, border=mine.border, border_width=mine.border_width, border_dash=mine.border_dash, sides=mine.sides)
            attrs = (f' gridSpan="{cell.colspan}"' if cell.colspan > 1 else "") + (f' rowSpan="{cell.rowspan}"' if cell.rowspan > 1 else "")
            attrs += (' hMerge="1"' if "h" in how else "") + (' vMerge="1"' if "v" in how else "")
            look = model.Box("text", paragraphs=cell.paragraphs, size=b.size, valign=cell.valign or "top")
            own = model.cell_lines(cell)  # (its own line, all round or per side; none: no line; a side without one left to the table's look)
            line = "".join(cell_line(o, tag, own[side][0], own[side][1] or 1, own[side][2]) for tag, side in (("lnL", "left"), ("lnR", "right"), ("lnT", "top"), ("lnB", "bottom")) if side in own)
            # (the space inside it as the slide has it: marL … in its tcPr; none said, PowerPoint's own)
            margins = "".join(f' {k}="{emu(v, o.scale)}"' for k, v in zip(("marT", "marR", "marB", "marL"), cell.pad)) if cell.pad else ""
            pr = f'<a:tcPr{margins} anchor="{ {"middle": "ctr", "bottom": "b"}.get(cell.valign, "t")}">{line}{fill(cell.fill)}</a:tcPr>'
            cells.append(f"<a:tc{attrs}>{body_xml(o, look, here, 'a:txBody', False, fit='<a:noAutofit/>')}{pr}</a:tc>")
        tall = b.h * b.heights[r] if b.heights and len(b.heights) == len(rows) else b.h / max(1, len(rows))  # (its own height where the model has the rows', else an even share)
        out.append(f'<a:tr h="{emu(tall, o.scale)}">{"".join(cells)}</a:tr>')
    shares = b.columns if b.columns and len(b.columns) == cols else [1 / cols] * cols
    grid = "".join(f'<a:gridCol w="{emu(b.w * share, o.scale)}"/>' for share in shares)
    return (f'<p:graphicFrame>{nv(ctx, b, "GraphicFrame", "", "<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp=" + chr(34) + "1" + chr(34) + "/></p:cNvGraphicFramePr>")}'
            f'{xfrm(o, b, "p:xfrm")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">'
            f'<a:tbl><a:tblPr firstRow="{int(header)}" bandRow="{int(b.bands and not b.plain)}"><a:tableStyleId>{table_style(o, b, header)}</a:tableStyleId></a:tblPr>'
            f'<a:tblGrid>{grid}</a:tblGrid>{"".join(out)}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>')


def workbook(ch):
    """A chart's numbers as the smallest .xlsx PowerPoint opens for Edit Data (standard library only: the first column the
    categories, the first row the series' names; strings inline, no styles), its zip's times fixed so a file is the same each time."""
    def cell(ref, v):
        if v is None or v == "":
            return ""
        if isinstance(v, (int, float)):
            return f'<c r="{ref}"><v>{v:.15g}</v></c>'
        return f'<c r="{ref}" t="inlineStr"><is><t>{esc(v)}</t></is></c>'
    rows = [[""] + [name for name, _ in ch.series]] + [[c] + [v[i] if i < len(v) else None for _, v in ch.series] for i, c in enumerate(ch.categories)]
    sheet = ('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
             + "".join(f'<row r="{r + 1}">' + "".join(cell(f"{column(k)}{r + 1}", v) for k, v in enumerate(row)) + "</row>" for r, row in enumerate(rows))
             + "</sheetData></worksheet>")
    main = "application/vnd.openxmlformats-officedocument.spreadsheetml."
    files = {"[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
             f'<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="{main}sheet.main+xml"/>'
             f'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="{main}worksheet+xml"/></Types>',
             "_rels/.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}officeDocument" Target="xl/workbook.xml"/></Relationships>',
             "xl/workbook.xml": f'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="{R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
             "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
             "xl/worksheets/sheet1.xml": sheet}
    held = io.BytesIO()
    with zipfile.ZipFile(held, "w", zipfile.ZIP_DEFLATED) as z:
        for name, xml in files.items():
            z.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), DECL + xml, zipfile.ZIP_DEFLATED)
    return held.getvalue()


def column(k):
    """A spreadsheet's column letters for index k (0: A, 26: AA)."""
    return (column(k // 26 - 1) if k >= 26 else "") + chr(65 + k % 26)


CHART_COLOURS = tuple(f'<a:schemeClr val="{c}"/>' for c in ("accent1", "accent4", "accent3", "accent2", "tx2")) + (
    '<a:schemeClr val="accent5"><a:lumMod val="45000"/><a:lumOff val="55000"/></a:schemeClr>',)  # the series' colours, as the viewer's --chart-1 … 6 (accent, ok, alert, muted, heading, a pale accent)
C_NS = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + R + '"'


def chart_part(o, ch, book):
    """The chart part (c:chartSpace) of model.Chart `ch`: its kind, its series with the values kept with them (what a
    reader shows without the workbook), its title, axes and legend; `book`: the relationship to its workbook."""
    n = len(ch.categories)
    turn = ' rot="-5400000" vert="horz"'
    title = lambda text, turned=False: (f'<c:title><c:tx><c:rich><a:bodyPr{turn if turned else ""}/><a:lstStyle/>'  # noqa: E731
                                        f'<a:p><a:r><a:t>{esc(text)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>') if text else ""
    strs = lambda f, values: f'<c:strRef><c:f>{f}</c:f><c:strCache><c:ptCount val="{len(values)}"/>' + "".join(f'<c:pt idx="{i}"><c:v>{esc(v)}</c:v></c:pt>' for i, v in enumerate(values)) + "</c:strCache></c:strRef>"  # noqa: E731
    paint = lambda k: f'<c:spPr><a:solidFill>{CHART_COLOURS[k % len(CHART_COLOURS)]}</a:solidFill></c:spPr>'  # noqa: E731
    line = lambda k: f'<c:spPr><a:ln w="38100" cap="rnd"><a:solidFill>{CHART_COLOURS[k % len(CHART_COLOURS)]}</a:solidFill><a:round/></a:ln></c:spPr>'  # noqa: E731
    cat = f"<c:cat>{strs(f'Sheet1!$A$2:$A${n + 1}', ch.categories)}</c:cat>"
    series = ch.series[:1] if ch.kind == "pie" else ch.series
    sers = ""
    for k, (name, values) in enumerate(series):
        col = column(k + 1)
        nums = (f"<c:val><c:numRef><c:f>Sheet1!${col}$2:${col}${n + 1}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val=\"{n}\"/>"
                + "".join(f'<c:pt idx="{i}"><c:v>{v:.15g}</c:v></c:pt>' for i, v in enumerate(values[:n]) if v is not None) + "</c:numCache></c:numRef></c:val>")
        head = f'<c:idx val="{k}"/><c:order val="{k}"/><c:tx>{strs(f"Sheet1!${col}$1", [name])}</c:tx>'
        if ch.kind == "line":
            sers += f'<c:ser>{head}{line(k)}<c:marker><c:symbol val="circle"/><c:size val="7"/>{paint(k)}</c:marker>{cat}{nums}<c:smooth val="0"/></c:ser>'
        elif ch.kind == "pie":
            points = "".join(f'<c:dPt><c:idx val="{i}"/><c:bubble3D val="0"/>{paint(i)}</c:dPt>' for i in range(n))
            sers += f"<c:ser>{head}{points}{cat}{nums}</c:ser>"
        else:
            sers += f'<c:ser>{head}{paint(k)}<c:invertIfNegative val="0"/>{cat}{nums}</c:ser>'
    axes = ('<c:axId val="500000001"/><c:axId val="500000002"/>', '<c:catAx><c:axId val="500000001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>'
            f'{title(ch.x)}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="500000002"/>'
            '<c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>'
            '<c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/>'
            f'{title(ch.y, True)}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>'
            '<c:crossAx val="500000001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>')
    if ch.kind == "line":
        plot = f'<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>{sers}<c:marker val="1"/>{axes[0]}</c:lineChart>{axes[1]}'
    elif ch.kind == "pie":
        plot = f'<c:pieChart><c:varyColors val="1"/>{sers}<c:firstSliceAng val="0"/></c:pieChart>'
    else:
        stacked = ch.kind == "stacked"
        overlap = '<c:overlap val="100"/>' if stacked else ""
        plot = (f'<c:barChart><c:barDir val="col"/><c:grouping val="{"stacked" if stacked else "clustered"}"/><c:varyColors val="0"/>{sers}<c:gapWidth val="60"/>'
                f'{overlap}{axes[0]}</c:barChart>{axes[1]}')
    legend = f'<c:legend><c:legendPos val="{"r" if ch.kind == "pie" else "t"}"/><c:overlay val="0"/></c:legend>' if len(series) > 1 or ch.kind == "pie" else ""  # (where the viewer has it)
    size = int(round(18 * o.pt * 100))  # (the viewer's 18 px labels)
    return (f'<c:chartSpace {C_NS}><c:roundedCorners val="0"/><c:chart>{title(ch.title)}<c:autoTitleDeleted val="{0 if ch.title else 1}"/><c:plotArea><c:layout/>{plot}</c:plotArea>'
            f'{legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>'
            f'<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="{size}"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>'
            f'<c:externalData r:id="{book}"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>')


def chart_xml(o, b, ctx):
    """A chart as PowerPoint's own: a graphicFrame naming a chart part, which keeps its values and its workbook."""
    o.charts += 1
    part = f"ppt/charts/chart{o.charts}.xml"
    rid = o.rel(ctx["part"], REL + "chart", f"../charts/chart{o.charts}.xml")
    book = o.rel(part, REL + "package", "../" + o.medium(workbook(b.chart), "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
    o.part(part, chart_part(o, b.chart, book), "application/vnd.openxmlformats-officedocument.drawingml.chart+xml")
    if b.chart.kind == "pie" and len(b.chart.series) > 1:
        o.p.said(ctx["sn"], f"Slide {ctx['sn']}: a pie chart holds its first series; the others stay in its workbook only.")
    return (f'<p:graphicFrame>{nv(ctx, b, "GraphicFrame", "", "<p:cNvGraphicFramePr/>")}{xfrm(o, b, "p:xfrm")}'
            f'<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart {C_NS} r:id="{rid}"/></a:graphicData></a:graphic></p:graphicFrame>')


def box_xml(o, b, ctx):
    """One box of a slide as its PowerPoint element."""
    ph, sn = placeholder(ctx, b), ctx["sn"]
    if b.kind == "chart" and b.chart:
        return chart_xml(o, b, ctx)
    if b.kind == "picture" and b.media:
        return picture_xml(o, b, ctx, ph)
    if b.kind == "line" and b.ends:
        return connector_xml(o, b, ctx)
    if b.kind == "table":
        return table_xml(o, b, ctx)
    if b.kind == "shape":
        prst, adjust, h = PRESET.get(b.shape), "", b.h
        if not prst and not (b.shape == "path" and b.path):
            o.p.said(sn, f"Slide {sn}: a shape of the kind {b.shape} is a rectangle.")
        if b.shape == "rounded" and min(b.w, b.h):
            adjust = f'<a:gd name="adj" fmla="val {int(min(50000, b.radius / min(b.w, b.h) * 100000))}"/>'
        if b.shape == "callout":  # the body is the top 72 %, the tail's point at (20 %, 100 %) of the tool's box
            b = replace(b, h=b.h * 0.72)
            adjust = '<a:gd name="adj1" fmla="val -30000"/><a:gd name="adj2" fmla="val 88889"/>'
        return with_equations(o, b, ctx, lambda: sp_xml(o, b, ctx, prst or "rect", adjust, "accent", fill_default="panel")) if h else ""
    if b.kind in ("video", "audio") and b.media and (b.media.data or b.kind == "video" and common.youtube(b.media.url)):
        return media_xml(o, b, ctx)
    if b.kind in ("video", "audio") and b.media:
        what = "video" if b.kind == "video" else "sound"
        target = b.media.url or b.media.name
        o.p.said(sn, f"Slide {sn}: the {what} is a link" + (" to the web." if b.media.url else f" to {b.media.name}, which is not inside the file: put it beside the .pptx."))
        words = [model.Paragraph([model.Run(f"▶ {b.alt or b.media.name}", colour="background", link=target, bold=True)], align="center")]
        return sp_xml(o, replace(b, kind="text", paragraphs=words, fill="text", valign="middle", fit="fixed", size=o.p.theme.sizes.get("base", 32)), ctx)
    if b.kind == "code":
        lines = b.paragraphs
        if not lines:
            o.p.said(sn, f"Slide {sn}: the code is plain monospace text, without its colours.")
            lines = [model.Paragraph([model.Run(line or " ", code=True)]) for line in b.code.split("\n")]
        return sp_xml(o, replace(b, kind="text", paragraphs=lines, pad=b.pad or b.size * 0.6, fit="fixed"), ctx)
    if b.block and b.paragraphs and b.kind in ("body", "text"):  # (a titled block: one text box on the panel, its title bold in the block's colour, its name saying the block)
        tone = {"alert": "alert", "example": "ok"}.get(b.block, "accent")
        head = replace(b.paragraphs[0], runs=[replace(r, bold=True, colour=r.colour or tone) for r in b.paragraphs[0].runs], list="", level=0)
        b, ph = replace(b, kind="text", role="", paragraphs=[head] + b.paragraphs[1:], fill=b.fill if b.fill not in ("", "none") else "panel",
                        name=BLOCK_NAMES[b.block] + (": " + b.name if b.name else "")), ""
    if b.contents and b.paragraphs:  # (a contents list: its words as made, a text box whose name says it, read back as one)
        b, ph = replace(b, kind="text", role="", name=CONTENTS_NAMES.get(b.contents, "Contents")), ""
    if b.kind in ("title", "body", "text", "maths"):
        return with_equations(o, b, ctx, lambda: text_xml(o, b, ctx, ph))
    return ""


def text_xml(o, b, ctx, ph):
    if ph:
        bullets = b.role != "title"
        text = body_xml(o, b, ctx, bullets=bullets, anchor=b.valign or ("middle" if b.role == "title" else "top"),
                        fit="<a:normAutofit/>" if b.fit == "shrink" else "<a:noAutofit/>")  # (its text shrunk to fit its place: PowerPoint's Shrink text on overflow)
        return f'<p:sp>{nv(ctx, b, "Sp", ph, "<p:cNvSpPr><a:spLocks noGrp=" + chr(34) + "1" + chr(34) + "/></p:cNvSpPr>")}<p:spPr>{xfrm(o, b)}</p:spPr>{text}</p:sp>'
    geometry = "roundRect" if b.radius else "rect"
    adjust = f'<a:gd name="adj" fmla="val {int(min(50000, b.radius / max(1, min(b.w, b.h)) * 100000))}"/>' if b.radius else ""
    return sp_xml(o, b, ctx, geometry, adjust, "")


# ---------------------------------------------------------------- the parts

def theme_xml(t, name):
    c = t.palette()
    scheme = [("dk1", "text"), ("lt1", "background"), ("dk2", "heading"), ("lt2", "panel"), ("accent1", "accent"), ("accent2", "muted"), ("accent3", "alert"),
              ("accent4", "ok"), ("accent5", "accent"), ("accent6", "muted"), ("hlink", "accent"), ("folHlink", "muted")]
    colours = "".join(f'<a:{k}><a:srgbClr val="{c[v][1:].upper()}"/></a:{k}>' for k, v in scheme)
    font = lambda kind, face: f'<a:{kind}><a:latin typeface="{esc(face)}"/><a:ea typeface=""/><a:cs typeface=""/></a:{kind}>'  # noqa: E731
    solid, three = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', range(3)
    return (f'<a:theme xmlns:a="{A}" name="{esc(name)}"><a:themeElements><a:clrScheme name="{esc(name)}">{colours}</a:clrScheme>'
            f'<a:fontScheme name="{esc(name)}">{font("majorFont", t.fonts.get("heading", "Arial"))}{font("minorFont", t.fonts.get("body", "Arial"))}</a:fontScheme>'
            f'<a:fmtScheme name="{esc(name)}"><a:fillStyleLst>{solid * 3}</a:fillStyleLst><a:lnStyleLst>'
            + "".join(f'<a:ln w="{6350 * (k + 1)}">{solid}</a:ln>' for k in three)
            + f'</a:lnStyleLst><a:effectStyleLst>{"<a:effectStyle><a:effectLst/></a:effectStyle>" * 3}</a:effectStyleLst><a:bgFillStyleLst>{solid * 3}</a:bgFillStyleLst></a:fmtScheme>'
            "</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>")


def frame_boxes(p):
    """The footer's three places at the slide's bottom, as the tool draws them (slide units)."""
    third = (p.width - 128 - 32) / 3
    return {slot: (64 + k * (third + 16), p.height - 40, third, 32) for k, slot in enumerate(("left", "center", "right"))}


def ph_sp(o, n, name, ph, at, anchor="t", text="<a:p/>"):
    x, y, w, h = at
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{n}" name="{esc(name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>{ph}</p:nvPr></p:nvSpPr>'
            f'<p:spPr><a:xfrm><a:off x="{emu(x, o.scale)}" y="{emu(y, o.scale)}"/><a:ext cx="{emu(w, o.scale)}" cy="{emu(h, o.scale)}"/></a:xfrm></p:spPr>'
            f'<p:txBody><a:bodyPr anchor="{anchor}"/><a:lstStyle/>{text}</p:txBody></p:sp>')


def tree(shapes):
    return ('<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/>'
            '<a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + shapes + "</p:spTree>")


def slots_of(layout):
    """{area name: (placeholder type, idx)} for a layout: the first heading-only area the title, picture areas pic, the rest body."""
    out, titled = {}, False
    for k, a in enumerate(layout.areas):
        if a.kinds == ["heading"] and not titled:
            out[a.name], titled = ("title", 0), True
        else:
            out[a.name] = ("pic" if set(a.kinds) <= {"picture", "video"} else "body", 13 + k)
    return out


def master_xml(o, layouts):
    t, frame = o.p.theme, frame_boxes(o.p)
    size = lambda px: int(round(px * o.pt * 100))  # noqa: E731
    title = ph_sp(o, 2, "Title", '<p:ph type="title"/>', (64, 36, o.p.width - 128, 96), "ctr")
    body = ph_sp(o, 3, "Text", '<p:ph type="body" idx="1"/>', (64, 148, o.p.width - 128, o.p.height - 184))
    foot = "".join(ph_sp(o, 4 + k, kind, f'<p:ph type="{kind}" sz="quarter" idx="{idx}"/>', frame[slot]) for k, (slot, kind, idx) in enumerate(FOOT))
    levels = "".join(f'<a:lvl{k}pPr marL="{emu(t.sizes.get("base", 32) * 1.1 * k, o.scale)}" indent="{-emu(t.sizes.get("base", 32) * 0.9, o.scale)}">'
                     f'<a:spcBef><a:spcPts val="{int(t.sizes.get("base", 32) * o.pt * 40)}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/>'
                     f'<a:defRPr sz="{size(t.sizes.get("base", 32))}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl{k}pPr>' for k in range(1, 10))
    ids = "".join(f'<p:sldLayoutId id="{2147483649 + k}" r:id="{o.rel("ppt/slideMasters/slideMaster1.xml", REL + "slideLayout", f"../slideLayouts/slideLayout{k + 1}.xml")}"/>' for k in range(len(layouts)))
    return (f'<p:sldMaster {NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>{tree(title + body + foot)}</p:cSld>'
            '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
            f'<p:sldLayoutIdLst>{ids}</p:sldLayoutIdLst><p:txStyles>'
            f'<p:titleStyle><a:lvl1pPr><a:buNone/><a:defRPr sz="{size(t.sizes.get("h2", 46))}" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>'
            f'<p:bodyStyle>{levels}</p:bodyStyle><p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:otherStyle></p:txStyles></p:sldMaster>')


def drawn_key(b):
    """What makes two frame boxes the same thing drawn (kind, place, look, words, picture)."""
    words = tuple((r.text, r.colour, r.size, r.bold) for para in b.paragraphs for r in para.runs)
    return (b.kind, b.name, b.group, *(round(v, 1) for v in (b.x, b.y, b.w, b.h)), b.shape, b.fill, b.outline, b.outline_width, b.radius, words,
            hashlib.sha256(b.media.data).hexdigest() if b.media else "")


def shared_frames(p):
    """{layout name: the frame boxes (Slide.frame, the footer's apart) drawn alike on every slide of that layout}: what goes
    on the PowerPoint layout rather than on each slide."""
    out = {}
    for name in p.layouts:
        mine = [s for s in p.slides if s.layout == name]
        keys = [{drawn_key(b) for b in s.frame if b.role != "footer"} for s in mine]
        common = set.intersection(*keys) if keys else set()
        out[name] = [b for b in mine[0].frame if b.role != "footer" and drawn_key(b) in common] if mine else []
        out[name] = [b for k, b in enumerate(out[name]) if drawn_key(b) not in {drawn_key(x) for x in out[name][:k]}]
    return out


def frame_xml(o, boxes, ctx):
    """Frame boxes (Slide.frame) as shapes, pictures and text boxes, each line of words unwrapped; the section bar's in one group."""
    out, ctx["frame"] = "", True
    try:
        for opens, b, closes in model.nesting(boxes):
            out += "".join(group_open(o, ctx, run) for run in opens)
            out += box_xml(o, b, ctx)
            out += "</p:grpSp>" * closes
    finally:
        ctx["frame"] = False
    return out


def layout_xml(o, layout, shared=(), part=""):
    shapes, frame = [], frame_boxes(o.p)
    for k, (name, (kind, idx)) in enumerate(slots_of(layout).items()):
        a = next(x for x in layout.areas if x.name == name)
        ph = '<p:ph type="title"/>' if kind == "title" else f'<p:ph type="{kind}" idx="{idx}"/>'
        shapes.append(ph_sp(o, 2 + k, "Title" if kind == "title" else f"Area {name}", ph, (a.x, a.y, a.w, a.h), "ctr" if kind == "title" else "t"))
    if layout.footer:
        shapes += [ph_sp(o, 40 + k, kind, f'<p:ph type="{kind}" sz="quarter" idx="{idx}"/>', frame[slot]) for k, (slot, kind, idx) in enumerate(FOOT)]
    if shared:  # (what the theme draws alike on every slide of the layout: its logo, a rule)
        shapes.append(frame_xml(o, list(shared), {"n": 60, "sn": 0, "part": part, "ids": {}, "slots": {}, "kept": []}))
    kind = {"title": ' type="title"', "section": ' type="secHead"', "columns": ' type="twoObj"'}.get(layout.kind, "")
    return (f'<p:sldLayout {NS}{kind} preserve="1" userDrawn="1"><p:cSld name="{esc(layout.label or layout.name)}">{tree("".join(shapes))}</p:cSld>'
            '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>')


def numbers(p):
    """Each slide's number as the tool's viewer counts (hidden slides not counted; a hidden one has the next one's) and the
    count of slides shown; whether PowerPoint's own slide number field, which counts every slide, says the same."""
    out, shown = {}, 0
    for n, s in enumerate(p.slides, 1):
        out[n] = shown + 1
        shown += 0 if s.hidden else 1
    return out, shown, not any(s.hidden for s in p.slides)


def footer_xml(o, s, ctx, total):
    """The slide's footer text in the footer's placeholders; {n} as PowerPoint's slide number field where it counts as the
    tool does (no hidden slide), else as the number written (ctx["number"], ctx["field"])."""
    out, frame = "", frame_boxes(o.p)
    drawn = {b.area: b for b in s.frame if b.role == "footer" and b.paragraphs and b.paragraphs[0].runs}  # (its look and place as drawn)
    for slot, kind, idx in FOOT:
        text = s.footer.get(slot, "")
        if not text.strip():
            continue
        pieces = text.replace("{total}", str(total)).split("{n}")
        look = drawn[slot].paragraphs[0].runs[0] if slot in drawn else model.Run("", colour="muted")
        size = look.size or o.p.theme.sizes.get("base", 32) * 0.5
        number = replace(look, text=str(ctx["number"]))
        runs = "".join(run_xml(o, replace(look, text=piece), size, ctx) + (run_xml(o, number, size, ctx, "fld" if ctx["field"] else "r") if k < len(pieces) - 1 else "")
                       for k, piece in enumerate(pieces) if piece or k < len(pieces) - 1)
        algn = {"left": "l", "center": "ctr", "right": "r"}[slot]
        ctx["n"] += 1
        at = model.extent(drawn[slot]) if slot in drawn else frame[slot]
        body = '<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/>' if slot in drawn else ""
        sp = ph_sp(o, ctx["n"], kind, f'<p:ph type="{kind}" sz="quarter" idx="{idx}"/>', at, "ctr", f'<a:p><a:pPr algn="{algn}"/>{runs}</a:p>')
        out += sp.replace('<a:bodyPr anchor="ctr"/>', body) if body else sp
    return out


def background_xml(o, s, part):
    bg = s.background
    if not bg:
        return ""
    if isinstance(bg, str):
        return f"<p:bg><p:bgPr>{fill(bg)}<a:effectLst/></p:bgPr></p:bg>" if colour(bg) else ""
    if as_thing(s):
        return f"<p:bg><p:bgPr>{fill(s.ground)}<a:effectLst/></p:bgPr></p:bg>" if colour(s.ground) else ""
    rid = o.rel(part, REL + "image", "../" + o.medium(bg.data, SHOWN[bg.content_type]))
    cut = model.cover_crop(common.picture_size(bg.data, bg.content_type), o.p.width, o.p.height)
    crop = '<a:srcRect t="{}" r="{}" b="{}" l="{}"/>'.format(*(int(round(v * 100000)) for v in cut)) if any(cut) else ""
    return f'<p:bg><p:bgPr><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="{rid}"/>{crop}<a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>'


def as_thing(s):
    """Whether a background picture is a picture at the bottom of the slide instead of PowerPoint's own background: an
    SVG, which PowerPoint takes no background from, and one shown whole."""
    return isinstance(s.background, model.Media) and (s.fit == "contain" or SHOWN.get(s.background.content_type) in (None, "svg"))


def behind_xml(o, s, ctx):
    """What lies under everything on the slide for its background picture: the picture itself where as_thing(), and its veil,
    a rectangle of the slide's colour let through as much (model.VEIL, its name: pptx_in reads it back)."""
    if not isinstance(s.background, model.Media):
        return ""
    page_w, page_h, out = o.p.width, o.p.height, ""
    if as_thing(s):
        size = common.picture_size(s.background.data, s.background.content_type)
        b = model.Box("picture", 0, 0, page_w, page_h, media=s.background, name="Background picture")
        if size and s.fit == "contain":
            k = min(page_w / size[0], page_h / size[1])
            b.w, b.h = size[0] * k, size[1] * k
            b.x, b.y = (page_w - b.w) / 2, (page_h - b.h) / 2
        else:
            b.crop = model.cover_crop(size, page_w, page_h)
        out += picture_xml(o, b, ctx)
    if s.veil and colour(s.ground):
        shade = re.sub(r"/>$", f'><a:alpha val="{int(round(s.veil * 100000))}"/></a:{"schemeClr" if s.ground in SCHEME else "srgbClr"}>', colour(s.ground))
        b = model.Box("shape", 0, 0, page_w, page_h, name=model.VEIL)
        out += (f'<p:sp>{nv(ctx, b, "Sp", "", "<p:cNvSpPr/>")}<p:spPr>{xfrm(o, b)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
                f'<a:solidFill>{shade}</a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>')
    return out


def notes_xml(o, s, ctx):
    """The speaker notes, then the slide notes under a line saying so."""
    paras = list(s.notes)
    if s.slide_notes:
        paras += [model.Paragraph([model.Run(model.SLIDE_NOTES, bold=True)])] + list(s.slide_notes)
        o.p.said(0, "Slide notes are added to each slide's notes in PowerPoint, under the line \"Slide notes\".")
    holder = model.Box("text", paragraphs=paras)
    text = body_xml(o, holder, ctx, fit="<a:normAutofit/>")
    return (f'<p:notes {NS}><p:cSld>{tree("<p:sp><p:nvSpPr><p:cNvPr id=" + chr(34) + "2" + chr(34) + " name=" + chr(34) + "Slide" + chr(34) + "/><p:cNvSpPr><a:spLocks noGrp=" + chr(34) + "1" + chr(34) + " noRot=" + chr(34) + "1" + chr(34) + " noChangeAspect=" + chr(34) + "1" + chr(34) + "/></p:cNvSpPr><p:nvPr><p:ph type=" + chr(34) + "sldImg" + chr(34) + "/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>" + "<p:sp><p:nvSpPr><p:cNvPr id=" + chr(34) + "3" + chr(34) + " name=" + chr(34) + "Notes" + chr(34) + "/><p:cNvSpPr><a:spLocks noGrp=" + chr(34) + "1" + chr(34) + "/></p:cNvSpPr><p:nvPr><p:ph type=" + chr(34) + "body" + chr(34) + " idx=" + chr(34) + "1" + chr(34) + "/></p:nvPr></p:nvSpPr><p:spPr/>" + text + "</p:sp>")}</p:cSld>'
            '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>')


def notes_master_xml(o):
    image = ph_sp(o, 2, "Slide", '<p:ph type="sldImg" idx="2"/>', (0, 0, 0, 0)).replace("<p:txBody><a:bodyPr anchor=\"t\"/><a:lstStyle/><a:p/></p:txBody>", "")
    s = 6858000 / o.scale
    body = ph_sp(o, 3, "Notes", '<p:ph type="body" sz="quarter" idx="3"/>', (s * 0.1, s * 0.6, s * 0.8, s * 0.6))
    image = image.replace('<a:off x="0" y="0"/><a:ext cx="0" cy="0"/>', f'<a:off x="{emu(s * 0.1, o.scale)}" y="{emu(s * 0.07, o.scale)}"/><a:ext cx="{emu(s * 0.8, o.scale)}" cy="{emu(s * 0.45, o.scale)}"/>')
    return (f'<p:notesMaster {NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>{tree(image + body)}</p:cSld>'
            '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
            '</p:notesMaster>')


def timing_xml(clicks, media=()):
    """The slide's clicks as PowerPoint's main sequence of plain Appear entrances (what PowerPoint writes for
    Animations → Appear, On Click): clicks {step: [(shape id, paragraph index or None, is a p:sp)]}. media: [(shape id,
    "video" or "audio", plays with the slide, plays again)], as PowerPoint writes Playback → Start Automatically and Loop."""
    if not clicks and not media:
        return ""
    count = [2]

    def nid():
        count[0] += 1
        return count[0]
    start = '<p:stCondLst><p:cond delay="0"/></p:stCondLst>'
    pars = []
    for spid, _kind, auto, _loop in media:  # (played with the slide: a media call after the slide's start, before any click)
        if auto:
            ids = [nid() for _ in range(4)]
            pars.append(f'<p:par><p:cTn id="{ids[0]}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>'
                        f'</p:stCondLst><p:childTnLst><p:par><p:cTn id="{ids[1]}" fill="hold">{start}<p:childTnLst><p:par><p:cTn id="{ids[2]}" presetID="1" '
                        f'presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="afterEffect">{start}<p:childTnLst><p:cmd type="call" cmd="playFrom(0.0)">'
                        f'<p:cBhvr><p:cTn id="{ids[3]}" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par>'
                        '</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>')
    for step in sorted(clicks):
        outer, inner, effects = nid(), nid(), []
        for k, (spid, para, _sp) in enumerate(clicks[step]):
            eid, sid = nid(), nid()
            target = f'<p:spTgt spid="{spid}">' + (f'<p:txEl><p:pRg st="{para}" end="{para}"/></p:txEl>' if para is not None else "") + "</p:spTgt>"
            effects.append(f'<p:par><p:cTn id="{eid}" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="{"withEffect" if k else "clickEffect"}">'
                           f'{start}<p:childTnLst><p:set><p:cBhvr><p:cTn id="{sid}" dur="1" fill="hold">{start}</p:cTn><p:tgtEl>{target}</p:tgtEl>'
                           '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par>')
        pars.append(f'<p:par><p:cTn id="{outer}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>'
                    f'<p:par><p:cTn id="{inner}" fill="hold">{start}<p:childTnLst>{"".join(effects)}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>')
    shapes = {}
    for spid, para, sp in (t for step in sorted(clicks) for t in clicks[step]):
        if sp:
            shapes[spid] = shapes.get(spid, False) or para is not None
    builds = "".join(f'<p:bldP spid="{spid}" grpId="0"{" build=" + chr(34) + "p" + chr(34) if by_para else ""}/>' for spid, by_para in shapes.items())
    slide = '<p:tgtEl><p:sldTgt/></p:tgtEl>'
    nodes = "".join(f'<p:{kind}><p:cMediaNode vol="80000"><p:cTn id="{nid()}"{" repeatCount=" + chr(34) + "indefinite" + chr(34) if again else ""} fill="hold" display="0">'
                    f'<p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cMediaNode></p:{kind}>'
                    for spid, kind, _auto, again in media)
    return ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek">'
            f'<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>{"".join(pars)}</p:childTnLst></p:cTn>'
            f'<p:prevCondLst><p:cond evt="onPrev" delay="0">{slide}</p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0">{slide}</p:cond></p:nextCondLst>'
            f'</p:seq>{nodes}</p:childTnLst></p:cTn></p:par></p:tnLst>{"<p:bldLst>" + builds + "</p:bldLst>" if builds else ""}</p:timing>')


def events_timing(events, where, media, said):
    """A slide's events (model.Event) as PowerPoint's timing: each click a group of the main sequence, With the last one
    and After it (its delay) inside it, the slide opening a group that starts with it, a click on a thing an interactive
    sequence of its own; Show and Hide as Appear or Fade and Disappear or Fade, Play and Pause as media calls, Highlight
    as a small grow (a stand-in). where: {thing id: (shape id, paragraph index or None, is a p:sp)}; media as timing_xml's."""
    count = [2]

    def nid():
        count[0] += 1
        return count[0]
    groups, t = [], 0  # [{"on": None | "open" | shape id, "inners": [[delay ms, [(node type, action)]]]}]
    for e in events:
        if e.condition:
            said("A condition on an event (if …) is left out: the event always comes.")
        kind = e.trigger if e.trigger in ("click", "with", "after", "open", "end", "at") else "click"
        if e.trigger == "hover":
            said("The pointer over a thing is a click on it in PowerPoint (its trigger).")
        if kind == "at" and not e.thing:
            said("A time on the slide is a delay after the event before it in PowerPoint.")
            kind, e = "after", model.Event("after", time=e.time, actions=e.actions)
        if kind in ("end", "at"):
            said("An event that waits for a video's end or time comes after the one before it in PowerPoint.")
            kind, e = "after", model.Event("after", time=e.time or 0, actions=e.actions)  # (a video's end with a time: that long after the one before)
        if kind in ("with", "after") and not groups:
            groups.append({"on": "open", "inners": []})
        if kind == "click" and e.thing:
            on = where.get(e.thing, (None,))[0]
            if on is None:
                said("An event on a click on a thing the slide does not have is left out.")
                continue
            t = int(round((e.time or 0) * 1000))  # (a click with a time: its delay kept, model.for_audience)
            groups.append({"on": on, "inners": [[t, []]]})
        elif kind in ("click", "open"):
            t = int(round((e.time or 0) * 1000))
            groups.append({"on": None if kind == "click" else "open", "inners": [[t, []]]})
        elif kind == "after":
            t += int(round((e.time or 0) * 1000))
            groups[-1]["inners"].append([t, []])
        elif not groups[-1]["inners"]:
            groups[-1]["inners"].append([t, []])
        node = {"click": "clickEffect", "open": "afterEffect", "with": "withEffect", "after": "afterEffect"}[kind]
        for k, a in enumerate(e.actions):
            groups[-1]["inners"][-1][1].append((node if k == 0 else "withEffect", a))
    start = '<p:stCondLst><p:cond delay="0"/></p:stCondLst>'
    builds, playing = {}, []

    def effect(nodetype, a):
        spid, para, sp = where.get(a.thing, (None, None, False))
        if a.verb == "zoom" and a.text == "back" or a.verb in ("dim-rest", "zoom", "seek", "countdown", "set", "add", "go") or spid is None:
            said({"dim-rest": "Dim the rest is left out: PowerPoint has no such effect.", "zoom": "A zoom is left out: PowerPoint zooms only to slides.",
                  "countdown": "A countdown is left out: PowerPoint has none.", "set": "Setting a text is left out: PowerPoint has no such effect.",
                  "add": "A counter is left out: PowerPoint has no such effect.", "go": "Going to a slide is left out: in PowerPoint it is a link or the slide's own timing.",
                  "seek": "Going to a time in a video is left out: PowerPoint's media call plays from it."}.get(a.verb, "An action on a thing the slide does not have, or one PowerPoint has no form for, is left out."))
            return ""
        target = f'<p:spTgt spid="{spid}">' + (f'<p:txEl><p:pRg st="{para}" end="{para}"/></p:txEl>' if para is not None else "") + "</p:spTgt>"
        tgt = f"<p:tgtEl>{target}</p:tgtEl>"
        if a.verb in ("play", "pause"):
            playing.append(spid)
            return (f'<p:par><p:cTn id="{nid()}" presetID="{1 if a.verb == "play" else 2}" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="{nodetype}">{start}'
                    f'<p:childTnLst><p:cmd type="call" cmd="{"playFrom(0.0)" if a.verb == "play" else "togglePause"}"><p:cBhvr><p:cTn id="{nid()}" dur="1" fill="hold"/>{tgt}</p:cBhvr></p:cmd>'
                    '</p:childTnLst></p:cTn></p:par>')
        if sp:
            builds[spid] = builds.get(spid, False) or para is not None
        if a.verb == "highlight":
            said("A highlight is a small grow in PowerPoint (a stand-in).")
            return (f'<p:par><p:cTn id="{nid()}" presetID="6" presetClass="emph" presetSubtype="0" fill="hold" grpId="0" nodeType="{nodetype}">{start}<p:childTnLst>'
                    f'<p:animScale><p:cBhvr><p:cTn id="{nid()}" dur="500" fill="hold"/>{tgt}</p:cBhvr><p:by x="110000" y="110000"/></p:animScale></p:childTnLst></p:cTn></p:par>')
        if a.verb not in ("show", "hide"):
            said("An action PowerPoint has no form for is left out.")
            return ""
        shown, plain = a.verb == "show", a.effect == "none"
        if a.effect in ("slide", "grow"):
            said("Slide in and Grow are a fade in PowerPoint.")
        visibility = (f'<p:set><p:cBhvr><p:cTn id="{nid()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="{0 if shown or plain else 499}"/></p:stCondLst></p:cTn>{tgt}'
                      f'<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="{"visible" if shown else "hidden"}"/></p:to></p:set>')
        fade = "" if plain else f'<p:animEffect transition="{"in" if shown else "out"}" filter="fade"><p:cBhvr><p:cTn id="{nid()}" dur="500"/>{tgt}</p:cBhvr></p:animEffect>'
        return (f'<p:par><p:cTn id="{nid()}" presetID="{1 if plain else 10}" presetClass="{"entr" if shown else "exit"}" presetSubtype="0" fill="hold" grpId="0" nodeType="{nodetype}">'
                f'{start}<p:childTnLst>{visibility if shown else fade}{fade if shown else visibility}</p:childTnLst></p:cTn></p:par>')

    def group(g):
        inners = "".join(f'<p:par><p:cTn id="{nid()}" fill="hold"><p:stCondLst><p:cond delay="{d}"/></p:stCondLst><p:childTnLst>{"".join(effect(n, a) for n, a in fx)}</p:childTnLst></p:cTn></p:par>'
                         for d, fx in g["inners"])
        cond = '<p:cond delay="indefinite"/>' + ('<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' if g["on"] == "open" else "")
        return f'<p:par><p:cTn id="{nid()}" fill="hold"><p:stCondLst>{cond}</p:stCondLst><p:childTnLst>{inners}</p:childTnLst></p:cTn></p:par>'
    for spid, _kind, a, _loop in media:
        where[("spid", spid)] = (spid, None, False)
    auto = "".join(group({"on": "open", "inners": [[0, [("afterEffect", model.Action("play", ("spid", spid)))]]]}) for spid, _kind, a, _loop in media if a)  # (as timing_xml: with the slide)
    main = auto + "".join(group(g) for g in groups if g["on"] is None or g["on"] == "open")
    clicked = {}
    for g in groups:
        if g["on"] not in (None, "open"):
            clicked.setdefault(g["on"], []).append(group(g))
    slide = '<p:tgtEl><p:sldTgt/></p:tgtEl>'
    on = lambda spid: f'<p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cond>'  # noqa: E731
    seqs = "".join(f'<p:seq concurrent="1" nextAc="seek"><p:cTn id="{nid()}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq">'
                   f'<p:stCondLst>{on(spid)}</p:stCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>{"".join(made)}</p:childTnLst></p:cTn>'
                   f'<p:nextCondLst>{on(spid)}</p:nextCondLst></p:seq>' for spid, made in clicked.items())
    known = {m[0] for m in media}
    media = list(media) + [(spid, kind, False, False) for spid, kind in dict.fromkeys((s, where.get(("kind", s), "video")) for s in playing) if spid not in known]
    nodes = "".join(f'<p:{kind}><p:cMediaNode vol="80000"><p:cTn id="{nid()}"{" repeatCount=" + chr(34) + "indefinite" + chr(34) if again else ""} fill="hold" display="0">'
                    f'<p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl></p:cMediaNode></p:{kind}>'
                    for spid, kind, _auto, again in media)
    bld = "".join(f'<p:bldP spid="{spid}" grpId="0"{" build=" + chr(34) + "p" + chr(34) if by_para else ""}/>' for spid, by_para in builds.items())
    return ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek">'
            f'<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>{main}</p:childTnLst></p:cTn>'
            f'<p:prevCondLst><p:cond evt="onPrev" delay="0">{slide}</p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0">{slide}</p:cond></p:nextCondLst>'
            f'</p:seq>{seqs}{nodes}</p:childTnLst></p:cTn></p:par></p:tnLst>{"<p:bldLst>" + bld + "</p:bldLst>" if bld else ""}</p:timing>')


def odd_fonts(p, faces=()):
    """The fonts the file names that PowerPoint does not come with (STANDARD): the theme's heading and body, the runs' own (faces)."""
    named = [f for f in dict.fromkeys([p.theme.fonts.get("heading", "Arial"), p.theme.fonts.get("body", "Arial"), *faces]) if f]
    return [f for f in named if f.lower() not in STANDARD]


def eot(data, tables):
    """A TrueType font (its sfnt bytes and tables: fontfile.sfnt) as an Embedded OpenType file: version 0x00020001, no
    compression and no XOR (Flags 0), its names (family, style, version, full name) and OS/2 values in the header, the
    whole font after it; every number little-endian, as the EOT format has them."""
    os2, head = tables["OS/2"], tables["head"]
    named = typefaces.fontfile.names(tables["name"]) if "name" in tables else {}
    weight, fs_type = struct.unpack_from(">H", os2, 4)[0], struct.unpack_from(">H", os2, 8)[0]
    italic = 1 if struct.unpack_from(">H", os2, 62)[0] & 0x0001 else 0
    ranges = struct.unpack_from(">4I", os2, 42)
    pages = struct.unpack_from(">2I", os2, 78) if len(os2) >= 86 else (0, 0)
    strings = b""
    for value in (named.get(1), named.get(2), named.get(5), named.get(4), ""):  # (and an empty root string)
        raw = (value or "").encode("utf-16-le")
        strings += struct.pack("<HH", 0, len(raw)) + raw  # (a padding word, then the string's size in bytes)
    rest = (struct.pack("<III", len(data), 0x00020001, 0) + os2[32:42] + struct.pack("<BBIHH", 1, italic, weight, fs_type, 0x504C)
            + struct.pack("<4I", *ranges) + struct.pack("<2I", *pages) + struct.pack("<I", struct.unpack_from(">I", head, 8)[0])
            + struct.pack("<4I", 0, 0, 0, 0) + strings)
    return struct.pack("<I", 4 + len(rest) + len(data)) + rest + data


def pitch_family(tables):
    """p:font's pitchFamily from the font's PANOSE: fixed pitch and modern for a monospaced one, else variable pitch,
    swiss for a sans-serif and roman for a serif (Windows' LOGFONT values: 0x31, 0x22, 0x12)."""
    panose = tables["OS/2"][32:42]
    if panose[0] != 2:
        return 0x02
    return 0x31 if panose[3] == 9 else 0x22 if panose[1] in (11, 12, 13) else 0x12


def embed_fonts(o, families):
    """Each of `families` (odd_fonts) put inside the file where it can be: for each of its four faces (FONT_FACES) the
    nearest file in weight of the library's own, else the tool's (app/backend/fonts.py files_of), then this computer's
    (fontconfig), that is TrueType (fontfile.sfnt reads it: not WOFF2; glyf outlines, not CFF) and whose licence lets a
    document carry it (OS/2 fsType: not Restricted, not bitmaps only). Returns (the p:embeddedFont elements, {family:
    [faces inside]}, {family: why none is: "restricted", "cff", "woff2" or "none"})."""
    pres, elements, inside, why = "ppt/presentation.xml", [], {}, {}
    for family in families:
        files = [(f["path"], f) for f in typefaces.files_of(family)] + [(path, typefaces.fontfile.read(path)) for path in typefaces.installed_files(family)]
        faces, refused, pitch = [], [], 0x02
        for element, weight, style in FONT_FACES:
            near = sorted((abs(about["weight"] - weight), k) for k, (_path, about) in enumerate(files)
                          if about and about["style"] == style and (about["weight"] >= 600) == (weight == 700))
            for _gap, k in near:
                data, tables = typefaces.fontfile.sfnt(files[k][0])
                if data is None or "OS/2" not in tables or "head" not in tables:
                    refused.append("woff2")
                    continue
                if "glyf" not in tables:
                    refused.append("cff")
                    continue
                fs_type = struct.unpack_from(">H", tables["OS/2"], 8)[0]
                if files[k][1]["embedding"] == "restricted" or fs_type & 0x0200:
                    refused.append("restricted")
                    continue
                part = f"ppt/fonts/font{sum(1 for n in o.parts if n.startswith('ppt/fonts/')) + 1}.fntdata"
                o.parts[part], o.types[part] = eot(data, tables), "application/x-fontdata"
                faces.append((element, o.rel(pres, REL + "font", part[4:])))
                pitch = pitch_family(tables)
                break
        if faces:
            inside[family] = [element for element, _rid in faces]
            elements.append(f'<p:embeddedFont><p:font typeface="{esc(family)}" pitchFamily="{pitch}" charset="0"/>'
                            + "".join(f'<p:{element} r:id="{rid}"/>' for element, rid in faces) + "</p:embeddedFont>")
        else:
            why[family] = next((r for r in ("restricted", "cff", "woff2") if r in refused), "none")
    return elements, inside, why


def told_fonts(p, odd, inside, why):
    """The report's lines on the fonts PowerPoint does not come with: those put inside the file (and which faces, when not
    all four), and each one that is not, with why (embed_fonts)."""
    many = lambda names: len(names) > 1  # noqa: E731
    listed = lambda names: ", ".join(names[:-1]) + " and " + names[-1] if many(names) else names[0]  # noqa: E731
    shown = [f for f in odd if f in inside]
    if shown:
        p.said(0, f"The font{'s' * many(shown)} {listed(shown)}, which PowerPoint does not come with, {'are' if many(shown) else 'is'} put inside the file as "
                  f"PowerPoint embeds fonts, so a computer without {'them' if many(shown) else 'it'} shows {'them' if many(shown) else 'it'} all the same.")
        for f in shown:
            if len(inside[f]) < len(FONT_FACES):
                words = [FACE_WORDS[e] for e in inside[f]]
                p.said(0, f"Of {f}, only the {listed(words)} {'faces are' if many(words) else 'face is'} inside the file: the library and this computer have no other it can carry.")
    reasons = {"restricted": "its licence does not allow it (its embedding setting is Restricted)",
               "cff": "its letters are PostScript outlines (OpenType CFF), which PowerPoint does not embed",
               "woff2": "it is here only as WOFF2, which this tool cannot unpack; its .ttf in the library's fonts folder, or the font installed, would be",
               "none": "neither the library nor this computer has it"}
    for f in odd:
        if f in why:
            p.said(0, f"The font {f}, which PowerPoint does not come with, is not put inside the file: {reasons[why[f]]}. A computer without it shows another font.")


def told(p, kept, odd, faces, inside, why):
    """The report's lines for what this writer does with what the model holds: pictures some apps cannot draw (odd: {kind:
    [slide]}, one line per kind), equations left as TeX text (kept: {slide: [equation]}, and those in boxes that hold no
    PowerPoint equation), the fonts named that PowerPoint does not come with (faces: the runs' own; inside, why:
    embed_fonts'), the estimate, sections."""
    told_fonts(p, odd_fonts(p, faces), inside, why)
    for ext, where in odd.items():
        many = len(where) > 1
        shown = ("The pictures on slides " if len(set(where)) > 1 else "The picture" + ("s" if many else "") + " on slide ") + ", ".join(map(str, dict.fromkeys(where)))
        shown += " are " if many else " is "
        p.said(0, shown + ("SVG: PowerPoint 2016 and later and LibreOffice show it, other apps a grey box." if ext == "svg"
                           else f"{ext.upper()}, kept as it is: current PowerPoint shows it, older versions and some other apps may not."))
    for n, s in enumerate(p.slides, 1):
        other = any(model.EQUATION.search(r.text) for b in s.boxes if b.kind not in ("title", "body", "text", "maths", "shape") for para in b.paragraphs for r in para.runs)
        if kept.get(n):
            p.said(n, f"Slide {n}: " + (f"the equation {kept[n][0]} is" if len(kept[n]) == 1 else f"{len(kept[n])} equations are")
                   + " written as TeX text: they use what the converter cannot make into PowerPoint's equations.")
        if other:
            p.said(n, f"Slide {n}: an equation on a line or in a table is written as its TeX text.")
    if p.estimated:
        p.said(0, "The places of things the layout arranges were estimated without a browser: check slides where a picture and text share a column.")
    if not numbers(p)[2] and any("{n}" in t for s in p.slides for t in s.footer.values()):
        p.said(0, "The slide numbers are written as text, counted without the hidden slides as the tool counts them: PowerPoint's own number would count those too, so they do not change when slides are moved in PowerPoint.")
    if p.sections:
        p.said(0, "The sections are PowerPoint sections.")
    if p.header and not any(b.name == "Section bar" for s in p.slides for b in s.frame):  # (measured: drawn, Slide.frame)
        p.said(0, "The section bar at the top of the slides is left out: PowerPoint has no place for it; it is carried as drawn when a browser measures the slides.")


def group_open(o, ctx, members):
    """A group's opening (p:grpSp) at its members' outer box; its own coordinates are the slide's (chOff = off)."""
    x, y, w, h = model.outer(model.extent(m) for m in members)
    at = f'<a:off x="{emu(x, o.scale)}" y="{emu(y, o.scale)}"/><a:ext cx="{max(1, emu(w, o.scale))}" cy="{max(1, emu(h, o.scale))}"/>'
    return f'<p:grpSp>{nv(ctx, model.Box("group"), "GrpSp", "", "<p:cNvGrpSpPr/>")}<p:grpSpPr><a:xfrm>{at}{at.replace("a:off", "a:chOff").replace("a:ext", "a:chExt")}</a:xfrm></p:grpSpPr>'


def site(m, spids, n, p):
    """A connector's end on a shape (its id and connection site), or nothing (a plain end) where the shape has no site there."""
    ref, _, side = m[2].rpartition(":")
    spid, prst = spids.get(ref, (0, ""))
    idx = {"top": 0, "left": 1, "bottom": 2, "right": 3} if prst in ("rect", "roundRect") else {"top": 0, "left": 2, "bottom": 4, "right": 6} if prst == "ellipse" else {}
    if not spid or side not in idx:
        p.said(n, f"Slide {n}: a line's end joined to a shape where PowerPoint has no point to join (it joins a rectangle's or an ellipse's sides) is a plain end.")
        return ""
    return f'<a:{m[1]} id="{spid}" idx="{idx[side]}"/>'


def write(p, out):
    """Writes the model `p` as a .pptx at `out`."""
    o = Out(p)
    width, height = page(p)
    names = list(p.layouts)
    ids = {s.id: k + 1 for k, s in enumerate(p.slides)}
    notes = any(s.notes or s.slide_notes for s in p.slides)
    kept = {}  # {slide: [an equation left as TeX text]}
    o.part("ppt/theme/theme1.xml", theme_xml(p.theme, p.theme.name or "slide-deck"), "application/vnd.openxmlformats-officedocument.theme+xml")
    shared = shared_frames(p)
    for k, name in enumerate(names):
        part = f"ppt/slideLayouts/slideLayout{k + 1}.xml"
        o.part(part, layout_xml(o, p.layouts[name], shared[name], part), CT + "slideLayout+xml")
        o.rel(part, REL + "slideMaster", "../slideMasters/slideMaster1.xml")
    o.part("ppt/slideMasters/slideMaster1.xml", master_xml(o, names), CT + "slideMaster+xml")
    o.rel("ppt/slideMasters/slideMaster1.xml", REL + "theme", "../theme/theme1.xml")
    for n, s in enumerate(p.slides, 1):  # (the parts for the presenter only are ordinary here, or were taken out before: deck_in)
        slide_part(o, s, n, names, ids, notes, kept.setdefault(n, []), {drawn_key(b) for b in shared[s.layout]})
    if notes:
        o.part("ppt/notesMasters/notesMaster1.xml", notes_master_xml(o), CT + "notesMaster+xml")
        o.part("ppt/theme/theme2.xml", theme_xml(p.theme, "Notes"), "application/vnd.openxmlformats-officedocument.theme+xml")
        o.rel("ppt/notesMasters/notesMaster1.xml", REL + "theme", "../theme/theme2.xml")
    embedded, inside, why = embed_fonts(o, odd_fonts(p, o.faces))
    told(p, kept, o.odd, o.faces, inside, why)
    pres ="ppt/presentation.xml"
    master =f'<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="{o.rel(pres, REL + "slideMaster", "slideMasters/slideMaster1.xml")}"/></p:sldMasterIdLst>'
    master += f'<p:notesMasterIdLst><p:notesMasterId r:id="{o.rel(pres, REL + "notesMaster", "notesMasters/notesMaster1.xml")}"/></p:notesMasterIdLst>' if notes else ""
    slides = "".join(f'<p:sldId id="{255 + n}" r:id="{o.rel(pres, REL + "slide", f"slides/slide{n}.xml")}"/>' for n in range(1, len(p.slides) + 1))
    for kind in ("theme/theme1.xml", "presProps.xml", "viewProps.xml", "tableStyles.xml"):
        o.rel(pres, REL + {"theme/theme1.xml": "theme"}.get(kind, kind[:-4]), kind)
    if o.authors:  # (the comments' authors: comments_part)
        o.part("ppt/commentAuthors.xml", f'<p:cmAuthorLst {NS}>' + "".join(
            f'<p:cmAuthor id="{k}" name="{esc(who)}" initials="{esc("".join(w[0] for w in who.split()[:3]).upper())}" lastIdx="{count}" clrIdx="{k % 8}"/>'
            for who, (k, count) in o.authors.items()) + "</p:cmAuthorLst>", CT + "commentAuthors+xml")
        o.rel(pres, REL + "commentAuthors", "commentAuthors.xml")
    sections = ""
    if p.sections:
        bounds = [s.start for s in p.sections] + [len(p.slides)]
        sections = ('<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">'
                    + "".join(f'<p14:section name="{esc(s.title)}" id="{guid(p.name, k, s.title)}"><p14:sldIdLst>'
                              + "".join(f'<p14:sldId id="{256 + i}"/>' for i in range(bounds[k], bounds[k + 1])) + "</p14:sldIdLst></p14:section>"
                              for k, s in enumerate(p.sections)) + "</p14:sectionLst></p:ext></p:extLst>")
    fonts = f'<p:embeddedFontLst>{"".join(embedded)}</p:embeddedFontLst>' if embedded else ""
    o.part(pres, f'<p:presentation {NS} saveSubsetFonts="1"{" embedTrueTypeFonts=" + chr(34) + "1" + chr(34) if embedded else ""}>{master}<p:sldIdLst>{slides}</p:sldIdLst>'
           f'<p:sldSz cx="{width}" cy="{height}"/><p:notesSz cx="6858000" cy="9144000"/>{fonts}{sections}</p:presentation>', CT + "presentation.main+xml")
    o.part("ppt/presProps.xml", f"<p:presentationPr {NS}/>", CT + "presProps+xml")
    o.part("ppt/viewProps.xml", f'<p:viewPr {NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>', CT + "viewProps+xml")
    o.part("ppt/tableStyles.xml", f'<a:tblStyleLst xmlns:a="{A}" def="{TABLE_STYLES["theme"]}">{"".join(o.table_styles.values())}</a:tblStyleLst>', CT + "tableStyles+xml")
    o.part("docProps/core.xml", '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" '
           f'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>{esc(p.title)}</dc:title>'
           f'<dc:creator>{esc(p.meta.get("author", ""))}</dc:creator></cp:coreProperties>', "application/vnd.openxmlformats-package.core-properties+xml")
    o.part("docProps/app.xml", '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">'
           f"<Application>slide-deck</Application><Slides>{len(p.slides)}</Slides></Properties>", "application/vnd.openxmlformats-officedocument.extended-properties+xml")
    o.rel("", REL + "officeDocument", pres)
    o.rel("", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml")
    o.rel("", REL + "extended-properties", "docProps/app.xml")
    return package(o, out)


def hidden_title(o, s, ctx):
    """A slide whose title placeholder nothing fills (no heading of its own in its layout's title place): its name, else
    the words of a heading placed by hand, as a title placeholder off the slide, above it. PowerPoint's own "Add Hidden
    Slide Title" (Accessibility) does the same: not drawn nor shown, but read by screen readers, and the slide's title in
    the outline, the slide list and navigation (docs/PLAN-0.5.md, a slide's name, point 6). Never hidden="1": a hidden
    title is left out of all of those. "" where a heading fills the title, or the slide has neither."""
    if any(b.kind == "title" and not b.hidden and placeholder(ctx, b) == '<p:ph type="title"/>' for b in s.boxes):
        return ""
    words = s.name or next((" ".join("".join(r.text for r in para.runs) for para in b.paragraphs) for b in s.boxes if b.kind == "title" and not b.hidden), "")
    words = " ".join(words.split())
    if not words:
        return ""
    ctx["n"] += 1
    return ph_sp(o, ctx["n"], f"Title {ctx['n']}", '<p:ph type="title"/>', (64, -(96 + 48), o.p.width - 128, 96), "ctr",
                 f"<a:p><a:r><a:t>{esc(words)}</a:t></a:r></a:p>")


def slide_part(o, s, n, names, ids, notes, kept, on_layout=frozenset()):
    """Slide `n` as its part (its shapes, groups, attached ends, its frame but what its layout draws (on_layout: drawn_key()s),
    footer, background and clicks) and its notes slide."""
    p, part = o.p, f"ppt/slides/slide{n}.xml"
    o.rel(part, REL + "slideLayout", f"../slideLayouts/slideLayout{names.index(s.layout) + 1}.xml")
    ctx = {"n": 1, "sn": n, "part": part, "ids": ids, "slots": slots_of(p.layouts[s.layout]), "kept": kept}
    shapes, clicks, spids, media = "", {}, {}, []  # media: [(shape id, kind, autoplay, loop)]; clicks: {step: [(shape id, paragraph index or None, is a p:sp)]}; spids: {box id: (shape id, preset)}
    where = {}  # (for the slide's events: {thing id: (shape id, paragraph index or None, is a p:sp)})
    for opens, b, closes in model.nesting(s.boxes):  # (a group's members stand together in the z-order: Box.group, a group in a group a path)
        shapes += "".join(group_open(o, ctx, run) for run in opens)
        first = ctx["n"] + 1  # (the box's own shape is the first it writes)
        xml = box_xml(o, b, ctx)
        shapes += xml
        if xml and b.id:
            spids[b.id] = (first, re.search(r'prst="(\w+)"', xml)[1] if 'prst="' in xml and not xml.startswith("<p:pic") else "rect")
            where[b.id] = (first, None, xml.startswith(("<p:sp>", "<mc:AlternateContent")))
        if xml and b.kind in ("video", "audio"):
            where[("kind", first)] = "video" if "videoFile" in xml else "audio"
        for k, para in enumerate(b.paragraphs if xml and b.kind in ("title", "body", "text", "maths") else []):
            if para.id:
                where[para.id] = (first, k, True)
        shapes += "</p:grpSp>" * closes
        if xml and b.step:
            clicks.setdefault(b.step, []).append((first, None, xml.startswith(("<p:sp>", "<mc:AlternateContent"))))
        if xml.startswith("<p:pic>") and b.kind in ("video", "audio") and (b.autoplay or b.loop):
            media.append((first, "video" if 'videoFile' in xml else "audio", b.autoplay, b.loop))
        for k, para in enumerate(b.paragraphs if xml and b.kind in ("title", "body", "text", "maths") else []):
            if para.step:
                clicks.setdefault(para.step, []).append((first, k, True))
    shapes = re.sub(r'<a:(stCxn|endCxn) ref="([^"]*)"/>', lambda m: site(m, spids, n, p), shapes)
    shapes = behind_xml(o, s, ctx) + hidden_title(o, s, ctx) + shapes
    shapes += frame_xml(o, [b for b in s.frame if b.role != "footer" and drawn_key(b) not in on_layout], ctx)
    counted, total, ctx["field"] = numbers(p)
    ctx["number"] = counted[n]
    shapes += footer_xml(o, s, ctx, total) if p.layouts[s.layout].footer or any(b.role == "footer" for b in s.frame) else ""
    o.part(part, f'<p:sld {NS}{"" if not s.hidden else " show=" + chr(34) + "0" + chr(34)}><p:cSld>{background_xml(o, s, part)}{tree(shapes)}</p:cSld>'
           f'<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>{events_timing(s.events, where, media, lambda x: p.said(n, f"Slide {n}: {x}")) if s.events else timing_xml(clicks, media)}</p:sld>', CT + "slide+xml")
    if s.comments:
        comments_part(o, s, n, part)
    if notes:
        npart = f"ppt/notesSlides/notesSlide{n}.xml"
        o.rel(npart, REL + "notesMaster", "../notesMasters/notesMaster1.xml")
        o.rel(npart, REL + "slide", f"../slides/slide{n}.xml")
        o.rel(part, REL + "notesSlide", f"../notesSlides/notesSlide{n}.xml")
        o.part(npart, notes_xml(o, s, {**ctx, "part": npart}), CT + "notesSlide+xml")


def comments_part(o, s, n, part):
    """The slide's comments as PowerPoint's comments (the kind every version and LibreOffice read): each at the top left
    of the thing it is about, or of its area, in 1/576 inch; its kind and resolution as words before its text."""
    boxes, out = {b.id: b for b in s.boxes if b.id}, []
    for c in s.comments:
        who = c.by or COMMENT_WORDS["nobody"]
        author = o.authors.setdefault(who, [len(o.authors), 0])
        author[1] += 1
        at = (boxes[c.on].x, boxes[c.on].y) if c.on in boxes else c.area[:2] if c.area else (0, 0)
        x, y = (max(0, int(round(emu(v, o.scale) / 1587.5))) for v in at)
        words = (COMMENT_WORDS["resolved"] if c.resolved else "") + (COMMENT_WORDS["todo"] if c.kind == "todo" else "") + c.text
        words += COMMENT_WORDS["answer"] + c.answer if c.answer else ""
        made = c.made or datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")  # (none said: when it was written here)
        out.append(f'<p:cm authorId="{author[0]}" dt="{esc(made)}" idx="{author[1]}"><p:pos x="{x}" y="{y}"/><p:text>{esc(words)}</p:text></p:cm>')
        if c.marks:
            o.p.said(n, "A comment's marks drawn on the slide are left out: PowerPoint's comments have none.")
    o.part(f"ppt/comments/comment{n}.xml", f'<p:cmLst {NS}>{"".join(out)}</p:cmLst>', CT + "comments+xml")
    o.rel(part, REL + "comments", f"../comments/comment{n}.xml")


def package(o, out):
    """The parts, the media, their content types and relationships zipped at `out`."""
    for name, data, _mime in o.media.values():
        o.parts["ppt/" + name] = data
    defaults = {"rels": "application/vnd.openxmlformats-package.relationships+xml", "xml": "application/xml"}
    defaults.update({n.rsplit(".", 1)[1]: mime for n, _d, mime in o.media.values()})
    types = ('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + "".join(f'<Default Extension="{e}" ContentType="{t}"/>' for e, t in defaults.items())
             + "".join(f'<Override PartName="/{n}" ContentType="{t}"/>' for n, t in o.types.items()) + "</Types>")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", DECL + types)
        for part, rels in sorted(o.rels.items()):
            folder, _, base = part.rpartition("/")
            z.writestr((folder + "/" if folder else "") + "_rels/" + base + ".rels", DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                       + "".join(f'<Relationship Id="{i}" Type="{k}" Target="{esc(t)}"' + (' TargetMode="External"' if e else "") + "/>" for i, k, t, e in rels) + "</Relationships>")
        for name, data in o.parts.items():
            z.writestr(name, data)
    return out
