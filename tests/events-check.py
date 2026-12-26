#!/usr/bin/env python3
"""Events (docs/archive/PLAN-0.4.md item K; format/SPEC.md, Events), in Chromium and Firefox. The file form: the list read and
written back by format/events.py and theme/events.js alike, its words the rules' own, the validator's errors on a line
that does not read or names a thing the slide lacks. The viewer: a talk without a list never loads theme/events.js; a
slide with one is stepped by reveal.js (a hidden step per click event, the Presenter view's count right), each trigger
(a click, with the last one, after it with a delay, the slide opening, a sound ending and reaching a time, a click on
a thing) and each action (show and hide with their effects, highlight, dim the rest, play, pause, go to a time, zoom
and back) doing what it says, going back undoing exactly one step at a time (things, the sound's time and playing), a
slide reached going backwards at its last step, Read and a picture of the slide as it ends at its last state, a
thumbnail at its first, the Presenter view's preview at each step at once; ./slide export holds the player only when a
slide needs it. The editor's Events panel: slides opened, previewed and saved unchanged byte for byte; rows as sentences
numbered by click; a trigger, an effect, an action pointed at and a row moved, each undone by one Ctrl+Z; Esc one layer at
a time; the list it writes valid; its SOON entries stamped. Part 2: a time on the slide, the pointer over a thing (taking
the talk on to its step), a countdown, a counter and a text set (undone going back), a slide that moves on by itself; an
event only in the Presenter view or only for the audience; the Teleprompter's "[step auto]" cue, filled apart from
"▸ click", doing the click as it scrolls past; the panel's Only in the Presenter view, pointer over and countdown.

usage: uv run --with playwright==1.64.1 python -B tests/events-check.py
"""
import io
import json
import math
import os
import re
import subprocess
import sys
import wave

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402

sys.path.insert(0, os.path.join(fixture.deck.ROOT, "format"))
import events as eventlist  # noqa: E402

PLAIN = '<section id="{id}">\n  <div class="el el-text"><h2>Plain steps</h2></div>\n  <div class="el el-text">\n    <ul>\n      <li>Shown</li>\n      <li class="fragment">One</li>\n      <li class="fragment">Two</li>\n    </ul>\n  </div>\n</section>\n'
LIST = """<section id="{id}">
  <div class="el el-text" id="title"><h2>Events</h2></div>
  <div class="el el-text" id="a"><p>Alpha</p></div>
  <div class="el el-text" id="b"><p>Beta</p></div>
  <div class="el el-text" id="c"><p>Gamma</p></div>
  <div class="el el-audio" id="snd" style="position:absolute; left:100px; top:560px; width:300px"><audio data-src="tone.wav" controls></audio></div>
  <div id="box" class="el el-text" style="position:absolute; left:800px; top:300px; width:200px">
    <p>Box</p>
  </div>
  <aside class="events" hidden>
    <p>click: show #a, highlight #a</p>
    <p>after 0.6s: show #b slide</p>
    <p>click: hide #a, show #c grow, dim-rest #c</p>
    <p>click: play #snd</p>
    <p>at #snd 0.4s: highlight #b</p>
    <p>end #snd: show #box none</p>
    <p>click: zoom #box</p>
    <p>click #title: zoom back</p>
  </aside>
</section>
"""
OPENS = """<section id="{id}">
  <div class="el el-text"><h2>Opens</h2></div>
  <div class="el el-text" id="q"><p>The question</p></div>
  <div class="el el-text" id="ans"><p>The answer</p></div>
  <aside class="events" hidden>
    <p>open: highlight #q</p>
    <p>after 0.5s: show #ans fade</p>
  </aside>
</section>
"""
AFTER = '<section id="{id}">\n  <div class="el el-text"><h2>After</h2></div>\n</section>\n'
# Part 2: a time on the slide, the pointer over a thing, a countdown, a text set, a counter, where an event happens, a
# "[step auto]" cue in the speaker notes; a slide that moves on by itself.
MORE = """<section id="{id}">
  <div class="el el-text" id="t2"><h2>More</h2></div>
  <div class="el el-text" id="clock"><p>5:00</p></div>
  <div class="el el-text" id="count"><p>Votes: 3</p></div>
  <div class="el el-text" id="msg"><p>Before</p></div>
  <div class="el el-text" id="hov"><p>Point here</p></div>
  <div class="el el-text" id="note"><p>Only the speaker</p></div>
  <div class="el el-text" id="aud"><p>Only the audience</p></div>
  <aside class="notes"><p>Go [step auto] on with the words.</p></aside>
  <aside class="events" hidden>
    <p>open: countdown #clock 3s</p>
    <p>click: add #count 2, set #msg "After"</p>
    <p>hover #hov: highlight #hov</p>
    <p>open if presenter: show #note</p>
    <p>open if audience: show #aud</p>
    <p>at 1s: highlight #t2</p>
  </aside>
</section>
"""
AUTO = '<section id="{id}">\n  <div class="el el-text"><h2>Moves on</h2></div>\n  <aside class="events" hidden>\n    <p>at 1s: go next</p>\n  </aside>\n</section>\n'
# A thing's own sequence (Benjamin, 2026-12-08: as PowerPoint's triggers): two clicks, a button whose clicks show two
# answers in turn and a line whose pointer-overs light two things in turn, apart from the clicks.
THINGS = """<section id="{id}">
  <div class="el el-text"><h2>Things</h2></div>
  <div class="el el-text" id="s1"><p>Step one</p></div>
  <div class="el el-text" id="s2"><p>Step two</p></div>
  <div class="el el-text" id="btn"><p>Press me</p></div>
  <div class="el el-text" id="ansa"><p>Answer A</p></div>
  <div class="el el-text" id="ansb"><p>Answer B</p></div>
  <div class="el el-text" id="hv"><p>Point here</p></div>
  <div class="el el-text" id="late"><p>Later</p></div>
  <aside class="events" hidden>
    <p>click: show #s1</p>
    <p>after 1.5s: show #late</p>
    <p>click: show #s2</p>
    <p>click #btn: show #ansa</p>
    <p>click #btn: show #ansb</p>
    <p>hover #hv: highlight #hv</p>
    <p>hover #hv: highlight #s1</p>
  </aside>
</section>
"""
SLIDES = {"ev/stepped": PLAIN, "ev/list": LIST, "ev/opens": OPENS, "ev/after": AFTER, "ev/more": MORE, "ev/auto": AUTO, "ev/things": THINGS}
TALKS = {"ev": {"title": "Events", "outline": [{"slide": "ev/stepped"}, {"slide": "ev/list"}, {"slide": "ev/opens"}, {"slide": "ev/after"}]},
         "plainonly": {"title": "Plain", "outline": [{"slide": "ev/stepped"}, {"slide": "ev/after"}]},
         "ev2": {"title": "More events", "outline": [{"slide": "ev/more"}, {"slide": "ev/auto"}, {"slide": "ev/after"}]},
         "ev3": {"title": "Things", "outline": [{"slide": "ev/after"}, {"slide": "ev/things"}, {"slide": "ev/after"}]}}
