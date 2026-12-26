#!/usr/bin/env python3
"""The fixes of 0.2's newcomer pass (someone who knows PowerPoint using the editor), each tried as a newcomer meets it.

A throw-away library (fixture.make), a server on it, and the editor driven with mouse and keys:
a new presentation, Enter and Tab in a bullet list, Insert → Equation, the context row's labels.
Each part reads the slide file back from disk.

usage: newcomer-check.py [--shots DIR]
"""
import base64
import json
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(viewport=(1440, 900), timeout=8000)
    page, base, work, scratch = s.page, s.base + "/", s.work, s.scratch
    shot = s.shot
    post = lambda path, body: s.post(path, body, raw=True)  # noqa: E731  (an error status raises)

    # A new presentation is not branded: Generic light, whoever made it.
    post("/api/new", {"name": "robots"})
    made = json.loads(read(os.path.join(work, "presentations", "robots", "presentation.json")))
    expect(made["theme"]["name"] == "generic", f"a new presentation's theme is {made['theme']}, not generic")

    page.goto(base + "editor/?talk=robots")
    page.wait_for_selector("section[data-file]")
    page.wait_for_timeout(800)
    page.locator(".tb-new [data-tool=new-slide]").first.click()
    page.wait_for_function("() => document.querySelectorAll('section[data-file]').length === 2")
    page.wait_for_timeout(600)
    slide_file = os.path.join(work, "slides", page.evaluate("() => document.querySelector('section.present').dataset.file"))

    # The new slide's title is a placeholder, typed over by a click and typing.
    expect(re.search(r'<h2 data-placeholder(="")?>Click to add title</h2>', read(slide_file)), "a new slide's heading is not a placeholder:\n" + read(slide_file))
    page.locator("section.present h2", has_text="Click to add title").click()
    page.keyboard.type("Robots")
    page.keyboard.press("Escape")  # typing ends; the heading stays chosen
    page.wait_for_timeout(300)
    # A letter typed with the heading chosen types in it, over what it says; it never opens a panel.
    page.keyboard.type("Why robots fall")
    page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    expect("<h2>Why robots fall</h2>" in read(slide_file), "typing with the heading chosen did not replace it:\n" + read(slide_file))
    expect(page.locator(".edit-history:not([hidden])").count() == 0, "a typed letter opened the version history")
    # Version history: its key opens it, Esc closes it first (with the heading still chosen), no Restore on the current slide.
    page.keyboard.press("Control+Alt+Shift+H")
    page.wait_for_selector(".edit-history:not([hidden])")
    expect(not page.locator(".edit-version-actions").is_visible(), "Restore and Compare show while the current slide is the one chosen")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    expect(page.locator(".edit-history:not([hidden])").count() == 0, "Esc did not close the version history")

    # Enter in a bullet: the new line is a placeholder, typing replaces it, also after Tab. (The list: a text box in the empty
    # area under the title, made bullets.)
    page.keyboard.press("t")
    page.wait_for_timeout(300)
    page.locator(".tb [data-tool=bullets]:visible, .tb-context [data-tool=bullets]:visible").first.click()
    page.wait_for_timeout(300)
    page.keyboard.type("Balance is hard")
    page.keyboard.press("Enter")
    page.keyboard.type("Sensors are noisy")
    page.keyboard.press("Enter")
    page.keyboard.press("Tab")
    page.keyboard.type("IMU drift")
    page.keyboard.press("Enter")
    page.keyboard.type("Wheel slip")
    page.keyboard.press("Enter")  # a line left empty goes when typing ends
    page.keyboard.press("Escape")
    page.wait_for_timeout(1800)
    text = read(slide_file)
    shot("bullets")
    expect("…" not in text, "a bullet holds a literal … after Enter:\n" + text)
    expect('<li class="level-2">IMU drift</li>' in text, "Tab on a new line did not give an indented IMU drift:\n" + text)
    expect('<li class="level-2">Wheel slip</li>' in text, "Enter after an indented bullet did not keep its level:\n" + text)
    expect(text.count("<li") == 4, "the empty line left by the last Enter stayed in the file:\n" + text)

    # Insert → Equation: drawn as maths at once, and the TeX editor open on it.
    page.mouse.click(1250, 600)
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Insert", exact=True).click()
    page.get_by_text("Equation", exact=True).click()
    page.wait_for_timeout(1200)
    shot("equation")
    expect(page.locator("section.present .katex").count() == 1, "a new equation is not drawn as maths before a reload")
    # (The TeX in a field under the equation since core 6, editor/maths.js: maths-check covers it.)
    expect(page.locator(".maths-field .mf-tex").is_visible(), "Insert → Equation did not open the TeX field")
    page.keyboard.type(r"\frac{1}{3}")
    page.keyboard.press("Enter")
    page.wait_for_timeout(800)
    expect(page.locator("section.present .katex").count() == 1, "an applied equation is not drawn as maths")

    # The context row names its kind once, and the slide's own tools have words.
    page.mouse.click(1250, 600)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    labels = page.evaluate("() => [...document.querySelectorAll('.tb-what, .tb-glabel')].filter((e) => e.offsetParent).map((e) => e.textContent)")
    expect(labels.count("Slide") <= 1, f"the slide's context row repeats its label: {labels}")
    expect(page.locator("button[data-tool=background]", has_text="Background").is_visible(), "the Background tool has no word")
    # The slide list's pictures show headings as the theme draws them, not as the editor's own.
    sizes = page.evaluate("() => [...document.querySelectorAll('.ws-thumb h2')].map((h) => parseFloat(getComputedStyle(h).fontSize))")
    expect(sizes and min(sizes) > 30, f"headings in the slide list's pictures are drawn at {sizes} px (the editor's 16 px heading style)")

    # A new text box says "Click to add text" (a placeholder, typed over); emptied, it says so again; never presented.
    page.get_by_role("button", name="Insert", exact=True).click()
    page.locator(".tb-menu [data-item=text]").click()
    page.wait_for_timeout(500)
    fresh = page.locator("section.present p[data-placeholder]", has_text="Click to add text")
    # (A text thing is typed in as one, its wrapper <div class="el el-text">: the placeholder is its paragraph.)
    typing = page.locator("section.present .el-text.edit-typing p[data-placeholder], section.present p.edit-typing[data-placeholder]")
    expect(fresh.count() == 1 and typing.count() == 1, "a new text box is not a 'Click to add text' placeholder being typed in")
    page.keyboard.type("Gears")
    page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    text = read(slide_file)
    expect(">Gears</p>" in text and "Click to add text" not in text, "typing in a new text box did not replace its placeholder:\n" + text)
    page.locator("section.present p", has_text="Gears").dblclick()
    page.keyboard.press("Control+a")
    page.keyboard.press("Backspace")
    page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    text = read(slide_file)
    expect(re.search(r'<p [^>]*data-placeholder[^>]*>Click to add text</p>|<p data-placeholder(="")?[^>]*>Click to add text</p>', text), "an emptied text box went instead of showing its placeholder:\n" + text)
    shown = s.new_page(viewport=(1280, 800))
    shown.goto(base + "presentations/robots/#/2")
    shown.wait_for_selector("html.deck-ready")
    expect(shown.locator("section.present p", has_text="Click to add text").evaluate_all("(ps) => ps.filter((p) => p.offsetWidth > 0).length") == 0, "a text box's placeholder is presented")
    shown.close()
    # The row of tools is kept when it would look the same: clicking the slide's background again changes nothing in it.
    page.mouse.click(1250, 600)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    page.evaluate("() => { window.__rowChanges = 0; new MutationObserver((m) => { window.__rowChanges += m.length; }).observe(document.querySelector('.tb-context'), { childList: true, subtree: true, attributes: true }); }")
    for _ in range(3):
        page.mouse.click(1250, 600)
        page.wait_for_timeout(150)
    expect(page.evaluate("window.__rowChanges") == 0, f"clicking the slide's background redrew the row of tools ({page.evaluate('window.__rowChanges')} changes)")

    # A layout's area for a picture (its default) has a picture placeholder on a new slide: shown as "Click to add picture" in the editor,
    # never presented; a click opens the file chooser and the picture takes its place.
    made = post("/api/new-slide", {"slide": "robots/columns", "layout": "two-col"})["file"]
    columns = os.path.join(work, "slides", made)
    with open(columns, encoding="utf-8") as f:
        text = f.read()
    with open(columns, "w", encoding="utf-8") as f:
        f.write(text.replace('<div data-area="3"></div>', '<div data-area="3">\n    <div class="el el-picture"><img data-placeholder alt=""></div>\n  </div>'))
    page.goto(base + "editor/?slide=" + made)
    page.wait_for_selector("section.present img[data-placeholder]")
    page.wait_for_timeout(600)
    box = page.locator("section.present img[data-placeholder]").bounding_box()
    expect(box and box["width"] > 100 and box["height"] > 60, f"the picture placeholder is not drawn as a box to click: {box}")
    shot("picture-placeholder")
    png = os.path.join(scratch, "dot.png")
    with open(png, "wb") as f:
        f.write(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="))
    with page.expect_file_chooser() as chooser:
        page.locator("section.present img[data-placeholder]").click()
    chooser.value.set_files(png)
    page.wait_for_timeout(2000)
    text = read(columns)
    expect("data-placeholder alt" not in text and re.search(r'<img [^>]*src="[^"]+\.png"', text) and text.count("<img") == 1,
           "the chosen picture did not take the placeholder's place:\n" + text)
    # Insert → Picture on a new two-column slide goes in its first empty column.
    made = post("/api/new-slide", {"slide": "robots/picture", "layout": "two-col"})["file"]
    beside = os.path.join(work, "slides", made)
    page.goto(base + "editor/?slide=" + made)
    page.wait_for_selector("section.present h2")
    page.wait_for_timeout(600)
    page.get_by_role("button", name="Insert", exact=True).click()
    with page.expect_file_chooser() as chooser:
        page.get_by_text("Picture…", exact=True).click()
    chooser.value.set_files(png)
    page.wait_for_timeout(2000)
    text = read(beside)
    expect(text.count("<img") == 1 and re.search(r'<div data-area="2">\s*<div class="el el-picture"><img', text), "Insert → Picture did not go in the first empty column:\n" + text)
    # Review item 15: on a new plain slide the picture goes in the empty area under the title.
    made = post("/api/new-slide", {"slide": "robots/plain-picture", "layout": "plain"})["file"]
    plain_new = os.path.join(work, "slides", made)
    page.goto(base + "editor/?slide=" + made)
    page.wait_for_selector("section.present h2")
    page.wait_for_timeout(600)
    page.get_by_role("button", name="Insert", exact=True).click()
    with page.expect_file_chooser() as chooser:
        page.get_by_text("Picture…", exact=True).click()
    chooser.value.set_files(png)
    page.wait_for_timeout(2000)
    text = read(plain_new)
    expect(text.count("<img") == 1 and "Click to add text" not in text and "<ul>" not in text and "<h2" in text
           and text.index("<h2") < text.index("<img"), "a picture on a new slide did not go under its title:\n" + text)

    # New presentation from the library page: a dialog with the title only, the file name made from it;
    # the editor then opens with its Themes panel (Google Slides' way), where a card sets the theme.
    page.add_init_script(fixture.LIST_VIEW)  # (the List's rows; Grid is the default)
    page.goto(base)
    page.wait_for_selector("tr.talk")
    page.locator("#new").click()
    page.wait_for_selector("dialog.new-talk[open]")
    page.keyboard.type("Ünïcode talk: part 2")
    expect(page.locator("dialog.new-talk input[name=name]").input_value() == "unicode-talk-part-2", "the file name is not made from the title: "
           + page.locator("dialog.new-talk input[name=name]").input_value())
    expect(page.locator("dialog.new-talk .theme-swatch").count() == 0, "the dialog still asks for a theme")
    shot("new-presentation")
    page.keyboard.press("Enter")
    page.wait_for_url("**/editor/?talk=unicode-talk-part-2*")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_selector(".sp-panel[data-panel=themes]:not([hidden])")
    expect("themes" not in page.url, "the address keeps ?themes: " + page.url)
    page.locator(".sp-panel .sp-card", has_text="Generic dark").click()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(800)
    made = json.loads(read(os.path.join(work, "presentations", "unicode-talk-part-2", "presentation.json")))
    expect(made["title"] == "Ünïcode talk: part 2" and made["theme"]["name"] == "generic-dark", f"the dialog made {made['title']!r} in {made['theme']}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
