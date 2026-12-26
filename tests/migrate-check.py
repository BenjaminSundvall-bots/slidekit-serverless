#!/usr/bin/env python3
"""./slide migrate (scripts/migrate.py, docs/PLAN-0.5.md step 3), without a browser, on throw-away copies only:

- format 1's example library (tests/format1/library, kept since the switch made the tool's examples,
  tests/library and format/examples/library 2.0) and tests/twins: every slide migrates or is listed with its line and why; ./slide validate at 2.0 finds nothing wrong
  but in the listed ones; a second run changes nothing; every <pre>'s text and every comment is as it was;
  --dry-run leaves the library byte for byte and writes the whole diff where it is told;
- the pure function on strings, one small case a type: what moves onto the wrapper and what stays inside (id,
  step, place, a heading's box look, a picture's crop, a shape's look, a table's cell padding, a table's and a
  heading's size, colour and font), a text box, a
  group and a contents list in place, a plain <div> of text, a display formula alone (a text), a blockquote as the rules map it, a
  slide link, a multi-line thing with its lines one step in, a step's <div class="fragment"> taken apart with the
  click order kept (and every step numbered when it would not be), a 2.0 slide byte for byte, a slide that does
  not parse and one holding what is no thing listed and left as they were;
- a library's own CSS: one case per rule (styles, places, both split, `*`, an area, a group, a list `:is(h1, h2)`,
  the first thing if it is a heading `:first-child`) and the could-not list (:last-child and the other counts,
  :first-child where a slide's first thing becomes a thing in place, +, a class not the format's), with file and line;
- a library: formatVersion 2.0 last, nothing written while a slide is listed (unless --allow-listed), one commit
  "The slides in format 2.0 (./slide migrate)" in a library with history; refusals in plain words for changes not
  in the history and for an editor's open entry of a running server, nothing written; ./slide migrate --help.

usage: python3 -B tests/migrate-check.py
"""
import contextlib
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import migrate  # noqa: E402
from fixture import expect  # noqa: E402

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate  # noqa: E402

FORMS = {f["match"]: f["type"] for f in reversed(validate.THINGS["format-1"]["list"] + validate.THINGS["bare"]["list"]) if not f.get("if-holds")}
FORMAT1 = os.path.join(deck.ROOT, "tests", "format1", "library")  # format 1's example library, kept to migrate (goes with migrate.py)


def run(*argv):
    """./slide migrate's main, its output kept: (exit code, what it printed)."""
    out = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        code = migrate.main(list(argv))
    return code, out.getvalue()


def files(folder):
    """Every file of a folder (but .git) by its path: the hash of what it holds."""
    found = {}
    for top, dirs, names in os.walk(folder):
        dirs[:] = [d for d in dirs if d != ".git"]
        for name in names:
            path = os.path.join(top, name)
            with open(path, "rb") as f:
                found[os.path.relpath(path, folder)] = hashlib.sha1(f.read()).hexdigest()
    return found


def kept_parts(text):
    """What the migration never touches: each <pre>'s text and each comment. (A <pre>'s own attributes may move: a
    step's class="fragment" goes to its wrapper.)"""
    return re.findall(r"(?s)<pre\b[^>]*>(.*?)</pre>", re.sub(r"(?s)<!--.*?-->", "", text)), re.findall(r"(?s)<!--.*?-->", text)


def one(html):
    """A slide of one thing (or a few), migrated: (text, notes, listed)."""
    done = migrate.rewrite(f'<section id="a-b">\n{html}\n</section>\n')
    return done.text, done.notes, done.listed


def body(text):
    return text.split("\n", 1)[1].rsplit("\n</section>", 1)[0]


def libraries(scratch):
    # (The tool's examples, tests/library and format/examples/library are in format 2.0 since the switch, migrated by
    # this command; format 1's example library is kept as tests/format1/library, and tests/twins is format 1 too.)
    example = os.path.join(scratch, "format1-library")
    shutil.copytree(FORMAT1, example)
    twins = os.path.join(scratch, "twins")
    shutil.copytree(os.path.join(deck.ROOT, "tests", "twins"), twins)
    for name, place in (("tests/format1/library", example), ("tests/twins", twins)):
        whole(scratch, name, place)


