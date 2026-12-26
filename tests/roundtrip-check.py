#!/usr/bin/env python3
"""The round trip through PowerPoint, measured on the neutral model alone (item D of docs/archive/PLAN-0.4.md): how much of
each sample comes back, per category, as a table; it fails only when a number falls below its floor.

- Ours → PowerPoint → ours: the tutorial, the pitch and convert-out-check's presentation of every kind; model A from
  deck_in.read, a .pptx from pptx_out, model B from pptx_in. One talk ("spaced") on to the slide.html deck_out writes
  (spacing_back): text in the theme's spacing comes back with none written.
- PowerPoint → ours → PowerPoint: pptx_samples' two files and tests/convert/'s (convert_samples.PPTX: as PowerPoint,
  a firm's template, Google Slides and an older PowerPoint write theirs); model A from pptx_in, a scratch library from
  deck_out, model B from deck_in, then a .pptx again from pptx_out and model C from pptx_in (A against B, and A
  against C). tests/convert/'s go again with their own look kept (deck_out.write(look=True), ./slide import's default for a PowerPoint file):
  a theme and layouts of the library made from the file, valid in the format; its places are its layouts'.
- Beamer → ours → Beamer: tests/convert/'s Beamer files (convert_samples.TEX) the same way, through beamer_in and
  beamer_out. tests/convert/ is checked to hold what convert_samples.py makes: the same parts and uncompressed contents,
  a picture's same pixels (held(): the compressed bytes depend on the Python's zlib).
- Ours → ours: the presentation of every kind through deck_out into the same library and read again (what our own
  writer keeps), the library still valid in the format and the cited works' .bib beside the written presentation.
- Format 2.0 (format_two): the same talks migrated into a library at 2.0 read as the same things, and ours → ours,
  PowerPoint → ours and Beamer → ours there keep each thing's type, in wrappers valid at 2.0. The "rows" talk: a table's
  uneven row heights and a slide's name with no heading (PowerPoint's title off the slide) both ways.
- Fonts: the theme's heading and body fonts and a run's own font (theme fonts, run fonts), in every trip above and in
  pptx_samples' "Lettered" (a theme in Cambria and Arial, runs in the heading's font and one of their own); a font of the
  library's own (KaTeX_Main) PowerPoint → ours → PowerPoint, inside the file again and named on reading it (fonts_inside);
  a font picked for some words in the editor (a span's font-family) ours → PowerPoint → ours down to the slide.html (manual_font).

compare(A, B) counts, per category, how many of A's things are found again in B (CATEGORIES says how each is told).
Places: a box is kept when its left, top and width (and height, for what is not text) are within TOLERANCE px of the
slide. The tables go to the screen and to out/roundtrip/latest.json and latest.md (git-ignored); the floors are
tests/roundtrip-floors.json, and --update raises each category's to today's number (the total is today's, over every
category; it is held over the categories it was made of, so a new category has a floor of its own). Plain Python.

usage: roundtrip-check.py [--update] [FOLDER]   (the temporary folder is made in FOLDER when given)
"""
import argparse
import json
import os
import re
import sys
import shutil
import tempfile
import zipfile
import zlib
from collections import Counter

sys.dont_write_bytecode = True
ARGS = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
ARGS.add_argument("--update", action="store_true", help="raise the floors to today's numbers")
ARGS.add_argument("--why", nargs="?", type=int, const=4, default=0, metavar="N", help="name N (4) of the things lost in each category, from the two models")
ARGS.add_argument("folder", nargs="?", help="make the temporary folder in this one")
ARGS = ARGS.parse_args()
scratch = tempfile.mkdtemp(prefix="slide-deck-roundtrip-", dir=ARGS.folder)
for key, value in (("XDG_CONFIG_HOME", "config"), ("XDG_DATA_HOME", "data"), ("SLIDE_DECK_HOME", "examples")):
    os.environ[key] = os.path.join(scratch, value)
os.environ["SLIDE_DECK_CONFIG_DIR"] = os.path.join(scratch, "config", "slide-deck")
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import convert_samples  # noqa: E402  (the sample files of tests/convert/)
import deck  # noqa: E402
import fixture  # noqa: E402
import kinds_sample  # noqa: E402
import pptx_samples  # noqa: E402
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
from convert import beamer_in, beamer_out, deck_in, deck_out, model, omml, pptx_in, pptx_out  # noqa: E402

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate  # noqa: E402

SAMPLES = convert_samples.FOLDER  # tests/convert/: PowerPoint files as other apps write them, Beamer files with their pictures
FLOORS = os.path.join(deck.ROOT, "tests", "roundtrip-floors.json")
OUT = os.path.join(deck.ROOT, "out", "roundtrip")
TOLERANCE = 4
TEXT = ("title", "body", "text", "maths")
LOOKS = ("bold", "italic", "underline", "strike", "caps", "colour", "size", "link")
CATEGORIES = {  # name: what one of A's things is, and when it is found again in B
    "slides": "a slide: B has one at the same place in the order with most of its words",
    "titles": "a slide's title: B's slide there has the same title",
    "words": "a word of a slide's text (boxes, shapes, tables): in B's slide as often",
    "paragraphs": "a paragraph: one with its words in B has its level and list kind",
    **{f"run {k}": f"a run with {k} set, outside titles: B has a run of its words with the same {k}" for k in LOOKS},
    "pictures": "a picture: B's slide has one with the same bytes",
    "places": f"a box: its partner in B within {TOLERANCE} px (left, top, width; height too but for text and tables)",
    "table cells": "a cell (not covered): the same text and spans at its row and column",
    "shape kinds": "a shape: its partner is a shape of the same kind",
    "shape fills": "a shape not filled with a picture: the same fill (a role as the theme's colour)",
    "shape outlines": "a shape: the same outline colour",
    "shape words": "a shape whose words look different in part: its partner's words each bold, italic, underlined, struck through, coloured (apart from the most) and linked as they are",
    "line ends": f"a line: both ends within {TOLERANCE} px",
    "line heads": "a line: the same arrowheads",
    "code": "code: its partner is code with the same text",
    "maths": "an equation: its partner holds the same TeX",
    "equations": "an equation in a slide's text (\\( \\), \\[ \\]): B's slide has one of the same kind and TeX (tex_key); its words are not words",
    "notes": "a word of the speaker notes: in B's as often",
    "slide notes": "a word of the slide notes: in B's as often",
    "sections": "a section: B has one of that name starting at the same slide",
    "hidden": "a slide: hidden in B as in A",
    "backgrounds": "a slide's own background: the same colour or picture",
    "steps": "a thing that appears on a click: its partner appears on the same click",
    "media": "a video or sound: its partner plays the same file or address, with the slide and again as it does",
    "paragraph steps": "a paragraph that appears on a click of its own: B's paragraph of its words appears on the same click (its own or its box's)",
    "list starts": "a numbered list starting at a number of its own: B's paragraph of its words starts there",
    "list marks": "a list item with a mark of its own (a bullet, none, letters): B's paragraph of its words has the same",
    "mark colours": "a list item's mark's colour as drawn (a role through the theme): B's paragraph of its words has the same",
    "citations": "a citation: B has a run citing the same works and page",
    "table columns": "a table with columns of their own widths: its partner's within 1 % of the table each",
    "table looks": "a table: its partner has the same look (the theme's or plain) and, in the theme's, the same bands",
    "row heights": "a table whose rows have heights of their own, uneven: its partner's rows the same shares of its height, within 1 % each",
    "names": "a slide with a name of its own that no heading on it shows: B's slide has the same name",
    "cell borders":"a cell with a border of its own (all round or on some sides): on each of those sides the same colour, width (within 0.5 px) and dash",
    "groups": "a thing in a group: its partner is in a group with the partners of the same things",
    "groups in groups": "a thing in a group inside a group: its partner as deep, with the partners of the same things at each depth",
    "gradients": "a shape filled with a gradient: its partner's with the same colours at the same places (within 1 %), the same way (within 1°) or from the middle",
    "shadows": "a shape, picture or text box with a shadow: its partner's as far (within 1 px), as blurred, the same colour and as opaque (within 2 %)",
    "freeform shapes": "a freeform shape (data-path): its partner's outline the same commands, each point within 0.5 % of its box",
    "soft edges":"a shape, picture or text box with soft edges: its partner's as wide (within 1 px)",
    "picture fills": "a shape filled with a picture: its partner is filled with the same bytes",
    "attachments": "a line's end attached to a thing: its partner's end attached to that thing's partner on the same side",
    "padding": "a text box placed by hand: its partner's padding within 2 px or a quarter",
    "shrink to fit": "a text box placed by hand whose text shrinks to fit it, or a title or body that does (its own look kept): its partner's does too",
    "blocks": "a titled block: its partner is a block of the same kind with the same title",
    "comments": "a slide's comment: its partner has the same words, kind, resolution, answer and author, on the thing's partner",
    "cross references": "a cross reference: a run linking the same slide, showing its number or title, with the same words",
    "contents": "a contents list: its partner is one too, marking the slide's section as it does, listing the same sections",
    "section bar": "a presentation with sections: B shows the section at the top of its slides as A does (where B's format says)",
    "text sizes":"a text box placed by hand: its partner's text size within 3 %",
    "posters": "a video with a still picture: its partner's is the same bytes",
    "theme fonts": "the theme's heading or body font: B's theme names the same family for it",
    "run fonts": "a run with a font of its own, outside titles: B has a run of its words drawn in the same family (a role through its theme)",
    "events": "an event of a slide's events list: B's event at its place has the same trigger, time and actions (verbs, effects, times), on its things' partners",
    "picture corners": "a picture: its partner's corners within 1 px (0 square)",
    "spacing": "a paragraph with spacing of its own (line, before, after, indent, first line): B's paragraph of its words has the same, within 1 px (lines within 0.05)",
    "text directions": "a text box whose lines are turned or vertical, or in columns: its partner runs the same way in as many columns",
    "charts": "a chart: its partner is a chart of the same kind, title, axes' labels, categories and numbers",
}
SPACING = ("line", "indent", "first")  # (a paragraph's own spacing that is 0 when the theme's; before and after are None then)


