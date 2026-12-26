#!/usr/bin/env python3
"""Try a slide's folder and its name (format SPEC §1 and §3, A slide's name; DECISIONS 2026-12-09): the
editor's + Slide makes "<topic>/<its id>"; typing a title and leaving the slide move nothing; the
library lists it by its heading, with no name of its own; POST /api/name-slide writes data-name beside
its id and nothing else, one commit, and the library, search and the commit say the name; clearing it
goes back to the heading; ./slide rename does the same; a copy is in the folder of its own id and says
data-copy-of; the editor opens on ?slide=<id> and ?slide=<topic>/<id>. On a throw-away copy of the library.

usage: naming-check.py [--shots DIR]
"""
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)

FILES = "() => SlideEditor.internal && [...document.querySelectorAll('.reveal .slides > section[data-file]')].map((s) => s.dataset.file)"


def main():
    s = fixture.session(viewport=(1400, 860), timeout=8000)
    page, base, work = s.page, s.base, s.work
    slides = os.path.join(work, "slides")
    s.post("/api/new", {"name": "robots"}, raw=True)  # (raw: an error status raises)
    page.goto(f"{base}/editor/?talk=robots")
    page.wait_for_selector("section[data-file]")
    page.wait_for_timeout(800)

    count = len(page.evaluate(FILES))
    page.locator(".tb-new [data-tool=new-slide]").first.click()
    page.wait_for_function(f"() => document.querySelectorAll('.reveal .slides > section[data-file]').length === {count + 1}")
    page.wait_for_timeout(600)
    first = page.evaluate("() => document.querySelector('section.present').dataset.file")
    slide_id = deck.id_in(read(os.path.join(slides, first)))
    expect(first == f"robots/{slide_id}/slide.html", f"+ Slide made {first}, not robots/<its id> ({slide_id})")

    # A title typed, the slide left: nothing moves, nothing is named.
    page.locator("section.present h2").first.click()
    page.keyboard.type("Why robots fall")
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(1200)
    page.evaluate("() => Reveal.slide(0)")
    page.wait_for_timeout(1600)
    text = read(os.path.join(slides, first))
    expect("Why robots fall" in text and "data-name" not in text, f"the title was not saved in robots/{slide_id}, or a name was written:\n{text}")
    expect(sorted(os.listdir(os.path.join(slides, "robots"))).count(slide_id) == 1 and not os.path.exists(os.path.join(slides, "robots", "why-robots-fall")),
           f"the folder moved: {sorted(os.listdir(os.path.join(slides, 'robots')))}")
    listed = next(e for e in fixture.get(base + "/api/library")["slides"] if e["slide"] == first)
    expect(listed["title"] == "Why robots fall" and listed["name"] == "" and listed["placeholder"] == "Why robots fall",
           f"the library does not show the heading as the name: {listed['title']!r} {listed['name']!r} {listed['placeholder']!r}")

    # Without a heading: the first words in its areas, not what is placed by hand before them; without words, Untitled
    # (deck.py's rule and core.js's the same).
    samples = {"<section></section>": "Untitled", '<section class="two-col"><div data-area="1"></div></section>': "Untitled",
               '<section><div class="el el-text" style="position:absolute"><p>By hand</p></div></section>': "By hand",
               '<section><div class="el el-text" style="position:absolute"><p>By hand</p></div><div data-area="1"></div><div data-area="2"><div class="el el-text"><p>In an area</p></div></div></section>': "In an area"}
    named = [(deck.slide_title(t), page.evaluate("(t) => SlideCore.slideTitle(t)", t), want) for t, want in samples.items()]
    expect(all(a == b == want for a, b, want in named), f"what stands for a name, on the server, in the page, and wanted: {named}")

    # A title slide whose words all come from the presentation is called by the presentation's title: in the library and
    # search, in the presentation's list, in the page's name field; one that no presentation uses is Untitled.
    manifest = deck.load("robots")
    manifest["title"] = "Robots & how they fall"
    deck.save("robots", manifest)
    meta = '<section id="bold-titlepage" class="title"><div data-area="1"><div class="el el-text"><h1 data-meta="title"></h1></div></div></section>'
    os.makedirs(os.path.join(slides, "robots", "bold-titlepage"))
    with open(os.path.join(slides, "robots", "bold-titlepage", "slide.html"), "w", encoding="utf-8") as f:
        f.write(meta + "\n")
    entry = lambda: next((e for e in fixture.get(base + "/api/library")["slides"] if e["slide"] == "robots/bold-titlepage/slide.html"), {"title": "", "placeholder": ""})  # noqa: E731
    fixture.until(lambda: entry()["title"], 3)  # (the library is looked at at most twice a second)
    alone = entry()["title"]
    manifest["outline"].insert(0, {"slide": "robots/bold-titlepage"})
    deck.save("robots", manifest)
    fixture.until(lambda: entry()["title"] != alone, 3)
    called = [entry()["title"], entry()["placeholder"], next(x for x in deck.describe("robots")["slides"] if x["id"] == "bold-titlepage")["title"], deck.lone("robots/bold-titlepage")["title"]]
    expect(alone == "Untitled" and called == ["Robots & how they fall"] * 4, f"a title slide is not called by its presentation's title: alone {alone!r}, then {called}")
    expect(any(h["slide"] == "robots/bold-titlepage/slide.html" for h in fixture.get(f"{base}/api/search?q=robots%20fall")["matches"]), "search for the presentation's title does not find its title slide")
    title_page = s.new_page()
    title_page.goto(f"{base}/editor/?talk=robots&slide=bold-titlepage")
    title_page.wait_for_selector("section[data-file]")
    title_page.wait_for_function("() => /how they fall/.test(document.querySelector('.edit-name').dataset.placeholder)", timeout=5000)
    expect(title_page.evaluate("(t) => SlideCore.slideTitle(t)", meta) == "Robots & how they fall", "the page calls the title slide by another name")
    title_page.close()

    # A name of its own: data-name beside the id, only the section's start tag changes; one commit.
    answer = s.post("/api/name-slide", {"slide": slide_id, "name": "  Falling   robots "}, raw=True)
    after = read(os.path.join(slides, first))
    expect(answer.get("name") == "Falling robots" and answer.get("title") == "Falling robots" and answer.get("placeholder") == "Why robots fall"
           and answer.get("slide") == first and answer.get("id") == slide_id, f"the answer is not the name: {answer}")
    expect(f'id="{slide_id}" data-name="Falling robots"' in after and after.replace(' data-name="Falling robots"', "") == text,
           f"the file changed more than its name:\n{after}")
    _ok, log = deck.git(work, "log", "-1", "--format=%s%n%b")
    expect("Falling robots" in log, f"the commit does not say the name:\n{log}")
    for query in ("falling", slide_id):
        hits = fixture.get(f"{base}/api/search?q={query}")["matches"]
        expect(any(h["slide"] == first for h in hits), f"search for {query!r} does not find the slide: {[h['slide'] for h in hits]}")
    again = s.post("/api/name-slide", {"slide": first, "name": "Falling robots"}, raw=True)
    expect(again.get("file") == "" and not again.get("history"), f"the same name again wrote something: {again}")

    # Cleared: back to the heading.
    cleared = s.post("/api/name-slide", {"slide": f"robots/{slide_id}", "name": ""}, raw=True)
    expect(cleared.get("name") == "" and cleared.get("title") == "Why robots fall" and read(os.path.join(slides, first)) == text,
           f"clearing the name did not go back to the heading: {cleared}")
    s.post("/api/name-slide", {"slide": slide_id, "name": "Falling robots"}, raw=True)

    # A copy: the folder of its own id, saying what it was copied from.
    copy = s.post("/api/copy-slide", {"slide": first}, raw=True)["file"]
    copy_text = read(os.path.join(slides, copy))
    copy_id = deck.id_in(copy_text)
    expect(copy == f"robots/{copy_id}/slide.html" and copy_id != slide_id and f'data-copy-of="{slide_id}"' in copy_text,
           f"the copy is {copy}, or does not say what it was copied from:\n{copy_text[:200]}")

    # Addresses: the id alone, or topic/id.
    for given in (slide_id, f"robots/{slide_id}"):
        alone = s.new_page()
        alone.goto(f"{base}/editor/?slide={given}")
        alone.wait_for_selector("section[data-file]")
        expect(alone.evaluate("() => document.querySelector('section[data-file]').dataset.file") == first, f"?slide={given} did not open the slide")
        alone.close()
    s.shot("named")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
