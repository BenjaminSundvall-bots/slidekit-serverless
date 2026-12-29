#!/usr/bin/env python3
"""PowerPoint export (app/convert/: deck_in → the model → pptx_out; ./slide export --pptx), without a
browser, in a temporary copy of the examples only:

- the model deck_in makes of a presentation written here with a slide of every kind (boxes, their
  kinds, roles and places), boxes measured elsewhere used instead of the estimate, and the stamped HTML;
- the tutorial, the pitch and that presentation exported, each file read back with zipfile and
  ElementTree: every part well-formed, every relationship's target there, every part's content type
  declared, slides in order, hidden slides, sections, placeholders at the layout's areas, a hand-placed
  box at its place, the runs' looks, list levels, the table's merges, pictures byte for byte, notes, the
  order PowerPoint requires inside spPr, pPr and rPr, the report's lines and the refusals.

usage: python3 -B tests/convert-out-check.py
"""
import contextlib
import io
import json
import os
import re
import sys
import tempfile
import zipfile
import xml.etree.ElementTree as ET

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-convert-out-")
for key, value in (("XDG_CONFIG_HOME", "config"), ("XDG_DATA_HOME", "data"), ("SLIDE_DECK_HOME", "examples")):
    os.environ[key] = os.path.join(scratch, value)
os.environ["SLIDE_DECK_CONFIG_DIR"] = os.path.join(scratch, "config", "slide-deck")
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import kinds_sample  # noqa: E402
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
import convert  # noqa: E402
from convert import cli, deck_in, pptx_in, pptx_out  # noqa: E402

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
P = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
EMU = 9525  # per px of a 1280 px slide
# The order of children ECMA-376 requires (a part of it: what the writer makes).
ORDER = {A + "rPr": ["ln", "noFill", "solidFill", "effectLst", "highlight", "uLn", "latin", "ea", "cs", "sym", "hlinkClick"],
         P + "spPr": ["xfrm", "custGeom", "prstGeom", "noFill", "solidFill", "blipFill", "ln", "effectLst"],
         A + "pPr": ["lnSpc", "spcBef", "spcAft", "buClr", "buSzPct", "buFont", "buNone", "buAutoNum", "buChar", "tabLst", "defRPr"],
         A + "ln": ["noFill", "solidFill", "prstDash", "round", "bevel", "miter", "headEnd", "tailEnd"]}
PNG, GIF, WEBP, SVG, FILES, OUTLINE = kinds_sample.PNG, kinds_sample.GIF, kinds_sample.WEBP, kinds_sample.SVG, kinds_sample.FILES, kinds_sample.OUTLINE


def library():
    """The examples copied, and the presentation "kinds" (kinds_sample) written beside them."""
    work = fixture.examples_copy(scratch)
    kinds_sample.write(work)
    return work


def run(*argv):
    """./slide export with these arguments, --no-browser added to --pptx (the estimate: no browser here;
    convert-page-check measures): (exit code, what it printed)."""
    said = io.StringIO()
    with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
        try:
            code = cli.export(list(argv) + (["--no-browser"] if "--pptx" in argv else []))
        except SystemExit as e:
            code = e.code
    return code, said.getvalue()


def package(path, what):
    """The file read back: {part: bytes}; every part well-formed, targets there, types declared, elements in order."""
    z = zipfile.ZipFile(path)
    parts = {n: z.read(n) for n in z.namelist()}
    trees = {}
    for name, data in parts.items():
        if name.endswith((".xml", ".rels")):
            try:
                trees[name] = ET.fromstring(data)
            except ET.ParseError as e:
                expect(False, f"{what}: {name} is not well-formed: {e}")
    types = trees.get("[Content_Types].xml")
    expect(types is not None, f"{what}: no [Content_Types].xml")
    defaults = {t.get("Extension") for t in types if t.tag.endswith("Default")} if types is not None else set()
    overrides = {t.get("PartName").lstrip("/") for t in types if t.tag.endswith("Override")} if types is not None else set()
    missing_type = [n for n in parts if n != "[Content_Types].xml" and n not in overrides and n.rsplit(".", 1)[-1] not in defaults]
    expect(not missing_type, f"{what}: parts without a content type: {missing_type[:5]}")
    expect(not [n for n in overrides if n not in parts], f"{what}: content types for parts that are not there")
    gone = []
    for name, tree in trees.items():
        if not name.endswith(".rels"):
            continue
        base = os.path.dirname(os.path.dirname(name))
        for r in tree:
            if r.get("TargetMode") != "External":
                target = os.path.normpath(os.path.join(base, r.get("Target"))).lstrip("/") if not r.get("Target").startswith("/") else r.get("Target")[1:]
                if target not in parts:
                    gone.append(f"{name} → {r.get('Target')}")
        for part_name, part in ((n, t) for n, t in trees.items() if n == os.path.join(base, os.path.basename(name)[:-5])):
            ids = {r.get("Id") for r in tree}
            used = {e.get(RID) for e in part.iter() if e.get(RID)} | {e.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed") for e in part.iter() if e.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")}
            expect(used <= ids, f"{what}: {part_name} names relationships it does not have: {sorted(used - ids)}")
    expect(not gone, f"{what}: relationships to parts that are not there: {gone[:5]}")
    wrong = []
    for name, tree in trees.items():
        for el in tree.iter():
            want = ORDER.get(el.tag)
            if want:
                seen = [c.tag.split("}")[1] for c in el if c.tag.split("}")[1] in want]
                if seen != sorted(seen, key=want.index):
                    wrong.append(f"{name}: {el.tag.split('}')[1]} {seen}")
    expect(not wrong, f"{what}: children out of the schema's order: {wrong[:3]}")
    return parts, trees


def slides_of(trees):
    """The slides' parts in the presentation's order."""
    pres, rels = trees["ppt/presentation.xml"], {r.get("Id"): r.get("Target") for r in trees["ppt/_rels/presentation.xml.rels"]}
    return ["ppt/" + rels[s.get(RID)] for s in pres.iter(P + "sldId")]


def text(tree):
    return "".join(t.text or "" for t in tree.iter(A + "t"))


def placeholder(tree, kind):
    for sp in tree.iter(P + "sp"):
        ph = sp.find(f"{P}nvSpPr/{P}nvPr/{P}ph")
        if ph is not None and ph.get("type", "body") == kind:
            return sp
    return None


def off(el):
    x = el.find(f".//{A}off")
    e = el.find(f".//{A}ext")
    return int(x.get("x")), int(x.get("y")), int(e.get("cx")), int(e.get("cy"))


def near(a, b, tolerance=2 * EMU):
    return all(abs(p - q) <= tolerance for p, q in zip(a, b))


def check_custom_size(work):
    """A size of one's own (1080x1920, portrait): the model 405 × 720 with its page's px; PowerPoint's slide 11.25 × 20 in
    (9525 EMU a px); the text box placed by hand at 100, 200 (inside the narrower slide) where it was, at 25400 EMU a unit."""
    with open(os.path.join(work, "presentations", "kinds", deck.PRES_FILE), encoding="utf-8") as f:
        data = json.load(f)
    data.pop("id", None)
    deck.save("upright", {**data, "title": "Upright", "size": "1080x1920", "outline": [{"slide": "kinds-hand"}]})
    model = deck_in.read("upright")
    expect((model.width, model.height, model.px) == (405.0, 720.0, (1080, 1920)), f"custom size: the model {model.width} × {model.height}, page {model.px}")
    out = os.path.join(scratch, "upright.pptx")
    pptx_out.write(model, out)
    with zipfile.ZipFile(out) as z:
        pres, slide = z.read("ppt/presentation.xml").decode(), z.read("ppt/slides/slide1.xml").decode()
    expect('<p:sldSz cx="10287000" cy="18288000"/>' in pres, f"custom size: PowerPoint's slide size {re.search(r'<p:sldSz[^>]*>', pres)}")
    expect('<a:off x="2540000" y="5080000"/>' in slide, f"custom size: the text box placed by hand at 100, 200 (2540000, 5080000 EMU): {re.findall(r'<a:off [^>]*>', slide)[:6]}")


