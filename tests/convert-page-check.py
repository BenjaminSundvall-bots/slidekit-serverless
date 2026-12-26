#!/usr/bin/env python3
"""PowerPoint export with the places a browser drew (the measuring page, viewer/measure.js; core/convert.js;
POST /api/convert; ./slide export --pptx), in Chromium and Firefox, on a throw-away copy of the library:

- the measuring page (/presentations/<name>/?measure) gives a box for every key of a slide of each layout kind
  (title, section, two columns, picture, plain), a hand-placed box at its style's place and a turned shape its
  own box; a two-column slide with words and a picture in one column gets places other than the estimate's;
- the export made with them: its placeholders' tops and heights are the browser's within a pixel (their sides
  the layout area's at least), the picture whole inside its element's box; the WebP and the SVG picture come as PNG
  and the report says nothing of them;
- the looks it measured: the title slide's fill and white words (the theme's CSS for that layout) as the theme's roles,
  the same colours after PowerPoint and back; the frame (a heading's underline, the footer's slot) in the file;
- the Export dialog with PowerPoint chosen, from File → Export… in the editor and the library page's bar's Export…,
  downloads the file and says what it shows differently, that the speaker notes are in it (they are) and how to leave
  them out, the hidden frame gone after, the library page's lists read again; its two boxes are remembered, HTML's
  notes box keeps its own choice; with Beamer chosen one .zip of the .tex, its pictures and its notice comes;
- the command line measures with the browser that draws slide pictures, says why and estimates without one
  (SLIDE_DECK_BROWSER=none), and with --no-browser estimates without a word;
- the way in: the library page's Import presentation… (beside New; the New presentation dialog has no line for it)
  says what comes in and opens the browser's picker for .pptx and .tex; pptx_samples' file is posted to the route, the
  presentation is in the library with its report, the page's lists read again, the lines said are the report's, Open
  it opens it in the editor with its slides (imported plain: Use this library's usual theme ticked, off at first),
  whose File menu has no import and whose Search the menus finds Open… by "Import"; back on the library page the
  button brings in a Beamer file the same way and Cancel stays; with the box left off tests/convert/'s company template comes with a theme of the library made from its
  colours and fonts, its layouts, the presentation on that theme; a Keynote file is refused in one sentence, nothing
  written; tests/convert/beamer-lecture's .tex chosen together with its two pictures (and, in Chromium, its folder
  chosen) comes with both pictures on their slides, chosen alone the answer names them and says how to bring them,
  and a name that would leave the server's folder is refused; the format's problems in an answer are said under a
  plain line.

usage: convert-page-check.py [--shots DIR] [--browser chromium|firefox]
"""
import base64
import json
import os
import subprocess
import sys
import zipfile
import xml.etree.ElementTree as ET

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import convert_samples  # noqa: E402  (tests/convert/'s files)
import fixture  # noqa: E402
import pptx_samples  # noqa: E402  (the PowerPoint files pptx-check imports)
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
import convert  # noqa: E402
from convert import deck_in, model, pptx_in, pptx_out  # noqa: E402

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
P = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
EMU = 9525
SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#3a6"/></svg>'
BEAMER = ("\\documentclass{beamer}\n\\title{A lecture}\n\\begin{document}\n\\frame{\\titlepage}\n"
          "\\begin{frame}{Words}\n\\begin{itemize}\n\\item One\n\\item Two\n\\end{itemize}\n\\end{frame}\n\\end{document}\n")
SLIDES = {
    "conv/opening": '<section id="{id}" class="title">\n'
                    '  <div class="el el-text"><h1>Measured</h1></div>\n'
                    '  <div class="el el-text"><p>A check of the places</p></div>\n'
                    '  <aside class="notes"><p>Said aloud</p></aside>\n'
                    '</section>\n',
    "conv/part": '<section id="{id}" class="section">\n  <div class="el el-text"><h2>A part</h2></div>\n  <div class="el el-text"><p>Its first words</p></div>\n</section>\n',
    "conv/cols": '<section id="{id}" class="two-col">\n'
                 '  <div class="el el-text"><h2>Two columns</h2></div>\n'
                 '  <div class="el el-group">\n'
                 '    <div class="el el-text"><p>Words above the picture</p></div>\n'
                 '    <div class="el el-picture"><img src="wide.webp" alt="wide"></div>\n'
                 '  </div>\n'
                 '  <div class="el el-text">\n'
                 '    <ul>\n'
                 '      <li>One</li>\n'
                 '      <li>Two</li>\n'
                 '    </ul>\n'
                 '  </div>\n'
                 '</section>\n',
    "conv/picture": '<section id="{id}" class="two-col">\n  <div class="el el-text"><h2>A picture</h2></div>\n  <div class="el el-picture"><img src="green.svg" alt="green"></div>\n  <div class="el el-text"><p>Beside it</p></div>\n</section>\n',
    "conv/plain": '<section id="{id}">\n'
                  '  <div class="el el-text"><h2>By hand and by the layout</h2></div>\n'
                  '  <div class="el el-text">\n'
                  '    <ul>\n'
                  '      <li>First</li>\n'
                  '      <li class="fragment">Then</li>\n'
                  '    </ul>\n'
                  '  </div>\n'
                  '  <div class="el el-text" data-fill="panel" style="position:absolute; left:700px; top:400px; width:300px; height:120px">\n'
                  '    <p>A box</p>\n'
                  '  </div>\n'
                  '  <div class="el el-shape" style="position:absolute; left:100px; top:420px; width:100px; height:100px; rotate: 30deg"><svg class="shape" data-shape="star" aria-hidden="true"></svg></div>\n'
                  '  <div class="el el-code"><pre><code class="language-python">x = 1</code></pre></div>\n'
                  '</section>\n',
    "conv/maths": '<section id="{id}">\n  <div class="el el-text"><h2>Maths</h2></div>\n  <div class="el el-text"><p>It grows as \\( E = mc^2 \\) says.</p></div>\n  <div class="el el-text"><p>\\[ \\frac{a}{b} \\]</p></div>\n</section>\n',
}
ORDER = ["conv/opening", "conv/part", "conv/cols", "conv/picture", "conv/plain", "conv/maths"]
# A 160 × 90 WebP, drawn by the browser itself (no picture library here).
WEBP = "() => { const c = Object.assign(document.createElement('canvas'), { width: 160, height: 90 }); const g = c.getContext('2d');" \
       " g.fillStyle = '#c33'; g.fillRect(0, 0, 160, 90); return c.toDataURL('image/webp').split(',')[1]; }"


