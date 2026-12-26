#!/usr/bin/env python3
"""Linked areas go through the exports where the slide draws them.

A check's own library holds two slides: Two columns with "Text runs on into the right column", four lists on the
left of which the last ones run over into the right column above that column's own line; and a layout of the
library's own with three areas linked in a chain (2 into 3, 3 into 4), nine lists in the first. Checked: the viewer
sends what runs over on, in order, column by column; the exported HTML file draws each thing where the viewer does;
the PowerPoint and Beamer exports keep every thing, in the slide's order. Known and only said, not failed on: both
write an area's things in that area, so what the slide sends on into the next area is not where the slide draws it. Run by `./slide check --browser`.

usage: linked-export-check.py [--shots DIR]
"""
import json
import os
import re
import subprocess
import sys
import zipfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402

LISTS = lambda count: "".join(f"""    <div class="el el-text" id="part-{k}">  # noqa: E731
      <ul>
""".replace("  # noqa: E731", "") + "".join(f"        <li>Point {3 * k + n}</li>\n" for n in range(3)) + """      </ul>
    </div>
""" for k in range(count))
LINKED = """<section id="linked" class="two-col" data-layout="two-col {version}">
  <div data-area="1">
    <div class="el el-text"><h2>Linked</h2></div>
  </div>
  <div data-area="2" data-continues="3">
""" + LISTS(4) + """  </div>
  <div data-area="3">
    <div class="el el-text" id="own"><p>The right column's own</p></div>
  </div>
</section>
"""
CHAIN = """<section id="chain" class="three" data-layout="three {version}">
  <div data-area="1">
    <div class="el el-text"><h2>Chain</h2></div>
  </div>
  <div data-area="2" data-box="0.05 0.22 0.28 0.58" data-continues="3">
""" + LISTS(9) + """  </div>
  <div data-area="3" data-box="0.36 0.22 0.28 0.58" data-continues="4"></div>
  <div data-area="4" data-box="0.67 0.22 0.28 0.58"></div>
</section>
"""
THREE = {"name": "three", "label": "Three", "positioned": False, "css": [], "slots": [
    {"default": "heading", "x": 64, "y": 36, "w": 1152, "h": 96},
    {"x": 64, "y": 158, "w": 358, "h": 418, "box": [0.05, 0.22, 0.28, 0.58], "continues": 3},
    {"x": 461, "y": 158, "w": 358, "h": 418, "box": [0.36, 0.22, 0.28, 0.58], "continues": 4},
    {"x": 858, "y": 158, "w": 358, "h": 418, "box": [0.67, 0.22, 0.28, 0.58]}]}
# Where each thing with an id is drawn, in the slide's own pixels: {id: [left, top]}.
PLACES = """() => { const s = document.querySelector('.reveal .slides section.present'), k = Reveal.getScale(), o = document.querySelector('.reveal .slides').getBoundingClientRect();
  return Object.fromEntries([...s.querySelectorAll('.el[id]')].map((e) => { const b = e.getBoundingClientRect(); return [e.id, [Math.round((b.left - o.left) / k), Math.round((b.top - o.top) / k)]]; })); }"""
EMU = 9525  # PowerPoint's units in a pixel


def boxes(path, slide):
    """A slide of a .pptx: [(its text, left, top in px)] for every shape with words."""
    with zipfile.ZipFile(path) as z:
        xml = z.read(f"ppt/slides/slide{slide}.xml").decode("utf-8")
    found = []
    for shape in re.findall(r"<p:sp>.*?</p:sp>", xml, re.S):
        off, words = re.search(r'<a:off x="(-?\d+)" y="(-?\d+)"', shape), " ".join(re.findall(r"<a:t>([^<]*)</a:t>", shape))
        if off and words:
            found.append((words, round(int(off.group(1)) / EMU), round(int(off.group(2)) / EMU)))
    return found


