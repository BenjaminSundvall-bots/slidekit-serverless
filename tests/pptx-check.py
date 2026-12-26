#!/usr/bin/env python3
"""./slide import on PowerPoint files the check writes itself (tests/pptx_samples.py: a master, five layouts, a theme,
six slides, notes, sections, two pictures; a second file of tables, shapes, media and clicks; a file of text boxes only with a
logo and footer on each slide; one with PowerPoint's equations, an online video and a sound with the slide), into a library made with ./slide library init in a temporary folder:
the slides, their order and ids, the layouts chosen, the text and its look, list levels, the pictures byte for byte,
a box placed by hand within a pixel, notes, sections, hidden, the report, the format clean, one commit; a second
import beside the first touching nothing of it (these with --plain); by default (and with --theme) one theme and layouts made from the file, what its master draws on each slide named From the slide master (with --plain no layouts, and no colours or sizes in a theme);
and each refusal. Plain Python, no browser.

usage: pptx-check.py [FOLDER]   (the temporary folder is made in FOLDER when given)
"""
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-pptx-check-", dir=sys.argv[1] if len(sys.argv) > 1 else None)
ENV = {**os.environ, "XDG_CONFIG_HOME": os.path.join(scratch, "config"), "XDG_DATA_HOME": os.path.join(scratch, "data"),
       "GIT_AUTHOR_NAME": "slide-deck check", "GIT_COMMITTER_NAME": "slide-deck check",
       "GIT_AUTHOR_EMAIL": "check@localhost", "GIT_COMMITTER_EMAIL": "check@localhost"}
os.environ.update({k: ENV[k] for k in ("XDG_CONFIG_HOME", "XDG_DATA_HOME")})
os.environ.pop("SLIDE_DECK_HOME", None)
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect, git, read  # noqa: E402

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import validate  # noqa: E402

import convert_samples  # noqa: E402  (tests/convert/'s files, as other apps write them)
import pptx_samples as samples  # noqa: E402  (the files themselves, shared with roundtrip-check and import-draw-check)
from pptx_samples import AUDIO, BLUE, RED, VIDEO, pptx, rels  # noqa: E402

if deck.APP not in sys.path:
    sys.path.insert(0, deck.APP)
from convert import pptx_in  # noqa: E402  (its contrast ratio)


def run(*arguments, home=None):
    env = {**ENV, **({"SLIDE_DECK_HOME": home} if home else {})}
    return subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), *arguments], capture_output=True, text=True, env=env)


IMPORT = ("import sys; sys.path[:0] = [sys.argv[4], sys.argv[5]]; import convert; "
          "convert.import_file(sys.argv[1], sys.argv[2], look=sys.argv[3] == '1')")


def imported(path, name, look, home):
    """An import with the file's look said outright (convert.import_file's look), whatever ./slide import's default."""
    env = {**ENV, "SLIDE_DECK_HOME": home}
    return subprocess.run([sys.executable, "-B", "-c", IMPORT, path, name, "1" if look else "0", deck.APP, paths.BACKEND],
                          capture_output=True, text=True, env=env)


def in_order(lib, name):
    """The folders of an imported presentation's slides, in its order: each is slides/<name>/<the slide's id> (format SPEC §1)."""
    path = os.path.join(lib, "presentations", name, "presentation.json")
    if not os.path.isfile(path):
        return []
    flat = lambda items: [i for item in items for i in (flat(item["items"]) if "items" in item else [item])]  # noqa: E731
    return [os.path.join(lib, "slides", name, item["slide"]) for item in flat(json.load(open(path, encoding="utf-8"))["outline"])]


def tree_of(folder):
    """{path: bytes} of every file under a folder."""
    out = {}
    for where, _, files in os.walk(folder):
        for f in files:
            with open(os.path.join(where, f), "rb") as handle:
                out[os.path.relpath(os.path.join(where, f), folder)] = handle.read()
    return out


def embedded_fonts(lib):
    """Export: a font PowerPoint does not come with put inside the file as PowerPoint embeds fonts (an Embedded OpenType
    part, application/x-fontdata, named in p:embeddedFontLst), from the library's .ttf; one whose licence is Restricted
    (fsType 2) not, and said; LibreOffice draws the text in the font inside, which this computer does not have."""
    katex = os.path.join(deck.vendor_dir(), "katex", "dist", "fonts")
    if not os.path.isfile(os.path.join(katex, "KaTeX_Main-Regular.ttf")):
        print("  (not here: KaTeX's fonts, so fonts inside a PowerPoint file are not tried)")
        return
    os.makedirs(os.path.join(lib, "fonts"), exist_ok=True)
    with open(os.path.join(katex, "KaTeX_Main-Regular.ttf"), "rb") as f:
        font = f.read()
    with open(os.path.join(lib, "fonts", "KaTeX_Main-Regular.ttf"), "wb") as f:
        f.write(font)
    with open(os.path.join(katex, "KaTeX_Size1-Regular.ttf"), "rb") as f:
        locked = bytearray(f.read())
    for k in range(struct.unpack_from(">H", locked, 4)[0]):  # (its OS/2 fsType made Restricted, 2)
        tag, _sum, offset, _size = struct.unpack_from(">4sIII", locked, 12 + 16 * k)
        if tag == b"OS/2":
            struct.pack_into(">H", locked, offset + 8, 0x0002)
    with open(os.path.join(lib, "fonts", "KaTeX_Size1-Regular.ttf"), "wb") as f:
        f.write(locked)
    git(lib, "add", "fonts")
    git(lib, "-c", "user.name=slide-deck check", "-c", "user.email=check@localhost", "commit", "-q", "-m", "fonts")
    source = os.path.join(scratch, "Lettered.pptx")
    samples.lettered(source, fonts=("KaTeX_Size1", "KaTeX_Main"))
    done = run("import", source, "--plain", home=lib)  # (plain, as the other imports here before the file's own look)
    out = os.path.join(scratch, "lettered-out.pptx")
    made = run("export", "lettered", "--pptx", "--no-browser", "--out", out, home=lib)
    expect(done.returncode == 0 and made.returncode == 0 and os.path.isfile(out), f"export of a talk in the library's fonts: {done.stderr[-300:]} {made.stdout[-300:]} {made.stderr[-300:]}")
    if not os.path.isfile(out):
        return
    with zipfile.ZipFile(out) as z:
        pres, links, types = (z.read(n).decode() for n in ("ppt/presentation.xml", "ppt/_rels/presentation.xml.rels", "[Content_Types].xml"))
        parts = {n: z.read(n) for n in z.namelist() if n.startswith("ppt/fonts/")}
    listed = re.search(r'<p:notesSz [^>]*/><p:embeddedFontLst><p:embeddedFont><p:font typeface="KaTeX_Main" pitchFamily="\d+" charset="0"/><p:regular r:id="(rId\d+)"/>'
                       r"</p:embeddedFont></p:embeddedFontLst>", pres)
    target = re.search(f'Id="{listed[1]}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="([^"]+)"', links) if listed else None
    expect(listed and target and 'embedTrueTypeFonts="1"' in pres and list(parts) == ["ppt/" + target[1]] and target[1].endswith(".fntdata")
           and f'PartName="/ppt/{target[1]}" ContentType="application/x-fontdata"' in types and "KaTeX_Size1" not in pres,
           f"KaTeX_Main inside, named in p:embeddedFontLst after notesSz, its part related and typed; the Restricted one not: {pres[-500:]} {list(parts)}")
    eot = next(iter(parts.values()), b"\0" * 40)
    size, data, version, flags = struct.unpack_from("<4I", eot, 0)
    weight, fs_type, magic = struct.unpack_from("<IHH", eot, 28)
    expect(size == len(eot) and data == len(font) and eot[-len(font):] == font and version == 0x00020001 and flags == 0 and magic == 0x504C and weight == 400
           and "KaTeX_Main".encode("utf-16-le") in eot[:size - data], f"the part is an Embedded OpenType file, uncompressed, the whole font after its header: {size} {data} {version:#x} {flags} {magic:#x}")
    report = read(out + ".txt")
    expect(report.count("The font KaTeX_Main, which PowerPoint does not come with, is put inside the file as PowerPoint embeds fonts") == 1
           and "Of KaTeX_Main, only the regular face is inside the file" in report
           and "The font KaTeX_Size1, which PowerPoint does not come with, is not put inside the file: its licence does not allow it" in report,
           f"the notice says which font is inside, which faces, and the Restricted one left out: {report}")
    back = run("import", out, "--as", "Lettered back", "--plain", home=lib)
    said = read(os.path.join(lib, "presentations", "lettered-back", "import-report.md")) if back.returncode == 0 else back.stderr
    expect("The file carries KaTeX_Main inside it (PowerPoint's embedded fonts); they are not taken out" in said,
           f"imported back, the fonts inside the file are named, not taken out: {said[-400:]}")
    office, fonts_of = shutil.which("soffice") or shutil.which("libreoffice"), shutil.which("pdffonts")
    if office and fonts_of:
        subprocess.run([office, "--headless", "--convert-to", "pdf", "--outdir", scratch, out], env={**ENV, "HOME": scratch}, capture_output=True, timeout=180)
        pdf = out[:-5] + ".pdf"
        used = subprocess.run([fonts_of, pdf], capture_output=True, text=True).stdout if os.path.isfile(pdf) else ""
        expect("KaTeX_Main" in used, f"LibreOffice draws the text in the font inside the file (installed nowhere here): {used}")
    else:
        print("  (not here: soffice and pdffonts, so LibreOffice drawing the font inside the file is not tried)")