ON = ".reveal .slides section.present"


def tone(seconds=1.2, rate=8000):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(1)
        w.setframerate(rate)
        w.writeframes(bytes(128 + int(20 * math.sin(2 * math.pi * 440 * k / rate)) for k in range(int(seconds * rate))))
    return out.getvalue()


def setup(work):
    with open(os.path.join(work, "slides", "ev", "list", "tone.wav"), "wb") as f:
        f.write(tone())


def file_form():
    """format/events.py: each form read and written back the same; the words those of the rules; problems said."""
    lines = ["click: show #a, highlight #a", "after 0.6s: show #b slide", "with: hide #c none, dim-rest #d", "open: play #snd",
             "end #snd: pause #snd, seek #snd 1:20", "at #snd 2.5s: zoom #box", "click #title: zoom back", "click if time allows: zoom #bar",
             "someday #x: show #a, sparkle #a 3",
             "at 30s: go next", "hover #map: show #legend", "open if presenter: countdown #clock 5:00", 'with if audience: set #msg "Hello, \\"you\\""',
             "after 1s: add #count -1", "click: add #count 2.5", "click: go 5", "click: go growing-epee", "click: go prev"]
    for line in lines:
        try:
            again = eventlist.line_of(eventlist.parse_line(line))
            expect(again == line, f"the line {line!r} came back as {again!r}")
        except ValueError as e:
            expect(False, f"the line {line!r} does not read: {e}")
    for bad in ("click show #a", "after: show #a", "click: show a", "click: show #a wobble", "end: hide #a", "at #s soon: show #a",
                "at: show #a", "hover: show #a", "click: go Somewhere", "click: set #a hello", "click: add #a x", "click: countdown #a"):
        try:
            eventlist.parse_line(bad)
            expect(False, f"the line {bad!r} read, and should not")
        except ValueError:
            expect(True, "")
    rules = fixture._format.RULES["events"]
    said = {k.split()[0] for k in rules["triggers"]}, {k.split()[0] for k in rules["actions"]}
    expect(said == (set(eventlist.TRIGGERS), set(eventlist.ACTIONS)), f"the rules' words {said} are not the reader's {set(eventlist.TRIGGERS)}, {set(eventlist.ACTIONS)}")
    events, problems = eventlist.read(LIST)
    expect(len(events) == 8 and not problems and eventlist.clicks(events) == 4, f"the list slide: {len(events)} events, {problems}, {eventlist.clicks(events)} clicks")
    events, problems = eventlist.read(MORE)
    expect(len(events) == 6 and not problems and eventlist.clicks(events) == 1 and set(rules["conditions"]) == set(eventlist.CONDITIONS),
           f"the part-2 slide: {len(events)} events, {problems}, {eventlist.clicks(events)} clicks (a hover is not one); conditions {set(rules['conditions'])}")
    events, problems = eventlist.read(THINGS)
    expect(not problems and eventlist.clicks(events) == 2 and [eventlist.on_thing(e["trigger"]) for e in events] == [False, False, False, True, True, True, True]
           and [eventlist.line_of(e) for e in events] == eventlist.lines_in(THINGS),
           f"a thing's own sequence: two clicks, four events on things, the lines written back as read: {eventlist.clicks(events)} {problems}")


def validator(s):
    """The validator: a line that does not read, a thing the slide lacks, a list without hidden, a fragment beside a list."""
    bad = LIST.replace("<p>click: zoom #box</p>", "<p>click: zoom #nothing</p>\n    <p>click show #a</p>").replace(' hidden>', '>').replace('<div class="el el-text" id="c">', '<div class="el el-text fragment" id="c">')
    path = os.path.join(s.scratch, "bad-slide", "slide.html")  # (the folder is the slide's id, format 2.0)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(os.path.join(os.path.dirname(path), "tone.wav"), "wb") as f:
        f.write(tone(0.1))
    with open(path, "w", encoding="utf-8") as f:
        f.write(bad.replace("{id}", "bad-slide"))
    found = fixture._format.Findings(s.scratch)
    fixture._format.check_slide(found, path, {"plain"}, {})
    texts = [f["text"] for f in found.items]
    expect(any("names #nothing" in t for t in texts) and any("does not read" in t for t in texts) and any("without hidden" in t for t in texts)
           and any("beside an events list" in t for t in texts), f"the validator on a wrong list: {texts}")
    good = fixture._format.Findings(s.scratch)
    with open(path, "w", encoding="utf-8") as f:
        f.write(LIST.replace("{id}", "bad-slide"))
    fixture._format.check_slide(good, path, {"plain"}, {})
    expect(not good.items, f"the validator on the list slide: {[f['text'] for f in good.items]}")


