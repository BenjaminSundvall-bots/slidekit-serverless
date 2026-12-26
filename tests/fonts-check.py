#!/usr/bin/env python3
"""Fonts (0.4, Import & Export): a library's own fonts, the fonts an imported file names, and the fonts an export names.

- The library's fonts/ folder (two of KaTeX's font files from vendor/, a family no computer has installed) read for their
  family, weight and style; a theme naming the family ("KaTeX Main" matching the files' KaTeX_Main) draws a slide's text
  in it, in Chromium and Firefox: the face loaded, the text as wide as that font makes it and not as the fallback;
  its heading in a font list of its own (fonts.heading). The files are served from /theme/looks/fonts/ (an unknown one 404),
  the theme editor's font list names the library's family first, and ./slide validate warns about a file there that is no font.
- The fonts that come with the tool (app/theme/fonts/): Liberation Sans, Serif and Mono, Carlito and Caladea as WOFF2,
  four faces each, and Inter's four as WOFF (one copy for the pages and for PowerPoint), with their licences; the generic
  theme in Inter in the viewer, the editor and its exported file, each face declared once from its WOFF; a PowerPoint
  export of it holding Inter's four faces inside, unpacked from the same WOFF; a theme naming one draws in it from the tool's file, served and inside an exported file,
  with nothing in the library; a library's own file of the family wins; the theme editor's list names them after the
  library's own. A theme naming Carlito draws in it in the viewer and the editor; an imported Calibri and Cambria talk
  draws in Carlito (and names Caladea) from the tool, its report saying so.
- The measuring page (?measure) loads every face the theme declares before it measures, the bold one no text uses too.
- ./slide export: the one HTML file holds the font files inside its CSS and draws the text in the font with no server.
- Import: a PowerPoint file's theme fonts and a run's own font, deck_out's theme of the import's own naming them; Calibri
  with Carlito in the library's fonts folder (a stand-in file named so), Arial with Liberation Sans, which comes with the tool,
  Cambria with the tool's Caladea: each said once in plain words; a run's font of its own said once. A Beamer file's
  \\usepackage{helvet} read as Helvetica, which Liberation Sans stands in for.
- Export: PowerPoint names the theme's fonts (major, minor) and puts the ones it does not come with inside the file (the
  library's from its .ttf, the tool's from this computer's copy), saying which faces; Beamer names Carlito for Calibri by
  its package and says a font it has no package for.

usage: uv run --with playwright==1.64.1 python -B tests/fonts-check.py
"""
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import urllib.error
import urllib.request
import zipfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402
import fonts as typefaces  # noqa: E402
import pptx_samples  # noqa: E402

KATEX = os.path.join(fixture.deck.vendor_dir(), "katex", "dist", "fonts")
FILES = ("KaTeX_Main-Regular.ttf", "KaTeX_Main-Bold.woff2")
SLIDES = {"fnt/one": '<section id="{id}">\n  <div class="el el-text"><h2>Lettered</h2></div>\n  <div class="el el-text"><p>Words in the library font</p></div>\n</section>\n'}
TALK = {"fnt": {"title": "Lettered", "theme": {"name": "lettered"}, "outline": [{"slide": "fnt/one"}]},
        "mono": {"title": "Shipped", "theme": {"name": "shipped"}, "outline": [{"slide": "fnt/one"}]},
        "carl": {"title": "Carlito", "theme": {"name": "carl"}, "outline": [{"slide": "fnt/one"}]},
        "gen": {"title": "Generic", "theme": {"name": "generic"}, "outline": [{"slide": "fnt/one"}]}}
# A theme naming Carlito, which comes with the tool and which nothing here installs.
CARLITO_THEME = {"name": "carl", "label": "Carlito", "extends": "generic", "fonts": {"sans": "Carlito, sans-serif"}}
# The paragraph's font list, the faces of a family and their state, and the paragraph's text width in that family alone
# and in the fallback alone, in slide px, against its width as drawn.
DRAWN_IN = """async ([family, text]) => {
  await document.fonts.ready;
  const p = text ? [...document.querySelectorAll('.reveal .slides section.present *')].filter((e) => e.textContent.trim() === text).pop()
                 : document.querySelector('.reveal .slides section.present p');
  const faces = [...document.fonts].filter((f) => f.family.replace(/["']/g, '') === family);
  await Promise.all(faces.map((f) => f.load().catch(() => null)));
  const cs = getComputedStyle(p), k = p.getBoundingClientRect().width / p.offsetWidth;
  const range = document.createRange(); range.selectNodeContents(p);
  const probe = (list) => { const s = document.createElement('span'); s.textContent = p.textContent;
    s.style.cssText = `position:absolute; visibility:hidden; white-space:nowrap; font-size:${cs.fontSize}; font-weight:${cs.fontWeight}; font-family:${list}`;
    document.body.append(s); const w = s.getBoundingClientRect().width; s.remove(); return w; };
  return { family: cs.fontFamily, faces: faces.map((f) => [String(f.weight), f.style, f.status, f.src || '']),
           drawn: range.getBoundingClientRect().width / k, own: probe(`"${family}", sans-serif`), fallback: probe('sans-serif') };
}"""
THEME = {"name": "lettered", "label": "Lettered", "extends": "generic",
         "fonts": {"sans": '"KaTeX Main", sans-serif', "heading": '"Liberation Serif", serif'}}