def near(a, b, by=1.0):
    return all(abs(x - y) <= by for x, y in zip(a, b))


def xfrm(sp):
    off, ext = sp.find(f".//{A}off"), sp.find(f".//{A}ext")
    return tuple(int(v) / EMU for v in (off.get("x"), off.get("y"), ext.get("cx"), ext.get("cy")))


def slide_xml(path, n):
    with zipfile.ZipFile(path) as z:
        return ET.fromstring(z.read(f"ppt/slides/slide{n}.xml")), [m for m in z.namelist() if m.startswith("ppt/media/")]


def measuring(s, page, kind, ids):
    """The measuring page in this browser: every key, the places, the pictures; the export made from them."""
    s.goto("/presentations/conv/?measure", "html.deck-measured", page=page, state="attached")
    got = page.evaluate("({ result: SlideMeasure.result, error: SlideMeasure.error })")
    expect(not got["error"] and got["result"], f"{kind}: the measuring page failed: {got['error']}")
    sent = got["result"] or {"measured": {}, "pictures": {}}
    for where in ORDER:
        text = deck.read_slide(fixture.folder(where) + "/slide.html")
        keys = {str(k) for k in range(len(deck_in.keyed(deck_in.parse(text))))}
        mine = set((sent["measured"] or {}).get(ids[where], {}))
        expect(keys and keys == mine, f"{kind}: {where}: keys {sorted(keys)}, measured {sorted(mine)}")
    plain = sent["measured"].get(ids["conv/plain"], {})
    expect(near(plain.get("2", [0] * 4)[:4], (700, 400, 300, 120)), f"{kind}: the hand-placed box measured at {plain.get('2')}")
    expect(near(plain.get("3", [0] * 4)[:4], (100, 420, 100, 100)), f"{kind}: the turned star measured at {plain.get('3')}, not its own box")
    drawn = sent.get("pictures") or {}
    expect(str(drawn.get(ids["conv/cols"], {}).get("wide.webp", "")).startswith("data:image/png;base64,")
           and str(drawn.get(ids["conv/picture"], {}).get("green.svg", "")).startswith("data:image/png;base64,"),
           f"{kind}: the WebP and the SVG did not come as PNG: {[(k, list(v)) for k, v in drawn.items()]}")
    measured, pictures = convert.measured(sent)
    # Two columns, words and a picture in one: the browser's places, not the estimate's even halves.
    guess = {b.key: b for b in deck_in.read("conv").slides[2].boxes}
    real = {b.key: b for b in deck_in.read("conv", measured, True, pictures).slides[2].boxes}
    picture = next(k for k, b in real.items() if b.kind == "picture")
    expect(abs(guess[picture].y - real[picture].y) > 2 or abs(guess[picture].h - real[picture].h) > 2,
           f"{kind}: the picture in the column is where the estimate put it: {(guess[picture].y, guess[picture].h)}")
    out = os.path.join(s.scratch, f"conv-{kind}.pptx")
    _out, said = convert.export("conv", "pptx", out, measured, True, pictures)
    tree, media = slide_xml(out, 3)
    body = [sp for sp in tree.iter(P + "sp") if sp.find(f".//{P}ph") is not None and sp.find(f".//{P}ph").get("type") not in ("title", "dt", "ftr", "sldNum")]
    cols = measured[ids["conv/cols"]]
    for sp in body:
        words = "".join(t.text or "" for t in sp.iter(A + "t"))
        b = next(b for b in real.values() if b.kind == "body" and words.startswith(b.paragraphs[0].runs[0].text.strip()))
        x, y, w, h = model.outer(cols[k] for k in b.key.split() if k in cols)
        at = xfrm(sp)
        expect(near((at[1], at[3]), (y, h)) and at[0] <= x + 1 and at[0] + at[2] >= x + w - 1, f"{kind}: the placeholder {words!r} at {at}, the browser's {(x, y, w, h)}")
    pic = next(tree.iter(P + "pic"))
    x, y, w, h = cols[picture][:4]
    at, ratio = xfrm(pic), 160 / 90
    whole = (x, y + (h - w / ratio) / 2, w, w / ratio) if w / h < ratio else (x + (w - h * ratio) / 2, y, h * ratio, h)
    expect(near(at, whole), f"{kind}: the picture at {at}, whole inside the browser's box {whole}")
    expect(not any(m.endswith((".webp", ".svg")) for m in media) and any(m.endswith(".png") for m in media), f"{kind}: media {media}")
    expect(not any("WEBP" in w or "SVG" in w or "estimated" in w for _n, w in said), f"{kind}: the report: {[w for _n, w in said]}")
    drawn_looks(s, kind, sent, measured, pictures)


