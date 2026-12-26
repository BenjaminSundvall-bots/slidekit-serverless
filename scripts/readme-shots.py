#!/usr/bin/env python3
"""Takes the pictures of the README and the manual (docs/manual/; the files are in docs/screenshots/) again, by name,
with no hands.

Each picture is a small function below, registered under its file's name. They are taken from a temporary copy of
the tool's own examples (the tutorial and the pitch: tests/fixture.py's examples_copy), served with settings of its
own, never from a real library. A picture is taken at the size its file has today and in the mode it has today (dark
or light), both read from that file, so the README does not move. The run holds one check slot
(app/backend/slot.py), as a check does.

A picture with no function yet is still made by hand: `--list` says which. To add one: a function
`f(shots, page, size)` under `@picture("name.png")` that brings the page to what the picture shows (`shots.goto`
opens an address of the copy's server and waits; `editor(shots, page)` opens the editor) and returns nothing for the
whole page or `around(page, selector, size)` for a part of it; `prefs={…}` on the decorator for settings it needs.

usage: readme-shots.py OUT [NAME ...]    the pictures named (default: every scripted one) into the folder OUT
       readme-shots.py --into-docs [NAME ...]    the same, over the files in docs/screenshots/
       readme-shots.py --list            every picture the README shows: scripted, or by hand
"""
import argparse
import atexit
import base64
import os
import re
import shutil
import struct
import sys
import tempfile

sys.dont_write_bytecode = True
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "docs", "screenshots")
sys.path.insert(0, os.path.join(ROOT, "tests"))

TAKERS = {}  # name → (the function that takes it, the settings it needs, the screen's scale)


def picture(*names, prefs=None, scale=1):
    """Registers a function for the pictures named. `prefs`: settings they need (a scheme), written before the page opens.
    `scale`: the screen's pixels to one of the page (2: a phone's), the page that much smaller than the picture."""
    def register(function):
        for name in names:
            TAKERS[name] = (function, prefs or {}, scale)
        return function
    return register


def size_of(path):
    """A PNG's width and height from its header, or None."""
    try:
        with open(path, "rb") as f:
            head = f.read(24)
    except OSError:
        return None
    return struct.unpack(">II", head[16:24]) if head[:8] == b"\x89PNG\r\n\x1a\n" else None


def shown():
    """The pictures the README and the manual's pages (docs/manual/) show, in their order, as names under
    docs/screenshots/."""
    manual = os.path.join(ROOT, "docs", "manual")
    pages = [os.path.join(ROOT, "README.md")] + sorted(os.path.join(manual, n) for n in os.listdir(manual) if n.endswith(".md"))
    names = []
    for page in pages:
        with open(page, encoding="utf-8") as f:
            names += re.findall(r"!\[[^\]]*\]\((?:docs|\.\.)/screenshots/([^)]+)\)", f.read())
    return list(dict.fromkeys(names))


# Whether a picture is dark: the middle of its edges, where the page's own surface shows (a browser reads the file).
DARK = """async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const at = [[4, img.height / 2], [img.width - 5, img.height / 2], [img.width / 2, 4], [img.width / 2, img.height - 5], [4, 4]];
  const light = at.map(([px, py]) => { const d = x.getImageData(Math.round(px), Math.round(py), 1, 1).data; return 0.3 * d[0] + 0.6 * d[1] + 0.1 * d[2]; });
  return light.filter((v) => v < 128).length >= 3; }"""


def around(page, selector, size):
    """The part of the page of that size with the thing in its middle, kept inside the page: page.screenshot's options."""
    box, view = page.locator(selector).first.bounding_box(), page.viewport_size
    x = max(0, min(view["width"] - size[0], box["x"] + box["width"] / 2 - size[0] / 2))
    y = max(0, min(view["height"] - size[1], box["y"] + box["height"] / 2 - size[1] / 2))
    return {"clip": {"x": x, "y": y, "width": size[0], "height": size[1]}}


