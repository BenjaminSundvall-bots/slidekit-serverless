#!/usr/bin/env python3
"""Beamer import (app/convert/beamer_in.py: a .tex → the model), without a browser or TeX, in a temporary folder:

- .tex files the check writes itself: a 16:9 talk with every construct the reader knows (the title page, contents,
  sections, the inline looks and colours, sizes, links, escapes, quotes, accents, own commands, maths, a footnote,
  a citation, notes, lists, code, display maths, columns, blocks and a theorem, pictures (a PNG through
  \\graphicspath, a PDF, a missing one), a float with its caption, a table, \\pause and overlays, allowframebreaks,
  TikZ, \\appendix, \\againframe); a 4:3 file with \\input; one with an unknown environment and command; a broken one
  with an unclosed frame; and the refusals (not .tex, no frames, no file): the model asserted (slides, layouts,
  titles, levels, runs' looks, maths untouched, columns, cells, code and language, picture bytes, notes, sections,
  steps, the report's lines); two talks as people write them (a maths lecture with amsthm, mathtools and labels;
  a metropolis talk in Latin-1 with \\xspace and \\metroset) and a report saying a thing once for many slides;
- a model with a citation, a References slide, a list from 3 and a background picture through beamer_out and back;
- each model written into a library of its own with deck_out.write, the format clean, and the kinds deck_out does
  not write yet listed; ./slide import of the talk into a library of its own, and of a LaTeX article refused;
- the round trip of the export: the tutorial (deck_in) → beamer_out → beamer_in, how much of its slides, titles,
  words, maths, sections and notes come back, printed, with loose floors.

usage: python3 -B tests/beamer-in-check.py
"""
import os
import re
import subprocess
import sys
import tempfile
from dataclasses import replace

sys.dont_write_bytecode = True
scratch = tempfile.mkdtemp(prefix="slide-deck-beamer-in-")
for key, value in (("XDG_CONFIG_HOME", "config"), ("XDG_DATA_HOME", "data"), ("SLIDE_DECK_HOME", "examples")):
    os.environ[key] = os.path.join(scratch, value)
os.environ["SLIDE_DECK_CONFIG_DIR"] = os.path.join(scratch, "config", "slide-deck")
os.environ.update({"GIT_AUTHOR_NAME": "slide-deck check", "GIT_COMMITTER_NAME": "slide-deck check",
                   "GIT_AUTHOR_EMAIL": "check@localhost", "GIT_COMMITTER_EMAIL": "check@localhost"})
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402

sys.path.insert(0, deck.APP)
from convert import beamer_in, beamer_out, deck_in, deck_out  # noqa: E402

