#!/usr/bin/env python3
"""Beamer export (app/convert/: deck_in → the model → beamer_out; a .tex and its <stem>-files/), without a
browser, in a temporary copy of the examples only:

- the presentation of every kind (tests/kinds_sample.py, as convert-out-check writes it), with a
  few slides of its own (a heading of every LaTeX special character, click steps in the flow and by hand),
  written as .tex and read back as text: environments and braces balanced (comments, lstlisting bodies
  and escaped braces skipped), every \\includegraphics file there, the specials escaped, frames in order
  with their titles, lists nested by level, columns for two columns, the table's merges, maths untouched,
  code in lstlisting in a fragile frame, notes, sections, \\pause and \\uncover where the steps are,
  hidden slides after \\appendix, the report's lines;
- the tutorial and the pitch written the same way, balanced, every frame there;
- then the real oracle when there is one: the first of pdflatex, latexmk, tectonic, xelatex or lualatex
  on PATH compiles this presentation and the tutorial (twice at most, a time limit), exit 0 and the page
  count from the log; without one it prints "not compiled: no pdflatex here" and does not fail.

usage: python3 -B tests/beamer-out-check.py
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
scratch = tempfile.mkdtemp(prefix="slide-deck-beamer-out-")
for key, value in (("XDG_CONFIG_HOME", "config"), ("XDG_DATA_HOME", "data"), ("SLIDE_DECK_HOME", "examples")):
    os.environ[key] = os.path.join(scratch, value)
os.environ["SLIDE_DECK_CONFIG_DIR"] = os.path.join(scratch, "config", "slide-deck")
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
import kinds_sample as co  # noqa: E402  (the presentation of every kind, its slides and their files)
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
import convert  # noqa: E402
from convert import beamer_in, beamer_out, cli, deck_in  # noqa: E402

TITLE = "Specials # % & _ { } $ ~ ^ \\ <b> | a--b"
ESCAPED = "Specials \\# \\% \\& \\_ \\{ \\} \\$ \\textasciitilde{} \\textasciicircum{} \\textbackslash{} \\textless{}b\\textgreater{} \\textbar{} a-{}-b"
MINE = {
    "kinds/special": '<section id="kinds-special" data-layout="plain 7e55">\n'
                     '  <div data-area="1">\n'
                     '    <div class="el el-text"><h2>Specials # % &amp; _ { } $ ~ ^ \\ &lt;b&gt; | a--b</h2></div>\n'
                     '  </div>\n'
                     '  <div data-area="2">\n'
                     '    <div class="el el-text"><p>Arrows → α ✓ 😀 and&nbsp;space</p></div>\n'
                     '  </div>\n'
                     '</section>\n',
    "kinds/steps": '<section id="kinds-steps" class="two-col" data-layout="two-col c888">\n'
                   '  <div data-area="1">\n'
                   '    <div class="el el-text"><h2>Steps in the flow</h2></div>\n'
                   '  </div>\n'
                   '  <div data-area="2">\n'
                   '    <div class="el el-text"><p>Words first</p></div>\n'
                   '  </div>\n'
                   '  <div data-area="3">\n'
                   '    <div class="el el-picture fragment"><img src="red.png" alt=""></div>\n'
                   '  </div>\n'
                   '</section>\n',
    "kinds/uncover": '<section id="kinds-uncover" data-layout="plain 7e55">\n'
                     '  <div data-area="1">\n'
                     '    <div class="el el-text"><h2>Steps by hand</h2></div>\n'
                     '  </div>\n'
                     '  <div data-area="2">\n'
                     '    <div class="el el-text"><p>Now</p></div>\n'
                     '    <div class="el el-picture fragment"><img src="red.png" alt=""></div>\n'
                     '  </div>\n'
                     '  <div class="el el-text fragment" style="position:absolute; left:100px; top:500px; width:300px; height:100px">\n'
                     '    <p>Later by hand</p>\n'
                     '  </div>\n'
                     '</section>\n',
}
OUTLINE = co.OUTLINE[:-1] + [{"slide": "kinds-special"}, {"slide": "kinds-steps"}, {"slide": "kinds-uncover"}, co.OUTLINE[-1]]
COMPILERS = ("pdflatex", "latexmk", "tectonic", "xelatex", "lualatex")


def library():
    """convert-out-check's library with this check's slides and the presentation "beamer" beside it."""
    co.SLIDES.update(MINE)
    co.FILES.update({"kinds/steps": {"red.png": co.PNG}, "kinds/uncover": {"red.png": co.PNG}})
    work = fixture.examples_copy(scratch)
    co.write(work)
    os.makedirs(os.path.join(work, "presentations", "beamer"))
    with open(os.path.join(work, "presentations", "beamer", "presentation.json"), "w", encoding="utf-8") as f:
        json.dump({"id": "beamer-talk", "title": TITLE, "theme": {"name": "generic"}, "footer": {"left": "{title}", "right": "{n}/{total}"}, "outline": OUTLINE}, f)
    return work


def balanced(text, what):
    """Environments and braces matched; comments, lstlisting bodies and escaped characters skipped."""
    envs, braces, k, wrong = [], 0, 0, []
    while k < len(text) and not wrong:
        c = text[k]
        if c == "%":
            k = text.find("\n", k) if text.find("\n", k) >= 0 else len(text)
            continue
        if c == "\\":
            name = re.match(r"[A-Za-z]+", text[k + 1:])
            if not name:
                k += 2
                continue
            k += 1 + len(name.group(0))
            env = re.match(r"\{([^}]*)\}", text[k:]) if name.group(0) in ("begin", "end") else None
            if env and name.group(0) == "begin":
                envs.append(env.group(1))
                k += len(env.group(0))
                if env.group(1) == "lstlisting":
                    end = text.find("\\end{lstlisting}", k)
                    wrong += ["an lstlisting never ends"] if end < 0 else []
                    k, envs = end + len("\\end{lstlisting}"), envs[:-1]
            elif env:
                wrong += [] if envs and envs[-1] == env.group(1) else [f"\\end{{{env.group(1)}}} closes {envs[-1:] or 'nothing'}"]
                envs, k = envs[:-1], k + len(env.group(0))
            continue
        braces += {"{": 1, "}": -1}.get(c, 0)
        wrong += ["a } before its {"] if braces < 0 else []
        k += 1
    wrong += [f"{braces} braces left open"] * bool(braces) + [f"environments left open: {envs}"] * bool(envs)
    expect(not wrong, f"{what}: not balanced: {wrong}")


def frames(text):
    """[(its options, its title, its whole text)] in the file's order."""
    out = []
    for m in re.finditer(r"\\begin\{frame\}\[([^\]]*)\](.*?)\n\\end\{frame\}", text, re.S):
        title = re.search(r"\\frametitle\{(.*)\}\n", m.group(2))
        out.append((m.group(1), title.group(1) if title else "", m.group(0)))
    return out


