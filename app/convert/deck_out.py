#!/usr/bin/env python3
r"""A model.Presentation (model.py, its docstring is the contract) written into the open library as a new presentation
in the slide-deck format (format/SPEC.md); it knows the format and nothing of where the presentation came from.

    write(presentation, wanted=None, look=False) -> (its name, the folders written), the report (REPORT) beside the presentation

One theme per import (theme_of): the original's fonts, where the generic theme does not draw them, in a theme of the
presentation's own. With `look` (./slide import's default for a PowerPoint file) that theme also carries the file's colours and text sizes, and
each layout the slides use is written as a positioned layout of the library; a slide's boxes stand in its own layout's
areas, and what the original's master and layouts draw on every slide (Slide.frame) is on each slide, behind its own
things, named FROM_MASTER (without `look` it is left out, and said). Without either the presentation has the generic theme.

The front (app/convert/__init__.py, import_file) reads a file into the model, has it written here, validates the
library and keeps it as one version; its command line is app/convert/cli.py (./slide import).

Each slide becomes a folder of its own, slides/<name>/<words of its title>/, with a fresh id and its pictures beside
it; presentations/<name>/presentation.json shows them in order, in the model's sections, the hidden ones hidden, and
import-report.md beside it lists Presentation.simplified slide by slide. Only new folders are written (a name that is
taken gets -2, -3, …). A slide's layout is the built-in one for its Layout.kind (KINDS), else the one of its name,
when the library has it, else plain; a box in one of its areas stands in that area (a title as the heading, h1 on a
title slide; text as one paragraph, list or text box; a picture, video or sound), any other box is placed by hand at
its place, scaled to the file's size, 720 px high (16:9, 4:3, 16:10, A4, or a size of its own such as "1080x1920":
deck.size_for, written as the presentation's "size"; a slide beyond a size of one's own's bounds centred in the tool's
nearest). A run's bold, italic, underline, strike,
colour (#rrggbb in a <span>'s style as the editor writes it, a role as a tone- class), highlight, size, sub- and
superscript, code and link are written as the format says. Shapes and lines are <svg class="shape"> with their data-
settings (a line's box as theme/deck.js's lineBox makes it), a table a deck-table, a text box's fill and border its
data- look, padding (data-pad, the nearest step) and own text size, a table's column widths (<colgroup>) and cells'
borders, a display equation <p>\[ … \]</p>, a citation <cite data-ref data-page> (the .bib files of meta["bibliography"]
merged into the presentation's references.bib), a crop object-view-box, a picture's own corners data-radius, a shape's picture fill data-picture, video (and its poster, a YouTube video's too) and sound files beside
the slide, the slide's background on its section, a group's members in a <div class="el el-group">, a line's attached ends
data-from-on/data-to-on (the shape given an id), Box.step and Paragraph.step a fragment (with data-fragment-index only
where the clicks' order is not the file's), Paragraph.start an <ol start>.

A slide is written by slide_html: each box by thing() (a video or sound by played(), a shape or line by shape(), a
table by table(), text by element()), in its area or placed by hand (place, grouped), then its notes, background and
footer; write() makes the folders, presentation.json, references.bib and the report. It reads no file but the .bib
files the model names and the library's layouts. The report's sentences are said in thing(), played(), slide_html()
and write(); write() turns the whole report into import-report.md. Not yet through a public name of app/backend/:
libraries._write_presentation (writing a manifest) and deck._INDEX/_PRES (the indexes' caches made stale).
"""
import hashlib
import html
import json
import math
import os
import re
import sys
from dataclasses import replace

BACKEND = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "app", "backend")
if BACKEND not in sys.path:  # (as app/cli/main.py finds the tool's own Python)
    sys.path.insert(0, BACKEND)
import areas  # noqa: E402
import deck  # noqa: E402
import fonts as typefaces  # noqa: E402  (the library's fonts and those installed here)
import ids  # noqa: E402
import libraries  # noqa: E402
import looks as themes  # noqa: E402  (app/backend/looks.py: themes and layouts)

try:
    from . import common, model  # (as app/convert's module)
except ImportError:
    import common  # (app/convert/ on sys.path)
    import model

REPORT = "import-report.md"
VEILS = {"#111317": "bg-dark", "#ffffff": "bg-white"}  # a background picture's veil: the background classes it is of
FROM_MASTER = "From the slide master"  # the data-name of what a file's master and layouts draw, put on each slide (slide_html)
TEXT =("title", "body", "text")
KINDS = {"title": "title", "section": "section", "columns": "two-col", "plain": "plain"}  # Layout.kind: the built-in layout
STEP = ' data-deck-step="{}"'  # (a click while writing; slide_html makes it data-fragment-index, or drops it when the file's order is the clicks')
BASE = 34  # the generic theme's text size (px): an imported text box of another size says its own
DASHES = {"dash": "dashed", "dot": "dotted", "double": "double"}  # a cell border's dash in CSS's words
BLOCKS = ("block", "alert", "example")  # a titled block's kinds (data-block)
PADS = {"none": 0, "s": 0.2, "m": 0.4, "l": 0.75}  # data-pad's steps, in the text's size (deck.css --pad-*, their height)
with open(os.path.join(deck.ROOT, "format", "rules", "slide-html.json"), encoding="utf-8") as _f:
    _rules = json.load(_f)
SHAPES = set(_rules["shapes"]["kinds"])  # the format's shape kinds
THINGS = _rules["things"]  # format 2.0's things: the wrapper's classes, its types, what is the wrapper's (SPEC §3)
EL, PREFIX = THINGS["class"], THINGS["prefix"]
PLACE = set(THINGS["wrapper"]["style"])  # what of a thing's style is its place and size, the wrapper's
RTL = re.compile("[֐-ࣿיִ-﷿ﹰ-ﻼ]")  # Hebrew, Arabic, Syriac, Thaana and their presentation forms
PLAYS = {"video": tuple(common.VIDEOS), "audio": tuple(common.SOUNDS)}  # what a browser plays, by extension

def colour_of(value, prefix="tone"):
    """A model colour as (class, style part): a role as its class, #rrggbb in the style."""
    return (f"{prefix}-{value}", "") if value and not value.startswith("#") and value != "none" else ("", value if value.startswith("#") else "")


def runs_html(runs, ctx):
    """A paragraph's runs as the format's inline elements."""
    merged = []
    for r in runs:  # (runs that look alike are one: a reader splits them for its own reasons)
        if merged and {**vars(r), "text": ""} == {**vars(merged[-1]), "text": ""}:
            merged[-1] = type(r)(**{**vars(r), "text": merged[-1].text + r.text})
        else:
            merged.append(r)
    out = []
    for r in merged:
        text = html.escape(r.text, quote=False).replace("\n", "<br>")
        tone, colour = colour_of(r.colour)
        tone = " ".join(c for c in (tone, font_class(r, ctx)) if c)
        caps = {"all": "text-transform:uppercase", "small": "font-variant:small-caps"}.get(r.caps, "")  # (the letters as typed, drawn in capitals)
        own = own_font(r, ctx)
        style = "; ".join(s for s in (f"color:{colour}" if colour else "", f"font-size:{round(r.size * ctx['scale'], 1):g}px" if r.size else "", caps,
                                      f"font-family:{own}" if own else "") if s)
        if tone or style:
            text = "<span" + (f' class="{tone}"' if tone else "") + (f' style="{style}"' if style else "") + f">{text}</span>"
        if r.highlight and r.highlight != "none":
            mark, background = colour_of(r.highlight, "mark")
            text = "<mark" + (f' class="{mark}"' if mark else f' style="background-color:{background}"') + f">{text}</mark>"
        for on, tag in ((r.code, "code"), (r.baseline, r.baseline), (r.strike, "s"), (r.underline, "u"), (r.italic, "i"), (r.bold, "b")):
            text = f"<{tag}>{text}</{tag}>" if on else text
        if r.cite:  # (a citation: its keys, the reader drawing it anew; the text drawn last kept inside, as the editor keeps it)
            text = f'<cite data-ref="{html.escape(r.cite)}"{looks([("data-page", r.page)])}>{text}</cite>'
        href = ("#" + ctx["ids"][r.link[1:]] if r.link[1:] in ctx["ids"] else "") if r.link.startswith("#") else r.link if re.match(r"(?i)(https?|mailto):", r.link) else ""
        show = f' data-show="{r.show}"' if r.show in ("number", "title") and href.startswith("#") else ""  # (a cross reference)
        out.append(f'<a href="{html.escape(href)}"{show}>{text}</a>' if href else text)
    return re.sub(r"(<br>)+$", "", "".join(out))


def font_class(run, ctx):
    """A run's own font as the format can say it: the theme's heading, serif or code font by its class (font-heading …); the
    body's none. Another family that is here is its own (own_font); one that is nowhere here is drawn in the theme's
    text font, kept in ctx["other fonts"] for write() to say once."""
    font, theme = run.font, ctx.get("fonts") or {}
    if not font or run.code or font == "body":
        return ""
    if font in ("heading", "serif", "mono"):
        return "font-" + font
    role = font_role(font, theme)
    if role is None and not typefaces.where(font) and font not in ctx.setdefault("other fonts", []):
        ctx["other fonts"].append(font)
    return "font-" + role if role and role != "body" else ""


