#!/usr/bin/env python3
"""Audio on slides (docs/archive/PLAN-0.4.md item I), in Chromium and Firefox: Insert → Audio… (a tiny WAV made here) and a
sound file dropped on the slide each put <audio data-src="…" controls> beside the slide's file, placed by hand
300 px wide, selected, one Ctrl+Z; on the slide a thing like any other: moved, resized across (its height the
player's), named "Audio: <file>" in the Layers panel; its second click plays it in place and Esc stops it, still
selected; the row's two settings, Start (on a click / with the slide, data-autoplay) and Loop, written and taken
back; in Present it plays with the slide and stops when the slide is left, and on a click on its player without the
setting; copied and pasted on its slide and onto a slide of another topic, its file copied there; the Presenter
view's previews hold no player; an export holds the sound (and --no-video its name), a PDF shows its bar with the
file's name and says a PDF cannot play it; the library stays valid; the tool is in the registry with its words in PowerPoint and Google Slides.

usage: uv run --with playwright==1.64.1 python -B tests/audio-check.py
"""
import base64
import contextlib
import io
import math
import os
import re
import shutil
import subprocess
import sys
import wave

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402

SLIDES = {"snd/one": '<section id="{id}">\n  <div class="el el-text"><h2>A sound</h2></div>\n</section>\n',
          "snd/two": '<section id="{id}">\n  <div class="el el-text"><h2>After the sound</h2></div>\n</section>\n',
          "other/three": '<section id="{id}">\n  <div class="el el-text"><h2>Another topic</h2></div>\n</section>\n'}
TALK = {"snd": {"title": "Sounds", "outline": [{"slide": "snd/one"}, {"slide": "snd/two"}, {"slide": "other/three"}]}}
PLAYER = ".reveal .slides section.present audio"
BAR = ".reveal .slides section.present .audio-box"


def tone(seconds=3.0, rate=8000):
    """A quiet 440 Hz tone as a WAV file's bytes (8-bit mono): long enough to be heard playing."""
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(1)
        w.setframerate(rate)
        w.writeframes(bytes(128 + int(20 * math.sin(2 * math.pi * 440 * k / rate)) for k in range(int(seconds * rate))))
    return out.getvalue()


def playing(page, selector=PLAYER):
    return page.evaluate(f"(() => {{ const a = document.querySelector({selector!r}); return !!a && !a.paused; }})()")