def lint(text, what):
    """What a compiler would refuse, read from the text alone: each frame's environments nested, [fragile] where
    verbatim-like content is, no raw special character outside maths, code and verbatim, labels unique and every
    \\hyperlink's target there, no overlay outside a frame, the columns no wider than \\textwidth."""
    body = text.split("\\begin{document}", 1)[-1]
    got = frames(body)
    for opts, title, whole in got:
        balanced(whole, f"{what}, frame {title or opts}")
        if re.search(r"\\begin\{(lstlisting|verbatim|semiverbatim)\}|\\verb", whole):
            expect("fragile" in opts.split(","), f"{what}: the frame {title or opts} holds code but is not [fragile]")
    bare = re.sub(r"(?<!\\)%[^\n]*", "", body)
    bare = re.sub(r"\\begin\{lstlisting\}.*?\\end\{lstlisting\}", "", bare, flags=re.S)
    bare = re.sub(r"\\\(.*?\\\)|\\\[.*?\\\]", "", bare, flags=re.S)
    bare = re.sub(r"\\(href|hyperlink|url|includegraphics(\[[^\]]*\])?|setcounter\{[^}]*\}|cite(\[[^\]]*\])?|bibliography)\{[^}]*\}", "", bare)
    bare = re.sub(r"\\begin\{tabular\}.*?\\end\{tabular\}", lambda m: m.group(0).replace("&", ""), bare, flags=re.S)
    bare = re.sub(r"\\begin\{lrbox\}\{\\\w+\}|\\usebox\{\\\w+\}|\\newsavebox\{\\\w+\}", "", bare)
    raw = re.findall(r"(?<!\\)[#_^$&]", re.sub(r"\\\\|\\[#_^$&%{}]", "", bare))
    expect(not raw, f"{what}: raw special characters outside maths and code: {raw[:10]}")
    labels = re.findall(r"label=([\w-]+)", body)
    expect(len(labels) == len(set(labels)), f"{what}: a frame label twice: {sorted(k for k in labels if labels.count(k) > 1)[:4]}")
    targets = set(re.findall(r"\\hyperlink\{([^}]*)\}", body)) - set(labels)
    expect(not targets, f"{what}: \\hyperlink to no frame: {sorted(targets)[:4]}")
    outside = re.sub(r"\\begin\{frame\}.*?\\end\{frame\}|\\usebackgroundtemplate\{[^\n]*", "", body, flags=re.S)  # (a background's layers come on their clicks)
    expect(not re.search(r"<\d+->|\\pause|\\uncover", outside), f"{what}: an overlay outside a frame: {re.findall(r'.{30}(?:<[0-9]+->|pause|uncover).{20}', outside)[:2]}")
    for columns in re.findall(r"\\begin\{columns\}.*?\\end\{columns\}", body, re.S):
        widths = [float(w) for w in re.findall(r"\\begin\{column\}\{([\d.]+)\\textwidth\}", columns)]
        expect(sum(widths) <= 1.0001, f"{what}: columns wider than the text: {widths}")