def font_role(font, theme):
    """The theme's role ("body", "heading", "mono", "serif") whose font is `font`, else None."""
    same = lambda role: theme.get(role) and typefaces.fontfile.key(theme[role]) == typefaces.fontfile.key(font)  # noqa: E731
    return next((r for r in ("body", "heading", "mono", "serif") if same(r)), None)


def own_font(run, ctx):
    """A run's font of its own as its style names it (manual formatting, format/SPEC.md: 'Lato'), where it is none of the
    theme's and the library, your fonts folder, the tool or this computer has it; else "" (font_class says the rest)."""
    font = run.font
    if not font or run.code or font in ("body", "heading", "serif", "mono") or font_role(font, ctx.get("fonts") or {}) or not typefaces.where(font):
        return ""
    return "'" + re.sub(r"[\"'\\;{}<>]", "", font).strip() + "'"


def quoted(family):
    """A family's name as a CSS font list writes it (without the characters a theme's font list may not hold)."""
    return '"' + re.sub(r"[\"\\;{}<>]", "", family).strip() + '"'


def font_list(family, said):
    """The start of a theme's font list for a family of the original: itself, then the font with its letter widths
    (app/backend/fonts.py, STAND_INS) where it is neither installed here nor in the library's fonts folder; said once per font."""
    if typefaces.where(family):
        return quoted(family)
    stand = typefaces.stand_in(family)
    missing = f"{family} is neither installed here nor in the library's fonts folder"
    if stand and typefaces.where(stand) == "shipped":
        said(0, f"{missing}: {stand}, which has the same letter widths and comes with the tool, stands in for it on every computer, with nothing "
                f"to install (the theme names {family} first, for a computer that has it).")
        return f"{quoted(family)}, {quoted(stand)}"
    if stand and typefaces.where(stand):
        said(0, f"{missing}: {stand}, which has the same letter widths, stands in for it (the theme names {family} first, for a computer that has it).")
        return f"{quoted(family)}, {quoted(stand)}"
    if stand:
        said(0, f"{missing}, and neither is {stand}, which has the same letter widths: the text is in the theme's own font, and its lines may break "
                f"in other places. Put {stand} in the library's fonts folder, or install it, to keep them.")
    else:
        said(0, f"{missing}: the text is in the theme's own font, and its lines may break in other places.")
    return quoted(family)


def theme_of(pres, name, base, ctx, look=False):
    """The one theme the imported presentation is drawn in: `base` (generic, or generic-dark), or a theme of the library's
    own extending it, named after the presentation. Without `look` it is made only where the original names fonts the base
    theme does not draw (Theme.fonts), and carries those fonts alone (font_list: the original, its stand-in, the base's list).
    With `look` (./slide import --theme) it is made whenever the original has a look, with the same fonts and also its
    colours and text sizes, and each of its layouts the slides use becomes a layout of the library whose areas are at the
    places of the file's placeholders (positioned, scaled as the slides are). All through looks.save, as the editor's theme
    and layout modes write them. Returns (the theme's name, {model layout key: the library layout's name}, the files written)."""
    usual = themes.effective(base).get("fonts") or {}
    fonts = dict(usual)  # (a theme's fonts are one key: what it extends gives none of them once it has its own)
    first = lambda stack: (typefaces.fontfile.families(stack) or [""])[0]  # noqa: E731  (the family a font list names first, as deck_in reads it)
    drawn = {"heading": first(usual.get("sans", "")), "body": first(usual.get("sans", "")), "mono": first(usual.get("mono", ""))}
    want = {k: v for k, v in pres.theme.fonts.items() if k in ("heading", "body", "mono") and v and v not in ("heading", "body", "mono", "serif")
            and typefaces.fontfile.key(v) != typefaces.fontfile.key(drawn[k])}  # (what the base theme draws already needs no theme)
    pres.meta["fonts"] = list(dict.fromkeys(want.values()))  # (import_file asks which of them are not available, for Get from Google Fonts)
    colours = {role: value.lower() for role, value in pres.theme.colours.items() if role in model.ROLES and model.HEX.fullmatch(value or "")} if look else {}
    sizes = {k: f"{round(pres.theme.sizes[k] * ctx['scale'], 1):g}px" for k in ("base", "h1", "h2", "h3", "h4") if pres.theme.sizes.get(k)} if look else {}
    if look and not (want or colours or sizes):
        pres.said(0, f"The file has no look of its own to keep (colours, fonts, text sizes): the presentation has the {base} theme.")
    if not (want or colours or sizes) or not themes.library_dir("theme"):  # (the tool's own examples hold no theme of their own)
        return base, {}, []
    body, heading = want.get("body"), want.get("heading")
    if body:
        fonts["sans"] = font_list(body, pres.said) + ", " + usual.get("sans", "sans-serif")
    if heading and typefaces.fontfile.key(heading) != typefaces.fontfile.key(body or ""):
        fonts["heading"] = font_list(heading, pres.said)  # (the sans-serif list after it: looks.theme_css)
    if want.get("mono"):
        fonts["mono"] = font_list(want["mono"], pres.said) + ", " + usual.get("mono", "monospace")
    stem = name[:41].strip("-") or "imported"
    own = deck.numbered(stem, lambda k: f"{stem[:37]}-{k}", lambda c: c in themes.names("theme"))
    label = pres.title or deck.humanise(name)
    data = {"label": label, "extends": base, "scheme": "dark" if pres.theme.dark else "light", "fonts": fonts}
    written = themes.save("theme", own, data | ({"palette": colours} if colours else {}) | ({"type": sizes} if sizes else {}))
    if not look:
        return own, {}, written
    # (A layout's name: the theme's words and its own, each cut at a word's end; the format's names are at most 41 characters.)
    short = lambda words, n: words if len(words) <= n else (words[:n + 1].rpartition("-")[0] or words[:n])  # noqa: E731
    names = {}
    barred = bool(pres.sections) and pres.header is not False  # (the section bar where the file has sections, as without --theme)
    for key, layout in pres.layouts.items():
        if not any(s.layout == key for s in pres.slides):
            continue
        made = short(own, 18) + "-" + (short(deck.name_words(layout.label or key), 18) or "layout")
        made = deck.numbered(made, lambda k: f"{made}-{k}", lambda c: c in themes.names("layout"))
        slots = [{**({"default": "heading"} if a.name == "title" else {}),
                  # (a layout's slots are the 1280 px slide's, drawn times the slide's width / 1280: across)
                  **{k: round((v * ctx["scale"] + o) * (ctx["across"] if k in "xw" else 1)) for k, v, o in zip("xywh", (a.x, a.y, a.w, a.h), (ctx["dx"], ctx["dy"], 0, 0))}} for a in layout.areas]
        written += themes.save("layout", made, {"label": f"{label}: {layout.label or key}"[:60], "slots": slots, "positioned": True,
                                                 "header": barred and bool(layout.header), "footer": bool(layout.footer)})
        names[key] = made
    pres.said(0, f"The file's own colours, fonts and text sizes are the library's new theme {own}"
                 + (", and its layouts are the library's layouts " + ", ".join(names.values()) if names else "")
                 + ": change them with View → Edit the theme in the editor. A slide used in another presentation takes"
                 " that one's theme with Slide → Use the presentation's theme.")
    return own, names, written


def stepped(step):
    """A click's mark on an element: the fragment class and the click, made data-fragment-index or nothing at the end (slide_html)."""
    return f' class="fragment"{STEP.format(step)}' if step else ""


LETTERS = {"a": "lower-alpha", "A": "upper-alpha", "i": "lower-roman", "I": "upper-roman"}  # (an item's own numbers)


def marking(mark, numbered):
    """A list item's own mark (Paragraph.mark) as the format's style part: list-style-type none, a quoted bullet (a space
    after it, as CSS draws it), or a numbered item's letters or roman numbers; "" for the theme's."""
    if not mark:
        return ""
    if mark == "none" or numbered and mark in LETTERS:
        return "list-style-type:" + ("none" if mark == "none" else LETTERS[mark])
    return "list-style-type:'" + html.escape(mark.replace("\\", "\\\\").replace("'", "\\'"), quote=False).replace('"', "&quot;") + " '"


def nest(items, pad=""):
    """List items [(level, "ul" | "ol", inner html, click, first number, its spacing's style, its own mark, its id), …] as a list's
    lines, a deeper level a list inside the item before it. A mark all the list's items share is the list's (an <ol>'s
    letters its type), else each item's own."""
    tag, mine = items[0][1], [it[6] for it in items if it[0] == items[0][0]]
    shared = mine[0] if mine[0] and len(set(mine)) == 1 else ""
    own = (f' type="{shared}"' if tag == "ol" and shared in LETTERS else f' style="{marking(shared, False)}"') if shared else ""
    lines, k = [f"{pad}<{tag}" + (f' start="{items[0][4]}"' if tag == "ol" and items[0][4] != 1 else "") + own + ">"], 0
    while k < len(items):
        j = next((j for j in range(k + 1, len(items)) if items[j][0] <= items[k][0]), len(items))
        rtl = ' dir="auto"' if RTL.search(items[k][2]) else ""  # (as aligned: right-to-left letters)
        named = f' id="{items[k][7]}"' if len(items[k]) > 7 and items[k][7] else ""  # (an item an event names)
        style = "; ".join(x for x in (items[k][5], "" if shared else marking(items[k][6], tag == "ol")) if x)
        li = f"{pad}  <li{named}{stepped(items[k][3])}{rtl}" + (f' style="{style}"' if style else "") + f">{items[k][2]}"
        lines += [li, *nest(items[k + 1:j], pad + "    "), f"{pad}  </li>"] if j > k + 1 else [li + "</li>"]
        k = j
    return lines + [f"{pad}</{items[0][1]}>"]


