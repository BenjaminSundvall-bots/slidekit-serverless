#!/usr/bin/env python3
"""Sections with a chosen end, in the editor's slide list: Add section on a gap marks the start, the
list then asks where it ends (what it would hold lit as the pointer moves, a click takes it, Enter
the one lit, ↑ ↓ move it, Esc cancels), then the name is typed in place; one Ctrl+Z takes it back.
A section's "Set where it ends…" and a slide's "End … here" / "Take into … up to here" change an
existing section's end. Slides after a section's end are outside it: in the file (the section's
list), in the viewer (no section for them) and in the model the export uses. On a throw-away copy
of the library.

usage: sectionend-check.py [--shots DIR]
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


OUTLINE = [{"slide": "examples/title"}, {"slide": "examples/plain"}, {"slide": "examples/two-col"}, {"slide": "examples/quote"},
           {"section": "Old", "items": [{"slide": "examples/image-left"}, {"slide": "examples/image-right"}]},
           {"slide": "examples/code"}, {"slide": "examples/closing"}]
# The page's outline, short: a slide by its folder's name, a section as [title, [...]].
SHAPE = """() => { const short = (items) => items.map((i) => i.items ? [i.chapter, short(i.items)] : i.slide.replace(/\\/slide\\.html$/, '').split('/').pop());
  return short(SlideOutline.outline()); }"""
ROW = ".ws-row[data-slide='examples/{}/slide.html']"


def setup(work):
    deck.save("ends", {"title": "Ends", "theme": {"name": "generic"}, "outline": OUTLINE})
    # Two slides only "lone" uses, beside one that other presentations use, in its section "Lone".
    # (each in the folder of its id: format 2.0)
    for name in ("one", "two"):
        os.makedirs(os.path.join(work, "slides", "lonely", f"lonely-{name}"))
        with open(os.path.join(work, "slides", "lonely", f"lonely-{name}", "slide.html"), "w", encoding="utf-8") as f:
            f.write(f'<section id="lonely-{name}">\n  <div class="el el-text"><h2>Lonely {name}</h2></div>\n</section>\n')
    deck._INDEX["at"] = 0.0
    deck.save("lone", {"title": "Lone", "theme": {"name": "generic"}, "outline": [{"slide": "examples/title"},
               {"section": "Lone", "items": [{"slide": "lonely/lonely-one"}, {"slide": "lonely/lonely-two"}, {"slide": "examples/quote"}]}]})


def main():
    s = fixture.session(setup=setup, viewport=(1400, 900), timeout=8000, url="/editor/?talk=ends", ready=".ws-scroll .ws-row", settle=800)
    page, base, work = s.page, s.base, s.work
    clip = {"x": 0, "y": 60, "width": 280, "height": 760}  # (the pictures: the slide list)
    shape = lambda: page.evaluate(SHAPE)  # noqa: E731
    start = shape()
    lit = lambda: [r.split("/")[-2] for r in page.evaluate("[...document.querySelectorAll('.ws-row.ws-in-new')].map((r) => r.dataset.slide)")]  # noqa: E731

    def changed(act):
        n = page.evaluate("SlideOutline.drawn()")
        act()
        page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=n)
        page.wait_for_timeout(250)

    def undo():
        changed(lambda: page.evaluate("SlideWorkspace.undo ? SlideWorkspace.undo() : SlideOutline.undo()"))

    def add_section_at(k):
        """Add section on the top-level gap before item k."""
        gap = page.locator(f".ws-scroll > .ws-gap[data-path=''][data-k='{k}']")
        gap.scroll_into_view_if_needed()
        g = gap.bounding_box()
        page.mouse.move(g["x"] + 10, g["y"] + g["height"] / 2)
        page.wait_for_timeout(100)
        gap.locator(".ws-split").click()
        page.wait_for_timeout(150)

    # Add section before "plain": the list asks for the end, all that follows at that level lit at first.
    add_section_at(1)
    hint = page.locator(".ws-ending-hint")
    expect(hint.count() == 1 and "ends" in hint.inner_text() and page.locator(".ws-list.ws-ending").count() == 1,
           f"Add section did not ask where the section ends: {hint.all_inner_texts()}")
    expect(lit() == ["plain", "two-col", "quote", "image-left", "image-right", "code", "closing"], f"at first, what is lit: {lit()}")
    # The pointer over "two-col": only plain and two-col lit, the end line after two-col.
    page.locator(ROW.format("two-col")).hover()
    page.wait_for_timeout(100)
    expect(lit() == ["plain", "two-col"], f"hovering two-col lit {lit()}")
    expect(page.locator(".ws-gap.ws-end").count() == 1, "no end line is drawn")
    # Over a slide before the start: nothing changes.
    page.locator(ROW.format("title")).hover()
    page.wait_for_timeout(100)
    expect(lit() == ["plain", "two-col"], f"hovering a slide before the start changed what is lit: {lit()}")
    if fixture.ARGS.shots:
        page.locator(ROW.format("two-col")).hover()
        s.shot("sectionend-asking", clip=clip)
    # A click on two-col: the name field in place, before plain; typing a name and Enter makes it.
    page.locator(ROW.format("two-col")).click()
    page.wait_for_timeout(150)
    field = page.locator(".ws-chapter.ws-naming input")
    expect(field.count() == 1 and page.evaluate("document.activeElement && document.activeElement.matches('.ws-naming input')"),
           "the name field did not open in place, focused")
    s.shot("sectionend-naming", clip=clip)
    changed(lambda: (field.fill("Middle"), page.keyboard.press("Enter")))
    got = shape()
    expect(got == ["title", ["Middle", ["plain", "two-col"]], "quote", ["Old", ["image-left", "image-right"]], "code", "closing"],
           f"the new section with its end: {got}")
    expect(page.locator(".ws-ending-hint, .ws-naming").count() == 0 and page.locator(".ws-list.ws-ending").count() == 0, "the asking stayed on the list")
    saved = deck.load("ends")["outline"]
    expect((saved[1].get("section") or saved[1].get("chapter")) == "Middle" and len(saved[1]["items"]) == 2 and "slide" in saved[2], f"the file: {saved[:3]}")
    undo()
    expect(shape() == start, f"one Ctrl+Z did not take the new section back: {shape()}")

    # Esc cancels, nothing changes; Esc in the name field too.
    add_section_at(1)
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    expect(page.locator(".ws-ending-hint").count() == 0 and shape() == start, "Esc did not cancel the asking")
    add_section_at(1)
    page.locator(ROW.format("plain")).click()
    page.wait_for_timeout(100)
    page.keyboard.type("Nope")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    expect(page.locator(".ws-ending-hint, .ws-naming").count() == 0 and shape() == start, f"Esc in the name field did not cancel: {shape()}")

    # The keys: ↑ twice from the end (all that follows), then Enter; the name; Ctrl+Z.
    add_section_at(1)
    page.keyboard.press("ArrowUp")
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(100)
    expect(lit() == ["plain", "two-col", "quote", "image-left", "image-right"], f"↑ ↑ lit {lit()}")
    page.keyboard.press("Enter")
    page.wait_for_timeout(150)
    changed(lambda: (page.keyboard.type("Keys"), page.keyboard.press("Enter")))
    got = shape()
    expect(got == ["title", ["Keys", ["plain", "two-col", "quote", ["Old", ["image-left", "image-right"]]]], "code", "closing"],
           f"Enter took the end lit: {got}")
    undo()

    # An existing section's end: Set where it ends… then a click on "code" takes code into Old.
    head = page.locator(".ws-chapter[data-path='4']")
    head.click(button="right")
    page.locator(".ws-menu button", has_text="Set where it ends").click()
    page.wait_for_timeout(150)
    expect(lit() == ["image-left", "image-right"], f"Set where it ends lit {lit()}")
    changed(lambda: page.locator(ROW.format("code")).click())
    got = shape()
    expect(got == ["title", "plain", "two-col", "quote", ["Old", ["image-left", "image-right", "code"]], "closing"], f"Old reaching down to code: {got}")
    # Then from a slide: End "Old" here on image-left; image-right and code are outside it again.
    page.locator(ROW.format("image-left")).click(button="right")
    changed(lambda: page.locator(".ws-menu button", has_text='End "Old" here').click())
    got = shape()
    expect(got == ["title", "plain", "two-col", "quote", ["Old", ["image-left"]], "image-right", "code", "closing"], f"End Old here: {got}")
    # Take into "Old" up to here, from code.
    page.locator(ROW.format("code")).click(button="right")
    changed(lambda: page.locator(".ws-menu button", has_text='Take into "Old" up to here').click())
    got = shape()
    expect(got == ["title", "plain", "two-col", "quote", ["Old", ["image-left", "image-right", "code"]], "closing"], f"Take into Old up to here: {got}")
    # A click on a section's header selects the section itself: lit, no slide current, its slides not chosen.
    taken = shape()
    head = page.locator(".ws-chapter[data-path='4']")
    sel = lambda: page.evaluate("(() => { const h = document.querySelector(\".ws-chapter[data-path='4']\"); return !!h && h.classList.contains('current'); })()")  # noqa: E731
    rows = lambda: page.locator(".ws-row.current, .ws-row.chosen").count()  # noqa: E731
    head.click()
    page.wait_for_timeout(100)
    expect(sel() and rows() == 0, f"a click on the header did not select the section alone: lit {sel()}, slide rows marked {rows()}")
    s.shot("section-selected", clip=clip)
    page.keyboard.press("Escape")
    page.wait_for_timeout(100)
    expect(not sel(), "Esc did not let go of the section")
    # F2 renames it in place; Enter keeps the name.
    head.click()
    page.keyboard.press("F2")
    page.wait_for_timeout(150)
    expect(page.evaluate("document.activeElement && document.activeElement.matches('input.ws-rename')"), "F2 on a selected section did not open its name")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    # The menu's Select slides in this section: its three slides chosen, the section not.
    head = page.locator(".ws-chapter[data-path='4']")
    head.click(button="right")
    page.locator(".ws-menu button", has_text="Select slides in this section").click()
    page.wait_for_timeout(150)
    got = page.evaluate("[...document.querySelectorAll('.ws-row.chosen, .ws-row.current')].map((r) => r.dataset.slide.split('/').slice(-2)[0])")
    expect(sorted(got) == ["code", "image-left", "image-right"] and not sel(), f"Select slides in this section chose {got}")
    # Ctrl+click on the header: its slides leave the chosen ones (they were all in), then join again.
    page.locator(ROW.format("title")).click()
    head.click(modifiers=["Control"])
    page.wait_for_timeout(100)
    got = page.evaluate("[...document.querySelectorAll('.ws-row.chosen')].map((r) => r.dataset.slide.split('/').slice(-2)[0])")
    expect(sorted(got) == ["code", "image-left", "image-right", "title"] and not sel(), f"Ctrl+click on a header chose {got}")
    # Delete on a selected section: the tool's own question, pictures of its slides, the safe answer first.
    head.click()
    page.keyboard.press("Delete")
    page.wait_for_selector("dialog.core-ask")
    offered = page.evaluate("[...document.querySelectorAll('dialog.core-ask button')].map((b) => b.textContent)")
    focused = page.evaluate("document.activeElement && document.activeElement.textContent")
    pics = page.locator("dialog.core-ask .ask-picture").count()
    danger = page.evaluate("(() => { const b = document.querySelector('dialog.core-ask button.danger'); const all = [...document.querySelectorAll('dialog.core-ask button')]; return b ? all.indexOf(b) === all.length - 1 : false; })()")
    expect(offered == ["Cancel", "Remove section, keep slides", "Remove section and its 3 slides"] and focused == "Remove section, keep slides" and pics == 3 and danger,
           f"Delete on a section asks {offered}, focused {focused!r}, {pics} pictures, red last {danger}")
    expect(page.locator("dialog.core-ask .ws-delete-lone").count() == 0, "the tickbox to delete slides shows though every slide of Old is used elsewhere")
    s.shot("section-delete")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    expect(page.locator("dialog.core-ask").count() == 0 and shape() == taken, "Esc on the question changed something")
    # Enter keeps the slides, one level up; Ctrl+Z puts the section back.
    head.click()
    page.keyboard.press("Delete")
    page.wait_for_selector("dialog.core-ask")
    changed(lambda: page.keyboard.press("Enter"))
    got = shape()
    expect(got == ["title", "plain", "two-col", "quote", "image-left", "image-right", "code", "closing"], f"Remove section, keep slides: {got}")
    undo()
    expect(shape() == taken, f"Ctrl+Z did not bring the section back: {shape()}")
    # The red answer takes the section and its slides out of the presentation; the files stay.
    page.locator(".ws-chapter[data-path='4']").click()
    page.keyboard.press("Delete")
    page.wait_for_selector("dialog.core-ask")
    changed(lambda: page.locator("dialog.core-ask button.danger").click())
    got = shape()
    expect(got == ["title", "plain", "two-col", "quote", "closing"] and os.path.isfile(os.path.join(work, "slides", "examples", "code", "slide.html")),
           f"Remove section and its slides: {got}")
    undo()
    expect(shape() == taken, f"Ctrl+Z did not bring the section and its slides back: {shape()}")
    # Folding a section (review item 17): the caret folds it to its header with its number of slides; ↑ ↓ pass it as
    # one stop; → and ← open and fold it; kept over a reload; the slide on show opens it; Collapse all and Expand all;
    # the file never changes.
    in_file = deck.load("ends")["outline"]
    page.locator(ROW.format("title")).click()
    page.wait_for_timeout(100)
    old = ".ws-chapter[data-path='4']"
    folded = lambda: page.evaluate(f"document.querySelector(\"{old}\").parentElement.classList.contains('ws-folded')")  # noqa: E731
    page.locator(old + " .ws-caret").click()
    page.wait_for_timeout(150)
    hidden = page.locator(ROW.format("image-left")).is_hidden() and page.locator(ROW.format("code")).is_hidden()
    expect(folded() and hidden and page.locator(old + " .ws-fold-count").inner_text() == "(3)", f"the caret did not fold Old: folded {folded()}, rows hidden {hidden}")
    s.shot("section-folded", clip=clip)
    page.locator(ROW.format("quote")).click()
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(100)
    expect(sel(), "↓ from the slide before a folded section did not select the section")
    page.keyboard.press("ArrowDown")
    page.wait_for_timeout(100)
    now = page.evaluate("(document.querySelector('.ws-row.current') || {dataset: {}}).dataset.slide || ''")
    expect(now.endswith("closing/slide.html") and folded(), f"↓ from a folded section went to {now!r}, or opened it")
    page.keyboard.press("ArrowUp")
    page.wait_for_timeout(100)
    expect(sel() and folded(), "↑ from the slide after a folded section did not select it")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(100)
    expect(not folded() and sel(), "→ did not open the selected section")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(100)
    expect(folded(), "← did not fold the selected section")
    page.reload()
    page.wait_for_selector(".ws-scroll .ws-row")
    page.wait_for_timeout(500)
    expect(folded(), "a folded section did not stay folded after a reload")
    k = page.evaluate("Number(document.querySelector(\"" + ROW.format("image-right") + "\").dataset.i)")
    page.evaluate(f"SlideDeck.go({k})")
    page.wait_for_timeout(300)
    expect(not folded() and page.locator(ROW.format("image-right") + ".current").count() == 1, "showing a slide in a folded section did not open it")
    page.locator(old).click(button="right")
    page.locator(".ws-menu button", has_text="Collapse all sections").click()
    page.wait_for_timeout(150)
    expect(folded() and sel(), "Collapse all sections did not fold Old (holding the slide on show, it is selected)")
    page.locator(old).click(button="right")
    page.locator(".ws-menu button", has_text="Expand all sections").click()
    page.wait_for_timeout(150)
    expect(not folded(), "Expand all sections did not open Old")
    expect(deck.load("ends")["outline"] == in_file, "folding changed the presentation's file")
    # Back to Old = [image-left], closing and the others after it outside.
    page.locator(ROW.format("image-left")).click(button="right")
    changed(lambda: page.locator(".ws-menu button", has_text='End "Old" here').click())

    # Outside the section after its end: the model (as the export reads it) and the viewer.
    chapters = {deck.key_of(e["slide"]).replace("/slide.html", "").split("/")[-1]: e["chapters"] for e in deck.entries("ends")}
    expect(chapters.get("image-left") == ["Old"] and chapters.get("image-right") == [] and chapters.get("code") == [],
           f"the model's sections per slide: {chapters}")
    page.goto(f"{base}/presentations/ends/?single")
    page.wait_for_selector("html.deck-ready")
    order = page.evaluate("SlideDeck.deck.order")
    files = page.evaluate("SlideDeck.deck.slides.map((s) => s.file.split('/').slice(-2)[0])")
    by = dict(zip(files, order))
    expect(by.get("image-left") and not by.get("image-right") and not by.get("code") and not by.get("closing"),
           f"the viewer's section per slide: {by}")
    # Delete on a section whose slides no other presentation uses: the tickbox, unticked, counts them (not the
    # shared one); ticked, the red answer deletes their files with the section in one commit; Ctrl+Z brings them back.
    page.goto(f"{base}/editor/?talk=lone")
    page.wait_for_selector(".ws-scroll .ws-row")
    page.wait_for_timeout(800)
    lone_start = shape()
    commits = lambda: int(__import__("subprocess").run(["git", "-C", work, "rev-list", "--count", "HEAD"], capture_output=True, text=True).stdout.strip() or 0)  # noqa: E731
    page.locator(".ws-chapter[data-path='1']").click()
    page.keyboard.press("Delete")
    page.wait_for_selector("dialog.core-ask")
    tick = page.locator("dialog.core-ask .ws-delete-lone")
    said = page.locator("dialog.core-ask .ws-delete-lone-line").inner_text() if tick.count() else ""
    expect(tick.count() == 1 and not tick.is_checked() and "Also delete the 2 slides no other presentation uses" in said
           and page.locator("dialog.core-ask button.danger").inner_text() == "Remove section and its 3 slides",
           f"the tickbox: {tick.count()}, {said!r}")
    s.shot("section-delete-lone")
    tick.check()
    was = commits()
    changed(lambda: page.locator("dialog.core-ask button.danger").click())
    page.wait_for_timeout(300)
    gone = [not os.path.exists(os.path.join(work, "slides", "lonely", n, "slide.html")) for n in ("lonely-one", "lonely-two")]
    expect(shape() == ["title"] and all(gone) and os.path.isfile(os.path.join(work, "slides", "examples", "quote", "slide.html")) and commits() == was + 1,
           f"ticked: {shape()}, files gone {gone}, commits {was} → {commits()}")
    undo()
    back = [os.path.isfile(os.path.join(work, "slides", "lonely", n, "slide.html")) for n in ("lonely-one", "lonely-two")]
    expect(all(back) and shape() == lone_start, f"Ctrl+Z did not bring the deleted slides back: {back}, {shape()}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