# ---------------------------------------------------------------- the samples
def kinds(work):
    """The presentation of every kind ("kinds", tests/kinds_sample.py, as convert-out-check writes it) into the copy,
    and "events", a slide of events (format/SPEC.md, Events)."""
    kinds_sample.write(work)
    folder = os.path.join(work, "slides", "kinds", "kinds-events")
    os.makedirs(folder)
    with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
        f.write(EVENTS)
    with open(os.path.join(folder, "sound.mp3"), "wb") as f:
        f.write(b"ID3")
    os.makedirs(os.path.join(work, "presentations", "events"))
    with open(os.path.join(work, "presentations", "events", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "events-talk", "title": "Events", "theme": {"name": "generic"}, "outline": [{"slide": "kinds-events"}]}, f)
    folder = os.path.join(work, "slides", "kinds", "kinds-presenter")
    os.makedirs(folder)
    with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
        f.write(PRESENTER)
    folder = os.path.join(work, "slides", "kinds", "kinds-speaker-only")
    os.makedirs(folder)
    with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
        f.write(SPEAKER_ONLY)
    os.makedirs(os.path.join(work, "presentations", "presenter"))
    with open(os.path.join(work, "presentations", "presenter", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "presenter-talk", "title": "Presenter", "theme": {"name": "generic"}, "outline": [{"slide": "kinds-presenter"}, {"slide": "kinds-speaker-only"}]}, f)
    folder = os.path.join(work, "slides", "kinds", "kinds-turned")
    os.makedirs(folder)
    with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
        f.write(TURNED)
    os.makedirs(os.path.join(work, "presentations", "turned"))
    with open(os.path.join(work, "presentations", "turned", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "turned-talk", "title": "Turned", "theme": {"name": "generic"}, "outline": [{"slide": "kinds-turned"}]}, f)
    folder = os.path.join(work, "slides", "kinds", "kinds-spaced")
    os.makedirs(folder)
    with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
        f.write(SPACED)
    os.makedirs(os.path.join(work, "presentations", "spaced"))
    with open(os.path.join(work, "presentations", "spaced", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "spaced-talk", "title": "Spaced", "theme": {"name": "generic"}, "outline": [{"slide": "kinds-spaced"}]}, f)
    folder = os.path.join(work, "slides", "kinds", "kinds-charts")
    os.makedirs(folder)
    with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
        f.write(CHARTS)
    os.makedirs(os.path.join(work, "presentations", "charts"))
    with open(os.path.join(work, "presentations", "charts", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "charts-talk", "title": "Charts", "theme": {"name": "generic"}, "outline": [{"slide": "kinds-charts"}]}, f)
    for key, text in (("rows", ROWS), ("named", NAMED)):
        os.makedirs(os.path.join(work, "slides", "kinds", "kinds-" + key))
        with open(os.path.join(work, "slides", "kinds", "kinds-" + key, "slide.html"), "w", encoding="utf-8") as f:
            f.write(text)
    os.makedirs(os.path.join(work, "presentations", "rows"))
    with open(os.path.join(work, "presentations", "rows", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "rows-talk", "title": "Rows", "theme": {"name": "generic"}, "outline": [{"slide": "kinds-rows"}, {"slide": "kinds-named"}]}, f)
    folder = os.path.join(work, "slides", "kinds", "kinds-manual-font")
    os.makedirs(folder)
    with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
        f.write("<section id=\"kinds-manual-font\">\n  <div class=\"el el-text\"><h2>Manual font</h2></div>\n  <div class=\"el el-text\"><p>Plain words and <span style=\"font-family:'Carlito'\">picked words</span> again.</p></div>\n</section>\n")
    os.makedirs(os.path.join(work, "presentations", "manual-font"))
    with open(os.path.join(work, "presentations", "manual-font", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "manual-font", "title": "Manual font", "theme": {"name": "generic"}, "outline": [{"slide": "kinds-manual-font"}]}, f)


def chart(kind, title, style, x="", y=""):
    """A chart of the format's (format/SPEC.md, Charts): three categories, two series, an empty cell."""
    return (f'  <div class="el el-chart" style="{style}">\n    <figure class="chart" data-chart="{kind}"' + f' data-x="{x}"' * bool(x) + f' data-y="{y}"' * bool(y) + '>\n'
            f'      <figcaption>{title}</figcaption>\n      <table>\n        <tr><th></th><th>North</th><th>South</th></tr>\n'
            '        <tr><th>2024</th><td>12</td><td>7</td></tr>\n        <tr><th>2025</th><td>15.5</td><td></td></tr>\n        <tr><th>2026</th><td>21</td><td>11</td></tr>\n'
            '      </table>\n    </figure>\n  </div>\n')


# Text in the theme's spacing (a body, a text box of two paragraphs, a list placed by hand) and one paragraph with a line
# height of its own: spacing_back().
SPACED = ('<section id="kinds-spaced">\n'
          '  <div class="el el-text"><h2>Spaced</h2></div>\n'
          '  <div class="el el-text"><p>A body in the theme\'s spacing</p></div>\n'
          '  <div class="el el-text" style="position:absolute; left:100px; top:300px; width:500px">\n'
          '    <p>One paragraph of a text box</p>\n'
          '    <p>And the next one</p>\n'
          '  </div>\n'
          '  <div class="el el-text" style="position:absolute; left:700px; top:300px; width:400px">\n'
          '    <ul>\n'
          '      <li>An item</li>\n'
          '      <li>Another item</li>\n'
          '    </ul>\n'
          '  </div>\n'
          '  <div class="el el-text" style="position:absolute; left:100px; top:550px; width:500px"><p style="line-height:1.6">Lines of its own</p></div>\n'
          '</section>\n')


# Each kind of chart, placed by hand.
CHARTS = ('<section id="kinds-charts">\n  <div class="el el-text"><h2>Charts</h2></div>\n'
          + chart("bar", "Bars", "position:absolute; left:60px; top:150px; width:560px; height:260px", "Year", "Students")
          + chart("stacked", "Stacked", "position:absolute; left:660px; top:150px; width:560px; height:260px")
          + chart("line", "Lines", "position:absolute; left:60px; top:430px; width:560px; height:260px", "Year")
          + '  <div class="el el-chart" style="position:absolute; left:660px; top:430px; width:560px; height:260px">\n    <figure class="chart" data-chart="pie">\n'
          '      <figcaption>Pie</figcaption>\n'
          '      <table>\n        <tr><th></th><th>People</th></tr>\n        <tr><th>Town</th><td>50</td></tr>\n        <tr><th>Country</th><td>30</td></tr>\n      </table>\n'
          '    </figure>\n  </div>\n</section>\n')


# A table whose rows have heights of their own, uneven (an export to PowerPoint once wrote them all alike: docs/PLAN-0.5.md,
# step 5), and a slide with a name of its own and no heading (PowerPoint's title, hidden off the slide; docs/PLAN-0.5.md,
# a slide's name, point 6): the talk "rows".
ROWS = ('<section id="kinds-rows">\n'
        '  <div class="el el-text"><h2>Rows of their own heights</h2></div>\n'
        '  <div class="el el-table" style="position:absolute; left:100px; top:200px; width:600px; height:300px">\n'
        '    <table class="deck-table">\n'
        '      <tr style="height:60px"><td>Short</td><td>a</td></tr>\n'
        '      <tr style="height:160px"><td>Tall</td><td>b</td></tr>\n'
        '      <tr style="height:80px"><td>Middle</td><td>c</td></tr>\n'
        '    </table>\n'
        '  </div>\n'
        '</section>\n')
NAMED = ('<section id="kinds-named" data-name="Where we stand">\n'
         '  <div class="el el-text" style="position:absolute; left:100px; top:200px; width:600px"><p>Words with no heading over them</p></div>\n'
         '</section>\n')