def aligned(p, scale=1.0):
    """A paragraph's alignment and spacing, and dir="auto" where it holds right-to-left letters (Hebrew, Arabic): the
    browser sets its direction by its first strong letter, as PowerPoint's rtl does."""
    rtl = ' dir="auto"' if any(RTL.search(r.text) for r in p.runs) else ""
    style = "; ".join(([f"text-align:{p.align}"] if p.align else []) + spacing(p, scale))
    return rtl + (f' style="{style}"' if style else "")


def spacing(p, scale=1.0):
    """A paragraph's own spacing as the format's style parts: line-height, margin-top and -bottom, margin-left, text-indent."""
    n = lambda v: f"{round(v * scale, 1):g}px"  # noqa: E731
    return ([f"line-height:{round(p.line, 2):g}"] if p.line else []) + ([f"margin-top:{n(p.before)}"] if p.before is not None else []) + (
        [f"margin-bottom:{n(p.after)}"] if p.after is not None else []) + ([f"margin-left:{n(p.indent)}"] if p.indent else []) + ([f"text-indent:{n(p.first)}"] if p.first else [])


def mark_style(p, ctx, inherited=""):
    """A list item's mark's own colour as the format's style part (--mark: #rrggbb, or var(--role)), in an import that
    keeps the file's look, where it is not the colour the item's mark is drawn in without it: `inherited`, the colour of
    the item it is inside (--mark inherits), else the theme's (its role's, or the item's own colour, the text's, where
    the theme draws marks in it): a PowerPoint file's marks are in their words' colour, or one of their own. Returns
    (the style parts, the colour its mark is drawn in), the latter for the items inside it."""
    palette = ctx.get("palette") or {}
    hexed = lambda c: (palette.get(c) or "").lower() if c in model.ROLES else (c or "").lower()  # noqa: E731
    drawn = inherited or hexed(ctx.get("marks", "accent")) or hexed("text")
    mark = hexed(p.mark_colour)
    if not ctx.get("look") or not model.HEX.fullmatch(mark) or p.mark == "none" or mark == drawn:  # (an import that keeps the file's look: else the theme's marks)
        return [], drawn
    # (a role as the theme's colour, which follows a change of theme: var(--text))
    return [f"--mark:var(--{p.mark_colour})" if p.mark_colour in model.ROLES else f"--mark:{mark}"], mark


def themed(box, ctx, heading=None):
    """A box's paragraphs without the spacing the presentation's theme draws them with anyway (model.theme_alike against
    looks.spacing, its CSS's estimate: our own text sent out and read back comes back as it was), and the one line height
    they all share where there are several (written once, on what holds them: line_once)."""
    paras, rules, scale = box.paragraphs, ctx.get("spacing"), ctx["scale"] or 1
    if rules and paras:
        sizes = ctx.get("sizes") or {}
        base = box.size * scale if box.size and not box.role else sizes.get(heading or "base", BASE)
        drawn = []
        for p in paras:
            line, before, after = themes.spaced_px(rules["heading" if heading else "li" if p.list else "p"], max([r.size * scale for r in p.runs if r.size] or [base]))
            drawn.append((line, before / scale, after / scale))
        lines, gaps = model.theme_alike(paras, drawn)
        paras = [replace(p, line=0.0 if lines else p.line, before=None if gaps else p.before, after=None if gaps else p.after) for p in paras]
    shared = {p.line for p in paras}
    common = shared.pop() if len(paras) > 1 and len(shared) == 1 else 0.0
    return ([replace(p, line=0.0) for p in paras] if common else paras), common


def line_once(lines, common):
    """The element's lines with the line height its paragraphs share in its own style (format: on a paragraph, list or text box)."""
    return attr(lines, "style", f"line-height:{round(common, 2):g}") if common else lines


def element(box, ctx, heading=None):
    """A box's words as one element's lines: a heading, a paragraph or list standing for itself, or a text box of several;
    a paragraph or list item that appears on a click of its own a fragment. Their spacing as themed() leaves it."""
    paragraphs, common = themed(box, ctx, heading)
    if heading:
        return line_once([f"<{heading}{aligned(paragraphs[0], ctx['scale'])}>" + "<br>".join(runs_html(p.runs, ctx) for p in paragraphs) + f"</{heading}>"], common)
    blocks, items, outer = [], [], []
    for p in paragraphs + [None]:
        tag = p and p.list and ("ol" if p.list == "number" else "ul")
        if items and (not tag or p.level <= items[0][0] and tag != items[0][1]):  # (the list ends; one of another kind is a list of its own)
            blocks, items, outer = blocks + [nest(items)], [], []
        named = (ctx.get("joined") or {}).get(p.id, "") if p and p.id else ""  # (a paragraph an event names: its id, as the slide's things')
        if tag:
            outer = [(level, c) for level, c in outer if level < p.level]  # (the items it is inside, nest(): the nearest gives it its mark colour)
            marked, drawn = mark_style(p, ctx, outer[-1][1] if outer else "")
            outer.append((p.level, drawn))
            items.append((p.level, tag, runs_html(p.runs, ctx), p.step, p.start, "; ".join(spacing(p, ctx["scale"]) + marked), p.mark, named))
        elif p:
            # (its text style where it has one of its own: a subtitle or caption a class on the <p>, a quote a <blockquote>)
            tag = {"quote": "blockquote", "heading": "h2"}.get(p.style, "p")
            kind = f' class="{p.style}"' if p.style in ("subtitle", "caption") else ""
            blocks.append([f"<{tag}{kind}{' id=' + chr(34) + named + chr(34) if named else ''}{stepped(p.step)}{aligned(p, ctx['scale'])}>{runs_html(p.runs, ctx)}</{tag}>"])
    return line_once(blocks[0] if len(blocks) == 1 else ['<div class="text-box">', *("  " + line for b in blocks for line in b), "</div>"], common)


def attr(lines, name, value):
    """The element's lines with `value` added to its first tag's attribute (a style's parts first, a class's after)."""
    first, tag = lines[0], lines[0].split(">")[0]
    if f' {name}="' not in tag:
        first = first.replace(">", f' {name}="{value}">', 1)
    else:
        first = first.replace(f' {name}="', f' {name}="{value}; ', 1) if name == "style" else re.sub(f' {name}="([^"]*)"', lambda m: f' {name}="{m.group(1)} {value}"', first, count=1)
    return [first] + lines[1:]


def place(box, ctx, height=True):
    """The box placed by hand in the style's words, as the editor writes it: left, top, width (and height), turned, mirrored."""
    at = [round(v * ctx["scale"] + o) for v, o in zip((box.x, box.y, box.w, box.h), (ctx["dx"], ctx["dy"], 0, 0))]
    style = "position:absolute; " + "; ".join(f"{k}:{max(v, 1) if k in ('width', 'height') else v}px" for k, v in zip(("left", "top", "width", "height"), at[:4 if height else 3]))
    return style + (f"; rotate:{box.rotation:g}deg" if box.rotation else "") + ({"h": "; scale:-1 1", "v": "; scale:1 -1", "hv": "; scale:-1 -1"}.get(box.flip, ""))


def by_hand(lines, box, ctx, height=True):
    return attr(lines, "style", place(box, ctx, height))


ATTR = re.compile(r'\s+([^\s"\'>/=]+)(?:="([^"]*)")?')  # (an attribute of a tag this module wrote: its value always in double quotes)


def type_of(box, lines):
    """The type of the thing (format 2.0, SPEC §3) a box was written as."""
    if box.contents in ("all", "current"):
        return "contents"
    if box.kind in ("video", "audio") and lines[0].startswith("<p"):  # (one kept elsewhere: its name or a link, in words)
        return "text"
    return {"maths": "text", "title": "text", "body": "text"}.get(box.kind, box.kind)  # (a display formula alone: a text holding it)


def wrapped(lines, kind):
    """A thing's lines in its wrapper (format 2.0, SPEC §3): <div class="el el-<type>"> holding what it shows. The thing's
    own attributes (THINGS' wrapper: its place and size in its style, its id and step, its size in a stack, hidden, name, the
    box's look but a shape's, which its <svg> draws) are the wrapper's; what it shows and its formatting stay inside. A text
    of several blocks, a contents list (both a <div> already) get the classes on their <div>."""
    first = lines[0]
    tag = re.match(r"<([\w-]+)", first).group(1)
    end = first.index(">")
    attrs = [(m.group(1), m.group(2)) for m in ATTR.finditer(first[len(tag) + 1:end])]
    if tag == "div":
        mine = [v for k, v in attrs if k == "class"]
        rest = "".join(f' {k}="{v}"' if v is not None else f" {k}" for k, v in attrs if k != "class")
        tokens = [t for t in (mine[0] if mine else "").split() if t != "text-box"]
        return [f'<div class="{" ".join([EL, PREFIX + kind] + tokens)}"{rest}>' + first[end + 1:], *lines[1:]]
    spec = THINGS["types"][kind]
    moving = set(THINGS["wrapper"]["only"]) | ({"id", "data-fragment-index", "data-deck-step"}) | (set() if spec.get("own-look") else set(THINGS["wrapper"]["look"]))
    outer, inner = [], []
    for k, v in attrs:
        if k == "class":
            step = [c for c in v.split() if c == "fragment"]
            outer += [("class", " ".join(step))] if step else []
            inner += [("class", " ".join(c for c in v.split() if c != "fragment"))] if len(step) < len(v.split()) else []
        elif k == "style":
            parts = [p.strip() for p in v.split(";") if p.strip()]
            placed = [p for p in parts if p.split(":", 1)[0].strip().lower() in PLACE]
            outer += [("style", "; ".join(placed))] if placed else []
            inner += [("style", "; ".join(p for p in parts if p not in placed))] if len(placed) < len(parts) else []
        else:
            (outer if k in moving else inner).append((k, v))
    said = lambda pairs: "".join(f' {k}="{v}"' if v is not None else f" {k}" for k, v in pairs)  # noqa: E731
    step = " ".join(v for k, v in outer if k == "class")
    opening = f'<div class="{" ".join(filter(None, (EL, PREFIX + kind, step)))}"{said((k, v) for k, v in outer if k not in ("class", "style"))}{said((k, v) for k, v in outer if k == "style")}>'
    content = [f"<{tag}{said(inner)}" + first[end:], *lines[1:]]
    return [opening + content[0] + "</div>"] if len(content) == 1 else [opening, *("  " + line for line in content), "</div>"]