# A theme naming a font that comes with the tool (app/theme/fonts/) and that the library does not hold.
SHIPPED_THEME = {"name": "shipped", "label": "Shipped", "extends": "generic", "fonts": {"sans": '"Liberation Mono", sans-serif'}}
# Each face of the family as the page has it, and whether the paragraph is as wide as that font makes it.
SHIPPED_DRAWN = """async () => {
  await document.fonts.ready;
  const p = document.querySelector('.reveal .slides section.present p');
  const faces = [...document.fonts].filter((f) => f.family.replace(/["']/g, '') === 'Liberation Mono');
  await Promise.all(faces.map((f) => f.load().catch(() => null)));
  return { family: getComputedStyle(p).fontFamily, faces: faces.map((f) => [String(f.weight), f.style, f.status]) };
}"""
# What the slide's paragraph is drawn in, in slide px: its text's width as drawn, and that text's width in the library font
# and in the fallback alone at the paragraph's size and weight; the faces of the family and their state.
DRAWN = """async () => {
  await document.fonts.ready;
  const p = document.querySelector('.reveal .slides section.present p'), h = document.querySelector('.reveal .slides section.present h2');
  const cs = getComputedStyle(p), k = p.getBoundingClientRect().width / p.offsetWidth;
  const range = document.createRange(); range.selectNodeContents(p);
  const probe = (family) => { const s = document.createElement('span'); s.textContent = p.textContent;
    s.style.cssText = `position:absolute; visibility:hidden; white-space:nowrap; font-size:${cs.fontSize}; font-weight:${cs.fontWeight}; font-family:${family}`;
    document.body.append(s); const w = s.getBoundingClientRect().width; s.remove(); return w; };
  return { family: cs.fontFamily, heading: getComputedStyle(h).fontFamily, drawn: range.getBoundingClientRect().width / k,
           own: probe('"KaTeX Main", sans-serif'), fallback: probe('sans-serif'),
           faces: [...document.fonts].filter((f) => f.family.replace(/["']/g, '') === 'KaTeX Main').map((f) => [String(f.weight), f.status]) };
}"""


def setup(work):
    """The library's fonts/ with the two files and its theme naming the family."""
    os.makedirs(os.path.join(work, "fonts"))
    for name in FILES:
        shutil.copyfile(os.path.join(KATEX, name), os.path.join(work, "fonts", name))
    os.makedirs(os.path.join(work, "themes", "lettered"))
    with open(os.path.join(work, "themes", "lettered", "theme.json"), "w", encoding="utf-8") as f:
        json.dump(THEME, f, indent=2)
    os.makedirs(os.path.join(work, "themes", "shipped"))
    with open(os.path.join(work, "themes", "shipped", "theme.json"), "w", encoding="utf-8") as f:
        json.dump(SHIPPED_THEME, f, indent=2)
    os.makedirs(os.path.join(work, "themes", "carl"))
    with open(os.path.join(work, "themes", "carl", "theme.json"), "w", encoding="utf-8") as f:
        json.dump(CARLITO_THEME, f, indent=2)


def status(url):
    try:
        with urllib.request.urlopen(url, timeout=30) as r:
            return r.status, r.read(), r.headers.get("Content-Type", "")
    except urllib.error.HTTPError as e:
        return e.code, b"", ""


def drawn(s, page, kind):
    """The slide's text in the library's font, in one browser."""
    s.goto("/presentations/fnt/?single#/0", "html.deck-ready", 300, page=page)
    got = page.evaluate(DRAWN)
    expect(got["family"].replace("'", '"').startswith('"KaTeX Main"') and ["400", "loaded"] in got["faces"],
           f"{kind}: the paragraph's font is the library's, its face loaded: {got['family']} {got['faces']}")
    expect(abs(got["drawn"] - got["own"]) <= max(2, got["own"] * 0.01) and abs(got["own"] - got["fallback"]) > 4,
           f"{kind}: the text is drawn as wide as the library font makes it ({got['drawn']:.1f} px; in it {got['own']:.1f}, in the fallback {got['fallback']:.1f})")
    expect(got["heading"].replace("'", '"').startswith('"Liberation Serif"'), f"{kind}: the heading in the theme's own heading list: {got['heading']}")
    expect(["700", "unloaded"] in got["faces"], f"{kind}: the bold face no text uses is not fetched on a slide: {got['faces']}")