# A text box's direction, each of them, and its columns (format/SPEC.md, text boxes).
TURNED = ('<section id="kinds-turned">\n'
          '  <div class="el el-text"><h2>Turned</h2></div>\n'
          '  <div class="el el-text" data-direction="down" data-fit="fixed" style="position:absolute; left:100px; top:150px; width:80px; height:420px">\n'
          '    <p>Turned down</p>\n'
          '  </div>\n'
          '  <div class="el el-text" data-direction="up" data-fit="fixed" style="position:absolute; left:220px; top:150px; width:80px; height:420px">\n'
          '    <p>Turned up</p>\n'
          '  </div>\n'
          '  <div class="el el-text" data-direction="vertical" data-fit="fixed" style="position:absolute; left:340px; top:150px; width:160px; height:420px">\n'
          '    <p>縦書き</p>\n'
          '  </div>\n'
          '  <div class="el el-text" data-direction="stacked" data-fit="fixed" style="position:absolute; left:540px; top:150px; width:120px; height:420px">\n'
          '    <p>ABC</p>\n'
          '  </div>\n'
          '  <div class="el el-text" data-columns="3" style="position:absolute; left:700px; top:150px; width:520px">\n'
          '    <p>Words that run on from one column into the next and the next.</p>\n'
          '  </div>\n'
          '</section>\n')


# Each trigger and action PowerPoint has (on a click, with and after the last one, appear and disappear, play and
# pause, two clicks on a shape: its own sequence, a trigger), a list's item, and a highlight it has not (a stand-in there).
EVENTS = ('<section id="kinds-events">\n'
          '  <div class="el el-text"><h2>Events</h2></div>\n'
          '  <div class="el el-text" id="kinds-events--1" style="position:absolute; left:100px; top:200px; width:400px"><p>First</p></div>\n'
          '  <div class="el el-text" id="kinds-events--2" style="position:absolute; left:100px; top:300px; width:400px"><p>Second</p></div>\n'
          '  <div class="el el-shape" id="kinds-events--3" style="position:absolute; left:700px; top:200px; width:200px; height:100px"><svg class="shape" data-shape="rect" aria-hidden="true"></svg></div>\n'
          '  <div class="el el-audio" id="kinds-events--4" style="position:absolute; left:100px; top:600px; width:300px; height:60px"><audio src="sound.mp3" controls></audio></div>\n'
          '  <div class="el el-text" style="position:absolute; left:700px; top:400px; width:400px">\n'
          '    <ul>\n'
          '      <li>Shown</li>\n'
          '      <li id="kinds-events--5">Later</li>\n'
          '    </ul>\n'
          '  </div>\n'
          '  <aside class="events" hidden>\n'
          '    <p>click: show #kinds-events--1</p>\n'
          '    <p>with: show #kinds-events--3 none</p>\n'
          '    <p>after 1.5s: show #kinds-events--2</p>\n'
          '    <p>click: hide #kinds-events--1 none, show #kinds-events--5</p>\n'
          '    <p>click: play #kinds-events--4</p>\n'
          '    <p>click: pause #kinds-events--4</p>\n'
          '    <p>click: highlight #kinds-events--2</p>\n'
          '    <p>click #kinds-events--3: hide #kinds-events--3</p>\n'
          '    <p>click #kinds-events--3: highlight #kinds-events--1</p>\n'
          '  </aside>\n'
          '</section>\n')


# Events only for the Presenter view (Benjamin, 2026-12-08: they stay out of PowerPoint and Beamer, counted once): a
# click of its own, with an event following it, and the slide opening; a thing only they show.
PRESENTER = ('<section id="kinds-presenter">\n'
             '  <div class="el el-text"><h2>Presenter</h2></div>\n'
             '  <div class="el el-text" id="kinds-presenter--1" style="position:absolute; left:100px; top:200px; width:400px"><p>Everyone</p></div>\n'
             '  <div class="el el-text" id="kinds-presenter--2" style="position:absolute; left:100px; top:300px; width:400px"><p>Only the speaker</p></div>\n'
             '  <div class="el el-text" id="kinds-presenter--3" style="position:absolute; left:100px; top:400px; width:400px"><p>Later</p></div>\n'
             '  <div class="el el-text" id="kinds-presenter--4" style="position:absolute; left:600px; top:200px; width:500px">\n'
             '    <p>Kept words</p>\n'
             '    <p id="kinds-presenter--5">Speaker words</p>\n'
             '  </div>\n'
             '  <aside class="events" hidden>\n'
             '    <p>click: show #kinds-presenter--1</p>\n'
             '    <p>click if presenter: show #kinds-presenter--2, show #kinds-presenter--5</p>\n'
             '    <p>with: show #kinds-presenter--3</p>\n'
             '    <p>open if presenter: highlight #kinds-presenter--1</p>\n'
             '  </aside>\n'
             '  <aside class="notes">Said only to me</aside>\n'
             '</section>\n')
# A slide for the presenter only (data-export): in a PowerPoint or Beamer file an ordinary slide, left out with --no-presenter.
SPEAKER_ONLY = '<section id="kinds-speaker-only" data-export="presenter-only">\n  <div class="el el-text"><h2>Backstage</h2></div>\n  <div class="el el-text"><p>Only for me</p></div>\n</section>\n'


# ---------------------------------------------------------------- the comparison
def words_of(paragraphs):
    """The words of paragraphs, their equations aside (those are counted as equations: their TeX may be spelt otherwise)."""
    return re.findall(r"\w+", model.EQUATION.sub(" ", " ".join("".join(r.text for r in p.runs) for p in paragraphs)).lower())


def tex_key(tex):
    """An equation's TeX as compared: without spaces, braces, \\left and \\right, \\tfrac and \\dfrac as \\frac, a symbol's
    names as the symbol (\\le and \\leq alike)."""
    tex = re.sub(r"\\([A-Za-z]+)", lambda m: omml.SYMBOLS.get(m[1], m[0]) if len(m[1]) > 1 else m[0], re.sub(r"\\[td]frac", r"\\frac", tex))
    return re.sub(r"\\left|\\right|\\displaystyle|[\s{}]", "", tex)


def squash(text):
    """A run's text as compared: its equations as tex_key has them."""
    return model.EQUATION.sub(lambda m: tex_key(m[0]), text).strip()


def text_of(b):
    """A box's words (its paragraphs, a table's cells, code)."""
    paras = list(b.paragraphs) + [p for row in (b.rows or []) for c in row for p in c.paragraphs]
    return words_of(paras) + (re.findall(r"\w+", b.code.lower()) if b.code else [])


def family(b):
    return "text" if b.kind in TEXT else b.kind


def overlap(a, b):
    ca, cb = Counter(a), Counter(b)
    return sum((ca & cb).values()) / max(1, len(a) + len(b) - sum((ca & cb).values()))


def pair(a_boxes, b_boxes):
    """{index of A's box: B's box}: each of A's boxes with the most alike of B's of the same family (words, file, kind,
    then the nearest), each of B's used once; a box with words only with one that has at least half of them in common,
    a text box without words (an equation of its own) only with one without words, a picture or a medium only with one
    of the same file."""
    out, used = {}, set()
    for i, a in enumerate(a_boxes):
        best, score = None, None
        for j, b in enumerate(b_boxes):
            if j in used or family(a) != family(b) and not ({a.kind, b.kind} <= set(TEXT) | {"code"}):
                continue
            same_file = bool(a.media and b.media and (a.media.data and a.media.data == b.media.data or a.media.url and a.media.url == b.media.url))
            alike = overlap(text_of(a), text_of(b))
            if text_of(a) and alike < 0.5 or a.media and not same_file:
                continue
            if family(a) == "text" and not text_of(a) and text_of(b):
                continue  # (an equation of its own, a box without words: not one with words, a block beside it say)
            s = (alike + (0.5 if a.shape and a.shape == b.shape else 0), -abs(a.x - b.x) - abs(a.y - b.y))
            if score is None or s > score:
                best, score = j, s
        if best is not None:
            out[i] = b_boxes[best]
            used.add(best)
    return out


def show(b):
    """A box in a few words, for --why."""
    return "none" if b is None else f"{b.kind}{'/' + b.shape if b.shape else ''}{'/' + b.role if b.role else ''} at {b.x:.0f},{b.y:.0f} {b.w:.0f}×{b.h:.0f} {' '.join(text_of(b)[:4])!r}"


def hexed(colour, theme):
    """A colour as #rrggbb (a role through the presentation's theme), "" for none said."""
    c = (colour or "").lower()
    return (theme.colours.get(c, "") or "").lower() if c in theme.colours else c


def word_looks(b, theme):
    """A shape's words, each with its look: (word, bold, italic, underline, strike, its colour where not the most's, link)."""
    runs = [r for p in b.paragraphs for r in p.runs]
    colours = Counter(hexed(r.colour, theme) for r in runs for _ in re.findall(r"\w+", r.text))
    most = colours.most_common(1)[0][0] if colours else ""
    return [(w.lower(), r.bold, r.italic, r.underline, r.strike, "" if hexed(r.colour, theme) == most else hexed(r.colour, theme), r.link)
            for r in runs for w in re.findall(r"\w+", r.text)]


def drawn(b):
    """A text box's text size as drawn: the size most of its words are at (a run's own, else the box's)."""
    sizes = [r.size or b.size for p in b.paragraphs for r in p.runs for _ in re.findall(r"\w+", r.text)]
    return max(sizes, key=sizes.count) if sizes else b.size


def equations(slide):
    """The slide's equations as Counter keys: (a line of its own, the TeX without spaces, braces, \\left and \\right)."""
    paras = [p for b in slide.boxes for p in list(b.paragraphs) + [p for row in (b.rows or []) for c in row for p in c.paragraphs]]
    found = (m for p in paras for m in model.EQUATION.finditer("".join(r.text for r in p.runs)))
    return Counter((m[0][:2] != "\\(", tex_key(next(g for g in m.groups() if g is not None))) for m in found)


