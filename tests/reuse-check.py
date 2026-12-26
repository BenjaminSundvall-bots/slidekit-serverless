#!/usr/bin/env python3
"""Try Reuse slides ("+ From library"): a grid of cards, searched in the browser on every keystroke.

A fixture library (fixture.py) is grown to 1,440 slides in 90 topics, the size of Benjamin's test
library. Checked: the grid opens with recent, most used and by-topic groups; letters in order find
a title ("hdng" finds "A heading…"); a title match ranks above a match in the words; the matched
letters are marked; keystrokes are searched and drawn in under 16 ms at the median and 33 ms at worst (the times are printed);
a topic chip narrows; Enter inserts linked and C a copy; slides chosen with Ctrl+click are inserted
in the order chosen; Preview steps with the arrows and Esc closes it; pictures load only as cards
come into sight. Run by `./slide check --browser`.

usage: reuse-check.py [--shots DIR]
"""
import os
import statistics
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402

from fixture import expect  # noqa: E402  (one copy for every check)
WORDS = ("robot motor sensor battery wheel arm gripper camera code test field team score match drive "
         "chassis weapon spinner wedge armour safety rules judge arena repair spare budget sponsor").split()


def setup(work):
    made = 0
    for t in range(90):
        folder = os.path.join(work, "slides", f"topic-{t:02d}-{WORDS[t % len(WORDS)]}")
        os.makedirs(folder, exist_ok=True)
        for k in range(16):
            a, b, c = WORDS[(t + k) % len(WORDS)], WORDS[(t * 3 + k) % len(WORDS)], WORDS[(t + 7 * k) % len(WORDS)]
            os.makedirs(os.path.join(folder, f"reuse-{t}-{k}"))  # (a slide's folder is its id)
            with open(os.path.join(folder, f"reuse-{t}-{k}", "slide.html"), "w", encoding="utf-8") as f:
                f.write(f"<section id=\"reuse-{t}-{k}\">\n<div class=\"el el-text\"><h2>The {a} and the {b}, part {k}</h2></div>\n<div class=\"el el-text\">\n  <ul>\n    <li>About the {c} of a fighting {a}</li>\n  </ul>\n</div>\n<aside class=\"notes\">Say why the {b} matters.</aside>\n</section>\n")
            made += 1


