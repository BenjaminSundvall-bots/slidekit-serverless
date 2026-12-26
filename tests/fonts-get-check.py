#!/usr/bin/env python3
"""Fonts fetched when asked (0.4, item D): `./slide fonts get "Name"` and the server's /api/fonts/look and /api/fonts/keep,
against a stand-in for Google Fonts on this machine (SLIDE_DECK_FONTS_BASE, for the checks alone), never the internet.

- Asked before anything is kept: the name, the styles, the size and the licence are shown and a "no" keeps nothing.
- A yes writes the four faces, as WOFF2 named by the tool, into the library's fonts/ and into your fonts folder (in the
  check's own config folder), as one version of the library.
- A second get of a font your folder has fetches nothing: it is copied from there.
- No network: one sentence, nothing kept. An answer that is not a font is refused; a file on another host is not
  fetched; a name Google Fonts does not have is said so.
- The request holds the font's name only: the stand-in sees only the css2 address with the family and the face, and
  the files' paths, with a generic User-Agent and no other header that says anything.
- The server: look holds what came back until keep; a Cancel (no keep) leaves nothing; keep writes both folders and a
  version; a token kept once is not kept again.
- A talk travels with its fonts: a presentation or a theme that starts using a font of your folder the library does
  not hold gets it copied into the library's fonts/ in the same version.
- An import (item E): ./slide import of a file in Lato (Google Fonts has it, by the list that comes with the tool) and
  Calibri (it has not) lists both, Calibri with Carlito, fetches nothing and says how; --get-fonts fetches Lato only.
  The page's import asks one question naming Lato with its licence and Calibri with its look-alike; Not now fetches
  nothing; Get fetches, shows the size and asks before keeping.
- The Fonts window, from the library page's Fonts…, the font menu's More fonts… and the theme's More fonts…: its four
  headings, each group's fonts, a preview drawn in the font (a file's face loaded), the installed list drawn only where
  in view, Remove only for the library's and your own; the search over the list with no request, Add asking with the
  size and licence (Cancel keeps nothing, Keep it both folders), Remove saying what still uses a font and taking it out
  as one version; Esc closing it as one layer (the theme editor stays open); ui.scale's zoom on it in the editor.

usage: uv run --with playwright==1.64.1 python -B tests/fonts-get-check.py
"""
import http.server
import json
import os
import shutil
import subprocess
import sys
import threading

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402
import fonts as typefaces  # noqa: E402
import pptx_samples  # noqa: E402

KATEX = os.path.join(fixture.deck.vendor_dir(), "katex", "dist", "fonts")
# The stand-in's families: the face asked for ("0,400" …) → the file it sends (None: no such face, a 400 as Google's).
FAMILIES = {
    "KaTeX Main": {"0,400": "KaTeX_Main-Regular.woff2", "0,700": "KaTeX_Main-Bold.woff2", "1,400": "KaTeX_Main-Italic.woff2", "1,700": "KaTeX_Main-BoldItalic.woff2"},
    "KaTeX Math": {"1,400": "KaTeX_Math-Italic.woff2", "1,700": "KaTeX_Math-BoldItalic.woff2"},
    "Bad Font": {"0,400": "not-a-font.woff2"},
    "Elsewhere Font": {"0,400": "https://fonts.example.org/s/elsewhere.woff2"},
    # A family Google Fonts' list (app/theme/fonts/google-fonts.json) names, not installed here: the Fonts window's Add and
    # the import's question fetch it (its files are KaTeX_Main's, under the tool's names Lato-Regular.woff2 …).
    "Lato": {"0,400": "KaTeX_Main-Regular.woff2", "0,700": "KaTeX_Main-Bold.woff2", "1,400": "KaTeX_Main-Italic.woff2", "1,700": "KaTeX_Main-BoldItalic.woff2"},
}
SLIDES = {"fg/one": '<section id="{id}">\n  <div class="el el-text"><h2>Fonts here</h2></div>\n  <div class="el el-text"><p>Words in a font</p></div>\n</section>\n'}
TALKS = {"fg": {"title": "Fonts", "theme": {"name": "kt"}, "outline": [{"slide": "fg/one"}]}}
HEADINGS = ["In this presentation or library", "Yours (your fonts folder)", "Shipped with the tool", "Installed on this computer"]
SEEN = []  # (path, {header: value}) of every request the stand-in had
THEME = {"name": "kt", "label": "KT", "extends": "generic", "fonts": {"sans": '"KaTeX Main", sans-serif'}}


