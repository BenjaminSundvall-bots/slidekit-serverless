"""The neutral model (model.py) as a Beamer presentation: a .tex file and, beside it, a folder
<stem>-files/ with its pictures, compiling with a plain pdflatex run twice. Standard library only.

Packages: beamer (it brings graphicx, hyperref and xcolor), fontenc (T1), amsmath and amssymb; tikz (part of pgf,
which beamer needs) when something is placed by hand, drawn or struck through; listings when there
is code. Nothing else, so TeX Live's basic scheme with latex-recommended compiles it: no multirow
(a cell merged down has its text in its first row), no ulem or soul (strikethrough is a tikz line),
no colortbl (cells' colours left out), no textpos (things placed by hand are one tikz picture in the page's
coordinates, painted over the frame's text: on a frame of its own text from LaTeX's shipout/foreground hook, which
needs no page mark; on a title or section slide a remember-picture overlay, which needs a second run to find the
page). A frame whose text runs over its page has its text made smaller in the second run (FIT). A theme font's package that is in TeX Live's fonts-extra,
not fonts-recommended (carlito, caladea, FiraSans, roboto, inconsolata: EXTRA), is loaded only where it is installed
(\\IfFileExists), else Beamer's own font is drawn, said; Inter and Georgia (Gelasio), also in fonts-extra, by their
font family's name where its T1 font definition file is installed (FAMILIES).

Placement (where(): the one place it is decided): what the layout places (Box.role or area) flows
as Beamer does it: the title box is the frame's title, text paragraphs and itemize/enumerate by
level, areas side by side as columns with their widths, pictures scaled into their share; things
placed by hand stand at their place in the overlay, in front of the flow; a picture covering the
slide is its background. Characters a plain pdflatex cannot draw are declared once, as the nearest
LaTeX or a "?" (said). Choices: slide notes go into \\note under a line "Slide notes"; hidden slides
come after \\appendix; click steps are \\pause where the flow's steps go up one at a time and nothing
stands by hand, else \\uncover; every picture covering the slide is a layer of its background, one on a click
from that overlay (\\only in \\usebackgroundtemplate, the overlay named in the frame too); SVG, WebP, GIF and AVIF pictures are written beside all the same,
with a framed box of their name where they stand; video and sound are links (a video with a poster that picture, linking
to it); crops are left out.
Citations (Run.cite) are \\cite[page]{keys} when the presentation has a References slide: that frame is
\\bibliography with BibTeX's own style plain (no natbib or biblatex), the .bib files of meta["bibliography"]
merged into one beside the .tex; without one they are their words as last drawn.

write(p, out) reads the model and the .bib files it names, nothing else. The report's sentences are said where they
are met (frame(), hand_once(), the things' functions, declare(), citations()) and, for the whole file, in write().
"""
import hashlib
import os
import re
import unicodedata
from collections import Counter
from dataclasses import replace

from . import common, model

PAPERS = {"169": (160, 90), "1610": (160, 100), "149": (140, 90), "141": (148.5, 105), "43": (128, 96), "54": (125, 100), "32": (135, 90)}  # (141: A4's proportions)
READS = (".png", ".jpg", ".jpeg", ".pdf")  # what pdflatex's \includegraphics reads
ROOM = 0.68  # the most of the page's height a picture in the flow takes: what is left under the title, the section bar and the footer
# A frame whose text runs over the page has its text made smaller until it fits; a frame that fits is left as it is.
# The first run measures: Beamer's shrink hook (\beamer@shrinkframebox, after each slide's text is boxed, where both the
# text's height and the room for it are known) is turned on from inside each frame (\sdflow), its factors at 1 so that
# nothing else changes, and made to measure only: a slide that runs over writes by how much to the .aux (\sdover).
# The second run reads that: only those frames' text (\sdflow ... \sdflowend, the layout's flow, not the things placed
# by hand, which stay at their places, nor the background) is set wider by the room it lacked and scaled down to fit,
# as Beamer's [shrink] does. A frame that fits gets no box at all: its pages are as without this. Each run writes
# what it read again, so a third run changes nothing.
FIT = [r"\makeatletter",
       r"\newbox\sd@flowbox\newdimen\sd@d\def\beamer@shrinkfactor{1}\def\beamer@shrinkfactorinv{1}",
       r"\newcommand{\sdover}[3]{\@ifundefined{sd@d@#1}{\expandafter\xdef\csname sd@d@#1\endcsname{#2}\expandafter\xdef\csname sd@r@#1\endcsname{#3}}{%",
       r"  \ifdim#2>\csname sd@d@#1\endcsname\expandafter\xdef\csname sd@d@#1\endcsname{#2}\fi",
       r"  \ifnum#3<\csname sd@r@#1\endcsname\relax\expandafter\xdef\csname sd@r@#1\endcsname{#3}\fi}}",
       # (overfull as TeX finds it: the slide's text set to its room, quietly; only then by the text's natural height over it)
       r"\def\beamer@shrinkframebox{\sd@d=\dimexpr\ht\beamer@framebox+\dp\beamer@framebox-\beamer@frametextheight\relax",
       r"  {\vfuzz\maxdimen\vbadness\@M\setbox\z@\vbox to\beamer@frametextheight{\unvcopy\beamer@framebox}\xdef\sd@b{\the\badness}}",
       r"  \ifnum\sd@b>\@M\else\sd@d=\z@\fi",
       r"  \@ifundefined{sd@d@\the\c@framenumber}{\ifdim\sd@d>\z@\immediate\write\@auxout{\string\sdover{\the\c@framenumber}{\the\sd@d}%",
       r"    {\the\numexpr\beamer@frametextheight*1000/\dimexpr\ht\beamer@framebox+\dp\beamer@framebox\relax\relax}}\fi}{%",
       r"    \advance\sd@d by\csname sd@d@\the\c@framenumber\endcsname\relax",
       r"    \immediate\write\@auxout{\string\sdover{\the\c@framenumber}{\the\sd@d}{\csname sd@r@\the\c@framenumber\endcsname}}}}",
       r"\newcommand{\sdflow}{\global\beamer@shrinktrue\@ifundefined{sd@d@\the\c@framenumber}{\let\sdflowend\relax}{\let\sdflowend\sd@fit",
       r"  \setbox\sd@flowbox\vbox\bgroup\hsize=\dimexpr\hsize*1000/\csname sd@r@\the\c@framenumber\endcsname\relax",
       r"  \textwidth=\hsize\linewidth=\hsize\columnwidth=\hsize}}",
       r"\def\sd@fit{\par\egroup\sd@d=\dimexpr\ht\sd@flowbox+\dp\sd@flowbox\relax",
       r"  \sd@d=\dimexpr1pt*\dimexpr\sd@d-\csname sd@d@\the\c@framenumber\endcsname\relax/\sd@d\relax",
       r"  \ifdim\sd@d>\dimexpr\csname sd@r@\the\c@framenumber\endcsname pt/1000\relax\sd@d=\dimexpr\csname sd@r@\the\c@framenumber\endcsname pt/1000\relax\fi",
       r"  \hbox{\scalebox{\strip@pt\sd@d}{\box\sd@flowbox}}}",
       # (a frame's things placed by hand, built for this page and painted over it when it is shipped out, from its top left corner)
       r"\newbox\sd@hand\def\sdhand{\global\setbox\sd@hand\hbox\bgroup}\def\sdhandend{\egroup\AddToHookNext{shipout/foreground}{\box\sd@hand}}",
       r"\makeatother"]
TYPES = {**common.EXTENSION, "application/pdf": ".pdf"}  # a file's content type → the extension it is written with
SPECIAL = {"\\": "\\textbackslash{}", "#": "\\#", "$": "\\$", "%": "\\%", "&": "\\&", "_": "\\_", "{": "\\{", "}": "\\}", "~": "\\textasciitilde{}",
           "^": "\\textasciicircum{}", "<": "\\textless{}", ">": "\\textgreater{}", "|": "\\textbar{}", "`": "\\textasciigrave{}", "\u00a0": "~", "\u00ad": "\\-"}
SIZES = ((0.55, "tiny"), (0.73, "scriptsize"), (0.82, "footnotesize"), (0.91, "small"), (1.0, ""), (1.09, "large"), (1.31, "Large"), (1.57, "LARGE"), (1.89, "huge"), (2.26, "Huge"))
LANGS = {k: v for v in ("Python", "C", "Java", "HTML", "XML", "bash", "sh", "SQL", "R", "Matlab", "Ruby", "Perl", "PHP", "Haskell", "Fortran", "Lisp", "Octave",
                        "Prolog", "make", "Pascal", "Ada", "Scilab", "VHDL", "Verilog", "Gnuplot", "erlang", "tcl", "Mathematica", "TeX") for k in (v.lower(),)}
