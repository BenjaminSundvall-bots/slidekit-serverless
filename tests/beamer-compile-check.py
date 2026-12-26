#!/usr/bin/env python3
"""The Beamer export compiled (app/convert/beamer_out.py), when pdflatex is on PATH; when it is not, one line says it
was skipped and the check passes.

One sample talk of the constructs the export writes is exported as `./slide export --beamer --no-browser` writes it
(cli.export), in a temporary copy of the examples: tests/kinds_sample.py's slides (runs, lists with their own marks
and first numbers, cross references and a citation, things placed by hand with pictures of four kinds, shapes drawn
with TikZ, gradients, groups, a contents list, a table with merged cells, code, a titled block, maths, a video and a
sound, an own background, a picture covering the slide, a hidden slide, speaker notes and slide notes, comments,
sections), with this check's own: events as overlays (a paragraph of a list placed by hand shown on a click), a
turned text box and one of two columns, a chart, two pictures covering the slide the second on a click, a link and a
picture's file name with special characters, a run in a smaller size starting with a space, a paragraph all in one
smaller size, a long path in code, a slide with more text than its page holds (with a paragraph on a click, a box
placed by hand and a background picture); at 16:10, in a theme in Calibri (carlito: a package of TeX Live's
fonts-extra, used only where it is installed). Then pdflatex runs twice in its folder:

- each run exits 0, and the second run's log has no "Undefined control sequence", no "LaTeX Error", no "Missing
  character", no reference, citation or label left unresolved ("Label(s) may have changed": things placed by hand
  find their place in two runs, after a contents list too and on a frame whose text is made smaller), no hyperref
  warning, no font shape put in for another (the T1 encoding draws < > | \\ "), no overfull vbox at all (a frame
  whose text runs over the page has it made smaller) and no line overfull by more than 2pt;
- the full slide is measured as running over, and both runs write the same of it to the .aux (a third run would
  change nothing);
- the PDF has the pages the talk's clicks predict: one per frame and one more for each click (an event that waits for
  a click, else the highest step of the slide's things and paragraphs), the hidden slides too;
- the .tex as each fix of 2026-12-09 wrote it (said where it is checked).

Plain Python, no browser, no internet; a few seconds.

usage: python3 -B tests/beamer-compile-check.py
"""
import contextlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-beamer-compile-")
for key, value in (("XDG_CONFIG_HOME", "config"), ("XDG_DATA_HOME", "data"), ("SLIDE_DECK_HOME", "examples")):
    os.environ[key] = os.path.join(scratch, value)
os.environ["SLIDE_DECK_CONFIG_DIR"] = os.path.join(scratch, "config", "slide-deck")
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import kinds_sample as ks  # noqa: E402  (the presentation of every kind, its slides and their files)
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
from convert import cli, deck_in  # noqa: E402