def drawn_looks(s, kind, sent, measured, pictures):
    """The looks the theme's CSS gives a layout, as drawn: the title slide filled with the accent and its words white, each as
    the theme's role (not a fixed colour); through PowerPoint and back the same colours (the roles' as the theme has them)."""
    looks = convert.looks(sent)
    made = deck_in.read("conv", measured, True, pictures, looks)
    title, plain = made.slides[0], made.slides[4]
    words = [r.colour for b in title.boxes for para in b.paragraphs for r in para.runs]
    expect(title.background == "accent" and words and set(words) == {"background"} and not plain.background
           and not any(r.colour not in ("", "heading") for b in plain.boxes if b.kind == "title" for para in b.paragraphs for r in para.runs),
           f"{kind}: the title slide as drawn: {title.background!r} {words}, the plain one {plain.background!r}")
    underline = [b for b in plain.frame if b.name == "Underline"]
    expect(underline and underline[0].fill == "accent" and underline[0].kind == "shape" and abs(underline[0].w - 56) < 1
           and any(b.role == "footer" and b.area == "right" for b in plain.frame) and plain.footer.get("right") == "{n} / {total}",
           f"{kind}: the frame as drawn: {[(b.name, b.kind, b.role, b.area, b.fill) for b in plain.frame]} {plain.footer}")
    code = [b for b in plain.boxes if b.kind == "code"]
    runs = [r for b in code for para in b.paragraphs for r in para.runs]
    expect(code and "".join(r.text for r in runs) == code[0].code and len({r.colour for r in runs}) > 1 and all(r.code for r in runs),
           f"{kind}: the code as drawn: {[(r.text, r.colour) for r in runs]}")
    out =os.path.join(s.scratch, f"conv-looks-{kind}.pptx")
    pptx_out.write(made, out)
    with zipfile.ZipFile(out) as z:
        written = "".join(z.read(n).decode() for n in z.namelist() if n.startswith(("ppt/slides/slide5.xml", "ppt/slideLayouts/")))
    expect('name="Underline"' in written, f"{kind}: the heading's underline is not in the PowerPoint file")
    # Text with equations: a picture of each of its elements as drawn, the file's plain form (mc:Fallback) for programs
    # without PowerPoint's equations; PowerPoint's own (a14:m) in mc:Choice.
    maths = [b for b in made.slides[5].boxes if b.kind != "title" and b.drawn]
    pngs = [d.media.data for b in maths for d in b.drawn]
    for k, data in enumerate(pngs if fixture.ARGS.shots else []):  # (to look at, with --shots)
        with open(os.path.join(fixture.ARGS.shots, f"equation-{kind}-{k}.png"), "wb") as f:
            f.write(data)
    expect(len(pngs) == 2 and all(p[:8] == b"\x89PNG\r\n\x1a\n" and len(p) > 400 for p in pngs) and all(d.w > 20 and d.h > 10 for b in maths for d in b.drawn),
           f"{kind}: the equations as drawn: {[(b.kind, b.key, [(d.x, d.y, d.w, d.h) for d in b.drawn or []]) for b in made.slides[5].boxes]}")
    with zipfile.ZipFile(out) as z:
        six = z.read("ppt/slides/slide6.xml").decode()
    fallback = six.split("<mc:Fallback>", 1)[-1].split("</mc:Fallback>", 1)[0]
    expect("<a14:m>" in six and fallback.count("<p:pic>") == 2 and "<p:grpSp>" in fallback and "<a:t>" not in fallback,
           f"{kind}: the equations' plain form is not their pictures: {fallback[:300]}")
    back = pptx_in.read(out)
    palette, again = made.theme.palette(), back.theme.palette()
    hexed = lambda c, p: (p.get(c) or c or "").lower()  # noqa: E731
    expect(hexed(back.slides[0].background, again) == palette["accent"].lower()
           and all(hexed(r.colour, again) == palette["background"].lower() for b in back.slides[0].boxes for para in b.paragraphs for r in para.runs if r.text.strip()),
           f"{kind}: through PowerPoint the title slide is {back.slides[0].background!r}, its words {[r.colour for b in back.slides[0].boxes for para in b.paragraphs for r in para.runs]}")