class StandIn(http.server.BaseHTTPRequestHandler):
    """Google Fonts as the tool asks it: /css2?family=Name:ital,wght@i,w answers CSS with a latin-ext and a latin part;
    /s/<file> the file."""

    def log_message(self, *_args):
        pass

    def do_GET(self):  # noqa: N802
        SEEN.append((self.path, dict(self.headers.items())))
        base = f"http://{self.headers['Host']}"
        if self.path.startswith("/css2?family="):
            family, _, axes = self.path[len("/css2?family="):].replace("+", " ").partition(":ital,wght@")
            file = FAMILIES.get(family, {}).get(axes)
            if not file:
                return self.answer(400, b"<html>no such font</html>", "text/html")
            url = file if file.startswith("https://") else f"{base}/s/{file}"
            css = (f"/* latin-ext */\n@font-face {{\n  font-family: '{family}';\n  src: url({base}/s/ext.woff2) format('woff2');\n}}\n"
                   f"/* latin */\n@font-face {{\n  font-family: '{family}';\n  src: url({url}) format('woff2');\n}}\n")
            return self.answer(200, css.encode(), "text/css")
        if self.path == "/s/not-a-font.woff2":
            return self.answer(200, b"<html>not a font</html>" * 10, "font/woff2")
        if self.path.startswith("/s/") and os.path.isfile(os.path.join(KATEX, self.path[3:])):
            with open(os.path.join(KATEX, self.path[3:]), "rb") as f:
                return self.answer(200, f.read(), "font/woff2")
        return self.answer(404, b"", "text/plain")

    def answer(self, status, body, kind):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def setup(work):
    fixture.own_library(work)  # (a library of one's own: an import writes only into one)
    os.makedirs(os.path.join(work, "themes", "kt"))
    with open(os.path.join(work, "themes", "kt", "theme.json"), "w", encoding="utf-8") as f:
        json.dump(THEME, f, indent=2)


def get(s, name, answer=None, base=None, yes=False):
    """./slide fonts get <name> in the check's library and config folder: (exit code, what it printed)."""
    env = {**os.environ, "SLIDE_DECK_HOME": s.work, "SLIDE_DECK_FONTS_BASE": base or os.environ["SLIDE_DECK_FONTS_BASE"]}
    done = subprocess.run([os.path.join(fixture.deck.ROOT, "slide"), "fonts", "get", name, *(["--yes"] if yes else [])],
                          input=answer or "", capture_output=True, text=True, env=env, timeout=60)
    return done.returncode, done.stdout + done.stderr


def files(where, stem):
    return sorted(f for f in os.listdir(where) if f.startswith(stem)) if os.path.isdir(where) else []


def commits(s):
    return int(fixture.git(s.work, "rev-list", "--count", "HEAD").strip() or 0)