LANGS.update({"cpp": "C++", "c++": "C++", "shell": "bash", "zsh": "bash", "console": "bash", "latex": "{[LaTeX]TeX}", "tex": "{[LaTeX]TeX}", "makefile": "make", "py": "Python"})
# pdflatex's standard font packages (TeX Live's own) by the family (small letters) they draw: (the line, its kind, the font
# drawn). Arial, Calibri, Cambria, Times New Roman and Courier New by the free fonts with their letter widths.
_HELVET, _TIMES, _COURIER = ("\\usepackage[scaled=0.92]{helvet}", "sans", "Helvetica"), ("\\usepackage{mathptmx}", "serif", "Times"), ("\\usepackage{courier}", "mono", "Courier")
FONT_PACKAGES = {"helvetica": _HELVET, "arial": _HELVET, "liberation sans": _HELVET, "times": _TIMES, "times new roman": _TIMES, "liberation serif": _TIMES,
                 "courier": _COURIER, "courier new": _COURIER, "liberation mono": _COURIER, "carlito": ("\\usepackage[sfdefault]{carlito}", "sans", "Carlito"),
                 "calibri": ("\\usepackage[sfdefault]{carlito}", "sans", "Carlito"), "caladea": ("\\usepackage{caladea}", "serif", "Caladea"),
                 "cambria": ("\\usepackage{caladea}", "serif", "Caladea"), "palatino": ("\\usepackage{mathpazo}", "serif", "Palatino"),
                 "palatino linotype": ("\\usepackage{mathpazo}", "serif", "Palatino"), "fira sans": ("\\usepackage[sfdefault]{FiraSans}", "sans", "Fira Sans"),
                 "roboto": ("\\usepackage[sfdefault]{roboto}", "sans", "Roboto"), "latin modern sans": ("\\usepackage{lmodern}", "sans", "Latin Modern Sans"),
                 "latin modern roman": ("\\usepackage{lmodern}", "serif", "Latin Modern Roman"), "tex gyre heros": ("\\usepackage{tgheros}", "sans", "TeX Gyre Heros"),
                 "tex gyre termes": ("\\usepackage{tgtermes}", "serif", "TeX Gyre Termes"), "inconsolata": ("\\usepackage{inconsolata}", "mono", "Inconsolata")}
# Those not in TeX Live's fonts-recommended (they are in fonts-extra): loaded only where they are installed (\IfFileExists).
EXTRA = {"carlito", "caladea", "FiraSans", "roboto", "inconsolata"}
# Fonts of TeX Live's fonts-extra used by their LaTeX family's name, where its T1 font definition file is installed: (the
# family, its kind, the font drawn, its package). TeX Live's package database (texlive.tlpdb, read offline on 2026-12-09)
# lists inter and gelasio, each with a .sty and T1<family>.fd files for pdflatex (T1Inter-TLF.fd, T1Gelasio-TLF.fd:
# NFSS names a font definition file by encoding and family), but their packages' options could not be read offline (the
# packages and their documentation are not installed), so no option is used: the family is set by its name instead.
# Not compiled with the fonts installed (fonts-extra is not installed here); without them, Beamer's own font is drawn.
FAMILIES = {"inter": ("Inter-TLF", "sans", "Inter", "inter"), "georgia": ("Gelasio-TLF", "serif", "Gelasio", "gelasio"),
            "gelasio": ("Gelasio-TLF", "serif", "Gelasio", "gelasio")}
# What pdflatex's utf8 draws in its default fonts (OT1); every other character is declared in the preamble.
SAFE = (set(map(chr, range(32, 127))) | set("\n¡£§©¶¿–—‘’“”…•†‡") | {chr(c) for c in range(0xC0, 0x100) if chr(c) not in "×÷ÐðÞþ"}
        | {chr(c) for c in range(0x100, 0x17F) if c not in (0x110, 0x111, 0x126, 0x127, 0x132, 0x133, 0x138, 0x13F, 0x140, 0x149, 0x14A, 0x14B, 0x166, 0x167)})
M = "\\ensuremath{\\%s}"
SYMBOLS = {**{c: M % n for c, n in zip("→←↔⇒⇐⇔↑↓×÷±∓≤≥≠≈∞∑∏√∫∂∇∈∉⊂⊆∪∩∅∀∃¬∧∨·≡∝′✓✔✗✘★☆▶►▸◀■□●○◆",
                                       ("rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow uparrow downarrow times div pm mp leq geq neq approx infty sum prod "
                                        "surd int partial nabla in notin subset subseteq cup cap emptyset forall exists neg wedge vee cdot equiv propto prime checkmark checkmark "
                                        "times times bigstar star blacktriangleright blacktriangleright blacktriangleright blacktriangleleft blacksquare square bullet circ blacklozenge").split())},
           "°": "\\ensuremath{^\\circ}", "µ": M % "mu", "−": "\\ensuremath{-}", "²": "\\textsuperscript{2}", "³": "\\textsuperscript{3}", "¹": "\\textsuperscript{1}",
           "¼": "1/4", "½": "1/2", "¾": "3/4", "«": "\\textless\\textless{}", "»": "\\textgreater\\textgreater{}", "‹": "\\textless{}", "›": "\\textgreater{}", "Ð": "D", "ð": "d",
           "Þ": "Th", "þ": "th", "€": "EUR", "¢": "c", "¥": "Y", "™": "\\textsuperscript{TM}", "®": "(R)", "ª": "\\textsuperscript{a}", "º": "\\textsuperscript{o}",
           "‚": ",", "„": ",,", "\u00a0": "~", "\u2009": "\\,", "\u202f": "\\,", "\u2002": " ", "\u2003": " ", "\u200b": "", "\ufeff": "", "‐": "-", "‑": "-", "¦": "\\textbar{}", "ο": "o", "▾": M % "blacktriangledown", "▴": M % "blacktriangle", "⋯": M % "cdots",
           "↺": M % "circlearrowleft", "↻": M % "circlearrowright", "⌘": M % "#", "⇧": M % "Uparrow", "↵": M % "hookleftarrow", "✕": M % "times", "∘": M % "circ"}
SHAPES = {"rect": "rectangle", "rounded": "rectangle", "ellipse": "ellipse", "circle": "ellipse", "diamond": "diamond", "star": "star,star points=5",
          "triangle": "isosceles triangle,isosceles triangle stretches,shape border rotate=90", "pentagon": "regular polygon,regular polygon sides=5",
          "hexagon": "regular polygon,regular polygon sides=6", "octagon": "regular polygon,regular polygon sides=8"}
ARROWS = {"arrow": ((0, .5, 1, .5), "end"), "arrow-left": ((1, .5, 0, .5), "end"), "arrow-up": ((.5, 1, .5, 0), "end"), "arrow-down": ((.5, 0, .5, 1), "end"),
          "arrow-left-right": ((0, .5, 1, .5), "both")}
ASCII = {"→": "->", "←": "<-", "↔": "<->", "⇒": "=>", "⇐": "<=", "≤": "<=", "≥": ">=", "≠": "!=", "×": "x", "÷": "/", "·": ".", "•": "*", "…": "...",
         "–": "-", "—": "--", "−": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "«": "<<", "»": ">>", "°": "deg", "µ": "u", "ß": "ss", "æ": "ae", "Æ": "AE",
         "ø": "o", "Ø": "O", "œ": "oe", "Œ": "OE", "ł": "l", "Ł": "L", " ": " ", "✓": "v", "✗": "x"}
GREEK = {"GAMMA", "DELTA", "THETA", "LAMDA", "XI", "PI", "SIGMA", "UPSILON", "PHI", "PSI", "OMEGA"}
CAPITAL = dict(zip("ALPHA BETA EPSILON ZETA ETA IOTA KAPPA MU NU OMICRON RHO TAU CHI".split(), "ABEZHIKMNOPTX"))


class Out:
    """The presentation, its scale, the files written beside it and what the preamble needs."""

    def __init__(self, p, out):
        self.p, self.need, self.hexes, self.odd, self.files, self.taken, self.code = p, set(), set(), {}, {}, set(), set()
        stem = os.path.splitext(os.path.basename(out))[0]
        self.rel = re.sub(r"[^A-Za-z0-9_.-]+", "-", stem) + "-files"
        self.folder = os.path.join(os.path.dirname(os.path.abspath(out)), self.rel)
        # Beamer's aspectratio nearest the slide's; where that is not its proportions (a size of one's own: portrait,
        # 5:4 is one, 9:16 is not), the page is that paper's height and as wide as the slide's proportions make it,
        # \geometry{paperwidth, paperheight} after the class (preamble(): pdflatex takes it, Beamer's margins kept).
        self.paper = min(PAPERS, key=lambda k: abs(PAPERS[k][0] / PAPERS[k][1] - p.width / p.height))
        wide, high = PAPERS[self.paper]
        self.page = None if abs(wide / high / (p.width / p.height) - 1) < 0.001 else (high * p.width / p.height, high)
        self.scale = high / p.height if self.page else wide / p.width  # mm per slide unit: the one place the model's units are scaled
        self.labels, self.used = {s.id: re.sub(r"[^A-Za-z0-9-]+", "-", s.id) for s in p.slides}, Counter()
        self.base = p.theme.sizes.get("base", 32)
        self.bib, self.refs = "", None  # (the .bib's stem beside the .tex and the References slide, when citations are \cite)

    def note(self, kind, sn):
        self.odd.setdefault(kind, []).append(sn)


def num(v):
    return ("%.3f" % v).rstrip("0").rstrip(".")


def mm(o, v):
    return num(v * o.scale) + "mm"


def esc(text):
    """Text for LaTeX: every special character escaped (never used on maths or code); control characters dropped."""
    out = "".join(SPECIAL.get(c, " " if c in "\t\n" else c) for c in str(text) if c in "\t\n" or ord(c) >= 160 or 32 <= ord(c) < 127)
    return out.replace("--", "-{}-").replace("--", "-{}-")


def colour(o, c):
    """A model colour as an xcolor name (a role: sd-<role>; own colours defined in the preamble), "" for none."""
    if not isinstance(c, str):
        return ""
    if c in model.ROLES:
        return "sd-" + c
    if model.HEX.fullmatch(c):
        o.hexes.add(c[1:].upper())
        return "sd" + c[1:].upper()
    return ""