def typeface(font, theme):
    """The family a run's font is drawn in, in small letters: a role ("heading", "body" …; "" the body) through the theme."""
    named = theme.fonts.get(font or "body", font) if (font or "body") in ("heading", "body", "mono", "serif") else font
    return (named or "").lower()


def runs_of(slide, skip_titles=True):
    return [r for b in slide.boxes if not (skip_titles and b.kind == "title") for p in list(b.paragraphs) + [p for row in (b.rows or []) for c in row for p in c.paragraphs]
            for r in p.runs if r.text.strip()]


def merged(events):
    """Events with each "with the last one" taken into the event before it (one event of two actions and two events,
    the second with the first, are the same: PowerPoint writes both as effects of one click)."""
    out = []
    for e in events:
        if e.trigger == "with" and out:
            out[-1] = model.Event(out[-1].trigger, out[-1].thing, out[-1].time, out[-1].condition, out[-1].actions + e.actions, out[-1].text)
        else:
            out.append(e)
    return out


def compare(A, B, losses=None, kept_look=True):
    """{category: [kept, of]}: how many of A's things are found again in B; `losses` (a list) gets (category, what) for each
    lost; `kept_look`: B keeps A's own look, so list marks' colours and placeholders' shrink to fit are counted (not where B
    draws them in its theme's)."""
    n = {k: [0, 0] for k in CATEGORIES}
    where = [0]

    def count(category, kept, of=1, what=""):
        n[category][0] += kept
        n[category][1] += of
        if losses is not None and kept < of:
            losses.append((category, f"slide {where[0]}: {what() if callable(what) else what}"))
    ids = {a.id: b.id for a, b in zip(A.slides, B.slides)}
    for k, a in enumerate(A.slides):
        b = B.slides[k] if k < len(B.slides) else None
        where[0] = k + 1
        mine = [w for x in a.boxes for w in text_of(x)]
        theirs = [w for x in b.boxes for w in text_of(x)] if b else []
        count("slides", int(b is not None and (overlap(mine, theirs) >= 0.5 or not mine and not theirs)), what=lambda: f"{mine[:8]} / {theirs[:8]}")
        count("hidden", int(b is not None and b.hidden == a.hidden))
        if a.background:
            count("backgrounds", int(b is not None and (hexed(a.background, A.theme) == hexed(b.background, B.theme) if isinstance(a.background, str)
                                                         else not isinstance(b.background, str) and b.background.data == a.background.data)), what=lambda: f"{a.background!s:.60} / {b.background!s:.60}")
        for what, got in (("notes", lambda s: words_of(s.notes)), ("slide notes", lambda s: words_of(s.slide_notes))):
            want = got(a)
            count(what, sum((Counter(want) & Counter(got(b) if b else [])).values()), len(want), what=lambda: f"{len(want)} words, {len(got(b)) if b else 0} in B")
        count("words", sum((Counter(mine) & Counter(theirs)).values()), len(mine), what=lambda: str(list((Counter(mine) - Counter(theirs)).elements())[:8]))
        want, have = equations(a), equations(b) if b else Counter()
        count("equations", sum((want & have).values()), sum(want.values()), what=lambda: f"{list((want - have).elements())[:3]} / {list((have - want).elements())[:3]}")
        title = next((" ".join(words_of(x.paragraphs)) for x in a.boxes if x.kind == "title"), None)
        if title:
            count("titles", int(b is not None and title == next((" ".join(words_of(x.paragraphs)) for x in b.boxes if x.kind == "title"), None)))
        elif a.name:
            count("names", int(b is not None and b.name == a.name), what=lambda: f"{a.name!r} / {b and b.name!r}")
        if b is None:
            for x in a.boxes:
                count("places", 0)
            continue
        paras, clicks = {}, {}
        for x in b.boxes:
            for p in x.paragraphs:
                paras.setdefault(" ".join(words_of([p])), p)
                clicks.setdefault(" ".join(words_of([p])), p.step or x.step)
        for x in a.boxes:
            for p in (x.paragraphs if x.kind != "title" else []):
                key = " ".join(words_of([p]))
                if key:
                    got = paras.get(key)
                    count("paragraphs", int(got is not None and (got.level, got.list) == (p.level, p.list)), what=lambda: f"{key[:40]!r} {(p.level, p.list)} / {(got.level, got.list) if got else None}")
                    if p.step:
                        count("paragraph steps", int(clicks.get(key) == p.step), what=lambda: f"{key[:40]!r} step {p.step} / {clicks.get(key)}")
                    own = {k: getattr(p, k) for k in SPACING if getattr(p, k)} | {k: getattr(p, k) for k in ("before", "after") if getattr(p, k) is not None}
                    if own:
                        count("spacing", int(got is not None and all(getattr(got, k) is not None and abs(getattr(got, k) - v) <= (0.05 if k == "line" else 1) for k, v in own.items())),
                              what=lambda: f"{key[:40]!r} {own} / {got and {k: getattr(got, k) for k in own}}")
                    if p.list and p.mark:
                        count("list marks", int(got is not None and got.mark == p.mark), what=lambda: f"{key[:40]!r} {p.mark!r} / {got and got.mark!r}")
                    if kept_look and p.list and p.mark != "none" and model.HEX.fullmatch(hexed(p.mark_colour, A.theme) or ""):
                        count("mark colours", int(got is not None and hexed(got.mark_colour, B.theme) == hexed(p.mark_colour, A.theme)),
                              what=lambda: f"{key[:40]!r} {p.mark_colour} / {got and got.mark_colour}")
                    if p.list == "number" and p.start != 1:
                        count("list starts", int(got is not None and got.start == p.start), what=lambda: f"{key[:40]!r} from {p.start} / {got and got.start}")
        theirs_runs = runs_of(b, skip_titles=False)
        sized = {id(r): r.size or x.size for x in b.boxes for p in list(x.paragraphs) + [p for row in (x.rows or []) for c in row for p in c.paragraphs] for r in p.runs}
        for r in (r for r in runs_of(a, skip_titles=False) if r.cite):
            count("citations", int(any((t.cite, t.page) == (r.cite, r.page) for t in theirs_runs)), what=lambda: f"{r.cite} {r.page}")
        for r in (r for r in runs_of(a, skip_titles=False) if r.show):
            count("cross references", int(any((t.link, t.show, squash(t.text)) == ("#" + ids.get(r.link[1:], "?"), r.show, squash(r.text)) for t in theirs_runs)),
                  what=lambda: f"{r.link} {r.show} {r.text!r} / {[(t.link, t.show, t.text) for t in theirs_runs if t.show]}")
        for r in runs_of(a):
            for look in LOOKS:
                value = getattr(r, look)
                if not value:
                    continue
                want = squash(r.text)
                found = [t for t in theirs_runs if want in squash(t.text) or squash(t.text) and squash(t.text) in want]
                if look == "colour":
                    ok = any(hexed(t.colour or "text", B.theme) == hexed(value, A.theme) for t in found)  # (none said: the text's colour)
                elif look == "size":  # (the size the run is drawn at: its own, else its box's)
                    ok = any(sized.get(id(t)) and abs(sized[id(t)] - value) <= max(1, value * 0.03) for t in found)
                elif look == "link":
                    ok = any(t.link == ("#" + ids.get(value[1:], "?") if value.startswith("#") else value) for t in found)
                else:
                    ok = any(getattr(t, look) == value for t in found)
                count(f"run {look}", int(ok), what=lambda: f"{want[:30]!r} {value!r} / {[getattr(t, look) for t in found][:3]}")
            if r.font and not r.code:
                want = squash(r.text)
                found = [t for t in theirs_runs if want in squash(t.text) or squash(t.text) and squash(t.text) in want]
                count("run fonts", int(any(typeface(t.font, B.theme) == typeface(r.font, A.theme) for t in found)),
                      what=lambda: f"{want[:30]!r} {r.font!r} / {[t.font for t in found][:3]}")
        partners = pair(a.boxes, b.boxes)
        mate = {x.id: partners[i].id for i, x in enumerate(a.boxes) if x.id and i in partners}  # (A's ids: their partners' in B)
        mate.update({p.id: getattr(paras.get(" ".join(words_of([p]))), "id", "") for x in a.boxes for p in x.paragraphs if p.id})  # (and its paragraphs')
        theirs_events = merged(b.events)
        for k, e in enumerate(merged(a.events)):
            f = theirs_events[k] if k < len(theirs_events) else None
            same = lambda u, v: (u is None) == (v is None) and (u is None or abs(u - v) < 0.01)  # noqa: E731
            count("events", int(f is not None and f.trigger == e.trigger and same(f.time, e.time) and (not e.thing or mate.get(e.thing) == f.thing)
                                and [(x.verb, x.effect, x.text) for x in f.actions] == [(x.verb, x.effect, x.text) for x in e.actions]
                                and all(same(x.time, y.time) and (not x.thing or mate.get(x.thing) == y.thing) for x, y in zip(e.actions, f.actions))),
                  what=lambda: f"{e} / {f}")
        for k, c in enumerate(a.comments):
            d = b.comments[k] if k < len(b.comments) else None
            count("comments", int(d is not None and (d.text, d.kind, d.resolved, d.answer, d.by) == (c.text, c.kind, c.resolved, c.answer, c.by) and d.on == (mate.get(c.on, "?") if c.on else "")),
                  what=lambda: f"{c} / {d}")
        for i, x in enumerate(a.boxes):
            y = partners.get(i)
            near = lambda u, v: abs(u - v) <= TOLERANCE  # noqa: E731
            if x.group:
                fellows = [partners.get(j) for j, z in enumerate(a.boxes) if z.group == x.group]
                count("groups", int(all(f is not None and f.group and f.group == y.group for f in fellows)), what=lambda: f"{show(x)} in {x.group} / {y and y.group}")
            path = model.groups_of(x)
            if len(path) > 1:  # (a group inside a group: at each depth its fellows there are the partner's there)
                yp = model.groups_of(y) if y is not None else []
                count("groups in groups", int(len(yp) == len(path) and all(
                    f is not None and model.groups_of(f)[:d + 1] == yp[:d + 1]
                    for d in range(len(path)) for f in (partners.get(j) for j, z in enumerate(a.boxes) if model.groups_of(z)[:d + 1] == path[:d + 1]))),
                      what=lambda: f"{show(x)} in {x.group} / {y and y.group}")
            for end in ("from_on", "to_on"):
                on = getattr(x, end)
                if on:
                    count("attachments", int(y is not None and getattr(y, end) == f"{mate.get(on.rpartition(':')[0], '?')}:{on.rpartition(':')[2]}"), what=lambda: f"{end} {on} / {y and getattr(y, end)}")
            if x.kind == "text" and not x.role:
                count("padding", int(y is not None and abs(y.pad - x.pad) <= max(2, x.pad / 4)), what=lambda: f"{show(x)} pad {x.pad} / {y and y.pad}")
            if x.fit == "shrink" and (x.kind == "text" and not x.role or kept_look and x.role in ("title", "body")):  # (a placeholder's where the file's look and places are kept)
                count("shrink to fit", int(y is not None and y.fit == "shrink"), what=lambda: f"{show(x)} / {y and y.fit!r}")
            if x.contents:
                count("contents", int(y is not None and y.contents == x.contents and words_of(y.paragraphs) == words_of(x.paragraphs)),
                      what=lambda: f"{x.contents} {words_of(x.paragraphs)} / {y and y.contents} {y and words_of(y.paragraphs)}")
            if x.block:
                count("blocks", int(y is not None and y.block == x.block and bool(y.paragraphs) and words_of(y.paragraphs[:1]) == words_of(x.paragraphs[:1])),
                      what=lambda: f"{show(x)} {x.block} / {y and y.block} {y and words_of(y.paragraphs[:1])}")
            if x.kind == "text" and not x.role and drawn(x):
                count("text sizes", int(y is not None and bool(drawn(y) and drawn(x)) and abs(drawn(y) - drawn(x)) <= drawn(x) * 0.03), what=lambda: f"{show(x)} size {drawn(x)} / {y and drawn(y)}")
            if x.kind in TEXT and (x.direction or x.text_columns > 1):
                count("text directions", int(y is not None and (y.direction, y.text_columns) == (x.direction, x.text_columns)), what=lambda: f"{show(x)} {x.direction} {x.text_columns} / {y and (y.direction, y.text_columns)}")
            if x.kind == "chart" and x.chart:
                facts = lambda c: c and (c.kind, c.title, c.x, c.y, c.categories, c.series)  # noqa: E731
                count("charts", int(y is not None and y.kind == "chart" and facts(y.chart) == facts(x.chart)), what=lambda: f"{facts(x.chart)} / {y and facts(y.chart)}")
            if x.kind == "video" and x.poster:
                count("posters", int(y is not None and y.poster is not None and y.poster.data == x.poster.data), what=lambda: f"{show(x)} / {show(y)}")
            if x.kind == "line" and x.ends:
                count("line ends", int(y is not None and y.ends is not None and all(near(u, v) for u, v in zip(x.ends, y.ends))), what=lambda: f"{x.ends} / {y and y.ends}")
                count("line heads", int(y is not None and y.heads == x.heads))
                continue
            count("places", int(y is not None and near(x.x, y.x) and near(x.y, y.y) and near(x.w, y.w) and (x.kind in TEXT + ("table",) or near(x.h, y.h))), what=lambda: f"{show(x)} / {show(y)}")
            if x.kind == "picture":
                count("pictures", int(any(z.kind == "picture" and z.media and z.media.data == x.media.data for z in b.boxes)), what=lambda: f"{x.media.name} / {show(y)}")
                count("picture corners", int(y is not None and abs(y.radius - x.radius) <= 1), what=lambda: f"{x.media.name} {x.radius} / {y and y.radius}")
            if x.kind in ("video", "audio"):
                count("media", int(y is not None and y.kind == x.kind and y.media is not None
                                   and (y.media.data == x.media.data if x.media.data else y.media.url == x.media.url)
                                   and (y.autoplay, y.loop) == (x.autoplay, x.loop)), what=lambda: f"{show(x)} {x.media.name} {x.media.url} plays {x.autoplay, x.loop} / {show(y)} {y and (y.autoplay, y.loop)}")
            if x.kind == "shape":
                count("shape kinds", int(y is not None and y.kind == "shape" and y.shape == x.shape), what=lambda: f"{show(x)} / {show(y)}")
                if not x.picture:  # (a shape filled with a picture: its fill is the picture, picture fills below; its colour is never drawn)
                    count("shape fills", int(y is not None and hexed(y.fill, B.theme) == hexed(x.fill, A.theme)), what=lambda: f"{x.fill} / {y and y.fill}")
                count("shape outlines", int(y is not None and hexed(y.outline, B.theme) == hexed(x.outline, A.theme)), what=lambda: f"{x.outline} / {y and y.outline}")
                if len(set(t[1:] for t in word_looks(x, A.theme))) > 1:
                    count("shape words", int(y is not None and word_looks(y, B.theme) == word_looks(x, A.theme)), what=lambda: f"{word_looks(x, A.theme)} / {y and word_looks(y, B.theme)}")
                if x.shape == "path" and x.path:
                    count("freeform shapes", int(y is not None and [c for c, _ in y.path] == [c for c, _ in x.path]
                                                 and all(abs(u - v) <= 0.005 for (_, a), (_, b) in zip(x.path, y.path) for u, v in zip(a, b))),
                          what=lambda: f"{show(x)} {x.path} / {y and y.path}")
                if x.picture:
                    count("picture fills", int(y is not None and y.picture is not None and y.picture.data == x.picture.data), what=lambda: f"{show(x)} {x.picture.name} / {y and y.picture and y.picture.name}")
                if x.gradient:
                    count("gradients", int(y is not None and len(y.gradient) == len(x.gradient) and y.radial == x.radial and (x.radial or abs((y.angle - x.angle + 180) % 360 - 180) <= 1)
                                           and all(abs(p - q) <= 0.01 and hexed(c, A.theme) == hexed(d, B.theme) for (p, c), (q, d) in zip(x.gradient, y.gradient))),
                          what=lambda: f"{x.gradient} {x.angle} {x.radial} / {y and (y.gradient, y.angle, y.radial)}")
            if x.shadow:
                count("shadows", int(y is not None and len(y.shadow) == 5 and all(abs(u - v) <= 1 for u, v in zip(x.shadow[:3], y.shadow[:3]))
                                     and hexed(y.shadow[3], B.theme) == hexed(x.shadow[3], A.theme) and abs(y.shadow[4] - x.shadow[4]) <= 0.02), what=lambda: f"{show(x)} {x.shadow} / {y and y.shadow}")
            if x.soft_edge:
                count("soft edges", int(y is not None and abs(y.soft_edge - x.soft_edge) <= 1), what=lambda: f"{show(x)} {x.soft_edge} / {y and y.soft_edge}")
            if x.kind == "code":
                count("code", int(y is not None and y.kind == "code" and y.code.strip() == x.code.strip()), what=lambda: f"{x.code[:80]!r} / {y and y.code[:80]!r}")
            if x.maths:
                count("maths", int(y is not None and tex_key(y.maths) == tex_key(x.maths)), what=lambda: f"{x.maths[:30]!r} / {show(y)} {y and y.maths!r}")
            if x.step:
                count("steps", int(y is not None and y.step == x.step), what=lambda: f"{show(x)} step {x.step} / {show(y)} {y and y.step}")
            if x.kind == "table":
                count("table looks", int(y is not None and (y.plain, y.bands or y.plain) == (x.plain, x.bands or x.plain)), what=lambda: f"plain {x.plain} bands {x.bands} / {y and (y.plain, y.bands)}")
            if x.kind == "table" and x.heights and max(x.heights) - min(x.heights) > 0.01:
                theirs_rows = (y.heights or []) if y is not None else []
                count("row heights", int(len(theirs_rows) == len(x.heights) and all(abs(u - v) <= 0.01 for u, v in zip(x.heights, theirs_rows))), what=lambda: f"{x.heights} / {y and y.heights}")
            if x.kind == "table" and x.columns:
                theirs_cols = (y.columns or [1 / len(x.columns)] * len(x.columns)) if y is not None else []
                count("table columns", int(len(theirs_cols) == len(x.columns) and all(abs(u - v) <= 0.01 for u, v in zip(x.columns, theirs_cols))), what=lambda: f"{x.columns} / {y and y.columns}")
            if x.kind == "table" and x.rows:
                for cell, other in ((c, y.rows[r][k] if y is not None and y.rows and r < len(y.rows) and k < len(y.rows[r]) else None)
                                    for r, row in enumerate(x.rows) for k, c in enumerate(row) if model.cell_lines(c) and not c.covered):
                    mine, theirs = model.cell_lines(cell), model.cell_lines(other) if other is not None else {}
                    count("cell borders", int(all(s in theirs and hexed(theirs[s][0], B.theme) == hexed(v[0], A.theme) and abs(theirs[s][1] - v[1]) <= 0.5 and theirs[s][2] == v[2]
                                                  for s, v in mine.items())), what=lambda: f"{mine} / {theirs}")
                for r, row in enumerate(x.rows):
                    for c, cell in enumerate(row):
                        if cell.covered:
                            continue
                        other = y.rows[r][c] if y is not None and y.rows and r < len(y.rows) and c < len(y.rows[r]) else None
                        count("table cells", int(other is not None and not other.covered and words_of(other.paragraphs) == words_of(cell.paragraphs)
                                                 and (other.rowspan, other.colspan) == (cell.rowspan, cell.colspan)))
    starts = {(s.title, s.start) for s in B.sections}
    for s in A.sections:
        count("sections", int((s.title, s.start) in starts))
    where[0] = 0
    for role in ("heading", "body"):
        if A.theme.fonts.get(role):
            count("theme fonts", int(typeface(role, B.theme) == typeface(role, A.theme)), what=lambda: f"{role} {A.theme.fonts.get(role)} / {B.theme.fonts.get(role)}")
    if A.sections and A.header is not None and B.header is not None:  # (PowerPoint has no section bar: only where both formats say)
        count("section bar", int(B.header == A.header), what=lambda: f"{A.header} / {B.header}")
    return n


