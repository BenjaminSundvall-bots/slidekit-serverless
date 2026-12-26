#!/usr/bin/env python3
"""A Beamer presentation (.tex) read into the neutral model (model.py, its docstring is the contract), with the standard
library alone: a tolerant reader of the LaTeX people write, not a TeX engine. It knows LaTeX and nothing of the format.

    read(path) -> model.Presentation       NotBeamer (a ValueError, its message a sentence) when it is not one

Units: the slide is 720 high and as wide as \\documentclass's aspectratio makes it (4:3 when unsaid: 960), or a
\\geometry{paperwidth=…, paperheight=…} after it (beamer_out's size of one's own). Beamer
flows, so every box stands in a layout area (title, body; left and right on a slide with columns) with its role, in
the order of the source, placed by an estimate of its height; Layout.kind says which of the tool's layouts it is.
Read: the preamble's \\title, \\subtitle, \\author, \\institute, \\date, aspectratio, \\graphicspath, \\definecolor, \\newtheorem,
\\newcommand and \\def without optional or delimited arguments (written out where used, maths too); files named by
\\input and \\include beside it (one level); frames with titles and subtitles, \\titlepage, \\tableofcontents (Box.contents; a theme's headline with the section, Presentation.header),
sections ("Outer: Inner"), \\appendix (the slides after it hidden); paragraphs, lists (description's label bold),
columns, blocks and theorems (a titled block, Box.block, its title the first paragraph), pictures, floats seen through with \\caption a
centred paragraph, tabular (spans; a header row when a rule follows it), verbatim, lstlisting and minted (code with
its language), \\footnote (a number in the text and a slide note), \\note (speaker notes), \\cite and its kin (Run.cite and Run.page, the text "[key, page]"), the inline
looks, colours (xcolor's names, mixes, HTML, rgb, RGB, gray), sizes, links, accents. Maths is kept as written: $…$
becomes \\(…\\) and $$…$$ \\[…\\], the TeX between untouched; a display at the top of a frame is a maths box.
Overlays: \\pause and open ranges (<2->, <+->) are steps (Box.step; Paragraph.step inside a list or block); a frame
where a range of one or two numbers hides again (\\only<2>, \\uncover<2-3>, \\item<2-3>, onlyenv) or text is alerted
from a later slide (\\alert<3->) is read as events (Slide.events: show, hide, highlight on clicks); any other range
that hides again is shown from its first step. Anything else (TikZ, textpos, an unknown environment) stays as its
LaTeX in a code box. The .bib files named are in Presentation.meta["bibliography"] (absolute paths of those found);
the files it names that are not beside it (pictures, \\input files, .bib files) in meta["missing"], as named.
A background set just before a frame (\\usebackgroundtemplate with a picture: a picture box covering the slide; the
background canvas's colour: Slide.background) is that frame's inside a group, else every later frame's. A file
that is not UTF-8 is read as Windows-1252. It writes nothing. Every simplification is said in the report where it is
met (Flow.said inside a frame, Presentation.said for the whole file in read()), once per slide; read() ends with
Presentation.gather(), so one said on three slides or more is one line for the whole presentation naming them.
"""
import datetime
import os
import re
import unicodedata

try:
    from . import common, model  # (as app/convert's module)
except ImportError:
    import common  # (app/convert/ on sys.path, as app/backend/deck.py's import hand-off has it)
    import model

BASE = 32  # the body text's size in px (\normalsize); the size commands are its multiples
SIZES = {"tiny": .55, "scriptsize": .73, "footnotesize": .82, "small": .91, "normalsize": 1, "large": 1.09, "Large": 1.31, "LARGE": 1.57, "huge": 1.89, "Huge": 2.26}
PAPER = {"169": (160, 90), "43": (128, 96), "1610": (160, 100), "149": (140, 90), "54": (125, 100), "32": (135, 90), "141": (148.5, 105)}  # mm
ACCENTS = {"'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303", "=": "\u0304", ".": "\u0307", "u": "\u0306", "v": "\u030c",
           "H": "\u030b", "c": "\u0327", "k": "\u0328", "r": "\u030a", "d": "\u0323", "b": "\u0331"}
LETTERS = {"aa": "å", "AA": "Å", "o": "ø", "O": "Ø", "ae": "æ", "AE": "Æ", "oe": "œ", "OE": "Œ", "ss": "ß", "l": "ł", "L": "Ł", "i": "ı", "j": "ȷ",
           "dots": "…", "ldots": "…", "textellipsis": "…", "textendash": "–", "textemdash": "—", "LaTeX": "LaTeX", "TeX": "TeX", "copyright": "©",
           "textcopyright": "©", "textregistered": "®", "texttrademark": "™", "euro": "€", "texteuro": "€", "pounds": "£", "S": "§", "P": "¶",
           "textbullet": "•", "dag": "†", "ddag": "‡", "textdegree": "°", "textbackslash": "\\", "textasciitilde": "~", "textasciicircum": "^",
           "textless": "<", "textgreater": ">", "textbar": "|", "textquotedblleft": "“", "textquotedblright": "”", "textquoteleft": "‘",
           "textquoteright": "’", "guillemotleft": "«", "guillemotright": "»", "checkmark": "✓", "textunderscore": "_", "and": ", ", "qquad": "  ", "quad": " "}
SPACES = {" ": " ", "\n": " ", ",": " ", ";": " ", ":": " ", ">": " ", "!": "", "-": "", "/": "", "@": "", "|": "|"}
STYLE = {"textbf": {"bold": True}, "textit": {"italic": True}, "emph": {"italic": True}, "textsl": {"italic": True}, "underline": {"underline": True},
         "uline": {"underline": True}, "sout": {"strike": True}, "st": {"strike": True}, "texttt": {"code": True}, "alert": {"colour": "alert"},
         "structure": {"colour": "accent"}, "textsuperscript": {"baseline": "sup"}, "textsubscript": {"baseline": "sub"}, "inst": {"baseline": "sup"},
         "hl": {"highlight": "#ffff00"}, "textsc": {"caps": "small"}, "MakeUppercase": {"caps": "all"},
         **{k: {} for k in ("textrm", "textsf", "textnormal", "textup", "textmd", "mbox", "text", "hbox", "fbox", "centerline", "thanks")}}
DECL = {"bfseries": {"bold": True}, "bf": {"bold": True}, "itshape": {"italic": True}, "it": {"italic": True}, "em": {"italic": True},
        "slshape": {"italic": True}, "sl": {"italic": True}, "ttfamily": {"code": True}, "tt": {"code": True}, "upshape": {"italic": False},
        "mdseries": {"bold": False}, "normalfont": {"bold": False, "italic": False, "code": False, "caps": ""}, "rmfamily": {}, "sffamily": {}, "scshape": {"caps": "small"},
        "sc": {"caps": "small"}, "rm": {}, "sf": {}}
QUIET = {"vspace": 1, "hspace": 1, "label": 1, "setlength": 2, "addtolength": 2, "setcounter": 2, "addvspace": 1, "phantom": 1, "hphantom": 1,
         "vphantom": 1, "usebeamerfont": 1, "usebeamercolor": 1, "setbeamercolor": 2, "setbeamerfont": 2, "setbeamertemplate": 1, "setbeamercovered": 1,
         "bibliographystyle": 1, "bibliography": 1, "addbibresource": 1, "nocite": 1, "graphicspath": 1, "usepackage": 1, "definecolor": 3,
         "colorlet": 2, "linespread": 1, "rule": 2, "thispagestyle": 1, "pagestyle": 1, "logo": 1, "titlegraphic": 1, "input": 1, "include": 1,
         "section": 1, "subsection": 1, "subsubsection": 1, "newtheorem": 2, "hypersetup": 1, "metroset": 1, "setbeamersize": 1, "setbeameroption": 1,
         "usetheme": 1, "usecolortheme": 1, "usefonttheme": 1, "useinnertheme": 1, "useoutertheme": 1, "theoremstyle": 1, "mode": 0,
         **{k: 0 for k in ("hfill", "vfill", "centering", "raggedright", "raggedleft", "medskip", "smallskip", "bigskip", "noindent", "indent", "newpage",
                           "clearpage", "pagebreak", "nopagebreak", "linebreak", "protect", "relax", "strut", "null", "leavevmode", "nobreak",
                           "unskip", "ignorespaces", "justifying", "selectfont", "hline", "toprule", "midrule", "bottomrule", "framebreak",
                           "printbibliography", "xspace", "frenchspacing", "sloppy", "hrule", "vrule", "hskip", "vskip", "kern", "fboxsep",
                           "fboxrule", "parindent", "parskip", "linewidth", "textwidth", "columnwidth", "paperwidth", "paperheight", "textheight",
                           "qedhere", "qed", "nointerlineskip", "allowbreak", "hss", "hfil", "vfil", "break")}}
# Our own Beamer export's commands around a frame's text (made smaller where it runs over) and its things placed by hand:
# defined in its preamble in TeX, passed over here.
OURS = ("sdflow", "sdflowend", "sdhand", "sdhandend", "sdtop", "sdtopend")  # (sdtop, sdtopend: exports of 2026-12-09's morning)
QUIET.update(dict.fromkeys(OURS, 0))
XCOLOR = {"red": "#ff0000", "green": "#00ff00", "blue": "#0000ff", "cyan": "#00ffff", "magenta": "#ff00ff", "yellow": "#ffff00", "black": "#000000",
          "white": "#ffffff", "gray": "#808080", "darkgray": "#404040", "lightgray": "#bfbfbf", "brown": "#bf8040", "lime": "#bfff00", "olive": "#808000",
          "orange": "#ff8000", "pink": "#ffbfbf", "purple": "#bf0040", "teal": "#008080", "violet": "#800080"}