def sized(ratio, text, block=False):
    """`text` in the LaTeX size nearest `ratio` of the box's size, unchanged when that is \\normalsize (SIZES: within about 5 %;
    a wider band would swallow \\small and \\large, 0.91 and 1.09)."""
    if not ratio:
        return text
    name = min(SIZES, key=lambda s: abs(s[0] - ratio))[1]
    # ({} after the size when the text starts with a space: TeX drops every space after a command's name)
    return "{\\%s%s%s%s}" % (name, "{}" if text[:1].isspace() else " ", text, "\\endgraf" if block else "") if name else text


def url(u):
    return re.sub(r"[{}\\ ]", lambda m: "%%%02X" % ord(m.group(0)), u).replace("%", "\\%").replace("#", "\\#")


# ---------------------------------------------------------------- text

def look(o, r, s, base):
    """A piece of a run in its look: code, sub/sup, bold, italic, underline, strike, highlight, colour, size, link."""
    if r.code:  # (a line may break after each /, so that a long path does not run out of its column)
        s = "\\texttt{" + s.replace("/", "/\\allowbreak{}") + "}"
    if r.baseline in ("sub", "sup"):
        s = "\\text%sscript{%s}" % ("sub" if r.baseline == "sub" else "super", s)
    if r.caps in ("all", "small"):  # (drawn in capitals, the letters in the file as typed)
        s = "\\%s{%s}" % ("MakeUppercase" if r.caps == "all" else "textsc", s)
    for on, name in ((r.bold, "textbf"), (r.italic, "textit"), (r.underline, "underline")):
        s = "\\%s{%s}" % (name, s) if on else s
    if r.strike:
        o.need.add("tikz")
        s = "\\sdstrike{" + s + "}"
    if colour(o, r.highlight) and r.highlight != "none":
        s = "{\\fboxsep=1pt\\colorbox{%s}{%s}}" % (colour(o, r.highlight) + ("!35" if r.highlight in model.ROLES else ""), s)
    shade = colour(o, r.colour) if r.colour != "none" else ""
    s = "\\textcolor{%s}{%s}" % (shade or "sd-accent", s) if shade or r.link else s
    s = sized(r.size / base if r.size and base else 0, s)
    if r.link.startswith("#"):
        return "\\hyperlink{%s}{%s}" % (o.labels[r.link[1:]], s) if r.link[1:] in o.labels else s
    return "\\href{%s}{%s}" % (url(r.link), s) if r.link else s


def line(o, runs, base):
    """A paragraph's runs as LaTeX: maths passed as it is (even across runs), the rest escaped in its look."""
    full = "".join(r.text for r in runs)
    bounds, k = [], 0
    for r in runs:
        bounds.append((k, k + len(r.text), r))
        k += len(r.text)
    maths = [(m.start(), m.end(), m) for m in model.EQUATION.finditer(full)]
    cuts = sorted({0, len(full)} | {a for a, _b, _r in bounds} | {x for a, b, _m in maths for x in (a, b)})
    out = []
    for a, b in zip(cuts, cuts[1:]):
        m = next((m for s0, e, m in maths if s0 <= a < e), None)
        if m:
            out += [("\\[" + m.group(3) + "\\]") if m.group(3) is not None else m.group(0)] if m.start() == a else []
            continue
        s0, r = next((s0, r) for s0, e, r in bounds if s0 <= a < e)
        if o.bib and citable(r):  # (a citation: \cite, BibTeX drawing it; written once, at the run's start)
            out += [look(o, replace(r, link=""), "\\cite%s{%s}" % ("[%s]" % esc(r.page) if r.page.strip() else "", ",".join(keys_of(r))), base)] if a == s0 else []
            continue
        for i, piece in enumerate(full[a:b].split("\n")):
            out += ["\\newline "] * bool(i) + ([look(o, r, esc(piece), base)] if piece else [])
    while out and out[0] == "\\newline ":
        out.pop(0)
    while out and out[-1] == "\\newline ":
        out.pop()
    return "".join(out)


def keys_of(r):
    return [k.strip() for k in r.cite.split(",") if k.strip()]


def citable(r):
    """A run that is a citation BibTeX can look up: its keys plain (no space, brace, comma, % or #)."""
    return bool(keys_of(r)) and all(re.fullmatch(r"[^\s{}%#\\~,]+", k) for k in keys_of(r))


def bibtex(paths):
    """The .bib files' entries as one file's text, a later file's entry winning over an earlier's of the same key."""
    entries = {}
    for path in paths:
        if os.path.isfile(path):
            with open(path, encoding="utf-8", errors="replace") as f:
                for piece in re.split(r"(?m)^(?=\s*@)", f.read()):
                    found = re.match(r"\s*@(\w+)\s*[{(]\s*([^,\s]*)", piece)
                    if found:  # (@string, @preamble and @comment each one of their own)
                        entries[found[2] if found[1].lower() not in ("string", "preamble", "comment") else f"{found[1]}:{len(entries)}"] = piece.strip()
    return "\n\n".join(entries.values()) + "\n" if entries else ""


def paras(o, paragraphs, base, sn, steps=None):
    """Paragraphs as LaTeX: lists as itemize/enumerate nested by level (three at most), the rest as paragraphs.
    steps: the flow's clicks ({"pause": \\pause or not, "last": the click reached, "box": the box's own}) for
    Paragraph.step: \\pause before it, else \\item<n-> or an uncoverenv; None leaves them out (cells, notes)."""
    out, stack = [], []
    for para in paragraphs:
        text, level = line(o, para.runs, base), min(para.level, 3)
        sizes = {r.size for r in para.runs if r.text.strip()}
        if len(sizes) == 1 and all(sizes) and base:  # (every word in one size: the lines spaced for it, as the paragraph's own size)
            text = sized(next(iter(sizes)) / base, text, True)
        click = para.step if steps and para.step > steps["box"] else 0
        until = (getattr(o, "until", None) or {}).get(id(para), "") if steps else ""  # (an event's hide and highlight: overlaid())
        if steps and id(para) in (getattr(o, "lit", None) or {}):
            text = "\\alert<%d->{%s}" % (o.lit[id(para)], text)
        pause = ""
        if click and steps["pause"]:
            pause, click = "\\pause " * max(0, click - steps["last"]), 0
            steps["last"] = max(steps["last"], para.step)
        if para.level > 3:
            o.p.said(sn, f"Slide {sn}: list levels below the third are drawn at the third.")
        if level and para.list:
            env = "enumerate" if para.list == "number" else "itemize"
            while len(stack) > level or (len(stack) == level and stack[-1] != env):
                out.append("\\end{%s}" % stack.pop())
            while len(stack) < level:
                stack.append(env if len(stack) == level - 1 else "itemize")
                # (A numbered list's own letters or roman numbers: Beamer's enumerate template, [a.], [A.], [i.], [I.].)
                lettered = "[%s.]" % para.mark if len(stack) == level and env == "enumerate" and para.mark in ("a", "A", "i", "I") else ""
                out.append("\\begin{%s}" % stack[-1] + lettered + ("\\item[]" if len(stack) < level else ""))
                if len(stack) == level and env == "enumerate" and para.start != 1:
                    out.append("\\setcounter{enum%s}{%d}" % ("i" * level, para.start - 1))
            # (An item's own bullet, or none: \item[–], \item[].)
            own = "[]" if para.mark == "none" else "[%s]" % line(o, [model.Run(para.mark)], base) if para.mark and env == "itemize" else ""
            out.append(pause + "\\item%s%s{} " % ("<%d-%s>" % (click + 1, until) if click or until else "", own) + text)
            continue
        while len(stack) > level:
            out.append("\\end{%s}" % stack.pop())
        # (text styles: a frame's first Subtitle its \framesubtitle, a Quote a quote environment)
        if para.style == "subtitle" and steps is not None and not stack and not click and text and getattr(o, "kind_now", "") not in ("title", "section") \
                and not getattr(o, "subtitled", True):
            o.subtitled = True
            # (its look Beamer's own, as the title's: the style's size and muted colour left to the template)
            plain = [replace(r, size=None, colour="" if r.colour == "muted" else r.colour) for r in para.runs]
            o.subtitle_tex = "\\framesubtitle{%s}" % line(o, plain, base)  # (written by frame() after \frametitle, outside the flow)
            continue
        if para.style == "quote" and not stack and text:
            text = "\\begin{quote}%s\\end{quote}" % text
            out.append(pause + ("\\begin{uncoverenv}<%d-%s>%s\\end{uncoverenv}" % (click + 1, until, text) if click or until else text))
            continue
        text = text and ("\\endgraf " + text if stack else {"center": "{\\centering %s\\endgraf}", "right": "{\\raggedleft %s\\endgraf}"}.get(para.align, "%s\\endgraf") % text)
        if text:
            out.append(pause + ("\\begin{uncoverenv}<%d-%s>%s\\end{uncoverenv}" % (click + 1, until, text) if click or until else text))
    out += ["\\end{%s}" % env for env in reversed(stack)]
    return "\n".join(out)


# ---------------------------------------------------------------- things