class Shots:
    """One picture's own copy of the examples, its settings and its server; `goto` opens an address of it."""

    def __init__(self, fixture, session, prefs):
        self.fixture, self.session = fixture, session
        self.scratch = tempfile.mkdtemp(prefix="slide-deck-readme-shots-")
        self.work = fixture.examples_copy(self.scratch)
        fixture.start(self.work)
        fixture.prefer(self.work, prefs)
        self.server, base = fixture.serve(self.work, 0, env={"SLIDE_DECK_SLIDE_THUMBS": None})  # (the library page with its slides' pictures)
        self.base = base.rstrip("/")

    def goto(self, page, url, ready=None, settle=0):
        page.goto(self.base + url)
        if ready:
            page.wait_for_selector(ready)
        if settle:
            page.wait_for_timeout(settle)

    def close(self):
        self.server.terminate()
        shutil.rmtree(self.scratch, ignore_errors=True)


HEADING = "body > .reveal .slides section.present h1, body > .reveal .slides section.present h2"


def editor(shots, page, slide="tutorial/solid-radish", settle=900):
    """The editor on the tutorial, at a slide with a heading, a list and a picture."""
    shots.goto(page, f"/editor/?talk=tutorial&slide={slide}/slide.html", "html.deck-ready.editing", settle)


@picture("picker.png", "ui-dark-library.png", "ui-light-library.png")
def picker(shots, page, size):
    shots.goto(page, "/", ".talk-grid .talk-card", 2500)


@picture("library.png")
def library(shots, page, size):
    shots.goto(page, "/", ".talk-grid .talk-card", 300)
    page.locator("#tab-slides").click()
    page.wait_for_selector("tr.lib")
    drawn(page)


# The slides' small pictures in view are all drawn (the server draws them the first time they are asked for).
def drawn(page, seconds=90):
    page.wait_for_timeout(600)
    page.wait_for_function("""() => [...document.querySelectorAll("tr.lib img")].filter((i) => i.getBoundingClientRect().top < innerHeight)
        .every((i) => i.complete && i.naturalWidth > 0)""", timeout=seconds * 1000)
    page.wait_for_timeout(300)


@picture("search.png")
def search(shots, page, size):
    library(shots, page, size)
    page.locator("input[type=search]:visible").first.fill("picture")
    drawn(page)


@picture("preferences.png")
def preferences(shots, page, size):
    shots.goto(page, "/", ".talk-grid .talk-card", 800)
    page.locator("header.top .ui-cog").click()
    page.wait_for_selector(".prefs-pop .prefs-tabs")
    page.wait_for_timeout(500)
    return around(page, ".prefs-pop", size)


@picture("editor-main.png", "toolbar-none.png", "ui-dark-editor.png", "ui-light-editor.png")
def editor_main(shots, page, size):
    editor(shots, page)


@picture("editor-gruvbox-dark.png", prefs={"mode": "dark", "scheme.dark": "gruvbox-dark"})
@picture("editor-dracula.png", prefs={"mode": "dark", "scheme.dark": "dracula"})
@picture("editor-catppuccin-latte.png", prefs={"mode": "light", "scheme.light": "catppuccin-latte"})
def editor_in_scheme(shots, page, size):
    editor(shots, page)


@picture("toolbar-text.png", "floating-toolbar.png")
def toolbar_text(shots, page, size):
    editor(shots, page)
    page.locator(HEADING).first.click()
    page.wait_for_selector(".tb-context [data-tool]")
    page.wait_for_timeout(500)


@picture("editor.png", "toolbar-image.png")
def picture_selected(shots, page, size):
    editor(shots, page)
    page.locator("body > .reveal .slides section.present img").first.click()
    page.wait_for_selector(".tb-context [data-tool]")
    page.wait_for_timeout(500)


