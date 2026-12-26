#!/usr/bin/env python3
"""The editor's speaker-notes panel under the slide, on a throw-away copy of the library:
- the slide's Footer row has air under it, above the notes, at every interface size, and the slide is hardly smaller;
- the panel is drawn in the scheme's own surfaces, light and dark: no yellow slip, the text in the scheme's text colour;
- Insert cue (the panel's one button, and its key) offers the four cues the Teleprompter reads and puts the format's
  marker where the text cursor is in the notes, or at their end; a cue is a tinted chip, the auto click a filled one;
- a cue is its text while the text cursor is on or against it, and a chip again when it leaves; one typed by hand is a
  chip; a pause's length is written with its unit ([pause 5] as [pause 5s]) and shown on its chip, minutes as min;
- Up and Down (and Shift with them) stop on a line that holds only a cue, the first and last line too.

usage: notes-panel-check.py [--shots DIR]
"""
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

SLIDE = """<section id="{id}">
  <div class="el el-text"><h2>Notes</h2></div>
  <div class="el el-text"><ul><li>One</li><li class="fragment">Two</li></ul></div>
  <aside class="notes"><p>First the one, then the other.</p></aside>
</section>
"""

BARE = """<section id="{id}">
  <div class="el el-text"><h2>No notes</h2></div>
</section>
"""

# (notes whose first, third and last lines hold only a cue: section 6)
LINES = """<section id="{id}">
  <div class="el el-text"><h2>Cue lines</h2></div>
  <aside class="notes"><p>[pause]</p><p>as</p><p>[next]</p><p>qwr</p><p>[pause 5s]</p></aside>
</section>
"""

PLACES = """(() => { const r = (e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, height: b.height }; };
  const foot = [...document.querySelectorAll('.ft-edge')].find((e) => e.textContent.includes('Footer')), head = [...document.querySelectorAll('.ft-edge')].find((e) => e.textContent.includes('Header'));
  return { foot: r(foot), head: r(head), inside: foot.classList.contains('inside'), notes: r(document.querySelector('.edit-notes')), slide: r(document.querySelector('.reveal .slides section.present')),
    bar: r(document.querySelector('.edit-context')) }; })()"""

LOOK = """(() => { const probe = document.createElement('i'); document.querySelector('.edit-notes').append(probe);
  const as = (css, prop) => { probe.style.cssText = css; return getComputedStyle(probe)[prop]; };
  const panel = getComputedStyle(document.querySelector('.edit-notes')), area = getComputedStyle(document.querySelector('.notes-area'));
  const got = { panel: panel.backgroundColor, bar: as('background: var(--ui-bar)', 'backgroundColor'), area: area.backgroundColor, text: area.color, ink: as('color: var(--ui-text)', 'color'),
    edge: panel.borderTopWidth, scheme: getComputedStyle(document.documentElement).colorScheme };
  probe.remove();
  return got; })()"""


