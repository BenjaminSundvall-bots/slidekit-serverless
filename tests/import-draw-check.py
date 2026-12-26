#!/usr/bin/env python3
"""An imported PowerPoint file drawn where PowerPoint drew it: tests/pptx_samples.py's three files (Robot fights,
Things: tables, shapes, a connector, a cropped picture, media and clicks, and Copied: text boxes only, titles taken into
the layout's areas) imported into the check's copy of the library
(app/convert: pptx_in, then deck_out), each slide opened in the viewer in Chromium and Firefox. Every thing placed by
hand is drawn, not empty, at PowerPoint's place scaled to the slide (within a few px): text, shapes with their outline
filling the box and their words inside it, a connector's two ends and its arrowhead at the right one, a table, pictures,
a video and a sound player, a linked video's link; a cropped picture shows only the part kept (its pixels); the steps
appear in PowerPoint's click order; the placeholders' text and pictures stand in the layout's areas, in the theme's
fonts. The editor opens every imported slide with its text as in the file, and Ctrl+S leaves the file unchanged.

usage: import-draw-check.py [--shots DIR] [--browser chromium|firefox]
"""
import os
import re
import struct
import sys
import zlib

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import pptx_samples  # noqa: E402
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
from convert import deck_out, pptx_in  # noqa: E402
from convert.model import on_thing as model_on_thing  # noqa: E402

NEAR = 3  # px of the slide
LINES = ("line", "arrow-line", "arrow-both", "elbow")
GREEN, RED, BLUE = (40, 170, 60), (200, 30, 30), (30, 30, 200)


def stripes(columns, height=4):
    """A PNG of these colours, one a column."""
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)  # noqa: E731
    rows = b"".join(b"\x00" + b"".join(bytes(c) for c in columns) for _ in range(height))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", len(columns), height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


# Green on the left tenth and blue on the right fifth: PowerPoint's crop (l 10 %, r 20 %) leaves only the red.
CUT = stripes([GREEN] * 10 + [RED] * 70 + [BLUE] * 20)


def pixel(page, x, y):
    """The colour of one pixel of the page (a 1 × 1 screenshot; its one row is the pixel whatever its filter)."""
    data, at, idat = page.screenshot(clip={"x": x, "y": y, "width": 1, "height": 1}), 8, b""
    while at < len(data):
        size, kind = struct.unpack(">I4s", data[at:at + 8])
        idat += data[at + 8:at + 8 + size] if kind == b"IDAT" else b""
        at += 12 + size
    return tuple(zlib.decompress(idat)[1:4])


def imported(work, made):
    """Both files written beside the copy and imported into it: made[name] = (model, scale, dx, dy, [slide ids], {id: folder})."""
    for label, maker in (("robots", pptx_samples.robots), ("things", lambda path: pptx_samples.things(path, picture=CUT)), ("copied", pptx_samples.copied),
                         ("triggers", pptx_samples.triggers)):
        path = os.path.join(os.path.dirname(work), f"{label}.pptx")
        maker(path)
        model = pptx_in.read(path)
        name, _ = deck_out.write(pptx_in.read(path), label)
        talk = deck.load(name)  # (its outline by the slides' paths)
        id_in = lambda path: re.search(r'<section id="([^"]+)"', fixture.read(os.path.join(work, "slides", path))).group(1)  # noqa: E731
        ids = [id_in(item["slide"]) for s in talk["outline"] for item in s.get("items", [s])]
        folders = {id_in(f"{name}/{f}/slide.html"): f for f in os.listdir(os.path.join(work, "slides", name))}
        _, wide, high = deck.slide_size(talk.get("size"))  # (the presentation's size, as deck_out wrote it)
        scale = min(wide / model.width, high / model.height)
        made[name] = (model, scale, (wide - model.width * scale) / 2, (high - model.height * scale) / 2, ids, folders)
    HEADINGS.update({name: deck_out.areas.title_of(data) for name, data in deck_out.areas.load_layouts(work).items()})
    SLOTS.update({name: {s["name"]: (s["x"], s["y"], s["w"], s["h"]) for s in data.get("slots") or []} for name, data in deck_out.areas.load_layouts(work).items()})


HEADINGS = {}  # {layout: the area its heading goes to}
SLOTS = {}  # {layout: {area: its box}}, the library's layouts