def main():
    def setup(work):
        import areas  # noqa: PLC0415  (app/backend/areas.py: a layout's version)
        os.makedirs(os.path.join(work, "layouts"), exist_ok=True)
        with open(os.path.join(work, "layouts", "three.json"), "w", encoding="utf-8") as f:
            json.dump(THREE, f)
        layouts = areas.load_layouts(work)
        for name, text, layout in (("linked", LINKED, "two-col"), ("chain", CHAIN, "three")):
            os.makedirs(os.path.join(work, "slides", "flow", name))
            with open(os.path.join(work, "slides", "flow", name, "slide.html"), "w", encoding="utf-8") as f:
                f.write(text.format(version=areas.version(layouts[layout])))
        deck.save("flow", {"title": "Flow", "theme": {"name": "generic"}, "outline": [{"slide": "flow/linked"}, {"slide": "flow/chain"}]})

    session = fixture.session(setup=setup, viewport=(1280, 760))
    page, work = session.page, session.work
    env = {**os.environ, "SLIDE_DECK_HOME": work}
    run = lambda *arguments: subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), *arguments], capture_output=True, text=True, env=env)  # noqa: E731

    # The viewer: what runs over goes on in the next area, in order.
    drawn = {}
    for name in ("linked", "chain"):
        session.goto(f"/presentations/flow/?single#{name}", "html.deck-ready", 900)
        drawn[name] = page.evaluate(PLACES)
        session.shot(f"linked-export-{name}")
    two, three = drawn["linked"], drawn["chain"]
    lefts = sorted({x for x, _y in two.values()})
    expect(len(lefts) == 2 and two["part-0"][0] == lefts[0] and two["part-3"][0] == lefts[1] and two["own"][0] == lefts[1] and two["own"][1] > two["part-3"][1],
           f"the viewer sends the last lists on into the right column, above that column's own line: {two}")
    columns = sorted({x for x, _y in three.values()})
    order = [columns.index(three[f"part-{k}"][0]) for k in range(9)]
    expect(len(columns) == 3 and order == sorted(order) and order[0] == 0 and order[-1] == 2, f"a chain of three linked areas fills column by column, in order: {order}, {three}")

    # The exported HTML file draws each thing where the viewer does.
    out = os.path.join(session.scratch, "out")
    os.makedirs(out)
    made = run("export", "flow", "--out", os.path.join(out, "flow.html"))
    file = next((os.path.join(folder, f) for folder, _d, files in os.walk(out) for f in files if f.endswith(".html")), None)
    if expect(file, f"the HTML export made a file: {made.stdout[-300:]} {made.stderr[-300:]}"):
        for name in ("linked", "chain"):
            page.goto(f"file://{file}?single#{name}")
            page.wait_for_selector("html.deck-ready")
            page.wait_for_timeout(900)
            got = page.evaluate(PLACES)
            far = {k: (v, got.get(k)) for k, v in drawn[name].items() if not got.get(k) or abs(got[k][0] - v[0]) > 3 or abs(got[k][1] - v[1]) > 3}
            expect(not far, f"the exported HTML draws {name}'s things where the viewer does (viewer, file): {far}")

    # What the viewer draws in each column: [(left, top of its first thing, the words of its things in order)], left to right.
    def columns(places):
        found = {}
        for key, (x, y) in sorted(places.items(), key=lambda item: item[1][1]):
            words = "The right column's own" if key == "own" else " ".join(f"Point {3 * int(key.split('-')[1]) + n}" for n in range(3))
            found.setdefault(x, [x, y, []])[2].append(words)
        return [(x, y, " ".join(words)) for x, y, words in sorted(found.values())]

    # PowerPoint, measured in the browser: one text box for each area, holding the things the viewer draws there, where
    # the first of them stands. With --no-browser the heights are an estimate: every point kept in order, the rest said.
    for flag, close in (((), True), (("--no-browser",), False)):
        file = os.path.join(out, "flow-estimated.pptx" if flag else "flow.pptx")
        made = run("export", "flow", "--pptx", *flag, "--out", file)
        if not expect(os.path.isfile(file), f"the PowerPoint export made a file {flag}: {made.stdout[-300:]} {made.stderr[-300:]}"):
            continue
        for number, name in ((1, "linked"), (2, "chain")):
            shapes = boxes(file, number)
            points = [int(n) for words, _x, _y in shapes for n in re.findall(r"Point (\d+)", words)]
            expect(points == list(range(len(points))) and len(points) == 3 * sum(k.startswith("part-") for k in drawn[name]), f"PowerPoint {flag} keeps {name}'s points, in order: {points}")
            wrong = []
            for x, y, words in columns(drawn[name]):
                box = next((s for s in shapes if " ".join(s[0].split()) == words), None)
                if not box or abs(box[1] - x) > 40 or abs(box[2] - y) > 40:
                    wrong.append(((x, y, words), box))
            if close:
                expect(not wrong, f"PowerPoint has one text box for each column of {name} with the things the viewer draws there, within 40 px (the viewer's column, the box): {wrong}; all {shapes}")
            else:
                held = [len(re.findall(r"Point \d+", s[0])) for s in shapes if "Point" in s[0]]
                print(f"  linked-export: PowerPoint without a browser, {name}: {held} points a box, the viewer {[len(re.findall('Point', w)) for _x, _y, w in columns(drawn[name])]}")
                expect(len(held) > 1, f"PowerPoint without a browser still sends what runs over on in {name}: {held}")

    # Beamer: the areas side by side as columns, each with the things the viewer draws in it.
    made = run("export", "flow", "--beamer", "--out", os.path.join(out, "flow.tex"))
    tex = next((os.path.join(folder, f) for folder, _d, files in os.walk(out) for f in files if f.endswith(".tex")), None)
    if expect(tex, f"the Beamer export made a file: {made.stdout[-300:]} {made.stderr[-300:]}"):
        text = fixture.read(tex)
        for name, title in (("linked", "Linked"), ("chain", "Chain")):
            frame = next((f for f in re.findall(r"\\begin\{frame\}.*?\\end\{frame\}", text, re.S) if title in f), "")
            got = [[int(n) for n in re.findall(r"Point (\d+)", part)] for part in frame.split("\\begin{column}")[1:]]
            want = [[int(n) for n in re.findall(r"Point (\d+)", words)] for _x, _y, words in columns(drawn[name])]
            expect(got == want, f"Beamer has {name}'s columns with the points the viewer draws in each: {got}, the viewer {want}")

    # PDF: the viewer's own page printed, so what runs over stands beside the first column (read with pdftotext, when it is here).
    import shutil  # noqa: PLC0415
    made = run("export", "flow", "--pdf", "--out", os.path.join(out, "flow.pdf"))
    pdf = next((os.path.join(folder, f) for folder, _d, files in os.walk(out) for f in files if f.endswith(".pdf")), None)
    if not pdf:
        print(f"  linked-export: no PDF made here, not tried: {(made.stderr or made.stdout).strip()[-200:]}")
    elif not shutil.which("pdftotext"):
        print("  linked-export: pdftotext is not here; the PDF was made and not read")
    else:
        lines = subprocess.run(["pdftotext", "-layout", pdf, "-"], capture_output=True, text=True).stdout.splitlines()
        first = columns(drawn["linked"])[1][2].split(" Point")[0]  # (the first point of the right column)
        expect(any("Point 0" in line and first in line for line in lines), f"the PDF has {first} beside Point 0, as the viewer: {[line.strip() for line in lines if 'Point' in line][:6]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
