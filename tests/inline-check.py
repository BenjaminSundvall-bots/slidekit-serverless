#!/usr/bin/env python3
"""The text matrix (Benjamin, 2026-12-04: making coloured text bold turned it black): a colour on words, a theme
colour (Accent) and one's own (#c0392b), with each inline format on top, and the other order (the format first,
then the colour), with real keys and clicks while typing, in Chromium and Firefox. Each case: the words keep the
colour given and have the format. The formats: bold, italic, underline, strikethrough, link, size, highlight
(a theme highlight and one's own), and Paste format (the brush) from coloured bold words. Then the file's own
markup the editor has no button for (sub, sup, code, mark, and bold inside them) drawn in the colour around them.

usage: inline-check.py [--browser NAME]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


BODY = ('<section>\n  <h2>Inline</h2>\n  <p id="w">Alpha beta gamma</p>\n'
        '  <p id="file" class="tone-accent">x<sub>sub</sub><sup>sup</sup><code>code</code><b>bold</b><mark>mark</mark>'
        '<i><b>both</b></i> <span style="color:#c0392b"><b>own</b><sup>own2</sup><code>own3</code><mark style="background-color:#ffff00">own4</mark>'
        '<a href="#x">own5</a></span></p>\n</section>\n')

OWN = "#c0392b"
FORMATS = ["bold", "italic", "underline", "strike", "link", "size", "highlight-theme", "highlight-own"]

# The word "beta" selected in the text being typed in, wherever it stands now.
SELECT = """(word) => { const live = document.querySelector('.reveal .present #w') || document.querySelector('.reveal .present p');
  const walk = document.createTreeWalker(live, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const t = walk.currentNode, k = t.data.indexOf(word);
    if (k >= 0) { const r = document.createRange(); r.setStart(t, k); r.setEnd(t, k + word.length); getSelection().removeAllRanges(); getSelection().addRange(r); return true; } }
  return false; }"""
# How "beta" is drawn: its colour, and which formats reach it.
LOOK = """(word) => { const live = document.querySelector('.reveal .present #w') || document.querySelector('.reveal .present p');
  const walk = document.createTreeWalker(live, NodeFilter.SHOW_TEXT); let t = null;
  while (walk.nextNode()) if (walk.currentNode.data.includes(word)) { t = walk.currentNode; break; }
  if (!t) return null;
  const el = t.parentElement, s = getComputedStyle(el), lines = [];
  let mark = null, link = false;
  for (let x = el; x && x !== live.parentElement; x = x.parentElement) { lines.push(getComputedStyle(x).textDecorationLine); if (x.localName === 'mark') mark = mark || getComputedStyle(x).backgroundColor; if (x.localName === 'a') link = true; }
  return { colour: s.color, weight: Number(s.fontWeight), italic: s.fontStyle === 'italic', size: parseFloat(s.fontSize),
    underline: lines.some((l) => l.includes('underline')), strike: lines.some((l) => l.includes('line-through')), mark, link, html: live.innerHTML }; }"""
RGB = """(c) => { const e = document.createElement('i'); e.style.color = c; document.body.append(e); const v = getComputedStyle(e).color; e.remove(); return v; }"""


def main():
    s = fixture.session(prefs={"editor.autosave": False}, setup=lambda work: deck.save("check", {**deck.load("check"), "theme": {"name": "generic"}}),
                        viewport=(1500, 900), timeout=8000, url="/editor/?talk=check&slide=examples/plain/slide.html", ready="html.deck-ready.editing")
    page, kind = s.page, s.kind
    frames = lambda: fixture.frames(page)  # noqa: E731

    def reset(to):
        page.evaluate("(t) => SlideEditor.internal.setText(t, true)", to)
        page.wait_for_selector(".reveal .present #w")
        frames()
    reset(BODY)
    text = lambda: page.evaluate("SlideEditor.internal.text()")  # noqa: E731
    original = text()
    accent = page.evaluate("getComputedStyle(document.querySelector('.reveal .present')).getPropertyValue('--accent').trim()")
    colours = {"theme": page.evaluate(RGB, accent), "own": page.evaluate(RGB, OWN)}
    yellow = page.evaluate(RGB, "#ffff00")

    def typing():
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        b = page.locator(".reveal .present #w").bounding_box()
        page.mouse.click(b["x"] + 20, b["y"] + b["height"] / 2)
        page.wait_for_function("SlideEditor.internal.selectedAt() >= 0")
        page.wait_for_timeout(150)  # (two clicks, not a double click)
        page.mouse.click(b["x"] + 20, b["y"] + b["height"] / 2)
        page.wait_for_function("document.activeElement && document.activeElement.isContentEditable")

    def select():
        page.evaluate(SELECT, "beta")
        frames()

    def tool(name):
        page.locator(f'.tb-context [data-tool="{name}"]').click()
        frames()

    def colour(which):
        select()
        tool("colour")
        page.locator(".cp-picker [aria-label=\"Accent (the theme's)\"]" if which == "theme" else f'.cp-picker [aria-label="{OWN}"]').first.click()
        frames()

    def fmt(name):
        select()
        if name in ("bold", "italic", "underline", "strike"):
            tool(name)
        elif name == "link":
            tool("link")
            page.locator(".ask-dialog .ask-input").fill("https://example.com")
            page.locator(".ask-dialog .edit-done").click()
            page.wait_for_selector(".ask-dialog", state="detached")
        elif name == "size":
            page.click(".tb-context .tx-size-input")  # (a click, as a person does: the words kept)
            page.keyboard.press("Control+a")
            page.keyboard.type("40")
            page.keyboard.press("Enter")
        elif name.startswith("highlight"):
            tool("text-highlight")
            page.locator(".cp-picker [aria-label=\"Panel (the theme's)\"]" if name == "highlight-theme" else '.cp-picker [aria-label="#ffff00"]').first.click()
        frames()

    def look_until(word, ok):
        """The drawn look of a word once ok(look) holds, or after a few seconds the last one (for the message)."""
        return fixture.until(lambda: (lambda look: look if ok(look) else None)(page.evaluate(LOOK, word)), timeout=3) or page.evaluate(LOOK, word)

    def has(look, name):
        if not look:
            return False
        return {"bold": look["weight"] >= 600, "italic": look["italic"], "underline": look["underline"], "strike": look["strike"],
                "link": look["link"], "size": look["size"] > 45, "highlight-theme": bool(look["mark"]) and look["mark"] not in ("rgba(0, 0, 0, 0)", "transparent"),
                "highlight-own": look["mark"] == yellow}[name]

    # one's own colour must be offered in Custom: add it once through ⊕ (kept in the presentation)
    typing()
    select()
    tool("colour")
    page.click('.cp-picker [aria-label="Add a colour of your own"]')
    page.fill(".cp-picker .cp-hex", OWN)
    page.click(".cp-picker .cp-ok")
    frames()
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    frames()
    reset(BODY)
    original = text()

    for which in ("theme", "own"):
        for name in FORMATS:
            for order in ("colour first", "format first"):
                typing()
                if order == "colour first":
                    colour(which)
                    fmt(name)
                else:
                    fmt(name)
                    colour(which)
                look = look_until("beta", lambda look: look["colour"] == colours[which] and has(look, name))
                expect(look and look["colour"] == colours[which] and has(look, name),
                       f"{kind}: {which} colour, {name}, {order}: drawn {look and look['colour']} (want {colours[which]}), format {'there' if has(look, name) else 'missing'}: {look and look['html']!r}")
                page.keyboard.press("Escape")
                page.keyboard.press("Escape")
                reset(original)

    # The size box reached by the keys (Tab: focus without a pointer): the words selected keep their place and get the size.
    for which in ("theme", "own"):
        typing()
        colour(which)
        select()
        page.locator(".tb-context .tx-size-input").focus()  # (as Tab gives it: no pointerdown)
        frames()
        page.keyboard.press("Control+a")
        page.keyboard.type("40")
        page.keyboard.press("Enter")
        look = look_until("beta", lambda look: look["size"] > 45 and look["colour"] == colours[which])
        expect(look and look["size"] > 45 and look["colour"] == colours[which], f"{kind}: the size box reached by Tab on {which}-coloured words gave size {look and look['size']}, {look and look['colour']}: {look and look['html']!r}")
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        reset(original)

    # Paste format: coloured bold words copied with the brush onto plain words while typing.
    for which in ("theme", "own"):
        typing()
        colour(which)
        fmt("bold")
        select()
        page.keyboard.press("Control+Alt+c")
        frames()
        page.keyboard.press("Escape")
        page.evaluate(SELECT, "gamma")
        frames()
        page.keyboard.press("Control+Alt+Shift+v")
        look = look_until("gamma", lambda look: look["colour"] == colours[which] and look["weight"] >= 600)
        expect(look and look["colour"] == colours[which] and look["weight"] >= 600, f"{kind}: Paste format of {which}-coloured bold words gave {look and look['colour']}, weight {look and look['weight']}: {look and look['html']!r}")
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        reset(original)

    # The file's own markup: sub, sup, code, bold, mark and bold in italic, inside a theme colour and one's own.
    drawn = page.evaluate("""() => { const p = document.querySelector('.reveal .present #file'); const out = {};
      for (const el of p.querySelectorAll('sub, sup, code, b, mark, i b, span b, span sup, span code, span mark, span a')) out[el.textContent] = getComputedStyle(el).color;
      return out; }""")
    for word, want in (("sub", "theme"), ("sup", "theme"), ("code", "theme"), ("bold", "theme"), ("both", "theme"), ("own", "own"), ("own2", "own"), ("own3", "own"), ("own4", "own"), ("own5", "own")):
        expect(drawn.get(word) == colours[want], f"{kind}: <{word}> in a {want} colour is drawn {drawn.get(word)} (want {colours[want]})")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
