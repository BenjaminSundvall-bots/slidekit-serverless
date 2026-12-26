#!/usr/bin/env python3
"""Try what a reader must not run (format/SPEC.md, "What a reader must not run"; app/core/sanitize.js, format/sanitize.py):
a slide of someone else's never runs code with the tool's rights. One slide per attack (a script in the section, in the
speaker notes and the slide notes, in an SVG; onerror on a picture, onload on an SVG; javascript: addresses written with
a tab, a character reference and in capitals; an iframe's srcdoc, an object, an embed, a meta refresh, a base; a style
with a javascript: url; an SVG animation and a shape's words setting one), a footer of the presentation holding HTML,
and HTML pasted in the editor (Word's way and the editor's own clipboard) and typed in the Code view. Each tries to set
window.__pwned and to call the tool's API (/api/pwned); nothing may run and no such request be made, in: the viewer, the
cockpit (Present), Read, a picture of a slide (?thumb), the page to print (?pairs), the editor (open, select, the Code
view, paste) and the one-file export opened from disk. The slides drawn hold none of it, and the export's file was
written without it (format/sanitize.py). The editor leaves a file holding a script as it is when the slide is only
opened, says so once, and keeps it when the slide is changed. The two cleaners agree on every case, and leave a link,
a picture, a shape, a video and maths exactly as they were; a YouTube video still gets the tool's own player. The
validator names each attack as an error.

usage: sandbox-check.py [--shots DIR]
"""
import json
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

FORMAT = os.path.join(deck.ROOT, "format")  # (format/sanitize.py, the Python cleaner, and format/validate.py)
sys.path.insert(0, FORMAT)
import sanitize  # noqa: E402


def P(k):
    """What an attack runs: a flag on the page and a call to the tool's API, both named k."""
    return f"window.__pwned=(window.__pwned||[]).concat(['{k}']);fetch('/api/pwned?{k}')"