def check_model():
    model = deck_in.read("kinds")
    s = {x.id: x for x in model.slides}
    expect([x.id for x in model.slides] == [o["slide"] for o in deck.walk(OUTLINE)], f"model: slides {[x.id for x in model.slides]}")
    expect([(x.title, x.start) for x in model.sections] == [("No section", 0), ("Text", 1), ("Text: Inner", 2), ("No section", 3)], f"model: sections {model.sections}")
    hand = s["kinds-hand"].boxes
    kinds = [(b.kind, b.shape) for b in hand]
    expect(kinds[:3] == [("title", ""), ("text", ""), ("text", "")] and ("shape", "star") in kinds and ("line", "arrow-line") in kinds and ("line", "elbow") in kinds,
           f"model: the hand-placed slide's boxes {kinds}")
    listed = hand[1]  # (its contents list, in the body area: the sections made again, the slide's own marked)
    expect(listed.contents == "current" and listed.area == "2" and [("".join(r.text for r in q.runs), q.level, q.list) for q in listed.paragraphs] == [("Text", 1, "number"), ("Inner", 2, "number")],
           f"model: the contents list {listed}")
    box = hand[2]
    expect((box.x, box.y, box.w, box.h, box.valign, box.fill, box.role) == (100, 200, 300, 150, "middle", "panel", ""), f"model: the text box {box}")
    red = next(b for b in hand if b.media and b.media.name == "red.png")
    expect((red.w, red.h, red.alt) == (200, 100, "A red bar"), f"model: a picture placed by width keeps its proportions: {red.w}×{red.h}")
    star = next(b for b in hand if b.shape == "star")
    expect(star.rotation == 30 and star.fill == "accent" and star.outline == "accent", f"model: the star's turn and colours {star}")
    arrow = next(b for b in hand if b.shape == "arrow-line")
    expect(arrow.ends == (800, 452, 600, 452) and arrow.heads == "end", f"model: the arrow's ends {arrow.ends} {arrow.heads}")
    member = next(b for b in hand if b.shape == "rect")
    expect((member.x, member.y) == (960, 410), f"model: a group's member is moved by the group's corner: {member.x}, {member.y}")
    cols = s["kinds-cols"].boxes
    expect([(b.kind, b.role, b.area) for b in cols] == [("title", "title", "1"), ("body", "body", "2"), ("picture", "", "2"), ("code", "", "3"), ("text", "", "3")]
           and cols[4].block == "alert", f"model: two columns, a titled block a box of its own {[(b.kind, b.role, b.area) for b in cols]}")
    expect(cols[1].y == 148 and abs(cols[1].h - 268) < 1 and cols[2].y >= 148 + 268 - 1, f"model: text and a picture share their column evenly: {cols[1]} {cols[2]}")
    runs = [r for para in s["kinds-runs"].boxes[1].paragraphs for r in para.runs]
    look = {r.text.strip(): r for r in runs}
    expect(look["bold"].bold and look["it"].italic and look["under"].underline and look["gone"].strike and look["accent"].colour == "accent"
           and look["red"].colour == "#ff0000" and look["marked"].highlight and look["ok"].highlight == "ok" and look["2"].baseline in ("sub", "sup")
           and look["code()"].code and look["a link"].link == "https://example.org/" and abs(look["big"].size - 32 * 1.25) < 0.01,
           f"model: the runs' looks {[(r.text, r.bold, r.colour, r.size) for r in runs][:6]}")
    levels = [(para.level, para.list) for para in s["kinds-runs"].boxes[1].paragraphs]
    expect(levels[1:6] == [(1, "bullet"), (2, "bullet"), (1, "bullet"), (1, "bullet"), (1, "number")], f"model: list levels {levels}")
    table = s["kinds-table"].boxes[1]
    expect(table.kind == "table" and table.rows[0][0].colspan == 2 and table.rows[0][1].covered and table.rows[1][0].rowspan == 2 and table.rows[2][0].covered,
           f"model: the table's merges {[[(c.colspan, c.rowspan, c.covered) for c in r] for r in table.rows]}")
    expect(model.estimated, "model: the estimate is not said")
    kept = [r.text for r in deck_in.tidy([deck_in.model.Run(" 10 kg \n\t and  more ")])]
    expect(kept == ["10 kg and  more"], f"model: a no-break space not kept: {kept!r}")
    # Measured boxes from elsewhere win over the estimate (a text placeholder as wide as its area at least, a picture
    # drawn whole inside its element's box); the stamped HTML marks exactly the keyed elements.
    keys = {b.key: b for b in cols}
    measured = {"kinds-cols": {"1": (70, 150, 500, 80, 30), "2": (70, 240, 500, 300, 0)}}
    again = {b.key: b for b in deck_in.read("kinds", measured).slides[4].boxes}
    expect((again["1"].x, again["1"].y, again["1"].w, again["1"].h, again["1"].size) == (64, 150, 552, 80, 30)
           and (again["2"].x, again["2"].y, again["2"].w, again["2"].h) == (70, 265, 500, 250) and (again["3"].x, again["3"].y) == (keys["3"].x, keys["3"].y),
           f"model: measured boxes not used: {[(k, b.x, b.y, b.w, b.h) for k, b in again.items()]}")
    expect(not deck_in.read("kinds", {x.id: {"0": (0, 0, 1, 1)} for x in model.slides}).estimated,
           "model: the estimate is said though the places were measured")
    stamped = deck_in.stamped("kinds-cols")
    expect(re.findall(r'data-k="(\d+)"', stamped) == ["0", "1", "2", "3", "4"] and '<img data-k="2" src="red.png"' in stamped, f"stamped HTML: {stamped[:300]}")
    # A picture with rounded corners (Box.radius) is a picture in a rounded rectangle, its corners as a share of its shorter side.
    red.radius = 20
    with tempfile.TemporaryDirectory() as folder:
        pptx_out.write(model, os.path.join(folder, "round.pptx"))
        with zipfile.ZipFile(os.path.join(folder, "round.pptx")) as z:
            written = z.read(f"ppt/slides/slide{[x.id for x in model.slides].index('kinds-hand') + 1}.xml").decode()
        back = pptx_in.read(os.path.join(folder, "round.pptx")).slides[[x.id for x in model.slides].index('kinds-hand')]
    pic = next(p for p in re.findall(r"<p:pic>.*?</p:pic>", written) if 'descr="A red bar"' in p)
    expect('<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 20000"/>' in pic, f"model: a picture's rounded corners: {pic[-200:]}")
    corners = [round(b.radius) for b in back.boxes if b.kind == "picture" and b.alt == "A red bar"]
    expect(corners == [20], f"model: a picture's rounded corners read back (Box.radius): {corners}")
    # A table's look as a browser drew it (Cell.edges, drawn_fill, drawn_colour) is a table style of the file's own, never
    # each cell's: it comes back as the theme's look, banded, its cells' own fill and side kept and no other.
    rule, bare = ("muted", 1.0, ""), ("", 0.0, "")
    drawn = lambda text, shade, ink, header=False, **own: deck_in.model.Cell([deck_in.model.Paragraph([deck_in.model.Run(text)])], header=header,  # noqa: E731
                                                                           edges={"top": bare, "right": bare, "bottom": rule, "left": bare}, drawn_fill=shade, drawn_colour=ink, **own)
    grid = [[drawn("Name", "accent", "background", True), drawn("Score", "accent", "background", True)], [drawn("Ada", "panel", "text"), drawn("3", "panel", "text", fill="#ff0000")],
            [drawn("Bob", "", "text"), drawn("4", "", "text", sides={"top": ("#c00000", 3.0, "")})], [drawn("Cy", "panel", "text"), drawn("5", "panel", "text")]]
    looked = deck_in.model.Presentation("looked", layouts={"plain": deck_in.model.Layout("plain")})
    looked.slides = [deck_in.model.Slide("s1", "plain", boxes=[deck_in.model.Box("table", 100, 100, 600, 200, rows=grid, size=24)])]
    with tempfile.TemporaryDirectory() as folder:
        pptx_out.write(looked, os.path.join(folder, "looked.pptx"))
        with zipfile.ZipFile(os.path.join(folder, "looked.pptx")) as z:
            styles, written = z.read("ppt/tableStyles.xml").decode(), z.read("ppt/slides/slide1.xml").decode()
        back = pptx_in.read(os.path.join(folder, "looked.pptx")).slides[0].boxes[0]
    sid = re.search(r"<a:tableStyleId>([^<]+)<", written)[1]
    expect(f'styleId="{sid}" styleName="slide-deck: the theme' in styles and "<a:band1H>" in styles and "<a:firstRow>" in styles
           and '<a:tcPr anchor="t"></a:tcPr>' in written, f"model: a drawn table's look as a style of its own: {styles[:300]}")
    cells = [(c.fill, deck_in.model.cell_lines(c), {r.colour for p in c.paragraphs for r in p.runs}) for row in back.rows for c in row]
    expect((back.plain, back.bands) == (False, True) and cells[3] == ("#ff0000", {}, {""}) and cells[5][1] == {"top": ("#c00000", 3.0, "")}
           and all(c == ("", {}, {""}) for k, c in enumerate(cells) if k not in (3, 5)), f"model: a drawn table read back as the theme's look: {back.plain} {back.bands} {cells}")


