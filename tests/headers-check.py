#!/usr/bin/env python3
"""Try headers and footers in three layers (theme, presentation, slide; theme/deck.js finish(),
editor/footer.js): a slide's own slot text and its footer or header left off, drawn alike in the
viewer and the editor; in the editor a click on a footer slot edits the PRESENTATION's text (the
chip says so), drawn again in place; Reset to the theme's default takes it away; Hide the footer
on this slide writes data-footer="none" into the slide; the section bar hidden on one slide; Use
for the theme… writes the library's own copy of the theme. The layout decides whether they show
(looks.py frame_of/frame_css; a slide's data-header/-footer="show" or "none" wins); Edit header and
Edit footer offer Whole presentation or Only this slide, mark a slide that sets its own, and take it
back with Back to the presentation's; the Layout mode's Header and footer saves the library's layout.
On a throw-away copy of the library.

usage: headers-check.py [--shots DIR]
"""
import json
import os
import shutil
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import looks  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)


def write(path, text):
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


FOOT = """(file) => { const s = [...document.querySelectorAll('.reveal .slides section[data-file]')].find((x) => x.dataset.file === file);
  const f = s.querySelector('.chrome-footer'), bar = s.querySelector('.chrome-chapters');
  return { left: s.querySelector('.footer-left').textContent, center: s.querySelector('.footer-center').textContent, right: s.querySelector('.footer-right').textContent,
    footer: getComputedStyle(f).display !== 'none', header: !!bar && getComputedStyle(bar).display !== 'none', own: !!s.querySelector('.chrome-footer [data-own]') }; }"""