def looks(pairs):
    return "".join(f' {k}="{html.escape(str(v))}"' for k, v in pairs if v not in ("", None, 0, 0.0))


def effects(box, ctx):
    """A shape's, picture's or text box's shadow and soft edges (SPEC) as its data-shadow and data-soft-edge."""
    shadow = tuple(v * ctx["scale"] if k < 3 else v for k, v in enumerate(box.shadow)) if box.shadow and model.colour(box.shadow[3]) not in ("", "none") else ()
    return looks([("data-shadow", model.shadow_text(shadow)), ("data-soft-edge", f"{box.soft_edge * ctx['scale']:.1f}".rstrip("0").rstrip(".") if box.soft_edge else "")])


def file_of(media, files, what):
    """The media's file name in the slide's folder, its bytes kept in `files` (a name taken by other bytes numbered on)."""
    name = re.sub(r"[^\w.-]+", "-", os.path.basename(media.name)).strip("-.") or what
    stem, ext = os.path.splitext(name)
    name = deck.numbered(name, lambda k: f"{stem}-{k}{ext}", lambda c: c in files and files[c] != media.data)
    files[name] = media.data
    return name


def shape(box, ctx, files, said=None, n=0):
    """A shape or a line as the format's <svg class="shape">, its words its data-text; a picture filling it beside the
    slide (in `files`), named in its data-picture."""
    runs = [r for p in box.paragraphs for r in p.runs]
    first = next((r for r in runs if r.size), None)
    tone = next((r.colour for r in runs if r.colour), "")
    # Words that look different in part (SPEC): the inline elements a paragraph holds, the shape's own colour and size
    # left to data-color and data-size; data-weight="normal" when not every word is bold. Else plain words, as before.
    worded = [r for r in runs if r.text.strip()]
    bold = all(r.bold for r in worded)
    rich = not bold or any(r.italic or r.underline or r.strike or r.link or (r.colour or tone) != tone or common.MARKED.search(r.text) for r in worded)
    if said and any(r.caps for r in worded):
        said(n, "A shape's words drawn in capitals are as typed: a shape's words have no capitals setting.")
    if rich:
        own = lambda r: model.Run(r.text.replace("|", "/"), bold=r.bold and not bold, italic=r.italic, underline=r.underline, strike=r.strike,  # noqa: E731
                                  colour="" if r.colour in ("", tone) else r.colour, link=r.link)
        lines = "|".join(runs_html([own(r) for r in p.runs], ctx).replace("<br>", "|") for p in box.paragraphs).split("|")
        words = "|".join(t if common.MARKED.search(t) or not re.search(r"[&<>]", t) else f"<span>{t}</span>" for t in lines)  # (a line is read alone: one without an element is plain words)
    else:
        words = "|".join("".join(r.text.replace("|", "/") for r in p.runs).replace("\n", "|") for p in box.paragraphs)
    text = looks([("data-text", words), ("data-weight", "" if bold else "normal"), ("data-size", f"{first.size * ctx['scale']:.0f}" if first else ""), ("data-color", model.colour(tone))])
    stroke = looks([("data-stroke", model.colour(box.outline)), ("data-width", f"{box.outline_width * ctx['scale']:.1f}".rstrip("0").rstrip(".") if box.outline_width else ""),
                    ("data-dash", box.dash if box.dash in ("dash", "dot") else "")])
    if box.kind == "line":
        a, b = [(x * ctx["scale"] + ctx["dx"], y * ctx["scale"] + ctx["dy"]) for x, y in (box.ends[:2], box.ends[2:])]
        x, y = math.floor(min(a[0], b[0]) - 12), math.floor(min(a[1], b[1]) - 12)  # (theme/deck.js's lineBox: 12 px round the ends, whole px)
        w, h = math.ceil(max(a[0], b[0]) + 12) - x, math.ceil(max(a[1], b[1]) + 12) - y
        r4 = lambda v: f"{round(v, 4):g}"  # noqa: E731
        kind = "elbow" if box.elbow else {"": "line", "end": "arrow-line", "both": "arrow-both"}.get(box.heads, "arrow-line")
        ends = "start" if box.heads == "start" else "none" if box.elbow and not box.heads else ""
        joined = ctx.get("joined", {})
        on = [f"{joined[end.rpartition(':')[0]]}:{end.rpartition(':')[2]}" if end and end.rpartition(":")[0] in joined else "" for end in (box.from_on, box.to_on)]
        return [f'<svg class="shape" data-shape="{kind}"{looks([("data-ends", ends), ("data-from-on", on[0]), ("data-to-on", on[1])])} data-from="{r4((a[0] - x) / w)},{r4((a[1] - y) / h)}" '
                f'data-to="{r4((b[0] - x) / w)},{r4((b[1] - y) / h)}"{stroke}{text} style="position:absolute; left:{x}px; top:{y}px; width:{w}px; height:{h}px" aria-hidden="true"></svg>']
    stops = tuple((pos, c) for pos, c in box.gradient if model.colour(c) not in ("", "none"))
    picture = box.picture if box.picture and box.picture.data else None
    if picture and os.path.splitext(picture.name)[1].lower() not in deck.ASSET_KINDS:
        if said:
            said(n, f"A picture filling a shape in a form a browser does not show ({os.path.splitext(picture.name)[1] or 'no file type'}) is left out: the shape keeps its colour.")
        picture = None
    fill = looks([("data-fill", model.colour(stops[0][1] if len(stops) > 1 else box.fill)), ("data-gradient", "" if picture else model.gradient_text(stops, box.angle, box.radial)),
                  ("data-picture", model.picture_text(file_of(picture, files, "fill.png")) if picture else ""),
                  ("data-radius", f"{box.radius * ctx['scale']:.0f}" if box.radius else ""), ("data-valign", box.valign if box.valign in ("top", "bottom") and words else "")])
    drawn = looks([("data-path", model.path_text(box.path) if box.shape == "path" else "")])
    return [f'<svg class="shape" data-shape="{box.shape or "rect"}"{drawn}{fill}{stroke}{text}{effects(box, ctx)} style="{place(box, ctx)}" aria-hidden="true"></svg>']


