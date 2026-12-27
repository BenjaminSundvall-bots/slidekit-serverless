# theme/

How a presentation is drawn, on every page and in every exported file. `deck.js` takes one
presentation as an object (its file plus the text of each slide its outline names, in order),
turns each slide file into a reveal.js slide and loads only what those slides need: the code
highlighter when there is code, KaTeX when there is maths, `references.js` when something is cited.

| File | Global | What it is |
|---|---|---|
| `deck.js`, `deck.css` | `SlideDeck`, `SlideShapes`, `SlideVideos`, `SlideRun` | draws the presentation: layouts, headers and footers, shapes from their `data-*` settings, videos, the overview, hidden slides for one run; the fonts the slides name in a `font-family` of their own (`needFonts`: `/theme/looks/fonts.css?names=…`, once a family; an export carries them inside) |
| `markbar.js` | `SlideMarkBar` | the Pen's bar of buttons and its popups, the same in the presenter view and in a presentation only shown |
| `annotate.js` | `SlideMarks` | the Pen: laser, pen, arrows, boxes, eraser, undo |
| `references.js`, `.css` | `SlideReferences` | citations, footnotes, picture credits, the References slide |
| `comment-marks.js` | `SlideCommentMarks` | the marks drawn with comments, as one svg in slide coordinates: the editor's Comments panel and `python3 -B app/cli/main.py slide shot --comments` (?thumb with comments=1); never when presenting or exported |
| `flow.js` | `SlideFlow` | linked areas: what runs past an area's bottom goes on in the next one, and the stack of things in each; loaded by deck.js only when a slide has them (always in the editor), inside an exported file that needs it |
| `events.js` | `SlideEvents` | a slide's events list (format/SPEC.md, Events) read, written and played on top of reveal.js's steps, each step undone exactly going back; a time on the slide, the pointer over a thing, countdowns, texts and counters, going to a slide, `if presenter` and `if audience`; its last state in Read and print; loaded only for a talk with a list (and by the editor's Events panel, for its preview) |
| `embed.js` | `SlideEmbed` | a live slide link (`data-embed="live"`): a window onto the slide or presentation as it is now, in a served page only; the picture elsewhere |
| `themes/<name>/` | | the built-in themes (generic, generic-dark, liu, pitch): `theme.json` (the palette; `extends` another), `theme.css`, its pictures |
| `layouts/<name>.json` | | the built-in layouts: places for the heading, text, pictures |
| `fonts/` | | the fonts that come with the tool, as WOFF2 (Inter as WOFF), each family with its licence: Liberation Sans, Serif and Mono 2.1.5 (`Liberation-OFL.txt`, SIL Open Font License 1.1), the stand-ins with the letter widths of Arial and Helvetica, Times New Roman and Times, Courier New and Courier; Carlito 1.104 (`Carlito-OFL.txt`) and Caladea 1.001 (`Caladea-OFL.txt`), the stand-ins for Calibri and Cambria, and Inter 4.001 (`Inter-OFL.txt`), the generic theme's font (regular, bold, italic, bold italic; as WOFF, one copy that the pages and HTML exports load and a PowerPoint export unpacks to put Inter inside the file; where a face has a WOFF2 and another file, `looks.browser_faces` gives the browser the WOFF2), from Google Fonts (its Latin and Latin Extended files: Swedish and the other European languages written in Latin letters; no Greek, Cyrillic or Vietnamese). A theme that names one draws in it with nothing installed, served and bundled as a library's own fonts are (`app/backend/fonts.py`); the library's own font of the same name wins. Also `google-fonts.json`: Google Fonts' families and their faces, what the Fonts window searches and an import asks about with nothing sent (made again at a release by `scripts/google-fonts-list.py`) |

A library's own `themes/` and `layouts/` win over these by name (`app/backend/looks.py` decides which
one a name means). Their shape is in `format/` (the schemas), and the format is what a theme or
layout must keep to.

How it talks to the others: a page that builds on deck.js says so in `window.SLIDE_HOST` before it
runs (`app`, `talk`, `api`, `start(view)`); deck.js fetches the presentation from `host.api` and
calls `start` with `SlideDeck` once it is drawn. It knows nothing else of the editor, viewer or
library page and fetches none of their files. Nothing comes from the internet except a YouTube
player on the slide on screen.
