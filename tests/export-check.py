#!/usr/bin/env python3
"""Try ./slide export on a throw-away copy of the library: the snapshot file and the paired PDF.

The snapshot must open from disk with no network, in Study mode (the reader's own notes, kept in
the browser under the talk and the slide) and on this screen only (?single: the talk with its
controls and marking tools); the cockpit from the file is viewer-check's. By default it holds no speaker notes and no
presenter-only or hidden slides; --with-notes holds the notes and says so. The presentation keeps
one copy, presentations/<name>/exports/<name>.html, or "<name> (with notes).html" (one at a time);
--out writes elsewhere and refreshes it, unless --no-copy; --shrink draws pictures smaller. The PDF: a cover pair, then each slide and a page with its
text, strictly alternating; a long text goes on over more pairs. Run by `./slide check --browser`.

usage: export-check.py [--shots DIR]
"""
import json
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)
SECRET = "The audience does not see this"
LONG = "".join(f"<p>Paragraph {n}: the robot's gripper closes around the ball, and the arm lifts it clear of the arena floor "
               f"before the second robot can reach it. This happens again and again, which is the point of the drill.</p>\n" for n in range(1, 41))


def setup(home):
    # A library of its own (library.json), so that exports go to its exports/ and not to the tool's.
    fixture.own_library(home, **deck.SETTINGS)  # (as the tool writes a new library's)
    fixture.add_slides(home, {"examples/secret": '<section id="{id}" data-export="presenter-only">\n  <div class="el el-text"><h2>Only for the presenter</h2></div>\n</section>\n'})
    deck.add_reference("check", "examples/secret/slide.html", chapter="Layouts")
    deck.set_hidden("check", "examples/quote/slide.html", True)
    # Two small talks for the PDF: short texts, and one text far longer than a page.
    body = lambda title: f'  <div class="el el-text"><h2>{title}</h2></div>\n  <div class="el el-text"><p>On the slide.</p></div>\n'  # noqa: E731
    for n, text in ((1, "<p>A short text.</p>"), (2, "<p>Another short text.</p>"), (3, "")):
        deck.write_slide(f"paper/short-{n}/slide.html", f'<section id="short-{n}">\n{body(f"Short {n}")}' + (f'  <aside class="lecture-notes">\n{text}\n</aside>\n' if text else "") + "</section>\n")
    deck.write_slide("paper/long/slide.html", f'<section id="long">\n{body("Long")}  <aside class="lecture-notes">\n{LONG}</aside>\n  <aside class="notes">Say it slowly.</aside>\n</section>\n')
    deck.save("short", {"title": "Short texts", "outline": [{"slide": f"paper/short-{n}/slide.html"} for n in (1, 2, 3)]})
    deck.save("long", {"title": "A long text", "outline": [{"slide": "paper/short-1/slide.html"}, {"slide": "paper/long/slide.html"}, {"slide": "paper/short-2/slide.html"}]})