@picture("context-menu.png")
def context_menu(shots, page, size):
    editor(shots, page)
    page.locator(HEADING).first.click(button="right")
    page.wait_for_selector("[role=menu]:visible")
    page.wait_for_timeout(600)
    # (As tall as the menu is today, whatever the old file's height: a menu cut off shows nothing of its end.)
    menu, view = page.locator("[role=menu]:visible").last.bounding_box(), page.viewport_size
    top = max(0, min(menu["y"] - 70, page.locator(HEADING).first.bounding_box()["y"] - 40))
    height = min(view["height"] - top, menu["y"] + menu["height"] + 24 - top)
    x = max(0, min(view["width"] - size[0], menu["x"] + menu["width"] / 2 - size[0] / 2))
    return {"clip": {"x": x, "y": top, "width": size[0], "height": height}}


@picture("customize-search.png")
def customize_search(shots, page, size):
    """Customize toolbars… open on the slide's row, a search typed in its panel."""
    editor(shots, page)
    page.evaluate("SlideCustomize.open()")
    page.wait_for_selector(".cz-panel .cz-tool")
    page.fill(".cz-search", "present")
    page.wait_for_timeout(500)


@picture("code-split.png")
def code_beside(shots, page, size):
    """The slide and its code together, the heading selected on the slide."""
    editor(shots, page)
    page.keyboard.press("Control+/")
    page.wait_for_selector(".code-area")
    page.locator(HEADING).first.click()
    page.wait_for_timeout(700)


@picture("focus-slide.png")
def slide_with_notes(shots, page, size):
    """The slide with its speaker notes under it."""
    editor(shots, page)
    page.wait_for_selector(".notes-area")


@picture("focus-handout.png")
def slide_notes_view(shots, page, size):
    """The Slide notes view: the presentation's slide notes as one document."""
    editor(shots, page, "tutorial/direct-cricket")
    page.keyboard.press("Control+Shift+H")
    page.wait_for_selector(".hd-section.current .hd-text", timeout=8000)
    page.wait_for_timeout(1500)


def equation(shots, page):
    """The tutorial's maths slide, its displayed equation open in the field."""
    editor(shots, page, "tutorial/direct-cricket")
    eq = page.locator("body > .reveal .slides section.present .katex-display").first
    eq.click()
    page.wait_for_timeout(300)
    if not page.locator(".maths-field .mf-tex").count():
        eq.click()
    page.wait_for_selector(".maths-field .mf-tex")
    if not page.locator(".maths-field .mf-find").is_visible():  # (selected, its TeX shown: Tab opens the full field)
        page.keyboard.press("Tab")
        page.wait_for_selector(".maths-field .mf-find", state="visible")


@picture("maths/maths-2-error.png")
def maths_error(shots, page, size):
    equation(shots, page)
    page.locator(".maths-field .mf-tex").fill("\\omega = \\frac{2\\pi \\cdot \\mathrm{rpm}{60}")
    page.wait_for_timeout(700)


@picture("maths/maths-3-search.png")
def maths_search(shots, page, size):
    equation(shots, page)
    page.click(".maths-field .mf-find")
    page.keyboard.type("integral")
    page.wait_for_timeout(700)


@picture("maths/maths-5-inline.png")
def maths_inline(shots, page, size):
    """Maths in a sentence, selected whole with its TeX above it."""
    editor(shots, page, "tutorial/direct-cricket")
    page.locator("body > .reveal .slides section.present p .katex:not(.katex-display .katex)").first.click()
    page.wait_for_timeout(300)
    page.locator("body > .reveal .slides section.present p .katex:not(.katex-display .katex)").first.click()
    page.wait_for_timeout(700)


@picture("theme-editor.png")
def theme_editor(shots, page, size):
    """The theme editor on a copy of LiU's theme (a built-in theme is edited as a copy)."""
    shots.goto(page, "/#themes", ".looks .sp-card[data-theme='liu']", 500)
    page.click(".looks .sp-card[data-theme='liu']")
    with page.expect_navigation():
        page.click(".looks .sp-card[data-theme='liu']")
    page.wait_for_selector("dialog.core-ask[open]", timeout=15000)
    page.locator("dialog.core-ask").get_by_role("button", name="Make a copy to edit").click()
    page.wait_for_selector(".sp-panel .tp-head")
    page.wait_for_timeout(9000)  # (the passing message about the copy, gone)