BLUE = fixture.png(40, 20, (30, 60, 200))
COVER = (200, 260, 500, 140)  # the cover slide's orange box: left, top, width, height, in the slide's pixels
MINE = {
    # Events: each click shows or hides something Beamer draws, a list item placed by hand among them.
    "kinds/events": '<section id="kinds-events">\n'
                    '  <div class="el el-text"><h2>Events</h2></div>\n'
                    '  <div class="el el-text" id="kinds-events--1" style="position:absolute; left:100px; top:200px; width:400px"><p>First</p></div>\n'
                    '  <div class="el el-text" id="kinds-events--2" style="position:absolute; left:100px; top:300px; width:400px"><p>Second</p></div>\n'
                    '  <div class="el el-text" style="position:absolute; left:700px; top:200px; width:400px">\n'
                    '    <ul>\n'
                    '      <li>Shown</li>\n'
                    '      <li id="kinds-events--3">Later</li>\n'
                    '    </ul>\n'
                    '  </div>\n'
                    '  <aside class="events" hidden>\n'
                    '    <p>click: show #kinds-events--1</p>\n'
                    '    <p>click: show #kinds-events--2, show #kinds-events--3</p>\n'
                    '    <p>click: hide #kinds-events--1 none</p>\n'
                    '  </aside>\n'
                    '</section>\n',
    "kinds/turned": '<section id="kinds-turned">\n  <div class="el el-text"><h2>Turned</h2></div>\n'
                    '  <div class="el el-text" data-direction="up" data-fit="fixed" style="position:absolute; left:100px; top:150px; width:80px; height:420px">\n    <p>Turned up</p>\n  </div>\n'
                    '  <div class="el el-text" data-columns="2" style="position:absolute; left:300px; top:150px; width:600px">\n    <p>Words that run on from one column into the next.</p>\n  </div>\n'
                    # (a block arrow with words, as the pitch's diagram: its words on the arrow, not on a patch of background)
                    '  <div class="el el-shape" style="position:absolute; left:400px; top:470px; width:120px; height:90px"><svg class="shape" data-shape="arrow" data-fill="ok" data-text="Act" data-size="24" data-color="background" aria-hidden="true"></svg></div>\n'
                    '</section>\n',
    "kinds/chart": '<section id="kinds-chart">\n'
                   '  <div class="el el-text"><h2>A chart</h2></div>\n'
                   '  <div class="el el-chart" style="position:absolute; left:100px; top:150px; width:560px; height:300px">\n'
                   '    <figure class="chart" data-chart="bar" data-x="Year">\n'
                   '      <figcaption>Bars</figcaption>\n'
                   '      <table>\n'
                   '        <tr><th></th><th>North</th><th>South</th></tr>\n'
                   '        <tr><th>2025</th><td>12</td><td>7</td></tr>\n'
                   '        <tr><th>2026</th><td>15.5</td><td></td></tr>\n'
                   '      </table>\n'
                   '    </figure>\n'
                   '  </div>\n'
                   '</section>\n',
    # A picture as the slide's background and one covering the slide on a click (the pitch's "Check everything" slide).
    "kinds/bleed": '<section id="kinds-bleed" class="blank" data-name="Before and after" data-header="none" data-footer="none" data-background-image="red.png">\n'
                   '  <div class="el el-picture fragment" style="position:absolute; left:0px; top:0px; width:1280px; height:720px"><img src="blue.png" alt="After"></div>\n'
                   '</section>\n',
    # More text than the page holds (its text made smaller, FIT), with a paragraph on a click, a box placed by hand (not made
    # smaller: at its place) and a picture as the slide's background.
    "kinds/full": '<section id="kinds-full" data-background-image="red.png">\n  <div class="el el-text"><h2>Too much</h2></div>\n'
                  + "".join('  <div class="el el-text"><p>Line %d of a slide that holds more text than its page has room for, so it is made smaller.</p></div>\n' % n for n in range(1, 18))
                  + '  <div class="el el-text fragment"><p>The last line, on a click.</p></div>\n'
                  '  <div class="el el-text" style="position:absolute; left:900px; top:40px; width:300px; height:80px"><p>Placed</p></div>\n</section>\n',
    # A box placed by hand, filled, over part of the slide's text: painted over it, as the tool draws it.
    "kinds/cover": '<section id="kinds-cover">\n  <div class="el el-text"><h2>Covered</h2></div>\n'
                   + "".join('  <div class="el el-text"><p>Words of the slide\'s own text, which run on under the orange box placed by hand over them.</p></div>\n' for _n in range(8))
                   + '  <div class="el el-shape" style="position:absolute; left:%dpx; top:%dpx; width:%dpx; height:%dpx"><svg class="shape" data-shape="rect" data-fill="#ff8800" data-stroke="none" aria-hidden="true"></svg></div>\n'
                   % COVER + '</section>\n',
    # Special characters in a link and a file name; a small run starting with a space; a paragraph all in one small
    # size; a long path in code, in a column.
    "kinds/odd": '<section id="kinds-odd" class="two-col" data-layout="two-col c888">\n'
                 '  <div data-area="1">\n'
                 '    <div class="el el-text"><h2>Odd text</h2></div>\n'
                 '  </div>\n'
                 '  <div data-area="2">\n'
                 '    <div class="el el-text"><p><b>Drag it.</b><span class="size-s"> Small words after</span></p></div>\n'
                 '    <div class="el el-text"><p><span class="size-s">All of it small, over two lines or more of a column</span></p></div>\n'
                 '    <div class="el el-text"><p><code>presentations/&lt;name&gt;/a-very-long-folder-name/presentation.json</code></p></div>\n'
                 '    <div class="el el-text"><p><a href="https://example.org/a_b%20c?x=1&amp;y=~z#top">an odd link</a></p></div>\n'
                 '  </div>\n'
                 '  <div data-area="3">\n'
                 '    <div class="el el-picture"><img src="my photo (1).png" alt=""></div>\n'
                 '  </div>\n'
                 '</section>\n',
    # Text styles (2026-12-09): a Subtitle as the frame's \framesubtitle, under its title, outside the flow; a Quote, a Caption.
    "kinds/styled": '<section id="kinds-styled">\n'
                    '  <div class="el el-text"><h2>Styled</h2></div>\n'
                    '  <div class="el el-text"><p class="subtitle">Below the title</p></div>\n'
                    '  <div class="el el-text"><p>Plain words.</p></div>\n'
                    '  <div class="el el-text"><blockquote>To be or not to be.</blockquote></div>\n'
                    '  <div class="el el-text"><p class="caption">A caption.</p></div>\n'
                    '</section>\n',
    # A slide with a name and no visible heading (2026-12-10): no frametitle, its name in the PDF's outline only, once
    # although its click makes two pages.
    "kinds/named": '<section id="kinds-named" data-name="Named &amp; 100% plain">\n'
                   '  <div class="el el-text"><p>Words with no heading.</p></div>\n'
                   '  <div class="el el-text fragment"><p>On a click.</p></div>\n'
                   '</section>\n',
}
FILES = {"kinds/bleed": {"red.png": ks.PNG, "blue.png": BLUE}, "kinds/odd": {"my photo (1).png": fixture.png(40, 20, (20, 140, 60))},
         "kinds/full": {"red.png": ks.PNG}}
