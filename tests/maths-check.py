"""Maths edited in place (0.2, core 6; editor/maths.js), with real keys and clicks on a copy of the
fixture:

- an equation chosen and clicked again (or Enter) opens a TeX strip right above it; the formula is drawn
  anew at every key; while the TeX is not valid the last good drawing stays, dimmed, the error is
  said in plain words and the culprit is underlined;
- Enter takes the TeX in, Esc keeps the edit and leaves, a click outside takes it in; one undo step;
- Insert → Equation opens the field with the example chosen, to type over;
- quick buttons and the symbol search insert at the cursor ("integral" → \\int);
- $…$ typed in text becomes inline maths once the closing $ is typed, by Pandoc's rule ("$5 and
  $10" stays text, a digit right after makes it a price again, \\$ is a dollar), $$…$$ on its own
  line an equation; pasted text too; the file keeps \\( \\) and \\[ \\]; Preferences can turn it off;
- text with maths in it is typed in (no longer "drawn from the file"), its maths one piece: an
  arrow, Backspace or a click onto inline maths opens it in the text as its $…$ (no popup), the
  drawing small above it and live, the error said there; → past it, Esc or Enter draws it again;
  Ctrl+Z takes back what was typed in it, also while it is open.

    uv run --quiet --with playwright==1.64.1 python -B tests/maths-check.py [--shots DIR]
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(prefs={"editor.autosave": False}, viewport=(1400, 900), permissions=["clipboard-read", "clipboard-write"], timeout=8000,
                        url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing")
    page = s.page
    frames = lambda: fixture.frames(page)  # noqa: E731
    state, text = s.state, s.text
    key = lambda k: (page.keyboard.press(k), frames())  # noqa: E731
    typed = lambda s: (page.keyboard.type(s), frames())  # noqa: E731
    field = lambda: page.locator(".maths-field").count() > 0  # noqa: E731
    shot = lambda name: s.shot(f"maths-{name}")  # noqa: E731
    drawn_tex = lambda sel: page.evaluate("(s) => [...document.querySelectorAll(s + ' annotation')].map((a) => a.textContent)", sel)  # noqa: E731

    def set_slide(body):
        s.set_text("<section>\n" + body + "\n</section>\n", 400)

    def choose_and_type(locator):
        loc = page.locator(locator).first
        loc.click()
        frames()
        if not state()["typing"] and not field():
            loc.click()
            frames()

    # ---- the pure logic: Pandoc's money rule, the plain words, the search
    cases = page.evaluate("""() => {
              const d = (s) => SlideMaths.dollars(s).map((p) => p.tex !== undefined ? (p.display ? '[' + p.tex + ']' : '(' + p.tex + ')') : p.text).join('|');
              return { a: d('$5 and $10'), b: d('let $x^2$ be'), c: d('$x$5'), d: d('a \\\\$ sign'), e: d('$ x$'), f: d('$$E=mc^2$$'), g: d('$a$ and $b$') };
            }""")
    expect(cases["a"] == "$5 and $10", f"'$5 and $10' should stay text: {cases['a']}")
    expect(cases["b"] == "let |(x^2)| be", f"'let $x^2$ be' should hold maths: {cases['b']}")
    expect(cases["c"] == "$x$5", f"'$x$5' (closing $ before a digit) should stay text: {cases['c']}")
    expect(cases["d"] == "a $ sign", f"'\\$' should be a dollar: {cases['d']}")
    expect(cases["e"] == "$ x$", f"'$ x$' (a space after the opening $) should stay text: {cases['e']}")
    expect(cases["f"] == "[E=mc^2]", f"'$$…$$' should be an equation: {cases['f']}")
    expect(cases["g"] == "(a)| and |(b)", f"two pieces of maths in a line: {cases['g']}")
    page.evaluate("SlideMaths.ready()")
    found = page.evaluate("['integral', 'approximately', 'real numbers', 'not equal', 'alpha'].map((q) => (SlideMaths.search(q)[0] || {}).insert)")
    expect(found == ["\\int", "\\approx", "\\mathbb{R}", "\\ne", "\\alpha"], f"the symbol search's first hits: {found}")
    said = page.evaluate("(() => { try { katex.renderToString('\\\\frac{a', {throwOnError: true}); } catch (e) { return SlideMaths.plain(e); } })()")
    expect("not closed" in (said or ""), f"KaTeX's error for an unclosed brace in plain words: {said}")

    # ---- an equation clicked again: the field, the formula drawn at every key
    set_slide("<h2>Maths</h2>\n<p>\\[ E = m c^2 \\]</p>\n<p>Text after</p>")
    # One click selects it: its TeX shown under it by itself (RELAY: the strip appears automatically).
    page.locator("section.present .katex-display").first.click()
    frames()
    slide_peek = page.locator(".mf-peek-slide .mf-peek-tex")
    eq_box = page.locator("section.present .katex-display").first.bounding_box()
    peek_box = page.locator(".mf-peek-slide").bounding_box() if slide_peek.count() else None
    expect(slide_peek.count() == 1 and slide_peek.text_content() == "E = m c^2" and peek_box and peek_box["y"] >= eq_box["y"] + eq_box["height"],
           f"a selected equation does not show its TeX under it: {slide_peek.count()} {peek_box} {eq_box}")
    page.keyboard.press("Escape")
    frames()
    expect(page.locator(".mf-peek-slide").count() == 0, "the equation's TeX stayed after Esc unselected it")
    # A second click types in it as the text it is (equations are text, Benjamin via RELAY, 2026-12-03): the
    # equation selected whole, its field open above it, the keys still in the text; Tab types in the TeX.
    picked = lambda: page.evaluate("SlideMaths.picked ? SlideMaths.texOf(SlideMaths.picked) : null")  # noqa: E731
    in_field = lambda: page.evaluate("document.activeElement === document.querySelector('.maths-field .mf-tex')")  # noqa: E731
    choose_and_type("section.present .katex-display")
    expect(page.locator(".mf-peek-slide").count() == 0, "the equation's TeX strip stayed beside the open field")
    expect(field() and state()["typing"] and picked() == "\\[ E = m c^2 \\]" and not in_field(),
           f"a second click on an equation of its own did not type in it with the equation selected: {field()} {state()['typing']} {picked()}")
    area = page.locator(".maths-field .mf-tex")
    expect(area.input_value().strip() == "E = m c^2", f"the field does not hold the equation's TeX: {area.input_value()!r}")
    # The caret on an equation (Benjamin via RELAY, 2026-12-04): a small popup with its TeX and "Tab to edit" only,
    # no search or symbols; the floating toolbar and the row stay.
    compact = lambda: page.locator(".maths-field.mf-compact").count() == 1  # noqa: E731
    float_shown = lambda: page.evaluate("(() => { const f = document.querySelector('.edit-float'); return !!f && !f.hidden && f.getBoundingClientRect().width > 0 && getComputedStyle(f).display !== 'none'; })()")  # noqa: E731
    # (the row's text tools: a line holding only an equation has the text's tools like any other line, Benjamin via RELAY, 2026-12-04)
    row_shown = lambda: page.evaluate("[...document.querySelectorAll(\".tb-context [data-tool='bold']\")].some((b) => b.getBoundingClientRect().width > 0)")  # noqa: E731
    hint = lambda: page.locator(".maths-field .mf-hint").inner_text()  # noqa: E731
    full_tools = lambda: page.locator(".maths-field .mf-find").is_visible() and page.locator(".maths-field .mf-quick").first.is_visible()  # noqa: E731
    expect(compact() and not full_tools() and hint() == "Tab to edit", f"the selected equation's popup is not the small one with its TeX and Tab to edit: {compact()} {full_tools()} {hint()!r}")
    expect(float_shown() and row_shown(), f"the text's toolbars went when the equation was selected: float {float_shown()} row {row_shown()}")
    box_eq = page.locator("section.present .katex-display").first.bounding_box()
    box_field = page.locator(".maths-field").bounding_box()
    box_float = page.locator(".edit-float").bounding_box()
    beside = box_field["y"] + box_field["height"] <= box_eq["y"] + 2 or box_field["y"] >= box_eq["y"] + box_eq["height"] - 2
    overlaps = not (box_field["y"] + box_field["height"] <= box_float["y"] or box_field["y"] >= box_float["y"] + box_float["height"]
                    or box_field["x"] + box_field["width"] <= box_float["x"] or box_field["x"] >= box_float["x"] + box_float["width"])
    expect(beside and not overlaps, f"the popup is not beside the equation, clear of the floating toolbar: {box_eq} {box_field} {box_float}")
    shot("0-compact")
    steps = state()["steps"]
    key("Tab")
    expect(in_field(), "Tab on the selected equation did not type in its TeX")
    expect(not compact() and full_tools() and page.locator(".maths-field .mf-own").is_visible(), "Tab did not open the full editor (search, symbols, On its own line)")
    expect(float_shown() and row_shown(), "the text's toolbars went when the full editor opened")
    key("Control+a")
    typed("\\frac{a}{b}")
    expect(drawn_tex("section.present p") == ["\\frac{a}{b}"], f"the slide did not draw the TeX as it was typed: {drawn_tex('section.present p')}")
    shot("1-typing")
    # Not valid: the last good drawing stays, dimmed; the error in plain words; its culprit underlined.
    key("End")
    typed("^")
    expect(page.locator("section.present .maths-stale").count() == 1, "TeX that is not valid did not dim the last good drawing")
    expect(drawn_tex("section.present p") == ["\\frac{a}{b}"], f"the last good drawing was not kept: {drawn_tex('section.present p')}")
    err = page.locator(".maths-field .mf-error")
    expect(err.is_visible() and "^ needs something after it" in err.inner_text(), f"the error is not said in plain words: {err.inner_text() if err.count() else None}")
    expect(page.locator(".maths-field .mf-mirror mark").count() == 1, "the culprit is not underlined")
    shot("2-error")
    key("Backspace")
    expect(page.locator("section.present .maths-stale").count() == 0 and not err.is_visible(), "fixing the TeX did not take the error away")
    # Tab in the TeX does nothing for now: the keys stay, nothing typed. Esc folds the editor back to the small
    # popup, the equation still selected and the keys in the text; Esc lets it go, Esc ends typing.
    key("Tab")
    expect(in_field() and not compact() and area.input_value() == "\\frac{a}{b}", f"Tab in the TeX did not keep the keys there: {in_field()} {area.input_value()!r}")
    key("Escape")
    expect(field() and compact() and not in_field() and picked() == "\\[\\frac{a}{b}\\]" and state()["typing"],
           f"Esc in the TeX did not fold back to the small popup with the equation selected: {compact()} {in_field()} {picked()} {state()} {page.evaluate('document.activeElement.outerHTML.slice(0, 120)')}")
    expect(float_shown() and row_shown(), "the text's toolbars went after Esc folded the editor")
    key("Escape")
    expect(not field() and picked() is None and state()["typing"], "a second Esc did not let the equation go, typing on")
    key("Escape")
    expect(not state()["typing"], "Esc, Esc did not end typing")
    expect("<p>\\[\\frac{a}{b}\\]</p>" in text(), f"the edit was not kept as a display line: {text()}")
    expect(state()["steps"] == steps + 1, f"one step for the edit: {state()}")
    key("Control+z")
    expect("<p>\\[ E = m c^2 \\]</p>" in text(), f"one Ctrl+Z did not undo the edit: {text()}")
    # The line selected shows the text's tools, no Maths set (Benjamin via RELAY, 2026-12-04); Enter types in it as in
    # any line, its equation selected with the small popup; Tab its TeX; Shift+Enter a new line (\\); Enter keeps it.
    expect(state()["selected"] == "p", f"after Ctrl+Z the equation should still be selected: {state()}")
    expect(row_shown() and page.locator(".tb-context [data-tool='tex']").count() == 0, "a line holding only an equation does not show the text's tools in the row")
    key("Enter")
    frames()
    expect(field() and compact() and not in_field() and state()["typing"], "Enter on a line holding only an equation did not type in it with the equation selected")
    key("Tab")
    expect(field() and in_field(), "Tab after Enter did not type in the equation's TeX")
    key("End")
    key("Shift+Enter")
    typed("F = m a")
    expect("\\\\\n" in area.input_value(), f"Shift+Enter did not start a new line of the equation: {area.input_value()!r}")
    key("Enter")
    expect(not field() and state()["typing"], "Enter in the TeX did not keep it and go on typing")
    key("Escape")
    expect("E = m c^2 \\\\ F = m a" in text(), f"Enter did not take the TeX in, on one line in the file: {text()}")
    # A click outside takes it in too.
    choose_and_type("section.present .katex-display")
    key("Tab")
    key("Control+a")
    typed("x+y")
    page.mouse.click(1000, 600)  # (an empty part of the slide)
    frames()
    expect(not field() and "<p>\\[x+y\\]</p>" in text(), f"a click outside did not take the TeX in: {text()}")
    # The old form $$…$$ is written \[ \] once edited.
    set_slide("<h2>Old</h2>\n<p>$$a+b$$</p>")
    choose_and_type("section.present .katex-display")
    key("Tab")
    typed("+c")
    key("Escape")
    key("Escape")
    key("Escape")
    expect("<p>\\[a+b+c\\]</p>" in text(), f"an old $$…$$ edited is not written \\[ \\]: {text()}")
    set_slide("<h2>Maths</h2>\n<p>\\[x+y\\]</p>")

    # ---- quick buttons and the symbol search, at the cursor
    choose_and_type("section.present .katex-display")
    key("Tab")
    key("Control+a")
    typed("a")
    key("Shift+Home")
    page.click('.maths-field .mf-quick[aria-label="Fraction"]')
    frames()
    typed("b")
    expect(area.input_value() == "\\frac{a}{b}", f"the Fraction button did not put the chosen 'a' in its first slot and the cursor in the next: {area.input_value()!r}")
    key("End")
    typed(" ")
    page.click(".maths-field .mf-find")
    typed("approximately")
    shot("3-search")
    key("Enter")
    typed("1")
    expect(area.input_value() == "\\frac{a}{b} \\approx 1", f"the symbol search did not insert at the cursor: {area.input_value()!r}")
    key("Enter")
    key("Escape")
    expect("<p>\\[\\frac{a}{b} \\approx 1\\]</p>" in text(), f"quick button and search result not in the file: {text()}")

    # ---- Insert → Equation with nothing typed in: a new text box placed by hand holding one display formula, \[ \]
    # (there is no equation thing: Benjamin (RELAY), 2026-12-10), its field open with the example chosen to type over
    set_slide("<h2>Insert</h2>")
    page.keyboard.press("Alt+N")
    frames()
    page.click('.tb-menu [data-item="ins-maths"], .tb-menu [data-item="maths"]')
    page.wait_for_timeout(500)
    sel_now = lambda: page.evaluate("(() => { const a = document.querySelector('.maths-field .mf-tex'); return a ? a.value.slice(a.selectionStart, a.selectionEnd) : null; })()")  # noqa: E731
    expect(field() and in_field() and sel_now() == "x", f"Insert → Equation did not open the new equation's TeX, the example chosen: {field()} {sel_now()!r}")
    typed("a^2 + b^2 = c^2")
    key("Enter")
    expect(state()["typing"] and not field(), "Enter in a new equation's TeX did not go back to typing the text box")
    key("Escape")
    made = re.search(r"<div class=\"el el-text\" ([^>]*)><p>\\\[a\^2 \+ b\^2 = c\^2\\\]</p>", text())
    expect(made and "position:absolute" in made.group(1) and "el-equation" not in text(),
           f"Insert → Equation did not make a text thing placed by hand (el-text) holding \\[ \\]: {text()}")
    # "On its own line" swaps \[ \] and \( \): unticked, the formula inline in the line; ticked again, the display line.
    choose_and_type("section.present p .katex-display")
    own = page.locator(".maths-field .mf-own input")
    expect(own.count() == 1 and not own.is_visible(), "the small popup shows the On its own line switch")
    key("Tab")
    expect(own.count() == 1 and own.is_visible() and own.is_checked(), "the full editor has no ticked On its own line switch")
    own.click()
    frames()
    key("Escape")
    key("Escape")
    key("Escape")
    expect(re.search(r"<p[^>]*>\\\(a\^2 \+ b\^2 = c\^2\\\)</p>", text()), f"On its own line unticked did not write \\( \\): {text()}")
    choose_and_type("section.present p .katex")
    key("Tab")
    page.locator(".maths-field .mf-own input").click()
    frames()
    expect(page.locator("section.present p .katex-display").count() == 1, "On its own line did not draw the equation as a display line")
    shot("10-own-line")
    key("Escape")
    key("Escape")
    key("Escape")
    expect(re.search(r"<p[^>]*>\\\[a\^2 \+ b\^2 = c\^2\\\]</p>", text()) and "el-equation" not in text(), f"On its own line did not write \\[ \\] again (in a text): {text()}")
    # In a line with words, On its own line never splits it (Benjamin via RELAY, 2026-12-04): the equation is drawn
    # on a centred line of its own inside the same paragraph, as LaTeX draws display maths mid-paragraph; in a
    # list's point alike (one bullet, one build step).
    set_slide('<h2>Own line</h2>\n<div class="text-box" style="position:absolute; left:100px; top:200px; width:700px"><p>Before \\(x\\) after</p></div>')
    choose_and_type("section.present .text-box p")
    page.locator("section.present .text-box .katex").click()
    frames()
    key("Tab")
    page.locator(".maths-field .mf-own input").click()
    frames()
    drawn = page.evaluate("""(() => { const ps = document.querySelectorAll('section.present .text-box p'), d = document.querySelector('section.present .text-box p .katex-display'), s = d && getComputedStyle(d);
              return { ps: ps.length, display: s && s.display, align: s && s.textAlign }; })()""")
    expect(drawn == {"ps": 1, "display": "block", "align": "center"}, f"On its own line in a line with words is not a centred line inside the same paragraph: {drawn}")
    key("Escape")
    key("Escape")
    key("Escape")
    flat_now = re.sub(r"\s*\n\s*", "", text())
    expect(re.search(r"<p>Before \\\[x\\\] after</p>", flat_now), f"On its own line split the line around the equation: {flat_now[:300]!r}")
    set_slide("<h2>Own line</h2>\n<ul><li>One \\(y\\) two</li><li>Three</li></ul>")
    choose_and_type("section.present li")
    page.locator("section.present li .katex").click()
    frames()
    key("Tab")
    page.locator(".maths-field .mf-own input").click()
    frames()
    key("Escape")
    key("Escape")
    key("Escape")
    flat_now = re.sub(r"\s*\n\s*", "", text())
    expect(re.search(r"<li>One \\\[y\\\] two</li><li>Three</li>", flat_now), f"On its own line in a list's point did not stay one point: {flat_now[:300]!r}")

    # ---- a $ typed is a $ (the dollars that typed maths are gone for now)
    set_slide("<h2>Dollars</h2>\n<p>Words</p>")
    choose_and_type("section.present p")
    expect(state()["typing"], "a paragraph was not typed in")
    key("End")
    typed(" let $x^2$ be, $5")
    expect(page.locator("section.present p .katex").count() == 0, "a $ typed made maths")
    key("Escape")
    t = text()
    expect("<p>Words let $x^2$ be, $5</p>" in t, f"the dollars typed are not plain dollars in the file: {t}")
    # With Preferences → editor.maths.inline-source (the old way, until the selected-whole section below):
    # text with maths in it is typed in; an arrow onto the maths opens it in the text as its
    # $…$ (no popup), the drawing small above it, live; → past its closing $ draws it again.
    page.evaluate("SlideCore.prefs()['editor.maths.inline-source'] = true")
    source = lambda: page.evaluate("(document.querySelector('.mf-source') || {}).textContent || null")  # noqa: E731
    preview = lambda: page.evaluate("[...document.querySelectorAll('.mf-preview annotation')].map((a) => a.textContent)")  # noqa: E731
    set_slide("<h2>Inline</h2>\n<p>Let \\(n\\) be big</p>")
    choose_and_type("section.present p")
    expect(state()["typing"], "text with maths in it is not typed in")
    key("Home")
    for _ in range(4):
        key("ArrowRight")
    key("ArrowRight")
    expect(source() == "$n$" and not field(), f"→ onto inline maths did not open it as $…$ in the text: {source()} (a field: {field()})")
    expect(preview() == ["n"], f"the small drawing above the $…$: {preview()}")
    key("ArrowRight")  # (past the n: → from the left puts the cursor after the opening $)
    typed("+1")
    expect(source() == "$n+1$" and preview() == ["n+1"], f"the $…$ typed in, its drawing live: {source()} {preview()}")
    box_src = page.locator(".mf-source").bounding_box()
    box_pre = page.locator(".mf-preview").bounding_box()
    expect(box_pre["y"] + box_pre["height"] <= box_src["y"] + 1, f"the drawing is not above the $…$: {box_src} {box_pre}")
    typed("^")
    err = page.locator(".mf-preview .mf-error")
    expect(err.is_visible() and "^ needs something after it" in err.inner_text() and preview() == ["n+1"], "not valid: the last good drawing and the error in plain words above the $…$")
    shot("5-inline")
    key("Backspace")
    key("ArrowRight")  # (past the closing $)
    key("ArrowRight")  # out: drawn again
    expect(source() is None and page.locator(".mf-preview").count() == 0 and state()["typing"], "→ past the closing $ did not draw the maths again and go on typing")
    typed("!")
    key("Escape")
    expect("<p>Let \\(n+1\\)! be big</p>" in text(), f"typing on after the maths: {text()}")
    key("Control+z")
    expect("<p>Let \\(n\\) be big</p>" in text(), f"Ctrl+Z did not take back what was typed in the maths: {text()}")
    # Backspace into maths opens it; its characters go one by one, and with all gone the maths is gone.
    set_slide("<h2>Inline</h2>\n<p>Let \\(n+1\\)! be big</p>")
    choose_and_type("section.present p")
    # (The second click landed on the maths as a double click: it opens as its $…$, the TeX chosen.)
    expect(source() == "$n+1$" and page.evaluate("getSelection().toString()") == "n+1", f"a double click on inline maths: {source()}")
    key("End")
    for _ in range(8):  # ("! be big")
        key("ArrowLeft")
    key("Backspace")
    expect(source() == "$n+1$", f"Backspace into inline maths did not open it: {source()}")
    for _ in range(4):
        key("Backspace")
    key("Delete")
    key("Escape")
    key("Escape")
    expect("<p>Let ! be big</p>" in text(), f"the emptied maths is still in the file: {text()}")
    # A click on inline maths while typing opens it; Esc draws it again and typing goes on; Esc again ends typing.
    set_slide("<h2>Inline</h2>\n<p>Let \\(n\\) be big</p>")
    choose_and_type("section.present p")
    page.locator("section.present p .katex").click()
    frames()
    expect(source() == "$n$", f"a click on inline maths while typing did not open it: {source()}")
    key("Escape")
    expect(source() is None and state()["typing"], "Esc in the $…$ should draw it again and keep typing")
    key("Escape")
    expect(not state()["typing"], "a second Esc should end typing")
    # Ctrl+Z while the $…$ is open: what was typed is taken back, nothing of the $…$ left on the page.
    choose_and_type("section.present p")
    page.locator("section.present p .katex").click()
    frames()
    typed("2")
    key("Control+z")
    undone = lambda: "<p>Let \\(n\\) be big</p>" in text() and page.locator(".mf-preview").count() == 0 and source() is None  # noqa: E731
    expect(fixture.until(undone, 3), f"Ctrl+Z across the open $…$: {text()}")
    key("Escape")
    key("Escape")
    # The equation at the cursor (the row's Style group, Insert → Equation while typing): $x$ with the x chosen.
    choose_and_type("section.present p")
    key("End")
    page.evaluate("SlideEditor.host.inlineMaths()")
    frames()
    expect(source() == "$x$" and page.evaluate("getSelection().toString()") == "x", f"the equation at the cursor did not open as $x$, x chosen: {source()}")
    typed("\\pi")
    key("Enter")
    key("Escape")
    expect("be big\\(\\pi\\)</p>" in text(), f"the equation at the cursor: {text()}")
    # Pasted: dollars stay dollars.
    set_slide("<h2>Paste</h2>\n<p>Start</p>")
    choose_and_type("section.present p")
    key("End")
    page.evaluate("navigator.clipboard.writeText(' and $a+b$ and $3 or $4')")
    key("Control+v")
    frames()
    key("Escape")
    expect("<p>Start and $a+b$ and $3 or $4</p>" in text(), f"pasted dollars should stay dollars: {text()}")
    # ---- the same in the speaker notes and the slide notes
    set_slide("<h2>Notes</h2>\n<p>Body</p>")
    page.click(".notes-area")
    frames()
    typed("Remember ")
    page.evaluate("SlideMaths.atCursor()")
    frames()
    typed("E=mc^2")
    key("Enter")
    typed(" here")
    page.wait_for_timeout(400)
    expect('<aside class="notes">Remember \\(E=mc^2\\) here</aside>' in text(), f"maths at the cursor in the speaker notes: {text()}")
    expect(page.locator(".notes-area .katex").count() == 1, "the speaker notes' maths is not drawn while writing")
    for _ in range(6):  # (" here", then into the maths)
        key("ArrowLeft")
    expect(source() == "$E=mc^2$", f"← into the speaker notes' maths did not open its $…$: {source()}")
    typed("+x")
    key("Enter")
    page.wait_for_timeout(400)
    expect('<aside class="notes">Remember \\(E=mc^2+x\\) here</aside>' in text(), f"the speaker notes' maths edited in place: {text()}")
    key("Escape")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_timeout(600)
    here = page.locator(".hd-section.current .hd-text")
    here.click()
    frames()
    key("Control+End")
    typed("Area ")
    page.evaluate("SlideMaths.atCursor()")
    frames()
    typed("\\pi r^2")
    key("Enter")
    typed(".")
    page.wait_for_timeout(400)
    expect("\\(\\pi r^2\\)" in text() and 'class="lecture-notes"' in text(), f"maths at the cursor in the slide notes: {text()}")
    expect(here.locator(".katex").count() == 1, "the slide notes' maths is not drawn while writing")
    shot("6-lecture-notes")
    key("ArrowLeft")
    key("ArrowLeft")
    expect(source() == "$\\pi r^2$", f"← into the slide notes' maths did not open its $…$: {source()}")
    key("Escape")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_timeout(400)

    # ---- by default (RELAY for Benjamin, 2026-12-03) maths in text is selected whole as the cursor passes
    page.evaluate("SlideCore.prefs()['editor.maths.inline-source'] = false")
    picked = lambda: page.evaluate("SlideMaths.picked ? SlideMaths.texOf(SlideMaths.picked) : null")  # noqa: E731
    set_slide("<h2>Pick</h2>\n<p>Let \\(n^2\\) be big</p>")
    choose_and_type("section.present p")
    key("Home")
    before = page.locator("section.present p").bounding_box()
    for _ in range(5):  # ("Let " and onto the maths)
        key("ArrowRight")
    frames()
    area = page.locator(".maths-field .mf-tex")
    in_text = lambda: page.evaluate("document.activeElement === document.querySelector('section.present p')")  # noqa: E731
    in_field = lambda: page.evaluate("document.activeElement === document.querySelector('.maths-field .mf-tex')")  # noqa: E731
    expect(picked() == "\\(n^2\\)" and field() and area.input_value() == "n^2", f"→ onto inline maths did not select it whole with its field open above it: {picked()} {field()}")
    expect(in_text() and page.locator(".mf-peek").count() == 0, "selecting the maths took the keys from the text, or showed the old TeX strip")
    expect(page.locator("section.present p").bounding_box() == before and page.locator(".mf-source").count() == 0, "selecting the maths moved the text, or opened its $…$")
    painted = page.evaluate("(() => { const n = document.querySelector('section.present p .katex .mord'), s = getComputedStyle(n, '::selection'); return [s.backgroundColor, s.color === getComputedStyle(n).color]; })()")
    expect(painted == ["rgba(0, 0, 0, 0)", True], f"the browser's selection is painted over the selected maths, or hides its glyphs: {painted}")
    expect(page.locator(".mf-lit").count() == 0, "the selected maths lit a piece before its TeX was typed in")
    expect(compact() and hint() == "Tab to edit" and float_shown() and row_shown(), f"the caret on inline maths: not the small popup, or the toolbars went: {compact()} {hint()!r} {float_shown()} {row_shown()}")
    shot("7-picked")
    key("ArrowRight")
    typed("!")
    after = page.evaluate("document.querySelector('section.present p').textContent")
    expect(picked() is None and not field() and after.endswith("! be big"), f"→ again did not leave it with the cursor after it: {after!r}")
    expect(page.locator("section.present p .mf-target").count() == 0, "the selected maths' holder stayed in the text")
    key("Backspace")
    key("Backspace")
    expect(picked() == "\\(n^2\\)" and "\\(n^2\\)" in text(), f"Backspace into the maths did not select it first: {text()}")
    key("Backspace")
    key("Escape")
    expect(re.search(r"<p>Let(\s|&nbsp;)+be big</p>", text()) is not None, f"a second Backspace did not delete the selected maths: {text()}")
    # A click selects it, Tab types in its field; Esc there comes back to the text, the maths still selected.
    set_slide("<h2>Pick</h2>\n<p>Let \\(a^2+b^2\\) be</p>")
    choose_and_type("section.present p")
    key("End")  # (the second click that started typing may have landed on the maths and selected it)
    page.locator("section.present p .katex").click()
    frames()
    expect(picked() == "\\(a^2+b^2\\)" and field() and in_text(), f"a click on inline maths while typing did not select it whole with its field: {picked()}")
    key("Escape")
    frames()
    expect(picked() is None and not field() and state()["typing"], "Esc did not unselect the maths only (typing goes on)")
    page.locator("section.present p .katex").click()
    frames()
    key("Tab")
    frames()
    expect(field() and in_field() and area.input_value() == "a^2+b^2", f"Tab on the selected maths did not move the keys into its field: {field()}")
    key("Escape")
    frames()
    expect(picked() == "\\(a^2+b^2\\)" and field() and in_text() and state()["typing"], f"Esc in the field did not come back to the text with the maths selected: {picked()}")
    expect(compact() and not full_tools() and float_shown(), f"Esc in the field did not fold back to the small popup with the toolbar kept: {compact()} {float_shown()}")
    # The hint names the key bound in Preferences (keys.maths.tex), and that key opens the editor.
    page.evaluate("SlideCore.prefs()['keys.maths.tex'] = ['F4']")
    key("Escape")
    page.locator("section.present p .katex").click()
    frames()
    expect(compact() and hint() == "F4 to edit", f"the small popup's hint does not name the bound key: {hint()!r}")
    key("F4")
    expect(in_field() and full_tools(), "the bound key (F4) did not open the full editor")
    key("Escape")
    frames()
    page.evaluate("SlideCore.prefs()['keys.maths.tex'] = ['Tab']")
    expect(compact() and in_text() and picked() == "\\(a^2+b^2\\)", f"Esc after the bound key did not fold back: {compact()} {picked()}")
    box = page.locator(".mf-picked").bounding_box()
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    frames()
    expect(in_field() and full_tools(), "a second click on the selected maths did not open the full editor")
    key("Escape")
    frames()
    expect(compact() and in_text(), "Esc after a click into the drawing did not fold back")
    area.click()
    frames()
    expect(in_field() and full_tools(), "a click in the small popup's TeX did not open the full editor")
    key("Escape")
    frames()
    key("Tab")
    frames()
    expect(in_field(), "Tab (again, after Esc) on the selected maths did not type in its field")
    # One ← from the selected maths puts a cursor one sees right before it (RELAY: it took two presses).
    key("Escape")
    frames()
    key("ArrowLeft")
    caret_at = page.evaluate("""(() => { const s = getSelection(), r = s.getRangeAt(0), q = r.getBoundingClientRect(), m = document.querySelector('section.present p .katex').getBoundingClientRect();
              return { collapsed: r.collapsed, height: q.height, x: q.x, left: m.left, text: r.startContainer.nodeType === 3 }; })()""")
    expect(picked() is None and caret_at["collapsed"] and caret_at["text"] and caret_at["height"] > 5 and abs(caret_at["x"] - caret_at["left"]) < 12,
           f"one ← from the selected maths did not put a visible cursor right before it: {caret_at}")
    typed("!")
    expect(page.evaluate("document.querySelector('section.present p').textContent").startswith("Let !"), "typing after one ← did not go before the maths")
    key("Backspace")
    key("End")
    page.locator("section.present p .katex").click()
    frames()
    key("Tab")
    frames()
    # The TeX and its drawing lit together (RELAY for Benjamin): the piece at the TeX's cursor, at every depth (a²'s
    # base alone, its 2 alone), every piece a selected range covers, the TeX of the piece pointed at, a click and a
    # drag there; ← at the TeX's start and → at its end stay in the field.
    lit = lambda: page.evaluate("[...document.querySelectorAll('.mf-lit')].map((n) => n.textContent.replace(/\\s/g, '')).join('')")  # noqa: E731
    tex_sel = lambda: page.evaluate("(() => { const a = document.querySelector('.maths-field .mf-tex'); return a.value.slice(a.selectionStart, a.selectionEnd); })()")  # noqa: E731

    def select_tex(a, b):
        page.evaluate("([a, b]) => { const t = document.querySelector('.maths-field .mf-tex'); t.setSelectionRange(a, b); t.dispatchEvent(new Event('select')); }", [a, b])
        frames()

    def glyph(ch, nth=0):
        # The middle of a drawn character of the selected maths (its leaf span).
        box = page.evaluate("([ch, nth]) => { const all = [...document.querySelectorAll('.mf-target .katex-html span')].filter((n) => !n.children.length && n.textContent === ch); const r = all[nth] && all[nth].getBoundingClientRect(); return r ? [r.x + r.width / 2, r.y + r.height / 2] : null; }", [ch, nth])
        return box or [0, 0]

    key("End")
    expect(lit() == "2", f"the end of the TeX (after b^2's 2) did not light that 2 alone: {lit()!r}")
    key("ArrowRight")
    expect(in_field(), "→ at the end of the TeX left the field")
    key("Home")
    key("ArrowLeft")
    expect(in_field(), "← at the start of the TeX left the field")
    key("ArrowRight")
    expect(lit() == "a", f"the TeX's cursor after a did not light a² 's base alone: {lit()!r}")
    select_tex(1, 6)  # ("^2+b^")
    expect(lit() == "2+b", f"a range did not light every piece it covers: {lit()!r}")
    select_tex(0, 7)
    expect(lit() == "a2+b2", f"the whole TeX selected did not light the whole drawing: {lit()!r}")
    shot("8-lit")
    x, y = glyph("a")
    page.mouse.move(x, y)
    frames()
    marked = page.evaluate("(document.querySelector('.mf-mirror mark.mf-mark-lit') || {}).textContent || null")
    expect(marked == "a", f"pointing at a in the drawing did not mark its TeX: {marked}")
    x, y = glyph("b")
    page.mouse.click(x, y)
    frames()
    expect(field() and tex_sel() == "b", f"a click on b in the drawing did not select its TeX: {tex_sel()!r}")
    x, y = glyph("2", 1)
    page.mouse.click(x, y)
    frames()
    expect(tex_sel() == "2" and lit() == "2", f"a click on b²'s 2 did not select that 2: {tex_sel()!r} {lit()!r}")
    ax, ay = glyph("a")
    bx, by = glyph("b")
    page.mouse.move(ax, ay)
    page.mouse.down()
    page.mouse.move((ax + bx) / 2, ay, steps=3)
    page.mouse.move(bx, by, steps=3)
    page.mouse.up()
    frames()
    expect(field() and tex_sel() == "a^2+b", f"a drag across the drawing did not select the TeX it covers: {tex_sel()!r}")
    key("Escape")
    frames()
    key("Escape")
    frames()
    key("Escape")
    t = text()
    expect(re.search(r"<p>Let(\s|&nbsp;)\\\(a\^2\+b\^2\\\) be</p>", t) and "mfx" not in t and "textcolor" not in t and "mf-target" not in t, f"the lit preview reached the file: {t}")
    # Nested pieces (Benjamin's example): a limit, the upper bound, the ∑ alone; relations and operators too.
    set_slide("<h2>Pick</h2>\n<p>Let \\(E = m c^2, \\sum_{i=1}^{n} n^2\\) be</p>")
    choose_and_type("section.present p")
    key("Home")  # (the cursor left beside the maths has it selected already: a click would be the second)
    page.wait_for_timeout(600)
    page.locator("section.present p .katex").click()
    frames()
    key("Tab")
    tex = "E = m c^2, \\sum_{i=1}^{n} n^2"
    at = tex.index("i=1")
    select_tex(at, at + 3)
    expect(lit() == "i=1", f"selecting i=1 did not light the lower limit alone: {lit()!r}")
    at = tex.index("{n}") + 1
    select_tex(at, at + 1)
    expect(lit() == "n", f"selecting the upper n did not light it alone: {lit()!r}")
    at = tex.index("sum")
    select_tex(at, at + 3)
    expect(lit() == "∑", f"selecting sum did not light the ∑ glyph alone: {lit()!r}")
    at = tex.index("=")
    select_tex(at + 1, at + 1)
    expect(lit() == "=", f"the TeX's cursor after = did not light the = in the drawing: {lit()!r}")
    at = tex.index("c^2")
    select_tex(at + 3, at + 3)
    expect(lit() == "2", f"the TeX's cursor after c^2 did not light its 2: {lit()!r}")
    shot("8-lit-nested")
    key("Escape")
    frames()
    key("Escape")
    # Marking the pieces leaves the drawing as it was, to the pixel (display and inline).
    samples = [("n \\in \\mathbb{N}", False), ("a = -b + c", False), ("f'(x) = x^2", False), ("\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}", True),
               ("\\int_0^1 f(x)\\,dx", True), ("\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1", True), ("x, y; z \\le \\langle u, v \\rangle", False),
               ("n! = 1 \\cdot 2 \\times 3", False), ("\\log x + \\sin y", False), ("A \\subseteq B \\cup C", False), ("[0, 1) \\mapsto \\{a\\}", False),
               ("E = m c^2, \\sum_{i=1}^{n} n^2", False), ("E = m c^2, \\sum_{i=1}^{n} n^2", True), ("\\prod_{k=1}^{\\infty} \\left(1 - \\frac{1}{p_k^s}\\right)^{-1}", True),
               ("\\iint_{D} x^{2} y_{i}^{j} \\, dA", True), ("\\int\\limits_a^b g", True), ("\\sqrt[3]{x^2 + \\sqrt{y}}", False), ("\\frac{\\partial^2 u}{\\partial x^2}", True),
               ("e^{-x^{2}/2}", False), ("a_{i_{j}}^{k^{2}}", True), ("\\begin{pmatrix} a & b^2 \\\\ c & \\frac{1}{d} \\end{pmatrix}", True),
               ("\\begin{aligned} x &= 1 \\\\ y &= 2 \\end{aligned}", True), ("\\left| \\frac{a}{b} \\right|", True), ("\\vec{v} \\cdot \\hat{n} = \\overline{z}", False),
               ("\\binom{n}{k} = \\frac{n!}{k!(n-k)!}", True), ("{a \\over b} + c", False), ("a \\over b + c", False), ("\\max_{x \\in S} f(x)", True), ("\\max_{x \\in S} f(x)", False)]
    page.evaluate("document.body.append(Object.assign(document.createElement('div'), { id: 'spacing-probe', style: 'position:fixed;left:10px;top:10px;padding:8px;background:#fff;color:#000;font-size:40px;z-index:9999' }))")
    # (Every sample drawn once first, so that each font is loaded before the pictures are compared.)
    page.evaluate("async (all) => { katex.render(all, document.getElementById('spacing-probe'), { displayMode: true }); await document.fonts.ready; }", " ".join(tex for tex, _ in samples))
    frames()
    differ, coarse = [], []
    for tex, display in samples:
        lit_tex = page.evaluate("(t) => (SlideMaths.lightTex(t) || {}).marked || null", tex)
        if lit_tex is None:
            coarse.append(tex)
            continue
        pictures = []
        for one in (tex, lit_tex):
            try:
                page.evaluate("([t, d]) => katex.render(t, document.getElementById('spacing-probe'), { displayMode: d, throwOnError: true })", [one, display])
                pictures.append(page.locator("#spacing-probe").screenshot())
            except Exception:  # noqa: BLE001
                pictures.append(None)
        if pictures[0] != pictures[1]:
            differ.append(tex)
    page.evaluate("document.getElementById('spacing-probe').remove()")
    expect(not differ, f"marking the pieces changed the drawing of: {differ}")
    expect(coarse == ["a \\over b + c"], f"these were not marked piece by piece: {coarse}")

    # ---- Selecting in the drawing (Benjamin, 2026-12-03): colour for what is selected, one soft box only for exactly
    # one unit of the TeX tree, a click again on the same spot growing to the next bigger unit (a, the numerator, the
    # fraction, its term, the whole), ∑ alone then with its limits, a click elsewhere starting over, the outline of
    # what the next click selects (inside the selection: the next bigger; the fraction bar: the whole fraction), a
    # range across pieces colour alone, Shift+↑ and Shift+↓ in the TeX.
    set_slide("<h2>Grow</h2>\n<p>\\[ x + \\frac{a+b}{c} y = \\sum_{i}^{n} k \\]</p>")
    choose_and_type("section.present .katex-display")
    expect(field(), "a second click on the equation did not open its field (selecting in the drawing)")
    whole_tex = page.evaluate("document.querySelector('.maths-field .mf-tex').value").strip()
    unit_box = lambda: page.evaluate("(() => { const b = document.querySelector('.mf-unit'); return !!b && !b.hidden && b.offsetWidth > 0; })()")  # noqa: E731
    next_marked = lambda: page.evaluate("(document.querySelector('.mf-mirror mark.mf-mark-lit') || {}).textContent || null")  # noqa: E731
    next_box = lambda: page.evaluate("(() => { const b = document.querySelector('.mf-next'); return !!b && !b.hidden && b.offsetWidth > 0; })()")  # noqa: E731

    def at(ch, nth=0):
        return page.evaluate("([ch, nth]) => { const all = [...document.querySelectorAll('section.present .katex-display .katex-html span')].filter((n) => !n.children.length && n.textContent === ch); const r = all[nth] && all[nth].getBoundingClientRect(); return r ? [r.x + r.width / 2, r.y + r.height / 2] : [0, 0]; }", [ch, nth])

    def click_at(xy):
        page.mouse.click(xy[0], xy[1])
        frames()

    a_xy = at("a")
    grown = []
    for _ in range(5):
        click_at(a_xy)
        grown.append((tex_sel(), unit_box()))
    want = [("a", True), ("a+b", True), ("\\frac{a+b}{c}", True), ("\\frac{a+b}{c} y", True), (whole_tex, True)]
    expect(grown == want, f"clicks on a did not grow a, the numerator, the fraction, its term, the whole: {grown}")
    shot("9-grow")
    sigma = at("∑")
    click_at(sigma)
    expect(tex_sel() == "\\sum" and unit_box() and lit() == "∑", f"a click on ∑ (after the whole) did not start over with ∑ alone: {tex_sel()!r} {lit()!r}")
    click_at(sigma)
    expect(tex_sel() == "\\sum_{i}^{n}" and unit_box(), f"a second click on ∑ did not take its limits: {tex_sel()!r}")
    click_at(at("c"))
    expect(tex_sel() == "c", f"a click elsewhere (c) did not start over: {tex_sel()!r}")
    # The outline: what the next click selects.
    click_at(a_xy)
    page.mouse.move(a_xy[0], a_xy[1] + 1)
    frames()
    expect(next_box() and next_marked() == "a+b", f"pointing inside the selection (a) did not outline the next bigger unit: {next_marked()!r}")
    bx, by = at("b")
    page.mouse.move(bx, by)
    frames()
    expect(next_box() and next_marked() == "b", f"pointing at b did not outline b: {next_marked()!r}")
    bar = page.evaluate("(() => { const r = document.querySelector('section.present .katex-display .frac-line').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()")
    page.mouse.move(bar[0], bar[1])
    frames()
    expect(next_marked() == "\\frac{a+b}{c}", f"pointing at the fraction bar did not outline the whole fraction: {next_marked()!r}")
    shot("9-next")
    click_at(bar)
    expect(tex_sel() == "\\frac{a+b}{c}" and unit_box(), f"a click on the fraction bar did not take the whole fraction: {tex_sel()!r}")
    page.mouse.move(5, 5)
    frames()
    expect(not next_box(), "the outline stayed after the pointer left the equation")
    # A range across pieces (inside _{i} to inside ^{n}): colour, no box.
    tex_now = page.evaluate("document.querySelector('.maths-field .mf-tex').value")
    i_at, n_at = tex_now.index("{i}") + 1, tex_now.index("{n}") + 2
    select_tex(i_at, n_at)
    expect(lit() == "ni" or lit() == "in", f"a range across the limits did not colour them: {lit()!r}")
    expect(not unit_box(), "a range across pieces got a box (colour alone)")
    shot("9-across")
    # Shift+↑ grows from the cursor in a, Shift+↓ gives back each step.
    a_at = tex_now.index("{a+b}") + 1
    select_tex(a_at, a_at)
    expect(not unit_box(), "a cursor in the TeX drew a box")
    ups = []
    for _ in range(3):
        key("Shift+ArrowUp")
        ups.append(tex_sel())
    expect(ups == ["a", "a+b", "\\frac{a+b}{c}"], f"Shift+↑ did not grow a, the numerator, the fraction: {ups}")
    downs = []
    for _ in range(2):
        key("Shift+ArrowDown")
        downs.append(tex_sel())
    expect(downs == ["a+b", "a"], f"Shift+↓ did not give back the numerator, then a: {downs}")
    key("Escape")
    frames()
    expect(not unit_box() and not next_box(), "the selection's box or outline stayed after the TeX was left")
    key("Escape")
    key("Escape")
    t = text()
    expect("\\frac{a+b}{c}" in t and "mfx" not in t, f"selecting in the drawing changed the file: {t}")

    # ---- Insert → Equation while typing (Benjamin via RELAY, 2026-12-03): an inline equation, \( \), at the
    # cursor, its field open with the example chosen; in a text box, a lone paragraph or a heading alike.
    def insert_equation():
        page.click('.mb-title[data-menu="Insert"]')
        frames()
        page.click('.mb-item[data-label="Equation"]')
        page.wait_for_timeout(400)
    flat = lambda: re.sub(r"\s*\n\s*", "", text())  # noqa: E731
    set_slide('<h2>Box</h2>\n<div class="text-box" style="position:absolute; left:100px; top:200px; width:700px"><p>First line</p><p>Second line</p></div>')
    choose_and_type("section.present .text-box p")
    key("Home")
    expect(state()["typing"], "the text box is not typed in")
    insert_equation()
    expect(field() and in_field() and page.locator(".maths-field .mf-tex").input_value() == "x", f"Insert → Equation while typing did not open the new equation's field: {field()}")
    typed("a^2")
    key("Enter")
    expect(state()["typing"], "keeping the equation ended the typing in the box")
    typed(" is ")
    key("Escape")
    frames()
    now = flat()
    expect('<div class="text-box" style="position:absolute; left:100px; top:200px; width:700px"><p>\\(a^2\\) is First line</p><p>Second line</p></div>' in now,
           f"Insert → Equation while typing in a text box: {now[:400]!r}")
    shot("9-equation-in-box")
    set_slide("<h2>A heading</h2>\n<p>Words</p>")
    choose_and_type("section.present h2")
    key("End")
    insert_equation()
    typed("n")
    key("Enter")
    key("Escape")
    frames()
    now = flat()
    expect("<h2>A heading\\(n\\)</h2>" in now and "<p>Words</p>" in now, f"Insert → Equation while typing a heading: {now[:400]!r}")
    # Tab without an equation selected still indents a list's point.
    set_slide("<h2>List</h2>\n<ul><li>One</li><li>Two</li></ul>")
    choose_and_type("section.present li:nth-child(2)")
    key("End")
    key("Tab")
    key("Escape")
    now = flat()
    expect(re.search(r"<li>One</li><li class=\"level-2\">Two</li>", now), f"Tab in a list without an equation selected did not indent: {now[:300]!r}")

    # ---- in a table's cell (typed in as a text box, 2026-12-09): the row's Equation at the cursor; a cell holding an
    # equation typed in and left as it was is unchanged; an equation clicked in a cell is selected whole and Tab types
    # in its TeX (not the next cell).
    table = '<h2>Cells</h2>\n<table class="deck-table"><thead><tr><th>Head</th><th>Other</th></tr></thead><tbody><tr><td>Cell</td><td>Sum \\(x+1\\)</td></tr></tbody></table>'
    set_slide(table)
    choose_and_type("section.present td >> text=Cell")
    key("Home")
    page.locator('.tb-context [data-tool="inline-maths"], .tb-context [data-holds~="inline-maths"]').first.click()
    if page.locator('.tb-menu [data-item="inline-maths"]').count():
        page.locator('.tb-menu [data-item="inline-maths"]').click()
    frames()
    expect(field() and in_field(), f"the row's Equation at the cursor in a cell did not open the new equation's field: {field()}")
    typed("a^2")
    key("Enter")
    typed(" is ")
    key("Escape")
    frames()
    now = flat()
    expect("<td>\\(a^2\\) is Cell</td>" in now and "<td>Sum \\(x+1\\)</td>" in now, f"an equation typed in a cell: {now[now.find('<tbody>'):now.find('</tbody>')]!r}")
    before, steps0 = text(), page.evaluate("SlideEditor.host.steps().length")
    page.mouse.click(5, 300)
    frames()
    choose_and_type("section.present td >> text=Sum")
    key("End")
    key("Escape")
    frames()
    expect(text() == before and page.evaluate("SlideEditor.host.steps().length") == steps0, "a cell holding an equation, typed in and left, changed the file or made a step")
    page.mouse.click(5, 300)
    frames()
    choose_and_type("section.present tbody td:nth-child(2) .katex")
    picked_tex = picked()
    key("Tab")
    expect(picked_tex == "\\(x+1\\)" and in_field() and state()["typing"], f"an equation clicked in a cell: picked {picked_tex}, Tab into its TeX {in_field()}")
    key("Escape")
    key("Escape")
    key("Escape")
    frames()
    expect(text() == before, "Tab into a cell's equation and Esc changed the file")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