# ---------------------------------------------------------------- the trips
def ours_trip(name):
    a = deck_in.read(name)
    out = os.path.join(scratch, f"{name}.pptx")
    pptx_out.write(deck_in.read(name), out)
    return a, pptx_in.read(out)


def deck_trip(name):
    """Ours through the model and back into ours (deck_in → deck_out → deck_in): what our own writer keeps."""
    written, _folders = deck_out.write(deck_in.read(name), f"{name}-again")
    return deck_in.read(name), deck_in.read(written)


def spacing_back():
    """Ours → PowerPoint → ours down to the slide.html written (deck_in, pptx_out, pptx_in, deck_out): the "spaced"
    talk's text in the theme's spacing comes back with none written (not PowerPoint's own 1.2, nor its margins), the
    paragraph with a line height of its own with that one alone."""
    out = os.path.join(scratch, "spaced.pptx")
    pptx_out.write(deck_in.read("spaced"), out)
    name, _folders = deck_out.write(pptx_in.read(out), "spaced back")
    text = "".join(s["text"] for s in deck.bundle(name, everything=True)["slides"])
    said = re.findall(r"(?:line-height|margin-top|margin-bottom):[^;\"]*", text)
    expect(said == ["line-height:1.6"], f"ours → PowerPoint → ours: the theme's spacing not written back, a paragraph's own kept: {said} {text}")