def command_line(s):
    lib, mine = typefaces.folder(s.work), typefaces.personal()
    expect(mine.startswith(os.path.dirname(fixture.config_dir(s.work))), f"your fonts folder is in the check's config folder: {mine}")
    # Asked first; no keeps nothing.
    code, said = get(s, "KaTeX Main", "n\n")
    expect("KaTeX Main" in said and "open licence (Google Fonts)" in said and "https://fonts.google.com/specimen/KaTeX+Main/license" in said
           and "kB" in said and "regular, bold, italic, bold italic" in said and "Keep it? [y/N]" in said, f"the name, styles, size and licence shown, then asked: {said!r}")
    expect(code == 1 and "Nothing was kept." in said and not files(lib, "KaTeX") and not files(mine, "KaTeX"), f"no keeps nothing: {code} {said!r}")
    # Only the name: the paths are the css2 address with the family and a face, and the files; the headers say nothing.
    expect(SEEN and all(p.startswith(("/css2?family=KaTeX+Main:ital,wght@", "/s/")) for p, _h in SEEN), f"the request holds the name only: {[p for p, _h in SEEN]}")
    headers = {k.lower() for _p, h in SEEN for k in h}
    expect(headers <= {"host", "user-agent", "accept-encoding", "connection"} and all(h.get("User-Agent") == typefaces.AGENT for _p, h in SEEN),
           f"no header but a generic User-Agent: {sorted(headers)}")
    # Yes: both folders, the four faces, one version.
    before = commits(s)
    code, said = get(s, "KaTeX Main", "y\n")
    want = ["KaTeXMain-Bold.woff2", "KaTeXMain-BoldItalic.woff2", "KaTeXMain-Italic.woff2", "KaTeXMain-Regular.woff2"]
    expect(code == 0 and files(lib, "KaTeX") == want and files(mine, "KaTeX") == want, f"kept in both folders: {code} {said!r} {files(lib, 'KaTeX')} {files(mine, 'KaTeX')}")
    expect(commits(s) == before + 1 and "fonts/KaTeXMain-Regular.woff2" in fixture.git(s.work, "show", "--name-only", "HEAD"), "one version of the library holds them")
    expect(all(typefaces.fontfile.read(os.path.join(lib, f)) for f in want), "each file kept is a font fontfile reads")
    # A second get fetches nothing: your folder has it.
    for f in files(lib, "KaTeX"):
        os.remove(os.path.join(lib, f))
    fixture.git(s.work, "commit", "-qam", "fonts gone")
    SEEN.clear()
    code, said = get(s, "katex main", yes=True)
    expect(code == 0 and not SEEN and files(lib, "KaTeX") == want and "nothing is fetched" in said, f"a second get fetches nothing and copies: {code} {said!r} {SEEN[:2]}")
    # No network: one sentence. (A port nothing listens on.)
    code, said = get(s, "Inter", yes=True, base="http://127.0.0.1:9")
    expect(code == 1 and said.strip() == "Google Fonts could not be reached (no network?): nothing was fetched.", f"no network said in one sentence: {said!r}")
    # Not a font; a file on another host; a name it does not have.
    code, said = get(s, "Bad Font", yes=True)
    expect(code == 1 and "not a font for Bad Font" in said and not files(lib, "Bad") and not files(mine, "Bad"), f"a file that is not a font is refused: {said!r}")
    code, said = get(s, "Elsewhere Font", yes=True)
    expect(code == 1 and "did not offer Elsewhere Font" in said and not any("elsewhere" in p for p, _h in SEEN), f"a file on another host is not fetched: {said!r}")
    code, said = get(s, "No Such Font", yes=True)
    expect(code == 1 and "has no font named No Such Font" in said, f"a name it does not have: {said!r}")
    code, said = get(s, "../etc", yes=True)
    expect(code == 1 and "letters, digits and spaces" in said and not any("etc" in p for p, _h in SEEN), f"a name that is not a name is not sent: {said!r}")


