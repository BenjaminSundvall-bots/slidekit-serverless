#!/usr/bin/env python3
"""Slide ids and a folder per slide (2026-12-01), on throw-away copies only:

- the word lists: short, plain, no word twice, no word in both lists, and fresh ids readable and unique;
- a presentation names slides by id; a slide's folder moved by hand still shows in its talk;
- a folder copied by hand (a duplicate id) is repaired on load: the newer copy gets a fresh id,
  with a notice and a commit, and the talk keeps the original;
- ./slide copy and the editor's copy give a fresh id; a new slide has one;
- an id the library does not have is a "Missing slide", in the bundle and in the editor, whose
  search links the place to a slide again;
- an element pasted from another slide brings its file (POST /api/copy-files);
- a shape's picture fill (data-picture="url(…)") is one of the slide's files: rewritten, copied, renamed, saved,
  exported and validated with them, and the page's own reading of a slide's files (rewriteFiles) finds it;
- a copy and a new slide are in the folder of their own id, a copy saying what it was copied from;
- a slide moved to another topic, and a topic moved or renamed (POST /api/move-slide, /api/move-topic), through git;
- a presentation or slide folder that is a link to another folder is not the library's: not listed,
  not repaired, and Delete, load and the slide's path refuse it, its files untouched.

usage: uv run --with playwright==1.64.1 python -B tests/ids-check.py   (without Playwright the browser part is skipped)
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-ids-check-")
os.environ["XDG_CONFIG_HOME"] = os.path.join(scratch, "config")
for key in ("GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"):
    os.environ[key] = "slide-deck check"
for key in ("GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"):
    os.environ[key] = "check@localhost"
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import ids  # noqa: E402

from fixture import expect, git  # noqa: E402  (one copy for every check)


def fresh_index():
    deck._INDEX.update(at=0.0, stamp=None)
    deck._LIBRARY.update(at=0.0, stamp=None)
    return deck.index()


def post(base, path, body):
    return fixture.post(base + path, body)[1]


def words():
    both = ids.ADJECTIVES + ids.NOUNS
    expect(len(set(ids.ADJECTIVES)) == len(ids.ADJECTIVES) and len(set(ids.NOUNS)) == len(ids.NOUNS), "a word stands twice in a list")
    expect(not set(ids.ADJECTIVES) & set(ids.NOUNS), f"words in both lists: {sorted(set(ids.ADJECTIVES) & set(ids.NOUNS))}")
    expect(all(re.fullmatch(r"[a-z]{2,7}", w) for w in both), f"words that are not short and plain: {[w for w in both if not re.fullmatch(r'[a-z]{2,7}', w)]}")
    made = set()
    for _ in range(50):
        one = ids.fresh(made)
        expect(ids.valid(one) and re.fullmatch(r"[a-z]+-[a-z]+(-\d+)?", one) and one not in made, f"a fresh id that is not new or readable: {one}")
        made.add(one)
    taken = {f"{a}-{n}" for a in ids.ADJECTIVES for n in ids.NOUNS}
    expect(re.fullmatch(r"[a-z]+-[a-z]+-\d+", ids.fresh(taken)) is not None, "with every pair taken, a number is not added")


def model(work):
    index = fresh_index()
    plain_key = "examples/plain/slide.html"
    slide_id = index["of"].get(plain_key)
    expect(bool(slide_id) and ids.valid(slide_id), "the fixture's plain slide has no id")
    with open(deck.presentation_path("check"), encoding="utf-8") as f:
        written = json.load(f)
    named = [e["slide"] for e in deck.walk(deck.tidy_outline_raw(written["outline"]))]
    expect(all(ids.valid(s) for s in named), f"the presentation file names slides by something else than ids: {named[:3]}")
    expect(slide_id in named, "the presentation file does not name the plain slide by its id")

    # Moved by hand (a file manager): the talk still shows it, from its new folder.
    os.makedirs(os.path.join(work, "slides", "moved"))
    os.rename(os.path.join(work, "slides", "examples", "plain"), os.path.join(work, "slides", "moved", "plain-by-hand"))
    fresh_index()
    files = deck.slide_files("check")
    expect("moved/plain-by-hand/slide.html" in files and plain_key not in files, f"a slide moved by hand does not resolve: {files[:4]}")
    expect(not any(s.get("missing") for s in deck.bundle("check")["slides"]), "a slide moved by hand shows as missing")
    # (Committed before it is copied: the original is the older of the two below, whatever fresh id the copy's folder
    # gets. Committed together, the two would tie and the paths' order would choose, which from 2.0 is the copy's
    # random id's.)
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "moved by hand")

    # Copied by hand: a duplicate id. The copy (newer: not in git) gets a fresh id and the folder of it (format SPEC
    # §1), with a notice; the talk keeps the original.
    deck.NOTICES.clear()
    shutil.copytree(os.path.join(work, "slides", "moved", "plain-by-hand"), os.path.join(work, "slides", "moved", "plain-copy"))
    index = fresh_index()
    copy_key = next((k for k in index["of"] if k.startswith("moved/") and k != "moved/plain-by-hand/slide.html"), "")
    copy_id = index["of"].get(copy_key)
    expect(index["of"].get("moved/plain-by-hand/slide.html") == slide_id, "the original lost its id to its copy")
    expect(bool(copy_id) and copy_id != slide_id and copy_key == f"moved/{copy_id}/slide.html",
           f"the copy made by hand kept the original's id, or is not in its new id's folder ({copy_key}, {copy_id})")
    with open(os.path.join(work, "slides", copy_key), encoding="utf-8") as f:
        expect(deck.id_in(f.read()) == copy_id, "the copy's new id is not written into its file")
    expect(any(slide_id in n["text"] and copy_id in n["text"] for n in deck.notices()), f"no notice said which id was given: {deck.notices()}")
    expect("moved/plain-by-hand/slide.html" in deck.slide_files("check"), "the talk no longer shows the original after the repair")

    # Two tracked slides with one id (a merge): the one committed later gets the fresh id, in a commit.
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "copies")
    other = os.path.join(work, "slides", copy_key)
    with open(other, encoding="utf-8") as f:
        text = f.read()
    with open(other, "w", encoding="utf-8") as f:
        f.write(deck.with_id(text, slide_id))
    git(work, "commit", "-q", "-am", "a merge brought the same id")
    before = int(git(work, "rev-list", "--count", "HEAD").strip())
    index = fresh_index()
    again = next((k for k in index["of"] if k.startswith("moved/") and k != "moved/plain-by-hand/slide.html"), "")
    expect(index["of"].get("moved/plain-by-hand/slide.html") == slide_id and index["of"].get(again) not in (None, slide_id),
           "two committed slides with one id: the older did not keep it")
    expect(int(git(work, "rev-list", "--count", "HEAD").strip()) == before + 1 and not git(work, "status", "--porcelain").strip(),
           "the repair of a committed slide is not one commit")

    # A slide without an id gets one (and the folder of it); an unknown id is a missing slide.
    os.makedirs(os.path.join(work, "slides", "moved", "no-id"))
    with open(os.path.join(work, "slides", "moved", "no-id", "slide.html"), "w", encoding="utf-8") as f:
        f.write('<div class="el el-text"><h2>No id yet</h2></div>\n')
    given = {k: i for k, i in fresh_index()["of"].items() if k.startswith("moved/") and "No id yet" in deck.read_slide(k)}
    expect(len(given) == 1 and all(ids.valid(i) for i in given.values()), f"a slide.html without an id got none: {given}")
    manifest = deck.load("check")
    manifest["outline"].insert(1, {"slide": "lost-walrus"})
    deck.save("check", manifest)
    data = deck.bundle("check", everything=True)
    lost = data["slides"][1]
    expect(lost.get("missing") == "lost-walrus" and "Missing slide" in lost["text"], f"an unknown id is not a missing slide: {lost.get('missing')!r}")
    with open(deck.presentation_path("check"), encoding="utf-8") as f:
        expect('{"slide": "lost-walrus"}' in f.read(), "saving lost the unknown id")

    # Copies get fresh ids; a new slide has one.
    # (Each in the folder of its own id, format SPEC §1; a copy says what it was copied from, §3.)
    made, _files = deck.copy_slide(slide_id)  # (by its id: from 2.0 a <topic>/<folder> is its id's, and this folder was renamed by hand)
    expect(deck.id_of(made) not in ("", slide_id) and made == f"moved/{deck.id_of(made)}/slide.html"
           and deck.copy_of(deck.read_slide(made)) == slide_id, f"./slide copy kept the original's id, or is not in its id's folder: {made}")
    made_own, _touched = deck.own_copy("check", "moved/plain-by-hand/slide.html")
    expect(deck.id_of(made_own) not in ("", slide_id) and made_own == f"moved/{deck.id_of(made_own)}/slide.html",
           f"a copy just for this talk kept the original's id, or is not in its id's folder: {made_own}")
    again = deck.copy_slide(made)[0]
    expect(deck.copy_of(deck.read_slide(again)) == slide_id, "a copy of a copy does not name the first slide")
    new_one = deck.new_slide("moved/brand-new", "Brand new")
    expect(ids.valid(deck.id_of(new_one)) and new_one == f"moved/{deck.id_of(new_one)}/slide.html" and "<h2>Brand new</h2>" in deck.read_slide(new_one),
           f"a new slide has no id, or is not in its id's folder: {new_one}")
    image = deck.copy_slide("examples/image-left")[0]
    expect(os.path.isfile(os.path.join(work, "slides", deck.folder_of(image), "robot.svg")), "a copied slide's folder lacks its picture")

    # Links to folders elsewhere (another repository's slides and presentation, the same ids): never read
    # as the library's, never written or deleted through. The id repair leaves them alone.
    elsewhere = os.path.join(os.path.dirname(work), "elsewhere")
    shutil.copytree(os.path.join(work, "presentations", "check"), os.path.join(elsewhere, "presentations", "check"))
    shutil.copytree(os.path.join(work, "slides", "moved"), os.path.join(elsewhere, "slides", "moved"))
    os.symlink(os.path.join(elsewhere, "presentations", "check"), os.path.join(work, "presentations", "linked"))
    os.symlink(os.path.join(elsewhere, "slides", "moved"), os.path.join(work, "slides", "linked"))
    theirs = {path: open(path, "rb").read() for path in glob.glob(os.path.join(elsewhere, "**", "*.*"), recursive=True) if os.path.isfile(path)}
    deck._PRES["at"] = 0.0
    index = fresh_index()
    refused = []
    for attempt in (lambda: deck.delete_talks(["linked"]), lambda: deck.load("linked"), lambda: deck.slide_path("linked/plain-by-hand/slide.html")):
        try:
            attempt()
        except deck.DeckError:
            refused.append(True)
        except OSError:
            pass  # (before the fix: Delete removed their files, then failed on the link)
    unchanged = all(os.path.isfile(p) and open(p, "rb").read() == data for p, data in theirs.items())
    expect("linked" not in deck.names() and not any(k.startswith("linked/") for k in index["of"]) and refused == [True] * 3 and unchanged
           and deck.presentation_index()["of"].get("check") and os.path.islink(os.path.join(work, "presentations", "linked")),
           f"a linked presentation or slide folder is not the library's, and nothing is written or deleted through it: refused {len(refused)} of 3, "
           f"listed {'linked' in deck.names()}, their files unchanged {unchanged}")
    os.remove(os.path.join(work, "presentations", "linked"))
    os.remove(os.path.join(work, "slides", "linked"))
    deck._PRES["at"] = 0.0
    fresh_index()
    return slide_id


PICTURE_FILL = ('<section id="{id}">\n'
                '  <div class="el el-text"><h2>Filled</h2></div>\n'
                '  <div class="el el-shape" style="position:absolute; left:100px; top:200px; width:300px; height:200px"><svg class="shape" data-shape="ellipse" data-fill="accent" data-picture="url(fill.png)" aria-hidden="true"></svg></div>\n'
                '</section>\n')


def picture_fill(work):
    """A shape's picture fill (data-picture="url(fill.png)"): its file is one of the slide's, found where the others are
    (in url(…)): the files a slide uses, a paste's rewriting, a copy and a rename carry it, a save records it, the export
    bundles it, and ./slide validate says when it is not there."""
    folder = os.path.join(work, "slides", "filled", "filled-shape")  # (its id's folder, format SPEC §1)
    os.makedirs(folder)
    with open(os.path.join(folder, "slide.html"), "w", encoding="utf-8") as f:
        f.write(PICTURE_FILL.replace("{id}", "filled-shape"))
    with open(os.path.join(folder, "fill.png"), "wb") as f:
        f.write(fixture.png(40, 20, (200, 30, 30)))
    fresh_index()
    key = "filled/filled-shape/slide.html"
    text = fixture.read(os.path.join(folder, "slide.html"))
    pasted = deck.rewrite_files(text, lambda written, file: "fill-2.png" if file == "fill.png" else None)
    expect(deck.files_of(text) == ["fill.png"] and 'data-picture="url(fill-2.png)"' in pasted,
           f"a shape's picture fill is one of the slide's files, rewritten with them: {deck.files_of(text)} {pasted!r}")
    saved = deck.save_slide(key, text, commit=False)
    expect(os.path.join(folder, "fill.png") in saved["paths"], f"a save records the picture filling a shape with the slide: {saved['paths']}")
    copied = deck.copy_slide(key)[0]
    there = os.path.join(work, "slides", deck.folder_of(copied))
    expect(os.path.isfile(os.path.join(there, "fill.png")) and 'data-picture="url(fill.png)"' in fixture.read(os.path.join(there, "slide.html")),
           f"a copied slide's folder lacks the picture filling its shape: {os.listdir(there)}")
    expect(deck.slug_of(copied) == deck.id_of(copied), f"a copy's folder is not its id: {copied}")
    copied_id = deck.id_of(copied)
    moved = deck.move_slide(copied, "elsewhere")[0]
    expect(moved == f"elsewhere/{copied_id}/slide.html" and os.path.isfile(os.path.join(work, "slides", deck.folder_of(moved), "fill.png")) and not os.path.isdir(there),
           f"a slide moved to another topic kept neither its folder's name nor its picture fill: {moved}")
    manifest = {"id": "filled-talk", "title": "Filled", "theme": {"name": "generic"}, "outline": [{"slide": "filled-shape"}]}
    deck.save("filled", manifest)
    out = os.path.join(scratch, "filled.html")
    done = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "filled", "--no-posters", "--out", out], capture_output=True, text=True,
                          env={**os.environ, "SLIDE_DECK_HOME": work})
    written = fixture.read(out).replace("\\/", "/") if os.path.isfile(out) else ""
    expect(done.returncode == 0 and re.search(r"data-picture=(\\?)\"url\(deck-file:[0-9a-f]+\)", written) and "url(fill.png)" not in written,
           f"the export bundles the picture filling a shape: {done.stderr[-400:]!r} {re.findall(r'data-picture=.{0,40}', written)[:2]}")
    import validate  # noqa: E402  (format/, on the path through deck)
    found = [i["text"] for i in validate.validate(work).items if i["file"].startswith("slides/filled/")]
    os.remove(os.path.join(work, "slides", "filled", "filled-shape", "fill.png"))
    gone = [i["text"] for i in validate.validate(work).items if i["file"].startswith("slides/filled/filled-shape") and i["level"] == "error"]
    expect(not found and any("data-picture" in t and "no such file" in t for t in gone),
           f"./slide validate takes a shape's picture fill, and says when its file is not there: {found} {gone}")
    with open(os.path.join(folder, "fill.png"), "wb") as f:
        f.write(fixture.png(40, 20, (200, 30, 30)))


def server_part(work, base):
    # A picture pasted from one slide into another: its file is copied into the target's folder.
    answer = post(base, "/api/copy-files", {"from": "examples/image-left/slide.html", "to": "examples/quote/slide.html", "files": ["robot.svg"]})
    expect(answer.get("files") == {"robot.svg": "robot.svg"} and os.path.isfile(os.path.join(work, "slides", "examples", "quote", "robot.svg")),
           f"a pasted picture's file was not copied: {answer}")
    with open(os.path.join(work, "slides", "examples", "quote", "robot.svg"), "w") as f:
        f.write("<svg xmlns='http://www.w3.org/2000/svg'/>")  # another file of that name there
    answer = post(base, "/api/copy-files", {"from": "examples/image-left/slide.html", "to": "examples/quote/slide.html", "files": ["robot.svg"]})
    expect(answer.get("files") == {"robot.svg": "robot-2.svg"}, f"a name taken by another file is not renamed: {answer}")
    # Move and rename a slide, then a topic: through git, the talk unchanged and still showing them.
    talk_before = open(deck.presentation_path("check"), encoding="utf-8").read()
    # (A slide moves to another topic only: its folder keeps its name, format SPEC §1.)
    answer = post(base, "/api/move-slide", {"slide": "examples/two-col/slide.html", "to": "layouts"})
    expect(answer.get("file") == "layouts/two-col/slide.html" and not answer.get("history"), f"move-slide: {answer}")
    expect("layouts/two-col/robot.svg" in git(work, "ls-files", "slides/layouts"), "the slide's picture did not move with it")
    expect("rename" in git(work, "show", "--stat", "-M", "--summary", "HEAD"), "the move is not a rename in git")
    answer = post(base, "/api/move-topic", {"topic": "layouts", "to": "design/layouts"})
    expect(not answer.get("error") and os.path.isfile(os.path.join(work, "slides", "design", "layouts", "two-col", "slide.html")), f"move-topic: {answer}")
    expect(open(deck.presentation_path("check"), encoding="utf-8").read() == talk_before, "moving changed the presentation file")
    fresh_index()
    expect("design/layouts/two-col/slide.html" in deck.slide_files("check"), "the talk does not show the moved slide")
    log = git(work, "log", "--follow", "--format=%s", "--", "slides/design/layouts/two-col/slide.html")
    expect("as copied" in log, f"the moved slide's history does not reach its first commit: {log!r}")


def browser_part(s):
    try:
        import playwright  # noqa: F401
    except ImportError:
        print("ids-check: no Playwright here; the browser part is skipped")
        return
    page = s.new_page(viewport=(1400, 900))
    page.goto(s.base + "/editor/?talk=check#/1")
    page.wait_for_selector(".ws-relink", timeout=15000)
    expect("lost-walrus" in page.inner_text(".ws-relink"), "the editor's missing-slide panel does not name the id")
    page.fill(".ws-relink input", "quote")
    page.wait_for_selector(".ws-relink-hit")
    page.click(".ws-relink-hit")
    page.wait_for_function("() => !document.querySelector('.ws-relink')", timeout=15000)
    with open(deck.presentation_path("check"), encoding="utf-8") as f:
        text = f.read()
    expect("lost-walrus" not in text and deck.id_of("examples/quote/slide.html") in text, "relinking did not write the chosen slide's id")
    # The editor reads a slide's files as deck.py does: a shape's picture fill among them (an element pasted brings it).
    named = page.evaluate("""() => { const found = []; window.SlideDeck.rewriteFiles('<svg class="shape" data-picture="url(fill.png)"></svg>',
      (v) => { if (window.SlideDeck.ownFile(v)) found.push(v); return null; }); return found; }""")
    expect(named == ["fill.png"], f"the editor does not find the picture filling a shape among the slide's files: {named}")
    # The viewer shows a missing slide too, as a slide that says so.
    manifest = deck.load("check")
    manifest["outline"].insert(0, {"slide": "gone-heron"})
    deck.save("check", manifest)
    page.goto(s.base + "/presentations/check/?thumb=1")
    page.wait_for_selector("html.deck-ready")
    expect("Missing slide" in page.inner_text(".reveal .slides"), "the viewer does not show a missing slide")
    expect(page.evaluate("() => !document.querySelector('.reveal .slides section[id]')"), "a slide's id reached the page as an id attribute")


def copied_by_hand_2():
    """In a 2.x library a folder copied by hand (the same id, another folder) is repaired into the folder of its fresh id:
    the original keeps its id and folder; the copy's id and folder change together, in one commit git sees as a rename."""
    work = os.path.join(scratch, "two")
    shutil.copytree(os.path.join(deck.ROOT, "format", "examples", "library-2.0"), work)
    fixture.start(work)
    shutil.copytree(os.path.join(work, "slides", "things", "quiet-otter"), os.path.join(work, "slides", "things", "quiet-otter copy"))
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "a folder copied by hand")
    home, deck.HOME = deck.HOME, work
    try:
        index = fresh_index()
        copy = next((k for k, i in index["of"].items() if k.startswith("things/") and k != "things/quiet-otter/slide.html" and "graph.svg" in os.listdir(os.path.join(work, "slides", os.path.dirname(k)))), "")
        summary = git(work, "show", "--summary", "-M", "--format=%s", "HEAD")
        expect(index["of"].get("things/quiet-otter/slide.html") == "quiet-otter" and copy == f"things/{index['of'].get(copy)}/slide.html"
               and not os.path.exists(os.path.join(work, "slides", "things", "quiet-otter copy"))
               and os.path.isfile(os.path.join(work, "slides", os.path.dirname(copy), "graph.svg")) and "ids repaired" in summary and "rename" in summary
               and not git(work, "status", "--porcelain").strip(),
               f"a folder copied by hand in a 2.x library: the copy is {copy}, the commit {summary[:300]!r}, left {git(work, 'status', '--porcelain')!r}")
        import validate  # noqa: PLC0415 (format/, on the path through deck)
        expect(not validate.validate(work).errors, f"the repaired 2.x library is not valid: {validate.validate(work).errors[:2]}")
    finally:
        deck.HOME = home
        fresh_index()


def main():
    words()
    copied_by_hand_2()

    def setup(work):
        fixture.start(work)
        model(work)
        picture_fill(work)
        git(work, "add", "-A")
        git(work, "commit", "-q", "-m", "state for the server part")

    s = fixture.session(browser=False, commit=False, validate=False, setup=setup)  # (it makes duplicate ids and old forms on purpose)
    server_part(s.work, s.base)
    browser_part(s)
    code = fixture.report()
    shutil.rmtree(scratch, ignore_errors=True)  # (the settings' folder named before deck was read)
    return code


if __name__ == "__main__":
    sys.exit(main())