def manual_font():
    """A font picked for some words (the editor's font list, 2026-12-09: font-family in a span's style, manual formatting)
    goes ours → PowerPoint → ours down to the slide.html: the run's font in the model, PowerPoint's typeface for that run,
    read back, and a span in that font written again (Carlito, a font the tool comes with; the slide written by kinds())."""
    font_of = lambda m: {r.text.strip(): r.font for s in m.slides for b in s.boxes for p in b.paragraphs for r in p.runs if r.text.strip()}  # noqa: E731
    a = deck_in.read("manual-font")
    out = os.path.join(scratch, "manual-font.pptx")
    pptx_out.write(deck_in.read("manual-font"), out)
    with zipfile.ZipFile(out) as z:
        xml = z.read("ppt/slides/slide1.xml").decode("utf-8")
    b = pptx_in.read(out)
    name, _folders = deck_out.write(pptx_in.read(out), "manual font back")
    text = "".join(s["text"] for s in deck.bundle(name, everything=True)["slides"])
    expect(font_of(a).get("picked words") == "Carlito" and re.search(r'<a:latin typeface="Carlito"[^>]*/>(?:(?!</a:r>).)*picked words', xml, re.S)
           and font_of(b).get("picked words") == "Carlito" and font_of(b).get("Plain words and", "") in ("", "body")
           and "<span style=\"font-family:'Carlito'\">picked words</span>" in text,
           f"a manual font on words, ours → PowerPoint → ours: the model {font_of(a)}, read back {font_of(b)}, written {text}")


def presenter_written(kind, notes=True, presenter=True):
    """The presenter talk written as PowerPoint or Beamer (as ./slide export, with --no-notes and --no-presenter as
    asked): (the model read, the file, its text: every slide's XML and the notes' for PowerPoint, the .tex for Beamer)."""
    p = deck_in.read("presenter", speaker_notes=notes, presenter=presenter)
    out = os.path.join(scratch, "presenter-out", f"presenter-{int(notes)}{int(presenter)}." + ("pptx" if kind == "PowerPoint" else "tex"))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    (pptx_out if kind == "PowerPoint" else beamer_out).write(p, out)
    if kind == "Beamer":
        return p, out, fixture.read(out)
    with zipfile.ZipFile(out) as z:
        return p, out, "\n".join(f"<<{m}>>" + z.read(m).decode("utf-8") for m in sorted(z.namelist()) if re.match(r"ppt/(slides|notesSlides)/\w+\.xml$", m))


def presenter_out():
    """The rule (Benjamin, 2026-12-08): a PowerPoint or Beamer file hides nothing by default. The speaker notes are in
    it (Beamer's as \\note), and the parts for the presenter only are ordinary content: the slide marked presenter-only
    an ordinary slide (not hidden), the events for the Presenter view ordinary events and what only they show ordinary
    things; the notice says so once. Imported again, they are ordinary (the mark does not travel)."""
    for kind in ("PowerPoint", "Beamer"):
        p, out, text = presenter_written(kind)
        lines = [(n, s) for n, s in p.simplified if "resenter-only" in s or "Presenter view" in s]
        expect(len(lines) == 1 and lines[0][0] == 0 and lines[0][1].startswith("Presenter-only parts are ordinary content in the file"),
               f"{kind}: the notice says once that presenter-only parts are ordinary content: {lines}")
        expect(all(w in text for w in ("Only the speaker", "Speaker words", "Kept words", "Backstage", "Said only to me")),
               f"{kind}: by default the speaker's things, the presenter-only slide and the speaker notes are in the file: {text[-600:]}")
        if kind == "PowerPoint":
            expect('show="0"' not in text and 'hidden="1"' not in text, "PowerPoint: nothing hidden by default (no hidden slide, no hidden shape)")
            back = pptx_in.read(out)
            expect(len(back.slides) == 2 and not any(s.hidden for s in back.slides) and all(not e.condition for s in back.slides for e in s.events),
                   f"PowerPoint, imported again: two ordinary slides, no event for the presenter only: {[(s.hidden, [e.condition for e in s.events]) for s in back.slides]}")
        else:
            on = {w: (re.search(r"\\uncover<(\d+)-[^>]*>\{[^\n]*" + w, text) or re.search("()", "")).group(1) for w in ("Everyone", "Only the speaker", "Later")}
            expect("\\appendix" not in text and on == {"Everyone": "2", "Only the speaker": "3", "Later": "3"} and re.search(r"\\note\{[^\n]*Said only to me", text),
                   f"Beamer: the slide marked presenter-only an ordinary frame, the speaker's click an ordinary overlay, the speaker notes a \\note: {on} {text[-900:]}")


