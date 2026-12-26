#!/usr/bin/env python3
"""Before-and-after pictures of the PowerPoint export and import, side by side, with an index.html.

Export: slides of the examples (pitch, tutorial) and of kinds_sample's "kinds" presentation are drawn by the tool
(`./slide shot`) on the left; the same slide in the .pptx from `./slide export --pptx`, drawn by LibreOffice
(soffice -> PDF -> pdftoppm), on the right. Import: a sample .pptx from pptx_samples.py drawn by LibreOffice on the
left; the same slide after `./slide import`, drawn by the tool, on the right.

With --pptx FILE, any PowerPoint file instead: every slide of it, the hidden ones too, drawn by LibreOffice on the
left and after `./slide import` on the right, twice: imported plainly (`--plain`, slide-NN-plain.png) and with the
file's own look (`./slide import`'s default, slide-NN-look.png). LibreOffice draws a copy whose slides are all shown, so that its
pages are the file's slides one for one; the file itself is only read.

Everything runs in a scratch library (a copy of the examples plus "kinds"; for --pptx an empty one) with scratch
config folders and a scratch LibreOffice profile: the real library and configuration are never read or written. Needs
./slide with Playwright (through uv), soffice, pdftoppm and ImageMagick (magick). Standard-library Python.

usage: compare-shots.py OUTPUT_FOLDER [--work FOLDER] [--pptx FILE]   (--work: where the scratch files go; default a temporary folder)
"""
import argparse
import html
import os
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WIDTH = 800  # px of each half
FONT = next((p for p in ("/usr/share/fonts/Adwaita/AdwaitaSans-Regular.ttf", "/usr/share/fonts/TTF/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf",
                         "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf") if os.path.isfile(p)), "")  # (ImageMagick's own default may draw boxes)

# (presentation, slide number from 1 not counting hidden slides: ./slide shot's and the PDF's page number, what it shows)
EXPORTS = [("pitch", 1, "title"), ("pitch", 5, "cards (five numbered cards)"), ("pitch", 13, "showcase (code, maths, table and diagram)"),
           ("tutorial", 21, "equation (maths slide)"), ("tutorial", 15, "picture (on one side)"),
           ("kinds", 3, "shapes (lines, pictures by hand)"), ("kinds", 4, "table (merged cells)")]
# (sample, slide number from 1 not counting hidden slides)
IMPORTS = [("robots", 1), ("robots", 3), ("things", 1), ("things", 2)]

ARGS = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
ARGS.add_argument("out", help="the folder the pictures and index.html go in")
ARGS.add_argument("--work", help="the folder for scratch files (a temporary one when not given)")
ARGS.add_argument("--pptx", help="a PowerPoint file: every slide of it, imported plainly and with its own look")
ARGS = ARGS.parse_args()
OUT = os.path.abspath(ARGS.out)
WORK = os.path.abspath(ARGS.work) if ARGS.work else tempfile.mkdtemp(prefix="slide-deck-compare-")
LIB = os.path.join(WORK, "lib")
IMPORT_LIB = os.path.join(WORK, "implib")
ENV = {**os.environ, "SLIDE_DECK_HOME": LIB, "XDG_CONFIG_HOME": os.path.join(WORK, "config"), "XDG_DATA_HOME": os.path.join(WORK, "data"),
       "SLIDE_DECK_CONFIG_DIR": os.path.join(WORK, "config", "slide-deck"),
       # (uv keeps its Python under XDG_DATA_HOME: keep finding it while the tool's own data is scratch)
       "UV_PYTHON_INSTALL_DIR": os.environ.get("UV_PYTHON_INSTALL_DIR", os.path.expanduser("~/.local/share/uv/python")),
       "UV_TOOL_DIR": os.environ.get("UV_TOOL_DIR", os.path.expanduser("~/.local/share/uv/tools"))}


def run(*command, home=None):
    done = subprocess.run(command, env={**ENV, "SLIDE_DECK_HOME": home or LIB}, cwd=WORK, capture_output=True, text=True)
    if done.returncode:
        sys.exit(f"failed: {' '.join(command)}\n{done.stdout[-800:]}\n{done.stderr[-800:]}")
    return done.stdout


def slide(*args, home=None):
    return run(os.path.join(ROOT, "slide"), *args, home=home)


def empty_library():
    """A scratch library of its own, empty: what ./slide import writes into."""
    for folder in ("slides", "presentations"):
        os.makedirs(os.path.join(IMPORT_LIB, folder))
    with open(os.path.join(IMPORT_LIB, "library.json"), "w", encoding="utf-8") as f:
        f.write("{}\n")
    for command in (["init", "-q"], ["config", "user.name", "compare"], ["config", "user.email", "compare@localhost"],
                    ["config", "commit.gpgsign", "false"], ["add", "-A"], ["commit", "-q", "-m", "empty"]):
        subprocess.run(["git", "-C", IMPORT_LIB, *command], check=True, capture_output=True)


