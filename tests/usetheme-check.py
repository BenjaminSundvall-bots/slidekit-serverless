#!/usr/bin/env python3
"""Slide → Use the presentation's theme and Tools → Use the presentation's theme on every slide (Benjamin, 2026-12-08),
on a PowerPoint file imported with its own look (tests/convert/'s generated course: a master that draws a rule, a band
and a line of words on every slide, coloured words, text sizes, one slide's own dark background), in the editor:

- on one slide: what the master drew (data-name "From the slide master") is gone, and so are the words' own colours and
  the text sizes; everything else is the same byte for byte (words, places, shapes, spacing, the layout and its areas);
  one Ctrl+Z gives the slide back as it was;
- on every slide: the question says how many slides change and that the presentation's own theme, made from the file,
  needs another chosen too; after it no slide has the master's things or a background of its own, the Themes panel is
  open, and one Ctrl+Z gives every slide's file back as it was.

On a throw-away copy of the library.

usage: usetheme-check.py [--shots DIR] [--browser chromium|firefox]
"""
import difflib
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import convert_samples  # noqa: E402  (tests/convert/'s files)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
from convert import deck_out, pptx_in  # noqa: E402

MASTER = 'data-name="From the slide master"'
NAME = "course"


def imported(work, files):
    """The generated course imported with its own look; files[folder] = its slide.html's text as written."""
    path = os.path.join(os.path.dirname(work), "Course.pptx")
    convert_samples.generated(path)
    deck_out.write(pptx_in.read(path), NAME, True)
    for folder in sorted(os.listdir(os.path.join(work, "slides", NAME))):
        files[folder] = fixture.read(os.path.join(work, "slides", NAME, folder, "slide.html"))


def without_look(text):
    """A slide's text with what the action takes away taken away by hand: the master's things, the words' own colours,
    text sizes and the slide's own background (what the import writes of them: deck_out.py)."""
    text = re.sub(r'\n *<svg [^\n]*' + MASTER + r'[^\n]*</svg>', "", text)
    text = re.sub(r'\n( *)<div [^\n]*' + MASTER + r'[^\n]*>.*?\n\1</div>', "", text, flags=re.S)
    text = re.sub(r' style="font-size:[\d.]+px"|; font-size:[\d.]+px|font-size:[\d.]+px; ', "", text)
    text = re.sub(r'<span style="color:#[0-9a-f]{6}">(.*?)</span>', r"\1", text)
    text = re.sub(r'; color:#[0-9a-f]{6}(?=["; ])|(?<=style=")color:#[0-9a-f]{6}; ', "", text)  # (a colour beside what stays: capitals, a list item's spacing)
    mark = r"--mark:(?:#[0-9a-f]{6}|var\(--[a-z]+\))"
    text = re.sub(f' style="{mark}"|; {mark}(?=["; ])|(?<=style="){mark}; ', "", text)  # (a list mark's colour: the theme's comes back)
    return re.sub(r' data-background-color="#[0-9a-f]{6}"', "", text)


def menu(page, name, label):
    page.click(f'.mb-title[data-menu="{name}"]')
    page.click(f'.mb-item[data-label="{label}"]')


def main():
    fixture.options()
    files = {}
    s = fixture.session(setup=lambda work: imported(work, files), browser=False)
    page = s.new_page(viewport=(1400, 900))
    kind = s.kind
    n = len(files)  # (the course sample's slides: it grows with the converters' cases)
    expect(n >= 5 and all(t.count(MASTER) == 3 for t in files.values()), f"the import put the master's three things on each slide: {list(files)}")

    # One slide: the master's things, the words' colours and the text sizes gone; the rest as it was; Ctrl+Z.
    folder = next(f for f in files if "Three kinds of soil" in files[f])
    before = files[folder]
    s.goto(f"/editor/?talk={NAME}&slide={NAME}/{folder}/slide.html", "html.deck-ready.editing", 400, page=page)
    expect(page.evaluate("SlideEditor.internal.text()") == before, f"{kind}: the editor opened the slide with other text than its file's")
    menu(page, "Slide", "Use the presentation's theme")
    page.wait_for_timeout(300)
    after = page.evaluate("SlideEditor.internal.text()")
    fixture.shot(page, f"usetheme-slide-{kind}")
    expect(MASTER not in after and "font-size" not in after and "color:" not in after and "<span" not in after,
           f"{kind}: the slide still has something of its own look: {after}")
    # (compared without the line breaks between tags: a thing the action changed is written again in the editor's form, a
    # wrapper holding one paragraph on one line, where the import writes the paragraph on a line of its own)
    squeezed = lambda t: re.sub(r">\s+<", "><", t)  # noqa: E731
    expect(squeezed(after) == squeezed(without_look(before)), f"{kind}: the action changed more than the slide's own look:\n{after}\nagainst\n{without_look(before)}")
    expect("takes the presentation's theme now" in page.locator(".edit-toast").inner_text(), f"{kind}: what was said: {page.locator('.edit-toast').inner_text()!r}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(page.evaluate("SlideEditor.internal.text()") == before, f"{kind}: Ctrl+Z did not give the slide back: {page.evaluate('SlideEditor.internal.text()')}")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(600)

    # Every slide: asked first, how many said, the file's theme said; then every file without the look; one Ctrl+Z.
    menu(page, "Tools", "Use the presentation's theme on every slide…")
    page.wait_for_selector("dialog.core-ask", timeout=20000)
    words = page.locator("dialog.core-ask").inner_text()
    fixture.shot(page, f"usetheme-all-asked-{kind}")
    expect(f"All {n} slides set colours, text sizes or a background of their own" in words and "was made from the imported file" in words
           and "choose another theme" in words, f"{kind}: the question says {words!r}")
    page.locator("dialog.core-ask button", has_text=f"Change {n} slides").click()
    texts = {}
    for _ in range(60):
        page.wait_for_timeout(250)
        texts = {f: fixture.read(os.path.join(s.work, "slides", NAME, f, "slide.html")) for f in files}
        if not any(MASTER in t for t in texts.values()):
            break
    differ = {f: "\n".join(difflib.unified_diff(without_look(files[f]).splitlines(), texts[f].splitlines(), lineterm="", n=0)) for f in files if texts[f] != without_look(files[f])}
    marked = sum("--mark:" in t for t in files.values())  # (the file's list marks in their words' colour, as PowerPoint draws them)
    expect(marked and all(MASTER not in t and "data-background-color" not in t and "font-size" not in t and "--mark:" not in t for t in texts.values()) and not differ,
           f"{kind}: every slide without its own look, the rest as it was: {differ}")
    try:  # (after the slides are drawn again)
        page.wait_for_function("() => SlidePanel.now() === 'themes' && !document.querySelector('dialog.core-ask')", timeout=20000)
    except Exception:  # noqa: BLE001 (said below)
        pass
    expect(page.evaluate("SlidePanel.now()") == "themes", f"{kind}: the Themes panel is not open after: {page.evaluate('SlidePanel.now()')}")
    page.wait_for_timeout(500)
    fixture.shot(page, f"usetheme-all-{kind}")
    page.keyboard.press("Escape")
    page.evaluate("() => document.activeElement && document.activeElement.blur && document.activeElement.blur()")
    page.keyboard.press("Control+z")
    for _ in range(60):
        page.wait_for_timeout(250)
        texts = {f: fixture.read(os.path.join(s.work, "slides", NAME, f, "slide.html")) for f in files}
        if texts == files:
            break
    expect(texts == files, f"{kind}: one Ctrl+Z did not give every slide back: {[f for f in files if texts[f] != files[f]]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
