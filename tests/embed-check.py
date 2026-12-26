#!/usr/bin/env python3
"""Try live slide links (editor/live.js, theme/embed.js): Insert → Another slide, live… finds a slide
by its title and puts it on the slide as a live window (`data-embed="live"`, the picture copied into
the slide's folder for exports); the editor's window takes no clicks and the figure is selected as one
element; Format → Show live turns it back into its picture and Ctrl+Z live again; a presentation's id
pasted becomes a link to the presentation, and the chip's "Make it live" makes it live; in the viewer
the presentation's window steps with ‹ › (1 / N → 2 / N) and its frame draws the slide; a picture of
the slide (?thumb) keeps the picture, no window; the library is valid in the format, and the validator
refuses a wrong data-embed. On a throw-away copy of the library.

usage: embed-check.py [--shots DIR]
"""
import os
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


TEXT = "SlideEditor.internal.text()"
HOST = "SlideEditor.host"


def main():
    s = fixture.session(browser=False)
    work, scratch = s.work, s.scratch
    plain, other = deck.key_of("examples/plain"), deck.key_of("examples/two-col")
    other_id = deck.id_of(other)
    fights_id = deck.presentation_id("fights")
    fights = deck.bundle("fights")
    fights_first, fights_count = fights["slides"][0]["file"], len(fights["slides"])
    # The slides' own pictures, so that the links' copies need no browser to draw them.
    for slide, colour in ((other, (30, 90, 200)), (fights_first, (200, 120, 30))):
        os.makedirs(os.path.dirname(deck.thumbnail_path(slide)), exist_ok=True)
        with open(deck.thumbnail_path(slide), "wb") as f:
            f.write(fixture.png(64, 36, colour))
    plain_dir = os.path.dirname(deck.slide_path(plain))

    base = s.base
    page = s.new_page(viewport=(1400, 860), timeout=8000, permissions=["clipboard-read", "clipboard-write"])
    context = page.context
    s.goto(f"/editor/?talk=check&slide={plain}", "html.deck-ready.editing", 600, page=page)
    text = lambda: page.evaluate(TEXT)  # noqa: E731

    def until(condition, what, timeout=10000):
        try:
            page.wait_for_function(condition, timeout=timeout)
            return True
        except Exception:  # noqa: BLE001 (playwright's TimeoutError)
            toast = page.locator(".edit-toast, .toast").last
            return expect(False, f"{what} (toast: {toast.inner_text() if toast.count() else '-'}; text: {text()[-400:]})")

    # ---- Insert → Another slide, live…: the menu item is real, the dialog finds the slide by its title
    items = page.evaluate("SlideMenubar.items().find((m) => m.name === 'Insert').items.filter((i) => /live/i.test(i.label))")
    expect(len(items) == 1 and not items[0]["soon"] and items[0]["enabled"], f"Insert has no real 'Another slide, live…': {items}")
    page.evaluate(f"SlideLive.open({HOST})")
    page.wait_for_selector(".live-dialog .live-query")
    page.keyboard.type(other_id)
    page.wait_for_timeout(200)
    first = page.locator(".live-results li").first
    # Titles first: the id only on hover (cohesion audit 8).
    expect(first.count() == 1 and first.get_attribute("title") == f"#{other_id}" and "Slide" in first.inner_text(), f"the search for the slide's title: {page.locator('.live-results li').all_inner_texts()[:3]}")
    page.keyboard.press("Enter")
    until(f"{TEXT}.includes('data-embed=\"live\"')", "choosing the slide did not put a live link on the slide")
    expect(f'href="#{other_id}"' in text() and f'slide-{other_id}.png' in text(), f"the live link does not keep its link and picture: {text()[-500:]}")
    expect(os.path.isfile(os.path.join(plain_dir, f"slide-{other_id}.png")), "the slide's picture was not copied into this slide's folder")
    expect(page.locator(".live-dialog").count() == 0, "the dialog stayed open")
    # The window, drawn in the editor, loaded, and taking no clicks.
    until(f"!!document.querySelector('.reveal section.present figure.slide-link.is-live .deck-live iframe[src*=\"slide={other_id}\"]')", "the editor shows no live window")
    until("(() => { const f = document.querySelector('.reveal section.present .deck-live iframe'); const root = f && f.contentDocument && f.contentDocument.documentElement; return !!root && root.classList.contains('deck-ready'); })()",
          "the live window did not draw the slide", 15000)
    expect(page.evaluate("(() => { const f = document.querySelector('.reveal section.present .deck-live iframe'); return f ? getComputedStyle(f).pointerEvents : 'no window'; })()") == "none", "the editor's live window takes clicks")
    covers = page.evaluate("(() => { const i = document.querySelector('.reveal section.present figure.is-live a img'), f = document.querySelector('.reveal section.present .deck-live'); if (!i || !f) return 'missing'; const a = i.getBoundingClientRect(), b = f.getBoundingClientRect(); return Math.abs(a.left - b.left) < 2 && Math.abs(a.top - b.top) < 2 && Math.abs(a.width - b.width) < 2 && Math.abs(a.height - b.height) < 3; })()")
    expect(covers is True, f"the live window does not lie over the picture ({covers})")
    # (The selection is the thing, its wrapper <div class="el el-picture">; the link's figure is what it holds.)
    expect(page.evaluate(f"!!{HOST}.selected && {HOST}.inner({HOST}.selected).matches('figure.slide-link')"), "the new live link is not selected")
    s.shot("embed-editor")

    # ---- Format → Show live: off (the picture again), Ctrl+Z on again
    show = page.evaluate("SlideMenubar.items().find((m) => m.name === 'Format').items.find((i) => i.label === 'Show live')")
    expect(bool(show) and show["enabled"], f"Format → Show live is missing or greyed with a slide link selected: {show}")
    page.evaluate(f"SlideLive.toggle({HOST})")
    until(f"!{TEXT}.includes('data-embed')", "Show live did not turn the link back into its picture")
    until("!document.querySelector('.reveal section.present .deck-live')", "the window stayed after Show live was turned off")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    until(f"{TEXT}.includes('data-embed=\"live\"')", "Ctrl+Z did not make the link live again")

    # ---- a presentation's id pasted: a link to it; the chip's Make it live
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("(t) => navigator.clipboard.writeText(t)", "#" + fights_id)
    page.keyboard.press("Control+v")
    until(f"{TEXT}.includes('data-presentation=\"{fights_id}\"')", "a presentation's id did not become a link to the presentation")
    chip = page.locator(".smartpaste-chip button", has_text="Make it live")
    expect(chip.count() == 1, f"the chip has no Make it live: {page.locator('.smartpaste-chip').all_inner_texts()}")
    if chip.count():
        chip.click()
    until(f"/data-presentation=\"{fights_id}\"[^>]*data-embed=\"live\"|data-embed=\"live\"[^>]*data-presentation=\"{fights_id}\"/.test({TEXT})", "Make it live did not make the presentation's link live")
    page.wait_for_function("!SlideEditor.state().dirty", timeout=15000)
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work, "--quiet"], capture_output=True, text=True)
    expect(checked.returncode == 0, "the library is not valid with live links: " + (checked.stdout + checked.stderr)[-800:])

    # ---- in the viewer: the presentation's window steps with ‹ ›
    view = context.new_page()
    view.on("pageerror", lambda e: s.errors.append("viewer: " + str(e)))
    view.goto(f"{base}/presentations/check/?single")
    view.wait_for_selector("html.deck-ready")
    view.evaluate(f"(() => {{ const s = document.querySelector('.reveal .slides > section[data-file=\"{plain}\"]'); Reveal.slide(Reveal.getIndices(s).h); }})()")
    try:
        view.wait_for_function(f"(() => {{ const f = document.querySelector('.reveal section.present figure[data-presentation=\"{fights_id}\"] .deck-live iframe'); return f && /thumb=1/.test(f.getAttribute('src') || ''); }})()", timeout=10000)
        where = view.locator(".reveal section.present .deck-live-where")
        view.wait_for_function("(() => /^1 \\/ \\d+$/.test((document.querySelector('.reveal section.present .deck-live-where') || {}).textContent || ''))()")
        expect(where.inner_text() == f"1 / {fights_count}", f"the presentation's window says {where.inner_text()!r}, not 1 / {fights_count}")
        # The slide's own live link (placed by hand when inserted, so on top by the layering rule)
        # lies over this one in the check's arrangement: press › itself, not the spot under it.
        view.locator(".reveal section.present figure[data-presentation] .deck-live-step", has_text="›").dispatch_event("click")
        view.wait_for_function("(() => /thumb=2/.test(document.querySelector('.reveal section.present figure[data-presentation] .deck-live iframe').getAttribute('src') || ''))()")
        expect(where.inner_text() == f"2 / {fights_count}", f"› did not step to the second slide: {where.inner_text()!r}")
        expect(view.evaluate("Reveal.getIndices().h") == view.evaluate(f"Reveal.getIndices(document.querySelector('.reveal .slides > section[data-file=\"{plain}\"]')).h"), "› in the window moved the presentation it sits in")
        view.wait_for_function("(() => { const f = document.querySelector('.reveal section.present figure[data-presentation] .deck-live iframe'); const root = f && f.contentDocument && f.contentDocument.documentElement; return !!root && root.classList.contains('deck-ready'); })()", timeout=15000)
        expect(True, "")
    except Exception as error:  # noqa: BLE001
        expect(False, f"the viewer's live presentation: {str(error)[:300]}; the slide: {deck.read_slide(plain)}")
    fixture.shot(view, "embed-viewer")
    # A picture of the slide keeps the picture (a window never holds a window).
    n = 1 + view.evaluate(f"Reveal.getIndices(document.querySelector('.reveal .slides > section[data-file=\"{plain}\"]')).h")
    thumb = context.new_page()
    thumb.goto(f"{base}/presentations/check/?thumb={n}")
    thumb.wait_for_selector("html.deck-ready")
    thumb.wait_for_timeout(400)
    expect(thumb.locator(".deck-live").count() == 0 and thumb.locator("figure.slide-link img").count() >= 1, "a picture of the slide drew a live window instead of the picture")

    # ---- the validator refuses a wrong data-embed
    bad = os.path.join(scratch, "bad")
    shutil.copytree(work, bad, ignore=shutil.ignore_patterns(".git", ".cache"))
    path = os.path.join(bad, "slides", os.path.relpath(deck.slide_path(plain), deck.slides_dir()))
    with open(path, encoding="utf-8") as f:
        written = f.read()
    with open(path, "w", encoding="utf-8") as f:
        f.write(written.replace('data-embed="live"', 'data-embed="always"', 1))
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), bad, "--quiet"], capture_output=True, text=True)
    expect(checked.returncode != 0 and "data-embed" in checked.stdout + checked.stderr, "the validator let data-embed=\"always\" pass: " + (checked.stdout + checked.stderr)[-400:])
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