def table(box, ctx):
    """A table as the format's <table class="deck-table"> (plain-rows without bands; a plain <table> without the theme's
    table look): the header rows in <thead>, merged cells spanning, fills and alignment, its text size and rows' heights."""
    rows, heads = [], 0
    while heads < len(box.rows) and box.rows[heads] and all(c.header or c.covered for c in box.rows[heads]):
        heads += 1
    # Its cells' line height once, on the table, where it is not the theme's (within 0.05: model.theme_alike's rule); the
    # most of its words' paragraphs have. A cell's paragraphs then say none of their own.
    lines = [p.line for row in box.rows for c in row for p in c.paragraphs if p.line and any(r.text.strip() for r in p.runs)]
    line = max(lines, key=lines.count) if lines else 0.0
    usual = ((ctx.get("spacing") or {}).get("table") or {}).get("line", 1.35)
    line = line if line and abs(line - usual) > 0.05 else 0.0
    box = replace(box, rows=[[replace(c, paragraphs=[replace(p, line=0.0) for p in c.paragraphs]) for c in row] for row in box.rows])
    # Its text size where it is not the theme's for tables (within half a pixel); its cells' padding once on the table
    # (--cell-pad), the most of its cells' where it is not the theme's at that size (within a pixel), and on each cell
    # that differs from the table's.
    rule = (ctx.get("spacing") or {}).get("table") or {}
    theirs = (ctx.get("sizes") or {}).get("base", 34) * rule.get("size", 0.85)
    size = box.size * ctx["scale"] if box.size else theirs
    size_css = f"font-size:{round(size, 1):g}px" if box.size and abs(size - theirs) > 0.5 else ""
    near = lambda a, b: a is None or b is None or all(abs(x - y) <= 1 for x, y in zip(a, b))  # noqa: E731
    padded = [tuple(round(v * ctx["scale"], 1) for v in c.pad) if c.pad else None for row in box.rows for c in row if not c.covered]
    usual_pad = themes.cell_pad_px(rule, size)
    known = [p for p in padded if p]
    common_pad = max(known, key=known.count) if known else None  # (the most of its cells')
    table_pad = common_pad if common_pad and not near(common_pad, usual_pad) else None
    def pad_text(p):  # (CSS's shorthand: one, two or four lengths)
        short = p if (p[0], p[1]) != (p[2], p[3]) else p[:1] if p[0] == p[1] else p[:2]
        return " ".join(f"{v:g}px" for v in short)
    for r, row in enumerate(box.rows):
        cells = ""
        for c in row:
            if c.covered:
                continue
            mine = tuple(round(v * ctx["scale"], 1) for v in c.pad) if c.pad else None
            mine = mine if mine and not near(mine, table_pad or usual_pad) else None
            tag = "th" if r < heads else "td"
            css = lambda v: v if v.startswith("#") else f"var(--{v})" if v in model.ROLES else "transparent" if v == "none" else ""  # noqa: E731
            pen = lambda colour, width, dash: "0" if colour == "none" else f"{width * ctx['scale'] or 1:g}px {DASHES.get(dash, 'solid')} {css(colour)}" if css(colour) else ""  # noqa: E731
            lines = [f"border:{pen(c.border, c.border_width, c.border_dash)}"] if c.border and not c.sides else [f"border-{s}:{pen(*v)}" for s, v in model.cell_lines(c).items()]
            align = next((p.align for p in c.paragraphs if p.align), "")  # (its words' alignment, the first paragraph's that has one)
            # A header cell draws its words bold: words all bold are written plain in it; else it says font-weight:normal
            # and its bold words are <b> (a header row whose table style is not bold, or a word of it not bold).
            worded = [x for p in c.paragraphs for x in p.runs if x.text.strip()]
            heavy = tag == "th" and all(x.bold for x in worded)
            paragraphs = [replace(p, runs=[replace(x, bold=False) for x in p.runs]) for p in c.paragraphs] if heavy else c.paragraphs
            style = "; ".join(s for s in ("font-weight:normal" if tag == "th" and worded and not heavy else "",
                                          f"background-color:{css(c.fill)}" if css(c.fill) else "", f"vertical-align:{c.valign}" if c.valign in ("middle", "bottom") else "",
                                          f"text-align:{align}" if align else "", f"padding:{pad_text(mine)}" if mine else "", *(x for x in lines if not x.endswith(":"))) if s)
            cells += (f"<{tag}" + (f' colspan="{c.colspan}"' if c.colspan > 1 else "") + (f' rowspan="{c.rowspan}"' if c.rowspan > 1 else "")
                      + (f' style="{style}"' if style else "") + ">" + cell_words(paragraphs, ctx) + f"</{tag}>")
        tall = box.heights[r] * box.h * ctx["scale"] if box.heights and r < len(box.heights) else 0  # (its own height, as the file's row says)
        rows.append(f'    <tr style="height:{round(tall, 1):g}px">{cells}</tr>' if tall else f"    <tr>{cells}</tr>")
    head, body = rows[:heads], rows[heads:]
    cols = ["  <colgroup>", *(f'    <col style="width:{round(w * 100, 1):g}%">' for w in box.columns), "  </colgroup>"] if box.columns and max(box.columns) - min(box.columns) > 0.01 else []
    look = "" if box.plain else ' class="deck-table"' if box.bands else ' class="deck-table plain-rows"'  # (the theme's table look, its bands; plain: none)
    own = "; ".join(s for s in (size_css, f"line-height:{round(line, 2):g}" if line else "", f"--cell-pad:{pad_text(table_pad)}" if table_pad else "") if s)
    look += f' style="{own}"' if own else ""  # (its own text size, line height and cells' padding)
    return [f"<table{look}>", *cols, *(["  <thead>", *head, "  </thead>"] if head else []), *(["  <tbody>", *body, "  </tbody>"] if body else []), "</table>"]


def cell_words(paragraphs, ctx):
    """A table cell's words on one line: one paragraph its words alone (a line break in it <br>); several, each paragraph
    as a text box writes it (a <p>, the items a list with their marks), each with its own spacing, so a list keeps its
    marks and the space between paragraphs is kept."""
    if len(paragraphs) <= 1 and not any(p.list for p in paragraphs):
        return "".join(runs_html(p.runs, ctx) for p in paragraphs)
    lines, items = [], []
    for p in paragraphs + [None]:
        tag = p and p.list and ("ol" if p.list == "number" else "ul")
        if items and (not tag or p.level <= items[0][0] and tag != items[0][1]):  # (as element(): the list ends)
            lines, items = lines + nest(items), []
        if tag:
            # (its mark's colour, --mark, as everywhere: its own, else its words' one colour of their own, as PowerPoint draws
            # a mark; without either the cell's, deck.css: a cell's list marks are in the item's colour)
            inks = {r.colour for r in p.runs if r.text.strip()}
            ink = next(iter(inks)) if len(inks) == 1 and model.HEX.fullmatch(next(iter(inks)) or "") else ""
            said = p.mark_colour if p.mark_colour and (ink or p.mark_colour != "text") else ink
            mark = [] if p.mark == "none" or not said else [f"--mark:var(--{said})" if said in model.ROLES else f"--mark:{said.lower()}"]
            items.append((p.level, tag, runs_html(p.runs, ctx), 0, p.start, "; ".join(spacing(p, ctx["scale"]) + mark), p.mark))
        elif p:
            lines.append(f"<p{aligned(p, ctx['scale'])}>{runs_html(p.runs, ctx)}</p>")
    return "".join(line.strip() for line in lines)


def chart_html(chart):
    """A chart as the format writes it (format/SPEC.md, Charts; theme/chart.js's html()): a figure, its title, its table."""
    esc = lambda v: html.escape(str(v), quote=False)  # noqa: E731
    shown = lambda v: "" if v is None else str(int(v)) if float(v).is_integer() and abs(v) < 1e15 else repr(float(v))  # noqa: E731
    attrs = f' data-chart="{chart.kind if chart.kind in model.CHARTS else "bar"}"' + "".join(f' data-{k}="{html.escape(v)}"' for k, v in (("x", chart.x), ("y", chart.y)) if v)
    rows = ["      <tr><th></th>" + "".join(f"<th>{esc(name)}</th>" for name, _ in chart.series) + "</tr>"]
    rows += ["      <tr><th>" + esc(c) + "</th>" + "".join(f"<td>{shown(values[i] if i < len(values) else None)}</td>" for _, values in chart.series) + "</tr>" for i, c in enumerate(chart.categories)]
    return [f'<figure class="chart"{attrs}>', *([f"  <figcaption>{esc(chart.title)}</figcaption>"] if chart.title else []), "  <table>", "    <thead>", rows[0], "    </thead>",
            "    <tbody>", *rows[1:], "    </tbody>", "  </table>", "</figure>"]


