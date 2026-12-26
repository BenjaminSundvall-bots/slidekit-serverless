#!/usr/bin/env python3
"""Try text styles: the editor's Text style picker and the theme editor's list of styles.

A fixture library (fixture.py) gets a theme of its own and a slide with a heading and a text box of three paragraphs,
the first with a size and colour of its own and words in bold, in a colour of their own and in a link. Checked, in
Chromium and Firefox: the row's Text style says the box's paragraphs are Normal text; Subtitle makes each a
<p class="subtitle"> without its own size and colour (the words' colour gone, bold and the link kept) and one Ctrl+Z
brings all of it back; while typing, Heading goes to the paragraph the cursor is in only; the row says Several then; the
Format menu and the right-click menu have Text style; its words to search by name Heading 1; a list's points are
Normal text (the tool greyed, saying so). In the theme editor the Text styles list has the eight styles; Heading's
colour set to the accent draws the slide's heading in it at once and is saved in theme.json's styles. In the suite's browser, on a plain slide in the plain theme and LiU's, each text style
in turn changes nothing around that text: not the slide's classes, look or background, its chrome (footer, logo) nor
a thing placed by hand (a slide is a title slide by its layout only). Run by `./slide check --browser`.

usage: styles-check.py [--shots DIR]
"""
import json
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

SLIDE = ('<section id="{id}">\n  <div class="el el-text"><h2>Styles</h2></div>\n  <div class="el el-text">\n'
         '    <p style="font-size: 40px; color: #ff0000">One <b>bold</b> <span style="color: #00aa00">green</span> <a href="https://example.org">link</a></p>\n'
         '    <p>Two</p>\n    <p>Three</p>\n  </div>\n  <div class="el el-text">\n    <ul>\n      <li>A point</li>\n    </ul>\n  </div>\n</section>\n')


# A plain slide (no layout) whose first thing is the text a style is given, and a thing placed by hand beside it.
PLAIN = ('<section id="{id}">\n  <div class="el el-text"><p>Words to style</p></div>\n'
         '  <div class="el el-text" style="position:absolute; left:700px; top:460px; width:400px"><p>Placed by hand</p></div>\n</section>\n')
STYLE_KEYS = ("title", "subtitle", "heading", "subheading", "small-heading", "quote", "caption", "normal")
# What the slide around the text looks like: the section's look, the background reveal.js draws, the chrome (footer,
# logo, chapter bar), the slide body's own box and the thing placed by hand. Nothing here may follow a text style.
AROUND = """(() => {
  const sec = document.querySelector('.reveal .slides section.present'), body = sec.querySelector(':scope > .slide-body');
  const look = (el, pseudo) => { const c = getComputedStyle(el, pseudo || null); return ['background-color', 'background-image', 'color', 'padding-top', 'padding-left',
    'padding-bottom', 'display', 'flex-direction', 'justify-content', 'align-items', 'text-align', '--slide-background', 'content'].map((p) => c.getPropertyValue(p).trim().slice(0, 60)).join('|'); };
  const box = (el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); };
  const bg = document.querySelector('.reveal .backgrounds .slide-background.present');
  return {
    classes: [...sec.classList].filter((c) => c !== 'present').sort().join(' '), fill: sec.getAttribute('data-background-color'),
    section: [look(sec), look(sec, '::before'), look(sec, '::after')].join(' / '), body: look(body) + ' ' + box(body),
    background: bg ? getComputedStyle(bg).backgroundColor + ' ' + getComputedStyle(bg).backgroundImage : '',
    chrome: [...sec.querySelectorAll('.deck-chrome, .deck-chrome *')].map((el) => el.getAttribute('class') + ' ' + box(el) + ' ' + look(el) + ' ' + getComputedStyle(el).visibility),
    placed: box(sec.querySelector('.el[style*="absolute"]')) + ' ' + look(sec.querySelector('.el[style*="absolute"]')),
  };
})()"""


