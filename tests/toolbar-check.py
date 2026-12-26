#!/usr/bin/env python3
"""Try the editor's top bar and its two focuses, on a throw-away copy of the library.

The context zone must hold exactly the tools for what is selected (nothing, a text, a picture,
a video, code, maths, several things); what its tools write must be readable classes of the
theme (sizes on the theme's scale, colours from its palette) or a crop as object-view-box,
must come back the same when the slide is opened again, and must be undone by Ctrl+Z.
Several things line up together. The Handout focus shows the talk's handout as one document
with its maths drawn, in the handout's typography; writing in section N changes only slide N's
handout text; a slide shown twice has its text once; switching focus keeps the selection and
what is not saved. Export makes the files of ./slide export. The one font list (fontpick): the row's font box, the
floating toolbar's Aa and the Themes panel's Choose a font… open it; a font on a whole text, on the words selected and
on a table's cell, the box saying it, one Ctrl+Z, Clear formatting; nothing about fonts stamped SOON. The Text style box
(stylebox): it says Normal text, Heading or Several, and its list draws each style as the slide does, the current ticked.
Run by `./slide check --browser`.

usage: toolbar-check.py [--shots DIR]
"""
import os
import re
import sys
import json
import urllib.parse
import urllib.request

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, problems  # noqa: E402  (one copy for every check)


def setup(work):
    # The talk shows the title slide a second time, last.
    deck.add_reference("check", "examples/title/slide.html")
    # A library of its own (library.json), so that Export writes into its exports/ and not into the tool's.
    fixture.own_library(work)
    # A theme of the library's for the Themes panel's Choose a font… (the tool's own themes are offered as a copy).
    os.makedirs(os.path.join(work, "themes", "house"))
    with open(os.path.join(work, "themes", "house", "theme.json"), "w", encoding="utf-8") as f:
        json.dump({"name": "house", "label": "House", "extends": "generic"}, f, indent=2)
    chosen = os.path.join(os.path.dirname(work), "chosen place", "For me.html")
    os.makedirs(os.path.dirname(chosen), exist_ok=True)
    os.environ["SLIDE_DECK_CHOOSE"] = chosen  # (the server's answer for the system's save dialog: this path)


FONT_SLIDE = ('<section>\n'
              '  <div class="el el-text"><h2>Fonts</h2></div>\n'
              '  <div class="el el-text"><p>Alpha beta gamma</p></div>\n'
              '  <div class="el el-table">\n'
              '    <table class="deck-table">\n'
              '      <tbody><tr><td>Cell</td><td>Other</td></tr></tbody>\n'
              '    </table>\n'
              '  </div>\n'
              '</section>\n')
SELECT_BETA = """() => { const p = document.querySelector('.reveal .slides section.present p'), t = p.firstChild, i = t.data.indexOf('beta');
  const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 4); getSelection().removeAllRanges(); getSelection().addRange(r); }"""


STYLE_SLIDE = ('<section>\n'
               '  <div class="el el-text"><h2>Styled</h2></div>\n'
               '  <div class="el el-text"><p>A plain paragraph</p></div>\n'
               '  <div class="el el-text" style="position:absolute; left:100px; top:420px; width:600px">\n'
               '    <p>Mixed one</p>\n'
               '    <h3>Mixed two</h3>\n'
               '  </div>\n'
               '</section>\n')
# Each entry of the open style list: its id, whether it is the current one (and ticked), and its preview as drawn.
PREVIEWS = """() => [...document.querySelectorAll('.tb-menu [role="menuitemradio"]')].map((b) => { const p = b.querySelector('.tb-preview'), c = getComputedStyle(p);
  return { id: b.dataset.item, on: b.getAttribute('aria-checked') === 'true', tick: (b.querySelector('.tb-check') || {}).textContent || '',
           size: parseFloat(c.fontSize), weight: Number(c.fontWeight), family: c.fontFamily.split(',')[0].replace(/["']/g, '').trim(), italic: c.fontStyle === 'italic' }; })"""


def stylebox(s, page, pick, tool):
    """The Text style box (2026-12-09): it says the style now (Normal text, Heading, Several for a text box of two), and
    its list draws each style as the slide does (sizes and looks that differ, the heading's family and weight the slide's),
    the current one ticked; the box is pressed while its list is open."""
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", STYLE_SLIDE)
    page.wait_for_timeout(400)
    box = lambda: page.evaluate("(document.querySelector('.tb-context [data-tool=\"text-style\"]') || {}).textContent || ''").strip()  # noqa: E731
    said = {}
    for what, sel in (("heading", "h2"), ("paragraph", "p"), ("box", ".el-text:has(> h3)")):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        pick(sel)
        page.wait_for_timeout(200)
        said[what] = box()
    expect(said == {"heading": "Heading", "paragraph": "Normal text", "box": "Several"}, f"stylebox: the box says {said}")
    width = page.evaluate("document.querySelector('.tb-context [data-tool=\"text-style\"]').offsetWidth")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    pick("h2")
    tool("text-style")
    page.wait_for_timeout(200)
    shown = page.evaluate(PREVIEWS)
    opened = page.evaluate("document.querySelector('.tb-context [data-tool=\"text-style\"]').getAttribute('aria-expanded')")
    on_slide = page.evaluate("""() => { const h = document.querySelector('.reveal .slides section.present h2'), c = getComputedStyle(h);
      return { family: c.fontFamily.split(',')[0].replace(/["']/g, '').trim(), weight: Number(c.fontWeight) }; }""")
    page.keyboard.press("Escape")
    by = {e["id"]: e for e in shown}
    current = [e["id"] for e in shown if e["on"]]
    expect(len(shown) == 8 and current == ["style-heading"] and by["style-heading"]["tick"] == "✓" and all(e["tick"] == "" for e in shown if not e["on"])
           # (sizes that differ, and looks that differ: weight, family or slant, as this library's theme has them)
           and len({e["size"] for e in shown}) >= 3 and len({(e["weight"], e["family"], e["italic"]) for e in shown}) >= 2
           and by["style-title"]["size"] > by["style-normal"]["size"] and by["style-heading"]["weight"] == on_slide["weight"]
           and by["style-heading"]["family"] == on_slide["family"] and all(12 <= e["size"] <= 21 for e in shown) and opened == "true" and width == 92,
           f"stylebox: the list {shown}, the slide's heading {on_slide}, the box {width} px wide and pressed {opened}")


