# convert/

Every way a presentation leaves the tool, and the files of other programs that come in. `./slide export`
writes one HTML file, a PDF, a PowerPoint file or a Beamer .tex (`WRITES` in `__init__.py`, the one
table); `./slide import` reads a .pptx or a .tex as a new presentation in the library. The other formats
go through one neutral model, so a format is one reader and one writer, and no format knows another.
The HTML file and its PDF do not: the HTML file is the viewer itself bundled into one file, and the PDF
is that file printed by a browser. Python, run by the server (`POST /api/convert`, the export route) and
by `./slide export` and `./slide import`; nothing here runs in a page.

| File | What it is |
|---|---|
| `__init__.py` | the front: `WRITES` (what `./slide export` writes: html, pdf, pptx, beamer), `FORMATS` (the model's formats: name → reader, writer, extension), `export()` one way out, `import_file()` one way in (validated, kept as one version), `measured()` for what the measuring page sent, `report()` |
| `cli.py` | the command line: `export(argv)` for `./slide export` (html_out's options and words), `main(argv)` for `./slide import <file> [--as <name>] [--plain \| --theme]` (a PowerPoint file keeps its own look unless `--plain`: `keeps_look()` in `__init__.py`) |
| `html_out.py` | `./slide export`: one HTML file that opens without a server, the viewer and the talk bundled (not through the model); its options hand `--pdf` to `pdf_out.py` and `--pptx`, `--beamer` to the front |
| `html_thumbs.py` | the filmstrip's small pictures for that file, drawn from the file itself; a script run apart under Playwright |
| `pdf_out.py` | that file printed to PDF by a headless Chromium (pairs with the handout text, or the slides alone); a script run apart under Playwright |
| `model.py` | the neutral model, its docstring the contract: slide units, colours as theme roles or `#rrggbb`, boxes, runs, steps, the report, the gaps; what two formats' modules share about the model (`colour()`, `EQUATION`, `DISPLAY`, `SLIDE_NOTES`, `outer()`, `extent()`, `side_of()`, `Theme.palette()`, `gather()`, `theme_spaced()` and `theme_alike()`: a theme's spacing in the model's terms) |
| `common.py` | what readers and writers share about files: the kinds of file by extension and content type (`PICTURES`, `VIDEOS`, `SOUNDS`, `type_of()`), a picture's size from its header, YouTube addresses |
| `deck_in.py` | our format → the model: a presentation folder read as the viewer draws it (layouts' areas, fonts, steps); each thing is its wrapper (`div.el.el-TYPE`: its kind from the class, its place, size, steps, name and box look from the wrapper, what it shows inside; a wrapper of one element read as that element, which the measuring page measures), and a slide still in format 1 is refused, pointing to `./slide migrate`; a table's rows' own heights (`<tr style="height">`); the slide's name, `data-name` on its section (`deck.name_in`); `stamp()` and `for_measuring()` for the measuring page |
| `deck_out.py` | the model → our format: new slide folders, each named by its slide's id (`deck.id_folder`), and a presentation, with `import-report.md`; every thing in its wrapper, as `./slide migrate` writes it, and a slide's name (`data-name`) where its heading does not say it; the file's fonts in a theme of the presentation's own, a missing one's stand-in (`app/backend/fonts.py`) said once; with `look` (a PowerPoint file's default; `--plain` without) that one theme also carries the file's colours and text sizes, its layouts are the library's (`theme_of()`, through `app/backend/looks.py`), and what its master draws is on each slide, named `From the slide master` (what the editor's Use the presentation's theme takes away); the same picture (same bytes) in several slides' folders said once with what the extra copies take (`copies()`), and `import_file()` ends the report with the size on disk beside the file's when the import is more than a tenth larger |
| `pptx_in.py` | a PowerPoint file (.pptx) → the model; a title placeholder wholly off the slide is the slide's name, not a thing on it |
| `pptx_out.py` | the model → a PowerPoint file: placeholders, text editable, clicks as Appear, pictures and media inside; a table's rows each at its own height; a slide whose title no heading fills has its name as a title placeholder above the slide (`hidden_title()`: PowerPoint's Add Hidden Slide Title, read by screen readers and the slide list, never `hidden="1"`); fonts named, and those PowerPoint does not come with embedded where a TrueType file of theirs allows it (Embedded OpenType parts, `embed_fonts`) |
| `omml.py` | PowerPoint's equations (Office Math, OMML) ↔ TeX: `to_tex()` for `pptx_in`, `to_omml()` for `pptx_out` |
| `beamer_in.py` | a Beamer file (.tex) → the model; a frame's `\pdfbookmark` (or `\sdname`, as `beamer_out` writes it) the slide's name |
| `beamer_out.py` | the model → a Beamer .tex for pdflatex (`\frametitle` the slide's visible heading; a slide with none has no frametitle, its name only a PDF bookmark, `\sdname{level}{name}{name:<label>}`, `\pdfbookmark` on the frame's first page), its pictures in `<stem>-files/`, each once by its content (as `pptx_out`'s media and the HTML's files); a standard pdflatex package per font where there is one (one of TeX Live's fonts-extra only where installed); compiled with pdflatex of TeX Live 2026 (`beamer-compile`), not with xelatex or lualatex |

The rules:

- The format on disk is the contract. A reader makes a `model.Presentation` from files; a writer makes
  files from one. Readers and writers meet only in the model and the front: none imports another
  (`tests/repo-check.py` holds this). What two of them share lives once: in `model.py` when it is
  about the model, in `common.py` when it is about files; a format's own words stay in its two modules.
- One model. What it cannot hold is listed in its docstring's GAPS, and nothing carries it.
- Nothing of the editor. No page of the editor, the library or the viewer names these files; the pages
  reach them through `core/convert.js` alone, the one file that names `/api/convert`.
- `html_out.py` and `pdf_out.py` may read the files of `app/viewer/`, `app/theme/` and `app/core/`: bundling
  them is their job. Still nothing of `app/editor/`, and no other file here reads a page's files.
- The standard library only: a .pptx is a zip of XML, a .tex is text. The tool's own modules in
  `app/backend/` and `format/` may be used. `html_thumbs.py` and `pdf_out.py` alone use Playwright: they are
  run apart under uv (`uv run --with playwright`), never imported.
- Every simplification is said. `Presentation.said(slide, sentence)` adds a plain sentence to the report
  that is written beside the result. A reader says what the model holds, as plain facts; a writer says
  what it does with them.
- Format 2.0 only: every thing in its wrapper. A slide in format 1's bare form is refused, naming
  `./slide migrate`; nothing here reads or writes the old form.
- A browser only measures. The viewer's measuring page (`/presentations/<name>/?measure`,
  `viewer/measure.js`) gives every thing's place and draws SVG, WebP and AVIF pictures as PNG. Without
  it, `deck_in` estimates the places and `Presentation.estimated` says so.

To add a format: write `<name>_in.py` with `read(path)` (a refusal is a `ValueError` with one sentence)
and `<name>_out.py` with `write(presentation, out)`, and add one line to `FORMATS` in `__init__.py`.
Either side may be `None` until it exists. Its checks go beside the others: `convert-out`,
`convert-page`, `pptx`, `beamer-out`, `beamer-compile`, `roundtrip` and `import-draw` (`docs/CHECKS.md`).
