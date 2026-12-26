"""The package's command line (app/backend/deck.py hands each its arguments).

    main(argv)     ./slide import <file> [--as <name>] [--plain | --theme]   a PowerPoint (.pptx) or Beamer (.tex) file as a new presentation
    export(argv)   ./slide export <presentation> …       one HTML file, a PDF, a PowerPoint file or a Beamer .tex (html_out.main)
"""
import os
import sys

from . import import_file

USAGE = "usage: ./slide import <file.pptx | file.tex> [--as <name>] [--plain | --theme] [--get-fonts]"
HELP = (f"{USAGE}\n\nA PowerPoint (.pptx) or Beamer (.tex) file as a new presentation in the open library: each slide a folder\n"
        "of its own, the presentation beside them, kept as one version, and a report of what was not carried\n"
        "(presentations/<name>/import-report.md). --as names it (else the file's name).\n"
        "The file's fonts go into a theme of the presentation's own (a missing one drawn in a stand-in of the same\n"
        "widths, said in the report). A font that is not available here and that Google Fonts has is listed, and\n"
        "nothing is fetched; --get-fonts fetches those from Google Fonts (into the library's fonts/ and your own fonts\n"
        "folder; the request holds the font's name only).\n"
        "A PowerPoint file keeps its whole look: that theme also takes its colours and\n"
        "text sizes, its layouts become layouts of the library with the file's places, and what its master draws on\n"
        "every slide is on each slide; the presentation uses them.\n"
        "--plain: the presentation is otherwise in the library's generic theme and its layouts (a Beamer file always is).\n"
        "--theme: the file's own look, which is now the default for a PowerPoint file (still taken, for older scripts).\n"
        "In the editor, Slide → Use the presentation's theme takes a slide's own colours, sizes, background and master's\n"
        "things away again, for a slide reused in another talk.\n"
        "An old .ppt, a Keynote or LibreOffice file, or Google Slides: save or download it as .pptx first.")


def export(argv):
    """./slide export: its options, words and exit codes are html_out's (--pptx and --beamer go on to the front)."""
    from . import html_out  # noqa: PLC0415 (the HTML bundler: loaded only for an export)
    return html_out.main(argv)


def main(argv):
    if "-h" in argv or "--help" in argv:
        print(HELP)
        return 0
    if "--theme" in argv and "--plain" in argv:
        print("slide import: --plain and --theme ask for opposite things: give one of them", file=sys.stderr)
        return 2
    look = True if "--theme" in argv else False if "--plain" in argv else None  # (None: the default, convert.keeps_look)
    get_fonts = "--get-fonts" in argv
    argv = [a for a in argv if a not in ("--theme", "--plain", "--get-fonts")]
    wanted = argv[argv.index("--as") + 1] if "--as" in argv[:-1] else None
    files = [a for i, a in enumerate(argv) if a != "--as" and (i == 0 or argv[i - 1] != "--as")]
    if len(files) != 1 or ("--as" in argv and not wanted) or files[0].startswith("-"):
        print(USAGE, file=sys.stderr)
        return 2
    shown = os.path.basename(files[0])
    try:
        name, simplified, where = import_file(files[0], wanted, look)
    except ValueError as error:  # (a refusal, the front's or a reader's: one sentence, nothing written)
        print(f"slide import: {error}", file=sys.stderr)
        return 1
    for line in where["problems"]:
        print(line)
    report = f"presentations/{name}/{os.path.basename(where['report'])}"
    lost = len({n for n, _ in simplified if n})
    print(f"imported {shown}: {where['slides']} slide{'s' * (where['slides'] != 1)} as the presentation {name}, its slides in slides/{name}/")
    print(f"simplified or not carried: {len(simplified)} thing{'s' * (len(simplified) != 1)}, "
          + (f"on {lost} slide{'s' * (lost != 1)}" if lost else "in the whole presentation") + "; "
          f"{report} lists them" if simplified else f"everything was carried ({report})")
    if where.get("fonts"):
        import fonts  # noqa: PLC0415 (app/backend/fonts.py: Google Fonts, only with --get-fonts)
        for line in fonts.get_for_import(where["fonts"], get_fonts):
            print(line)
    print(f"open it with ./run {name}" + (f"; not kept in the history: {where['kept']}" if where["kept"] else ""))
    return 1 if where["problems"] else 0