def whole(scratch, name, place):
    before = files(place)
    texts = {p: open(p, encoding="utf-8").read() for p in migrate.slide_files(place)}
    target = os.path.join(scratch, os.path.basename(place) + ".diff")
    code, said = run("--library", place, "--dry-run", "--diff", target)
    expect(files(place) == before, f"{name}: --dry-run changed the library")
    expect(os.path.isfile(target) and "+++ b/slides/" in open(target, encoding="utf-8").read(), f"{name}: --dry-run wrote no diff to {target}: {said[-300:]}")
    expect("slides:" in said.split("\n")[1] or " slides: " in said, f"{name}: the report has no count of slides: {said[:300]}")
    code, said = run("--library", place, "--allow-listed")
    found = migrate.plan(place)
    listed = [p for p, _o, r in found["slides"] if r.listed]
    # (Each slide's folder is its id now: its text before, by its new path.)
    was = {deck.id_in(old): path for path, old in texts.items()}
    now = {path: was.get(deck.id_in(open(path, encoding="utf-8").read())) for path in migrate.slide_files(place)}
    expect(all(os.path.basename(os.path.dirname(p)) == deck.id_in(open(p, encoding="utf-8").read()) for p in now) and all(now.values()) and len(now) == len(texts),
           f"{name}: a slide's folder is not its id after the run: {[os.path.relpath(p, place) for p in now if os.path.basename(os.path.dirname(p)) != deck.id_in(open(p, encoding='utf-8').read())][:3]}")
    for path, _old, r in found["slides"]:
        if r.listed:
            expect(r.notes and all(re.match(r"line \d+: .+; left as it is$", n) for n in r.notes), f"{name}: {path} listed without a line and a reason: {r.notes}")
            unnamed = re.sub(r' data-(?:name|copy-of)="[^"]*"', "", open(path, encoding="utf-8").read(), count=2)
            expect(unnamed == texts.get(now.get(path), ""), f"{name}: the listed {path} was changed")
    for path, old_path in now.items():
        new = open(path, encoding="utf-8").read()
        expect(kept_parts(new) == kept_parts(texts.get(old_path, "")), f"{name}: a <pre> or a comment of {os.path.relpath(path, place)} changed")
    again = files(place)
    code2, said2 = run("--library", place, "--allow-listed")
    expect(files(place) == again, f"{name}: a second run changed something: {said2[:300]}")
    if not os.path.isfile(os.path.join(place, "library.json")):
        with open(os.path.join(place, "library.json"), "w", encoding="utf-8") as f:
            json.dump({"formatVersion": migrate.NEWEST}, f)
    result = validate.validate(place)
    wrong = [f for f in result.errors if os.path.join(place, f["file"]) not in listed]
    expect(not wrong, f"{name}: ./slide validate at 2.0 is not clean for the migrated slides: {wrong[:3]}")
    expect(json.load(open(os.path.join(place, "library.json")))["formatVersion"] == migrate.NEWEST, f"{name}: formatVersion is not {migrate.NEWEST}")
    if name == "tests/format1/library":
        expect("layouts/banner.json:30: " in said and "could not rewrite" not in said, f"{name}: the banner layout's first heading not rewritten: {said[-600:]}")


