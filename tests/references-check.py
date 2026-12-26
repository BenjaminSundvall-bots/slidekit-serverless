#!/usr/bin/env python3
"""References and citations (0.2, core 8), in the model and in a browser:

- references.bib read, a presentation's own over the library's; cited keys in order; the bundle
  carries only what is cited, and the References slides (split, alphabetical or by appearance);
  the editor's bundle has none; describe() counts them as the bundle does (the presenter's strip);
- adding BibTeX: deduplicated by key and DOI, a clashing key made free; a DOI looked up (stubbed);
- drawn: author-year and numeric citations with a page, a missing key as key?, footnotes with
  "+N more", a picture credit, the References slide filled; show footnotes / slide / none;
- Read shows the full references with the slide's text; an exported file draws them offline.

usage: uv run --with playwright==1.64.1 python -B tests/references-check.py
"""
import os
import re
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import references  # noqa: E402

from fixture import expect  # noqa: E402  (one copy for every check)

BIB = r"""@article{shannon1948,
  author = {Shannon, Claude E.},
  title = {A Mathematical Theory of Communication},
  journal = {Bell System Technical Journal},
  year = {1948}, volume = {27}, number = {3}, pages = {379--423},
  doi = {10.1002/j.1538-7305.1948.tb01338.x}
}
@book{knuth1984, author = {Donald E. Knuth}, title = {The {\TeX}book}, publisher = {Addison-Wesley}, year = {1984}}
@inproceedings{lamport1978, author = {Lamport, Leslie}, title = {Time, Clocks}, booktitle = {CACM}, year = {1978}}
@misc{aalto2020, author = {Aalto, A. and Berg, B. and Ceder, C.}, title = {Three of us}, year = {2020}}
@misc{photo, author = {{Example Photos}}, title = {A robot}, year = {2026}, note = {CC BY 4.0}}
"""


def cite_into(slide_file, html):
    path = deck.slide_path(slide_file)
    with open(path, encoding="utf-8") as f:
        text = f.read()
    at = text.rfind("</section>")
    with open(path, "w", encoding="utf-8") as f:
        f.write(text[:at] + "  " + html + "\n" + text[at:])


def set_refs(**given):
    made = deck.load("check")
    made["references"] = given
    deck.save("check", made)