ROLES = {"alerted text": "alert", "alert": "alert", "structure": "accent", "example text": "ok"}
# pdflatex's font packages: the families each sets, by role (sans: Beamer's text; serif with \usefonttheme{serif}; mono: code).
FONT_PACKAGES = {"helvet": {"sans": "Helvetica"}, "carlito": {"sans": "Carlito"}, "FiraSans": {"sans": "Fira Sans"}, "roboto": {"sans": "Roboto"},
                 "opensans": {"sans": "Open Sans"}, "sourcesanspro": {"sans": "Source Sans Pro"}, "DejaVuSans": {"sans": "DejaVu Sans"},
                 "mathptmx": {"serif": "Times"}, "times": {"serif": "Times"}, "newtxtext": {"serif": "Times"}, "tgtermes": {"serif": "TeX Gyre Termes"},
                 "caladea": {"serif": "Caladea"}, "mathpazo": {"serif": "Palatino"}, "palatino": {"serif": "Palatino"}, "libertine": {"serif": "Linux Libertine O", "sans": "Linux Biolinum O"},
                 "XCharter": {"serif": "XCharter"}, "charter": {"serif": "Charter"}, "tgheros": {"sans": "TeX Gyre Heros"}, "courier": {"mono": "Courier"},
                 "inconsolata": {"mono": "Inconsolata"}, "beramono": {"mono": "Bera Sans Mono"},
                 "lmodern": {"sans": "Latin Modern Sans", "serif": "Latin Modern Roman", "mono": "Latin Modern Mono"}}
THEOREMS = {k: k.capitalize() for k in ("theorem", "lemma", "corollary", "definition", "definitions", "proposition", "example", "examples", "fact",
                                        "remark", "exercise", "solution", "conjecture", "claim", "proof")}
BLOCKS = {"block": "block", "alertblock": "alert", "exampleblock": "example"}  # Beamer's blocks as the format's data-block
# Beamer's themes and outer themes whose headline shows the sections (the tool's section bar).
HEADLINES = {"Antibes", "Berlin", "Darmstadt", "Dresden", "Frankfurt", "Ilmenau", "JuanLesPins", "Luebeck", "Malmoe", "Montpellier", "Singapore",
             "Szeged", "Warsaw", "AnnArbor", "CambridgeUS", "Madrid", "miniframes", "smoothbars", "smoothtree", "split", "shadow", "tree", "infolines"}
MATHS = {"equation", "align", "gather", "multline", "eqnarray", "flalign", "alignat", "displaymath"}
THROUGH = {"center": "", "flushleft": "", "flushright": "", "figure": "o", "table": "o", "minipage": "oooa", "wrapfigure": "oaoa", "quote": "",
           "quotation": "", "verse": "", "abstract": "", "onlyenv": "v", "uncoverenv": "v", "visibleenv": "v", "invisibleenv": "v", "overprint": "o",
           "thebibliography": "a", "column": "oa", "columns": "o", "adjustbox": "a", "frame": "", "spacing": "a", "small": "", "footnotesize": ""}
PASS = {"multicolumn": "aa", "multirow": "oaoao", "parbox": "oooa", "makebox": "oo", "framebox": "oo", "raisebox": "aoo", "resizebox": "aa",
        "scalebox": "ao", "rotatebox": "oa", "adjustbox": "a"}  # (what comes before the text: o optional, a an argument)
DIMEN = re.compile(r"\s*=?\s*-?\d*\.?\d+\s*(?:pt|cm|mm|em|ex|in|bp|sp)|\s*=\s*\\[A-Za-z]+")
TABLES = {"tabular": "oa", "tabular*": "aoa", "tabularx": "aa", "tabulary": "aa", "longtable": "oa"}
EXTS = ["", ".png", ".jpg", ".jpeg", ".svg", ".webp", ".gif", ".pdf", ".eps"]
NAME = re.compile(r"[A-Za-z@]+\*?|.", re.S)
CHUNK = re.compile(r"[\\{}$~&]|\n[ \t]*\n")
BLANK = re.compile(r"\n[ \t]*\n\s*")
OVERLAY = re.compile(r"<[^<>\n]{0,40}>")
EAT = re.compile(r"[ \t]*(?:\n(?![ \t]*\n)[ \t]*)?")
INPUT = re.compile(r"\\(?:input|include)(?:\s*\{([^}]*)\}|\s+([^\s{}\\]+))")
RULE = re.compile(r"\s*\\(?:hline|toprule|midrule|bottomrule|cline\s*\{[^}]*\}|cmidrule\s*(?:\([^)]*\))?\s*\{[^}]*\}|specialrule(?:\s*\{[^}]*\}){3}|"
                  r"addlinespace(?:\s*\[[^\]]*\])?|endhead|endfirsthead|endfoot|endlastfoot|rowcolor\s*(?:\[[^\]]*\])?\s*\{[^}]*\})")
TOP = re.compile(r"\\(begin\s*\{frame\}|frame(?![A-Za-z])|(?:sub)?section\*?(?![A-Za-z])|part\*?(?![A-Za-z])|appendix(?![A-Za-z])|"
                 r"againframe(?![A-Za-z])|note(?![A-Za-z])|maketitle(?![A-Za-z])|titlepage(?![A-Za-z]))")
WS = " \t\n"
CLOSED = "Something shown on some clicks and hidden again (<2-3>, \\only, \\alt, \\temporal) is shown from its first click on."
CITES = {"cite", "citep", "citet", "parencite", "textcite", "autocite", "footcite", "supercite"}  # (lower case, without the star)
LABELS = {"title": "Title", "plain": "Title and content", "columns": "Two columns"}


class NotBeamer(ValueError):
    """The file is not a Beamer presentation (the message says so in a sentence)."""


def skip(s, i):
    while i < len(s) and s[i] in WS:
        i += 1
    return i


def group(s, i, o="{", c="}"):
    """The balanced o…c group at s[i] (after spaces) as (its inside, the index after it); (None, i) when there is none."""
    j = skip(s, i)
    if j >= len(s) or s[j] != o or (o == "<" and not OVERLAY.match(s, j)):
        return None, i
    depth, braces, k = 0, 0, j
    while k < len(s):
        ch = s[k]
        if ch == "\\":
            k += 2
            continue
        if o != "{" and ch in "{}":
            braces += 1 if ch == "{" else -1
        elif ch == o and not braces:
            depth += 1
        elif ch == c and not braces:
            depth -= 1
            if depth == 0:
                return s[j + 1:k], k + 1
        k += 1
    return s[j + 1:], len(s)


def arg(s, i):
    """A command's argument at s[i]: a braced group's inside, or the one token there."""
    inner, j = group(s, i)
    if inner is not None:
        return inner, j
    j = skip(s, i)
    if j >= len(s):
        return "", j
    m = NAME.match(s, j + 1) if s[j] == "\\" and j + 1 < len(s) else None
    return s[j:m.end() if m else j + 1], m.end() if m else j + 1


def take(s, i, spec):
    """The arguments `spec` names at s[i:] (v an overlay, o an optional argument, a a required one; None for one not
    there) and the index after them."""
    out = []
    for kind in spec:
        value, i = group(s, i, "<", ">") if kind == "v" else group(s, i, "[", "]") if kind == "o" else arg(s, i)
        out.append(value)
    return out, i


def env_end(s, i, name):
    """(where the body ends, the index after \\end{name}) for an environment whose body starts at i; None when it is not closed."""
    depth = 1
    for m in re.compile(r"\\(begin|end)\s*\{" + re.escape(name) + r"\}").finditer(s, i):
        depth += 1 if m.group(1) == "begin" else -1
        if depth == 0:
            return m.start(), m.end()
    return None


def split(s, sep):
    """s split at `sep` outside braces (an escaped character never splits)."""
    out, depth, start, i = [], 0, 0, 0
    while i < len(s):
        if depth == 0 and s.startswith(sep, i):
            out.append(s[start:i])
            i = start = i + len(sep)
            continue
        if s[i] == "\\":
            i += 2
            continue
        depth += {"{": 1, "}": -1}.get(s[i], 0)
        i += 1
    return out + [s[start:]]


def typeset(t):
    for a, b in (("---", "—"), ("--", "–"), ("``", "“"), ("''", "”"), ("`", "‘"), ("'", "’")):
        t = t.replace(a, b)
    return t


def colour(spec, ctx, scheme=None):
    """xcolor's colour as a model colour ("#rrggbb" or a theme's role); None when it is not known."""
    spec = spec.strip()
    try:
        if scheme:
            v = [float(x) for x in re.split(r"[,\s]+", spec.strip())] if scheme != "HTML" else []
            rgb = {"HTML": lambda: [int(spec[k:k + 2], 16) for k in (0, 2, 4)], "RGB": lambda: v, "rgb": lambda: [x * 255 for x in v],
                   "gray": lambda: [v[0] * 255] * 3, "cmyk": lambda: [255 * (1 - x) * (1 - v[3]) for x in v[:3]]}[scheme]()
            return "#" + "".join(f"{max(0, min(255, round(x))):02x}" for x in rgb)
        if spec in ROLES:
            return ROLES[spec]
        if spec.startswith("sd-") and spec[3:] in model.ROLES:  # (the theme's colours as slide-deck's own Beamer file names them: the role again)
            return spec[3:]
        parts = spec.split("!")
        name = ctx["colours"].get(parts[0].strip(), XCOLOR.get(parts[0].strip()))
        if not name or not name.startswith("#"):
            return name if len(parts) == 1 else None
        rgb = [int(name[k:k + 2], 16) for k in (1, 3, 5)]
        for k in range(1, len(parts), 2):
            other = colour(parts[k + 1], ctx) if k + 1 < len(parts) else "#ffffff"
            p, o = float(parts[k]) / 100, [int(other[q:q + 2], 16) for q in (1, 3, 5)]
            rgb = [p * a + (1 - p) * b for a, b in zip(rgb, o)]
        return "#" + "".join(f"{round(x):02x}" for x in rgb)
    except (ValueError, KeyError, IndexError, TypeError):
        return None


