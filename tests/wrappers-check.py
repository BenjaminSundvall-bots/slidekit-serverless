#!/usr/bin/env python3
"""Try how the reader draws format 2.0's things (docs/PLAN-0.5.md, step 2) where a wrapper could take what the element
inside it should have: in the presenting page a picture's corners and shadow are drawn on the picture, not its
wrapper; a thing holding only a placeholder takes no room, one holding a list of placeholders too (words after it stay
in their linked column, at its left edge); the footer is drawn as a thing (el el-footer) and keeps its class, the
header too. Run by `./slide check --browser`; scripts/parity.py compares whole libraries by their pixels.

usage: wrappers-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

PNG = fixture.png(160, 90, (40, 120, 200))

SLIDES = {
    "flow": '<div class="el el-text"><h2>Energy</h2></div>\n<div class="el el-text"><p>It grows with the speed.</p></div>\n'
            '<div class="el el-picture" data-radius="18" data-shadow="4 6 10 #000000 40%"><img src="pic.png" alt="A picture"></div>',
    "empty": '<div class="el el-text"><h2>Placeholder</h2></div>\n<div class="el el-text"><p data-placeholder>Click to add text</p></div>\n'
             '<div class="el el-text"><p>After it.</p></div>',
    # A list of placeholders only (a new slide's points) before words, in linked columns: the list's wrapper takes no
    # room either, so the words stay at the top of the left column and do not run on into the right one.
    "points": '<div data-area="1"><div class="el el-text"><h2>Linked</h2></div></div>\n<div data-area="2" data-continues="3">'
              '<div class="el el-text"><ul><li data-placeholder>Click to add text</li></ul></div>\n'
              '<div class="el el-text" data-w="fill"><p>Under the heading.</p></div></div>\n<div data-area="3"></div>',
}
CLASSES = {"points": ' class="two-col" data-layout="two-col {version}"'}

LOOK = """
() => {
  const img = Reveal.getCurrentSlide().querySelector('.el-picture img'), c = getComputedStyle(img);
  const wrapper = getComputedStyle(img.parentElement);
  return { radius: c.borderTopLeftRadius, shadow: c.filter, wrapperShadow: wrapper.filter,
           footer: [...document.querySelectorAll('.chrome-footer')].map((f) => f.matches('.el.el-footer')),
           header: [...document.querySelectorAll('.chrome-chapters')].map((f) => f.matches('.el.el-header')) };
}
"""

ROOM = """
() => {
  const section = Reveal.getCurrentSlide(), empty = section.querySelector('[data-placeholder]').parentElement;
  return { rects: empty.getClientRects().length, display: getComputedStyle(empty).display };
}
"""

# The words' and the heading's left edges and the words' top, in slide px from the slide's corner.
POINTS = """
() => {
  const section = Reveal.getCurrentSlide(), at = section.getBoundingClientRect(), k = at.width / (section.offsetWidth || 1280);
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round((r.x - at.x) / k * 10) / 10, y: Math.round((r.y - at.y) / k * 10) / 10 }; };
  const words = [...section.querySelectorAll('p')].find((p) => !p.hasAttribute('data-placeholder'));
  return { words: box(words), heading: box(section.querySelector('h2')), width: section.offsetWidth || 1280 };
}
"""


def setup(work):
    for name in SLIDES:
        with open(f"{work}/slides/wrappers/{name}/pic.png", "wb") as f:
            f.write(PNG)


def main():
    import areas  # noqa: E402  (app/backend/areas.py: the layout's version)
    version = areas.version(areas.load_layouts()["two-col"])
    slides = {f"wrappers/{name}": f'<section id="{{id}}"{CLASSES.get(name, "").format(version=version)}>\n{body}\n</section>\n'
              for name, body in SLIDES.items()}
    outline = [{"slide": key} for key in slides]
    s = fixture.session(slides=slides, setup=setup, browser=True, talks={"wrappers": {"title": "Wrappers", "outline": outline}})
    s.goto("/presentations/wrappers/", "html.deck-ready", 600)
    s.page.evaluate("Reveal.slide(0, 0, -1)")
    look = s.page.evaluate(LOOK)
    expect(look["radius"] == "18px" and "drop-shadow" in look["shadow"] and look["wrapperShadow"] == "none",
           f"a picture's corners and shadow are drawn on the picture, not on its wrapper: {look}")
    expect(look["footer"] and all(look["footer"]) and all(look["header"]),
           f"the footer is drawn as a thing (el el-footer, keeping its class chrome-footer), the header too (el el-header): {look}")
    fixture.shot(s.page, "flow")
    s.page.evaluate("Reveal.slide(1, 0, -1)")
    room = s.page.evaluate(ROOM)
    expect(room["rects"] == 0 and room["display"] == "none", f"a thing holding only a placeholder takes no room: {room}")
    fixture.shot(s.page, "empty")
    s.page.evaluate("Reveal.slide(2, 0, -1)")
    points = s.page.evaluate(POINTS)
    expect(points["words"]["x"] < points["width"] / 2 and abs(points["words"]["x"] - points["heading"]["x"]) < 1,
           f"words after a list of placeholders stay in the left column, at its left edge: {points}")
    fixture.shot(s.page, "points")
    expect(not s.errors, f"no script errors: {s.errors[:3]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
