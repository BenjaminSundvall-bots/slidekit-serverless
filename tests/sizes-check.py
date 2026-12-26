#!/usr/bin/env python3
"""Try a presentation's slide size (its "size": 16:9, 4:3, 16:10, A4; format SPEC) on a throw-away copy of the library.

A 4:3 presentation is drawn 960 × 720 (the reveal.js settings, the CSS variables, the slide's own box); a built-in
layout flows into the narrower slide (two columns side by side inside it, a full picture as wide as it); an area's
box in px is the 1280 px slide's, its left and width scaled; a thing placed by hand keeps its place, and one that
would run past the narrower right edge is drawn smaller to fit, where in the 16:9 presentation the same slide shows
it as written. In the editor it stays as written and is said once. File → Slide size… (no longer SOON) changes the
size in a small dialog, written to the presentation file, and 16:9 takes the key away again. A slide's picture (the
library page's) is 4:3. The validator refuses a size the format lacks. The lists of sizes in deck.py and core.js agree.
Custom (2026-12-09): the dialog's names in one column that never wraps, the descriptions in one beside them (at
ui.scale 1 and 1.5); a width and height typed, their proportions said (16:10, 1.43:1, portrait), what is out of bounds
said beside them and nothing written; 1080 × 1920 written and drawn 405 × 720, a thing placed by hand where it was,
the text its size, the picture portrait; a wider size scaling an area's box across; the server and the validator
refusing a size out of bounds; the bounds alike in deck.py, core.js and the validator.

usage: sizes-check.py [--shots DIR]
"""
import json
import os
import shutil
import struct
import subprocess
import sys
import urllib.request

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

SLIDES = {
    "sizes/wide": '<section id="{id}">\n  <div class="el el-text"><h2>Placed by hand</h2></div>\n'
                  '  <div class="el el-text" id="past" style="position:absolute; left:1000px; top:300px; width:200px"><p>Past the edge</p></div>\n'
                  '  <div class="el el-text" id="inside" style="position:absolute; left:100px; top:500px; width:300px"><p>Inside</p></div>\n</section>\n',
    "sizes/boxed": '<section id="{id}" class="two-col" data-layout="two-col 0000">\n  <div data-area="1"><div class="el el-text"><h2>An area of its own</h2></div></div>\n'
                   '  <div data-area="2"><div class="el el-text"><p>Left</p></div></div>\n'
                   '  <div data-area="3" style="left:640px; top:148px; width:576px; height:400px"><div class="el el-text" id="boxed"><p>In a box</p></div></div>\n</section>\n',
}


def setup(work):
    outline = [{"slide": "sizes/wide"}, {"slide": "sizes/boxed"}, {"slide": "examples/two-col"}, {"slide": "examples/image-full"}]
    deck.save("square", {"title": "Four by three", "meta": {"date": "auto"}, "size": "4:3", "outline": json.loads(json.dumps(outline))})
    deck.save("broad", {"title": "Sixteen by nine", "meta": {"date": "auto"}, "outline": json.loads(json.dumps(outline))})


BOX = """(sel) => { const s = document.querySelector('.reveal .slides section.present'), r = s.getBoundingClientRect(), k = r.width / s.offsetWidth;
  const e = s.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect();
  return [Math.round((b.left - r.left) / k), Math.round((b.top - r.top) / k), Math.round(b.width / k), Math.round(b.height / k), getComputedStyle(e).zoom]; }"""


def open_dialog(page):
    page.evaluate("() => { SlideTools.get('slide-size').run(SlideTools.ctx()); }")  # (not awaited: it waits for the dialog)
    page.wait_for_selector("dialog.core-ask .ws-size-list")


# Each option's name and description: their left edges, the name's lines (a Range's boxes), the description's top.
ROWS = """() => [...document.querySelectorAll('dialog.core-ask .ws-size-choice')].map((row) => {
  const n = row.querySelector('.ws-size-name'), d = row.querySelector('.ws-size-note'), a = n.getBoundingClientRect(), b = d.getBoundingClientRect();
  const range = document.createRange(); range.selectNodeContents(n);
  return { name: n.textContent, left: a.left, right: a.right, top: a.top, lines: range.getClientRects().length, note: b.left, noteTop: b.top }; })"""