def editor(s, page, kind, file, wav):
    """The editor's part, in one browser: insert, select, move, resize, undo, play in place, the settings, a drop."""
    for key in ("snd/one", "other/three"):  # (each browser from the same start)
        with open(os.path.join(s.work, "slides", key, "slide.html"), "w", encoding="utf-8") as f:
            f.write(SLIDES[key].replace("{id}", s.ids[key]))
    if os.path.isfile(os.path.join(s.work, "slides", "other", "three", "tone.wav")):
        os.remove(os.path.join(s.work, "slides", "other", "three", "tone.wav"))
    s.goto("/editor/?talk=snd", "html.deck-ready.editing", 800, page=page)
    text = lambda: page.evaluate("SlideEditor.internal.text()")  # noqa: E731
    # (The selection is the thing, its wrapper <div class="el el-audio">: what it holds is the player, <audio>.)
    chosen = lambda: page.evaluate("(() => { const el = SlideEditor.host.selected; return el ? SlideSource.THINGS.inner(el).localName : ''; })()")  # noqa: E731
    # A sound placed by hand: its place on the wrapper, the player inside (format 2.0). Answers (src, left, top, width) each.
    placed = lambda: [(m[3], int(m[0]), int(m[1]), int(m[2])) for m in re.findall(  # noqa: E731
        r'<div class="el el-audio" style="position:absolute; left:(\d+)px; top:(\d+)px; width:(\d+)px">\s*<audio data-src="([^"]+)" controls[ >]', text())]
    # Insert → Audio… : a file chosen, copied beside the slide, its player placed by hand and selected.
    page.click('.mb-title[data-menu="Insert"]')
    with page.expect_file_chooser() as chooser:
        page.click('.mb-item[data-label="Audio…"]')
    chooser.value.set_files(wav)
    fixture.until(lambda: "<audio" in text(), 10)
    expect([p for p in placed() if p[0] == "tone.wav" and p[3] == 300] and re.search(r'<audio data-src="tone\.wav" controls></audio>', text()),
           f"{kind}: Insert → Audio… wrote {text()!r}")
    expect(os.path.isfile(os.path.join(os.path.dirname(file), "tone.wav")), f"{kind}: the sound is not beside the slide's file")
    expect(chosen() == "audio", f"{kind}: the new sound is not selected ({chosen()!r})")
    # (The editor draws a sound as its player's bar, nothing playing by itself: a player comes over it on the second click.)
    page.wait_for_selector(BAR)
    box = lambda: page.locator(BAR).bounding_box()  # noqa: E731
    tall = box()["height"]
    expect(abs(tall / (box()["width"] / 300) - 54) < 3, f"{kind}: the player's bar is {tall} px tall at {box()['width']} px wide")
    s.page = page
    s.undo(400)
    expect("<audio" not in text(), f"{kind}: one Ctrl+Z did not take the inserted sound away")
    page.keyboard.press("Control+y")
    page.wait_for_timeout(400)
    expect("<audio" in text(), f"{kind}: Ctrl+Y did not bring the sound back")
    # A click on the slide elsewhere, then on the player: selected (its own buttons do not answer while editing).
    page.mouse.click(*fixture.at(page, 640, 650))
    page.wait_for_timeout(200)
    b = box()
    page.mouse.click(b["x"] + b["width"] * 0.7, b["y"] + b["height"] / 2)
    page.wait_for_timeout(300)
    expect(chosen() == "audio" and not playing(page), f"{kind}: a first click on the player: selected {chosen()!r}, playing {playing(page)}")
    expect(page.evaluate("SlideBuilds.describe(SlideEditor.host.selected)") == {"kind": "Audio", "said": "tone.wav"},
           f"{kind}: the Layers panel's words for it: {page.evaluate('SlideBuilds.describe(SlideEditor.host.selected)')}")
    left = lambda: placed()[0][1]  # noqa: E731
    width = lambda: placed()[0][3]  # noqa: E731
    was = left()
    b = box()
    k = b["width"] / 300
    fixture.drag(page, (b["x"] + b["width"] * 0.5, b["y"] + b["height"] / 2), (b["x"] + b["width"] * 0.5 + 100 * k, b["y"] + b["height"] / 2 + 40 * k), wait=400)
    expect(abs(left() - (was + 100)) <= 3, f"{kind}: dragged 100 px right, the sound's left went from {was} to {left()}")
    s.undo(400)
    expect(abs(left() - was) <= 1, f"{kind}: Ctrl+Z did not put the moved sound back ({left()} for {was})")
    # Resized across by its right edge: wider, and no height written (the player's own).
    page.mouse.click(*fixture.at(page, 640, 650))
    page.wait_for_timeout(150)
    b = box()
    page.mouse.click(b["x"] + b["width"] * 0.7, b["y"] + b["height"] / 2)
    page.wait_for_timeout(250)
    edge = page.locator('.edit-box .edit-handle[data-h="e"]').bounding_box()
    fixture.drag(page, (edge["x"] + edge["width"] / 2, edge["y"] + edge["height"] / 2), (edge["x"] + edge["width"] / 2 + 100 * k, edge["y"] + edge["height"] / 2), wait=400)
    line = next((x for x in text().splitlines() if "el-audio" in x), "")
    expect(380 <= width() <= 420 and "height" not in line and abs(box()["height"] - tall) < 2, f"{kind}: resized across: {line!r}, {box()['height']} px tall")
    s.undo(400)
    expect(width() == 300, f"{kind}: Ctrl+Z did not undo the resize ({width()})")
    # The second click plays it in place; Esc stops it and it stays selected.
    page.mouse.click(*fixture.at(page, 640, 650))
    page.wait_for_timeout(200)
    b = box()
    page.mouse.click(b["x"] + b["width"] * 0.7, b["y"] + b["height"] / 2)
    page.wait_for_timeout(250)
    page.mouse.click(b["x"] + b["width"] * 0.7, b["y"] + b["height"] / 2)
    try:
        page.wait_for_function(f"(() => {{ const a = document.querySelector({PLAYER!r}); return a && !a.paused && a.currentTime > 0; }})()", timeout=5000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"{kind}: the second click did not play the sound in place")
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    expect(not playing(page) and chosen() == "audio", f"{kind}: Esc: playing {playing(page)}, selected {chosen()!r}")
    # Its two settings in the row: Start (on a click, the default / with the slide) and Loop; each written and taken back.
    tools = page.evaluate("[...document.querySelectorAll('.tb-context [data-tool]')].map((b) => b.dataset.tool)")
    expect("audio-start" in tools and "audio-loop" in tools and "autoplay" not in tools and "muted" not in tools, f"{kind}: the row for a sound: {tools}")
    s.tool("audio-start", menu="with-slide", wait=300)
    expect("data-autoplay" in text(), f"{kind}: Start: with the slide did not write data-autoplay")
    on = page.evaluate("(() => { const b = document.querySelector('.tb-context [data-tool=\"audio-start\"]'); return b && (b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true'); })()")
    expect(on, f"{kind}: Start set by hand is not shown lit")
    s.tool("audio-start", menu="on-click", wait=300)
    expect("data-autoplay" not in text(), f"{kind}: Start: on a click did not take data-autoplay away")
    s.tool("audio-loop", wait=300)
    expect(re.search(r"<audio[^>]* loop", text()), f"{kind}: Loop did not write loop")
    s.tool("audio-loop", wait=300)
    expect(not re.search(r"<audio[^>]* loop", text()), f"{kind}: Loop again did not take it away")
    # A sound file dropped on the slide: a second player where it was dropped, one Ctrl+Z.
    x, y = fixture.at(page, 300, 200)
    page.evaluate("""([data, x, y]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), moved = new DataTransfer();
      moved.items.add(new File([bytes], 'dropped.wav', { type: 'audio/wav' }));
      const target = document.elementFromPoint(x, y);
      for (const type of ['dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: moved, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    }""", [base64.b64encode(open(wav, "rb").read()).decode(), x, y])
    fixture.until(lambda: text().count("<audio") == 2, 10)
    dropped = next((p for p in placed() if "dropped" in p[0] and p[3] == 300), None)
    expect(dropped and abs(dropped[1] - 150) <= 3 and abs(dropped[2] - 173) <= 3 and chosen() == "audio",
           f"{kind}: a dropped sound: {placed()!r}, selected {chosen()!r}")
    s.undo(400)
    expect(text().count("<audio") == 1, f"{kind}: one Ctrl+Z did not take the dropped sound away")
    # Copied and pasted: on its own slide the same file again; on a slide of another topic, its file copied there first.
    page.mouse.click(*fixture.at(page, 640, 650))
    page.wait_for_timeout(150)
    b = box()
    page.mouse.click(b["x"] + b["width"] * 0.7, b["y"] + b["height"] / 2)
    page.wait_for_timeout(250)
    s.key("Control+c", 150)
    page.mouse.move(5, 300)  # (over the slide list: pasted a step away, not at the pointer)
    s.key("Control+v", 400)
    expect(text().count('<audio data-src="tone.wav"') == 2 and chosen() == "audio", f"{kind}: pasted on its slide: {text().count('<audio')} sounds, selected {chosen()!r}")
    s.undo(400)
    expect(text().count("<audio") == 1, f"{kind}: one Ctrl+Z did not take the pasted sound away")
    page.evaluate("SlideEditor.save()")
    fixture.until(lambda: "<audio" in fixture.read(file), 10)
    other = os.path.join(s.work, "slides", "other", "three")
    s.key("Escape", 150)
    s.key("Escape", 150)
    for _ in range(2):
        s.key("ArrowRight", 500)
    expect("Another topic" in text(), f"{kind}: the arrows did not reach the slide of another topic")
    page.mouse.move(5, 300)
    s.key("Control+v", 400)
    fixture.until(lambda: "<audio" in text(), 10)
    expect('<audio data-src="tone.wav"' in text() and os.path.isfile(os.path.join(other, "tone.wav")) and chosen() == "audio",
           f"{kind}: pasted onto another topic's slide: {text()!r}, its file there {os.path.isfile(os.path.join(other, 'tone.wav'))}")
    page.evaluate("SlideEditor.save()")
    fixture.until(lambda: "<audio" in fixture.read(os.path.join(other, "slide.html")), 10)