def server(s):
    lib, mine = typefaces.folder(s.work), typefaces.personal()
    status, found = fixture.post(s.base + "/api/fonts/look", {"name": "KaTeX Math"})
    expect(status == 200 and found.get("family") == "KaTeX Math" and found.get("styles") == ["italic", "bold italic"] and found.get("licence") and found.get("size")
           and found.get("from") == "Google Fonts" and found.get("token"), f"look: what it is, before anything is kept: {found}")
    expect(not files(lib, "KaTeXMath") and not files(mine, "KaTeXMath"), "look keeps nothing (Cancel is not asking for keep)")
    status, found = fixture.post(s.base + "/api/fonts/look", {"name": "KaTeX Math"})
    before = commits(s)
    status, kept = fixture.post(s.base + "/api/fonts/keep", {"token": found["token"]})
    expect(status == 200 and files(lib, "KaTeXMath") == ["KaTeXMath-BoldItalic.woff2", "KaTeXMath-Italic.woff2"] and len(files(mine, "KaTeXMath")) == 2
           and typefaces.fontfile.key("KaTeX Math") in {typefaces.fontfile.key(f) for f in kept.get("fonts", [])} and commits(s) == before + 1, f"keep: both folders, the font list, one version: {status} {kept}")
    status, again = fixture.post(s.base + "/api/fonts/keep", {"token": found["token"]})
    expect(status == 400 and "get it again" in again.get("error", ""), f"a token is kept once: {status} {again}")
    status, bad = fixture.post(s.base + "/api/fonts/look", {"name": "Bad Font"})
    expect(status == 400 and "not a font" in bad.get("error", ""), f"the server says a refusal in one sentence: {bad}")


def carried(s):
    """A presentation and a theme that start using a font of your folder: the library's fonts/ gets it in the same version."""
    lib = typefaces.folder(s.work)
    for f in files(lib, "KaTeXMain"):
        os.remove(os.path.join(lib, f))
    fixture.git(s.work, "commit", "-qam", "fonts gone again")
    status, _ = fixture.post(s.base + "/api/settings", {"deck": "check", "set": {"theme": {"name": "kt"}}})
    shown = fixture.git(s.work, "show", "--name-only", "HEAD")
    expect(status == 200 and len(files(lib, "KaTeXMain")) == 4 and "fonts/KaTeXMain-Regular.woff2" in shown and "presentations/check" in shown,
           f"a presentation's new theme brings the font of your folder into the library, one version: {status} {files(lib, 'KaTeXMain')}")
    for f in files(lib, "KaTeXMain"):
        os.remove(os.path.join(lib, f))
    fixture.git(s.work, "commit", "-qam", "fonts gone a third time")
    status, _ = fixture.post(s.base + "/api/look/save", {"kind": "theme", "name": "kt2", "data": {**THEME, "name": "kt2", "label": "KT two"}})
    expect(status == 200 and len(files(lib, "KaTeXMain")) == 4 and "fonts/KaTeXMain-Regular.woff2" in fixture.git(s.work, "show", "--name-only", "HEAD"),
           f"a theme saved naming it brings it too: {status} {files(lib, 'KaTeXMain')}")
    status, _ = fixture.post(s.base + "/api/look/save", {"kind": "theme", "name": "kt3", "data": {**THEME, "name": "kt3", "label": "KT three", "fonts": {"sans": "Liberation Sans"}}})
    expect(status == 200 and not files(lib, "Liberation"), "a font that comes with the tool is not copied")


def clear(s, stem):
    """A family's files out of the library's fonts/ (committed) and your fonts folder."""
    for place in (typefaces.folder(s.work), typefaces.personal()):
        for f in files(place, stem):
            os.remove(os.path.join(place, f))
    fixture.git(s.work, "commit", "-qam", f"{stem} gone")


