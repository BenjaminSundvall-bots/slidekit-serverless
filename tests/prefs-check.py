#!/usr/bin/env python3
"""Try the Preferences popup and the preferences file behind it.

A fixture library is made in a temporary git repository (fixture.py), and the server gets a
~/.config/slide-deck of its own there, so one's real preferences are never read or written.
Checked: the defaults with no file; every built-in scheme passes WCAG AA; the cog opens the
popup on the library page and in the editor; choosing the mode and a scheme writes the file,
another page follows at once and a fresh browser has them too; a hand edit of the file shows up
live; a bad value is reported and ignored; a scheme of one's own is made, edited live with a
contrast warning, renamed and deleted; a key is rebound by recording it, works, and a clash is
flagged; a reset removes the key from the file. Run by `./slide check --browser`.

usage: prefs-check.py [--shots DIR]
"""
import json
import os
import re
import sys
import tempfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def pick_scheme(page, mode, row):
    """Choose in a mode's scheme menu (core/menu.js, opened from its button in the Colours tab) the row `row`."""
    button = f".prefs-pop button[aria-label='Colour scheme in {mode} mode']"
    page.click(button)
    try:
        page.wait_for_selector(f".sd-menu [data-tool='{row}']", timeout=5000)
    except Exception:
        # (Once in about 14 Firefox runs the row never came, cause unknown: never opened, or opened and closed?)
        seen = page.evaluate("(b) => ({ menus: document.querySelectorAll('.sd-menu').length, expanded: [...document.querySelectorAll(b)].map((e) => e.getAttribute('aria-expanded')) })", button)
        print(f"  pick_scheme: no row {row} after 5 s: {seen}")
        raise
    page.click(f".sd-menu [data-tool='{row}']")