def check_model():
    """A model made by hand: a picture the browser drew again as PNG is included as .png, one with no PNG framed;
    Paragraph.step as \\pause when the clicks rise one at a time, else \\item<n-> and an uncoverenv."""
    from convert import model
    area = model.Area("body", ["any"], 64, 148, 1152, 536)
    layouts = {"plain": model.Layout("plain", areas=[model.Area("title", ["heading"], 64, 36, 1152, 96), area], kind="plain")}
    item = lambda text, step, start=1: model.Paragraph([model.Run(text)], level=1, list="number", start=start, step=step)  # noqa: E731
    slides = [model.Slide("pics", "plain", boxes=[
        model.Box("picture", 64, 148, 400, 200, role="body", area="body", media=model.Media("robot.svg", co.PNG, "image/png")),
        model.Box("picture", 64, 360, 400, 200, role="body", area="body", media=model.Media("other.svg", b"<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml"))]),
        model.Slide("rising", "plain", boxes=[model.Box("body", 64, 148, 1152, 300, role="body", area="body", paragraphs=[item("a", 0, 3), item("b", 1, 3), item("c", 2, 3)])]),
        model.Slide("mixed", "plain", boxes=[model.Box("body", 64, 148, 1152, 300, role="body", area="body", paragraphs=[
            item("a", 0), item("b", 2), item("c", 1), model.Paragraph([model.Run("later words")], step=3)]),
            model.Box("code", 64, 500, 300, 100, code="x → y ü", language="python")])]
    pres = model.Presentation("by hand", layouts=layouts, slides=slides)
    path = os.path.join(scratch, "model", "hand.tex")
    os.makedirs(os.path.dirname(path))
    beamer_out.write(pres, path)
    text = fixture.read(path)
    lint(text, "hand")
    expect("{hand-files/robot.png}" in text and os.path.isfile(os.path.join(scratch, "model", "hand-files", "robot.png"))
           and text.count("\\sdmissing{") == 1 and "\\sdmissing{" in text and "other.svg}" in text.split("\\sdmissing{")[1][:200],
           "a picture with its PNG from the browser included as .png, the framed box only for one without")
    rising, mixed = (f[2] for f in frames(text)[1:3])
    expect(re.search(r"\\setcounter\{enumi\}\{2\}\n\\item\{\} a\n\\pause \\item\{\} b\n\\pause \\item\{\} c", rising), f"clicks rising one at a time are \\pause: {rising}")
    expect("\\item<3->{} b" in mixed and "\\item<2->{} c" in mixed and "\\begin{uncoverenv}<4->later words" in mixed and "\\pause" not in mixed,
           f"clicks in another order are \\item<n-> and an uncoverenv: {mixed}")
    expect("x -> y u" in mixed and any("plain ASCII" in s for _n, s in pres.simplified), f"code in ASCII, said: {mixed}")
    # Text styles (2026-12-09): a frame's first Subtitle its \framesubtitle (in Beamer's look: its size and muted colour
    # left), a Quote a quote environment, a second Subtitle a paragraph.
    styled = model.Box("body", 64, 148, 1152, 300, role="body", area="body", paragraphs=[
        model.Paragraph([model.Run("Below the title", colour="muted", size=40)], style="subtitle"), model.Paragraph([model.Run("Plain")]),
        model.Paragraph([model.Run("To be")], style="quote"), model.Paragraph([model.Run("Again")], style="subtitle")])
    pres = model.Presentation("styled", layouts=layouts, slides=[model.Slide("styled", "plain", boxes=[
        model.Box("title", role="title", area="title", paragraphs=[model.Paragraph([model.Run("Styles")])]), styled])])
    beamer_out.write(pres, os.path.join(scratch, "model", "styled.tex"))
    text = fixture.read(os.path.join(scratch, "model", "styled.tex"))
    lint(text, "styled")
    expect("\\frametitle{Styles}\n\\framesubtitle{Below the title}\n\\sdflow\nPlain\\endgraf\n\\begin{quote}To be\\end{quote}\nAgain\\endgraf" in text,
           f"a Subtitle as \\framesubtitle, a Quote as a quote environment: {text[text.find('label=styled'):][:300]}")
    # A slide's name (Benjamin (RELAY), 2026-12-10): \frametitle its visible heading only; a slide with no heading but a name
    # has no frametitle, its name a PDF bookmark (\sdname, under its section's level) on the frame's first page; one with
    # neither has neither. Read back, the bookmark is the slide's name again and no heading.
    words = model.Box("body", 64, 148, 1152, 300, role="body", area="body", paragraphs=[model.Paragraph([model.Run("Words")])])
    pres = model.Presentation("named", layouts=layouts, sections=[model.Section("Part", 0)], slides=[
        model.Slide("unheaded", "plain", boxes=[words], name="Where we stand & why"),
        model.Slide("headed", "plain", boxes=[model.Box("title", role="title", area="title", paragraphs=[model.Paragraph([model.Run("Shown")])]), words], name="Other"),
        model.Slide("bare", "plain", boxes=[words])])
    named_tex = os.path.join(scratch, "model", "named.tex")
    beamer_out.write(pres, named_tex)
    text = fixture.read(named_tex)
    lint(text, "named")
    got = frames(text)[-3:]
    marks = [re.findall(r"\\sdname\{[^\n]*", f[2]) for f in got]
    expect([f[1] for f in got] == ["", "Shown", ""] and marks == [["\\sdname{2}{Where we stand \\& why}{name:unheaded}"], [], []]
           and "\\newcommand{\\sdname}[3]{\\only<1>{\\pdfbookmark[#1]{#2}{#3}}}" in text,
           f"\\frametitle the heading only; a name without one a bookmark; neither, neither: {[(f[1], m) for f, m in zip(got, marks)]}")
    back = beamer_in.read(named_tex)
    expect([(s.name, any(b.kind == "title" for b in s.boxes)) for s in back.slides[-3:]] == [("Where we stand & why", False), ("", True), ("", False)],
           f"read back, the bookmark is the slide's name and no heading: {[(s.name, [b.kind for b in s.boxes]) for s in back.slides[-3:]]}")
    bibs = []
    for k, entry in enumerate(("@book{knuth_84, title={Old}}\n@misc{other, title={O}}\n", "@book{knuth_84, title={The TeXbook}}\n")):
        bibs.append(os.path.join(scratch, "model", f"{k}.bib"))
        with open(bibs[-1], "w", encoding="utf-8") as f:
            f.write(entry)
    heading = lambda words: model.Box("title", role="title", area="title", paragraphs=[model.Paragraph([model.Run(words)])])  # noqa: E731
    claim = model.Paragraph([model.Run("See "), model.Run("[1, p. 3]", bold=True, cite="knuth_84, other", page="3"), model.Run(" and "), model.Run("[2]", cite="bad key")])
    for refs in (True, False):
        slides = [model.Slide("cited", "plain", boxes=[heading("Claims"), model.Box("body", role="body", area="body", paragraphs=[claim])])]
        slides += [model.Slide("refs", "plain", boxes=[heading("Works cited"), model.Box("body", role="body", area="body", paragraphs=[model.Paragraph([model.Run("Knuth.")])])])] * refs
        pres = model.Presentation("cited", layouts=layouts, slides=slides, meta={"bibliography": bibs, "references": {"title": "Works cited"}})
        path = os.path.join(scratch, "model", f"cited {refs}.tex")
        beamer_out.write(pres, path)
        text, bib = fixture.read(path), os.path.join(scratch, "model", f"cited-{refs}.bib")
        lint(text, f"cited {refs}")
        if refs:
            expect("\\textbf{\\cite[3]{knuth_84,other}}" in text and "[2]" in text and "\\begin{frame}[allowframebreaks,label=refs]" in text
                   and "\\bibliographystyle{plain}\n\\bibliography{cited-True}" in text and "Knuth." not in text and os.path.isfile(bib)
                   and "The TeXbook" in fixture.read(bib) and "Old" not in fixture.read(bib) and "@misc{other" in fixture.read(bib)
                   and any("drawn by BibTeX" in s for _n, s in pres.simplified), f"\\cite with its page, the References frame, one .bib the later winning: {text[-700:]}")
        else:
            expect("\\cite" not in text and "\\bibliography" not in text and "\\textbf{[1, p. 3]}" in text and not os.path.exists(bib)
                   and any("no References slide" in s for _n, s in pres.simplified), f"without a References slide the citations are their words: {pres.simplified}")