def presenter_left_out():
    """Leave out presenter-only parts (--no-presenter): the slide marked presenter-only, the events for the Presenter
    view (the one that followed comes on that click), what only they show (a box, and a paragraph out of its box, the
    box kept); the notice says how many of each. Apart from --no-notes: each alone, and both (a copy to hand out)."""
    for kind in ("PowerPoint", "Beamer"):
        p, out, text = presenter_written(kind, presenter=False)
        lines = [(n, s) for n, s in p.simplified if "resenter-only" in s or "Presenter view" in s]
        expect(lines == [(0, "Presenter-only parts are left out (Leave out presenter-only parts, --no-presenter): 1 slide, 1 box, 1 paragraph, 2 events.")],
               f"{kind}: the notice on what was left out: {lines}")
        expect(not any(w in text for w in ("Only the speaker", "Speaker words", "Backstage")) and "Kept words" in text and "Said only to me" in text,
               f"{kind}: --no-presenter leaves the speaker's things, paragraph and slide out, the box and the speaker notes kept: {text[-600:]}")
        if kind == "PowerPoint":
            back = pptx_in.read(out).slides
            steps = {"".join(r.text for p in b.paragraphs for r in p.runs): b.step for b in back[0].boxes if b.paragraphs}
            expect(len(back) == 1 and not back[0].events and steps.get("Everyone") == 1 and steps.get("Later") == 2,
                   f"PowerPoint: one slide, the audience's clicks kept (the one that followed a left-out click on that click): {len(back)} {back[0].events} {steps}")
        else:
            on = {w: (re.search(r"\\uncover<(\d+)-[^>]*>\{[^\n]*" + w, text) or re.search("()", "")).group(1) for w in ("Everyone", "Later")}
            expect(on == {"Everyone": "2", "Later": "3"}, f"Beamer: Everyone on the first click, Later on the second (no overlay for the left-out click): {on} {text[-900:]}")
        _p, _out, text = presenter_written(kind, notes=False)
        expect("Said only to me" not in text and "Backstage" in text and "Only the speaker" in text, f"{kind}: --no-notes alone: the notes out, the presenter-only parts in")
        _p, _out, text = presenter_written(kind, notes=False, presenter=False)
        expect("Said only to me" not in text and "Backstage" not in text and "Only the speaker" not in text, f"{kind}: --no-notes --no-presenter: a copy to hand out")
    # A left-out click followed by a delay: the event after it comes on that click with its own delay as well as any
    # left-out delay before it (2 s, then 1 s more and 2 s of its own: 3 s), in PowerPoint as a click effect that waits.
    ev = lambda line: model.Event(**{**{"trigger": "click", "thing": "", "time": None, "text": "", "condition": ""}, **line})  # noqa: E731
    act = lambda n: [model.Action("show", f"t{n}")]  # noqa: E731
    cases = (([ev({"condition": "presenter", "actions": act(1)}), ev({"trigger": "after", "time": 2, "actions": act(2)})], [("click", "", 2)]),
             ([ev({"condition": "presenter", "actions": act(1)}), ev({"trigger": "after", "time": 1, "condition": "presenter", "actions": act(2)}),
               ev({"trigger": "after", "time": 2, "actions": act(3)})], [("click", "", 3)]),
             ([ev({"trigger": "click", "thing": "b", "condition": "presenter", "actions": act(1)}), ev({"trigger": "after", "time": 1.5, "actions": act(2)})], [("click", "b", 1.5)]),
             ([ev({"trigger": "at", "time": 5, "condition": "presenter", "actions": act(1)}), ev({"trigger": "after", "time": 2, "actions": act(2)})], [("at", "", 7)]),
             ([ev({"condition": "presenter", "actions": act(1)}), ev({"trigger": "with", "actions": act(2)})], [("click", "", None)]))
    for events, want in cases:
        got = [(e.trigger, e.thing, e.time) for e in model.for_audience(events)[0]]
        expect(got == want, f"a left-out first event: the one after it keeps its own delay: {got} where {want}")
    xml = pptx_out.events_timing(model.for_audience(cases[0][0])[0], {"t1": (4, None, True), "t2": (5, None, True)}, {}, lambda sentence: None)
    expect('<p:cond delay="2000"/>' in str(xml) and "clickEffect" in str(xml), f"PowerPoint: the click that took a left-out click's place waits its own 2 s: {str(xml)[:600]}")


def pptx_trip(make, label, look=False):
    """With `look`, deck_out keeps the file's own look (./slide import's default; without it, as --plain): its theme and layouts in the library."""
    source = os.path.join(scratch, f"{label}.pptx")
    make(source)
    a = pptx_in.read(source)
    name, _folders = deck_out.write(pptx_in.read(source), label, look)
    b = deck_in.read(name)
    again = os.path.join(scratch, f"{label}-again.pptx")
    pptx_out.write(deck_in.read(name), again)
    return a, b, pptx_in.read(again)


def beamer_trip(path, label):
    """Beamer → ours → Beamer, as pptx_trip: model A from beamer_in, the library from deck_out, model B from deck_in, then
    a .tex again from beamer_out (its pictures beside it) and model C from beamer_in."""
    a = beamer_in.read(path)
    name, _folders = deck_out.write(beamer_in.read(path), label)
    b = deck_in.read(name)
    again = os.path.join(scratch, f"{label}-again", f"{label}.tex")
    os.makedirs(os.path.dirname(again), exist_ok=True)
    beamer_out.write(deck_in.read(name), again)
    return a, b, beamer_in.read(again)


def fonts_inside():
    """A font PowerPoint does not come with, in the library's fonts/ (KaTeX's KaTeX_Main .ttf): PowerPoint → ours →
    PowerPoint keeps it named in the theme and puts it inside the file again (an Embedded OpenType part of the whole font),
    and reading that file names the font it carries."""
    font = os.path.join(deck.vendor_dir(), "katex", "dist", "fonts", "KaTeX_Main-Regular.ttf")
    if not os.path.isfile(font):
        print("  (not here: KaTeX's fonts, so a font inside the file is not tried)")
        return
    os.makedirs(os.path.join(deck.HOME, "fonts"), exist_ok=True)
    shutil.copyfile(font, os.path.join(deck.HOME, "fonts", "KaTeX_Main-Regular.ttf"))
    a, b, c = pptx_trip(lambda out: pptx_samples.lettered(out, fonts=("KaTeX_Main", "KaTeX_Main")), "lettered-inside")
    with zipfile.ZipFile(os.path.join(scratch, "lettered-inside-again.pptx")) as z:
        parts = [z.read(n) for n in z.namelist() if n.startswith("ppt/fonts/")]
    with open(font, "rb") as f:
        whole = f.read()
    expect(a.theme.fonts.get("body") == b.theme.fonts.get("body") == c.theme.fonts.get("body") == "KaTeX_Main" and len(parts) == 1 and parts[0].endswith(whole)
           and any("carries KaTeX_Main inside it" in t for _n, t in c.simplified),
           f"PowerPoint → ours → PowerPoint: the library's font named and inside the file again, said on reading it: {c.theme.fonts} {len(parts)} {c.simplified[:3]}")


def held(data):
    """What a file holds, whichever zlib wrote it: a PNG as its chunks with the pixel data (IDAT) decompressed, any other
    file as its bytes. (The compressed bytes differ from one Python's zlib to another's; what they hold does not.)"""
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        return data
    chunks, pixels, at = [], b"", 8
    while at + 8 <= len(data):
        size, kind = int.from_bytes(data[at:at + 4], "big"), data[at + 4:at + 8]
        if kind == b"IDAT":
            pixels += data[at + 8:at + 8 + size]
        else:
            chunks.append((kind, data[at + 8:at + 8 + size]))
        at += 12 + size
    return chunks, zlib.decompress(pixels) if pixels else b""


def samples_kept():
    """tests/convert/ holds what convert_samples.py makes (made again here and compared by what the files hold: a .pptx's
    parts, their names, times and uncompressed contents, a picture's pixels; held()), the Beamer files beside them, and
    stays under about 1 MB."""
    again = os.path.join(scratch, "samples-again")
    os.makedirs(again)
    for name in convert_samples.make(again):
        kept, made = os.path.join(SAMPLES, name), os.path.join(again, name)
        if not os.path.isfile(kept):
            expect(False, f"tests/convert/{name} is missing: run python3 -B tests/convert_samples.py")
            continue
        if name.endswith(".pptx"):
            with zipfile.ZipFile(kept) as k, zipfile.ZipFile(made) as m:
                same = [(i.filename, i.date_time, held(k.read(i))) for i in k.infolist()] == [(i.filename, i.date_time, held(m.read(i))) for i in m.infolist()]
        else:
            same = held(open(kept, "rb").read()) == held(open(made, "rb").read())
        expect(same, f"tests/convert/{name} is not what convert_samples.py makes: run it again, or keep the script in step")
    expect(all(os.path.isfile(os.path.join(SAMPLES, t)) for t in convert_samples.TEX), f"the Beamer samples: {convert_samples.TEX}")
    size = sum(os.path.getsize(os.path.join(top, f)) for top, _dirs, files in os.walk(SAMPLES) for f in files)
    expect(size < 1100 * 1024, f"tests/convert/ is {size / 1024:.0f} kB, over about 1 MB")


def kinds_of(p):
    """Each slide's things by their kind (sorted: deck_out writes the title area's first): what a reader sees of their types."""
    return [sorted(b.kind for b in s.boxes) for s in p.slides]