def file_of(o, m):
    """The media's file written once into the folder beside the .tex, by its content (the same picture under two names
    on several slides is one file, named as where it was first met); its path from the .tex."""
    key = hashlib.sha256(m.data).hexdigest() if m.data else (m.name, m.data)  # (a file without its bytes keeps its own name)
    if key not in o.files:
        stem, ext = os.path.splitext(m.name)
        ext = TYPES.get(m.content_type) or ext.lower()  # (a picture a browser drew again as PNG keeps its name)
        stem = re.sub(r"[^A-Za-z0-9-]+", "-", stem).strip("-") or "file"
        name, k = stem + ext, 1
        while name in o.taken:
            k += 1
            name = "%s-%d%s" % (stem, k, ext)
        o.taken.add(name)
        os.makedirs(o.folder, exist_ok=True)
        with open(os.path.join(o.folder, name), "wb") as f:
            f.write(m.data)
        o.files[key] = o.rel + "/" + name
    return o.files[key]


def readable(m):
    return bool(m and m.data) and (TYPES.get(m.content_type) or os.path.splitext(m.name)[1].lower()) in READS


def picture(o, b, sn, w, h, keep=True):
    """A picture as \\includegraphics w × h (kept in proportion), or a framed box with its name for a kind pdflatex cannot read."""
    if not b.media or not b.media.data:
        return ""
    path = file_of(o, b.media)
    if b.crop and w != "\\paperwidth":  # (a background is drawn whole, in proportion: not said)
        o.note("crop", sn)
    if b.flip:
        o.p.said(sn, f"Slide {sn}: a mirrored picture is drawn the right way round.")
    if readable(b.media):
        return "\\includegraphics[width=%s,height=%s%s]{%s}" % (w, h, ",keepaspectratio" * keep, path)
    o.note(os.path.splitext(path)[1][1:].upper(), sn)
    return "\\sdmissing{%s}{%s}{%s}" % (w, h, esc(os.path.basename(path)))


def media_link(o, b, sn, w=None, h=None):
    """A video or a sound as a link to it; a video with a poster (a picture pdflatex reads) that picture, w × h (kept in
    proportion), as the link."""
    m, what = b.media, "video" if b.kind == "video" else "sound"
    target = m.url or file_of(o, m)
    still = b.poster if b.kind == "video" and readable(b.poster) else None
    o.p.said(sn, f"Slide {sn}: the {what} is a link" + (" to the web" if m.url else f" to {m.name}, which is in {o.rel}/ beside the .tex")
             + (", its poster the picture that links to it." if still else "."))
    if still:
        picture = "\\includegraphics[width=%s,height=%s,keepaspectratio]{%s}" % (w or "0.6\\linewidth", h or "0.5\\paperheight", file_of(o, still))
        return "\\href{%s}{%s}" % (url(target), picture)
    return "\\href{%s}{\\ensuremath{\\blacktriangleright}~%s}" % (url(target), esc(b.alt or m.name))


def table(o, b, sn):
    """A table as tabular: p columns of even width, \\multicolumn for a merge across, the header rows bold above a rule."""
    rows = b.rows or []
    cols = max((len(r) for r in rows), default=0)
    if not cols:
        return ""
    width = lambda n: "p{\\dimexpr %s\\linewidth-2\\tabcolsep\\relax}" % num(0.98 * n / cols)  # noqa: E731
    origin, head, lines = {}, 0, []
    for r, row in enumerate(rows):
        for c, cell in enumerate(row):
            for dr in range(cell.rowspan if not cell.covered else 1):
                for dc in range(cell.colspan if not cell.covered else 1):
                    origin[(r + dr, c + dc)] = (dr, dc, cell.colspan) if dr or dc else origin.get((r, c))
    for r, row in enumerate(rows):
        head = r + 1 if head == r and all(c.header or c.covered for c in row) else head
        cells = []
        for c, cell in enumerate(row):
            dr, dc, span = (origin.get((r, c)) or (0, 0, 1)) if cell.covered else (0, 0, cell.colspan)
            if cell.covered and dc:
                continue
            # (a header cell bold as a whole where all its words are; else each bold word, as a header row not drawn bold)
            heavy = cell.header and all(x.bold for p in cell.paragraphs for x in p.runs if x.text.strip())
            shown = [replace(p, runs=[replace(x, bold=False) for x in p.runs]) for p in cell.paragraphs] if heavy else cell.paragraphs
            text = "" if cell.covered else paras(o, shown, b.size or o.base, sn).replace("\n", " ")
            text = "{\\bfseries %s}" % text if heavy and text else text
            text = "{\\raggedright %s}" % text if text else text  # (a cell's lines ragged, as a browser draws them; in braces, for the row's \\)
            cells.append("\\multicolumn{%d}{%s}{%s}" % (span, width(span), text) if span > 1 else text)
        lines.append(" & ".join(cells) + " \\\\" + " \\hline" * (r + 1 == head))
    if any(c.rowspan > 1 for row in rows for c in row):
        o.p.said(sn, f"Slide {sn}: a cell merged down has its text in its first row.")
    if any(c.fill for row in rows for c in row):
        o.p.said(sn, f"Slide {sn}: the table's cell colours are left out.")
    return "\\begin{tabular}{%s}\n\\hline\n%s\n\\hline\n\\end{tabular}" % (width(1) * cols, "\n".join(lines))


def chart_table(o, b, sn):
    """A chart as its data (model GAPS: Beamer has no chart of its own and pgfplots is not taken on): its title in bold,
    then a tabular, the series across and the categories down, the values as written."""
    ch = b.chart
    value = lambda v: "" if v is None else f"{v:.15g}"  # noqa: E731
    rows = [" & ".join("{\\bfseries %s}" % esc(n) if n else "" for n in [ch.x] + [n for n, _ in ch.series]) + " \\\\ \\hline"]
    rows += [" & ".join([esc(c)] + [value(v[i] if i < len(v) else None) for _, v in ch.series]) + " \\\\" for i, c in enumerate(ch.categories)]
    o.p.said(sn, f"Slide {sn}: a chart is its data as a table in Beamer.")
    head = "{\\bfseries %s}\\par\\smallskip\n" % esc(ch.title) if ch.title else ""
    return head + "\\begin{tabular}{l%s}\n\\hline\n%s\n\\hline\n\\end{tabular}" % ("r" * len(ch.series), "\n".join(rows))


def listing(o, b, sn):
    """Code as lstlisting (its colours from listings when it knows the language)."""
    o.need.add("listings")
    odd = {c for c in b.code if ord(c) > 126}
    if odd:
        o.note("code", sn)
    lang = LANGS.get(b.language.lower(), "")
    if b.language and not lang:
        o.p.said(sn, f"Slide {sn}: the code in {b.language} is plain monospace text (listings does not know {b.language}).")
    return "\\begin{lstlisting}%s\n%s\n\\end{lstlisting}" % ("[language=%s]" % lang if lang else "", ascii_of(b.code).replace("\t", "    "))


def ascii_of(code):
    """Code in ASCII alone (pdflatex's listings reads bytes): each other character its nearest ASCII, else "?"."""
    def one(c):
        if ord(c) < 127:
            return c
        bare = "".join(x for x in unicodedata.normalize("NFKD", c) if ord(x) < 127)
        return ASCII.get(c) or bare or "?"
    return "".join(map(one, code))


def inner(o, b, sn, w, h, valign="t"):
    """A box's words in a minipage of its size (less its padding), at the top, middle or bottom; a paragraph that comes
    on a later click than its box's (its own, or an event's) uncovered then, as in the flow."""
    steps = {"pause": False, "last": 0, "box": b.step}
    text = sized(b.size / o.base if b.size else 0, paras(o, b.paragraphs, b.size or o.base, sn, steps), True)
    return "\\begin{minipage}[c][%s][%s]{%s}\\sdpar %s\\end{minipage}" % (mm(o, max(1, h - 2 * b.pad)), valign, mm(o, max(1, w - 2 * b.pad)), text)


def where(o, b):
    """Where a box goes: "title" (the frame's title), "back" (a picture covering the slide: a layer of its background,
    from its click on), "flow" (the layout's: Beamer places it) or "hand" (at its own place, in the overlay)."""
    if b.role == "title":
        return "title"
    if b.kind == "picture" and b.media and b.media.data and b.w * b.h >= 0.85 * o.p.width * o.p.height:
        return "back"
    if b.kind in ("shape", "line") or not (b.role or b.area):
        return "hand"
    return "flow"


def hand(o, b, sn, k):
    """A box at its place in the overlay (tikz, slide units, y down): (what goes before the picture, the tikz command)."""
    before, drawn = hand_once(o, b, sn, k)
    until = o.until.get(id(b), "")  # (shown until that overlay: an event hides it, overlaid())
    if id(b) in o.lit:
        o.p.said(sn, f"Slide {sn}: a highlight on a thing placed by hand is left out (Beamer alerts text in the flow).")
    return before, "\\uncover<%d-%s>{%s}" % (b.step + 1, until, drawn) if b.step or until else drawn  # (\uncover around a tikz command: the beamer manual's own form)