def named_title(lib):
    """A slide's name (docs/PLAN-0.5.md, a slide's name, point 6): exported, a slide with no heading has its name as a
    title placeholder off the slide, above it (PowerPoint's "Add Hidden Slide Title": screen readers and the slide list
    read it), never hidden="1"; a slide with a heading has that as its title and nothing more. Imported back, the
    title off the slide is the slide's name (data-name on its section) and nothing on it; the heading stands for the other."""
    for folder, text in (("where-we-stand", '<section id="where-we-stand" data-name="Where we stand">\n  <div class="el el-text" style="position:absolute; left:100px; top:200px; width:600px"><p>No heading here</p></div>\n</section>\n'),
                         ("with-heading", '<section id="with-heading">\n  <div class="el el-text"><h2>A heading</h2></div>\n  <div class="el el-text"><p>Words</p></div>\n</section>\n')):
        os.makedirs(os.path.join(lib, "slides", "named", folder))
        with open(os.path.join(lib, "slides", "named", folder, "slide.html"), "w", encoding="utf-8") as f:
            f.write(text)
    deck.HOME = lib
    deck.save("named", {"title": "Named", "outline": [{"slide": "where-we-stand"}, {"slide": "with-heading"}]})
    git(lib, "add", "-A")
    git(lib, "-c", "user.name=slide-deck check", "-c", "user.email=check@localhost", "commit", "-q", "-m", "named")
    out = os.path.join(scratch, "named.pptx")
    made = run("export", "named", "--pptx", "--no-browser", "--out", out, home=lib)
    parts = []
    if os.path.isfile(out):
        with zipfile.ZipFile(out) as z:
            parts = [z.read(f"ppt/slides/slide{n}.xml").decode("utf-8") for n in (1, 2)]
    first, second = parts or ("", "")
    title = re.search(r'<p:sp><p:nvSpPr><p:cNvPr id="\d+" name="Title \d+"/>.*?<p:ph type="title"/>.*?<a:off x="(-?\d+)" y="(-?\d+)"/><a:ext cx="(\d+)" cy="(\d+)"/>.*?<a:t>([^<]*)</a:t>', first)
    expect(made.returncode == 0 and title is not None and int(title[2]) + int(title[4]) <= 0 and title[5] == "Where we stand" and 'hidden="1"' not in first,
           f"a slide without a heading: its name a title placeholder above the slide, not hidden: {made.stderr[-300:]} {first[:900]}")
    expect(second.count('<p:ph type="title"/>') == 1 and "<a:t>A heading</a:t>" in second, f"a slide with a heading: that its title, and no other: {second[:900]}")
    done = run("import", out, "--as", "Named back", "--plain", home=lib)
    back = [read(os.path.join(lib, "slides", "named-back", f, "slide.html")) for f in sorted(os.listdir(os.path.join(lib, "slides", "named-back")))] if done.returncode == 0 else []
    named = [t for t in back if "No heading here" in t]
    headed = [t for t in back if "A heading" in t]
    expect(len(named) == 1 and 'data-name="Where we stand"' in named[0] and named[0].count("Where we stand") == 1 and "<h2" not in named[0],
           f"imported back: the title off the slide its name, nothing on it: {done.stderr[-300:]} {named}")
    expect(len(headed) == 1 and "data-name" not in headed[0].split(">")[0], f"imported back: a slide whose heading names it has no name of its own: {headed}")