def main():
    s = fixture.session(setup=setup, viewport=(1400, 900), url="/editor/?talk=check&slide=examples/title/slide.html", ready="html.deck-ready.editing")
    page = s.page
    total = len(deck.library()[1])
    expect(total >= 1440, f"the library has {total} slides")
    outline = lambda: [e["slide"] for e in deck.entries("check")]  # noqa: E731

    def open_reuse():
        page.click(".tb-new [data-tool=new-slide-layout]"); page.click(".tb-menu [data-item=reuse-slides]")
        page.wait_for_selector(".ws-reuse .reuse-card")

    open_reuse()
    groups = page.eval_on_selector_all(".reuse-group", "(all) => all.map((g) => g.textContent)")
    expect("Recently changed" in groups and "By topic" in groups, f"with nothing typed the grid has its groups: {groups}")
    # Pictures come as cards come into sight.
    page.wait_for_timeout(1500)
    loaded = page.locator(".reuse-pic img").count()
    waiting = page.evaluate("document.querySelectorAll('.reuse-pic[data-src]').length")
    expect(0 < loaded < waiting, f"pictures load as cards come into sight ({loaded} of {waiting} so far)")
    # Search: letters in order, ranking, the marked letters, the time per keystroke.
    names = page.evaluate("SlideOutline.reuse.search('hdng')")
    expect("examples/plain/slide.html" in names[:5], f"letters in order find a title: {names[:5]}")
    names = page.evaluate("SlideOutline.reuse.search('picture')")
    titles = [s["title"].lower() for s in deck.library()[1] if s["slide"] in names[:3]]
    expect(len(titles) == 3 and all("picture" in t for t in titles), f"title matches come first: {names[:5]}")
    times = []
    search = page.locator(".reuse-search")
    for ch in "robot sensor":
        search.press(ch if ch != " " else "Space")
        times.append(float(page.evaluate("document.querySelector('.ws-reuse').dataset.ms")))
    print(f"  keystroke to drawn, over {total} slides: median {statistics.median(times):.1f} ms, worst {max(times):.1f} ms ({', '.join(f'{t:.1f}' for t in times)})")
    # The median within a frame; no keystroke over two (one worst case alone flaked under the parallel suite in Firefox).
    expect(statistics.median(times) < 16 and max(times) < 33,
           f"keystrokes are searched and drawn in under 16 ms at the median and 33 ms at worst (median {statistics.median(times):.1f}, worst {max(times):.1f} ms)")
    search.fill("pict")
    page.wait_for_timeout(50)
    first_mark = page.locator(".reuse-card .reuse-name mark").first.inner_text()
    expect(first_mark.lower() == "pict", f"the matched letters are marked: {first_mark!r}")
    # A topic chip narrows.
    search.fill("")
    page.locator(".reuse-chip", has_text="examples").first.click()
    page.wait_for_timeout(100)
    paths = page.eval_on_selector_all(".reuse-card", "(all) => all.map((c) => c.dataset.slide)")
    expect(paths and all(p.startswith("examples/") for p in paths), f"a topic chip narrows to its topic ({len(paths)} cards)")
    if fixture.ARGS.shots:
        page.locator(".reuse-search").fill("picture")
        page.wait_for_timeout(1200)
        page.locator(".reuse-card").nth(1).hover()
        page.wait_for_timeout(300)
        s.shot("reuse-slides")
    # Preview: Space, the arrows, Esc.
    search.fill("picture on the")
    page.wait_for_timeout(50)
    search.press("ArrowDown")
    page.keyboard.press("Space")
    page.wait_for_selector(".reuse-preview:not([hidden])")
    first = page.locator(".reuse-preview").get_attribute("data-i")
    page.keyboard.press("ArrowRight")
    page.wait_for_function("document.querySelector('.reuse-preview').dataset.i === '1'")
    expect(first == "0" and page.locator(".reuse-preview :is(.reveal, iframe)").count() == 1 and "speaker notes" in page.locator(".reuse-preview").inner_text().lower(),
           "Preview shows the slide large with its notes, and → steps to the next")
    page.keyboard.press("Escape")
    expect(page.locator(".reuse-preview").is_hidden() and page.locator(".ws-reuse").count() == 1, "Esc ends the preview, the grid stays")
    # Enter inserts linked.
    before, drawn = outline(), page.evaluate("SlideOutline.drawn()")
    want = page.locator(".reuse-card.active").get_attribute("data-slide")
    page.keyboard.press("Enter")
    page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=drawn)
    after = outline()
    expect(len(after) == len(before) + 1 and after.count(want) == before.count(want) + 1, f"Enter inserts the slide linked: {want}")
    # C inserts a copy.
    open_reuse()
    page.locator(".reuse-search").fill("picture on the right")
    page.wait_for_timeout(50)
    page.locator(".reuse-search").press("ArrowDown")
    files, drawn = set(deck.all_slides()), page.evaluate("SlideOutline.drawn()")
    page.keyboard.press("c")
    page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=drawn)
    expect(len(set(deck.all_slides()) - files) == 1, "C inserts a copy: a new file")
    # Several, in the order chosen.
    open_reuse()
    page.locator(".reuse-search").fill("topic:topic-0")
    page.wait_for_timeout(100)
    cards = page.locator(".reuse-card")
    picked = [cards.nth(k).get_attribute("data-slide") for k in (0, 4, 2)]
    cards.nth(0).locator(".reuse-name").click()  # (the picture's middle holds the card's buttons)
    cards.nth(4).locator(".reuse-name").click(modifiers=["Control"])
    cards.nth(2).locator(".reuse-name").click(modifiers=["Control"])
    expect(page.locator(".reuse-sheet .edit-choices button", has_text="Insert 3 linked").count() == 1, "three chosen: the button says so")
    drawn = page.evaluate("SlideOutline.drawn()")
    page.locator(".reuse-sheet .edit-choices button", has_text="Insert 3 linked").click()
    page.wait_for_function("(n) => SlideOutline.drawn() > n", arg=drawn)
    now = outline()
    at = now.index(picked[0])
    expect(now[at:at + 3] == picked, f"the chosen slides are inserted in the order chosen: {now[at:at + 3]} vs {picked}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