def thing(box, n, ctx, files, said, heading=None):
    """One box as (its lines, whether the layout may place it), or None when it is not written; a title in an area its heading."""
    media = box.media
    if box.kind == "picture" and media and media.data:
        if os.path.splitext(media.name)[1].lower() not in deck.ASSET_KINDS:
            said(n, f"A picture in a form a browser does not show ({os.path.splitext(media.name)[1] or 'no file type'}) is left out.")
            return None
        cut = f' style="object-view-box:inset({" ".join(f"{v * 100:.2f}".rstrip("0").rstrip(".") + "%" for v in box.crop)})"' if box.crop else ""
        corners = f' data-radius="{box.radius * ctx["scale"]:.0f}"' if abs(box.radius * ctx["scale"] - 10) > 0.5 else ""  # (its own corners where they are not the theme's 10 px; 0 square)
        return [f'<img src="{html.escape(file_of(media, files, "picture.png"))}" alt="{html.escape(box.alt)}"{corners}{effects(box, ctx)}{cut}>'], True
    if box.kind in ("video", "audio") and media:
        return played(box, n, files, said)
    if box.kind in ("shape", "line") and (box.kind == "shape" or box.ends):
        if box.kind == "shape" and box.shape and box.shape not in SHAPES:
            said(n, f"A shape of the kind {box.shape} is a rectangle: the format has no such kind.")
            box = type(box)(**{**vars(box), "shape": "rect"})
        return shape(box, ctx, files, said, n), False
    if box.kind == "table" and box.rows:  # (one that came in the flow, as Beamer's do, stands in its area; one placed by hand stays so)
        return table(box, ctx), bool(box.role or box.area)
    if box.kind == "chart" and box.chart:  # (its data as the format's table; one that came in the flow stands in its area)
        return chart_html(box.chart), bool(box.role or box.area)
    if box.kind == "code" and box.code:
        language = f' class="language-{html.escape(box.language)}"' if box.language else ""
        return [f"<pre><code{language}>" + html.escape(box.code, quote=False) + "</code></pre>"], True
    if box.kind == "maths" and (box.paragraphs or box.maths):  # (a display equation: a paragraph of its own holding \[ … \], drawn centred: format/SPEC.md)
        tex = box.maths.strip() or "".join(r.text for p in box.paragraphs for r in p.runs).strip()
        tex = tex if tex.startswith("\\[") else "\\[" + re.sub(r"^\$\$|\$\$$", "", tex).strip() + "\\]"
        box = type(box)(**{**vars(box), "kind": "text", "paragraphs": [model.Paragraph([model.Run(tex)], step=box.paragraphs[0].step if box.paragraphs else 0)]})
    if box.contents in ("all", "current"):  # (a contents list: the reader makes it again from the sections; the list as made inside)
        inner = element(box, ctx) if box.paragraphs else []
        mark = '="current"' if box.contents == "current" else ""
        return [f"<div data-contents{mark}>", *("  " + line for line in inner), "</div>"], True
    if box.kind in TEXT and box.paragraphs:
        if box.block in BLOCKS and box.paragraphs[0].list:  # (a block's title is a paragraph, never a list item)
            box = type(box)(**{**vars(box), "paragraphs": [type(box.paragraphs[0])(**{**vars(box.paragraphs[0]), "list": "", "level": 0})] + box.paragraphs[1:]})
        lines = element(box, ctx, None if box.block in BLOCKS else heading)
        look = looks([("data-fill", model.colour(box.fill) if box.fill != "none" else ""), ("data-stroke", model.colour(box.outline) if box.outline != "none" else ""),
                      ("data-width", f"{box.outline_width * ctx['scale']:.0f}" if box.outline_width and model.colour(box.outline) not in ("", "none") else ""),
                      ("data-dash", box.dash if box.dash in ("dash", "dot", "double") and model.colour(box.outline) not in ("", "none") else "")])
        size = box.size * ctx["scale"] if box.size and not box.role else BASE
        pad = min(PADS, key=lambda k: abs(PADS[k] * size - box.pad * ctx["scale"]))  # (the nearest of the theme's padding steps, in the text's em)
        boxed, look = look, looks([("data-block", box.block if box.block in BLOCKS else "")]) + look  # (a titled block: its first paragraph the title)
        look += looks([("data-radius", f"{box.radius * ctx['scale']:.0f}" if look else ""), ("data-pad", pad if pad != ("m" if look else "none") and not box.role else "")])  # (radius "0" too: a square box stays square, not the theme's 10 px)
        if box.block in BLOCKS:  # (a block in a layout's area too: the text box carries it)
            lines = lines if lines[0].startswith('<div class="text-box"') else ['<div class="text-box">', *("  " + line for line in lines), "</div>"]
            if box.role:
                lines = [lines[0].replace(">", looks([("data-block", box.block), ("data-fill", model.colour(box.fill) if box.fill not in ("none", "panel") else "")]) + ">", 1)] + lines[1:]
        own = looks([("data-direction", box.direction if box.direction in model.DIRECTIONS else ""), ("data-columns", str(box.text_columns) if box.text_columns in (2, 3) else "")])
        if own and box.role == "title":
            said(n, "A title's own text direction or columns are left out: it runs across, in one column.")
        elif own:  # (the way its lines run and its columns: a text box's own, so a paragraph or list is wrapped to carry them)
            lines = lines if lines[0].startswith('<div class="text-box"') else ['<div class="text-box">', *("  " + line for line in lines), "</div>"]
            lines = [lines[0].replace(">", own + ">", 1)] + lines[1:]
        effect = effects(box, ctx) if not box.role else ""  # (a shadow, soft edges: on the text box)
        standing = box.valign in ("middle", "bottom")  # (its words in the middle or at the bottom of its box: the box keeps its height)
        if not box.role and (look or effect or standing):  # (a paragraph or list alone is wrapped to carry the box's look)
            lines = lines if lines[0].startswith('<div class="text-box"') else ['<div class="text-box">', *("  " + line for line in lines), "</div>"]
            lines = [lines[0].replace(">", look + effect + looks([("data-valign", box.valign if standing else ""), ("data-fit", "shrink" if box.fit == "shrink" else "fixed" if boxed or standing else "")]) + ">", 1)] + lines[1:]
        elif box.fit == "shrink" and (not box.role or ctx.get("look")):  # (its text made smaller to fit its box; a placeholder's its area's, where the file's places are kept)
            lines = [lines[0].replace(">", ' data-fit="shrink">', 1)] + lines[1:]
        if abs(size - BASE) > 0.5:  # (its own size where it is not the theme's: PowerPoint's 18 pt text stays 24 px)
            lines = attr(lines, "style", f"font-size:{round(size, 1):g}px")
        return lines, True
    if box.kind not in TEXT:
        said(n, f"A {box.kind} is not written yet.")
    return None


def played(box, n, files, said):
    """A video or a sound as (its lines, whether the layout may place it): its file beside the slide with its poster and how it
    plays, a YouTube video the format's <youtube-video>, one kept elsewhere a link or its name."""
    media, what = box.media, "video" if box.kind == "video" else "sound"
    online = common.youtube(media.url) if not media.data and box.kind == "video" and deck.youtube_id(media.url) else None
    shown = box.kind == "video" and box.poster and box.poster.data and os.path.splitext(box.poster.name)[1].lower() in deck.ASSET_KINDS + ("",)  # (a picture a browser shows)
    still = lambda: file_of(box.poster, files, "poster.png") if shown else ""  # noqa: E731  (its still, beside the slide)
    if online:  # (a YouTube video as the format's own: SPEC.md, <youtube-video>, its still the poster)
        return [f'<youtube-video src="https://youtu.be/{deck.youtube_id(media.url)}"{looks([("start", online[1] or ""), ("poster", still())])}{" autoplay" * box.autoplay}></youtube-video>'], True
    if not media.data:
        if not re.match(r"(?i)https?:", media.url):
            said(n, f"A {what} kept outside the file, at {media.url or 'a place the file does not say'}, is not carried: its name stands on the slide.")
            return [f"<p>{html.escape(what.capitalize())}: {html.escape(os.path.basename(media.url) or media.name)}</p>"], False
        return [f'<p><a href="{html.escape(media.url)}">{what.capitalize()}: {html.escape(media.url)}</a></p>'], False
    name = file_of(media, files, box.kind)
    if os.path.splitext(name)[1].lower() not in PLAYS[box.kind]:
        said(n, f"A {what} in a form browsers do not play ({os.path.splitext(name)[1] or 'no file type'}) is carried as a link to its file.")
        return [f'<p><a href="{html.escape(name)}">{what.capitalize()}: {html.escape(name)}</a></p>'], False
    plays = " data-autoplay" * box.autoplay + " loop" * box.loop  # (with the slide, again and again: SPEC.md, a sound)
    return [f'<{box.kind} data-src="{html.escape(name)}"{looks([("poster", still())])} controls{plays}{looks([("aria-label", box.alt)])}></{box.kind}>'], True