def state(page):
    return page.evaluate("""(() => { const s = document.querySelector('.reveal .slides section.present'); const of = (id) => s.querySelector('#' + id);
      const hidden = (id) => of(id) ? of(id).classList.contains('ev-hidden') : null;
      const body = s.querySelector(':scope > .slide-body'), snd = s.querySelector('audio');
      return { a: hidden('a'), b: hidden('b'), c: hidden('c'), box: hidden('box'), lit: [...s.querySelectorAll('.ev-highlight')].map((e) => e.id),
        dim: [...s.querySelectorAll('.ev-dim')].map((e) => e.id || e.localName), zoom: body ? body.style.transform : '',
        playing: snd ? !snd.paused : null, time: snd ? snd.currentTime : null, steps: s.querySelectorAll('.ev-step').length,
        f: Reveal.getIndices().f === undefined ? -1 : Reveal.getIndices().f }; })()""")


def wait(page, test, what, timeout=5000):
    try:
        page.wait_for_function(test, timeout=timeout)
        return True
    except Exception:  # noqa: BLE001 (playwright's TimeoutError)
        return expect(False, what)


def viewer(s, page, kind):
    """Presenting (?single) the list slide: each step, the triggers that come by themselves, exact undo going back."""
    loads = []
    page.on("request", lambda r: loads.append(r.url))
    s.goto("/presentations/plainonly/?single#/0", "html.deck-ready", 300, page=page)
    expect(page.evaluate("!window.SlideEvents") and not any("events.js" in u for u in loads), f"{kind}: a talk without an events list loaded theme/events.js")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(300)
    expect(page.evaluate(f"document.querySelectorAll('{ON} li.fragment.visible').length") == 1, f"{kind}: plain fragments do not step any more")
    s.goto("/presentations/ev/?single&a#/1", "html.deck-ready", 400, page=page)
    shown = page.evaluate("[...document.querySelectorAll('.reveal aside.events')].filter((a) => getComputedStyle(a).display !== 'none').length")
    expect(shown == 0, f"{kind}: {shown} events lists are drawn on their slides as text")
    st = state(page)
    expect(st["steps"] == 4 and st["a"] and st["b"] and st["c"] and st["box"] and not st["lit"] and st["f"] == -1,
           f"{kind}: the list slide's first state: {st}")
    # 1: a shown and lit; b after 0.6 s, sliding in.
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(150)
    st = state(page)
    expect(st["f"] == 0 and st["a"] is False and st["lit"] == ["a"] and st["b"], f"{kind}: step 1 at once: {st}")
    wait(page, f"!document.querySelector('{ON} #b').classList.contains('ev-hidden')", f"{kind}: 'after 0.6s: show #b' did not come by itself")
    # 2: a hidden, c grown in, the rest dimmed.
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    st = state(page)
    expect(st["a"] and st["c"] is False and "c" not in st["dim"] and {"title", "b", "box"} <= set(st["dim"]), f"{kind}: step 2: {st}")
    # 3: the sound plays; at 0.4 s b is lit; at its end the box comes.
    page.keyboard.press("ArrowRight")
    wait(page, f"document.querySelector('{ON} #b').classList.contains('ev-highlight')", f"{kind}: 'at #snd 0.4s' did not light b ({state(page)})")
    wait(page, f"!document.querySelector('{ON} #box').classList.contains('ev-hidden')", f"{kind}: 'end #snd' did not show the box ({state(page)})")
    st = state(page)
    expect(not st["playing"] and st["time"] > 1.0, f"{kind}: the sound did not play to its end: {st}")
    # 4: the zoom; a click on the title zooms back.
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(700)
    zoomed = state(page)["zoom"]
    expect("scale" in zoomed and "scale(1)" not in zoomed, f"{kind}: step 4 did not zoom: {zoomed!r}")
    page.dispatch_event(f"{ON} #title", "click")  # (zoomed in, the title is off the screen)
    page.wait_for_timeout(300)
    expect(state(page)["zoom"] == "", f"{kind}: a click on the title did not zoom back: {state(page)['zoom']!r}")
    # Back, one step at a time: the click on the title and the zoom; then the sound's end and its time, the sound at 0 and stopped.
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(300)
    st = state(page)
    expect(st["f"] == 2 and st["zoom"] == "" and st["box"] is False, f"{kind}: back from step 4: {st}")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(300)
    st = state(page)
    expect(st["f"] == 1 and st["box"] and st["lit"] == ["a"] and not st["playing"] and st["time"] < 0.05 and st["c"] is False,
           f"{kind}: back from step 3 (the sound's end, its time and its play undone): {st}")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(300)
    st = state(page)
    expect(st["f"] == 0 and st["a"] is False and st["c"] and st["dim"] == [] and st["lit"] == ["a"] and st["b"] is False, f"{kind}: back from step 2: {st}")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(300)
    st = state(page)
    expect(st["f"] == -1 and st["a"] and st["b"] and not st["lit"], f"{kind}: back from step 1: {st}")
    # A delay still waiting when the next step comes: done at once, and undone with its step.
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(150)
    st = state(page)
    expect(st["b"] is False and st["c"] is False, f"{kind}: a delay waiting was not done when the next step came: {st}")
    # The slide opening: the next slide highlights its question at once and shows the answer half a second later.
    for _ in range(3):
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(120)
    wait(page, f"document.querySelector('{ON} #q') && document.querySelector('{ON} #q').classList.contains('ev-highlight')", f"{kind}: 'open' did not run")
    wait(page, f"document.querySelector('{ON} #ans') && !document.querySelector('{ON} #ans').classList.contains('ev-hidden')", f"{kind}: 'after 0.5s' after the opening did not run")
    # Left: back on the list slide going backwards, at its last step at once; the slide left is as it was.
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(500)
    st = state(page)
    expect(st["f"] == 3 and st["box"] is False and st["c"] is False and st["a"] and set(st["lit"]) == {"a", "b"} and "scale" in st["zoom"] and not st["playing"],
           f"{kind}: the list slide reached going backwards is not at its last step: {st}")
    expect(page.evaluate("(() => { const s = [...document.querySelectorAll('.reveal .slides > section')][2]; return !!s && s.querySelector('#ans').classList.contains('ev-hidden') && !s.querySelector('#q').classList.contains('ev-highlight'); })()"),
           f"{kind}: the slide left was not put back as it was before its events")


