#!/usr/bin/env python3
"""Pasting and duplicating keep the original's mode, and the copies are selected.
A Manual copy pasted with the pointer over the slide is centred on it (kept inside the slide), without the pointer
a step lower and to the right; an Auto copy goes into the layout at the place nearest the pointer, without it right
after its original in its area, on another slide at the end. Edit → Paste in place (Ctrl+Alt+V) puts the copy at the
original's spot, on this slide or another. Ctrl+D: an Auto copy right after its original, a Manual one 24 px away,
and after moving that copy, Ctrl+D again repeats the move. Several things at once keep their places. One Ctrl+Z each.
On a throw-away copy of the library.

usage: paste-check.py [--shots DIR]
"""
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


COLUMNS = """<section id="{id}" class="two-col" data-layout="two-col c888">
  <div data-area="1">
    <div class="el el-text"><h2>Copies</h2></div>
  </div>
  <div data-area="2">
    <div class="el el-text" id="pl"><p>Left words</p></div>
    <div class="el el-text" id="pl2"><p>Left two</p></div>
  </div>
  <div data-area="3">
    <div class="el el-text" id="pr"><p>Right words</p></div>
  </div>
  <div class="el el-text" id="hand" style="position:absolute; left:100px; top:500px; width:300px"><p>Hand placed</p></div>
</section>
"""
PLAIN = """<section id="{id}">
  <div class="el el-text"><h2>Other</h2></div>
  <div class="el el-text"><p>Plain one</p></div>
  <div class="el el-text"><p>Plain two</p></div>
</section>
"""