PNG = fixture.png(40, 20, (200, 30, 30))
PDF = b"%PDF-1.4\n% not a real drawing\n"
TALK = r"""\documentclass[aspectratio=169,11pt]{beamer}
\usetheme{Madrid}
\usecolortheme{beaver}
\usepackage{graphicx}
\graphicspath{{img/}}
\definecolor{brand}{HTML}{1F77B4}
\colorlet{soft}{red!50}
\newcommand{\R}{\mathbb{R}}
\newcommand{\tool}{slide-deck}
\newcommand{\pair}[2]{(#1, #2)}
\newcommand{\opt}[1][x]{#1}
\newtheorem{law}{Law}
\addbibresource{refs.bib}
\title[Short]{Robots \& Rules}
\subtitle{A test talk}
\author{Ada Lovelace \and Alan Turing}
\institute{Analytical Engine Lab}
\date{1 May 2026}
\begin{document}
\begin{frame}
  \titlepage
\end{frame}
\begin{frame}{Contents}
  \tableofcontents
\end{frame}
\section{Text}
\begin{frame}{Looks}{A subtitle}
  Plain, \textbf{bold}, \textit{italic}, \emph{emph}, \underline{under}, \texttt{code}, % a comment
  \textcolor{red}{red}, \textcolor[HTML]{00FF00}{green}, \textcolor[rgb]{0,0,1}{blue}, {\color{brand}brand}, \textcolor{soft}{soft}, \alert{alert}, \structure{structure}, \textsc{smallcaps}, \MakeUppercase{shout}, {\scshape scshaped}.

  {\large large} and {\tiny tiny}; \url{https://example.com}, \href{https://example.org}{a link}; 50\% \& \_ \# \$ \{ \}.
  Quotes ``double'' and `single', dashes -- and ---, a~b, line\\break, \"o \'e \aa{} \o{} \c{c} \v{s}.
  \tool{} is here; $\R^2$ and \(\pair{a}{b}\) and $x_1$.
  Footnote here\footnote{The \textbf{note} text.} and \cite[p.~12]{knuth84,lamport94}.
  \note{Say hello. \textbf{Then} on.}
\end{frame}
\subsection{Lists}
\begin{frame}
  \frametitle{Lists}
  \begin{itemize}
    \item First
    \begin{enumerate}
      \item One
      \item Two
    \end{enumerate}
    \item Second
  \end{itemize}
  \begin{description}
    \item[Term] Its meaning
  \end{description}
\end{frame}
\section{Things}
\begin{frame}[fragile]{Code and maths}
\begin{lstlisting}[language=Python]
def f(x):
    return x % 2  # stays
\end{lstlisting}
\begin{minted}{rust}
fn main() {}
\end{minted}
\begin{verbatim}
raw \textbf{kept}
\end{verbatim}
  Inline \verb|\verb| here.
  \[ E = mc^2 \]
  \begin{align}
    a &= b \\
    c &= d
  \end{align}
  $$\int_0^1 x\,dx$$
\end{frame}
\begin{frame}{Columns}
  \begin{columns}
    \begin{column}{0.6\textwidth}
      Left words
    \end{column}
    \begin{column}{0.4\textwidth}
      \includegraphics[width=\linewidth]{robot}
    \end{column}
  \end{columns}
\end{frame}
\begin{frame}{Blocks}
  \begin{block}{Block title}
    Block body
  \end{block}
  \begin{alertblock}{Careful}
    Hot
  \end{alertblock}
  \begin{law}[Newton]
    Force
  \end{law}
\end{frame}
\begin{frame}{Pictures and a table}
  \begin{figure}
    \centering
    \includegraphics[width=0.5\textwidth]{robot.png}
    \caption{A robot}
  \end{figure}
  \includegraphics{diagram}
  \includegraphics{missing}
  \begin{tabular}{|l|c|r|}
    \hline
    Name & Kind & Size \\
    \hline
    \multicolumn{2}{c}{Wide} & 3 \\
    a & b & c \\
    \hline
  \end{tabular}
\end{frame}
\begin{frame}{Steps}
  Before
  \pause
  After pause
  \begin{itemize}
    \item<3-> Third on
    \item Always
  \end{itemize}
  \uncover<4->{Uncovered}
  \only<2>{Only two}
\end{frame}
\begin{frame}[<+->]{Plus}
  \begin{itemize}
    \item A
    \item B
  \end{itemize}
\end{frame}
\begin{frame}[allowframebreaks]{Long}
  Long words
\end{frame}
\begin{frame}{By hand}
  \begin{tikzpicture}
    \draw (0,0) -- (1,1);
  \end{tikzpicture}
\end{frame}
\appendix
\begin{frame}{Backup}
  Spare
\end{frame}
\againframe{intro}
\end{document}
"""
INPUTS = "\\documentclass{beamer}\n\\begin{document}\n\\input{part}\n\\begin{frame}{Main}\nMain words\n\\end{frame}\n\\end{document}\n"
PART = "\\begin{frame}{From part}\nPart words\n\\input{deeper}\n\\end{frame}\n"
ODD = ("\\documentclass{beamer}\n\\newcommand{\\twice}[2][x]{#1#2}\n\\begin{document}\n\\begin{frame}{Odd}\n\\mystery{kept words}\n"
       "\\begin{weird}stuff\\end{weird}\n\\end{frame}\n\\end{document}\n")
BROKEN = "\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{Open}\nUnclosed words\n\\begin{frame}{Next}\nNext words\n\\end{frame}\n\\end{document}\n"
WORSE = "\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{Only}\n\\textbf{unclosed brace $x\n\\begin{itemize}\\item one\n"


def write(name, text, data=None):
    path = os.path.join(scratch, "tex", name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data if data is not None else text.encode("utf-8"))
    return path


def text_of(paragraphs):
    return " / ".join("".join(r.text for r in p.runs) for p in paragraphs)


def runs(slide):
    return [r for b in slide.boxes for p in b.paragraphs for r in p.runs]


def said(pres, words, n=None):
    return any(words in sentence and (n is None or k == n) for k, sentence in pres.simplified)