def library_part(s):
    """The files read and served, the theme editor's list, the measuring page, validate's warning."""
    found = {f["file"]: (f["family"], f["weight"], f["style"]) for f in typefaces.library(s.work)}
    expect(found == {"KaTeX_Main-Regular.ttf": ("KaTeX_Main", 400, "normal"), "KaTeX_Main-Bold.woff2": ("KaTeX_Main", 700, "normal")},
           f"the library's fonts read (the .ttf by its name table, the .woff2 by its name): {found}")
    code, body, kind = status(s.base + "/theme/looks/fonts/KaTeX_Main-Regular.ttf")
    with open(os.path.join(KATEX, FILES[0]), "rb") as f:
        same = body == f.read()
    expect(code == 200 and same and kind == "font/ttf", f"the font file served: {code} {kind} {len(body)} bytes")
    expect(status(s.base + "/theme/looks/fonts/nothing.ttf")[0] == 404 and status(s.base + "/theme/looks/fonts/..%2Flibrary.json")[0] == 404,
           "a font file the library does not hold is not served")
    css = status(s.base + "/theme/looks/theme/lettered.css")[1].decode()
    expect(css.count('font-family: "KaTeX Main"') == 2 and 'url("/theme/looks/fonts/KaTeX_Main-Bold.woff2"); font-weight: 700' in css,
           f"the theme's CSS declares the family's two files under the theme's name for it: {css[:300]!r}")
    listed = fixture.get(s.base + "/api/looks")["fonts"]
    expect(listed[:1] == ["KaTeX_Main"], f"the theme editor's font list starts with the library's own: {listed[:3]}")
    stray = os.path.join(s.work, "fonts", "notes.txt")
    with open(stray, "w", encoding="utf-8") as f:
        f.write("not a font\n")
    said = [w["text"] for w in fixture._format.validate(s.work).items if w["file"].endswith("notes.txt")]
    os.remove(stray)
    expect(len(said) == 1 and "not a font file" in said[0], f"./slide validate warns about a file in fonts/ that is not a font: {said}")
    # The measuring page: every face declared is loaded before it measures, the bold one that no text uses too.
    page = s.goto("/presentations/fnt/?measure", "html.deck-measured", page=s.page, state="attached")
    faces = page.evaluate("[...document.fonts].filter((f) => f.family.replace(/[\"']/g, '') === 'KaTeX Main').map((f) => [String(f.weight), f.status])")
    expect(sorted(faces) == [["400", "loaded"], ["700", "loaded"]] and page.evaluate("SlideMeasure.error") == "",
           f"the measuring page loaded every face of the library's font before measuring: {faces}")


def exported(s):
    """./slide export: the font files inside the one file, drawn from there with no server."""
    out = os.path.join(s.scratch, "fnt.html")
    done = subprocess.run([sys.executable, "-B", os.path.join(fixture.deck.ROOT, "app", "backend", "deck.py"), "export", "fnt", "--out", out, "--no-copy", "--no-posters", "--no-thumbs"],
                          capture_output=True, text=True, timeout=300, env={**os.environ, "SLIDE_DECK_HOME": s.work})
    page = fixture.read(out) if os.path.isfile(out) else ""
    expect(done.returncode == 0 and "data:font/ttf;base64," in page and "data:font/woff2;base64," in page and "/theme/looks/fonts/" not in page,
           f"the export holds the library's font files: {done.returncode} {done.stderr[-300:]}")
    view = s.new_page()
    view.goto("file://" + out)
    view.wait_for_selector("html.deck-ready")
    got = view.evaluate(DRAWN)
    expect(["400", "loaded"] in got["faces"] and abs(got["drawn"] - got["own"]) <= max(2, got["own"] * 0.01) and abs(got["own"] - got["fallback"]) > 4,
           f"the exported file draws the text in the library's font with no server: {got}")
    view.context.close()