def ranged(spec):
    """(first, last) of an overlay spec that shows on one range of slides (<2-3>, <2>); None for any other."""
    m = re.fullmatch(r"\s*(\d+)\s*(?:-\s*(\d+))?\s*", spec or "")
    return (int(m.group(1)), int(m.group(2) or m.group(1))) if m else None


def made(f, run):
    """What run() adds to the frame's slide: its new boxes, and the new paragraphs of the boxes that were there."""
    boxes, paras = list(f.slide.boxes), {id(p) for b in f.slide.boxes for p in b.paragraphs}
    run()
    return [b for b in f.slide.boxes if all(b is not x for x in boxes)] + [p for b in boxes for p in b.paragraphs if id(p) not in paras]


def onwards(spec, f):
    """The slide (from 1) an overlay spec first shows on, and whether it stays shown from there."""
    spec = spec.split("|")[0].strip()
    m = re.match(r"([+.])?(?:\((-?\d+)\))?\s*(\d+)?\s*(-)?\s*(\d+)?", spec.split(",")[0])
    plus, off, num, dash, to = m.groups()
    if plus:
        v = f.pauses + int(off or 0) - (plus == ".")
        f.pauses += plus == "+"
    else:
        v = int(num or 1)
    return max(v, 1), bool(dash) and not to and "," not in spec


def length(v, f):
    """A LaTeX length (0.5\\textwidth, 4cm) in slide px; None when it is not one."""
    m = re.match(r"\s*([\d.]*)\s*\\(textwidth|linewidth|columnwidth|paperwidth|textheight|paperheight)", v or "")
    if m:
        whole = {"paperwidth": f.deck.width, "paperheight": f.deck.height, "textheight": f.deck.height - 184}.get(m.group(2), f.room())
        return float(m.group(1) or 1) * whole
    m = re.match(r"\s*([\d.]+)\s*(cm|mm|pt|bp|in|em|ex)", v or "")
    return float(m.group(1)) * {"cm": 10, "mm": 1, "pt": .3515, "bp": .3528, "in": 25.4, "em": 3.9, "ex": 1.7}[m.group(2)] * f.ctx["mm"] if m else None


class Flow:
    """What a frame's walk builds: its slide's boxes area by area, the click things start on, the lists open."""
    def __init__(self, deck, n, slide, ctx, real=None):
        self.deck, self.n, self.slide, self.ctx, self.real = deck, n, slide, ctx, real or slide
        self.area, self.pauses, self.base, self.lists, self.cur, self.para, self.held, self.cols, self.over, self.align = "body", 1, 1, [], None, None, 0, [], None, ""
        self.titling = False
        self.ranges, self.alerts = [], []  # (things shown until an overlay, [(things, the last overlay)]; text alerted from one, [(paragraph, overlay)]: events_of)

    step = property(lambda self: self.base - 1)

    def said(self, sentence):
        self.deck.said(self.n, sentence)

    def room(self):
        return (self.deck.width - 128) / (2 if self.cols else 1)

    def par(self, force=False):
        if force or not self.lists:
            self.para = None

    def end(self):
        self.cur = self.para = None

    def add(self, kind, **kw):
        self.end()
        self.slide.boxes.append(model.Box(kind, role="body", area=self.area, step=self.step, **kw))
        return self.slide.boxes[-1]

    def paragraph(self, **kw):
        if self.titling:
            self.cur, self.titling, self.slide.layout = model.Box("title", role="title", area="title"), False, "title"
            self.slide.boxes.insert(0, self.cur)
        elif self.cur is None or self.cur.area != self.area or (self.cur.step != self.step and not self.lists and not self.held):
            self.cur = model.Box("body", role="body", area=self.area, step=self.step)
            self.slide.boxes.append(self.cur)
        kw = kw or ({"level": len(self.lists), "list": self.lists[-1]["list"]} if self.lists else {})
        self.para = model.Paragraph(**{"align": self.align, "step": self.step if self.step > self.cur.step else 0, **kw})
        self.cur.paragraphs.append(self.para)
        return self.para

    def text(self, t, st, raw=False):
        t = t if raw else typeset(re.sub(r"\s+", " ", t))
        if self.para is None:
            if not t.strip(WS):
                return
            self.paragraph()
        runs = self.para.runs
        if t.startswith(" ") and (runs[-1].text[-1:] if runs else "") in (" ", "\n", ""):
            t = t[1:]
        if t == "\n" and runs:
            runs[-1].text = runs[-1].text.rstrip(" ")
        if t:
            run = model.Run(t, **st)
            if runs and {**vars(runs[-1]), "text": ""} == {**vars(run), "text": ""}:
                runs[-1].text += t
            else:
                runs.append(run)

    def title(self, src):
        self.slide.boxes.insert(0, model.Box("title", role="title", area="title", paragraphs=paragraphs_of(src, self)))

    def titlepage(self):
        fields, self.slide.layout = self.ctx["fields"], "title"
        if fields.get("title"):
            self.title(fields["title"])
        body = model.Box("body", role="body", area="body")
        for k in ("subtitle", "author", "institute", "date"):
            body.paragraphs += paragraphs_of(fields[k], self) if fields.get(k) else []
        self.slide.boxes.append(body)
        self.end()


def paragraphs_of(src, f, st=None):
    """LaTeX's text as paragraphs (a title, a cell, a note)."""
    sub = Flow(f.deck, f.n, model.Slide("part"), f.ctx, f.real)
    walk(src, st or {}, sub)
    return tidy([p for b in sub.slide.boxes for p in b.paragraphs])


def words(src, deck, ctx):
    ps = paragraphs_of(src, Flow(deck, 0, model.Slide("part"), ctx))
    return " ".join("".join(r.text for r in p.runs) for p in ps).replace("\n", " ").strip()


def tidy(paragraphs):
    """Paragraphs without the spaces at their ends, the empty ones left out."""
    out = []
    for p in paragraphs:
        while p.runs and not p.runs[0].text.strip(WS):
            p.runs.pop(0)
        while p.runs and not p.runs[-1].text.strip(WS):
            p.runs.pop()
        if p.runs:
            p.runs[0].text, out = p.runs[0].text.lstrip(WS), out + [p]
            p.runs[-1].text = p.runs[-1].text.rstrip(WS)
    return out


def walk(s, st, f):
    """LaTeX `s` into f's boxes with the look `st` (Run's fields); a declaration (\\bfseries) changes it to its group's end."""
    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if c == "\\":
            m = NAME.match(s, i + 1)
            if not m:
                break
            i, st = command(m.group(), s, m.end(), st, f)
        elif c == "{":
            inner, i = group(s, i)
            walk(inner, dict(st), f)
        elif c == "$":
            two = s.startswith("$$", i)
            m = re.compile(r"(?<!\\)\$\$" if two else r"(?<!\\)\$").search(s, i + 1 + two)
            if not m or re.search(r"\n[ \t]*\n", s[i:m.start()]):  # (a $ not closed in its paragraph is a dollar)
                f.text("$", st, raw=True)
                i += 1
                continue
            maths(("\\[" if two else "\\(") + s[i + 1 + two:m.start()] + ("\\]" if two else "\\)"), two, st, f)
            i = m.start() + 1 + two
        elif c == "~":
            f.text("\u00a0", st, raw=True)
            i += 1
        elif c == "\n" and BLANK.match(s, i):
            f.par()
            i = BLANK.match(s, i).end()
        elif c in "}&":
            i += 1
        else:
            m = CHUNK.search(s, i + 1)
            f.text(s[i:m.start() if m else n], st)
            i = m.start() if m else n


def maths(line, display, st, f):
    """Maths as written: inline in the text; a display line a maths box of its own, or a centred line inside a list or block."""
    if not display:
        return f.text(line, st, raw=True)
    if f.lists or f.held:
        f.par(force=True)
        f.paragraph(align="center", level=len(f.lists))
        f.text(line, {}, raw=True)
        return f.par(force=True)
    f.add("maths", maths=line, display=True, paragraphs=[model.Paragraph([model.Run(line)], align="center")])


