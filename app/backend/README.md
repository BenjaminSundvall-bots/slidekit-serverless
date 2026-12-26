# app/backend/

The tool's own Python, in the standard library only: the model, the server and the command line. The
commands at the root (`./run`, `./slide`, `./install`) and the package's `slide-deck` (`app/cli/`) are thin
wrappers round these files. A flat folder with two packages, `commands/` and `routes/` (docs/DECISIONS.md,
2026-12-09): a file finds its neighbours with a plain `import deck`, as Python puts the running script's own folder
on the import path. The checks are in `tests/` (its README), the developer's helpers in `scripts/` (its README).

The model, the command line and the server:
- `deck.py`: the model of a library (slides, presentations, ids, outlines, layouts). Run as a program (`./slide`)
  it imports itself once as `deck` and hands the line to `commands/`.
- `commands/`: `./slide`'s commands, one file each (`new.py`, `list.py`, … `check.py`, whose tiers run
  `tests/suite.py`); `__init__.py` holds their order (the order of `--help`) and the dispatch.
- `serve.py`: the web server on 127.0.0.1, the frame: static files, the pages and their redirects, the gates of a
  write. Its opening comment lists the `/api/...` addresses.
- `routes/`: every address the server answers, in one table (`routes/__init__.py`), its handler in its area's
  file: `library`, `slides`, `convert`, `looks`, `fonts`, `history`, `settings`, `pictures`, `chat`, `live`.
- `pictures.py`: the slides' pictures, drawn in the background for the server (the drawer runs `thumbnails.py`).
- `places.py`: the config and data folders per platform. `ids.py`: the two-word ids and their word lists.
- `history.py`: one git commit per visit to a slide, Automatic or Manual. `sync.py`: the History
  panel's git (upstream, pull, push). `opened.py`: when each presentation was last opened here
  (the library's `.cache/`, not git), for the library page's Last opened.
- `prefs.py`: preferences, colour schemes, contrast, the CSS served as `/core/chrome-user.css`.
- `looks.py`: which theme or layout a name means (the library's own win). `libraries.py`: several
  libraries side by side, copying and moving between them. `fonts.py`: the library's own fonts (its
  `fonts/` folder, read by `format/fontfile.py`), those installed here (`fc-list`, when it is there) and
  the fonts with the same letter widths that stand in for a missing one.
- `areas.py`, `layers.py`: a layout's areas in a slide, the order of a slide's layers.
- `references.py`: the `.bib` files and what a presentation cites. `uses.py`: where a slide shows.
  `comments.py`: comments on elements. `smartpaste.py`: fetching a pasted picture.
- `chat.py`, `claude_code.py`, `proposals.py`: the Chat panel; only `claude_code.py` knows Claude Code.

Pictures and files out:
- `./slide export` (one HTML file per presentation, its PDF) is in `app/convert/`: `html_out.py`
  (+ `html_thumbs.py`), `pdf_out.py`; `commands/export.py` hands it its arguments.
- `thumbnails.py`, `shot.py` (`./slide shot`), `browsers.py` (which browser draws pictures),
  `shrink_pictures.py`.

Other formats live in `app/convert/` (its README): one front (`import_file`, `export`, the table of
formats), one neutral model, and a reader and a writer per format (PowerPoint, Beamer, our own). `./slide
import` and `./slide export --pptx | --beamer` (`commands/import_.py` and `export.py`, then the package's cli.py and html_out.py) and `POST /api/convert` (`routes/convert.py`) are
thin calls of the front; the places a layout arranges come from the viewer's measuring page
(`?measure`, drawn by the browser `shot.py measure` starts).

Fonts: `fonts.py` (where a family is found: the library's `fonts/`, your fonts folder, the tool's, the installed
ones; fetching one from Google Fonts when asked, `./slide fonts get`; the Fonts window's lists). Google Fonts'
family list that comes with the tool is made again at a release by `scripts/google-fonts-list.py`.

Install and upkeep: `fetch-vendor.py` (reveal.js and the rest into `vendor/`: `./install`, and an installed
package's first run), `examples.py` (`./slide examples from-library`, a release step: the pitch and the tutorial
are written in Benjamin's library and copied into the tool; `to-library` the other way), `slot.py` (the machine's
slots for check runs, 6 by default: `./slide check` holds one, `./slide bench` all; `tests/README.md` says how). `./slide migrate` and `./slide
bench` run `scripts/migrate.py` and `scripts/bench.py`: from a checkout of the tool only.

How it talks to the others: the pages reach these files only through the server's addresses (`routes/`); the
format in `format/` is what they read and write, and every change to a library is a git commit.

A new command: a file in `commands/` with `add(sub)` (its parser) and `run(args, argv)`, or `forward(argv)` for one
that hands its whole line to another program; its name in `ORDER` in `commands/__init__.py`, where `--help` lists
it; `WRITES = True` when it writes the library (refused in the tool's read-only examples). A new address: its
handler, a named function, in its area's file in `routes/`, and one line in `ROUTES` (`routes/__init__.py`), whose
docstring says which phase of a request gets what; never in `serve.py`. `tests/repo-check.py` (backend) holds both.