def shipped_part(s):
    """The fonts that come with the tool (app/theme/fonts/): Liberation Sans, Serif and Mono, four faces each, with their
    licence; a theme naming one draws in it served and in an exported file with nothing in the library; the library's own
    file of the same name wins."""
    found = {(f["family"], f["weight"], f["style"]) for f in typefaces.shipped()}
    want = {(family, weight, style) for family in ("LiberationSans", "LiberationSerif", "LiberationMono", "Carlito", "Caladea", "Inter")
            for weight in (400, 700) for style in ("normal", "italic")}
    others = sorted(f["file"] for f in typefaces.shipped() if not f["file"].endswith(".woff2"))
    woff2 = {(f["family"], f["weight"], f["style"]) for f in typefaces.shipped() if f["file"].endswith(".woff2")}
    expect(found == want and woff2 == {w for w in want if w[0] != "Inter"} and len(typefaces.shipped()) == len(want)
           and others == ["Inter-Bold.woff", "Inter-BoldItalic.woff", "Inter-Italic.woff", "Inter-Regular.woff"],
           f"the tool's fonts: Liberation Sans, Serif and Mono, Carlito and Caladea, four WOFF2 faces each, and Inter's four as WOFF, one file a face: {sorted(found)} {others}")
    licences = {name: os.path.join(typefaces.SHIPPED, f"{name}-OFL.txt") for name in ("Liberation", "Carlito", "Caladea", "Inter")}
    words = {name: fixture.read(path) if os.path.isfile(path) else "" for name, path in licences.items()}
    expect(all("SIL OPEN FONT LICENSE Version 1.1" in text for text in words.values()) and "Reserved Font Name Liberation" in words["Liberation"]
           and words["Carlito"].startswith("Copyright 2013 The Carlito Project Authors") and words["Caladea"].startswith("Copyright 2012 The Caladea Project Authors")
           and words["Inter"].startswith("Copyright 2016 The Inter Project Authors"),
           f"each family's licence (OFL 1.1, with its copyright lines) is beside them: {[n for n, t in words.items() if not t]}")
    expect(typefaces.where("Liberation Mono", s.work) == "shipped" and typefaces.where("KaTeX Main", s.work) == "library"
           and typefaces.where("Carlito", s.work) == "shipped" and typefaces.where("Caladea", s.work) == "shipped",
           f"where(): the tool's own fonts (Carlito and Caladea too, nothing installed) are 'shipped', the library's 'library': "
           f"{typefaces.where('Liberation Mono', s.work)!r} {typefaces.where('Carlito', s.work)!r} {typefaces.where('Caladea', s.work)!r}")
    code, body, kind = status(s.base + "/theme/looks/fonts/LiberationMono-Bold.woff2")
    with open(os.path.join(typefaces.SHIPPED, "LiberationMono-Bold.woff2"), "rb") as f:
        same = body == f.read()
    expect(code == 200 and same and kind == "font/woff2", f"the tool's font file served where a library's is: {code} {kind} {len(body)} bytes")
    css = status(s.base + "/theme/looks/theme/shipped.css")[1].decode()
    expect(css.count('font-family: "Liberation Mono"') == 4 and 'url("/theme/looks/fonts/LiberationMono-BoldItalic.woff2"); font-weight: 700; font-style: italic' in css,
           f"a theme naming the tool's font declares its four faces: {css[:400]!r}")
    generic = status(s.base + "/theme/looks/theme/generic.css")[1].decode()
    expect(generic.count("@font-face") == 4 and generic.count('font-family: "Inter"; src: url("/theme/looks/fonts/Inter-') == 4 and 'font-family: "Liberation Serif"; src' not in generic,
           f"the generic theme loads Inter, its font, and not a tool's font that is a fallback down a list (its serif: Georgia, …, Liberation Serif): {generic[:400]!r}")
    listed =fixture.get(s.base + "/api/looks")["fonts"]
    expect(listed[:5] == ["KaTeX_Main", "Inter", "Carlito", "Caladea", "Liberation Sans"] and listed.count("Liberation Mono") == 1,
           f"the theme editor's font list: the library's own, then the tool's: {listed[:5]}")
    page = s.goto("/presentations/mono/?single#/0", "html.deck-ready", 300, page=s.page)
    got = page.evaluate(SHIPPED_DRAWN)
    expect(got["family"].replace("'", '"').startswith('"Liberation Mono"') and ["400", "normal", "loaded"] in got["faces"] and len(got["faces"]) == 4,
           f"served: the paragraph drawn in the tool's font from its own file: {got}")
    out = os.path.join(s.scratch, "mono.html")
    done = subprocess.run([sys.executable, "-B", os.path.join(fixture.deck.ROOT, "app", "backend", "deck.py"), "export", "mono", "--out", out, "--no-copy", "--no-posters", "--no-thumbs"],
                          capture_output=True, text=True, timeout=300, env={**os.environ, "SLIDE_DECK_HOME": s.work})
    text = fixture.read(out) if os.path.isfile(out) else ""
    expect(done.returncode == 0 and text.count('font-family: "Liberation Mono"; src: url(data:font/woff2;base64,') == 4 and "/theme/looks/fonts/" not in text,
           f"the exported file holds the tool's four faces inside: {done.returncode} {done.stderr[-300:]}")
    view = s.new_page()
    view.goto("file://" + out)
    view.wait_for_selector("html.deck-ready")
    got = view.evaluate(SHIPPED_DRAWN)
    expect(["400", "normal", "loaded"] in got["faces"], f"the exported file draws in the tool's font with no server: {got}")
    view.context.close()
    # The library's own file of the same family wins: the theme's CSS names it alone, and its name is served from the library.
    own = os.path.join(s.work, "fonts", "LiberationMono-Bold.woff2")
    shutil.copyfile(os.path.join(KATEX, "KaTeX_Main-Bold.woff2"), own)
    try:
        css = status(s.base + "/theme/looks/theme/shipped.css")[1].decode()
        body = status(s.base + "/theme/looks/fonts/LiberationMono-Bold.woff2")[1]
        with open(own, "rb") as f:
            same = body == f.read()
        expect(css.count('font-family: "Liberation Mono"') == 1 and same, f"the library's own Liberation Mono wins over the tool's: {same} {css[:300]!r}")
        expect(typefaces.where("Liberation Mono", s.work) == "library", "where(): the library's own wins")
    finally:
        os.remove(own)