def main():
    args = fixture.options()
    s = fixture.session(browser=False, setup=setup)
    home, scratch = s.work, s.scratch
    env = {**os.environ, "SLIDE_DECK_HOME": home}
    exports = os.path.join(home, "presentations", "check", "exports")

    def export(*arguments):
        result = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", *arguments, "--no-posters"], capture_output=True, text=True, env=env)
        expect(result.returncode == 0, f"export {' '.join(arguments)} failed: {result.stderr.strip()[-300:]}")
        return result

    def payload(path):
        """What the file holds as window.SLIDE_DECK."""
        found = re.search(r"window\.SLIDE_DECK = (\{.*?\});\n?</script>", read(path), re.S).group(1)
        return json.loads(found.replace("<\\/", "</").replace("<\\!--", "<!--"))

    def pages(path):
        with open(path, "rb") as f:
            return len(re.findall(rb"/Type\s*/Page\b(?!s)", f.read()))

    # ---- the presentation's one copy, plainly named, written over each time; with notes, the other name, one at a time
    first = export("check")
    export("check")
    expect(sorted(os.listdir(exports)) == ["check.html", "check.pdf"] and re.search(r"the presentation.s copy: .*presentations/check/exports/check\.html", first.stdout),
           f"the copy is presentations/check/exports/check.html, with its PDF backup: {os.listdir(exports)}")
    # The PDF backup beside it: the slides only (one page each, as presented), no notes.
    backup = os.path.join(exports, "check.pdf")
    expect(open(backup, "rb").read(5) == b"%PDF-" and pages(backup) == 15 and "the PDF backup" in first.stdout, f"the PDF backup has {pages(backup)} pages: {first.stdout[-200:]}")
    snapshot = os.path.join(exports, "check.html")
    text = read(snapshot)
    expect(SECRET not in text and "Only for the presenter" not in text and "speaker notes are not in the file" in first.stdout,
           "the default export holds speaker notes or a presenter-only slide")
    given = payload(snapshot)
    hidden = deck.read_slide("examples/quote/slide.html")
    expect(len(given["slides"]) == 15 and "examples/quote/slide.html" not in [s["file"] for s in given["slides"]] and given["snapshot"] and given["about"]["commit"]
           and not given["about"]["notes"] and all(s["id"] and s["id"] == deck.id_of(s["file"]) for s in given["slides"]) and hidden,
           f"the snapshot holds {len(given['slides'])} slides (hidden or presenter-only ones among them?), about {given.get('about')}")
    private = os.path.join(scratch, "private.html")
    said = export("check", "--with-notes", "--out", private).stdout
    mine = read(private)
    expect(SECRET in mine and "Only for the presenter" in mine and "WITH SPEAKER NOTES" in said and "(with speaker notes)" in mine.split("</title>")[0],
           "the presenter's copy lacks the notes or the presenter-only slide, or does not say what it is")
    expect(sorted(os.listdir(exports)) == ["check (with notes).html", "check.pdf"], f"--out with notes refreshed the copy, and only the one with notes is left: {os.listdir(exports)}")
    export("check")
    expect(sorted(os.listdir(exports)) == ["check.html", "check.pdf"], f"without notes again, the copy with notes is gone: {os.listdir(exports)}")
    before = os.path.getmtime(backup)
    export("check", "--no-pdf-backup")
    expect(os.path.getmtime(backup) == before, "--no-pdf-backup refreshed the PDF backup")
    export("check", "--with-notes", "--out", os.path.join(scratch, "elsewhere.html"), "--no-copy")
    expect(sorted(os.listdir(exports)) == ["check.html", "check.pdf"], "--no-copy leaves the presentation's copy as it is")
    # --shrink: a large picture drawn smaller inside the file.
    big = os.path.join(home, "slides", "examples", "plain", "big.png")
    subprocess.run([sys.executable, "-c", "import zlib,struct,sys\nw,h=3000,2000\nraw=b''.join(b'\\x00'+bytes([(x*7+y)%256 for x in range(w)]*0)+b'\\x80'*(w*3) for y in range(h))\n"
                    "def chunk(t,d): return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)\n"
                    "open(sys.argv[1],'wb').write(b'\\x89PNG\\r\\n\\x1a\\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))", big], check=True)
    plain_text = deck.read_slide("examples/plain/slide.html")
    deck.write_slide("examples/plain/slide.html", plain_text.replace("</section>", '<div class="el el-picture"><img src="big.png" alt=""></div>\n</section>'))
    whole = os.path.join(scratch, "whole.html")
    shrunk = os.path.join(scratch, "shrunk.html")
    export("check", "--out", whole, "--no-copy")
    said = export("check", "--out", shrunk, "--no-copy", "--shrink", "800").stdout
    expect("picture(s) made smaller (at most 800 px)" in said and os.path.getsize(shrunk) < os.path.getsize(whole),
           f"--shrink drew the large picture smaller: {os.path.getsize(whole)} → {os.path.getsize(shrunk)} bytes; {said.strip()[-160:]}")
    deck.write_slide("examples/plain/slide.html", plain_text)
    os.remove(big)

    # ---- the snapshot opened from disk, offline: Present and Read. (Made again: the exports above with
    # --out refreshed the presentation's copy too, as they should, the last one as a page to read.)
    export("check")
    page = s.new_page(offline=True)
    context = page.context
    asked = []
    page.on("request", lambda r: None if r.url.startswith(("file:", "data:", "blob:")) else asked.append(r.url))
    page.goto("file://" + snapshot + "#/10")  # it opens in Study mode
    page.wait_for_selector("html.deck-ready .st-notes")
    expect(page.evaluate("document.documentElement.dataset.viewer") == "study", "the snapshot opens in Study mode")
    page.goto("file://" + snapshot + "?single#/10")  # the maths slide, with the hidden and the presenter-only slide left out
    page.wait_for_selector("html.deck-ready")
    seen = page.evaluate("""() => ({ total: Reveal.getTotalSlides(), bar: [...document.querySelectorAll('.deck-controls button')].map((b) => b.dataset.action),
      chapters: document.querySelectorAll('.present .chrome-chapters .chapter').length, about: document.querySelector('.deck-about').textContent + ' | ' + document.querySelector('.deck-about').title,
      editor: !!window.SlideEditor, side: !!document.querySelector('.st-notes') })""")
    expect(seen["total"] == 15 and seen["bar"] == ["prev", "next", "overview", "annotate", "fullscreen", "help", "read", "present"] and seen["chapters"] == 3
           and seen["about"].startswith("Made ") and given["about"]["commit"] in seen["about"].split(" | ")[1] and not seen["editor"] and not seen["side"],
           f"Present in the snapshot: {seen}")
    page.mouse.move(640, 360)
    page.keyboard.press("p")
    page.wait_for_function("document.documentElement.classList.contains('marking')")
    page.mouse.move(400, 300)
    page.mouse.down()
    page.mouse.move(560, 380, steps=4)
    page.mouse.up()
    expect(page.locator(".present .deck-marks > *").count() > 0, "the marking tools do not draw in the snapshot")
    page.keyboard.press("Escape")
    page.keyboard.press("e")
    page.wait_for_timeout(200)
    expect(not page.evaluate("document.documentElement.classList.contains('editing')") and "editor" not in page.url, "E did something in the snapshot")
    if args.shots:
        page.evaluate("SlideDeck.overview.close()")
        page.mouse.move(700, 400)
        page.wait_for_timeout(400)
        page.screenshot(path=os.path.join(scratch, "present.png"))
    page.locator(".deck-controls [data-action=read]").click()
    page.wait_for_selector(".st-notes")
    page.wait_for_function("document.querySelector('.st-title').textContent.includes('Maths')")
    here = page.evaluate("({ h: Reveal.getIndices().h, search: location.search, text: document.querySelector('.st-body').textContent, about: document.querySelector('.st-about').textContent })")
    expect(here["h"] == 10 and here["search"] == "?read" and "Why the square" in here["text"] and here["about"].startswith("Made "),
           f"Read in the snapshot, from slide 11: {here}")
    page.fill(".st-area", "My note on the maths slide.")
    page.reload()
    page.wait_for_selector(".st-notes")
    # Kept under the talk and when this copy was exported, so two exports keep apart (a newer one starts with them).
    kept = page.evaluate("(() => { const k = Object.keys(localStorage).find((k) => k.startsWith('slide-deck-notes:check@')); return k ? [k, JSON.parse(localStorage.getItem(k))] : [null, {}]; })()")
    opened = page.evaluate("SLIDE_DECK.about.exported")  # (the file open here: exports a minute apart differ)
    expect(kept[0] == "slide-deck-notes:check@" + opened and list(kept[1]) == [deck.id_of("examples/maths/slide.html")]
           and page.input_value(".st-area") == "My note on the maths slide.",
           f"a reader's note is kept as {kept}, not under the talk, the export and the slide's path (check@{opened}, {deck.id_of('examples/maths/slide.html')}, {page.input_value('.st-area')!r})")
    if args.shots:
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(scratch, "read.png"))
    page.locator(".vw-mode", has_text="Present").click()
    page.wait_for_selector(".pv-count")
    page.wait_for_function("document.querySelector('.pv-count').textContent.startsWith('11 /')")
    expect("?present" in page.url, "Present from Study mode did not start the speaker view at the same slide")
    # The presenter's copy says what it is, always; the old speaker view (reveal.js's notes window) is not in it.
    page.goto("file://" + private + "?single")
    page.wait_for_selector("html.deck-ready")
    badge = page.locator(".deck-about.private")
    expect(badge.count() == 1 and badge.is_visible() and "Holds the speaker notes" in badge.inner_text(),
           "the presenter's copy does not say plainly that it holds the speaker notes")
    page.goto("file://" + private + "?read")
    page.wait_for_selector(".st-about.private")
    expect(not asked, f"the snapshot asked the network for {asked[:3]}")
    if args.shots:
        from_present, from_read = os.path.join(scratch, "present.png"), os.path.join(scratch, "read.png")
        shot = s.new_page(viewport=(1290, 380))
        shot.set_content(f"""<body style="margin:0;background:#2b2f37;display:flex;gap:10px;padding:5px">
          <img src="data:image/png;base64,{__import__('base64').b64encode(open(from_present, 'rb').read()).decode()}" style="width:635px">
          <img src="data:image/png;base64,{__import__('base64').b64encode(open(from_read, 'rb').read()).decode()}" style="width:635px"></body>""")
        fixture.shot(shot, "export-modes")

    # ---- the PDF: pairs, strictly alternating, a cover pair first.
    short_pdf = os.path.join(scratch, "short.pdf")
    export("short", "--pdf", "--out", short_pdf)
    expect(pages(short_pdf) == 2 * (3 + 1), f"the PDF of three slides with short texts has {pages(short_pdf)} pages, not 8")
    long_html, long_pdf = os.path.join(scratch, "long.html"), os.path.join(scratch, "long.pdf")
    export("long", "--out", long_html)
    export("long", "--pdf", "--out", long_pdf)
    shown = context.new_page()
    shown.set_viewport_size({"width": 1123, "height": 794})
    shown.goto("file://" + long_html + "?pairs")
    shown.wait_for_selector("html.pairs-ready")
    book = shown.evaluate("""() => [...document.querySelectorAll('.pair-page')].map((p) => (p.classList.contains('left') ? 'L' : 'R') + (p.classList.contains('again') ? '+' : '')
      + (p.classList.contains('right') && p.querySelector('.pair-body') && p.querySelector('.pair-body').scrollHeight > p.querySelector('.pair-body').clientHeight + 1 ? '!' : ''))""")
    again = book.count("L+")
    expect(len(book) == pages(long_pdf) and len(book) % 2 == 0 and all(book[k].startswith("L") and book[k + 1].startswith("R") for k in range(0, len(book), 2))
           and again >= 1 and not any("!" in mark for mark in book) and len(book) == 2 * (3 + 1 + again),
           f"the long text's pages: {book} ({pages(long_pdf)} in the PDF)")
    paragraphs = shown.evaluate("[...document.querySelectorAll('.pair-body p')].map((p) => p.textContent)")
    numbers = [int(m.group(1)) for m in (re.match(r"Paragraph (\d+):", p) for p in paragraphs) if m]
    expect(numbers == list(range(1, 41)), f"the long text's paragraphs come out as {numbers}")
    notes_pdf = os.path.join(scratch, "notes.pdf")
    export("long", "--pdf", "--notes", "--out", notes_pdf)
    only = os.path.join(scratch, "slides.pdf")
    export("long", "--pdf", "--slides-only", "--out", only)
    expect(pages(only) == 3 and pages(notes_pdf) >= pages(long_pdf), f"--slides-only gave {pages(only)} pages, --notes {pages(notes_pdf)}")
    if args.shots:
        shown.set_viewport_size({"width": 1123, "height": 794})
        rendered = []
        for k in (0, 1, 2, 3, 4, 5):
            shown.evaluate("(k) => document.querySelectorAll('.pair-page')[k].scrollIntoView()", k)
            path = os.path.join(scratch, f"pair-{k}.png")
            shown.screenshot(path=path)
            rendered.append(path)
        sheet = s.new_page(viewport=(1150, 1240))
        images = "".join(f'<img src="data:image/png;base64,{__import__("base64").b64encode(open(r, "rb").read()).decode()}" style="width:560px;border:1px solid #999">' for r in rendered)
        sheet.set_content(f'<body style="margin:0;background:#6b7079;display:grid;grid-template-columns:560px 560px;gap:10px;padding:10px">{images}</body>')
        fixture.shot(sheet, "pdf-pairs", full_page=True)
    print(f"  export: the fixture's examples talk as a snapshot {os.path.getsize(snapshot) / 1048576:.1f} MB")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