OUTLINE = ks.OUTLINE[:-1] + [{"slide": s} for s in ("kinds-events", "kinds-turned", "kinds-chart", "kinds-bleed", "kinds-odd", "kinds-full", "kinds-cover", "kinds-styled", "kinds-named")] + ks.OUTLINE[-1:]
ERRORS = ("Undefined control sequence", "LaTeX Error", "Missing character", "Label(s) may have changed", "There were undefined",
          "Warning: Reference", "Warning: Citation", "Package hyperref Warning", "Font Warning: Font shape", "Emergency stop")


def library():
    """The examples' copy with kinds_sample's slides, this check's own and the presentation "compiled" in the theme "calibri"."""
    ks.SLIDES.update(MINE)
    for folder, files in FILES.items():
        ks.FILES.setdefault(folder, {}).update(files)
    work = fixture.examples_copy(scratch)
    ks.write(work)
    theme = os.path.join(work, "themes", "calibri")
    os.makedirs(theme)
    with open(os.path.join(theme, "theme.json"), "w", encoding="utf-8") as f:
        json.dump({"name": "calibri", "extends": "generic", "fonts": {"sans": "Calibri, sans-serif", "mono": "Courier New, monospace"}}, f)
    open(os.path.join(theme, "theme.css"), "w", encoding="utf-8").close()
    os.makedirs(os.path.join(work, "presentations", "compiled"))
    with open(os.path.join(work, "presentations", "compiled", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "compiled-talk", "title": "Compiled", "size": "16:10", "theme": {"name": "calibri"},
                   "footer": {"left": "{title}", "right": "{n}/{total}"}, "outline": OUTLINE}, f)
    return work


def predicted(name):
    """The pages the talk's clicks make in Beamer, per slide in the frames' order (the hidden ones last): one, and one
    per click (an event waiting for a click, else the highest step of its things and paragraphs)."""
    out = []
    for s in deck_in.read(name).slides:
        if s.events:
            clicks = sum(e.trigger not in ("with", "open", "after") for e in s.events)
        else:
            clicks = max([b.step for b in s.boxes] + [q.step for b in s.boxes for q in b.paragraphs] + [0])
        out.append((s.hidden, s.id, 1 + clicks))
    return [(i, n) for _h, i, n in sorted(out, key=lambda x: x[0])]