def aligned(page, where):
    """One column of names that never wrap, the descriptions in one column beside them."""
    rows = page.evaluate(ROWS)
    names, notes = {round(r["left"]) for r in rows}, {round(r["note"]) for r in rows}
    expect(len(rows) == 5 and max(r["left"] for r in rows) - min(r["left"] for r in rows) < 1 and max(r["note"] for r in rows) - min(r["note"] for r in rows) < 1,
           f"Slide size {where}: the names or the descriptions do not start at one left edge: names {names}, descriptions {notes}")
    expect(all(r["lines"] == 1 for r in rows), f"Slide size {where}: a name wraps: {[(r['name'], r['lines']) for r in rows if r['lines'] != 1]}")
    expect(all(r["note"] >= r["right"] and abs(r["noteTop"] - r["top"]) < 8 for r in rows), f"Slide size {where}: a description is not beside its name: {rows}")


def custom(s):
    """Custom: the width and height typed, their proportions said, what is wrong said beside them (nothing changed to
    fit, nothing written); 1080 × 1920 used: written, drawn 405 × 720, the thing placed by hand where it was, the text
    its size; a size of a preset's proportions is that preset; a wider one's area box scaled across; the server refuses
    one out of bounds; the picture of a portrait slide is portrait."""
    page = s.page
    path = os.path.join(s.work, "presentations", "square", deck.PRES_FILE)
    s.goto("/presentations/broad/?single#/0", "html.deck-ready", 300)  # (the heading's size at 16:9, presenting)
    heading = page.evaluate("parseFloat(getComputedStyle(document.querySelector('.reveal .present h2')).fontSize)")
    s.goto("/editor/?talk=square", "html.deck-ready.editing", 600)
    open_dialog(page)
    aligned(page, "at ui.scale 1")
    wide, high = page.locator('dialog.core-ask input[name="size-w"]'), page.locator('dialog.core-ask input[name="size-h"]')
    said = lambda: page.evaluate("""() => { const d = document.querySelector('dialog.core-ask'), w = d.querySelector('.ws-size-wrong');
      return [d.querySelector('input[value=custom]').checked, w.hidden ? '' : w.textContent, d.querySelector('.ws-size-ratio').textContent,
              d.querySelector('[aria-invalid]') ? d.querySelector('[aria-invalid]').name : '']; }""")  # noqa: E731
    for w, h, wrong, ratio, field in (("1000", "700", "", "10:7, landscape", ""), ("1430", "1000", "", "1.43:1, landscape", ""),
                                      ("1152", "720", "", "16:10, landscape: the same shape as 16:10, so that size is used", ""),
                                      ("50", "720", "at least 96 px", "", "size-w"), ("1280", "6000", "at most 5376 px", "", "size-h"),
                                      ("12a", "720", "whole number", "", "size-w"), ("2000", "400", "at most 4 times as wide", "", "size-w"),
                                      ("400", "1800", "at most 4 times as high", "", "size-h"), ("1080", "1920", "", "9:16, portrait", "")):
        wide.fill(w)
        high.fill(h)
        got = said()
        expect(got[0] and (wrong in got[1] if wrong else not got[1]) and got[2] == ratio and got[3] == field,
               f"Custom {w} × {h}: chosen, said {got[1]!r} (wanted {wrong!r}), readout {got[2]!r} (wanted {ratio!r}), marked {got[3]!r}")
        if w == "50":
            dialog_shot(s, "dialog-custom-wrong")
            before = fixture.read(path)
            page.locator("dialog.core-ask button.primary").click()
            page.wait_for_timeout(300)
            expect(page.locator("dialog.core-ask").count() == 1 and fixture.read(path) == before and wide.input_value() == "50",
                   "Use this size with a width of 50 closed the dialog, wrote the file or changed what was typed")
    expect(page.evaluate("document.querySelector('dialog.core-ask .core-ask-error').hidden"), "the dialog still says the custom size cannot be used after it was put right")
    dialog_shot(s, "dialog-custom")
    with page.expect_navigation():
        page.locator("dialog.core-ask button.primary").click()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(300)
    with open(path, encoding="utf-8") as f:
        written = json.load(f)
    drawn = page.evaluate("[Reveal.getConfig().width, Reveal.getConfig().height]")
    expect(written.get("size") == "1080x1920" and drawn == [405, 720], f"Custom 1080 × 1920: the file says {written.get('size')!r}, drawn {drawn}")
    s.shot("editor-portrait")
    # Presenting: the thing placed by hand inside the slide where it was, the one past the edge smaller to fit, the
    # heading the size it had at 16:9.
    s.goto("/presentations/square/?single#/0", "html.deck-ready", 300)
    inside, past = page.evaluate(BOX, "#inside"), page.evaluate(BOX, "#past")
    k = 405 / 1280
    expect(inside and inside[:3] == [100, 500, 300] and float(inside[4]) == 1, f"portrait: a thing placed by hand inside the slide moved or was scaled: {inside}")
    expect(past and abs(float(past[4]) - k) < 0.01 and past[0] + past[2] <= 405 + 1, f"portrait: a thing past the right edge is not drawn smaller to fit: {past}")
    now = page.evaluate("parseFloat(getComputedStyle(document.querySelector('.reveal .present h2')).fontSize)")
    expect(heading and abs(now - heading) < 0.01, f"portrait: the heading's text is {now} px, at 16:9 {heading} px")
    s.shot("present-portrait")
    # The picture of a portrait slide (the library page's) is portrait.
    size = None
    for _ in range(90):
        try:
            with urllib.request.urlopen(s.base + "/thumbnails/square/1.png", timeout=30) as r:
                size = png_size(r.read())
        except OSError:
            pass
        if size and abs(size[0] / size[1] - 9 / 16) < 0.01:
            break
        page.wait_for_timeout(500)
    expect(size and abs(size[0] / size[1] - 9 / 16) < 0.01, f"the picture of a 1080x1920 slide is not 9:16: {size}")
    # Wider than 16:9 (2560 × 1080, drawn 1707 × 720): an area's box in px scaled across (640 → 853.5), the thing placed
    # by hand as written.
    status, _ = s.post("/api/settings", {"deck": "square", "set": {"size": "2560x1080"}})
    s.goto("/presentations/square/?single&wide#/1", "html.deck-ready", 300)  # (a new page: not only its address's #)
    boxed = page.evaluate(BOX, "#boxed")
    expect(status == 200 and page.evaluate("Reveal.getConfig().width") == 1707 and boxed and abs(boxed[0] - 853.5) <= 2 and abs(boxed[2] - 768) <= 2,
           f"2560x1080: an area's px box is not scaled across the wider slide (853.5, 768 wide): {status} {boxed}")
    page.evaluate("Reveal.slide(0)")
    page.wait_for_timeout(300)
    wide_past = page.evaluate(BOX, "#past")
    expect(wide_past and wide_past[:3] == [1000, 300, 200] and float(wide_past[4]) == 1, f"2560x1080: the thing placed by hand is not as written: {wide_past}")
    s.shot("present-wide")
    # The server refuses a size out of bounds; the file keeps the one it had.
    status, _ = s.post("/api/settings", {"deck": "square", "set": {"size": "100x1000"}})
    with open(path, encoding="utf-8") as f:
        expect(status >= 400 and json.load(f).get("size") == "2560x1080", f"the server took a size of 100x1000: {status}")
    s.post("/api/settings", {"deck": "square", "set": {"size": "1080x1920"}})
    # The Presenter view: the slide on show and the filmstrip's pictures as tall as the slide is (this page draws no
    # slide itself: it takes the proportions from the one on show).
    presenter = s.new_page(viewport=(1280, 800))
    s.goto("/presentations/square/?present#/0", ".pv-count", 1500, page=presenter)
    framed = presenter.evaluate("""() => { const f = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width / r.height; };
      return [f('.pv-now'), f('.pv-film')]; }""")
    expect(framed[0] and abs(framed[0] - 9 / 16) < 0.02 and (framed[1] is None or abs(framed[1] - 9 / 16) < 0.02),
           f"the Presenter view's slide or filmstrip picture is not 9:16 for a 1080x1920 presentation: {framed}")
    fixture.shot(presenter, "presenter-portrait")
    presenter.close()
    if fixture.ARGS and fixture.ARGS.shots:
        views(s)