def import_cli(s):
    """./slide import of a file in Lato (Google Fonts has it) and Calibri (it has not): listed, nothing fetched; --get-fonts gets Lato."""
    source = os.path.join(s.scratch, "lato.pptx")
    pptx_samples.lettered(source, fonts=("Lato", "Calibri"))
    env = {**os.environ, "SLIDE_DECK_HOME": s.work}
    SEEN.clear()
    done = subprocess.run([os.path.join(fixture.deck.ROOT, "slide"), "import", source, "--as", "lato-one"], capture_output=True, text=True, env=env, timeout=120)
    said = done.stdout + done.stderr
    expect(done.returncode == 0 and "Google Fonts has Lato (open licence (Google Fonts)); nothing was fetched" in said and "--get-fonts" in said and not SEEN and not files(typefaces.folder(s.work), "Lato"),
           f"./slide import lists Lato, fetches nothing and says how: {said[-600:]!r} {SEEN[:2]}")
    expect("Calibri (Carlito stands in)" in said and "Google Fonts does not have Calibri." in said, f"Calibri listed with its look-alike, not offered: {said[-600:]!r}")
    done = subprocess.run([os.path.join(fixture.deck.ROOT, "slide"), "import", source, "--as", "lato-two", "--get-fonts"], capture_output=True, text=True, env=env, timeout=120)
    said = done.stdout + done.stderr
    expect(done.returncode == 0 and "got Lato from Google Fonts" in said and len(files(typefaces.folder(s.work), "Lato-")) == 4 and len(files(typefaces.personal(), "Lato-")) == 4
           and all("Lato" in p or p.startswith("/s/") for p, _h in SEEN) and "fonts: Lato from Google Fonts" in fixture.git(s.work, "log", "-1", "--format=%s"),
           f"--get-fonts fetches Lato into both folders as one version, asking for its name only: {said[-600:]!r}")
    expect(not any("Calibri" in p for p, _h in SEEN), "Calibri, which Google Fonts has not, is never asked for")
    clear(s, "Lato-")