def command(name, s, i, st, f):
    """One command (its name read, s[i:] after it) into f; returns (the index after it, the look from there on)."""
    ctx, word, j = f.ctx, name.rstrip("*+"), i
    eat = EAT.match(s, i).end() if name[:1].isalpha() else i
    if name in "&%_#${}" or name in SPACES:
        f.text(SPACES.get(name, name), st, raw=True)
    elif name in ACCENTS and not (name.isalpha() and s[i:i + 1].isalpha()):
        base, j = arg(s, i)
        f.text(unicodedata.normalize("NFC", {"\\i": "i", "\\j": "j"}.get(base, base) + ACCENTS[name]), st, raw=True)
    elif name in LETTERS:
        if name == "and" and f.para and f.para.runs:
            f.para.runs[-1].text = f.para.runs[-1].text.rstrip(" ")
        f.text(LETTERS[name], st, raw=True)
        j = eat
    elif name in ("\\", "newline"):
        j = take(s, i + (s[i:i + 1] == "*"), "o")[1]
        if f.para:
            f.text("\n", st, raw=True)
    elif name in ("par", "endgraf"):
        f.par()
        j = eat
    elif word in STYLE:
        (spec, inner), j = take(s, i, "va")
        later = onwards(spec, f)[0] if word == "alert" and spec else 1
        walk(inner, {**st, **STYLE[word]} if later <= 1 else st, f)
        if later > 1 and f.para is not None:  # (alerted from a later slide: a highlight, an event)
            f.alerts.append((f.para, later))
    elif name in DECL or name in SIZES:
        return eat, {**st, **DECL[name]} if name in DECL else {**st, "size": BASE * SIZES[name] if name != "normalsize" else None}
    elif name in ("textcolor", "color", "colorbox", "fcolorbox"):
        (_, scheme, spec), j = take(s, i, "voa")
        (spec,), j = take(s, j, "a") if name == "fcolorbox" else ((spec,), j)
        c = colour(spec, ctx, scheme)
        if c is None:
            f.said(f"The colour {spec} is not known: its words have the theme's colour.")
        look = {**st, ("highlight" if "box" in name else "colour"): c or ""}
        if name == "color":
            return j, look
        inner, j = arg(s, j)
        walk(inner, look, f)
    elif name in ("url", "nolinkurl"):
        target, j = arg(s, i)
        f.text(re.sub(r"\\([#%_&~])", r"\1", target), {**st, "link": re.sub(r"\\([#%_&~])", r"\1", target)} if name == "url" else st, raw=True)
    elif name in ("href", "hyperlink", "hypertarget"):
        (target, inner), j = take(s, i, "aa")
        target = re.sub(r"\\([#%_&~])", r"\1", target)
        walk(inner, {**st, "link": target} if name == "href" else {**st, "link": "#label:" + target.strip(), "show": "link"} if name == "hyperlink" else st, f)
    elif name == "pause":
        f.pauses += 1
        f.base = f.pauses
        f.par()
        j = EAT.match(s, take(s, i, "o")[1]).end()
    elif word in ("ref", "eqref", "autoref", "pageref", "cref", "Cref", "nameref"):
        label, j = arg(s, i)  # (to a frame's label, or \pageref to any: a cross reference, made in read(); else its label's name)
        f.text("(" + label.strip() + ")" if word == "eqref" else label.strip(), {**st, "link": "#label:" + label.strip(), "show": word}, raw=True)
    elif word in ("onslide", "uncover", "visible", "only", "invisible", "alt", "temporal", "action"):
        spec, j = group(s, i, "<", ">")
        v, stays = onwards(spec, f) if spec else (f.base, True)
        upto = ranged(spec) if not stays and word in ("onslide", "uncover", "visible", "only") and s.startswith("{", skip(s, j)) else None  # (shown, then hidden: an event)
        if (not stays and not upto) or word in ("alt", "temporal"):
            f.said(CLOSED)
        if word == "onslide" and not s.startswith("{", skip(s, j)):
            f.base = v
            f.par()
            return j, st
        parts, j = take(s, j, "a" * {"alt": 2, "temporal": 3}.get(word, 1))
        before, old, f.base = f.para, f.base, max(v, f.base) if word != "invisible" else f.base
        got = made(f, lambda: walk(parts[1 if word == "temporal" else 0], st, f))
        if upto:
            f.ranges.append((got, upto[1]))
        f.base = old
        if f.para is not None and f.para is before and v > old:
            f.said("Words shown on a later click inside a sentence are shown with their sentence.")
        elif f.para is not before:
            f.par(force=True)
    elif name == "item":
        (spec, label, later), j = take(s, i, "vov")
        if not f.lists:
            f.par(force=True)
            return j, st
        top, desc = f.lists[-1], f.lists[-1]["kind"] == "description"
        top["n"] += 1
        top.setdefault("first", top["n"])  # (Paragraph.start is the list's first number, model.py: not each item's own)
        p = f.paragraph(level=len(f.lists) - desc, list=("bullet" if len(f.lists) > 1 else "") if desc else top["list"], start=top["first"])
        p.mark = top.get("mark", "")
        if label is not None and top["kind"] == "itemize" and item_mark(label) is not None:  # (\item[–]: its own bullet; \item[]: none)
            p.mark, label = item_mark(label), None
        spec = next((x for x in (spec, later, top["over"]) if x is not None), None)
        if spec:
            v, stays = onwards(spec, f)
            p.step = max(v, f.base) - 1 if max(v, f.base) - 1 > f.cur.step else 0
            if not stays and ranged(spec):
                f.ranges.append(([p], ranged(spec)[1]))  # (an item shown, then hidden: an event)
            elif not stays:
                f.said(CLOSED)
        if label is not None:
            walk(label, {**st, "bold": True}, f)
            f.text(" ", st, raw=True)
    elif name == "footnote":
        (_, inner), j = take(s, i, "oa")
        k = ctx["feet"][f.real.id] = ctx["feet"].get(f.real.id, 0) + 1
        f.text(str(k), {**st, "baseline": "sup"}, raw=True)
        notes = paragraphs_of(inner, f) or [model.Paragraph()]
        notes[0].runs.insert(0, model.Run(f"{k}. "))
        f.real.slide_notes += notes
        f.said("A footnote is a slide note (the text for readers); its number stays in the text.")
    elif re.fullmatch(r"[a-zA-Z]*cite[a-z]*\*?", name) and name != "nocite":
        (_, pre, post, keys), j = take(s, i, "vooa")
        keys = ", ".join(k.strip() for k in keys.split(",") if k.strip())
        whole = word.lower() in CITES  # (\citeauthor, \citeyear and the like: their words alone)
        post = (post if post is not None else pre or "").replace("~", " ")
        post = typeset(post.strip())
        f.text("[" + keys + (f", {post}" if post else "") + "]", {**st, **({"cite": keys, "page": re.sub(r"^(?:pp?\.|pages?)\s*", "", post)} if whole else {})}, raw=True)
        f.said("A citation keeps its keys and page; it shows as [key] until the tool draws it from the .bib." if whole else
               f"\\{word} is its keys in brackets: the citation's author or year alone is not carried.")
    elif name == "note":
        (_, _, inner), j = take(s, i, "voa")
        notes = paragraphs_of(inner, f)
        line = next((k for k, p in enumerate(notes) if p.runs[0].text.startswith(model.SLIDE_NOTES)), len(notes))
        f.real.notes, f.real.slide_notes = f.real.notes + notes[:line], f.real.slide_notes + notes[line + 1:]
    elif word == "includegraphics":
        (_, opts, file), j = take(s, i, "voa")
        picture(opts or "", file, f)
    elif name in ("caption", "caption*"):
        (_, inner), j = take(s, i, "oa")
        old, f.align = f.align, "center"
        f.end()
        f.paragraph(style="caption")  # (a Caption, the theme's text style)
        walk(inner, st, f)
        f.end()
        f.align = old
    elif word == "frametitle":
        (_, _, inner), j = take(s, i, "voa")
        f.title(inner)
    elif name in ("sdname", "pdfbookmark"):  # (a frame's bookmark, what beamer_out writes for a slide named but with no heading: its name)
        (_, said, _), j = take(s, i, "aaa" if name == "sdname" else "oaa")
        f.real.name = f.real.name or " ".join(words(said or "", f.deck, ctx).split())
    elif word == "framesubtitle":
        (_, _, inner), j = take(s, i, "voa")
        f.end()
        f.paragraph(style="subtitle")
        walk(inner, st, f)
        f.end()
        f.said("The frame's subtitle is the first line of its text, a Subtitle (the theme's text style).")
    elif name in ("titlepage", "maketitle"):
        f.titlepage()
    elif name == "tableofcontents":
        (opts,), j = take(s, i, "o")
        # (a contents list, made again from the sections when drawn; [currentsection] marks the frame's own)
        ctx["tocs"].append(f.add("body", contents="current" if "currentsection" in (opts or "") else "all"))
    elif name == "column":
        (_, width), j = take(s, i, "oa")
        column(width, f)
    elif name == "begin":
        env_name, j = arg(s, i)
        close = env_end(s, j, env_name)
        if close is None:
            f.said(f"The {env_name} environment has no \\end: it was read to the frame's end.")
        close = close or (len(s), len(s))
        environment(env_name.strip(), s[j:close[0]], s[i - 6:close[1]], st, f)
        j = close[1]
    elif name in ("(", "["):
        end = "\\" + {"(": ")", "[": "]"}[name]
        j = s.find(end, i) if s.find(end, i) >= 0 else len(s)
        maths("\\" + name + s[i:j] + end, name == "[", st, f)
        j += 2
    elif name == "ensuremath":
        inner, j = arg(s, i)
        f.text("\\(" + inner + "\\)", st, raw=True)
    elif name in ("sdverbatim", "sdverb"):
        k, j = arg(s, i)
        _, language, code = ctx["verb"][int(k)]
        f.text(code, {**st, "code": True}, raw=True) if name == "sdverb" else f.add("code", code=code, language=language, fill="panel")
    elif name == "today":
        f.text(f"{datetime.date.today().day} {datetime.date.today():%B %Y}", st, raw=True)
        j = eat
    elif name in ("insertdate", "inserttitle", "insertauthor", "insertsubtitle", "insertinstitute"):
        walk(ctx["fields"].get(name[6:], ""), st, f)
        j = eat
    elif name == "bibitem":
        (_, key), j = take(s, i, "oa")
        f.par(force=True)
        f.text(f"[{key}] ", st, raw=True)
    elif word in ("newcommand", "renewcommand", "providecommand", "def", "DeclareMathOperator"):  # (one in the text: left out; those of the preamble are written out)
        m = re.compile(r"\s*\{?\s*\\[A-Za-z@]+\s*\}?[^{]*").match(s, i)
        j = arg(s, m.end())[1] if m else i
    elif word in PASS:
        values, j = take(s, i, PASS[word] + "a")
        walk(values[-1], st, f)
    elif word in QUIET or name.startswith("trans") and name[5:6].islower():
        while True:
            (o, p), j = take(s, j, "vo")
            if o is None and p is None:
                break
        values, j = take(s, j, "a" * QUIET.get(word, 0))
        if word == "setbeamertemplate":  # (\setbeamertemplate{x}{its own} or {x}[a predefined one][its options])
            j = group(s, j)[1] if group(s, j, "[", "]")[0] is None else j
            while group(s, j, "[", "]")[0] is not None:
                j = group(s, j, "[", "]")[1]
        if name.startswith("trans"):
            f.said("The transition to this slide is not carried.")
        if word == "setcounter" and re.fullmatch(r"\s*enum[iv]+\s*", values[0]) and f.lists and values[1].strip().isdigit():
            f.lists[-1]["n"] = int(values[1])  # (where a numbered list starts: its next item is n + 1)
        if word == "usebeamerfont" and values[0].strip() == "title" and not any(b.kind == "title" for b in f.slide.boxes):
            f.end()
            f.titling = True  # (the title page's font: the words after it, to their paragraph's end, are the slide's title)
        j = j if values else (DIMEN.match(s, j) or EAT.match(s, j)).end()
    elif name == "end":
        j = arg(s, i)[1]
    elif name[:1].isalpha():
        ctx["unknown"].add(name)
        j = DIMEN.match(s, i).end() if DIMEN.match(s, i) else eat
        while j < len(s) and s[j] in "[{<":
            inner, k = group(s, j, s[j], {"[": "]", "{": "}", "<": ">"}[s[j]])
            if inner is None:
                break
            if s[j] == "{":
                walk(inner, st, f)
            j = k
    else:
        f.text(name, st, raw=True)
    return j, st