def files_there(path, text, what):
    folder = os.path.dirname(path)
    pictures = re.findall(r"\\includegraphics\[[^\]]*\]\{([^}]*)\}", text)
    missing = [p for p in pictures if not os.path.isfile(os.path.join(folder, p))]
    expect(not missing, f"{what}: pictures not beside the .tex: {missing[:4]}")
    return pictures


def export(name, path):
    """The presentation written as .tex: through convert.export when the front has "beamer", else as it would."""
    if "beamer" in convert.FORMATS:
        _out, said = convert.export(name, "beamer", path)
        return said
    made = deck_in.read(name)
    beamer_out.write(made, path)
    return made.simplified


def check_kinds():
    path = os.path.join(scratch, "out", "beamer.tex")
    os.makedirs(os.path.dirname(path))
    said = [s for _n, s in export("beamer", path)]
    text = fixture.read(path)
    balanced(text, "beamer")
    lint(text, "beamer")
    pictures = files_there(path, text, "beamer")
    expect(any(p.endswith(".png") for p in pictures) and not any(p.endswith((".svg", ".webp", ".gif")) for p in pictures), f"beamer: included pictures {pictures}")
    for name in ("green.svg", "dot.webp", "dot.gif", "clip.mp4", "sound.mp3"):
        expect(os.path.isfile(os.path.join(scratch, "out", "beamer-files", name)), f"beamer: {name} is not in beamer-files/")
        expect(name in text, f"beamer: {name} is not named in the .tex")
    expect(text.count("\\sdmissing{") >= 3, "beamer: the pictures pdflatex cannot read have no framed box")
    got = frames(text)
    ids = [o["slide"] for o in deck.walk(OUTLINE)]
    labels = [re.search(r"label=([\w-]+)", opts).group(1) for opts, _t, _x in got]
    expect(labels == [i for i in ids if i != "kinds-hidden"] + ["kinds-hidden"], f"beamer: frames {labels}")
    by = dict(zip(labels, got))
    titles = [t for _o, t, _x in got]
    expect(titles[1:7] == ["Runs and lists", "By hand", "A table", "Shared column", "Maths", "Media"], f"beamer: titles {titles}")
    expect(by["kinds-special"][1] == ESCAPED, f"beamer: the specials {by['kinds-special'][1]!r}")
    expect("\\title{" + ESCAPED + "}" in text, "beamer: the presentation's title is not escaped")
    expect("\\DeclareUnicodeCharacter{2192}{\\ensuremath{\\rightarrow}}" in text and "\\DeclareUnicodeCharacter{03B1}{\\ensuremath{\\alpha}}" in text
           and "\\DeclareUnicodeCharacter{1F600}{?}" in text and "\\DeclareUnicodeCharacter{2713}{\\ensuremath{\\checkmark}}" in text,
           "beamer: characters pdflatex lacks are not declared")
    opening = by["kinds-open"]
    expect("plain" not in opening[0] and "\\usebeamerfont{title}" in opening[2] and "Every kind" in opening[2]
           and "{\\def\\sdfooter{}\n\\setbeamertemplate{headline}{}\n\\begin{frame}[label=kinds-open,c]" in text,
           f"beamer: the title slide, not [plain] (which would drop its footer), without the section bar: {opening[0]}")
    runs = by["kinds-runs"][2]
    for piece in ("\\textbf{bold}", "\\textit{it}", "\\underline{under}", "\\sdstrike{gone}", "\\textcolor{sd-accent}{accent}", "\\textcolor{sdFF0000}{red}", "\\MakeUppercase{loud}",
                  "\\colorbox{sd-ok!35}{ok}", "{\\Large big}", "\\textsubscript{2}", "\\textsuperscript{2}", "\\texttt{code()}",
                  "\\href{https://example.org/}", "\\hyperlink{kinds-table}{", "(slide \\hyperlink{kinds-table}{\\textcolor{sd-accent}{4}})"):
        expect(piece in runs, f"beamer: the runs lack {piece}")
    # (The lists' own marks, 2026-12-06: a square bullet, an item without one, letters.)
    nested = re.search(r"\\begin\{itemize\}\n\\item\{\} One\n\\begin\{itemize\}\n\\item\[(?:■|\\ensuremath\{\\blacksquare\})\]\{\} One and a half\n\\end\{itemize\}\n(?:\\pause )?\\item(?:<2->)?\{\} Two\n"
                       r"\\item\[\]\{\} Aside\n\\end\{itemize\}\n"
                       r"\\begin\{enumerate\}\[a\.\]\n\\setcounter\{enumi\}\{2\}\n\\item\{\} Third\n\\end\{enumerate\}\n\{\\centering Centred\\endgraf\}", runs)
    expect(nested, f"beamer: list levels {runs[:600]}")
    expect("\\note{Say this.\\endgraf" in runs and "Slide notes (the text for readers)" in runs and "For readers." in runs, "beamer: the notes")
    cols = by["kinds-cols"]
    expect("fragile" in cols[0] and cols[2].count("\\begin{column}{") == 2 and "\\begin{columns}[T]" in cols[2], f"beamer: two columns {cols[0]}")
    expect(re.search(r"\\begin\{lstlisting\}\[language=Python\]\nprint\(\"hi\"\)\n\\end\{lstlisting\}", cols[2]), "beamer: the code is not an lstlisting")
    expect(not any("fragile" in o for o, _t, x in got if "lstlisting" not in x), "beamer: a frame without code is fragile")
    expect(re.search(r"\\begin\{alertblock\}\{Mind\}\nThe gap\\endgraf\n\\end\{alertblock\}", cols[2]), f"beamer: the titled block is not an alertblock: {cols[2][-200:]!r}")
    table = by["kinds-table"][2]
    expect("\\multicolumn{2}{" in table and "Wide" in table and "Tall" in table and re.search(r"\\\\ \\hline\n.*Tall", table), f"beamer: the table {table[-500:]}")
    maths = by["kinds-maths"][2]
    expect("\\( a^2 \\)" in maths and "\\[ E = mc^2 \\]" in maths, "beamer: the maths is not as it was")
    hand = by["kinds-hand"][2]
    expect("\\sdhand\n\\begin{tikzpicture}[overlay," in hand and "shape=diamond" not in hand and "-stealth" in hand and "fill=sd-accent" in hand, "beamer: things placed by hand")
    expect(re.search(r"\\path\[fill=sd-alert[^\]]*\] \(460,620\) \.\. controls \(480,540\) and \(500,540\) \.\. \(510,580\) \.\. controls \(523\.\d+,606\.\d+\) and \(540,593\.\d+\) \.\. \(560,540\) -- \(560,620\) -- cycle;", hand),
           f"beamer: a freeform shape as TikZ's path through its points, its quadratic curve as a cubic: {hand[:200]}")
    expect("\\tableofcontents[currentsection]" in hand and "\\insertsectionhead" in text.split("\\begin{document}")[0], f"beamer: the contents list and the section in the headline: {hand[:300]}")
    box = re.search(r"inner sep=([\d.]+)mm[^\]]*\] at \(250,275\) \{\\begin\{minipage\}\[c\]\[([\d.]+)mm\]\[c\]\{([\d.]+)mm\}.*?In a box", hand)
    pad = 2 * float(box.group(1)) if box else 0  # (the box's padding is the node's inner sep, outside the minipage)
    expect(box and 15 < float(box.group(2)) + pad <= 18.75 and 30 < float(box.group(3)) + pad <= 37.5, f"beamer: the text box placed by hand is not at its place and size, its words in the middle {hand}")
    expect(by["kinds-steps"][2].count("\\pause") == 1 and "uncover" not in by["kinds-steps"][2], "beamer: steps in the flow are not \\pause")
    up = by["kinds-uncover"][2]
    expect("\\uncover<3->{\\node[" in up and "\\node<" not in up and "\\begin{uncoverenv}<2->" in up and "\\pause" not in up, f"beamer: steps beside a thing placed by hand are not \\uncover: {up}")
    media = by["kinds-media"][2]
    expect("\\href{beamer-files/clip.mp4}" in media and "\\href{beamer-files/sound.mp3}" in media, "beamer: video and sound are not links to their files")
    expect(re.search(r"\{\\setbeamercolor\{background canvas\}\{bg=sd0B3954\}\n\\def\\sdfooter\{\}\n\\begin\{frame\}\[label=kinds-back\]", text), "beamer: the own background or no footer")
    expect("\\usebackgroundtemplate{" in text.split("label=kinds-full")[0][-400:], "beamer: the picture covering a slide is not its background")
    expect("\\def\\sdfooter{\\sdfoot{" + ESCAPED + "}{}{\\insertframenumber{}/\\insertmainframenumber{}}}" in text, "beamer: the footer (its total without the hidden slides)")
    sections = re.findall(r"\\(section|subsection)\{([^}]*)\}\n\\begin\{frame\}\[label=([\w-]+)", text)
    expect(sections == [("section", "Text", "kinds-runs"), ("subsection", "Inner", "kinds-hand")], f"beamer: sections {sections}")
    expect(text.index("\\appendix") < text.index("label=kinds-hidden") and "% \\setbeameroption{show notes" in text, "beamer: the hidden slide is not after \\appendix")
    for line in ("Slide 7: the video is a link to clip.mp4", "Slide 7: the sound is a link", "a shape of the kind squiggle is a rectangle", "The GIF pictures on slide 3",
                 "The SVG pictures on slide 3", "The WebP pictures on slide 3", "The pictures on slide 3 are shown whole: their crop", "Slide 4: a cell merged down", "after \\appendix",
                 "Slide notes are added to each slide's \\note", "question marks: 😀", "run pdflatex twice", "Beamer sections",
                 "Slide 3: a picture filling a shape is left out: the shape keeps its colour"):
        expect(any(line in s for s in said), f"beamer: the report lacks {line!r}:\n" + "\n".join(said))
    for gone in ("written as its TeX text", "estimated without a browser", "PowerPoint"):
        expect(not any(gone in s for s in said), f"beamer: the report still says {gone!r}")
    command_line()
    return path