# Every thing on the slide with this id: its box in slide px, its area's, its fonts; a shape's outline and words; the
# theme's two fonts. (k is the page's px for one of the slide's, at the presentation's size.)
MEASURE = """(id) => {
  const s = document.querySelector(`.reveal .slides section[data-slide-id="${id}"]`), r = s.getBoundingClientRect(), k = r.width / s.offsetWidth;
  const box = (e) => { const b = e.getBoundingClientRect(); return [(b.left - r.left) / k, (b.top - r.top) / k, b.width / k, b.height / k]; };
  // A part of a shape by its geometry alone (Firefox's client box takes the stroke in), through the svg's viewBox.
  const inner = (svg, part) => { const b = part.getBBox(), v = svg.viewBox.baseVal, o = box(svg), sx = v && v.width ? o[2] / v.width : 1, sy = v && v.height ? o[3] / v.height : 1;
    return [o[0] + (b.x - (v ? v.x : 0)) * sx, o[1] + (b.y - (v ? v.y : 0)) * sy, b.width * sx, b.height * sy]; };
  // A cropped picture drawn with clip-path and a transform (Firefox): the box of the part shown, the transform's undone.
  const shown = (e) => { if (!e.dataset.deckCrop) return box(e); const t = e.style.transform; e.style.transform = "none"; const b = box(e); e.style.transform = t; return b; };
  const norm = (f) => (f || "").replace(/["'\\s]/g, "");
  const css = getComputedStyle(s), font = (v) => norm(css.getPropertyValue(v));
  const items = [];
  for (const w of s.querySelectorAll(":scope > .slide-body > :not(.el-group), :scope > .slide-body > [data-area] > *, :scope > .slide-body > .el-group > *")) {  // (a group's members each)
    if (w.localName === "aside" || w.hasAttribute("data-area")) continue;
    // (format 2.0: its place, size and step on the wrapper; what it is, a shape's parts, on the element it holds alone)
    const e = w.classList.contains("el") && !w.classList.contains("el-group") && w.children.length === 1 ? w.firstElementChild : w;
    const area = w.parentElement.closest("[data-area]"), g = e.querySelector(":scope > .geom"), label = e.querySelector(":scope > .label"), head = e.querySelector(":scope > .head");
    const texts = [e, ...e.querySelectorAll("*")].filter((n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && !n.closest("svg, code"));
    items.push({ tag: e.localName, text: w.textContent.replace(/\\s+/g, ""), box: shown(w), area: w.dataset.inArea || area && area.getAttribute("data-area"),
      hand: /position:\\s*absolute/.test(w.getAttribute("style") || ""), fragment: w.classList.contains("fragment"), visible: w.classList.contains("visible"),
      shape: e.getAttribute("data-shape"), geom: g && inner(e, g), line: g && g.localName === "polyline", label: label && inner(e, label), words: label ? label.textContent.replace(/\\s+/g, "") : "",
      head: head && inner(e, head), fonts: [...new Set(texts.map((n) => norm(getComputedStyle(n).fontFamily)))] });
  }
  return { classes: [...s.classList], fonts: { heading: font("--font-heading") || font("--font"), body: font("--font-body") || font("--font") }, page: [r.left, r.top, k], items };
}"""


def words(box):
    return "".join(r.text for p in box.paragraphs for r in p.runs).replace(" ", "").replace("\n", "").replace("\t", "")


def near(a, b, by=NEAR):
    return all(abs(x - y) <= by for x, y in zip(a, b))


def inside(a, b, by=2):
    return a[0] >= b[0] - by and a[1] >= b[1] - by and a[0] + a[2] <= b[0] + b[2] + by and a[1] + a[3] <= b[1] + b[3] + by


def nearest(items, want, test):
    """The drawn thing that passes the test nearest the place wanted."""
    found = [i for i in items if test(i)]
    return min(found, key=lambda i: abs(i["box"][0] - want[0]) + abs(i["box"][1] - want[1])) if found else None