def column(width, f):
    f.cols.append(width)
    f.end()
    f.area = "left" if len(f.cols) == 1 else "right"
    if len(f.cols) == 3:
        f.said("A slide with more than two columns has two: the third and later ones are in the second.")


BULLETS = {"--": "–", "---": "—", "\\textbullet": "•", "\\bullet": "•", "\\star": "⋆", "\\circ": "◦", "\\checkmark": "✓", "\\to": "→",
           "\\rightarrow": "→", "\\Rightarrow": "⇒", "\\triangleright": "▹", "\\blacktriangleright": "▸", "\\diamond": "⋄", "\\ast": "∗",
           "\\textendash": "–", "\\textemdash": "—", "\\textgreater": ">", "\\cdot": "·", "\\blacksquare": "■", "\\square": "□",
           "\\bigstar": "★", "\\blacklozenge": "◆", "\\diamondsuit": "◇"}  # an \item[…]'s bullet, LaTeX's words


def item_mark(label):
    """An itemize's \\item[label] as the item's own mark: "none" for \\item[], a bullet's character for a lone sign (--,
    $\\star$, \\checkmark, ▸); None for words (the label then stays bold text before the item's)."""
    plain = re.sub(r"\\(?:ensuremath|textbf|textcolor\{[^}]*\})|[{}$\s]", "", label)
    if not plain:
        return "none"
    if plain in BULLETS:
        return BULLETS[plain]
    return plain if len(plain) == 1 and not plain.isalnum() and plain not in "\\%&#_~^" else None


def environment(name, body, src, st, f):
    """\\begin{name}body\\end{name} (src: all of it) into f."""
    base, ctx = name.rstrip("*"), f.ctx
    if base in ("itemize", "enumerate", "description"):
        opts, j = group(body, 0, "[", "]")
        over = re.search(r"<([^>]*)>", opts or "")
        # (Beamer's enumerate template, [a.] or [(i)]: its letters or roman numbers, the list's own.)
        letters = re.search(r"(?<![\\\w])([aAiI])(?!\w)", re.sub(r"<[^>]*>", "", opts or "")) if base == "enumerate" else None
        f.par(force=True)
        f.lists.append({"kind": base, "list": {"itemize": "bullet", "enumerate": "number"}.get(base, ""), "n": 0, "over": over.group(1) if over else f.over,
                        "mark": letters.group(1) if letters else ""})
        walk(body[j:], st, f)
        f.lists.pop()
        f.par(force=True)
    elif base in BLOCKS or base in ctx["theorems"] or name in ctx["theorems"]:
        block(name, base, body, st, f)
    elif base in MATHS or base == "math":
        if base == "math":
            return f.text("\\(" + body + "\\)", st, raw=True)
        if name == base and base != "displaymath":
            f.said("Equation numbers are not carried.")
        body = re.sub(r"\\label\s*\{[^}]*\}\s*", "", body)  # (no numbers, so no labels for them)
        maths("\\[" + body + "\\]" if base in ("equation", "displaymath") else "\\[\\begin{" + name + "}" + body + "\\end{" + name + "}\\]", True, st, f)
    elif name in TABLES:
        rows = grid(body[take(body, 0, TABLES[name])[1]:], f, st)
        if rows:
            f.add("table", rows=rows)
    elif base in THROUGH or base in SIZES:
        j, old, oldbase, upto = 0, f.align, f.base, None
        for kind in THROUGH.get(base, ""):
            if kind == "v":
                spec, j = group(body, j, "<", ">")
                v, stays = onwards(spec, f) if spec else (f.base, True)
                f.base = max(v, f.base) if base != "invisibleenv" else f.base
                upto = ranged(spec) if not stays and base in ("onlyenv", "uncoverenv", "visibleenv") else None
                if not stays and not upto:
                    f.said(CLOSED)
            elif kind == "o":
                _, j = group(body, j, "[", "]")
            else:
                width, j = arg(body, j)
        if base == "column":
            column(width, f)
        f.align = {"center": "center", "flushright": "right", "flushleft": "left"}.get(base, f.align)
        f.par(force=True)
        got = made(f, lambda: walk(body[j:], {**st, "size": BASE * SIZES[base]} if base in SIZES else st, f))
        if base in ("quote", "quotation"):  # (a quote's paragraphs a Quote, the theme's text style)
            for p in [x for one in got for x in (one.paragraphs if isinstance(one, model.Box) else [one])]:
                if not p.list:
                    p.style = "quote"
        if upto:
            f.ranges.append((got, upto[1]))
        f.par(force=True)
        f.align, f.base = old, oldbase
        if base == "columns":
            f.end()
            f.area = "body"
    else:
        f.add("code", code=src, language="latex", fill="panel")
        f.said("A textpos block placed by hand is kept as its LaTeX in a code box." if base.startswith("textblock") else
               f"A {name} is kept as its LaTeX in a code box" + (": draw it again, or put in a picture of it." if re.search("tikz|pgf|circuit", name) else "."))


def block(name, base, body, st, f):
    """A block or a theorem: a text box on the panel, its title (a theorem's name and its own) a bold first line."""
    ctx = f.ctx
    (spec, title), j = take(body, 0, "va" if base in BLOCKS else "vo")
    title = title if base in BLOCKS else ctx["theorems"].get(name, ctx["theorems"].get(base)) + (f" ({title})" if title else "") + ("." if base == "proof" else "")
    old, (v, stays) = f.base, onwards(spec, f) if spec else (f.base, True)
    f.base = max(v, f.base)
    if not stays:
        f.said(CLOSED)
    f.end()
    f.paragraph()
    if (title or "").strip():  # (a titled block, the format's data-block; a theorem a block whose title names it)
        f.cur.block = BLOCKS.get(base, "block")
        walk(title, {**st, "italic": base == "proof"}, f)
        f.par(force=True)
    else:  # (a block without a title: its body on the panel)
        f.cur.fill = "panel"
    f.held += 1
    walk(body[j:], st, f)
    f.held -= 1
    f.end()
    f.base = old if spec else f.base  # (a \pause inside counts on after it; the block's own <n-> does not)


def grid(src, f, st):
    """A tabular's rows as model.Cell rows: spans with their covered cells, the first row a header when a rule follows it."""
    rows, head = [], None
    for k, part in enumerate(split(src, "\\\\")):
        part = re.sub(r"^\*?\s*\[[^\]]*\]", "", part) if k else part
        rule = False
        while RULE.match(part):
            part, rule = part[RULE.match(part).end():], True
        if len(rows) == 1 and head is None and (rule or part.strip()):
            head = rule
        if not part.strip():
            continue
        cells = []
        for c in split(part, "&"):
            span = rowspan = 1
            m = re.match(r"\s*\\multicolumn\s*", c)
            if m:
                (count, _, c), _ = take(c, m.end(), "aaa")
                span = int(re.sub(r"\D", "", count) or 1)
            m = re.match(r"\s*\\multirow\s*", c)
            if m:
                (_, count, _, _, _, c), _ = take(c, m.end(), "oaoaoa")
                rowspan = int(re.sub(r"\D", "", count) or 1)
            cells += [model.Cell(paragraphs_of(c, f, st), rowspan=rowspan, colspan=span)] + [model.Cell(covered=True) for _ in range(span - 1)]
        rows.append(cells)
    width = max((len(r) for r in rows), default=0)
    for row in rows:
        row += [model.Cell() for _ in range(width - len(row))]
    for r, row in enumerate(rows):
        for c, cell in enumerate(row):
            for below in rows[r + 1:r + cell.rowspan]:
                below[c] = model.Cell(covered=True)
    for cell in rows[0] if head and rows else []:
        cell.header = True
        for run in (x for p in cell.paragraphs for x in p.runs):  # (its words bold, as a header row is drawn and written: beamer_out)
            run.bold = True
    return rows