ATTACKS = {
    "attack-script": f'<section id="{{id}}">\n  <div class="el el-text"><p>A script in the section</p></div>\n  <script>{P("section")}</script>\n</section>\n',
    "attack-notes": (f'<section id="{{id}}">\n  <div class="el el-text"><p>Scripts in the notes</p></div>\n'
                     f'  <aside class="lecture-notes"><p>Read this <span><img src="nothing.png" alt="" onerror="{P("lecture-img")}"></span></p><script>{P("lecture")}</script></aside>\n'
                     f'  <aside class="notes">Say this <script>{P("notes")}</script><span><img src="nothing.png" alt="" onerror="{P("notes-img")}"></span></aside>\n</section>\n'),
    "attack-svg": (f'<section id="{{id}}">\n  <div class="el el-picture"><svg viewBox="0 0 10 10" width="200" height="200" onload="{P("svg-onload")}">'
                   f'<script>{P("svg-script")}</script><rect width="10" height="10"/><a xlink:href="javascript:{P("svg-href")}"><text y="5">x</text></a>'
                   f'<a href="#"><animate attributeName="href" to="javascript:{P("animate")}"/><text y="9">y</text></a>'
                   f'<style><img src="nothing.png" onerror="{P("svg-style")}"></style></svg></div>\n</section>\n'),
    "attack-img": (f'<section id="{{id}}">\n  <div class="el el-picture"><img src="nothing.png" alt="" onerror="{P("img")}"></div>\n'
                   f'  <div class="el el-text"><p ONMOUSEOVER="{P("over")}">Words</p><p><IMG SRC="nothing.png" ONERROR="{P("img-caps")}"></p></div>\n</section>\n'),
    "attack-href": (f'<section id="{{id}}">\n  <div class="el el-text"><p><a href=" java&#9;script:{P("href-tab")}">one</a> <a href="&#106;avascript:{P("href-ref")}">two</a> '
                    f'<a href="JAVASCRIPT:{P("href-caps")}">three</a> <a href="vbscript:msgbox(1)">four</a> <a href="data:text/html,&lt;script&gt;{P("href-data")}&lt;/script&gt;">five</a></p>'
                    f'<p style="background:url(javascript:{P("style")})">Styled</p></div>\n</section>\n'),
    "attack-frame": (f'<section id="{{id}}" data-background-iframe="javascript:{P("background")}">\n  <div class="el el-text"><p>Frames</p></div>\n'
                     f'  <iframe srcdoc="&lt;script&gt;top.{P("srcdoc")}&lt;/script&gt;"></iframe>\n  <iframe src="javascript:top.{P("iframe")}"></iframe>\n'
                     f'  <object data="data:text/html,&lt;script&gt;top.{P("object")}&lt;/script&gt;"></object>\n  <embed src="data:text/html,&lt;script&gt;top.{P("embed")}&lt;/script&gt;">\n'
                     f'  <meta http-equiv="refresh" content="0;url=javascript:{P("meta")}">\n  <base href="http://example.invalid/">\n</section>\n'),
    "attack-shape": ('<section id="{id}">\n  <div class="el el-shape" style="position:absolute; left:200px; top:200px; width:300px; height:150px">'
                     f'<svg class="shape" data-shape="rect" data-text="&lt;a href=&quot;javascript:{P("shape")}&quot;&gt;go&lt;/a&gt;"></svg></div>\n</section>\n'),
}
GOOD = ('<section id="{id}">\n  <div class="el el-text"><p>A <a href="https://example.org/page?a=1&amp;b=2">link</a>, <a href="#good-things">another</a> and maths \\(e^{i\\pi}+1=0\\).</p></div>\n'
        '  <div class="el el-picture"><img src="picture.png" alt="A picture" style="object-fit:cover"></div>\n'
        '  <div class="el el-shape" style="position:absolute; left:700px; top:300px; width:200px; height:120px"><svg class="shape" data-shape="rounded" data-fill="accent" data-text="&lt;b&gt;Bold&lt;/b&gt; words"></svg></div>\n'
        '  <div class="el el-picture"><svg viewBox="0 0 10 10" width="80" height="80"><a href="https://example.org"><rect width="10" height="10" style="fill:url(#g)"/></a>'
        '<use href="other.svg#dot"/><foreignObject width="10" height="10"><p>inside</p></foreignObject></svg></div>\n'
        '  <div class="el el-video"><video src="clip.mp4" poster="still.jpg" controls></video></div>\n'
        '  <aside class="notes">Say <b>this</b>, with \\(x^2\\).</aside>\n</section>\n')
PASTE = '<section id="{id}">\n  <div class="el el-text"><p>Paste here</p></div>\n</section>\n'
# The two cleaners on fragments too: a tag lost an attribute keeps the rest; an unclosed one takes the rest with it.
FRAGMENTS = ['<p class="a" onclick="x()" title="t">w</p>', '<img src=x onerror=alert(1) alt="a">', "<div><script>a<b>c</script>d</div>",
             '<a href="  javascript:x">a</a><a href="https://x.org/javascript:">b</a>', '<svg><set attributeName="href" to="javascript:x"/></svg>',
             '<source srcset="a.png 1x, javascript:x 2x">', '<form action="javascript:x"><button formaction="javascript:y">b</button></form>',
             "<iframe>never closed <p>gone", '<video poster="data:text/html,x" src="data:video/mp4;base64,AAAA"></video>', '<img src="data:image/svg+xml,&lt;svg/&gt;">']
KEPT = {FRAGMENTS[-1], ATTACKS["attack-shape"].replace("{id}", "attack-shape")}
POSITIVE_EXAMPLES =["examples/video", "examples/local-video", "examples/maths", "examples/code", "examples/image-left", "examples/two-col"]
# Whatever is left in the drawn slides that the cleaner would take (the tool's own player frames aside).
LEFT = """() => [...document.querySelectorAll('.reveal .slides *')].filter((el) => !(el.localName === 'iframe' && el.dataset.deckSrc)
  && SlideSanitize.element(el.cloneNode(false))).map((el) => el.outerHTML.slice(0, 90))"""