def check_talk(path):
    p = beamer_in.read(path)
    s = p.slides
    expect(p.width == 1280 and p.height == 720 and len(s) == 13, f"16:9 and thirteen slides: {p.width} {p.height} {len(s)}")
    expect(p.title == "Robots & Rules" and p.meta.get("bibliography") == [os.path.join(os.path.dirname(path), "refs.bib")], f"title and .bib: {p.title!r} {p.meta}")
    first = s[0]
    expect(first.layout == "title" and p.layouts["title"].kind == "title" and text_of(first.boxes[0].paragraphs) == "Robots & Rules" and first.boxes[0].role == "title"
           and text_of(first.boxes[1].paragraphs) == "A test talk / Ada Lovelace, Alan Turing / Analytical Engine Lab / 1 May 2026", f"the title page: {first}")
    listing = [b for b in s[1].boxes if b.kind == "body"][0]
    toc = listing.paragraphs
    expect([(text_of([q]), q.level, q.list) for q in toc] == [("Text", 1, "number"), ("Lists", 2, "number"), ("Things", 1, "number")] and listing.contents == "all"
           and not said(p, "table of contents") and p.header is True, f"the contents, a list of the sections made again when drawn; Madrid's headline the section bar: {listing} {p.header}")
    expect([(x.title, x.start) for x in p.sections] == [("Text", 2), ("Text: Lists", 3), ("Things", 4)], f"sections: {p.sections}")
    looks = s[2]
    look = {r.text.strip(" ,.;"): r for r in runs(looks)}
    # (the subtitle a Subtitle, the theme's text style, since 2026-12-09; italics before)
    expect(text_of(looks.boxes[0].paragraphs) == "Looks" and looks.boxes[1].paragraphs[0].style == "subtitle" and text_of(looks.boxes[1].paragraphs) == "A subtitle",
           f"the frame's title and subtitle: {looks.boxes[:2]}")
    wanted = {"bold": ("bold", True), "italic": ("italic", True), "emph": ("italic", True), "under": ("underline", True), "code": ("code", True),
              "red": ("colour", "#ff0000"), "green": ("colour", "#00ff00"), "blue": ("colour", "#0000ff"), "brand": ("colour", "#1f77b4"),
              "soft": ("colour", "#ff8080"), "alert": ("colour", "alert"), "structure": ("colour", "accent"), "large": ("size", 32 * 1.09), "tiny": ("size", 32 * .55),
              "https://example.com": ("link", "https://example.com"), "a link": ("link", "https://example.org"), "1": ("baseline", "sup"),
              "smallcaps": ("caps", "small"), "shout": ("caps", "all"), "scshaped": ("caps", "small")}
    wrong = {k: (look.get(k) and vars(look[k])) for k, (field, value) in wanted.items() if not look.get(k) or getattr(look[k], field) != value}
    expect(not wrong, f"the runs' looks: {wrong}")
    words = "".join(r.text for r in runs(looks))
    for piece in ("50% & _ # $ { }", "“double” and ‘single’", "dashes – and —", "a\u00a0b", "line\nbreak", "ö é å ø ç š", "slide-deck is here",
                  "\\(\\mathbb{R}^2\\)", "\\((a, b)\\)", "\\(x_1\\)", "[knuth84, lamport94, p.\u00a012]"):
        expect(piece in words, f"{piece!r} in the text: {words!r}")
    expect("comment" not in words and text_of(looks.slide_notes) == "1. The note text." and text_of(looks.notes) == "Say hello. Then on."
           and any(r.bold and r.text == "Then" for q in looks.notes for r in q.runs), f"the comment gone, footnote and notes: {looks.slide_notes} {looks.notes}")
    cites = [(r.text, r.cite, r.page) for r in runs(looks) if r.cite]
    expect(cites == [("[knuth84, lamport94, p. 12]", "knuth84, lamport94", "12")] and said(p, "footnote is a slide note", 3) and said(p, "citation keeps its keys", 3),
           f"the footnote said, the citation's keys and page: {cites}")
    items = [(text_of([q]), q.level, q.list, q.start) for b in s[3].boxes if b.kind == "body" for q in b.paragraphs]
    expect(items == [("First", 1, "bullet", 1), ("One", 2, "number", 1), ("Two", 2, "number", 1), ("Second", 1, "bullet", 1), ("Term Its meaning", 0, "", 1)]
           and runs(s[3])[-2].bold and runs(s[3])[-2].text == "Term", f"lists by level, description's label bold: {items}")
    code = [b for b in s[4].boxes if b.kind == "code"]
    expect([(b.language, b.code) for b in code] == [("python", "def f(x):\n    return x % 2  # stays"), ("rust", "fn main() {}"), ("", "raw \\textbf{kept}")]
           and all(b.area == "body" and b.role == "body" for b in code), f"code with its language, comments in it kept: {[(b.language, b.code) for b in code]}")
    maths = [b for b in s[4].boxes if b.kind == "maths"]
    expect([b.maths for b in maths] == ["\\[ E = mc^2 \\]", "\\[\\begin{align}\n    a &= b \\\\\n    c &= d\n  \\end{align}\\]", "\\[\\int_0^1 x\\,dx\\]"]
           and all(b.display and text_of(b.paragraphs) == b.maths for b in maths) and said(p, "Equation numbers", 5), f"display maths untouched: {[b.maths for b in maths]}")
    expect(any(r.code and r.text == "\\verb" for r in runs(s[4])), "inline \\verb as code")
    cols = s[5]
    picture = [b for b in cols.boxes if b.kind == "picture"]
    expect(cols.layout == "two-col-60" and p.layouts["two-col-60"].kind == "columns" and [a.name for a in p.layouts["two-col-60"].areas] == ["title", "left", "right"]
           and text_of([b for b in cols.boxes if b.area == "left"][0].paragraphs) == "Left words" and picture and picture[0].area == "right"
           and picture[0].media.data == PNG and picture[0].media.content_type == "image/png", f"columns by their widths: {cols}")
    left, right = p.layouts["two-col-60"].areas[1:]
    expect(abs(left.w / (left.w + right.w) - .6) < .01, f"the columns' widths: {left.w} {right.w}")
    blocks = [b for b in s[6].boxes if b.kind == "body"]
    expect([text_of(b.paragraphs) for b in blocks] == ["Block title / Block body", "Careful / Hot", "Law (Newton) / Force"]
           and [b.block for b in blocks] == ["block", "alert", "block"] and not any(b.paragraphs[0].runs[0].bold or b.fill for b in blocks) and not said(p, "block is a text box"),
           f"blocks and a theorem: {blocks}")
    things = s[7].boxes
    kinds = [b.kind for b in things]
    expect(kinds == ["title", "picture", "body", "picture", "body", "table"], f"pictures, caption, table in order: {kinds}")
    expect(things[1].media.data == PNG and things[1].w <= 576 and abs(things[1].w / things[1].h - 2) < .01 and things[2].paragraphs[0].align == "center"
           and text_of(things[2].paragraphs) == "A robot" and things[2].paragraphs[0].style == "caption",
           f"a picture through \\graphicspath, its width, its caption (a Caption): {things[1:3]}")
    expect(things[3].media.name == "diagram.pdf" and things[3].media.data == PDF and said(p, "diagram.pdf is a PDF", 8)
           and text_of(things[4].paragraphs) == "[picture: missing]" and said(p, "missing is not beside", 8), "the PDF kept and said, the missing picture said")
    rows = things[5].rows
    expect([[text_of(c.paragraphs) for c in r] for r in rows] == [["Name", "Kind", "Size"], ["Wide", "", "3"], ["a", "b", "c"]]
           and all(c.header for c in rows[0]) and not any(c.header for c in rows[1]) and rows[1][0].colspan == 2 and rows[1][1].covered, f"the table: {rows}")
    # (\only<2> hides a thing again: the frame's overlays are events, model.Slide.events, not steps.)
    steps = [(b.kind, b.step, [(text_of([q]), q.step) for q in b.paragraphs]) for b in s[8].boxes]
    b = s[8].boxes
    events = [(e.trigger, [(a.verb, a.thing) for a in e.actions]) for e in s[8].events]
    expect(steps == [("title", 0, [("Steps", 0)]), ("body", 0, [("Before", 0)]), ("body", 0, [("After pause", 0), ("Third on", 0), ("Always", 0)]),
                     ("body", 0, [("Uncovered", 0)]), ("body", 0, [("Only two", 0)])] and len(b) == 5
           and events == [("click", [("show", b[4].id), ("show", b[2].id)]), ("click", [("show", b[2].paragraphs[1].id), ("hide", b[4].id)]), ("click", [("show", b[3].id)])]
           and all((b[2].id, b[3].id, b[4].id, b[2].paragraphs[1].id)), f"\\pause and overlays: {steps} {events}")
    plus = [(text_of([q]), q.step) for b in s[9].boxes if b.kind == "body" for q in b.paragraphs]
    expect(plus == [("A", 0), ("B", 1)], f"the frame's <+-> on each item: {plus}")
    expect(said(p, "allowframebreaks", 11) and [b.kind for b in s[11].boxes] == ["title", "code"] and s[11].boxes[1].language == "latex"
           and "\\draw (0,0) -- (1,1);" in s[11].boxes[1].code and said(p, "tikzpicture is kept as its LaTeX", 12), "allowframebreaks said, TikZ as LaTeX")
    expect([x.hidden for x in s] == [False] * 12 + [True] and said(p, "\\againframe{intro}", 0) and said(p, "Madrid") and said(p, "beaver")
           and said(p, "\\opt") and said(p, "\\R, \\pair, \\tool"), f"appendix hidden; theme, commands and againframe said: {p.simplified}")
    expect(all(b.area in [a.name for a in p.layouts[x.layout].areas] and b.w > 0 and b.h > 0 for x in s for b in x.boxes), "every box in an area of its layout, with a size")
    return p