def find(name, ctx):
    """The picture file `name` names beside the .tex (\\graphicspath, the usual extensions); None when there is none."""
    return next((p for d in [""] + ctx["graphics"] for e in EXTS for p in [os.path.join(ctx["dir"], d, name.strip().strip('"') + e)] if os.path.isfile(p)), None)


def media(path):
    with open(path, "rb") as fh:
        return model.Media(os.path.basename(path), fh.read(), common.type_of(path))


def background(text, slide, deck, ctx):
    """A background set before a frame (\\usebackgroundtemplate with a picture, the background canvas's colour): inside
    an open group the frame's own, else every later frame's."""
    depth, opened = 0, None
    for k, ch in enumerate(text):
        if ch in "{}" and (k == 0 or text[k - 1] != "\\"):
            depth = depth + 1 if ch == "{" else max(0, depth - 1)  # (a group closed after the frame before: its end here)
            opened = k if ch == "{" and depth == 1 else None if depth < 1 else opened
    own, mine = (text[opened:], True) if opened is not None else (text, False)
    pic = re.search(r"\\usebackgroundtemplate\s*\{.*?\\includegraphics\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}", own, re.S)
    canvas = re.search(r"\\setbeamercolor\s*\{\s*background canvas\s*\}\s*\{[^}]*?bg\s*=\s*([^,}]+)", own)
    found = find(pic.group(1), ctx) if pic else None
    look = media(found) if found else colour(canvas.group(1), ctx) if canvas else None
    if pic and not found:
        ctx["absent"].append(pic.group(1).strip())
        deck.said(len(deck.slides), f"The background picture {pic.group(1).strip()} is not beside the file: it is left out.")
    if not mine and look:
        ctx["background"] = look
    look = look if mine else ctx.get("background")
    if isinstance(look, model.Media):
        slide.boxes.insert(0, model.Box("picture", 0.0, 0.0, deck.width, deck.height, media=look))
    elif look:
        slide.background = look
    if mine and look:
        deck.said(len(deck.slides), "Its background is the slide's own: " + ("a picture covering the slide." if isinstance(look, model.Media) else "a colour."))


def picture(opts, name, f):
    """\\includegraphics: a picture box from the file found beside the .tex (\\graphicspath, the usual extensions)."""
    name = name.strip().strip('"')
    found = find(name, f.ctx)
    if not found:
        f.ctx["missing"].append((f.n, name))
        f.par(force=True)
        f.text(f"[picture: {name}]", {}, raw=True)
        return f.par(force=True)
    pic = media(found)
    data, ext = pic.data, os.path.splitext(found)[1].lower()
    if ext not in common.PICTURES:
        f.said(f"The picture {os.path.basename(found)} is a {ext[1:].upper()} file, which a browser does not show: put in a PNG or SVG of it.")
    key = lambda k: (re.search(r"(?<![a-z])" + k + r"\s*=\s*([^,]+)", opts) or [None, None])[1]  # noqa: E731
    w, h, size = length(key("width"), f), length(key("height"), f), common.picture_size(data, common.sniff(data))  # (PNG, GIF, JPEG: the kinds pdflatex reads)
    if re.fullmatch(r"\s*\d*\.?\d+\s*", key("scale") or "") and size and not w:
        w = size[0] * float(key("scale")) * .3528 * f.ctx["mm"]
    if size and size[0] and size[1]:
        w, h = (w, w * size[1] / size[0]) if w and not h else (h * size[0] / size[1], h) if h and not w else (w, h)
    f.add("picture", media=pic, w=w or 0.0, h=h or 0.0)