def more(s, page, kind):
    """Part 2, presenting: a countdown, a counter and a text set (each undone going back), where an event happens, a time
    on the slide, the pointer over a thing taking the talk to its step, a slide that moves on by itself."""
    s.goto("/presentations/ev2/?single#/0", "html.deck-ready", 400, page=page)
    lines = ["at 30s: go next", "hover #map: show #legend", "open if presenter: countdown #clock 5:00", 'with if audience: set #msg "Hello, \\"you\\""',
             "after 1s: add #count -1", "click: go growing-epee", "at #snd 2.5s: zoom #box"]
    again = page.evaluate("(lines) => lines.map((l) => SlideEvents.lineOf(SlideEvents.parseLine(l)))", lines)
    expect(again == lines, f"{kind}: theme/events.js does not write the part-2 lines back as read: {again}")
    of = lambda: page.evaluate(f"""(() => {{ const s = document.querySelector('{ON}'), t = (id) => s.querySelector('#' + id);
      return {{ clock: t('clock').textContent, count: t('count').textContent, msg: t('msg').textContent, note: t('note').classList.contains('ev-hidden'),
        aud: t('aud').classList.contains('ev-hidden'), lit: [...s.querySelectorAll('.ev-highlight')].map((e) => e.id), over: !!t('clock').querySelector('.ev-over'),
        steps: s.querySelectorAll('.ev-step').length, f: Reveal.getIndices().f === undefined ? -1 : Reveal.getIndices().f, h: Reveal.getIndices().h }}; }})()""")  # noqa: E731
    st = of()
    expect(st["steps"] == 1 and st["note"] and st["aud"] is False and st["count"] == "Votes: 3" and st["msg"] == "Before" and st["clock"] in ("0:03", "0:02"),
           f"{kind}: the part-2 slide opened (a hover not a step; only the audience's shown; the countdown from 0:03): {st}")
    wait(page, f"document.querySelector('{ON} #t2').classList.contains('ev-highlight')", f"{kind}: 'at 1s' did not come ({of()})")
    wait(page, f"document.querySelector('{ON} #clock').textContent === '0:00' && document.querySelector('{ON} #clock .ev-over')",
         f"{kind}: the countdown did not reach 0:00 ({of()})")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    st = of()
    expect(st["f"] == 0 and st["count"] == "Votes: 5" and st["msg"] == "After", f"{kind}: the click added 2 and set the text: {st}")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(200)
    st = of()
    expect(st["f"] == -1 and st["count"] == "Votes: 3" and st["msg"] == "Before", f"{kind}: going back did not put the counter and the text back: {st}")
    page.mouse.move(5, 5)
    page.hover(f"{ON} #hov")
    wait(page, f"document.querySelector('{ON} #hov').classList.contains('ev-highlight')", f"{kind}: the pointer over the thing did not do its event ({of()})")
    st = of()
    expect(st["f"] == -1 and st["count"] == "Votes: 3", f"{kind}: the pointer over a thing took the steps on (it is apart from them): {st}")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    expect(of()["count"] == "Votes: 5" and of()["f"] == 0, f"{kind}: the press after the hover is not the slide's first click: {of()}")
    page.keyboard.press("ArrowRight")
    wait(page, "Reveal.getIndices().h === 1", f"{kind}: did not reach the slide that moves on")
    wait(page, "Reveal.getIndices().h === 2", f"{kind}: 'at 1s: go next' did not move the talk on by itself", timeout=4000)


def things(s, page, kind):
    """A thing's own sequence (Benjamin, 2026-12-08), presenting: a click on a thing and the pointer over it do the next of
    that thing's events each time, in the list's order, and never take the steps on; a press then goes on with the clicks
    where they were; going back undoes the step and what came after it, and the thing's events come again in their turn."""
    s.goto("/presentations/ev3/?single#/1", "html.deck-ready", 400, page=page)
    of = lambda: page.evaluate(f"""(() => {{ const s = document.querySelector('{ON}'), hid = (id) => s.querySelector('#' + id).classList.contains('ev-hidden');
      return {{ s1: hid('s1'), s2: hid('s2'), a: hid('ansa'), b: hid('ansb'), late: hid('late'), lit: [...s.querySelectorAll('.ev-highlight')].map((e) => e.id).sort(),
        steps: s.querySelectorAll('.ev-step').length, f: Reveal.getIndices().f === undefined ? -1 : Reveal.getIndices().f, h: Reveal.getIndices().h }}; }})()""")  # noqa: E731
    want = lambda st, **parts: all(st[k] == v for k, v in parts.items())  # noqa: E731
    st = of()
    expect(want(st, s1=True, s2=True, a=True, b=True, lit=[], steps=2, f=-1, h=1), f"{kind}: the things slide opened (two steps; the answers hidden): {st}")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    expect(want(of(), s1=False, s2=True, f=0), f"{kind}: the first press: {of()}")
    # Midway: the pointer over the line twice, the button clicked three times; the steps stay at 1.
    for n, lit in ((1, ["hv"]), (2, ["hv", "s1"])):
        page.mouse.move(5, 5)
        page.hover(f"{ON} #hv")
        wait(page, f"document.querySelectorAll('{ON} .ev-highlight').length === {n}", f"{kind}: the pointer over the line, time {n}, did not do its next event ({of()})")
        expect(want(of(), lit=lit, f=0, s2=True), f"{kind}: the pointer over the line, time {n}: {of()}")
    page.click(f"{ON} #btn")
    page.wait_for_timeout(200)
    expect(want(of(), a=False, b=True, f=0, s2=True), f"{kind}: the first click on the button showed its first answer only: {of()}")
    page.click(f"{ON} #btn")
    page.wait_for_timeout(200)
    page.click(f"{ON} #btn")
    page.wait_for_timeout(200)
    expect(want(of(), a=False, b=False, f=0, s2=True), f"{kind}: the second click on the button showed the second answer, the third nothing more: {of()}")
    # → goes on with the clicks where they were; ← undoes exactly.
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    expect(want(of(), s1=False, s2=False, a=False, b=False, lit=["hv", "s1"], f=1, h=1), f"{kind}: the press after them is the slide's second click: {of()}")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(200)
    expect(want(of(), s1=False, s2=True, a=False, b=False, lit=["hv", "s1"], f=0), f"{kind}: back one: the second click undone, what came before it kept: {of()}")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(200)
    expect(want(of(), s1=True, s2=True, a=True, b=True, lit=[], f=-1, h=1), f"{kind}: back again: the first click undone and what the things did after it: {of()}")
    page.click(f"{ON} #btn")
    page.wait_for_timeout(200)
    expect(want(of(), a=False, b=True, f=-1), f"{kind}: undone, the button's sequence starts again at its first answer: {of()}")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    expect(want(of(), s1=False, a=False, f=0), f"{kind}: a press after the button: the first click, the answer kept: {of()}")
    # Back over a thing's event done while the step's delay still waited: the slide as it was before the step, the delay
    # gone with it; forward again is the step as it first came (the delay waits again, the thing's event not done).
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(200)
    before = of()
    page.keyboard.press("ArrowRight")
    page.click(f"{ON} #btn")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(200)
    expect(want(of(), s1=True, late=True, a=False, b=True, f=-1), f"{kind}: back over the button's event and a delay still waiting: as before the step: {of()}")
    page.wait_for_timeout(1800)
    expect(of() == before, f"{kind}: back over them, the delay did not come after all: {of()} where {before}")
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(200)
    first = of()
    expect(want(first, s1=False, late=True, b=True, f=0), f"{kind}: forward again: the step, its delay waiting, the button's event not done: {first}")
    page.wait_for_timeout(1800)
    expect(want(of(), s1=False, late=False, b=True, f=0), f"{kind}: forward again: the delay came in its time: {of()}")