def overlaid(o, s, sn):
    """A slide with events (model.Slide.events) as Beamer's overlays: each click an overlay, a thing shown on it shown
    from there (its step), one hidden shown until the overlay before (o.until), a highlight \\alert from there (o.lit);
    the slide returned with its steps set and no events. What overlays cannot say is left out, said once."""
    said = lambda x: o.p.said(sn, f"Slide {sn}: {x}")  # noqa: E731
    # (the parts for the presenter only are ordinary here, or were taken out before: deck_in, --no-presenter)
    boxes = [replace(b, step=0, paragraphs=[replace(p, step=0) for p in b.paragraphs]) for b in s.boxes]
    things = {b.id: (b, None) for b in boxes if b.id}
    things.update({p.id: (b, p) for b in boxes for p in b.paragraphs if p.id})
    click, seen = 0, set()
    for e in s.events:
        if e.condition:
            said("a condition on an event (if …) is left out: the event comes on every screen.")
        if e.trigger in ("with", "open"):
            pass
        elif e.trigger == "after":
            said("a delay (After the last one) is left out: Beamer's overlays come on clicks.")
        else:
            if e.trigger != "click" or e.thing:
                said("an event that waits for something other than a click (a click on a thing, the pointer over it, a video's end, a time) comes on a click.")
            click += 1
        for a in e.actions:
            box, para = things.get(a.thing, (None, None))
            if box is None:
                if a.verb == "go":
                    said("going to a slide is left out in Beamer.")
                elif a.verb not in ("zoom",):
                    said("an action on a thing the slide does not have is left out.")
                continue
            first = a.thing not in seen
            seen.add(a.thing)
            if a.verb == "show" and first:
                if para is not None:
                    para.step = click
                else:
                    box.step = click
            elif a.verb == "hide":
                o.until[id(para if para is not None else box)] = click
            elif a.verb == "highlight":
                o.lit[id(para if para is not None else box)] = click + 1
            elif a.verb not in ("show",):
                said("playing, pausing, going to a time, zooming, dimming the rest, countdowns and changed texts are left out in Beamer.")
    return replace(s, boxes=boxes, events=[])


def hand_once(o, b, sn, k):
    """hand() without its click: the drawing itself."""
    at, spec = "(%s,%s)" % (num(b.x + b.w / 2), num(b.y + b.h / 2)), ""
    opts = ["inner sep=" + mm(o, b.pad)] + (["rotate=" + num(-b.rotation)] if b.rotation else [])
    fill, edge = (colour(o, c) if c != "none" else "" for c in (b.fill, b.outline))
    dash = {"dash": ["dashed"], "dot": ["dotted"], "double": ["double"]}.get(b.dash, [])
    if b.kind == "line" and b.ends:
        x1, y1, x2, y2 = b.ends
        mid = (x1 + x2) / 2
        path = ("(%s,%s) -- (%s,%s) -- (%s,%s) -- (%s,%s)" % tuple(map(num, (x1, y1, mid, y1, mid, y2, x2, y2))) if b.elbow
                else "(%s,%s) -- (%s,%s)" % tuple(map(num, (x1, y1, x2, y2))))
        heads = {"end": ["-stealth"], "start": ["stealth-"], "both": ["stealth-stealth"]}.get(b.heads, [])
        out = "\\draw%s[%s] %s;" % (spec, ",".join(["line width=" + mm(o, b.outline_width or 4), "draw=" + (edge or "sd-text")] + heads + dash), path)
        if b.paragraphs:
            words = model.Box("text", (x1 + x2) / 2 - 150, (y1 + y2) / 2 - b.size * 0.8, 300, b.size * 1.6, paragraphs=b.paragraphs, size=b.size)
            out += "\n\\node%s[fill=sd-background,inner sep=0] at (%s,%s) {%s};" % (spec, num((x1 + x2) / 2), num((y1 + y2) / 2), inner(o, words, sn, 300, b.size * 1.6, "c"))
        return "", out
    if b.kind == "shape" and b.shape in ARROWS:  # a block arrow: a thick line with its head, across its box
        (f1, g1, f2, g2), heads = ARROWS[b.shape]
        ends = (b.x + b.w * f1, b.y + b.h * g1, b.x + b.w * f2, b.y + b.h * g2)
        across = b.w if b.shape in ("arrow-up", "arrow-down") else b.h
        _, out = hand_once(o, replace(b, kind="line", ends=ends, heads=heads, outline=b.fill if b.fill not in ("", "none") else "accent",
                                      outline_width=across * 0.4, dash="", paragraphs=[]), sn, k)
        if b.paragraphs:  # (its words on the arrow, in its box's size: not a line's label, whose patch of background would cover the arrow)
            out += "\n\\node%s[inner sep=0] at (%s,%s) {%s};" % (spec, num(b.x + b.w / 2), num(b.y + b.h / 2), inner(o, b, sn, b.w, b.h, "c"))
        return "", out
    if b.kind == "shape" and b.shape == "path" and b.path:  # a freeform: TikZ's path through its points, in slide units
        pt = lambda x, y: "(%s,%s)" % (num(b.x + x * b.w), num(b.y + y * b.h))  # noqa: E731
        here, steps = (0.0, 0.0), []
        for c, a in b.path:
            if c == "Z":
                steps.append("-- cycle")
            elif c == "C":
                steps.append(".. controls %s and %s .. %s" % (pt(*a[:2]), pt(*a[2:4]), pt(*a[4:])))
            elif c == "Q":  # (a quadratic curve as the cubic it is)
                c1 = (here[0] + 2 / 3 * (a[0] - here[0]), here[1] + 2 / 3 * (a[1] - here[1]))
                c2 = (a[2] + 2 / 3 * (a[0] - a[2]), a[3] + 2 / 3 * (a[1] - a[3]))
                steps.append(".. controls %s and %s .. %s" % (pt(*c1), pt(*c2), pt(*a[2:])))
            else:
                steps.append(("" if c == "M" else "-- ") + pt(*a))
            here = a[-2:] if a else here
        if b.shadow or b.soft_edge or len(b.gradient) > 1:
            o.p.said(sn, f"Slide {sn}: a freeform shape's gradient, shadow and soft edges are left out.")
        if b.picture:
            o.p.said(sn, f"Slide {sn}: a picture filling a shape is left out: the shape keeps its colour.")
        turn = ["rotate around={%s:%s}" % (num(-b.rotation), pt(0.5, 0.5))] if b.rotation else []
        out = "\\path%s[%s] %s;" % (spec, ",".join(turn + ["fill=" + fill] * bool(fill) + ["draw=" + edge, "line width=" + mm(o, b.outline_width or 1)] * bool(edge) + dash * bool(edge)), " ".join(steps))
        if b.paragraphs:
            out += "\n\\node%s[inner sep=0] at %s {%s};" % (spec, at, inner(o, b, sn, b.w, b.h, "c"))
        return "", out
    if b.kind == "shape":
        kind = SHAPES.get(b.shape)
        if not kind:
            o.p.said(sn, f"Slide {sn}: a shape of the kind {b.shape} is a rectangle.")
        opts += ["shape=" + (kind or "rectangle"), "minimum width=" + mm(o, b.w), "minimum height=" + mm(o, b.h), "inner sep=0"]
        opts += ["rounded corners=" + mm(o, b.radius)] * bool(b.radius and kind == "rectangle")
        text = inner(o, b, sn, b.w, b.h, "c") if b.paragraphs else ""
    elif b.kind == "picture":
        text = picture(o, b, sn, mm(o, b.w), mm(o, b.h), keep=False)
        opts = ["inner sep=0"] + opts[1:]
    elif b.kind == "code":
        box = "\\sdcode" + "abcdefghijklmnopqrstuvwxyz"[k]
        o.need.add(k)
        before = "\\begin{lrbox}{%s}\\begin{minipage}[t]{%s}\n%s\n\\end{minipage}\\end{lrbox}\n" % (box, mm(o, b.w - 2 * b.pad), listing(o, b, sn))
        return before, "\\node%s[%s] at %s {\\usebox{%s}};" % (spec, ",".join(opts + ["fill=" + (fill or "sd-panel")]), at, box)
    elif b.kind == "table":
        text = "\\begin{minipage}{%s}%s\\end{minipage}" % (mm(o, b.w), sized(b.size / o.base if b.size else 0, table(o, b, sn), True))
    elif b.kind == "chart" and b.chart:
        text = "\\begin{minipage}{%s}\\centering %s\\end{minipage}" % (mm(o, b.w), chart_table(o, b, sn))
    elif b.kind in ("video", "audio"):
        text = media_link(o, b, sn, mm(o, b.w), mm(o, b.h)) if b.media else ""
        opts = ["inner sep=0"] + opts[1:] if b.kind == "video" and readable(b.poster) else opts
    elif b.contents:  # (a contents list at its place: Beamer's own)
        text = "\\begin{minipage}{%s}\\tableofcontents%s\\end{minipage}" % (mm(o, b.w), "[currentsection]" if b.contents == "current" else "")
    elif b.block and b.paragraphs:  # (a titled block at its place: Beamer draws the block, its width the box's)
        text, fill, opts = "\\begin{minipage}{%s}\\sdpar %s\\end{minipage}" % (mm(o, b.w), titled(o, b, sn)), "", ["inner sep=0"] + opts[1:]
    elif b.direction in ("down", "up"):  # (turned text: its lines run along the box's height, the node turned a quarter)
        unturned(o, b, sn, columns_only=True)
        text = inner(o, b, sn, b.h, b.w, {"middle": "c", "bottom": "b"}.get(b.valign, "t"))
        opts = [x for x in opts if not x.startswith("rotate=")] + ["rotate=" + num(-(b.rotation + (90 if b.direction == "down" else -90)))]
    else:
        unturned(o, b, sn)
        text = inner(o, b, sn, b.w, b.h, {"middle": "c", "bottom": "b"}.get(b.valign, "t"))
    ends = [colour(o, c) for c in (b.gradient[0][1], b.gradient[-1][1])] if b.kind == "shape" and len(b.gradient) > 1 else []
    if all(ends) and ends:  # (a gradient: TikZ's shading from its first colour to its last, at CSS's angle less 180°, or from the middle)
        opts += [f"inner color={ends[0]}", f"outer color={ends[1]}"] if b.radial else [f"top color={ends[0]}", f"bottom color={ends[1]}", f"shading angle={num((180 - b.angle) % 360)}"]
        fill = ""
        if len(b.gradient) > 2:
            o.p.said(sn, f"Slide {sn}: a gradient of more than two colours goes from its first to its last.")
    if b.shadow or b.soft_edge:
        o.p.said(sn, f"Slide {sn}: shadows and soft edges are left out.")
    if b.kind == "shape" and b.picture:
        o.p.said(sn, f"Slide {sn}: a picture filling a shape is left out: the shape keeps its colour.")
    opts += ["fill=" + fill] * bool(fill) + ["draw=" + edge, "line width=" + mm(o, b.outline_width or 1)] * bool(edge) + dash * bool(edge)
    return "", "\\node%s[%s] at %s {%s};" % (spec, ",".join(opts), at, text)


