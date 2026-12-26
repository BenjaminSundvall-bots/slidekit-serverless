#!/usr/bin/env python3
"""Try marks drawn with comments (editor/comments.js, theme/comment-marks.js, format/SPEC.md 3): in the
Comments panel the Pen, Arrow, Box and "A place" tools draw on the slide in its own 1280×720
coordinates (a stroke started at the slide's middle starts at 640, 360); Esc puts the tool down and
leaves the panel open; a place makes the comment "On: a place on the slide"; Ctrl+Enter keeps the marks
and the area in comments.json (no element), valid in the format; the marks are drawn while the panel is
open, and only then; a place has its marker; Ask Claude names ./slide shot … --comments; a picture of
the slide asked with comments=1 draws the marks numbered, ./slide shot --comments writes its picture,
and the viewer never loads them; Remove drawing takes them away. On a throw-away copy of the library.

usage: annotations-check.py [--shots DIR]
"""
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import comments  # noqa: E402
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(viewport=(1400, 860), timeout=8000)
    work, base = s.work, s.base
    plain = deck.key_of("examples/plain")
    s.goto(f"/editor/?talk=check&slide={plain}", "html.deck-ready.editing")
    page = s.page
    page.wait_for_function("!!window.SlideCommentMarks")
    page.evaluate("SlideComments.toggle(true)")
    page.wait_for_selector(".cm-panel:not([hidden]) .cm-draw")
    # (Icon buttons since cohesion 9: named by their aria-label.)
    tools = page.evaluate("[...document.querySelectorAll('.cm-draw [data-draw]')].map((b) => b.getAttribute('aria-label'))")
    expect(tools == ["Pen", "Arrow", "Box", "A place"], f"the panel's drawing tools: {tools}")

    # Where the slide is on screen, and a point of it in slide coordinates.
    r = page.evaluate("(() => { const b = SlideEditor.host.slideShown().getBoundingClientRect(); return { x: b.left, y: b.top, k: b.width / 1280 }; })()")
    at = lambda x, y: (r["x"] + x * r["k"], r["y"] + y * r["k"])  # noqa: E731

    # ---- the Pen: a stroke from the slide's middle
    page.click('.cm-draw [data-draw="pen"]')
    expect(page.evaluate("SlideComments.tool()") == "pen", "the Pen is not in hand")
    page.mouse.move(*at(640, 360))
    page.mouse.down()
    for k in range(1, 9):
        page.mouse.move(*at(640 + k * 20, 360 + (k % 3) * 12))
    page.mouse.up()
    d = page.evaluate("SlideComments.draft()")
    pen = d["marks"][0] if d["marks"] else {}
    expect(pen.get("kind") == "pen" and len(pen.get("points", [])) >= 4, f"the stroke was not kept: {d}")
    if pen.get("points"):
        x0, y0 = pen["points"][0]
        expect(abs(x0 - 640) < 3 and abs(y0 - 360) < 3, f"the stroke does not start at the slide's middle (640, 360): {pen['points'][0]}")
    expect(page.evaluate("SlideEditor.host.selected === null || !!SlideEditor.host.selected") and "cm-" not in page.evaluate("SlideEditor.internal.text()"), "drawing reached the slide's file")

    # ---- an arrow; Esc puts the tool down, the panel stays
    page.click('.cm-draw [data-draw="arrow"]')
    page.mouse.move(*at(300, 600))
    page.mouse.down()
    page.mouse.move(*at(500, 640), steps=4)
    page.mouse.up()
    expect(len(page.evaluate("SlideComments.draft()")["marks"]) == 2, "the arrow was not kept")
    page.keyboard.press("Escape")
    expect(page.evaluate("SlideComments.tool()") is None, "Esc did not put the arrow down")
    expect(page.locator(".cm-panel:not([hidden])").count() == 1, "Esc closed the Comments panel")
    expect(len(page.evaluate("SlideComments.draft()")["marks"]) == 2, "Esc threw the drawing away")

    # ---- a place: the comment is on it
    page.click('.cm-draw [data-draw="area"]')
    page.mouse.move(*at(820, 400))
    page.mouse.down()
    page.mouse.move(*at(1180, 620), steps=4)
    page.mouse.up()
    area = page.evaluate("SlideComments.draft()")["area"]
    expect(bool(area) and abs(area[0] - 820) < 3 and abs(area[2] - 360) < 4, f"the place was not kept: {area}")
    expect(page.evaluate("SlideComments.tool()") is None, "the place tool stayed in hand after one place")
    expect("a place on the slide" in page.locator(".cm-on").inner_text(), f"the comment is not on the place: {page.locator('.cm-on').inner_text()!r}")
    s.shot("annotations-draft")

    # ---- kept: marks and area in comments.json, no element
    page.locator(".cm-box").first.fill("Put the robot picture here")
    page.locator('.cm-kinds button[data-kind="todo"]').click()
    page.locator(".cm-box").first.press("Control+Enter")
    page.wait_for_function("SlideComments.comments().length === 1")
    kept = comments.read(plain)
    c = kept[0] if kept else {}
    expect(len(c.get("marks", [])) == 2 and c.get("area") and "on" not in c, f"comments.json lacks the marks or the place: {c}")
    expect(page.evaluate("SlideComments.draft()") == {"marks": [], "area": None}, "the drawing stayed after the comment was added")
    page.wait_for_selector('.cm-sheet:not([hidden]) [data-comment="c1"]', state="attached")
    expect(page.locator('.cm-sheet [data-comment="c1"] path').count() == 2 and page.locator('.cm-sheet [data-comment="c1"] rect').count() == 1, "the comment's marks are not drawn on the slide")
    expect(page.locator(".cm-layer .cm-mark").count() >= 1, "a comment on a place has no marker")
    expect("drawn" in page.locator(".cm-card").first.inner_text(), "the card does not say it is drawn")
    s.shot("annotations-kept")

    # ---- Ask Claude names the picture with the marks
    page.evaluate("window.SlideChat = Object.assign(window.SlideChat || {}, { prefill: (m) => { window.__said = m; } })")
    ask = page.locator(".cm-claude")
    if expect(ask.count() == 1, "no Ask Claude button for a comment for Claude"):
        ask.click()
        said = page.evaluate("window.__said || ''")
        expect(f"./slide shot check {deck.id_of(plain)} --comments" in said, f"Ask Claude does not name the picture with the marks: {said!r}")

    # ---- closed: the marks go
    page.evaluate("SlideComments.toggle(false)")
    page.wait_for_timeout(150)
    expect(page.locator(".cm-sheet svg").count() == 0, "the marks stayed with the comments closed")

    # ---- the picture for Claude: numbered marks; ./slide shot --comments; not in the viewer
    n = 1 + page.evaluate(f"(() => {{ const s = document.querySelector('.reveal .slides > section[data-file=\"{plain}\"]'); return s ? Reveal.getIndices(s).h : -1; }})()")
    thumb = s.new_page(viewport=(1280, 720))
    s.goto(f"/presentations/check/?thumb={n}&comments=1", "html.comment-marks-drawn", page=thumb, state="attached")
    expect(thumb.locator(".reveal section.present .cmk-sheet [data-comment='c1']").count() == 1 and thumb.locator(".cmk-label text").first.text_content() == "1",
           "the slide's picture with comments=1 does not draw the numbered marks")
    fixture.shot(thumb, "annotations-shot")
    s.goto(f"/presentations/check/#{deck.id_of(plain)}", "html.deck-ready", 400, page=thumb)
    expect(thumb.locator(".cmk-sheet").count() == 0 and not thumb.evaluate("!!window.SlideCommentMarks"), "the viewer loaded the comments' marks")
    thumb.close()
    shot = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "shot.py"), "check", deck.id_of(plain), "--comments", "--server", base + "/"],
                          capture_output=True, text=True, timeout=180, env={**os.environ, "SLIDE_DECK_HOME": work})
    out = shot.stdout.strip().splitlines()[-1] if shot.stdout.strip() else ""
    expect(shot.returncode == 0 and out.endswith("-comments.png") and os.path.isfile(out), f"./slide shot --comments: {shot.returncode} {out!r} {shot.stderr[-300:]}")

    # ---- Remove drawing
    page.evaluate("SlideComments.toggle(true)")
    page.wait_for_selector(".cm-card")
    page.locator(".cm-card button", has_text="Remove drawing").click()
    page.wait_for_function("!SlideComments.comments()[0].marks && !SlideComments.comments()[0].area")
    c = comments.read(plain)[0]
    expect("marks" not in c and "area" not in c and c.get("text"), f"Remove drawing left marks, or took the words: {c}")
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work, "--quiet"], capture_output=True, text=True)
    expect(checked.returncode == 0, "the library is not valid in the format: " + (checked.stdout + checked.stderr)[-400:])
    # The server refuses a mark that is not one.
    try:
        comments.add(plain, "x", marks=[{"kind": "circle", "points": [[1, 2], [3, 4]]}])
        expect(False, "comments.add took a circle as a mark")
    except deck.DeckError:
        expect(True, "")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