def check_small(paths):
    wide = beamer_in.read(paths["inputs"])
    expect(wide.width == 960 and [text_of(x.boxes[0].paragraphs) for x in wide.slides] == ["From part", "Main"] and "Part words" in text_of(wide.slides[0].boxes[1].paragraphs)
           and said(wide, "part.tex (named by \\input) is read") and said(wide, "deeper, named by \\input, is inside a file"), f"4:3 and \\input one level: {wide.slides} {wide.simplified}")
    odd = beamer_in.read(paths["odd"])
    boxes = odd.slides[0].boxes
    expect([b.kind for b in boxes] == ["title", "body", "code"] and text_of(boxes[1].paragraphs) == "kept words" and boxes[2].code == "\\begin{weird}stuff\\end{weird}"
           and said(odd, "A weird is kept as its LaTeX", 1) and said(odd, "\\mystery") and said(odd, "\\twice"), f"unknown environment and command: {boxes} {odd.simplified}")
    broken = beamer_in.read(paths["broken"])
    expect([text_of(x.boxes[0].paragraphs) for x in broken.slides] == ["Open", "Next"] and said(broken, "no \\end{frame}", 1), f"an unclosed frame read to the next: {broken.simplified}")
    worse = beamer_in.read(paths["worse"])
    expect(len(worse.slides) == 1 and said(worse, "no \\end{frame}", 1), f"an unclosed frame, brace and list read to the end: {worse.slides}")
    for path, words in ((paths["notes"], "is not a LaTeX file (.tex)"), (paths["article"], "has no frames: it is not a Beamer presentation (its class is article)"),
                        (os.path.join(scratch, "tex", "gone.tex"), "could not be read")):
        try:
            beamer_in.read(path)
            expect(False, f"{path} refused")
        except ValueError as error:
            expect(words in str(error) and isinstance(error, beamer_in.NotBeamer), f"refused with a sentence: {error}")
    return [wide, odd, broken, worse]