def unturned(o, b, sn, columns_only=False):
    """Says what Beamer lacks of a text box's direction and columns (model GAPS): vertical and stacked text runs across;
    in the layout's flow turned text too; its columns are one."""
    if b.direction in ("vertical", "stacked"):
        o.p.said(sn, f"Slide {sn}: text written vertically or stacked runs across in Beamer.")
    elif b.direction and not columns_only:
        o.p.said(sn, f"Slide {sn}: turned text in the layout runs across in Beamer (turned text placed by hand is turned).")
    if b.text_columns > 1:
        o.p.said(sn, f"Slide {sn}: a text box's columns are one column in Beamer.")


def titled(o, b, sn, steps=None):
    """A titled block as Beamer's block, alertblock or exampleblock: its first paragraph the title, the rest its body."""
    env = {"alert": "alertblock", "example": "exampleblock"}.get(b.block, "block")
    body = paras(o, b.paragraphs[1:], b.size or o.base, sn, steps)
    return sized(b.size / o.base if b.size else 0, "\\begin{%s}{%s}\n%s\n\\end{%s}" % (env, line(o, b.paragraphs[0].runs, b.size or o.base), body, env), True)


def flow_box(o, b, sn, width, steps=None):
    """A box the layout places, as Beamer flows it; `width`: its area's, in slide units; steps: as paras() has them."""
    if b.contents:  # (a contents list: Beamer's own, made from the sections at each run)
        return "\\tableofcontents" + ("[currentsection]" if b.contents == "current" else "")
    if b.block and b.paragraphs:
        return titled(o, b, sn, steps)
    unturned(o, b, sn)
    if b.kind == "picture":
        return "{\\centering %s\\endgraf}" % picture(o, b, sn, num(min(1, b.w / max(1, width))) + "\\linewidth", num(min(ROOM, b.h / o.p.height)) + "\\paperheight")
    if b.kind == "table":
        return sized(b.size / o.base if b.size else 0, table(o, b, sn), True)
    if b.kind == "chart" and b.chart:
        return "{\\centering %s\\endgraf}" % chart_table(o, b, sn)
    if b.kind == "code":
        return listing(o, b, sn)
    if b.kind in ("video", "audio"):
        return "{\\centering %s\\endgraf}" % media_link(o, b, sn, num(min(1, b.w / max(1, width))) + "\\linewidth", num(min(ROOM, b.h / o.p.height)) + "\\paperheight") \
            if b.media and b.kind == "video" and readable(b.poster) else media_link(o, b, sn) + "\\endgraf" if b.media else ""
    return sized(b.size / o.base if b.size else 0, paras(o, b.paragraphs, b.size or o.base, sn, steps), True)


def flow(o, s, sn, boxes, alone):
    """The layout's boxes in Beamer's flow: by area, areas side by side as columns; steps as \\pause or \\uncover."""
    areas = {a.name: a for a in o.p.layouts[s.layout].areas} if s.layout in o.p.layouts else {}
    groups = {}
    for b in boxes:
        groups.setdefault(b.area or b.role, []).append(b)
    spans = []
    for name, bs in groups.items():
        a = areas.get(name)
        spans.append(((a.x, a.w) if a else (min(b.x for b in bs), max(b.x + b.w for b in bs) - min(b.x for b in bs)), bs))
    side = len(spans) > 1 and all(x1 + w1 <= x2 + 8 or x2 + w2 <= x1 + 8 for i, ((x1, w1), _a) in enumerate(spans) for (x2, w2), _b in spans[i + 1:])
    spans.sort(key=lambda g: g[0][0] if side else 0)
    steps = [x for _g, bs in spans for b in bs for x in [b.step] + [max(b.step, q.step) for q in b.paragraphs]]  # (the clicks in the file's order)
    pause = bool(alone and steps and all(0 <= y - x <= 1 for x, y in zip([0] + steps, steps))) and not o.until and not o.lit  # (a range or an alert: overlays)
    out, state, total = [], {"pause": pause, "last": 0, "box": 0}, sum(w for (_x, w), _bs in spans)
    for (_x, w), bs in spans:
        mine = []
        for b in bs:
            if b.step and pause:
                mine += ["\\pause"] * (b.step - state["last"])
                state["last"] = max(state["last"], b.step)
            state["box"] = b.step
            text = flow_box(o, b, sn, w, state)
            if id(b) in o.lit:  # (an event's highlight: overlaid())
                text = "\\begin{alertenv}<%d->\n%s\n\\end{alertenv}" % (o.lit[id(b)], text)
            if (b.step or id(b) in o.until) and not pause:
                text = "\\begin{uncoverenv}<%d-%s>\n%s\n\\end{uncoverenv}" % (b.step + 1, o.until.get(id(b), ""), text)
            mine.append(text)
        out.append("\n".join(mine) if not side else "\\begin{column}{%s\\textwidth}\\sdpar\n%s\n\\end{column}" % (num(0.96 * w / total), "\n".join(mine)))
    return "\\begin{columns}[T]\n" + "\n".join(out) + "\n\\end{columns}" if side else "\n".join(out)


def footer(o, f):
    """The footline's three texts: {n} and {total} as Beamer's frame numbers ({total} the frames before \\appendix: the
    hidden slides are not counted, as in the presentation)."""
    def one(text):
        return "\\insertmainframenumber{}".join("\\insertframenumber{}".join(esc(x) for x in part.split("{n}")) for part in text.split("{total}"))
    return "\\sdfoot{%s}{%s}{%s}" % tuple(one(f.get(k, "")) for k in ("left", "center", "right")) if any(v.strip() for v in f.values()) else ""