def make_library():
    """A scratch library: the tool's examples and the "kinds" presentation."""
    os.makedirs(WORK, exist_ok=True)
    for name in ("slides", "presentations"):
        shutil.copytree(os.path.join(ROOT, name), os.path.join(LIB, name), ignore=shutil.ignore_patterns(".cache", "exports", "thumbnails*"))
    sys.path.insert(0, os.path.join(ROOT, "tests"))  # (the checks' samples)
    os.environ.update({k: v for k, v in ENV.items() if k.startswith(("SLIDE_DECK", "XDG"))})
    import kinds_sample  # noqa: E402  (after the environment points at the scratch folders)
    kinds_sample.write(LIB)
    import pptx_samples  # noqa: E402
    for command in (["init", "-q"], ["config", "user.name", "compare"], ["config", "user.email", "compare@localhost"],
                    ["config", "commit.gpgsign", "false"], ["add", "-A"], ["commit", "-q", "-m", "as copied"]):
        subprocess.run(["git", "-C", LIB, *command], check=True, capture_output=True)
    empty_library()
    return pptx_samples


def libreoffice(pptx, folder):
    """The .pptx as a PDF in `folder` (a scratch profile for LibreOffice)."""
    os.makedirs(folder, exist_ok=True)
    run("soffice", f"-env:UserInstallation=file://{os.path.join(WORK, 'lo-profile')}", "--headless", "--convert-to", "pdf", "--outdir", folder, pptx)
    return os.path.join(folder, os.path.splitext(os.path.basename(pptx))[0] + ".pdf")


def page_png(pdf, page, png):
    run("pdftoppm", "-png", "-r", "80", "-f", str(page), "-l", str(page), "-singlefile", pdf, png[:-4])
    return png


def half(png, caption, out):
    """One picture at WIDTH with its caption above it and a thin frame."""
    scaled = out[:-4] + "-img.png"
    run("magick", png, "-resize", f"{WIDTH}x", "-bordercolor", "#999999", "-border", "2", scaled)
    run("magick", "-background", "#e6e6e6", "-fill", "black", *(["-font", FONT] if FONT else []), "-pointsize", "20", "-size", f"{WIDTH + 4}x34", "-gravity", "center", f"label:{caption}",
        scaled, "-background", "white", "-gravity", "center", "-append", out)
    return out


def pair(left, right, left_caption, right_caption, title, out):
    a = half(left, left_caption, os.path.join(WORK, "left.png"))
    b = half(right, right_caption, os.path.join(WORK, "right.png"))
    run("magick", a, "-size", "12x1", "xc:white", b, "-background", "white", "-gravity", "north", "+append", os.path.join(WORK, "both.png"))
    run("magick", "-background", "white", "-fill", "black", *(["-font", FONT] if FONT else []), "-pointsize", "24", "-size", f"{2 * WIDTH + 12 + 8}x44", "-gravity", "west", f"label:  {title}",
        os.path.join(WORK, "both.png"), "-background", "white", "-gravity", "west", "-append", out)


def main():
    samples = make_library()
    os.makedirs(OUT, exist_ok=True)
    made = []  # (file, heading)
    pdfs = {}
    for name, n, what in EXPORTS:
        talk = os.path.join(LIB, "presentations", name)
        if name not in pdfs:
            slide("export", name, "--pptx", "--force")
            pdfs[name] = libreoffice(os.path.join(talk, "exports", f"{name}.pptx"), os.path.join(WORK, "pdf", name))
        left = os.path.join(WORK, f"shot-{name}-{n}.png")
        slide("shot", name, str(n), "--out", left)
        right = page_png(pdfs[name], n, os.path.join(WORK, f"page-{name}-{n}.png"))
        sid = f"{n:02d}"
        file = f"export-{name}-{sid}-{what.split()[0]}.png"
        pair(left, right, "slide-deck", "PowerPoint file, drawn by LibreOffice", f"{name} slide {n}: {what}", os.path.join(OUT, file))
        made.append((file, f"Export: {name} slide {n}, {what}"))
    for label, n in IMPORTS:
        source = os.path.join(WORK, f"{label}.pptx")
        getattr(samples, label)(source)
        pdf = libreoffice(source, os.path.join(WORK, "pdf", label))
        talk = os.path.join(IMPORT_LIB, "presentations", label)
        if not os.path.isdir(talk):
            slide("import", source, "--as", label, "--plain", home=IMPORT_LIB)
        left = page_png(pdf, n, os.path.join(WORK, f"page-{label}-{n}.png"))
        right = os.path.join(WORK, f"shot-{label}-{n}.png")
        slide("shot", label, str(n), "--out", right, home=IMPORT_LIB)
        file = f"import-{label}-{n:02d}.png"
        pair(left, right, "PowerPoint file, drawn by LibreOffice", "after ./slide import, drawn by slide-deck", f"{label}.pptx slide {n}", os.path.join(OUT, file))
        made.append((file, f"Import: {label}.pptx slide {n}"))
    index(made, "PowerPoint export and import, before and after")


