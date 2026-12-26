#!/usr/bin/env python3
"""Try the cascade's four levels: the element's own formatting, its text style, the theme, the tool's defaults.

A fixture library (fixture.py) gets a theme of its own whose theme.css sets a heading's colour and weight with a
selector of no weight at all (:where), and whose text style Heading sets them too (theme.json's styles: drawn by
looks.styles_css in the `styles` layer). The slide's heading has them set on it as well: the colour as a class the
editor writes (tone-accent, in deck.css's manual layer) and in its style attribute, the weight in its style
attribute. Then, in the viewer, the editor and a one-file export opened from disk, in Chromium and Firefox: the
heading shows its own values; with them taken off, its text style's (whose selector outweighs the class it lost to);
with the text style's rule taken off, the theme's; with the theme's rule taken off, the tool's (deck.css: the
palette's heading colour, weight 650, though its selector outweighs the theme's). Each level wins by its layer alone
(deck.css names their order once, at its top). Run by `./slide check --browser`.

usage: cascade-check.py [--shots DIR]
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

OWN_BLUE, THEME_RED, STYLE_GREEN = "rgb(0, 0, 255)", "rgb(200, 0, 0)", "rgb(0, 150, 0)"
SLIDE = '<section id="{id}">\n  <div class="el el-text"><h2 class="lv tone-accent" style="color: #0000ff; font-weight: 900">Levels</h2></div>\n</section>\n'

# The steps that take each level off, and what the heading shows.
JS = """
(step) => {
  const all = (list) => [...list].flatMap((r) => (r.cssRules && !(r instanceof CSSStyleRule) ? [r, ...all(r.cssRules)] : [r]));
  const off = (layer, test) => {
    let gone = 0;
    for (const sheet of document.styleSheets) {
      let rules = [];
      try { rules = all(sheet.cssRules); } catch (e) { continue; }
      for (const block of rules.filter((r) => r instanceof CSSLayerBlockRule && r.name === layer)) {
        for (let i = block.cssRules.length - 1; i >= 0; i--) if (test(block.cssRules[i].selectorText || '')) { block.deleteRule(i); gone++; }
      }
    }
    return gone;
  };
  const h = document.querySelector('.reveal .slides section.present h2.lv');
  if (step === 'first') return [...document.styleSheets].some((s) => { try { return s.cssRules[0] instanceof CSSLayerStatementRule && s.cssRules[0].nameList.join() === 'vendor,app,theme,styles,manual'; } catch (e) { return false; } });
  if (step === 'own-style') { h.style.removeProperty('color'); h.style.removeProperty('font-weight'); }
  if (step === 'own-class') h.classList.remove('tone-accent');
  if (step === 'text-style') return off('styles', (s) => /\\bh2\\b/.test(s));
  if (step === 'theme') return off('theme', (s) => s.includes('.lv'));
  const c = getComputedStyle(h), root = getComputedStyle(document.documentElement);
  return [c.color, c.fontWeight, root.getPropertyValue('--accent').trim(), root.getPropertyValue('--heading').trim()];
}
"""


def rgb(hex_colour):
    hex_colour = hex_colour.lstrip("#")
    return "rgb({}, {}, {})".format(*(int(hex_colour[i:i + 2], 16) for i in (0, 2, 4)))


def levels(page, where):
    """The four levels taken off one at a time on the page open (the slide on show)."""
    page.wait_for_selector(".reveal .slides section.present h2.lv")
    expect(page.evaluate(JS, "first"), f"{where}: deck.css names the cascade's layers first: vendor, app, theme, styles, manual")
    now = page.evaluate(JS, "measure")
    expect(now[:2] == [OWN_BLUE, "900"], f"{where}: the heading's own style attribute wins over everything: {now}")
    page.evaluate(JS, "own-style")
    now = page.evaluate(JS, "measure")
    expect(now[0] == rgb(now[2]) and now[1] == "400", f"{where}: then its own class (the manual layer) over its text style, whose selector is heavier; the style's weight: {now}")
    page.evaluate(JS, "own-class")
    now = page.evaluate(JS, "measure")
    expect(now[:2] == [STYLE_GREEN, "400"], f"{where}: without its own, the text style's win over the theme's: {now}")
    gone = page.evaluate(JS, "text-style")
    now = page.evaluate(JS, "measure")
    expect(gone >= 1 and now[:2] == [THEME_RED, "300"], f"{where}: without the text style's, the theme's (of no weight) win over the tool's: {now}")
    gone = page.evaluate(JS, "theme")
    now = page.evaluate(JS, "measure")
    expect(gone >= 1 and now[:2] == [rgb(now[3]), "650"], f"{where}: without the theme's, the tool's own (deck.css: the heading colour, 650): {now}")


def setup(work):
    os.makedirs(os.path.join(work, "themes", "cascade"))
    with open(os.path.join(work, "themes", "cascade", "theme.json"), "w", encoding="utf-8") as f:
        # (a theme of its own: nothing but these over the tool's)
        json.dump({"name": "cascade", "label": "Cascade", "styles": {"heading": {"colour": "#009600", "bold": False}}}, f)
    with open(os.path.join(work, "themes", "cascade", "theme.css"), "w", encoding="utf-8") as f:
        f.write(":where(.lv) { color: %s; font-weight: 300; }\n" % THEME_RED)


def main():
    s = fixture.session(slides={"cascade/levels": SLIDE}, setup=setup, browser=False,
                        talks={"cascade": {"title": "Cascade", "theme": {"name": "cascade"}, "outline": [{"slide": "cascade/levels"}]}})
    exported = os.path.join(s.scratch, "cascade.html")
    made = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "cascade", "--out", exported],
                          capture_output=True, text=True, env={**os.environ, "SLIDE_DECK_HOME": s.work})
    expect(made.returncode == 0, f"the talk exports to one file: {made.stderr[-300:]}")
    for kind in fixture.BOTH:
        page = s.new_page(kind=kind)
        s.goto("/presentations/cascade/", page=page)
        levels(page, f"{kind}, viewer")
        fixture.shot(page, f"{kind}-viewer")
        page = s.new_page(kind=kind)
        s.goto("/editor/?talk=cascade", "html.deck-ready.editing", 400, page=page)
        levels(page, f"{kind}, editor")
        if made.returncode == 0:
            page = s.new_page(kind=kind)
            page.context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(("file:", "data:", "blob:")) else route.abort())
            page.goto(f"file://{exported}")
            levels(page, f"{kind}, one-file export")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