# The Export dialog's boxes that show, [words, ticked], and its format.
SHOWN = """() => { const box = document.querySelector('.ex-dialog'); return box && { as: box.querySelector('select').value,
  boxes: [...box.querySelectorAll('label.ex-check')].filter((l) => l.checkVisibility()).map((l) => [l.textContent.trim(), l.querySelector('input').checked]),
  shared: (box.querySelector('.ex-shared') || {}).hidden === false, where: box.querySelector('.ex-where').checkVisibility(),
  advanced: box.querySelector('.ex-advanced').checkVisibility() }; }"""


def boxes_of(page, kind, where, press, handout, what, fmt="pptx"):
    """The Export dialog opened (press) and PowerPoint (or Beamer) chosen in it (Benjamin 2026-12-09: no Download as
    PowerPoint… of its own): its two boxes, Include the speaker notes on and Leave out presenter-only parts off, or the
    other way round when the last export was a copy to hand out (`handout`: they are remembered); Where, Shrink and
    Advanced (the HTML and PDF's own) hidden, the words on what such a file holds shown."""
    press()
    page.wait_for_selector(".ex-dialog")
    page.select_option(".ex-dialog select", fmt)
    got = page.evaluate(SHOWN)
    expect(got["boxes"] == [["Include the speaker notes", not handout], ["Leave out presenter-only parts", handout]] and got["shared"]
           and not got["where"] and not got["advanced"], f"{kind}: {where}: the Export dialog with {fmt} {what}: {got}")


def downloaded(s, page, kind, where, press, handout=False, was=False):
    """Export… with PowerPoint chosen: the dialog (its boxes as the last export left them, `was`; with `handout`
    the notes ticked off and presenter-only parts left out: a copy to hand out), the file downloaded, what it shows
    differently said, the frame gone; then the dialog opened again has PowerPoint chosen, the boxes as chosen, and is cancelled."""
    boxes_of(page, kind, where, press, was, "as they were left")
    if handout != was:
        page.click(".ex-dialog label.ex-check:has-text('Include the speaker notes')")
        page.click(".ex-dialog label.ex-check:has-text('Leave out presenter-only parts')")
    with page.expect_download(timeout=120000) as got:
        page.click(".ex-dialog button.ex-main")
    path = os.path.join(s.scratch, f"{where}-{kind}.pptx")
    got.value.save_as(path)
    with zipfile.ZipFile(path) as z:
        expect("ppt/presentation.xml" in z.namelist() and got.value.suggested_filename == "conv.pptx", f"{kind}: {where}: not a PowerPoint file: {got.value.suggested_filename}")
    # (Nothing this presentation shows is lost once a browser measured it, the code's colours included: then it is said
    # in the page's message, not in a notice.)
    toast = "#toast" if where == "library" else ".edit-toast"
    # (Read in one step in the page, the notice or the message, whichever answered: two reads could see two moments.)
    got = page.wait_for_function(f"""() => {{
      const asked = document.querySelector('dialog.core-ask'), title = asked && asked.querySelector('h2'), said = document.querySelector('{toast}');
      if (title) return {{ asked: true, title: title.textContent, words: asked.innerText, lines: [...asked.querySelectorAll('li')].map((li) => li.innerText) }};
      return said && said.textContent.includes('Downloaded conv.pptx') ? {{ asked: false, title: 'Downloaded conv.pptx', words: said.textContent, lines: [] }} : null;
    }}""", timeout=20000).json_value()
    asked, title, lines, words = got["asked"], got["title"], got["lines"], got["words"]
    expect(title == "Downloaded conv.pptx" and not any("plain monospace text" in line or "estimated" in line or "click steps" in line for line in lines),
           f"{kind}: {where}: said {title!r} {lines}")
    expect(page.locator("dialog.core-ask button", has_text="Cancel").count() == 0, f"{kind}: {where}: the notice has a Cancel button")
    said = "The speaker notes are not in the file. Presenter-only parts are left out." if handout else "The file holds your speaker notes."
    expect(said in words, f"{kind}: {where}: the notice does not say what is in the file ({said!r}): {words[-300:]}")
    with zipfile.ZipFile(path) as z:  # (the speaker notes in the file, as ./slide export --pptx has them, unless taken out)
        notes = b"".join(z.read(m) for m in z.namelist() if m.startswith("ppt/notesSlides/notesSlide"))
    expect((b"Said aloud" in notes) != handout, f"{kind}: {where}: the speaker notes {'are' if handout else 'are not'} in the downloaded file")
    fixture.shot(page, f"{where}-{kind}")
    if asked:
        page.keyboard.press("Enter")
    fixture.until(lambda: page.locator("dialog.core-ask").count() == 0)
    expect(page.locator("iframe.convert-measure").count() == 0, f"{kind}: {where}: the measuring frame stayed")
    press()
    page.wait_for_selector(".ex-dialog")
    expect(page.evaluate(SHOWN)["as"] == "pptx", f"{kind}: {where}: the Export dialog did not open with PowerPoint chosen, as left: {page.evaluate(SHOWN)}")
    page.keyboard.press("Escape")
    boxes_of(page, kind, where, press, handout, "opened again")
    # (One notes box, one meaning: HTML and PDF keep their own choice, off at first, and the PowerPoint one comes back.)
    page.select_option(".ex-dialog select", "html")
    html = page.evaluate(SHOWN)
    expect(html["boxes"][0] == ["Include the speaker notes", False] and len(html["boxes"]) == 2 and html["boxes"][1][0] == "Shrink embedded pictures"
           and html["where"] and not html["shared"], f"{kind}: {where}: the Export dialog with HTML: {html}")
    page.select_option(".ex-dialog select", "pptx")
    expect(page.evaluate(SHOWN)["boxes"][0] == ["Include the speaker notes", not handout], f"{kind}: {where}: the PowerPoint notes box did not come back")
    page.click(".ex-dialog button:has-text('Cancel')")
    fixture.until(lambda: page.locator(".ex-dialog").count() == 0)


