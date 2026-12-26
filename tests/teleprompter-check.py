#!/usr/bin/env python3
"""Try the Teleprompter in the speaker view (an experiment, named so for now).

A fixture library is made in a temporary git repository (fixture.py), with a config folder of
its own, and two slides get long speaker notes, one starting with a "[pause 3s]" marker.
Checked: it is off by default; T turns it on (the notes in a band at the top centre) and off;
the notes scroll at the pace in words a minute, faster after +; a pause marker holds the scroll;
Space pauses it and does not change slide; going to the next slide starts its notes from the
top; a dragged band snaps, is remembered in the preferences and comes back so after a reload; and
./slide check's hint counts a slide's presses as reveal.js does (deck.count_steps).
Run by `./slide check --browser`.

usage: teleprompter-check.py [--shots DIR]
"""
import json
import os
import re
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402

# The teleprompter's clock runs this many times fast here (window.SlideCheckClock, read by viewer/present.js only):
# every pace, start delay and pause is the same on its clock, in a quarter of the time.
CLOCK = 4

from fixture import expect  # noqa: E402  (one copy for every check)
LONG = ("<p>Start by asking who has ever built a robot, even a small one, and wait for the hands to go up before you go on.</p>"
        "<p>Then say that today we look at the three parts every robot has: something that senses, something that decides and something that moves.</p>"
        "<p>Point at the slide. The audience does not see these words; they only see the short bullets, so tell the story here in full sentences and at a calm pace.</p>"
        "<p>Finish with the question for the next slide: which of the three parts is the hardest to get right, and why do you think so?</p>")


def notes_of(path, html):
    text = open(path, encoding="utf-8").read()
    text = re.sub(r"<aside class=\"notes\">.*?</aside>\n?", "", text, flags=re.S)
    with open(path, "w", encoding="utf-8") as f:
        notes = f"<aside class=\"notes\">{html}</aside>\n"
        f.write(text[:text.rindex("</section>")] + "  " + notes + "</section>\n" if "</section>" in text else text + notes)


def setup(work):
    slides = os.path.join(work, "slides", "examples")
    notes_of(os.path.join(slides, "speaker-notes", "slide.html"), "<p>[pause 3s]</p>" + LONG)
    notes_of(os.path.join(slides, "steps", "slide.html"), LONG)
    notes_of(os.path.join(slides, "maths", "slide.html"), "<p>" + "steady words in one long paragraph " * 34 + "</p>")  # for the calibration
    # A slide whose items appear one by one, with [step] and [next] in its notes (Benjamin's bug: each item sent the notes back to the top).
    plain = os.path.join(slides, "plain", "slide.html")
    text = open(plain, encoding="utf-8").read()
    with open(plain, "w", encoding="utf-8") as f:
        f.write(text[:text.rindex("</section>")] + '  <div class="el el-text fragment"><p>First item</p></div>\n  <div class="el el-text fragment"><p>Second item</p></div>\n</section>\n')
    notes_of(plain, "<p>" + "words before the first item, said slowly " * 6 + "</p><p>[step]</p><p>" + "words about the first item " * 8
             + "</p><p>[step]</p><p>" + "words about the second item " * 4 + "</p><p>[next]</p><p>" + "words never reached before the next slide " * 6 + "</p>")