def layout_panel(shots, page, slide="tutorial/solid-radish"):
    editor(shots, page, slide)
    page.locator('.sp-rail [data-panel="layout"]').click()
    page.wait_for_selector(".lp-edit")
    page.wait_for_timeout(500)


@picture("layout-gallery.png")
def layout_gallery(shots, page, size):
    """The Layout panel choosing: the pointer on another layout, the slide showing it (a slide of text, which fits in each)."""
    layout_panel(shots, page, "tutorial/cloudy-garden")
    page.locator('.sp-panel .sp-card[data-layout="plain"]').hover()  # (the slide is in Two columns)
    page.wait_for_timeout(700)


@picture("theme-picker.png")
def theme_picker(shots, page, size):
    """The Themes panel, the presentation's own theme marked."""
    editor(shots, page, "tutorial/cloudy-garden")
    page.locator('.sp-rail [data-panel="themes"]').click()
    page.wait_for_selector(".sp-panel .sp-card")
    page.wait_for_timeout(700)
    top = page.locator(".sp-panel").first.bounding_box()["y"]
    return {"clip": {"x": page.viewport_size["width"] - size[0], "y": max(0, top - 8), "width": size[0], "height": size[1]}}


@picture("history.png")
def history(shots, page, size):
    """The History panel after two visits that each changed the slide (a visit's changes become a version when the slide is left)."""
    for key in ("Control+b", "Control+b"):  # (bold and back: the slide ends as it began)
        editor(shots, page)
        page.locator(HEADING).first.click()
        page.keyboard.press(key)
        page.wait_for_function("window.SlideSaveStatus && SlideSaveStatus.state().disk === 'check' && SlideSaveStatus.state().kind !== 'saving'")
        page.keyboard.press("Escape")
        page.wait_for_timeout(1200)
    editor(shots, page)
    page.locator('.sp-rail [data-panel="history"]').click()
    page.wait_for_timeout(1500)


@picture("reuse-slides.png")
def reuse_slides(shots, page, size):
    """Reuse slides, searched, the pointer on a slide."""
    editor(shots, page)
    page.click(".tb-new [data-tool=new-slide-layout]")
    page.click(".tb-menu [data-item=reuse-slides]")
    page.wait_for_selector(".ws-reuse .reuse-card")
    page.locator(".reuse-search").fill("picture")
    page.wait_for_timeout(1500)
    page.locator(".reuse-card").nth(1).hover()
    page.wait_for_timeout(500)


@picture("layout-editor.png")
def layout_editor(shots, page, size):
    """Edit layout…: the areas as numbered boxes on the slide, one of them chosen."""
    layout_panel(shots, page)
    page.locator(".lp-edit").click()
    page.wait_for_selector(".lp-layer:not([hidden]) .lp-box")
    page.locator('.lp-box[data-area="2"]').click()
    page.wait_for_timeout(600)


@picture("editor-slots.png")
def editor_slots(shots, page, size):
    """A picture held in a drag: the layout's places as outlines. The button is let go after the picture is taken."""
    editor(shots, page)
    box = page.locator("body > .reveal .slides section.present img").first.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 150, y + 20, steps=12)
    page.wait_for_timeout(500)


@picture("save-indicator.png")
def save_indicator(shots, page, size):
    """The two pictures in the bar and what a click on them shows: the bar's corner around them."""
    editor(shots, page)
    page.locator(HEADING).first.click()
    page.keyboard.press("Control+b")  # (a change, so that there is a save to show)
    page.wait_for_function("window.SlideSaveStatus && SlideSaveStatus.state().disk === 'check' && SlideSaveStatus.state().kind !== 'saving'")
    page.keyboard.press("Escape")
    page.locator(".edit-status").click()
    page.wait_for_selector(".edit-save-pop")
    page.wait_for_timeout(300)
    clip = around(page, ".edit-status", size)
    clip["clip"]["y"] = 0
    return clip


# ---------------------------------------------------------------- showing a presentation: Read, the presenter view, the pen