def frame_pages(folder, stem):
    """Each frame's pages, from Beamer's .nav (\\beamer@framepages {first}{last})."""
    with open(os.path.join(folder, stem + ".nav"), encoding="latin-1") as f:
        return [int(b) - int(a) + 1 for a, b in re.findall(r"\\beamer@framepages \{(\d+)\}\{(\d+)\}", f.read())]


def export(out, name="compiled"):
    said = io.StringIO()
    with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
        code = cli.export([name, "--beamer", "--no-browser", "--out", out])
    expect(code == 0 and os.path.isfile(out), f"the export: {said.getvalue()[-600:]}")
    return fixture.read(out), fixture.read(out + ".txt") if os.path.isfile(out + ".txt") else ""


def compiled(folder, stem):
    """pdflatex twice in the folder: (the exit codes, the second run's log, what each run wrote of the frames that ran over)."""
    codes, over = [], []
    for _run in range(2):
        try:
            codes.append(subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", stem + ".tex"], cwd=folder,
                                        stdin=subprocess.DEVNULL, capture_output=True, timeout=120).returncode)
        except subprocess.TimeoutExpired:
            codes.append("timeout")
        if codes[-1]:
            break
        aux = os.path.join(folder, stem + ".aux")
        over.append(sorted(set(re.findall(r"\\sdover\{[^\n]*", fixture.read(aux)))) if os.path.isfile(aux) else [])
    log = os.path.join(folder, stem + ".log")
    if not os.path.isfile(log):
        return codes, "", over
    with open(log, encoding="latin-1") as f:  # (TeX's log is bytes as they came; latin-1 reads every one)
        return codes, f.read(), over