def inter_part(s):
    """Inter, the generic theme's font, comes with the tool: a talk in the generic theme draws in it in the viewer and the
    editor with nothing installed, and its exported HTML file holds Inter's faces and draws in it with no server."""
    for where, ready in (("/presentations/gen/?single#/0", "html.deck-ready"), ("/editor/?talk=gen", "html.deck-ready.editing")):
        page = s.goto(where, ready, 400, page=s.page)
        got = page.evaluate(DRAWN_IN, ["Inter", ""])
        expect(got["family"].startswith("Inter") and ["400", "normal", "loaded"] in [f[:3] for f in got["faces"]] and len(got["faces"]) == 4
               and abs(got["drawn"] - got["own"]) <= max(2, got["own"] * 0.01),
               f"{where}: the generic theme draws in the tool's Inter, its four faces declared: {got}")
    out = os.path.join(s.scratch, "gen.html")
    done = subprocess.run([sys.executable, "-B", os.path.join(fixture.deck.ROOT, "app", "backend", "deck.py"), "export", "gen", "--out", out, "--no-copy", "--no-posters", "--no-thumbs"],
                          capture_output=True, text=True, timeout=300, env={**os.environ, "SLIDE_DECK_HOME": s.work})
    text = fixture.read(out) if os.path.isfile(out) else ""
    expect(done.returncode == 0 and text.count('font-family: "Inter"; src: url(data:font/woff;base64,') == 4 and text.count('font-family: "Inter"; src:') == 4
           and "/theme/looks/fonts/" not in text,
           f"the exported file of a generic-theme talk holds Inter's four faces inside, each once, as WOFF: {done.returncode} {done.stderr[-300:]}")
    css = status(s.base + "/theme/looks/theme/generic.css")[1].decode()
    expect(css.count('font-family: "Inter"; src:') == 4 and all(f'url("/theme/looks/fonts/Inter-{face}.woff")' in css for face in ("Regular", "Bold", "Italic", "BoldItalic")),
           f"served: Inter's four faces declared once each, from its WOFF: {css[:400]!r}")
    view = s.new_page()
    view.goto("file://" + out)
    view.wait_for_selector("html.deck-ready")
    got = view.evaluate(DRAWN_IN, ["Inter", ""])
    expect(["400", "normal", "loaded"] in [f[:3] for f in got["faces"]] and abs(got["drawn"] - got["own"]) <= max(2, got["own"] * 0.01),
           f"the exported file draws in Inter with no server: {got}")
    view.context.close()
    # PowerPoint: Inter's four faces inside the file, each an Embedded OpenType part of the TrueType its WOFF unpacks to.
    sys.path.insert(0, fixture.deck.APP)
    from convert import deck_in, pptx_out  # noqa: PLC0415
    model = deck_in.read("gen")
    pptx_out.write(model, os.path.join(s.scratch, "gen.pptx"))
    said = " ".join(t for _n, t in model.simplified)
    with zipfile.ZipFile(os.path.join(s.scratch, "gen.pptx")) as z:
        pres, links, types = (z.read(n).decode() for n in ("ppt/presentation.xml", "ppt/_rels/presentation.xml.rels", "[Content_Types].xml"))
        parts = {n: z.read(n) for n in z.namelist() if n.startswith("ppt/fonts/")}
    listed = re.search(r'<p:embeddedFont><p:font typeface="Inter" pitchFamily="\d+" charset="0"/><p:regular r:id="(rId\d+)"/><p:bold r:id="(rId\d+)"/>'
                       r'<p:italic r:id="(rId\d+)"/><p:boldItalic r:id="(rId\d+)"/></p:embeddedFont>', pres)
    want = {}
    for k, (face, weight, italic) in enumerate((("Regular", 400, 0), ("Bold", 700, 0), ("Italic", 400, 1), ("BoldItalic", 700, 1))):
        target = re.search(f'Id="{listed[k + 1]}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="([^"]+)"', links) if listed else None
        eot = parts.get("ppt/" + target[1], b"") if target else b""
        font = typefaces.fontfile.sfnt(os.path.join(typefaces.SHIPPED, f"Inter-{face}.woff"))[0] or b"-"
        size, data = struct.unpack_from("<2I", eot, 0) if len(eot) >= 40 else (0, 0)
        got_italic, got_weight = (eot[27], struct.unpack_from("<I", eot, 28)[0]) if len(eot) >= 40 else (None, None)
        want[face] = bool(target and f'PartName="/ppt/{target[1]}" ContentType="application/x-fontdata"' in types and size == len(eot) and data == len(font)
                          and eot[-len(font):] == font and got_weight == weight and got_italic == italic)
    expect(listed and 'embedTrueTypeFonts="1"' in pres and all(want.values()) and len(parts) == 4,
           f"PowerPoint: Inter's four faces inside, from its WOFF, each a typed Embedded OpenType part: {want} {list(parts)} {pres[-400:]}")
    expect("The font Inter, which PowerPoint does not come with, is put inside the file as PowerPoint embeds fonts" in said and "Of Inter, only" not in said,
           f"PowerPoint: the notice says Inter is inside, all its faces: {said}")