def command_line():
    """./slide export --beamer (Benjamin, 2026-12-08): the speaker notes in it by default, as \\note; --no-notes leaves
    them out; the presenter-only parts ordinary content, --no-presenter leaves them out; the two apart."""
    out = os.path.join(scratch, "out", "cli.tex")

    def run(*more):
        said = io.StringIO()
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            code = cli.export(["beamer", "--beamer", "--no-browser", "--out", out, *more])
        return code, said.getvalue(), fixture.read(out) if os.path.isfile(out) else ""
    code, said, text = run()
    expect(code == 0 and "\\note{Say this." in text and "with the speaker notes (\\note); --no-notes leaves them out" in said
           and "presenter-only parts are ordinary content in it" in said, f"beamer: the default export has no speaker notes: {said[-300:]}")
    code, said, text = run("--no-notes")
    expect(code == 0 and "Say this." not in text and "For readers." in text and "speaker notes are not in the file (--no-notes)" in said, f"beamer: --no-notes: {said[-300:]}")
    code, said, text = run("--no-presenter")
    expect(code == 0 and "\\note{Say this." in text and "presenter-only parts are left out (--no-presenter)" in said, f"beamer: --no-presenter keeps the notes: {said[-300:]}")


def check_example(name):
    path = os.path.join(scratch, "out", name + ".tex")
    export(name, path)
    text = fixture.read(path)
    balanced(text, name)
    lint(text, name)
    files_there(path, text, name)
    data = deck.bundle(name, everything=True)
    got = frames(text)
    expect(len(got) == len(data["slides"]), f"{name}: {len(got)} frames for {len(data['slides'])} slides")
    labels = [re.search(r"label=([\w-]+)", o).group(1) for o, _t, _x in got]
    expect(len(set(labels)) == len(labels), f"{name}: labels used twice")
    firsts = [deck.first_heading(s["text"]) for s in data["slides"] if not s.get("hidden")]
    expect(sum(1 for f in firsts if f and f.replace("&", "\\&") in text) >= len([f for f in firsts if f]) - 2, f"{name}: headings missing")
    return path