def beamer(s, page, kind):
    """Export… with Beamer chosen (on the library page): one .zip, conv/conv.tex with its pictures in conv/conv-files/
    and, when something is shown differently, conv/conv.tex.txt; the notice says what is in it; the speaker notes as \\note."""
    page.click('#picked button:has-text("Export…")')
    page.wait_for_selector(".ex-dialog")
    page.select_option(".ex-dialog select", "beamer")
    expect(page.evaluate(SHOWN)["boxes"][0][0] == "Include the speaker notes", f"{kind}: beamer: the boxes {page.evaluate(SHOWN)}")
    with page.expect_download(timeout=120000) as got:
        page.click(".ex-dialog button.ex-main")
    path = os.path.join(s.scratch, f"beamer-{kind}.zip")
    got.value.save_as(path)
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        tex = z.read("conv/conv.tex").decode("utf-8") if "conv/conv.tex" in names else ""
    expect(got.value.suggested_filename == "conv-beamer.zip" and "\\begin{document}" in tex and any(n.startswith("conv/conv-files/") for n in names),
           f"{kind}: beamer: the download is {got.value.suggested_filename} with {names}")
    expect(("\\note" in tex) == (page.evaluate("SlideCore.pref('export.pptx.notes', true)") is not False), f"{kind}: beamer: the speaker notes as \\note do not follow the box")
    words = page.wait_for_function("""() => { const a = document.querySelector('dialog.core-ask'), t = document.querySelector('#toast');
      return a ? a.innerText : t && !t.hidden && t.textContent.includes('conv-beamer.zip') ? t.textContent : null; }""", timeout=20000).json_value()
    expect("One .zip, a folder conv/ when unpacked: conv.tex, its pictures in conv-files/" in words and "pdflatex" in words
           and (("conv/conv.tex.txt" in names) == ("conv.tex.txt" in words)), f"{kind}: beamer: the notice says {words!r} for {names}")
    if page.locator("dialog.core-ask").count():
        page.keyboard.press("Enter")
    fixture.until(lambda: page.locator("dialog.core-ask").count() == 0)


def command_line(s):
    """./slide export --pptx: measured with a browser; estimated, and said why, without one; --no-browser quietly."""
    out = os.path.join(s.scratch, "conv-cli.pptx")
    run = lambda *more, env=None: subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), "export", "conv", "--pptx", "--out", out, *more],  # noqa: E731
                                                 capture_output=True, text=True, timeout=600, env={**os.environ, "SLIDE_DECK_HOME": s.work, **(env or {})})
    done = run()
    expect(done.returncode == 0 and "the places as the browser drew them" in done.stdout and "estimated" not in done.stderr + (fixture.read(out + ".txt") if os.path.exists(out + ".txt") else ""),
           f"the command line did not measure: {done.stdout[-300:]} {done.stderr[-300:]}")
    done = run(env={"SLIDE_DECK_BROWSER": "none"})
    expect(done.returncode == 0 and "the places are estimated, as no browser measured them" in done.stderr and "estimated without a browser" in fixture.read(out + ".txt"),
           f"without a browser: {done.returncode} {done.stderr[-300:]}")
    done = run("--no-browser")
    expect(done.returncode == 0 and not done.stderr.strip() and "estimated without a browser" in fixture.read(out + ".txt"), f"--no-browser: {done.returncode} {done.stderr[-300:]}")


PICKS = ".pptx,.tex,.bib,.png,.jpg,.jpeg,.svg,.webp,.gif,.pdf,.eps"  # (what the picker shows: the files read, and those a .tex uses)
TOASTS = ".edit-toast, #toast"  # (the editor's message and the library page's)
# An import's answer, read in one step in the page: the Imported question's title and words, or the message of a
# refusal ("Not imported: …", shown bad), whichever is there; null until one is.
ANSWER = """() => {
  const asked = document.querySelector('dialog.core-ask');
  const title = asked && asked.querySelector('h2');
  if (title && title.textContent.startsWith('Imported')) return { title: title.textContent, words: asked.innerText, lines: [...asked.querySelectorAll('li')].map((li) => li.innerText) };
  const bad = [...document.querySelectorAll('.edit-toast.bad, #toast.bad')].find((t) => !t.hidden);
  return bad ? { title: '', words: bad.innerText, lines: [] } : null;
}"""


def answered(page, timeout=60000):
    """This import's answer ({title, words, lines}; title '' for a refusal), read at the moment it is there."""
    return page.wait_for_function(ANSWER, timeout=timeout).json_value()