def fontpick(s, page, state, text, pick, tool, open_slide):
    """The one font list (editor/fontpick.js, 2026-12-09): the row's font box, the floating toolbar's Aa and the Themes
    panel's Choose a font… open it; a font picked is manual formatting (font-family in the style) on a whole text, on the
    words selected and on a table's cell, the box saying the font (Several for words in more than one), one Ctrl+Z, Clear
    formatting taking it off; nothing about fonts stamped SOON."""
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", FONT_SLIDE)
    page.wait_for_timeout(400)
    line = lambda words: next((x.strip() for x in text().splitlines() if words in x), "")  # noqa: E731
    box = lambda: page.evaluate("(document.querySelector('.tb-context [data-tool=\"font-family\"]') || {}).textContent || ''").strip()  # noqa: E731
    items = lambda: page.evaluate("[...document.querySelectorAll('.tb-menu [data-item]')].map((b) => b.dataset.item)")  # noqa: E731
    drawn = lambda sel: page.evaluate("(sel) => document.fonts.ready.then(() => getComputedStyle(document.querySelector(sel)).fontFamily.split(',')[0].replace(/[\"']/g, '').trim())", sel)  # noqa: E731
    soon = page.evaluate("SlideTools.all().filter((t) => /font/i.test(t.id + ' ' + t.name) && t.soon).map((t) => t.id)")
    expect(soon == [] and page.evaluate("SlideTools.problems()") == [], f"fontpick: a font tool still stamped SOON, or the registry's problems: {soon}")
    # A whole text, Selected: the list (the theme's four, the tool's, More fonts…), Carlito picked, drawn, one Ctrl+Z.
    pick("p")
    tool("font-family")
    listed, stamped = items(), page.locator(".tb-menu .soon-tag").count()
    expect(listed[:4] == ["font-theme-body", "font-theme-font-heading", "font-theme-font-serif", "font-theme-font-mono"] and "font-carlito" in listed
           and "font-liberationserif" in listed and listed[-1] == "more-fonts" and stamped == 0, f"fontpick: the font list holds {listed} ({stamped} stamped SOON)")
    written_in = page.evaluate("(document.querySelector('.tb-menu [data-item=\"font-carlito\"] .tb-preview') || {style: {}}).style.fontFamily || ''")
    page.locator('.tb-menu [data-item="font-carlito"]').click()
    page.wait_for_timeout(500)
    expect(line("Alpha") == "<div class=\"el el-text\"><p style=\"font-family:'Carlito'\">Alpha beta gamma</p></div>" and box() == "Carlito" and drawn(".reveal .slides section.present p") == "Carlito"
           and "Carlito" in written_in, f"fontpick: Carlito on the whole text wrote {line('Alpha')!r}, the box says {box()!r}, drawn in {drawn('.reveal .slides section.present p')!r}, the entry written in {written_in!r}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(400)
    expect(line("Alpha") == "<div class=\"el el-text\"><p>Alpha beta gamma</p></div>", f"fontpick: one Ctrl+Z takes the font off: {line('Alpha')!r}")
    # The words selected while typing: Caladea on "beta"; all the words then say Several; Clear formatting takes it off.
    pick("p")
    page.locator(".reveal .slides section.present p").click()
    page.wait_for_timeout(300)
    page.evaluate(SELECT_BETA)
    page.wait_for_timeout(150)
    tool("font-family", "font-caladea")
    page.wait_for_timeout(500)
    on_words = line("Alpha")
    page.keyboard.press("Control+a")
    page.wait_for_timeout(250)
    several = box()
    tool("clear")
    page.wait_for_timeout(400)
    expect("<span style=\"font-family:'Caladea'\">beta</span>" in on_words and several == "Several" and "font-family" not in line("Alpha"),
           f"fontpick: Caladea on the words selected wrote {on_words!r}, all the words said {several!r}, Clear formatting left {line('Alpha')!r}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    # A table's cell typed in: the whole cell, then Clear formatting.
    cell = page.locator(".reveal .slides section.present td").first
    for _ in range(3):  # (the table, the cell, the cursor in the cell: each click one level deeper)
        if not state()["typing"]:
            cell.click()
            page.wait_for_timeout(550)
    page.keyboard.press("End")
    tool("font-family", "font-liberationserif")
    page.wait_for_timeout(500)
    in_cell = line("Cell")
    tool("clear")
    page.wait_for_timeout(400)
    expect("<td style=\"font-family:'Liberation Serif'\">Cell</td>" in in_cell and "font-family" not in line("Cell"),
           f"fontpick: Liberation Serif on the cell typed in wrote {in_cell!r}; Clear formatting left {line('Cell')!r}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    # The floating toolbar: its Aa (the same tool, the same list), its keys (Alt+F10, Enter, Esc), its width.
    pick("p")
    page.wait_for_timeout(300)
    aa = page.evaluate("""() => { const b = document.querySelector('.edit-float:not([hidden]) [data-tool="font-family"]'), f = document.querySelector('.edit-float'), r = f.getBoundingClientRect();
      return { there: !!b, icon: !!b && getComputedStyle(b.querySelector('svg')).display !== 'none', text: !!b && [...b.querySelectorAll('span')].every((x) => !x.offsetWidth),
               width: Math.round(r.width), inside: r.left >= 0 && r.right <= innerWidth }; }""")
    page.locator('.edit-float [data-tool="font-family"]').click()
    page.wait_for_timeout(200)
    floated = items()
    page.keyboard.press("Escape")
    page.keyboard.press("Alt+F10")
    page.wait_for_timeout(150)
    first = page.evaluate("document.activeElement.dataset.tool || ''")
    page.keyboard.press("Enter")
    page.wait_for_timeout(200)
    opened = page.locator(".tb-menu [data-item='more-fonts']").count()
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    back = page.evaluate("document.activeElement.dataset.tool || ''")
    expect(aa["there"] and aa["icon"] and aa["text"] and aa["inside"] and aa["width"] <= 520 and floated == listed and first == "font-family" and opened == 1 and back == "font-family",
           f"fontpick: the floating toolbar's Aa {aa}, its list {floated}, keys: Alt+F10 on {first!r}, Enter opened {opened}, Esc back on {back!r}")
    print(f"  fontpick: the floating toolbar of a text is {aa['width']} px wide at ui.scale 1")
    page.keyboard.press("Escape")
    # The Themes panel's Choose a font…: the same list, for the body text: the theme's font by name, drawn at once.
    open_slide("plain.html")  # (the slide as saved: the theme editor asks first about a slide's unsaved changes)
    page.evaluate("SlideLooksMode.enter('theme', 'house')")
    page.wait_for_function("window.SlideThemePanel && window.SlideThemePanel.editing() === 'house'", timeout=10000)
    page.wait_for_selector('.sp-panel .tp-choose-font button[data-font="body"]')
    stamped = page.locator(".sp-panel .soon-tag").count()
    page.locator('.sp-panel .tp-choose-font button[data-font="body"]').click()
    page.wait_for_timeout(200)
    themed = items()
    page.locator('.tb-menu [data-item="font-carlito"]').click()
    try:
        page.wait_for_function("() => getComputedStyle(document.querySelector('.reveal .slides section.present p')).fontFamily.replace(/[\"']/g, '').startsWith('Carlito')", timeout=8000)
        body = "Carlito"
    except Exception:  # noqa: BLE001
        body = drawn(".reveal .slides section.present p")
    expect(stamped == 0 and "font-carlito" in themed and "more-fonts" in themed and not any(t.startswith("font-theme-") for t in themed) and body == "Carlito",
           f"fontpick: the Themes panel's Choose a font… ({stamped} stamped SOON) listed {themed}; the body text then drawn in {body!r}")
    open_slide("plain.html")  # (the theme left unsaved)


def main():
    # (saving by itself off: this checks the bar and its explicit saves; saving by itself is autosave-check.py's)
    s = fixture.session(setup=setup, prefs={"editor.autosave": False}, viewport=(1280, 800), accept_downloads=True)
    page, base, work = s.page, s.base, s.work
    chosen = os.environ["SLIDE_DECK_CHOOSE"]
    git = lambda *a: fixture.git(work, *a)  # noqa: E731
    read = lambda name: open(os.path.join(work, "slides", "examples", name[:-5], "slide.html"), encoding="utf-8").read()  # noqa: E731  (named as the checks always did, "plain.html")
    page.on("dialog", lambda d: d.accept(answers.pop(0)) if answers else d.accept())
    answers = []
    state = s.state
    tools = lambda: page.evaluate("SlideToolbar.tools()")  # noqa: E731
    text = lambda: state()["text"]  # noqa: E731

    def open_slide(name):
        page.goto(f"{base}/editor/?talk=check&slide=examples/{name[:-5]}/slide.html")
        page.wait_for_selector("html.deck-ready.editing .tb-context")

    def pick(selector):
        s.pick(selector, 120)

    def tool(name, menu=None):
        if page.locator(f'.tb-context [data-tool="{name}"]').count():
            page.locator(f'.tb-context [data-tool="{name}"]').click()
        else:
            page.locator(f'.tb-context [data-holds~="{name}"]').click()  # a group folded for room, or "…"
            page.locator(f'.tb-menu [data-item="{name}"]').click()
        if menu is not None:
            page.locator(f'.tb-menu [data-item="{menu}"]').click()

    # ---- each context has exactly its tools, in a row of its own under the bar that stays put
    row = lambda: page.evaluate("(() => { const r = document.querySelector('.edit-context').getBoundingClientRect(), s = document.querySelector('body > .reveal').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, s.top, s.height]; })()")  # noqa: E731
    # Insert and Layout lead the slide's own row only (2026-12-02): Insert's buttons, Layout one "Layout ▾"
    # button (the gallery); with something chosen they are on the right-click menu and Alt+N.
    LEAD = ("ins-",)
    lead = lambda: [t for t in tools() if t.startswith(LEAD) or t in ("insert", "layout")]  # noqa: E731
    own = lambda: [t for t in tools() if not (t.startswith(LEAD) or t in ("insert", "layout"))]  # noqa: E731
    open_slide("plain.html")
    page.set_viewport_size({"width": 480, "height": 800})
    page.wait_for_timeout(150)
    slide_folds = page.evaluate("[...document.querySelectorAll('.tb-context .tb-fold')].map((b) => b.dataset.tool)")
    expect(slide_folds[:2] == ["insert", "layout"], f"at 480 px the slide's row does not fold Insert first, to its own ▾ beside Layout ▾: {slide_folds}")
    page.set_viewport_size({"width": 1280, "height": 800})
    page.wait_for_timeout(150)
    expect(own() == ["theme-panel", "background", "transition", "hide"] and lead()[:2] == ["ins-text", "ins-picture"] and "insert" in lead() and "layout" in lead()
           and page.locator(".tb-context [data-tool='layout']").count() == 1 and page.locator(".tb-context [data-tool^='lay-']").count() == 0
           and page.locator(".tb-context [data-tool='layout'].tb-fold").count() == 1,
           f"with nothing selected the context holds {tools()} (Layout one Layout ▾ button)")
    # A slide opened by itself has no place in a presentation: no Transition and no Hide (RELAY, 2026-12-02).
    page.goto(f"{base}/editor/?slide=examples/plain/slide.html")
    page.wait_for_selector("html.deck-ready.editing .tb-context")
    expect(own() == ["background"], f"a slide opened by itself still offers {own()} (Transition and Hide belong to a place in a presentation)")
    open_slide("plain.html")
    still = row()
    expect(still[:4] == [0, 64, 1280, 40] and still[4] >= 104 and page.locator(".edit-bar .tb-context, .edit-bar [data-tool='bold']").count() == 0,
           f"the row of tools is at {still}, or tools for the selection are still in the bar")
    s.shot("toolbar-none")
    pick("h2")
    expect(row() == still, f"selecting a heading moved the row or the slide: {still} → {row()}")
    # At 1280 px every text tool stands in the row, in its group, with nothing folded and no "…".
    # (Shadow and Soft edges too: from format 2.0 a heading is a text thing, which has them as a text box always had.)
    every = ["text-style", "font-family", "bold", "italic", "underline", "strike", "link", "bullets", "numbered", "align-left", "align-center", "align-right", "valign", "box-fill", "box-stroke", "box-width", "box-dash", "box-radius", "box-pad", "spacing", "box-block", "text-direction", "text-columns", "shadow", "soft-edge", "smaller", "size", "larger", "colour", "text-highlight", "clear",
             "stack-size", "forward", "backward", "duplicate", "reset-place", "delete", "format-options"]
    groups = lambda: page.evaluate("[...document.querySelectorAll('.tb-context .tb-group')].map((g) => g.dataset.group)")  # noqa: E731
    named = lambda: page.evaluate("[...document.querySelectorAll('.tb-context .tb-glabel')].filter((l) => l.offsetWidth > 0).length")  # noqa: E731
    # (At 1280 px Insert and Layout step down to make room: the text tools all stand, unfolded.)
    # (Insert's tools lead every row, as Google Slides' toolbar; Layout only the slide's own.)
    # (Since the font box and Align text, 2026-12-03, a text's row at 1280 px is wide enough that Insert folds to its one
    # "Insert ▾" first, as the row folds; its own tools all stand.)
    expect("layout" not in tools() and (lead()[:2] == ["ins-text", "ins-picture"] or tools()[0] == "insert"), f"a heading's row offers Layout, or not Insert first: {tools()}")
    page.keyboard.press("Alt+N")
    ins_menu = page.locator('.tb-menu [data-item="text"]').count()
    page.keyboard.press("Escape")
    expect(ins_menu == 1 and state()["selected"] == "h2", "Alt+N with a heading chosen did not open the whole Insert menu (Esc closing it, the heading still chosen)")
    # (At 1280 px the row's start leaves the zone about 1030 px: Arrange and the Box (2026-12-04), used least, fold to one button each; before
    # review item 23 it was cut off at the window's edge, its buttons there but out of sight.)
    reach0 = "[...document.querySelectorAll('.tb-context [data-tool]')].flatMap((b) => b.dataset.holds ? b.dataset.holds.split(' ') : [b.dataset.tool]).filter((t) => !/^ins-/.test(t) && t !== 'insert' && t !== 'layout')"
    cut = "(() => { const c = document.querySelector('.tb-context'); return Math.max(c.scrollWidth - c.clientWidth, c.getBoundingClientRect().right - innerWidth); })()"
    text_folds = page.evaluate("[...document.querySelectorAll('.tb-context .tb-fold')].map((b) => b.dataset.tool).filter((t) => t !== 'insert' && t !== 'layout')")
    # (Since the one font list, 2026-12-09, the font is the Style group's box only: the Colour group has no Font of its own.)
    expect(sorted(page.evaluate(reach0)) == sorted(every) and groups() == ["Insert", "Style", "Paragraph", "Box", "Size", "Colour", "Clear", "Arrange"]
           # (since Text style, 2026-12-09, the row is 30 px fuller: Size and Colour may fold at 1280 px too; a question for Benjamin)
           and set(text_folds) <= {"group-arrange", "group-box", "group-size", "group-colour"} and page.evaluate(cut) <= 0,
           f"a heading's context at 1280 px holds {tools()} in {groups()}, folded {text_folds}, cut {page.evaluate(cut)} px")
    s.shot("toolbar-text")
    # Narrower, the names go and the groups used least fold into one button each; nothing spills, and every tool is still there.
    # (What spills: more than the zone shows, or past the window's edge; the zone shrinks and hides what overflows.)
    spill = "(() => { const c = document.querySelector('.tb-context'); return Math.max(c.scrollWidth - c.clientWidth, c.getBoundingClientRect().right - innerWidth); })()"
    reach = "[...document.querySelectorAll('.tb-context [data-tool]')].flatMap((b) => b.dataset.holds ? b.dataset.holds.split(' ') : [b.dataset.tool]).filter((t) => !/^ins-/.test(t) && t !== 'insert' && t !== 'layout')"
    for width in (800, 700, 480):  # (the list of slides is a drawer below 1000 px: the row has the whole width; 800 px: review item 23)
        page.set_viewport_size({"width": width, "height": 800})
        page.wait_for_timeout(150)
        folds = page.evaluate("[...document.querySelectorAll('.tb-context .tb-fold')].map((b) => b.dataset.tool)")
        expect(page.evaluate(spill) <= 0 and sorted(page.evaluate(reach)) == sorted(every) and folds and named() == 0,
               f"at {width} px the row spills {page.evaluate(spill)} px, reaches {page.evaluate(reach)}, folds {folds}")
        expect(folds[0] == "insert", f"at {width} px a heading's row does not fold Insert first: {folds}")
        if width == 700:
            # The least used first: Arrange is folded or under "…" before Style folds, and Style folds last of the text's groups.
            under = page.evaluate("(document.querySelector(\".tb-context [data-tool='more']\") || {dataset: {}}).dataset.holds || ''")
            gone = lambda g, first: g in folds or first in under.split()  # noqa: E731
            expect(("group-arrange" in folds or "forward" in under) and ("group-style" not in folds or all(gone(g, t) for g, t in (("group-paragraph", "bullets"), ("group-size", "smaller"), ("group-colour", "colour")))),
                   f"at 700 px the wrong groups fold first: {folds}, under …: {under}")
    tool("duplicate")
    expect(state()["dirty"], "a tool in a folded group does nothing")
    page.keyboard.press("Control+z")
    page.set_viewport_size({"width": 1280, "height": 800})
    page.wait_for_timeout(150)
    pick("h2")  # undo chose nothing
    expect(sorted(page.evaluate(reach0)) == sorted(every) and page.evaluate(cut) <= 0, f"back at 1280 px the row holds {tools()}")
    open_slide("two-col.html")
    pick("img")
    expect(own()[:6] == ["crop", "fit", "picture-corners", "replace", "alt", "shrink"], f"a picture's context holds {tools()}")
    expect(row() == still, f"selecting a picture moved the row or the slide: {still} → {row()}")
    s.shot("toolbar-image")
    open_slide("video.html")
    pick(".video-box, youtube-video")
    expect(own()[:4] == ["start", "end", "autoplay", "replace-video"], f"a YouTube video's context holds {tools()}")
    open_slide("code.html")
    pick("pre")
    expect(own()[:7] == ["language", "code-colours", "line-numbers", "highlight", "code-reset", "smaller", "larger"], f"code's context holds {tools()}")
    open_slide("maths.html")
    pick(".slide-body > :nth-child(3 of .el-text) > p")  # (the text holding only the display line \[ … \])
    # (a line holding only an equation is text like any other line: Benjamin via RELAY, 2026-12-04)
    expect("bold" in own() and "tex" not in own(), f"a line holding only an equation does not hold the text's tools: {tools()}")

    # ---- sizes follow the theme's scale, colours its palette; all of it undoes
    open_slide("plain.html")
    pick("h2")
    before = text()
    tool("smaller")
    tool("smaller")
    line = next(line for line in text().splitlines() if "<h2" in line)
    # (Smaller's own state, not its button: since Text style (2026-12-09) a heading's Size group may be folded at 1280 px.)
    off = page.evaluate("(() => { const s = SlideTools.state('smaller', SlideTools.ctx()); return !!s && s.enabled === false; })()")
    expect('class="size-xs"' in line and off, f"two steps smaller gave {line!r}, and the button is still on")
    # The colour picker (core/colour.js): the theme's colours first, as classes; then one's own and the grid.
    tool("colour")
    swatches = page.evaluate("[...document.querySelectorAll('.cp-picker .cp-swatch.theme')].map((b) => b.getAttribute('aria-label'))")
    page.locator('.cp-picker [aria-label="Accent (the theme\'s)"]').click()
    line = next(line for line in text().splitlines() if "<h2" in line)
    live = page.evaluate("getComputedStyle(document.querySelector('.reveal .present h2')).color")
    accent = page.evaluate("getComputedStyle(document.querySelector('.reveal')).getPropertyValue('--accent').trim()")
    expect(swatches == [f"{w} (the theme's)" for w in ("Text", "Heading", "Background", "Panel", "Accent", "Muted", "Alert", "Good")] and "tone-accent" in line and "style=" not in line and "#" not in line,
           f"the colours offered are {swatches}; Accent wrote {line!r} (the heading is {live}, the accent {accent})")
    for _ in range(3):
        page.keyboard.press("Control+z")
    expect(text() == before and not state()["dirty"], "Ctrl+Z did not take the sizes and the colour back")
    pick("h2")  # (undoing shows the slide anew, without a selection)
    page.keyboard.press("Control+]")
    expect('class="size-l"' in next(line for line in text().splitlines() if "<h2" in line), "Ctrl+] did not make the heading a step larger")
    page.keyboard.press("Control+Shift+E")
    expect("text-align:center" in next(line for line in text().splitlines() if "<h2" in line), "Ctrl+Shift+E did not centre the heading")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")

    # ---- Bold with a box chosen, not typed in: all of its text, the box left chosen, one step (the tool sweep, 2026-12-02)
    open_slide("plain.html")
    pick("h2")
    steps = state()["steps"]
    page.keyboard.press("Control+b")
    page.wait_for_timeout(150)
    expect("<h2><b>A heading and bullets</b></h2>" in text() and state()["selected"] == "h2" and not state()["typing"] and state()["steps"] == steps + 1,
           f"Ctrl+B on a chosen heading: {[l for l in text().splitlines() if '<h2' in l]}, chosen {state()['selected']}, typing {state()['typing']}")
    pick("ul > li")
    tool("bold")
    page.wait_for_timeout(150)
    bullets = [l.strip() for l in text().splitlines() if "One idea" in l or "like this one" in l or "sub-point" in l]
    expect(bullets == ["<li><b>One idea per slide</b></li>", "<b>A list inside a list is a sub-point</b>", "<li><b>like this one</b></li>"] and state()["selected"] == "ul",
           f"Bold on a chosen list with a list inside: {bullets}, chosen {state()['selected']}")
    tool("bold")
    page.wait_for_timeout(150)
    expect("<b>One idea" not in text() and "<li><b>Bold</b> and" not in text(), "Bold again on an all-bold list did not take it off")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(150)
    expect("<h2>A heading and bullets</h2>" in text() and "<li><b>Bold</b> and" in text(), "three Ctrl+Z did not undo the three styles")
    # A table chosen whole: Bold styles every cell's words.
    page.keyboard.press("Escape")
    page.keyboard.press("Alt+N")
    page.locator('.tb-menu [data-item="table"]').click()
    page.locator('.ask-grid-cell[data-rows="2"][data-cols="2"]').click()
    page.wait_for_timeout(300)
    # (A new table's cells are empty: two words typed, then the table chosen again.)
    first = page.locator("section.present table th").first.bounding_box()
    page.mouse.dblclick(first["x"] + first["width"] / 2, first["y"] + first["height"] / 2)
    page.keyboard.type("One")
    page.keyboard.press("Tab")
    page.keyboard.type("Two")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.keyboard.press("Escape")  # (the first ends typing and keeps the cell selected; the second lets the cell go)
    page.wait_for_timeout(200)
    if state()["selected"] == "table":
        cells = page.evaluate("[...document.querySelectorAll('section.present table :is(th, td)')].filter((c) => c.textContent.trim()).length")
        page.keyboard.press("Control+b")
        page.wait_for_timeout(150)
        expect(text().count("<b>") >= cells > 0 and state()["selected"] == "table", f"Ctrl+B on a chosen table: {text().count('<b>')} bold of {cells} cells with words")
    else:
        expect(False, f"a new table is not chosen: {state()['selected']}")
    # Typing in a cell (the one tools rule: its text is text, then the table): the row has the text's tools, acting on the
    # cell, and the table's rows, columns and cells; the floating toolbar a text box's. The table chosen whole has none of
    # the words' tools.
    words = ["underline", "strike", "link", "colour", "text-highlight", "inline-maths", "cite", "bullets", "align-center", "size", "clear"]
    reach = "[...document.querySelectorAll('.tb-context [data-tool]')].map((b) => b.dataset.tool).concat(...[...document.querySelectorAll('.tb-context [data-holds]')].map((b) => b.dataset.holds.split(' ')))"
    floated = "[...document.querySelectorAll('.edit-float:not([hidden]) [data-tool]')].map((b) => b.dataset.tool)"
    whole_row, whole_float = page.evaluate(reach), page.evaluate(floated)
    second = page.locator("section.present table th").nth(1)
    second.click()  # (the table is chosen: this click chooses the cell, the next one types in it)
    page.wait_for_timeout(500)
    second.click()
    page.wait_for_timeout(250)
    typing_row, typing_float = page.evaluate(reach), page.evaluate(floated)
    cell_kind = page.evaluate("SlideToolbar.typesNow().join(' ')")
    expect(state()["typing"] and cell_kind == "text table" and state()["selected"] == "table" and all(w in typing_row for w in words) and "row-below" in typing_row and "merge-cells" in typing_row
           and all(w in typing_float for w in ("underline", "colour", "link", "size")) and not any(w in whole_row or w in whole_float for w in words[:7]),
           f"the tools for a cell's words: typing {state()['typing']} ({cell_kind}), row {typing_row}, floating {typing_float}; the table chosen whole: {whole_row}, {whole_float}")
    th_of = lambda words: [x.strip() for x in text().splitlines() if words in x]  # noqa: E731
    # Centre: that cell's text only (not the column's), typing going on.
    tool("align-center")
    page.wait_for_timeout(200)
    expect(re.search(r'<th style="text-align:\s*center"><b>Two</b></th>', text()) and "<th><b>One</b></th>" in text() and state()["typing"], f"Centre while typing in a cell: {th_of('Two')}, its neighbour {th_of('One')}, typing {state()['typing']}")
    tool("align-left")
    page.wait_for_timeout(200)
    # Bullets: the cell's words a list's point, typing going on in it; again, the words as they were.
    tool("bullets")
    page.wait_for_timeout(300)
    listed = th_of("Two")
    on = re.search(r"<th>\s*<ul>\s*<li><b>Two</b></li>\s*</ul>\s*</th>", text()) and state()["typing"] and page.evaluate("SlideToolbar.typesNow().join(' ')") == "text table"
    tool("bullets")
    page.wait_for_timeout(300)
    expect(on and "<th><b>Two</b></th>" in text() and state()["typing"], f"Bullets on and off in a cell: {listed}, then {th_of('Two')}")
    # Larger with no words chosen: all of the cell's words a size larger (their own size), the table's size kept.
    page.keyboard.press("End")
    tool("larger")
    page.wait_for_timeout(200)
    expect(re.search(r'<th><b><span style="font-size:\s*[\d.]+px">Two</span></b></th>', text()) and 'class="deck-table size-' not in text(), f"Larger in a cell: {th_of('Two')}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    for _ in range(2):  # (after the undo the table is chosen: the cell, then the cursor in it)
        if not state()["typing"]:
            second.click()
            page.wait_for_timeout(550)
    # Colour on one word of the cell, from the row's Colour group.
    page.keyboard.press("Control+a")
    tool("colour")
    page.locator('.cp-picker [aria-label="#4a86e8"]').click()
    page.wait_for_timeout(200)
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    expect('<span style="color:#4a86e8">Two</span>' in text(), f"Text colour on a cell's words wrote {[x.strip() for x in text().splitlines() if 'Two' in x]}")

    fontpick(s, page, state, text, pick, tool, open_slide)
    stylebox(s, page, pick, tool)

    # ---- Line up with a preview, a note when things now overlap, Arrange as a column (the tool sweep, 2026-12-02)
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("(t) => SlideEditor.internal.setText(t, true)", "<section>\n  <div class=\"el el-text\"><h2>Arrange</h2></div>\n"
                  + "".join(f'  <div class="el el-text" style="position:absolute; left:{100 + 200 * k}px; top:{200 + 120 * k}px; width:160px"><p>Box {k}</p></div>\n' for k in range(3)) + "</section>\n")
    page.wait_for_timeout(300)
    for k in range(3):
        page.locator(f"section.present p >> text=Box {k}").click(modifiers=["Shift"] if k else None)
    boxes = lambda: page.evaluate("[...document.querySelectorAll('section.present p')].map((p) => { const r = p.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })")  # noqa: E731
    expect(state()["also"] == 2, f"three boxes not chosen: also {state()['also']}")
    before, was = text(), boxes()
    button = page.locator('.tb-context [data-tool="a-left"]')
    if expect(button.count() == 1, f"Line up the left edges is not in the row: {tools()}"):
        button.hover()
        page.wait_for_timeout(150)
        ghosts = page.evaluate("[...document.querySelectorAll('.tb-ghost')].map((g) => Math.round(g.getBoundingClientRect().x))")
        expect(len(ghosts) == 3 and max(ghosts) - min(ghosts) <= 1 and text() == before and boxes() == was,
               f"hovering Line up left did not show three outlines at one left edge, the slide unchanged: {ghosts}")
        page.mouse.move(5, 5)
        page.wait_for_timeout(100)
        expect(page.locator(".tb-ghost").count() == 0, "the outlines stayed after the pointer left the tool")
    tool("a-left")
    tool("a-top")
    page.wait_for_timeout(150)
    expect("overlap" in page.locator(".edit-toast").inner_text() and "column" in page.locator(".edit-toast").inner_text(),
           f"lining up left edges then tops did not say that they now overlap: {page.locator('.edit-toast').inner_text()!r}")
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(150)
    expect(state()["selected"] == "p" and state()["also"] == 2, f"Ctrl+Z after a line-up let go of the three: {state()['selected']}, also {state()['also']}")
    tool("column")
    page.wait_for_timeout(150)
    got = boxes()
    apart = all(got[i][1] + got[i][3] <= got[i + 1][1] for i in range(2))
    expect(len({b[0] for b in got}) == 1 and apart, f"Arrange as a column did not line up left edges with each one under the other: {got}")
    # Review item 11: one thing alone lines up with the slide (the row's Line up, Arrange → Line up not greyed).
    page.keyboard.press("Escape")
    page.locator("section.present p >> text=Box 1").click()
    page.wait_for_timeout(150)
    arrange_menu = next(m for m in page.evaluate("SlideMenubar.items()") if m["name"] == "Arrange")["items"]
    expect(next(i for i in arrange_menu if i["label"] == "Line up")["enabled"], "Arrange → Line up is greyed with one thing selected")
    page.locator("section.present p >> text=Box 1").click(button="right")
    page.locator('.mb-menu.mb-context .mb-item[data-label="Arrange"]').hover()
    if expect(page.locator('.mb-menu[data-depth="1"] .mb-item[data-label="Line up"]').count() == 1, "the right-click menu has no Line up with the slide for one thing"):
        page.locator('.mb-menu[data-depth="1"] .mb-item[data-label="Line up"]').hover()
        page.locator('.mb-menu[data-depth="2"] .mb-item[data-label="Line up the right edges"]').click()
        page.wait_for_timeout(150)
        line1 = next(l for l in text().splitlines() if "Box 1" in l)
        expect("left:1120px" in line1, f"Line up right with one thing did not put it at the slide's right edge (1280 − 160): {line1}")

    # ---- crop (editor/crop.js): a readable object-view-box, the box the part shown, that comes back the same
    open_slide("two-col.html")
    pick("img")
    whole = page.evaluate("(() => { const r = document.querySelector('.reveal .present img').getBoundingClientRect(); return [r.width, r.height]; })()")
    tool("crop")
    page.wait_for_selector(".crop-frame")
    page.evaluate("SlideToolbar.crop([10, 0, 5, 20])")
    img = next(line for line in text().splitlines() if "<img" in line)
    # (The box without the transform theme/deck.js gives a crop in Firefox, which has no object-view-box:
    # it scales the whole picture up and clips it to the box, so the transformed rect is the whole picture.)
    part = page.evaluate("(() => { const i = document.querySelector('.reveal .present img'), was = i.style.transform; i.style.transform = 'none'; const r = i.getBoundingClientRect(); i.style.transform = was; return [r.width, r.height]; })()")
    expect('object-view-box:inset(10% 0% 5% 20%)' in img.replace(": ", ":") and re.search(r"width:\d+px; height:\d+px", img)
           and abs(part[0] - whole[0] * 0.8) < 3 and abs(part[1] - whole[1] * 0.85) < 3,
           f"the crop wrote {img!r}, its box {part} from {whole} (the part shown, not the picture squeezed)")
    page.keyboard.press("Control+s")
    page.wait_for_function("!SlideEditor.state().dirty")
    open_slide("two-col.html")
    # (Firefox has no object-view-box: theme/deck.js shows the part another way, so the style written is read there.)
    shown = page.evaluate("(() => { const i = document.querySelector('.reveal .present img'); return getComputedStyle(i).objectViewBox || i.getAttribute('style') || ''; })()")
    # A double click on the picture opens the crop: the whole picture with the part shown framed.
    pick("img")
    page.locator(".reveal .present img").first.dblclick()
    page.wait_for_selector(".crop-frame")
    framed = page.evaluate("(() => { const w = document.querySelector('.crop-whole').getBoundingClientRect(), f = document.querySelector('.crop-frame').getBoundingClientRect(); return [(f.top - w.top) / w.height, (w.right - f.right) / w.width, (w.bottom - f.bottom) / w.height, (f.left - w.left) / w.width].map((n) => Math.round(n * 100)); })()")
    expect("inset(10% 0% 5% 20%)" in shown and framed == [10, 0, 5, 20] and "object-view-box" in read("two-col.html"),
           f"the crop came back as {shown!r}, framed {framed}")
    s.shot("toolbar-crop")
    # The right handle dragged in, then a click outside keeps it; Ctrl+Z takes it back.
    handle = page.locator('.crop-handle[data-h="e"]').bounding_box()
    page.mouse.move(handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2)
    page.mouse.down()
    page.mouse.move(handle["x"] - 30, handle["y"] + handle["height"] / 2, steps=4)
    page.mouse.up()
    page.mouse.click(5, 790)
    page.wait_for_timeout(150)
    img = next(line for line in text().splitlines() if "<img" in line)
    right = re.search(r"inset\([\d.]+% ([\d.]+)%", img)
    expect(page.locator(".crop-frame").count() == 0 and right and float(right.group(1)) > 3 and state()["dirty"], f"the dragged handle and a click outside gave {img!r}")
    page.keyboard.press("Control+z")
    expect(not state()["dirty"], "Ctrl+Z did not take the crop back as one step")
    # Esc keeps what was done (the Esc rule); opening and leaving without a change writes nothing.
    pick("img")
    tool("crop")
    page.wait_for_selector(".crop-frame")
    page.keyboard.press("Escape")
    expect(page.locator(".crop-frame").count() == 0 and not state()["dirty"], "Esc in the crop without a change left something")
    # A shape is cropped as well: data-crop, drawn whole and shown through its viewBox.
    page.evaluate("""(() => { const t = SlideEditor.state().text.trimEnd(), s = '<div class="el el-shape" style="position:absolute; left:100px; top:100px; width:300px; height:200px"><svg class="shape" data-shape="ellipse"></svg></div>';
                SlideEditor.internal.setText(/<\\/section>$/.test(t) ? t.replace(/<\\/section>$/, s + '\\n</section>\\n') : t + '\\n' + s + '\\n', true); })()""")
    pick("svg.shape")
    tool("crop")
    page.wait_for_selector(".crop-frame")
    page.evaluate("SlideToolbar.crop([0, 50, 0, 0])")
    # (the shape's wrapper, holding its place and size, and its <svg> on the line after it)
    lines = text().splitlines()
    svg = next("\n".join(lines[k - 1:k + 1]) for k, line in enumerate(lines) if "<svg" in line)
    expect('data-crop="0 50 0 0"' in svg and "width:150px; height:200px" in svg.replace(": ", ":") and 'viewBox="0 0 150 200"' in svg and 'rx="150"' in text(),
           f"a shape's crop wrote {svg!r}")

    # ---- several things: Ctrl+click chooses more, the context lines them up
    open_slide("plain.html")
    pick("h2")
    page.locator(".reveal .present .slide-body > .el > p").first.click(modifiers=["Control"])
    expect(state()["also"] == 1 and own()[:3] == ["a-left", "a-center", "a-right"], f"Ctrl+click: {state()['also']} more chosen, context {tools()}")
    s.shot("toolbar-multi")
    # (The two by their words: lifted out of the layout they go last in the file, after the slide's own hand-placed
    # paragraph, so their order on the page is not the order they had.)
    lined = [page.locator(".reveal .present .slide-body > .el > h2").first.inner_text(), page.locator(".reveal .present .slide-body > .el > p").first.inner_text()]
    tool("a-right")
    rights = page.evaluate("(words) => [...document.querySelectorAll('.reveal .present .slide-body > .el:has(> :is(h2, p))')].filter((e) => words.includes(e.innerText)).map((e) => Math.round(e.getBoundingClientRect().right))", lined)
    expect(len(rights) == 2 and abs(rights[0] - rights[1]) <= 1 and text().count("position:absolute") >= 2, f"lining up the right edges gave {rights}")
    page.keyboard.press("Control+z")
    expect(not state()["dirty"], "Ctrl+Z did not take the lining up back as one step")

    # ---- the Handout focus
    open_slide("plain.html")
    pick("h2")
    tool("larger")
    unsaved = text()
    page.keyboard.press("Control+Shift+H")
    page.wait_for_selector("html.handout-focus .hd-section.current")
    sections = page.locator(".hd-section").count()
    again = page.locator(".hd-section.again").count()
    expect(sections == len(deck.slide_files("check")) and again == 1 and "again" in page.locator(".hd-section.again .hd-again").inner_text()
           and page.locator(".hd-section.again .hd-text").count() == 0,
           f"the handout has {sections} sections, {again} of them a slide shown again")
    expect(page.locator(".hd-section .katex").count() >= 5, "the maths of the handout text is not drawn in the Handout focus")
    expect(tools()[:3] == ["notes-heading", "notes-bold", "notes-italic"] and "background" not in tools(), f"the Handout focus's context holds {tools()}")
    expect(page.locator(".edit-context").is_visible() and row()[:4] == still[:4] and page.evaluate("document.querySelector('.hd-doc').getBoundingClientRect().top") == 104,
           "in the Handout focus the row of tools is not under the bar, or the document does not start under it")
    # Its typography is the handout's.
    type_here = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('.hd-text')); return [s.fontFamily, s.fontSize, s.lineHeight]; })()")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_function("SlideEditor.state().focus === 'slide'")
    expect(text() == unsaved and state()["dirty"] and state()["selected"] == "h2", f"back in the Slide focus: dirty {state()['dirty']}, selected {state()['selected']}")
    page.keyboard.press("Control+z")
    # Writing in another slide's section changes only that slide's handout text.
    maths_before, plain_before = read("maths.html"), read("plain.html")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_selector("html.handout-focus")
    target = page.locator(f'.hd-section[data-i="{deck.slide_files("check").index("examples/maths/slide.html")}"] .hd-text')
    target.scroll_into_view_if_needed()
    target.click()
    page.wait_for_function("SlideEditor.state().file === 'examples/maths/slide.html'")
    page.wait_for_timeout(300)
    page.keyboard.press("Control+End")
    page.keyboard.type(" Added here.")
    typed = page.evaluate("""({ active: document.activeElement.className, file: SlideEditor.state().file, has: document.activeElement.textContent.includes('Added here.'),
              asking: SlideEditor.state().asking, dialogs: document.querySelectorAll('.edit-dialog').length, caret: (getSelection().anchorNode || {}).nodeName,
              inside: document.activeElement.contains(getSelection().anchorNode), editable: document.activeElement.isContentEditable })""")
    page.locator(".hd-head").click()
    try:
        page.wait_for_function("SlideEditor.state().text.includes('Added here.') && !SlideEditor.state().dirty", timeout=8000)
    except Exception:
        problems.append(f"writing in the Maths section did not reach the slide's text: typed into {typed}, the text has it: {'Added here.' in text()}, dirty {state()['dirty']}")
    maths_after = read("maths.html")
    expect(maths_after != maths_before and "Added here." in maths_after.split('class="lecture-notes"')[1] and read("plain.html") == plain_before
           and maths_after.replace(" Added here.", "") == maths_before and git("log", "-1", "--name-only", "--format=").split() == ["slides/examples/maths/slide.html"],
           f"writing in the Maths section: plain.html {'kept' if read('plain.html') == plain_before else 'changed'}; the last commit holds "
           f"{git('log', '-1', '--name-only', '--format=').split()}; maths.html now differs by {[l for l in maths_after.splitlines() if l not in maths_before.splitlines()]}")
    if fixture.ARGS.shots:
        target.scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        s.shot("focus-handout")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_function("SlideEditor.state().focus === 'slide'")
    if fixture.ARGS.shots:
        page.wait_for_timeout(300)
        s.shot("focus-slide")
    # Two columns from the top: a button of the slide's own tools, the class "top" on its <section>.
    page.goto(f"{base}/editor/?talk=check&slide=examples/two-col/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.evaluate("SlideEditor.host.select(null)")
    page.wait_for_selector('[data-tool="columns-top"]')
    page.click('[data-tool="columns-top"]')
    page.wait_for_function("/<section[^>]*class=\"[^\"]*two-col[^\"]*top/.test(SlideEditor.internal.text())")
    tops = page.evaluate("(() => { const s = document.querySelector('.reveal .present .slide-body'); return getComputedStyle(s).alignItems; })()")
    expect(tops == "start", f"Columns from the top does not start the columns at the top: align-items {tops}")
    # The handout page sets the same text the same way.
    page.goto(f"{base}/handout/?talk=check&slide=examples/maths/slide.html")
    page.wait_for_selector(".st-body")
    type_there = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('.st-body')); return [s.fontFamily, s.fontSize, s.lineHeight]; })()")
    expect(type_here == type_there, f"the Handout focus sets the text as {type_here}, the handout page as {type_there}")

    # ---- Export (2026-12-01; one dialog since 2026-12-02): the presentation's own copy, plainly named, one at a time; where one chooses
    open_slide("plain.html")
    copies = os.path.join(work, "presentations", "check", "exports")
    page.locator('[data-tool="share"]').click()
    page.wait_for_selector(".ex-dialog")
    expect(not page.locator(".ex-dialog input[type=checkbox]").first.is_checked() and page.locator(".ex-advanced").get_attribute("open") is None
           and page.evaluate("document.activeElement.classList.contains('ex-main')"),
           "Export opens the dialog: Include the speaker notes off by default, Advanced folded, its Export button focused")
    page.keyboard.press("Enter")
    page.wait_for_selector(".ex-done", timeout=120000)
    # (Beside it the PDF backup, check.pdf, refreshed with every HTML export: export.pdf_backup, on by default.)
    expect(sorted(os.listdir(copies)) == ["check.html", "check.pdf"] and "check.html" in page.locator(".ex-done").inner_text()
           and all(page.locator(f".ex-done button:has-text('{b}')").count() for b in ("Open", "Show in folder", "Copy path")),
           f"Export made the presentation's copy, check.html (and the PDF backup), and said so with Open, Show in folder and Copy path: {os.listdir(copies)}")
    expect(not git("status", "--porcelain", "--", "presentations/check/exports").strip() and git("check-ignore", "presentations/check/exports/check.html").strip(),
           "the presentation's exports/ is not in git")
    # Where one chooses: the system's save dialog is answered for the check (SLIDE_DECK_CHOOSE); with my speaker notes.
    page.evaluate("delete window.showSaveFilePicker")  # (as in Firefox: the tool's server opens the system's dialog)
    page.locator('[data-tool="share"]').click()
    page.wait_for_selector(".ex-dialog")
    page.locator(".ex-check", has_text="Include the speaker notes").locator("input").check()
    page.locator(".ex-dialog button", has_text="Choose…").click()
    page.wait_for_function(f"document.querySelector('.ex-where').value === {json.dumps(chosen)}")
    page.evaluate("document.querySelectorAll('.ex-done').forEach((n) => n.remove())")
    page.locator(".ex-dialog button", has_text="Export").last.click()
    page.wait_for_function("document.querySelector('.ex-done') && document.querySelector('.ex-done').textContent.includes('For me.html')", timeout=120000)
    expect(os.path.isfile(chosen) and sorted(os.listdir(copies)) == ["check (with notes).html", "check.pdf"],
           f"the Export dialog wrote where it was told, and the presentation's one copy is the one with notes now: {sorted(os.listdir(copies))}")
    # The next Export opens with those settings and that folder: its key, then Enter, repeats it.
    page.evaluate("document.querySelectorAll('.ex-done').forEach((n) => n.remove())")
    page.keyboard.press("Control+Alt+E")
    page.wait_for_selector(".ex-dialog")
    again = os.path.join(os.path.dirname(chosen), "check (with notes).html")  # (the folder chosen last; the name the settings make)
    expect(page.locator(".ex-check", has_text="Include the speaker notes").locator("input").is_checked() and page.input_value(".ex-where") == again,
           f"Ctrl+Alt+E opens the dialog with the last settings and folder: {page.input_value('.ex-where')}")
    page.keyboard.press("Enter")
    page.wait_for_function("document.querySelector('.ex-done') && document.querySelector('.ex-done').textContent.includes('check (with notes).html')", timeout=120000)
    expect(os.path.isfile(again), f"Enter exported with the last settings and folder: {os.listdir(os.path.dirname(chosen))}")
    # A theme switched in place (SlideDeck.retheme) moves things on the slide: the floating toolbar picks its free spot
    # again, also while typing (where it otherwise keeps its side), never over the slide's other things.
    page.goto(f"{base}/editor/?talk=check&slide=examples/plain/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(600)
    spot = """(() => { const f = document.querySelector('.edit-float'); if (!f || f.hidden) return null; const r = f.getBoundingClientRect();
              const mine = [SlideEditor.host.selected, ...SlideEditor.host.also].map(SlideEditor.host.liveOf).filter(Boolean);
              const over = [...document.querySelectorAll('section.present *')].filter((el) => el.deckSrc !== undefined && !el.closest('aside') && !mine.some((m) => m === el || m.contains(el) || el.contains(m)))
                .map((el) => el.getBoundingClientRect()).filter((o) => o.width > 1 && o.height > 1)
                .reduce((sum, o) => sum + Math.max(0, Math.min(r.right, o.right) - Math.max(r.left, o.left)) * Math.max(0, Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top)), 0);
              return [Math.round(r.left), Math.round(r.top), Math.round(over)]; })()"""
    page.locator(".sp-rail-b", has_text="Themes").first.click()
    page.wait_for_timeout(400)
    was_theme = page.evaluate("(document.querySelector('.sp-card.on') || {}).dataset.theme")
    for target, typing, theme in [("section.present ul", False, "liu"), ("section.present h2", True, "pitch"), ("section.present ul", False, was_theme)]:
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.locator(target).first.click()
        page.wait_for_timeout(250)
        if typing:
            page.locator(target).first.click()
            page.wait_for_timeout(250)
            page.keyboard.press("End")
        page.locator(f".sp-card[data-theme={theme}]").first.click()
        page.wait_for_timeout(900)
        after = page.evaluate(spot)
        page.evaluate("SlideToolbar.placeFloat(true)")  # (its spot picked from scratch, as after any change)
        fresh = page.evaluate(spot)
        expect(after and after == fresh,
               f"after a switch to the theme {theme}{' while typing' if typing else ''} the floating toolbar stays where the old look put it: {after} (picked again: {fresh}; [left, top, area over other things])")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    # Only an export is handed out.
    try:
        urllib.request.urlopen(base + "/api/exported?path=" + urllib.parse.quote(os.path.join(work, "presentations", "check", "presentation.json")), timeout=10)
        refused = False
    except Exception:
        refused = True
    expect(refused, "/api/exported handed out a file that is not an export")
    # The library page shows the latest export beside the presentation.
    page.add_init_script(fixture.LIST_VIEW)  # (the List's rows; Grid is the default)
    page.goto(base + "/")
    page.wait_for_selector('tr.talk[data-name="check"] .export-latest')
    row = page.locator('tr.talk[data-name="check"]')
    expect("with notes" in row.locator(".export-latest:not(.export-pdf)").inner_text() and row.locator(".export-pdf").inner_text() == "+ PDF",
           f"the library row shows the latest HTML export, and the PDF backup as + PDF: {row.locator('.export-latest').all_inner_texts()}")
    # The row's Export (in its ⋯ menu) opens the same dialog, with the last settings; Esc closes it.
    row.locator(".row-more").click()
    page.locator(".row-menu button", has_text="Export").click()
    page.wait_for_selector(".ex-dialog")
    expect(page.locator(".ex-check", has_text="Include the speaker notes").locator("input").is_checked(), "the library row's Export opens the dialog with the last settings")
    page.keyboard.press("Escape")
    expect(page.locator(".ex-dialog").count() == 0, "Esc closes the Export dialog")
    editor = sum(os.path.getsize(os.path.join(deck.APP, "editor", name)) for name in os.listdir(os.path.join(deck.APP, "editor"))) / 1024
    bar = os.path.getsize(os.path.join(deck.APP, "editor", "toolbar.js")) / 1024
    print(f"  toolbar: the editor's files are {editor:.0f} kB, of which the bar {bar:.0f} kB")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