def presenter(s, page):
    """The Presenter view: an event only for it shown there, one only for the audience not; the Teleprompter's
    "[step auto]" cue, filled, apart from "▸ click", does the click as it scrolls past; the audience's window moving on by
    itself, the Presenter view following it."""
    fixture.prefer(s.work, {"presenter.teleprompter": True, "presenter.teleprompter.wpm": 300})
    s.goto("/presentations/ev2/?present#/0", ".pv-count", 1500, page=page)
    frames = [f for f in page.frames if f != page.main_frame and "relay" in f.url]
    if not expect(frames, "the Presenter view has no preview of the current slide"):
        return
    frame = frames[0]
    st = frame.evaluate(f"(() => {{ const s = document.querySelector('{ON}'); return [s.querySelector('#note').classList.contains('ev-hidden'), s.querySelector('#aud').classList.contains('ev-hidden')]; }})()")
    expect(st == [False, True], f"the Presenter view shows what is only for it and not what is only for the audience: {st}")
    page.wait_for_selector(".pv-notes .tp-step.tp-auto")
    look = page.evaluate("[getComputedStyle(document.querySelector('.pv-notes .tp-auto'), '::before').content, getComputedStyle(document.querySelector('.pv-notes .tp-auto'), '::before').borderStyle]")
    expect(look[0] == '"⚡ auto"' and look[1] != "dashed", f"the '[step auto]' cue is not a filled '⚡ auto', apart from '▸ click': {look}")
    try:
        frame.wait_for_function("Reveal.getIndices().f === 0", timeout=12000)
        ok = True
    except Exception:  # noqa: BLE001 (playwright's TimeoutError)
        ok = False
    expect(ok, f"the Teleprompter's '[step auto]' did not do the click: {page.evaluate('SlideTeleprompter.state().autos')}")
    # The audience's window moving on by itself ("at 1s: go next"): the Presenter view follows it.
    frame.evaluate("Reveal.slide(1)")
    page.wait_for_timeout(300)
    audience = page.context.new_page()
    audience.goto(f"{s.base}/presentations/ev2/?audience#/1")
    audience.wait_for_selector("html.deck-ready")
    try:
        audience.wait_for_function("Reveal.getIndices().h === 2", timeout=6000)
        frame.wait_for_function("Reveal.getIndices().h === 2", timeout=6000)
        ok = True
    except Exception:  # noqa: BLE001 (playwright's TimeoutError)
        ok = False
    expect(ok, f"the Presenter view did not follow the audience's window moving on by itself: audience at {audience.evaluate('Reveal.getIndices()')}, "
               f"the Presenter view at {frame.evaluate('Reveal.getIndices()')}")
    audience.close()
    fixture.prefer(s.work, {})


def presenter_things(s, page):
    """A thing's events in step between the audience's window and the slide the speaker steers in the Presenter view, as
    the steps are: done in either, done in both; a step gone back undoes them in both."""
    s.goto("/presentations/ev3/?present#/1", ".pv-count", 1500, page=page)
    frames = [f for f in page.frames if f != page.main_frame and "relay" in f.url]
    if not expect(frames, "the Presenter view (things) has no preview of the current slide"):
        return
    frame = frames[0]
    audience = page.context.new_page()
    audience.goto(f"{s.base}/presentations/ev3/?audience#/1")
    audience.wait_for_selector("html.deck-ready")
    audience.wait_for_timeout(500)
    shown = f"(() => {{ const s = document.querySelector('{ON}'); return ['ansa', 'ansb'].map((id) => !s.querySelector('#' + id).classList.contains('ev-hidden')).concat([s.querySelector('#hv').classList.contains('ev-highlight')]); }})()"

    def both(want, what):
        try:
            for one in (audience, frame):
                one.wait_for_function(f"JSON.stringify({shown}) === '{json.dumps(want, separators=(',', ':'))}'", timeout=4000)
            ok = True
        except Exception:  # noqa: BLE001 (playwright's TimeoutError)
            ok = False
        return expect(ok, f"{what}: the audience's window {audience.evaluate(shown)}, the Presenter view {frame.evaluate(shown)}, wanted {want}")

    both([False, False, False], "the things slide in both windows, nothing done")
    audience.click(f"{ON} #btn")
    both([True, False, False], "a click on the button in the audience's window: its first answer in both")
    frame.click(f"{ON} #btn")
    both([True, True, False], "a click on the button in the Presenter view: its second answer in both")
    frame.evaluate("Reveal.prev()")  # (the slide before: everything undone in both)
    frame.evaluate("Reveal.next()")
    both([False, False, False], "away and back: nothing done in either")
    frame.evaluate("Reveal.next()")
    audience.wait_for_function("Reveal.getIndices().f === 0", timeout=4000)
    # (In the Presenter view the pointer passing over a thing does nothing; a click on it does its next event, even one
    # written as the pointer over it.)
    frame.hover(f"{ON} #hv")
    page.wait_for_timeout(600)
    both([False, False, False], "the pointer passing over the line in the Presenter view: nothing in either window")
    frame.click(f"{ON} #hv")
    both([False, False, True], "a click on the line in the Presenter view (its event written as the pointer over it), after a step: lit in both")
    audience.click(f"{ON} #btn")
    both([True, False, True], "then the button in the audience's window: its first answer in both")
    frame.evaluate("Reveal.prev()")
    both([False, False, False], "the step gone back in the Presenter view: the things' events after it undone in both")
    audience.click(f"{ON} #btn")
    both([True, False, False], "the button again: its sequence from its first answer, in both")
    audience.close()