def slide_html(slide, n, ctx, said):
    """A slide's text in the format, its layout's areas in it, and {file name: bytes} of its pictures and media."""
    mine = ctx["kinds"].get(slide.layout, "")
    wanted = ctx["own"].get(slide.layout) or (KINDS.get(mine) if mine in KINDS else slide.layout)  # (the file's own look: its layout made the library's)
    layout = wanted if wanted in ctx["layouts"] else "plain"
    if wanted and layout != wanted:
        said(n, f"Its layout, {wanted}, is not in the library: it has the plain layout.")
    slots = [s["name"] for s in ctx["layouts"][layout].get("slots") or []]
    titled = areas.title_of(ctx["layouts"][layout]) or ""
    rest = [s for s in slots if s != titled]
    # The model's areas by the numbers the library's layout gives them: the file's own layout in its areas' order, a built-in one's by what they are.
    number = {a.name: str(k) for k, a in enumerate(ctx["areas"].get(slide.layout) or [], 1)} if slide.layout in ctx["own"] else {
        **{s: s for s in slots}, **({"title": titled} if titled else {}), **({"body": rest[0]} if len(rest) == 1 else {}), **({"left": rest[0], "right": rest[1]} if layout == "two-col" else {})}
    title_slide = layout == "title" or slide.layout in ctx["own"] and mine == "title"
    placed, behind, front, files, taken = [], [], [], {}, set()
    ends = {end.rpartition(":")[0] for b in slide.boxes if b.kind == "line" for end in (b.from_on, b.to_on) if end} | {c.on for c in slide.comments if c.on}
    ends |= {x for e in slide.events for x in [e.thing] + [a.thing for a in e.actions] if x}  # (and the slide's events)
    named = [b.id for b in slide.boxes if b.id and b.id in ends] + [p.id for b in slide.boxes for p in b.paragraphs if p.id and p.id in ends]
    ctx["joined"] = {x: f"{ctx['ids'][slide.id]}--{k}" for k, x in enumerate(dict.fromkeys(named), 1)}  # (a line's ends, comments and the events name these)
    # (With the file's own look, what its master and layout draw (Slide.frame, its footer apart) stands behind the slide's
    # own things, placed by hand: a theme or layout of the format holds no such things.)
    # Each is named FROM_MASTER (data-name, the Layers list's name), which is how the editor's Use the presentation's
    # theme finds it to take it away again (editor/slidetext.js themeOnly).
    drawn = [type(b)(**{**vars(b), "role": "", "area": "", "step": 0, "id": ""}) for b in slide.frame if b.role != "footer"]
    if drawn and not ctx.get("look"):
        said(0, "What the slide master or a layout draws on every slide (a band, a logo, a line of words) is not carried in a plain import: "
                "import the file again keeping its own look (without --plain) to keep it, or put it on the slides by hand.")
    elif drawn:
        said(0, "What the slide master or a layout draws on every slide (a band, a logo, a line of words) is on each slide, behind its own things: "
                "change it there, since a theme or layout holds no such things.")
    for box in (drawn if ctx.get("look") else []) + slide.boxes:
        area = number.get(box.area) or (titled if box.kind == "title" else number.get("body", "") if box.role and box.kind in TEXT + ("maths", "table") else "")
        if area in taken and slide.layout in ctx["own"]:  # (a second placeholder in an area of the file's own layout: at its own place)
            area = ""
        taken.add(area)
        made = thing(box, n, ctx, files, said, ("h1" if title_slide else "h2") if box.kind == "title" and area else None)
        if made is None:
            continue
        lines, may = made
        lines = attr(lines, "data-name", FROM_MASTER) if any(box is b for b in drawn) else lines
        lines = attr(lines, "data-hidden", "") if box.hidden else lines
        lines = [re.sub(r"^<([\w-]+)", lambda m: f'<{m[1]} id="{ctx["joined"][box.id]}"', lines[0], count=1), *lines[1:]] if box.id in ctx["joined"] else lines  # (first, as the editor writes it)
        kind = type_of(box, lines)
        if area and may:
            placed.append((area, wrapped(lines, kind), (box.y, box.x), box.step))
        else:
            placed_already = "position:absolute" in lines[0]  # (a shape or a line has its box already)
            # (PowerPoint's sound is an icon; a player needs room, and its height said: a placed <audio> with none is drawn 0 px tall in Chromium)
            box = type(box)(**{**vars(box), "w": max(box.w, 300 / ctx["scale"]), "h": 54 / ctx["scale"]}) if box.kind == "audio" else box
            lines = lines if placed_already else by_hand(lines, box, ctx, height=lines[0].startswith(("<img", "<video", "<audio", "<youtube-video", "<figure", "<table")) or 'data-fit="fixed"' in lines[0] or 'data-fit="shrink"' in lines[0] or "data-direction=" in lines[0])
            (front if placed else behind).append((wrapped(lines, kind), box.step, box))
    placed.sort(key=lambda p: (p[0] != titled, 0 if slide.layout in ctx["own"] else slots.index(p[0]), p[2]))  # (the areas in the built-in layout's order)
    group = f"{EL} {PREFIX}group"
    order = [(lines, s) for lines, s, _ in grouped(behind, group)] + [(p[1], p[3]) for p in placed] + [(lines, s) for lines, s, _ in grouped(front, group)]
    order = [clicked(lines, s) for lines, s in order]
    notes = []
    for kind, paragraphs in (("lecture-notes", slide.slide_notes), ("notes", slide.notes)):
        notes += [f'<aside class="{kind}">', *(f"  <p>{runs_html(p.runs, ctx)}</p>" for p in paragraphs), "</aside>"] if paragraphs else []
    notes += events_aside(slide, n, ctx, said)
    lines = [line for el in order for line in el] + notes
    back = slide.background
    if isinstance(back, str) and back.startswith("#"):
        back = f' data-background-color="{back}"'
    elif back and getattr(back, "data", b""):
        back = f' data-background-image="{html.escape(file_of(back, files, "background.png"))}"' + (' data-background-size="contain"' if slide.fit == "contain" else "")
        if slide.veil:  # (Darken and Lighten are the theme's Dark and White backgrounds; another colour its own)
            back += f' data-background-opacity="{round(1 - slide.veil, 2):g}"' + (f' data-background-color="{slide.ground}"' if model.HEX.fullmatch(slide.ground or "") and slide.ground not in VEILS else "")
    else:
        back = ""
    usual, own = ctx.get("footer") or {}, {k: v for k, v in slide.footer.items() if v.strip()}
    if usual and own != usual:  # (the presentation's footer otherwise on this slide: none, or its own words per slot)
        back += ' data-footer="none"' if not own else "".join(f' data-footer-{k}="{html.escape(own.get(k, ""))}"' for k in ("left", "center", "right") if own.get(k, "") != usual.get(k, ""))
    # Its name (data-name, beside its id: docs/PLAN-0.5.md, a slide's name) where the file gives one its heading does not
    # show already; a slide whose heading says it gets none, its heading standing for it.
    heading = next((" ".join(" ".join("".join(r.text for r in p.runs).split()) for p in b.paragraphs) for b in slide.boxes if b.kind == "title"), "")
    veiled = VEILS.get(slide.ground, "") if slide.veil and isinstance(slide.background, model.Media) else ""
    named = " ".join(filter(None, ("" if layout == "plain" else layout, veiled)))
    text = f'<section id="{ctx["ids"][slide.id]}"' + (f' class="{named}"' if named else "") + back + ">\n" + "".join(f"  {line}\n" for line in lines) + "</section>\n"
    if slide.name and slide.name != heading:
        text = deck.with_name(text, slide.name)
    areas_of = [p[0] for p in placed]
    text = areas.rewrite(text, ctx["layouts"], lambda name, data, things: (areas_of if len(things) == len(areas_of) else areas.assign(name, data, things), None))[0]
    steps = [int(s) for s in re.findall(r' data-deck-step="(\d+)"', text)]  # (reveal.js shows fragments in the file's order, one a click: an index only where that is not the clicks')
    plain = steps == sorted(steps) and len(set(steps)) == len(steps)
    if slide.comments:  # (beside slide.html, as the editor keeps them: format SPEC, Comments)
        files["comments.json"] = (json.dumps({"comments": [comment_json(c, k, ctx) for k, c in enumerate(slide.comments, 1)]}, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    return re.sub(r' data-deck-step="(\d+)"', "" if plain else r' data-fragment-index="\1"', text), files


def events_aside(slide, n, ctx, said):
    """The slide's events as its list's lines (format/SPEC.md, Events), each thing by the id written on it; an action
    or a trigger on a thing the slide does not have is left out."""
    if not slide.events:
        return []
    ev, lines, lost = deck.eventlist(), [], False
    for e in slide.events:
        acts = [a for a in e.actions if not a.thing or a.thing in ctx["joined"]]
        lost = lost or len(acts) < len(e.actions) or bool(e.thing and e.thing not in ctx["joined"])
        if not acts or (e.thing and e.thing not in ctx["joined"]):
            continue
        mapped = model.Event(e.trigger, ctx["joined"].get(e.thing, ""), e.time, e.condition, [model.Action(a.verb, ctx["joined"].get(a.thing, ""), a.effect, a.time, a.text) for a in acts], e.text)
        lines.append(ev.line_of(model.line_of(mapped, ev.ACTIONS)))
    if lost:
        said(n, "An event on a thing the slide no longer has is left out.")
    return ev.aside_of(lines, "").split("\n") if lines else []


def comment_json(c, k, ctx):
    """A model.Comment as an entry of comments.json: on the id its thing was given (ctx["joined"]), its area in the file's px."""
    out = {"id": f"c{k}", "on": ctx["joined"].get(c.on, ""), "area": [round(v * ctx["scale"], 1) for v in c.area] if c.area else None, "marks": c.marks,
           "text": c.text, "kind": c.kind if c.kind == "todo" else None, "resolved": c.resolved or None, "answer": c.answer, "by": c.by, "made": c.made}
    return {key: value for key, value in out.items() if value}


def clicked(lines, step):
    """The element's lines appearing on click `step` (0: shown from the start), a fragment whose click slide_html settles."""
    if not step:
        return lines
    return attr(lines if ' class="fragment' in lines[0].split(">")[0] else attr(lines, "class", "fragment"), "data-deck-step", str(step))


def grouped(things, group, depth=0):
    """Things placed by hand [(lines, click, box), …] with each run of a group's members (Box.group) in one group as the
    format has it, <div class="el el-group"> (`group`: its class): the group placed at its members' outer box, theirs
    counted from its corner, their clicks their own; a group inside a group (model.groups_of) a group among the outer one's members."""
    runs = []
    for lines, step, box in things:
        path = model.groups_of(box)
        key = tuple(path[:depth + 1]) if len(path) > depth else None
        if key and runs and runs[-1][0] == key:
            runs[-1][1].append((lines, step, box))
        else:
            runs.append((key, [(lines, step, box)]))
    made = []
    for key, members in runs:
        if len(members) < 2:
            made.append(members[0])
            continue
        members = grouped(members, group, depth + 1)  # (its own groups first)
        at = [{k: float(v) for k, v in re.findall(r"(left|top|width|height):(-?[\d.]+)px", lines[0])} for lines, _, _ in members]
        # (a text box growing with its words has no height: about a line, 60 px)
        x, y, w, h = model.outer((a.get("left", 0), a.get("top", 0), a.get("width", 0), a.get("height", 60)) for a in at)
        moved = lambda m: f"left:{float(m[1]) - x:g}px; top:{float(m[2]) - y:g}px"  # noqa: E731
        inner = [clicked([re.sub(r"left:(-?[\d.]+)px; top:(-?[\d.]+)px", moved, lines[0], count=1), *lines[1:]], step) for lines, step, _ in members]
        made.append(([f'<div class="{group}" style="position:absolute; left:{x:g}px; top:{y:g}px; width:{w:g}px; height:{h:g}px">', *("  " + line for ml in inner for line in ml), "</div>"], 0, members[0][2]))
    return made


def outline_of(pres, slide_ids):
    """The outline: the slides by id, the hidden ones hidden, each in the section it starts or follows."""
    starts = {s.start: s.title for s in pres.sections}
    out, inside = [], False
    for i, slide in enumerate(pres.slides):
        if i in starts:
            out.append({"section": starts[i] or "Section", "items": []})
            inside = True
        item = {"slide": slide_ids[i], **({"hidden": True} if slide.hidden else {})}
        (out[-1]["items"] if inside else out).append(item)
    return out


def bibliography(paths):
    """The .bib files' entries as one file's text, a later file's entry winning over an earlier's of the same key (as a
    presentation's own over the library's); the open library's own references.bib left out (its slides read it anyway)."""
    mine, entries = os.path.realpath(os.path.join(deck.HOME, "references.bib")), {}
    for path in paths:
        if not os.path.isfile(path) or os.path.realpath(path) == mine:
            continue
        with open(path, encoding="utf-8", errors="replace") as f:
            text = f.read()
        for piece in re.split(r"(?m)^(?=\s*@)", text):
            found = re.match(r"\s*@(\w+)\s*[{(]\s*([^,\s]*)", piece)
            if found:  # (an entry by its key; @string, @preamble and @comment each one of their own)
                entries[found[2] if found[1].lower() not in ("string", "preamble", "comment") else f"{found[1]}:{len(entries)}"] = piece.strip()
    return "\n\n".join(entries.values()) + "\n" if entries else ""


def sized(n):
    """A number of bytes in plain words: MB, or kB below a tenth of one."""
    return f"{n / 1e6:.1f} MB" if n >= 1e5 else f"{max(1, round(n / 1e3))} kB"


def copies(pres, stored):
    """Said once per picture (or video, sound) whose same bytes went into several slides' folders [(name, size, [slide
    numbers], how many of the extra copies are clones)]: each slide keeps its own copy, as a slide is a folder of its own,
    and what the extra copies take: nothing now where they are clones (deck.copy_file) sharing the first's storage."""
    for name, size, slides, clones in stored:
        if len(slides) < 2:
            continue
        what = "picture" if common.type_of(name).startswith("image/") else "video" if common.type_of(name).startswith("video/") else "sound" if common.type_of(name).startswith("audio/") else "file"
        where = ", ".join(str(s) for s in slides[:-1]) + " and " + str(slides[-1])
        extra = len(slides) - 1
        said = f"The same {what}, {name} ({sized(size)}), is in the folders of slides {where}: each slide keeps a copy of its own, as a slide is a folder of its own"
        if clones >= extra:
            said += (f"; on this disk the copies share their storage, so the {extra} extra cop{'y takes' if extra == 1 else 'ies take'} no room now "
                     "(a copy takes its own once it is changed).")
        elif clones:
            said += f", so the {extra - clones} extra cop{'y' if extra - clones == 1 else 'ies'} not sharing storage on this disk take{'s' * (extra - clones == 1)} {sized((extra - clones) * size)}."
        else:
            said += f", so the {extra} extra cop{'y takes' if extra == 1 else 'ies take'} {sized(extra * size)}."
        pres.said(0, said)


def write(pres, wanted=None, look=False):
    """Writes the presentation into the open library; returns (its name, the folders and files written). `look`: the
    file's own look as the theme (its colours and text sizes too) and layouts of the library (theme_of)."""
    base = deck.name_words(wanted or pres.name) or "imported"
    name = deck.numbered(base, lambda n: f"{base}-{n}", lambda c: any(os.path.exists(os.path.join(deck.HOME, f, c)) for f in ("slides", "presentations")))
    taken = set(deck.index(repair=False)["ids"]) | set(deck.presentation_index()["ids"])
    fresh = {}
    for slide in pres.slides:
        fresh[slide.id] = ids.fresh(taken)
        taken.add(fresh[slide.id])
    # The file's own size (deck.size_for: 16:9, 4:3, 16:10 or A4 where its proportions are one of them, else a size of
    # its own of its width and height, PowerPoint's at 96 px an inch), its slides scaled to it once (720 high); a file
    # beyond a size of one's own's bounds is drawn in the tool's nearest, centred, and said.
    size = deck.size_for(*(pres.px or (pres.width, pres.height)))
    same = size is not None
    size = size or deck.nearest_size(pres.width, pres.height)[0]
    _, wide, high = deck.slide_size(size)
    scale = min(wide / pres.width, high / pres.height)
    ctx = {"scale": scale, "dx": (wide - pres.width * scale) / 2, "dy": (high - pres.height * scale) / 2, "ids": fresh, "across": deck.SIDE / wide,
           "kinds": {key: getattr(layout, "kind", "") for key, layout in pres.layouts.items()}, "areas": {key: layout.areas for key, layout in pres.layouts.items()}, "fonts": dict(pres.theme.fonts), "look": look}
    if not same:
        w, h = pres.px or (pres.width, pres.height)
        pres.said(0, f"The slides were {w / 96:.3g} × {h / 96:.3g} inches, beyond what a slide may be here (each side 1 to 56 inches, the longer "
                  f"at most {deck.CUSTOM['ratio']} times the shorter); they are {deck.size_words(size)} now, with what was on them centred.")
    footers = [tuple(sorted((k, v) for k, v in s.footer.items() if v.strip())) for s in pres.slides]
    footers = [f for f in footers if f]
    ctx["footer"] = dict(max(footers, key=footers.count)) if footers else {}  # (the footer most slides have: the presentation's)
    base = "generic-dark" if pres.theme.dark else "generic"
    theme, ctx["own"], theme_files = theme_of(pres, name, base, ctx, look)
    if pres.theme.colours and not look:  # (with `look` they are the theme's, and theme_of says so)
        pres.said(0, f"The original theme's colours are not carried: the presentation has the {base} theme's"
                  + (f", in a theme of its own ({theme}) with the original's fonts." if theme != base else "."))
    ctx["layouts"] = areas.load_layouts(deck.HOME)  # (after theme_of: the file's own layouts too)
    ctx["spacing"], ctx["sizes"] = themes.spacing(theme), themes.text_sizes(theme)  # (how the theme spaces text and how large: what themed() leaves out)
    ctx["marks"], ctx["palette"] = themes.mark_colour(theme), themes.palette_of(themes.effective(theme))  # (the colour it draws list marks in: mark_style)
    folders, stored = [], {}
    first, cloned = {}, {}  # (a file's content's sha256 -> where it was first written, and how many later copies of it are clones: deck.copy_file)
    for n, slide in enumerate(pres.slides, 1):
        text, files = slide_html(slide, n, ctx, pres.said)
        for file, data in files.items():  # (the same bytes in several slides' folders: copies(), said once)
            if file != "comments.json":
                stored.setdefault(hashlib.sha256(data).digest(), (file, len(data), []))[2].append(n)
        # Each slide in the folder of its id (format SPEC §1); its name, where the file gives one, is data-name (slide_html).
        key = deck.id_folder(name, ctx["ids"][slide.id])
        folder = deck.slug_of(key)
        folders.append(f"slides/{name}/{folder}")
        os.makedirs(os.path.join(deck.slides_dir(), name, folder))
        deck.write_slide(key, text)
        for file, data in files.items():
            path, key = os.path.join(deck.slides_dir(), name, folder, file), hashlib.sha256(data).digest()
            if key in first:  # (each slide keeps a file of its own; on a disk that clones, they share their blocks)
                if deck.copy_file(first[key], path):
                    cloned[key] = cloned.get(key, 0) + 1
                    pres.meta["shared bytes"] = pres.meta.get("shared bytes", 0) + len(data)  # (room the clones take no more of: grown() counts it once)
                continue
            first[key] = path
            with open(path, "wb") as f:
                f.write(data)
    copies(pres, [(*entry, cloned.get(key, 0)) for key, entry in stored.items()])
    for font in ctx.get("other fonts", []):
        pres.said(0, f"Text in {font} is in the theme's font: {font} is neither installed here nor in the library's fonts folder.")
    manifest = {"id": ids.fresh(taken), "title": pres.title or deck.humanise(name), "meta": {"date": "auto"}, "theme": {"name": theme},
                **({"size": size} if size != "16:9" else {}), "outline": outline_of(pres, [fresh[s.id] for s in pres.slides])} | ({"footer": ctx["footer"]} if ctx["footer"] else {}) | ({"header": False} if pres.header is False else {})
    shown = {k: v for k, v in (pres.meta.get("references") or {}).items() if k in ("style", "show", "order", "title") and isinstance(v, str) and v}
    manifest.update({"references": shown} if shown else {})
    target = os.path.join(deck.presentations_dir(), name)
    libraries._write_presentation(os.path.join(target, deck.PRES_FILE), manifest)
    works = bibliography(pres.meta.get("bibliography") or [])
    if works:
        with open(os.path.join(target, "references.bib"), "w", encoding="utf-8", newline="\n") as f:
            f.write(works)
    report = [f"# {manifest['title']}: what was not carried", "", f"{len(pres.slides)} slide{'s' * (len(pres.slides) != 1)}, in slides/{name}/. Each line below names something "
              "the original had that is not on the imported slide, or is there in a simpler form: change it by hand where you need it."]
    for n in sorted({n for n, _ in pres.simplified}):
        report += ["", "## The whole presentation" if n == 0 else f"## Slide {n} ({folders[n - 1]})" if n <= len(folders) else f"## Slide {n}", ""]
        report += [f"- {sentence}" for m, sentence in pres.simplified if m == n]
    with open(os.path.join(target, REPORT), "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(report + ([] if pres.simplified else ["", "Everything was carried."])) + "\n")
    deck._INDEX["at"] = deck._PRES["at"] = 0.0
    # (The theme's folder, and each layout's own file: layouts/ holds the library's others too.)
    return name, [os.path.join(deck.slides_dir(), name), target, *dict.fromkeys(p if p.endswith(".json") and os.path.basename(os.path.dirname(p)) == "layouts"
                                                                                else os.path.dirname(p) for p in theme_files)]
