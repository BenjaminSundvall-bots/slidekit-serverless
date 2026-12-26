#!/usr/bin/env python3
"""A text box's direction and columns (format SPEC, text boxes: data-direction, data-columns), on a throw-away copy of the library.

The viewer draws each way a box's lines run: down (read from the top), up (read from the bottom), vertical (East Asian:
lines from right to left, CJK letters upright) and stacked (letters upright, lines from left to right), and a box's text
in two or three columns side by side. In the editor, Format → Text direction on a paragraph placed by hand puts it in a
text box turned down, its place kept and its width and height swapped (its height kept inside the slide), one Ctrl+Z taking it back; Columns in the box
gives it two columns. The converters carry both: deck_in → the model → pptx_out (bodyPr vert, numCol) → pptx_in →
deck_out, the same words back; beamer_out turns a turned box placed by hand and says what Beamer lacks. The validator
refuses a direction or a number of columns the format lacks.

usage: direction-check.py [--shots DIR]
"""
import os
import re
import shutil
import sys
import zipfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

sys.path.insert(0, deck.APP)
from convert import beamer_out, deck_in, deck_out, pptx_in, pptx_out  # noqa: E402

WORDS = "Words that run on from one column into the next, as in a newspaper, long enough to fill two of them. " * 3
SLIDES = {
    "turned/ways": '<section id="{id}">\n  <div class="el el-text"><h2>Ways</h2></div>\n'
                   '  <div class="el el-text" id="down" data-direction="down" data-fit="fixed" style="position:absolute; left:100px; top:150px; width:80px; height:420px"><p>Turned down</p></div>\n'
                   '  <div class="el el-text" id="up" data-direction="up" data-fit="fixed" style="position:absolute; left:220px; top:150px; width:80px; height:420px"><p>Turned up</p></div>\n'
                   '  <div class="el el-text" id="cjk" data-direction="vertical" data-fit="fixed" style="position:absolute; left:340px; top:150px; width:160px; height:420px"><p>縦書きの文章です</p><p>二行目</p></div>\n'
                   '  <div class="el el-text" id="stack" data-direction="stacked" data-fit="fixed" style="position:absolute; left:540px; top:150px; width:120px; height:420px"><p>ABC</p></div>\n'
                   f'  <div class="el el-text" id="cols" data-columns="2" style="position:absolute; left:700px; top:150px; width:520px; font-size:24px"><p>{WORDS}</p></div>\n'
                   '</section>\n',
    # (a folder whose name no slide of tests/library has: the folder is the slide's id)
    "turned/flat": '<section id="{id}">\n'
                    '  <div class="el el-text"><h2>Plain</h2></div>\n'
                    '  <div class="el el-text" id="plain" style="position:absolute; left:100px; top:300px; width:600px"><p>A paragraph to turn</p></div>\n'
                    '</section>\n',
}


def setup(work):
    deck.save("turned", {"title": "Turned", "meta": {"date": "auto"}, "outline": [{"slide": "turned/ways"}, {"slide": "turned/flat"}]})


# The text's letters as drawn, first and last ([left, top, width, height]: a turned letter is wider than it is high), and
# the lines' left edges: the way it reads.
READ = """(sel) => { const e = document.querySelector('.reveal .present ' + sel); if (!e) return null; const s = getComputedStyle(e);
  const t = e.querySelector('p').firstChild, r = document.createRange(), at = (i) => { r.setStart(t, i); r.setEnd(t, i + 1); const b = r.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; };
  r.selectNodeContents(e); const lefts = [...new Set([...r.getClientRects()].map((b) => Math.round(b.left)))];
  return { mode: s.writingMode, orient: s.textOrientation, cols: s.columnCount, first: at(0), last: at(t.length - 1), lefts }; }"""