def main():
    # The server's opener is a stub: it writes the path it would open to this file (prefs.open_file), never an editor.
    opened = os.path.join(tempfile.mkdtemp(prefix="slide-deck-prefs-opener-"), "opened.txt")
    os.environ["SLIDE_DECK_OPENER"] = opened
    s = fixture.session(browser=False)
    work, base = s.work, s.base
    config = fixture.config_dir(work)
    mine = os.path.join(config, "settings.json")
    os.environ["XDG_CONFIG_HOME"] = os.path.dirname(config)
    deck.CONFIG = os.path.join(config, "config.json")
    import prefs  # (after deck.CONFIG points at the checks' own folder)

    def file():
        try:
            with open(mine, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None

    def hand(data):
        os.makedirs(config, exist_ok=True)
        with open(mine, "w", encoding="utf-8") as f:
            f.write(data if isinstance(data, str) else json.dumps(data))

    # --- the built-in schemes, without a browser
    schemes = prefs.schemes()
    names = {s["name"] for s in schemes}
    expect({"slidekit-light", "slidekit-dark", "gruvbox-dark", "gruvbox-light", "dracula", "catppuccin-mocha",
            "catppuccin-latte", "catppuccin-frappe", "catppuccin-macchiato", "one-dark", "one-light"} <= names, f"the built-in schemes: {sorted(names)}")
    expect(not names & {"blackboard-dark", "blackboard-light"}, f"the blackboard schemes are gone: {sorted(names)}")
    expect([(s["name"], s["title"]) for s in schemes[:2]] == [("slidekit-light", "Default Light"), ("slidekit-dark", "Default Dark")], f"the defaults come first, named Default Light and Default Dark: {[(s['name'], s['title']) for s in schemes[:3]]}")
    short = {s["name"]: prefs.check_contrast(s["tokens"], s["mode"]) for s in schemes if prefs.check_contrast(s["tokens"], s["mode"])}
    expect(not short, f"every built-in scheme holds the design language's ratios (text 7:1, soft 5.5:1, accent and status 4.5:1, focus 3:1): {short}")
    expect(all(set(s["tokens"]) == set(prefs.token_names()) for s in schemes), "every built-in scheme gives every colour role")
    files = {}
    for n in sorted(os.listdir(prefs.TOOL_SCHEMES)):
        if n.endswith(".json") and n != "roles.json":
            with open(os.path.join(prefs.TOOL_SCHEMES, n), encoding="utf-8") as f:
                files[n] = json.load(f)
    expect(all(list(d["tokens"]) == prefs.token_names() and list(d.get("shape", {})) == list(prefs.shape_defaults()) for d in files.values()),
           f"every scheme file is in the one format: every role under the same names, in the same order: {[n for n, d in files.items() if list(d.get('shape', {})) != list(prefs.shape_defaults())]}")
    expect(prefs.check_contrast({**prefs.scheme("slidekit-light")["tokens"], "accent-text": "#ffc82e"}, "light") != [],
           "the bright accent as text on a light surface is refused")
    # A file changed while it is read goes out under the version from before the change, so the page asks again
    # (under the new one a page kept the old reading for good: the suite's failure of 2026-12-23).
    if expect(os.path.abspath(prefs.user_file()) == os.path.abspath(mine), f"the check's file is the one prefs reads: {prefs.user_file()}"):
        hand({"ui.scale": 1.1})
        real = prefs.read_user

        def changed_meanwhile():
            got = real()
            hand({"ui.scale": 1.2})
            os.utime(mine, ns=(os.stat(mine).st_mtime_ns + 5_000_000,) * 2)
            return got
        prefs.read_user = changed_meanwhile
        state = prefs.load()
        prefs.read_user = real
        expect(state["effective"]["ui.scale"] == 1.1 and state["version"] != prefs.version(),
               f"a reading from before a change does not carry the version from after it: {state['effective']['ui.scale']}, {state['version']} / {prefs.version()}")
        os.remove(mine)

    token = lambda page, name: page.evaluate(f"getComputedStyle(document.documentElement).getPropertyValue('--ui-{name}').trim()")  # noqa: E731
    page = s.new_page(viewport=(1400, 860))
    context = page.context
    page.on("dialog", lambda d: d.accept())
    page.goto(f"{base}/")
    page.wait_for_selector("header.top .ui-cog")

    # --- no file: the defaults
    got = page.evaluate("fetch('/api/preferences').then((r) => r.json())")
    expect(file() is None and got["set"] == [] and got["problems"] == [] and got["effective"]["mode"] == "light",
           f"with no file every preference is its default: set {got['set']}, problems {got['problems']}")
    expect(page.evaluate("document.documentElement.dataset.ui") == "light" and token(page, "bg") == "#f3f1ee" and token(page, "radius") == "6px"
           and token(page, "on") == "#ffc82e",
           f"the library page is light when nothing is set, in slidekit-light, its shape and its \"on\" with it: {token(page, 'bg')} {token(page, 'radius')} {token(page, 'on')}")
    expect(page.evaluate("SlideCore.keys.is(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }), 'editor.save')")
           and not page.evaluate("SlideCore.keys.is(new KeyboardEvent('keydown', { key: 's' }), 'editor.save')"),
           "the default keys are known to the page before anything is fetched")

    # --- the popup: mode and schemes
    page.click("header.top .ui-cog")
    page.wait_for_selector(".prefs-pop .prefs-seg")
    expect(page.locator(".prefs-pop .prefs-tabs button").count() == 6, f"the popup has its six tabs: {page.locator('.prefs-pop .prefs-tabs button').all_inner_texts()}")
    # --- the file itself: opened by the server in the system's editor (here the stub), made as {} when there is none
    was_opened = lambda: open(opened, encoding="utf-8").read().splitlines() if os.path.isfile(opened) else []  # noqa: E731
    button = page.locator(".prefs-pop .prefs-head .prefs-open-file")
    expect(button.inner_text() == f"Open {os.path.basename(mine)}…" and mine in button.get_attribute("title"),
           f"the popup's head has the button to open the file, its whole path in the tooltip: {button.inner_text()!r} {button.get_attribute('title')!r}")
    button.click()
    page.wait_for_function("document.querySelector('.prefs-note').textContent.includes('is open in your editor')")
    expect(file() == {} and was_opened() == [mine], f"the file is made as {{}} and the server opens it, by its own path: {file()} {was_opened()}")
    answer = page.evaluate("fetch('/api/open-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ which: 'settings', path: '/etc/hostname' }) }).then((r) => r.json())")
    other_file = page.evaluate("fetch('/api/open-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ which: '/etc/hostname' }) }).then((r) => r.status)")
    expect(answer.get("path") == mine and was_opened() == [mine, mine] and other_file == 404, f"the route takes no path from the page: {answer} {was_opened()} {other_file}")
    os.remove(opened)
    os.mkdir(opened)  # (nothing can be opened now: the stub cannot write its file)
    button.click()
    page.wait_for_selector(".prefs-pop .prefs-unopened")
    expect(page.input_value(".prefs-pop .prefs-unopened .prefs-path") == mine and "could not be opened" in page.locator(".prefs-pop .prefs-unopened").inner_text(),
           f"where nothing could open it the popup shows the path to copy: {page.locator('.prefs-pop .prefs-unopened').inner_text()!r}")
    fixture.shot(page, "preferences-path-to-copy", clip={"x": 760, "y": 0, "width": 640, "height": 470})
    os.rmdir(opened)
    button.click()
    page.wait_for_function("!document.querySelector('.prefs-pop .prefs-unopened')")
    os.remove(mine)  # (the steps below start with no file, as before)
    page.wait_for_timeout(300)
    page.click('.prefs-tabs [data-tab="about"]')
    page.wait_for_selector(".prefs-version")
    expect(page.locator(".prefs-version").inner_text() == deck.tool_version() and re.match(r"^\d+\.\d+\.\d+", deck.tool_version()), f"About shows the version from pyproject.toml: {page.locator('.prefs-version').inner_text()}")
    # History: the library's mode, Automatic or Manual, switched here (written to its library.json).
    page.click('.prefs-tabs [data-tab="history"]')
    page.wait_for_selector('.prefs-radio input[value="manual"]')
    page.check('.prefs-radio input[value="manual"]')
    page.wait_for_function("document.querySelector('.prefs-note').textContent.startsWith('Manual history')")
    mode_now = json.load(open(os.path.join(work, "library.json"))).get("history") if os.path.isfile(os.path.join(work, "library.json")) else None
    expect(mode_now == "manual", f"Preferences → History sets the library's history mode: {mode_now}")
    page.check('.prefs-radio input[value="automatic"]')
    page.wait_for_function("document.querySelector('.prefs-note').textContent.startsWith('Automatic history')")
    page.click('.prefs-tabs [data-tab="colours"]')
    page.wait_for_selector(".prefs-pop .prefs-seg")
    fixture.shot(page, "preferences", clip={"x": 760, "y": 0, "width": 640, "height": 470})
    other = context.new_page()
    other.goto(f"{base}/editor/?talk=check")
    other.wait_for_selector("html.deck-ready.editing")
    expect(other.locator(".edit-bar .ui-cog").count() == 1, "the editor's bar has the cog")
    page.click(".prefs-pop .prefs-seg button[data-mode='dark']")
    page.wait_for_function("document.documentElement.dataset.ui === 'dark'")
    other.wait_for_function("document.documentElement.dataset.ui === 'dark'", timeout=5000)
    expect(file() == {"mode": "dark"} and token(page, "bg") == "#1d1c1a", f"Dark is written to the file and in force, in slidekit-dark: {file()}")
    expect(page.locator(".prefs-pop .prefs-row").first.locator(".prefs-hand").count() == 1, "the mode is marked as set by hand")
    page.click(".prefs-pop .prefs-seg button[data-mode='light']")
    page.wait_for_function("document.documentElement.dataset.ui === 'light'")
    other.wait_for_function("document.documentElement.dataset.ui === 'light'", timeout=5000)
    expect(file() == {} and token(page, "bg") == "#f3f1ee" and page.locator(".prefs-pop .prefs-row").first.locator(".prefs-hand").count() == 0,
           f"Light again is the default: in force, and no longer in the file or marked: {file()}")
    # A scheme menu shows the row under the pointer on the whole page, a dark one in light mode too; leaving the menu
    # without a choice puts the scheme in force back, nothing saved.
    page.click(".prefs-pop button[aria-label='Colour scheme in dark mode']")
    page.wait_for_selector(".sd-menu [data-tool='scheme-dracula']")
    painted = page.evaluate("""(() => { const r = document.querySelector(".sd-menu [data-tool='scheme-dracula']"), on = document.querySelector('.sd-menu .sd-row.on');
      return { bg: r.style.getPropertyValue('--row-bg'), text: r.style.getPropertyValue('--row-text'), accent: r.style.getPropertyValue('--row-accent'),
               circles: document.querySelectorAll('.sd-menu .sd-swatch').length, check: on && on.querySelector('.prefs-scheme-check') ? on.dataset.tool : null,
               plain: !document.querySelector(".sd-menu [data-tool='scheme-new']").classList.contains('prefs-scheme-row') }; })()""")
    expect(painted["bg"] and painted["text"] and painted["accent"] and painted["circles"] == 0 and painted["check"] == "scheme-slidekit-dark" and painted["plain"],
           f"each scheme's row is drawn in its own colours with an accent edge, no circle; the one in force has a check; New scheme… plain: {painted}")
    page.hover(".sd-menu [data-tool='scheme-gruvbox-dark']")
    page.wait_for_timeout(100)
    shown = (token(page, "bg"), page.evaluate("document.documentElement.dataset.ui"))
    page.hover(".sd-menu [data-tool='scheme-dracula']")
    page.wait_for_timeout(30)
    moved = token(page, "bg")
    page.hover(".sd-menu [data-tool='scheme-new']")
    page.wait_for_timeout(150)
    new = token(page, "bg")
    page.keyboard.press("Escape")
    page.wait_for_timeout(100)
    expect(shown == ("#282828", "dark") and moved == "#282a36" and new == "#f3f1ee" and token(page, "bg") == "#f3f1ee"
           and page.evaluate("document.documentElement.dataset.ui") == "light" and file() == {},
           f"a hovered scheme is shown on the page in its own mode, New scheme… shows none, Esc puts the light one back unsaved: {shown}, {moved}, {new}, then {token(page, 'bg')}, {file()}")
    page.click(".prefs-pop button[aria-label='Colour scheme in light mode']")
    page.hover(".sd-menu [data-tool='scheme-catppuccin-latte']")
    page.wait_for_timeout(100)
    expect(token(page, "bg") == "#e6e9ef", f"the light scheme under the pointer is on the page before it is chosen: {token(page, 'bg')}")
    page.click(".sd-menu [data-tool='scheme-catppuccin-latte']")
    page.wait_for_function("getComputedStyle(document.documentElement).getPropertyValue('--ui-bg').trim() === '#e6e9ef'")
    other.wait_for_function("getComputedStyle(document.documentElement).getPropertyValue('--ui-bg').trim() === '#e6e9ef'", timeout=5000)
    expect(file() == {"scheme.light": "catppuccin-latte"}, f"the light scheme is written and another open page follows: {file()}")
    fixture.shot(other, "editor-catppuccin-latte")
    page.click(".prefs-pop .prefs-seg button[data-mode='dark']")
    pick_scheme(page, "dark", "scheme-gruvbox-dark")
    page.wait_for_function("getComputedStyle(document.documentElement).getPropertyValue('--ui-bg').trim() === '#282828'")
    other.wait_for_function("getComputedStyle(document.documentElement).getPropertyValue('--ui-bg').trim() === '#282828'", timeout=5000)
    fixture.shot(other, "editor-gruvbox-dark")
    # Remembered in the config: a browser that has never been here has them too.
    fresh = s.new_page()
    fresh.goto(f"{base}/")
    fresh.wait_for_selector("header.top .ui-cog")
    expect(token(fresh, "bg") == "#282828" and fresh.evaluate("document.documentElement.dataset.ui") == "dark",
           "another browser (no shared storage) opens in the chosen mode and scheme")
    fresh.context.close()

    # --- a hand edit of the file is picked up live
    hand({"mode": "dark", "scheme.dark": "dracula", "font.code.size": 15})
    other.wait_for_function("getComputedStyle(document.documentElement).getPropertyValue('--ui-bg').trim() === '#282a36'", timeout=8000)
    expect(other.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ui-code-size').trim()") == "15px",
           "a hand edit of the file reaches an open page without loading it again")
    fixture.shot(other, "editor-dracula")

    # --- a bad value: reported, ignored, nothing breaks
    hand('{\n  // comments are allowed\n  "mode": "purple", "ui.scale": 9, "keys.editor.save": "S", "no.such": 1, "scheme.dark": "dracula",\n}')
    page.wait_for_function("SlideCore.prefs()['ui.scale'] === 1 && SlideCore.prefs()['mode'] === 'light'", timeout=8000)
    page.wait_for_selector(".prefs-pop .prefs-problem", timeout=8000)
    said = page.locator(".prefs-pop").inner_text()
    expect('"purple"' in said and "ignored" in said and "no.such" in said and token(page, "bg") == "#f3f1ee",
           f"bad values are named in the popup and ignored (the mode is its default, light), the good one stands: {said[:300]!r}")
    got = page.evaluate("fetch('/api/preferences').then((r) => r.json())")
    expect(sorted(x["key"] for x in got["problems"]) == ["keys.editor.save", "mode", "no.such", "ui.scale"] and got["set"] == ["scheme.dark"],
           f"the server reports each bad key: {got['problems']}")
    hand('{"mode": ')
    page.wait_for_function("document.querySelector('.prefs-pop') && document.querySelector('.prefs-pop').textContent.includes('not valid JSON')", timeout=8000)
    expect(token(page, "bg") == "#f3f1ee", "a file that is not JSON is reported and every preference is at its default")
    hand({"mode": "dark", "scheme.dark": "dracula"})
    page.wait_for_function("getComputedStyle(document.documentElement).getPropertyValue('--ui-bg').trim() === '#282a36'", timeout=8000)

    # --- a scheme of one's own: new, edited live with a warning, renamed, deleted
    page.wait_for_selector(".prefs-pop button[aria-label='Colour scheme in dark mode']")
    # (the dropdown in three parts: built in, the Default first; one's own, none yet, no part; New scheme… last)
    page.click(".prefs-pop button[aria-label='Colour scheme in dark mode']")
    page.wait_for_selector(".sd-menu")
    parts = page.evaluate("[...document.querySelector('.sd-menu').children].map((c) => c.localName === 'hr' ? '-' : c.dataset.tool)")
    expect(parts[0] == "scheme-slidekit-dark" and parts.count("-") == 1 and parts[-2:] == ["-", "scheme-new"] and "scheme-dracula" in parts,
           f"the dark schemes: the built-in ones, the Default first, a line, New scheme…: {parts}")
    page.keyboard.press("Escape")
    expect(page.locator(".sd-menu").count() == 0 and page.locator(".prefs-pop").count() == 1, "Esc closes the scheme menu, not Preferences")
    pick_scheme(page, "dark", "scheme-new")
    page.wait_for_selector(".prefs-pop .prefs-token")
    own = os.path.join(config, "schemes", "dracula-mine.json")
    expect(os.path.isfile(own) and file().get("scheme.dark") == "dracula-mine", f"New scheme copies the current one into one's own and chooses it: {file()}")
    # (The scheme editor draws its contrast result a moment after its rows, setTimeout(drawWarnings) in core/prefs.js,
    # and a redraw then starts it empty again: the result is read in one go once it is there.)
    verdict = page.wait_for_function("(() => { const w = document.querySelector('.prefs-pop .prefs-warnings > div'); return w && w.className; })()").json_value()
    expect(verdict == "prefs-ok", f"a copy of a built-in passes the contrast check: {verdict!r}")
    text = page.locator(".prefs-pop .prefs-token[data-token='text'] input.prefs-hex")
    text.fill("#3a3a3a")
    text.press("Enter")
    page.wait_for_selector(".prefs-pop .prefs-warn b")
    expect(page.evaluate("document.documentElement.style.getPropertyValue('--ui-text')") == "#3a3a3a"
           and page.locator(".prefs-pop .prefs-token[data-token='text']").get_attribute("class").count("short") == 1,
           "a colour changed shows at once on the whole page, and its contrast is warned about")
    fixture.shot(page, "preferences-scheme-editor", clip={"x": 760, "y": 0, "width": 640, "height": 860})
    page.wait_for_timeout(700)
    with open(own, encoding="utf-8") as f:
        expect(json.load(f)["tokens"]["text"] == "#3a3a3a", "the scheme is saved as one edits")
    # The swatch opens the one colour picker (core/colour.js), never the system's dialog.
    expect(page.locator(".prefs-pop input[type=color]").count() == 0, "the scheme editor still has the system's colour inputs")
    page.click(".prefs-pop .prefs-token[data-token='text'] .prefs-pick")
    page.click(".cp-picker [aria-label='#434343']")
    page.wait_for_timeout(700)
    with open(own, encoding="utf-8") as f:
        expect(json.load(f)["tokens"]["text"] == "#434343" and page.locator(".prefs-pop").count() == 1 and text.input_value() == "#434343",
               "a swatch picked in the colour picker is not the scheme's colour (or closed Preferences)")
    # Live while typing (Benjamin, 2026-12-23): no Enter, no leaving the field; half-typed text changes nothing.
    inline = lambda role: page.evaluate(f"document.documentElement.style.getPropertyValue('--ui-{role}')")  # noqa: E731
    text.fill("")
    text.type("#12")
    page.wait_for_timeout(150)
    half = inline("text")
    text.type("3456")
    page.wait_for_timeout(150)
    swatch = page.evaluate("document.querySelector(\".prefs-pop .prefs-token[data-token='text'] .prefs-pick\").style.background")
    expect(half == "#434343" and inline("text") == "#123456" and swatch in ("rgb(18, 52, 86)", "#123456"),
           f"a colour typed shows on the page and its swatch at once, half-typed text changes nothing: {half} {inline('text')} {swatch}")
    page.wait_for_timeout(700)
    with open(own, encoding="utf-8") as f:
        expect(json.load(f)["tokens"]["text"] == "#123456", "a colour typed is saved without Enter")
    # Show where this is used: a role's eye is a toggle. A press turns it on, and the role flashes on the page, magenta
    # and black by turns, 500 ms each, until the eye is pressed again; the eye looks on meanwhile. With no flash on, the
    # pointer on an eye shows its role in steady magenta until it leaves; with one on, other eyes show nothing on hover.
    # Another eye's press moves the flash there, and nothing of it is saved.
    bg, kept_sunken = inline("bg"), inline("sunken")
    eye = ".prefs-pop .prefs-token[data-token='bg'] .prefs-flash"
    sunken_eye = ".prefs-pop .prefs-token[data-token='sunken'] .prefs-flash"
    page.hover(eye)
    page.wait_for_timeout(100)
    peeked = inline("bg")
    page.wait_for_timeout(600)
    still = inline("bg")
    page.mouse.move(5, 5)
    page.wait_for_timeout(50)
    left = inline("bg")
    expect(peeked == still == "#ff00c8" and left == bg, f"an eye under the pointer shows its role in steady magenta until it leaves: {peeked}, {still}, then {left}, was {bg}")
    page.click(eye)
    page.wait_for_timeout(150)
    first = inline("bg")
    page.wait_for_timeout(500)
    second = inline("bg")
    page.hover(sunken_eye)
    page.wait_for_timeout(3000)
    late, hovered = inline("bg"), inline("sunken")
    pressed = page.get_attribute(eye, "aria-pressed")
    with open(own, encoding="utf-8") as f:
        kept = json.load(f)["tokens"]["bg"]
    expect(first == "#ff00c8" and second == "#000000" and late in ("#ff00c8", "#000000") and pressed == "true" and kept == bg and hovered == kept_sunken
           and page.locator(".prefs-pop .prefs-flash").count() == len(page.locator(".prefs-pop .prefs-token").all()),
           f"each role's eye turns its flash on, magenta then black, still going after 3.5 s, another eye's hover doing nothing, unsaved: {first}, {second}, {late}, pressed {pressed}, sunken hovered {hovered}, file {kept}, was {bg}")
    page.click(sunken_eye)
    page.wait_for_timeout(100)
    moved = (inline("bg"), page.get_attribute(eye, "aria-pressed"), inline("sunken"))
    page.click(sunken_eye)
    page.wait_for_timeout(100)
    expect(moved == (bg, "false", "#ff00c8") and inline("sunken") == kept_sunken and page.locator(".prefs-pop .prefs-flash.on").count() == 0,
           f"another eye moves the flash there, and a second press on it turns it off: {moved}, then sunken {inline('sunken')}")
    page.mouse.move(5, 5)
    name = page.locator(".prefs-pop input[aria-label=\"The scheme's file name\"]")
    name.fill("my-dark")
    name.press("Enter")
    page.wait_for_function("document.querySelector('.prefs-note') && document.querySelector('.prefs-note').textContent === 'Renamed.'")
    expect(os.path.isfile(os.path.join(config, "schemes", "my-dark.json")) and not os.path.exists(own) and file().get("scheme.dark") == "my-dark",
           f"renaming moves the file and the preference follows: {file()}")
    page.locator(".prefs-pop button", has_text="Delete").click()
    page.wait_for_selector("dialog.core-ask[open]")
    expect(page.evaluate("document.activeElement.textContent") == "Cancel" and page.locator("dialog.core-ask button.danger", has_text="Delete").count() == 1,
           "Delete scheme asks in the page, Cancel focused and Delete red")
    page.keyboard.press("Escape")
    expect(page.locator("dialog.core-ask").count() == 0 and page.locator(".prefs-pop").is_visible(), "Esc in the question closed more than the question")
    page.locator(".prefs-pop button", has_text="Delete").click()
    page.locator("dialog.core-ask button.danger").click()
    page.wait_for_function("document.querySelector('.prefs-note') && document.querySelector('.prefs-note').textContent === 'Deleted.'")
    expect(not os.path.exists(os.path.join(config, "schemes", "my-dark.json")) and "scheme.dark" not in (file() or {})
           and page.evaluate("document.documentElement.style.length") == 0,
           f"deleting removes the file, the preference goes back to the default, the preview ends: {file()}")
    page.keyboard.press("Escape")
    expect(page.locator(".prefs-pop").count() == 0, "Esc closes the popup")

    # --- keys: record a rebinding, it works, a clash is flagged, a reset removes it
    other.bring_to_front()
    other.click(".edit-bar .ui-cog")
    other.wait_for_selector(".prefs-pop")
    other.click(".prefs-pop .prefs-tabs button[data-tab='keys']")
    other.wait_for_selector(".prefs-pop .prefs-keyrow")
    # Each key saved redraws the popup twice (core/prefs.js): write() at once, then onPrefs when the stylesheet and
    # /api/preferences are read again. The draws are counted: the redraw while typing below must be seen to happen,
    # and the read held below must be the only one on its way (the × save's two draws done first).
    other.evaluate("window.draws = 0; new MutationObserver((records) => { window.draws += records.length; }).observe(document.querySelector('.prefs-pop'), { childList: true })")
    drawn = lambda saves: other.wait_for_function(f"window.draws >= {2 * saves}")  # noqa: E731
    other.fill(".prefs-pop .prefs-search", "history")
    row = other.locator(".prefs-pop .prefs-keyrow[data-action='editor.history']")
    row.locator(".prefs-add").click()
    other.keyboard.press("j")
    other.wait_for_function("document.querySelector(\".prefs-keyrow[data-action='editor.history']\").textContent.includes('J')")
    expect(file().get("keys.editor.history") == ["Mod+Alt+Shift+H", "J"], f"pressing a key records it for the action: {file()}")
    row.locator(".prefs-chip", has_text="H").locator(".prefs-x").click()
    other.wait_for_function("!document.querySelector(\".prefs-keyrow[data-action='editor.history']\").textContent.includes('H×')")
    expect(file().get("keys.editor.history") == ["J"], f"× takes a key away: {file()}")
    drawn(2)
    # Typing in the search across a redraw (the file written from outside, read again by the page) loses nothing.
    other.fill(".prefs-pop .prefs-search", "")
    other.click(".prefs-pop .prefs-search")
    other.keyboard.type("fo")
    before = other.evaluate("window.draws")
    hand(file())
    other.wait_for_function(f"window.draws > {before}", timeout=10000)
    other.keyboard.type("cus")
    typed = other.evaluate("(() => { const s = document.querySelector('.prefs-pop .prefs-search'); return [s.value, document.activeElement === s, s.selectionStart, s.selectionEnd]; })()")
    expect(typed == ["focus", True, 5, 5], f"typing in the search goes on across a redraw: the whole word, the focus and the caret at its end kept: {typed}")
    # A read of the file that answers just after + is pressed does not stop the key being recorded: the page's read
    # (begun before +) is held until + shows it is recording, then let go.
    held, read = [], []
    until = lambda what: next((True for _ in range(200) if what() or other.wait_for_timeout(50)), False)  # noqa: E731
    other.route("**/api/preferences", lambda route: held.append(route) if route.request.method == "GET" else route.fallback())
    other.on("requestfinished", lambda request: read.append(request) if request.method == "GET" and request.url.endswith("/api/preferences") else None)
    hand(file())
    expect(until(lambda: held), "the page reads the file written from outside")
    other.wait_for_selector(".prefs-pop .prefs-keyrow[data-action='editor.focus'] .prefs-add")
    other.locator(".prefs-pop .prefs-keyrow[data-action='editor.focus'] .prefs-add").click()
    other.wait_for_selector(".prefs-pop .prefs-keyrow[data-action='editor.focus'] .prefs-add.recording")
    held[0].fallback()
    other.unroute("**/api/preferences")
    until(lambda: read)
    other.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))")  # (the page takes the answer in)
    other.keyboard.press("j")
    if not expect(until(lambda: "J" in (file().get("keys.editor.focus") or []) and "J" in other.locator(".prefs-pop .prefs-keyrow[data-action='editor.focus'] .prefs-chips").inner_text()),
                  f"a key pressed while the file's read answers is still recorded, in the row and the file: {file().get('keys.editor.focus')}"):
        return fixture.report()  # (the steps below need that key)
    other.wait_for_selector(".prefs-pop .prefs-keyrow.clash")
    clash = other.locator(".prefs-pop .prefs-keyrow[data-action='editor.focus']").inner_text()
    expect("Clashes with This slide's versions" in clash, f"a key bound to two actions that meet is flagged: {clash!r}")
    other.locator(".prefs-pop .prefs-keyrow[data-action='editor.focus'] .prefs-reset").click()
    other.wait_for_function("!document.querySelector('.prefs-pop .prefs-keyrow.clash')")
    clashes = other.locator(".prefs-pop .prefs-problem").all_inner_texts()
    expect(not clashes and "/" not in other.locator(".prefs-pop .prefs-head").inner_text(),
           f"the defaults show no clash and the bar no file path (cohesion audit 22): {clashes}")
    expect("keys.editor.focus" not in file(), f"the action's reset removes its key from the file: {file()}")
    # The editor's actions under the registry's names (editor/tools.js), found by PowerPoint's words too.
    other.fill(".prefs-pop .prefs-search", "format painter")
    found = other.locator(".prefs-pop .prefs-keyrow .prefs-action").all_inner_texts()
    expect([t.split("\n")[0] for t in found] == ["Copy format"], f"PowerPoint's word finds the tool's key under its name: {found}")
    other.keyboard.press("Escape")
    other.wait_for_function("!document.querySelector('.prefs-pop')")
    other.click("body > .reveal", position={"x": 5, "y": 5})
    other.keyboard.press("Escape")
    other.keyboard.press("h")
    closed = other.evaluate("document.querySelector('.edit-history') ? document.querySelector('.edit-history').hidden : true")
    other.keyboard.press("j")
    other.wait_for_timeout(200)
    opened = other.evaluate("document.querySelector('.edit-history') && !document.querySelector('.edit-history').hidden")
    expect(closed and opened, f"the rebound key works and the old one no longer does (H left it {'closed' if closed else 'open'}, J {'opened' if opened else 'did not open'} it)")
    other.keyboard.press("j")

    # --- Keys by mode: the page's own mode first, a search through all of them, a reset per mode and one for all
    groups = "[...new Set([...document.querySelectorAll('.prefs-pop .prefs-keyrow')].map((r) => r.dataset.action.split('.')[0]))].sort()"
    other.click(".edit-bar .ui-cog")
    other.click(".prefs-pop .prefs-tabs button[data-tab='keys']")
    other.wait_for_selector(".prefs-pop .prefs-modes [data-keys='editor'].on")
    titles = other.locator(".prefs-pop .prefs-mode-tabs button").all_inner_texts()
    expect(titles == ["Editor", "Slide list", "Library", "Presenter", "Read"], f"the Keys tab has its modes: {titles}")
    expect(other.evaluate(groups) == ["editor", "maths", "menu", "table", "text"] and other.input_value(".prefs-pop .prefs-search") == "",
           f"in the editor it opens on the editor's keys, the menu bar's among them, the search empty: {other.evaluate(groups)}")
    fixture.shot(other, "preferences-keys-mode")
    # (Each row found with the heading it is under: its mode.)
    hits = ("[...document.querySelectorAll('.prefs-pop .prefs-keyrow')].map((r) => { let e = r; while (e && e.tagName !== 'H4') e = e.previousElementSibling;"
            " return [r.dataset.action, e ? e.textContent : '']; })")

    def search(text):
        other.fill(".prefs-pop .prefs-search", text)
        return other.evaluate(hits)
    found = search("delete")
    expect(all(hit in found for hit in (["editor.delete", "Editor"], ["outline.delete", "Slide list"], ["library.delete", "Library"]))
           and other.locator(".prefs-pop .prefs-mode-tabs button.on").count() == 0 and other.locator(".prefs-pop .prefs-reset-mode").count() == 0,
           f"a search goes through every mode and each hit is under its mode: {found}")
    # The other way: a key typed finds its actions, however it is written; part of one finds every key that has it.
    typed = [search(text) for text in ("ctrl+s", "ctrl s", "Ctrl-S")]
    expect(["editor.save", "Editor"] in typed[0] and typed[0] == typed[1] == typed[2], f"ctrl+s, ctrl s and Ctrl-S find Save alike: {typed}")
    found = search("shift f5")
    expect(sorted(a for a, _mode in found) == ["editor.present-here", "editor.read"], f"shift f5 finds the keys with Shift and F5: {found}")
    found = search("ctrl+shift")
    both = other.evaluate("[...document.querySelectorAll('.prefs-pop .prefs-keyrow')].every((r) => [...r.querySelectorAll('kbd')].some((k) => /Ctrl\\+/.test(k.textContent) && /Shift\\+/.test(k.textContent)))")
    expect(len(found) > 5 and both and {"Editor", "Presenter"} <= {mode for _a, mode in found}, f"ctrl+shift lists every action on that pair, in every mode: {found}")
    other.click(".prefs-pop .prefs-press")
    other.wait_for_selector(".prefs-pop .prefs-press.recording")
    other.keyboard.press("Control+d")
    other.wait_for_selector(".prefs-pop .prefs-press:not(.recording)")
    found = other.evaluate(hits)
    expect(other.input_value(".prefs-pop .prefs-search") == "Ctrl+D" and found == [["editor.duplicate", "Editor"], ["outline.duplicate", "Slide list"]],
           f"a key pressed for the search is written in it and finds what it runs, by mode, and no other key: {other.input_value('.prefs-pop .prefs-search')!r}, {found}")
    other.click(".prefs-pop .prefs-press")
    other.keyboard.press("Control+Alt+j")
    other.wait_for_selector(".prefs-pop .prefs-keys .prefs-hint")
    nothing = other.locator(".prefs-pop .prefs-keys .prefs-hint").inner_text()
    expect(nothing == "Ctrl+Alt+J does nothing in any mode." and other.locator(".prefs-pop .prefs-keyrow").count() == 0, f"a key bound to nothing says so in a line: {nothing!r}")
    search("delete")
    counts = other.locator(".prefs-pop .prefs-mode-tabs button").all_inner_texts()
    expect(counts[1] == "Slide list 1" and counts[4] == "Read 0" and other.locator(".prefs-pop .prefs-modes").inner_text().split("\n") == counts,
           f"while searching each mode says how many it has, and the row holds nothing else: {counts}")
    fixture.shot(other, "preferences-keys-search")
    other.click(".prefs-pop .prefs-modes [data-keys='outline']")
    other.wait_for_selector(".prefs-pop .prefs-modes [data-keys='outline'].on")
    expect(other.evaluate(groups) == ["outline"] and other.input_value(".prefs-pop .prefs-search") == "", f"a mode clicked shows its keys alone and empties the search: {other.evaluate(groups)}")
    expect(other.locator(".prefs-pop .prefs-reset-mode").is_disabled(), "Reset this mode is greyed while the mode's keys are at their defaults")
    other.locator(".prefs-pop .prefs-keyrow[data-action='outline.hide'] .prefs-add").click()
    other.keyboard.press("h")
    expect(until(lambda: (file() or {}).get("keys.outline.hide") == ["H"]), f"a key recorded in the slide list's mode: {file()}")
    other.wait_for_selector(".prefs-pop .prefs-reset-mode:not(:disabled)")
    other.click(".prefs-pop .prefs-reset-mode")
    expect(until(lambda: "keys.outline.hide" not in (file() or {})) and file().get("keys.editor.history") == ["J"],
           f"Reset this mode takes back the slide list's keys and leaves the editor's: {file()}")
    # --- Base keys: PowerPoint's and Google Slides' sets under the keys set by hand; a reset goes back to the set chosen
    def source(action):
        return other.locator(f".prefs-pop .prefs-keyrow[data-action='{action}'] > :last-child").inner_text().split("\n")[0]

    def chips(action):
        return other.locator(f".prefs-pop .prefs-keyrow[data-action='{action}'] kbd").all_inner_texts()
    bases = other.locator(".prefs-pop .prefs-base button").all_inner_texts()
    expect(bases == ["Default", "PowerPoint", "Slides"] and other.locator(".prefs-pop .prefs-base button.on").inner_text() == "Default"
           and chips("outline.duplicate") == ["Ctrl+D"] and source("outline.duplicate") == "default",
           f"Base keys offers the three sets and is on Default: {bases}, {chips('outline.duplicate')}, {source('outline.duplicate')!r}")
    other.click(".prefs-pop .prefs-base [data-keyset='powerpoint']")
    other.wait_for_selector(".prefs-pop .prefs-base [data-keyset='powerpoint'].on")
    expect(file().get("keyset") == "powerpoint" and chips("outline.duplicate") == ["Ctrl+Shift+D"] and source("outline.duplicate") == "powerpoint"
           and source("outline.rename") == "default" and file().get("keys.editor.history") == ["J"],
           f"PowerPoint chosen: its key and its name on the row it changes, default on the others, the key set by hand kept: {chips('outline.duplicate')}, {source('outline.duplicate')!r}, {source('outline.rename')!r}, {file()}")
    other.wait_for_function("SlideCore.keys.label('editor.copy-format') === 'Ctrl+Shift+C' && SlideCore.keys.label('editor.paste-plain') === ''")
    expect(True, "the page's own keys follow at once: Copy format on PowerPoint's key, and the action that key displaced with none")
    fixture.shot(other, "preferences-keys-powerpoint")
    other.locator(".prefs-pop .prefs-keyrow[data-action='outline.duplicate'] .prefs-add").click()
    other.keyboard.press("h")
    # (The row is drawn again once the page has the answer and its settings anew: after the file, so the row is waited for.)
    expect(until(lambda: (file() or {}).get("keys.outline.duplicate") == ["Mod+Shift+D", "H"]) and until(lambda: source("outline.duplicate") == "set by hand"),
           f"a key recorded over the set's is set by hand: {file()}, {source('outline.duplicate')!r}")
    other.click(".prefs-pop .prefs-reset-mode")
    expect(until(lambda: "keys.outline.duplicate" not in (file() or {})) and file().get("keyset") == "powerpoint", f"Reset this mode keeps the base set: {file()}")
    other.wait_for_function("document.querySelectorAll(\".prefs-pop .prefs-keyrow[data-action='outline.duplicate'] kbd\").length === 1")
    expect(chips("outline.duplicate") == ["Ctrl+Shift+D"] and source("outline.duplicate") == "powerpoint", f"and goes back to PowerPoint's key, not Default's: {chips('outline.duplicate')}")
    other.click(".prefs-pop .prefs-base [data-keyset='slides']")
    other.wait_for_function("SlideCore.keys.label('editor.group') === 'Ctrl+Alt+G' && SlideCore.keys.label('editor.copy-format') === 'Ctrl+Alt+C'")
    expect(file().get("keyset") == "slides" and until(lambda: chips("outline.duplicate") == ["Ctrl+D"]), f"Slides chosen: Google Slides' keys, and PowerPoint's gone: {file()}, {chips('outline.duplicate')}")
    other.click(".prefs-pop .prefs-base [data-keyset='default']")
    expect(until(lambda: "keyset" not in (file() or {})), f"Default again is not written to the file: {file()}")
    # On the library page the same tab opens on the library's keys.
    page.bring_to_front()
    page.click("header.top .ui-cog")
    page.click(".prefs-pop .prefs-tabs button[data-tab='keys']")
    page.wait_for_selector(".prefs-pop .prefs-modes [data-keys='library'].on")
    expect(page.evaluate(groups) == ["library"], f"on the library page Keys opens on the library's keys: {page.evaluate(groups)}")
    page.keyboard.press("Escape")
    # Esc closes it while it still says Loading… (the read held back here), and the late answer draws nothing.
    page.wait_for_selector(".prefs-pop", state="detached")
    waiting = []
    page.route("**/api/preferences", lambda route: waiting.append(route) if route.request.method == "GET" else route.fallback())
    page.click("header.top .ui-cog")
    page.wait_for_selector(".prefs-pop")
    loading = page.locator(".prefs-pop").inner_text()
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    gone = page.locator(".prefs-pop").count() == 0
    [route.fallback() for route in waiting]
    page.unroute("**/api/preferences")
    page.wait_for_timeout(300)
    expect("Loading" in loading and gone and page.locator(".prefs-pop").count() == 0,
           f"Esc closes Preferences while it is still loading, and it stays closed: showed {loading!r}, gone {gone}, after the answer {page.locator('.prefs-pop').count()}")
    other.bring_to_front()
    expect(other.locator(".prefs-pop .prefs-reset-tab").inner_text() == "Reset all keys", "the Keys tab's whole reset is called Reset all keys")
    other.click(".prefs-pop .prefs-reset-tab")
    other.wait_for_function("document.querySelector('.prefs-pop .prefs-reset-tab').disabled")
    expect(not any(k.startswith("keys.") for k in file()), f"Reset all keys removes every key from the file: {file()}")

    # --- what a page keeps by itself (a panel open, a view) is a setting: one write for a row of clicks, other pages
    # follow, and the browser's old keys are no longer read.
    other.keyboard.press("Escape")
    other.wait_for_selector(".prefs-pop", state="hidden")
    writes = []
    other.on("request", lambda r: writes.append(r.post_data) if r.method == "POST" and r.url.endswith("/api/preferences") else None)
    for _ in range(3):
        other.click(".ov-button")
    expect(until(lambda: file().get("editor.overlay") is True), f"the layout overlay switched on is in settings.json: {file()}")
    other.wait_for_timeout(700)
    expect(len(writes) == 1, f"three clicks in a row are one write of the file, not {len(writes)}: {writes}")
    other.click(".ov-button")
    expect(until(lambda: "editor.overlay" not in file()), f"switched off again it is the default, and leaves the file: {file()}")
    other.evaluate("localStorage.setItem('slide-deck-overlay', 'on'); localStorage.setItem('slide-deck-comments-open', 'on')")
    other.reload()
    other.wait_for_selector("html.deck-ready.editing")
    other.wait_for_selector(".ov-button")
    expect(other.get_attribute(".ov-button", "aria-pressed") != "true" and not other.evaluate("document.documentElement.classList.contains('commenting')"),
           "what an older version kept in the browser (overlay on, Comments open) is no longer read")
    hand({**file(), "editor.overlay": True})
    other.bring_to_front()
    other.wait_for_function("document.querySelector('.ov-button').getAttribute('aria-pressed') === 'true'", timeout=10000)
    expect(True, "an open editor follows editor.overlay written into the file by hand")
    other.click(".ov-button")
    expect(until(lambda: "editor.overlay" not in file()), f"and its button takes it out again: {file()}")
    # The library page's boxes: chosen there, kept in the file, followed by the page in another tab.
    page.bring_to_front()
    expect(not page.is_checked("#archived") and page.is_checked("#thumbs"), "the library page's boxes start at their defaults")
    sent = []  # (every write of the file a page asks for from here, for the line said when the page does not follow)
    for name, tab in (("library", page), ("editor", other)):
        tab.on("request", lambda r, name=name: sent.append(f"{name}: {r.post_data}") if r.method == "POST" and r.url.endswith("/api/preferences") else None)
    page.evaluate("document.getElementById('archived').click()")
    expect(until(lambda: file().get("library.archived") is True), f"Archived shown is in settings.json: {file()}")
    hand({k: v for k, v in file().items() if k != "library.archived"} | {"library.thumbnails": False})
    try:
        page.wait_for_function("!document.getElementById('archived').checked && !document.getElementById('thumbs').checked", timeout=10000)
        followed = True
    except Exception:  # noqa: BLE001 (the wait ran out)
        followed = False
    expect(followed, f"the library page follows both boxes changed in the file: the file {file()}, the writes asked for {sent}, "
           f"the boxes {page.evaluate('[document.getElementById(`archived`).checked, document.getElementById(`thumbs`).checked]')}")
    hand({k: v for k, v in file().items() if not k.startswith("library.")})
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