def carlito_part(s):
    """Carlito and Caladea come with the tool (nothing installed, nothing in the library): a talk whose theme names Carlito
    draws in it in the viewer and the editor; an imported Calibri talk draws in Carlito, its report saying it comes with the
    tool, Cambria in Caladea the same."""
    sys.path.insert(0, fixture.deck.APP)
    from convert import deck_out, pptx_in  # noqa: PLC0415
    for where, ready in (("/presentations/carl/?single#/0", "html.deck-ready"), ("/editor/?talk=carl", "html.deck-ready.editing")):
        page = s.goto(where, ready, 400, page=s.page)
        got = page.evaluate(DRAWN_IN, ["Carlito", ""])
        expect(got["family"].startswith("Carlito") and ["400", "normal", "loaded"] in [f[:3] for f in got["faces"]] and len(got["faces"]) == 4
               and abs(got["drawn"] - got["own"]) <= max(2, got["own"] * 0.01) and abs(got["own"] - got["fallback"]) > 4,
               f"{where}: a theme naming Carlito draws in the tool's Carlito, its four faces declared: {got}")
    if typefaces.where("Calibri") or typefaces.where("Cambria"):
        print("  (not here: Calibri or Cambria is installed, so the shipped stand-ins are not what draws an import)")
        return
    source = os.path.join(s.scratch, "calibri-shipped.pptx")
    pptx_samples.lettered(source, fonts=("Cambria", "Calibri"))
    name, _written = deck_out.write(pptx_in.read(source), "calibri-shipped")
    report = fixture.read(os.path.join(s.work, "presentations", name, "import-report.md"))
    expect(report.count("Calibri is neither installed here nor in the library's fonts folder: Carlito, which has the same letter widths and comes with the tool") == 1
           and report.count("Cambria is neither installed here nor in the library's fonts folder: Caladea, which has the same letter widths and comes with the tool") == 1,
           f"the import's report: Carlito and Caladea stand in, from the tool, each said once: {report}")
    css = status(s.base + f"/theme/looks/theme/{name}.css")[1].decode()
    expect(css.count('font-family: "Carlito"; src: url("/theme/looks/fonts/Carlito-') == 4 and css.count('font-family: "Caladea"; src: url("/theme/looks/fonts/Caladea-') == 4,
           f"the import's theme declares the tool's Carlito and Caladea: {css[:500]!r}")
    page = s.goto(f"/presentations/{name}/?single#/0", "html.deck-ready", 400, page=s.page)
    got = page.evaluate(DRAWN_IN, ["Carlito", "Plain words in the text's font"])
    expect(re.sub("[\"']", "", got["family"]).startswith("Calibri, Carlito,") and any(f[2] == "loaded" for f in got["faces"])
           and abs(got["drawn"] - got["own"]) <= max(2, got["own"] * 0.01) and abs(got["own"] - got["fallback"]) > 4,
           f"the imported Calibri talk draws in the tool's Carlito, offline: {got}")