def written(models):
    """Each model into a library with deck_out; the format clean; the kinds it does not write yet."""
    lib = os.path.join(scratch, "library")
    deck.library_init(lib)
    gaps = set()
    for k, pres in enumerate(models):
        name, folders = deck_out.write(pres, f"beamer-{k}")
        expect(os.path.isfile(os.path.join(lib, "presentations", name, "presentation.json")), f"{name} written")
        gaps |= {sentence for _, sentence in pres.simplified if "not written yet" in sentence or "is left out." in sentence and "form a browser" in sentence}
    errors = fixture._format.validate(lib).errors
    expect(not errors, f"the format clean: {errors[:5]}")
    # A Beamer table takes the theme's table look (its rules, header and bands), never a plain grid.
    tables = [t for top, _, files in os.walk(os.path.join(lib, "slides")) for f in files if f == "slide.html"
              for t in re.findall(r"<table[^>]*>", open(os.path.join(top, f), encoding="utf-8").read())]
    expect(tables and all('class="deck-table"' in t for t in tables), f"a Beamer table drawn in the theme's table look: {tables}")
    print("deck_out does not write yet: " + ("; ".join(sorted(gaps)) or "nothing"))


def command_line(path):
    """./slide import of the talk into a library of its own: one new presentation, its report, the format clean."""
    lib = os.path.join(scratch, "by-hand")
    run = lambda *a: subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "app", "backend", "deck.py"), *a], capture_output=True, text=True,  # noqa: E731
                                    env={**os.environ, "SLIDE_DECK_HOME": lib})
    made = run("library", "init", lib)
    done = run("import", path)
    report = os.path.join(lib, "presentations", "talk", "import-report.md")
    expect(made.returncode == 0 and done.returncode == 0 and "13 slides" in done.stdout and os.path.isfile(report) and "Madrid" in fixture.read(report),
           f"./slide import talk.tex: {done.returncode} {done.stdout!r} {done.stderr[-400:]!r}")
    refused = run("import", os.path.join(scratch, "tex", "article.tex"))
    expect(refused.returncode == 1 and "has no frames" in refused.stderr, f"./slide import refuses a LaTeX article: {refused.returncode} {refused.stderr!r}")


def words_of(pres, notes=False):
    out = []
    for slide in pres.slides:
        paragraphs = slide.notes + slide.slide_notes if notes else [q for b in slide.boxes for q in b.paragraphs + [q for r in b.rows or [] for c in r for q in c.paragraphs]]
        text = " ".join("".join(r.text for r in q.runs) for q in paragraphs) + ("" if notes else " " + " ".join(b.code for b in slide.boxes))
        out += re.findall(r"\w+", text.replace("\u00a0", " "))
    return out


