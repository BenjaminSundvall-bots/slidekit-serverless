#!/usr/bin/env python3
"""The format painter (review item 19), on a throw-away copy of the library:
- the brush copies a text's format and one click gives it to another text (size and colour classes, alignment, bold),
  then the brush is put away; one Ctrl+Z;
- a shape's format onto another shape (fill, outline, width, dashes; its kind kept), and its outline onto a line;
- a text's format offered to a shape is refused with a word, the brush still armed; Esc puts it away, the selection kept;
- a double click on the brush paints several things until Esc; Edit → Paste format (Ctrl+Alt+Shift+V) gives the format
  to what is selected, and to the words selected while typing; the library valid.

usage: painter-check.py [--shots DIR]
"""
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


SLIDE = """<section id="{id}">
  <div class="el el-text" id="hd" data-fill="panel" data-stroke="#ff0000" data-width="4" data-dash="double" data-radius="0"><h2>Painter</h2></div>
  <div class="el el-text" id="src"><p class="size-l tone-accent" style="text-align:center"><b>Big accent</b></p></div>
  <div class="el el-text" id="dst"><p>plain words here</p></div>
  <div class="el el-text" id="dst2"><p>second plain</p></div>
  <div class="el el-text" id="lst">
    <ul>
      <li>One</li>
      <li>Two</li>
    </ul>
  </div>
  <div class="el el-shape" id="sa" style="position:absolute; left:820px; top:140px; width:180px; height:110px"><svg class="shape" data-shape="rect" data-fill="accent" data-stroke="text" data-width="6" data-dash="dash" aria-hidden="true"></svg></div>
  <div class="el el-shape" id="sb" style="position:absolute; left:1040px; top:140px; width:180px; height:110px"><svg class="shape" data-shape="ellipse" data-fill="panel" aria-hidden="true"></svg></div>
  <div class="el el-line" id="la" style="position:absolute; left:820px; top:330px; width:400px; height:24px"><svg class="shape" data-shape="line" data-from="0.05,0.5" data-to="0.95,0.5" aria-hidden="true"></svg></div>
</section>
"""