def main():
    args = fixture.options()
    # The layout's say (looks.py): a copy that says nothing takes it from the layout it was copied from; a box places it.
    copied = looks.frame_of({"name": "my-title", "based_on": "title@0000"})
    expect(copied == {"header": False, "footer": False}, f"a copy of title without header/footer should take title's: {copied}")
    css = "\n".join(looks.frame_css("mine", {"header": False, "footer": {"x": 0, "y": 600, "w": 640, "h": 40}}))
    expect(".reveal section.mine:not(.show-header) .chrome-chapters { display: none" in css and "section.mine.mine .chrome-footer { left: calc(0px * var(--slide-x, 1)); top: 600px; width: calc(640px * var(--slide-x, 1))" in css, f"frame_css: {css}")
    session = fixture.session(browser=False)  # (not `s`: the body names the slide's box s)
    work, base = session.work, session.base
    # A built-in layout is copied to edit, never updated in place (2026-12-03): the library has its own two-col here,
    # so the Layout panel's Save changes to… writes it.
    os.makedirs(os.path.join(work, "layouts"), exist_ok=True)
    shutil.copy(os.path.join(deck.APP, "theme", "layouts", "two-col.json"), os.path.join(work, "layouts", "two-col.json"))
    slides = os.path.join(work, "slides")
    talk = os.path.join(work, "presentations", "check", "presentation.json")
    own, bare, plain = "examples/two-col/slide.html", "examples/image-left/slide.html", "examples/code/slide.html"
    # The slide layer, written by hand as the format says.
    text = read(os.path.join(slides, own))
    write(os.path.join(slides, own), text.replace('<section id="two-col" class="two-col">', '<section id="two-col" class="two-col" data-footer-right="Own {n}">'))
    text = read(os.path.join(slides, bare))
    write(os.path.join(slides, bare), text.replace('class="two-col"', 'class="two-col" data-footer="none" data-header="none"', 1))
    expect('data-footer="none"' in read(os.path.join(slides, bare)), "the check could not write its own slide (image-left's section changed)")
    # A title slide that shows the section bar though its layout leaves it off.
    title, full = "examples/title/slide.html", "examples/image-full/slide.html"
    text = read(os.path.join(slides, title))
    write(os.path.join(slides, title), text.replace('class="title">', 'class="title" data-header="show">', 1))
    expect('data-header="show"' in read(os.path.join(slides, title)), "the check could not write its own title slide")
    # A layout of the library's own that leaves the section bar off.
    write(os.path.join(work, "layouts", "no-bar.json"), json.dumps({"name": "no-bar", "label": "No bar", "positioned": False, "header": False, "css": [], "slots": [
        {"default": "heading", "x": 64, "y": 36, "w": 1152, "h": 96}, {"x": 64, "y": 148, "w": 1152, "h": 536}]}))
    write(os.path.join(slides, full), '<section id="image-full" class="no-bar">\n  <div class="el el-text"><h2>No section bar here</h2></div>\n</section>\n')
    deck.git(work, "add", "layouts")
    _ok, out = deck.git(work, "commit", "-qam", "the check's own slides")
    page = session.new_page(viewport=(1400, 860), timeout=8000)

    # The viewer draws the slide layer.
    page.goto(f"{base}/presentations/check/")
    page.wait_for_selector(".reveal .slides section[data-file]")
    page.wait_for_timeout(500)
    a, b, c = page.evaluate(FOOT, own), page.evaluate(FOOT, bare), page.evaluate(FOOT, plain)
    expect(a["right"].startswith("Own ") and a["right"][4:].isdigit(), f"a slide's own footer slot is not drawn: {a}")
    expect(a["center"] == c["center"] and a["center"], f"a slide's own slot changed the other slots: {a} vs {c}")
    expect(not b["footer"] and not b["header"], f"data-footer/-header=none left the footer or header on: {b}")
    expect(c["footer"] and c["header"] and "·" in c["right"], f"an ordinary slide lost the theme's footer or header: {c}")
    # The layout decides: this one leaves the section bar off and shows the footer; a slide's "show" wins.
    d, t = page.evaluate(FOOT, full), page.evaluate(FOOT, title)
    expect(not d["header"] and d["footer"], f"a layout with header false should leave the header off and show the footer: {d}")
    expect(t["header"], f"data-header=\"show\" did not show the section bar on a title slide: {t}")

    # The editor: the same, and a click on a slot edits the presentation's text.
    page.goto(f"{base}/editor/?talk=check&slide={plain}")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(800)
    expect(page.evaluate(FOOT, own)["own"], "the editor does not mark a slot the slide sets itself")
    page.locator("section.present .footer-center").click()
    page.wait_for_selector(".ft-pop")
    expect(page.locator(".ft-chip").inner_text() == "The theme's default", f"the chip says {page.locator('.ft-chip').inner_text()!r}, not the theme's default")
    expect(page.locator(".ft-text").evaluate("(e) => e.value") == "{short_title}", f"the field holds {page.locator('.ft-text').evaluate('(e) => e.value')!r}")
    expect(page.locator(".ft-text").inner_text().strip() == "Short title", f"the field shows {page.locator('.ft-text').inner_text()!r}, not the chip's name")
    fixture.shot(page, "footer-pop")
    page.locator(".ft-text").fill("Robots ")
    page.get_by_role("button", name="Slide number").click()
    page.keyboard.press("Enter")
    page.wait_for_function("() => /^Robots \\d+$/.test(document.querySelector('section.present .footer-center').textContent)")
    saved = json.loads(read(talk))
    expect(saved.get("footer") == {"center": "Robots {n}"}, f"the presentation's footer is {saved.get('footer')}")
    expect(page.evaluate(FOOT, own)["center"].startswith("Robots"), "another slide of the presentation does not show the new footer")

    page.locator("section.present .footer-center").click()
    page.wait_for_selector(".ft-pop")
    expect(page.locator(".ft-chip").inner_text() == "This presentation", f"after a change the chip says {page.locator('.ft-chip').inner_text()!r}")
    page.get_by_role("button", name="Reset to the theme's default").click()
    page.wait_for_function("() => !/^Robots/.test(document.querySelector('section.present .footer-center').textContent)")
    expect("footer" not in json.loads(read(talk)), f"Reset left a footer in the presentation: {json.loads(read(talk)).get('footer')}")

    # Esc closes the panel and changes nothing.
    page.locator("section.present .footer-right").click()
    page.wait_for_selector(".ft-pop")
    page.keyboard.press("Escape")
    expect(page.locator(".ft-pop").count() == 0, "Esc did not close the footer panel")

    # The buttons at the slide's edges: Edit header just above it, Edit footer just below.
    spot = page.evaluate("""() => { const s = document.querySelector('.reveal .slides section.present').getBoundingClientRect();
      const h = document.querySelector('.ft-edge-header').getBoundingClientRect(), f = document.querySelector('.ft-edge-footer').getBoundingClientRect();
      return { s: [s.left, s.top, s.bottom], h: [h.left, h.top, h.bottom], f: [f.left, f.top, f.bottom] }; }""")
    s, h, f = spot["s"], spot["h"], spot["f"]
    expect(abs(h[0] - s[0]) < 2 and abs(h[2] - s[1]) < 4, f"Edit header is not just above the slide: {spot}")
    expect(abs(f[0] - s[0]) < 2 and abs(f[1] - s[2]) < 4, f"Edit footer is not just below the slide: {spot}")
    page.get_by_role("button", name="Edit footer").click()
    page.wait_for_selector(".ft-pop")
    expect(page.locator(".ft-slots .on").inner_text() == "Middle" and page.locator(".ft-text").evaluate("(e) => e.value") == "{short_title}",
           f"Edit footer did not open the footer's middle: {page.locator('.ft-pop').inner_text()!r}")
    fixture.shot(page, "edit-footer")
    page.locator(".ft-slots").get_by_role("button", name="Right").click()
    expect(page.locator(".ft-slots .on").inner_text() == "Right" and "{n}" in page.locator(".ft-text").evaluate("(e) => e.value"),
           f"the panel did not switch to the footer's right: {page.locator('.ft-text').evaluate('(e) => e.value')!r}")
    page.get_by_role("button", name="Edit footer").click()
    page.wait_for_timeout(150)
    page.get_by_role("button", name="Edit footer").click()
    page.wait_for_timeout(150)
    expect(page.locator(".ft-pop").count() == 1, "Edit footer pressed again did not toggle its panel")
    page.get_by_role("button", name="Edit header").click()
    page.wait_for_selector(".ft-pop >> text=Header: the section bar")
    expect(page.locator(".ft-pop").count() == 1, "Edit header left the footer's panel open too")
    page.keyboard.press("Escape")

    # The eye beside each pen (2026-12-04): hides or shows it on this slide, one Ctrl+Z, in step with the Layout panel's ticks.
    TEXT = "window.SlideEditor.state().text"
    EDGE = """(w) => { const g = document.querySelector('.ft-edge-' + w); return { label: g.querySelector('.ft-edge-label').textContent, off: g.classList.contains('off'),
      tip: g.querySelector('.ft-edge-eye').title, pen: !!g.querySelector('.ft-edge-pen'), dim: getComputedStyle(g.querySelector('.ft-edge-label')).opacity }; }"""
    fe = page.evaluate(EDGE, "footer")
    expect(fe["label"] == "Footer" and fe["pen"] and fe["tip"] == "Hide the footer on this slide" and not fe["off"], f"the footer's edge: Footer, a pen, an eye to hide it: {fe}")
    expect(page.evaluate(EDGE, "header")["tip"] == "Hide the header on this slide", "the header's eye says Hide the header on this slide")
    before = page.evaluate(TEXT)
    page.locator(".ft-edge-footer .ft-edge-eye").click()
    page.wait_for_timeout(300)
    fe = page.evaluate(EDGE, "footer")
    expect('data-footer="none"' in page.evaluate(TEXT) and not page.evaluate(FOOT, plain)["footer"], "the eye hides the footer on this slide (data-footer=\"none\")")
    expect(fe["off"] and fe["tip"] == "Show the footer on this slide" and float(fe["dim"]) < 0.9, f"hidden: the eye crossed out, its tip Show, the label dimmed: {fe}")
    fixture.shot(page, "edge-eye")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(page.evaluate(TEXT) == before and page.evaluate(FOOT, plain)["footer"] and not page.evaluate(EDGE, "footer")["off"], "one Ctrl+Z shows the footer again")
    # The header's eye and the Layout panel's tick agree, both ways.
    page.locator(".ft-edge-header .ft-edge-eye").click()
    page.wait_for_timeout(300)
    expect('data-header="none"' in page.evaluate(TEXT) and not page.evaluate(FOOT, plain)["header"], "the header's eye hides the section bar on this slide")
    page.locator(".sp-rail [data-panel=layout]").click()
    page.wait_for_selector(".lp-ticks input[data-frame=header]")
    expect(not page.locator(".lp-ticks input[data-frame=header]").is_checked(), "the Layout panel's Header tick is off after the eye hid it")
    page.locator(".lp-ticks input[data-frame=header]").check()
    page.wait_for_timeout(300)
    # (the panel's first change also writes the slide's areas into its file, so only the attribute is compared)
    expect("data-header" not in page.evaluate(TEXT) and not page.evaluate(EDGE, "header")["off"], "the Header tick on: the eye open again, nothing left in the file")
    page.locator(".lp-ticks input[data-frame=footer]").uncheck()
    page.wait_for_timeout(300)
    expect(page.evaluate(EDGE, "footer")["off"], "the Footer tick off: the footer's eye crossed out")
    page.locator(".ft-edge-footer .ft-edge-eye").click()
    page.wait_for_timeout(300)
    expect('data-footer="' not in page.evaluate(TEXT) and page.locator(".lp-ticks input[data-frame=footer]").is_checked(), "the eye shows it again and the tick follows")
    page.locator(".sp-rail [data-panel=layout]").click()
    page.wait_for_timeout(200)
    # A layout that leaves the header off (title): the eye shows it with data-header="show", and hides it again by writing nothing.
    page.goto(f"{base}/editor/?talk=check&slide=examples/title/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(800)
    he = page.evaluate(EDGE, "header")
    expect(not he["off"] and 'data-header="show"' in page.evaluate(TEXT), f"a title slide with data-header=show: the eye open: {he}")
    page.locator(".ft-edge-header .ft-edge-eye").click()
    page.wait_for_timeout(300)
    expect("data-header" not in page.evaluate(TEXT) and page.evaluate(EDGE, "header")["off"], "hidden where the layout hides it: nothing written, the eye crossed out")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    page.goto(f"{base}/editor/?talk=check&slide={plain}")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(800)
    expect(page.locator(".ft-pop").count() == 0, "Esc did not close the header panel")

    # Hide the footer on this slide: the slide's own file says so.
    page.locator("section.present .footer-right").click()
    page.locator(".ft-pop").get_by_role("button", name="Hide the footer on this slide").click()
    fixture.until(lambda: 'data-footer="none"' in read(os.path.join(slides, plain)))
    expect('data-footer="none"' in read(os.path.join(slides, plain)), "Hide the footer on this slide did not write data-footer=\"none\":\n" + read(os.path.join(slides, plain))[:300])
    expect(not page.evaluate(FOOT, plain)["footer"], "the footer still shows on the slide that hides it")
    page.keyboard.press("Control+z")
    fixture.until(lambda: 'data-footer' not in read(os.path.join(slides, plain)))
    expect('data-footer' not in read(os.path.join(slides, plain)), "Ctrl+Z did not take the hidden footer back")

    # The section bar, hidden on this slide only.
    page.locator("section.present .chrome-chapters").click(position={"x": 5, "y": 5})
    page.wait_for_selector(".ft-pop")
    expect(page.locator(".ft-scope .on").inner_text() == "Whole presentation", f"the header's panel did not open on the whole presentation: {page.locator('.ft-pop').inner_text()!r}")
    page.get_by_role("button", name="Only this slide").click()
    page.get_by_role("button", name="Hide it on this slide").click()
    fixture.until(lambda: 'data-header="none"' in read(os.path.join(slides, plain)))
    expect('data-header="none"' in read(os.path.join(slides, plain)) and not page.evaluate(FOOT, plain)["header"], "Hide it on this slide did not hide the section bar")
    expect(page.locator(".ft-edge-header.own").count() == 1, "Edit header does not carry the mark of a slide that sets its own header")
    page.get_by_role("button", name="Edit header").click()
    page.wait_for_selector(".ft-pop")
    expect(page.locator(".ft-scope .on").inner_text() == "Only this slide", "a slide that hides its header did not open its panel on Only this slide")
    page.get_by_role("button", name="Back to the presentation's").click()
    fixture.until(lambda: 'data-header' not in read(os.path.join(slides, plain)))
    expect('data-header' not in read(os.path.join(slides, plain)) and page.evaluate(FOOT, plain)["header"], "Back to the presentation's did not take the slide's header setting away")
    expect(page.locator(".ft-edge-header.own").count() == 0, "the mark stayed after Back to the presentation's")

    # Only this slide, for the footer's text: the slide's own file says it, other slides keep the presentation's.
    page.get_by_role("button", name="Edit footer").click()
    page.wait_for_selector(".ft-pop")
    page.get_by_role("button", name="Only this slide").click()
    page.locator(".ft-text").fill("Mine")
    page.keyboard.press("Enter")
    fixture.until(lambda: 'data-footer-center="Mine"' in read(os.path.join(slides, plain)))
    expect('data-footer-center="Mine"' in read(os.path.join(slides, plain)), "Only this slide did not write the slide's own footer text:\n" + read(os.path.join(slides, plain))[:300])
    expect(page.evaluate(FOOT, plain)["center"] == "Mine" and page.evaluate(FOOT, own)["center"] != "Mine", "the slide's own text is not drawn on it alone")
    expect("footer" not in json.loads(read(talk)), "Only this slide changed the presentation's footer")
    expect(page.locator(".ft-edge-footer.own").count() == 1, "Edit footer does not carry the mark of a slide with its own footer")
    if args.shots:
        page.get_by_role("button", name="Edit footer").click()
        page.wait_for_selector(".ft-pop")
        fixture.shot(page, "only-this-slide")
        page.keyboard.press("Escape")
    page.get_by_role("button", name="Edit footer").click()
    page.wait_for_selector(".ft-pop")
    expect(page.locator(".ft-chip").inner_text() == "This slide only", f"the chip says {page.locator('.ft-chip').inner_text()!r}")
    page.get_by_role("button", name="Back to the presentation's").click()
    fixture.until(lambda: 'data-footer' not in read(os.path.join(slides, plain)))
    expect('data-footer' not in read(os.path.join(slides, plain)) and page.locator(".ft-edge-footer.own").count() == 0, "Back to the presentation's left the slide's footer text or the mark")

    # Use for the theme…: the library's own copy of the theme says it; this presentation takes it.
    page.locator("section.present .footer-center").click()
    page.locator(".ft-text").fill("Theme words")
    page.get_by_role("button", name="Use for the theme…").click()
    page.get_by_role("button", name="Use for the theme", exact=True).click()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_function("() => (document.querySelector('section.present .footer-center') || {}).textContent === 'Theme words'")
    mine = json.loads(read(os.path.join(work, "themes", "liu", "theme.json")))
    expect(mine.get("footer") == {"left": "logo", "center": "Theme words", "right": "{date} · {n}/{total}"}, f"the library's theme footer is {mine.get('footer')}")
    expect("footer" not in json.loads(read(talk)), "the presentation kept a footer of its own after Use for the theme")
    expect(page.evaluate("() => document.querySelector('section.present').dataset.file") == plain, "the page did not come back on the same slide")

    # A slide whose layout leaves the section bar off: Show it on this slide writes "show".
    page.goto(f"{base}/editor/?talk=check&slide={full}")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(800)
    expect(not page.evaluate(FOOT, full)["header"], "a slide whose layout leaves the section bar off shows it in the editor")
    page.get_by_role("button", name="Edit header").click()
    page.wait_for_selector(".ft-pop")
    expect("layout leaves the section bar off" in page.locator(".ft-pop").inner_text(), f"the panel does not say the layout leaves it off: {page.locator('.ft-pop').inner_text()!r}")
    page.get_by_role("button", name="Only this slide").click()
    page.get_by_role("button", name="Show it on this slide").click()
    fixture.until(lambda: 'data-header="show"' in read(os.path.join(slides, full)))
    expect('data-header="show"' in read(os.path.join(slides, full)) and page.evaluate(FOOT, full)["header"], "Show it on this slide did not show the section bar")
    page.keyboard.press("Control+z")
    fixture.until(lambda: 'data-header' not in read(os.path.join(slides, full)))
    expect('data-header' not in read(os.path.join(slides, full)), "Ctrl+Z did not take data-header=\"show\" back")

    # The Layout panel's Footer tick: off on this slide at once, then, in the layout editor, Save changes: off in the layout.
    page.goto(f"{base}/editor/?talk=check&slide={own}")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(800)
    page.locator(".sp-rail [data-panel=layout]").click()
    page.wait_for_selector(".sp-panel[data-panel=layout] .lp-ticks input[data-frame=footer]")
    page.locator(".lp-ticks input[data-frame=footer]").uncheck()
    page.wait_for_function("""() => { const s = document.querySelector('.reveal .slides section.present .chrome-footer'); return s && getComputedStyle(s).display === 'none'; }""", timeout=8000)
    fixture.shot(page, "layout-footer-off")
    page.locator(".lp-edit").click()
    page.locator(".lp-save-changes").click()
    page.locator("dialog.core-ask").get_by_role("button", name="Save").first.click()
    mine = os.path.join(work, "layouts", "two-col.json")
    fixture.until(lambda: os.path.isfile(mine) and json.loads(read(mine)).get("footer") is False)
    expect(os.path.isfile(mine) and json.loads(read(mine)).get("footer") is False, f"the library's two-col does not say footer false: {read(mine) if os.path.isfile(mine) else 'no file'}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