def round_trip(work):
    source = deck_in.read("tutorial")
    for box in (b for s in source.slides for b in s.boxes if b.kind == "picture" and b.media):  # (as a measured export has them: the browser's PNG of each)
        box.media = replace(box.media, data=fixture.png(16, 9, (90, 120, 200)), content_type="image/png")
    path = os.path.join(scratch, "round", "tutorial.tex")
    os.makedirs(os.path.dirname(path))
    beamer_out.write(source, path)
    back = beamer_in.read(path)
    shown = [s for s in source.slides if not s.hidden] + [s for s in source.slides if s.hidden]  # (the export's order: hidden slides after \appendix)
    titles = lambda pres: ["".join(r.text for q in b.paragraphs for r in q.runs) for s in pres.slides for b in s.boxes if b.kind == "title"]  # noqa: E731
    count = lambda pres, test: sum(bool(test(b)) for s in pres.slides for b in s.boxes)  # noqa: E731
    found = lambda a, b: sum(min(a.count(w), b.count(w)) for w in set(a)) / max(len(a), 1)  # noqa: E731
    tex = lambda pres: re.findall(r"\\\(.*?\\\)|\\\[.*?\\\]", " ".join(r.text for s in pres.slides for b in s.boxes for q in b.paragraphs for r in q.runs), re.S)  # noqa: E731
    numbers = {"slides": (len(back.slides), len(source.slides)), "titles": found(titles(source), titles(back)), "words": found(words_of(source), words_of(back)),
               "maths": found(tex(source), tex(back)), "notes": found(words_of(source, True), words_of(back, True)),
               "pictures": (count(back, lambda b: b.kind == "picture"), count(source, lambda b: b.kind == "picture")),
               "steps": (count(back, lambda b: b.step) + sum(bool(q.step) for s in back.slides for b in s.boxes for q in b.paragraphs),
                         count(source, lambda b: b.step) + sum(bool(q.step) for s in source.slides for b in s.boxes for q in b.paragraphs)),
               "sections": {s.title for s in source.sections} - {"No section"} == {s.title for s in back.sections},
               "hidden": [s.hidden for s in back.slides] == [s.hidden for s in shown],
               "layouts": sum((a.layout.split("-")[0], b.layout.split("-")[0]) in (("two", "two"), ("title", "title"), ("plain", "plain")) for a, b in zip(back.slides, shown)) / len(shown)}
    print("round trip of the tutorial (deck_in → beamer_out → beamer_in): " + ", ".join(f"{k} {v:.0%}" if isinstance(v, float) else f"{k} {v}" for k, v in numbers.items()))
    expect(numbers["slides"][0] == numbers["slides"][1] and numbers["titles"] >= .9 and numbers["words"] >= .85 and numbers["maths"] >= .9 and numbers["notes"] >= .85
           and numbers["sections"] and numbers["hidden"] and numbers["pictures"][0] == numbers["pictures"][1] and numbers["steps"][0] >= numbers["steps"][1],
           f"the round trip keeps most: {numbers}")
    return back


LECTURE = r"""\documentclass{beamer}
\usepackage{amsmath,amsthm,mathtools}
\newcommand{\Z}{\mathbb{Z}}
\DeclarePairedDelimiter\floor{\lfloor}{\rfloor}
\theoremstyle{definition}
\newtheorem{defn}{Definition}
\newtheorem*{thm*}{Theorem}
\begin{document}
\begin{frame}{One}
  \begin{defn}[Divides] $a \mid b$ when $b = ka$. \end{defn}
  \begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}
\end{frame}
\begin{frame}{Two}
  \begin{lemma}\label{lem:basic} For all $a \in \Z$. \end{lemma}
  \begin{proof}<2-> Write $b = ka$. \qedhere \end{proof}
  \begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}
\end{frame}
\begin{frame}{Three}
  \begin{align} \gcd(a, b) &= \gcd(b, a \bmod b) \label{eq:euclid} \end{align}
  By \eqref{eq:euclid} and Lemma~\ref{lem:basic}, $\floor{x} \le x$.
\end{frame}
\begin{frame}{Four}
  \begin{thm*} Infinitely many primes. \end{thm*}
  \begin{tikzpicture}\draw (0,0) -- (1,1);\end{tikzpicture}
\end{frame}
\end{document}
"""
METRO = r"""\documentclass[10pt]{beamer}
\usetheme[progressbar=frametitle]{metropolis}
\usepackage{xspace}
\newcommand{\themename}{\textbf{\textsc{metropolis}}\xspace}
\metroset{block=fill}
\author{F.~M\"uller}
\begin{document}
\begin{frame}{Contents}
  \setbeamertemplate{section in toc}[sections numbered]
  Why \themename? The \themename theme, Ünïcode in Latin-1.
\end{frame}
\begin{frame}{Data}
  \metroset{block=transparent}
  \begin{exampleblock}{Storage} Parquet, {\sc big}. \end{exampleblock}
  \includegraphics{a.png} \includegraphics{b.png} \includegraphics{c.png}
\end{frame}
\begin{frame}[standout]
  Questions?
\end{frame}
\end{document}
"""