def strings():
    # Text: a heading, its id, step and box look on the wrapper; its formatting class stays on it.
    text, _n, listed = one('  <h2 id="t1" class="fragment tone-accent" data-fill="panel" data-fragment-index="2">Hi</h2>')
    expect(not listed and body(text) == '  <div class="el el-text fragment" id="t1" data-fill="panel" data-fragment-index="2"><h2 class="tone-accent">Hi</h2></div>',
           f"a heading's id, step and look onto its wrapper: {body(text)!r}")
    # A paragraph placed by hand: its place moves, its colour stays.
    text, _n, _l = one('  <p class="size-l" style="position:absolute; left:80px; top:490px; width:1120px; color:#ff0000">Words</p>')
    expect(body(text) == '  <div class="el el-text" style="position:absolute; left:80px; top:490px; width:1120px"><p class="size-l" style="color:#ff0000">Words</p></div>',
           f"a paragraph's place onto its wrapper, its colour inside: {body(text)!r}")
    # A picture: its corners, shadow and size onto the wrapper; its crop and file inside.
    text, _n, _l = one('  <img src="a.png" alt="A" data-radius="0" style="width:300px; object-view-box:inset(10% 0 0 0)" data-hidden>')
    expect(body(text) == '  <div class="el el-picture" data-radius="0" data-hidden style="width:300px"><img src="a.png" alt="A" style="object-view-box:inset(10% 0 0 0)"></div>',
           f"a picture's look and size on the wrapper, its crop inside: {body(text)!r}")
    # A shape keeps its look on its <svg>; its name and lock go to the wrapper. A line is told apart by its kind.
    text, _n, _l = one('  <svg class="shape" data-shape="rect" data-fill="accent" data-name="Box" data-locked style="position:absolute; left:1px; top:2px; width:3px; height:4px"></svg>\n'
                       '  <svg class="shape" data-shape="arrow-line" data-stroke="text" style="position:absolute; left:1px; top:2px; width:3px; height:2px"></svg>')
    expect(body(text) == '  <div class="el el-shape" data-name="Box" data-locked style="position:absolute; left:1px; top:2px; width:3px; height:4px"><svg class="shape" data-shape="rect" data-fill="accent"></svg></div>\n'
                         '  <div class="el el-line" style="position:absolute; left:1px; top:2px; width:3px; height:2px"><svg class="shape" data-shape="arrow-line" data-stroke="text"></svg></div>',
           f"a shape's look stays on its svg, a line is el-line: {body(text)!r}")
    # A table: its cell padding inside, its lines one step in.
    text, _n, _l = one('  <table class="deck-table" style="--cell-pad: 4px; width:600px">\n    <tr><td>1</td></tr>\n  </table>')
    expect(body(text) == '  <div class="el el-table" style="width:600px">\n    <table class="deck-table" style="--cell-pad: 4px">\n      <tr><td>1</td></tr>\n    </table>\n  </div>',
           f"a table of several lines: the wrapper's lines around it, one step in, its padding inside: {body(text)!r}")
    # Formatting stays on a table and a heading (on the wrapper a size would multiply with their own em: 0.85em, 1.6em).
    text, _n, _l = one('  <table class="deck-table size-s tone-muted" data-fill="panel"><tr><td>1</td></tr></table>\n  <h3 class="size-xl font-serif tone-accent">H</h3>')
    expect(body(text) == '  <div class="el el-table" data-fill="panel"><table class="deck-table size-s tone-muted"><tr><td>1</td></tr></table></div>\n'
                         '  <div class="el el-text"><h3 class="size-xl font-serif tone-accent">H</h3></div>',
           f"a table's and a heading's size, colour and font inside, the look on the wrapper: {body(text)!r}")
    # Code: the lines inside <pre> as they were.
    text, _n, _l = one('  <pre><code class="language-python">\nx = 1\n  y = 2\n</code></pre>')
    expect(body(text) == '  <div class="el el-code">\n    <pre><code class="language-python">\nx = 1\n  y = 2\n</code></pre>\n  </div>', f"code's lines untouched: {body(text)!r}")
    # In place: a text box, a group (its members wrapped), a contents list, a plain div of text.
    text, _n, _l = one('  <div class="text-box fragment" data-valign="middle">\n    <p>a</p>\n    <p>b</p>\n  </div>')
    expect(body(text) == '  <div class="el el-text fragment" data-valign="middle">\n    <p>a</p>\n    <p>b</p>\n  </div>', f"a text box renamed in place: {body(text)!r}")
    text, _n, _l = one('  <div class="group" style="position:absolute; left:10px; top:10px; width:100px; height:50px">\n'
                       '    <svg class="shape" data-shape="rect" style="position:absolute; left:0px; top:0px; width:100px; height:50px"></svg>\n'
                       '    <p style="position:absolute; left:0px; top:20px; width:100px">x</p>\n  </div>')
    expect(body(text) == '  <div class="el el-group" style="position:absolute; left:10px; top:10px; width:100px; height:50px">\n'
                         '    <div class="el el-shape" style="position:absolute; left:0px; top:0px; width:100px; height:50px"><svg class="shape" data-shape="rect"></svg></div>\n'
                         '    <div class="el el-text" style="position:absolute; left:0px; top:20px; width:100px"><p>x</p></div>\n  </div>',
           f"a group renamed in place, its members wrapped: {body(text)!r}")
    text, _n, _l = one('  <div data-contents="current"></div>\n  <div style="position:absolute; left:1px; top:1px; width:9px">\n    <p>a</p>\n    <p>b</p>\n  </div>')
    expect(body(text) == '  <div class="el el-contents" data-contents="current"></div>\n  <div class="el el-text" style="position:absolute; left:1px; top:1px; width:9px">\n    <p>a</p>\n    <p>b</p>\n  </div>',
           f"a contents list and a plain div of text, in place: {body(text)!r}")
    # A display formula alone (a text: there is no equation thing, 2026-12-10), a blockquote as the rules map it, a slide link as a picture, a video.
    text, _n, _l = one('  <p>\\[ E = mc^2 \\]</p>\n  <blockquote><p>q</p></blockquote>\n  <figure class="slide-link" data-embed="x"><img src="t.png" alt=""></figure>\n  <youtube-video src="https://youtu.be/x"></youtube-video>')
    expect(body(text) == f'  <div class="el el-text"><p>\\[ E = mc^2 \\]</p></div>\n  <div class="el el-{FORMS["blockquote"]}"><blockquote><p>q</p></blockquote></div>\n'
                         '  <div class="el el-picture"><figure class="slide-link" data-embed="x"><img src="t.png" alt=""></figure></div>\n'
                         '  <div class="el el-video"><youtube-video src="https://youtu.be/x"></youtube-video></div>',
           f"an equation, a blockquote, a slide link and a video: {body(text)!r}")
    # In an area, with a comment kept, and the named area its number.
    text, _n, _l = one('  <div data-area="title">\n    <!-- the title -->\n    <h2>T</h2>\n  </div>')
    expect(body(text) == '  <div data-area="1">\n    <!-- the title -->\n    <div class="el el-text"><h2>T</h2></div>\n  </div>', f"a thing in an area: {body(text)!r}")
    # A step's div: the step on each thing, one click, the order kept.
    hook = ('  <div class="fragment">\n    <svg class="shape" data-shape="rect" style="position:absolute; left:1px; top:1px; width:9px; height:9px"></svg>\n'
            '    <p style="position:absolute; left:1px; top:20px; width:9px">x</p>\n  </div>\n  <p class="fragment" style="position:absolute; left:1px; top:40px; width:9px">y</p>')
    text, notes, _l = one(hook)
    expect(body(text) == '  <div class="el el-shape fragment" data-fragment-index="0" style="position:absolute; left:1px; top:1px; width:9px; height:9px"><svg class="shape" data-shape="rect"></svg></div>\n'
                         '  <div class="el el-text fragment" data-fragment-index="0" style="position:absolute; left:1px; top:20px; width:9px"><p>x</p></div>\n'
                         '  <div class="el el-text fragment" style="position:absolute; left:1px; top:40px; width:9px"><p>y</p></div>',
           f"a step's div taken apart, its two things on one click before the next: {body(text)!r}")
    expect(notes and "step" in notes[0], f"the step's div taken apart is not said: {notes}")
    expect(steps(text) == [2, 1], f"the clicks after: {steps(text)}")
    # A step before the div: every step numbered so that the div's things still come second.
    later = '  <p class="fragment" style="position:absolute; left:1px; top:0px; width:9px">first</p>\n' + hook.split("\n  <p class")[0]
    text, _n, _l = one(later)
    expect('<div class="el el-text fragment" data-fragment-index="0"' in text and text.count('data-fragment-index="1"') == 2,
           f"a step before the div: every step numbered, the div's things second: {body(text)!r}")
    # 2.0 already: byte for byte; a second run: nothing.
    two = '<section id="a-b">\n  <div class="el el-text"><p>x</p></div>\n  <div class="el el-group">\n    <div class="el el-text"><p>y</p></div>\n  </div>\n</section>\n'
    expect(migrate.slide(two) == (two, []), "a 2.0 slide was changed")
    for case in (hook, later, '  <ul>\n    <li class="fragment">a</li>\n  </ul>'):
        first = one(case)[0]
        expect(migrate.slide(first) == (first, []), f"a second run changed a slide: {first!r}")
    # Listed, left as they were: one that does not parse, one holding what is no thing.
    # A text box 2.0 would draw otherwise: of one element (drawn as that element alone), or starting the slide with a
    # heading (its title). Listed; the boxes of one element that draw the same are migrated.
    hand = 'style="position:absolute; left:1px; top:1px; width:90px"'
    for html, words in ((f'  <h2>T</h2>\n  <div class="text-box" {hand}>\n    <p>a</p>\n  </div>', "placed by hand"),
                        (f'  <h2>T</h2>\n  <div class="text-box" data-fill="panel" {hand}>\n    <ul><li>a</li></ul>\n  </div>', "placed by hand"),
                        ('  <h2>T</h2>\n  <div data-area="body" style="left:1px; top:1px; width:90px; height:90px">\n    <div class="text-box">\n      <ul><li>a</li></ul>\n    </div>\n    <p>b</p>\n  </div>', "area with a box"),
                        ('  <h2>T</h2>\n  <div class="text-box">\n    <blockquote>a</blockquote>\n  </div>', "quote"),
                        ('  <h2>T</h2>\n  <div class="text-box" data-fill="accent">\n    <h3>a</h3>\n  </div>', "look"),
                        ('  <h2>T</h2>\n  <div class="text-box">\n    <h3>a</h3>\n  </div>\n  <p>b</p>', "space under the heading"),
                        ('  <div class="text-box">\n    <h2>a</h2>\n    <p>b</p>\n  </div>', "title"),
                        (f'  <div class="text-box" {hand}>\n    <h1>a</h1>\n    <p>b</p>\n  </div>', "title")):
        text, notes, listed = one(html)
        expect(listed and any(words in n for n in notes), f"{html!r} not listed for {words!r}: {notes}")
    for html in (f'  <h2>T</h2>\n  <div class="text-box" data-pad="m" {hand}>\n    <p>a</p>\n  </div>',
                 '  <h2>T</h2>\n  <div class="text-box" data-valign="middle" style="position:absolute; left:1px; top:1px; width:90px; height:90px">\n    <ul><li>a</li></ul>\n  </div>',
                 '  <h2>T</h2>\n  <div class="text-box">\n    <p>a</p>\n  </div>\n  <p>b</p>', f'  <h2>T</h2>\n  <div class="text-box" {hand}>\n    <h3>a</h3>\n  </div>',
                 '  <h2>T</h2>\n  <div data-area="body" style="left:1px; top:1px; width:90px; height:50px">\n    <div class="text-box">\n      <p>a</p>\n    </div>\n  </div>',
                 '  <h2>T</h2>\n  <p>b</p>\n  <div class="text-box">\n    <h3>a</h3>\n  </div>',
                 '  <div data-area="title">\n    <h2>T</h2>\n  </div>\n  <div class="text-box">\n    <h3>a</h3>\n    <p>b</p>\n  </div>'):
        text, notes, listed = one(html)
        expect(not listed and 'class="el el-text"' in text, f"{html!r} listed, though 2.0 draws it the same: {notes}")
    for html, words in (('  <p>open\n  <div class="text-box">', "not closed"), ('  <hr>', "no thing the migration knows"), ('  words alone', "outside any element")):
        text, notes, listed = one(html)
        expect(listed and body(text) == html and any(words in n for n in notes) and all(n.startswith("line ") for n in notes), f"{html!r} not listed with its line and why: {notes}")


