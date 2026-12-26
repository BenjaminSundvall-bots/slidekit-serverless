#!/usr/bin/env python3
"""A layout made in the layout editor places a slide's things where its slots say, everywhere, and is shown by its name.

A tester's report (2026-12-02): a custom layout put a slide's elements in odd places and showed the
wrong name in the editor. The causes, each checked here on a slide with a heading, a text and a
picture (a slide of a picture, a heading and a text given each layout in turn):
- a copy of a built-in layout whose slots were not moved kept rules that named the original's
  class, so it drew as plain: it is drawn as the original, also in the theme's look (a copy of the
  title layout is a title slide in LiU's colours);
- a copy with a moved slot puts the picture in that slot;
- in a new layout, a slot that takes anything took the heading away from the title slot: it
  takes the first thing no other slot took;
- a slide in a layout of the library's own that opens with <h1> was made a title slide (deck.js);
- the editor's layout gallery showed the file name, not the name shown, and a copy was called
  "<label> (copy)": the gallery shows the label, a copy and a new layout are named after their name.
The places are the same in the viewer, the editor and an export.

usage: custom-layouts-check.py [--shots DIR]
"""
import json
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)
SLIDE = 5  # the fixture talk "check": the slide written here (img, h2, p)
BARE = """<section id="image-left" class="two-col">
  <div class="el el-picture"><img src="robot.svg" alt="A small robot"></div>
  <div class="el el-text"><h2>Picture on the left</h2></div>
  <div class="el el-text"><p>The text keeps to its own half of the slide.</p></div>
</section>
"""


# Where each of the slide's things is (what its wrapper holds), in slide pixels from the slide's corner: {tag: (x, y, w, h)}.
BOXES = """(sel) => { const s = document.querySelector(sel); const r = s.getBoundingClientRect(), k = r.width / 1280;
  return Object.fromEntries([...s.querySelectorAll('.slide-body > .el > :is(img, h1, h2, p)')].map((e) => { const b = e.getBoundingClientRect();
    return [e.localName, [(b.x - r.x) / k, (b.y - r.y) / k, b.width / k, b.height / k].map(Math.round)]; })); }"""


def near(a, b, slack=3):
    return a.keys() == b.keys() and all(abs(x - y) <= slack for k in a for x, y in zip(a[k], b[k]))


def inside(box, slot, slack=2):
    x, y, w, h = box
    return x >= slot["x"] - slack and y >= slot["y"] - slack and x + w <= slot["x"] + slot["w"] + slack and y + h <= slot["y"] + slot["h"] + slack