def main():
    s = fixture.session(slides={"painter/one": SLIDE}, talks={"painter": {"title": "Painter", "theme": {"name": "generic"}, "outline": [{"slide": "painter/one"}]}},
                        viewport=(1500, 900), timeout=8000, url="/editor/?talk=painter", ready=".reveal .present #src", settle=600)
    page, text, key = s.page, s.text, s.key
    present = ".reveal .slides section.present"
    armed = lambda: page.evaluate("SlidePainter.armed()")  # noqa: E731

    # Format 2.0: the id and the box look are on a thing's wrapper; a text's classes, a shape's kind, fill and outline
    # are on the element it holds.
    def tags(id_):
        """The wrapper's opening tag and the opening tag of what it holds."""
        m = re.search(rf'(<div [^>]*\bid="{id_}"[^>]*>)\s*(<[a-z0-9]+\b[^>]*>)', text())
        return (m.group(1), m.group(2)) if m else ("", "")

    def tag(id_):
        return tags(id_)[1]

    def whole(id_):
        m = re.search(rf'<div [^>]*\bid="{id_}"[^>]*>.*?</div>', text(), re.S)  # (no <div> inside these things)
        return m.group(0) if m else ""

    def click(id_):
        b = page.locator(f"{present} #{id_}").first.bounding_box()
        page.mouse.click(b["x"] + min(30, b["width"] / 2), b["y"] + b["height"] / 2)
        page.wait_for_timeout(350)

    def shape(id_):
        b = page.locator(f"{present} #{id_} .geom").first.bounding_box()
        page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        page.wait_for_timeout(350)

    def away():
        key("Escape", 150)
        key("Escape", 150)

    original = text()

    # Text onto text with the brush: classes, alignment, bold; the brush put away; one Ctrl+Z.
    click("src")
    page.click('[data-tool="painter"]')
    page.wait_for_timeout(200)
    expect(armed() and page.evaluate("document.documentElement.classList.contains('edit-painting')"), "the brush is not armed after a click on it")
    s.shot("painter-armed")
    click("dst")
    d = whole("dst")
    expect('class="size-l tone-accent"' in d and "text-align:center" in d.replace(" ", "") and "<b>plain words here</b>" in d,
           f"text onto text gave {d!r}")
    expect(not armed(), "the brush stays armed after one paint")
    key("Control+z", 500)
    expect(text() == original, "one Ctrl+Z does not take the painted format back")

    # Shape onto shape (Ctrl+Alt+C), its kind kept; then its outline onto a line.
    away()
    shape("sa")
    key("Control+Alt+c", 200)
    expect(armed(), "Ctrl+Alt+C does not arm the brush")
    shape("sb")
    t = tag("sb")
    expect('data-shape="ellipse"' in t and 'data-fill="accent"' in t and 'data-stroke="text"' in t and 'data-width="6"' in t and 'data-dash="dash"' in t,
           f"shape onto shape gave {t}")
    away()
    shape("sa")
    key("Control+Alt+c", 200)
    b = page.locator(f"{present} #la .geom").bounding_box()
    page.mouse.click(b["x"] + b["width"] * 0.3, b["y"] + b["height"] / 2)
    page.wait_for_timeout(400)
    t = tag("la")
    expect('data-stroke="text"' in t and 'data-width="6"' in t and 'data-dash="dash"' in t and "data-fill" not in t, f"a shape's outline onto a line gave {t}")

    # A text's format offered to a shape: refused, the brush still armed; Esc puts it away, the shape still selected.
    away()
    click("src")
    page.click('[data-tool="painter"]')
    page.wait_for_timeout(200)
    before = whole("sa")
    shape("sa")
    expect(whole("sa") == before and armed(), "a text's format went on a shape, or the brush was put away")
    key("Escape", 250)
    expect(not armed() and page.evaluate("SlideToolbar.kindOf()") == "shape", "Esc did not put the brush away alone (the selection kept)")

    # A double click keeps the brush for several things, until Esc.
    away()
    click("src")
    page.dblclick('[data-tool="painter"]')
    page.wait_for_timeout(250)
    click("dst2")
    click("lst")
    expect('class="size-l tone-accent"' in tag("dst2") and 'class="size-l tone-accent"' in tag("lst") and armed(), f"the sticky brush: {tag('dst2')} {tag('lst')}, armed {armed()}")
    expect(whole("lst").count("<b>") == 2, f"the list's items are not each bold: {whole('lst')!r}")
    key("Escape", 250)
    expect(not armed(), "Esc does not put the sticky brush away")

    # The box's look (2026-12-04): a boxed heading onto a lone paragraph (put in a text box), onto a shape (the double
    # dash stays off it), and a shape's look onto the heading; one Ctrl+Z each.
    away()
    before = text()
    click("hd")
    page.click('[data-tool="painter"]')
    page.wait_for_timeout(200)
    click("dst")
    m = re.search(r'<div class="el el-text" id="dst"[^>]*>', text())  # (the paragraph's id moves to its box)
    box_tag = m.group(0) if m else ""
    expect(all(f'{a}="{v}"' in box_tag for a, v in (("data-fill", "panel"), ("data-stroke", "#ff0000"), ("data-width", "4"), ("data-dash", "double"), ("data-radius", "0"))),
           f"a heading's box onto a paragraph gave {box_tag or whole('dst')!r}")
    key("Control+z", 500)
    expect(text() == before, "one Ctrl+Z did not take the box look back off the paragraph")
    away()
    click("hd")
    page.click('[data-tool="painter"]')
    page.wait_for_timeout(200)
    shape("sb")
    t = tag("sb")
    expect('data-fill="panel"' in t and 'data-stroke="#ff0000"' in t and 'data-width="4"' in t and 'data-radius="0"' in t and "data-dash" not in t and 'data-shape="ellipse"' in t,
           f"a heading's box onto a shape gave {t}")
    key("Control+z", 500)
    expect(text() == before, "one Ctrl+Z did not take the box look back off the shape")
    away()
    shape("sa")
    key("Control+Alt+c", 200)
    click("hd")
    w, t = tags("hd")  # (the look on the heading's wrapper)
    expect(t.startswith("<h2") and 'data-fill="accent"' in w and 'data-stroke="text"' in w and 'data-width="6"' in w and 'data-dash="dash"' in w and "data-radius" not in w,
           f"a shape's look onto the heading gave {w}{t}")
    key("Control+z", 500)
    expect(text() == before, "one Ctrl+Z did not take the shape's look back off the heading")
    away()
    click("src")  # (the text's format copied again for Paste format below)
    key("Control+Alt+c", 200)
    key("Escape", 200)

    # Paste format by its key onto what is selected, and onto the words selected while typing.
    away()
    click("dst")
    key("Control+Alt+Shift+v", 500)
    expect('class="size-l tone-accent"' in tag("dst"), f"Ctrl+Alt+Shift+V gave {tag('dst')}")
    key("Control+z", 500)
    away()
    click("dst")
    click("dst")  # (a second click types)
    page.wait_for_timeout(300)
    key("Home", 100)
    key("Control+Shift+ArrowRight", 150)
    key("Control+Alt+Shift+v", 600)
    away()
    d = whole("dst")
    expect(re.search(r'<b><span class="tone-accent">plain\s*</span></b>|<span class="tone-accent"><b>plain\s*</b></span>', d) is not None and "size-l" not in d,
           f"the words selected while typing got {d!r} (want bold and the accent as a class, no size)")

    page.keyboard.press("Control+s")
    page.wait_for_timeout(1200)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