def check_real():
    """Two talks as people write them: a maths lecture (amsthm, mathtools, labels) and a metropolis one in Latin-1."""
    p = beamer_in.read(write("lecture.tex", LECTURE))
    s = p.slides
    first = lambda slide: [text_of(b.paragraphs[:1]) for b in slide.boxes if b.kind == "body"]  # noqa: E731
    expect(first(s[0]) == ["Definition (Divides)"] and first(s[3]) == ["Theorem"] and [b.step for b in s[1].boxes if b.kind == "body"] == [0, 1],
           f"own and starred theorems, a proof on its click: {first(s[0])} {first(s[3])} {s[1].boxes}")
    expect([b.maths for b in s[2].boxes if b.kind == "maths"] == ["\\[\\begin{align} \\gcd(a, b) &= \\gcd(b, a \\bmod b) \\end{align}\\]"]
           and "By (eq:euclid) and Lemma lem:basic, \\(\\left\\lfloor x \\right\\rfloor \\le x\\)." in text_of(s[2].boxes[-1].paragraphs),
           f"labels out of the maths, references as their names, a paired delimiter written out: {s[2].boxes}")
    expect(said(p, "Slides 1, 2 and 4: A tikzpicture is kept as its LaTeX", 0) and not said(p, "A tikzpicture is kept", 1) and not said(p, "Commands it does not know")
           and [b.block for b in s[1].boxes if b.kind == "body"] == ["block", "block"],
           f"a sentence said on three slides is one line: {p.simplified}")
    toc = beamer_in.read(write("toc.tex", "\\documentclass{beamer}\n\\begin{document}\n\\section{Start}\n\\begin{frame}{Where}\n  \\tableofcontents[currentsection]\n\\end{frame}\n\\end{document}\n"))
    marked = [b.contents for b in toc.slides[0].boxes if b.contents]
    expect(marked == ["current"] and toc.header is False and p.header is None, f"[currentsection] marks the frame's section; the plain theme shows no section bar: {marked} {toc.header} {p.header}")
    refs = beamer_in.read(write("refs.tex", "\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{One}\n  See \\ref{two}, \\pageref{fig}, \\nameref{two}, \\eqref{eq},"
                                " \\hyperlink{two}{2} and \\hyperlink{two}{go}.\n\\end{frame}\n\\begin{frame}<1>[label=two]{Two}\n  \\begin{equation}a\\label{eq}\\end{equation}\n"
                                "  \\begin{figure}x\\label{fig}\\end{figure}\n\\end{frame}\n\\end{document}\n"))
    linked = [(r.text, r.link, r.show) for r in runs(refs.slides[0]) if r.link or r.show]
    expect(linked == [("2", "#slide-2", "number"), ("2", "#slide-2", "number"), ("Two", "#slide-2", "title"), ("2", "#slide-2", "number"), ("go", "#slide-2", "")]
           and "(eq)" in text_of(refs.slides[0].boxes[-1].paragraphs) and said(refs, "A cross reference to anything but a frame", 1),
           f"\\ref, \\pageref and \\nameref to a frame's label, and a \\hyperlink showing its number, are cross references; \\eqref its name: {linked} {refs.simplified}")
    path = write("metro.tex", "", METRO.encode("cp1252"))
    m = beamer_in.read(path)
    words = [text_of(b.paragraphs) for x in m.slides for b in x.boxes if b.kind == "body"]
    expect(words[:2] == ["Why metropolis? The metropolis theme, Ünïcode in Latin-1.", "Storage / Parquet, big."] and "[picture: c.png]" in words[2]
           and words[-1] == "Questions?" and said(m, "not UTF-8") and said(m, "3 pictures are not beside the file (a.png, b.png, c.png)", 0)
           and not said(m, "is not beside the file:") and not said(m, "Commands it does not know"), f"xspace, \\metroset, \\setbeamertemplate's options, Latin-1: {words} {m.simplified}")
    return [p, m]


