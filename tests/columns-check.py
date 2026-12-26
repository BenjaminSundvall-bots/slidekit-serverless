#!/usr/bin/env python3
"""Two columns with several things in each (Benjamin, 2026-12-04: a heading and eight paragraphs in two-col drew the
first of each column high, then a big gap, then the other three close together). In the viewer and the editor, in
Chromium and Firefox: the things of each column follow one another with even gaps, the first right under the heading;
one row of two things still sits in the middle of the room under the heading, as before; a slide without a heading
keeps its things in the middle. On a throw-away copy of the library.

usage: columns-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDES = {
    # Benjamin's slide as it is in his file (slides/dev-testing/slide-21).
    "eight": '<section id="{id}" class="two-col">\n  <div class="el el-text"><h2>Eight paragraphs</h2></div>\n' + '  <div class="el el-text"><p>text 1</p></div>\n' * 8 + "</section>\n",
    "pair": '<section id="{id}" class="two-col">\n  <div class="el el-text"><h2>One row</h2></div>\n  <div class="el el-text"><p>left words</p></div>\n  <div class="el el-text"><p>right words</p></div>\n</section>\n',
    "bare": '<section id="{id}" class="two-col">\n' + '  <div class="el el-text"><p>no heading</p></div>\n' * 4 + "</section>\n",
}

# Where the heading and each paragraph are, in slide pixels; the room the body has.
MEASURE = """() => {
  const s = document.querySelector('.reveal .slides section.present'), r = s.getBoundingClientRect(), k = r.width / 1280;
  const at = (e) => { const b = e.getBoundingClientRect(); return [(b.x - r.x) / k, (b.y - r.y) / k, b.width / k, b.height / k].map(Math.round); };
  const body = s.querySelector('.slide-body'), h = body.querySelector(':scope > .el > h2');
  return { h2: h ? at(h) : null, ps: [...body.querySelectorAll(':scope > .el > p')].map(at), body: at(body) };
}"""


def columns(m):
    """The paragraphs' tops, column by column (left first)."""
    xs = sorted({p[0] for p in m["ps"]})
    return [[p[1] for p in m["ps"] if p[0] == x] for x in xs], [[p for p in m["ps"] if p[0] == x] for x in xs]


def run(s, kind):
    page = s.new_page(viewport=(1400, 860), timeout=15000, kind=kind)
    for where in ("viewer", "editor"):
        for n, name in enumerate(SLIDES):
            if where == "viewer":
                s.goto(f"/presentations/columns/?single#/{n}", "html.deck-ready", 500, page=page)
            else:
                s.goto(f"/editor/?talk=columns&slide=columns/{name}/slide.html", "html.deck-ready.editing", 500, page=page)
            m = page.evaluate(MEASURE)
            tops, boxes = columns(m)
            fixture.shot(page, f"columns-{kind}-{where}-{name}")
            if name == "eight":
                expect(len(tops) == 2 and all(len(c) == 4 for c in tops), f"{kind} {where}: eight paragraphs in two columns of four: {m['ps']}")
                for c, col in zip(("left", "right"), boxes):
                    gaps = [b[1] - (a[1] + a[3]) for a, b in zip(col, col[1:])]
                    expect(gaps and max(gaps) - min(gaps) <= 2, f"{kind} {where}: the {c} column's gaps are even: {gaps}")
                    under = col[0][1] - (m["h2"][1] + m["h2"][3])
                    expect(0 <= under <= 80, f"{kind} {where}: the {c} column starts right under the heading ({under} px below it)")
            elif name == "pair":
                (left,), (right,) = boxes
                room_top, room_bottom = m["h2"][1] + m["h2"][3], m["body"][1] + m["body"][3]
                middle = left[1] + left[3] / 2
                expect(abs(middle - (room_top + room_bottom) / 2) <= 40 and left[1] == right[1],
                       f"{kind} {where}: one row sits in the middle under the heading: {left} {right}, room {room_top}–{room_bottom}")
            else:
                col = boxes[0]
                middle = (col[0][1] + col[-1][1] + col[-1][3]) / 2
                expect(abs(middle - (m["body"][1] + m["body"][3] / 2)) <= 40, f"{kind} {where}: without a heading the things stay in the middle: {m['ps']} {m['body']}")


def main():
    s = fixture.session(browser=False, slides={"columns/" + name: text for name, text in SLIDES.items()},
                        talks={"columns": {"title": "Columns", "theme": {"name": "generic"}, "outline": [{"slide": "columns/" + n} for n in SLIDES]}})
    for kind in fixture.BOTH:
        run(s, kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