def presenting(s, page, kind, file):
    """Present: with the slide it plays at once and stops when the slide is left; without, a click on its player plays it.
    The Presenter view's previews hold no player."""
    text = fixture.read(file)
    with open(file, "w", encoding="utf-8") as f:
        f.write(text.replace("<audio ", "<audio data-autoplay ", 1))
    s.goto("/presentations/snd/?single#/0", "html.deck-ready", 600, page=page)
    try:
        page.wait_for_function(f"(() => {{ const a = document.querySelector({PLAYER!r}); return a && !a.paused; }})()", timeout=6000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"{kind}: Present: a sound set to start with the slide did not play")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(600)
    expect(page.evaluate("[...document.querySelectorAll('.reveal .slides audio')].every((a) => a.paused)"), f"{kind}: Present: the sound went on after its slide was left")
    with open(file, "w", encoding="utf-8") as f:
        f.write(text)
    s.goto("/presentations/snd/?single&again#/0", "html.deck-ready", 1000, page=page)  # (a new page: not only its address's #)
    expect(not playing(page), f"{kind}: Present: a sound to start on a click played by itself")
    # Presented, the sound is the bar the editor draws (2026-12-22): the file's name in it, 54 px tall at 300 wide, the
    # browser's own player out of sight inside it; a click on the bar plays it, another stops it.
    b = page.locator(BAR).bounding_box()
    seen = page.evaluate(f"(() => {{ const b = document.querySelector({BAR!r}), a = b && b.querySelector('audio'); return b && a ? [b.textContent.trim(), getComputedStyle(a).display, b.getAttribute('role')] : null; }})()")
    expect(b and seen == ["tone.wav", "none", "button"] and abs(b["height"] / (b["width"] / 300) - 54) < 3, f"{kind}: Present: the sound is not the editor's bar with its file's name: {seen}, {b}")
    page.mouse.click(b["x"] + b["width"] * 0.6, b["y"] + b["height"] / 2)
    try:
        page.wait_for_function(f"(() => {{ const a = document.querySelector({PLAYER!r}); return a && !a.paused && !!a.closest('.audio-box.playing'); }})()", timeout=5000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"{kind}: Present: a click on the sound's bar did not play it")
    page.mouse.click(b["x"] + b["width"] * 0.6, b["y"] + b["height"] / 2)
    page.wait_for_timeout(300)
    expect(not playing(page) and page.locator(BAR + ".playing").count() == 0 and page.evaluate("Reveal.getIndices().h") == 0,
           f"{kind}: Present: a second click on the bar did not stop the sound, or went to the next slide")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(400)
    # The Presenter view: its previews show the player's bar, never a player.
    s.goto("/presentations/snd/?present#/0", ".pv-count", 1500, page=page)
    frames = [f for f in page.frames if f != page.main_frame]
    players = sum(f.evaluate("document.querySelectorAll('.reveal .slides audio').length") for f in frames)
    bars = sum(f.evaluate("document.querySelectorAll('.reveal .slides .audio-box').length") for f in frames)
    expect(frames and players == 0 and bars >= 1, f"{kind}: the Presenter view's previews: {players} players, {bars} bars in {len(frames)} frames")