def chosen(page, kind, where, press, source, plain=False, folder=False):
    """A button of the way in: the question saying what comes in (a .tex's pictures chosen with it) and that a PowerPoint
    file keeps its own look, its box for the library's usual theme instead off, Choose files… opening the browser's picker
    for several files, .pptx and .tex and the pictures (Choose a folder…, with `folder`, for a folder), `source` given to
    it (`plain`: the box ticked first, a plain import).
    An earlier step's message is put away first, as its own time would (a refusal's shows 9 s): what answered()
    finds after this is this import's answer, never the one before it."""
    page.evaluate(f"() => {{ for (const t of document.querySelectorAll('{TOASTS}')) {{ t.hidden = true; t.classList.remove('bad'); }} }}")
    press()
    page.wait_for_selector("dialog.core-ask", timeout=20000)
    words = page.locator("dialog.core-ask").inner_text()
    expect(page.locator("dialog.core-ask h2").inner_text() == "Import a presentation" and ".pptx" in words and ".tex" in words and "Google Slides" in words
           and "choose the .tex together with them" in words and "A PowerPoint file keeps its own look" in words, f"{kind}: {where}: the import's question says {words!r}")
    box = page.locator("dialog.core-ask label:has-text(\"Use this library's usual theme instead of the file's own look\") input[type=checkbox]")
    expect(box.count() == 1 and not box.is_checked(), f"{kind}: {where}: the box for the library's usual theme is missing or ticked at first")
    if plain:
        box.check()
        fixture.shot(page, f"import-plain-{kind}")
    with page.expect_file_chooser(timeout=20000) as picker:
        page.locator("dialog.core-ask button", has_text="Choose a folder…" if folder else "Choose files…").click()
    if not folder:
        expect(picker.value.element.get_attribute("accept") == PICKS and picker.value.is_multiple(),
               f"{kind}: {where}: the picker takes {picker.value.element.get_attribute('accept')!r}, several: {picker.value.is_multiple()}")
    picker.value.set_files(source)


def made_pictures(s, before):
    """The pictures written into slide folders since `before` (a set of paths), each with whether its slide shows it."""
    found = {}
    for top, _dirs, files in os.walk(os.path.join(s.work, "slides")):
        for f in files:
            path = os.path.join(top, f)
            if path not in before and f.endswith(".png"):
                html = fixture.read(os.path.join(top, "slide.html")) if os.path.isfile(os.path.join(top, "slide.html")) else ""
                found[f] = found.get(f, False) or f'src="{f}"' in html
    return found


def slide_files(s):
    return {os.path.join(top, f) for top, _dirs, files in os.walk(os.path.join(s.work, "slides")) for f in files}


def with_pictures(s, page, kind, menu, before):
    """A Beamer file with its pictures (tests/convert/beamer-lecture: \\graphicspath{{figures/}}): chosen together with
    them, both pictures on their slides and nothing said missing; chosen as a folder, the same; chosen alone, the
    answer says which files did not come and how to bring them; a name that would leave the server's folder is
    refused, nothing written. Returns how many presentations were made."""
    sample = os.path.join(deck.ROOT, "tests", "convert", "beamer-lecture")
    figures = [os.path.join(sample, "figures", f) for f in ("block-diagram.png", "step-response.png")]
    made = len(set(os.listdir(os.path.join(s.work, "presentations"))) - before)
    for how, source, folder in (("together", [os.path.join(sample, "lecture.tex"), *figures], False), ("folder", sample, True)):
        if folder and kind != "chromium":
            continue  # (Playwright gives a folder to a page's picker in Chromium alone)
        files = slide_files(s)
        chosen(page, kind, "library", menu, source, folder=folder)
        words = answered(page)["words"]
        pictures = made_pictures(s, files)
        made += 1
        expect("Imported lecture.tex" in words and "not beside the file" not in words and "did not come" not in words and "were not among" not in words
               and pictures == {"block-diagram.png": True, "step-response.png": True},
               f"{kind}: lecture.tex {how} with its pictures: pictures {pictures}, said {words[-400:]!r}")
        expect(len(set(os.listdir(os.path.join(s.work, "presentations"))) - before) == made, f"{kind}: lecture.tex {how}: not one presentation more")
        page.locator("dialog.core-ask button", has_text="Cancel").click()
    # Alone: the pictures' names said, and how to bring them.
    chosen(page, kind, "library", menu, os.path.join(sample, "lecture.tex"))
    words = answered(page)["words"]
    made += 1
    expect("These files it uses did not come with it: step-response, block-diagram." in words
           and "To bring them, import it again and choose the .tex together with them, or choose the folder that holds them all" in words,
           f"{kind}: lecture.tex alone: {words[:600]!r}")
    fixture.shot(page, f"import-tex-alone-{kind}")
    page.locator("dialog.core-ask button", has_text="Cancel").click()
    # A name that would leave the server's folder: refused, nothing written (sent by hand: a browser's picker gives none).
    for bad in ("../escape.png", "figures/../../escape.png", "/tmp/escape.png", "C:/escape.png", "figures//escape.png"):
        answer = page.evaluate("""async (bad) => {
          const r = await fetch(`/api/convert?file=lecture.tex&with=${encodeURIComponent(JSON.stringify([[bad, 3]]))}`,
            { method: "POST", headers: { "X-Slide-Deck": "1", "Content-Type": "application/octet-stream" }, body: new Blob(["abc", "\\\\documentclass{beamer}\\\\begin{document}\\\\frame{x}\\\\end{document}"]) });
          return [r.status, (await r.json()).error || ""]; }""", bad)
        expect(answer[0] >= 400 and "would leave the folder" in answer[1], f"{kind}: the name {bad!r} was not refused: {answer}")
    expect(len(set(os.listdir(os.path.join(s.work, "presentations"))) - before) == made, f"{kind}: a refused name made a presentation")
    return made