def main():
    args = fixture.options()
    slides = {f"sandbox/{name}": html for name, html in ATTACKS.items()}
    slides.update({"sandbox/good-things": GOOD, "sandbox/paste-here": PASTE})
    order = [f"sandbox/{name}" for name in ATTACKS] + ["sandbox/good-things", "examples/video", "examples/maths", "sandbox/paste-here"]
    talk = {"title": "Sandbox", "footer": {"left": f'<img src="nothing.png" onerror="{P("footer")}">'}, "outline": [{"slide": s} for s in order]}
    s = fixture.session(slides=slides, talks={"sandbox": talk}, validate=False, browser=False)
    work, scratch = s.work, s.scratch
    files = [deck.key_of(fixture.folder(o)) for o in order]
    hits = []

    def page_for(**options):
        page = s.new_page(viewport=(1280, 800), timeout=15000, **options)
        page.context.on("request", lambda r: hits.append(r.url) if "pwned" in r.url else None)
        return page

    def nothing_ran(page, where):
        ran = []
        for frame in page.frames:
            try:
                ran += frame.evaluate("window.__pwned || []")
            except Exception:  # noqa: BLE001 (a frame gone meanwhile)
                pass
        page.wait_for_timeout(200)
        expect(not ran and not hits, f"{where}: a slide's code ran: {ran} {hits[:4]}")
        hits.clear()

    def step_all(page, where, count=len(order)):
        for i in range(count):
            page.evaluate(f"Reveal.slide({i})")
            page.wait_for_timeout(120)
        left = page.evaluate(LEFT)
        expect(not left, f"{where}: the slides drawn still hold {left[:4]}")
        nothing_ran(page, where)

    # ---- the two cleaners: the same cases, the same answers; good slides untouched by both
    page = page_for()
    s.goto(f"/presentations/sandbox/?single", "html.deck-ready", page=page)
    cases = [html.replace("{id}", name) for name, html in ATTACKS.items()] + FRAGMENTS
    for case in cases:
        cleaned, n = sanitize.clean(case)
        same = page.evaluate("""([text, py]) => { const a = document.createElement('template'), b = document.createElement('template');
          a.innerHTML = text; SlideSanitize.clean(a.content); b.innerHTML = py; return [a.innerHTML, b.innerHTML]; }""", [case, cleaned])
        # (A shape's words are an attribute's text, its link dropped where they are drawn; a picture's SVG data: address stays.)
        expect((n > 0 or case in KEPT) and same[0] == same[1], f"the two cleaners differ on {case[:70]!r} ({n} taken out):\n    JS {same[0][:300]}\n    Py {same[1][:300]}")
        expect("pwned" not in cleaned or "data-text" in case, f"format/sanitize.py left the attack in: {cleaned[:300]}")
    for name, text in [("good-things", GOOD.replace("{id}", "good-things"))] + [(e, deck.read_slide(deck.key_of(e))) for e in POSITIVE_EXAMPLES]:
        kept = page.evaluate("""(text) => { const a = document.createElement('template'); a.innerHTML = text; const b = a.content.cloneNode(true);
          const n = SlideSanitize.clean(a.content); return n === 0 && a.content.isEqualNode(b); }""", text)
        expect(kept and sanitize.clean(text) == (text, 0), f"a slide with nothing to take out was changed: {name}")
    expect(page.evaluate("SlideSanitize.unsafeUrl(' \\tJaVa\\nScRiPt:x') && !SlideSanitize.unsafeUrl('https://x.org/?javascript:') && !SlideSanitize.unsafeUrl('picture.png')")
           and sanitize.unsafe_url(" \tJaVa\nScRiPt:x") and not sanitize.unsafe_url("https://x.org/?javascript:"), "an address is read otherwise than a browser reads it")

    # ---- the viewer: every slide drawn; the tool's own video player and maths still there; the footer's HTML is words
    step_all(page, "the viewer")
    video = files.index(deck.key_of("examples/video"))
    page.evaluate(f"Reveal.slide({video})")
    expect(page.locator(".reveal section.present iframe[data-deck-src*='youtube.com/embed']").count() == 1, "the YouTube video lost the tool's own player")
    expect(page.locator(".reveal .slides .katex").count() > 0, "maths is not drawn")
    footer = page.evaluate("document.querySelector('.reveal .footer-left') && document.querySelector('.reveal .footer-left').textContent")
    expect(footer and "<img" in footer and page.locator(".reveal .footer-left img").count() == 0, f"the footer's HTML is not shown as words: {footer!r}")
    expect(page.evaluate("!document.querySelector('base') && document.querySelectorAll('.reveal svg.shape a[href^=\"javascript\" i]').length === 0"), "a <base> or a shape's javascript: link was drawn")
    fixture.shot(page, "sandbox-viewer")
    # Read, the page to print, the pictures of the slides, the cockpit
    for url, ready, where in (("/presentations/sandbox/?study", "html.deck-ready .st-notes", "Read"), ("/presentations/sandbox/?pairs", "html.deck-ready", "the page to print")):
        s.goto(url, ready, 300, page=page)
        step_all(page, where) if where == "Read" else (expect(not page.evaluate(LEFT), f"{where}: the slides drawn still hold something"), nothing_ran(page, where))
    for n in range(1, len(ATTACKS) + 2):
        s.goto(f"/presentations/sandbox/?thumb={n}", "html.deck-ready", 150, page=page)
        expect(not page.evaluate(LEFT), f"the picture of slide {n} still holds something")
    nothing_ran(page, "the pictures of the slides (?thumb)")
    s.goto("/presenter/?talk=sandbox", ".present-view", 500, page=page)
    page.locator(".present-view").focus()
    for _ in order:
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(200)
    nothing_ran(page, "the cockpit (Present)")
    # The presenter's windows hear only the tool's own windows: a page of another origin (localhost, not 127.0.0.1)
    # frames a preview and opens an audience window and sends them what the cockpit sends; neither moves. The real
    # audience window still follows the cockpit.
    s.goto("/presenter/?talk=sandbox", ".present-view", 300, page=page)
    page.wait_for_selector(".pv-say:not([hidden]) button")
    with page.context.expect_page() as opened:
        page.locator(".pv-say button.pv-main").click()
    shown = opened.value
    shown.wait_for_selector("html.deck-ready")
    page.wait_for_function("SlidePresenter.state().attached")
    page.locator(".present-view").focus()
    start = shown.evaluate("Reveal.getIndices().h")
    page.keyboard.press("ArrowRight")
    try:
        shown.wait_for_function(f"Reveal.getIndices().h === {start + 1}", timeout=8000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"the audience window does not follow the cockpit: at {shown.evaluate('Reveal.getIndices().h')}, from {start}")
    other = page_for()
    other.context.route("http://another.invalid/**", lambda r: r.fulfill(content_type="text/html", body="<!doctype html><title>Another site</title><body></body>"))
    other.goto("http://another.invalid/page")
    # (It opens both, so it is their opener; Chromium does not load a frame of 127.0.0.1 in a page of another site, so
    # the preview is a window of its own too, the cockpit's preview page all the same, reveal.js's postMessage API on.)
    other.evaluate("""(base) => { window.preview = window.open(base + '/presentations/sandbox/?receiver&postMessageEvents=true&relay#/0', 'preview');
      window.popup = window.open(base + '/presentations/sandbox/?audience#/0', 'audience'); }""", s.base)

    def soon(find):  # (Playwright's own wait, so that its news of the frame and the window arrives)
        for _ in range(150):
            got = find()
            if got:
                return got
            other.wait_for_timeout(100)
        return None
    frame = soon(lambda: next((p for p in other.context.pages if "receiver" in p.url), None))
    popup = soon(lambda: next((p for p in other.context.pages if "audience" in p.url), None))
    if not expect(frame and popup, f"the other page could not open a preview or an audience window: {[p.url for p in other.context.pages]}"):
        return fixture.report()
    frame.wait_for_selector("html.deck-ready")
    popup.wait_for_selector("html.deck-ready")
    other.evaluate("""() => {
      for (const w of [window.preview, window.popup]) for (const m of [{ namespace: 'deck-cockpit', act: 'next' }, { namespace: 'deck-cockpit', act: 'goto', args: [4] },
        { namespace: 'deck-cockpit', act: 'key', args: [{ key: 'ArrowRight', keyCode: 39 }] }, { method: 'slide', args: [3, 0] }, { method: 'next' },
        { method: 'setState', args: [{ indexh: 5, indexv: 0 }] }, { method: 'triggerKey', args: [39] }, { namespace: 'deck-cockpit', act: 'run', args: [{ shown: { 0: false }, stop: 1 }] },
        { namespace: 'deck-annotate', op: 'hello' }]) w.postMessage(JSON.stringify(m), '*'); }""")
    other.wait_for_timeout(800)
    moved = [frame.evaluate("Reveal.getIndices().h"), popup.evaluate("Reveal.getIndices().h")]
    expect(moved == [0, 0], f"a page of another origin steered the presenter's windows: the preview and the audience window at {moved}")
    page.keyboard.press("ArrowRight")
    try:
        shown.wait_for_function(f"Reveal.getIndices().h === {start + 2}", timeout=8000)
        expect(True, "")
    except Exception:  # noqa: BLE001
        expect(False, f"after the other page's messages the audience window does not follow the cockpit: at {shown.evaluate('Reveal.getIndices().h')}")
    page.keyboard.press("q")  # (asks; again ends it)
    page.keyboard.press("q")

    # ---- the editor: open each slide, select, the Code view; the files as they were; said once
    before = {f: deck.read_slide(f) for f in files[:len(ATTACKS)]}
    page = page_for(permissions=["clipboard-read", "clipboard-write"])
    s.goto("/editor/?talk=sandbox", "html.deck-ready.editing", 500, page=page)
    toasts = "[...document.querySelectorAll('[class*=toast]')].map((t) => t.hidden ? '' : t.textContent).join(' ')"
    for k, f in enumerate(files[:len(ATTACKS) + 1]):
        page.evaluate(f"SlideDeck.go({k})")
        page.wait_for_function(f"SlideEditor.internal.text().includes({json.dumps(deck.id_of(f))})")
        page.wait_for_timeout(250)
        if k == 0:
            expect("holds a script, which slide-deck does not run" in page.evaluate(toasts), f"the editor did not say the slide holds a script: {page.evaluate(toasts)!r}")
        page.mouse.click(*fixture.at(page, 640, 360))
        page.wait_for_timeout(100)
        expect(not page.evaluate(LEFT), f"the editor draws {f} with {page.evaluate(LEFT)[:3]}")
    page.keyboard.press("Escape")
    page.evaluate("SlideDeck.go(0)")
    page.wait_for_function(f"SlideEditor.internal.text().includes({json.dumps(deck.id_of(files[0]))})")
    page.evaluate("SlideEditor.host.toggleCode()")
    page.wait_for_selector(".edit-code textarea")
    expect("<script>" in page.input_value(".edit-code textarea"), "the Code view does not show the file's script")
    nothing_ran(page, "the editor, opening each slide")
    expect(all(deck.read_slide(f) == text for f, text in before.items()), "opening a slide in the editor rewrote its file")
    # Typed in the Code view: drawn without it; the file keeps what was typed (it is the truth), the script with it.
    typed = before[files[0]].replace("</section>", f'  <div class="el el-picture"><img src="nothing.png" alt="" onerror="{P("code")}"></div>\n</section>')
    page.fill(".edit-code textarea", typed)
    page.wait_for_timeout(600)
    expect(not page.evaluate(LEFT), "the Code view's text is drawn with its handler")
    page.evaluate("SlideEditor.host.toggleCode()")
    page.keyboard.press("Control+s")
    expect(fixture.until(lambda: P("code") in deck.read_slide(files[0])) and "<script>" in deck.read_slide(files[0]), "a changed slide holding a script is not saved as typed, the script kept")
    nothing_ran(page, "the editor's Code view")
    # Pasted: from Word or a page (editor/richpaste.js), and the editor's own clipboard (things copied on a slide).
    here = files.index(deck.key_of("sandbox/paste-here"))
    page.evaluate(f"SlideDeck.go({here})")
    page.wait_for_function("SlideEditor.internal.text().includes('Paste here')")
    page.keyboard.press("Escape")
    page.evaluate("""(html) => { const d = new DataTransfer(); d.setData('text/html', html); d.setData('text/plain', 'Pasted words');
      document.body.dispatchEvent(SlideCore.pasteEvent(d)); }""", f'<p onclick="{P("paste-click")}">Pasted <b>words</b><img src="nothing.png" onerror="{P("paste-rich")}"></p><script>{P("paste-script")}</script>')
    page.wait_for_function("SlideEditor.internal.text().includes('Pasted')")
    pasted = page.evaluate("SlideEditor.internal.text()")
    expect("pwned" not in pasted, f"HTML pasted from elsewhere brought its handler or script in: {pasted[-300:]}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("""(html) => SlideCore.local.set('slide-deck-clip', { html: [html], text: '', slide: '' })""",
                  f'<div class="el el-picture" style="position:absolute; left:40px; top:40px; width:100px; height:80px"><img src="nothing.png" alt="" onerror="{P("paste-clip")}"></div>')
    page.evaluate("SlideEditor.host.clipIn()")
    page.wait_for_function("SlideEditor.internal.text().includes('paste-clip')")
    page.wait_for_timeout(300)
    expect(not page.evaluate(LEFT), "a thing pasted from the editor's clipboard is drawn with its handler")
    nothing_ran(page, "the editor, paste")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+s")
    page.wait_for_function("!SlideEditor.state().dirty", timeout=15000)

    # ---- the one-file export, opened from disk: written without any of it, and drawn without it
    out = os.path.join(scratch, "sandbox.html")
    made = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "sandbox", "--with-notes", "--out", out,
                           "--no-copy", "--no-thumbs", "--no-posters", "--no-pdf-backup", "--force"], capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": work})
    expect(made.returncode == 0 and "which slide-deck does not run" in made.stdout, f"the export: {made.stdout[-300:]} {made.stderr[-300:]}")
    written = json.loads(fixture.read(out).split("window.SLIDE_DECK = ", 1)[1].split(";</script>", 1)[0].replace("<\\/", "</").replace("<\\!--", "<!--")) if made.returncode == 0 else {"slides": []}
    held = [x["text"] for x in written["slides"] if "pwned" in x["text"] and "data-text" not in x["text"]]
    expect(written["slides"] and not held, f"the exported file holds a slide's attack: {held[:1]}")
    if made.returncode == 0:
        page = page_for()
        page.goto("file://" + out + "#/0")
        page.wait_for_selector("html.deck-ready")
        step_all(page, "the exported file")
        page.goto("file://" + out + "?single")
        page.wait_for_selector("html.deck-ready")
        step_all(page, "the exported file, presented")

    # ---- the validator names each attack as an error
    checked = subprocess.run([sys.executable, "-B", os.path.join(FORMAT, "validate.py"), work, "--json"], capture_output=True, text=True)
    found = json.loads(checked.stdout or "[]")
    found = found.get("findings", found) if isinstance(found, dict) else found
    for name in ATTACKS:
        mine = [x for x in found if f"/{name}/" in x.get("file", "") and x.get("level") == "error" and ("script" in x["text"] or "reader leaves it out" in x["text"])]
        expect(mine, f"the validator does not name the attack in {name}: {[x['text'] for x in found if name in x.get('file', '')][:4]}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