def main():
    # (Firefox knows no clipboard permissions, which the session leaves out there; the editor's own clipboard is what is checked here.)
    s = fixture.session(slides={"copies/columns": COLUMNS, "copies/plain": PLAIN},
                        talks={"copies": {"title": "Copies", "theme": {"name": "generic"}, "outline": [{"slide": "copies/columns"}, {"slide": "copies/plain"}]}},
                        viewport=(1500, 900), timeout=8000, permissions=["clipboard-read", "clipboard-write"],
                        url="/editor/?talk=copies", ready=".reveal .present h2", settle=600)
    page, state = s.page, s.state
    text = lambda: state()["text"]  # noqa: E731
    chosen = lambda: state()["chosen"]  # noqa: E731
    present = ".reveal .slides section.present"
    at = lambda x, y: fixture.at(page, x, y)  # noqa: E731
    key = lambda name, wait=350: s.key(name, wait)  # noqa: E731  (the waits here are 350 ms)

    def off():
        page.mouse.move(5, 300)  # over the slide list, not the slide
        page.wait_for_timeout(50)

    def pick(selector, shift=False):
        page.locator(f"{present} {selector}").first.click(modifiers=["Shift"] if shift else None)
        page.wait_for_timeout(150)

    def place(html):
        m = re.search(r"left:\s*(-?\d+)px.*?top:\s*(-?\d+)px", html)
        return (int(m.group(1)), int(m.group(2))) if m else None

    def order(t, *parts):
        where = [t.find(part) for part in parts]
        return all(w >= 0 for w in where) and where == sorted(where)

    original = text()

    # A Manual thing pasted with the pointer over the slide: centred on it, selected; one Ctrl+Z.
    pick("#hand")
    key("Control+c", 150)
    x, y = at(800, 300)
    page.mouse.move(x, y)
    key("Control+v")
    t, c = text(), chosen()
    spot = place(c[0]) if c else None
    expect(t.count("Hand placed") == 2 and len(c) == 1 and 'id="hand"' not in c[0] and spot and abs(spot[0] - 650) <= 3 and abs(spot[1] + 0) < 300,
           f"a Manual copy pasted at the pointer: chosen {c}, at {spot}")
    box = page.evaluate("(() => { const s = document.querySelector('.reveal .slides section.present'); const e = [...s.querySelectorAll('p')].filter((p) => p.textContent === 'Hand placed').pop(); const a = e.getBoundingClientRect(), r = s.getBoundingClientRect(), k = r.width / s.offsetWidth; return [(a.left - r.left + a.width / 2) / k, (a.top - r.top + a.height / 2) / k]; })()")
    expect(abs(box[0] - 800) <= 3 and abs(box[1] - 300) <= 3, f"the copy's middle is not at the pointer: {box}")
    s.shot("paste-at-pointer")
    key("Control+z")
    expect(text() == original, "one Ctrl+Z did not take the paste back")

    # Near the slide's corner: kept inside the slide.
    x, y = at(1270, 710)
    page.mouse.move(x, y)
    key("Control+v")
    spot = place(chosen()[0]) if chosen() else None
    expect(spot and spot[0] <= 1280 - 300 and spot[0] >= 1280 - 300 - 3, f"a copy pasted at the corner is not kept inside the slide: {spot}")
    key("Control+z")

    # Without the pointer over the slide: a step lower and to the right, then a step more.
    off()
    key("Control+v")
    expect(place(chosen()[0]) == (120, 520), f"a Manual copy without the pointer: {chosen()}")
    key("Control+v")
    expect(place(chosen()[0]) == (140, 540), f"a second paste without the pointer is not a step further: {chosen()}")
    key("Control+z")
    key("Control+z")
    expect(text() == original, "two Ctrl+Z did not take two pastes back")

    # Paste in place (Ctrl+Alt+V), the pointer anywhere: the original's very spot.
    x, y = at(800, 300)
    page.mouse.move(x, y)
    key("Control+Alt+v")
    expect(place(chosen()[0]) == (100, 500) and text().count("left:100px; top:500px") == 2, f"Paste in place: {chosen()}")
    key("Control+z")
    expect(text() == original, "one Ctrl+Z did not take Paste in place back")

    # An Auto thing without the pointer: right after its original in its area, selected, no position.
    pick("#pl")
    key("Control+c", 150)
    off()
    key("Control+v")
    t, c = text(), chosen()
    expect(len(c) == 1 and "position" not in c[0] and "Left words" in c[0] and order(t, 'data-area="2"', 'id="pl"', "Left words", 'id="pl2"', 'data-area="3"')
           and t.count("Left words") == 2, f"an Auto copy without the pointer: chosen {c}, file {t}")
    key("Control+z")
    expect(text() == original, "one Ctrl+Z did not take the Auto paste back")

    # An Auto thing with the pointer under the right column: into the right area, as a drop there; one Ctrl+Z.
    r = page.evaluate("(() => { const a = document.querySelector('.reveal .slides section.present #pr').getBoundingClientRect(); return [a.left + a.width / 2, a.bottom + 30]; })()")
    page.mouse.move(r[0], r[1])
    key("Control+v")
    t, c = text(), chosen()
    right = t[t.find('data-area="3"'):]
    expect(len(c) == 1 and "position" not in c[0] and "Left words" in c[0] and "Left words" in right and t.count("Left words") == 2, f"an Auto copy at the pointer did not go into the right area: chosen {c}, file {t}")
    s.shot("paste-auto-at-pointer")
    key("Control+z")
    expect(text() == original, "one Ctrl+Z did not take the Auto paste at the pointer back")

    # Several at once (one Auto, one Manual): both selected, each by its rule; one Ctrl+Z.
    pick("#pl")
    pick("#hand", shift=True)
    key("Control+c", 150)
    off()
    key("Control+v")
    t, c = text(), chosen()
    expect(len(c) == 2 and t.count("Left words") == 2 and t.count("Hand placed") == 2 and any(place(h) == (120, 520) for h in c),
           f"two things pasted: chosen {c}")
    key("Control+z")
    expect(text() == original, "one Ctrl+Z did not take two pasted things back")

    # Ctrl+D on a Manual thing: 24 px away and selected; moved, Ctrl+D again repeats the move.
    key("Escape", 100)
    pick("#hand")
    key("Control+d")
    expect(place(chosen()[0]) == (124, 524) and text().count("Hand placed") == 2, f"Ctrl+D on a Manual thing: {chosen()}")
    for _ in range(3):
        key("Shift+ArrowRight", 120)
    expect(place(chosen()[0]) == (154, 524), f"the duplicate was not moved by the arrows: {chosen()}")
    key("Control+d")
    expect(place(chosen()[0]) == (208, 548) and text().count("Hand placed") == 3, f"Ctrl+D again did not repeat the move (54, 24): {chosen()}")
    key("Control+d")
    expect(place(chosen()[0]) == (262, 572), f"a third Ctrl+D did not repeat the step: {chosen()}")
    key("Control+z")
    expect(text().count("Hand placed") == 3, "one Ctrl+Z took back more than one Ctrl+D")
    while text() != original and state()["steps"] > 1:
        before = text()
        key("Control+z", 200)
        if text() == before:
            break
    expect(text() == original, "Ctrl+Z did not come back to the original")

    # Ctrl+D on an Auto thing: right after it, in its area, selected.
    pick("#pr")
    key("Control+d")
    t, c = text(), chosen()
    expect(len(c) == 1 and "position" not in c[0] and order(t, 'data-area="3"', 'id="pr"', "Right words", 'id="hand"') and t.count("Right words") == 2,
           f"Ctrl+D on an Auto thing: {c}, {t}")
    key("Control+z")
    # Ctrl+D on two: both copied and selected.
    pick("#pl")
    pick("#hand", shift=True)
    key("Control+d")
    c = chosen()
    expect(len(c) == 2 and text().count("Left words") == 2 and any(place(h) == (124, 524) for h in c), f"Ctrl+D on two things: {c}")
    key("Control+z")
    expect(text() == original, "one Ctrl+Z did not take a Ctrl+D of two things back")

    # On another slide: an Auto copy at the end of its things, a Manual one in place with Paste in place.
    pick("#pl")
    key("Control+c", 150)
    key("Escape", 100)
    off()
    page.evaluate("SlideDeck.go(1)")
    page.wait_for_function(f"document.querySelector('.edit-file') && document.querySelector('.edit-file').textContent.startsWith('{fixture.folder('copies/plain')}')")
    page.wait_for_timeout(400)
    other = text()
    key("Control+v", 700)
    t, c = text(), chosen()
    expect(len(c) == 1 and order(t, "Plain one", "Plain two", "Left words") and "data-in-area" not in t, f"an Auto copy on another slide: {t}")
    key("Control+z")
    expect(text() == other, "one Ctrl+Z did not take the paste on another slide back")
    page.evaluate("SlideDeck.go(0)")
    page.wait_for_function(f"document.querySelector('.edit-file') && document.querySelector('.edit-file').textContent.startsWith('{fixture.folder('copies/columns')}')")
    page.wait_for_timeout(400)
    pick("#hand")
    key("Control+c", 150)
    key("Escape", 100)
    page.evaluate("SlideDeck.go(1)")
    page.wait_for_function(f"document.querySelector('.edit-file') && document.querySelector('.edit-file').textContent.startsWith('{fixture.folder('copies/plain')}')")
    page.wait_for_timeout(400)
    page.click('.mb-title[data-menu="Edit"]')
    page.click('.mb-item[data-label="Paste in place"]')
    page.wait_for_timeout(500)
    c = chosen()
    expect(len(c) == 1 and place(c[0]) == (100, 500), f"Edit → Paste in place on another slide: {c}")
    key("Control+z")
    expect(text() == other, "one Ctrl+Z did not take Paste in place on another slide back")

    # Ctrl+drag: the copy selected (it was; kept).
    page.evaluate("SlideDeck.go(0)")
    page.wait_for_function(f"document.querySelector('.edit-file') && document.querySelector('.edit-file').textContent.startsWith('{fixture.folder('copies/columns')}')")
    page.wait_for_timeout(400)
    pick("#hand")
    a = page.locator(f"{present} #hand").bounding_box()
    page.keyboard.down("Control")
    page.mouse.move(a["x"] + 40, a["y"] + a["height"] / 2)
    page.mouse.down()
    page.mouse.move(a["x"] + 140, a["y"] + a["height"] / 2 - 100, steps=8)
    page.mouse.up()
    page.keyboard.up("Control")
    page.wait_for_timeout(400)
    c = chosen()
    expect(len(c) == 1 and "Hand placed" in c[0] and 'id="hand"' not in c[0] and text().count("Hand placed") == 2, f"Ctrl+drag: the copy not selected: {c}")
    key("Control+z")

    # Format 1's text box and group, copied in an old tool, pasted: each a wrapper of its type, the old class gone.
    before = text()
    page.evaluate("""SlideCore.local.set('slide-deck-clip', { html: [
      '<div class="text-box" style="position:absolute; left:100px; top:100px; width:300px"><p>Old box</p><p>Second</p></div>',
      '<div class="group" style="position:absolute; left:500px; top:100px; width:300px; height:100px"><div class="el el-text" style="position:absolute; left:0px; top:0px; width:300px"><p>Old member</p></div></div>'],
      text: 'Old box', slide: null })""")
    off()
    page.evaluate("SlideEditor.host.clipIn()")  # (Edit → Paste: the system's clipboard holds other words)
    page.wait_for_timeout(350)
    t = text()
    expect(re.search(r'<div class="el el-text"[^>]*>\s*<p>Old box</p>', t) and re.search(r'<div class="el el-group"[^>]*>\s*<div class="el el-text"[^>]*><p>Old member', t)
           and "text-box" not in t and not re.search(r'class="[^"]*(?<![-\w])group\b', t),
           "a format 1 text box or group pasted keeps its old class, or is not a wrapper of its type:\n" + t)
    key("Control+z")
    expect(text() == before, "one Ctrl+Z did not take the format 1 paste back")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