def window(s):
    """The Fonts window from the library page's Fonts…: the four groups, previews in view only, Add and Remove, Esc."""
    page = s.page
    s.goto("/", ready="#fonts-open")
    page.click("#fonts-open")
    page.wait_for_selector("dialog.fonts-window[open] .fw-row")
    heads = [t.rsplit(" ", 1)[0] for t in page.locator("dialog.fonts-window .fw-group h3").all_inner_texts()]
    expect(heads == HEADINGS, f"the four headings, in the order a font is looked for: {heads}")
    group = lambda g: page.locator(f".fw-group[data-group='{g}'] .fw-row")  # noqa: E731
    names = {g: [n.lower() for n in group(g).locator(".fw-name").all_inner_texts()] for g in ("library", "personal", "shipped", "installed")}
    expect(any("katex" in n for n in names["library"]) and any("katex" in n for n in names["personal"]) and "liberation sans" in names["shipped"]
           and len(names["installed"]) == len(typefaces.installed()) and group("installed").count() > 50,
           f"each group lists its fonts: { {g: n[:4] for g, n in names.items()} } ({len(names['installed'])} installed)")
    page.wait_for_function("""() => { const s = document.querySelector(".fw-group[data-group='library'] .fw-row .fw-sample");
      return s && /^"?fw-/.test(s.style.fontFamily) && [...document.fonts].some((f) => f.family.replace(/"/g, '') === s.style.fontFamily.replace(/"/g, '') && f.status === 'loaded'); }""", timeout=8000)
    drawn = page.evaluate("""() => [...document.querySelectorAll(".fw-group[data-group='installed'] .fw-row .fw-sample")].map((s) => !!s.style.fontFamily)""")
    expect(sum(drawn) < len(drawn) and not drawn[-1], f"a long installed list draws only the rows in view: {sum(drawn)} of {len(drawn)} drawn")
    expect(len(group("library").locator(".fw-remove").all()) == group("library").count() and group("shipped").locator(".fw-remove").count() == 0
           and group("installed").locator(".fw-remove").count() == 0, "Remove on the library's and your own fonts only")
    # Add: Lato from the search (offline list), asked about with its size and licence; Cancel keeps nothing, Keep it keeps it.
    SEEN.clear()
    page.fill(".fw-search", "Lato")
    page.wait_for_selector(".fw-results li .fw-add")
    expect(not SEEN, "the search sends nothing: Google Fonts' list comes with the tool")
    add = page.locator(".fw-results li", has_text="Lato").first.locator(".fw-add")
    add.click()
    page.wait_for_selector("dialog.core-ask[open]")
    asked = page.inner_text("dialog.core-ask")
    expect("Keep Lato?" in asked and "open licence (Google Fonts)" in asked and "kB" in asked and "regular, bold, italic, bold italic" in asked,
           f"Add asks with the name, styles, size and licence: {asked!r}")
    expect(not files(typefaces.folder(s.work), "Lato") and not files(typefaces.personal(), "Lato"), "nothing is kept while it asks")
    page.locator("dialog.core-ask").get_by_role("button", name="Cancel").click()
    page.wait_for_timeout(300)
    expect(not files(typefaces.folder(s.work), "Lato") and not files(typefaces.personal(), "Lato"), "Cancel keeps nothing")
    add.click()
    page.wait_for_selector("dialog.core-ask[open]")
    page.locator("dialog.core-ask").get_by_role("button", name="Keep it").click()
    page.wait_for_function("() => [...document.querySelectorAll(\".fw-group[data-group='library'] .fw-name\")].some((n) => n.textContent === 'Lato')", timeout=8000)
    expect(len(files(typefaces.folder(s.work), "Lato-")) == 4 and len(files(typefaces.personal(), "Lato-")) == 4, "Keep it: Lato in both folders, listed in the window")
    # Remove: asked first, saying what still uses it (the theme KT names KaTeX Main); Cancel keeps it.
    group("library").filter(has_text="KaTeXMain").locator(".fw-remove").click()
    # (the one delete warning, core/delete.js: what still uses it listed, "Delete everywhere")
    page.wait_for_selector("dialog.core-ask.dw[open]")
    asked = page.inner_text("dialog.core-ask")
    expect("Remove KaTeXMain?" in asked and "the theme KT" in asked and "the theme KT two" in asked and page.locator("dialog.dw button.danger").inner_text() == "Delete everywhere",
           f"Remove says what in the library still uses the font: {asked!r}")
    page.locator("dialog.core-ask").get_by_role("button", name="Cancel").click()
    page.wait_for_timeout(200)
    expect(len(files(typefaces.folder(s.work), "KaTeXMain")) == 4, "Cancel keeps it")
    group("library").filter(has_text="Lato").locator(".fw-remove").click()
    page.wait_for_selector("dialog.core-ask.dw[open]")
    page.locator("dialog.dw button.danger").click()
    page.wait_for_function("() => ![...document.querySelectorAll(\".fw-group[data-group='library'] .fw-name\")].some((n) => n.textContent === 'Lato')", timeout=8000)
    expect(not files(typefaces.folder(s.work), "Lato") and len(files(typefaces.personal(), "Lato-")) == 4 and "auto lib/fonts: delete" in fixture.git(s.work, "log", "-1", "--format=%s"),
           "Remove takes it out of the library as one version; your folder keeps its own")
    s.shot("fonts-window")
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog.fonts-window", state="detached")
    expect(page.locator("#fonts-open").is_visible(), "Esc closes the window, one layer")
    clear(s, "Lato-")


def from_editor(s):
    """More fonts… in the font menu of a selected text and in the theme's fonts open the same window; ui.scale sizes it."""
    page = s.page
    s.goto("/editor/?talk=fg", ready="html.deck-ready.editing", settle=500)
    s.pick("p")
    s.tool("font-family", "more-fonts")  # (the one font list: the row's font box, editor/fontpick.js)
    page.wait_for_selector("dialog.fonts-window[open] .fw-group")
    expect(page.locator("dialog.fonts-window .fw-group h3").count() == 4, "the font menu's More fonts… opens the Fonts window")
    zoom = page.evaluate("getComputedStyle(document.querySelector('dialog.fonts-window')).zoom")
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog.fonts-window", state="detached")
    expect(str(zoom) == "1.25", f"the window is sized by ui.scale as the other popups: zoom {zoom}")
    page.evaluate("SlideLooksMode.enter('theme', 'kt')")
    page.wait_for_function("window.SlideThemePanel && window.SlideThemePanel.editing() === 'kt'", timeout=10000)
    if not page.locator(".tp-actions button", has_text="More fonts…").is_visible():
        page.click(".sp-panel .tp-advanced summary")
    page.locator(".tp-actions button", has_text="More fonts…").click()
    page.wait_for_selector("dialog.fonts-window[open] .fw-group")
    expect(page.locator("dialog.fonts-window .fw-group h3").count() == 4, "the theme's More fonts… opens the same window")
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog.fonts-window", state="detached")
    expect(page.evaluate("window.SlideThemePanel.editing()") == "kt", "Esc closes the window and leaves the theme editor open")
    page.evaluate("SlideThemePanel.stop()")