def index(made, title):
    """index.html in OUT showing the pictures made [(file, heading)], and their paths printed."""
    with open(os.path.join(OUT, "index.html"), "w", encoding="utf-8") as f:
        f.write(f'<!DOCTYPE html>\n<html lang="en"><meta charset="utf-8"><title>{html.escape(title)}</title>\n'
                '<style>body{font:16px sans-serif;margin:1rem auto;max-width:1700px;padding:0 1rem}figure{margin:0 0 2rem}img{width:100%;border:1px solid #bbb}'
                f'figcaption{{font-weight:bold;margin:.3rem 0}}</style>\n<h1>{html.escape(title)}</h1>\n')
        for file, heading in made:
            f.write(f'<figure><figcaption>{html.escape(heading)}</figcaption><img src="{html.escape(file)}" alt="{html.escape(heading)}"></figure>\n')
    print("\n".join(os.path.join(OUT, file) for file, _ in made))


def shown_copy(pptx, out):
    """A copy of the .pptx with every slide shown (show="0" taken off), for LibreOffice to draw each slide as a page."""
    import re
    import zipfile
    with zipfile.ZipFile(pptx) as z, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as w:
        for info in z.infolist():
            data = z.read(info.filename)
            if re.fullmatch(r"ppt/slides/slide\d+\.xml", info.filename):
                data = re.sub(rb'(<p:sld\b[^>]*?)\s+show="(0|false)"', rb"\1", data, count=1)
            w.writestr(info, data)
    return out


def slide_ids(home, talk):
    """The ids of a presentation's slides in its order, the hidden ones too (its presentation.json's outline)."""
    import json
    with open(os.path.join(home, "presentations", talk, "presentation.json"), encoding="utf-8") as f:
        outline = json.load(f)["outline"]
    out = []
    for item in outline:
        out += [i["slide"] for i in item["items"]] if "section" in item else [item["slide"]]
    return out


def main_pptx(pptx):
    """Every slide of one PowerPoint file, LibreOffice's drawing beside the import's, imported with --plain and as ./slide import does by default (the file's own look)."""
    os.makedirs(WORK, exist_ok=True)
    os.environ.update({k: v for k, v in ENV.items() if k.startswith(("SLIDE_DECK", "XDG"))})
    empty_library()
    os.makedirs(OUT, exist_ok=True)
    stem = os.path.splitext(os.path.basename(pptx))[0]
    source = os.path.join(WORK, "source.pptx")
    shutil.copyfile(pptx, source)
    pdf = libreoffice(shown_copy(source, os.path.join(WORK, "shown.pptx")), os.path.join(WORK, "pdf"))
    ways = (("plain", ["--plain"], "after ./slide import --plain"), ("look", [], "after ./slide import"))
    for way, flags, _ in ways:
        slide("import", source, "--as", f"{way}-import", *flags, home=IMPORT_LIB)
    ids = {way: slide_ids(IMPORT_LIB, f"{way}-import") for way, _, _ in ways}
    made = []
    for n in range(1, len(ids["plain"]) + 1):
        left = page_png(pdf, n, os.path.join(WORK, f"page-{n}.png"))
        for way, _, caption in ways:
            right = os.path.join(WORK, f"shot-{way}-{n}.png")
            slide("shot", f"{way}-import", ids[way][n - 1], "--out", right, home=IMPORT_LIB)
            file = f"slide-{n:02d}-{way}.png"
            pair(left, right, "PowerPoint file, drawn by LibreOffice", f"{caption}, drawn by slide-deck", f"{stem}.pptx slide {n} ({way})", os.path.join(OUT, file))
            made.append((file, f"Slide {n}, imported {'plainly (--plain)' if way == 'plain' else 'with the file’s own look (the default)'}"))
    for way, _, _ in ways:  # (the import reports beside the pictures)
        shutil.copyfile(os.path.join(IMPORT_LIB, "presentations", f"{way}-import", "import-report.md"), os.path.join(OUT, f"import-report-{way}.md"))
    index(made, f"{stem}.pptx: LibreOffice beside the import")


if __name__ == "__main__":
    try:
        main_pptx(os.path.abspath(ARGS.pptx)) if ARGS.pptx else main()
    finally:
        if not ARGS.work:
            shutil.rmtree(WORK, ignore_errors=True)