def imported(s, page, kind):
    """The way in (Benjamin, 2026-12-09: on the library page only): Import presentation…, beside New, asks for a .pptx;
    the presentation is in the library with its report, what was simplified is said, Open it opens it in the editor,
    whose File menu has no import and whose Search the menus finds Open… by its old name; back on the library page the
    button brings in a Beamer .tex the same way, Cancel leaving the page where it was. The New presentation dialog has
    no line for it any more."""
    source = os.path.join(s.scratch, "Robot fights.pptx")
    if not os.path.isfile(source):
        pptx_samples.robots(source)
    with open(os.path.join(s.work, "library.json"), "w", encoding="utf-8") as f:  # (a library of one's own: import writes only there)
        json.dump({"formatVersion": deck.format_version()}, f)
    before = set(os.listdir(os.path.join(s.work, "presentations")))
    s.goto("/", ".talk-grid .talk-card", page=page)
    # (New presentation…'s dialog asks for a title only now.)
    page.click("#new")
    page.wait_for_selector("dialog.new-talk")
    expect("import" not in page.locator("dialog.new-talk").inner_text().lower(), f"{kind}: the New presentation dialog still offers an import")
    page.keyboard.press("Escape")
    fixture.until(lambda: page.locator("dialog.new-talk").count() == 0)
    menu = lambda: page.click("#import")  # noqa: E731
    expect(page.locator("#import").inner_text() == "Import presentation…" and page.locator("#import").is_visible(), f"{kind}: the button says {page.locator('#import').inner_text()!r}")
    with page.expect_request(lambda r: r.url.endswith("/api/presentations"), timeout=60000):  # (the page's lists read again once it is in)
        chosen(page, kind, "library", menu, source, plain=True)
        got = answered(page)
    title, words, lines = got["title"], got["words"], got["lines"]
    made = sorted(set(os.listdir(os.path.join(s.work, "presentations"))) - before)
    expect(title == "Imported Robot fights.pptx" and "6 slides as the presentation" in words and lines and len(made) == 1, f"{kind}: the import said {title!r} {lines} {made}")
    name = made[0] if made else ""
    # (The box ticked: a plain import, the library's usual theme with no colours or sizes of the file's.)
    plain = json.loads(fixture.read(os.path.join(s.work, "presentations", name, "presentation.json"))) if name else {}
    used = (plain.get("theme") or {}).get("name", "") if isinstance(plain.get("theme"), dict) else ""
    used_data = os.path.join(s.work, "themes", used, "theme.json")
    used_data = json.loads(fixture.read(used_data)) if used and os.path.isfile(used_data) else {}
    expect(not used_data.get("palette") and not used_data.get("type") and "new theme" not in words, f"{kind}: the plain import kept the file's look: {used} {used_data}")
    report = fixture.read(os.path.join(s.work, "presentations", name, "import-report.md")) if name else ""
    expect(all(line in report for line in lines), f"{kind}: the lines said are not the report's: {lines} {report[:300]}")
    expect(page.locator("dialog.core-ask button", has_text="Cancel").count() == 1, f"{kind}: the import's question has no Cancel")
    fixture.shot(page, f"import-{kind}")
    page.locator("dialog.core-ask button", has_text="Open it").click()
    page.wait_for_url(f"**/editor/?talk={name}", timeout=30000)
    page.wait_for_selector("html.deck-ready.editing", state="attached", timeout=30000)
    expect(page.locator(".reveal .slides section").count() >= 6, f"{kind}: the imported presentation does not open with its slides")
    # The editor's File menu has no import; Search the menus finds Open… (to the library page) by the old name.
    page.click('.mb-title[data-menu="File"]')
    file_menu = page.locator(".mb-item").evaluate_all("(items) => items.map((i) => i.dataset.label)")
    expect(not any("Import" in (x or "") or "PowerPoint" in (x or "") for x in file_menu), f"{kind}: the File menu: {file_menu}")
    page.keyboard.press("Escape")
    page.keyboard.press("Alt+/")
    page.wait_for_selector(".mb-search-input")
    page.keyboard.type("Import")
    page.wait_for_selector(".mb-hit")
    hits = page.locator(".mb-hit").evaluate_all("(rows) => rows.map((r) => [r.querySelector('.mb-label').innerText, r.querySelector('.mb-path').innerText])")
    expect(hits and hits[0][0] == "Open…" and "Import presentation… is on the library page it opens" in hits[0][1], f"{kind}: Search the menus for Import: {hits}")
    page.keyboard.press("Escape")
    # Back on the library page, the button: a Beamer file the same way; Cancel on what was said stays on the page.
    s.goto("/", ".talk-grid .talk-card", page=page)
    tex = os.path.join(s.scratch, f"lecture-{kind}.tex")
    with open(tex, "w", encoding="utf-8") as f:
        f.write(BEAMER)
    chosen(page, kind, "library", menu, tex)
    words = answered(page)["words"]
    made = sorted(set(os.listdir(os.path.join(s.work, "presentations"))) - before)
    expect(f"Imported lecture-{kind}.tex" in words and "2 slides as the presentation" in words and len(made) == 2, f"{kind}: the second import said {words!r} {made}")
    page.locator("dialog.core-ask button", has_text="Cancel").click()
    expect("/editor/" not in page.url and page.locator("dialog.core-ask").count() == 0, f"{kind}: Cancel left the library page: {page.url}")
    # The box left off (the default since 2026-12-08): a theme of the library made from the file, its layouts, the presentation on them.
    chosen(page, kind, "library", menu, os.path.join(convert_samples.FOLDER, "Company template.pptx"))
    words = answered(page)["words"]
    made = sorted(set(os.listdir(os.path.join(s.work, "presentations"))) - before)
    looked = next((m for m in made if m.startswith("company-template")), "")
    data = json.loads(fixture.read(os.path.join(s.work, "presentations", looked, "presentation.json"))) if looked else {}
    theme = ((data.get("theme") or {}).get("name") if isinstance(data.get("theme"), dict) else data.get("theme")) or ""
    own = json.loads(fixture.read(os.path.join(s.work, "themes", theme, "theme.json"))) if os.path.isfile(os.path.join(s.work, "themes", theme, "theme.json")) else {}
    layouts = [f for f in os.listdir(os.path.join(s.work, "layouts")) if f.startswith(theme + "-")] if theme and os.path.isdir(os.path.join(s.work, "layouts")) else []
    expect(len(made) == 3 and theme.startswith("company-template") and own.get("palette", {}).get("accent") == "#e36c0a" and "Georgia" in json.dumps(own.get("fonts"))
           and len(layouts) >= 4 and f"new theme {theme}" in words, f"{kind}: the file's own look: {made} theme {theme!r} {own} layouts {layouts} said {words[-300:]!r}")
    page.locator("dialog.core-ask button", has_text="Cancel").click()
    # A refusal: one sentence back, nothing written.
    keynote = os.path.join(s.scratch, "old.key")
    with open(keynote, "w", encoding="utf-8") as f:
        f.write("words")
    chosen(page, kind, "library", menu, keynote)
    said = answered(page, 20000)["words"]
    expect("Keynote" in said and "File → Export To → PowerPoint" in said and len(set(os.listdir(os.path.join(s.work, "presentations"))) - before) == 3,
           f"{kind}: a Keynote file: {said!r}")
    with_pictures(s, page, kind, menu, before)
    # The format's errors on what was written (the server's `problems`, an answer made up here): said under a plain line, `done` run.
    answer = {"name": "odd", "said": [], "slides": 1, "report": "presentations/odd/import-report.md", "problems": ["slides/odd/one/slide.html: a made-up problem"]}
    page.route("**/api/convert?file=*", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(answer)))
    page.evaluate("() => { window.told = false; SlideCore.importFile(new File(['x'], 'odd.pptx'), null, () => { window.told = true; }); }")
    words = answered(page, 20000)["words"]
    expect("does not follow the slide-deck format" in words and "a made-up problem" in words and page.evaluate("() => window.told"), f"{kind}: the format's problems: {words!r}")
    page.keyboard.press("Escape")
    page.unroute("**/api/convert?file=*")