def by_hand(where, box, got, want, page, origin):
    """One thing placed by hand: drawn, not empty, at its place; its own checks by kind."""
    items, said = got["items"], f"{where}: {box.kind} {box.shape or ''} {words(box)[:20]!r}"
    if box.kind == "line":
        a, b = [(x * want[4] + want[5], y * want[4] + want[6]) for x, y in (box.ends[:2], box.ends[2:])]
        span = [min(a[0], b[0]), min(a[1], b[1]), abs(a[0] - b[0]), abs(a[1] - b[1])]
        line = nearest(items, span, lambda i: i["shape"] in LINES and i["geom"])
        expect(line and near(line["geom"], span), f"{said}: the line is not drawn from {a} to {b}: {line and line['geom']}")
        tip = (b if box.heads in ("end", "both") else a) if box.heads else None
        if line and tip and line["head"]:
            h = line["head"]
            centre = (h[0] + h[2] / 2, h[1] + h[3] / 2)
            expect(abs(centre[0] - tip[0]) < 14 and abs(centre[1] - tip[1]) < 14, f"{said}: the arrowhead is not at {tip}: {h}")
        expect(not tip or line and line["head"], f"{said}: the arrowhead is not drawn")
        return
    test = {"picture": lambda i: i["tag"] == "img", "video": lambda i: i["tag"] == "video", "audio": lambda i: i["tag"] == "audio",
            "table": lambda i: i["tag"] == "table", "code": lambda i: i["tag"] == "pre",
            "shape": lambda i: i["tag"] == "svg" and i["shape"] not in LINES}.get(box.kind, lambda i: words(box) and words(box)[:30] in i["text"])
    if box.kind in ("video", "audio") and box.media and not box.media.data:
        test = lambda i: box.media.url.replace(" ", "") in i["text"]  # noqa: E731  (a video outside the file: its link)
    thing = nearest([i for i in items if i["hand"]], want, test)
    if not expect(thing is not None, f"{said}: not drawn by hand on the slide ({[(i['tag'], i['text'][:20]) for i in items]})"):
        return
    got_box = thing["box"]
    expect(got_box[2] > 0 and got_box[3] > (30 if box.kind == "audio" else 0), f"{said}: drawn empty (a player under 30 px): {got_box}")
    tall = box.kind in ("picture", "video", "shape") or thing["tag"] == "div" and box.fill not in ("", "none")
    wide = max(want[2], 300) if box.kind == "audio" and box.media.data else want[2]
    if box.kind in ("video", "audio") and not box.media.data:
        expect(near(got_box[:2], want[:2]), f"{said}: the link is not at {want[:2]}: {got_box}")
        return
    sized = wide >= 1  # (a frame PowerPoint gives no size, as pptx_samples' first table: its place only)
    expect(near(got_box[:3 if sized else 2], [*want[:2], wide][:3 if sized else 2]) and (not tall or not sized or near(got_box[3:4], want[3:4])),
           f"{said}: drawn at {[round(v) for v in got_box]}, PowerPoint's place {[round(v) for v in want[:4]]}")
    if box.kind == "shape":
        # (a freeform's outline is its own: inside its box, not always filling it, as a half disc)
        expect(thing["geom"] and inside(thing["geom"], got_box, 1) and (box.shape == "path" or thing["geom"][2] > got_box[2] * 0.9 and thing["geom"][3] > got_box[3] * 0.9),
               f"{said}: its outline does not fill its box {got_box}: {thing['geom']}")
        if words(box):
            expect(thing["label"] and thing["words"] == words(box) and inside(thing["label"], thing["geom"], 0),
                   f"{said}: its words are not inside it: {thing['words']!r} {thing['label']} in {thing['geom']}")
    if box.kind == "picture" and box.crop:
        x0, y0, k = got["page"]
        colours = [pixel(page, x0 + (got_box[0] + dx) * k, y0 + (got_box[1] + got_box[3] / 2) * k) for dx in (6, got_box[2] / 2, got_box[2] - 6)]
        expect(all(max(abs(c - r) for c, r in zip(colour, RED)) < 40 for colour in colours),
               f"{said}: the cropped picture shows more than its kept part (green on the left, blue on the right): {colours}")