def views(s):
    """With --shots only, to be looked at: the portrait presentation in Read, the one-file export, and the PDF (its
    page size printed; its first pages drawn where pdftoppm is)."""
    page = s.new_page(viewport=(1280, 800))
    s.goto("/presentations/square/?read#/0", "html.deck-ready", 1500, page=page)
    fixture.shot(page, "read-portrait")
    html, pdf = os.path.join(s.scratch, "square.html"), os.path.join(s.scratch, "square.pdf")
    status, answer = s.post("/api/export", {"deck": "square", "out": html, "copy": False})
    print(f"  one-file export: {status} {answer.get('error', '') if isinstance(answer, dict) else ''}")
    if status == 200 and os.path.isfile(html):
        s.goto("file://" + html + "#/0", "html.deck-ready", 1500, page=page)
        fixture.shot(page, "export-portrait")
    status, answer = s.post("/api/export", {"deck": "square", "pdf": True, "slides": True, "out": pdf, "copy": False})
    print(f"  PDF export: {status} {answer.get('error', '') if isinstance(answer, dict) else ''}")
    if os.path.isfile(pdf) and shutil.which("pdfinfo"):
        print("  PDF " + subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout.split("Page size:")[-1].splitlines()[0].strip())
    if os.path.isfile(pdf) and shutil.which("pdftoppm"):
        subprocess.run(["pdftoppm", "-png", "-r", "48", "-f", "1", "-l", "2", pdf, os.path.join(fixture.ARGS.shots, "pdf-portrait")], capture_output=True)
    page.close()