def format_two(work):
    """A library at format 2.0 (docs/PLAN-0.5.md, step 5): the presentation of every kind and the rows talk migrated
    (./slide migrate's own rewrite) read as the same things of the same types as in format 1, written again (ours →
    ours) and imported from PowerPoint and Beamer, keeping the types; what deck_out wrote is in wrappers and valid at 2.0."""
    sys.path.insert(0, os.path.join(deck.ROOT, "scripts"))
    import migrate  # noqa: PLC0415
    two = os.path.join(scratch, "two")
    for name in ("slides", "presentations"):
        shutil.copytree(os.path.join(work, name), os.path.join(two, name), ignore=shutil.ignore_patterns("*-again", "*-look", "*-tex", ".cache"))
    for top, _dirs, files in os.walk(os.path.join(two, "slides")):
        for f in (f for f in files if f == "slide.html"):
            path = os.path.join(top, f)
            done = migrate.rewrite(fixture.read(path))
            with open(path, "w", encoding="utf-8") as out:
                out.write(done.text)
    with open(os.path.join(two, "library.json"), "w", encoding="utf-8") as f:
        json.dump({"formatVersion": "2.0"}, f)
    before, deck.HOME = deck.HOME, two
    deck._INDEX["at"] = deck._PRES["at"] = 0.0
    try:
        for name in ("kinds", "rows"):
            deck.HOME = before
            deck._INDEX["at"] = deck._PRES["at"] = 0.0
            one = deck_in.read(name)
            deck.HOME = two
            deck._INDEX["at"] = deck._PRES["at"] = 0.0
            a = deck_in.read(name)
            expect(kinds_of(a) == kinds_of(one), f"{name} at 2.0 reads as the same things as at 1.x: {kinds_of(a)} / {kinds_of(one)}")
            written, _folders = deck_out.write(a, f"{name}-two")
            b = deck_in.read(written)
            expect(kinds_of(b) == kinds_of(a), f"{name}: ours → ours at 2.0 keeps each thing's type: {kinds_of(a)} / {kinds_of(b)}")
            expect([s.name for s in b.slides] == [s.name for s in a.slides], f"{name}: ours → ours at 2.0 keeps the slides' names: {[s.name for s in b.slides]}")
        source = os.path.join(scratch, "things-two.pptx")
        pptx_samples.things(source)
        imports = (("things", "PowerPoint", lambda: pptx_in.read(source)), ("beamer", "Beamer", lambda: beamer_in.read(os.path.join(SAMPLES, convert_samples.TEX[0]))))
        for label, what, made in imports:  # (the same file imported into both: the same things of the same types)
            got = {}
            for home, suffix in ((before, "one"), (two, "two")):
                deck.HOME = home
                deck._INDEX["at"] = deck._PRES["at"] = 0.0
                name, _folders = deck_out.write(made(), f"{label}-{suffix}")
                got[suffix] = kinds_of(deck_in.read(name))
            expect(got["one"] == got["two"], f"{what} → ours at 2.0 keeps the types it has at 1.x: {got['two']} / {got['one']}")
        written = [os.path.join(top, f) for top, _dirs, files in os.walk(os.path.join(two, "slides")) for f in files
                   if f == "slide.html" and os.path.basename(os.path.dirname(top)) in ("kinds-two", "rows-two", "things-two", "beamer-two")]
        expect(written and all('class="el el-' in fixture.read(p) for p in written), f"what deck_out wrote at 2.0 is in wrappers: {len(written)} slides")
        found = [i for i in validate.validate(two).items if i["level"] == "error" and i["file"].startswith(("slides/kinds-two/", "slides/rows-two/", "slides/things-two/", "slides/beamer-two/"))]
        expect(not found, f"what deck_out wrote at 2.0 is valid at 2.0: {found[:4]}")
    finally:
        deck.HOME = before
        deck._INDEX["at"] = deck._PRES["at"] = 0.0


def table(title, counts):
    rows = [(k, kept, of) for k, (kept, of) in counts.items() if of]
    kept, of = sum(r[1] for r in rows), sum(r[2] for r in rows)
    lines = [f"{title}", *(f"  {k:<16} {kept_:>5} of {of_:<5} {100 * kept_ / of_:5.1f} %" for k, kept_, of_ in rows), f"  {'total':<16} {kept:>5} of {of:<5} {100 * kept / max(1, of):5.1f} %"]
    return lines, {k: {"kept": kept_, "of": of_} for k, kept_, of_ in rows} | {"total": {"kept": kept, "of": of}}


def main():
    work = fixture.examples_copy(scratch)
    kinds(work)
    results, losses = {}, {}
    for name in ("tutorial", "pitch", "kinds", "events", "turned", "charts", "spaced", "rows"):
        a, b = ours_trip(name)
        results[f"{name}: ours → PowerPoint → ours"] = compare(a, b, losses.setdefault(f"{name}: ours → PowerPoint → ours", []))
    for name in ("kinds", "events", "turned", "charts", "rows"):
        a, b = deck_trip(name)
        results[f"{name}: ours → ours"] = compare(a, b, losses.setdefault(f"{name}: ours → ours", []))
    found = [i for i in validate.validate(work).items if i["level"] == "error" and i["file"].startswith(("slides/kinds-again/", "slides/events-again/", "slides/turned-again/", "slides/charts-again/", "slides/rows-again/"))]  # (the sample's own squiggle aside)
    expect(not found, f"the library with what deck_out wrote is valid in the format: {found[:4]}")
    written = fixture.read(os.path.join(work, "presentations", "kinds-again", "references.bib")) if os.path.isfile(os.path.join(work, "presentations", "kinds-again", "references.bib")) else ""
    expect("@article{shannon1948" in written, f"the cited works' .bib merged into the written presentation's: {written[:200]!r}")
    format_two(work)
    spacing_back()
    manual_font()
    presenter_out()
    presenter_left_out()
    samples_kept()
    fonts_inside()
    kept = [(name, lambda out, name=name: shutil.copyfile(os.path.join(SAMPLES, name), out)) for name in convert_samples.PPTX]
    for label, make in (("robots", pptx_samples.robots), ("things", pptx_samples.things), ("lettered", pptx_samples.lettered), *kept):
        a, b, c = pptx_trip(make, deck.name_words(label))
        # (without the file's look its list marks and placeholders are the theme's: their colours and shrinking not counted)
        results[f"{label}: PowerPoint → ours"] = compare(a, b, losses.setdefault(f"{label}: PowerPoint → ours", []), kept_look=False)
        results[f"{label}: PowerPoint → ours → PowerPoint"] = compare(a, c, losses.setdefault(f"{label}: PowerPoint → ours → PowerPoint", []), kept_look=False)
    for label, make in kept:  # (the file's own look kept: its places are its layouts', not the generic theme's)
        a, b, c = pptx_trip(make, deck.name_words(label + " look"), look=True)
        for title, model_b in ((f"{label}: PowerPoint → ours (own look)", b), (f"{label}: PowerPoint → ours (own look) → PowerPoint", c)):
            results[title] = compare(a, model_b, losses.setdefault(title, []))
        expect(b.theme.name not in ("generic", "generic-dark") and os.path.isfile(os.path.join(work, "themes", b.theme.name, "theme.json")),
               f"{label} with its own look: the presentation uses a theme of the library made from the file ({b.theme.name!r})")
    found = [i for i in validate.validate(work).items if i["level"] == "error" and (i["file"].startswith(("themes/", "layouts/")) or "-look" in i["file"])]
    expect(not found, f"the themes and layouts written for the files' own looks are valid in the format: {found[:4]}")
    for tex in convert_samples.TEX:
        label = os.path.basename(tex)
        a, b, c = beamer_trip(os.path.join(SAMPLES, tex), deck.name_words(os.path.splitext(label)[0] + " tex"))
        results[f"{label}: Beamer → ours"] = compare(a, b, losses.setdefault(f"{label}: Beamer → ours", []))
        results[f"{label}: Beamer → ours → Beamer"] = compare(a, c, losses.setdefault(f"{label}: Beamer → ours → Beamer", []))
    printed, data = [], {}
    for title, counts in results.items():
        lines, data[title] = table(title, counts)
        printed += lines + [""]
        if ARGS.why:
            shown = Counter()
            for category, what in losses[title]:
                shown[category] += 1
                printed += [f"    lost {category}: {what}"] if shown[category] <= ARGS.why else []
            printed += [""]
    print("\n".join(printed).rstrip())
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "latest.json"), "w", encoding="utf-8") as f:
        json.dump({"tolerance_px": TOLERANCE, "categories": CATEGORIES, "results": data}, f, indent=1, ensure_ascii=False)
    with open(os.path.join(OUT, "latest.md"), "w", encoding="utf-8") as f:
        f.write("# The round trip through PowerPoint\n\n" + "\n".join(
            f"## {title}\n\n| category | kept | of | % |\n|---|---:|---:|---:|\n" + "".join(f"| {k} | {v['kept']} | {v['of']} | {100 * v['kept'] / max(1, v['of']):.1f} |\n" for k, v in rows.items())
            for title, rows in data.items()))
    floors = json.load(open(FLOORS, encoding="utf-8")) if os.path.isfile(FLOORS) else {}
    for title, rows in data.items():
        known = [c for c in rows if c != "total" and c in floors.get(title, {})]  # (the total held to its floor over the categories it was made of: a new one has its own)
        for k, v in rows.items():
            share = held = round(v["kept"] / max(1, v["of"]), 4)
            if k == "total" and known:
                held = round(sum(rows[c]["kept"] for c in known) / max(1, sum(rows[c]["of"] for c in known)), 4)
            floor = floors.get(title, {}).get(k)
            expect(floor is None or held >= floor, f"{title}: {k} kept {held:.1%}, below its floor {floor:.1%}" if floor is not None else "")
            if ARGS.update or floor is None:  # (the total today's, over every category: each category's floor only rises)
                floors.setdefault(title, {})[k] = share if k == "total" else max(share, floor or 0.0)
    if ARGS.update or not os.path.isfile(FLOORS):
        with open(FLOORS, "w", encoding="utf-8") as f:
            json.dump(floors, f, indent=1, ensure_ascii=False)
            f.write("\n")
        print(f"floors written: {os.path.relpath(FLOORS, deck.ROOT)}")


if __name__ == "__main__":
    try:
        main()
    finally:
        fixture.shutil.rmtree(scratch, ignore_errors=True)
    sys.exit(fixture.report())