def check_custom_size():
    """A size of one's own (1080x1920, portrait): Beamer's nearest aspectratio (54, 125 × 100 mm) and a page of the
    slide's own proportions, \\geometry after the class, 56.25 × 100 mm; compiled (where pdflatex is), the PDF's page
    that size; read back, the slide 405 × 720 again."""
    with open(os.path.join(deck.HOME, "presentations", "kinds", deck.PRES_FILE), encoding="utf-8") as f:
        data = json.load(f)
    data.pop("id", None)
    deck.save("upright", {**data, "title": "Upright", "size": "1080x1920", "outline": [{"slide": "kinds-hand"}, {"slide": "kinds-runs"}]})
    path = os.path.join(scratch, "upright", "upright.tex")
    os.makedirs(os.path.dirname(path))
    beamer_out.write(deck_in.read("upright"), path)
    text = fixture.read(path)
    expect("\\documentclass[aspectratio=54,t]{beamer}\n\\geometry{paperwidth=56.25mm,paperheight=100mm}\n" in text,
           f"beamer: a size of its own is the nearest aspectratio and \\geometry of its proportions: {text[:400]}")
    back = beamer_in.read(path)
    expect(abs(back.width - 405) < 0.01 and back.height == 720, f"beamer: read back, the portrait slide is {back.width} × {back.height}")
    got = compile_with(path) if shutil.which("pdflatex") else None
    if got:
        expect(got[1] == 0, f"beamer: the portrait slide does not compile: {got[3][-400:]}")
        info = subprocess.run(["pdfinfo", path[:-4] + ".pdf"], capture_output=True, text=True).stdout if shutil.which("pdfinfo") else None
        box = re.search(r"Page size:\s*([\d.]+) x ([\d.]+) pts", info or "")
        expect(info is None or (box and abs(float(box[1]) - 159.449) < 0.05 and abs(float(box[2]) - 283.465) < 0.05),
               f"beamer: the portrait slide's page is not 56.25 × 100 mm (159.449 × 283.465 pt): {info}")