def dialog_shot(s, name):
    """With --shots: the open dialog alone, a little of the page around it."""
    box = s.page.locator("dialog.core-ask").bounding_box()
    if box:
        s.shot(name, clip={"x": max(0, box["x"] - 12), "y": max(0, box["y"] - 12), "width": box["width"] + 24, "height": box["height"] + 24})


def png_size(data):
    return struct.unpack(">II", data[16:24]) if data[:8] == b"\x89PNG\r\n\x1a\n" else None


def main():
    # The two lists of sizes, the pages' and the server's, say the same.
    s = fixture.session(setup=setup, slides=SLIDES, viewport=(1280, 800))
    page = s.page
    s.goto("/presentations/square/?single#/0", "html.deck-ready", 300)
    pages = page.evaluate("SlideCore.slideSizes.map((x) => [x.name, x.width, x.height])") if page.evaluate("!!window.SlideCore") else None
    if pages is not None:
        expect(pages == [[k, *v] for k, v in deck.SIZES.items()], f"core.js and deck.py name other sizes: {pages} / {deck.SIZES}")
        own = page.evaluate("SlideCore.customSize")
        expect(own == deck.CUSTOM == fixture._format.CUSTOM, f"core.js, deck.py and the validator bound a size of one's own otherwise: {own} / {deck.CUSTOM} / {fixture._format.CUSTOM}")
    seen = page.evaluate("""(() => { const s = document.querySelector('.reveal .slides section.present'), st = getComputedStyle(document.documentElement);
      return [Reveal.getConfig().width, Reveal.getConfig().height, s.offsetWidth, s.offsetHeight, st.getPropertyValue('--slide-width').trim(), +st.getPropertyValue('--slide-ratio')]; })()""")
    expect(seen[:5] == [960, 720, 960, 720, "960px"] and abs(seen[5] - 4 / 3) < 0.001, f"a 4:3 presentation is not drawn 960 × 720: {seen}")
    past, inside = page.evaluate(BOX, "#past"), page.evaluate(BOX, "#inside")
    expect(past and abs(float(past[4]) - 0.75) < 0.01 and past[0] + past[2] <= 960 and abs(past[0] - 750) <= 2 and abs(past[2] - 150) <= 2,
           f"a thing placed past the narrower right edge is not drawn smaller to fit (750, 150 wide): {past}")
    expect(inside and inside[:3] == [100, 500, 300] and float(inside[4]) == 1, f"a thing placed by hand inside the slide moved or was scaled: {inside}")
    s.shot("square-wide")
    # An area's box in px: the 1280 px slide's, its left and width times 960 / 1280.
    page.evaluate("Reveal.slide(1)")
    page.wait_for_timeout(300)
    boxed = page.evaluate(BOX, "#boxed")
    expect(boxed and abs(boxed[0] - 480) <= 2 and abs(boxed[2] - 432) <= 2, f"an area's px box on the 4:3 slide is not at 480, 432 wide: {boxed}")
    # A built-in layout flows into the narrower slide: two columns side by side inside it; a full picture as wide as it.
    page.evaluate("Reveal.slide(2)")
    page.wait_for_timeout(300)
    left, right = page.evaluate(BOX, ".slide-body > .el-text:has(> ul)"), page.evaluate(BOX, ".slide-body > .el-picture")
    expect(left and right and left[0] >= 0 and right[0] > left[0] + left[2] - 2 and right[0] + right[2] <= 960, f"two columns do not stand side by side inside 960 px: {left} {right}")
    page.evaluate("Reveal.slide(3)")
    page.wait_for_timeout(300)
    full = page.evaluate("(() => { const s = document.querySelector('.slides section.present').getBoundingClientRect(), b = document.querySelector('.slide-background.present').getBoundingClientRect(); return [b.x - s.x, s.right - b.right]; })()")
    expect(full[0] <= 1 and full[1] <= 1, f"a picture as the slide's background does not cover the 4:3 slide: {full}")
    s.shot("square-full")
    # The same slide in the 16:9 presentation: as written.
    s.goto("/presentations/broad/?single#/0", "html.deck-ready", 300)
    wide = page.evaluate(BOX, "#past")
    expect(page.evaluate("Reveal.getConfig().width") == 1280 and wide and wide[:3] == [1000, 300, 200] and float(wide[4]) == 1, f"in 16:9 the thing is not where it is written: {wide}")
    # The library page's picture of a 4:3 slide is 4:3.
    # (drawn when first asked for: "ask again" until it is there)
    size = None
    for _ in range(90):
        try:
            with urllib.request.urlopen(s.base + "/thumbnails/square/1.png", timeout=30) as r:
                size = png_size(r.read())
        except OSError:
            pass
        if size:
            break
        page.wait_for_timeout(500)
    expect(size and abs(size[0] / size[1] - 4 / 3) < 0.01, f"the picture of a 4:3 slide is not 4:3: {size}")
    # The editor: the thing stays as written, to be moved, and is said once; the slide is 960 wide.
    s.goto("/editor/?talk=square", "html.deck-ready.editing", 600)
    editing = page.evaluate(BOX, "#past")
    expect(editing and float(editing[4]) == 1 and abs(editing[0] - 1000) <= 2, f"in the editor the thing past the edge is not as written: {editing}")
    toasts = page.evaluate("[...document.querySelectorAll('.toast, .edit-toast, [role=status]')].map((t) => t.textContent).join(' | ')")
    expect("past the right edge" in toasts, f"the editor does not say a thing runs past the narrower edge: {toasts!r}")
    # File → Slide size…: no longer SOON; four choices; 16:10 chosen, written, drawn; 16:9 takes the key away.
    tool = page.evaluate("(() => { const t = SlideTools.get('slide-size'); return t ? [!!t.soon, typeof t.run] : null; })()")
    expect(tool == [False, "function"], f"File → Slide size… is not a command: {tool}")
    for chosen, width in (("16:10", 1152), ("16:9", 1280)):
        page.evaluate("() => { SlideTools.get('slide-size').run(SlideTools.ctx()); }")  # (not awaited: it waits for the dialog)
        page.wait_for_selector("dialog.core-ask .ws-size-list")
        if chosen == "16:10":
            dialog_shot(s, "dialog-scale-1")
        expect(page.locator("dialog.core-ask .ws-size-choice").count() == 5, "the Slide size dialog does not offer four sizes and Custom")
        page.locator(f'dialog.core-ask input[value="{chosen}"]').check()
        with page.expect_navigation():
            page.locator("dialog.core-ask button.primary").click()
        page.wait_for_selector("html.deck-ready.editing")
        page.wait_for_timeout(300)
        with open(os.path.join(s.work, "presentations", "square", deck.PRES_FILE), encoding="utf-8") as f:
            written = json.load(f)
        expect(written.get("size") == (None if chosen == "16:9" else chosen) and page.evaluate("Reveal.getConfig().width") == width,
               f"Slide size {chosen}: the file says {written.get('size')!r}, the slide is {page.evaluate('Reveal.getConfig().width')} wide")
    s.shot("editor-16-9")
    custom(s)
    # The dialog at ui.scale 1.5 (the editor's dialogs are zoomed by it: core/chrome.css --menu-zoom): aligned the same.
    status, _ = s.post("/api/preferences", {"set": {"ui.scale": 1.5}})
    expect(status == 200, f"ui.scale 1.5 not set: {status}")
    s.goto("/editor/?talk=square", "html.deck-ready.editing", 600)
    open_dialog(page)
    page.wait_for_function("Math.abs(document.querySelector('dialog.core-ask').currentCSSZoom - 1.5) < 0.01")
    aligned(page, "at ui.scale 1.5")
    dialog_shot(s, "dialog-scale-1.5")
    page.keyboard.press("Escape")
    expect(page.locator("dialog.core-ask").count() == 0, "Esc does not close the Slide size dialog")
    s.post("/api/preferences", {"set": {"ui.scale": 1}})
    # The validator refuses a size the format lacks.
    bad = os.path.join(s.scratch, "bad")
    shutil.copytree(s.work, bad, ignore=shutil.ignore_patterns(".git"))
    path = os.path.join(bad, "presentations", "broad", deck.PRES_FILE)
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    for size, good in (("5:4", False), ("100x1000", False), ("50x96", False), ("6000x5000", False), ("1080x1920", True), ("2560x1080", True)):
        with open(path, "w", encoding="utf-8") as f:
            json.dump({**data, "size": size}, f)
        found = [e["text"] for e in fixture._format.validate(bad).errors if "size" in e["text"] or size in e["text"]]
        expect(not found if good else found, f"the validator {'refuses' if good else 'takes'} a size of {size}: {found[:2]}")
    shutil.rmtree(bad)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