def import_page(s):
    """The page's import: one question naming Lato (Google Fonts has it) and Calibri with Carlito (it has not); Not now
    fetches nothing; Get fetches, shows the size, and Keep it keeps it."""
    page = s.page
    s.goto("/", ready="#fonts-open")
    source = os.path.join(s.scratch, "lato.pptx")
    with open(source, "rb") as f:
        data = list(f.read())
    start = "(b) => { window.__imported = SlideCore.importFile(new File([new Uint8Array(b)], 'lato.pptx'), (t) => { window.__said = (window.__said || []).concat(t); }); }"
    SEEN.clear()
    page.evaluate(start, data)
    page.wait_for_selector("dialog.core-ask[open]", timeout=30000)
    asked = page.inner_text("dialog.core-ask")
    expect("This file uses Lato; get it from Google Fonts?" in asked and "open licence (Google Fonts)" in asked and "Google Fonts does not have Calibri" in asked
           and "Carlito stands in for Calibri" in asked, f"one question naming Lato and its licence, Calibri with its look-alike: {asked!r}")
    page.locator("dialog.core-ask").get_by_role("button", name="Not now").click()
    page.wait_for_selector("dialog.core-ask[open] >> text=Imported lato.pptx", timeout=15000)
    expect(not SEEN and not files(typefaces.folder(s.work), "Lato"), "Not now fetches nothing; the look-alikes stay")
    page.locator("dialog.core-ask").get_by_role("button", name="Cancel").click()
    page.evaluate(start, data)
    page.wait_for_selector("dialog.core-ask[open] >> text=Get its fonts from Google Fonts?", timeout=30000)
    page.locator("dialog.core-ask").get_by_role("button", name="Get").click()
    page.wait_for_selector("dialog.core-ask[open] >> text=Keep Lato?", timeout=15000)
    asked = page.inner_text("dialog.core-ask")
    expect("kB" in asked and not files(typefaces.folder(s.work), "Lato"), f"after Get, the size is shown and asked about before anything is kept: {asked!r}")
    page.locator("dialog.core-ask").get_by_role("button", name="Keep it").click()
    page.wait_for_selector("dialog.core-ask[open] >> text=Imported lato.pptx", timeout=15000)
    expect(len(files(typefaces.folder(s.work), "Lato-")) == 4 and len(files(typefaces.personal(), "Lato-")) == 4, "Keep it keeps Lato in both folders")
    page.locator("dialog.core-ask").get_by_role("button", name="Cancel").click()


def main():
    fixture.options()
    if not os.path.isfile(os.path.join(KATEX, "KaTeX_Main-Regular.woff2")):
        print("fonts-get: skipped: KaTeX's fonts are not in vendor/ (./install fetches KaTeX)")
        return 0
    standin = http.server.ThreadingHTTPServer(("127.0.0.1", 0), StandIn)
    threading.Thread(target=standin.serve_forever, daemon=True).start()
    os.environ["SLIDE_DECK_FONTS_BASE"] = f"http://127.0.0.1:{standin.server_address[1]}"
    s = fixture.session(slides=SLIDES, talks=TALKS, setup=setup, prefs={"ui.scale": 1.25}, viewport=(2200, 1000))
    shutil.rmtree(typefaces.personal(), ignore_errors=True)
    command_line(s)
    server(s)
    carried(s)
    import_cli(s)
    window(s)
    from_editor(s)
    import_page(s)
    standin.shutdown()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
