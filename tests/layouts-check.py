#!/usr/bin/env python3
"""The built-in layouts, six since 2026-12-22 (Title, Plain, Section header, Two columns, Statement, Blank): offered in
that order under their names, a new slide in each (deck.starter, with a video too) valid in the format and typed in as
any other; Blank without areas, what is put on it placed by hand. On a throw-away copy of the library.

usage: layouts-check.py [--shots DIR]
"""
import os
import re
import shutil
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate  # noqa: E402  (the format's own rules, at 2.0)

SIX = [["title", "Title"], ["plain", "Plain"], ["section", "Section header"], ["two-col", "Two columns"], ["statement", "Statement"], ["blank", "Blank"]]
SLIDES = {"columns": """<section id="{id}" class="two-col">
  <div class="el el-text"><h2>A picture and a list</h2></div>
  <div class="el el-picture"><img src="arena.svg" alt="The arena"></div>
  <div class="el el-text">
    <ul>
      <li>One point</li>
      <li>Another point</li>
    </ul>
  </div>
</section>
"""}

# Where things are, in slide pixels from the slide's corner (each in its wrapper: .slide-body > .el > what it holds).
MEASURE = """() => {
  const s = document.querySelector('.reveal .slides section.present'), r = s.getBoundingClientRect(), k = r.width / 1280;
  const at = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [(b.x - r.x) / k, (b.y - r.y) / k, b.width / k, b.height / k].map(Math.round); };
  return { imgs: [...s.querySelectorAll('.slide-body > .el > img')].map(at), h2: at(s.querySelector('.slide-body > .el > h2')), list: at(s.querySelector('.slide-body > .el > ul')) };
}"""


def setup(work):
    shutil.copy(os.path.join(work, "slides", "examples", "image-full", "arena.svg"), os.path.join(work, "slides", "six", "columns"))
    for name, _label in SIX:  # (a new slide as the editor's New slide makes it)
        folder = os.path.join(work, "slides", "six", "new-" + name)
        os.makedirs(folder)
        with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
            f.write(deck.with_areas(deck.starter(name, None, slide_id="new-" + name)))
    deck._INDEX["at"] = 0.0  # (read afresh: deck.save sees them)
    deck.save("layouts", {"title": "Layouts", "theme": {"name": "liu"}, "outline": [{"slide": "six/columns"}, *({"slide": "six/new-" + name} for name, _label in SIX)]})


def problems(work, path):
    """The format's errors in a slide's file."""
    findings = validate.Findings(work)
    validate.check_slide(findings, path, set(validate.RULES["builtin"]["layouts"]), {}, [])
    return [f"{f['line']}: {f['text']}" for f in findings.items if f["level"] == "error"]


def main():
    s = fixture.session(slides={"six/" + name: text for name, text in SLIDES.items()}, setup=setup,
                        viewport=(1280, 760), url="/editor/?talk=layouts&slide=six/new-two-col/slide.html", ready="html.deck-ready.editing", settle=300)
    page, base = s.page, s.base
    # The six, in order, in the gallery, each a new slide without an error.
    names = page.evaluate("(window.SLIDE_LOOKS.layouts || []).map((l) => [l.name, l.label.split(':')[0]])")
    page.locator(".edit-context [data-tool='layout'], .edit-context [data-group='Layout']").first.click()
    page.wait_for_selector(".edit-gallery")
    shown = page.evaluate("[...document.querySelectorAll('.edit-gallery .sp-card')].map((t) => t.dataset.layout)")
    expect(names == SIX and shown == [n for n, _l in SIX], f"the built-in layouts are the six, in order: {names}, the gallery {shown}")
    s.shot("gallery")
    page.keyboard.press("Escape")
    for name, _label in SIX:
        bad = problems(s.work, os.path.join(s.work, "slides", "six", "new-" + name, "slide.html"))
        expect(not bad, f"a new slide in {name} is valid: {bad}")
        if name == "blank":
            continue
        text = deck.new_text("A video", name, youtube="https://youtu.be/4RzodaTA6g4", start="90")
        expect(text.count("<youtube-video") == 1 and "<h2>A video</h2>" in text and (name == "plain" or f'class="{name}"' in text), f"./slide new with a video in {name}: {text}")
    # A text box on a new slide (T) goes in its first empty column.
    page.mouse.click(1000, 600)
    page.keyboard.press("Escape")
    page.keyboard.press("t")
    page.keyboard.type("Seven")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(2000)
    text = deck.read_slide("six/new-two-col/slide.html")
    expect(re.search(r'<div data-area="2">\s*<div class="el el-text"><p>Seven</p></div>', text), f"a text box on a new slide goes in its first empty column: {text}")
    # Blank (2026-12-11): no areas, no title, no placeholders. A new slide in it is an empty section; offered in the
    # gallery; chosen for a slide whose layout placed its things, each is placed by hand where it was drawn, nothing lost.
    new = deck.with_areas(deck.starter("blank", None, slide_id="new-blank"))
    expect(new == '<section id="new-blank" class="blank">\n</section>\n', f"a new Blank slide is an empty section: {new!r}")
    page.goto(f"{base}/editor/?talk=layouts&slide=six/columns/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(300)
    before = page.evaluate(MEASURE)
    page.evaluate("SlideEditor.host.setLayout('blank')")
    page.wait_for_timeout(400)
    after = page.evaluate(MEASURE)
    text = page.evaluate("SlideEditor.state().text")
    things = [line for line in text.splitlines() if line.startswith('  <div class="el ')]
    expect('class="blank"' in text and "data-area" not in text and "data-layout" not in text and "data-placeholder" not in text
           and len(things) == 3 and all("position:absolute" in t for t in things), f"Blank: no area, no placeholder, each thing placed by hand: {text}")
    # (where and how wide each is; a picture its height too; a text's height follows its words, in the theme's size)
    near = lambda a, b, n=3: a and b and all(abs(x - y) <= 2 for x, y in zip(a[:n], b[:n]))  # noqa: E731
    expect(near(before["h2"], after["h2"]) and near(before["imgs"][0], after["imgs"][0], 4) and near(before["list"], after["list"]),
           f"Blank: the things stay where they were drawn: {before} -> {after}")
    page.evaluate("SlideEditor.host.addText()")
    page.keyboard.type("Free")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.keyboard.press("Control+s")
    page.wait_for_timeout(700)
    path = os.path.join(s.work, "slides", "six", "columns", "slide.html")
    saved = fixture.read(path)
    free = next((line for line in saved.splitlines() if "Free" in line), "")
    expect('class="blank"' in saved and "position:absolute" in free, f"Blank: an inserted text is placed by hand: {saved}")
    bad = problems(s.work, path)
    expect(not bad, f"Blank: the saved slide is valid at format 2.0: {bad}")
    s.shot("blank")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
