#!/usr/bin/env python3
"""Links to one slide, by its id (0.1, 2026-12-01), in a browser:

- an exported file opened at #<id> opens in Read at that slide; stepping keeps the address on the id;
- moved to another place in the outline and exported again, the same link lands on the same slide;
- served: ?read#<id> in Read, and ?present#<id> in the presenter view, land on it too;
- the editor's slide menu offers "Copy link to this slide".

usage: uv run --with playwright==1.64.1 python -B tests/link-check.py
"""
import os
import subprocess
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    s = fixture.session(viewport=(1400, 900))
    work, scratch, base, page = s.work, s.scratch, s.base, s.page
    deck.HOME = work
    deck._INDEX["at"] = deck._PRES["at"] = 0.0
    shown = deck.bundle("check")["slides"]
    target, after = shown[5], shown[6]
    out = os.path.join(scratch, "check.html")

    def export():
        made = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--out", out, "--no-copy", "--no-posters", "--no-pdf-backup", "--force"],
                              env={**os.environ, "SLIDE_DECK_HOME": work}, capture_output=True, text=True)
        expect(made.returncode == 0, f"the export failed: {made.stderr[-200:]}")

    export()
    current = lambda: page.evaluate("(() => { const s = Reveal.getCurrentSlide(); const top = s && (s.closest('[data-file]') || s); return top ? top.dataset.file : ''; })()")  # noqa: E731
    page.goto(f"file://{out}#{target['id']}")
    page.wait_for_selector("html.deck-ready .st-notes")
    page.wait_for_timeout(300)
    expect(current() == target["id"] or current() == target["file"], f"the export opened at #{target['id']} shows {current()}")
    expect(page.evaluate("location.hash") == "#" + target["id"] and "Read" in page.locator(".vw-mode.on").inner_text(), f"the address in Read: {page.evaluate('location.hash')}")
    page.keyboard.press("ArrowRight")
    page.wait_for_function("(h) => location.hash === h", arg="#" + after["id"], timeout=5000)
    expect(page.evaluate("location.hash") == "#" + after["id"], "stepping does not keep the address on the slide's id")
    # The slide moved to the front of the outline, exported again: the same link, the same slide.
    made = deck.load("check")
    def take(items):
        for i in list(items):
            if isinstance(i, dict) and i.get("slide") == target["file"]:
                items.remove(i)
                return i
            if isinstance(i, dict) and isinstance(i.get("items"), list):
                found = take(i["items"])
                if found:
                    return found
        return None
    made["outline"].insert(0, take(made["outline"]))
    deck.save("check", made)
    export()
    page.goto("about:blank")
    page.goto(f"file://{out}#{target['id']}")
    page.wait_for_selector("html.deck-ready .st-notes")
    page.wait_for_timeout(300)
    expect(page.evaluate("Reveal.getIndices().h") == 0 and page.evaluate("location.hash") == "#" + target["id"],
           f"after the move the link lands at {page.evaluate('Reveal.getIndices().h')} with {page.evaluate('location.hash')}")
    # A link to a slide this copy does not have: the start, and a quiet word; navigation as usual.
    page.goto("about:blank")
    page.goto(f"file://{out}#no-such-slide")
    page.wait_for_selector("html.deck-ready .st-notes")
    page.wait_for_timeout(300)
    expect(page.evaluate("Reveal.getIndices().h") == 0 and "not in this presentation" in page.locator(".st-said").inner_text(),
           f"an unknown id opens at {page.evaluate('Reveal.getIndices().h')}, saying {page.locator('.st-said').inner_text()!r}")
    page.keyboard.press("ArrowRight")
    expect(page.evaluate("Reveal.getIndices().h") == 1, "from a link one can go on through the whole presentation")
    # Served: Read and Present.
    page.goto(f"{base}/presentations/check/?read#{target['id']}")
    page.wait_for_selector("html.deck-ready .st-notes")
    page.wait_for_timeout(300)
    expect(page.evaluate("Reveal.getIndices().h") == 0 and page.evaluate("location.hash") == "#" + target["id"], f"?read#id served lands at {page.evaluate('Reveal.getIndices().h')}")
    page.goto(f"{base}/presentations/check/?present#{after['id']}")
    page.wait_for_function("window.SlidePresenter && document.querySelector('.pv-count') && /\\d/.test(document.querySelector('.pv-count').textContent)", timeout=15000)
    lead = next(f for f in page.frames if "relay" in f.url)
    lead.wait_for_selector("html.deck-ready")
    at = lead.evaluate("(() => { const s = Reveal.getCurrentSlide(); return (s.closest('[data-file]') || s).dataset.file; })()")
    expect(at == after["file"], f"?present#{after['id']} shows {at}")
    # The editor's slide menu.
    page.goto(f"{base}/editor/?talk=check")
    page.wait_for_selector("html.deck-ready.editing")
    page.locator(".ws-row").nth(2).click(button="right")
    expect(page.locator(".ws-menu button", has_text="Copy link to this slide").count() == 1, "the editor's slide menu has no Copy link to this slide")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
