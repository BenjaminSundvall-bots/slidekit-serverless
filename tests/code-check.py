#!/usr/bin/env python3
"""Try code blocks: syntax highlighting by language, with the theme's colours, overridden by hand.

A fixture library is made in a temporary git repository (fixture.py). Checked: highlighting
draws with nothing but this computer (every other address is refused) and in an exported file
opened from disk; a block without a language has it detected, and the editor's language tool
says so, sets one by hand (marked as such) and goes back to detecting; the theme's code colour
shows, and a change to it in the library's copy of the theme shows; a block's own style and a
single colour set by hand win over the theme, the editor marks them, and its Reset takes the
block back to the defaults; the theme editor has the code colours with their contrast; a block is typed in on the slide (a
second click, a double click, Enter, F2 or a letter), coloured as it is typed, by the layout and
by hand; its box is the card one sees, without an empty first line. Run by
`./slide check --browser`.

usage: code-check.py [--shots DIR]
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


def rgb(hex_colour):
    return "rgb({}, {}, {})".format(*(int(hex_colour[i:i + 2], 16) for i in (1, 3, 5)))


def click_away(page):
    """A click on nothing: the desk just left of the slide (the window's corner holds the mark, a link to the library)."""
    x, y = page.evaluate("(() => { const r = document.querySelector('section.present').getBoundingClientRect(); return [r.left - 12, r.top + r.height / 2]; })()")
    page.mouse.click(x, y)


def setup(work):
    # A block whose language is not said, and one with a style and a single colour of its own.
    # (each a slide of its own: one <section> with a unique id, as the format wants)
    deck.write_slide("examples/guess/slide.html", '<section id="guess">\n<div class="el el-text"><h2>Guess</h2></div>\n<div class="el el-code">\n  <pre><code>def area(r):\n    return 3.14159 * r * r\n</code></pre>\n</div>\n</section>\n')
    deck.write_slide("examples/own/slide.html", '<section id="own">\n'
                                                '<div class="el el-text"><h2>Own colours</h2></div>\n'
                                                '<div class="el el-code">\n'
                                                '  <pre class="code-style-github"><code class="language-python">def own():\n'
                                                '    return 1\n'
                                                '</code></pre>\n'
                                                '</div>\n'
                                                '<div class="el el-code">\n'
                                                '  <pre style="--code-keyword: #00aa00"><code class="language-python">def single():\n'
                                                '    return 2\n'
                                                '</code></pre>\n'
                                                '</div>\n'
                                                '</section>\n')
    # A block before a list, and one in two columns: neither may take more room than its lines.
    block = '<div class="el el-code"><pre><code class="language-python">def f(x):\n    return x * 2\n</code></pre></div>'
    deck.write_slide("examples/gap-plain/slide.html", f'<section id="gap-plain">\n<div class="el el-text"><h2>Plain</h2></div>\n{block}\n'
                                                      '<div class="el el-text">\n  <ul>\n    <li>after the code</li>\n  </ul>\n</div>\n</section>\n')
    deck.write_slide("examples/gap-two/slide.html", f'<section id="gap-two" class="two-col">\n  <div class="el el-text"><h2>Two</h2></div>\n  {block}\n'
                                                    '  <div class="el el-text">\n    <ul>\n      <li>beside</li>\n    </ul>\n  </div>\n</section>\n')
    # A language the highlighter does not come with (not among those guessed: theme/deck.js, DETECT).
    deck.write_slide("examples/later/slide.html", '<section id="later">\n<div class="el el-text"><h2>Later</h2></div>\n<div class="el el-code">\n  <pre><code class="language-elixir">defmodule Area do\n  def of(r), do: 3.14 * r * r\nend\n</code></pre>\n</div>\n</section>\n')
    deck.write_slide("examples/marked/slide.html", '<section id="marked">\n<div class="el el-text"><h2>Marked</h2></div>\n<div class="el el-code">\n  <pre><code class="language-python" data-noescape>a = <mark>1</mark>\n</code></pre>\n</div>\n</section>\n')
    # Boxes: short, a line longer than the slide, a width by hand, without data-trim but with a line break first, placed by hand.
    lines = '\nprint("Hello")\ndef foo(bar):\n    return bar\n'
    thing = lambda attrs="", trim=" data-trim", code=lines: f'<div class="el el-code"{attrs}><pre><code class="language-python"{trim}>{code}</code></pre></div>'  # noqa: E731
    deck.write_slide("examples/boxes/slide.html", '<section id="boxes">\n<div class="el el-text"><h2>Boxes</h2></div>\n' + "\n".join([
        thing(), thing(code=lines.replace("return bar", "return bar" + " + bar" * 60)), thing(' style="width: 500px"'), thing(trim=""),
        thing(' style="position:absolute;left:800px;top:120px;width:400px;height:200px"')]) + '\n</section>\n')
    manifest = deck.load("check")
    manifest["outline"] += [{"slide": "examples/guess/slide.html"}, {"slide": "examples/own/slide.html"}, {"slide": "examples/gap-plain/slide.html"}, {"slide": "examples/gap-two/slide.html"},
                            {"slide": "examples/later/slide.html"}, {"slide": "examples/marked/slide.html"}, {"slide": "examples/boxes/slide.html"}]
    deck.save("check", manifest)
    # A talk without any code: the highlighter is not loaded for it until a first block is inserted.
    deck.write_slide("examples/nocode/slide.html", '<section id="nocode">\n<div class="el el-text"><h2>No code yet</h2></div>\n</section>\n')
    deck.save("nocode", {"title": "No code", "meta": {"date": "auto"}, "outline": [{"slide": "examples/nocode/slide.html"}]})


def typing(s, at):
    """The words of a code block typed in on the slide: one Insert made, and one in the file with data-trim."""
    page = s.new_page(viewport=(1280, 720))
    page.goto(f"{s.base}/editor/?talk=check&slide=examples/code/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_selector("section.present pre code.hljs .hljs-keyword")

    def press(x=60, y=20, clicks=1):
        r = page.locator("section.present .el-code pre").first.bounding_box()
        page.mouse.click(r["x"] + x, r["y"] + y, click_count=clicks)
    source = lambda: page.evaluate("(() => { const d = new DOMParser().parseFromString(SlideEditor.internal.text(), 'text/html'); return [...d.querySelectorAll('pre code')].map((c) => c.textContent); })()")  # noqa: E731
    shown = lambda: page.evaluate("[...document.querySelectorAll('section.present pre code')].map((c) => c.textContent.replace(/\\n$/, ''))")  # noqa: E731
    on = lambda: page.evaluate("!!(document.activeElement && document.activeElement.closest('pre code.edit-typing'))")  # noqa: E731
    chosen = lambda: page.evaluate("getSelection().toString()")  # noqa: E731

    def out():
        page.keyboard.press("Escape")
        page.wait_for_function("!document.querySelector('.edit-typing')")
    was = source()
    # Every way in, each left with Esc and nothing changed; a first click only selects.
    ways = {}
    click_away(page)
    press()
    first = on()
    page.wait_for_timeout(600)
    press()
    ways["a second click"] = on() and chosen() == ""
    out()
    page.keyboard.press("Enter")
    ways["Enter"] = on() and "def greet" in chosen() and "Bitforce" in chosen()
    out()
    page.keyboard.press("F2")
    ways["F2"] = on() and "def greet" in chosen()
    out()
    page.keyboard.press("Escape")
    press(clicks=2)
    ways["a double click"] = on() and chosen() != "" and "\n" not in chosen()
    out()
    coloured = page.locator("section.present pre code .hljs-keyword").count() > 0
    expect(not first and all(ways.values()) and source() == was and coloured, f"a code block is typed in after {ways}, a first click only selects it ({first}), and nothing typed changes nothing")
    # Typing: Enter keeps the indentation, Tab and Shift+Tab move in and out, a paste is plain text, the colours follow.
    page.keyboard.press("Enter")
    page.keyboard.press("Control+End")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Enter")
    page.keyboard.type("def b(x):")
    page.keyboard.press("Enter")
    page.keyboard.press("Tab")
    page.keyboard.type("if x < 1 & x:")
    page.keyboard.press("Enter")
    page.keyboard.press("Tab")
    page.keyboard.type("return 1")
    page.keyboard.press("Enter")
    page.keyboard.press("Shift+Tab")
    page.evaluate("""() => { const d = new DataTransfer(); d.setData('text/plain', 'a = 1\\n    b = 2'); d.setData('text/html', '<p><b>a = 1</b></p><p>b = 2</p>');
      document.activeElement.dispatchEvent(SlideCore.pasteEvent(d)); }""")
    wanted = 'print(greet("Bitforce"))\ndef b(x):\n    if x < 1 & x:\n        return 1\n    a = 1\n    b = 2'
    live = page.evaluate("[document.querySelectorAll('.edit-typing .hljs-keyword').length, document.querySelector('.edit-typing').querySelectorAll('b, p, br, div').length]")
    typed = shown()[0]
    if fixture.ARGS.shots:
        page.screenshot(path=os.path.join(fixture.ARGS.shots, "code-typing.png"))
    fixture.until(lambda: typed.rstrip() in source()[0], 4)
    while_typing = on() and source()[0].endswith(wanted + "\n")
    out()
    page.wait_for_selector("section.present pre code.hljs .hljs-keyword")
    expect(typed.endswith(wanted) and live[0] >= 4 and live[1] == 0, f"the words typed, coloured: {typed!r}, {live}")
    expect(while_typing and source()[0].startswith(was[0].rstrip()) and source()[0].endswith(wanted + "\n"), f"and in the file, saved while it is typed, the lines around as they were: {source()[0]!r}")
    # Ctrl+Z while typing, then typing on.
    page.keyboard.press("Enter")
    page.keyboard.type("x = 5")
    replaced = shown()[0]
    page.keyboard.press("Control+z")
    page.wait_for_function("document.querySelector('.edit-typing') && document.querySelector('.edit-typing').textContent.includes('Bitforce')")
    expect(replaced == "x = 5" and on() and shown()[0].endswith(wanted), f"Enter chooses it all, a key replaces it, Ctrl+Z brings it back and typing goes on: {replaced!r}, {shown()[0]!r}")
    out()
    # The language chosen while typing keeps what was typed; line numbers go while it is typed in and come back.
    page.keyboard.press("Enter")
    page.keyboard.type("let q = 1")
    page.locator('.tb-context [data-tool="line-numbers"]').click()
    page.wait_for_function("SlideEditor.internal.text().includes('data-line-numbers')")
    kept = source()[0].strip()
    page.wait_for_selector("section.present pre code .hljs-ln-line, section.present pre code .hljs-ln-numbers")
    press(40, 16)
    if not on():
        page.wait_for_timeout(600)
        press(40, 16)
    page.keyboard.press("End")
    page.keyboard.type("0")
    out()
    page.wait_for_selector("section.present pre code .hljs-ln-line, section.present pre code .hljs-ln-numbers")
    expect(kept == "let q = 1" and source()[0].strip() == "let q = 10", f"a tool used while typing keeps what was typed, and line numbers do not get in: {kept!r}, {source()[0]!r}")
    # One that Insert → Code (C) makes, by the layout and by hand: a letter starts typing, over what it says.
    for by in ("Auto", "Manual"):
        click_away(page)
        page.keyboard.press("Escape")
        n = len(source())
        page.keyboard.press("c")
        page.wait_for_function("(n) => document.querySelectorAll('section.present pre').length === n + 1", arg=n)
        page.wait_for_timeout(200)
        mode = lambda: page.evaluate("(() => { const e = SlideEditor.host.selected; return e && /position/.test(e.getAttribute('style') || '') ? 'Manual' : 'Auto'; })()")  # noqa: E731
        if mode() != by:
            page.keyboard.press("Control+Shift+a")
            page.wait_for_timeout(300)
        page.keyboard.type("total = 3")
        now_typing, placed = on(), mode()
        out()
        expect(now_typing and placed == by and source()[-1].strip() == "total = 3" and len(source()) == n + 1, f"a new code block, {by}: a letter types in it: {source()}, {placed}, {now_typing}")
    # Markup of its own inside the code is not lost to typing: the block says where to change it.
    page.goto(f"{s.base}/editor/?talk=check&slide=examples/marked/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.locator("section.present pre").click()
    page.keyboard.press("Enter")
    page.wait_for_function("/markup of its own/.test(document.body.innerText)")
    expect(not on() and "<mark>" in page.evaluate("SlideEditor.internal.text()"), "code with markup inside it is left for the Code view")
    page.close()


BOXES = """[...document.querySelectorAll('section.present .el-code')].map((e) => {
  const r = (x) => { const b = x.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, code = e.querySelector('code');
  const body = r(e.parentElement), own = getComputedStyle(e.parentElement), by = (body[2] - body[0]) / e.parentElement.offsetWidth;
  return { box: r(e), card: r(code), start: body[0] + parseFloat(own.paddingLeft) * by, end: body[2] - parseFloat(own.paddingRight) * by, set: 500 * by, first: code.textContent.split('\\n')[0], scrolls: code.scrollWidth > code.clientWidth + 1 }; })"""


def first_block(s):
    """In a talk that had no code, a block inserted is coloured at once, without the page loaded again (2026-12-22)."""
    page = s.new_page(viewport=(1280, 720))
    page.goto(f"{s.base}/editor/?talk=nocode")
    page.wait_for_selector("html.deck-ready.editing")
    before = page.evaluate("[!!Reveal.getPlugin('highlight'), !!window.RevealHighlight]")
    click_away(page)
    page.keyboard.press("Escape")
    page.keyboard.press("c")
    try:
        page.wait_for_selector("section.present pre code.hljs .hljs-string", timeout=6000)
        coloured = True
    except Exception:  # noqa: BLE001
        coloured = False
    said = page.evaluate("document.body.innerText.includes('loaded again')")
    expect(before == [False, False] and coloured and not said, f"a first code block in a talk without code is coloured at once, the highlighter fetched then: before {before}, coloured {coloured}, told to reload {said}")
    page.keyboard.type("x = 'one'")
    page.wait_for_timeout(300)
    live = page.evaluate("document.querySelectorAll('.edit-typing .hljs-string').length")
    page.keyboard.press("Escape")
    expect(live >= 1, f"and it is coloured as it is typed in: {live}")
    page.close()


def boxes(s, n):
    """The thing and the card one sees are one box, in Auto, with a width by hand and placed by hand, shown and in the editor;
    no empty first line, also when the slide is drawn again."""
    page = s.new_page()
    same = lambda one: all(abs(a - b) < 1.5 for a, b in zip(one["box"], one["card"]))  # noqa: E731
    for where, url in (("shown", "/presentations/check/#/" + str(n)), ("in the editor", "/editor/?talk=check&slide=examples/boxes/slide.html")):
        page.goto(s.base + url)
        page.wait_for_selector("html.deck-ready section.present .el-code .hljs-built_in")
        page.wait_for_timeout(500)
        got = page.evaluate(BOXES)
        short, long, wide, bare, placed = got
        full = short["end"] - short["start"]
        size = lambda one: one["box"][2] - one["box"][0]  # noqa: E731
        expect(all(same(one) for one in got), f"{where}: a code block's box is its card: {got}")
        expect(all(abs(one["box"][0] - one["start"]) < 2 for one in got[:4]) and size(short) < full * 0.5 and abs(size(long) - full) < 2 and long["scrolls"] and not short["scrolls"]
               and abs(size(wide) - wide["set"]) < 1.5, f"{where}: in Auto it is as wide as its longest line, at most the column, from where the text starts; a width by hand is filled: {got}")
        expect(all(one["first"].startswith("print(") for one in got), f"{where}: no empty first line: {[one['first'] for one in got]}")
    page.locator("section.present .el-code").first.click()
    page.keyboard.press("Enter")
    page.wait_for_selector(".edit-typing")
    page.keyboard.press("ArrowRight")
    page.keyboard.type("  # more")
    page.keyboard.press("Escape")
    page.wait_for_function("!document.querySelector('.edit-typing') && SlideEditor.internal.text().includes('# more')")
    page.wait_for_timeout(300)
    after = page.evaluate(BOXES)
    kept = page.evaluate("SlideEditor.internal.text()")
    expect(after[0]["first"].startswith("print(") and same(after[0]) and "data-trim>\nprint(" in kept and "data-trim>\n\n" not in kept, f"drawn again after typing it has no empty line, and the file no other: {after[0]}, {kept[:400]!r}")
    page.close()


def main():
    s = fixture.session(setup=setup, viewport=(1280, 720))
    base, work, scratch, post = s.base, s.work, s.scratch, s.post
    files = deck.slide_files("check")
    at = {name: files.index(f"examples/{name}/slide.html") for name in ("code", "guess", "own", "gap-plain", "gap-two", "later", "boxes")}

    colour_of = ("(sel) => { const e = document.querySelector('section.present ' + sel); return e ? getComputedStyle(e).color : null; }")
    page = s.page
    # Nothing but this computer: highlighting must not need the internet.
    outside = []
    page.context.route("**/*", lambda route: route.continue_() if route.request.url.startswith((base, "data:", "blob:")) else (outside.append(route.request.url), route.abort()))

    def show(n):
        page.goto(f"{base}/presentations/check/#/{n}")
        page.reload()  # (only the hash changes between slides of one talk: loaded again, so a changed theme is read)
        page.wait_for_selector("html.deck-ready")
        page.wait_for_selector("section.present pre code.hljs")

    show(at["code"])
    expect(page.evaluate(colour_of, ".hljs-keyword") == rgb("#f92672") and not [u for u in outside if "highlight" in u or "hljs" in u],
           f"a Python block is highlighted offline, in the theme's colours: {page.evaluate(colour_of, '.hljs-keyword')} {outside[:3]}")
    # The highlighter is the split one (app/backend/fetch-vendor.py); a language it lacks is fetched once, on its own.
    loaded = []
    page.on("request", lambda request: loaded.append(request.url))
    show(at["later"])
    page.wait_for_selector("section.present pre code.hljs .hljs-keyword")
    wanted = [u for u in loaded if "/highlight" in u]
    expect(any(u.endswith("/vendor/highlight/highlight.js") for u in wanted) and [u for u in wanted if "/languages/" in u] == [f"{base}/vendor/highlight/languages/elixir.js"]
           and not [u for u in loaded if "dist/plugin/highlight" in u],
           f"a block in a language the highlighter lacks fetches that language alone, and is coloured: {wanted}")
    show(at["guess"])
    detected = page.evaluate("[...document.querySelector('section.present pre code').classList]")
    expect("language-python" in detected and page.locator("section.present .hljs-keyword").count() >= 1, f"a block without a language has it detected: {detected}")
    # A block is as tall as its lines: no background under the last one, nothing over what follows, not stretched to a column.
    fit = ("() => { const s = document.querySelector('section.present'), pre = s.querySelector('pre'), code = pre.querySelector('code'), ul = s.querySelector('ul');"
           " const p = pre.getBoundingClientRect(), c = code.getBoundingClientRect(), u = ul.getBoundingClientRect();"
           " return { codeBelowPre: c.bottom - p.bottom, listGap: u.top - p.bottom, overflow: code.scrollHeight - code.clientHeight, height: p.height,"
           " lines: (code.textContent.trim().split('\\n').length) * parseFloat(getComputedStyle(code).lineHeight) + parseFloat(getComputedStyle(code).paddingTop) * 2 }; }")
    show(at["gap-plain"])
    plain = page.evaluate(fit)
    expect(plain["codeBelowPre"] <= 1 and plain["listGap"] >= 0 and plain["overflow"] <= 1 and plain["height"] <= plain["lines"] + 4,
           f"a block before a list is as tall as its lines and stays above the list: {plain}")
    show(at["gap-two"])
    two = page.evaluate(fit)
    expect(two["codeBelowPre"] <= 1 and two["overflow"] <= 1 and two["height"] <= two["lines"] + 4,
           f"a block in two columns is not stretched to the column's height: {two}")
    show(at["own"])
    styled = page.evaluate("[...document.querySelectorAll('section.present pre')].map((p) => getComputedStyle(p.querySelector('.hljs-keyword')).color)")
    expect(styled == [rgb("#cf222e"), rgb("#00aa00")], f"a block's own style and a single colour set by hand win over the theme: {styled}")

    # The theme's colour, changed in the library's copy of the theme.
    liu = json.load(open(os.path.join(deck.APP, "theme", "themes", "liu", "theme.json")))
    liu["code"]["keyword"] = "#123456"  # (one palette per theme: light and dark are themes of their own)
    code, answer = post("/api/look/save", {"kind": "theme", "name": "liu", "data": liu})
    show(at["code"])
    expect(code == 200 and page.evaluate(colour_of, ".hljs-keyword") == rgb("#123456"), f"a theme's code colour shows: {answer}")
    show(at["own"])
    expect(page.evaluate("getComputedStyle(document.querySelector('section.present pre .hljs-keyword')).color") == rgb("#cf222e"),
           "a block's own style still wins over the changed theme")

    # The editor: the language detected, set by hand, and back; colours set by hand, marked, and Reset.
    page.goto(f"{base}/editor/?talk=check&slide=examples/guess/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_selector("section.present pre code.hljs")
    page.locator("section.present pre").click()
    page.wait_for_selector('.tb-context [data-tool="language"]')
    text = lambda: page.evaluate("window.SlideEditor.internal.text()")  # noqa: E731
    tool = lambda name: page.locator(f'.tb-context [data-tool="{name}"]')  # noqa: E731
    expect("auto: python" in tool("language").inner_text() and not tool("language").evaluate("(b) => b.classList.contains('on')"),
           f"the language tool says the language was detected: {tool('language').inner_text()!r}")
    tool("language").click()
    page.locator('.tb-menu [data-item="javascript"]').click()
    page.wait_for_function("window.SlideEditor.internal.text().includes('language-javascript')")
    page.locator("section.present pre").click()
    expect(tool("language").evaluate("(b) => b.classList.contains('on')") and "set by hand" in tool("language").get_attribute("title"),
           "a language set by hand is marked as such")
    tool("code-colours").click()
    page.locator('.tb-menu [data-item="style-one-dark"]').click()
    page.wait_for_function("window.SlideEditor.internal.text().includes('code-style-one-dark')")
    page.locator("section.present pre").click()
    expect(tool("code-colours").evaluate("(b) => b.classList.contains('on')") and tool("code-reset").is_enabled(), "a style set by hand is marked, and Reset is offered")
    if fixture.ARGS.shots:
        page.wait_for_selector("section.present pre code.hljs .hljs-keyword")
        s.shot("code-highlighting")
    tool("code-reset").click()
    page.wait_for_function("!window.SlideEditor.internal.text().includes('language-javascript') && !window.SlideEditor.internal.text().includes('code-style')")
    expect("<pre><code>" in text(), f"Reset takes the block back to the defaults: {text()!r}")
    page.keyboard.press("Control+s")
    page.wait_for_timeout(500)
    expect("<pre><code>" in deck.read_slide("examples/guess/slide.html"), "and that is what is saved")

    typing(s, at)
    first_block(s)
    boxes(s, at["boxes"])

    # The theme editor (the Themes panel, editor/theme-panel.js): the code colours under Advanced, each a swatch
    # opening the one colour picker (core/colour.js).
    page.goto(f"{base}/editor/?talk=check&look=theme:liu")
    page.wait_for_selector(".tp-advanced", timeout=15000)
    page.evaluate("document.querySelector('.tp-advanced').open = true")
    keyword = page.locator(".tp-pick[data-code='keyword']")
    keyword.wait_for()
    expect(keyword.get_attribute("data-hex") == "#123456", f"the theme editor shows the theme's code colours: {keyword.get_attribute('data-hex')}")
    comment = page.locator(".tp-pick[data-code='comment']")
    comment.click()
    page.locator(".cp-picker [aria-label='#434343']").click()
    page.wait_for_timeout(300)
    expect(comment.get_attribute("data-hex") == "#434343" and page.locator(".cp-picker").count() == 0, "a code colour picked in the colour picker is not the theme's")

    # An exported file, opened from disk with no server: highlighted, in the theme's colours.
    exported = os.path.join(scratch, "check.html")
    made = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--out", exported],
                          capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": work})
    page = s.new_page(viewport=(1280, 720))
    page.context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(("file:", "data:", "blob:")) else route.abort())
    page.goto(f"file://{exported}#/{at['guess']}")
    page.wait_for_selector("section.present pre code.hljs .hljs-keyword", timeout=15000)
    expect(made.returncode == 0 and page.evaluate(colour_of, ".hljs-keyword") == rgb("#123456"), f"the exported file is highlighted offline, in the theme's colours: {made.returncode} {(made.stdout + made.stderr)[-300:]}")
    page.goto(f"file://{exported}#/{at['later']}")
    page.wait_for_selector("section.present pre code.hljs .hljs-keyword", timeout=15000)
    inside = open(exported, encoding="utf-8").read()
    expect("registerLanguage(`elixir`" in inside and "registerLanguage(`erlang`" not in inside,
           "the exported file holds the one language it lacks that its slides name, and colours that block offline")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