def check_kinds(work):
    out = os.path.join(scratch, "kinds.pptx")
    code, said = run("kinds", "--pptx", "--out", out)  # (the speaker notes by default: a PowerPoint file is presented from)
    expect(code == 0 and "wrote" in said and "listed in" in said and "with the speaker notes" in said, f"export --pptx: {code} {said}")
    parts, trees = package(out, "kinds")
    order = slides_of(trees)
    slides = [trees[p] for p in order]
    expect(len(slides) == 10, f"kinds: {len(slides)} slides")
    titles = [text(placeholder(s, "title")) if placeholder(s, "title") is not None else "" for s in slides]
    expect(titles[:6] == ["Every kind", "Runs and lists", "By hand", "A table", "Shared column", "Maths"], f"kinds: titles {titles}")
    expect(slides[9].get("show") == "0" and all(s.get("show") is None for s in slides[:9]), "kinds: the hidden slide is not hidden")
    # Placeholders at the layout's areas: on the slide and in its layout.
    lrels = lambda p: {r.get("Type").rsplit("/", 1)[1]: r.get("Target") for r in trees[os.path.dirname(p) + "/_rels/" + os.path.basename(p) + ".rels"]}  # noqa: E731
    cols_layout = trees["ppt/slideLayouts/" + os.path.basename(lrels(order[4])["slideLayout"])]
    two = json.load(open(os.path.join(deck.APP, "theme", "layouts", "two-col.json")))
    for slot, name in zip(two["slots"], ("Title", "Area 2", "Area 3")):
        sp = next((s for s in cols_layout.iter(P + "sp") if s.find(f"{P}nvSpPr/{P}cNvPr").get("name") == name), None)
        expect(sp is not None and near(off(sp), [slot[k] * EMU for k in ("x", "y", "w", "h")]), f"kinds: the layout's {name} is not at its place")
    expect(near(off(placeholder(slides[4], "title")), [64 * EMU, 36 * EMU, 1152 * EMU, 96 * EMU]), "kinds: the title placeholder is not at the title area")
    left = placeholder(slides[4], "body")
    expect(left is not None and text(left) == "Words first" and off(left)[:3] == (64 * EMU, 148 * EMU, 552 * EMU), "kinds: the left column's text is not in its placeholder")
    # A hand-placed box at its place; shapes as PowerPoint's presets; the unknown one a rectangle.
    box = next(sp for sp in slides[2].iter(P + "sp") if text(sp) == "In a box")
    expect(off(box) == (100 * EMU, 200 * EMU, 300 * EMU, 150 * EMU) and box.find(f".//{A}bodyPr").get("anchor") == "ctr", "kinds: the text box's place or alignment")
    presets = [g.get("prst") for g in slides[2].iter(A + "prstGeom")]
    expect(all(k in presets for k in ("star5", "heart", "wedgeRectCallout", "line", "bentConnector3")) and presets.count("rect") >= 3, f"kinds: presets {presets}")
    star = next(sp for sp in slides[2].iter(P + "sp") if (sp.find(f".//{A}prstGeom") is not None and sp.find(f".//{A}prstGeom").get("prst") == "star5"))
    expect(star.find(f".//{A}xfrm").get("rot") == str(30 * 60000), "kinds: the star is not turned")
    arrow = next(c for c in slides[2].iter(P + "cxnSp") if c.find(f".//{A}prstGeom").get("prst") == "line")
    expect(arrow.find(f".//{A}xfrm").get("flipH") == "1" and arrow.find(f".//{A}tailEnd") is not None and off(arrow)[:3] == (600 * EMU, 452 * EMU, 200 * EMU),
           "kinds: the arrow runs right to left with its head at its end")
    # Runs and lists.
    body = placeholder(slides[1], "body")
    rpr = {(r.find(A + "t").text or "").strip(): r.find(A + "rPr") for r in body.iter(A + "r")}
    expect(rpr["bold"].get("b") == "1" and rpr["it"].get("i") == "1" and rpr["under"].get("u") == "sng" and rpr["gone"].get("strike") == "sngStrike",
           "kinds: bold, italic, underline or strikethrough lost")
    expect(rpr["loud"].get("cap") == "all" and rpr["red"].get("cap") is None, f"kinds: All caps (its letters as typed) lost: {rpr['loud'].attrib}")
    expect(rpr["accent"].find(f"{A}solidFill/{A}schemeClr").get("val") == "accent1" and rpr["red"].find(f"{A}solidFill/{A}srgbClr").get("val") == "FF0000",
           "kinds: a theme colour or an own colour lost")
    expect(rpr["marked"].find(A + "highlight") is not None and rpr["ok"].find(f"{A}highlight/{A}schemeClr").get("val") == "accent4", "kinds: highlights lost")
    expect(rpr["big"].get("sz") == "3000" and rpr["2"].get("baseline") in ("-25000", "30000") and rpr["code()"].find(A + "latin") is not None, "kinds: size, sub/sup or code lost")
    links = {r.get("Id"): r for r in trees["ppt/slides/_rels/" + os.path.basename(order[1]) + ".rels"]}
    outside = links[rpr["a link"].find(A + "hlinkClick").get(RID)]
    inside = links[rpr["to the table"].find(A + "hlinkClick").get(RID)]
    expect(outside.get("TargetMode") == "External" and outside.get("Target") == "https://example.org/" and inside.get("Target") == os.path.basename(order[3]),
           "kinds: links lost")
    crossref = rpr["4"].find(A + "hlinkClick")  # (a cross reference, 2026-12-06: the number as made, its tooltip saying so)
    expect(crossref is not None and crossref.get("tooltip") == "The slide's number" and links[crossref.get(RID)].get("Target") == os.path.basename(order[3]),
           f"kinds: the cross reference is not the slide's number linking it: {crossref is not None and crossref.attrib}")
    check_comments(out, trees, order)
    levels =[(p.find(A + "pPr").get("lvl") if p.find(A + "pPr") is not None else None, [c.tag.split("}")[1] for c in list(p.find(A + "pPr") if p.find(A + "pPr") is not None else [])]) for p in body.iter(A + "p")]
    expect(levels[1][0] == "0" and "buChar" in levels[1][1] and levels[2][0] == "1" and levels[4] == ("0", ["lnSpc", "spcBef", "spcAft", "buNone"]) and levels[5][0] == "0" and "buAutoNum" in levels[5][1] and "buNone" in levels[0][1],
           f"kinds: list levels {levels}")
    expect(body.find(f".//{A}buAutoNum").get("startAt") == "3" and body.find(f".//{A}buAutoNum").get("type") == "alphaLcPeriod" and any(b.get("char") == "■" for b in body.iter(A + "buChar")) and any(p.find(A + "pPr") is not None and p.find(A + "pPr").get("algn") == "ctr" for p in body.iter(A + "p")),
           "kinds: the list's start or a centred paragraph lost")
    # The table's cells and merges.
    tbl = slides[3].find(f".//{A}tbl")
    cells = [[(c.get("gridSpan"), c.get("rowSpan"), c.get("hMerge"), c.get("vMerge"), text(c)) for c in tr] for tr in tbl.iter(A + "tr")]
    expect(cells[0][0] == ("2", None, None, None, "Wide") and cells[0][1][2] == "1" and cells[1][0] == (None, "2", None, None, "Tall") and cells[2][0][3] == "1"
           and cells[2][1][4] == "b3", f"kinds: the table {cells}")
    spaced = {(p.find(f"{A}pPr/{A}lnSpc/{A}spcPct").get("val") if p.find(f"{A}pPr/{A}lnSpc/{A}spcPct") is not None else None) for p in tbl.iter(A + "p") if text(p).strip()}
    expect(len(spaced) == 1 and None not in spaced and spaced != {"100000"}, f"kinds: the table's lines not the theme's (its line height over PowerPoint's 1.2): {spaced}")
    # Pictures byte for byte; SVG with its stand-in; notes; background; footer; sections.
    media = {n: d for n, d in parts.items() if n.startswith("ppt/media/")}
    for blob, name in ((PNG, "png"), (GIF, "gif"), (WEBP, "webp"), (SVG, "svg")):
        expect(blob in media.values(), f"kinds: the {name} picture is not in the file as it was")
    expect(any(e.tag.endswith("svgBlip") for e in slides[2].iter()), "kinds: the SVG is not an svgBlip")
    cut = next(pic for pic in slides[2].iter(P + "pic") if pic.find(f"{P}nvPicPr/{P}cNvPr").get("descr") == "cut")
    expect(off(cut) == (1050 * EMU, 560 * EMU, 100 * EMU, 100 * EMU) and cut.find(f".//{A}srcRect").attrib == {"t": "10000", "r": "20000", "b": "30000", "l": "40000"},
           "kinds: a cropped picture placed by hand keeps its box and its crop")
    heart = next(sp for sp in slides[2].iter(P + "sp") if text(sp) == "Love").find(f"{P}txBody/{A}bodyPr")
    expect(heart.get("wrap") == "none" and heart.get("lIns") == "0" and heart.find(A + "noAutofit") is not None,
           f"kinds: a shape's words may break inside it: {heart.attrib}")
    red = next(pic for pic in slides[2].iter(P + "pic") if pic.find(f"{P}nvPicPr/{P}cNvPr").get("descr") == "A red bar")
    expect(off(red) == (500 * EMU, 200 * EMU, 200 * EMU, 100 * EMU), f"kinds: a picture placed by width keeps its proportions: {off(red)}")
    notes = trees["ppt/notesSlides/" + os.path.basename(lrels(order[1])["notesSlide"])]
    expect("Say this." in text(notes) and "Slide notes" in text(notes) and "For readers." in text(notes), f"kinds: notes {text(notes)!r}")
    expect(slides[7].find(f".//{P}bg//{A}srgbClr").get("val") == "0B3954", "kinds: the slide's own background lost")
    expect(placeholder(slides[7], "dt") is None and text(placeholder(slides[1], "dt")) == "Kinds" and placeholder(slides[1], "sldNum") is not None
           and slides[1].find(f".//{A}fld[@type='slidenum']") is None and text(placeholder(slides[1], "sldNum")) == "2 / 9",
           f"kinds: the footer or the slide number (as words, counted without the hidden slide, as the tool counts): {text(placeholder(slides[1], 'sldNum'))!r}")
    sections = [(s.get("name"), len(list(s.iter("{http://schemas.microsoft.com/office/powerpoint/2010/main}sldId")))) for s in trees["ppt/presentation.xml"].iter("{http://schemas.microsoft.com/office/powerpoint/2010/main}section")]
    expect(sections == [("No section", 1), ("Text", 1), ("Text: Inner", 1), ("No section", 7)], f"kinds: sections {sections}")
    report = fixture.read(out + ".txt")
    # A paragraph that appears on a click: PowerPoint's plain Appear on that paragraph of its placeholder, on the first click.
    seq = next((c for c in slides[5].iter(P + "cTn") if c.get("nodeType") == "mainSeq"), None)
    effects = [c for c in slides[5].iter(P + "cTn") if c.get("presetClass") == "entr"]
    maths_body = placeholder(slides[5], "body")
    target = slides[5].find(f".//{P}spTgt")
    expect(seq is not None and len(effects) == 1 and effects[0].get("presetID") == "1" and effects[0].get("nodeType") == "clickEffect"
           and target is not None and maths_body is not None and target.get("spid") == maths_body.find(f"{P}nvSpPr/{P}cNvPr").get("id")
           and target.find(f"{P}txEl/{P}pRg").get("st") == "2" and slides[5].find(f".//{P}bldP").get("build") == "p",
           f"kinds: the click step {ET.tostring(slides[5].find(P + 'timing'), encoding='unicode')[:600] if slides[5].find(P + 'timing') is not None else None}")
    expect(slides[0].find(P + "timing") is None, "kinds: a slide without clicks has a timing")
    # The video and the sound inside the file, as PowerPoint embeds them.
    srels = {r.get("Id"): r for r in trees["ppt/slides/_rels/" + os.path.basename(order[6]) + ".rels"]}
    for kind, blob in (("video", FILES["kinds/media"]["clip.mp4"]), ("audio", FILES["kinds/media"]["sound.mp3"])):
        pic = next((pic for pic in slides[6].iter(P + "pic") if pic.find(f".//{A}{kind}File") is not None), None)
        held = pic is not None and pic.find(".//{http://schemas.microsoft.com/office/powerpoint/2010/main}media")
        ok = held is not None and held is not False and srels[held.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")].get("Target") \
            == srels[pic.find(f".//{A}{kind}File").get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}link")].get("Target")
        expect(ok and parts.get("ppt/media/" + srels[held.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")].get("Target").rsplit("/", 1)[1]) == blob
               and pic.find(f".//{A}blip") is not None, f"kinds: the {kind} is not inside the file as PowerPoint embeds it")
    # The sound with the slide and again, as PowerPoint's Playback → Start Automatically and Loop until Stopped; the video on a click.
    sound = next(pic for pic in slides[6].iter(P + "pic") if pic.find(f".//{A}audioFile") is not None).find(f"{P}nvPicPr/{P}cNvPr").get("id")
    timing = slides[6].find(P + "timing")
    calls = [c for c in timing.iter(P + "cTn") if c.get("presetClass") == "mediacall"] if timing is not None else []
    nodes = [n for n in timing.iter(P + "cMediaNode")] if timing is not None else []
    expect(len(calls) == 1 and calls[0].find(f".//{P}spTgt").get("spid") == sound and calls[0].find(f".//{P}cmd").get("cmd") == "playFrom(0.0)"
           and len(nodes) == 1 and nodes[0].find(f"{P}cTn").get("repeatCount") == "indefinite" and nodes[0].find(f".//{P}spTgt").get("spid") == sound,
           f"kinds: the sound with the slide and again {ET.tostring(timing, encoding='unicode')[:700] if timing is not None else None}")
    types = parts["[Content_Types].xml"].decode()
    expect('Extension="mp4" ContentType="video/mp4"' in types and 'Extension="mp3" ContentType="audio/mpeg"' in types, f"kinds: media content types {types[:400]}")
    # Equations as PowerPoint's own, as PowerPoint writes them: the text box in mc:Choice (Requires a14) with a14:m, the same
    # box with the TeX as text in mc:Fallback, one shape id; inline an m:oMath, a line of its own an m:oMathPara.
    MC, M, A14 = "{http://schemas.openxmlformats.org/markup-compatibility/2006}", "{http://schemas.openxmlformats.org/officeDocument/2006/math}", "{http://schemas.microsoft.com/office/drawing/2010/main}"
    alt = slides[5].find(f".//{MC}AlternateContent")
    choice, fallback = (alt.find(MC + "Choice"), alt.find(MC + "Fallback")) if alt is not None else (None, None)
    ids = [x.find(f"{P}sp/{P}nvSpPr/{P}cNvPr").get("id") if x is not None and x.find(f"{P}sp") is not None else None for x in (choice, fallback)]
    maths = [m for m in choice.iter(A14 + "m")] if choice is not None else []
    expect(choice is not None and choice.get("Requires") == "a14" and ids[0] and ids[0] == ids[1] and len(maths) == 6
           and sum(m[0].tag == M + "oMathPara" for m in maths) == 3 and "\\( a^2 \\)" in text(fallback) and "a^2" not in text(choice)
           and choice.find(f".//{M}nary") is not None and choice.find(f".//{M}rad/{M}deg") is not None and choice.find(f".//{M}m") is not None
           and "\\xrightarrow" in text(choice) and target.get("spid") == ids[0], f"kinds: the equations as PowerPoint's {ET.tostring(alt, encoding='unicode')[:500] if alt is not None else None}")
    for line in ("Slide 6: the equation \\( a \\xrightarrow{f} b \\) is written as TeX text", "Slide 7: the sound is inside the file", "a shape of the kind squiggle is a rectangle",
                 "Slide 5: the code is plain monospace text", "is WEBP", "is SVG", "Slide 3: a line's end joined to a shape where PowerPoint has no point to join", "under the line \"Slide notes\""):
        expect(line in report, f"kinds: the report lacks {line!r}:\n{report}")
    # Groups, attached ends, a table's widths and borders, the video's poster: carried, nothing said of them.
    group = slides[2].find(f".//{P}grpSp")
    inner = group.find(P + "grpSp") if group is not None else None  # (a group inside the group: one inside the other)
    expect(group is not None and len(group.findall(P + "sp")) == 1 and inner is not None and len(inner.findall(P + "sp")) == 2
           and "group" not in report and "Slide 7: the video is inside the file" not in report, f"kinds: the group with a group inside as a p:grpSp in a p:grpSp: {report}")
    free = next((p for p in slides[2].iter(A + "path") if p.find(A + "cubicBezTo") is not None), None)  # (the freeform: its own outline)
    expect(free is not None and [s.tag.rpartition('}')[2] for s in free] == ["moveTo", "cubicBezTo", "quadBezTo", "lnTo", "close"] and free.get("w") == "100000"
           and "kind path" not in report, f"kinds: a freeform shape as a:custGeom with its path: {free is not None and [s.tag.rpartition('}')[2] for s in free]}")
    joined = next((c for c in slides[2].iter(P + "cxnSp") if c.find(f".//{A}endCxn") is not None), None)
    expect(joined is not None and joined.find(f".//{A}stCxn") is None and joined.find(f".//{A}endCxn").attrib == {"id": box.find(f"{P}nvSpPr/{P}cNvPr").get("id"), "idx": "2"},
           "kinds: the elbow's end on the text box's bottom (its start on the star has no point to join)")
    grid = [int(c.get("w")) for c in tbl.iter(A + "gridCol")]
    edge = next(c for c in tbl.iter(A + "tc") if text(c) == "b2").find(f"{A}tcPr")
    expect(grid[0] == 2 * grid[1] == 2 * grid[2] and all(edge.find(f"{A}{s}/{A}prstDash") is not None for s in ("lnL", "lnR", "lnT", "lnB")), f"kinds: the table's widths and a cell's border {grid}")
    still = next(pic for pic in slides[6].iter(P + "pic") if pic.find(f".//{A}videoFile") is not None).find(f".//{A}blip").get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed")
    expect(parts.get("ppt/media/" + srels[still].get("Target").rsplit("/", 1)[1]) == FILES["kinds/media"]["still.png"], "kinds: the video's poster is not its still picture")
    # With --no-notes: no speaker notes, the slide notes still there; --with-notes is the default's file.
    code, said = run("kinds", "--pptx", "--no-notes", "--out", out)
    _parts, trees = package(out, "kinds without notes")
    notes = trees["ppt/notesSlides/notesSlide2.xml"]
    expect(code == 0 and "Say this." not in text(notes) and "For readers." in text(notes) and "speaker notes are not in the file (--no-notes)" in said,
           f"kinds: the speaker notes are in a copy with --no-notes: {said[-200:]}")
    code, said = run("kinds", "--pptx", "--with-notes", "--out", out)
    _parts, trees = package(out, "kinds with notes")
    expect(code == 0 and "Say this." in text(trees["ppt/notesSlides/notesSlide2.xml"]), "kinds: --pptx --with-notes has no speaker notes")
    # Presenter-only parts (Benjamin, 2026-12-08): ordinary content by default, --no-presenter leaves them out, apart
    # from --no-notes; --help says a copy to hand out is both.
    code, said = run("kinds", "--pptx", "--out", out)
    expect(code == 0 and "presenter-only parts are ordinary content in it; --no-presenter leaves them out; a copy to hand out is --no-notes --no-presenter" in said,
           f"kinds: the default export does not say the presenter-only parts are in it: {said[-300:]}")
    code, said = run("kinds", "--pptx", "--no-presenter", "--out", out)
    _parts, trees = package(out, "kinds without presenter-only parts")
    expect(code == 0 and "presenter-only parts are left out (--no-presenter)" in said and "Say this." in text(trees["ppt/notesSlides/notesSlide2.xml"]),
           f"kinds: --no-presenter is said, and keeps the speaker notes: {said[-300:]}")
    code, said = run("kinds", "--help")
    expect(code == 0 and "--no-presenter" in said and "a copy to hand out is --no-notes --no-presenter" in " ".join(said.split()), f"--help on --no-presenter: {said[-600:]}")
    # The refusals; the default place.
    for flags, words in ((["--pptx", "--with-notes", "--no-notes"], "--no-notes does not go with --with-notes"),
                         (["--no-notes"], "--no-notes goes with --pptx or --beamer"), (["--no-presenter"], "--no-presenter goes with --pptx or --beamer")):
        code, said = run("kinds", *flags)
        expect(code == 2 and words in said, f"export {flags}: not refused ({code}): {said[-200:]}")
    for clash in (["--pdf"], ["--slides-only"], ["--handout"], ["--open", "single"]):
        code, said = run("kinds", "--pptx", *clash)
        expect(code == 2 and "--pptx does not go with" in said, f"export --pptx {clash}: not refused ({code}): {said[-200:]}")
    code, said = run("kinds", "--pptx")
    expect(code == 0 and os.path.isfile(os.path.join(work, "presentations", "kinds", "exports", "kinds.pptx")), f"export --pptx to its default place: {said}")


def check_example(name):
    out = os.path.join(scratch, name + ".pptx")
    code, said = run(name, "--pptx", "--with-notes", "--out", out)
    expect(code == 0, f"{name}: export failed: {said}")
    _parts, trees = package(out, name)
    data = deck.bundle(name, everything=True)
    order = slides_of(trees)
    expect(len(order) == len(data["slides"]), f"{name}: {len(order)} slides for {len(data['slides'])}")
    hidden = [trees[p].get("show") == "0" for p in order]
    expect(hidden == [bool(s.get("hidden")) for s in data["slides"]], f"{name}: hidden slides")
    firsts = [deck.first_heading(s["text"]) for s in data["slides"]]
    got = [text(placeholder(trees[p], "title")) if placeholder(trees[p], "title") is not None else "" for p in order]
    same = sum(1 for a, b in zip(firsts, got) if a and a == b)
    expect(same >= len([f for f in firsts if f]) - 2, f"{name}: titles {list(zip(firsts, got))[:8]}")
    expect(trees["ppt/presentation.xml"].find(f".//{{http://schemas.microsoft.com/office/powerpoint/2010/main}}sectionLst") is not None, f"{name}: no sections")


MODERN = ('<p188:cmLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main">'
          '<p188:cm id="{{6C1D8E39-0000-4000-8000-000000000001}}" authorId="{{A1}}" created="2026-12-03T08:00:00.000" status="resolved"><pc:sldMkLst xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command">'
          '<pc:docMk/><pc:sldMk cId="0" sldId="257"/></pc:sldMkLst><p188:replyLst><p188:reply id="{{6C1D8E39-0000-4000-8000-000000000002}}" authorId="{{A1}}" created="2026-12-03T09:00:00.000">'
          '<p188:txBody><a:bodyPr/><a:p><a:r><a:t>Fixed it</a:t></a:r></a:p></p188:txBody></p188:reply></p188:replyLst>'
          '<p188:txBody><a:bodyPr/><a:p><a:r><a:t>{text}</a:t></a:r></a:p></p188:txBody></p188:cm></p188:cmLst>')
AUTHORS = ('<p188:authorLst xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main">'
           '<p188:author id="{A1}" name="Grace Hopper" initials="GH" userId="Grace Hopper" providerId="None"/></p188:authorLst>')


def check_comments(out, trees, order):
    """The kinds sample's comments (2026-12-06) as PowerPoint's comments, read back; and PowerPoint's newer threaded comments read."""
    rels =trees["ppt/slides/_rels/" + os.path.basename(order[2]) + ".rels"]
    part = next((os.path.normpath(os.path.join("ppt/slides", r.get("Target"))) for r in rels if r.get("Type", "").endswith("/comments")), "")
    cms = list(trees.get(part, []))
    pos = [(c.find(P + "pos").get("x"), c.find(P + "pos").get("y")) for c in cms] if cms else []
    authors = {a.get("id"): a.get("name") for a in trees.get("ppt/commentAuthors.xml", [])}
    expect(len(cms) == 2 and cms[0].findtext(P + "text") == "Resolved: To do: Make this bigger\nAnswer: Done: 24 px" and pos == [("600", "1200"), ("3600", "600")]
           and [authors.get(c.get("authorId")) for c in cms] == ["Ada", "slide-deck"],
           f"kinds: the comments are not PowerPoint's comments at their things: {part} {[c.findtext(P + 'text') for c in cms]} {pos} {authors}")
    back = pptx_in.read(out).slides[2]
    on = [b.kind for c in back.comments for b in back.boxes if c.on and b.id == c.on]
    expect([(c.text, c.kind, c.resolved, c.answer, c.by) for c in back.comments] == [("Make this bigger", "todo", True, "Done: 24 px", "Ada"), ("Room for a logo?", "note", False, "", "")]
           and on == ["text"], f"kinds: PowerPoint's comments read back: {back.comments} {on}")
    modern = os.path.join(scratch, "modern.pptx")
    with zipfile.ZipFile(out) as z, zipfile.ZipFile(modern, "w") as m:
        for name in z.namelist():
            data = z.read(name)
            if name == "ppt/_rels/presentation.xml.rels":
                data = data.replace(b"</Relationships>", b'<Relationship Id="rId99" Type="http://schemas.microsoft.com/office/2018/10/relationships/authors" Target="authors.xml"/></Relationships>')
            elif name == "ppt/slides/_rels/" + os.path.basename(order[0]) + ".rels":
                data = data.replace(b"</Relationships>", b'<Relationship Id="rId99" Type="http://schemas.microsoft.com/office/2018/10/relationships/comments" Target="../comments/modernComment_100_0.xml"/></Relationships>')
            m.writestr(name, data)
        m.writestr("ppt/authors.xml", AUTHORS)
        m.writestr("ppt/comments/modernComment_100_0.xml", MODERN.format(text="To do: Check the date"))
    first = pptx_in.read(modern).slides[0].comments
    expect([(c.text, c.kind, c.resolved, c.answer, c.by) for c in first] == [("Check the date", "todo", True, "Fixed it", "Grace Hopper")],
           f"PowerPoint's threaded comments, resolved with a reply: {first}")


PHOTO = fixture.png(160, 160, (0, 0, 0), noise=1)  # (random pixels: as large as a photo of its size, about 77 KB)
SHARED = {"shared/one": ("photo.png", "One"), "shared/two": ("photo.png", "Two"), "shared/three": ("again.png", "Three")}


def check_shared(work):
    """One picture on three slides (the third holds it under another name) is stored once in each export, by its content:
    the one-file HTML (data.files, each slide's deck-file:<hash>), PowerPoint (one ppt/media part, each slide's picture
    related to it) and Beamer's folder (one file, \\includegraphics of it on each frame); imported again, each slide gets a
    file of its own (deck_out: the later ones cloned from the first where the disk can, deck.copy_file), never one
    inode. Prints the sizes."""
    import base64  # noqa: PLC0415
    import hashlib  # noqa: PLC0415
    from convert import deck_out  # noqa: PLC0415
    for k, (folder, (file, title)) in enumerate(SHARED.items()):
        os.makedirs(os.path.join(work, "slides", folder))
        with open(os.path.join(work, "slides", folder, "slide.html"), "w", encoding="utf-8") as f:  # (each at a place of its own: one the same on every slide is the layout's)
            f.write(f'<section id="shared-{title.lower()}">\n  <div class="el el-text"><h2>{title}</h2></div>\n'
                    f'  <div class="el el-picture" style="position:absolute; left:{100 + 300 * k}px; top:200px; width:{160 + 40 * k}px"><img src="{file}" alt="The same photo"></div>\n</section>\n')
        with open(os.path.join(work, "slides", folder, file), "wb") as f:
            f.write(PHOTO)
    os.makedirs(os.path.join(work, "presentations", "shared"))
    with open(os.path.join(work, "presentations", "shared", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "shared-talk", "title": "Shared", "outline": [{"slide": f"shared-{t.lower()}"} for _f, t in SHARED.values()]}, f)
    deck._INDEX["at"] = deck._PRES["at"] = 0.0
    sizes = {}
    # PowerPoint: one media part with the photo's bytes, each slide's picture related to it.
    pptx = os.path.join(scratch, "shared.pptx")
    code, said = run("shared", "--pptx", "--out", pptx)
    parts, trees = package(pptx, "shared")
    held = [n for n, d in parts.items() if n.startswith("ppt/media/") and d == PHOTO]
    drawn = []
    for part in slides_of(trees):
        rels = {r.get("Id"): r.get("Target") for r in trees[os.path.dirname(part) + "/_rels/" + os.path.basename(part) + ".rels"]}
        drawn += [os.path.normpath(os.path.join(os.path.dirname(part), rels[b.get(f"{RID[:-2]}embed")])) for b in trees[part].iter(A + "blip")]
    expect(code == 0 and len(held) == 1 and drawn == held * 3, f"shared: the PowerPoint file holds the photo {len(held)} times ({held}), its slides draw {drawn}: {said[-200:]}")
    sizes["PowerPoint"] = os.path.getsize(pptx)
    # Beamer: one file in <stem>-files/, each frame's \includegraphics naming it.
    tex = os.path.join(scratch, "beamer", "shared.tex")
    code, said = run("shared", "--beamer", "--no-browser", "--out", tex)
    folder = os.path.join(scratch, "beamer", "shared-files")
    files = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
    same = [f for f in files if open(os.path.join(folder, f), "rb").read() == PHOTO]
    named = re.findall(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}", fixture.read(tex)) if os.path.isfile(tex) else []
    expect(code == 0 and len(same) == 1 and named == ["shared-files/" + same[0]] * 3 if same else False,
           f"shared: Beamer's folder holds the photo {len(same)} times ({files}), the frames draw {named}: {said[-200:]}")
    sizes["Beamer"] = os.path.getsize(tex) + sum(os.path.getsize(os.path.join(folder, f)) for f in files)
    # The one-file HTML: the photo's bytes once (data.files), each slide naming it by its hash.
    page = os.path.join(scratch, "shared.html")
    code, said = run("shared", "--out", page, "--no-copy", "--no-thumbs", "--no-pdf-backup", "--no-posters")
    text = fixture.read(page) if os.path.isfile(page) else ""
    key = "deck-file:" + hashlib.sha256(PHOTO).hexdigest()[:20]
    expect(code == 0 and text.count(base64.b64encode(PHOTO).decode()) == 1 and text.count(key) == 3,
           f"shared: the HTML file holds the photo {text.count(base64.b64encode(PHOTO).decode())} times, names {key} {text.count(key)} times: {said[-200:]}")
    sizes["HTML"] = os.path.getsize(page) if text else 0
    # Imported again: a file of its own in each slide's folder, the same bytes, never one inode; an edit to one leaves the others.
    name, folders = deck_out.write(pptx_in.read(pptx), "shared back")
    back = [os.path.join(top, f) for top, _dirs, found in os.walk(os.path.join(deck.slides_dir(), name)) for f in found if f != deck.SLIDE_FILE]
    copies = [p for p in back if open(p, "rb").read() == PHOTO]
    inodes = {os.stat(p).st_ino for p in copies}
    if copies:
        with open(copies[-1], "r+b") as f:
            f.write(b"edited")
    expect(len(copies) == 3 and len(inodes) == 3 and all(os.stat(p).st_nlink == 1 for p in copies) and [open(p, "rb").read() == PHOTO for p in copies] == [True, True, False],
           f"shared: imported again, the photo's copies {back} are not three files of their own ({name}: {folders})")
    print(f"  shared: one {len(PHOTO) / 1024:.0f} KB photo on three slides: " + ", ".join(f"{k} {v / 1024:.0f} KB" for k, v in sizes.items()))

def check_table_lines():
    """A table's own line height (format: line-height on <table>): read onto its cells' paragraphs; written once on the
    table where it is not the theme's (within 0.05), and not at all where it is, so our own tables come back as they were."""
    from convert import deck_out, model  # noqa: PLC0415
    ctx = {"scale": 1.0, "spacing": {"table": {"line": 1.35}}, "ids": {}}
    box = lambda line: model.Box("table", plain=True, rows=[[model.Cell([model.Paragraph([model.Run("a")], line=line)])]])  # noqa: E731
    written = {line: next(x for x in deck_out.table(box(line), ctx) if x.startswith("<table")) for line in (1.2, 1.36, 1.6)}
    expect(written == {1.2: '<table style="line-height:1.2">', 1.36: "<table>", 1.6: '<table style="line-height:1.6">'}, f"a table's line height written: {written}")
    node = next(k for k in deck_in.parse('<section><table style="line-height:1.6"><tbody><tr><td>a</td></tr></tbody></table></section>')["kids"] if k["tag"] == "table")
    read_back = deck_in.table_box(model.Box("table"), node, (0, 0, 0, 0), {"theme": {"base": 32, "spacing": {"table": {"line": 1.35}}}, "size": lambda n: 32, "look": {}}, 1, None)
    expect([p.line for row in read_back.rows for c in row for p in c.paragraphs] == [1.6], f"a table's line height read: {read_back.rows}")


def check_background_picture():
    """A picture behind the slide, its fit and veil: PowerPoint's own background, cut to the slide and not squeezed, with a
    rectangle of the slide's colour let through as the veil; whole (or an SVG) a picture at the bottom. Read back the same."""
    from convert import beamer_out, deck_out, model  # noqa: PLC0415
    media = model.Media("p.png", PNG, "image/png")
    made = lambda **more: model.Presentation("back", title="B", layouts={"plain": model.Layout("plain", "Plain")}, slides=[model.Slide("a", "plain", background=media, **more)])  # noqa: E731
    out = os.path.join(scratch, "back.pptx")
    said = {}
    for name, more in (("cover", {"ground": "#111317", "veil": 0.4}), ("whole", {"ground": "#ffffff", "veil": 0.5, "fit": "contain"})):
        pptx_out.write(made(**more), out)
        with zipfile.ZipFile(out) as z:
            said[name] = z.read("ppt/slides/slide1.xml").decode()
        if name == "cover":
            back = pptx_in.read(out).slides[0]
            expect(isinstance(back.background, model.Media) and (back.ground, back.veil) == ("#111317", 0.4) and not back.boxes, f"background: read back {back.ground} {back.veil} {back.boxes}")
    expect("<a:srcRect" in said["cover"] and "<p:pic>" not in said["cover"] and '<a:srgbClr val="111317"><a:alpha val="40000"/></a:srgbClr>' in said["cover"], f"background: covering, with its veil: {said['cover'][:1500]}")
    expect("<p:pic>" in said["whole"] and "<a:blipFill dpi" not in said["whole"] and said["whole"].index("<p:pic>") < said["whole"].index(model.VEIL), f"background: whole, under its veil: {said['whole'][:1500]}")
    tex = os.path.join(scratch, "back.tex")
    beamer_out.write(made(ground="#111317", veil=0.4), tex)
    with open(tex, encoding="utf-8") as f:
        expect("opacity=0.4" in f.read(), "background: Beamer draws the veil")


def check_cell_pads():
    """A table's cells' padding (format: --cell-pad on <table>, padding on a cell): read onto each cell (the theme's where
    neither says, at the table's size: deck.css's 0.25 em and 0.7 em of 0.85 em); written once on the table where most
    cells have it and it is not the theme's, a cell that differs on itself; the theme's and its size not written at all."""
    from convert import deck_out, model  # noqa: PLC0415
    rule = {"line": 1.35, "size": 0.85, "pad": [(0.25, "em"), (0.7, "em"), (0.25, "em"), (0.7, "em")]}
    ctx = {"scale": 1.0, "spacing": {"table": rule}, "sizes": {"base": 32}, "ids": {}}
    box = lambda pads, size=27.2: model.Box("table", plain=True, size=size, rows=[[model.Cell([model.Paragraph([model.Run(t)])], pad=p) for t, p in zip("ab", pads)]])  # noqa: E731
    theirs = (6.8, 19.04, 6.8, 19.04)
    out = lambda b: "".join(deck_out.table(b, ctx))  # noqa: E731
    same = out(box([theirs, theirs]))
    expect(same.startswith("<table>") and not any(w in same for w in ("--cell-pad", "font-size", "padding")), f"the theme's padding and table size not written: {same}")
    mixed = out(box([(0, 19.2, 0, 19.2), (9.6, 0, 9.6, 0)], 24))
    expect('<table style="font-size:24px; --cell-pad:0px 19.2px">' in mixed and '<td style="padding:9.6px 0px">b</td>' in mixed and "<td>a</td>" in mixed,
           f"a table's own padding once, a cell's own on it: {mixed}")
    ctx_in = {"theme": {"base": 32, "spacing": {"table": rule}}, "size": lambda n: 24, "look": {}}
    node = lambda html: next(k for k in deck_in.parse(f"<section>{html}</section>")["kids"] if k["tag"] == "table")  # noqa: E731
    read = deck_in.table_box(model.Box("table"), node('<table style="font-size:24px; --cell-pad:0px 19.2px"><tbody><tr><td>a</td><td style="padding:9.6px 0px">b</td></tr></tbody></table>'),
                             (0, 0, 0, 0), ctx_in, 1, None)
    plain = deck_in.table_box(model.Box("table"), node("<table><tbody><tr><td>a</td></tr></tbody></table>"), (0, 0, 0, 0), ctx_in, 1, None)
    expect([c.pad for c in read.rows[0]] == [(0.0, 19.2, 0.0, 19.2), (9.6, 0.0, 9.6, 0.0)] and plain.size == 27.2 and plain.rows[0][0].pad == theirs,
           f"the padding read, the theme's at the table's size where none is said: {[c.pad for c in read.rows[0]]} {plain.size} {plain.rows[0][0].pad}")


def check_cell_paragraphs():
    """A cell's paragraphs: several each a <p> with its spacing, read back to the same paragraphs and written again the
    same; one its words alone, a line break in it <br>."""
    from convert import deck_out, model  # noqa: PLC0415
    rule = {"line": 1.35, "size": 0.85}
    ctx_in = {"theme": {"base": 32, "spacing": {"table": rule}, "steps": {}}, "size": lambda n: 32, "look": {}}
    ctx = {"scale": 1.0, "spacing": {"table": rule}, "sizes": {"base": 32}, "ids": {}}
    for cell in ('<td><p>a</p><p style="margin-top:8px">b</p></td>', "<td>a<br>b</td>", "<td>a</td>"):
        node = next(k for k in deck_in.parse(f"<section><table><tbody><tr>{cell}</tr></tbody></table></section>")["kids"] if k["tag"] == "table")
        box = deck_in.table_box(model.Box("table"), node, (0, 0, 0, 0), ctx_in, 1, None)
        again = "".join(deck_out.table(box, ctx))
        expect(f"<tr>{cell}</tr>" in again, f"a cell's words read and written again as they were: {cell} → {again}")


def check_qr():
    """A QR code (el-qr: its drawing kept in the file) comes out as a picture: a PNG of its modules, square, its
    address the alt text; one whose drawing is not a QR code's is left out and said, never a crash."""
    import struct  # noqa: PLC0415
    import zlib  # noqa: PLC0415
    from convert import model  # noqa: PLC0415
    with open(os.path.join(deck.ROOT, "format", "examples", "library-2.0", "slides", "things", "candid-finch", "slide.html"), encoding="utf-8") as f:
        text = f.read()
    said = []
    teller = type("P", (), {"said": lambda self, sn, words: said.append(words)})()
    wrapper = next(k for k in deck_in.parse(text)["kids"] if "el-qr" in k.get("attrs", {}).get("class", ""))
    node = deck_in.thing_of(wrapper, "qr")
    expect(deck_in.kind_of(node) == "picture", "a QR code is read as a picture")
    box = deck_in.box_of(node, "picture", (960, 420, 200, None), {"folder": "", "look": {}}, 5, teller)
    ok = box is not None and box.media and box.media.content_type == "image/png" and box.w == box.h == 200 and box.alt == "QR code: https://example.org/talk"
    expect(ok, f"a QR code's box: a PNG picture, square, its address the alt text: {box and (box.w, box.h, box.alt)}")
    expect(any("address under the QR code" in line for line in said), f"the caption left out is said: {said}")
    if ok:
        data = box.media.data
        width, height = struct.unpack(">II", data[16:24])
        raw = zlib.decompress(b"".join(data[m.start() + 4:m.start() + 4 + struct.unpack(">I", data[m.start() - 4:m.start()])[0]] for m in re.finditer(b"IDAT", data)))
        row = width * 3 + 1
        dark = sum(1 for y in range(6, height, 12) for x in range(6, width, 12) if raw[y * row + 1 + x * 3] == 0)
        drawn = sum(int(w) * int(h) for w, h in re.findall(r"h(\d+)v(\d+)h-", text))
        expect(width == height == 33 * 12 and dark == drawn > 100, f"the PNG has the drawing's modules: {width}x{height}, {dark} dark of {drawn}")
    said.clear()
    broken = deck_in.thing_of(next(k for k in deck_in.parse(text.replace('d="M', 'd="L'))["kids"] if "el-qr" in k.get("attrs", {}).get("class", "")), "qr")
    gone = deck_in.box_of(broken, "picture", (0, 0, 200, None), {"folder": "", "look": {}}, 5, teller)
    expect(gone is None and any("left out" in line for line in said), f"a drawing that is not a QR code's is left out and said: {said}")


def main():
    work = library()
    check_qr()
    check_table_lines()
    check_background_picture()
    check_cell_pads()
    check_cell_paragraphs()
    # (Valid but for one shape of a kind the format does not know, on purpose: it must come out a rectangle.)
    errors = [f for f in fixture._format.validate(work).errors if '"squiggle"' not in f["text"]]
    expect(not errors, "the check's own slides are not valid in the format: " + "; ".join(f"{f['file']}:{f['line']}: {f['text']}" for f in errors[:4]))
    check_model()
    check_kinds(work)
    for name in ("tutorial", "pitch"):
        check_example(name)
    check_shared(work)
    check_custom_size(work)


if __name__ == "__main__":
    try:
        main()
    finally:
        fixture.shutil.rmtree(scratch, ignore_errors=True)
    sys.exit(fixture.report())