def placeholder(where, box, got):
    """A placeholder's text or picture in its layout area, the text in the theme's fonts."""
    test = (lambda i: i["tag"] == "img") if box.kind == "picture" else (lambda i: words(box)[:30] in i["text"])
    thing = next((i for i in got["items"] if i["area"] and test(i)), None)
    said = f"{where}: the placeholder {box.role} {words(box)[:20]!r}"
    if not expect(thing is not None, f"{said} is not in a layout area: {[(i['tag'], i['area'], i['text'][:20]) for i in got['items']]}"):
        return
    layout = next((c for c in got["classes"] if c in SLOTS), "plain")
    slot = SLOTS[layout].get(thing["area"])
    expect(box.role != "title" or thing["area"] == HEADINGS[layout], f"{said} is in the area {thing['area']}, not the title's")
    # (Across, within the area's box; down, on the slide: the theme, not the layout's nominal box, sets how far down a heading stands.)
    expect(slot and inside(thing["box"], (slot[0], 0, slot[2], 720), 4), f"{said} runs out of {layout}'s area {thing['area']} {slot}: {[round(v) for v in thing['box']]}")
    font = got["fonts"]["heading" if thing["tag"] in ("h1", "h2") else "body"]
    expect(box.kind == "picture" or thing["fonts"] == [font], f"{said} is not in the theme's font {font}: {thing['fonts']}")


def steps(page, where, slide, sid):
    """Each click shows the next of PowerPoint's steps, in its order."""
    order = sorted({b.step for b in slide.boxes if b.step})
    for n in [0, *order]:
        if n:
            page.keyboard.press("ArrowRight")
            page.wait_for_timeout(350)
        shown = sorted(i["text"] for i in page.evaluate(MEASURE, sid)["items"] if i["fragment"] and i["visible"])
        wanted = sorted(words(b) for b in slide.boxes if 0 < b.step <= n)
        expect(shown == wanted, f"{where}: after {n} clicks {shown} are shown, PowerPoint's order shows {wanted}")


def event_steps(page, where, slide, sid):
    """A slide whose animations import as events (an exit, an emphasis: model.Slide.events): after each click the things
    shown are those PowerPoint shows (a thing's last show or hide up to that click; one first shown starts hidden), and a
    highlight lit on its click. Then PowerPoint's triggers: each click on a trigger shape does the next of its own events
    (its interactive sequence), the steps left where they are."""
    things = {b.id: "".join(r.text for r in (b.paragraphs[0].runs if len(b.paragraphs) == 1 else [r for p in b.paragraphs for r in p.runs])) for b in slide.boxes if b.id}
    things.update({p.id: "".join(r.text for r in p.runs) for b in slide.boxes for p in b.paragraphs if p.id})
    clicks, now, sequences = [], None, {}
    for e in slide.events:
        if e.trigger in ("with", "after") and now is not None:
            now.extend(e.actions)
        elif model_on_thing(e):
            now = list(e.actions)
            sequences.setdefault(e.thing, []).append(now)
        else:
            now = list(e.actions)
            clicks.append(now)
    first = {}
    for e in slide.events:
        for a in e.actions:
            if a.verb in ("show", "hide"):
                first.setdefault(a.thing, a.verb)
    state = {t: v == "hide" for t, v in first.items()}  # (shown before any click: what is first hidden)
    lit = set()
    probe = """([id, texts]) => { const s = document.querySelector(`section[data-slide-id="${id}"]`), norm = (t) => t.replace(/\\s/g, "");
      return texts.map((t) => { const el = [...s.querySelectorAll("p, li, div, h1, h2, h3")].find((e) => norm(e.textContent) === t);
        return el ? [!el.closest(".ev-hidden"), !!el.closest(".ev-highlight") || !!el.querySelector(".ev-highlight")] : null; }); }"""
    order = list(state)
    for n in range(len(clicks) + 1):
        if n:
            for a in clicks[n - 1]:
                if a.verb in ("show", "hide"):
                    state[a.thing] = a.verb == "show"
                elif a.verb == "highlight":
                    lit.add(a.thing)
            page.keyboard.press("ArrowRight")
            page.wait_for_timeout(700)
        got = page.evaluate(probe, [sid, [things.get(t, "").replace(" ", "") for t in order]])
        wanted = [[state[t], t in lit] for t in order]
        expect(got == wanted, f"{where}: after {n} clicks the things {[things.get(t) for t in order]} are (shown, lit) {got}, PowerPoint's events say {wanted}")
    steps = page.evaluate("Reveal.getIndices().f === undefined ? -1 : Reveal.getIndices().f")
    for on, seq in sequences.items():
        for k, acts in enumerate(seq, 1):
            for a in acts:
                if a.verb in ("show", "hide"):
                    state[a.thing] = a.verb == "show"
                elif a.verb == "highlight":
                    lit.add(a.thing)
            # (the trigger by its words: a shape's in data-text; the file names it by an id of its own)
            at = page.evaluate("""([id, text]) => { const s = document.querySelector(`section[data-slide-id="${id}"]`), norm = (t) => (t || "").replace(/\\s/g, "");
              const el = [...s.querySelectorAll("[id]")].find((e) => norm(e.getAttribute("data-text")) === text || norm(e.textContent) === text); return el ? el.id : ""; }""",
                               [sid, things.get(on, "").replace(" ", "")])
            if not expect(at, f"{where}: the trigger {things.get(on)!r} is not on the slide"):
                return
            page.click(f'section[data-slide-id="{sid}"] [id="{at}"]')
            page.wait_for_timeout(500)
            got = page.evaluate(probe, [sid, [things.get(t, "").replace(" ", "") for t in order]])
            wanted = [[state[t], t in lit] for t in order]
            now = page.evaluate("Reveal.getIndices().f === undefined ? -1 : Reveal.getIndices().f")
            expect(got == wanted and now == steps, f"{where}: after {k} clicks on the trigger {on} the things are (shown, lit) {got}, PowerPoint's trigger says {wanted}; step {now}, was {steps}")