def plain_slide(s, page, kind):
    """Each text style in turn on a plain slide's text changes only that text's look (Benjamin, 2026-12-10): never the
    slide's background, its title-slide look, its chrome nor another thing's box. In the tool's plain theme and LiU's."""
    for talk in ("plain-generic", "plain-liu"):
        where = f"{kind} {talk}"
        s.goto(f"/editor/?talk={talk}", "html.deck-ready.editing", 600, page=page)
        before = page.evaluate(AROUND)
        s.shot(f"{talk}-normal")
        for key in STYLE_KEYS:
            page.locator('.reveal .present .slide-body > .el-text:not([style*="absolute"]) > *').first.click()
            page.wait_for_timeout(200)
            page.locator('.tb-context [data-tool="text-style"]').click()
            page.locator(f'.tb-menu [data-item="style-{key}"]').click()
            page.wait_for_timeout(350)
            page.keyboard.press("Escape")
            page.keyboard.press("Escape")
            page.wait_for_timeout(250)
            if key == "title":
                s.shot(f"{talk}-title")
            now = page.evaluate(AROUND)
            differ = {k: (before[k], now[k]) for k in before if before[k] != now[k]}
            expect(not differ, f"{where}: the text style {key} changes only that text, nothing around it: {differ}")
        expect("<h1>" not in s.text() and "Words to style" in s.text(), f"{where}: the text back to Normal text: {s.text()[:300]}")


def setup(work):
    os.makedirs(os.path.join(work, "themes", "house"))
    with open(os.path.join(work, "themes", "house", "theme.json"), "w", encoding="utf-8") as f:
        json.dump({"name": "house", "label": "House", "extends": "generic"}, f)


def row_value(page):
    return page.evaluate("(() => { const s = SlideTools.state('text-style', SlideTools.ctx()); return s ? [s.value, s.enabled, s.why] : null; })()")