def main():
    s = fixture.session(setup=setup, slides=SLIDES, viewport=(1700, 950), timeout=8000)
    page = s.page
    # ---- the viewer draws each way
    s.goto("/presentations/turned/?single#/0", "html.deck-ready", 400)
    down, up, cjk, stack, cols = (page.evaluate(READ, "#" + k) for k in ("down", "up", "cjk", "stack", "cols"))
    expect(down and down["mode"] == "vertical-rl" and down["orient"] == "sideways" and down["first"][1] < down["last"][1] and down["first"][3] < down["first"][2],
           f"down is not read from the top, its letters turned: {down}")
    expect(up and up["first"][1] > up["last"][1] and up["first"][3] < up["first"][2], f"up is not read from the bottom, its letters turned: {up}")
    expect(cjk and cjk["mode"] == "vertical-rl" and cjk["orient"] == "mixed" and cjk["first"][1] < cjk["last"][1], f"vertical is not East Asian writing: {cjk}")
    lines = page.evaluate("[...document.querySelectorAll('.reveal .present #cjk p')].map((p) => Math.round(p.getBoundingClientRect().left))")
    expect(len(lines) == 2 and lines[0] > lines[1], f"vertical's second line is not left of its first: {lines}")
    expect(stack and stack["mode"] == "vertical-lr" and stack["orient"] == "upright" and stack["first"][1] < stack["last"][1], f"stacked is not letters upright one under another: {stack}")
    expect(cols and cols["cols"] == "2" and len(cols["lefts"]) >= 2 and max(cols["lefts"]) - min(cols["lefts"]) > 200, f"the text is not in two columns side by side: {cols}")
    tops = page.evaluate("""(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.reveal .present #cols p'));
      const rs = [...r.getClientRects()], left = Math.min(...rs.map((b) => b.left)); return [rs.find((b) => b.left <= left + 1).top, rs.find((b) => b.left > left + 100).top]; })()""")
    expect(abs(tops[0] - tops[1]) <= 2, f"the two columns do not start at the same height: {tops}")
    s.shot("ways")
    # ---- the editor: Text direction turns a paragraph placed by hand; Columns in the box
    s.goto("/editor/?talk=turned#/1", "html.deck-ready.editing", 600)
    before = s.text()
    s.pick("#plain")
    s.tool("text-direction", "text-direction-down", wait=300)
    line = s.line("A paragraph to turn") or s.line("el-text")
    box = next((x for x in s.text().splitlines() if "el-text" in x and "A paragraph to turn" in x), "")  # (not the title's)
    size = {k: int(m[1]) if m else 0 for k in ("left", "top", "width", "height") for m in [re.search(rf"(?<![\w-]){k}:\s*(\d+)px", box)]}
    expect('data-direction="down"' in box and size["left"] == 100 and size["top"] == 300 and size["height"] == 420 and 20 < size["width"] < 120 and 'data-fit="fixed"' in box,
           f"Text direction ▸ Turned down did not turn the paragraph in a text box of its swapped size (600 high, kept inside the slide: 420) at its place: {box!r} {line!r}")
    drawn = page.evaluate(READ, 'div.el-text[data-direction="down"]')
    expect(drawn and drawn["first"][1] < drawn["last"][1], f"the editor does not draw it turned: {drawn}")
    s.shot("editor-down")
    s.undo()
    expect(s.text() == before, "one Ctrl+Z did not take Text direction back")
    s.pick("#plain")
    if not page.locator('.tb-context [data-tool="text-columns"]').count():  # (folded for room into its group's button)
        page.locator('.tb-context [data-holds~="text-columns"]').first.click()
        page.locator('.tb-menu [data-item="text-columns"]').click()
        page.locator('.tb-menu [data-item="text-columns-2"]').click()
        page.wait_for_timeout(300)
    else:
        s.tool("text-columns", "text-columns-2", wait=300)
    expect('data-columns="2"' in s.line('id="plain"'), f"Columns in the box ▸ Two columns did not give the box two columns: {s.line('id=\"plain\"')!r}")
    s.undo()
    expect(s.text() == before, "one Ctrl+Z did not take Columns in the box back")
    # ---- the converters: the tool's file → PowerPoint → the tool's file, and Beamer
    p = deck_in.read("turned")
    boxes = {b.paragraphs[0].runs[0].text[:8]: b for b in p.slides[0].boxes if b.paragraphs and b.paragraphs[0].runs}
    expect([boxes[k].direction if k in boxes else None for k in ("Turned d", "Turned u", "縦書きの文章です", "ABC")] == ["down", "up", "vertical", "stacked"]
           and "Words th" in boxes and boxes["Words th"].text_columns == 2,
           f"deck_in does not read the directions and columns: {[(k, b.direction, b.text_columns) for k, b in boxes.items()]}")
    out = os.path.join(s.scratch, "turned.pptx")
    pptx_out.write(p, out)
    with zipfile.ZipFile(out) as z:
        xml = z.read("ppt/slides/slide1.xml").decode()
    expect(all(f'vert="{v}"' in xml for v in ("vert", "vert270", "eaVert", "wordArtVert")) and 'numCol="2"' in xml, "pptx_out does not write bodyPr's vert and numCol")
    back = pptx_in.read(out)
    found = sorted((b.direction, b.text_columns) for b in back.slides[0].boxes if b.direction or b.text_columns > 1)
    expect(found == [("", 2), ("down", 1), ("stacked", 1), ("up", 1), ("vertical", 1)], f"pptx_in does not read them back: {found}")
    name, _ = deck_out.write(back, "turned-back")
    folder = os.path.join(deck.HOME, "slides", name)
    written = "".join(open(os.path.join(folder, d, "slide.html"), encoding="utf-8").read() for d in sorted(os.listdir(folder)) if os.path.isfile(os.path.join(folder, d, "slide.html")))
    expect(all(f'data-direction="{v}"' in written for v in ("down", "up", "vertical", "stacked")) and 'data-columns="2"' in written,
           f"deck_out does not write them: {re.findall(r'data-(?:direction|columns)=.[a-z0-9]+', written)}")
    tex = os.path.join(s.scratch, "turned.tex")
    beamer_out.write(p, tex)
    with open(tex, encoding="utf-8") as f:
        body = f.read()
    report = " ".join(text for _, text in p.simplified)
    expect("rotate=-90" in body and "rotate=90" in body and "vertically or stacked runs across" in report and "columns are one column" in report,
           f"beamer_out does not turn the turned boxes and say the rest: {report!r}")
    # ---- the validator refuses what the format lacks
    bad = os.path.join(s.scratch, "bad")
    shutil.copytree(s.work, bad, ignore=shutil.ignore_patterns(".git"))
    path = os.path.join(bad, "slides", "turned", "ways", "slide.html")
    with open(path, encoding="utf-8") as f:
        text = f.read()
    with open(path, "w", encoding="utf-8") as f:
        f.write(text.replace('data-direction="up"', 'data-direction="sideways"').replace('data-columns="2"', 'data-columns="5"'))
    errors = [e["text"] for e in fixture._format.validate(bad).errors]
    expect(any("sideways" in e for e in errors) and any('"5"' in e for e in errors), f"the validator takes a direction or columns the format lacks: {errors[:3]}")
    shutil.rmtree(bad)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