def main():
    lib = os.path.join(scratch, "library")
    made = run("library", "init", lib)
    expect(made.returncode == 0, f"library init: {made.stderr[-300:]}")
    source = os.path.join(scratch, "Robot fights.pptx")
    pptx(source)
    before = int(git(lib, "rev-list", "--count", "HEAD").strip() or 0)
    done = run("import", source, "--plain", home=lib)
    # (Three lines, and one more naming the fonts that are not here: fonts.get_for_import.)
    expect(done.returncode == 0 and len([l for l in done.stdout.strip().splitlines() if not l.startswith("fonts not available here:")]) == 3, f"./slide import: {done.returncode} {done.stdout!r} {done.stderr[-400:]!r}")
    name = "robot-fights"
    talk = json.load(open(os.path.join(lib, "presentations", name, "presentation.json"), encoding="utf-8"))
    slides = {}
    for folder in os.listdir(os.path.join(lib, "slides", name)):
        text = read(os.path.join(lib, "slides", name, folder, "slide.html"))
        slides[re.search(r'<section id="([^"]+)"', text).group(1)] = (folder, text)
    order = [item["slide"] for s in talk["outline"] for item in s.get("items", [s])]
    expect(talk["title"] == "Robot fights" and len(order) == 6 and len(set(order)) == 6 and all(deck.ids.valid(i) for i in order) and set(order) == set(slides),
           f"six slides with good ids in the presentation: {talk}")
    texts = [slides[i][1] for i in order if i in slides] + [""] * 6
    heads = [re.sub(r"<[^>]+>", "", (re.search(r"<h[12][^>]*>(.*?)</h[12]>", t) or re.search("()", "")).group(1)) for t in texts[:6]]
    expect(heads == ["Robots that fight", "Why robots fight", "Two sides", "A picture", "A box", ""], f"the slides' order by their headings: {heads}")
    expect(talk["outline"][0].get("section") == "Opening" and len(talk["outline"][0]["items"]) == 2 and talk["outline"][1].get("section") == "Middle"
           and len(talk["outline"][1]["items"]) == 4 and talk["outline"][1]["items"][-1].get("hidden") is True
           and not any(i.get("hidden") for i in talk["outline"][0]["items"] + talk["outline"][1]["items"][:-1]), f"sections and hidden: {talk['outline']}")
    layouts = [(re.search(r'<section id="[^"]+"(?: class="([^"]+)")?', t) or re.search("()", "")).group(1) for t in texts[:6]]
    expect(layouts == ["title", None, "two-col", "two-col", None, None], f"the layouts chosen: {layouts}")
    title, content, two, picture, box, hidden = texts[:6]
    # (the subtitle placeholder's words a Subtitle, the theme's text style, since 2026-12-09)
    expect('<div data-area="1">\n    <div class="el el-text"><h1>Robots that fight</h1></div>' in title and '<div class="el el-text"><p class="subtitle">A short talk</p></div>' in title and 'data-layout="title ' in title,
           f"the title slide: {title}")
    expect("<h2>Why robots fight</h2>" in content and "<li>Sensing\n" in content and "<li><b>Cameras</b></li>" in content
           and '<li><i>Deciding </i><span style="color:#c00000; font-size:42.7px">fast</span></li>' in content
           and '<li><span style="color:#4472c4">Accent</span></li>' in content and '<li style="line-height:1.8; margin-top:24px">Acting</li>' in content
           and "<li style=\"list-style-type:'▸ '\"><a href=\"https://example.com/more\">Read more</a></li>" in content and "<li><u><s>Struck</s></u></li>" in content
           and '<p style="margin-top:44.8px">A plain line</p>' in content and "font-size:37.3px" not in content and "slidenum" not in content, f"the text and its look: {content}")
    expect(re.search(r"<ul>\s*<li>Sensing\s*<ul>\s*<li><b>Cameras</b></li>\s*</ul>\s*</li>\s*<li><i>Deciding", content) is not None, f"list levels nested: {content}")
    expect('<aside class="notes">\n    <p>Say hello [pause]</p>\n    <p>Then on.</p>\n  </aside>' in content, f"the speaker notes: {content}")
    pid = order[3]
    expect('<div data-area="2">\n    <div class="el el-text">\n      <ul>\n        <li>Left<br>point</li>' in two
           and f'<div data-area="3">\n    <div class="el el-text">\n      <ul>\n        <li><a href="#{pid}">See the picture</a></li>' in two,
           f"two columns, a line break and a link to the picture slide: {two}")
    folder = slides[pid][0]
    expect('<div data-area="3">\n    <div class="el el-picture" data-radius="0"><img src="image1.png" alt="A red square"></div>' in picture and "<p>Caption</p>" in picture
           and open(os.path.join(lib, "slides", name, folder, "image1.png"), "rb").read() == RED, f"the picture in its area, the same bytes: {picture}")
    # (PowerPoint's insets its padding, s; its 18 pt its size, 24 px where the theme's is 34; its spacing, said nowhere
    # in the file, PowerPoint's own: 100 %, 1.2, and no space after, not the theme's)
    found = re.search(r'<div class="el el-text" data-pad="s" style="position:absolute; left:(\d+)px; top:(\d+)px; width:(\d+)px; font-size:24px">\s*'
                      r'<p style="text-align:center; line-height:1.2; margin-bottom:0px">Placed by hand</p>', box)
    expect(found is not None and abs(int(found.group(1)) - 96) <= 1 and abs(int(found.group(2)) - 192) <= 1 and abs(int(found.group(3)) - 384) <= 1,
           f"the text box placed by hand at 96, 192, 384 px wide: {box}")
    expect('<div class="el el-picture" data-radius="0" style="position:absolute; left:640px; top:360px; width:192px; height:96px"><img src="image2.png" alt="A blue square"></div>' in box
           and open(os.path.join(lib, "slides", name, slides[order[4]][0], "image2.png"), "rb").read() == BLUE, f"a picture placed by hand: {box}")
    expect("Hidden words" in hidden and 'data-fit="shrink"' in hidden, f"the hidden slide's words, shrinking to fit their box: {hidden}")
    report = read(os.path.join(lib, "presentations", name, "import-report.md"))
    expect("<td>cell</td>" in box and "## Slide 5" not in report, f"the table written, nothing said of slide 5: {box} {report}")
    result = validate.validate(lib)
    expect(not result.items, f"the format: {result.items[:4]}")
    expect(int(git(lib, "rev-list", "--count", "HEAD").strip()) == before + 1 and git(lib, "log", "-1", "--format=%s").strip() == f"auto lib: import {name}"
           and git(lib, "status", "--porcelain").strip() == "", f"one commit: {git(lib, 'log', '-2', '--format=%s')} {git(lib, 'status', '--porcelain')}")

    # Again: a second presentation beside the first, the first untouched; --as names it.
    first = {**tree_of(os.path.join(lib, "slides", name)), **{"p/" + k: v for k, v in tree_of(os.path.join(lib, "presentations", name)).items()}}
    again = run("import", source, "--plain", home=lib)
    named = run("import", source, "--as", "Fights Again", "--plain", home=lib)
    now = {**tree_of(os.path.join(lib, "slides", name)), **{"p/" + k: v for k, v in tree_of(os.path.join(lib, "presentations", name)).items()}}
    expect(again.returncode == 0 and os.path.isfile(os.path.join(lib, "presentations", f"{name}-2", "presentation.json")) and first == now
           and named.returncode == 0 and os.path.isdir(os.path.join(lib, "slides", "fights-again")), f"a second import: {again.stdout} {again.stderr[-300:]} {named.stderr[-300:]}")
    twice = json.load(open(os.path.join(lib, "presentations", f"{name}-2", "presentation.json"), encoding="utf-8"))
    expect(twice["id"] != talk["id"] and not set(i["slide"] for s in twice["outline"] for i in s.get("items", [s])) & set(order), "the second import has ids of its own")
    expect(not validate.validate(lib).items, "the library after three imports is clean")

    # A 4:3 file: a 4:3 presentation (its "size"), its places as they were, nothing said (before slide sizes, 2026-12-06:
    # fitted into 16:9 with empty sides, and said). A 5:4 file: a size of its own, its width and height (2026-12-09; before,
    # in the nearest, 4:3, centred, and said); a portrait one the same; one five times as wide as high, beyond a slide's
    # bounds, in the nearest, centred, and said.
    square = os.path.join(scratch, "square.pptx")
    pptx(square, size=(9144000, 6858000))
    run("import", square, "--plain", home=lib)
    text = read(os.path.join(in_order(lib, "square")[4], "slide.html"))  # (the fifth, "A box", as the order of headings above)
    report = read(os.path.join(lib, "presentations", "square", "import-report.md"))
    made = json.load(open(os.path.join(lib, "presentations", "square", "presentation.json"), encoding="utf-8"))
    expect('left:96px; top:192px; width:384px' in text and made.get("size") == "4:3" and "times as wide" not in report, f"a 4:3 slide kept at 4:3: {made.get('size')} {text} {report}")
    five = os.path.join(scratch, "five.pptx")
    pptx(five, size=(9144000, 7315200))
    run("import", five, "--plain", home=lib)
    report = read(os.path.join(lib, "presentations", "five", "import-report.md"))
    made = json.load(open(os.path.join(lib, "presentations", "five", "presentation.json"), encoding="utf-8"))
    expect(made.get("size") == "960x768" and "inches" not in report, f"a 5:4 slide (10 × 8 in) kept as a size of its own, 960x768, nothing said: {made.get('size')} {report}")
    for label, size, want, said in (("tall", (6858000, 12192000), "720x1280", False), ("strip", (12192000, 2438400), "16:9", True)):
        pptx(os.path.join(scratch, label + ".pptx"), size=size)
        run("import", os.path.join(scratch, label + ".pptx"), "--plain", home=lib)
        report = read(os.path.join(lib, "presentations", label, "import-report.md"))
        made = json.load(open(os.path.join(lib, "presentations", label, "presentation.json"), encoding="utf-8"))
        expect(made.get("size", "16:9") == want and ("beyond what a slide may be" in report) == said, f"{label}: {size} EMU is {want}, said {said}: {made.get('size')} {report}")
    # A size of one's own, ours → PowerPoint → ours: the slide size its width and height in EMU (9525 a px), and back the same.
    path = os.path.join(lib, "presentations", "five", "presentation.json")
    kept = read(path)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({**json.loads(kept), "size": "1080x1920"}, f)
    out = os.path.join(scratch, "upright.pptx")
    done = run("export", "five", "--pptx", "--no-browser", "--out", out, home=lib)
    with open(path, "w", encoding="utf-8") as f:  # (the library as committed again: later steps count its changes)
        f.write(kept)
    pres = zipfile.ZipFile(out).read("ppt/presentation.xml").decode() if os.path.isfile(out) else done.stderr
    expect('<p:sldSz cx="10287000" cy="18288000"/>' in pres, f"1080x1920 exported as an 11.25 × 20 in slide: {pres[-300:]}")
    run("import", out, "--as", "Upright back", "--plain", home=lib)
    back = json.load(open(os.path.join(lib, "presentations", "upright-back", "presentation.json"), encoding="utf-8"))
    expect(back.get("size") == "1080x1920", f"1080x1920 → PowerPoint → ours keeps its width and height: {back.get('size')}")

    # Text styles (2026-12-09): a text box whose words look exactly like the master's title (44 pt, the heading font) is a
    # Heading; one a point smaller stays a paragraph of its own size.
    alike = os.path.join(scratch, "alike.pptx")
    samples.pptx(alike, title="Alike", sections=(), slides=[("blank", [
        samples.sp(2, None, (samples.INCH, samples.INCH, 6 * samples.INCH, samples.INCH), samples.P(samples.R("Looks like a title", ' sz="4400"', '<a:latin typeface="+mj-lt"/>')), txbox=True),
        samples.sp(3, None, (samples.INCH, 3 * samples.INCH, 6 * samples.INCH, samples.INCH), samples.P(samples.R("Almost", ' sz="4300"', '<a:latin typeface="+mj-lt"/>')), txbox=True)], [], [], False)])
    done = run("import", alike, "--plain", home=lib)
    text = "".join(read(os.path.join(root, "slide.html")) for root, _d, files in os.walk(os.path.join(lib, "slides", "alike")) if "slide.html" in files)
    report = read(os.path.join(lib, "presentations", "alike", "import-report.md")) if os.path.isfile(os.path.join(lib, "presentations", "alike", "import-report.md")) else ""
    expect(done.returncode == 0 and "<h2" in text and "Looks like a title</h2>" in text and "Almost" in text and "Almost</h2>" not in text and "exactly as the master's title" in report,
           f"a text box drawn exactly as the master's title is a Heading, one a point smaller not: {done.stderr[-300:]} {text} {report[-400:]}")

    # Item B: tables, shapes, lines, groups, a crop, video and sound, backgrounds, SmartArt and charts, clicks.
    things = os.path.join(scratch, "things.pptx")
    samples.things(things)
    done = run("import", things, "--plain", home=lib)
    expect(done.returncode == 0, f"./slide import of the second file: {done.stdout} {done.stderr[-600:]}")
    talk = json.load(open(os.path.join(lib, "presentations", "things", "presentation.json"), encoding="utf-8"))
    folders = {re.search(r'<section id="([^"]+)"', read(os.path.join(lib, "slides", "things", f, "slide.html"))).group(1): f for f in os.listdir(os.path.join(lib, "slides", "things"))}
    at = [os.path.join(lib, "slides", "things", folders[item["slide"]]) for item in talk["outline"]]
    table, shapes, media, frames, clicks = [read(os.path.join(f, "slide.html")) for f in at]
    report = read(os.path.join(lib, "presentations", "things", "import-report.md"))
    # (its line height PowerPoint's own 100 %, 1.2, said on the table: not the theme's 1.35)
    expect('<div class="el el-table" style="position:absolute; left:96px; top:192px; width:576px; height:192px">\n    <table class="deck-table plain-rows" style="font-size:24px; line-height:1.2; --cell-pad:4.8px 9.6px">' in table and "<thead>" in table
           and '<tr style="height:64px"><th>Name</th><th colspan="2">Score</th></tr>' in table
           and '<tr style="height:64px"><td rowspan="2">Ada</td><td style="background-color:#ff0000; vertical-align:middle">3</td><td style="border:2.7px dashed #00b050">4</td></tr>' in table
           and '<tr style="height:64px"><td style="border-top:4px solid #c00000">5</td><td>6</td></tr>' in table and "The table's style" not in report, f"a table: merges, the header row, its look without bands, a cell's fill, alignment and border: {table}")
    expect(re.search(r'<colgroup>\s*<col style="width:50%">\s*<col style="width:25%">\s*<col style="width:25%">\s*</colgroup>', table)
           and "even width" not in report, f"a table's column widths: {table}")
    # (format 2.0: a shape's place on its wrapper, what it is and its look on the <svg> it holds)
    expect('<div class="el el-shape" style="position:absolute; left:96px; top:96px; width:192px; height:192px"><svg class="shape" data-shape="star" data-fill="#00b050" '
           'data-stroke="#000000" data-width="4" data-dash="dash" data-text="Go" data-weight="normal" data-size="24" data-color="#ffffff" aria-hidden="true"></svg></div>' in shapes,
           f"a star with its fill, outline and words (white, as its style says; not bold, as PowerPoint's words are): {shapes}")
    expect(shapes.count('data-shape="ellipse" data-fill="#4472c4" data-stroke="none" aria') == 1 and "PowerPoint calls cloud is drawn as an ellipse" in report
           and 'data-shape="path" data-path="M 0.5 0 L 1 1 L 0 1 Z" data-fill="#4472c4" data-stroke="none" aria' in shapes
           and 'data-shape="path" data-path="M 0 0.5 C 0 0.2239 0.2239 0 0.5 0 C 0.7761 0 1 0.2239 1 0.5 L 0.5 0.5 Z" data-fill="#4472c4" data-stroke="none" aria' in shapes
           and "freeform" not in report, f"a cloud as the nearest kind (an ellipse), said; a freeform as its path, an arc as curves: {shapes} {report}")
    expect('<div class="el el-line" style="position:absolute; left:372px; top:84px; width:216px; height:120px"><svg class="shape" data-shape="arrow-line" '
           'data-from="0.0556,0.9" data-to="0.9444,0.1" data-stroke="#c00000" data-width="2.7" aria-hidden="true"></svg></div>' in shapes and "no longer follows the shapes" in report,
           f"a connector as an arrow, its ends through the flip: {shapes}")
    expect('<div class="el el-group" style="position:absolute; left:576px; top:96px; width:192px; height:192px">\n    <div class="el el-shape" style="position:absolute; left:0px; top:0px; '
           'width:96px; height:96px"><svg class="shape" data-shape="ellipse" data-fill="#ffc000" data-stroke="none"' in shapes
           and '<div class="el el-shape" style="position:absolute; left:96px; top:96px; width:96px; height:96px"><svg class="shape" data-shape="ellipse" data-fill="#ffc000" data-stroke="none"' in shapes
           and "separate things" not in report, f"a group kept, its members placed through its frame: {shapes}")
    boxed = re.search(r'<div class="el el-text" id="([\w-]+)" data-fill="#ffff00" data-radius="0" data-pad="s" data-valign="middle" data-fit="fixed" '
                      r'style="position:absolute; left:96px; top:480px; width:288px; height:96px; font-size:24px">\n    <p style="line-height:1.2; margin-bottom:0px">Boxed words</p>', shapes)
    expect(boxed is not None, f"a text box's fill: {shapes}")
    labelled = re.search(r'<div class="el el-shape" id="([\w-]+)"[^>]*><svg class="shape" data-shape="rect"', shapes)
    expect(boxed and labelled and f'data-from-on="{boxed[1]}:right" data-to-on="{labelled[1]}:left"' in shapes,
           f"a connector on two shapes' sides kept joined to them: {shapes}")
    expect(re.search(r'<div class="el el-shape" id="[\w-]+" style="position:absolute; left:480px; top:480px; width:192px; height:96px"><svg class="shape" '
                     r'data-shape="rect" data-fill="#4472c4" data-stroke="none" data-text="A labelled box" data-weight="normal" data-size="24" ', shapes),
           f"words on a filled rectangle a shape, in a file that marks its text boxes: {shapes}")
    expect('<div class="el el-shape" style="position:absolute; left:768px; top:384px; width:96px; height:96px"><svg class="shape" data-shape="rect" data-fill="#4472c4" '
           'data-gradient="180deg, #4472c4 0%, #ffffff 100%" data-stroke="none" data-shadow="2.8 2.8 5.3 #000000 40%" data-soft-edge="6.7" aria' in shapes and "gradient" not in report and "shadow" not in report,
           f"a gradient (PowerPoint's ang 90° down), its shadow (dist and dir: right and down) and soft edges carried, nothing said: {shapes}")
    expect('<div class="el el-shape" style="position:absolute; left:960px; top:384px; width:96px; height:96px"><svg class="shape" data-shape="ellipse" data-fill="panel" '
           'data-picture="url(image1.png)" data-stroke="none" aria' in shapes
           and open(os.path.join(at[1], "image1.png"), "rb").read() == RED and "A picture tiled in a shape is drawn once, covering the shape." in report and "pattern filling" not in report,
           f"a picture filling a shape (tiled) carried beside the slide, its tile said: {shapes} {report}")
    expect('data-background-color="#112233"' in media and '<div class="el el-picture" data-radius="12" style="position:absolute; left:96px; top:96px; width:192px; height:96px">'
           '<img src="image1.png" alt="Cut" style="object-view-box:inset(0% 20% 0% 10%)"></div>' in media, f"a colour background, a cropped picture: {media}")
    expect('<div class="el el-video" style="position:absolute; left:384px; top:96px; width:384px; height:192px"><video data-src="media1.mp4" poster="image1.png" controls></video></div>' in media
           and '<div class="el el-audio" style="position:absolute; left:96px; top:384px; width:300px; height:54px"><audio data-src="media2.mp3" controls></audio></div>' in media
           and open(os.path.join(at[2], "media1.mp4"), "rb").read() == VIDEO and open(os.path.join(at[2], "media2.mp3"), "rb").read() == AUDIO, f"a video and a sound carried: {media}")
    expect('<a href="https://example.com/talk.mp4">Video: https://example.com/talk.mp4</a>' in media and "A video kept outside the file is a link to it" in report
           and "The sound's picture is not kept" in report, f"a linked video a link (the video's still picture its poster, a sound's said): {media}")
    expect('data-background-image="image1.png"' in frames and open(os.path.join(at[3], "image1.png"), "rb").read() == RED
           and re.search(r'<div class="el el-text" style="position:absolute; left:96px; top:96px; width:384px">\s*<ul>\s*<li>First</li>\s*<li>Second</li>\s*</ul>\s*</div>', frames)
           and "The whole" not in frames and "joins" not in frames and '<img src="image2.png" alt="Chart picture"' in frames
           and "SmartArt diagram is carried as its words" in report and "A chart is carried as the picture" in report
           and "A chart is not carried: the file keeps no picture of it" in report, f"a picture background, SmartArt's words, a chart's picture: {frames} {report}")
    smart = re.search(r'<div class="el el-group" style="position:absolute; left:864px; top:384px; width:288px; height:96px">\s*'
                      r'<div class="el el-shape" style="position:absolute; left:0px; top:0px; width:96px; height:96px"><svg class="shape" data-shape="rounded" data-fill="#4472c4" '
                      r'data-radius="16" data-stroke="none" data-text="Plan" data-weight="normal" data-size="32" data-color="#ffffff" aria-hidden="true"></svg></div>\s*'
                      r'<div class="el el-shape" style="position:absolute; left:192px; top:0px; width:96px; height:96px"><svg class="shape" data-shape="ellipse" data-fill="#00b050" '
                      r'data-stroke="none" data-text="Do" data-weight="normal" data-size="32" aria-hidden="true"></svg></div>\s*</div>', frames)
    expect(smart and "carried as the shapes PowerPoint drew of it" in report and "Plan" not in frames.partition("<ul")[2].partition("</ul>")[0],
           f"SmartArt with its drawing: its shapes and words, as a group at its place: {frames}")
    # (An emphasis on the second click makes the slide's animations an events list: plain appearances stay fragments, roundtrip-check.)
    ids = {w: (re.search(f'id="([\\w-]+)"[^>]*>\\s*<p[^>]*>{w}</p>', clicks) or re.search("()", "")).group(1) for w in ("First click", "Second click", "With the slide")}
    built = re.search(r'<div class="el el-text"[^>]*>\s*<p[^>]*>Shown first</p>\s*<p id="([\w-]+)"[^>]*>Built one</p>\s*<p id="([\w-]+)"[^>]*>Built two</p>', clicks)
    lines = re.findall(r"<p>([^<]*)</p>", clicks.partition('<aside class="events" hidden>')[2])
    expect(all(ids.values()) and lines[:3] == [f"click: show #{ids['Second click']} none", f"click: show #{ids['First click']}", f"with: highlight #{ids['With the slide']}"]
           and "fragment" not in clicks and "Emphasis effects (Pulse, Spin, Teeter, a colour change and the others) are a highlight" in report,
           f"appearing on a click, in the clicks' order, an emphasis a highlight: {clicks}")
    expect(built is not None and lines[3:] == [f"click: show #{built[1]} none", f"click: show #{built[2]} none"] and "appear together" not in report,
           f"a build by paragraphs: each paragraph on its click: {clicks}")
    expect(not validate.validate(lib).items, f"the format after the second file: {validate.validate(lib).items[:4]}")

    # PowerPoint's triggers and emphasis effects (Benjamin, 2026-12-08): an interactive sequence on a shape is that
    # shape's own events, "click #<shape>", one a click on it, in order, beside the slide's clicks (also on a slide with
    # no main sequence); every emphasis preset (Spin, Teeter, Transparency) a highlight, said once for the whole file.
    trig = os.path.join(scratch, "triggers.pptx")
    samples.triggers(trig)
    done = run("import", trig, "--plain", home=lib)  # (plain, as the other imports here: the file's look is the default since 2026-12-08)
    expect(done.returncode == 0, f"./slide import of the triggers: {done.stdout} {done.stderr[-600:]}")
    talk = json.load(open(os.path.join(lib, "presentations", "triggers", "presentation.json"), encoding="utf-8"))
    folders = {re.search(r'<section id="([^"]+)"', read(os.path.join(lib, "slides", "triggers", f, "slide.html"))).group(1): f for f in os.listdir(os.path.join(lib, "slides", "triggers"))}
    texts = [read(os.path.join(lib, "slides", "triggers", folders[item["slide"]], "slide.html")) for item in talk["outline"]]
    report = read(os.path.join(lib, "presentations", "triggers", "import-report.md"))
    said = [re.findall(r"<p>([^<]*)</p>", t.partition('<aside class="events" hidden>')[2]) for t in texts]
    # (a text's id on its wrapper before its paragraph; a shape's on its wrapper, its words on the <svg> it holds)
    idof = lambda t, w: (re.search(f'id="([\\w-]+)"[^>]*>\\s*<p[^>]*>{w}</p>', t) or re.search(f'<div [^>]*id="([\\w-]+)"[^>]*><svg [^>]*data-text="{w}"', t) or re.search("()", "")).group(1)  # noqa: E731
    one, two, three = texts
    expect(said[0] == [f"click: show #{idof(one, 'Step one')} none", f"click: show #{idof(one, 'Step two')} none", f"with: highlight #{idof(one, 'Spun')}",
                       f"click #{idof(one, 'Press me')}: show #{idof(one, 'Answer A')} none", f"click #{idof(one, 'Press me')}: show #{idof(one, 'Answer B')} none"]
           and said[1] == [f"click #{idof(two, 'Press here')}: show #{idof(two, 'Hidden then shown')} none"] and "Animations are not carried" not in report,
           f"a trigger's clicks the shape's own events, in order, after the slide's clicks; also without a main sequence: {said[:2]} {report}")
    expect(said[2] == [f"click: highlight #{idof(three, 'Teetered')}", f"click: highlight #{idof(three, 'Faded a bit')}"] and report.count("mphasis") == 1,
           f"every emphasis preset a highlight (Spin on slide 1, Teeter and Transparency on slide 3), said once for the file: {said[2]} {report}")
    expect(not validate.validate(lib).items, f"the format after the triggers: {validate.validate(lib).items[:4]}")

    # Text boxes only, as LibreOffice and Google Slides write them: the top line each slide's title in its area, the
    # other its body; the logo on every slide kept on each slide (a slide's own picture is never left out, 2026-12-08:
    # it once was, taken for a copied logo); footer and number words the presentation's footer.
    copied = os.path.join(scratch, "Copied.pptx")
    samples.copied(copied)
    done = run("import", copied, "--plain", home=lib)
    talk = json.load(open(os.path.join(lib, "presentations", "copied", "presentation.json"), encoding="utf-8"))
    texts = [read(os.path.join(lib, "slides", "copied", f, "slide.html")) for f in sorted(os.listdir(os.path.join(lib, "slides", "copied")))]
    files = [f for where, _, fs in os.walk(os.path.join(lib, "slides", "copied")) for f in fs if f != "slide.html"]
    report = read(os.path.join(lib, "presentations", "copied", "import-report.md"))
    expect(done.returncode == 0 and len(texts) == 4
           and all(re.search(r'<div data-area="1">\s*<div class="el el-text"><h2[^>]*>\w[\w ]+</h2></div>\s*</div>\s*<div data-area="2">\s*<div class="el el-text"><p[ >]', t) for t in texts)
           and all(re.search(r'<div class="el el-picture"[^>]* style="position:absolute[^>]*><img ', t) for t in texts) and not any("Signals, lecture 3" in t for t in texts) and len(files) == 4,
           f"titles and bodies in their areas, the logo on each slide, no footer on the slides: {texts} {files}")
    expect(talk.get("footer") == {"left": "Signals, lecture 3", "right": "{n}"} and "(a logo) is left out" not in report
           and report.count("are the presentation's footer") == 1 and "## Slide" not in report, f"the footer the presentation's, said once: {talk.get('footer')} {report}")

    # Newer PowerPoint's own: its equations as TeX (not the picture in mc:Fallback), an online YouTube video as the format's
    # <youtube-video> from its start, a sound that starts with the slide and loops.
    office = os.path.join(scratch, "Office.pptx")
    samples.office(office)
    done = run("import", office, "--plain", home=lib)
    folder = os.path.join(lib, "slides", "office", os.listdir(os.path.join(lib, "slides", "office"))[0])
    text = read(os.path.join(folder, "slide.html"))
    expect(done.returncode == 0 and "<li>Energy \\( E=mc^{2} \\) holds.</li>" in text and "\\[ \\frac{1}{2} \\]" in text and "A picture of the equations" not in text,
           f"PowerPoint's equations as TeX: {text}")
    expect('<youtube-video src="https://youtu.be/dQw4w9WgXcQ" start="30"' in text and re.search(r'<audio data-src="media2.mp3" controls data-autoplay loop', text)
           and open(os.path.join(folder, "media2.mp3"), "rb").read() == AUDIO, f"the online video and the sound with the slide, again: {text}")
    expect(not validate.validate(lib).items, f"the format after the other apps' files: {validate.validate(lib).items[:4]}")

    # One picture on two slides: each slide's folder keeps a copy of its own (another inode), said once with what the extra
    # copy takes: no room now where the disk cloned it, else its size, and then the report's last line the presentation's
    # size on disk beside the file's, as it is more than a tenth larger.
    two = os.path.join(scratch, "Twice.pptx")
    samples.twice(two)
    done = run("import", two, "--plain", home=lib)
    pictures = [os.path.join(where, f) for where, _, fs in os.walk(os.path.join(lib, "slides", "twice")) for f in fs if f.endswith(".png")]
    report = read(os.path.join(lib, "presentations", "twice", "import-report.md"))
    size = os.path.getsize(pictures[0]) if pictures else 0
    # (Whether this disk clones, as the import's copy did: deck.copy_file between two files beside the library.)
    with open(os.path.join(scratch, "probe"), "wb") as f:
        f.write(b"x" * 8192)
    clones = deck.copy_file(os.path.join(scratch, "probe"), os.path.join(scratch, "probe-copy"))
    room = "; on this disk the copies share their storage, so the 1 extra copy takes no room now" if clones else f", so the 1 extra copy takes {round(size / 1e3)} kB."
    expect(done.returncode == 0 and len(pictures) == 2 and len({open(p, "rb").read() for p in pictures}) == 1 and len({os.stat(p).st_ino for p in pictures}) == 2
           and report.count("is in the folders of slides 1 and 2: each slide keeps a copy of its own") == 1
           and room in report, f"the same picture in two slides' folders, said once ({'clones' if clones else 'plain copies'} on this disk): {pictures} {report}")
    last = report.strip().splitlines()[-1]
    on_disk = re.fullmatch(r"On disk the imported presentation takes \d+ kB, against \d+ kB for the file imported\.", last)
    expect((not last.startswith("On disk") if clones else on_disk)  # (with clones the picture is on the disk once: not a tenth larger)
           and git(lib, "status", "--porcelain").strip() == "", f"the size on disk beside the file's, the report's last line ({'clones' if clones else 'plain copies'}), kept: {last!r}")
    copied_once = os.path.join(scratch, "Once.pptx")
    samples.pptx(copied_once, title="Once", sections=(), slides=samples.TWICE[:1], picture=samples.noise(160, 120))
    done = run("import", copied_once, "--plain", home=lib)
    report = read(os.path.join(lib, "presentations", "once", "import-report.md"))
    expect(done.returncode == 0 and "is in the folders of slides" not in report and "On disk" not in report, f"one picture once: nothing said of copies or size: {report}")

    embedded_fonts(lib)

    # The default (Benjamin, 2026-12-08; --theme before): the file's own look as the one theme of the presentation's own,
    # named after it, its layouts the library's, the presentation on them; with --plain (every import above) no layout is
    # written, and a theme of an import's own holds its fonts alone (no colours, no text sizes).
    themes, layouts = os.path.join(lib, "themes"), os.path.join(lib, "layouts")
    mine = lambda folder: sorted(f for f in os.listdir(folder) if not f.startswith(".")) if os.path.isdir(folder) else []  # noqa: E731
    theme_data = lambda name: json.load(open(os.path.join(themes, name, "theme.json"), encoding="utf-8")) if os.path.isfile(os.path.join(themes, name, "theme.json")) else {}  # noqa: E731
    earlier = mine(themes)
    expect(mine(layouts) == [] and not any(theme_data(t).get("palette") or theme_data(t).get("type") for t in earlier),
           f"an import with --plain wrote a layout, or colours or sizes in a theme: {earlier} {mine(layouts)}")
    before = int(git(lib, "rev-list", "--count", "HEAD").strip())
    done = run("import", source, "--as", "Fights look", home=lib)
    talk = json.load(open(os.path.join(lib, "presentations", "fights-look", "presentation.json"), encoding="utf-8"))
    own = theme_data("fights-look")
    written = mine(layouts)
    texts = [read(os.path.join(lib, "slides", "fights-look", f, "slide.html")) for f in sorted(os.listdir(os.path.join(lib, "slides", "fights-look")))]
    expect(done.returncode == 0 and talk["theme"] == {"name": "fights-look"} and mine(themes) == sorted(earlier + ["fights-look"]) and own.get("extends") == "generic"
           and own.get("label") == "Robot fights" and own.get("palette") and own.get("type"), f"--theme: the one theme made from the file: {done.stdout} {done.stderr[-300:]} {talk.get('theme')} {own}")
    expect(written and all(w.startswith("fights-look-") for w in written) and all(json.load(open(os.path.join(layouts, w), encoding="utf-8")).get("positioned") for w in written)
           and any(f'data-layout="{w[:-5]}' in t for w in written for t in texts), f"--theme: its layouts, the slides on them: {written}")
    # The file has sections: its layouts keep the section bar (a title slide's layout leaves it off), as without --theme.
    bars = {w: json.load(open(os.path.join(layouts, w), encoding="utf-8")).get("header") for w in written}
    expect(talk.get("header") is not False and any(v is True for v in bars.values()) and all(v is False for w, v in bars.items() if "-title" in w[len("fights-look"):]),
           f"--theme: the section bar kept on its layouts, the title's without: {bars}")
    said = read(os.path.join(lib, "presentations", "fights-look", "import-report.md"))
    expect("are the library's new theme fights-look" in said and "colours are not carried" not in said
           and len([line for line in said.splitlines() if line.startswith("- ")]) == len({line for line in said.splitlines() if line.startswith("- ")})
           and int(git(lib, "rev-list", "--count", "HEAD").strip()) == before + 1 and git(lib, "status", "--porcelain").strip() == "",
           f"--theme: said, and the theme kept in the one commit: {git(lib, 'status', '--porcelain')}")
    expect(not validate.validate(lib).items, f"the format after --theme: {validate.validate(lib).items[:4]}")

    # A generator's course (convert_samples.generated): the master dark and its colour map turned round, the one layout's
    # own light background what the slides show. That background is the theme's (light, not dark), no slide repeats it,
    # one of a slide's own stays; with --theme the palette's background is the layout's.
    course = os.path.join(scratch, "Course.pptx")
    convert_samples.generated(course)
    for flags, label in ((["--plain"], "course"), (["--theme"], "course-look")):  # (--theme still taken: the default since 2026-12-08)
        done = run("import", course, "--as", label, *flags, home=lib)
        talk = json.load(open(os.path.join(lib, "presentations", label, "presentation.json"), encoding="utf-8"))
        texts = [read(os.path.join(lib, "slides", label, f, "slide.html")) for f in sorted(os.listdir(os.path.join(lib, "slides", label)))]
        used = talk["theme"]["name"]
        expect(done.returncode == 0 and (used == "generic" or theme_data(used).get("extends") == "generic")
               and sum("data-background-color" in t for t in texts) == 1 and any('data-background-color="#0e1a24"' in t for t in texts),
               f"{label}: the layout's light background the theme's, not dark, one slide's own kept: {used} {theme_data(used)} {[t[:120] for t in texts]}")
        # What the master and the layout draw (a rule, a band, a line of words): with --theme on every slide behind its
        # own things, the master's first; without it left out, and said once.
        said = read(os.path.join(lib, "presentations", label, "import-report.md"))
        drawn = [(t.find('data-fill="#bfbfbf"'), t.find('data-fill="#ef7c67"'), t.find("Garden robotics, spring"), t.find("<h2")) for t in texts]
        looked = "--plain" not in flags
        # (each named From the slide master: what Slide → Use the presentation's theme takes away again, editor/slidetext.js)
        expect(all(0 < a < b < c < d for a, b, c, d in drawn) and said.count("draws on every slide") == 1 and all(t.count('data-name="From the slide master"') == 3 for t in texts) if looked else
               not any(x > 0 for d in drawn for x in d[:3]) and said.count("is not carried in a plain import") == 1 and "From the slide master" not in "".join(texts),
               f"{label}: the master's and layout's things {'behind each slide' if looked else 'left out'}, said once: {drawn} {said}")
        # Words in plain rectangles with nothing drawn, not marked as text boxes (a generator's), in a file that marks its
        # others: text boxes, wrapped and aligned as theirs, in the middle of their box (it keeps its height).
        card = next((t for t in texts if "Three kinds of soil" in t), "")
        expect('data-text="CLAY"' not in card and re.search(r'<div class="el el-text" data-valign="middle" data-fit="fixed" style="position:absolute; left:\d+px; top:\d+px; '
                                                            r'width:\d+px; height:\d+px[^"]*">\s*<p style="text-align:center; line-height:1.2; margin-bottom:0px"><span[^>]*>Holds water', card),
               f"{label}: a generator's words as text boxes, centred, in the middle of their box: {card}")
        # Three empty paragraphs (32 pt each) before a text box's words: the space they took above them, 3 × 42.7 px × 1.2.
        pushed = next((t for t in texts if "Every morning at six" in t), "")
        # (Both paragraphs at PowerPoint's own 1.2, written once on the box.)
        expect(re.search(r'<div class="el el-text" style="[^"]*line-height:1.2"[^>]*>\s*<p style="margin-top:153\.[67]px; margin-bottom:0px"><b><span[^>]*>Every morning at six', pushed) and pushed.count("<p") == 2 + pushed.count("Garden robotics"),
               f"{label}: empty paragraphs before a text box's words the space above them: {pushed}")
        # A table whose rows are taller than its frame says (3 × 1143000 EMU, 360 px), its words 18 pt (24 px), not the
        # theme's table size, the first column's centred, each row as tall as the file says (120 px).
        beds = next((t for t in texts if "Notes from the beds" in t), "")
        expect(re.search(r'<div class="el el-table" style="[^"]*height:360px">\s*<table[^>]* style="[^"]*font-size:24px', beds) and beds.count("text-align:center") >= 3 and beds.count('<tr style="height:120px">') == 3,
               f"{label}: a table's row heights, its words' size and a column's alignment: {beds}")
        # Its style PowerPoint's plain No Style, No Grid with firstRow="1": that style draws no header row, so the first
        # row's cells are cells (not <th>, which a browser draws bold); a cell's list items keep their list and its mark
        # (Wingdings' q, the box it draws).
        expect("<th" not in beds and "<thead>" not in beds and re.search(r"<td[^>]*><ul style=\"list-style-type:'❑ '\"><li[^>]*>(?:<span[^>]*>)?Netted(?:</span>)?</li><li[^>]*>(?:<span[^>]*>)?Picked weekly", beds),
               f"{label}: a plain style's flagged first row not a header row, a cell's list a list: {beds}")
        # Its items' marks in their words' colour (as PowerPoint draws them, not the theme's accent): --mark on the item, as
        # every list's (2026-12-09; before, the colour on the item, which a cell's marks still take: deck.css).
        expect(len(re.findall(r'<li style="[^"]*--mark:#1f2a36[^"]*">(?:<span style="color:#1f2a36">)?(?:Netted|Picked weekly)', beds)) == 2,
               f"{label}: a cell's list items in their words' colour, for their marks: {beds}")
        # A body's spacing set nowhere on the slide, inherited: its line spacing from the master's text styles (150 %:
        # 1.8), its space before from the layout's placeholder (12 pt, 16 px, nearer than the master's 18 pt) and after
        # (6 pt, 8 px); none before the first item. The line height all three share once, on the list.
        seeds = next((t for t in texts if "Seeds and sensors" in t), "")
        items = re.findall(r'<li( style="[^"]*")?>(?:<span[^>]*>)?(Soil moisture|Light|Warmth)', seeds)
        # (with the file's look, each item's mark in its words' colour, as PowerPoint draws it: --mark)
        inked = "; --mark:#1f2a36" if flags == ["--theme"] else ""
        # (the master's Shrink text on overflow, with the file's places: on the list's wrapper)
        listed = '<div class="el el-text" data-fit="shrink">\n      <ul style="line-height:1.8">' if flags == ["--theme"] else '<ul style="line-height:1.8">'
        expect(listed in seeds and items == [(f' style="margin-bottom:8px{inked}"', "Soil moisture"), (f' style="margin-top:16px; margin-bottom:8px{inked}"', "Light"),
                                                                       (f' style="margin-top:16px; margin-bottom:8px{inked}"', "Warmth")],
               f"{label}: a body's spacing inherited from the layout and the master: {items} {seeds}")
        # PowerPoint's online video with its still: the format's <youtube-video> from its start, the still its poster, a
        # file beside the slide (the file's own picture: nothing fetched).
        folders = [os.path.join(lib, "slides", label, f) for f in sorted(os.listdir(os.path.join(lib, "slides", label)))]
        film = next((k for k, t in enumerate(texts) if "The robot at work" in t), -1)
        poster = re.search(r'<youtube-video src="https://youtu.be/dQw4w9WgXcQ" start="42" poster="([\w.-]+)"', texts[film]) if film >= 0 else None
        expect(poster and os.path.isfile(os.path.join(folders[film], poster.group(1)))
               and open(os.path.join(folders[film], poster.group(1)), "rb").read() == fixture.png(64, 36, (90, 140, 60)),
               f"{label}: an online video's still its poster, beside the slide: {texts[film] if film >= 0 else texts}")
        # Words in capitals (All Caps), the letters as typed: inherited from the placeholder's list style, undone on one
        # run, small capitals on another, a text box's own on one word.
        tools = next((t for t in texts if "Tools for the beds" in t), "")
        expect(re.search(r'<span[^>]*text-transform:uppercase[^>]*>Rake</span>', tools) and re.search(r"(?:<li|<p)[^>]*>(?:<span(?![^>]*text-transform)[^>]*>)?Hoe<", tools)
               and re.search(r'<span[^>]*font-variant:small-caps[^>]*>trowel</span>', tools) and re.search(r'<span[^>]*text-transform:uppercase[^>]*>daily</span>', tools)
               and not re.search(r"RAKE|DAILY", tools) and "Tools for the beds" in tools and not re.search(r'text-transform[^>]*>Tools', tools),
               f"{label}: words in capitals drawn so, their letters as typed: {tools}")
        # A table with its first row flagged and no style at all: no header row (cells, not bold); one on a style of the
        # file's own whose header row is not bold: a header row, its cells in plain letters but the one whose word is bold
        # of its own (a header cell bold as a whole).
        heads = next((t for t in texts if "Two plain headers" in t), "")
        tables = re.findall(r"<table.*?</table>", heads, re.S)
        expect(len(tables) == 2 and "<th" not in tables[0] and "<thead>" in tables[1]
               and re.search(r'<th>(?:<span[^>]*>)?Bed(?:</span>)?</th><th style="font-weight:normal[^"]*">(?:<span[^>]*>)?Crop<', tables[1]),
               f"{label}: a table without a style has no header row; a header row its style draws plain is so: {heads}")
    expect((theme_data(used).get("palette") or {}).get("background") == "#" + convert_samples.PAPER.lower(),
           f"--theme: the palette's background the layout's: {theme_data(used)}")
    # Its colour map turned round (tx1 is lt1, white) while the slides show the layout's light paper: the theme's text,
    # heading and muted colours stand out from that background (at least 3:1), and the text from the panel, as the slides' words do, so the theme
    # alone draws the words readably (once a slide's own colours are cleared); the text the colour the body is drawn in.
    palette = theme_data(used).get("palette") or {}
    ratios = {role: round(pptx_in._contrast(palette.get(role, "#ffffff"), palette.get("background", "#ffffff")), 1) for role in ("text", "heading", "muted")}
    ratios["text on panel"] = round(pptx_in._contrast(palette.get("text", "#ffffff"), palette.get("panel", "#ffffff")), 1)
    expect(all(v >= 3 for v in ratios.values()) and palette.get("text") == "#1f2a36", f"--theme: the theme's text colours on its background: {ratios} {palette}")

    # The same picture of the slides' own at the same place on three slides (convert_samples.stamped): on every slide,
    # without the file's look and with it (the look said to the converter outright: it does not follow the default).
    same = os.path.join(scratch, "Same.pptx")
    convert_samples.stamped(same)
    for look, label in ((False, "same-plain"), (True, "same-look")):
        done = imported(same, label, look, lib)
        folders = [os.path.join(lib, "slides", label, f) for f in sorted(os.listdir(os.path.join(lib, "slides", label)))] if os.path.isdir(os.path.join(lib, "slides", label)) else []
        shown = [re.findall(r'<img src="([^"]+)"', read(os.path.join(f, "slide.html"))) for f in folders]
        expect(done.returncode == 0 and len(folders) == 3 and all(len(s) == 1 and open(os.path.join(f, s[0]), "rb").read() == fixture.png(24, 24, (200, 60, 60))
                                                                 for f, s in zip(folders, shown)),
               f"{label}: the same picture of the slides' own on each of the three slides: {shown} {done.stderr[-300:]}")

    # Text PowerPoint shrank to fit (convert_samples.fitted): at the sizes and lines it was drawn at (a 44 pt title at 90 %,
    # a 28 pt body at 62.5 % with its 90 % lines 20 % closer, a 24 pt text box at 50 %, still shrinking to fit when it
    # must); a text box never laid out (no scale) at its own 24 pt, as before.
    fit = os.path.join(scratch, "Fitted.pptx")
    convert_samples.fitted(fit)
    done = imported(fit, "fitted", False, lib)
    folders = sorted(os.listdir(os.path.join(lib, "slides", "fitted"))) if os.path.isdir(os.path.join(lib, "slides", "fitted")) else []
    shrunk = [read(os.path.join(lib, "slides", "fitted", f, "slide.html")) for f in folders]
    first, second = (next((t for t in shrunk if words in t), "") for words in ("A long title made smaller", "Two text boxes"))
    expect(not any('data-fit="shrink"' in t for t in shrunk if "<h2" in t and "Two text boxes" not in t) and done.returncode == 0 and '<span style="font-size:52.8px">A long title' in first and '<ul style="line-height:0.84">' in first
           and first.count('<span style="font-size:23.3px">') == 4, f"shrunk to fit: the title and the body at the sizes and lines drawn: {first}")
    expect(re.search(r'<div class="el el-text"[^>]*data-fit="shrink"[^>]*font-size:16px">\s*<p[^>]*>Halved to fit', second)
           and re.search(r'<div class="el el-text"[^>]*data-fit="shrink"[^>]*font-size:32px">\s*<p[^>]*>Never laid out', second),
           f"shrunk to fit: a text box at its drawn size, one never laid out at its own: {second}")
    # With the file's look (its places kept): a title or body set to Shrink text on overflow (its own, or from the
    # master, laid out or not) carries the tool's shrink to fit, data-fit="shrink" on the heading or list in its place;
    # one set not to (noAutofit) does not; exported again, Shrink text on overflow (normAutofit) as before.
    done = imported(fit, "fitlook", True, lib)
    folders = sorted(os.listdir(os.path.join(lib, "slides", "fitlook"))) if os.path.isdir(os.path.join(lib, "slides", "fitlook")) else []
    looked = [read(os.path.join(lib, "slides", "fitlook", f, "slide.html")) for f in folders]
    find = lambda words: next((t for t in looked if words in t), "")  # noqa: E731
    # (format 2.0: data-fit on the heading's or the list's wrapper)
    expect(done.returncode == 0 and re.search(r'<div class="el el-text" data-fit="shrink"><h2[^>]*>A title far too long', find("A title far too long"))
           and re.search(r'<div class="el el-text" data-fit="shrink"><h2[^>]*>(?:<span[^>]*>)?A long title', find("A long title"))
           and re.search(r'<div class="el el-text" data-fit="shrink">\s*<ul', find("A long title"))
           and "data-fit" not in find("Kept at its size"), f"titles and bodies set to shrink carry the tool's shrink to fit, one set not to does not: {looked}")
    again = os.path.join(scratch, "fitlook-again.pptx")
    made = run("export", "fitlook", "--pptx", "--no-browser", "--out", again, home=lib)
    titles = []
    if os.path.isfile(again):
        with zipfile.ZipFile(again) as z:
            for n in sorted(n for n in z.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)):
                xml = z.read(n).decode("utf-8")
                title = re.search(r'<p:sp>(?:(?!</p:sp>).)*?<p:ph type="title"(?:(?!</p:sp>).)*?</p:sp>', xml, re.S)
                titles.append((re.search(r"<a:(normAutofit|noAutofit|spAutoFit)", title.group(0)).group(1) if title else "", "Kept at its size" in xml))
    expect(made.returncode == 0 and len(titles) == 4 and all((fit == "noAutofit") == kept for fit, kept in titles),
           f"exported again: Shrink text on overflow on each title set so, not on the one set not to: {titles} {made.stderr[-300:]}")

    # Cells' margins (convert_samples.cells): the file's own once on the table, a cell's other ones on it; PowerPoint's own
    # (0.1 inch at the sides, 0.05 inch above and below) where it sets none.
    grid = os.path.join(scratch, "Cells.pptx")
    convert_samples.cells(grid)
    done = imported(grid, "cells", False, lib)
    cells = [read(os.path.join(f, "slide.html")) for f in in_order(lib, "cells")]
    close = next((t for t in cells if "Close cells" in t), "")
    # A cell of two paragraphs: a <p> each, the space before the second kept; a cell of one its words alone.
    parts = next((t for t in cells if "Cells in paragraphs" in t), "")
    expect(re.search(r'<td><p style="[^"]*">(?:<span[^>]*>)?Sown in May(?:</span>)?</p><p style="margin-top:8px[^"]*">(?:<span[^>]*>)?Watered daily', parts)
           and "<br>" not in parts and re.search(r"<td>(?:<span[^>]*>)?Picked(?:</span>)?</td>", parts),
           f"a cell's paragraphs each a <p>, the space between them kept; one paragraph its words alone: {parts}")
    expect(done.returncode == 0 and re.search(r'<table style="[^"]*--cell-pad:0px 19.2px">', close) and '<td style="padding:9.6px 0px">' in close
           and close.count("padding") == 1 and re.search(r'<table style="[^"]*--cell-pad:4.8px 9.6px">', close),
           f"cells' margins: the file's own once on the table, one cell's on it, PowerPoint's where none: {close}")

    # List marks (convert_samples.marks): in their words' colour as PowerPoint draws them (the theme's accent otherwise),
    # one with a colour of its own kept; exported again, each mark's colour as the slide draws it (buClr).
    listed = os.path.join(scratch, "Marks.pptx")
    convert_samples.marks(listed)
    done = imported(listed, "marks", True, lib)
    folders = sorted(os.listdir(os.path.join(lib, "slides", "marks"))) if os.path.isdir(os.path.join(lib, "slides", "marks")) else []
    shown = read(os.path.join(lib, "slides", "marks", folders[0], "slide.html")) if folders else ""
    # (the bullet inside the red one says its own, its words' colour: --mark inherits)
    expect(done.returncode == 0 and shown.count("--mark:#1f2a36") == 5 and re.search(r'<li style="[^"]*--mark:#c00000">(?:<span[^>]*>)?Hoe', shown)
           and re.search(r'<li style="[^"]*--mark:#1f2a36">(?:<span[^>]*>)?Weeds', shown), f"list marks in their words' colour, one of its own kept: {shown}")
    # A list item inside one with a mark colour of its own, saying none itself, has that colour too (--mark inherits).
    if folders:
        with open(os.path.join(lib, "slides", "marks", folders[0], "slide.html"), "w", encoding="utf-8") as f:
            f.write(shown.replace("</section>", '  <div class="el el-text" style="position:absolute; left:100px; top:620px; width:400px"><ul><li style="--mark:#00aa00">Outer<ul><li>Inner</li></ul></li></ul></div>\n</section>'))
    again = os.path.join(scratch, "marks-again.pptx")
    made = run("export", "marks", "--pptx", "--no-browser", "--out", again, home=lib)
    xml = ""
    if os.path.isfile(again):
        with zipfile.ZipFile(again) as z:
            xml = "".join(z.read(n).decode("utf-8") for n in z.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n))
    expect(made.returncode == 0 and xml.count('<a:buClr><a:srgbClr val="1F2A36"/></a:buClr>') == 5 and xml.count('<a:buClr><a:srgbClr val="C00000"/></a:buClr>') == 1
           and xml.count('<a:buClr><a:srgbClr val="00AA00"/></a:buClr>') == 2,
           f"exported: each mark's colour as drawn: {made.stderr[-300:]} {re.findall(r'<a:buClr>.*?</a:buClr>', xml)}")

    named_title(lib)

    # Refusals, each one sentence and nothing written.
    plain = os.path.join(scratch, "plain")
    os.makedirs(os.path.join(plain, "slides"))
    os.makedirs(os.path.join(plain, "presentations"))
    with open(os.path.join(scratch, "old.ppt"), "wb") as f:
        f.write(b"\xd0\xcf\x11\xe0 not a zip")
    with open(os.path.join(scratch, "notes.txt"), "w") as f:
        f.write("words")
    with open(os.path.join(scratch, "broken.pptx"), "w") as f:
        f.write("not a zip")
    with zipfile.ZipFile(os.path.join(scratch, "letter.pptx"), "w") as z:
        z.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" '
                   'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr("_rels/.rels", rels(("rId1", "officeDocument", "word/document.xml")))
        z.writestr("word/document.xml", "<document/>")
    count = len(os.listdir(os.path.join(lib, "presentations")))
    for home, file, words in ((plain, source, "no library of your own"), (deck.ROOT, source, ("no library of your own", "read only")),
                              (lib, os.path.join(scratch, "old.ppt"), "save it as .pptx first"), (lib, os.path.join(scratch, "notes.txt"), "is not a PowerPoint file"),
                              (lib, os.path.join(scratch, "broken.pptx"), "is not a PowerPoint presentation"),
                              (lib, os.path.join(scratch, "letter.pptx"), "is not a PowerPoint presentation"), (lib, os.path.join(scratch, "gone.pptx"), "there is no file")):
        said = run("import", file, home=home)
        expect(said.returncode == 1 and len(said.stderr.strip().splitlines()) == 1 and any(w in said.stderr for w in ([words] if isinstance(words, str) else words)),
               f"refused {os.path.basename(file)} in {os.path.basename(home)}: {said.returncode} {said.stderr!r}")
    expect(len(os.listdir(os.path.join(lib, "presentations"))) == count and os.listdir(os.path.join(plain, "presentations")) == [], "a refusal wrote something")
    expect(run("import", home=lib).returncode == 2, "./slide import without a file gives its usage")
    return fixture.report()


if __name__ == "__main__":
    try:
        code = main()
    finally:
        fixture._rmtree(scratch, ignore_errors=True)
    sys.exit(code)
