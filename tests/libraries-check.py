#!/usr/bin/env python3
"""Several libraries (app/backend/libraries.py), without a browser: two throw-away libraries and the
built-in examples.

- the built-in library lists only the examples, and cannot be written to or moved out of;
- a presentation copied from the examples brings its slides, keeps their ids, and is valid there;
  copied again it reuses the very same slides (a second presentation, no second set of slides);
- a slide whose id the other library has for a different slide gets a fresh id, and the folder of it;
- a move takes the presentation and the slides only it used out of the library it left, keeps
  the ones another presentation there still shows, and is one commit in each library;
- moving a slide a presentation still shows is refused;
- themes and layouts are copied, a taken name gets -2;
- a library in format 1, in a browser: the library page's badge and toast and the editor's toast say it is
  read only and name ./slide migrate; a write is refused in the same words and changes nothing.

usage: python3 -B tests/libraries-check.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import libraries  # noqa: E402

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def library(path):
    for folder in ("slides", "presentations"):
        os.makedirs(os.path.join(path, folder), exist_ok=True)
    with open(os.path.join(path, "library.json"), "w", encoding="utf-8") as f:
        json.dump({"formatVersion": deck.format_version()}, f)
    for command in (["init", "-q"], ["config", "user.name", "check"], ["config", "user.email", "check@localhost"], ["config", "commit.gpgsign", "false"],
                    ["add", "-A"], ["commit", "-q", "-m", "made"]):
        subprocess.run(["git", "-C", path, *command], capture_output=True)
    return path


def log(path):
    return fixture.git(path, "log", "--format=%s").splitlines()


def page_check(scratch):
    """The library page's Libraries panel, in a browser (when Playwright is there: uv run --with playwright…)."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("  (no Playwright here: the library page's panel was not tried)")
        return
    mine, other = library(os.path.join(scratch, "mine")), library(os.path.join(scratch, "other"))
    libraries.transfer("presentation", "tutorial", libraries.BUILTIN, other)
    config = os.path.join(scratch, "config")
    os.makedirs(config)
    with open(os.path.join(config, "config.json"), "w", encoding="utf-8") as f:
        json.dump({"library": mine, "libraries": [other]}, f)
    server, base = fixture.serve(None, 8813, env={"SLIDE_DECK_CONFIG_DIR": config, "SLIDE_DECK_SLIDE_THUMBS": "0", "SLIDE_DECK_BACKFILL": "0", "SLIDE_DECK_HOME": None})
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 1400, "height": 900})
            fixture.offline(page.context)
            page.goto(base)
            page.wait_for_selector("#where")
            page.locator("#view").click()
            page.locator("#libraries").click()
            page.wait_for_selector("#other .other-head select")
            choices = page.locator("#other select option").all_inner_texts()
            expect(any("Examples" in c for c in choices) and any("other" in c for c in choices), f"the panel offers {choices}")
            page.locator("#other select").select_option("builtin")
            page.wait_for_selector("#other .other-list")
            row = page.locator("#other .other-list li", has_text="Make each slide once").first  # the presentation (its title slide has the same words)
            expect(row.locator("button", has_text="Copy to my library").count() == 1, "the examples' pitch has no Copy to my library")
            row.locator("button", has_text="Copy to my library").click()
            page.wait_for_function("document.querySelector('#toast') && !document.querySelector('#toast').hidden && /Copied/.test(document.querySelector('#toast').textContent)")
            page.wait_for_function("/1 presentation/.test(document.getElementById('count').textContent)")
            expect(os.path.isfile(os.path.join(mine, "presentations", "pitch", "presentation.json")) and log(mine)[0] == "auto lib: copy in", f"the pitch was not copied into mine: {log(mine)[:2]}")
            # Again: the same presentation id is here, so the page asks; Replace (the default) keeps one pitch.
            row.locator("button", has_text="Copy to my library").click()
            page.wait_for_selector("dialog.other-ask[open]")
            offered = page.locator("dialog.other-ask button").all_inner_texts()
            focused = page.evaluate("document.activeElement.textContent")
            page.locator("dialog.other-ask button", has_text="Replace the existing one").click()
            page.wait_for_function("!document.querySelector('dialog.other-ask')")
            page.wait_for_timeout(500)
            expect(offered == ["Cancel", "Keep both", "Replace the existing one"] and focused == "Replace the existing one"
                   and sorted(os.listdir(os.path.join(mine, "presentations"))) == ["pitch"], f"copying the pitch again offered {offered} (focus {focused!r}) and left {os.listdir(os.path.join(mine, 'presentations'))}")
            # The other library beside: Move here takes the tutorial over, one commit in each.
            page.locator("#other select").select_option(other)
            page.wait_for_selector("#other .other-list li >> text=slide-deck: a tutorial")
            page.locator("#other .other-list li", has_text="slide-deck: a tutorial").locator("button", has_text="Move here").click()
            page.locator("dialog.library-ask[open] button", has_text="Move it").click()  # (asked in the page, not by the browser)
            page.wait_for_function("/2 presentations/.test(document.getElementById('count').textContent)")
            expect(not os.path.exists(os.path.join(other, "presentations", "tutorial")) and log(other)[0] == "auto lib: move out" and log(mine)[0] == "auto lib: move in",
                   f"moving the tutorial: other {log(other)[:2]}, mine {log(mine)[:2]}")
            # Open: the other library becomes the open one, and mine goes beside it.
            page.locator("#other button", has_text="Open").click()
            shown = "~" + other[len(os.path.expanduser("~")):] if other.startswith(os.path.expanduser("~") + os.sep) else other  # (the page says a path under home as ~/…)
            page.wait_for_function("(p) => document.getElementById('where').textContent.includes(p)", arg=shown)
            expect(json.load(open(os.path.join(config, "config.json"), encoding="utf-8"))["library"] == other
                   and page.locator("#other select").input_value() == mine, "Open did not swap the two libraries")
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)