def compile_with(path):
    """(the program, exit code, pages, the log's end) for the first TeX on PATH; None without one."""
    program = next((p for p in COMPILERS if shutil.which(p)), None)
    if not program:
        return None
    folder, stem = os.path.dirname(path), os.path.splitext(os.path.basename(path))[0]
    argv = {"latexmk": ["latexmk", "-pdf", "-interaction=nonstopmode", "-halt-on-error", stem + ".tex"], "tectonic": ["tectonic", stem + ".tex"]}.get(
        program, [program, "-interaction=nonstopmode", "-halt-on-error", stem + ".tex"])
    code = 0
    for _run in range(1 if program in ("latexmk", "tectonic") else 2):
        try:
            code = subprocess.run(argv, cwd=folder, stdin=subprocess.DEVNULL, capture_output=True, timeout=300).returncode
        except subprocess.TimeoutExpired:
            code = "timeout"
        if code:
            break
    log = fixture.read(os.path.join(folder, stem + ".log")) if os.path.isfile(os.path.join(folder, stem + ".log")) else ""
    pages = re.search(r"Output written on .*?\((\d+) pages?", log, re.S)
    return program, code, int(pages.group(1)) if pages else None, log[-1500:]


def main():
    work = library()
    errors = [f for f in fixture._format.validate(work).errors if '"squiggle"' not in f["text"]]
    expect(not errors, "the check's own slides are not valid in the format: " + "; ".join(f"{f['file']}:{f['line']}: {f['text']}" for f in errors[:4]))
    made = [check_kinds()] + [check_example(name) for name in ("tutorial", "pitch")]
    check_model()
    check_custom_size()
    for path in made[:2]:
        got = compile_with(path)
        if got is None:
            print("not compiled: no pdflatex here (nor latexmk, tectonic, xelatex or lualatex)")
            break
        program, code, pages, log = got
        expect(code == 0, f"{os.path.basename(path)}: {program} failed ({code}):\n{log}")
        frames_in = len(frames(fixture.read(path)))
        expect(pages is not None and pages >= frames_in, f"{os.path.basename(path)}: {pages} pages for {frames_in} frames")
        print(f"compiled {os.path.basename(path)} with {program}: {pages} pages")


if __name__ == "__main__":
    try:
        main()
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    sys.exit(fixture.report())