def viewer(s, kind, made):
    page = s.new_page(viewport=(1280, 720), kind=kind)
    for name, (model, scale, dx, dy, ids, _) in made.items():
        s.goto(f"/presentations/{name}/", "html.deck-ready", 300, page=page)
        for n, (slide, sid) in enumerate(zip(model.slides, ids), 1):
            if slide.hidden:
                continue
            where = f"{kind}: {name} slide {n}"
            there = page.evaluate("[...document.querySelectorAll('.reveal .slides section')].map((x) => x.dataset.slideId)")
            if not expect(sid in there, f"{where}: no slide {sid} in the viewer: {there}"):
                continue
            page.evaluate("(id) => Reveal.slide(...Object.values(Reveal.getIndices(document.querySelector(`section[data-slide-id=\"${id}\"]`))))", sid)
            page.evaluate("document.fonts.ready.then(() => true)")
            page.wait_for_timeout(400)
            fixture.shot(page, f"import-draw-{kind}-{name}-{n}")
            got = page.evaluate(MEASURE, sid)
            for box in slide.boxes:
                if box.hidden or box.kind not in ("text", "title", "body", "maths", "code", "shape", "line", "table", "picture", "video", "audio"):
                    continue
                if box.role:
                    placeholder(where, box, got)
                else:
                    want = (box.x * scale + dx, box.y * scale + dy, box.w * scale, box.h * scale, scale, dx, dy)
                    by_hand(where, box, got, want, page, got["page"])
            if any(b.step for b in slide.boxes):
                steps(page, where, slide, sid)
            elif slide.events:
                event_steps(page, where, slide, sid)
    page.close()


def editor(s, kind, made):
    page = s.new_page(viewport=(1400, 900), kind=kind)
    for name, (_, _, _, _, ids, folders) in made.items():
        for n, sid in enumerate(ids, 1):
            file = os.path.join(s.work, "slides", name, folders[sid], "slide.html")
            before = fixture.read(file)
            s.goto(f"/editor/?talk={name}&slide={name}/{folders[sid]}/slide.html", "html.deck-ready.editing", 400, page=page)
            text = page.evaluate("SlideEditor.internal.text()")
            expect(text == before, f"{kind}: the editor opened {name} slide {n} with other text than its file's: {text!r} against {before!r}")
            page.keyboard.press("Control+s")
            page.wait_for_timeout(500)
            expect(fixture.read(file) == before, f"{kind}: Ctrl+S in the editor changed {name} slide {n}: {fixture.read(file)!r}")
    page.close()


def main():
    fixture.options()
    made = {}
    s = fixture.session(setup=lambda work: imported(work, made), browser=False)
    for kind in ([fixture.ARGS.browser] if "--browser" in sys.argv else fixture.BOTH):
        viewer(s, kind, made)
        editor(s, kind, made)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
