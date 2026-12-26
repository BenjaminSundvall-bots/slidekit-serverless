#!/usr/bin/env python3
"""One layout per page at every size (5c, 2026-12-01), on a copy of the fixture: Study mode, the
presenter view, the library page and the editor, each at a phone upright and on its side, a tablet
both ways, half a laptop's screen (with a mouse and with a touch screen), 960×1080, a laptop
(1366×768, also with a touch screen beside the touchpad, as Benjamin's), 1920×1080 and an
ultrawide 3440×1440. At each:

- nothing scrolls sideways (the page is never wider than the window);
- no control of the page lies over the slide (Study, the presenter view, the editor);
- a touch screen is seen as one (any-pointer: coarse);
- the page's key controls are there, in the window (or one ⋯ or drawer away, where so said).

The arrangement is chosen by the room there is, not the device; touch only grows what is tapped.

usage: uv run --with playwright==1.64.1 python -B tests/responsive-check.py [--shots DIR] [--only study,present,library,editor]
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


# name, width, height, touch
SIZES = [
    ("phone", 390, 844, True), ("phone-side", 844, 390, True),
    ("tablet", 820, 1180, True), ("tablet-side", 1180, 820, True),
    ("half", 683, 768, False), ("half-touch", 683, 768, True),
    ("960", 960, 1080, False), ("full", 1366, 768, False), ("full-touch", 1366, 768, True),
    ("1920", 1920, 1080, False), ("ultrawide", 3440, 1440, False),
]
SHOTS = {"phone", "phone-side", "half", "full"}

# What is measured on a page, in the page: sideways scroll, controls over the slide, a touch screen seen.
MEASURE = r"""(slideSel) => {
  const out = { wide: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth, over: [], coarse: matchMedia('(any-pointer: coarse)').matches };
  const shown = (el) => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return null; const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0 || s.pointerEvents === 'none') return null; if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null; return r; };
  const name = (el) => (el.getAttribute('aria-label') || el.title || el.textContent || el.className || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  const slide = slideSel ? [...document.querySelectorAll(slideSel)].map(shown).find(Boolean) : null;
  const controls = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], summary')]
    .filter((el) => !el.closest('.reveal .slides, .deck-controls, iframe') && !el.disabled);
  for (const el of controls) {
    const r = shown(el);
    if (!r) continue;
    // Is it really on top where it is (not covered, not clipped away)?
    const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(x, y);
    if (!top || !(el === top || el.contains(top) || top.contains(el))) continue;
    if (slide && el.closest('.vw-bar, .pv-bar') === null && r.left < slide.right - 2 && r.right > slide.left + 2 && r.top < slide.bottom - 2 && r.bottom > slide.top + 2
        && !el.closest('.tb-pop, .tb-menu, .vw-menu, .st-said, .pv-offer, .pv-say, .toast'))
      out.over.push(name(el));
  }
  out.slide = slide ? { w: Math.round(slide.width), h: Math.round(slide.height) } : null;
  return out;
}"""

# Each page: its address, what the slide is, and the controls that must be in reach.
PAGES = {
    "study": {
        "at": "presentations/check/?study#/2", "ready": "html.deck-ready .st-slot", "slide": ".st-slot",
        "reach": [(".vw-mode[data-mode=present]", "the Present switch"), (".vw-bar .vw-btn[aria-label^='Contents']", "the contents"),
                  (".vw-bar .vw-btn.vw-phone, .vw-bar .vw-btn[aria-label^='Your notes']", "the notes or the ⋯ menu")],
    },
    "present": {
        "at": "presentations/check/?present#/2", "ready": ".pv-count", "slide": ".pv-now",
        "reach": [(".pv-bar", "the bar of controls"), (".pv-count", "the slide's number")],
    },
    "library": {
        # (The Grid, the page's default view since 2026-12-03.)
        "at": "", "ready": ".talk-grid .talk-card", "slide": None,
        "reach": [(".talk-grid .talk-card", "a presentation"), ("[title^='Make a new presentation']", "New presentation"), ("#import", "Import presentation"),
                  ("#fonts-open", "Fonts…"), (".tabs button", "the tabs")],
    },
    "editor": {
        "at": "editor/?talk=check&slide=examples/section/slide.html", "ready": "html.deck-ready.editing", "slide": "body > .reveal",
        "reach": [(".ws-present", "Present"), (".ws-list-button, .ws-list", "the list of slides, or its button")],
    },
}


def behaviours(s, base):
    """What a small screen does, beyond where things are."""
    # The editor on a phone: the list of slides is a drawer; choosing a slide closes it; a finger does not drag.
    page = s.new_page(viewport=(390, 844), has_touch=True)
    phone = page.context
    page.goto(base + "editor/?talk=check&slide=examples/section/slide.html")
    page.wait_for_selector("html.deck-ready.editing.ws-phone", state="attached")
    page.wait_for_timeout(500)
    expect(page.locator(".ws-list").bounding_box()["x"] < -100, "on a phone the list of slides is not put away in its drawer")
    page.locator(".ws-list-button").tap()
    page.wait_for_timeout(400)
    expect(page.locator(".ws-list").bounding_box()["x"] >= -1, "the ☰ button does not open the list of slides")
    before = page.evaluate("Reveal.getIndices().h")
    page.locator(".ws-row").nth(3).tap()
    page.wait_for_timeout(700)
    expect(page.evaluate("Reveal.getIndices().h") != before and page.locator(".ws-list").bounding_box()["x"] < -100,
           "choosing a slide in the drawer does not show it, or leaves the drawer open")
    expect(page.locator(".edit-handle").first.is_hidden() if page.locator(".edit-handle").count() else True, "a phone shows handles to drag")
    expect(page.locator('[data-tool="code-view"]').locator("visible=true").count() == 0, "a phone offers the code pane")
    phone.close()

    # Follow the lecture: Study on a phone goes along with the presenter view, until one moves on one's own.
    cockpit = s.new_page(viewport=(1366, 768))
    speaker = cockpit.context
    cockpit.goto(base + "presentations/check/?present#/2")
    cockpit.wait_for_selector(".pv-count")
    study = s.new_page(viewport=(390, 844), has_touch=True)
    student = study.context
    study.goto(base + "presentations/check/?study#/0")
    study.wait_for_selector(".st-follow:not([hidden])", timeout=8000)
    study.locator(".st-follow").tap()
    study.wait_for_function("Reveal.getIndices().h === 2", timeout=5000)
    cockpit.keyboard.press("ArrowRight")
    try:
        study.wait_for_function("Reveal.getIndices().h === 3", timeout=6000)
        followed = True
    except Exception:  # noqa: BLE001
        followed = False
    expect(followed, f"Study does not follow the presenter to the next slide: at {study.evaluate('Reveal.getIndices().h')}")
    study.evaluate("Reveal.slide(6)")
    study.wait_for_timeout(300)
    expect(study.locator(".st-follow").get_attribute("aria-pressed") == "false", "moving on one's own does not stop following")
    speaker.close()
    student.close()

    # Nobody presenting this presentation (the other one of the fixture): no Follow button.
    page = s.new_page(viewport=(1366, 768))
    alone = page.context
    page.goto(base + "presentations/fights/?study")
    page.wait_for_selector("html.deck-ready .st-slot", state="attached")
    page.wait_for_timeout(2500)
    expect(page.locator(".st-follow").is_hidden(), "Follow shows with nobody presenting")
    alone.close()


def main():
    args = fixture.options(lambda parser: parser.add_argument("--only", help="the pages to look at, by name, comma-separated"))
    only = set(args.only.split(",")) if args.only else set(PAGES)
    s = fixture.session(browser=False, prefs={"editor.autosave": False})
    base = s.base + "/"
    for page_name, about in PAGES.items():
        if page_name not in only:
            continue
        for size, w, hgt, touch in SIZES:
            page = s.new_page(viewport=(w, hgt), has_touch=touch, is_mobile=False)
            context = page.context
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + about["at"])
            try:
                page.wait_for_selector(about["ready"], state="attached", timeout=20000)
            except Exception:  # noqa: BLE001 (said, and the next size is looked at)
                expect(False, f"{page_name} at {size}: the page did not open: {errors[:2]}")
                context.close()
                continue
            got = page.evaluate(MEASURE, about["slide"])
            where = f"{page_name} at {size} ({w}×{hgt}{', touch' if touch else ''})"
            expect(got["wide"] <= 1, f"{where}: the page is {got['wide']} px wider than the window")
            expect(not got["over"], f"{where}: controls over the slide: {got['over'][:6]}")
            if touch:
                expect(got["coarse"], f"{where}: the touch screen is not seen as any-pointer: coarse")
            if about["slide"]:
                expect(got["slide"] and got["slide"]["w"] >= min(300, w - 20), f"{where}: the slide is too small or missing: {got['slide']}")
            for selector, what in about["reach"]:
                seen = page.locator(selector).locator("visible=true")
                boxes = [seen.nth(k).bounding_box() for k in range(seen.count())]
                expect(any(box and box["x"] >= -1 and box["x"] + box["width"] <= w + 1 and box["y"] >= -1 and box["y"] < hgt for box in boxes),
                       f"{where}: {what} is not in reach")
            if page_name == "library":
                # (The header's row, tight at 844×390 with the tabs and Fonts…: New and Import presentation beside them,
                # nothing on top of anything else, nothing past the window's edge.)
                clash = page.evaluate("""() => { const parts = [...document.querySelectorAll('header.top > :not(.view-wrap), header.top .tabs button, header.top .view-wrap > button')]
                  .filter((el) => el.checkVisibility() && !el.matches('nav.tabs')).map((el) => [el.id || el.textContent.trim(), el.getBoundingClientRect()]);
                  const out = []; parts.forEach(([a, r], i) => { if (r.right > innerWidth + 1) out.push(a + ' past the edge');
                    parts.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) out.push(a + ' over ' + b); }); });
                  return out; }""")
                expect(not clash, f"{where}: the header's parts: {clash}")
            if size in SHOTS:
                fixture.shot(page, f"responsive-{page_name}-{size}")
            context.close()
    if not args.only:
        behaviours(s, base)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