def cited_trip():
    """A model with a citation, a References slide, a numbered list from 3 and a background picture through
    beamer_out and back: the keys and page, the slide, the list's start and the picture come back."""
    model = beamer_in.model
    lib, own = write("cite/library.bib", "@book{knuth84, title={Old}}\n"), write("cite/own.bib", "@book{knuth84, title={The TeXbook}}\n@misc{web_1, title={W}}\n")
    title = lambda words: model.Box("title", role="title", area="title", paragraphs=[model.Paragraph([model.Run(words)])])  # noqa: E731
    claim = model.Paragraph([model.Run("As shown "), model.Run("(Knuth, 1984)", cite="knuth84, web_1", page="12–14"), model.Run(".")])
    listed = [model.Paragraph([model.Run(w)], level=1, list="number", start=k, mark="a") for k, w in ((3, "Three"), (4, "Four"))]
    listed += [model.Paragraph([model.Run(w)], level=1, list="bullet", mark=m) for w, m in (("Square", "■"), ("Bare", "none"), ("Dashed", "–"), ("Plain", ""))]
    bg = model.Box("picture", 0, 0, 1280, 720, media=model.Media("sky.png", PNG, "image/png"))
    body = lambda paragraphs: model.Box("body", role="body", area="body", paragraphs=paragraphs)  # noqa: E731
    slides = [model.Slide("cited", "plain", boxes=[title("Claims"), body([claim] + listed)]), model.Slide("sky", "plain", boxes=[bg, title("Sky")]),
              model.Slide("refs", "plain", boxes=[title("References"), body([model.Paragraph([model.Run("Knuth. The TeXbook.")])])])]
    pres = model.Presentation("cited", "Cited", slides=slides, layouts={"plain": model.Layout("plain", "Plain", [model.Area("title", ["heading"], 64, 36, 1152, 96), model.Area("body", ["any"], 64, 148, 1152, 536)], kind="plain")},
                              meta={"bibliography": [lib, own]})
    path = os.path.join(scratch, "cite", "out", "my talk.tex")
    os.makedirs(os.path.dirname(path))
    beamer_out.write(pres, path)
    tex, bib = fixture.read(path), fixture.read(os.path.join(os.path.dirname(path), "my-talk.bib"))
    expect("\\cite[12--14]{knuth84,web_1}" in tex.replace("–", "--") and "\\bibliography{my-talk}" in tex and "\\begin{frame}[allowframebreaks" in tex and "Knuth. The TeXbook" not in tex
           and "title={The TeXbook}" in bib and "Old" not in bib and "web_1" in bib, f"\\cite, the merged .bib, the References frame: {bib!r}")
    back = beamer_in.read(path)
    cites = [(r.cite, r.page) for b in back.slides[0].boxes for q in b.paragraphs for r in q.runs if r.cite]
    starts = [(q.list, q.start) for b in back.slides[0].boxes for q in b.paragraphs if q.list == "number"]
    marks = [q.mark for b in back.slides[0].boxes for q in b.paragraphs if q.list]
    expect(marks == ["a", "a", "■", "none", "–", ""] and "\\begin{enumerate}[a.]" in tex and "\\item[]{} Bare" in tex,
           f"the lists' own marks back (letters, a square, none, a dash): {marks}")
    sky = [b for b in back.slides[1].boxes if b.kind == "picture"]
    titles = ["".join(r.text for q in b.paragraphs for r in q.runs) for s in back.slides for b in s.boxes if b.kind == "title"]
    expect(cites == [("knuth84, web_1", "12–14")] and starts == [("number", 3), ("number", 3)], f"the citation and the list's start back (each item: the list's first number): {cites} {starts}")
    expect(sky and sky[0].media.data == PNG and (sky[0].x, sky[0].y, sky[0].w, sky[0].h) == (0, 0, back.width, back.height) and not back.slides[0].boxes[0].kind == "picture"
           and titles == ["Claims", "Sky", "References"] and said(back, "background is the slide's own", 2), f"the background picture back on its slide alone: {back.slides[1].boxes} {back.simplified}")


def main():
    work = fixture.examples_copy(scratch)
    write("img/robot.png", "", PNG)
    write("diagram.pdf", "", PDF)
    write("refs.bib", "@book{knuth84, title={The TeXbook}}\n")
    paths = {"talk": write("talk.tex", TALK), "inputs": write("inputs.tex", INPUTS), "odd": write("odd.tex", ODD), "broken": write("broken.tex", BROKEN),
             "worse": write("worse.tex", WORSE), "notes": write("notes.txt", "plain words"), "article": write("article.tex", "\\documentclass{article}\n\\begin{document}\nWords.\n\\end{document}\n")}
    write("part.tex", PART)
    models = [check_talk(paths["talk"])] + check_small(paths) + check_real() + [round_trip(work)]
    cited_trip()
    written(models)
    command_line(paths["talk"])
    return fixture.report()


if __name__ == "__main__":
    try:
        code = main()
    finally:
        fixture._rmtree(scratch, ignore_errors=True)
    sys.exit(code)
