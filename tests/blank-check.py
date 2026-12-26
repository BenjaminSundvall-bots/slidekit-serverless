#!/usr/bin/env python3
"""Try the black and white screens: B or "." black, W or "," white, the same key again brings the slide back.

A fixture library is made in a temporary git repository (fixture.py). Checked, in the Presenter
view with the audience's window open, served live and from an exported file: the bar's two
buttons; the keys with the keys in the Presenter view and with them in its preview of the slide
(a click on the slide puts them there), which turn the audience's screen and never the preview's
own; the keys in the audience's window, where W made the screen white and could not bring the
slide back (a paused reveal.js hears only B and "."), and B and W switch the colour; the Presenter
view always says what the audience sees.
Run by `./slide check --browser`.

usage: blank-check.py [--shots DIR]
"""
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def export(work, scratch):
    out = os.path.join(scratch, "check-notes.html")
    run = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--no-posters", "--no-thumbs", "--force", "--out", out, "--with-notes"],
                         capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": work})
    if run.returncode != 0:
        sys.exit("export failed: " + run.stderr[-400:])
    return out


# What the audience sees: "black", "white" or "slide"; and what the Presenter view says it sees.
SEEN = "Reveal.isPaused() ? (document.documentElement.classList.contains('deck-white') ? 'white' : 'black') : 'slide'"
SAID = "(() => { const s = SlidePresenter.state(); return s.blank ? (document.querySelector('.present-view').classList.contains('pv-whitened') ? 'white' : 'black') : 'slide'; })()"


def trial(where, sp, audience, shots):
    """One run of the switches, the Presenter view sp and the audience's window audience."""
    lead = next(f for f in sp.frames if "relay" in f.url)

    def both(want, how):
        try:
            audience.wait_for_function(f"{SEEN} === '{want}'", timeout=3000)
            sp.wait_for_function(f"{SAID} === '{want}'", timeout=3000)
            ok = True
        except Exception:
            ok = False
        expect(ok and not lead.evaluate("Reveal.isPaused()"),
               f"{where}: {how}: the audience sees {audience.evaluate(SEEN)}, the Presenter view says {sp.evaluate(SAID)}, the preview paused {lead.evaluate('Reveal.isPaused()')}; {want} wanted")

    # The buttons.
    sp.locator('[data-tool="blank"]').click()
    both("black", "the black button")
    if shots:
        audience.wait_for_timeout(1100)  # (reveal.js fades the pause in)
        fixture.shot(audience, f"blank-{where}-audience-black")
        fixture.shot(sp, f"blank-{where}-presenter-black")
    sp.locator('[data-tool="white"]').click()
    both("white", "the white button after the black one")
    sp.locator('[data-tool="white"]').click()
    both("slide", "the white button again")
    # The keys, in the Presenter view.
    sp.locator(".present-view").focus()
    for key, want in [("b", "black"), ("b", "slide"), (".", "black"), ("w", "white"), (",", "slide"), ("w", "white"), ("w", "slide")]:
        sp.keyboard.press(key)
        both(want, f"{key} in the Presenter view")
    # The keys with the keys in the preview of the slide (as after a click on it).
    lead.evaluate("document.querySelector('.reveal').setAttribute('tabindex', '-1'); document.querySelector('.reveal').focus()")
    for key, want in [("w", "white"), ("w", "slide"), (",", "white"), ("b", "black"), (".", "slide")]:
        sp.keyboard.press(key)
        both(want, f"{key} in the Presenter view's preview")
    # The keys in the audience's window.
    audience.bring_to_front()
    for key, want in [("w", "white"), ("w", "slide"), ("b", "black"), ("w", "white"), (",", "slide"), (".", "black"), ("b", "slide")]:
        audience.keyboard.press(key)
        both(want, f"{key} in the audience's window")
    if shots:
        audience.keyboard.press("w")
        audience.wait_for_timeout(1100)
        fixture.shot(audience, f"blank-{where}-audience-white")
        audience.keyboard.press("w")


def main():
    args = fixture.options()
    s = fixture.session(browser=False, prefs={"presenter.audience_window": False})
    mine = export(s.work, s.scratch)
    for where, address in [("live", f"{s.base}/presentations/check/?present#/2"), ("export", "file://" + mine + "?present#/2")]:
        sp = s.new_page(viewport=(1300, 800))
        context = sp.context
        sp.goto(address)
        sp.wait_for_selector(".pv-count")
        sp.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('3 /')")
        with sp.expect_popup() as pop:
            sp.locator('.pv-bar [data-tool="window"]').click()
        audience = pop.value
        audience.on("pageerror", lambda e: s.errors.append("audience: " + str(e)))
        audience.wait_for_selector("html.deck-ready")
        sp.wait_for_function("SlidePresenter.state().attached")
        trial(where, sp, audience, args.shots)
        context.close()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