def main():
    args = fixture.options()
    # ./slide check's hint counts presses, as reveal.js does: one per data-fragment-index shared, one per fragment without.
    counted = [deck.count_steps('<li class="fragment" data-fragment-index="1">a</li><li class="fragment" data-fragment-index="1">b</li><li class="fragment">c</li>'),
               deck.count_steps('<img class="fragment fade-in" data-fragment-index="2"><p class="x fragment" data-fragment-index=\'2\'></p><p class="fragmentary">d</p>'),
               deck.count_steps('<li class="fragment">a</li><li class="fragment">b</li>')]
    expect(counted == [2, 1, 2], f"the steps counted for ./slide check's [step] hint are {counted}, not [2, 1, 2]")
    s = fixture.session(setup=setup, viewport=(1366, 768), init_script=f"window.SlideCheckClock = {CLOCK}")
    work, base, page = s.work, s.base, s.page
    config = fixture.config_dir(work)
    files = deck.slide_files("check")
    first, second = files.index("examples/speaker-notes/slide.html"), files.index("examples/steps/slide.html")
    expect(second == first + 1, "the two slides with long notes follow each other")
    tick = lambda ms: page.wait_for_timeout(ms / CLOCK)  # noqa: E731  (ms on the teleprompter's clock)
    # The marker in the editor's notes strip is a chip; a shown talk (and so an exported one) never has it as text.
    page.goto(f"{base}/editor/?talk=check&slide=examples/speaker-notes/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    expect(page.locator(".edit-notes .pause-chip").count() == 1 and page.locator(".edit-notes .pause-chip").inner_text() == "⏸ 3 s",
           "the editor's notes strip shows [pause 3s] as a chip")
    page.goto(f"{base}/presentations/check/#/{first}")
    page.wait_for_selector(".reveal .slides section.present")
    shown = page.evaluate("Reveal.getSlideNotes()")
    expect("[pause" not in shown and 'data-seconds="3"' in shown, "the talk's own speaker notes never show the marker as text")
    page.goto(f"{base}/presenter/?talk=check#/{second}")
    page.wait_for_function(f"document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('{second + 1} /')")
    page.evaluate("document.querySelector('.pv-say') && (document.querySelector('.pv-say').hidden = true)")
    view = page.locator(".present-view")
    scroll = lambda: page.evaluate("document.querySelector('.pv-notes').scrollTop")  # noqa: E731
    expect(not page.evaluate("document.querySelector('.present-view').classList.contains('pv-tele')") and page.locator(".pv-band").count() == 0,
           "the Teleprompter is off by default: the notes are beside the slide")
    view.focus()
    page.keyboard.press("t")
    page.wait_for_selector(".pv-tele .pv-band .pv-notes")
    band = page.locator(".pv-band").bounding_box()
    bar_h = page.evaluate("(() => { const d = document.createElement('div'); d.style.height = 'var(--vw-bar-h)'; document.body.append(d); const h = d.getBoundingClientRect().height; d.remove(); return h; })()")  # (it sits right under the shell's bar, 2026-11-30)
    expect(band["y"] <= bar_h + 8 and abs(band["x"] + band["width"] / 2 - 683) < 4 and band["width"] < 700,
           f"T turns it on: a narrow panel at the top centre ({band})")
    # It floats over the speaker view, which lays out as always underneath: the slide, the strip, the bar.
    floats = page.evaluate("getComputedStyle(document.querySelector('.pv-band')).position")
    stage = page.locator(".pv-stage").bounding_box()
    expect(floats == "fixed" and stage["width"] > 1300 and page.locator(".pv-strip").is_visible() and page.locator(".pv-bar").is_visible(),
           f"the panel floats ({floats}) over the slide, the filmstrip and the bar")
    # How see-through it is: the slider in its head, remembered.
    page.evaluate("(() => { const s = document.querySelector('.tp-opacity'); s.value = '0.6'; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')); })()")
    page.wait_for_function("SlideCore.pref('presenter.teleprompter.opacity') === 0.6", timeout=8000)
    expect(page.evaluate("document.querySelector('.present-view').style.getPropertyValue('--tp-opacity')") == "0.6", "the opacity slider sets it and it is remembered")
    expect(page.locator(".tp-popout").is_hidden() == (not page.evaluate("'documentPictureInPicture' in window")), "Pop out is offered only where the browser can")
    expect("140 wpm" in page.locator(".tp-pace").inner_text(), "the bar shows the pace")
    # The pace: words a minute, faster after +.
    tick(1500)  # (it starts after a moment)
    a = scroll()
    tick(2000)
    slow = scroll() - a
    for _ in range(16):  # (5 words a minute a step)
        page.keyboard.press("+")
    expect("220 wpm" in page.locator(".tp-pace").inner_text(), f"+ makes it faster: {page.locator('.tp-pace').inner_text()!r}")
    a = scroll()
    tick(2000)
    fast = scroll() - a
    expect(slow > 5 and fast > slow * 1.3, f"the notes scroll at the pace set ({slow:.0f} px at 140, {fast:.0f} px at 220 in 2 s)")
    # Space pauses it, and does not change slide.
    page.keyboard.press("Space")
    a = scroll()
    tick(1000)
    expect(abs(scroll() - a) < 2 and "paused" in page.locator(".tp-pace").inner_text() and page.locator(".pv-count").inner_text().startswith(f"{second + 1} /"),
           "Space pauses the scroll and stays on the slide")
    page.keyboard.press("Space")
    # A new slide starts its notes from the top; a pause marker there holds them.
    page.keyboard.press("ArrowLeft")
    page.wait_for_function(f"document.querySelector('.pv-count').textContent.startsWith('{first + 1} /')")
    page.wait_for_timeout(300)
    top = scroll()
    tick(2600)
    held = scroll()
    tick(2600)
    extra = page.evaluate("SlideTeleprompter.state().extra")  # (one line of room above the first: the scroll starts there)
    expect(abs(top - extra) < 22, f"going to another slide starts its notes from the top ({top}, the first line at {extra})")
    expect(held <= extra + 6 and scroll() > held + 5, f"a [pause 3s] marker holds the scroll, then it goes on ({top} → {held} → {scroll()})")
    expect(page.locator(".pv-band .tp-pause").count() == 1, "the marker is drawn as a pause, not as its text")
    if args.shots:
        page.evaluate("document.querySelector('.pv-say') && (document.querySelector('.pv-say').hidden = true)")  # (no audience window in the check)
        s.shot("teleprompter")
    # The controls are a slim bar along the band's bottom; dragging the slider never moves the band.
    band_box = lambda: page.locator(".pv-band").bounding_box()  # noqa: E731
    before = band_box()
    bar_box = page.locator(".pv-band .tp-bar").bounding_box()
    expect(abs((bar_box["y"] + bar_box["height"]) - (before["y"] + before["height"])) < 12 and page.locator(".pv-band .tp-bar .tp-opacity").count() == 1,
           f"the Teleprompter's controls are along its bottom: bar {bar_box}, band {before}, sliders {page.locator('.pv-band .tp-bar .tp-opacity').count()}")
    slider = page.locator(".pv-band .tp-opacity").bounding_box()
    page.mouse.move(slider["x"] + 5, slider["y"] + slider["height"] / 2)
    page.mouse.down()
    page.mouse.move(slider["x"] + slider["width"] - 5, slider["y"] + 40, steps=6)
    page.mouse.up()
    expect(band_box() == before, "dragging the slider does not move the band")
    # A click on the band does not move it (a few px of threshold).
    page.mouse.click(before["x"] + before["width"] / 2, before["y"] + before["height"] / 2)
    expect(band_box() == before, "a click on the band does not move it")
    # ± step the pace by 5; a click on the number types it, clamped to 60–300.
    was = page.evaluate("SlideTeleprompter.state().wpm")
    page.locator(".pv-band .tp-step-pace", has_text="+").click()
    stepped = page.evaluate("SlideTeleprompter.state().wpm")
    page.locator(".pv-band .tp-step-pace", has_text="−").click()
    page.locator(".pv-band .tp-step-pace", has_text="−").click()
    expect(stepped == was + 5 and page.evaluate("SlideTeleprompter.state().wpm") == was - 5, f"+ and − step the pace by 5: {was} → {stepped}")
    page.locator(".pv-band .tp-pace-value").click()
    page.fill(".tp-pace-edit", "150")
    page.keyboard.press("Enter")
    typed = page.evaluate("SlideTeleprompter.state().wpm")
    page.locator(".pv-band .tp-pace-value").click()
    page.fill(".tp-pace-edit", "999")
    page.keyboard.press("Enter")
    clamped = page.evaluate("SlideTeleprompter.state().wpm")
    page.locator(".pv-band .tp-pace-value").click()
    page.fill(".tp-pace-edit", "123")
    page.keyboard.press("Escape")
    expect(typed == 150 and clamped == 300 and page.evaluate("SlideTeleprompter.state().wpm") == 300, f"a typed pace applies with Enter, clamped, and Esc cancels: {typed}, {clamped}")
    # A pace changed live is for this run; "For this presentation" keeps it in its meta; "Use my default" forgets it.
    page.locator(".pv-band .tp-keep", has_text="For this presentation").click()
    page.wait_for_timeout(500)
    meta = json.load(open(deck.presentation_path("check"), encoding="utf-8")).get("meta", {})
    expect(meta.get("teleprompter_wpm") == "300", f"For this presentation keeps the pace in its meta: {meta}")
    page.reload()
    page.wait_for_selector(".pv-count")
    page.locator(".present-view").focus()
    if not page.evaluate("document.querySelector('.present-view').classList.contains('pv-tele')"):
        page.keyboard.press("t")
    page.wait_for_selector(".pv-tele .pv-band .pv-notes")
    page.wait_for_function("SlideTeleprompter.state().wpm === 300", timeout=8000)
    expect(page.locator(".pv-band .tp-keep", has_text="Use my default").is_visible(), "the presentation's own pace is used, with Use my default offered")
    page.locator(".pv-band .tp-keep", has_text="Use my default").click()
    page.wait_for_function("SlideTeleprompter.state().wpm === SlideCore.pref('presenter.teleprompter.wpm')", timeout=8000)
    page.wait_for_timeout(300)
    meta = json.load(open(deck.presentation_path("check"), encoding="utf-8")).get("meta", {})
    expect("teleprompter_wpm" not in meta, f"Use my default forgets the presentation's pace: {meta}")
    # Dragged from the middle of the band to the left: it moves, snaps to the side, and is remembered.
    before = band_box()
    page.mouse.move(before["x"] + before["width"] / 2, before["y"] + before["height"] / 2)
    page.mouse.down()
    page.mouse.move(40, 140, steps=6)
    page.mouse.up()
    page.wait_for_function("SlideCore.pref('presenter.teleprompter.place') === 'custom'", timeout=8000)
    with open(os.path.join(config, "settings.json"), encoding="utf-8") as f:
        kept = json.load(f)
    box = kept.get("presenter.notes.box", "")
    expect(box.startswith("0,") and kept.get("presenter.teleprompter.place") == "custom", f"the dragged band snapped to the side and was remembered: {kept}")
    page.reload()
    page.wait_for_selector(".present-view")
    page.locator(".present-view").focus()
    page.keyboard.press("t")
    page.wait_for_selector(".pv-custom .pv-band")
    expect(page.locator(".pv-band").bounding_box()["x"] < 2, "after a reload it is where it was put")
    page.keyboard.press("t")
    expect(page.locator(".pv-band").count() == 0 and page.locator(".pv-side .pv-notes").count() == 1, "T again puts the notes back beside the slide")

    # The calibration (2026-12-01): at the pace set, the lines holding N words take N / WPM
    # minutes to pass the reading line. Measured on one long paragraph, from the third line to the tenth.
    calib = files.index("examples/maths/slide.html")
    fixture.prefer(work, {"presenter.teleprompter": True, "presenter.teleprompter.wpm": 300})  # (any pace; the fastest allowed is the shortest wait)
    page.goto(f"{base}/presenter/?talk=check#/{calib}")
    page.wait_for_function(f"document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('{calib + 1} /')")
    page.evaluate("document.querySelector('.pv-say') && (document.querySelector('.pv-say').hidden = true)")
    page.wait_for_function("window.SlideTeleprompter && SlideTeleprompter.state().on && SlideTeleprompter.state().lines.length > 11")
    page.wait_for_function("SlideTeleprompter.state().crossed.filter(Boolean).length >= 11", timeout=90000)
    state = page.evaluate("SlideTeleprompter.state()")
    took = (state["crossed"][9] - state["crossed"][2]) / 1000
    words = sum(line["words"] for line in state["lines"][2:9])
    want = words * 60 / state["wpm"]
    expect(abs(took - want) / want < 0.05, f"at {state['wpm']} wpm, {words} words took {took:.2f} s to pass the reading line, not {want:.2f} s")
    # The reading position is marked by the text alone (2026-12-01): no ruler, no bar, only a fade brightest at the reading line.
    fade = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('.pv-band .pv-notes')); return s.maskImage || s.webkitMaskImage; })()")
    expect("linear-gradient" in fade and "rgb(0, 0, 0)" in fade and "300 wpm" in page.locator(".tp-pace").inner_text(),
           f"no ruler, no bar: the band's text fades from the reading line: {fade[:120]}")
    # Steady: a constant number of lines a minute, whatever the words.
    fixture.prefer(work, {"presenter.teleprompter": True, "presenter.teleprompter.pacing": "steady", "presenter.teleprompter.lpm": 60})
    page.reload()
    page.wait_for_function("window.SlideTeleprompter && SlideTeleprompter.state().pacing === 'steady' && SlideTeleprompter.state().lines.length > 11")
    page.wait_for_function("SlideTeleprompter.state().crossed.filter(Boolean).length >= 11", timeout=60000)
    state = page.evaluate("SlideTeleprompter.state()")
    per = (state["crossed"][10] - state["crossed"][2]) / 8000
    expect(abs(per - 1.0) < 0.05 and "60 lines/min" in page.locator(".tp-pace").inner_text(), f"steady at 60 lines a minute: a line every {per:.3f} s")
    s.shot("teleprompter-steady")
    # --- a step within the slide leaves the notes where they are, and moves them on to the next [step]; [next] holds
    page.goto(f"{base}/editor/?talk=check&slide=examples/plain/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    expect(page.locator(".edit-notes .pause-chip").count() == 3, "the editor's notes show [step] and [next] as chips")
    at = deck.slide_files("check").index("examples/plain/slide.html")
    page.goto(f"{base}/presenter/?talk=check#/{at}")
    page.wait_for_function(f"document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('{at + 1} /')")
    page.evaluate("document.querySelector('.pv-say') && (document.querySelector('.pv-say').hidden = true)")
    page.locator(".present-view").focus()
    if not page.evaluate("document.querySelector('.present-view').classList.contains('pv-tele')"):
        page.keyboard.press("t")
    page.wait_for_selector(".pv-tele .pv-band .pv-notes")
    page.wait_for_function("SlideTeleprompter.state().pos > 0")
    tp = lambda: page.evaluate("SlideTeleprompter.state()")  # noqa: E731
    at_step = "(i) => { const s = SlideTeleprompter.state(); return s.pos - s.steps[i] >= 0 && s.pos - s.steps[i] < 30; }"
    before = tp()["pos"]
    page.keyboard.press("ArrowRight")  # the first item appears
    moved = page.wait_for_function(at_step, arg=0, timeout=3000) and True
    expect(moved and tp()["pos"] >= before, f"a step within the slide moved the notes on to the first [step], not back to the top: {before:.0f} → {tp()['pos']:.0f}")
    page.keyboard.press("ArrowRight")  # the second item
    page.wait_for_function(at_step, arg=1, timeout=3000)
    now = tp()
    page.keyboard.press("ArrowLeft")  # back one item: the notes stay
    page.wait_for_timeout(300)
    expect(tp()["pos"] >= now["pos"], "a step back never moves the notes back")
    # [next] holds: the scroll runs up to the next-slide cue and stands there until the slide changes.
    page.wait_for_function("(() => { const s = SlideTeleprompter.state(); return s.pos >= s.next[0] - 0.5; })()", timeout=15000)
    held = tp()
    tick(600)
    expect(abs(tp()["pos"] - held["pos"]) < 1 and held["pos"] < held["next"][0] + 3,
           f"[next] holds the scroll until the slide changes: {held['pos']:.0f}, then {tp()['pos']:.0f} (next at {held['next']})")
    expect(page.locator(".pv-band .tp-step").count() == 2 and page.locator(".pv-band .tp-next").count() == 1, "the band shows a cue at every press and the next-slide cue")
    # The two cues apart (Benjamin, 2026-12-08): "▸ click" tinted, a reminder, "⚡ auto" filled, the click the Teleprompter does.
    cues = page.evaluate("""(() => { const at = document.querySelector('.pv-band .pv-notes'), made = ['tp-step', 'tp-step tp-auto'].map((c) => Object.assign(document.createElement('span'), { className: c }));
      at.append(...made); const out = made.map((m) => { const b = getComputedStyle(m, '::before'); return [b.content, b.borderStyle, b.backgroundColor]; }); made.forEach((m) => m.remove()); return out; })()""")
    expect(cues[0][0] == '"▸ click"' and cues[1][0] == '"⚡ auto"' and "/ 0.18" in cues[0][2] and cues[1][2].startswith("rgb("),
           f"the reminder cue reads '▸ click' (tinted) and the auto cue '⚡ auto' (filled): {cues}")

    # --- a [pause] is a line that fills while the scroll stands still; Space holds it too
    page.goto(f"{base}/presenter/?talk=check#/{first}")
    page.wait_for_function(f"document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('{first + 1} /')")
    page.evaluate("document.querySelector('.pv-say') && (document.querySelector('.pv-say').hidden = true)")
    page.locator(".present-view").focus()
    if not page.evaluate("document.querySelector('.present-view').classList.contains('pv-tele')"):
        page.keyboard.press("t")
    page.wait_for_selector(".pv-tele .pv-band .pv-notes")
    expect(page.locator(".pv-band .tp-pause").count() >= 1, "in the band [pause 3s] is a line of its own")
    page.wait_for_function("SlideTeleprompter.state().pausing", timeout=15000)
    started = tp()["pos"]
    label = lambda: page.locator(".pv-band .tp-pause .tp-left").first.inner_text()  # noqa: E731
    tick(1500)
    fill = page.evaluate("parseFloat(getComputedStyle(document.querySelector('.pv-band .tp-pause')).getPropertyValue('--fill'))")
    expect(abs(tp()["pos"] - started) < 1 and 0.25 < fill < 0.75 and label() in ("1 s", "2 s"),
           f"at the pause the scroll stands still, the line fills over its 3 s and its length counts down: moved {tp()['pos'] - started:.1f}, filled {fill:.2f}, says {label()!r}")
    page.keyboard.press(" ")  # Space: everything waits, the pause too
    tick(1000)
    held = page.evaluate("parseFloat(getComputedStyle(document.querySelector('.pv-band .tp-pause')).getPropertyValue('--fill'))")
    expect(tp()["pausing"] and not tp()["playing"] and abs(held - fill) < 0.2, f"Space holds a pause in progress: still pausing, filled {held:.2f}")
    page.keyboard.press(" ")
    page.wait_for_function("!SlideTeleprompter.state().pausing", timeout=8000)
    tick(800)
    expect(tp()["pos"] > started + 2 and page.locator(".pv-band .tp-pause.filled").count() == 1, "after the pause the line is full and the scroll goes on")
    # --- the pace stays in words a minute when the size changes mid-scroll (the font, the window)
    calib_at = deck.slide_files("check").index("examples/maths/slide.html")
    fixture.prefer(work, {"presenter.teleprompter": True, "presenter.teleprompter.wpm": 300})  # (words a minute again, the fastest allowed: a short wait)
    page.goto(f"{base}/presenter/?talk=check#/{calib_at}")
    page.wait_for_function(f"document.querySelector('.pv-count') && document.querySelector('.pv-count').textContent.startsWith('{calib_at + 1} /')")
    page.evaluate("document.querySelector('.pv-say') && (document.querySelector('.pv-say').hidden = true)")
    page.locator(".present-view").focus()
    if not page.evaluate("document.querySelector('.present-view').classList.contains('pv-tele')"):
        page.keyboard.press("t")
    page.wait_for_selector(".pv-tele .pv-band .pv-notes")
    page.wait_for_function("SlideTeleprompter.state().pacing === 'words' && SlideTeleprompter.state().word > 3", timeout=20000)
    wpm = page.evaluate("SlideTeleprompter.state().wpm")

    def pace_over_lines(n=8):
        """Words a minute over the next n whole lines to reach the reading line (as the pace check above measures it)."""
        start = page.evaluate("SlideTeleprompter.state().crossed.filter(Boolean).length")
        page.wait_for_function(f"SlideTeleprompter.state().crossed.filter(Boolean).length >= {start + n + 1}", timeout=60000)
        st = page.evaluate("SlideTeleprompter.state()")
        words = sum(line["words"] for line in st["lines"][start:start + n])
        return words / ((st["crossed"][start + n] - st["crossed"][start]) / 60000) if st["crossed"][start + n] and st["crossed"][start] else 0

    page.locator(".pv-band button", has_text="A+").first.click()  # a larger font, mid-scroll
    page.wait_for_timeout(600)
    after_font = pace_over_lines()
    page.set_viewport_size({"width": 1200, "height": 700})  # and the window smaller
    page.wait_for_timeout(600)
    after_window = pace_over_lines()
    expect(abs(after_font - wpm) / wpm < 0.05 and abs(after_window - wpm) / wpm < 0.05,
           f"with the font and then the window changed mid-scroll the pace stays {wpm} words a minute: {after_font:.1f}, then {after_window:.1f}")
    page.set_viewport_size({"width": 1366, "height": 768})
    # --- "where I should be": off by default; Line and Word
    expect(page.evaluate("!document.querySelector('.pv-band').classList.contains('tp-cue-line-on') && (!document.querySelector('.tp-cue-word') || document.querySelector('.tp-cue-word').hidden)"),
           "the cue of where one should be is off by default")
    page.evaluate("SlideViewer.setPrefs({'presenter.teleprompter.cue': 'line'})")
    page.wait_for_function("document.querySelector('.pv-band').classList.contains('tp-cue-line-on')", timeout=8000)
    steeper = page.evaluate("getComputedStyle(document.querySelector('.pv-band .pv-notes')).maskImage")
    expect("0.4" in steeper and not page.locator(".tp-cue-passed").is_visible(), f"Line: a steeper fade around the reading line, and no box: {steeper[:90]}")
    s.shot("teleprompter")
    page.evaluate("SlideViewer.setPrefs({'presenter.teleprompter.cue': 'word'})")
    page.wait_for_function("document.querySelector('.tp-cue-word') && !document.querySelector('.tp-cue-word').hidden", timeout=8000)
    page.wait_for_function("!SlideTeleprompter.state().pausing && SlideTeleprompter.state().pos > 60", timeout=15000)  # (past the slide's [pause], which stands still)
    a_at = page.evaluate("document.querySelector('.tp-cue-word').style.transform")
    tick(1500)
    b_at = page.evaluate("document.querySelector('.tp-cue-word').style.transform")
    expect(a_at and b_at and a_at != b_at, f"Word: a faint underline moves along at the pace: {a_at} → {b_at} (pos {tp()['pos']:.0f}, lines {[round(l['y']) for l in tp()['lines']][:12]}, playing {tp()['playing']})")
    page.evaluate("SlideViewer.setPrefs({'presenter.teleprompter.cue': 'off'})")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