def written(text, notice):
    """The .tex as each fix of 2026-12-09 wrote it."""
    def frame(label):  # (a frame's text with the group before it: from the blank line before it to its \end{frame})
        at = text.index("label=" + label)
        return text[text.rfind("\n\n", 0, at):text.index("\\end{frame}", at)]
    # Fonts of TeX Live's fonts-extra only where installed, said.
    expect("\\IfFileExists{carlito.sty}{\\usepackage[sfdefault]{carlito}}{}" in text and "fonts-extra" in notice, f"Calibri's carlito only where it is installed, said: {notice}")
    # Things placed by hand at the end of the frame, after the filll glue, built for each page and painted on it when it is
    # shipped out (no page mark: two runs place them, the text made smaller or not).
    styled = frame("kinds-styled")
    expect("\\frametitle{Styled}\n\\framesubtitle{Below the title}\n\\sdflow\n" in styled and "\\begin{quote}" in styled and "A caption." in styled,
           f"a Subtitle as \\framesubtitle after the title, before the flow; a Quote a quote environment: {styled[:500]}")
    named = frame("kinds-named")
    expect("\\frametitle" not in named and re.search(r"\\sdname\{\d\}\{Named \\& 100\\% plain\}\{name:kinds-named\}", named), f"a name without a heading a bookmark, no frametitle: {named[:400]}")
    hand_frame = frame("kinds-hand")
    expect("\\sdflowend\n\\vskip0pt plus1filll\n\\sdhand\n\\begin{tikzpicture}[overlay," in hand_frame and "remember picture" not in hand_frame
           and "\\AddToHookNext{shipout/foreground}{\\box\\sd@hand}" in text,
           f"the things placed by hand at the frame's end, painted at shipout: {hand_frame[:400]}")
    # Every picture covering the slide a layer of the background, the second from its click, that overlay named in the frame.
    bleed = frame("kinds-bleed")
    expect(re.search(r"\\usebackgroundtemplate\{\\rlap\{.*red\.png.*\\only<2->\{\\rlap\{.*blue\.png", bleed) and "\\only<2->{}" in bleed, f"the bleed's two layers: {bleed[:600]}")
    # A paragraph placed by hand on a click of its own.
    events = frame("kinds-events")
    expect("\\item<3->{} Later" in events, f"the list item placed by hand on its click: {events}")
    # A thing hidden on the last click: shown <2-3>, the overlay after it named so that Beamer makes the page without it.
    expect("\\uncover<2-3>{" in events and "\\only<4>{}" in events, f"a hide on the last click has its page: {events}")
    # A block arrow's words on the arrow, in its box's size, on no patch of background.
    turned = frame("kinds-turned")
    expect("-stealth] (400,515) -- (520,515);\n\\node[inner sep=0] at (460,515) {\\begin{minipage}" in turned and "fill=sd-background" not in turned,
           f"a block arrow's words on it: {turned[-700:]}")
    odd = frame("kinds-odd")
    expect(re.search(r"\{\\\w+\{\} Small words after\}", odd), f"a small run keeps its leading space: {odd[:500]}")
    expect(re.search(r"\{\\\w+ \{\\\w+ All of it small[^}]*\}\\endgraf\}", odd), f"a paragraph all in one size spaced for it: {odd[:700]}")
    expect("presentations/\\allowbreak{}" in odd, "a long path breaks after /")
    expect("\\begin{column}{0.48\\textwidth}\\sdpar" in odd and "\\newcommand{\\sdpar}{\\raggedright" in text, "a column's text ragged, its paragraphs spaced")
    expect("{compiled-files/my-photo-1.png}" in odd, f"a file name with spaces and brackets written plainly: {odd[-400:]}")
    expect("\\usepackage[T1]{fontenc}" in text and "\\insertmainframenumber{}" in text and "\\pdfstringdefDisableCommands{\\def\\translate#1{#1}}" in text,
           "T1, the total without the hidden slides, \\appendix's bookmark")
    expect("[plain" not in text and ",plain" not in text, "no [plain] frame (it would drop the title slide's footer)")
    # Things placed by hand painted after the frame's text (built at its end, painted when the page is shipped out).
    cover = frame("kinds-cover")
    order = [cover.find(s) for s in ("\\sdflowend", "\\sdhand\n\\begin{tikzpicture}[overlay,", "\\sdhandend")]
    expect(-1 not in order and order == sorted(order),
           f"the cover slide's placed box after its text: {cover[-700:]}")


def outline(folder, stem):
    """The PDF's bookmarks as hyperref wrote them for it (the .out file, \\BOOKMARK [level][-]{key}{title}{parent}), each
    title as text: a PDF string, in UTF-16 with its octal escapes where hyperref made it so."""
    out = []
    for raw in re.findall(r"\\BOOKMARK \[[^\]]*\]\[[^\]]*\]\{[^}]*\}\{((?:[^{}]|\{[^{}]*\})*)\}", fixture.read(os.path.join(folder, stem + ".out"))):
        data = re.sub(rb"\\([0-7]{3})", lambda m: bytes([int(m[1], 8)]), re.sub(rb"\\(.)", lambda m: m[0] if m[1].isdigit() else m[1], raw.encode("latin-1")))
        out.append(data[2:].decode("utf-16-be") if data.startswith(b"\xfe\xff") else data.decode("latin-1"))
    return out