def modes(s, page, kind):
    """Read and a picture of the slide as it ends: its last state; a thumbnail: its first; the Presenter view's preview."""
    s.goto("/presentations/ev/?read#/1", "html.deck-ready", 600, page=page)
    st = page.evaluate("""(() => { const s = [...document.querySelectorAll('.reveal .slides section')].find((x) => x.querySelector('#box'));
      return s && { a: s.querySelector('#a').classList.contains('ev-hidden'), c: s.querySelector('#c').classList.contains('ev-hidden'),
        box: s.querySelector('#box').classList.contains('ev-hidden'), zoom: s.querySelector('.slide-body').style.transform }; })()""")
    expect(st == {"a": True, "c": False, "box": False, "zoom": ""}, f"{kind}: Read does not show the last state: {st}")
    s.goto("/presentations/ev/?thumb=2", "html.deck-ready", 300, page=page)
    expect(page.evaluate(f"document.querySelector('{ON} #a').classList.contains('ev-hidden') && document.querySelector('{ON} #c').classList.contains('ev-hidden')"),
           f"{kind}: a thumbnail does not show the first state")
    s.goto("/presentations/ev/?thumb=2&final=1", "html.deck-ready", 300, page=page)
    expect(page.evaluate(f"!document.querySelector('{ON} #box').classList.contains('ev-hidden') && document.querySelector('{ON} #a').classList.contains('ev-hidden')"),
           f"{kind}: the picture of the slide as it ends does not show its last state")
    if kind != s.kind:
        return
    # The Presenter view: its count of steps, and its preview at each step at once.
    s.goto("/presentations/ev/?present#/1", ".pv-count", 1500, page=page)
    frames = [f for f in page.frames if f != page.main_frame and "relay" in f.url]
    if expect(frames, f"{kind}: the Presenter view has no preview of the current slide"):
        frame = frames[0]
        frame.evaluate("Reveal.next()")
        page.wait_for_timeout(300)
        st = frame.evaluate(f"(() => {{ const s = document.querySelector('{ON}'); return [s.querySelector('#a').classList.contains('ev-hidden'), s.querySelector('#b').classList.contains('ev-hidden')]; }})()")
        expect(st == [False, False], f"{kind}: the Presenter view's preview does not show step 1 whole at once: {st}")


