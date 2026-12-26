#!/usr/bin/env python3
"""Try the editor's split view: the slide and its code edited together, with linked selection.

A fixture library is made in a temporary git repository (fixture.py). Checked: the code is a panel
beside the slide, Code on the rail a toggle, one thing beside the slide at a time, its width dragged and
remembered; a drag on the slide changes the code at once; text typed in the code redraws the
slide, keeping the cursor; half-typed HTML leaves the slide as it was and says why, and loses
no text; the selection maps both ways (the slide's choice lights its lines, the cursor chooses
on the slide, a selection over several lines chooses several things); hovering either side
marks the other; Ctrl+Z in the code takes back a change made on the slide and the other way
round; a file changed from outside shows in both panes. Run by `./slide check --browser`.

usage: split-check.py [--shots DIR]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(viewport=(1280, 800))
    page, base = s.page, s.base
    slide = "examples/two-col/slide.html"
    original = deck.read_slide(slide)
    line_of = lambda text, needle: next(i for i, line in enumerate(text.split("\n"), 1) if needle in line)  # noqa: E731
    state, text = s.state, s.text
    area = lambda: page.evaluate("document.querySelector('.code-area').value")  # noqa: E731

    def open_editor():
        page.goto(f"{base}/editor/?talk=check&slide={slide}")
        page.wait_for_selector("html.deck-ready.editing")
        if not state()["coding"]:
            page.keyboard.press("Control+/")
        page.wait_for_selector(".edit-code .code-area")
        page.wait_for_function("document.querySelector('.code-area').value.length > 0")

    def pick(find, length=None):
        page.evaluate("([find, n]) => { const a = document.querySelector('.code-area'); const i = a.value.indexOf(find); a.focus(); a.setSelectionRange(i, i + (n === null ? find.length : n)); a.dispatchEvent(new Event('select')); }", [find, length])

    # --- where the pane goes (2026-12-03): a panel beside the slide, Code on the rail, lit, a toggle,
    # one thing beside the slide at a time, its width dragged and remembered
    open_editor()
    slide_box = page.locator("body > .reveal").bounding_box()
    code_box = page.locator(".edit-code").bounding_box()
    rail_code = '.sp-rail [data-rail="code"]'
    expect(not page.evaluate("document.documentElement.classList.contains('code-below')") and code_box["x"] >= slide_box["x"] + slide_box["width"] - 2
           and page.locator(rail_code + ".on").count() == 1,
           f"the code is not a panel beside the slide with Code lit on the rail: slide {slide_box}, code {code_box}")
    page.click('.sp-rail [data-panel="themes"]')
    page.wait_for_timeout(200)
    expect(not state()["coding"] and page.locator(rail_code + ".on").count() == 0, "opening Themes left the code open beside it")
    page.click(rail_code)
    page.wait_for_selector(".edit-code .code-area")
    expect(state()["coding"] and page.locator(".sp-panel:not([hidden])").count() == 0, "Code on the rail did not open the code in the panel's place")
    divider = page.locator(".ws-divider").bounding_box()
    page.mouse.move(divider["x"] + divider["width"] / 2, divider["y"] + 200)
    page.mouse.down()
    page.mouse.move(divider["x"] - 120, divider["y"] + 200, steps=4)
    page.mouse.up()
    wider = page.locator(".edit-code").bounding_box()["width"]
    page.reload()
    page.wait_for_selector(".edit-code .code-area")
    again = page.locator(".edit-code").bounding_box()["width"]
    expect(state()["coding"] and wider > code_box["width"] + 80 and abs(again - wider) < 3,
           f"the code panel's width ({code_box['width']} dragged to {wider}) was not kept after a reload ({again}), or the code was not open again")
    page.click(rail_code)
    page.wait_for_timeout(200)
    expect(not state()["coding"], "Code on the rail, pressed again, did not close the code")
    page.click(rail_code)
    page.wait_for_selector(".edit-code .code-area")

    # --- linked selection: the slide's choice lights its lines; the cursor chooses on the slide; several at once
    page.locator("section.present .slide-body > .el > h2").click()
    expect(page.evaluate("SlideCode.marks()") == [[line_of(text(), "<h2>"), line_of(text(), "<h2>")]] and state()["selected"] == "h2",
           f"choosing the heading on the slide lights up its line: {page.evaluate('SlideCode.marks()')}")
    pick("<img")
    expect(state()["selected"] == "img", f"the cursor on the picture's line chooses it on the slide: {state()['selected']}")
    start = area().index("<h2>")
    page.evaluate("(s) => { const a = document.querySelector('.code-area'); a.focus(); a.setSelectionRange(s, a.value.indexOf('</ul>') + 5); a.dispatchEvent(new Event('select')); }", start)
    expect(state()["selected"] == "h2" and state()["also"] == 1, f"a selection over two elements' lines chooses both: {state()['selected']} + {state()['also']}")
    page.locator("section.present .slide-body > .el > img").click(modifiers=["Control"])
    lit = page.evaluate("SlideCode.marks()")
    expect(len(lit) == 3, f"adding one on the slide lights up its lines too: {lit}")
    # --- hovering either side
    page.locator("section.present .slide-body > .el > ul").hover()
    expect(page.locator(".code-mark.hover").count() + page.locator(".code-mark").count() >= 1, "hovering an element on the slide marks its lines")
    page.locator("section.present .slide-body > .el > h2").click()
    img_line = line_of(text(), "<img")
    box = page.locator(".code-area").bounding_box()
    # (Under the slide the pane is short: the line is scrolled into view, and its place counts the scroll.)
    page.evaluate("(n) => { const a = document.querySelector('.code-area'); a.scrollTop = Math.max(0, (n - 2) * parseFloat(getComputedStyle(a).lineHeight)); }", img_line)
    page.wait_for_timeout(50)
    page.mouse.move(box["x"] + 60, box["y"] + page.evaluate("(n) => { const a = document.querySelector('.code-area'), s = getComputedStyle(a); return parseFloat(s.paddingTop) + (n - 0.5) * parseFloat(s.lineHeight) - a.scrollTop; }", img_line))
    page.wait_for_timeout(100)
    expect(page.locator(".code-hover-box:not([hidden])").count() == 1, "hovering a line of code outlines its element on the slide")

    # --- a drag on the slide changes the code at once
    page.locator("section.present .slide-body > .el > img").click()
    r = page.locator("section.present .slide-body > .el > img").bounding_box()
    page.mouse.move(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
    page.mouse.down()
    page.mouse.move(r["x"] + r["width"] / 2 - 10, r["y"] + r["height"] / 2 + 5, steps=2)
    page.keyboard.press("Tab")  # (the picture is Auto: Tab while dragging makes it Manual, the drag rule; a small move within its own slot would change nothing)
    page.mouse.move(r["x"] + r["width"] / 2 - 60, r["y"] + r["height"] / 2 + 30, steps=6)
    page.mouse.up()
    page.wait_for_timeout(200)
    dragged = text()
    expect(dragged != original and area() == dragged, "a drag on the slide shows in the code at once")
    # --- typing in the code redraws the slide, the cursor stays
    pick("Two columns</h2>", len("Two columns"))  # (the heading's words, not the same words in the slide's comment)
    page.keyboard.type("Split view")
    page.wait_for_function("document.querySelector('section.present .slide-body > .el > h2').textContent.includes('Split view')", timeout=3000)
    caret = page.evaluate("document.querySelector('.code-area').selectionStart")
    expect(caret == area().index("Split view") + len("Split view") and "Split view" in text(), f"typing in the code redraws the slide and keeps the cursor: {caret}")
    # --- half-typed HTML: the slide keeps its last good state, the text stays
    page.keyboard.press("Control+End")
    page.keyboard.type("<div")
    page.wait_for_selector(".code-hint:not([hidden])")
    expect(area().endswith("<div") and page.locator("section.present .slide-body > .el > h2").inner_text().startswith("Split view")
           and page.locator("section.present .slide-body > .el > img").count() == 1, "half-typed HTML says so, keeps the slide as it was, and loses no text")
    if fixture.ARGS.shots:
        page.locator("section.present .slide-body > .el > h2").click()
        s.shot("code-split")
    page.locator(".code-area").click()
    page.keyboard.press("Control+End")
    for _ in range(4):
        page.keyboard.press("Backspace")
    page.wait_for_selector(".code-hint", state="hidden")
    # --- one undo history for both panes
    for _ in range(12):  # the typing was several steps (a step per pause in typing)
        if "Split view" not in text():
            break
        page.keyboard.press("Control+z")
        page.wait_for_timeout(60)
    expect(text() == dragged and area() == dragged, "Ctrl+Z in the code takes back the typing")
    page.keyboard.press("Control+z")
    page.wait_for_function("(t) => SlideEditor.internal.text() === t", arg=original)
    expect(area() == original, "and then the drag made on the slide, in both panes")
    page.evaluate("document.activeElement.blur()")  # the keys go to the slide, not the code
    page.keyboard.press("Control+y")
    page.wait_for_function("(t) => SlideEditor.internal.text() === t", arg=dragged)
    expect(area() == dragged, "Ctrl+Y on the slide brings the drag back, in the code too")
    page.keyboard.press("Control+s")
    page.wait_for_function("!SlideEditor.state().dirty")
    # --- a file changed from outside (as Claude's Direct turn does): both panes show it
    outside = deck.read_slide(slide).replace("Text on the left", "Changed outside")
    deck.write_slide(slide, outside)
    page.evaluate("([f, t]) => SlideEditor.internal.fromDisk(f, t)", [slide, outside])
    page.wait_for_function("document.querySelector('.code-area').value.includes('Changed outside')")
    expect("Changed outside" in page.locator("section.present .slide-body > .el > ul").inner_text(), "a file changed from outside shows in both panes")
    # --- the rest keeps working with the pane open: the context row, the notes strip
    page.locator("section.present .slide-body > .el > h2").click()
    page.wait_for_function("SlideEditor.state().selected === 'h2'")
    expect(page.locator('.tb-context [data-tool="bold"], .tb-context [data-holds~="bold"]').count() >= 1 and page.locator(".edit-notes").count() == 1,
           f"the context row and the notes strip are there with the code open: {page.eval_on_selector_all('.tb-context [data-tool]', '(all) => all.map((b) => b.dataset.tool)')}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