def height(b, w):
    """A box's height in px, estimated from its words, rows or lines."""
    if b.kind == "picture":
        return (b.h or (b.w or w) * .6) * min(1, w / b.w if b.w else 1)
    if b.kind == "table":
        return len(b.rows) * BASE * 1.6
    if b.kind == "code":
        return (b.code.count("\n") + 2) * BASE * .84
    return sum(max(1, -(-sum(len(r.text) for r in p.runs) * BASE * .5 // w)) for p in b.paragraphs) * BASE * 1.35 + 8 if b.paragraphs else BASE * 3


def finish(f):
    """The frame's slide tidied, given its layout, and its boxes placed in their areas."""
    slide, deck = f.slide, f.deck
    for b in slide.boxes:
        b.paragraphs = tidy(b.paragraphs) if b.kind in ("body", "title") else b.paragraphs
    slide.boxes = [b for b in slide.boxes if b.kind not in ("body", "title") or b.paragraphs or any(b is t for t in f.ctx["tocs"])]
    kind, share = ("title" if slide.layout == "title" else "columns" if f.cols else "plain"), .5
    if kind == "columns":
        sizes = [length(w, f) or 1.0 for w in f.cols[:2]]
        share = sizes[0] / sum(sizes) if len(sizes) == 2 else .5
        first = next((k for k, b in enumerate(slide.boxes) if b.area in ("left", "right")), 0)
        for k, b in enumerate(slide.boxes):
            if b.area == "body":
                b.area = "left" if k < first else "right"
                f.said("Text above or below the columns is in the first or the last column.")
    key = kind if kind != "columns" else "two-col" if abs(share - .5) < .02 else f"two-col-{round(share * 100)}"
    slide.layout, W, H = key, deck.width, deck.height
    if key not in deck.layouts:
        title = model.Area("title", ["heading"], 64, 36, W - 128, 96)
        areas = ([model.Area("title", ["heading"], 64, H * .25, W - 128, 140), model.Area("body", ["any"], 64, H * .25 + 160, W - 128, H * .4)] if kind == "title"
                 else [title, model.Area("left", ["any"], 64, 148, (W - 168) * share, H - 184), model.Area("right", ["any"], 104 + (W - 168) * share, 148, (W - 168) * (1 - share), H - 184)]
                 if kind == "columns" else [title, model.Area("body", ["any"], 64, 148, W - 128, H - 184)])
        deck.layouts[key] = model.Layout(key, LABELS[kind], areas, header=kind != "title", footer=kind != "title", kind=kind)
    for a in deck.layouts[key].areas:
        boxes = [b for b in slide.boxes if b.area == a.name]
        need = [height(b, a.w) for b in boxes]
        k, y = min(1.0, a.h / max(sum(need), 1.0)), a.y
        for b, h in zip(boxes, need):
            b.x, b.y, b.w, b.h = a.x, y, min(b.w or a.w, a.w) * (k if b.kind == "picture" and b.h else 1) if b.kind == "picture" else a.w, h * k
            y += h * k
        if len(boxes) > 1 and f.n not in deck.estimated:
            deck.estimated.append(f.n)


def frame(body, opts, titles, deck, ctx):
    n = len(deck.slides) + 1
    slide = model.Slide(f"slide-{n}", "plain", hidden=ctx["appendix"])
    deck.slides.append(slide)
    f = Flow(deck, n, slide, ctx)
    own = re.search(r"label\s*=\s*\{?([^,\]}\s]+)", opts)  # (the frame's own label, and those inside it: what a cross reference may name)
    if own:
        ctx["labels"][own.group(1)] = (slide.id, True)
    for name in re.findall(r"\\label\s*(?:<[^>]*>)?\s*\{([^}]*)\}", body):
        ctx["labels"].setdefault(name.strip(), (slide.id, False))
    over = re.search(r"<([^>]*)>", opts)
    f.over = over.group(1) if over else None
    if "allowframebreaks" in opts:
        f.said("A frame that broke itself over several slides (allowframebreaks) is one slide: split it by hand where it runs over.")
    if titles and titles[0].strip():
        f.title(titles[0])
    if len(titles) > 1 and titles[1].strip():
        command("framesubtitle", "{" + titles[1] + "}", 0, {}, f)
    walk(body, {}, f)
    finish(f)
    events_of(f)


def events_of(f):
    """A frame whose overlays hide things again (<2-3>, \\only<2>) or alert text from a later slide (\\alert<2->): its
    clicks as events (model.Slide.events), each overlay after the first a click, its things given ids; its steps 0."""
    if not f.ranges and not f.alerts:
        return
    s = f.slide
    alive = {id(b) for b in s.boxes} | {id(p) for b in s.boxes for p in b.paragraphs}
    acts, given = {}, set()
    for k, b in enumerate(s.boxes):
        if not b.id:
            b.id = f"{s.id}-{k + 1}"
            given.add(b.id)
        for j, p in enumerate(b.paragraphs):
            if not p.id:
                p.id = f"{b.id}-{j + 1}"
                given.add(p.id)
            if p.step:
                acts.setdefault(p.step, []).append(model.Action("show", p.id))
        if b.step:
            acts.setdefault(b.step, []).insert(0, model.Action("show", b.id))
    # (Beamer's frame has as many overlays as the highest number it names: a range that ends on the last one never hides)
    overlays = max([c + 1 for c in acts] + [last for _things, last in f.ranges] + [v for _p, v in f.alerts] + [1])
    for things, last in f.ranges:
        for t in things:
            if id(t) in alive and last < overlays:
                acts.setdefault(last, []).append(model.Action("hide", t.id))
    for p, v in f.alerts:
        if id(p) in alive:
            acts.setdefault(v - 1, []).append(model.Action("highlight", p.id))
    named = {a.thing for xs in acts.values() for a in xs}
    if all(a.verb == "show" for xs in acts.values() for a in xs):  # (nothing hides or is lit after all: plain steps)
        for b in s.boxes:
            b.id = "" if b.id in given else b.id
            for p in b.paragraphs:
                p.id = "" if p.id in given else p.id
        return
    for b in s.boxes:  # (the ids given here only on what an event names)
        b.id = "" if b.id in given and b.id not in named else b.id
        b.step = 0
        for p in b.paragraphs:
            p.id, p.step = ("" if p.id in given and p.id not in named else p.id), 0
    s.events = ([model.Event("open", actions=acts.pop(0))] if 0 in acts else [])
    for c in range(1, max(acts, default=0) + 1):
        s.events.append(model.Event("click", actions=acts.get(c) or []))
    if any(not e.actions for e in s.events):
        f.said("An overlay where nothing changes is a click that does nothing, left out.")
        s.events = [e for e in s.events if e.actions]


def section(sub, title, deck, ctx):
    ctx["outer"] = ctx["outer"] if sub else title
    ctx["outline"].append((int(sub), title))
    named, start = f"{ctx['outer']}: {title}" if sub and ctx["outer"] else title, len(deck.slides)
    deck.sections[-1:] = ([] if deck.sections and deck.sections[-1].start == start else deck.sections[-1:]) + [model.Section(named, start)]


def scan(body, deck, ctx):
    """The document's frames, sections, notes and \\appendix, in order."""
    i = 0
    while (m := TOP.search(body, i)):
        before, word, j, i = body[i:m.start()], m.group(1), m.end(), m.end()
        if word.startswith(("begin", "frame")):
            (_, first, _, second), j = take(body, j, "vovo")
            opts, closed = (first or "") + (second or ""), True
            if word.startswith("begin"):
                close = env_end(body, j, "frame")
                if close is None:
                    nxt, closed = re.compile(r"\\begin\s*\{frame\}").search(body, j), False
                    close = (nxt.start(), nxt.start()) if nxt else (len(body), len(body))
                inner, i = body[j:close[0]], close[1]
            else:
                inner, i = group(body, j)
                if inner is None:
                    i = j
                    continue
            titles = []
            while word.startswith("begin") and len(titles) < 2 and inner.lstrip().startswith("{"):
                t, k = group(inner, 0)
                titles, inner = titles + [t], inner[k:]
            frame(inner, opts, titles, deck, ctx)
            background(before, deck.slides[-1], deck, ctx)
            if not closed:
                deck.said(len(deck.slides), "This frame has no \\end{frame}: it was read up to the next frame.")
        elif "section" in word or word.startswith("part"):
            (_, title), i = take(body, j, "oa")
            section(word.startswith("sub"), words(title, deck, ctx), deck, ctx)
        elif word == "appendix":
            ctx["appendix"] = True
            deck.said(0, "The slides after \\appendix are hidden slides: kept, and left out of the talk.")
        elif word == "againframe":
            (_, _, label), i = take(body, j, "voa")
            deck.said(0, f"A frame shown again (\\againframe{{{label}}}) is not repeated: put its slide in again by hand.")
        elif word == "note" and deck.slides:
            (_, inner), i = take(body, j, "oa")
            deck.slides[-1].notes += paragraphs_of(inner, Flow(deck, len(deck.slides), deck.slides[-1], ctx))
        elif word in ("maketitle", "titlepage"):
            frame("\\titlepage", "", [], deck, ctx)


def clean(text, ctx):
    """The text with verbatim parts kept aside (\\sdverbatim{n}, \\sdverb{n}) and comments taken out."""
    def keep(m):
        env, rest = m.group(1), m.group(2)
        a = re.match(r"[ \t]*\n?" if env.startswith(("verbatim", "semiverbatim")) else r"[ \t]*(\[[^\]\n]*\])?[ \t]*(\{[^}\n]*\})?[ \t]*\n?", rest)
        opts = a.group(0)
        language = re.search(r"language\s*=\s*(?:\[[^\]]*\])?\s*\{?([\w+#-]+)", opts) if env == "lstlisting" else re.search(r"\{([\w+#-]+)\}", opts) if env == "minted" else None
        ctx["verb"].append((env, language.group(1).lower() if language else "", rest[a.end():].rstrip(" \t").rstrip("\n")))
        return "\\sdverbatim{%d}" % (len(ctx["verb"]) - 1)

    def inline(code):
        ctx["verb"].append(("verb", "", code))
        return "\\sdverb{%d}" % (len(ctx["verb"]) - 1)
    text = re.sub(r"\\begin\s*\{(verbatim\*?|Verbatim\*?|lstlisting|minted|semiverbatim)\}(.*?)\\end\s*\{\1\}", keep, text, flags=re.S)
    text = re.sub(r"\\verb\*?([^\sA-Za-z*])(.*?)\1", lambda m: inline(m.group(2)), text)
    text = re.sub(r"\\(?:lstinline|mintinline\s*\{[^}]*\})(?:\[[^\]]*\])?(?:\{([^}]*)\}|([^\sA-Za-z{\[])(.*?)\2)", lambda m: inline(m.group(1) or m.group(3) or ""), text)
    return re.sub(r"(?<!\\)((?:\\\\)*)%[^\n]*(?:\n[ \t]*)?", r"\1", text)


def inputs(text, ctx, deck, depth=0):
    """\\input and \\include of files beside the .tex read in their place, one level deep."""
    def one(m):
        name = (m.group(1) or m.group(2)).strip()
        path = os.path.join(ctx["dir"], name if os.path.splitext(name)[1] else name + ".tex")
        if depth or not os.path.isfile(path):
            if not depth:
                ctx["absent"].append(name)
            deck.said(0, f"{name}, named by \\input, " + ("is inside a file that was itself input: it is not read." if depth else "is not beside the file: it is left out."))
            return ""
        deck.said(0, f"{os.path.basename(path)} (named by \\input) is read in its place.")
        with open(path, encoding="utf-8", errors="replace") as fh:
            return inputs(clean(fh.read(), ctx), ctx, deck, 1)
    return INPUT.sub(one, text)


def definitions(text, ctx):
    """The document's own commands that can be written out: {name: (how many arguments, body)}; the others' names."""
    macros, odd = {}, []
    for m in re.finditer(r"\\(?:re|provide)?newcommand\*?\s*\{?\s*\\([A-Za-z@]+)\s*\}?", text):
        (count, default), j = take(text, m.end(), "oo")
        body = group(text, j)[0]
        if body is not None and default is None and (count or "0").strip().isdigit():
            macros[m.group(1)] = (int(count or 0), body)
        elif body is not None:
            odd.append(m.group(1))
    for m in re.finditer(r"\\def\s*\\([A-Za-z@]+)([^{]*)\{", text):
        if re.fullmatch(r"\s*(#\d\s*)*", m.group(2)):
            macros[m.group(1)] = (m.group(2).count("#"), group(text, m.end() - 1)[0])
        else:
            odd.append(m.group(1))
    for m in re.finditer(r"\\DeclareMathOperator(\*?)\s*\{\s*\\([A-Za-z@]+)\s*\}\s*\{([^}]*)\}", text):
        macros[m.group(2)] = (0, "\\operatorname" + m.group(1) + "{" + m.group(3) + "}")
    for m in re.finditer(r"\\DeclarePairedDelimiter\s*\{?\s*\\([A-Za-z@]+)\s*\}?\s*\{([^}]*)\}\s*\{([^}]*)\}", text):  # (mathtools: \abs{x} as \left| x \right|)
        macros[m.group(1)] = (1, "\\left" + m.group(2).strip() + " #1 \\right" + m.group(3).strip())
    for name in OURS:  # (our own export's layout commands: not written out, passed over as QUIET says)
        macros.pop(name, None)
    return macros, odd


def expand(text, macros, used):
    """The text with the document's own commands written out (TeX's way: the spaces after one without arguments go)."""
    if not macros:
        return text
    pattern = re.compile(r"\\(" + "|".join(map(re.escape, sorted(macros, key=len, reverse=True))) + r")(?![A-Za-z@])")
    for _ in range(10):
        out, i = [], 0
        while (m := pattern.search(text, i)):
            count, body = macros[m.group(1)]
            j = re.compile(r"[ \t]*").match(text, m.end()).end() if not count else m.end()
            for k in range(1, count + 1):
                value, j = arg(text, j)
                body = body.replace(f"#{k}", value)
            if body.endswith("\\xspace"):  # (xspace: the space TeX ate given back where words follow)
                body = body[:-7] + (" " if not count and j > m.end() and text[j:j + 1].isalnum() else "")
            elif re.search(r"\\[A-Za-z@]+$", body) and text[j:j + 1].isalpha():
                body += "{}"  # (a command at the body's end kept apart from the letters after it)
            out += [text[i:m.start()], body]
            i = j
            used.add(m.group(1))
        if not out:
            return text
        text = "".join(out) + text[i:]
    return text


def fonts_of(pre):
    """The fonts the preamble names (FONT_PACKAGES, fontspec's \\setsansfont, \\setmainfont, \\setmonofont) as the model's
    Theme.fonts: body and heading Beamer's sans-serif (its serif under \\usefonttheme{serif}), mono the code's."""
    found = {}
    for m in re.finditer(r"\\usepackage\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}", pre):
        for name in (n.strip() for n in m.group(1).split(",")):
            found.update(FONT_PACKAGES.get(name, {}))
    for role, word in (("sans", "sans"), ("serif", "main"), ("mono", "mono")):
        m = re.search(r"\\set" + word + r"font\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}", pre)
        if m and m.group(1).strip():
            found[role] = m.group(1).strip()
    serif = re.search(r"\\usefonttheme\s*\{serif\}", pre)  # (not [onlymath]{serif}: only the maths is serif then)
    text = found.get("serif" if serif else "sans")
    return {**({"body": text, "heading": text} if text else {}), **({"mono": found["mono"]} if found.get("mono") else {})}


def setup(pre, body, deck, ctx):
    """The preamble: size, fields, theme, colours, theorems, own commands, pictures' folders and .bib files."""
    whole = pre + body
    m = re.search(r"\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}", pre)
    ctx["class"] = m.group(2).strip() if m else ""
    ratio = re.search(r"aspectratio\s*=\s*(\d+)", (m.group(1) or "") if m else "")
    if ratio and ratio.group(1) not in PAPER:
        deck.said(0, f"The aspect ratio {ratio.group(1)} is not known: the slides are 4:3.")
    wide, high = PAPER.get(ratio.group(1) if ratio else "43", PAPER["43"])
    # A page of its own after the class (\geometry{paperwidth=…, paperheight=…}, as beamer_out writes a size of one's own).
    g = re.search(r"\\geometry\s*\{([^}]*)\}", pre)
    page = {side: float(v) * {"mm": 1, "cm": 10, "in": 25.4, "pt": 25.4 / 72.27}[unit]
            for side, v, unit in re.findall(r"paper(width|height)\s*=\s*([\d.]+)\s*(mm|cm|in|pt)", g.group(1) if g else "")}
    if page.get("width") and page.get("height"):
        wide, high = page["width"], page["height"]
    deck.width, deck.height, ctx["mm"] = round(720 * wide / high, 2), 720.0, 720 / high
    themes = re.findall(r"\\use(color|font|inner|outer|)theme\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}", pre)
    # The section at the top of the slides: a theme or outer theme whose headline shows it, or a headline of its own that does.
    own = re.search(r"\\setbeamertemplate\s*\{headline\}\s*(?:\[[^\]]*\])?\s*\{(.*)", pre, re.S)
    deck.header = any(name.strip() in HEADLINES for kind, name in themes if kind in ("", "outer")) or bool(own and re.search(r"\\insert(sub)?section", own.group(1)[:400]))
    if themes:
        deck.said(0, "Its Beamer theme (" + ", ".join(f"{name} ({kind or 'the'} theme)" if kind else name for kind, name in themes) + ") is not carried: the presentation has the tool's generic theme.")
    deck.theme.fonts.update(fonts_of(pre))
    g = re.search(r"\\graphicspath\s*\{((?:\s*\{[^{}]*\})*)\s*\}", whole)
    ctx["graphics"] = re.findall(r"\{([^{}]*)\}", g.group(1)) if g else []
    for m in re.finditer(r"\\definecolor\s*\{([^}]*)\}\s*\{([^}]*)\}\s*\{([^}]*)\}", whole):
        ctx["colours"][m.group(1).strip()] = colour(m.group(3), ctx, m.group(2).strip()) or ""
    for m in re.finditer(r"\\colorlet\s*\{([^}]*)\}\s*\{([^}]*)\}", whole):
        ctx["colours"][m.group(1).strip()] = colour(m.group(2), ctx) or ""
    for m in re.finditer(r"\\newtheorem\*?\s*\{([^}]*)\}\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}", whole):
        ctx["theorems"][m.group(1).strip()] = m.group(2).strip()
    ctx["macros"], odd = definitions(whole, ctx)
    if odd:
        deck.said(0, "Its own commands with optional or delimited arguments are not written out: " + ", ".join("\\" + k for k in sorted(set(odd))) + ".")
    for k in ("title", "subtitle", "author", "institute", "date"):
        m = re.search(r"\\" + k + r"(?![A-Za-z])", whole)
        if m:
            ctx["fields"][k] = expand(take(whole, m.end(), "oa")[0][1], ctx["macros"], ctx["used"])
    bibs = [name.strip() for m in re.finditer(r"\\(?:bibliography|addbibresource)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}", whole) for name in m.group(1).split(",") if name.strip()]
    for name in bibs:
        path = os.path.join(ctx["dir"], name if name.endswith(".bib") else name + ".bib")
        if os.path.isfile(path):
            deck.meta.setdefault("bibliography", []).append(path)
        else:
            ctx["absent"].append(os.path.basename(path))
            deck.said(0, f"The bibliography {os.path.basename(path)} is not beside the file.")
    if re.search(r"\\AtBegin(?:Sub)?[Ss]ection", pre):
        deck.said(0, "The slides Beamer makes by itself at each section's start (\\AtBeginSection) are not made.")
    if re.search(r"\\logo\s*\{", whole):
        deck.said(0, "The logo (\\logo) is not carried.")


def crossrefs(deck, labels):
    """Links to labels ("#label:<name>", made while reading) to the slides holding them: \\pageref to any label, and
    \\ref, \\autoref, \\cref and \\nameref to a frame's own (label=), are cross references showing that slide's number (its
    title for \\nameref); \\hyperlink to a frame's label a link to it, a cross reference when its words are that slide's
    number or title. Any other reference is its label's name, as before."""
    shown = [s for s in deck.slides if not s.hidden]
    now = {s.id: (str(n), next(("".join(r.text for p in b.paragraphs for r in p.runs).strip() for b in s.boxes if b.kind == "title"), ""))
           for n, s in enumerate(shown, 1)}
    for n, slide in enumerate(deck.slides, 1):
        for r in (r for b in slide.boxes for p in b.paragraphs for r in p.runs if r.link.startswith("#label:")):
            target, framed = labels.get(r.link[7:], ("", False))
            kind, r.link, r.show = r.show, "", ""
            if kind == "link":
                r.link = "#" + target if framed else ""
                r.show = next((show for show, value in zip(("number", "title"), now.get(target, ("", ""))) if value and r.text.strip() == value), "")
            elif target and (kind == "pageref" or (framed and kind != "eqref")):
                r.link, r.show = "#" + target, "title" if kind == "nameref" else "number"
                r.text = now.get(target, (r.text, r.text))[r.show == "title"] or r.text
            else:
                deck.said(n, "A cross reference to anything but a frame (\\ref, \\eqref to an equation, a figure) is its label's name: the numbers LaTeX gives are not carried.")


def read(path):
    """The presentation at `path` as a model.Presentation; NotBeamer when it is not one."""
    shown = os.path.basename(path)
    if os.path.splitext(path)[1].lower() != ".tex":
        raise NotBeamer(f"{shown} is not a LaTeX file (.tex)")
    try:
        with open(path, "rb") as fh:
            data = fh.read()
    except OSError as error:
        raise NotBeamer(f"{shown} could not be read ({error.strerror or error})") from error
    deck = model.Presentation(os.path.splitext(shown)[0])
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:  # (an older file in latin1, latin9 or Windows' own: their letters as they were meant)
        text = data.decode("cp1252", errors="replace")
        deck.said(0, "The file is not UTF-8: it was read as Latin-1 (Windows-1252); check its accented letters.")
    ctx = {"dir": os.path.dirname(os.path.abspath(path)), "verb": [], "unknown": set(), "tocs": [], "outline": [], "outer": "", "appendix": False,
           "feet": {}, "theorems": dict(THEOREMS), "colours": {}, "fields": {}, "used": set(), "missing": [], "absent": [], "labels": {}}
    try:
        text = inputs(clean(text, ctx), ctx, deck)
        parts = re.split(r"\\begin\s*\{document\}", text, maxsplit=1)
        pre, body = parts if len(parts) == 2 else ("", text)
        body = re.split(r"\\end\s*\{document\}", body)[0]
        setup(pre, body, deck, ctx)
        scan(expand(body, ctx["macros"], ctx["used"]), deck, ctx)
    except (RecursionError, IndexError, KeyError, ValueError, TypeError, AttributeError) as error:
        raise NotBeamer(f"{shown} could not be read as a Beamer presentation ({type(error).__name__}: {error})") from error
    if not deck.slides:
        raise NotBeamer(f"{shown} has no frames: it is not a Beamer presentation" + (f" (its class is {ctx['class']})" if ctx["class"] not in ("", "beamer") else ""))
    for box in ctx["tocs"]:
        box.paragraphs = [model.Paragraph([model.Run(title)], level=level + 1, list="number") for level, title in ctx["outline"]]
    deck.sections = [s for s in deck.sections if s.start < len(deck.slides)]
    deck.header = deck.header if deck.sections else None  # (no sections: nothing to show at the top)
    if ctx["used"]:
        deck.said(0, "Its own commands are written out where they are used, maths included: " + ", ".join("\\" + k for k in sorted(ctx["used"])) + ".")
    if ctx["unknown"]:
        deck.said(0, "Commands it does not know are left out, their words kept: " + ", ".join("\\" + k for k in sorted(ctx["unknown"])) + ".")
    crossrefs(deck, ctx["labels"])
    lost = ctx["missing"]
    for n, name in lost if len(lost) < 3 else []:
        deck.said(n, f"The picture {name} is not beside the file: its name stands in its place.")
    if len(lost) >= 3:
        deck.said(0, f"{len(lost)} pictures are not beside the file (" + ", ".join(dict.fromkeys(name for _n, name in lost)) + "): each one's name stands in its place.")
    if ctx["absent"] or lost:
        deck.meta["missing"] = list(dict.fromkeys(ctx["absent"] + [name for _n, name in lost]))
    deck.gather()
    deck.title = words(ctx["fields"].get("title", ""), deck, ctx) or next(("".join(r.text for r in b.paragraphs[0].runs) for s in deck.slides for b in s.boxes if b.kind == "title" and b.paragraphs), "")
    return deck