def at_slide(shots, page, talk, slide, mode, ready, settle=1500):
    """A presentation at one slide: `mode` read, present or single (only shown)."""
    shots.goto(page, f"/presentations/{talk}/?{mode}#/{slide}", ready, settle)


def presenter(shots, page, talk="tutorial", slide="solid-radish"):
    """The presenter view, its first question put away."""
    at_slide(shots, page, talk, slide, "present", ".pv-count")
    page.evaluate("document.querySelector('.pv-say') && (document.querySelector('.pv-say').hidden = true)")
    page.locator(".present-view").focus()
    try:  # (the filmstrip's pictures in view, drawn; a tile without one shows its title, and the picture says so)
        page.wait_for_function("""() => [...document.querySelectorAll(".pv-film:not(.hidden)")].filter((t) => { const r = t.getBoundingClientRect(); return r.width && r.right > 0 && r.left < innerWidth; })
            .every((t) => { const i = t.querySelector("img"); return i && i.complete && i.naturalWidth > 0; })""", timeout=30000)
    except Exception:
        print("  (the filmstrip's pictures were not all drawn)", flush=True)
    page.wait_for_timeout(300)


@picture("present.png", "speaker-filmstrip-1366.png")
def present_view(shots, page, size):
    presenter(shots, page)


@picture("teleprompter.png")
def teleprompter(shots, page, size):
    """The Teleprompter over a slide with long speaker notes."""
    presenter(shots, page, "pitch", "fiery-pin")
    page.keyboard.press("t")
    page.wait_for_selector(".pv-tele .pv-band .pv-notes")
    page.wait_for_timeout(700)


@picture("preflight.png")
def checklist(shots, page, size):
    """The Checklist, its own checks done, what this computer lacks accepted, the rest ticked."""
    presenter(shots, page)
    page.click("button.pv-checklist")
    page.wait_for_selector(".pf")
    page.wait_for_function("(() => { const s = SlidePreflight.status(); return s.media !== 'wait' && s.fonts !== 'wait'; })()", timeout=30000)
    while page.locator(".pf-accept").count():
        page.locator(".pf-accept").first.click()
    for _ in range(40):  # (the list is drawn anew at each tick)
        if not page.locator('.pf input[type="checkbox"]:not(:checked)').count():
            break
        page.locator('.pf input[type="checkbox"]:not(:checked)').first.click()
        page.wait_for_timeout(60)
    page.locator(".pf-row").first.scroll_into_view_if_needed()
    page.wait_for_timeout(500)


@picture("overview-sections.png", "tutorial.png")
def overview(shots, page, size):
    at_slide(shots, page, "tutorial", "solid-radish", "single", "html.deck-ready")
    page.keyboard.press("o")
    page.wait_for_selector(".deck-overview .overview-cell")
    page.wait_for_timeout(1500)


@picture("overview-search.png")
def overview_search(shots, page, size):
    presenter(shots, page)
    page.keyboard.press("o")
    page.wait_for_timeout(1500)
    page.keyboard.type("picture", delay=60)
    page.wait_for_timeout(800)


@picture("controls.png")
def control_bar(shots, page, size):
    at_slide(shots, page, "tutorial", "solid-radish", "single", "html.deck-ready")
    page.mouse.move(size[0] - 260, size[1] - 60)
    page.mouse.move(size[0] - 200, size[1] - 40, steps=4)
    page.wait_for_timeout(500)


@picture("annotate.png")
def annotate(shots, page, size):
    """The pen: an arrow, a circle and a stroke by hand on a slide, the tools shown."""
    at_slide(shots, page, "tutorial", "solid-radish", "single", "html.deck-ready")
    page.mouse.move(size[0] - 200, size[1] - 40, steps=4)
    page.locator('.deck-controls [data-action="annotate"]').click()
    page.wait_for_selector('[data-tool="arrow"]')
    w, h = size

    def draw(tool, *points):
        page.locator(f'[data-tool="{tool}"]').first.click()
        page.mouse.move(points[0][0] * w, points[0][1] * h)
        page.mouse.down()
        for x, y in points[1:]:
            page.mouse.move(x * w, y * h, steps=10)
        page.mouse.up()
        page.wait_for_timeout(200)
    draw("ellipse", (0.60, 0.30), (0.93, 0.72))
    draw("arrow", (0.42, 0.62), (0.59, 0.54))
    draw("pen", (0.06, 0.22), (0.14, 0.225), (0.22, 0.215), (0.30, 0.22))
    page.wait_for_timeout(400)