def main():
    session = fixture.session(slides={"notes/one": SLIDE, "notes/none": BARE, "notes/lines": LINES},
                              talks={"notes": {"title": "Notes", "theme": {"name": "generic"}, "outline": [{"slide": "notes/one"}, {"slide": "notes/none"}, {"slide": "notes/lines"}]}},
                              viewport=(1500, 900), timeout=8000, url="/editor/?talk=notes", ready=".reveal .present h2", settle=600)
    page, text = session.page, session.text

    # 1. Air under the Footer row, at three interface sizes; the slide gives up 14 px of height at most (times the size).
    for size in (1, 1.4, 0.8):
        fixture.prefer(session.work, {"ui.scale": size})
        page.reload()
        page.wait_for_selector(".reveal .present h2")
        page.wait_for_selector(".ft-edge")
        page.wait_for_timeout(700)
        at = page.evaluate(PLACES)
        air, over = at["notes"]["top"] - at["foot"]["bottom"], at["head"]["top"] - at["bar"]["bottom"]
        room = at["notes"]["top"] - at["bar"]["bottom"]
        expect(not at["inside"] and at["foot"]["top"] >= at["slide"]["bottom"] and 9 * size <= air <= 22 * size,
               f"interface size {size}: the Footer row stands under the slide with air between it and the notes: {air:.1f} px (over the Header row: {over:.1f})")
        expect(at["slide"]["height"] >= room - 82 * size, f"interface size {size}: the slide keeps its height but for that air: {at['slide']['height']:.0f} px of {room:.0f}")
    fixture.prefer(session.work, {})
    page.reload()
    page.wait_for_selector(".reveal .present h2")
    page.wait_for_timeout(600)

    # 2. The panel on the bar's colour, as every panel is (docs/DESIGN-LANGUAGE.md), light and dark.
    for scheme in ("light", "dark"):
        fixture.prefer(session.work, {"mode": scheme})
        page.reload()
        page.wait_for_selector(".reveal .present h2")
        page.wait_for_timeout(400)
        look = page.evaluate(LOOK)
        expect(scheme in look["scheme"] and look["panel"] == look["bar"] and look["area"] == "rgba(0, 0, 0, 0)" and look["text"] == look["ink"] and look["edge"] == "1px" and "248, 214" not in look["panel"] + look["area"],
               f"{scheme} ({look['scheme']}): the notes panel is the scheme's bar colour (white in light) with its text colour and a thin top edge, no yellow slip: {look}")
        session.shot("notes-panel-" + scheme)

    # 3. Insert cue: the button, its menu of four, the marker where the text cursor is; the key; with no cursor, the end.
    notes = lambda: re.sub(r"\s+", " ", (re.search(r'<aside class="notes">(.*?)</aside>', text(), re.S) or [None, ""])[1]).strip()  # noqa: E731
    chips = lambda: page.evaluate("[...document.querySelectorAll('.edit-notes .pause-chip')].map((c) => [c.textContent, c.dataset.pause, getComputedStyle(c).backgroundColor])")  # noqa: E731
    button = page.locator(".edit-notes .notes-cue")
    expect(button.is_visible() and "cue" in (button.get_attribute("title") or "").lower() and "Ctrl+Shift+U" in (button.get_attribute("title") or ""), f"Insert cue is in the panel and says its key: {button.get_attribute('title')}")
    button.click()
    page.wait_for_selector(".tb-menu")
    items = page.evaluate("[...document.querySelectorAll('.tb-menu [data-item]')].map((b) => [b.dataset.item, b.textContent.trim().slice(0, 12), !!b.title])")
    expect([i[0] for i in items] == ["cue-pause", "cue-next", "cue-click", "cue-auto"] and all(i[2] for i in items), f"its menu has the four cues, each with a line that says what it does: {items}")
    page.locator('.tb-menu [data-item="cue-next"]').click()
    page.wait_for_timeout(500)
    expect(notes() == "First the one, then the other. [next]", f"with no text cursor in the notes the cue goes to their end: {notes()}")
    page.keyboard.type(" Then on.")
    page.wait_for_timeout(400)
    expect(notes() == "First the one, then the other. [next] Then on.", f"the text cursor is after the cue, so typing goes on there: {notes()}")
    # (The cursor put after "one,": the cue goes there, with a space on each side.)
    page.evaluate("""(() => { const p = document.querySelector('.notes-area p'), t = p.firstChild, r = document.createRange(); r.setStart(t, t.data.indexOf('one,') + 4); r.collapse(true);
      document.querySelector('.notes-area').focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()""")
    page.wait_for_timeout(150)
    page.keyboard.press("Control+Shift+U")
    page.wait_for_selector(".tb-menu")
    page.locator('.tb-menu [data-item="cue-click"]').click()
    page.wait_for_timeout(500)
    expect(notes() == "First the one, [step] then the other. [next] Then on.", f"the key opens the menu and the cue goes where the text cursor is: {notes()}")
    button.click()
    page.locator('.tb-menu [data-item="cue-auto"]').click()
    page.wait_for_timeout(300)
    button.click()
    page.locator('.tb-menu [data-item="cue-pause"]').click()
    page.wait_for_timeout(500)
    expect(notes() == "First the one, [step] [step auto] [pause] then the other. [next] Then on.", f"one cue after another, each after the last: {notes()}")
    page.evaluate("document.activeElement.blur()")  # (a cue the text cursor is against shows as its text: away, all are chips)
    page.wait_for_timeout(200)
    got = chips()
    plain = [c for c in got if c[1] != "[step auto]"]
    expect([c[1] for c in got] == ["[step]", "[step auto]", "[pause]", "[next]"] and len({c[2] for c in plain}) == 1 and plain[0][2] not in ("rgba(0, 0, 0, 0)", "") and [c for c in got if c[1] == "[step auto]"][0][2] != plain[0][2],
           f"each cue is a chip, the three reminders one tint, the auto click filled: {got}")
    session.shot("notes-panel-cues")
    fixture.prefer(session.work, {"mode": "light"})
    page.reload()
    page.wait_for_selector(".edit-notes .pause-chip")
    page.wait_for_timeout(300)
    session.shot("notes-panel-cues-light")

    # 4. Notes of only a cue can be typed in (Benjamin, 2026-12-23: after + Cue in empty notes nothing could be typed; in
    # Firefox a click put the text cursor inside the chip): typing at once after it, a click in the panel after the page
    # is opened again, Backspace opening the cue as its text and taking it one letter at a time (as Obsidian does); and a
    # cue at the very start of notes, a click on its left half.
    def none_notes():
        return re.sub(r"\s+", " ", (re.search(r'<aside class="notes">(.*?)</aside>', session.text(), re.S) or [None, ""])[1]).strip()

    def to_second():
        page.evaluate("Reveal.slide(1)")
        page.wait_for_selector(".reveal .present h2:text('No notes')")
        page.wait_for_timeout(400)
    to_second()
    button.click()
    page.locator('.tb-menu [data-item="cue-pause"]').click()
    page.wait_for_timeout(500)
    page.keyboard.type("Now")
    page.wait_for_timeout(500)
    expect(none_notes() == "[pause]Now", f"empty notes, + Cue: the text cursor after the cue, typing goes on there: {none_notes()!r}")
    for _ in range(4):
        page.keyboard.press("Backspace")
    page.wait_for_timeout(500)
    shown = page.evaluate("[document.querySelectorAll('.notes-area .pause-chip').length, (document.querySelector('.notes-area .cue-src') || {}).textContent]")
    expect(none_notes() == "[pause" and shown == [0, "[pause"], f"Backspace takes the words, then the cue's last letter, the cue shown as its text: {none_notes()!r} {shown}")
    for _ in range(6):
        page.keyboard.press("Backspace")
    page.wait_for_timeout(500)
    expect(none_notes() == "", f"and the rest of it, a letter at a time: {none_notes()!r}")
    button.click()
    page.locator('.tb-menu [data-item="cue-pause"]').click()
    page.wait_for_timeout(500)
    page.keyboard.press("Escape")
    page.reload()
    page.wait_for_selector(".reveal .present h2")
    to_second()
    area = page.locator(".notes-area").bounding_box()
    page.mouse.click(area["x"] + area["width"] / 2, area["y"] + 10)
    page.keyboard.type("Later")
    page.wait_for_timeout(500)
    expect(none_notes() == "[pause]Later", f"notes of only a cue, clicked into after opening the page again, are typed in after it: {none_notes()!r}")
    # (a cue at the very start: the cursor put before the words)
    page.evaluate("""(() => { const a = document.querySelector('.notes-area'), r = document.createRange(); r.setStart(a.querySelector('p') || a, 0); r.collapse(true);
      a.focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()""")
    page.keyboard.press("Control+Shift+U")
    page.locator('.tb-menu [data-item="cue-next"]').click()
    page.wait_for_timeout(500)
    expect(none_notes().startswith("[next]"), f"a cue at the very start of the notes: {none_notes()!r}")
    page.keyboard.press("Escape")
    page.reload()
    page.wait_for_selector(".reveal .present h2")
    to_second()
    chip = page.locator(".notes-area .pause-chip").first.bounding_box()
    page.mouse.click(chip["x"] + 2, chip["y"] + chip["height"] / 2)
    page.keyboard.type("A")
    page.wait_for_timeout(500)
    expect(none_notes().startswith("A[next]"), f"a click on the left half of the first chip puts the text cursor before it: {none_notes()!r}")

    # 5. A cue is its text under the text cursor (Benjamin, 2026-12-23, as Obsidian does): arrowing onto it shows its
    # text, the cursor going through it a letter at a time, never jumping; arrowing off makes it a chip again. A length
    # typed in, a bare number, is written with its unit; a cue typed by hand becomes a chip; minutes are said as such.
    def field():
        return page.evaluate("""(() => { const a = document.querySelector('.notes-area'), s = getSelection(), r = s.rangeCount && s.getRangeAt(0); let at = -1;
          if (r && a.contains(r.startContainer)) { const p = document.createRange(); p.selectNodeContents(a); p.setEnd(r.startContainer, r.startOffset); at = p.toString().length; }
          return [[...a.querySelectorAll('.pause-chip')].map((c) => c.textContent), [...a.querySelectorAll('.cue-src')].map((c) => c.textContent), at]; })()""")
    page.evaluate("document.querySelector('.notes-area').focus()")
    page.keyboard.press("Control+A")
    page.keyboard.type("ab [next] cd")  # (typed by hand: a chip once the text cursor has gone on past it)
    page.wait_for_timeout(300)
    expect(none_notes() == "ab [next] cd" and field()[0] == ["→ next slide"], f"a cue typed by hand is a chip: {none_notes()!r} {field()}")
    page.keyboard.press("Home")
    page.wait_for_timeout(150)
    seen = []
    for _ in range(10):
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(60)
        seen.append(field())
    expect([s[2] for s in seen[:9]] == list(range(1, 10)) and seen[2][1] == ["[next]"] and seen[8][1] == ["[next]"] and seen[9][1] == [] and seen[9][0][:1] == ["→ next slide"],
           f"arrowing right: on the cue it is its text, a letter at a time; past it, a chip again: {[(s[2], s[1]) for s in seen]}")
    back = []
    for _ in range(8):
        page.keyboard.press("ArrowLeft")
        page.wait_for_timeout(60)
        back.append(field())
    expect([s[1] for s in back[:7]] == [["[next]"]] * 7 and back[7][1] == [] and [s[2] for s in back] == [9, 8, 7, 6, 5, 4, 3, 2],
           f"and arrowing left the same, back through it: {[(s[2], s[1]) for s in back]}")
    page.keyboard.press("End")
    page.keyboard.type(" [pause 5] ok")
    page.wait_for_timeout(300)
    got = field()
    page.evaluate("document.activeElement.blur()")
    page.wait_for_timeout(500)
    expect("[pause 5s] ok" in none_notes() and "⏸ 5 s" in field()[0] and not field()[1], f"a pause typed by hand with a bare number is a chip of 5 s, written [pause 5s]: {none_notes()!r} {got} {field()}")
    chip = page.locator(".notes-area .pause-chip", has_text="5 s").bounding_box()
    page.mouse.click(chip["x"] + chip["width"] - 2, chip["y"] + chip["height"] / 2)
    page.wait_for_timeout(150)
    page.keyboard.press("ArrowLeft")  # (before its "]")
    page.keyboard.press("Backspace")
    page.keyboard.press("Backspace")
    page.keyboard.type("2m")
    page.wait_for_timeout(150)
    page.evaluate("document.activeElement.blur()")
    page.wait_for_timeout(500)
    expect("[pause 2m] ok" in none_notes() and "⏸ 2 min" in field()[0], f"its length changed in its text, to minutes: {none_notes()!r} {field()}")

    # 6. Up and Down stop on a line holding only a cue (Benjamin, 2026-12-23: Up from "qwr" "skips over the cue row
    # completely"), the first and the last line too; the cue there shows as its text; Home and End stay on its line;
    # Shift+Up takes in one line at a time, its start where it was.
    page.evaluate("Reveal.slide(2)")
    page.wait_for_selector(".reveal .present h2:text('Cue lines')")
    page.wait_for_timeout(400)
    where = """(() => { const a = document.querySelector('.notes-area'), s = getSelection(), line = (n) => [...a.children].findIndex((p) => p.contains(n) || p === n);
      return [line(s.focusNode), line(s.anchorNode), [...a.querySelectorAll('.cue-src')].map((c) => c.textContent).join()]; })()"""
    page.evaluate("""(() => { const a = document.querySelector('.notes-area'); a.focus(); const r = document.createRange(); r.setStart(a.children[3].firstChild, 0); r.collapse(true);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()""")
    page.wait_for_timeout(150)
    moves = []
    for key in ["ArrowUp"] * 3 + ["ArrowDown"] * 4 + ["ArrowUp", "End", "Home"]:
        page.keyboard.press(key)
        page.wait_for_timeout(100)
        moves.append((key, page.evaluate(where)))
    lines = [m[1][0] for m in moves]
    expect(lines == [2, 1, 0, 1, 2, 3, 4, 3, 3, 3] and moves[0][1][2] == "[next]" and moves[2][1][2] == "[pause]" and moves[6][1][2] == "[pause 5s]",
           f"Up and Down go through every line, each line of only a cue shown as its text when reached: {moves}")
    page.keyboard.press("ArrowUp")  # (onto "[next]": Home and End stay on it)
    page.wait_for_timeout(100)
    page.keyboard.press("End")
    page.wait_for_timeout(100)
    end = page.evaluate(where)
    page.keyboard.press("Home")
    page.wait_for_timeout(100)
    expect(end[0] == 2 and page.evaluate(where)[0] == 2, f"Home and End on a line of only a cue stay on it: {end} {page.evaluate(where)}")
    page.keyboard.press("Control+End")
    page.wait_for_timeout(100)
    grown = []
    for _ in range(4):
        page.keyboard.press("Shift+ArrowUp")
        page.wait_for_timeout(120)
        grown.append(page.evaluate(where)[:2])
    expect(grown == [[3, 4], [2, 4], [1, 4], [0, 4]], f"Shift+Up takes in one line at a time, the cue lines too, its start kept: {grown}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