def check(s, page, kind):
    where = kind
    page.locator(".reveal .present .el-text:has(> p) p").nth(2).click()
    page.wait_for_timeout(250)
    now = row_value(page)
    expect(now and now[0] == "Normal text", f"{where}: the row's Text style says the box's paragraphs are Normal text: {now}")
    page.locator('.tb-context [data-tool="text-style"]').click()
    page.locator('.tb-menu [data-item="style-subtitle"]').click()
    page.wait_for_timeout(400)
    text = s.text()
    expect(text.count('<p class="subtitle">') == 3 and "font-size: 40px" not in text and "#00aa00" not in text and "<b>bold</b>" in text
           and 'href="https://example.org"' in text, f"{where}: Subtitle makes each paragraph a subtitle, its own size and colour and its words' colour gone, bold and the link kept: {text[:400]}")
    s.undo(400)
    text = s.text()
    expect("subtitle" not in text and "font-size: 40px" in text and "#00aa00" in text, f"{where}: one Ctrl+Z brings it all back: {text[:400]}")
    # Typing in the second paragraph: Heading goes to that one alone.
    box = page.locator(".reveal .present .el-text:has(> p)")
    box.click()
    page.wait_for_timeout(200)
    page.locator(".reveal .present .el-text:has(> p) p").nth(1).dblclick()
    page.wait_for_timeout(300)
    page.locator('.tb-context [data-tool="text-style"]').click()
    page.locator('.tb-menu [data-item="style-heading"]').click()
    page.wait_for_timeout(400)
    text = s.text()
    expect(text.count("<h2>Two</h2>") == 1 and "<p>Three</p>" in text and text.count("<h2>") == 2, f"{where}: while typing, Heading goes to the paragraph the cursor is in: {text[:500]}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.locator(".reveal .present .el-text:has(> p) p").last.click()
    page.wait_for_timeout(250)
    now = row_value(page)
    expect(now and now[0] == "Several", f"{where}: with a heading and paragraphs in the box the row says Several: {now}")
    # The menus and the words to find it by.
    places = page.evaluate("SlideTools.where('text-style').map((p) => p.surface + ':' + p.path.join('>'))")
    aliases = page.evaluate("SlideTools.aliases(SlideTools.get('text-style')).map((a) => a.word)")
    expect("menu:Format>Text style" in places and "context:A thing>Text>Text style" in places and "context:Typing>Text style" in places and "Heading 1" in aliases,
           f"{where}: Text style is in the Format menu and the right-click menus, found by Heading 1: {places} {aliases}")
    page.keyboard.press("Escape")
    page.locator(".reveal .present li").first.click()
    page.wait_for_timeout(250)
    now = row_value(page)
    # (Step 4c: offered for a list too, its points being Normal text; a point given another style leaves its list.)
    expect(now is not None and now[0] == "Normal text" and now[1] is not False, f"{where}: a list's points are Normal text, offered in its row: {now}")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    # "Use the presentation's theme" (slidetext.js themeOnly) reaches a styled paragraph: its own colour and size go, its style stays.
    left = page.evaluate("""(() => { const t = document.createElement('template');
      t.innerHTML = '<section><p class="subtitle" style="color:#ff0000; font-size:40px">A</p><p class="caption"><span style="font-family:Arial">B</span></p></section>';
      const n = SlideSource.themeOnly(t.content); return [n, t.innerHTML]; })()""")
    expect(left[0] == 2 and left[1] == '<section><p class="subtitle">A</p><p class="caption">B</p></section>',
           f"{where}: Use the presentation's theme leaves a Subtitle and a Caption to their style: {left}")
    # The theme editor: the list of styles; Heading's colour the accent, drawn at once and saved.
    page.evaluate("SlideLooksMode.enter('theme', 'house')")
    page.wait_for_function("window.SlideThemePanel && window.SlideThemePanel.editing() === 'house'", timeout=10000)
    page.wait_for_selector(".sp-panel .tp-styles")
    names = page.locator(".tp-style-head b").all_inner_texts()
    expect(names == ["Normal text", "Title", "Subtitle", "Heading", "Subheading", "Small heading", "Quote", "Caption"], f"{where}: the theme editor lists the eight text styles: {names}")
    page.click('.tp-style-head[data-style="heading"]')
    colour = page.locator('.tp-style-head[data-style="heading"] + .tp-style-parts select').nth(1)
    colour.select_option("accent")
    page.wait_for_function("""() => { const h = document.querySelector('.reveal .slides section.present h2'), a = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
        const probe = document.createElement('i'); probe.style.color = a; document.body.append(probe); const want = getComputedStyle(probe).color; probe.remove();
        return h && getComputedStyle(h).color === want; }""", timeout=8000)
    expect(True, f"{where}: Heading's colour set to the accent draws the heading in it at once")
    s.shot(f"{kind}-theme-styles")
    page.evaluate("SlideThemePanel.save()")
    page.wait_for_timeout(600)
    with open(os.path.join(s.work, "themes", "house", "theme.json"), encoding="utf-8") as f:
        saved = json.load(f)
    expect((saved.get("styles") or {}).get("heading") == {"colour": "accent"}, f"{where}: saved in theme.json's styles: {saved.get('styles')}")


def main():
    args = fixture.options()
    s = fixture.session(slides={"styles/one": SLIDE, "styles/plain": PLAIN}, setup=setup, browser=False,
                        talks={"styles": {"title": "Styles", "theme": {"name": "house"}, "outline": [{"slide": "styles/one"}]},
                               **{f"plain-{theme}": {"title": "Plain", "theme": {"name": theme}, "outline": [{"slide": "styles/plain"}]} for theme in ("generic", "liu")}})
    for kind in fixture.BOTH:
        # (each browser its own copy of the slide: the first one's changes are undone, its theme put back)
        page = s.new_page(kind=kind, viewport=(1400, 900), timeout=10000)
        s.page = page
        s.goto("/editor/?talk=styles", "html.deck-ready.editing", 600, page=page)
        check(s, page, kind)
        page.evaluate("SlideThemePanel.stop()")
        if kind == s.kind:
            plain_slide(s, page, kind)
        with open(os.path.join(s.work, "themes", "house", "theme.json"), "w", encoding="utf-8") as f:
            json.dump({"name": "house", "label": "House", "extends": "generic"}, f)
        with open(os.path.join(s.work, "slides", "styles", "one", "slide.html"), "w", encoding="utf-8") as f:
            f.write(SLIDE.replace("{id}", s.ids["styles/one"]))
    del args
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