def frame(o, s, sn, foot):
    """One slide as a frame, in a group with its own background and footer when they differ."""
    o.until, o.lit = {}, {}
    s = overlaid(o, s, sn) if s.events else s
    kind = o.p.layouts[s.layout].kind if s.layout in o.p.layouts else ""
    o.kind_now, o.subtitled, o.subtitle_tex = kind, False, ""  # (paras: the frame's first Subtitle its \framesubtitle)
    shown = [b for b in s.boxes if not b.hidden]
    if len(shown) < len(s.boxes):
        o.p.said(sn, f"Slide {sn}: a thing hidden in the layers list is left out.")
    places = [(b, where(o, b)) for b in shown]
    title = next((b for b, w in places if w == "title"), None)
    mine = [b for b, w in places if w == "hand"]
    backs = [b for b, w in places if w == "back"]
    body = flow(o, s, sn, [b for b, w in places if w == "flow" or (w == "title" and b is not title)], not mine)
    if s is o.refs:  # (the References slide: BibTeX's list in its place, its own words left out)
        body, mine = "\\bibliographystyle{plain}\n\\bibliography{%s}" % o.bib, []
    group = []
    if colour(o, s.background) and s.background != "none":
        group.append("\\setbeamercolor{background canvas}{bg=%s}" % colour(o, s.background))
    elif isinstance(s.background, model.Media):
        if colour(o, s.ground):
            group.append("\\setbeamercolor{background canvas}{bg=%s}" % colour(o, s.ground))
        backs.insert(0, model.Box("picture", 0, 0, o.p.width, o.p.height, media=s.background))
    # (overlays Beamer would not make unless the frame names them: the one after a hide (shown <a-b>, gone on b+1), and those
    # the background's layers come on)
    later = "".join("\\only<%d>{}" % (u + 1) for u in sorted(set(o.until.values())))
    if backs:  # (each picture covering the slide a layer of the background, one shown on a click from that overlay on)
        layers = []
        for b in backs:
            pic = "\\rlap{\\vbox to\\paperheight{\\vfil\\hbox to\\paperwidth{\\hfil %s\\hfil}\\vfil}}" % picture(o, b, sn, "\\paperwidth", "\\paperheight")
            size = common.picture_size(b.media.data, b.media.content_type) if b.media is s.background and s.fit != "contain" and b.media else None
            if size:  # (it covers the page: as wide or as high as the page, whichever leaves nothing bare, the rest over its edges)
                wide = size[0] / size[1] > o.p.width / o.p.height
                pic = "\\rlap{\\vbox to\\paperheight{\\vss\\hbox to\\paperwidth{\\hss %s\\hss}\\vss}}" % picture(o, b, sn, *(("%s\\paperwidth" % num(size[0] / size[1] / (o.p.width / o.p.height)), "\\paperheight") if wide
                                                                                                                 else ("\\paperwidth", "%s\\paperheight" % num(o.p.width / o.p.height / (size[0] / size[1])))))
            if b.media is s.background and s.veil and colour(o, s.ground):
                o.need.add("tikz")
                pic += "\\rlap{\\tikz\\fill[%s,opacity=%s](0,0) rectangle (\\paperwidth,\\paperheight);}" % (colour(o, s.ground), num(s.veil))
            until = o.until.get(id(b), "")
            layers.append("\\only<%d-%s>{%s}" % (b.step + 1, until, pic) if b.step or until else pic)
            later += "\\only<%d-%s>{}" % (b.step + 1, until) if b.step or until else ""
        group.append("\\usebackgroundtemplate{%s}" % "".join(layers))
    if footer(o, s.footer) != foot:
        group.append("\\def\\sdfooter{%s}" % footer(o, s.footer))
    plain = lambda r: replace(r, bold=False, colour="" if r.colour == "heading" else r.colour)  # noqa: E731  (the title's own look is Beamer's)
    heading = " \\\\ ".join(line(o, [plain(r) for r in p.runs], title.size or o.base) for p in title.paragraphs) if title else ""
    fragile = any(b.kind == "code" for b in shown)
    o.used[s.id] += 1  # a slide shown twice: its second frame's label numbered
    label = o.labels[s.id] + ("-%d" % o.used[s.id] if o.used[s.id] > 1 else "")
    opts = (["fragile"] if fragile else []) + ["allowframebreaks"] * (s is o.refs) + ["label=" + label] + ["c"] * (kind in ("title", "section"))
    if kind == "title" and o.p.header and o.p.sections:  # (a title slide has no section bar; its footer is its own, as \sdfooter: not [plain], which drops it)
        group.append("\\setbeamertemplate{headline}{}")
    lines = ["\\begin{frame}[%s]" % ",".join(opts)]
    # (a slide with no visible heading: its name in the PDF's bookmarks only, under its section's, never a frametitle; on the
    # frame's first page alone, \sdname, so that its click steps make no more of it: Benjamin (RELAY), 2026-12-10)
    if s.name.strip() and not heading:
        o.need.update(["name"])
        lines.append("\\sdname{%d}{%s}{name:%s}" % (getattr(o, "depth", 0) + 1, esc(" ".join(s.name.split())), label))
    # (The things placed by hand are one TikZ picture in the page's coordinates, painted over the frame's text, as the tool
    # draws them. On a frame of its own text: built, for each of the frame's pages, in a box at the end of the frame (where
    # Beamer's overlay specifications are read for that page) and painted on that page when it is shipped out, in LaTeX's
    # shipout/foreground hook (\sdhand ... \sdhandend), whose origin is the page's top left corner: no page mark, so no
    # run to find one, whether the text is made smaller (FIT) or a contents list is filled in. On a centred frame (title,
    # section), which is never made smaller: a remember-picture overlay at the foot of its text, after glue stronger than
    # Beamer's own (filll), with the same glue above to stay centred, its page mark the same in both runs.)
    drawn = [hand(o, b, sn, sum(x.kind == "code" for x in mine[:k])) for k, b in enumerate(mine)]
    o.need.update(["tikz"] * bool(mine))
    before = [first for first, _d in drawn if first]
    if kind in ("title", "section"):
        lines += ["\\vskip0pt plus1filll"] * bool(mine)
        lines += ["\\begin{center}", "{\\usebeamerfont{title}\\usebeamercolor[fg]{%s}%s\\par}" % ("title" if kind == "title" else "structure", heading) if heading else "",
                  "\\medskip", body, "\\end{center}"]
        lines += before + ["\\vskip0pt plus1filll"] * bool(mine)
        lines += (["\\begin{tikzpicture}[remember picture,overlay,shift={(current page.north west)},x=%smm,y=-%smm]" % (num(o.scale), num(o.scale))]
                  + [d for _b, d in drawn] + ["\\end{tikzpicture}"]) if mine else []
    else:
        # (\relax: a body starting with { would be taken as the frame's title; \sdflow: made smaller where it runs over, FIT)
        # (its title its heading; without one, none: its name, if it has one, is a bookmark above)
        lines += ["\\frametitle{%s}" % heading if heading else "\\relax"] + ([o.subtitle_tex] if o.subtitle_tex else [])
        lines += ["\\sdflow", body, "\\sdflowend"] if s is not o.refs else [body]
        lines += ["\\vskip0pt plus1filll"] * bool(mine)  # (the glue an overlay at the foot stood after: the text laid out as it was)
        lines += (before + ["\\sdhand", "\\begin{tikzpicture}[overlay,x=%smm,y=-%smm]" % (num(o.scale), num(o.scale))]
                  + [d for _b, d in drawn] + ["\\end{tikzpicture}", "\\sdhandend"]) if mine else []
    said = paras(o, s.notes, o.base, sn)
    if s.slide_notes:
        o.p.said(0, "Slide notes are added to each slide's \\note, under the line \"Slide notes\".")
        said += ("\\endgraf\\medskip\\hrule\\medskip " if said else "") + "\\textbf{%s}\\endgraf\n" % model.SLIDE_NOTES + paras(o, s.slide_notes, o.base, sn)
    lines += [later] + ["\\note{%s}" % said] * bool(said.strip()) + ["\\end{frame}"]
    text = "\n".join(x for x in lines if x)
    return "{%s\n%s\n}" % ("\n".join(group), text) if group else text


# ---------------------------------------------------------------- the document

def declare(o, body):
    """\\DeclareUnicodeCharacter for each character a plain pdflatex cannot draw: the nearest LaTeX, else "?" (said)."""
    out, unknown = [], []
    for c in sorted(set(body) - SAFE):
        name = unicodedata.name(c, "")
        letter = name.split(" LETTER ")[-1] if name.startswith("GREEK") else ""
        if c in SYMBOLS:
            tex = SYMBOLS[c]
        elif letter and "CAPITAL" in name:
            tex = M % letter.title().replace("Lamda", "Lambda") if letter in GREEK else CAPITAL.get(letter, "?")
        elif re.fullmatch(r"(FINAL )?[A-Z]+", letter) and letter != "OMICRON" and "SMALL" in name:
            tex = M % {"LAMDA": "lambda", "FINAL SIGMA": "varsigma"}.get(letter, letter.lower())
        else:
            tex = "?"
            unknown.append(c)
        out.append("\\DeclareUnicodeCharacter{%04X}{%s}" % (ord(c), tex))
    if unknown:
        o.p.said(0, "Characters a plain pdflatex cannot draw are question marks: " + " ".join(unknown) + ".")
    return out


def fonts(p):
    """The preamble's lines for the theme's fonts where pdflatex has a standard package for one (FONT_PACKAGES): the text's
    (body; serif ones with \\usefonttheme{serif}) and code's (mono). Each font it cannot name, or names by its stand-in, is said."""
    lines, said = [], set()
    has_code = any(b.kind == "code" or any(r.code for q in b.paragraphs for r in q.runs) for s in p.slides for b in s.boxes)
    for role in ("body", "mono"):
        family = p.theme.fonts.get(role, "")
        if not family or role == "mono" and not has_code:
            continue
        named = FAMILIES.get(family.lower()) if role == "body" else None
        if named:  # (fonts-extra's, by its family's name: drawn in it where installed, else in Beamer's own; FAMILIES)
            name, kind, own, package = named
            lines += ["\\IfFileExists{T1%s.fd}{\\renewcommand{\\%sdefault}{%s}}{}" % (name, "sf" if kind == "sans" else "rm", name)]
            lines += ["\\usefonttheme{serif}"] * (kind == "serif")
            if family not in said:
                p.said(0, f"{family} is drawn in {own} where its package for pdflatex ({package}, in TeX Live's fonts-extra) is installed; "
                       f"without it, in Beamer's own {dict(sans='sans-serif', serif='serif')[kind]}.")
            said.add(family)
            continue
        found = FONT_PACKAGES.get(family.lower())
        if found is None or (role == "mono") != (found[1] == "mono"):
            p.said(0, f"The theme's font {family} has no standard package for pdflatex: " + ("code is in Beamer's typewriter font." if role == "mono" else "the text is in Beamer's own sans-serif."))
            continue
        package, kind, own = found
        name = re.search(r"\{(\w+)\}$", package).group(1)
        if name in EXTRA:  # (a package of TeX Live's fonts-extra: used when it is there, else Beamer's own font; never a failed run)
            package = "\\IfFileExists{%s.sty}{%s}{}" % (name, package)
            if family not in said:
                p.said(0, f"{family} is drawn in {own} where its package for pdflatex ({name}, in TeX Live's fonts-extra) is installed; "
                       f"without it, in Beamer's own {dict(sans='sans-serif', serif='serif', mono='typewriter font')[kind]}.")
        elif own.lower() != family.lower() and family not in said:
            p.said(0, f"{family} is drawn in {own} (pdflatex's package for it), which has the same letter widths.")
        lines += [package] + (["\\usefonttheme{serif}"] if kind == "serif" else [])
        said.add(family)
    heading = p.theme.fonts.get("heading", "")
    if heading and heading.lower() != p.theme.fonts.get("body", "").lower():
        p.said(0, f"The headings' font, {heading}, is not carried: Beamer's headings are in the text's font.")
    return list(dict.fromkeys(lines))