def imported(s):
    """A PowerPoint file's fonts through deck_out: the theme it writes and the report's sentences; then exported again."""
    sys.path.insert(0, fixture.deck.APP)
    from convert import beamer_in, beamer_out, deck_in, deck_out, pptx_in, pptx_out  # noqa: PLC0415
    # (a stand-in Carlito: one of KaTeX's files under Carlito's name, which the library then holds as the family Carlito)
    shutil.copyfile(os.path.join(KATEX, "KaTeX_Main-Regular.woff2"), os.path.join(s.work, "fonts", "Carlito-Regular.woff2"))
    source = os.path.join(s.scratch, "calibri.pptx")
    pptx_samples.lettered(source, fonts=("Cambria", "Calibri"))
    model = pptx_in.read(source)
    runs = {r.text: r.font for sl in model.slides for b in sl.boxes for p in b.paragraphs for r in p.runs}
    expect(model.theme.fonts == {"heading": "Cambria", "body": "Calibri"} and runs.get("Words in the heading's font") == "heading"
           and runs.get("Words in a font of their own") == "Comic Neue", f"the file's fonts in the model: {model.theme.fonts} {runs}")
    name, written = deck_out.write(model, "calibri")
    theme = json.load(open(os.path.join(s.work, "themes", name, "theme.json"), encoding="utf-8")) if os.path.isfile(os.path.join(s.work, "themes", name, "theme.json")) else {}
    talk = json.load(open(os.path.join(s.work, "presentations", name, "presentation.json"), encoding="utf-8"))
    report = fixture.read(os.path.join(s.work, "presentations", name, "import-report.md"))
    fonts = theme.get("fonts") or {}
    expect(talk["theme"]["name"] == name and theme.get("extends") == "generic" and fonts.get("sans", "").startswith('"Calibri", "Carlito", ')
           and fonts.get("heading") == '"Cambria", "Caladea"' and fonts.get("mono", "").startswith("ui-monospace") and os.path.join(s.work, "themes", name) in written,
           f"the import's own theme names the file's fonts, Carlito after Calibri: {talk['theme']} {theme}")
    expect(report.count("Calibri is neither installed here nor in the library's fonts folder: Carlito, which has the same letter widths, stands in for it") == 1
           and report.count("Cambria is neither installed here nor in the library's fonts folder: Caladea, which has the same letter widths and comes with the tool") == 1
           and report.count("Text in Comic Neue is in the theme's font") == 1, f"the report says each font once: {report}")
    text = "".join(fixture.read(os.path.join(root, f)) for root, _d, files in os.walk(os.path.join(s.work, "slides", name)) for f in files if f == "slide.html")
    expect('<span class="font-heading">Words in the heading' in text and "<code>print(42)</code>" in text and "Comic" not in text,
           f"a run in the heading's font has its class, code is code: {text}")
    css = status(s.base + f"/theme/looks/theme/{name}.css")[1].decode()
    expect('font-family: "Carlito"; src: url("/theme/looks/fonts/Carlito-Regular.woff2")' in css, f"the import's theme loads the library's Carlito: {css[:300]!r}")
    found = fixture._format.validate(s.work)
    expect(not found.errors, f"the library is valid with the import's theme: {[e['text'] for e in found.errors][:3]}")
    # Arial: Liberation Sans, which comes with the tool (installed here or not), its four faces in the import's theme.
    if typefaces.where("Arial") == "":
        source = os.path.join(s.scratch, "arial.pptx")
        pptx_samples.lettered(source)
        name, _written = deck_out.write(pptx_in.read(source), "arial")
        report = fixture.read(os.path.join(s.work, "presentations", name, "import-report.md"))
        expect(report.count("Arial is neither installed here nor in the library's fonts folder: Liberation Sans, which has the same letter widths and comes "
                            "with the tool, stands in for it on every computer") == 1,
               f"Arial: Liberation Sans stands in, said once, as coming with the tool: {report}")
        css = status(s.base + f"/theme/looks/theme/{name}.css")[1].decode()
        expect(css.count('font-family: "Liberation Sans"; src: url("/theme/looks/fonts/LiberationSans-') == 4, f"the import's theme draws Arial's text in the tool's Liberation Sans: {css[:400]!r}")
        tex = os.path.join(s.scratch, "helvet.tex")
        with open(tex, "w", encoding="utf-8") as f:
            f.write("\\documentclass{beamer}\n\\usepackage{helvet}\n\\usepackage{courier}\n\\begin{document}\n\\begin{frame}{Fonts}\nWords\n\\end{frame}\n\\end{document}\n")
        model = beamer_in.read(tex)
        expect(model.theme.fonts == {"body": "Helvetica", "heading": "Helvetica", "mono": "Courier"}, f"a Beamer file's font packages in the model: {model.theme.fonts}")
        name, _written = deck_out.write(model, "helvet")
        report = fixture.read(os.path.join(s.work, "presentations", name, "import-report.md"))
        expect("Helvetica is neither installed here nor in the library's fonts folder: Liberation Sans, which has the same letter widths and comes with the tool" in report
               and "Courier is neither installed here nor in the library's fonts folder: Liberation Mono, which has the same letter widths and comes with the tool" in report,
               f"Helvetica and Courier: Liberation Sans and Mono stand in, from the tool: {report}")
    else:
        print("  (not here: Arial is installed, so its stand-in is not needed)")
    # Export: PowerPoint names the theme's fonts and says the one it does not come with; Beamer names Carlito's package.
    again = os.path.join(s.scratch, "calibri-again.pptx")
    model = deck_in.read("calibri")
    pptx_out.write(model, again)
    with zipfile.ZipFile(again) as z:
        xml = z.read("ppt/theme/theme1.xml").decode()
        slides = "".join(z.read(n).decode() for n in z.namelist() if n.startswith("ppt/slides/slide"))
    expect('<a:majorFont><a:latin typeface="Cambria"/>' in xml and '<a:minorFont><a:latin typeface="Calibri"/>' in xml and '<a:latin typeface="+mj-lt"/>' in slides,
           f"PowerPoint: the theme's fonts by name, a run in the heading's font as the theme's: {xml[xml.find('fontScheme'):][:200]}")
    expect(not any("PowerPoint does not come with" in t and re.search("Cambria|Calibri", t) for _n, t in model.simplified),
           f"Cambria and Calibri are PowerPoint's own: not said {model.simplified}")
    # PowerPoint: the fonts it does not come with put inside the file: the library's KaTeX Main from its .ttf (its bold is
    # only WOFF2), the tool's Liberation Serif from this computer's own copy where fontconfig has one (the tool's are WOFF2).
    model = deck_in.read("fnt")
    pptx_out.write(model, os.path.join(s.scratch, "fnt.pptx"))
    said = " ".join(t for _n, t in model.simplified)
    with zipfile.ZipFile(os.path.join(s.scratch, "fnt.pptx")) as z:
        pres = z.read("ppt/presentation.xml").decode()
        inside = [n for n in z.namelist() if n.startswith("ppt/fonts/")]
    serif = [p for p in typefaces.installed_files("Liberation Serif") if p.lower().endswith(".ttf")]
    expect('<p:font typeface="KaTeX Main"' in pres and "Of KaTeX Main, only the regular face is inside the file" in said
           and (('<p:font typeface="Liberation Serif"' in pres and len(inside) == 5 and "The fonts Liberation Serif and KaTeX Main, which PowerPoint does not come with, are put inside the file" in said)
                if len(serif) >= 4 else ("The font Liberation Serif, which PowerPoint does not come with, is not put inside the file: it is here only as WOFF2" in said and len(inside) == 1)),
           f"PowerPoint: the library's font inside (its regular face), the tool's from this computer's copy or said: {inside} {said}")
    model = deck_in.read("calibri")
    beamer_out.write(model, os.path.join(s.scratch, "calibri.tex"))
    tex = fixture.read(os.path.join(s.scratch, "calibri.tex"))
    expect("\\usepackage[sfdefault]{carlito}" in tex and any("Calibri is drawn in Carlito" in t for _n, t in model.simplified),
           f"Beamer: Calibri by pdflatex's carlito package, said: {model.simplified}")
    model = deck_in.read("fnt")
    beamer_out.write(model, os.path.join(s.scratch, "fnt.tex"))
    expect(any("KaTeX Main has no standard package for pdflatex" in t for _n, t in model.simplified), f"Beamer: a font without a package said: {model.simplified}")


def main():
    fixture.options()
    if not all(os.path.isfile(os.path.join(KATEX, f)) for f in FILES):
        print(f"fonts: skipped: the test fonts {', '.join(FILES)} are not in {KATEX} (./install fetches KaTeX)")
        return 0
    s = fixture.session(slides=SLIDES, talks=TALK, setup=setup)
    drawn(s, s.page, s.kind)
    library_part(s)
    shipped_part(s)
    carlito_part(s)
    inter_part(s)
    exported(s)
    imported(s)
    # The other browser last: under the suite one browser is open at a time, and opening it closes this one's pages.
    for kind in fixture.BOTH:
        if kind != s.kind:
            drawn(s, s.new_page(kind=kind), kind)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