VIDEOS = ('<section id="{id}">\n  <div class="el el-text"><h2>Videos</h2></div>\n'
          '  <div class="el el-video" id="v-file" style="position:absolute; left:80px; top:180px; width:480px; height:270px"><video data-src="clip.mp4" controls></video></div>\n'
          '  <div class="el el-video" id="v-tube" style="position:absolute; left:640px; top:180px; width:480px; height:270px"><youtube-video src="https://youtu.be/aaaaaaaaaaa"></youtube-video></div>\n'
          '</section>\n')


def videos(s, page, kind):
    """A video in the editor (2026-12-22): a floating toolbar with Replace video; a video file plays in place by its second
    click and by Enter, as a sound does, Esc stopping it; a YouTube video is not played there."""
    with open(os.path.join(s.work, "slides", "snd", "two", "slide.html"), "w", encoding="utf-8") as f:
        f.write(VIDEOS.replace("{id}", s.ids["snd/two"]))
    asked = len(fixture.BLOCKED)  # (what the page asked the internet for, and was refused: fixture.offline)
    s.goto("/editor/?talk=snd&videos#/1", "html.deck-ready.editing", 800, page=page)
    players = lambda: page.evaluate("[...document.querySelectorAll('.reveal .slides section.present .video-box')].map((b) => b.querySelectorAll('video.edit-player').length)")  # noqa: E731

    def click(what, times=1):
        for _ in range(3):
            page.keyboard.press("Escape")
        at = fixture.centre(page.locator(".reveal .slides section.present #" + what))
        for _ in range(times):
            page.mouse.click(*at)
            page.wait_for_timeout(600)

    click("v-file")
    floated = page.evaluate("[...document.querySelectorAll('.edit-float:not([hidden]) [data-tool]')].map((b) => b.dataset.tool)")
    expect(floated[:3] == ["replace-video", "poster", "autoplay"], f"{kind}: a selected video's floating toolbar: {floated}")
    first = players()
    click("v-file", 2)
    second = players()
    shown = page.evaluate("(() => { const v = document.querySelector('.reveal .slides section.present video.edit-player'); if (!v) return null; const a = v.getBoundingClientRect(), b = v.parentElement.getBoundingClientRect(); return [/clip\\.mp4$/.test(v.src), Math.abs(a.width - b.width) < 2 && Math.abs(a.height - b.height) < 2]; })()")
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    stopped = players()
    chosen = page.evaluate("(() => { const el = SlideEditor.host.selected; return el ? el.id : ''; })()")
    page.keyboard.press("Enter")
    page.wait_for_timeout(250)
    expect([first, second, stopped, players()] == [[0, 0], [1, 0], [0, 0], [1, 0]] and shown == [True, True] and chosen == "v-file",
           f"{kind}: a video file plays in place over its box by a second click and by Enter, Esc stops it and it stays selected: {[first, second, stopped, players()]}, {shown}, {chosen!r}")
    click("v-tube")
    floated = page.evaluate("[...document.querySelectorAll('.edit-float:not([hidden]) [data-tool]')].map((b) => b.dataset.tool)")
    click("v-tube", 2)
    page.keyboard.press("Enter")
    page.wait_for_timeout(250)
    expect("replace-video" in floated and players() == [0, 0] and page.locator(".reveal .slides section.present iframe").count() == 0 and "v-file" in page.evaluate("SlideEditor.internal.text()"),
           f"{kind}: a YouTube video has the toolbar and is not played in the editor: {floated}, {players()}")
    for _ in range(3):
        page.keyboard.press("Escape")
    # The editor opened at a slide with a YouTube video asks the internet for nothing (it once loaded the player before
    # the slide was drawn still).
    expect(not fixture.BLOCKED[asked:], f"{kind}: the editor opened at a slide with a YouTube video asked for {fixture.BLOCKED[asked:][:3]}")
    with open(os.path.join(s.work, "slides", "snd", "two", "slide.html"), "w", encoding="utf-8") as f:  # (as it was: the export and the validator read it)
        f.write(SLIDES["snd/two"].replace("{id}", s.ids["snd/two"]))
    s.goto("/editor/?talk=snd&back#/0", "html.deck-ready.editing", 300, page=page)