def preamble(o, body, foot):
    p, colours = o.p, o.p.theme.palette()
    out = ["% " + " ".join((p.title or p.name).split()) + ": made by slide-deck. Compile with pdflatex, twice (things placed by hand find their place on the second run).",
           # (T1: the text fonts' own < > | \ " and accented letters, from cm-super, which TeX Live's fonts-recommended has)
           "\\documentclass[aspectratio=%s,t]{beamer}" % o.paper,
           *(["\\geometry{paperwidth=%smm,paperheight=%smm}" % (num(o.page[0]), num(o.page[1]))] if o.page else []), "\\usepackage[T1]{fontenc}", "\\usepackage[utf8]{inputenc}", "\\usepackage{amsmath,amssymb}",
           "\\usefonttheme{professionalfonts}",
           *getattr(o, "fonts", [])]
    if "tikz" in o.need:
        out += ["\\usepackage{tikz}", "\\usetikzlibrary{shapes.geometric}",
                "\\newcommand{\\sdstrike}[1]{\\tikz[baseline=(s.base)]{\\node[inner sep=0](s){#1};\\draw ([yshift=0.5ex]s.base west) -- ([yshift=0.5ex]s.base east);}}"]
    if "listings" in o.need:
        out += ["\\usepackage{listings}", "\\lstset{basicstyle=\\ttfamily\\footnotesize,columns=fullflexible,keepspaces=true,breaklines=true,showstringspaces=false,"
                "backgroundcolor=\\color{sd-panel},frame=single,rulecolor=\\color{sd-panel}}"]
    if "name" in o.need:  # (a slide's name with no heading: a PDF bookmark at its level, on the frame's first page only)
        out += ["\\newcommand{\\sdname}[3]{\\only<1>{\\pdfbookmark[#1]{#2}{#3}}}"]
    out += ["\\newsavebox{\\sdcode%s}" % "abcdefghijklmnopqrstuvwxyz"[k] for k in range(26) if k in o.need]
    out += declare(o, body + foot + p.title + p.meta.get("author", ""))
    out += ["\\definecolor{sd-%s}{HTML}{%s}" % (r, colours[r][1:].upper()) for r in model.ROLES]
    out += ["\\definecolor{sd%s}{HTML}{%s}" % (h, h) for h in sorted(o.hexes)]
    out += ["\\setbeamercolor{normal text}{fg=sd-text,bg=sd-background}", "\\setbeamercolor{background canvas}{bg=sd-background}",
            "\\setbeamercolor{structure}{fg=sd-accent}", "\\setbeamercolor{frametitle}{fg=sd-heading}", "\\setbeamercolor{title}{fg=sd-heading}",
            "\\setbeamercolor{alerted text}{fg=sd-alert}", "\\setbeamertemplate{navigation symbols}{}", "\\setlength{\\parskip}{0.4em}",
            "\\pdfstringdefDisableCommands{\\def\\translate#1{#1}}",  # (\appendix's bookmark, "Appendix", without hyperref's warning)
            "\\newcommand{\\sdpar}{\\raggedright\\setlength{\\parskip}{0.4em}}",  # (a box or column's text as the frame's: a minipage starts justified, without that space)
            *FIT,
            # (a picture pdflatex cannot read: a frame of its size, the rule inside it, its name made smaller where it is wider)
            "\\newcommand{\\sdmissing}[3]{{\\fboxsep=0pt\\fbox{\\parbox[c][\\dimexpr#2-2\\fboxrule][c]{\\dimexpr#1-2\\fboxrule}{\\centering"
            "\\resizebox{\\ifdim\\width>\\dimexpr#1-2\\fboxrule\\relax\\dimexpr#1-2\\fboxrule\\relax\\else\\width\\fi}{!}{\\scriptsize #3}}}}}",
            "\\newcommand{\\sdfoot}[3]{\\leavevmode\\hbox to\\paperwidth{\\scriptsize\\color{sd-muted}\\hskip4mm\\makebox[0.3\\paperwidth][l]{#1}\\hfill"
            "\\makebox[0.3\\paperwidth][c]{#2}\\hfill\\makebox[0.3\\paperwidth][r]{#3}\\hskip4mm}\\vskip2mm}",
            "\\def\\sdfooter{%s}" % foot, "\\setbeamertemplate{footline}{\\sdfooter}"] + (
           # (the section bar: the slide's section at the top, as Beamer's headline)
           ["\\setbeamertemplate{headline}{\\vskip2mm\\leavevmode\\hbox to\\paperwidth{\\hskip4mm{\\scriptsize\\color{sd-muted}\\insertsectionhead}\\hfill}}"] if p.header and p.sections else []) + [
            "% Speaker notes are \\note{...}: to see them beside each slide, take the % away from the next line.", "% \\setbeameroption{show notes on second screen=right}",
            "\\title{%s}" % esc(p.title or p.name)] + (["\\author{%s}" % esc(p.meta["author"])] if p.meta.get("author") else [])
    return "\n".join(out)


def citations(o, out):
    """With citations and a References slide: the .bib beside the .tex (o.bib) and that slide BibTeX's list (o.refs);
    without one, the citations are their words. Said either way."""
    p = o.p
    cited = [n for n, s in enumerate(p.slides, 1) for b in s.boxes for q in b.paragraphs + [q for row in b.rows or [] for c in row for q in c.paragraphs]
             for r in q.runs if r.cite]
    if not cited:
        return
    named = ((p.meta.get("references") or {}).get("title") or "References").strip().lower()
    o.refs = next((s for s in p.slides for b in s.boxes if b.role == "title" and " ".join(r.text for q in b.paragraphs for r in q.runs).strip().lower() == named), None)
    works = bibtex(p.meta.get("bibliography") or [])
    if o.refs and works:
        o.bib = o.rel[:-len("-files")]  # (the stem without spaces or specials, as \bibliography wants it)
        with open(os.path.join(os.path.dirname(os.path.abspath(out)), o.bib + ".bib"), "w", encoding="utf-8", newline="\n") as f:
            f.write(works)
        p.said(0, f"Citations are \\cite, drawn by BibTeX from {o.bib}.bib beside the .tex (style plain: numbered, no package): run pdflatex, bibtex on the .tex's name, then pdflatex twice.")
        p.said(p.slides.index(o.refs) + 1, "The References slide is BibTeX's list of the works cited: its own words are left out.")
    else:
        p.said(0, "The citations (slides " + ", ".join(map(str, dict.fromkeys(cited))) + ") are their words as last drawn: "
               + ("the presentation has no References slide for BibTeX's list." if works else "no .bib file came with them."))


def write(p, out):
    """Writes the model `p` as a Beamer .tex at `out`, its files in <stem>-files/ beside it."""
    o = Out(p, out)
    citations(o, out)
    counts = Counter(footer(o, s.footer) for s in p.slides if p.layouts.get(s.layout, model.Layout("")).kind != "title")
    foot = counts.most_common(1)[0][0] if counts else ""
    heads, outer, depth = {}, None, {}  # (depth: a slide's in the bookmarks, 1 in a section, 2 in a subsection)
    for k, sec in enumerate(p.sections):
        end = p.sections[k + 1].start if k + 1 < len(p.sections) else len(p.slides)
        first = next((i for i in range(sec.start, end) if not p.slides[i].hidden), None)
        if first is not None and sec.title != "No section":
            parts = sec.title.split(": ", 1)
            sub = len(parts) == 2 and parts[0] == outer
            if sec.title != outer:  # (back in the outer section after an inner one: Beamer goes on in the inner)
                heads[first] = "\\%s{%s}" % ("subsection" if sub else "section", esc(parts[1] if sub else sec.title))
            outer = outer if sub else sec.title
            depth.update((i, 2 if sub else 1) for i in range(sec.start, end) if not p.slides[i].hidden)
    shown, hidden = [], []
    for n, s in enumerate(p.slides):
        o.depth = depth.get(n, 0)
        text = frame(o, s, n + 1, foot)
        if s.hidden:
            hidden.append(text)
        else:
            shown.append(heads[n] + "\n" + text if n in heads else text)
    if hidden:
        p.said(0, "The hidden slides (" + ", ".join(str(n + 1) for n, s in enumerate(p.slides) if s.hidden) + ") are at the end, after \\appendix.")
    for kind, where_ in sorted(o.odd.items()):
        ns = list(dict.fromkeys(where_))
        slides = ("slide " if len(ns) == 1 else "slides ") + ", ".join(map(str, ns))
        if kind == "crop":
            p.said(0, f"The pictures on {slides} are shown whole: their crop is left out.")
        elif kind == "code":
            p.said(0, f"The code on {slides} is in plain ASCII: each other character is the nearest ASCII (→ is ->), else a question mark.")
        else:
            p.said(0, f"The {kind.replace('WEBP', 'WebP')} pictures on {slides} cannot be read by pdflatex: they are in {o.rel}/ beside the .tex, with a framed box of their name where they stand.")
    if "tikz" in o.need and any(where(o, b) == "hand" for s in p.slides for b in s.boxes):
        p.said(0, "Things placed by hand are drawn over the slide with TikZ: run pdflatex twice so they find their place.")
    o.fonts = fonts(p)
    if p.sections:
        p.said(0, "The sections are Beamer sections.")
    commented = [str(n) for n, s in enumerate(p.slides, 1) if s.comments]
    if commented:
        p.said(0, "The comments (slides " + ", ".join(commented) + ") are left out: Beamer has none.")
    body ="\n\n".join(shown + (["\\appendix"] + hidden if hidden else []))
    with open(out, "w", encoding="utf-8") as f:
        f.write(preamble(o, body, foot) + "\n\n\\begin{document}\n\n" + body + "\n\n\\end{document}\n")
