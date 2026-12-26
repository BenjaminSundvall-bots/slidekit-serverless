#!/usr/bin/env python3
"""Showing and hiding for this run only, in the presenter view (0.1, 2026-12-01), in a browser:

- a slide the presentation hides is not in the audience's window; the filmstrip's eye shows it for
  the run (the audience counts it), and hides it again;
- H hides the slide on show: the audience moves on to the next one, and every count follows;
- a section's "hide" takes its slides out; "stop after" ends the run after a section;
- Reset goes back to the presentation's own hidden set;
- the run is kept when the presenter view is loaded again, and the presentation file never changes.

usage: uv run --with playwright==1.64.1 python -B tests/run-check.py
"""
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(browser=False, prefs={"presenter.strip": True})
    work, scratch, base = s.work, s.scratch, s.base
    # A step that is a picture placed full-slide (as the pitch's cold open has): --final below draws it whole.
    steps_dir = os.path.join(work, "slides", "examples", "steps")
    with open(os.path.join(steps_dir, "wide.svg"), "w", encoding="utf-8") as f:
        f.write('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#3a6"/></svg>')
    steps_html = open(os.path.join(steps_dir, "slide.html"), encoding="utf-8").read()
    with open(os.path.join(steps_dir, "slide.html"), "w", encoding="utf-8") as f:
        f.write(steps_html.replace("</section>", '  <div class="el el-picture fragment" style="position:absolute; left:0px; top:0px; width:1280px"><img src="wide.svg" alt=""></div>\n</section>'))
    fixture.git(work, "commit", "-qam", "a placed picture as a step")
    deck.HOME = work
    deck._INDEX["at"] = deck._PRES["at"] = 0.0
    listed = deck.slide_files("check")
    deck.set_hidden("check", listed[2], True, 2)  # the third slide hidden in the file
    fixture.start(work)
    talk_file = os.path.join(work, "presentations", "check", "presentation.json")
    before = open(talk_file, encoding="utf-8").read()
    everything = deck.bundle("check", everything=True)
    whole = len(everything["slides"])
    order = everything["order"]
    audience = s.goto("/presentations/check/?audience#/0", "html.deck-ready", page=s.new_page(viewport=(1600, 900)))
    context = audience.context
    speaker = context.new_page()
    speaker.goto(f"{base}/presentations/check/?present#/0")
    speaker.wait_for_function("window.SlidePresenter && SlidePresenter.state().attached", timeout=15000)
    speaker.wait_for_selector(".pv-film")
    total = lambda: audience.evaluate("Reveal.getTotalSlides()")  # noqa: E731
    count = lambda: speaker.locator(".pv-count").inner_text()  # noqa: E731
    settle = lambda n: audience.wait_for_function("(n) => Reveal.getTotalSlides() === n", arg=n, timeout=8000)  # noqa: E731
    films = speaker.locator(".pv-film")
    expect(films.count() == whole and total() == whole - 1 and count().endswith(f"/ {whole - 1}"),
           f"at the start: {films.count()} in the filmstrip, the audience has {total()}, the count says {count()!r} (whole {whole})")
    # A click on the hidden slide shows it to the audience now, as a backup slide pulled up on demand;
    # it stays hidden: → goes on to the next slide shown after it, ← then to the one shown before it.
    file_now = lambda: audience.evaluate("Reveal.getCurrentSlide().closest('[data-file]').dataset.file")  # noqa: E731
    films.nth(2).click()
    audience.wait_for_function("(f) => Reveal.getCurrentSlide().closest('[data-file]').dataset.file === f", arg=listed[2], timeout=8000)
    expect("hidden" in films.nth(2).get_attribute("class"), "the hidden slide shown on demand was unhidden in the filmstrip")
    speaker.locator(".present-view").focus()
    speaker.keyboard.press("ArrowRight")
    audience.wait_for_function("(f) => Reveal.getCurrentSlide().closest('[data-file]').dataset.file === f", arg=listed[3], timeout=8000)
    settle(whole - 1)
    speaker.keyboard.press("ArrowLeft")
    audience.wait_for_function("(f) => Reveal.getCurrentSlide().closest('[data-file]').dataset.file === f", arg=listed[1], timeout=8000)
    expect(file_now() == listed[1] and total() == whole - 1, f"after the hidden slide: → then ← land on {file_now()}, the audience has {total()} slides")
    # The hidden slide shown for this run, and hidden again.
    hidden = films.nth(2)
    expect("hidden" in hidden.get_attribute("class"), "the slide the file hides is not marked in the filmstrip")
    hidden.hover()
    hidden.locator(".pv-film-eye").click()
    settle(whole)
    expect(total() == whole and "hidden" not in hidden.get_attribute("class"), f"showing the hidden slide: the audience has {total()}")
    hidden.locator(".pv-film-eye").click()
    settle(whole - 1)
    # H hides the slide on show (the second): the audience goes on to the next one shown.
    films.nth(1).click()
    audience.wait_for_function("Reveal.getIndices().h === 1")
    second = audience.evaluate("Reveal.getCurrentSlide().closest('[data-file]').dataset.file")
    speaker.locator(".present-view").focus()
    speaker.keyboard.press("h")
    settle(whole - 2)
    now_file = audience.evaluate("Reveal.getCurrentSlide().closest('[data-file]').dataset.file")
    speaker.wait_for_function("(n) => document.querySelector('.pv-count').textContent.endsWith('/ ' + n)", arg=whole - 2, timeout=8000)
    expect(now_file != second and now_file == listed[3] and not speaker.locator(".pv-run").is_hidden(),
           f"H: the audience shows {now_file} (was {second}, the next shown is {listed[3]}); the count says {count()!r}")
    # The run is kept when the presenter view is loaded again.
    speaker.reload()
    speaker.wait_for_function("window.SlidePresenter && SlidePresenter.state().attached", timeout=15000)
    speaker.wait_for_selector(".pv-film")
    speaker.wait_for_timeout(800)
    expect(total() == whole - 2 and "hidden" in films.nth(1).get_attribute("class"), f"after loading the presenter view again the audience has {total()}")
    # A section hidden, then stop after the first section.
    sections = [c for c in dict.fromkeys(order) if c]
    first, second_section = sections[0], sections[1]
    size = order.count(second_section)
    band = speaker.locator(".pv-chap").filter(has=speaker.locator(".pv-chap-acts")).nth(1)
    band.hover()
    band.locator(".pv-chap-act", has_text="hide").click()
    settle(whole - 2 - size)
    expect(total() == whole - 2 - size, f"hiding the second section ({size} slides): the audience has {total()}")
    band.locator(".pv-chap-act", has_text="show").click()
    settle(whole - 2)
    last_of_first = max(i for i, c in enumerate(order) if c == first)
    shown_until = sum(1 for i in range(last_of_first + 1) if i not in (1, 2))
    band1 = speaker.locator(".pv-chap").filter(has=speaker.locator(".pv-chap-acts")).nth(0)
    band1.hover()
    band1.locator(".pv-chap-act", has_text="stop after").click()
    settle(shown_until)
    speaker.wait_for_function("(n) => document.querySelector('.pv-count').textContent.endsWith('/ ' + n)", arg=shown_until, timeout=8000)
    expect(total() == shown_until and count().endswith(f"/ {shown_until}"), f"stop after the first section: the audience has {total()}, the count says {count()!r}, wanted {shown_until} (order {order})")
    # Reset: the presentation's own hidden set again.
    speaker.locator(".pv-run-reset").click()
    settle(whole - 1)
    expect(total() == whole - 1 and speaker.locator(".pv-run").is_hidden(), f"Reset: the audience has {total()}")
    # The same in an exported file's Present mode (the file holds no hidden slides: they are the
    # presenter's own, so a run there hides and stops, and cannot show one the file left out).
    out = os.path.join(scratch, "check.html")
    made = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--with-notes", "--out", out, "--no-copy", "--no-posters"],
                          env={**os.environ, "SLIDE_DECK_HOME": work}, capture_output=True, text=True)
    expect(made.returncode == 0, f"the export failed: {made.stderr[-300:]}")
    page = context.new_page()
    page.goto("file://" + out + "?present#/0")
    page.wait_for_selector(".pv-film")
    with context.expect_page() as pop:
        page.locator("button", has_text="Open the audience's window").click()
    shown = pop.value
    shown.wait_for_selector("html.deck-ready")
    files = shown.evaluate("Reveal.getTotalSlides()")
    page.locator(".present-view").focus()
    page.keyboard.press("h")
    shown.wait_for_function("(n) => Reveal.getTotalSlides() === n", arg=files - 1, timeout=8000)
    band = page.locator(".pv-chap").filter(has=page.locator(".pv-chap-acts")).nth(0)
    band.hover()
    band.locator(".pv-chap-act", has_text="stop after").click()
    page.wait_for_timeout(600)
    expect(shown.evaluate("Reveal.getTotalSlides()") < files - 1 and page.locator(".pv-run").is_visible(),
           f"in the exported file: H and stop after left the audience {shown.evaluate('Reveal.getTotalSlides()')} of {files}")
    # ./slide shot --final's page: a slide with every step shown at once, none caught half faded in.
    steps_at = deck.slide_files("check", everything=False).index("examples/steps/slide.html") + 1
    thumb = context.new_page()
    thumb.goto(f"{base}/presentations/check/?thumb={steps_at}&final=1")
    thumb.wait_for_selector("html.deck-ready", state="attached")
    faded = thumb.evaluate("[...document.querySelectorAll('.reveal .slides .fragment')].map((f) => getComputedStyle(f).opacity)")
    expect(faded and all(o == "1" for o in faded), f"--final: the steps' opacity right away is {faded}")
    thumb.wait_for_function("document.querySelector('.reveal .el-picture.fragment img').complete")
    placed = thumb.evaluate("(() => { const m = document.querySelector('.reveal .el-picture.fragment img'); return [m.offsetWidth, m.offsetHeight, m.parentElement.getAttribute('style')]; })()")
    expect(placed[:2] == [1280, 720], f"--final: the picture placed full-slide as a step is {placed[0]}×{placed[1]}, not 1280×720 (style {placed[2]!r})")
    expect(open(talk_file, encoding="utf-8").read() == before
           and subprocess.run(["git", "-C", work, "status", "--porcelain", "--", "presentations"], capture_output=True, text=True).stdout.strip() == "",
           "the presentation file changed")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
