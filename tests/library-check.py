#!/usr/bin/env python3
"""Try the library: the model of slides and presentations, the search, and the page that
lists the talks, on throw-away copies.

Nothing here changes a real slide: the library is copied into a temporary git repository
(tests/fixture.py) and the server is pointed at it. A second, generated library of 40 talks
and about 1500 slides is used to measure how the page and the search hold up. Run by
`./slide check --browser`.

usage: library-check.py [--shots DIR]
"""
import json
import os
import shutil
import subprocess
import sys
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
from ids import fresh as fresh_id, valid as ids_valid  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, problems, read  # noqa: E402  (one copy for every check)


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def generate(home, talks=40, slides=1500):
    """A library to measure with: `talks` presentations of four chapters, `slides` slides in all."""
    words = "swarm robot arena sensor motor battery chassis weapon armour driver strategy match bracket repair design test".split()
    made = 0
    for t in range(talks):
        name, outline = f"talk-{t:02d}", []
        for c in range(4):
            items = []
            for s in range(slides // talks // 4):
                path = f"{name}/part{c + 1}-{s:02d}/slide.html"
                write(os.path.join(home, "slides", path),
                      f"<section id=\"generated-{made}\">\n"
                      f"<div class=\"el el-text\"><h2>{words[(t + s) % len(words)].title()} number {made}</h2></div>\n"
                      f"<div class=\"el el-text\">\n"
                      f"  <ul>\n"
                      f"    <li>{' '.join(words[(made + k) % len(words)] for k in range(6))}</li>\n"
                      f"  </ul>\n"
                      f"</div>\n"
                      f"<aside class=\"notes\">Remember to mention the {words[(made * 7) % len(words)]} here.</aside>\n"
                      f"</section>\n")
                items.append({"slide": path})
                made += 1
            outline.append({"chapter": f"Part {c + 1} {words[(t + c) % len(words)]}", "items": items})
        deck.save(name, {"title": f"Generated talk {t} about {words[t % len(words)]}s", "meta": {"date": "auto"}, "theme": {"name": "liu"}, "outline": outline})
    return made


def main():
    def setup(work):
        # The model on a copy of the real library: a presentation file read and written back is the same file.
        fixture.start(work)
        fresh = lambda: deck._LIBRARY.update(at=0.0) or deck._CHANGES.update(at=0.0) or deck._INDEX.update(at=0.0)  # noqa: E731  (look at the files again now)
        text = read(os.path.join(work, "presentations", "check", "presentation.json"))
        expect(deck.dumps({**deck.load("check"), "outline": deck.by_id(deck.load("check")["outline"])}) == text and text.count("\n      {\"slide\": ") == 14 and text.index('"title"') < text.index('"theme"') < text.index('"outline"'),
               "a presentation file is not written back as it was, one slide per line")
        deep = {**deck.load("check"), "zebra": [1, {"a": None}], "outline": [{"chapter": "A", "note": "kept", "items": [{"chapter": "B", "items": [
            {"chapter": "C", "items": [{"slide": "examples/plain/slide.html", "transition": "fade", "mine": 1}]}]}, {"slide": "examples/quote/slide.html", "hidden": True}]}]}
        deck.save("deep", deep)
        again = deck.load("deep")
        expect(again["zebra"] == [1, {"a": None}] and again["outline"] == deep["outline"] and deck.dumps({**again, "outline": deck.by_id(again["outline"])}) == read(os.path.join(work, "presentations", "deep", "presentation.json"))
               and [(e["chapters"], e["keys"]) for e in deck.entries("deep")] == [(["A", "B", "C"], ["0", "0.0", "0.0.0"]), (["A"], ["0"])]
               and deck.bundle("deep")["subs"] == [["B", "C"]] and len(deck.bundle("deep", everything=True)["slides"]) == 2,
               f"unknown keys or chapters three deep were not kept: {again}")
        # The file says "section" (2026-12-01).
        written = read(os.path.join(work, "presentations", "deep", "presentation.json"))
        expect('{"section": "A", "note": "kept", "items": [' in written and '"chapter"' not in written, f"sections are not written as \"section\": {written[-300:]}")
        # A slide may stand at several places of one talk. Each place is its own: hidden, removed and numbered by itself.
        deck.save("twice", {"title": "Twice", "outline": [{"slide": "examples/plain/slide.html"}, {"slide": "examples/quote/slide.html"}, {"chapter": "X", "items": [{"slide": "examples/plain/slide.html", "hidden": True}]}]})
        shown, whole = deck.bundle("twice"), deck.bundle("twice", everything=True)
        uses = [(u["n"], u["shown"]) for u in deck.references()["examples/plain/slide.html"] if u["talk"] == "twice"]
        expect([s["file"] for s in shown["slides"]] == ["examples/plain/slide.html", "examples/quote/slide.html"] and [s.get("times") for s in whole["slides"]] == [2, None, 2]
               and whole["slides"][2].get("hidden") is True and uses == [(1, 1), (3, 0)] and deck.check("twice") == [],
               f"a slide at two places of a talk: shown {[s['file'] for s in shown['slides']]}, uses {uses}, check {deck.check('twice')}")
        try:
            deck.resolve("twice/plain")
            unclear = ""
        except deck.DeckError as e:
            unclear = str(e)
        deck.set_hidden("twice", "examples/plain/slide.html", False, at=2)
        deck.remove_reference("twice", *deck.resolve("twice/1")[1:])
        expect("2 times" in unclear and deck.load("twice")["outline"] == [{"slide": "examples/quote/slide.html"}, {"chapter": "X", "items": [{"slide": "examples/plain/slide.html"}]}],
               f"naming one place of a slide that is shown twice: {unclear!r}, then {deck.load('twice')['outline']}")
        shutil.rmtree(os.path.join(work, "presentations", "twice"))
        shutil.rmtree(os.path.join(work, "presentations", "deep"))
        outline = [{"slide": deck.id_of("examples/plain/slide.html")}]
        # A presentation's id names it wherever its name does, also after its folder was renamed by hand.
        fid = fresh_id(set(deck.presentation_index()["ids"]))
        folder = os.path.join(work, "presentations", "flat")
        write(os.path.join(folder, "presentation.json"), json.dumps({"id": fid, "title": "Flat", "outline": outline}, indent=2) + "\n")
        deck._PRES["at"] = 0.0
        expect(ids_valid(fid) and deck.name_of(fid) == "flat", f"a presentation folder's id does not name it: {deck.name_of(fid)}")
        os.rename(folder, os.path.join(work, "presentations", "flat-renamed"))
        deck._PRES["at"] = 0.0
        expect(deck.name_of(fid) == "flat-renamed" and deck.bundle(fid)["title"] == "Flat" and deck.presentation_id("flat-renamed") == fid,
               f"its id still names it after its folder was renamed by hand: {deck.name_of(fid)}")
        # A copy of the folder by hand has the same id: the newer gets a fresh one, with a notice.
        shutil.copytree(os.path.join(work, "presentations", "flat-renamed"), os.path.join(work, "presentations", "flat-copy"))
        os.utime(os.path.join(work, "presentations", "flat-copy", "presentation.json"))
        deck._PRES["at"] = 0.0
        index_now = deck.presentation_index()
        expect(index_now["of"]["flat-renamed"] == fid and index_now["of"]["flat-copy"] != fid and any("same id" in n["text"] for n in deck.notices()),
               f"two presentations with one id: the newer gets a fresh one, with a notice: {index_now['of']}")
        shutil.rmtree(os.path.join(work, "presentations", "flat-renamed"))
        shutil.rmtree(os.path.join(work, "presentations", "flat-copy"))
        deck._PRES["at"] = 0.0
        # The search: every word must be there; words on the slide, in its notes, its path and its talks all count.
        found = lambda query: [hit["slide"] for hit in deck.search(query)[0]]  # noqa: E731
        expect("examples/plain/slide.html" in found("bullets heading") and found("audience does not see") == ["examples/speaker-notes/slide.html"],
               f"searching for words on a slide or in its notes found {found('bullets heading')} and {found('audience does not see')}")
        expect(found("two-col") == ["examples/two-col/slide.html"] and len(found("bitforce fights")) == 5 and found("bullets zebra") == [],
               f"searching by path or by a talk's title found {found('two-col')}, {found('bitforce fights')}, {found('bullets zebra')}")
        # A slide two talks show is found once, with both; a slide no talk shows is found too.
        deck.add_reference("fights", "examples/plain/slide.html")
        unused = deck.new_slide("spare/gripper", title="A gripper nobody shows yet")
        fresh()
        hit = next(h for h in deck.search("bullets heading")[0] if h["slide"] == "examples/plain/slide.html")
        expect(sorted(u["talk"] for u in hit["uses"]) == ["check", "fights"] and [h for h in deck.search("gripper nobody")[0]][0]["uses"] == []
               and [u["talk"] for u in deck.users_of("examples/plain/slide.html", "check")] == ["fights"] and deck.users_of(unused) == [],
               f"a slide two talks show is found as {hit['uses']}")
        subprocess.run(["git", "-C", work, "add", "-A"], capture_output=True)
        subprocess.run(["git", "-C", work, "commit", "-q", "-m", "a slide in two talks, and a spare"], capture_output=True)
        fresh()

    s = fixture.session(setup=setup, commit=False, viewport=(1280, 800))
    page, work, scratch, base = s.page, s.work, s.scratch, s.base + "/"
    git = lambda *arguments: fixture.git(work, *arguments)  # noqa: E731
    page.on("dialog", lambda dialog: dialog.accept("made-here"))

    # A first visit shows the presentations as a Grid, as Google Slides does (a browser of its own: nothing remembered).
    fresh = s.new_page(viewport=(1280, 800))
    fresh.goto(base)
    fresh.wait_for_selector(".talk-grid .talk-card")
    expect(fresh.locator("tr.talk").count() == 0 and fresh.locator('.view-switch [data-view="grid"]').get_attribute("aria-pressed") == "true",
           "a first visit shows the presentations as a Grid")
    fresh.close()

    # The page: a list of the talks; sorting; one talk open; the search; archiving (in the List, chosen once and remembered).
    page.add_init_script(fixture.LIST_VIEW)
    page.goto(base)
    page.wait_for_selector("tr.talk")
    names = lambda: page.evaluate("[...document.querySelectorAll('tr.talk')].map((r) => r.dataset.name)")  # noqa: E731
    # Library audit items 1 and 2: nothing unfolded at the start; the strip of ways to start one above the list.
    page.wait_for_selector(".start-strip .start-card")
    cards = page.locator(".start-card .start-label").all_inner_texts()
    expect(sorted(names()) == ["check", "fights"] and page.locator("tr.talk.open").count() == 0 and page.locator("tr.detail").count() == 0,
           f"the page lists {names()}, with a presentation unfolded: {page.locator('tr.talk.open').count()}")
    expect(cards[0] == "Blank presentation" and "Generic dark" in cards and "Generic light" not in cards, f"the Start strip's cards: {cards}")
    page.locator(".start-fold").click()
    expect(page.locator(".start-strip.folded").count() == 1 and page.locator(".start-card").count() == 0, "Hide does not fold the Start strip")
    page.reload()
    page.wait_for_selector("tr.talk")
    expect(page.locator(".start-strip.folded").count() == 1, "the folded Start strip is not remembered")
    page.locator(".start-fold").click()
    page.wait_for_selector(".start-card")
    page.locator("th", has_text="Slides").click()
    most = names()
    page.locator("th", has_text="Slides").click()
    expect(most == ["check", "fights"] and names() == ["fights", "check"], f"sorting by slides gave {most} and then {names()}")
    page.locator('tr.talk[data-name="fights"] .row-more').click()
    page.locator(".row-menu button", has_text="Show its slides").click()
    page.wait_for_selector("tr.detail .thumb")
    marks = [m.inner_text() for m in page.locator("tr.detail h3.chapter").all()]
    expect(any("Grand final" in m for m in marks) and page.locator("tr.detail .thumb").count() == len(deck.slide_files("fights")),
           f"the open talk shows the chapters {marks}")
    # Library audit item 7: no "Use in…" under every slide; a ⋯ on the picture (and a right-click) instead.
    page.locator("tr.detail .slide").first.hover()
    page.locator("tr.detail .slide .card-more").first.click()
    items = page.locator(".row-menu button").all_inner_texts()
    expect(page.locator("tr.detail select").count() == 0 and items == ["Open at this slide", "Use in another presentation…"], f"a slide card's menu: {items}")
    page.keyboard.press("Escape")
    page.keyboard.press("/")
    page.keyboard.type("bullets heading")
    page.wait_for_selector("#found .slide")
    hit = page.locator("#found .slide").first
    expect(page.evaluate("document.activeElement.id") == "search" and "In Examples" in hit.locator(".where").inner_text() and "/" not in hit.locator(".where").inner_text() and "slide 3" in hit.locator(".where").inner_text()
           and hit.locator(".shared").inner_text() == "in 2 presentations" and hit.locator("a").first.get_attribute("href") == "/editor/?talk=check&slide=examples%2Fplain%2Fslide.html", f"the search shows {hit.inner_text()!r}")
    # Library audit item 4: a presentation whose title matches comes first, then "Slides that match".
    page.locator("#search").fill("bitforce")
    page.wait_for_function("document.querySelector('tr.talk[data-name=\"fights\"]') && document.querySelectorAll('#found .slide .where').length && document.querySelector('#found .slide .where').textContent.includes('Bitforce')")
    order = page.evaluate("""() => { const t = document.querySelector('#talks h2.part'), f = document.querySelector('#found-count');
      return { talks: t && t.textContent, first: !!(t && f && (t.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING)), rows: [...document.querySelectorAll('tr.talk')].map((r) => r.dataset.name) }; }""")
    expect(order["talks"] == "Presentations that match (1)" and order["first"] and order["rows"] == ["fights"], f"searching for a presentation's title: {order}")
    page.locator("#search").fill("bullets zebra")
    page.wait_for_selector("#found-count.empty")
    expect(page.locator("tr.talk").count() == 0 and "Nothing matches" in page.locator("#found-count").inner_text(), "a search that finds nothing does not say so once")
    page.locator("#search").fill("gripper nobody")
    page.wait_for_function("document.querySelector('#found .slide .where') && document.querySelector('#found .slide .where').textContent.includes('In no presentation yet')")
    page.locator("#search").fill("bullets heading")
    page.wait_for_selector("#found .slide .shared")
    if fixture.ARGS.shots:
        page.wait_for_function("[...document.querySelectorAll('#found img')].every((i) => i.complete && i.naturalWidth > 0)", timeout=60000)
        s.shot("search")
    page.keyboard.press("Escape")
    # Core 4: the row has Present, Open and ⋯; the rest is in the ⋯ menu.
    buttons = page.locator('tr.talk[data-name="check"] .actions').locator("a, button").all_inner_texts()
    expect(buttons == ["Present", "Open", "⋯"], f"the row's buttons: {buttons}")
    page.locator('tr.talk[data-name="check"] .row-more').click()
    items = page.locator(".row-menu button").all_inner_texts()
    expect(items == ["Show its slides", "Read", "Present on this screen only", "Export…", "Duplicate with the same slides", "Duplicate with copies of the slides", "Archive", "Delete…"], f"the ⋯ menu: {items}")
    page.keyboard.press("Escape")
    expect(page.locator(".row-menu").count() == 0, "Esc does not close the row's ⋯ menu")
    page.locator('tr.talk[data-name="check"] .row-more').click()
    page.locator(".row-menu button", has_text="Archive").click()
    page.wait_for_function("document.querySelectorAll('tr.talk').length === 1")
    expect(names() == ["fights"] and '"archived": true' in read(os.path.join(work, "presentations", "check", "presentation.json")) and "archived" in git("log", "-1", "--format=%B"),
           "archiving did not take the talk out of the list, or did not mark its file in one commit")
    page.locator("#search").fill("speaker notes")
    page.wait_for_selector("#found .slide")
    expect("Examples" in page.locator("#found .slide .where").first.inner_text(), "the slides of an archived talk are not found by the search")
    page.locator("#search").fill("")
    # Library audit item 3: Archived, Pictures of slides and Other libraries are in the bar's View menu; the bar is one row.
    page.locator("#view").click()
    items = [t.strip() for t in page.locator("#view-menu label, #view-menu button").all_inner_texts()]
    expect(items == ["Pictures of slides", "Archived presentations", "Other libraries…", "Send feedback…"], f"the View menu: {items}")
    page.locator("#archived").check()
    page.keyboard.press("Escape")
    expect(page.locator("#view-menu").is_hidden(), "Esc does not close the View menu")
    for width in (1400, 1000):
        page.set_viewport_size({"width": width, "height": 800})
        rows = page.evaluate("new Set([...document.querySelectorAll('header.top > *')].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2))).size")
        expect(rows == 1, f"the bar takes {rows} rows at {width} px")
    page.set_viewport_size({"width": 1280, "height": 800})
    expect(sorted(names()) == ["check", "fights"] and page.locator("tr.talk.archived .mark").count() == 1, "ticking Archived does not show the archived talk")
    page.locator('tr.talk[data-name="check"] .row-more').click()
    page.locator(".row-menu button", has_text="Unarchive").click()
    page.wait_for_function("!document.querySelector('tr.talk.archived')")
    # Library audit item 5: slide 1's picture in each row; Grid shows a card per presentation, kept after a reload;
    # Sort by orders the grid; ⋯ → Show its slides unfolds under the card; a click on a card opens the editor.
    pics = page.evaluate("[...document.querySelectorAll('tr.talk .row-pic img')].map((i) => i.getAttribute('src').split('?')[0]).sort()")
    expect(pics == ["/thumbnails/check/1.png", "/thumbnails/fights/1.png"], f"the rows' pictures: {pics}")
    page.locator('.view-switch [data-view="grid"]').click()
    page.wait_for_selector(".talk-card")
    page.reload()
    page.wait_for_selector(".talk-card")
    cards = lambda: page.evaluate("[...document.querySelectorAll('.talk-card')].map((c) => c.dataset.name)")  # noqa: E731
    page.wait_for_function("[...document.querySelectorAll('.talk-card .cover img')].length === 2 && [...document.querySelectorAll('.talk-card .cover img')].every((i) => i.complete && i.naturalWidth > 0)", timeout=120000)
    meta =page.locator('.talk-card[data-name="fights"] .card-meta').inner_text()
    expect(page.locator("tr.talk").count() == 0 and sorted(cards()) == ["check", "fights"] and f"{len(deck.slide_files('fights'))} slides" in meta
           and page.locator('.view-switch [data-view="grid"]').get_attribute("aria-pressed") == "true", f"the grid: {cards()}, {meta!r}")
    page.locator(".sort-by select").select_option("title")
    by_title = cards()
    page.locator(".sort-by select").select_option("slides")
    expect(by_title == ["fights", "check"] and cards() == ["check", "fights"], f"Sort by in the grid gave {by_title} and then {cards()}")
    page.locator('.talk-card[data-name="fights"] .row-more').click()
    items = page.locator(".row-menu button").all_inner_texts()
    expect(items[:2] == ["Present", "Show its slides"], f"the grid's ⋯ menu: {items}")
    page.locator(".row-menu button", has_text="Show its slides").click()
    page.wait_for_selector(".card-detail .thumb")
    s.shot("grid")
    page.locator('.talk-card[data-name="check"] .card-meta').click()  # (selects it; selection-check tries the rest)
    page.locator('.talk-card[data-name="check"] .card-meta').click()  # (a second click opens it)
    page.wait_for_url("**/editor/**")
    page.go_back()
    page.wait_for_selector(".talk-card")
    # Library audit item 6: opening it in the editor counts (opened.json in the library's cache, not git); the list is
    # sorted by Last opened, so it comes first, said in plain words; one never opened here says when it changed.
    page.reload()
    page.wait_for_selector(".talk-card")
    first = page.locator(".talk-card").first
    other = page.locator(".talk-card").nth(1).locator(".card-meta").inner_text()
    stored = json.loads(read(os.path.join(work, ".cache", "opened.json")))
    expect(cards()[0] == "check" and "Opened today" in first.locator(".card-meta").inner_text() and "Changed today" in other
           and page.locator(".sort-by select").input_value() == "opened" and list(stored) == ["check"]
           and "opened.json" not in git("status", "--porcelain", "--ignored=no"),
           f"Last opened: {cards()}, {first.locator('.card-meta').inner_text()!r}, {other!r}, stored {stored}")
    page.goto(base + "presentations/fights/?thumb=1")
    page.goto(base)
    page.wait_for_selector(".talk-card")
    expect(list(json.loads(read(os.path.join(work, ".cache", "opened.json")))) == ["check"], "a picture's page counted as an opening")
    page.locator('.view-switch [data-view="list"]').click()
    page.wait_for_selector("tr.talk")
    s.shot("list")
    # The second tab: the slide library by topic, used or not, and what is done with a slide there.
    page.locator("#tab-slides").click()
    page.wait_for_selector("tr.lib")
    topics = page.locator("h2.topic .topic-name").all_inner_texts()
    # (A new slide's folder is its id: format SPEC §1.)
    spare_key = next(k for k in deck.all_slides() if k.startswith("spare/"))
    spare_id = deck.id_of(spare_key)
    spare = page.locator(f'tr.lib[data-slide="{spare_key}"]')
    plain = page.locator('tr.lib[data-slide="examples/plain/slide.html"]')
    expect(topics == ["bitforce", "examples", "spare"] and page.locator("tr.lib").count() == len(deck.all_slides()) and "in no presentation" in spare.inner_text()
           and plain.locator(".lib-uses a").count() == 2 and "#slides" in page.url, f"the slide library lists the topics {topics}; the spare slide says {spare.inner_text()!r}")
    expect(spare_key == f"spare/{spare_id}/slide.html" and spare.locator("a.title").get_attribute("href") == f"/editor/?slide=spare%2F{spare_id}%2Fslide.html"
           and plain.locator(".lib-uses a").first.get_attribute("href").startswith("/editor/?talk="), "a slide of the library does not open by itself, or its talks do not open at it")
    page.locator("#search").fill("gripper")
    page.wait_for_function("document.querySelectorAll('tr.lib').length === 1")
    page.locator("#search").fill("")
    page.wait_for_function("document.querySelectorAll('tr.lib').length > 1")
    # Library audit item 7: no selects or ids on the rows, one ⋯; a right-click opens the same menu at the pointer.
    # Since 0.2's polish (all editing in the editor) a row's menu opens and deletes; a slide's copy, move and
    # use are in its side bar in the editor. Everything asks in the page, never by prompt().
    controls = page.evaluate("""() => ({ selects: document.querySelectorAll('#slides select').length, ids: document.querySelectorAll('#slides .slide-id, #slides .name').length,
      buttons: [...document.querySelectorAll('tr.lib[data-slide="spare/""" + spare_id + """/slide.html"] .actions button')].map((b) => b.textContent) })""")
    expect(controls == {"selects": 0, "ids": 0, "buttons": ["⋯"]}, f"the Slides rows' controls: {controls}")
    spare.scroll_into_view_if_needed()
    box = spare.locator(".lib-uses").bounding_box()
    page.mouse.click(box["x"] + 5, box["y"] + 5, button="right")
    items = page.locator(".row-menu button").all_inner_texts()
    menu_box = page.locator(".row-menu").bounding_box()
    expect(items == ["Open", "Rename…", "Delete…"] and abs(menu_box["x"] - box["x"] - 5) < 2,
           f"a right-click on a Slides row: {items}, at {menu_box}")
    # Rename… edits the slide's name (data-name), its heading in grey while it has none; emptied, the heading again.
    page.locator(".row-menu button", has_text="Rename…").click()
    page.wait_for_selector("dialog.core-ask[open] input[name=name]")
    field = page.locator("dialog.core-ask input[name=name]")
    asked = (field.input_value(), field.get_attribute("placeholder"))
    field.fill("Spare gripper")
    page.keyboard.press("Enter")
    page.wait_for_function(f"document.querySelector('tr.lib[data-slide=\"{spare_key}\"] a.title') && document.querySelector('tr.lib[data-slide=\"{spare_key}\"] a.title').textContent === 'Spare gripper'")
    written = read(os.path.join(work, "slides", spare_key))
    expect(asked == ("", "A gripper nobody shows yet") and f'id="{spare_id}" data-name="Spare gripper"' in written and os.path.isfile(os.path.join(work, "slides", spare_key)),
           f"Rename… asked {asked} and wrote {written[:120]!r}")
    spare.locator(".row-more").click()  # (the row drawn again: its ⋯ opens the same menu)
    page.locator(".row-menu button", has_text="Rename…").click()
    page.wait_for_selector("dialog.core-ask[open] input[name=name]")
    expect(field.input_value() == "Spare gripper", f"Rename… does not show the name it has: {field.input_value()!r}")
    field.fill("")
    page.keyboard.press("Enter")
    page.wait_for_function(f"document.querySelector('tr.lib[data-slide=\"{spare_key}\"] a.title') && document.querySelector('tr.lib[data-slide=\"{spare_key}\"] a.title').textContent === 'A gripper nobody shows yet'")
    expect("data-name" not in read(os.path.join(work, "slides", spare_key)), "an emptied name was not taken away")
    natives = []
    page.on("dialog", lambda d: natives.append(d.message))
    # The lone slide's side bar: Add to a presentation… (one commit), Make a copy… (asked in the page; the copy opens).
    before = int(git("rev-list", "--count", "HEAD"))
    page.goto(base.rstrip("/") + f"/editor/?slide={spare_id}")  # (an address by the id alone)
    page.wait_for_selector("html.deck-ready.editing .ws-alone-add")
    page.click(".ws-alone-add")
    page.wait_for_selector(".tb-menu button[data-item='add-fights']")
    offered = page.evaluate("[...document.querySelectorAll('.tb-menu button')].map((b) => b.dataset.item)")
    page.click(".tb-menu button[data-item='add-fights']")
    page.wait_for_function("document.querySelectorAll('.ws-alone li a').length === 1")
    expect("add-check" in offered and "add-fights" in offered and deck.slide_files("fights")[-1] == spare_key and int(git("rev-list", "--count", "HEAD")) == before + 1,
           f"Add to a presentation… in the lone slide's side bar adds the slide as one commit (offered {offered})")
    page.click(".ws-alone-copy")
    page.wait_for_selector("dialog.core-ask[open] input[name=name]")
    fields = page.evaluate("[...document.querySelectorAll('dialog.core-ask input')].map((i) => i.name + '=' + i.value)")
    hint = page.locator("dialog.core-ask input[name=name]").get_attribute("placeholder")
    # (the copy's name: any words, empty its heading standing for it; written as data-name, never a folder)
    page.locator("dialog.core-ask input[name=name]").fill("Gripper, two")
    page.keyboard.press("Enter")
    # (the copy's own address: expect_navigation is content with the page rewriting the one it has)
    page.wait_for_url(lambda url: "/editor/" in url and spare_id not in url, timeout=15000)
    page.wait_for_selector("html.deck-ready.editing")
    # (The copy is in the folder of its own id, in the topic asked for; the name field's words are not its folder: format SPEC §1.)
    deck._INDEX["at"] = 0.0
    copy_key = next((k for k in deck.all_slides() if k.startswith("spare/") and k != spare_key), "")
    copy_folder = os.path.join(work, "slides", os.path.dirname(copy_key)) if copy_key else ""
    named = fixture.read(os.path.join(work, "slides", copy_key)) if copy_key else ""
    expect(fields == ["topic=spare", "name="] and hint and copy_key and deck.id_of(copy_key) in page.url and 'data-name="Gripper, two"' in named
           and copy_key == f"spare/{deck.id_of(copy_key)}/slide.html", f"Make a copy asked {fields} (grey {hint!r}), opened {page.url}, made {copy_key}: {named[:200]!r}")
    expect(page.locator(".ws-alone-move").count() == 1 and "Move to topic" in page.locator(".ws-alone-move").inner_text(), "the lone slide's side bar has Move to topic…")
    page.goto(base.rstrip("/") + "/#slides")
    page.wait_for_selector(f'tr.lib[data-slide="{copy_key}"]')
    copy = page.locator(f'tr.lib[data-slide="{copy_key}"]')
    copy.locator(".row-more").click()
    page.locator(".row-menu button", has_text="Delete…").click()
    # The one delete warning (core/delete.js): the slide's picture and name, no presentation shows it, so "Delete";
    # Enter is Cancel (focused), and Enter on the red button does nothing either.
    page.wait_for_selector("dialog.core-ask.dw[open]")
    said = page.locator("dialog.dw").inner_text()
    offered = page.evaluate("[...document.querySelectorAll('dialog.dw button')].map((b) => b.textContent)")
    pictured = page.locator("dialog.dw .dw-thing .dw-pic").count()
    page.locator("dialog.dw button.danger").focus()
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    still = page.locator("dialog.dw").count() == 1 and os.path.isdir(copy_folder)
    page.keyboard.press("Escape")
    expect(page.locator("dialog.library-ask").count() == 0 and os.path.isdir(copy_folder) and "No presentation shows it" in said and "Gripper, two" in said
           and offered == ["Cancel", "Delete"] and pictured == 1 and still,
           f"Enter or Esc on Delete still deleted, or it said {said!r} with {offered}, {pictured} picture(s), open after Enter: {still}")
    copy.locator(".row-more").click()
    page.locator(".row-menu button", has_text="Delete…").click()
    page.locator("dialog.dw button.danger").click()
    # (the list drawn again without it, not the moment it is being read again)
    page.wait_for_function(f"document.querySelector('tr.lib') && !document.querySelector('tr.lib[data-slide=\"{copy_key}\"]')")
    left = copy_folder
    expect(not os.path.isdir(left) and natives == [], f"Delete in the page: native dialogs {natives}, left in the folder {os.listdir(left) if os.path.isdir(left) else []}")
    # A slide presentations show: the warning lists each of them, a link to look at it first, and its button is "Delete everywhere".
    used = page.locator("tr.lib:not(.unused)").first
    talks = used.locator(".lib-uses a").all_inner_texts()
    used.locator(".row-more").click()
    page.locator(".row-menu button", has_text="Delete…").click()
    page.wait_for_selector("dialog.core-ask.dw[open]")
    said = page.locator("dialog.dw").inner_text()
    listed = page.locator("dialog.dw .dw-users a").all_inner_texts()
    expect(page.locator("dialog.dw button.danger").inner_text() == "Delete everywhere" and "Used in" in said and listed and all(any(t.startswith(name) for name in listed) for t in talks if t),
           f"the warning for a slide presentations show: {said!r}, listed {listed}, the row names {talks}")
    page.locator("dialog.dw button", has_text="Cancel").click()
    if fixture.ARGS.shots:
        page.wait_for_timeout(600)
        s.shot("library")
    # Duplicate asks for a title in the page; the file name is made from it.
    page.goto(base)
    page.wait_for_selector("tr.talk")
    page.locator('tr.talk[data-name="fights"] .row-more').click()
    page.locator(".row-menu button", has_text="Duplicate with copies of the slides").click()
    asked = page.locator("dialog.library-ask input[name=title]").input_value()
    page.keyboard.press("Enter")
    page.wait_for_selector('tr.talk[data-name="bitforce-fights-copy"]')
    copied = deck.slide_files("bitforce-fights-copy")
    expect(asked == "Bitforce fights (copy)" and deck.load("bitforce-fights-copy").get("title") == "Bitforce fights (copy)"
           and len(copied) == len(deck.slide_files("fights")) and not set(copied) & set(deck.slide_files("fights")) and natives == [],
           f"Duplicate asked {asked!r}, made {copied}; native dialogs {natives}")
    # Opened by itself, a slide is in the editor with no outline to change and nothing to present.
    page.goto(base.rstrip("/") + "/editor/?slide=examples/plain/slide.html")
    page.wait_for_selector("html.deck-ready.editing")
    alone = page.evaluate("""() => ({ rows: document.querySelectorAll('.ws-row').length, foot: getComputedStyle(document.querySelector('.ws-foot')).display,
      present: document.querySelectorAll('.ws-present').length, name: document.querySelector('.ws-talk').textContent, back: document.querySelector('.ws-back').getAttribute('href'),
      file: SlideEditor.state().file, shared: SlideEditor.state().shared })""")
    plain_title = deck.slide_title(deck.read_slide("examples/plain/slide.html"))
    expect(alone == {"rows": 1, "foot": "none", "present": 0, "name": plain_title, "back": "/#slides", "file": "examples/plain/slide.html", "shared": 2},
           f"a slide opened by itself: {alone}")
    # Core 3: its side bar names the presentations that show it, each opening that presentation at it.
    side = page.locator(".ws-alone")
    expect(side.locator("h3").inner_text() == "In 2 presentations" and side.locator("li a").count() == 2
           and side.locator("li a").first.get_attribute("href").startswith("/editor/?talk="), f"the lone slide's side bar: {side.inner_text()!r}")
    # A new slide on its own from the Slides tab: no presentation, opened by itself, then added to one.
    page.goto(base.rstrip("/") + "/#slides")
    page.wait_for_selector("tr.lib")
    page.locator("#new").click()
    page.locator("dialog.new-slide input[name=title]").fill("Grippers hold eggs")
    page.locator("dialog.new-slide input[name=topic]").fill("robots")
    page.keyboard.press("Enter")
    page.wait_for_selector("html.deck-ready.editing")
    deck._INDEX["at"] = 0.0
    made = next((s["file"] for s in deck.search("Grippers hold eggs")[0] if s["topic"] == "robots"), "")  # (the folder of its fresh id)
    expect(made == f"robots/{deck.id_of(made)}/slide.html" and deck.id_of(made) in page.url and os.path.isfile(os.path.join(work, "slides", made))
           and page.locator(".ws-alone h3").inner_text() == "Not part of a presentation", f"New slide on the Slides tab: {page.url}")
    before = int(git("rev-list", "--count", "HEAD"))
    page.locator(".ws-alone-add").click()
    page.locator(".tb-menu [data-item='add-fights']").click()
    page.wait_for_function("document.querySelector('.ws-alone h3').textContent === 'In 1 presentation'")
    expect(deck.slide_files("fights")[-1] == made and int(git("rev-list", "--count", "HEAD")) == before + 1,
           "Add to a presentation… did not add the lone slide to the talk as one commit")
    # New presentation with this slide…: asked in the page with the slide's title, made from the title typed, opened at this slide.
    page.locator(".ws-alone-add").click()
    page.locator(".tb-menu [data-item='add-new']").click()
    page.wait_for_selector("dialog.core-ask[open] input[name=title]")
    offered = page.locator("dialog.core-ask input[name=title]").input_value()
    page.locator("dialog.core-ask input[name=title]").fill("Eggs and grippers talk")
    with page.expect_navigation():
        page.get_by_role("button", name="Make it", exact=True).click()
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(600)
    talk_files = deck.slide_files("eggs-and-grippers-talk") if os.path.isfile(deck.presentation_path("eggs-and-grippers-talk")) else []
    expect(offered == "Grippers hold eggs", f"New presentation with this slide… offered the title {offered!r}")
    expect("talk=eggs-and-grippers-talk" in page.url and len(talk_files) == 2 and talk_files[1] == made,
           f"New presentation with this slide… opened {page.url}, the new presentation shows {talk_files}")
    expect(page.evaluate("() => SlideEditor.state().file") == made, "the new presentation did not open at the lone slide")
    page.goto(base)
    page.wait_for_selector("tr.talk")
    if fixture.ARGS.shots:
        page.locator("#view").click()
        page.locator("#archived").uncheck()
        page.keyboard.press("Escape")
        page.wait_for_function("[...document.querySelectorAll('tr.detail img')].every((i) => i.complete && i.naturalWidth > 0)", timeout=60000)
        s.shot("picker")

    # "New talk" makes a presentation file and a title slide, as one commit, and opens the talk's editor.
    commits = int(git("rev-list", "--count", "HEAD"))
    page.locator("#new").click()
    page.locator("dialog.new-talk input[name=title]").fill("Made here")
    # (The dialog asks the title only since the familiar layout; the editor then opens its Themes panel.)
    expect(page.locator("dialog.new-talk input[name=name]").input_value() == "made-here",
           "the New presentation dialog makes the file name from the title")
    page.keyboard.press("Enter")
    page.wait_for_url("**/editor/?talk=made-here*")
    page.wait_for_selector("html.deck-ready.editing")
    held = sorted(name for name in git("diff-tree", "--no-commit-id", "--name-only", "-r", "-z", "HEAD").split("\0") if name)
    title_slide = (deck._INDEX.update(at=0.0) or deck.load("made-here"))["outline"][0]["slide"]  # (made-here/<its id>/slide.html)
    expect(int(git("rev-list", "--count", "HEAD")) == commits + 1 and held == ["presentations/made-here/brief.md", "presentations/made-here/presentation.json", f"slides/{title_slide}"]
           and title_slide == f"made-here/{deck.id_of(title_slide)}/slide.html" and len(deck.load("made-here")["outline"]) == 1
           and deck.load("made-here").get("title") == "Made here" and deck.load("made-here")["theme"]["name"] == "generic", f"a new talk made {held}, {int(git('rev-list', '--count', 'HEAD')) - commits} commit(s), outline {deck.load('made-here')['outline']}")
    small = page.evaluate("fetch('/api/presentations').then((r) => r.text()).then((t) => t.length)")
    # Library audit item 2, since 2026-12-03 as a file manager: a click on the row selects it, a second click opens it.
    page.goto(base)
    page.wait_for_selector('tr.talk[data-name="fights"]')
    page.locator('tr.talk[data-name="fights"] td').nth(2).click()
    page.locator('tr.talk[data-name="fights"] td').nth(2).click()
    page.wait_for_url("**/editor/?talk=*")
    expect("fights" in page.url or deck.presentation_id("fights") in page.url, f"a click on the row opened {page.url}")
    # Library audit item 1: the Blank card makes "Untitled presentation" in Generic light, as one commit, and opens it.
    commits = int(git("rev-list", "--count", "HEAD"))
    page.goto(base)
    page.locator(".start-card", has_text="Blank presentation").click()
    page.wait_for_url("**/editor/?talk=untitled-presentation")
    page.wait_for_selector("html.deck-ready.editing")
    deck._PRES["at"] = 0.0
    made = deck.load("untitled-presentation")
    expect(int(git("rev-list", "--count", "HEAD")) == commits + 1 and made.get("title") == "Untitled presentation" and made["theme"]["name"] == "generic",
           f"the Blank card made {made.get('title')!r} in {made.get('theme')}")
    page.goto(base)
    page.locator(".start-card", has_text="Generic dark").click()
    page.wait_for_url("**/editor/?talk=untitled-presentation-2")
    deck._PRES["at"] = 0.0
    expect(deck.load("untitled-presentation-2")["theme"]["name"] == "generic-dark", "a theme's card does not make the presentation in that theme")

    # An empty library of one's own: its page offers the tutorial and a new presentation; the tutorial comes in as one commit.
    empty = os.path.join(scratch, "empty")
    for folder in ("slides", "presentations"):
        os.makedirs(os.path.join(empty, folder))
    with open(os.path.join(empty, "library.json"), "w", encoding="utf-8") as f:
        json.dump({"formatVersion": deck.format_version(), **deck.SETTINGS}, f)  # (as ./slide library init writes it)
    write(os.path.join(empty, ".gitignore"), ".cache/\n")  # as a library made by ./slide library init (the opened times live there)
    fixture.start(empty)
    _server, there = fixture.serve(empty, 8799)  # (stopped with the check: fixture.SERVERS)
    page.goto(there)
    page.wait_for_selector(".welcome .start")
    offered = page.locator(".welcome .start").all_inner_texts()
    expect(offered == ["Start with the examples", "New presentation"] and "Library:" in page.locator("#where").inner_text(),
           f"an empty library offers {offered}; the page says it shows {page.locator('#where').inner_text()!r}")
    page.locator(".welcome .start", has_text="Start with the examples").click()
    page.wait_for_url("**/editor/?talk=pitch")
    page.wait_for_selector("html.deck-ready.editing")
    added = subprocess.run(["git", "-C", empty, "log", "--format=%s"], capture_output=True, text=True).stdout.splitlines()
    copied = {name: sorted(os.listdir(os.path.join(empty, "slides", name))) for name in deck.EXAMPLES}
    expect(added[0] == "auto lib/examples: new" and len(added) == 2
           and all(copied[name] == sorted(os.listdir(os.path.join(deck.ROOT, "slides", name))) for name in deck.EXAMPLES)
           and all(os.path.isfile(os.path.join(empty, "presentations", name, "presentation.json")) for name in deck.EXAMPLES)
           and subprocess.run(["git", "-C", empty, "status", "--porcelain"], capture_output=True, text=True).stdout.strip() == "",
           f"Start with the examples gave the commits {added} and the files {copied}")
    page.context.close()

    # The same with a generated library of 40 talks and about 1500 slides: how long things take.
    big = os.path.join(scratch, "big")
    deck.HOME = big
    count = generate(big)
    _server, base = fixture.serve(big, 8798)
    page = s.new_page(viewport=(1280, 800))
    context = page.context
    stats = {"requests": 0, "bytes": 0}
    fixture.count_loads(context, page, stats)
    started = time.monotonic()
    page.add_init_script(fixture.LIST_VIEW)  # (measured in the List, as README's numbers always were)
    page.goto(base)
    page.wait_for_selector("tr.talk")
    cold = (time.monotonic() - started) * 1000
    listed = page.evaluate("document.querySelectorAll('tr.talk').length")
    searches = """async () => {
      const times = [];
      for (const q of ['robot', 'sensor number', 'mention the battery', 'generated talk 7']) {
        const t = performance.now();
        const answer = await (await fetch('/api/search?q=' + encodeURIComponent(q))).json();
        times.push([q, Math.round(performance.now() - t), answer.total]);
      }
      return times;
    }"""
    # Once at the worst moment, while the browser that draws the open talk's pictures is starting up: held to the
    # same 250 ms as any search (16-38 ms measured in both browsers since pictures go last, 2026-12-04; was 1500).
    busy = max(ms for _q, ms, _total in page.evaluate(searches))
    # (Pictures further down the page are fetched only when scrolled to; those in view are waited for.)
    # While a picture is being drawn the page asks for it again every third of a second, so
    # "no request for half a second" means the pictures in view are there.
    page.wait_for_load_state("networkidle", timeout=120000)
    timed = page.evaluate(searches)
    # A visit with the open talk's pictures drawn: what the page costs with a big library.
    stats.update(requests=0, bytes=0)
    page.reload()
    page.wait_for_selector("tr.talk")
    warm = page.evaluate("Math.round(performance.now())")
    page.wait_for_load_state("networkidle", timeout=120000)
    big = page.evaluate("fetch('/api/presentations').then((r) => r.text()).then((t) => t.length)")
    expect(listed == 40 and all(ms < 250 and total > 0 for _q, ms, total in timed) and busy < 250,
           f"with {count} slides in 40 talks: {listed} listed, searches {timed}, {busy} ms at the busiest moment")
    print(f"  library: 3 talks: the list is {small / 1024:.1f} kB. 40 talks, {count} slides: the list is {big / 1024:.0f} kB; the page "
          f"is {stats['requests']} requests, {stats['bytes'] / 1024:.0f} kB, talks listed after {warm} ms "
          f"({cold:.0f} ms on the very first visit, when the index is built); searches take {', '.join(f'{ms} ms' for _q, ms, _total in timed)} "
          f"(up to {busy} ms while the browser that draws pictures is starting)")
    problems.extend(f"script error: {e}" for e in dict.fromkeys(s.errors))  # (problems of their own, not counted as checks)
    s.errors.clear()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