def older_page(scratch):
    """A library in format 1 (tests/format1/library, library.json 1.0-draft) opened in the browser: the library page's
    badge and toast, and the editor's toast, say it is read only and name ./slide migrate; a write is refused in the
    same plain words, and nothing in the library changes (format/SPEC.md §1, deck.format_unknown)."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("  (no Playwright here: an older library's pages were not tried)")
        return
    old = os.path.join(scratch, "old")
    shutil.copytree(os.path.join(deck.ROOT, "tests", "format1", "library"), old)
    said = deck.format_unknown(old)
    expect("older than this tool's" in said and "./slide migrate" in said, f"tests/format1/library is not read as older: {said!r}")
    slide = next(os.path.join(d, f) for d, _, fs in os.walk(os.path.join(old, "slides")) for f in fs if f == "slide.html")
    before = open(slide, encoding="utf-8").read()
    config = os.path.join(scratch, "config-old")
    os.makedirs(config)
    with open(os.path.join(config, "config.json"), "w", encoding="utf-8") as f:
        json.dump({"library": old}, f)
    server, base = fixture.serve(None, 8814, env={"SLIDE_DECK_CONFIG_DIR": config, "SLIDE_DECK_SLIDE_THUMBS": "0", "SLIDE_DECK_BACKFILL": "0", "SLIDE_DECK_HOME": None})
    shown = lambda page: page.evaluate("document.body.innerText")  # noqa: E731
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 1400, "height": 900})
            fixture.offline(page.context)
            page.goto(base)
            page.wait_for_selector("#where .badge")
            badge = page.locator("#where .badge").inner_text()
            page.wait_for_function("document.body.innerText.includes('./slide migrate')")
            expect(badge == "read only: an older format, see ./slide migrate" and "nothing in it is changed" in shown(page),
                   f"the library page on a format 1 library: badge {badge!r}")
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "editor/?talk=intro")  # (it once could not start here: its toast was said before the editor was built)
            page.wait_for_function("document.body.innerText.includes('./slide migrate')")
            expect(not errors and page.locator("html.deck-failed").count() == 0, f"the editor on a format 1 library: {errors}")
            expect("older than this tool's" in shown(page), "the editor on a format 1 library does not say it is read only")
            status, answer = page.evaluate("""async () => { const r = await fetch('/api/save-slide', {method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({slide: 'x', html: '<section id="x"></section>'})}); return [r.status, await r.json()]; }""")
            expect(status == 403 and answer.get("error") == said, f"a write to a format 1 library: {status} {answer}")
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
    expect(open(slide, encoding="utf-8").read() == before, "a slide of a format 1 library was changed")


def main():
    scratch = tempfile.mkdtemp(prefix="slide-deck-libraries-check-")
    try:
        a, b = library(os.path.join(scratch, "a")), library(os.path.join(scratch, "b"))
        built = libraries.summary(libraries.BUILTIN)
        # In this clone the examples are a library like any (Benjamin edits the pitch here); installed, read only.
        expect(sorted(p["name"] for p in built["presentations"]) == sorted(deck.EXAMPLES) and built["readonly"] is (not libraries.builtin_writable())
               and all(s["topic"] in deck.EXAMPLES for s in built["slides"]), f"the built-in library shows {[p['name'] for p in built['presentations']]}")
        writable, libraries.builtin_writable = libraries.builtin_writable, lambda: False  # as an installed package
        try:
            expect(libraries.summary(libraries.BUILTIN)["readonly"], "an installed tool's examples are not read only")
            for attempt in (lambda: libraries.copy("presentation", "pitch", a, libraries.BUILTIN), lambda: libraries.removable("presentation", "pitch", libraries.BUILTIN)):
                try:
                    attempt()
                    expect(False, "an installed tool's examples were written to or moved out of")
                except libraries.Refused:
                    expect(True, "")
        finally:
            libraries.builtin_writable = writable

        # The pitch into a, with its slides and ids; valid there; again: the same slides.
        said = libraries.transfer("presentation", "pitch", libraries.BUILTIN, a)
        here = libraries.summary(a)
        pitch_ids = {s["id"] for k, s in libraries.slides_of(deck.ROOT, True).items() if k.startswith("pitch/")}
        expect(said["name"] == "pitch" and {s["id"] for s in here["slides"]} == pitch_ids and len(here["slides"]) == len(pitch_ids), f"copying the pitch gave {said}, {len(here['slides'])} slides")
        expect(not validate.validate(a).errors, f"the copied pitch is not valid: {validate.validate(a).errors[:3]}")
        expect(log(a)[0] == "auto lib: copy in", f"the copy's commit: {log(a)[:2]}")
        # The presentation's whole folder comes along (the pitch's references.bib), never what is made again.
        bib = lambda root, name: open(os.path.join(root, "presentations", name, "references.bib"), "rb").read() if os.path.isfile(os.path.join(root, "presentations", name, "references.bib")) else None  # noqa: E731
        expect(bib(a, "pitch") is not None and bib(a, "pitch") == bib(deck.ROOT, "pitch")
               and not fixture.git(a, "status", "--porcelain").strip(), "the copied pitch has no references.bib, or it was left out of the commit")
        again = libraries.transfer("presentation", "pitch", libraries.BUILTIN, a)
        here = libraries.summary(a)
        expect(again["name"] == "pitch-2" and len(here["slides"]) == len(pitch_ids) and len(here["presentations"]) == 2
               and len({p["id"] for p in here["presentations"]}) == 2, f"copying the pitch again gave {again}, {len(here['slides'])} slides, {here['presentations']}")

        # A clash: b has a different slide under one of the pitch's ids, and a folder of the same name.
        key, slide = next((k, s) for k, s in libraries.slides_of(a).items())
        # (A slide's title in the list is its heading as shown: not one in a comment above it.)
        os.makedirs(os.path.join(b, "slides", "said", "said-so"))
        with open(os.path.join(b, "slides", "said", "said-so", "slide.html"), "w", encoding="utf-8") as f:
            f.write('<!-- was: <h2>Old words</h2> -->\n<section id="said-so">\n  <div class="el el-text"><h2>New words</h2></div>\n</section>\n')
        listed = libraries.slides_of(b).get("said/said-so/slide.html", {}).get("title")
        expect(listed == "New words", f"a heading in a comment was taken for the slide's title: {listed!r}")
        shutil.rmtree(os.path.join(b, "slides", "said"))
        os.makedirs(os.path.dirname(os.path.join(b, "slides", key)))
        with open(os.path.join(b, "slides", key), "w", encoding="utf-8") as f:
            f.write(f'<section id="{slide["id"]}">\n  <div class="el el-text"><h2>Something else</h2></div>\n</section>\n')
        subprocess.run(["git", "-C", b, "add", "-A"], capture_output=True)
        subprocess.run(["git", "-C", b, "commit", "-q", "-m", "a slide of its own"], capture_output=True)
        there, _ = libraries.copy("slide", key, a, b)
        theirs = libraries.slides_of(b)
        expect(there != key and theirs[there]["id"] != slide["id"] and theirs[key]["id"] == slide["id"] and not validate.validate(b).errors
               and there == f"{key.split('/')[0]}/{theirs[there]['id']}/slide.html",
               f"a clashing slide came in as {there} with id {theirs.get(there, {}).get('id')}")

        # Moving a slide the pitch shows is refused; moving pitch-2 takes nothing the pitch still shows.
        try:
            libraries.transfer("slide", key, a, b, move=True)
            expect(False, "a slide a presentation shows was moved out")
        except libraries.Refused as e:
            expect("pitch" in str(e), f"the refusal says {e}")
        before_a, before_b = len(log(a)), len(log(b))
        made_again = [os.path.join(a, "presentations", "pitch-2", *p) for p in (("exports", "pitch-2.html"), (".cache", "x.json"), (deck.THUMB_FILE,))]
        for path in made_again:  # (git ignores them in a library: exports and pictures are made again)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, "w").close()
        moved = libraries.transfer("presentation", "pitch-2", a, b, move=True)
        expect(bib(b, moved["name"]) == bib(deck.ROOT, "pitch") and not any(
               os.path.exists(os.path.join(b, "presentations", moved["name"], os.path.relpath(p, os.path.join(a, "presentations", "pitch-2")))) for p in made_again),
               f"a moved presentation's folder: {sorted(os.listdir(os.path.join(b, 'presentations', moved['name'])))}")
        expect(not os.path.exists(os.path.join(a, "presentations", "pitch-2")) and len(libraries.slides_of(a)) == len(pitch_ids)
               and os.path.isdir(os.path.join(b, "presentations", moved["name"])) and len(log(a)) == before_a + 1 and len(log(b)) == before_b + 1
               and log(a)[0] == "auto lib: move out" and log(b)[0] == "auto lib: move in", f"moving pitch-2: {moved}, a {log(a)[:2]}, b {log(b)[:2]}")
        expect(not validate.validate(a).errors and not validate.validate(b).errors, "a library is not valid after the move")
        moved = libraries.transfer("presentation", "pitch", a, b, move=True)
        expect(libraries.slides_of(a) == {} and subprocess.run(["git", "-C", a, "status", "--porcelain"], capture_output=True, text=True).stdout.strip() == "",
               f"moving the last presentation left {list(libraries.slides_of(a))[:3]} in a")

        # Replace (Benjamin's pitch: edited in his library, then moved over the tool's): c has the pitch
        # as it came; d has it edited, one slide changed and one dropped. Moving d's over c's with Replace
        # writes the changed slide in place, drops the slide no longer shown, keeps the folder: one commit.
        c, d = library(os.path.join(scratch, "c")), library(os.path.join(scratch, "d"))
        libraries.transfer("presentation", "pitch", libraries.BUILTIN, c)
        libraries.transfer("presentation", "pitch", libraries.BUILTIN, d)
        mine = libraries.slides_of(d)
        changed = next(k for k in mine if k.endswith("/hued-piton/slide.html"))  # (the pitch's light slide, its folder its id)
        dropped = next(k for k in mine if k.endswith("/woody-gust/slide.html"))  # (its looks slide)
        with open(os.path.join(d, "slides", changed), encoding="utf-8") as f:
            text = f.read().replace("</section>", '  <div class="el el-text"><p>really</p></div>\n</section>', 1)
        with open(os.path.join(d, "slides", changed), "w", encoding="utf-8") as f:
            f.write(text)
        talk_path = os.path.join(d, "presentations", "pitch", "presentation.json")
        talk = json.load(open(talk_path, encoding="utf-8"))
        gone_id = mine[dropped]["id"]
        talk["outline"] = libraries._remap(talk["outline"], {})
        for item in talk["outline"]:
            if isinstance(item, dict) and "items" in item:
                item["items"] = [i for i in item["items"] if i.get("slide") != gone_id]
        with open(talk_path, "w", encoding="utf-8") as f:
            f.write(deck.dumps(talk))
        shutil.rmtree(os.path.dirname(os.path.join(d, "slides", dropped)))
        subprocess.run(["git", "-C", d, "add", "-A"], capture_output=True)
        subprocess.run(["git", "-C", d, "commit", "-q", "-m", "edited"], capture_output=True)
        met = libraries.clashes("presentation", "pitch", d, c)
        expect(met["presentation"] == "pitch" and met["slides"] == [changed], f"the clashes Replace would meet: {met}")
        before_c = len(log(c))
        result = libraries.transfer("presentation", "pitch", d, c, move=True, replace=True)
        theirs = libraries.slides_of(c)
        expect(result["name"] == "pitch" and len(theirs) == len(pitch_ids) - 1 and "really" in open(os.path.join(c, "slides", changed), encoding="utf-8").read()
               and not os.path.exists(os.path.join(c, "slides", dropped)) and len(libraries.presentations_of(c)) == 1 and len(log(c)) == before_c + 1
               and json.load(open(os.path.join(c, "presentations", "pitch", "presentation.json"), encoding="utf-8"))["id"] == talk["id"]
               and not validate.validate(c).errors and libraries.presentations_of(d) == {}, f"Replace gave {result}, {len(theirs)} slides, commits {log(c)[:2]}")

        # Themes and layouts.
        os.makedirs(os.path.join(a, "themes", "mine"))
        with open(os.path.join(a, "themes", "mine", "theme.json"), "w", encoding="utf-8") as f:
            json.dump({"name": "mine", "extends": "generic"}, f)
        os.makedirs(os.path.join(a, "layouts"))
        shutil.copy2(os.path.join(deck.APP, "theme", "layouts", "statement.json"), os.path.join(a, "layouts", "big.json"))
        first, second = libraries.copy("theme", "mine", a, b)[0], libraries.copy("theme", "mine", a, b)[0]
        lay1, lay2 = libraries.copy("layout", "big", a, b)[0], libraries.copy("layout", "big", a, b)[0]
        expect((first, second, lay1, lay2) == ("mine", "mine-2", "big", "big-2") and libraries.looks_of(b) == (["mine", "mine-2"], ["big", "big-2"]),
               f"themes and layouts copied as {first}, {second}, {lay1}, {lay2}")
        page_check(scratch)
        older_page(scratch)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