def steps(text):
    """The clicks of a slide, as reveal.js counts them: [how many things each shows]."""
    tree = migrate.tree_of(text)
    shown = [n for n in migrate.walk(tree.top[0]) if "fragment" in migrate.classes(n)]
    return [len(g) for g in migrate.reveal_order([(id(n), migrate.index_of(n)) for n in shown])]


def css(scratch):
    case = {
        ".a .slide-body > p { color: red; }": ".a .slide-body > .el > p { color: red; }",
        ".a .slide-body > img { max-height: 60%; }": ".a .slide-body > .el:has(> img) { max-height: 60%; }",
        ".a .slide-body > ul { grid-column: 2; color: red; }": ".a .slide-body > .el:has(> ul) { grid-column: 2; }\n.a .slide-body > .el > ul { color: red; }",
        ".a .slide-body > * { min-width: 0; }": ".a .slide-body > .el { min-width: 0; }",
        '[data-area="title"] > h2, .deck-header { margin: 0; }': '[data-area="title"] > .el > h2, .deck-header { margin: 0; }',
        ".slide-body > .group > svg.shape { opacity: .5; }": ".slide-body > .el-group > .el > svg.shape { opacity: .5; }",
        ".slide-body > .deck-footnotes { right: 4px; }": ".slide-body > .deck-footnotes { right: 4px; }",
        "@media print {\n  .slide-body > table { width: 100%; }\n}": "@media print {\n  .slide-body > .el:has(> table) { width: 100%; }\n}",
        # A list of things; the first thing if it is a heading (format/examples' banner layout): its wrapper first, it first in it.
        ".slide-body > :is(h1, h2) { color: red; }": ".slide-body > .el > :is(h1, h2) { color: red; }",
        ".s .slide-body > :is(h1, h2):first-child { background: red; margin: -64px -64px 32px; }":
            ".s .slide-body > .el:first-child > :is(h1, h2):first-child { background: red; margin: -64px -64px 32px; }",
        ".slide-body > h2:first-child { order: -1; color: red; }": ".slide-body > .el:first-child:has(> h2:first-child) { order: -1; }\n.slide-body > .el:first-child > h2:first-child { color: red; }",
        ".slide-body > h2:first-child::after { content: ''; }": ".slide-body > .el:first-child > h2:first-child::after { content: ''; }",
    }
    for old, new in case.items():
        made, _done, could = migrate.rewrite_css(old, "x.css")
        expect(made == new and not could, f"the CSS {old!r} is rewritten {made!r}, not {new!r}")
    for old, words in ((".slide-body > h2:last-child { color: red; }", ":last-child"), (".slide-body > p:nth-child(2) { color: red; }", ":nth-child"),
                       (".slide-body > h2:not(:first-child) { color: red; }", ":first-child"), (".slide-body > :is(h2, .mine) { color: red; }", "cannot be told"),
                       (".slide-body > p + p { margin: 0; }", "+ or ~"),
                       (".slide-body > .mine { color: red; }", "not the format's"), (".slide-body > .text-box { color: red; }", "every text")):
        made, _done, could = migrate.rewrite_css(old, "x.css")
        expect(made == old and could and words in could[0][2], f"{old!r} not on the could-not list for {words!r}: {could}")
    # :first-child is not rewritten where a slide's first thing becomes a thing in place: what it holds would be matched.
    made, _done, could = migrate.rewrite_css(".slide-body > h2:first-child { color: red; }", "x.css", first_child="a text box stands first")
    expect(could and "stands first" in could[0][2], f":first-child rewritten though a slide's first thing is a text box: {could}")
    risky = ('<section id="a-b">\n  <div class="text-box">\n    <p>x</p>\n    <p>y</p>\n  </div>\n</section>\n')
    expect("stands first" in (migrate.first_child_risk([("t/slide.html", risky, migrate.rewrite(risky))]) or ""), "a text box first not seen as a risk for :first-child")
    safe = ('<section id="a-b">\n  <div data-area="title">\n    <h2>T</h2>\n  </div>\n  <div class="text-box">\n    <p>x</p>\n  </div>\n</section>\n')
    expect(migrate.first_child_risk([("t/slide.html", safe, migrate.rewrite(safe))]) is None, "a bare heading first seen as a risk for :first-child")
    # A library's theme and layout, with file and line.
    library = os.path.join(scratch, "css-library")
    for folder in ("slides", "presentations", "themes/mine", "layouts"):
        os.makedirs(os.path.join(library, folder))
    with open(os.path.join(library, "themes", "mine", "theme.css"), "w", encoding="utf-8") as f:
        f.write("/* mine */\n.reveal .slide-body > p { color: red; }\n.reveal .slide-body > h2:last-child { color: blue; }\n")
    with open(os.path.join(library, "layouts", "mine.json"), "w", encoding="utf-8") as f:
        f.write(json.dumps({"name": "mine", "slots": [], "css": [".reveal section.mine .slide-body > img {", "  width: 50%;", "}"]}, indent=2) + "\n")
    with open(os.path.join(library, "library.json"), "w", encoding="utf-8") as f:
        f.write('{\n  "formatVersion": "1.0-draft"\n}\n')
    outside = os.path.join(scratch, "outside", "slide.html")
    os.makedirs(os.path.dirname(outside))
    with open(outside, "w", encoding="utf-8") as f:
        f.write('<section id="o-p">\n  <p>x</p>\n</section>\n')
    expect(migrate.find_slide(library, outside) is None, "a slide outside the library was taken as one of it")
    code, said = run("--library", library)
    expect(code == 0 and "themes/mine/theme.css:3: .reveal .slide-body > h2:last-child  (" in said and "themes/mine/theme.css:2: .reveal .slide-body > p" in said,
           f"the theme's rewrite and could-not list with file and line: {said}")
    expect(json.load(open(os.path.join(library, "layouts", "mine.json")))["css"][0] == ".reveal section.mine .slide-body > .el:has(> img) {", "the layout's css not rewritten")
    expect("layouts/mine.json:" in said, f"the layout's rule not said with its file and line: {said}")
    expect(json.load(open(os.path.join(library, "library.json")))["formatVersion"] == migrate.NEWEST, "formatVersion not set")