def svg(work):
    with open(os.path.join(work, "slides", "conv", "picture", "green.svg"), "w", encoding="utf-8") as f:
        f.write(SVG)


def main():
    fixture.options()
    s = fixture.session(slides=SLIDES, talks={"conv": {"title": "Conv", "outline": [{"slide": w} for w in ORDER]}}, timeout=60000, setup=svg)
    with open(os.path.join(s.work, "slides", "conv", "cols", "wide.webp"), "wb") as f:
        f.write(base64.b64decode(s.page.evaluate(WEBP)))
    for kind in fixture.BOTH:
        page = s.page if kind == s.kind else s.new_page(kind=kind)
        measuring(s, page, kind, s.ids)
        s.goto("/editor/?talk=conv", "html.deck-ready.editing", 500, page=page)
        # (A copy to hand out from the editor; the library page's dialog opens as it was left, and goes back to the default.)
        downloaded(s, page, kind, "editor", lambda: (page.click('.mb-title[data-menu="File"]'), page.click('.mb-item[data-label="Export…"]')), handout=True)
        s.goto("/", ".talk-grid .talk-card", page=page)
        # (The bar's Export…, the presentation picked first; the page's lists are read again once the file is written.)
        pick = lambda: None if page.locator('#picked button:has-text("Export…")').is_visible() else page.click('.talk-card[data-name="conv"]')  # noqa: E731
        with page.expect_request(lambda r: r.url.endswith("/api/presentations"), timeout=120000):
            downloaded(s, page, kind, "library", lambda: (pick(), page.click('#picked button:has-text("Export…")')), was=True)
        beamer(s, page, kind)
        imported(s, page, kind)  # (each browser's part at once: under the suite one browser is open at a time)
    command_line(s)
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