def panel(s, page, kind):
    """The editor's Events panel: a slide opened, its rows selected and previewed, saved unchanged byte for byte; the rows
    as sentences, numbered by click; a trigger and an effect changed, an action added by pointing at a thing, a row moved,
    each one step of Ctrl+Z; Esc one layer at a time; the list written valid; a slide of plain clicks kept as fragments."""
    text = lambda: page.evaluate("SlideEditor.internal.text()")  # noqa: E731
    rows = page.locator(".sp-panel .bo-row")
    files = {name: os.path.join(s.work, "slides", "ev", name, "slide.html") for name in ("stepped", "list")}
    was = {name: fixture.read(path) for name, path in files.items()}

    def open_slide(name):
        s.goto(f"/editor/?talk=ev&slide={fixture.deck.key_of('ev/' + name)}", "html.deck-ready.editing", 500, page=page)
        page.evaluate("SlideBuilds.open()")
        page.wait_for_selector(".sp-panel .bo-row")
        wait(page, "!!window.SlideEvents", f"{kind}: the editor did not load theme/events.js")
        shown = page.evaluate("[...document.querySelectorAll('.reveal aside.events')].filter((a) => getComputedStyle(a).display !== 'none').length")
        expect(shown == 0, f"{kind}: the editor draws {shown} events lists on the slide as text")

    def select(k):
        rows.nth(k).click(position={"x": 6, "y": 8})
        return wait(page, f"!!document.querySelector(\".sp-panel .bo-row.on[data-k='{k}']\")", f"{kind}: a click on row {k} did not select it")

    def pick(k, part, item, j=0):
        select(k)
        (rows.nth(k).locator(".bo-act").nth(j) if part == "act" else rows.nth(k).locator(f".bo-{part}")).click()
        page.locator(f".tb-menu [data-item='{item}']").click()

    def lines():
        t = text()
        start = t.find('<aside class="events" hidden>')
        return [x.strip()[3:-4] for x in t[start:t.find("</aside>", start)].splitlines()[1:] if x.strip().startswith("<p>")] if start >= 0 else []

    def saved(name, what):
        page.evaluate("SlideEditor.save()")
        page.wait_for_timeout(700)
        expect(fixture.read(files[name]) == was[name], f"{kind}: {what}: the file changed: {fixture.read(files[name])!r}")

    hidden = lambda sel: page.evaluate(f"[...document.querySelectorAll('.reveal section.present {sel}')].map((e) => e.classList.contains('ev-hidden'))")  # noqa: E731
    # ---- a slide of fragments: a row previewed, Esc; an effect makes the list, Ctrl+Z takes it back; saved, the same bytes
    open_slide("stepped")
    expect(text() == was["stepped"], f"{kind}: the editor's text of the plain slide is not its file")
    expect(rows.count() == 2 and page.locator(".sp-panel .bo-num").all_inner_texts() == ["1", "2"] and rows.nth(0).locator(".bo-when").inner_text() == "On a click",
           f"{kind}: the plain slide's rows: {rows.all_inner_texts()}")
    select(0)
    expect(hidden("li") == [False, False, True], f"{kind}: the preview after row 1 is not the slide after its click: {hidden('li')}")
    page.keyboard.press("Escape")
    wait(page, "!document.querySelector('.sp-panel .bo-row.on') && !document.querySelector('.reveal section.present .ev-hidden')", f"{kind}: Esc did not take the row and its preview off")
    pick(0, "act", "effect-grow")
    wait(page, "SlideEditor.internal.text().includes('<aside class=\"events\" hidden>')", f"{kind}: an effect did not make an events list")
    got = lines()
    expect(len(got) == 2 and got[0].endswith(" grow") and got[0].startswith("click: show #") and 'class="fragment"' not in text(), f"{kind}: the list made: {got} {text()!r}")
    path = os.path.join(s.scratch, re.search(r'<section id="([^"]+)"', text()).group(1), "slide.html")  # (the folder is the id)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text())
    found = fixture._format.Findings(s.scratch)
    fixture._format.check_slide(found, path, {"plain"}, {})
    expect(not found.items, f"{kind}: the list the panel wrote is not valid: {[x['text'] for x in found.items]}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    wait(page, f"SlideEditor.internal.text() === {was['stepped']!r}", f"{kind}: Ctrl+Z did not put the fragments back as they were: {text()!r}")
    saved("stepped", "the plain slide opened, previewed and saved")

    # ---- the list slide: its rows; a row's preview; saved unchanged
    open_slide("list")
    expect(text() == was["list"], f"{kind}: the editor's text of the list slide is not its file")
    nums = page.locator(".sp-panel .bo-num").all_inner_texts()
    expect(rows.count() == 8 and nums == ["1", "", "2", "3", "", "", "4", ""], f"{kind}: the list slide's rows and numbers: {nums}")
    said = rows.nth(1).inner_text()
    expect("After the last one, 0.6s" in said and "Show “Beta”, slide in" in said, f"{kind}: a row is not a sentence: {said!r}")
    expect(page.locator(".bo-badges .bo-badge").count() >= 4, f"{kind}: the click numbers are not by the things: {page.locator('.bo-badges .bo-badge').count()}")
    select(2)
    st = page.evaluate("(() => { const s = document.querySelector('.reveal section.present'), of = (id) => s.querySelector('#' + id); return [of('a').classList.contains('ev-hidden'), of('c').classList.contains('ev-hidden'), of('b').classList.contains('ev-dim'), of('a').classList.contains('ev-highlight')]; })()")
    expect(st == [True, False, True, True], f"{kind}: the preview after row 3 (a hidden, c shown, the rest dimmed, a still lit): {st}")
    expect("ev-" not in text(), f"{kind}: the preview reached the file")
    page.keyboard.press("Escape")
    saved("list", "the list slide opened, previewed and saved")

    # ---- a trigger changed: its event and the one following it go below the clicks; one Ctrl+Z
    pick(0, "when", "open")
    wait(page, "SlideEditor.internal.text().includes('<p>open: show #a, highlight #a</p>')", f"{kind}: 'When the slide opens' was not written")
    expect(lines() == ["click: hide #a, show #c grow, dim-rest #c", "click: play #snd", "click: zoom #box", "open: show #a, highlight #a", "after 0.6s: show #b slide",
                       "at #snd 0.4s: highlight #b", "end #snd: show #box none", "click #title: zoom back"], f"{kind}: the events after the trigger changed: {lines()}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    wait(page, f"SlideEditor.internal.text() === {was['list']!r}", f"{kind}: Ctrl+Z did not undo the trigger")
    # ---- an action added by pointing at a thing; Esc: the pointing first, then the row
    pick(0, "plus", "hide")
    expect(page.evaluate("document.documentElement.classList.contains('edit-bo-pointing')"), f"{kind}: Hide did not ask to point at a thing")
    page.click(".reveal section.present #c")
    wait(page, "SlideEditor.internal.text().includes('<p>click: show #a, highlight #a, hide #c</p>')", f"{kind}: the action pointed at was not added: {lines()[:1]}")
    expect(page.locator(".sp-panel .bo-row.on[data-k='0']").count() == 1, f"{kind}: the row did not stay selected after its new action")
    rows.nth(0).locator(".bo-plus").click()
    page.locator(".tb-menu [data-item='highlight']").click()
    page.keyboard.press("Escape")
    expect(not page.evaluate("document.documentElement.classList.contains('edit-bo-pointing')") and page.locator(".sp-panel .bo-row.on").count() == 1,
           f"{kind}: the first Esc did not stop the pointing alone")
    page.keyboard.press("Escape")
    wait(page, "!document.querySelector('.sp-panel .bo-row.on')", f"{kind}: the second Esc did not take the row off")
    page.keyboard.press("Control+z")
    wait(page, f"SlideEditor.internal.text() === {was['list']!r}", f"{kind}: Ctrl+Z did not take the added action back")
    # ---- "On a click on…": the thing pointed at
    pick(3, "when", "click-on")
    page.click(".reveal section.present #title")
    wait(page, "SlideEditor.internal.text().includes('<p>click #title: play #snd</p>')", f"{kind}: 'On a click on…' was not written: {lines()}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    wait(page, f"SlideEditor.internal.text() === {was['list']!r}", f"{kind}: Ctrl+Z after 'On a click on…'")
    # ---- a row moved with Ctrl+↑
    rows.nth(2).focus()
    page.keyboard.press("Control+ArrowUp")
    wait(page, "SlideEditor.internal.text().indexOf('<p>click: hide #a') < SlideEditor.internal.text().indexOf('<p>after 0.6s')", f"{kind}: Ctrl+↑ did not move the row: {lines()}")
    page.keyboard.press("Control+z")
    wait(page, f"SlideEditor.internal.text() === {was['list']!r}", f"{kind}: Ctrl+Z after moving a row")
    # ---- the SOON entries are there, stamped, never greyed
    select(0)
    rows.nth(0).locator(".bo-when").click()
    soon = page.locator(".tb-menu button.soon")
    expect(soon.count() == 2 and page.locator(".tb-menu button.soon:disabled").count() == 0, f"{kind}: the trigger menu's SOON entries: {soon.all_inner_texts()}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    # ---- part 2: only in the Presenter view; the pointer over a thing; a countdown, its time asked
    pick(0, "act", "presenter-only")
    wait(page, "SlideEditor.internal.text().includes('<p>click if presenter: show #a, highlight #a</p>')", f"{kind}: 'Only in the Presenter view' was not written: {lines()[:1]}")
    expect("only in the Presenter view" in rows.nth(0).locator(".bo-when").inner_text(), f"{kind}: the row does not say where: {rows.nth(0).inner_text()!r}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    wait(page, f"SlideEditor.internal.text() === {was['list']!r}", f"{kind}: Ctrl+Z after 'Only in the Presenter view'")
    pick(0, "when", "hover")
    # (a mouse click on its middle: in 2.0 a text is as wide as its words, so the Manual/Auto badge of the thing selected
    # above it lies over it; pointing looks through the editor's frames and badge to the thing under them)
    b = page.locator(".reveal section.present #b").bounding_box()
    page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    wait(page, "SlideEditor.internal.text().includes('<p>hover #b: show #a, highlight #a</p>')", f"{kind}: 'When the pointer is over…' was not written: {lines()}")
    # (apart from the clicks: below them with the click on the title, under a line of their own, without a number)
    expect(lines()[-3:] == ["hover #b: show #a, highlight #a", "after 0.6s: show #b slide", "click #title: zoom back"]
           and page.locator(".sp-panel .bo-num").all_inner_texts() == ["1", "2", "3", "", "", "", "", ""]
           and page.locator(".sp-panel .bo-apart").count() == 1 and "apart from the clicks" in page.locator(".sp-panel .bo-apart").inner_text()
           and page.locator(".sp-panel .bo-list > li").nth(5).get_attribute("class") == "bo-apart"
           and rows.nth(5).locator(".bo-when").inner_text() == "When the pointer is over “Beta”" and rows.nth(7).locator(".bo-when").inner_text() == "When “Events” is clicked",
           f"{kind}: the events on things, apart and unnumbered: {lines()} {page.locator('.sp-panel .bo-num').all_inner_texts()} {rows.all_inner_texts()}")
    path = os.path.join(s.scratch, re.search(r'<section id="([^"]+)"', text()).group(1), "slide.html")  # (the folder is the id)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(os.path.join(os.path.dirname(path), "tone.wav"), "wb") as f:
        f.write(tone(0.1))
    with open(path, "w", encoding="utf-8") as f:
        f.write(text())
    found = fixture._format.Findings(s.scratch)
    fixture._format.check_slide(found, path, {"plain"}, {})
    os.remove(os.path.join(os.path.dirname(path), "tone.wav"))
    expect(not found.items, f"{kind}: the list with a hover is not valid: {[x['text'] for x in found.items]}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    wait(page, f"SlideEditor.internal.text() === {was['list']!r}", f"{kind}: Ctrl+Z after the hover")
    pick(0, "plus", "countdown")
    page.click(".reveal section.present #c")
    page.wait_for_selector("dialog[open] input")
    page.fill("dialog[open] input", "1:30")
    page.keyboard.press("Enter")
    wait(page, "SlideEditor.internal.text().includes('<p>click: show #a, highlight #a, countdown #c 1:30</p>')", f"{kind}: the countdown was not written: {lines()[:1]}")
    expect("Count down 1:30 in “Gamma”" in rows.nth(0).inner_text(), f"{kind}: the countdown's label: {rows.nth(0).inner_text()!r}")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    wait(page, f"SlideEditor.internal.text() === {was['list']!r}", f"{kind}: Ctrl+Z after the countdown")
    for name, path in files.items():
        with open(path, "w", encoding="utf-8") as f:
            f.write(was[name])


def exported(s):
    """./slide export: the player inside the file of a talk with a list, not inside one without."""
    sizes = {}
    for talk in ("ev", "plainonly"):
        out = os.path.join(s.scratch, f"{talk}.html")
        done = subprocess.run([sys.executable, "-B", os.path.join(fixture.deck.ROOT, "app", "backend", "deck.py"), "export", talk, "--out", out, "--no-copy", "--no-posters", "--no-thumbs"],
                              capture_output=True, text=True, timeout=300, env={**os.environ, "SLIDE_DECK_HOME": s.work})
        page = fixture.read(out) if os.path.isfile(out) else ""
        sizes[talk] = "window.SlideEvents = " in page
        expect(done.returncode == 0, f"export {talk}: {done.stdout[-300:]} {done.stderr[-300:]}")
    expect(sizes == {"ev": True, "plainonly": False}, f"the export holds the events player where: {sizes}")


def main():
    fixture.options()
    s = fixture.session(slides=SLIDES, talks=TALKS, setup=setup)
    file_form()
    validator(s)
    for kind in fixture.BOTH:
        page = s.page if kind == s.kind else s.new_page(kind=kind)
        viewer(s, page, kind)
        more(s, page, kind)
        things(s, page, kind)
        modes(s, page, kind)
        panel(s, page, kind)
        if kind == s.kind:
            presenter(s, page)  # (in the suite, the first browser's page is gone once the other's is made)
            presenter_things(s, page)
    exported(s)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