def exported(s):
    """./slide export: the sound inside the one file, said; --no-video leaves it out and says so."""
    out = os.path.join(s.scratch, "snd.html")
    run = lambda *more: subprocess.run([sys.executable, "-B", os.path.join(fixture.deck.ROOT, "app", "backend", "deck.py"), "export", "snd", "--out", out, "--no-copy",  # noqa: E731
                                        "--no-posters", "--no-thumbs", *more], capture_output=True, text=True, timeout=300, env={**os.environ, "SLIDE_DECK_HOME": s.work})
    done = run()
    page = fixture.read(out) if os.path.isfile(out) else ""
    expect(done.returncode == 0 and "sound inside the file: tone.wav" in done.stdout and "data:audio/wav;base64," in page and "<audio" in page,
           f"export: {done.returncode} {done.stdout[-400:]} {done.stderr[-300:]}")
    done = run("--no-video")
    page = fixture.read(out) if os.path.isfile(out) else ""
    expect(done.returncode == 0 and "left out (--no-video): tone.wav" in done.stdout and "data:audio/wav" not in page and "Sound not included in this file: tone.wav" in page,
           f"export --no-video: {done.returncode} {done.stdout[-400:]}")
    # The PDF: the page sent to the printer holds the player's bar with the file's name, and the export says a PDF cannot
    # play it (not that it was left out by choice). Here in this process, the printing replaced by keeping that page.
    sys.path.insert(0, fixture.deck.APP)
    from convert import cli, html_out  # noqa: PLC0415
    kept, pdf = os.path.join(s.scratch, "printed.html"), os.path.join(s.scratch, "snd.pdf")

    def printed(source, target, _mode):
        shutil.copyfile(source, kept)
        with open(target, "wb") as f:
            f.write(b"%PDF-1.4\n/Type /Page\n")
        return "a stand-in printer"
    real, html_out.print_pdf = html_out.print_pdf, printed
    said = io.StringIO()
    try:
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            code = cli.export(["snd", "--pdf", "--out", pdf, "--no-copy", "--no-posters"])
    finally:
        html_out.print_pdf = real
    page = fixture.read(kept) if os.path.isfile(kept) else ""
    expect(code == 0 and re.search(r'<div class=\\?"el el-audio\\?" style=\\?"position:absolute; left:\d+px; top:\d+px; width:300px\\?"><div class=\\?"audio-box\\?">tone\.wav<', page)  # (in the page's data: JSON; the bar in its placed wrapper)
           and "a PDF cannot play the sound tone.wav" in said.getvalue() and "--no-video" not in said.getvalue(), f"the PDF: {code} {said.getvalue()[-500:]} {page[max(0, page.find('tone.wav<') - 160):page.find('tone.wav<') + 10]!r}")