def main():
    session = fixture.session(viewport=(1280, 720))
    page, base, work, scratch, post = session.page, session.base, session.work, session.scratch, session.post

    def layout(name):
        with open(os.path.join(work, "layouts", name + ".json"), encoding="utf-8") as f:
            return json.load(f)

    slide = os.path.join(work, "slides", "examples", "image-left", "slide.html")
    original = BARE

    picture = next(line for line in original.splitlines(True) if "<img" in line)

    def give(name, heading="h2", picture_first=True):
        text = original if picture_first else original.replace(picture, "").replace("</h2></div>\n", "</h2></div>\n" + picture)
        text = text.replace('class="two-col"', f'class="{name}"').replace("<h2>", f"<{heading}>").replace("</h2>", f"</{heading}>")
        with open(slide, "w", encoding="utf-8") as f:
            f.write(text)

    # --- the layouts, made as the layout editor makes them
    post("/api/look/duplicate", {"kind": "layout", "name": "two-col", "to": "dup-left"})
    post("/api/look/duplicate", {"kind": "layout", "name": "title", "to": "my-title"})
    post("/api/look/duplicate", {"kind": "layout", "name": "two-col", "to": "moved-left"})
    dup = layout("dup-left")
    expect(dup.get("label") == "Dup left" and any(".reveal section.dup-left" in line for line in dup["css"]) and not any("section.two-col" in line for line in dup["css"]),
           f"a copy is named after its name and its rules name its own class: {dup.get('label')}, {dup.get('css')}")
    moved = layout("moved-left")
    for k, s in enumerate(moved["slots"]):
        s["x"] = 664 if k == 1 else 64
    post("/api/look/save", {"kind": "layout", "name": "moved-left", "data": {**moved, "positioned": True}})
    moved = layout("moved-left")
    slots = moved["slots"]
    three = [{"default": "heading", "x": 80, "y": 40, "w": 1120, "h": 100},
             {"x": 800, "y": 200, "w": 400, "h": 300},
             {"x": 80, "y": 200, "w": 640, "h": 440}]
    post("/api/look/save", {"kind": "layout", "name": "three", "data": {"label": "Three", "positioned": True, "slots": three}})
    # A copy made before copies had their own rules (its CSS still names two-col) draws as one made now.
    old = {**dup, "name": "old-left", "label": "Two columns (copy)", "css": [line.replace("dup-left", "two-col") for line in dup["css"]]}
    with open(os.path.join(work, "layouts", "old-left.json"), "w", encoding="utf-8") as f:
        json.dump(old, f)

    def viewer(name, heading="h2", picture_first=True):
        give(name, heading, picture_first)
        page.goto(f"{base}/presentations/check/")
        page.wait_for_selector("html.deck-ready")
        page.evaluate(f"Reveal.slide({SLIDE})")
        page.evaluate("document.fonts.ready")
        fixture.shot(page, f"viewer-{name}")
        return page.evaluate(BOXES, "section.present")

    builtin = viewer("two-col")
    for name in ("dup-left", "old-left"):
        got = viewer(name)
        expect(near(got, builtin), f"{name}, a copy of two-col with no slot moved, draws as two-col: {got} vs {builtin}")
    got = viewer("moved-left")
    expect(inside(got["img"], slots[1]) and got["img"][0] >= 600 and inside(got["h2"], slots[0]),
           f"a copy with the picture's slot moved right puts it there, the heading in its slot: {got}")
    moved_boxes = got
    # The heading first, then the picture, then the text: the slot that takes anything gets the picture.
    got = viewer("three", picture_first=False)
    expect(inside(got["h2"], three[0]) and inside(got["img"], three[1]) and inside(got["p"], three[2]),
           f"a slot that takes anything takes what no other slot took, not the heading: {got}")
    give("three", "h1", picture_first=False)
    page.goto(f"{base}/presentations/check/")
    page.wait_for_selector("html.deck-ready")
    page.evaluate(f"Reveal.slide({SLIDE})")
    classes = page.evaluate("document.querySelector('section.present').className")
    got = page.evaluate(BOXES, "section.present")
    expect("title" not in classes.split() and inside(got["h1"], three[0]), f"a slide in a library layout that opens with <h1> is not made a title slide: {classes}, {got}")
    # A copy of the title layout looks like a title slide in the theme (LiU: white text on its colour).
    give("title", "h1")
    page.goto(f"{base}/presentations/check/")
    page.wait_for_selector("html.deck-ready")
    page.evaluate(f"Reveal.slide({SLIDE})")
    look = "(() => { const s = document.querySelector('section.present'); return [getComputedStyle(s).getPropertyValue('--slide-background').trim(), getComputedStyle(s).color]; })()"
    title_look = page.evaluate(look)
    give("my-title", "h1")
    page.goto(f"{base}/presentations/check/")
    page.wait_for_selector("html.deck-ready")
    page.evaluate(f"Reveal.slide({SLIDE})")
    expect(title_look[0] and page.evaluate(look) == title_look, f"a copy of the title layout has the theme's title look: {page.evaluate(look)} vs {title_look}")

    # --- the editor: the same places, and the gallery shows the names shown
    give("moved-left")
    page.set_viewport_size({"width": 1600, "height": 1000})
    page.goto(f"{base}/editor/?talk=check")
    page.wait_for_selector(".edit-context [data-tool='layout']")
    page.evaluate(f"Reveal.slide({SLIDE})")
    page.wait_for_timeout(500)
    got = page.evaluate(BOXES, "section.present")
    expect(near(got, moved_boxes), f"the editor draws the moved copy as the viewer does: {got} vs {moved_boxes}")
    page.click(".edit-context [data-tool='layout']")
    page.wait_for_selector(".edit-gallery .sp-card")
    fixture.shot(page, "editor-gallery")
    names = dict(page.eval_on_selector_all(".edit-gallery .sp-card", "(all) => all.map((t) => [t.dataset.layout, t.querySelector('.sp-card-name').textContent])"))
    current = page.eval_on_selector_all(".edit-gallery .sp-card.on", "(all) => all.map((t) => t.dataset.layout)")
    expect(names.get("dup-left") == "Dup left" and names.get("three") == "Three" and names.get("two-col") == "Two columns" and names.get("plain") == "Plain" and current == ["moved-left"],
           f"the gallery shows each layout's name shown, and marks the slide's: {names}, {current}")
    page.keyboard.press("Escape")

    # --- an export draws it as the viewer does
    exported = os.path.join(scratch, "check.html")
    made = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--out", exported], cwd=scratch,
                          capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": work})
    page.set_viewport_size({"width": 1280, "height": 720})
    page.goto("file://" + exported)
    page.wait_for_selector("html.deck-ready")
    page.evaluate(f"Reveal.slide({SLIDE})")
    got = page.evaluate(BOXES, "section.present")
    expect(made.returncode == 0 and near(got, moved_boxes), f"an export draws the moved copy as the viewer does: {got} vs {moved_boxes} {made.stderr[-300:]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