@picture("study.png")
def read(shots, page, size):
    at_slide(shots, page, "pitch", "valid-dog", "read", "html.deck-ready .st-notes")


@picture("study-phone.png", scale=2)
def read_on_a_phone(shots, page, size):
    at_slide(shots, page, "pitch", "valid-dog", "read", "html.deck-ready.st-phone")


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("out", nargs="?", help="the folder the pictures go to")
    parser.add_argument("names", nargs="*", help="the pictures to take (default: every scripted one)")
    parser.add_argument("--into-docs", action="store_true", help="write over the files in docs/screenshots/")
    parser.add_argument("--list", action="store_true", help="every picture the README shows: scripted, or by hand")
    args = parser.parse_args()
    if args.list:
        for name in shown():
            print(f"{'scripted' if name in TAKERS else 'by hand ':8}  {name}")
        print(f"{sum(name in TAKERS for name in shown())} of {len(shown())} scripted")
        return 0
    names = ([args.out] if args.into_docs and args.out else []) + args.names
    out = SHOTS if args.into_docs else args.out
    if not out:
        parser.error("a folder for the pictures, or --into-docs")
    unknown = [n for n in names if n not in TAKERS]
    if unknown:
        parser.error(f"no function takes {', '.join(unknown)} (--list says which are scripted)")
    names = names or [n for n in shown() if n in TAKERS]

    import paths  # noqa: PLC0415,F401  (tests/paths.py: the tool's own Python on the import path)
    import slot  # noqa: PLC0415
    if not slot.take("readme-shots.py " + " ".join(sys.argv[1:])):
        return slot.NO_WAIT
    slot.lower()
    atexit.register(slot.release)
    import fixture  # noqa: PLC0415
    fixture.ARGS = argparse.Namespace(shots=None, browser="chromium")
    os.makedirs(out, exist_ok=True)
    session = fixture.Session(browser=False, validate=False)  # (for its browser; each picture has a server of its own below)
    reader = session.new_page()
    for name in names:
        take, prefs, scale = TAKERS[name]
        old = os.path.join(SHOTS, name)
        size = size_of(old) or (1280, 720)
        mode = {}
        if os.path.isfile(old) and "mode" not in prefs:
            with open(old, "rb") as f:
                mode = {"mode": "dark" if reader.evaluate(DARK, base64.b64encode(f.read()).decode()) else "light"}
        # (Light is the tool's default: nothing is written for it, so Preferences does not say the mode was set by hand.)
        shots = Shots(fixture, session, {**({} if mode.get("mode") == "light" else mode), **prefs})
        view = (size[0] // scale, size[1] // scale)
        small = scale == 1 and (size[0] < 1000 or size[1] < 600)  # (a part of the page: the page itself at the usual size, the picture cut from it)
        page = session.new_page(viewport=(1280, 800) if small else view, timeout=15000, **({} if scale == 1 else {"device_scale_factor": scale}))
        try:
            options = take(shots, page, size if scale == 1 else view) or {}
            target = os.path.join(out, name)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            page.screenshot(path=target, **options)
            got = size_of(target)
            print(f"{name}: {got[0]} x {got[1]}, {mode.get('mode') or prefs.get('mode') or 'the default mode'}"
                  + ("" if got == tuple(size) else f" (the README's is {size[0]} x {size[1]})"), flush=True)
        except Exception as error:  # noqa: BLE001  (one picture that cannot be taken does not stop the others)
            print(f"{name}: NOT taken: {str(error).splitlines()[0]}", flush=True)
        page.context.close()
        shots.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