def painted(folder, text, got):
    """The cover slide's page as pdftoppm draws it: inside the orange box placed by hand only orange (painted over the
    text), and in the same rows right of it dark pixels (the text runs on there, so it is under the box)."""
    if not shutil.which("pdftoppm"):
        print("beamer-compile: the cover slide's page not looked at, no pdftoppm on PATH")
        return
    number = text[:text.index("label=kinds-cover")].count("\\begin{frame}")
    page = sum(got[:number - 1]) + 1
    talk = deck_in.read("compiled")
    stem = os.path.join(folder, "cover")
    subprocess.run(["pdftoppm", "-r", "100", "-singlefile", "-f", str(page), "-l", str(page), os.path.join(folder, "compiled.pdf"), stem], check=True)
    with open(stem + ".ppm", "rb") as f:
        data = f.read()
    _magic, w, h, _max = data.split(maxsplit=4)[:4]
    w, h = int(w), int(h)
    pixels = data[len(data) - w * h * 3:]
    at = lambda x, y: pixels[(y * w + x) * 3:(y * w + x) * 3 + 3]  # noqa: E731
    left, top, width, height = (round(v * w / talk.width) if k % 2 == 0 else round(v * h / talk.height) for k, v in enumerate(COVER))
    inside = [at(x, y) for y in range(top + 3, top + height - 3) for x in range(left + 3, left + width - 3)]
    not_orange = [p for p in inside if abs(p[0] - 0xff) > 12 or abs(p[1] - 0x88) > 12 or p[2] > 12]
    beside = [at(x, y) for y in range(top + 3, top + height - 3) for x in range(left + width + 5, w - 10)]
    expect(not not_orange and any(max(p) < 120 for p in beside),
           f"the cover slide (page {page}): {len(not_orange)} of {len(inside)} pixels in the box not orange (text painted over it), "
           f"{sum(max(p) < 120 for p in beside)} dark pixels beside it (text under it)")


def main():
    if not shutil.which("pdflatex"):
        print("beamer-compile: skipped, no pdflatex on PATH")
        return
    library()
    folder = os.path.join(scratch, "out")
    os.makedirs(folder)
    out = os.path.join(folder, "compiled.tex")
    text, notice = export(out)
    written(text, notice)
    codes, log, measured = compiled(folder, "compiled")
    expect(codes == [0, 0], f"pdflatex exits 0 twice: {codes}\n{log[-1500:]}")
    found = [e for e in ERRORS if e in log]
    expect(not found, f"the second run's log: {found}: " + " | ".join(line for line in log.split("\n") if any(e in line for e in found))[:800])
    over = [m.group(0) for m in re.finditer(r"Overfull \\(hbox \(([\d.]+)|vbox \(([\d.]+))pt too \w+\)[^\n]*", log) if m.group(3) or float(m.group(2)) > 2]
    expect(not over, f"no box runs off the page, no line off its place by more than 2pt: {over[:6]}")
    # A frame whose text runs over the page made smaller in the second run; both runs wrote the same, so a third changes nothing.
    full = text[:text.index("label=kinds-full")].count("\\begin{frame}")  # (its frame number: Beamer counts every frame)
    expect(len(measured) == 2 and measured[0] == measured[1] and any(m.startswith("\\sdover{%d}" % full) for m in measured[0]),
           f"the full slide (frame {full}) measured as running over, the same in both runs: {measured}")
    pages = re.search(r"Output written on .*?\((\d+) pages?", log, re.S)
    want, got = predicted("compiled"), frame_pages(folder, "compiled")
    expect(pages and int(pages.group(1)) == sum(n for _i, n in want) and got == [n for _i, n in want],
           f"{pages and pages.group(1)} pages where the clicks make {sum(n for _i, n in want)}; the frames that differ (slide, clicks' pages, frame's): "
           f"{[(i, n, g) for (i, n), g in zip(want, got) if n != g]}")
    painted(folder, text, got)
    marks = outline(folder, "compiled")
    expect(marks.count("Named & 100% plain") == 1, f"the named slide's name once in the PDF's outline (hyperref's .out): {marks}")
    # Inter (the generic theme's font: kinds_sample's talk, exported, not compiled): by its font family's name where
    # fonts-extra's inter is installed (its T1 .fd), else Beamer's sans-serif, and the report says just that.
    inter, notice = export(os.path.join(folder, "kinds.tex"), "kinds")
    expect("\\IfFileExists{T1Inter-TLF.fd}{\\renewcommand{\\sfdefault}{Inter-TLF}}{}" in inter
           and "Inter is drawn in Inter where its package for pdflatex (inter, in TeX Live's fonts-extra) is installed; without it, in Beamer's own sans-serif." in notice,
           f"Inter where installed, said: {notice}")
    print(f"compiled compiled.tex with pdflatex twice: {pages and pages.group(1)} pages")


if __name__ == "__main__":
    try:
        main()
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    sys.exit(fixture.report())