def main():
    fixture.options()
    s = fixture.session(slides=SLIDES, talks=TALK, permissions=["clipboard-read", "clipboard-write"])
    wav = os.path.join(s.scratch, "tone.wav")
    with open(wav, "wb") as f:
        f.write(tone())
    file = os.path.join(s.work, "slides", "snd", "one", "slide.html")
    for kind in fixture.BOTH:
        page = s.page if kind == s.kind else s.new_page(kind=kind)
        editor(s, page, kind, file, wav)
        presenting(s, page, kind, file)
        videos(s, page, kind)
        if kind == s.kind:
            # The registry: Insert → Audio with its words in the other programs (./slide tools --json reads the same).
            s.goto("/editor/?talk=snd", "html.deck-ready.editing", 500, page=page)
            tool = page.evaluate("SlideTools.dump().find((t) => t.id === 'ins-audio')")
            said = {(a["app"], a["word"]) for a in (tool or {}).get("aliases", [])}
            expect(tool and not tool["soon"] and {("PowerPoint", "Audio on My PC"), ("Google Slides", "Audio")} <= said
                   and any(w["path"][:1] == ["Insert"] for w in tool["where"]), f"the registry's Insert → Audio: {tool}")
    exported(s)
    found = fixture._format.validate(s.work)
    expect(not found.errors, f"./slide validate: {[e['text'] for e in found.errors][:3]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