def library_runs(scratch):
    """A library with history: listed slides hold everything back, the refusals, one commit."""
    work = os.path.join(scratch, "history")
    shutil.copytree(FORMAT1, work)
    bad = os.path.join(work, "slides", "basics", "bullets", "slide.html")
    with open(bad, encoding="utf-8") as f:
        good = f.read()
    with open(bad, "w", encoding="utf-8") as f:
        f.write(good.replace("</section>", "  <hr>\n</section>"))
    # What the folders said: a slide with neither heading nor words, named by its folder; a copy beside its original
    # (bullets-2); a presentation naming a slide by its folder, by hand.
    bare = os.path.join(work, "slides", "basics", "kinetic-energy")
    os.makedirs(bare)
    with open(os.path.join(bare, "slide.html"), "w", encoding="utf-8") as f:
        f.write('<section id="sunny-brook">\n  <img src="https://example.org/a.png" alt="" style="position:absolute; left:0; top:0; width:200px; height:100px">\n</section>\n')
    bullets_id = deck.id_in(good)
    shutil.copytree(os.path.dirname(bad), os.path.join(work, "slides", "basics", "bullets-2"))
    with open(os.path.join(work, "slides", "basics", "bullets-2", "slide.html"), "w", encoding="utf-8") as f:
        f.write(deck.with_id(good, "spare-pebble").replace("</ul>", "  <li>One more, in the copy</li>\n</ul>", 1))
    talk = next(iter(migrate.glob_presentations(work)))
    with open(talk, encoding="utf-8") as f:
        talk_text = f.read()
    with open(talk, "w", encoding="utf-8") as f:
        f.write(talk_text.replace(f'"slide": "{bullets_id}"', '"slide": "basics/bullets"', 1))
    expect('"slide": "basics/bullets"' in open(talk, encoding="utf-8").read(), f"the check could not name a slide by its folder in {talk}")
    fixture.start(work)
    head = fixture.git(work, "rev-parse", "HEAD").strip()
    before = files(work)
    code, said = run("--library", work)
    expect(code == 1 and files(work) == before and "slides/basics/bullets/slide.html:" in said and "--allow-listed" in said,
           f"a library with a listed slide: nothing written, the slide named, --allow-listed offered: {said}")
    with open(bad, "w", encoding="utf-8") as f:
        f.write(good)
    code, said = run("--library", work)
    expect(code == 1 and "not in its history yet" in said and "Save version" in said and files(work) == {**before, os.path.relpath(bad, work): files(work)[os.path.relpath(bad, work)]},
           f"a change not in the history is refused in plain words: {said}")
    fixture.git(work, "commit", "-qam", "fixed")
    cache = os.path.join(work, ".cache")
    os.makedirs(cache)
    with open(os.path.join(cache, f"entries-{os.getpid()}.json"), "w", encoding="utf-8") as f:
        json.dump({"e1": {"paths": [os.path.join(work, "slides", "basics", "opening", "slide.html")]}}, f)
    with open(os.path.join(work, ".git", "info", "exclude"), "a", encoding="utf-8") as f:
        f.write(".cache/\n")
    code, said = run("--library", work)
    expect(code == 1 and "an editor is changing slides/basics/opening/slide.html" in said, f"an editor's open entry is refused in plain words: {said}")
    shutil.rmtree(cache)
    code, said = run("--library", work)
    subject = fixture.git(work, "log", "-1", "--format=%s").strip()
    count = fixture.git(work, "rev-list", "--count", f"{head}..HEAD").strip()
    # (Two: the folders' renames alone, so git follows each slide's history through them, then the texts.)
    before_last = fixture.git(work, "log", "-1", "--skip=1", "--format=%s").strip()
    expect(code == 0 and subject == migrate.COMMIT and before_last == migrate.MOVES and count == "3",
           f"the folders' commit, then the migration's, in the library's history: {code} {before_last!r} {subject!r} {count} commits after the copy; {said}")
    expect(not fixture.git(work, "status", "--porcelain").strip(), "the run left changes out of its commit")
    expect(json.load(open(os.path.join(work, "library.json")))["formatVersion"] == migrate.NEWEST, "formatVersion not 2.0 after the run")
    # The folders: each its id, in that one commit as renames; what they said kept; a second run changes nothing.
    named = open(os.path.join(work, "slides", "basics", "sunny-brook", "slide.html"), encoding="utf-8").read() if os.path.isdir(os.path.join(work, "slides", "basics", "sunny-brook")) else ""
    expect(named.startswith('<section id="sunny-brook" data-name="Kinetic energy">'), f"a slide its folder named has not its folder's words as its name: {named[:120]!r}")
    copy = open(os.path.join(work, "slides", "basics", "spare-pebble", "slide.html"), encoding="utf-8").read() if os.path.isdir(os.path.join(work, "slides", "basics", "spare-pebble")) else ""
    expect(f'data-copy-of="{bullets_id}"' in copy and "data-name" not in copy, f"a copy's suffix is not recorded as data-copy-of, or a slide with a heading was named: {copy[:160]!r}")
    original = open(os.path.join(work, "slides", "basics", bullets_id, "slide.html"), encoding="utf-8").read()
    expect("data-name" not in original and "data-copy-of" not in original, f"the original got a name or a copy's mark: {original[:160]!r}")
    expect(f'"slide": "{bullets_id}"' in open(talk, encoding="utf-8").read() and "basics/bullets" not in open(talk, encoding="utf-8").read(),
           "the presentation still names a slide by its old folder")
    summary = fixture.git(work, "show", "--summary", "-M", "--format=", "HEAD~1")
    expect(f"rename slides/basics/{{bullets => {bullets_id}}}/slide.html (100%)" in summary, f"the folders' moves are not renames in their commit: {summary[:400]}")
    followed = fixture.git(work, "log", "--follow", "--format=%s", "--", f"slides/basics/{bullets_id}/slide.html")
    expect("fixed" in followed, f"the moved slide's history does not go on through the move: {followed!r}")
    settled = files(work)
    code, said = run("--library", work)
    expect(code == 0 and files(work) == settled and "every slide is in format" in said, f"a second run changed something: {said[-300:]}")
    # One slide by name: only it; the CSS and the version are left alone.
    single = os.path.join(scratch, "single")
    shutil.copytree(FORMAT1, single)
    version = open(os.path.join(single, "library.json"), encoding="utf-8").read()
    code, said = run("--library", single, "basics/bullets")
    changed = [k for k, v in files(single).items() if v != files(FORMAT1).get(k)]
    expect(code == 0 and changed == [os.path.join("slides", "basics", "bullets", "slide.html")] and open(os.path.join(single, "library.json"), encoding="utf-8").read() == version,
           f"one slide by name: only it is written: {changed} {said}")
    shown = subprocess.run([os.path.join(deck.ROOT, "slide"), "migrate", "--help"], capture_output=True, text=True)
    expect(shown.returncode == 0 and "removed after Slide as a Page" in shown.stdout and "--dry-run" in shown.stdout, f"./slide migrate --help: {shown.stdout[-300:]}")
    listed = subprocess.run([os.path.join(deck.ROOT, "slide"), "--help"], capture_output=True, text=True).stdout
    expect("./slide migrate" in listed, "./slide --help does not list migrate")


def main():
    scratch = tempfile.mkdtemp(prefix="slide-deck-migrate-check-")
    try:
        strings()
        css(scratch)
        libraries(scratch)
        library_runs(scratch)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