def main():
    shown = a = b = None

    def setup(work):
        nonlocal shown, a, b
        deck.HOME = work
        deck._INDEX["at"] = deck._PRES["at"] = 0.0
        with open(os.path.join(work, "references.bib"), "w", encoding="utf-8") as f:
            f.write(BIB)
        shown = deck.bundle("check")["slides"]
        a, b = shown[2], shown[3]
        cite_into(a["file"], '<div class="el el-text"><p>Measured <cite data-ref="shannon1948" data-page="379"></cite>, typeset <cite data-ref="knuth1984, lamport1978"></cite>, '
                             'counted <cite data-ref="aalto2020"></cite> and lost <cite data-ref="nobody2000"></cite>.</p></div>')
        # (format 2.0: the place on the picture's wrapper, the credit on the <img> it holds)
        cite_into(b["file"], '<div class="el el-picture" style="position:absolute; left:10px; top:10px; width:40px; height:40px"><img src="https://example.org/r.png" alt="" data-ref="photo"></div>\n'
                             '  <div class="el el-text"><p>Again <cite data-ref="lamport1978"></cite></p></div>')
    # The checks' stand-in for the web (references.fetch), known to the server too: it is set before the server starts.
    stub = tempfile.mkdtemp(prefix="slide-deck-references-stub-")
    os.environ["SLIDE_DECK_REFERENCE_STUB"] = stub
    opened = os.path.join(stub, "opened.txt")  # (and for the system's editor: the path it would open is written here, prefs.open_file)
    os.environ["SLIDE_DECK_OPENER"] = opened
    s = fixture.session(setup=setup, viewport=(1400, 900))
    work, scratch, page = s.work, s.scratch, s.page

    # ---- the model
    data = deck.bundle("check")
    refs = data["references"]
    expect(refs and refs["cited"][:5] == ["shannon1948", "knuth1984", "lamport1978", "aalto2020", "nobody2000"], f"cited in order: {refs and refs['cited']}")
    expect(refs and refs["missing"] == ["nobody2000"] and "photo" in refs["entries"], f"missing and entries: {refs and refs['missing']}")
    expect(refs and refs["entries"]["knuth1984"]["title"] == "The TeXbook", f"plain text: {refs and refs['entries']['knuth1984']['title']}")
    made = [s for s in data["slides"] if s.get("generated")]
    expect(len(made) == 1 and data["slides"][-1].get("generated") == "references" and data["order"][-1] == "" and len(data["order"]) == len(data["slides"]),
           f"one References slide at the end: {[s['file'] for s in made]}")
    expect(len(deck.describe("check")["slides"]) == len(data["slides"]) and len(deck.describe("check", everything=True)["slides"]) == len(deck.bundle("check", everything=True)["slides"]),
           "describe() counts the References slide as the bundle does")
    expect(not any(s.get("generated") for s in deck.bundle("check", everything=True, generated=False)["slides"]), "the editor's bundle has a References slide")
    last = len(data["slides"])
    expect(deck.bundle("check", only=last)["slides"][0].get("generated") == "references", "a picture of the last place is not the References slide")
    set_refs(order="alphabetical")
    expect(deck.bundle("check")["references"]["order"] == ["aalto2020", "photo", "knuth1984", "lamport1978", "shannon1948"],
           f"alphabetical (Example Photos under E): {deck.bundle('check')['references']['order']}")
    set_refs(show="footnotes")
    expect(not any(s.get("generated") for s in deck.bundle("check")["slides"]), "show footnotes still makes a References slide")
    references.PER_SLIDE = 2
    set_refs(show="slide")
    made = [s for s in deck.bundle("check")["slides"] if s.get("generated")]
    expect(len(made) == 3 and "(2/3)" in made[1]["text"] and made[1]["id"] == "references-2", f"split over slides: {[s['id'] for s in made]}")
    references.PER_SLIDE = 6

    # ---- adding entries
    added = references.add("@article{shannon1948, title={Another}, doi={https://doi.org/10.1002/J.1538-7305.1948.TB01338.X}}")
    expect(added["added"] == [] and added["existing"] == ["shannon1948"], f"a DOI already there: {added}")
    added = references.add("@book{knuth1984, title={A different book}, year={1990}}")
    expect(added["added"] == ["knuth1984b"], f"a clashing key: {added}")
    added = references.add("@book{knuth1984, author = {Donald E. Knuth}, title = {The {\\TeX}book}, publisher = {Addison-Wesley}, year = {1984}}")
    expect(added["existing"] == ["knuth1984"], f"the same entry again: {added}")
    with open(os.path.join(stub, "https_doi.org_10.1145_359545.359563"), "w", encoding="utf-8") as f:
        f.write("@article{Lamport_1978, title={Time, clocks, and the ordering of events}, volume={21}, DOI={10.1145/359545.359563}, journal={Communications of the ACM}, author={Lamport, Leslie}, year={1978}, pages={558–565} }")
    found = references.look_up("https://doi.org/10.1145/359545.359563")
    expect(found["key"] == "lamport1978" and "journal = {Communications of the ACM}" in found["bibtex"], f"a DOI looked up: {found}")
    try:
        references.look_up("10.9999/nothing")
        expect(False, "an unknown DOI gave an entry")
    except deck.DeckError as e:
        expect("nothing found" in str(e), f"an unknown DOI says: {e}")
    set_refs()

    # ---- drawn
    out = os.path.join(scratch, "check.html")
    made = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "check", "--out", out, "--no-copy", "--no-posters", "--no-pdf-backup", "--force", "--no-thumbs"],
                          env={**os.environ, "SLIDE_DECK_HOME": work}, capture_output=True, text=True)
    expect(made.returncode == 0, f"the export failed: {made.stderr[-300:]}")
    base = s.base + "/"
    at_a = [s["file"] for s in data["slides"]].index(a["file"])
    at_b = [s["file"] for s in data["slides"]].index(b["file"])

    def open_at(url, n):
        page.goto("about:blank")
        page.goto(url + f"#/{n}")
        page.wait_for_selector("html.deck-ready")
        page.wait_for_timeout(200)

    cites = lambda n: page.evaluate("(n) => [...document.querySelectorAll('.slides > section')[n].querySelectorAll('.slide-body > .el > p cite')].map(c => c.textContent)", n)  # noqa: E731
    foot = lambda n: page.evaluate("(n) => [...document.querySelectorAll('.slides > section')[n].querySelectorAll('.deck-footnotes p')].map(p => p.textContent)", n)  # noqa: E731
    listed = "() => [...document.querySelectorAll('.references-list li')].map(li => li.textContent)"
    open_at(f"{base}presentations/check/?single", at_a)
    got = cites(at_a)
    expect(got[:4] == ["(Shannon, 1948, p. 379)", "(Knuth, 1984; Lamport, 1978)", "(Aalto et al., 2020)", "(nobody2000?)"], f"author-year citations: {got}")
    notes = foot(at_a)
    expect(len(notes) == 4 and notes[0].startswith("Shannon, C. E. (1948). A Mathematical Theory") and notes[3] == "+2 more, see References", f"footnotes: {notes}")
    credit = foot(at_b)
    expect(any("A robot" in t and "CC BY 4.0" in t for t in credit) and any(t.startswith("Lamport, L. (1978)") for t in credit), f"a picture credit and its footnote: {credit}")
    if fixture.ARGS.shots:  # pictures to look at, into that folder
        s.shot("citing")
        page.evaluate(f"Reveal.slide({len(data['slides']) - 1})")
        page.wait_for_timeout(400)
        s.shot("references-slide")
    items = page.evaluate(listed)
    expect(len(items) == 5 and items[0].startswith("Shannon") and "https://doi.org/10.1002" in items[0], f"the References slide: {items}")
    set_refs(style="numeric", show="slide")
    open_at(f"{base}presentations/check/?single", at_a)
    got = cites(at_a)
    expect(got[:4] == ["[1, p. 379]", "[2, 3]", "[4]", "[nobody2000?]"], f"numeric citations: {got}")
    expect(foot(at_a) == [], f"show slide still has footnotes: {foot(at_a)}")
    set_refs(show="none")
    open_at(f"{base}presentations/check/?single", at_a)
    expect(foot(at_a) == [] and page.evaluate(listed) == [], "show none still shows references")
    expect(foot(at_b) != [], "show none hides the picture credit too")
    set_refs()
    # Read: the slide's text, with its references.
    page.goto("about:blank")
    page.goto(f"{base}presentations/check/?read#/{at_a}")
    page.wait_for_selector("html.deck-ready .st-notes")
    page.wait_for_timeout(300)
    expect(page.evaluate(f"document.querySelectorAll('.slides > section')[{at_a}].querySelectorAll('aside.lecture-notes .deck-notes-references p').length") == 5,
           "Read has no full references with the slide's text")
    # The editor: no References slide among the slides it edits, citations drawn.
    page.goto(f"{base}editor/?talk=check&slide={a['file']}")
    page.wait_for_selector("html.deck-ready.editing")
    expect(not page.evaluate("window.SlideDeck.deck.slides.some((s) => s.generated)"), "the editor has the References slide")
    text = lambda: page.evaluate("window.SlideEditor.internal.text()")  # noqa: E731
    # A library with no references yet: one short line, and the field's grey words do not say the same again.
    bib = os.path.join(work, "references.bib")
    os.rename(bib, bib + ".away")
    page.evaluate("window.SlideCite.open(window.SlideEditor.host)")
    page.wait_for_selector(".cite-dialog .cite-query")
    empty = [page.locator(".cite-said").inner_text(), page.get_attribute(".cite-query", "placeholder")]
    expect(empty == ["No references yet. Paste a DOI, link or BibTeX above.", "Paste here"], f"the popup with no references: {empty}")
    s.shot("cite-empty")
    page.keyboard.press("Escape")
    os.rename(bib + ".away", bib)
    # Insert → Reference… with nothing chosen: a search, Enter cites on a line of its own.
    page.keyboard.press("Escape")
    page.keyboard.press("Alt+n")
    expect(page.locator(".tb-menu button, [role=menu] button", has_text="Reference…").count() >= 1, "Insert has no Reference…")
    page.locator(".tb-menu button, [role=menu] button", has_text="Reference…").first.click()
    page.wait_for_selector(".cite-dialog .cite-query")
    # The references on file under the field: the newest in references.bib first, each with authors, year and title.
    rows = "[...document.querySelectorAll('.cite-results li')].map((li) => [...li.children].map((c) => c.textContent))"
    listed_now = page.evaluate(rows)
    expect(listed_now[0] == ["knuth1984b", "1990", "A different book"] and ["Aalto et al.", "2020", "Three of us"] in listed_now and listed_now[-1][0] == "Shannon",
           f"the list, the last added first, authors, year and title in each row: {listed_now}")
    expect(page.locator(".cite-page").is_hidden(), "the Page field shows before any reference is chosen")
    s.shot("cite-list")
    page.keyboard.press("ArrowDown")
    second = page.locator(".cite-results li.on b").inner_text()
    page.keyboard.press("ArrowUp")
    expect(second == listed_now[1][0] and page.locator(".cite-results li.on b").inner_text() == "knuth1984b", f"the arrows move through the list: {second}")
    page.keyboard.type("lamp")
    expect(page.locator(".cite-results li.on b").inner_text() == "Lamport" and page.locator(".cite-results li").count() == 1,
           f"typing filters the list: {page.locator('.cite-results li').all_inner_texts()[:2]}")
    # Enter picks it: the card shows it, with one main button, Cite; Enter again cites it.
    card = lambda: [[line for line in page.locator(".cite-preview").inner_text().split("\n") if line.strip()], page.locator(".cite-dialog .edit-done:visible").all_inner_texts()]  # noqa: E731
    page.keyboard.press("Enter")
    page.wait_for_selector(".cite-preview:not([hidden])")
    expect(card() == [["Time, Clocks", "Leslie Lamport · 1978", "CACM · In your references"], ["Cite"]] and page.locator(".cite-results").is_hidden()
           and page.locator(".cite-preview details").count() == 0, f"one on file, chosen: its card and Cite: {card()}")
    expect(page.locator(".cite-page").is_visible() and page.evaluate("document.activeElement.className") == "cite-page",
           "once a reference is chosen the Page field shows, the keys in it")
    s.shot("cite-chosen")
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    expect('<p class="small"><cite data-ref="lamport1978"></cite></p>' in text(), "the citation on a line of its own is not in the file's text")
    drawn = page.evaluate("[...document.querySelectorAll('.reveal .present cite.deck-cite')].map((c) => c.textContent)")
    expect("(Lamport, 1978)" in drawn, f"the new citation drawn: {drawn}")
    # BibTeX pasted: added to references.bib and cited (the paragraph chosen: at its end).
    page.evaluate("window.SlideCite.open(window.SlideEditor.host)")
    page.wait_for_selector(".cite-dialog .cite-query")
    expect(page.evaluate(rows)[0][0] == "Lamport", f"the reference cited last is first in the list: {page.evaluate(rows)[:2]}")
    # A DOI pasted: looked up by itself (the checks' stand-in for doi.org), shown in the card with its BibTeX behind Details.
    page.fill(".cite-query", "10.1145/359545.359563")
    page.wait_for_selector(".cite-preview .cite-preview-title")
    got = card()
    expect(got == [["Time, clocks, and the ordering of events", "Leslie Lamport · 1978", "Communications of the ACM · Found at doi.org", "Details"], ["Add and cite"]]
           and not page.evaluate("document.querySelector('.cite-preview details').open") and "@article{lamport1978," in page.input_value(".cite-preview .cite-source", timeout=1000),
           f"a pasted DOI's card: title, authors, year, where it was found, Add and cite, the BibTeX folded away: {got}")
    expect(page.locator(".cite-page").is_visible(), "the Page field does not show with a reference found")
    s.shot("cite-preview")
    # What goes wrong is said in the card, in plain words, and there is nothing to add.
    page.fill(".cite-query", "10.9999/nothing")
    page.wait_for_selector(".cite-preview.bad")
    got = card()
    expect(got == [["The DOI could not be looked up", "Nothing found for the DOI 10.9999/nothing: check that all of it was pasted."], []] and page.locator(".cite-page").is_hidden(),
           f"a DOI that is not found, and no Page field for it: {got}")
    s.shot("cite-not-found")
    page.fill(".cite-query", "https://example.org/nothing-here")
    page.wait_for_function("(document.querySelector('.cite-preview.bad b') || {}).textContent === 'The page could not be read'")
    page.fill(".cite-query", "@article{broken")
    page.wait_for_function("(document.querySelector('.cite-preview.bad b') || {}).textContent === 'This BibTeX could not be read'")
    # Write one by hand… is a small link: it opens the card on a template, Details unfolded, the keys in it.
    link = page.locator(".cite-dialog button.cite-link", has_text="Write one by hand…")
    look = link.evaluate("(b) => { const s = getComputedStyle(b); return [s.backgroundColor, s.borderTopWidth, s.textDecorationLine, parseFloat(s.fontSize) < 14]; }")
    expect(look == ["rgba(0, 0, 0, 0)", "0px", "underline", True], f"Write one by hand… looks like a small link: {look}")
    link.click()
    hand = page.evaluate("[document.querySelector('.cite-preview details').open, document.activeElement.className, document.activeElement.value.slice(0, 16)]")
    expect(hand == [True, "cite-source", "@article{key2026"] and card()[1] == ["Add and cite"], f"Write one by hand…: a template to fill in, Add and cite: {hand} {card()}")
    s.shot("cite-by-hand")
    # BibTeX pasted: its card, then Enter adds and cites it.
    page.fill(".cite-query", "@article{new2025, author = {Nyberg, Nils}, title = {Fresh}, journal = {J}, year = {2025}}")
    page.wait_for_selector(".cite-preview .cite-preview-title")
    expect(card() == [["Fresh", "Nils Nyberg · 2025", "J · From the BibTeX you pasted", "Details"], ["Add and cite"]], f"pasted BibTeX's card: {card()}")
    page.keyboard.press("Enter")
    page.wait_for_timeout(600)
    with open(os.path.join(work, "references.bib"), encoding="utf-8") as f:
        expect("@article{new2025" in f.read(), "pasted BibTeX is not in references.bib")
    expect('data-ref="new2025"' in text(), "the pasted entry is not cited"
           + (": " + repr(page.locator(".cite-said").all_inner_texts()) if page.locator(".cite-dialog").count() else ""))
    page.evaluate("document.querySelectorAll('.cite-dialog').forEach((d) => d.remove())")  # (one left open by a failure above)
    # Typing: at the cursor, and the text typed around it kept.
    para = page.locator(".reveal .present .slide-body > .el > p", has_text="Measured").first
    para.dblclick()
    page.wait_for_timeout(300)
    page.keyboard.press("End")
    page.keyboard.type(" Typed")
    page.evaluate("window.SlideCite.open(window.SlideEditor.host)")
    page.wait_for_selector(".cite-dialog .cite-query")
    page.keyboard.type("knuth")
    page.locator(".cite-results li.on").click()
    page.fill(".cite-page", "7")
    page.locator(".cite-dialog .edit-done").click()
    page.wait_for_timeout(300)
    page.keyboard.type("after")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    expect(' Typed <cite data-ref="knuth1984" data-page="7"></cite>' in text() and "after" in text(), f"typed with a citation: {text()}")
    # Hovering a citation: its reference, with Edit entry.
    page.locator(".reveal .present cite.deck-cite", has_text="Shannon").first.hover()
    page.wait_for_selector(".cite-card", timeout=3000)
    expect("Edit entry" in page.locator(".cite-card").inner_text() and "Mathematical Theory" in page.locator(".cite-card").inner_text(), "the hover card")
    # Tools → Manage references…: every reference with the slides that cite it, a search, Edit entry, Delete, the file itself.
    page.mouse.move(5, 5)
    page.keyboard.press("Escape")
    page.click('.mb-title[data-menu="Tools"]')
    page.locator(".tb-menu button, [role=menu] button", has_text="Manage references…").first.click()
    page.wait_for_selector(".cite-manage .cite-manage-list li")
    cited = lambda key: page.locator(f".cite-manage-list li[data-key='{key}'] small").inner_text()  # noqa: E731
    expect(re.match(r"^Cited on 2 slides: .+, .+$", cited("lamport1978")) and re.match(r"^Cited on 1 slide: .+$", cited("photo")) and cited("knuth1984b") == "Not cited on any slide",
           f"each reference says where it is cited: {cited('lamport1978')!r} {cited('photo')!r} {cited('knuth1984b')!r}")
    expect("new2025" in text() and cited("new2025").startswith("Cited on 1 slide"), f"a reference cited a moment ago is counted: in the slide's text {'new2025' in text()}, said {cited('new2025')!r}")
    s.shot("references-manage")
    page.fill(".cite-manage .cite-query", "three of")
    expect(page.evaluate("[...document.querySelectorAll('.cite-manage-list li')].map((li) => li.dataset.key)") == ["aalto2020"], "the search of Manage references")
    page.locator(".cite-manage-list li[data-key='aalto2020'] button", has_text="Edit entry").click()
    page.wait_for_selector(".cite-dialog:not(.cite-manage) textarea.cite-source")
    expect("@misc{aalto2020" in page.input_value(".cite-dialog:not(.cite-manage) textarea.cite-source"), "Edit entry opens the entry's BibTeX")
    page.keyboard.press("Escape")
    expect(page.locator(".cite-dialog").count() == 1 and page.locator(".cite-manage").count() == 1, "Esc in Edit entry closed more than it")
    page.fill(".cite-manage .cite-query", "")
    # Delete: the one delete warning, naming the slides that cite it; one that no slide cites goes with plain Delete.
    page.locator(".cite-manage-list li[data-key='lamport1978'] .cite-delete").click()
    page.wait_for_selector("dialog.core-ask[open]")
    warned = page.locator("dialog.core-ask").inner_text()
    expect("Cited on 2 slides:" in warned and "lamport1978?" in warned and page.locator("dialog.core-ask .dw-users li").count() == 2
           and page.locator("dialog.core-ask button.danger").inner_text() == "Delete everywhere", f"the delete warning names the slides that cite it: {warned!r}")
    s.shot("references-delete-warning")
    page.keyboard.press("Escape")
    page.locator(".cite-manage-list li[data-key='knuth1984b'] .cite-delete").click()
    page.wait_for_selector("dialog.core-ask[open]")
    expect("No slide cites it." in page.locator("dialog.core-ask").inner_text() and page.locator("dialog.core-ask button.danger").inner_text() == "Delete", "the warning for a reference no slide cites")
    page.locator("dialog.core-ask button.danger").click()
    page.wait_for_function("!document.querySelector(\".cite-manage-list li[data-key='knuth1984b']\")")
    with open(bib, encoding="utf-8") as f:
        left = f.read()
    expect("knuth1984b" not in left and "@inproceedings{lamport1978" in left and "@book{knuth1984," in left, "Delete takes that entry out of references.bib and no other")
    # Open references.bib…: the server opens the file (here the stub); its path is in the tooltip.
    link = page.locator(".cite-manage button.cite-link", has_text="Open references.bib…")
    link.click()
    page.wait_for_function("document.querySelector('.cite-manage .cite-said').textContent.includes('is open in your editor')")
    with open(opened, encoding="utf-8") as f:
        expect(f.read().splitlines() == [bib] and bib in link.get_attribute("title"), "Open references.bib… opens the library's file, its path in the tooltip")
    page.locator(".cite-manage .edit-done").click()
    # The same from the Cite popup's link.
    page.evaluate("window.SlideCite.open(window.SlideEditor.host)")
    page.locator(".cite-dialog button.cite-link", has_text="Manage references…").click()
    page.wait_for_selector(".cite-manage .cite-manage-list li")
    expect(page.locator(".cite-dialog").count() == 1, "the Cite popup's link opens Manage references in its place")
    page.keyboard.press("Escape")
    # The exported file, offline.
    page.goto("about:blank")
    page.goto(f"file://{out}?single#/{at_a}")
    page.wait_for_selector("html.deck-ready")
    page.wait_for_timeout(300)
    expect(cites(at_a)[0] == "(Shannon, 1948, p. 379)" and len(page.evaluate(listed)) == 5, f"the export: {cites(at_a)} {page.evaluate(listed)}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
