# Architecture

**A snapshot of 2026-12-10.** The sizes and the candidates are as they were that day; facts that changed since
(six layouts, six check slots, Tab for Manual and Auto) were corrected on 2026-12-23, and nothing else is kept up.
The README it calls 2,255 lines long became a short pitch on 2026-12-23, with the manual in `docs/manual/`, and
the old plans it names are in `docs/archive/`.

This is the map for going through slide-deck part by part and making each part as simple as it can be. Each part
says what it does, its files and their size, what it leans on, how it works, and where it is more complex than it
needs to be. The ranked list of simplification candidates is at the end. Sizes are `wc -l` on `main` as of
2026-12-10. Lines marked "from a skim" rest on function lists and comments, not on reading the code through.

| What | Lines |
|---|---|
| JavaScript in `app/` (core 3,322; editor 22,460 + tools/ 1,841; library 1,602; theme 4,042; viewer 3,217) | 36,484 |
| CSS in `app/` | 4,552 |
| Python of the tool (`app/backend/` 14,270; `app/convert/` 9,644; `app/cli/` 119; `format/*.py` 1,868) | 25,901 |
| Developer scripts (`scripts/*.py`, of which `migrate.py` 1,406 and `bench*.py` 1,596) | 4,350 |
| Checks and their helpers (`tests/*.py`, 127 `*-check.py` files) | 37,285 |
| Markdown (README 2,255; DECISIONS 2,868; SPEC 1,017; the rest of `docs/`, ROADMAP, the plugin, the READMEs) | about 11,000 |
| Format rules as data (`format/rules/slide-html.json`) | 790 |

The checks are as large as the app's JavaScript, and the Markdown is a third of the app's code.

## From files to the screen and back

A slide is a folder `slides/<topic>/<id>/` holding `slide.html`: one `<section>` whose things are wrapper divs,
`<div class="el el-TYPE">`, standing either inside the layout's areas (`<div data-area="2">`) or outside them,
placed by hand with `position:absolute`. A presentation is `presentations/<name>/presentation.json`, an outline of
slide ids with sections, hidden slides, theme and transition. The standard-library server (`app/backend/serve.py`)
answers `/presentations/<name>/` with the one viewer page (`app/viewer/index.html`); `viewer.js` sets
`window.SLIDE_HOST`, and `app/theme/deck.js` fetches `/api/deck/<name>`, which `routes/slides.py:deck_answer`
builds from `deck.bundle` (the outline plus every slide's text in one answer). deck.js turns each slide's text into
a reveal.js section, adds the theme's and layouts' CSS (made from JSON by `looks.py`, served under `/theme/looks/`),
draws shapes, connectors, header and footer, and loads KaTeX, the code highlighter or `references.js` only when a
slide needs them. The editor (`/editor/?talk=<name>`) loads the same deck.js and then its own files; `slidetext.js`
parses a slide's text into a tree, takes the areas out (each thing marked `data-in-area`), and `editor.js` edits
that tree, writes it back with its areas, one element a line, and sends it to `POST /api/save-slide`, where
`deck.save_slide` writes the file and `history.py` commits it to git. An HTML export (`app/convert/html_out.py`)
is the viewer and the talk bundled into one file; the PDF is that file printed by headless Chromium. PowerPoint
and Beamer go through one neutral model: `deck_in.py` reads a presentation folder (with every thing's place
measured by the viewer's `?measure` page in a headless browser), a writer turns the model into a file, and on the
way back `pptx_in.py` or `beamer_in.py` fills the model and `deck_out.py` writes new slide folders and a
presentation, committed as one version.

## 1. Library and model

What it does. `deck.py` is the model of a library: finding slides and presentations, ids, outlines, writing slides,
copying, moving, deleting, the search index, and the git record of every change.

| File | Lines |
|---|---|
| `app/backend/deck.py` | 3,023 |
| `ids.py`, `places.py`, `libraries.py`, `uses.py`, `opened.py`, `examples.py` | 1,030 |
| `references.py`, `comments.py`, `smartpaste.py` | 547 |
| `pictures.py`, `thumbnails.py`, `shot.py`, `browsers.py`, `shrink_pictures.py` | 943 |

Depends on the format in `format/` and on git. Everything in Python depends on it: the server, the commands, the
converters, the checks through `fixture.py`.

How it works. Slides are read as text with regular expressions (`SECTION`, `NAME_ATTRIBUTE`, `MANUSCRIPT` at
deck.py:1053), never as a tree. Writes go through `write_slide`, `save_slide` and `record`, which commits. A slide's
shown name is `slide_title` = its `data-name`, else `default_title` (first heading, first text, layout name).

Where it is more complex than it needs to be:
- deck.py holds ten natural modules in one file: paths and settings (67–460), presentations (462–750), slides
  (752–880), the id index (883–1040), names and titles (1042–1160), dates and git (1190–1310), what pages are given
  (`bundle`, `describe`, `for_readers`, 1310–1540), media files and commits (1644–1935), writing slides
  and presentations (1935–2750), library setup (2751–2904).
  Simpler: split along those lines into `slides.py`, `talks.py`, `titles.py`, `media.py`, keeping `deck` as the
  façade. Effort: medium.
- Two answers describe one presentation: `bundle` behind `/api/deck/<name>` and `describe` behind
  `/api/talk/<name>` (routes/library.py:142), each with its own options (`everything`, `?all=1`, `?edit=1`, `?read=1`).
  Simpler: one function with one set of options. Effort: small (from a skim).
- Python reads slide HTML four ways: regexes in deck.py, `layers.Children` (layers.py:23), `deck_in.parse`
  (deck_in.py:83) and `validate.Slide` (validate.py:411), plus `migrate.Tree`.
  Simpler: one small tree reader in `format/` that all of them use. Effort: medium.
- `rewrite_files` (deck.py:319) and deck.js `rewriteFiles` (deck.js:981) hold the same rule for a slide's file
  references in two languages. Simpler: accept the twin but drive both from one regex list in slide-html.json.
  Effort: small.
- Several libraries side by side (`libraries.py` 414, `app/library/libraries.js` 140, `libraries-check` 295) is a
  feature for a rare case. Simpler: one library at a time, switched by a setting. Effort: medium.

## 2. The format and its rules

What it does. `format/` defines the files: `SPEC.md`, the JSON schemas, `rules/slide-html.json` (the types of
things, what goes on the wrapper and what inside, the old forms, the events grammar in words), and `validate.py`.

| File | Lines |
|---|---|
| `format/validate.py` | 953 |
| `format/events.py`, `bibtex.py`, `fontfile.py`, `docs.py` | 915 |
| `format/rules/slide-html.json` | 790 |
| `format/SPEC.md` | 1,017 |
| `format/examples/` (two example libraries and 39 invalid cases) | many small files |

Depends on nothing. The validator, `areas.py`, `deck_in.py`, `deck_out.py`, `slidetext.js` (through
`window.SLIDE_RULES`), `tools.js` and `migrate.py` read `slide-html.json`.

How it works. The rules file is the single source of the types; each reader loads it at start.

Where it is more complex than it needs to be:
- (gone 2026-12-22) The rule "which kind of area takes which thing", held twice, is out: an area is a number and takes
  anything.
- The events grammar is parsed in Python (`format/events.py` `parse_trigger`, `parse_action`) and in JavaScript
  (`theme/events.js`, whose comment says "as format/events.py's TRIGGERS and ACTIONS"). Simpler: keep the JS
  player, and let the validator check only the line shape against a grammar in slide-html.json. Effort: medium.
- Two example libraries in format 2.0: `format/examples/library` and `format/examples/library-2.0` (the second was
  2.0 "written down before the tool writes it"). Simpler: keep one. Effort: small.
- (landing now) Slides no longer run scripts. deck.js today builds a slide with `createContextualFragment`
  (deck.js:999), which runs a slide's `<script>`; a sanitiser in `app/core/` and its Python twin will take scripts
  and event attributes out. Keep its allowed elements and attributes in slide-html.json so the twins cannot drift.
- (landing now) The `el-equation` type goes: a formula is text, `\[ … \]` inside an `el-text`. This removes the
  type from slide-html.json, `tools/equation.js`, the equation branches in `toolbar.js`, `matching.js`,
  `painter.js`, `contextmenu.js`, `quickinsert.js`, deck.css, `model.EQUATION` and the four format modules.

## 3. The server, its routes and the command line

What it does. `serve.py` serves the pages and static files on 127.0.0.1 and passes every `/api/` address to one
table of routes. `./slide` runs `deck.py`'s `main`, which dispatches to one file per command.

| File | Lines |
|---|---|
| `app/backend/serve.py` | 475 |
| `app/backend/routes/` (11 files; `slides.py` 478, `convert.py` 234, `library.py` 216) | 1,634 |
| `app/backend/commands/` (27 files) | 695 |
| `app/cli/`, `app/convert/cli.py` | 188 |

Depends on deck.py and every backend module. The pages depend on it for every read and write.

How it works. `routes/__init__.py` holds `ROUTES`, 89 entries of method, phase, path and handler. POST passes four
phases in order (`raw`, `body`, `json`, `write`) with the read-only and git-busy gates between them.
`commands/__init__.py` holds `ORDER` and the dispatch.

Where it is more complex than it needs to be:
- Four POST phases are a lot of machinery for one local user. Simpler: two, "reads" and "writes", with the gates
  before writes. Effort: medium (from a skim).
- `/api/beat` and `/api/close-entry` are one handler (`history.post_beat`) under two names. Simpler: one address.
  Effort: small.
- 23 of the 27 command files are under 32 lines, thin wrappers over deck.py (`add`, `remove`, `hide`, `section`,
  `move`, `move_topic`, `archive`, `refs`, `search`, `list`…). That is cheap and readable; this part is otherwise
  fine.

## 4. Drawing a presentation

What it does. deck.js draws a presentation on reveal.js 6 in every page and every HTML export: slides, layouts,
shapes, connectors, videos, header and footer, the overview, chapter bars, hidden slides for one run.

| File | Lines |
|---|---|
| `app/theme/deck.js` | 2,478 |
| `app/theme/deck.css` | 782 |
| `events.js` | 630 |
| `annotate.js` (the Pen) | 341 |
| `references.js` + `.css`, `chart.js`, `embed.js`, `comment-marks.js` | 624 |

Depends on reveal.js, KaTeX and highlight.js in `vendor/`, and on the host page's `SLIDE_HOST`. The viewer, the
editor, the library's thumbnails, the measuring page and every export depend on it.

How it works. A module-level part (lines 1–1020) holds pure helpers: shape geometry (`geometry`, `pathOf`,
`gradientOf`), lines and connectors (`connect`, 529), the stack sizing (`fills`, `stack`, `flow`, `fit`),
marks, fonts (`needFonts`), videos. Then one closure, `start()` (1020–2478), draws and keeps the run's state.

Where it is more complex than it needs to be:
- `start()` is one function of about 1,450 lines with nested helpers (`runView`, `arrange`, `chapterBar`,
  `finish`, `fill`, `placed`, `chapterOverview`, `redraw`). Simpler: split the overview and chapter bar, the
  header and footer (`chromeOf`), and the run's hidden slides into files of their own. Effort: medium.
- Placement is computed in the browser by three cooperating systems: flow CSS per layout, deck.js's `fills`,
  `stack` and `flow` for Fill and Fit sizes, and absolute positions for things placed by hand. See part 5.
- Events cost about 1,640 lines in the app (`events.js` 630, `editor/builds.js` 668 + 48 CSS, `format/events.py`
  296) and 910 lines of checks (`events-check` 708, `builds-check` 202). Click steps alone (reveal.js fragments)
  cover what most talks use. Simpler: keep Appear on a click and timed steps; drop triggers on hover, counters,
  countdowns, "go to slide" and `if presenter`. Effort: medium.
- Live slide links (`embed.js` 117, `editor/live.js` 127 + 14, `routes/live.py` 72, `embed-check` 153) are a
  window onto another slide as it is now, only in a served page. Few would miss them. Effort: small to remove.

## 5. Layouts, areas and themes

What it does. Themes (`theme.json` palette and `theme.css`) and layouts (`layouts/*.json`, 6 built in) decide how a
slide looks and where its things stand. A library's own themes and layouts win by name.

| File | Lines |
|---|---|
| `app/backend/looks.py` | 1,432 |
| `app/backend/areas.py`, `layers.py` | 704 |
| `app/editor/layout-panel.js` + `.css` | 1,258 |
| `app/editor/theme-panel.js` + `.css` | 930 |
| `app/editor/areas.js` + `.css`, `overlay.js` + `.css` | 806 |
| `app/editor/footer.js` + `.css` | 537 |
| `app/theme/layouts/*.json`, `themes/` | 6 layouts, 4 themes |

Depends on deck.py and slide-html.json. deck.js, the editor, `deck_in.py` and `deck_out.py` depend on it.

How it works. `looks.py` resolves a name (`resolve`, `chain` through `extends`), turns theme JSON into CSS
(`theme_css`, `styles_css`, `layout_css`, `frame_css`) on cascade layers, and reads CSS back into pixels for the
converters (`spacing`, `text_sizes`, `mark_colour`). A slide holds copies of its layout's areas
(TEXT-AND-LAYOUT §7); `areas.py:rewrite` puts each thing into an area when a layout is applied.

Where it is more complex than it needs to be. This is the part with the most concepts for one idea, "where does a
thing stand". A reader meets: areas in the file (`div[data-area]`), the same membership on the page
(`data-in-area`, slidetext.js `flatten`/`withAreas`), slots (`--deck-slots`, editor.js `slotName`, 1260), a
layout's `slots` with boxes that are drawn only when `"positioned": true`, flow layouts whose CSS places things
by order, Manual and Auto modes (editor.js `MODES`, `setMode`, `enterAuto`, `leaveAuto`), stack sizes Fit, Fill
and Fixed (`data-w`, `data-h`, `stackSizeOf`, 2502), `data-fit` and Fit text, layers before and after the areas
(`layers.py`), and `data-box` proportions (deck.js `proportional`).
- A built-in "flow" layout keeps boxes it does not use and a page of CSS that re-derives placement from order and
  headings: `two-col.json` lines 40–64 take things "in turn left and right", find the title with
  `:has(> :is(h1, h2, h3):first-child)` and test `[style*="position:absolute"]` as a substring. Since every slide
  now holds its areas, the order-based rules serve slides that no longer exist.
  Simpler: every layout is positioned areas with boxes; an area is a stack; deck.css has one stack rule.
  Effort: large.
- The editor works on a flattened tree with `data-in-area` and puts the areas back on save, so area membership
  exists in two forms. Simpler: edit the areas as they are in the file. Effort: large.
- Manual and Auto are a mode in the UI, a "Placement ▸" submenu and a key during a drag (Tab), on top of "in an area
  or not". Simpler: a thing is in an area or placed by hand; dragging into an area puts it there. Effort: medium.
- `looks.copies` and `_deck_css_for_copies` (looks.py:1250, 1388) copy deck.css's rules for a built-in layout to
  the library's copies of it by rewriting selectors (`swap_classes`). Simpler: a copied layout carries its CSS in
  its own JSON. Effort: medium.
- `looks.spacing` and `SPACED` read pixels back out of CSS text for the converters while the measuring page
  measures the same slides. Simpler: take spacing from the measuring page only. Effort: medium (from a skim).
- (landing now) A slide is a title slide only by its layout, never by holding a heading. The places that still
  read meaning from headings, to be listed and changed: deck.py `first_heading`, `default_title` (1081, 1101) and
  `heading_of` (2214); areas.py `HEADINGS`, `heading()`, `kind_by_type` (28, 64, 90) and the `heading` area kind;
  editor.js `slotName` (1264–1266), the title rule in `slotsFor` (1283), `typeTitle` (5146); slidetext.js
  `KIND_OF.heading` (211); deck.js 1289 and 2110; `manuscript.js:323`; `study.js:43`; the `:has(> :is(h1, h2,
  h3):first-child)` rules in the layouts' CSS; `beamer_out` (`\frametitle` from the heading) and `pptx_out`
  `hidden_title`. The slide's name (`data-name`) then needs no heading fallback beyond the name field's hint.

## 6. The editor core

What it does. `editor.js` is the slide editor: selection (one click selects, a second edits), typing, dragging and
resizing, groups, layers, the clipboard, undo, saving by itself, the slide's name, the slide's versions panel.

| File | Lines |
|---|---|
| `app/editor/editor.js` | 5,256 |
| `editor.css` | 489 |
| `workspace.js` + `.css` (the frame, Find and Replace) | 1,492 |
| `slidetext.js`, `text.js`, `overflow.js`, `fittext.js`, `zoom.js`, `edge.js`, `crop.js`, `ask.js` | 1,787 |
| `painter.js`, `matching.js`, `richpaste.js`, `smartpaste.js` | 686 |

Depends on deck.js, `slidetext.js` and the server's save routes. Every other editor file hooks into it through
`SlideEditor.host`.

How it works. The slide's text is the state: undo is a list of texts (`history`, `step`, `restart`, 180–184), and
every change is a new text committed with `commit`. Pointer, key and paste handlers act on the live tree and the
source tree side by side (`liveOf`, `sourceOf`).

Where it is more complex than it needs to be:
- editor.js holds at least ten pieces with their own state: saving and the indicator (503–730), the slide's
  versions panel (731–895), measures and layers (895–1057), groups and turning (1057–1245), slots and Auto
  (1245–1383), typing (1588–2489, 900 lines), stack sizes (2498–2666), the clipboard (2666–2916), the slide's
  name (3033–3160), the mouse (3397–4265: `pointerDown` 164 lines, `pointerMove` 177, `pointerUp` 104), keys and
  cell typing (4265–4652), building the bars (`build`, 197 lines). Simpler: move typing, the clipboard, the
  mouse, the name field and saving into files of their own behind the existing host. Effort: medium.
- Typing has two engines: a thing typed in as one box (`stepBox`, `splitBox`, `joinBox`, `levelBox`, 2144–2412)
  and the older per-element path (`startText`, `endText`, `splitText`, `joinText`), plus a third for table cells
  (`styleCell`, `anewInCell`, `cellList`, 4408–4479). Simpler: one text engine for a text thing and a cell, as
  TEXT-AND-LAYOUT §1b already decided. Effort: large.
- Two cleaners of pasted HTML: `editor.js:clean` (1591, 83 lines) and `richpaste.js` (147). Simpler: one, which the
  slide sanitiser (landing now) can share. Effort: small.
- The Code view lives partly in editor.js (833–895, `codeDraft` 3792) and partly in `code.js` (564), which also lets
  lines be dragged by a margin handle (`codedrag-check` 198). Simpler: the Code panel as a plain text editor that
  reloads the slide; drop the margin drag. Effort: small.

## 7. The tools registry and its surfaces

What it does. Every command is a tool registered once in its type's file of `app/editor/tools/`; the row, the
floating toolbar, the menu bar, the right-click menu, Search the menus, Preferences → Keys and the docs list ids.

| File | Lines |
|---|---|
| `tools.js` | 148 |
| `tools/` (18 files; `text.js` 466, `shape.js` 262, `arrange.js` 216, `box.js` 205) | 1,841 |
| `toolbar.js` (the row, `GROUPS`, `FLOAT`, shared helpers) | 787 |
| `menubar.js`, `contextmenu.js`, `quickinsert.js` + `.css`, `panel.js`, `layout.css` | 1,464 |

Depends on `SlideSource.THINGS` and `core/settings.defaults.jsonc` for keys. All of the editor's UI depends on it.

How it works. `SlideTools.chain` gives the selection's type and its parent groups; `fold` builds the row from each
type's `GROUPS`; `state(tool, ctx)` decides shown, greyed and on; `problems()` (`tools-check`) fails on an unknown
type, a tool no surface shows, or a key on two tools. This is a sound design and mostly followed.

Where it is more complex than it needs to be:
- There are six surface lists to keep in step: `GROUPS` (row), `FLOAT` (floating toolbar), the menus in
  `menubar.js`, the right-click lists in `contextmenu.js`, the Format panel, and quick insert. Simpler: derive the
  floating toolbar and the right-click "own entries" from each type's first `GROUPS`. Effort: medium.
- A table's Rows ▸ and Columns ▸ come from `SlideTables.menu` in its own menu form (contextmenu.js:27–35), and the
  Layout ▸ submenu is built by hand (contextmenu.js:44); neither is in the registry. Simpler: register them as
  tools with `options`. Effort: small.
- `tools/equation.js` (10) and `tools/notes.js` (6) are near-empty files kept for the one-file-per-type rule; the
  first goes with `el-equation` (landing now).

## 8. Panels and content engines

What it does. The side panels on the rail (Themes, Layout, Background, Transition, Format options, Events, History,
Slide notes, Code, Chat, Comments) and the engines behind kinds of content (maths, tables, shapes, code).

| File | Lines |
|---|---|
| `outline.js` (the slide list, sections, Reuse slides) | 1,744 |
| `maths.js` + `.css` | 1,610 |
| `tables.js` + `.css` | 689 |
| `builds.js` + `.css` (Events) | 716 |
| `manuscript.js` (speaker and slide notes) | 579 |
| `code.js` (Code panel) | 564 |
| `chat.js` | 487 |
| `comments.js` + `.css` | 514 |
| `draw.js`, `cite.js` + `.css`, `layers.js` + `.css`, `uses.js` + `.css`, `alone.js`, `looks-mode.js` | 1,365 |

Depends on editor.js's host and the registry. Nothing depends on them but their panels.

How it works. `panel.js` holds the rail; `add(id, spec)` registers a panel kept in its own file, `later()` loads it on
first use. `panel.picker` is the one chooser for themes and layouts, shared with the library page (`core/picker.js`).

Where it is more complex than it needs to be:
- `maths.js` at 1,538 lines is a TeX strip, inline maths, quick buttons and a symbol search, with 912 lines of checks
  (`maths-check` 797, `maths-popup-check` 115). With `el-equation` gone (landing now) maths is inline text.
  Simpler: edit `$…$` and `\[…\]` as text with a live preview; drop the symbol search. Effort: medium.
- `outline.js` at 1,744 lines holds the list, drag and drop, sections, hidden slides and Reuse slides.
  Simpler: move Reuse slides to its own file. Effort: small (from a skim).
- The Chat panel with Claude Code costs `chat.py` 693, `claude_code.py` 246, `proposals.py` 465, `routes/chat.py`
  71 and `chat.js` 487, about 1,960 lines, plus `chat-check` 459 and `tests/fake-claude`. Claude Code run in a
  terminal on the library does the same through the skill in `plugin/`. Simpler: remove the panel and keep the
  skill. Effort: medium.
- Comments with drawn marks (Pen, Arrow, Box) cost about 770 lines (`comments.py` 177, `comments.js` 434 + 80,
  `comment-marks.js` 83). Simpler: comments on things only, without marks. Effort: small.
- Citations cost about 1,180 lines (`references.py` 327, `bibtex.py` 270, `references.js` 214 + 31, `cite.js` 314 +
  24). They fit a researcher's use; keep, but this is a candidate if he does not cite on slides.

## 9. The library page and the shared core

What it does. The library page lists presentations, slides, themes and layouts with search and tabs. `app/core/` is
what every page shares: helpers, keys, preferences, the colour picker, help coach marks, export and delete dialogs.

| File | Lines |
|---|---|
| `app/library/` JS (`library.js` 1,064, `tab.js` 267, `libraries.js` 140, `looks.js` 131) | 1,602 |
| `app/library/` CSS | 422 |
| `core.js` | 633 |
| `prefs.js` + `.css`, `app/backend/prefs.py`, `settings.defaults.jsonc`, 11 colour schemes | 1,500 |
| `colour.js`, `coach.js`, `export.js`, `convert.js`, `picker.js`, `delete.js`, `fuzzy.js`, `feedback.js`, `looks-forms.js` | 1,469 |
| the rest of `core/*.css` | about 500 |

Depends on the server's routes. Every page depends on `core.js`.

How it works. `core.js` gives `SlideCore` (`h`, `button`, `keys.is`, `pref`, `channel`); preferences are JSONC
defaults with a user file, validated in `prefs.py`, and served as CSS (`/core/chrome-user.css`).

Where it is more complex than it needs to be:
- Contrast is computed in `prefs.py` (`contrast`, `_luminance`, 376–391) and in `prefs.js` (`contrast`, 40).
  Simpler: compute it in one place. Effort: small.
- Eleven colour schemes for the tool's own chrome, with a scheme editor (`save_scheme`, `rename_scheme`,
  `delete_scheme` in prefs.py 304–360). Simpler: light, dark and the system's choice. Effort: small.
- Coach marks (`coach.js` 329 + 49, `coach-check` 222) overlap the Help dialogs and the keys list (from a skim).
  Simpler: keep one help, the keys list. Effort: small.
- This part is otherwise fine.

## 10. Presenting, Read and the HTML export

What it does. One viewer page serves the talk as shown, the Presenter view (`?present`), the audience window, Read
(`?read`, slides with their slide notes and one's own notes) and the measuring page; `./slide export` bundles it.

| File | Lines |
|---|---|
| `app/viewer/present.js` + `.css` | 1,789 |
| `study.js` + `.css` (Read) | 1,132 |
| `measure.js`, `preflight.js`, `shell.js` + `.css`, `viewer.js` | 1,076 |
| `app/convert/html_out.py`, `html_thumbs.py`, `pdf_out.py` | 778 |

Depends on deck.js and `SlideCore.channel` between the cockpit and the audience window. The export depends on the
viewer's files.

How it works. `viewer.js` is the one adapter between the tool and an exported file (where the talk, the filmstrip
pictures and preferences come from). `html_out.py` inlines every script and style into one file.

Where it is more complex than it needs to be:
- The Teleprompter is about 380 lines of `present.js` (667–1007 and pieces at 212–232 and 342), labelled "an
  experiment, named so for now", with `teleprompter-check` at 351 lines, a pop-out window and a saved pace.
  Simpler: remove it; the notes panel in the Presenter view stays. Effort: small.
- The Checklist before a talk (`preflight.js` 295, `preflight-check` 114) is a list a presenter reads once.
  Simpler: a short list in Help. Effort: small.
- Read (`study.js` 864 + 268) has Follow the lecture, one's own notes and paper pages for the PDF; its earlier
  name `?study` is still answered. Simpler: drop the `?study` alias. Effort: small.
- The Pen (`annotate.js` 341) is reasonable for teaching and is fine.

## 11. Converters

What it does. Import from and export to PowerPoint and Beamer through one neutral model; every simplification is
said in a report beside the result.

| File | Lines |
|---|---|
| `pptx_in.py` | 1,557 |
| `pptx_out.py` | 1,373 |
| `deck_in.py` | 1,327 |
| `beamer_in.py` | 1,239 |
| `deck_out.py` | 949 |
| `beamer_out.py` | 942 |
| `model.py` | 764 |
| `omml.py`, `__init__.py`, `common.py` | 646 |

Depends on `deck.py`, `looks.py`, `fonts.py`, `format/` and the measuring page. The library page and `./slide`
depend on it through `core/convert.js` and `routes/convert.py`.

How it works. No reader imports a writer; what two share lives in `model.py` or `common.py` (`repo-check` holds
this). `deck_in` reads our folder into the model, taking places from the measuring page or estimating them.

Where it is more complex than it needs to be:
- `deck_in.py` re-reads our own HTML in Python (its own parser, the area and stack rules again) and has a second
  path that estimates places when no browser measured them (`Presentation.estimated`). Simpler: always measure;
  let the measuring page hand back the model's boxes and runs, and keep `deck_in` thin. Effort: large.
- The words `text-box` remain in `deck_in.py` (4 places) and `deck_out.py` (5) though the format says `el-text`.
  Simpler: rename. Effort: small.
- Each format's code is large but the split by format is clean; this part is otherwise as simple as its job.

## 12. Fonts

What it does. Finds a family in the library's `fonts/`, one's own folder, the tool's shipped fonts or the installed
ones; offers stand-ins with the same widths; fetches from Google Fonts when asked; embeds fonts in PowerPoint.

| File | Lines |
|---|---|
| `app/backend/fonts.py` | 469 |
| `format/fontfile.py` | 186 |
| `core/fonts.js` + `.css`, `editor/fontpick.js`, `routes/fonts.py` | 456 |
| `app/theme/fonts/google-fonts.json` | 46 KB |
| shipped fonts | Liberation, Carlito, Caladea, Inter (24 font files) |

Depends on `fc-list` where present and on the network only for Google Fonts. Themes, the editor, deck.js
(`needFonts`) and the converters depend on it.

How it works. `fonts.where(family)` walks the places in order; `looks.library_font_faces` writes `@font-face` rules.

Where it is more complex than it needs to be:
- Fetching from Google Fonts (`fonts.py` 250–470, about 220 lines), its 46 KB catalogue,
  `scripts/google-fonts-list.py` (61), `fonts-get-check` (365) and the import's offer (`get_for_import`). Simpler:
  a font file dropped into the library's `fonts/` is the one way to add a font. Effort: small.
- Four places a font can come from, plus "More fonts…" and "Use" in a Fonts window. Simpler: the library's fonts
  and the tool's; installed fonts only as stand-ins. Effort: medium.

## 13. History, undo and sync

What it does. Every change is a git commit; undo runs within a visit and across reloads; older versions of a slide
come back from git; the History panel shows the library's git and pushes and pulls an upstream.

| File | Lines |
|---|---|
| `app/backend/history.py`, `sync.py`, `routes/history.py` | 1,022 |
| `core/history.js` + `.css` | 497 |
| `editor/older.js` | 134 |
| editor.js: saving, the slide's versions panel, undo kept across reloads | about 400 |

Depends on git. The editor, the library page and the checks (through commits) depend on it.

How it works. `history.py` makes one commit per visit to a slide, Automatic or Manual; `.cache/undo/` keeps a
slide's steps for 7 days (`/api/undo`); `older.js` steps from undo into git versions; `sync.py` runs pull and push.

Where it is more complex than it needs to be:
- Three ways to see a slide's past: the editor's "This slide's versions" panel (editor.js 731–895, `build`
  4664–4674), "Go back further…" (`older.js`) and the History panel (`core/history.js`). Simpler: one History panel
  filtered to the slide; Ctrl+Z stops at the visit. Effort: medium.
- Undo kept across reloads in `.cache/undo/` overlaps with the per-visit commits, at a finer grain. Simpler: undo in
  memory for the visit, git for anything older. Effort: small.
- Automatic and Manual history are two commit policies with a setting, routes and UI. Simpler: Automatic only.
  Effort: small.
- `sync.py` (519) re-implements pull and push with status and a log. The owner is a programmer with git.
  Simpler: remove sync; show the upstream state only. Effort: small.

## 14. Checks and the check slot

What it does. 127 `*-check.py` scripts, most driving a browser with Playwright on a copied fixture library; a suite
runner with tiers; a map of which checks a change can touch; slots that limit check runs per machine.

| File | Lines |
|---|---|
| the 127 checks | 34,336 |
| `fixture.py`, `suite.py`, `affected.py`, `paths.py` | 1,587 |
| samples (`convert_samples.py`, `pptx_samples.py`, `kinds_sample.py`) | 1,362 |
| `app/backend/slot.py` | 355 |
| largest checks: `editor` 1,492, `workspace` 1,024, `roundtrip` 1,006, `maths` 797, `toolbar` 759 | |

Depends on Playwright under uv, a browser, and every part of the app.

How it works. `suite.py` finds checks by name; `affected.py` reads each check's imports and the files and pages it
names to pick the ones a change touches; `slot.py` takes an `fcntl.flock` slot of N (default 6) before any run.

Where it is more complex than it needs to be:
- Checks that test the test machinery: `affected-check` (106) on `affected.py` (428), `slot-check` (210) on
  `slot.py` (355), part of `repo-check` (657) on the layout of the repository, `run-check`, `docs-check`.
  Simpler: keep `repo-check`; replace the affected map with "checks whose name matches the changed area" plus the
  quick tier. Effort: medium.
- The slot mechanism (355 lines, a gate file, N slot files, waiting, priority, a run log, Windows fallback) serves
  one person's machine running parallel agents. Simpler: one lock file, one run at a time, `nice`. Effort: small.
- Overlapping checks by name (from a skim): layouts (`layouts`, `layout-areas`, `layout-editor`, `layout-picker`,
  `custom-layouts`, `areas`, `valign`, 2,114 lines); the toolbar and menus (`toolbar`, `menus`, `menubar`,
  `contextmenu`, `tools`, `quickinsert`, 1,730); pictures of slides (`thumbs`, `filmstrip`, `filmthumbs`,
  `overview`, 418); text (`text`, `typing`, `inline`, `insertline`, 1,025). Simpler: one check per area with
  sections. Effort: medium.
- Checks whose subject is leaving: `migrate-check` (396) with `tests/format1/`, `tests/twins/` (format 1 twins, "the
  format check validates library-2.0, not this one") with `scripts/parity.py` (329), `teleprompter-check`,
  `chat-check`, `fonts-get-check`. They go with their features.

## Docs

The same things are explained in several places: `README.md` (2,255 lines, with "Editing a slide" alone 450 lines
and "Keys while presenting" 190), `docs/WORKFLOW.md` (137), the plugin's `SKILL.md` and five references (592),
`TEXT-AND-LAYOUT.md` (515, mostly decisions with dates), the app READMEs, and the docs site generated from the code
(`scripts/docs-site.py` 336, `docs-dump.py` 104). `DECISIONS.md` (2,868) and three plans (`PLAN-0.3/0.4/0.5`,
1,219) and `TRY-0.4.md` (342) are history. Simpler: a README of a few hundred lines that points to the docs site
for commands and keys (already generated from the registry), the plugin's references as the one writing guide,
TEXT-AND-LAYOUT folded into SPEC §3 as current rules only, and finished plans moved out of `docs/`. Effort: medium.

## Ranked simplification candidates

Biggest payoff first. Payoff weighs code, concepts and confusion removed against effort and risk.

1. Placement: every layout as positioned areas, one stack rule in deck.css, no order-based flow CSS, no
   `OUT_OF_FLOW`, no slots. Part 5. Large.
2. Remove the format 1 machinery after the 0.5 release as planned: `scripts/migrate.py`, `commands/migrate.py`,
   `migrate-check`, `tests/format1/`, `tests/twins/`, `parity.py twins`, the `wrap-old-text-box` case, areas.py's
   tag fallbacks. Parts 2 and 14. Small.
3. Remove the Chat panel and keep the Claude skill. Part 8. Medium.
4. One text engine for text things and table cells in editor.js. Part 6. Large.
5. Placement in the UI: in an area or placed by hand; drop Manual/Auto as a mode. Part 5. Medium.
6. Edit areas as they are in the file; drop the `data-in-area` flattening. Part 5. Large.
7. Headings carry no meaning; title slides by layout only (landing now). Part 5. Medium.
8. Split editor.js (5,256) into typing, mouse, clipboard, name, saving. Part 6. Medium.
9. One history UI; no undo cache across reloads; Automatic only. Part 13. Medium.
10. Trim Events to click and timed steps. Part 4. Medium.
11. One Python slide-tree reader for deck.py, layers.py, deck_in.py and validate.py. Part 1. Medium.
12. Area kinds and the sanitiser's lists in slide-html.json, read by both languages. Parts 2 and 5. Small.
13. Maths as text with a live preview, once `el-equation` is gone. Part 8. Medium.
14. `deck_in` from the measuring page only; no estimated places, no second reading of our HTML. Part 11. Large.
15. Cut the README to a start page and point to the generated docs. Docs. Medium.
16. Merge overlapping checks per area; drop the affected map's machinery and the slot gate. Part 14. Medium.
17. Remove Teleprompter. Part 10. Small.
18. Remove sync. Part 13. Small.
19. Remove Google Fonts fetching. Part 12. Small.
20. Derive the floating toolbar and right-click own entries from `GROUPS`; register the table menus. Part 7. Medium.
21. Split `deck.py` and deck.js's `start()` along their sections. Parts 1 and 4. Medium.
22. One layout copy mechanism (CSS in the copy's JSON), no `swap_classes`. Part 5. Medium.
23. One paste cleaner shared with the sanitiser. Part 6. Small.
24. Small twins and aliases: contrast in two places, `/api/beat` and `/api/close-entry`, `/api/talk` and
    `/api/deck`, `?study`, two 2.0 example libraries, `text-box` in the converters. Several parts. Small.

## Remove outright

- Format 1 machinery (after 0.5): `migrate.py` 1,406, `parity.py` 329, `migrate-check` 396, `commands/migrate.py`
  21, `tests/format1/` and `tests/twins/`. A library made before 0.5 can no longer be brought forward by the tool.
- Chat panel: about 1,960 lines (`chat.py`, `claude_code.py`, `proposals.py`, `routes/chat.py`, `chat.js`) and
  `chat-check` 459. Talking to Claude happens in a terminal instead of beside the slide.
- Teleprompter: about 380 lines of `present.js` and `teleprompter-check` 351. A presenter reads notes in the
  Presenter view's notes panel, without auto-scroll.
- Sync: `sync.py` 519 and its part of the History panel. Pushing and pulling the library is done with git.
- Google Fonts fetching: about 220 lines of `fonts.py`, a 46 KB catalogue, `google-fonts-list.py` 61 and
  `fonts-get-check` 365. A new font is added by copying its file into the library's `fonts/`.
- Live slide links: `embed.js` 117, `live.js` 141, `routes/live.py` 72, `embed-check` 153. A slide can no longer
  show another slide as it is now; a picture or a link does instead.
- The Code panel's margin drag: part of `code.js` and `codedrag-check` 198. Lines of HTML are moved by cut and
  paste in the Code panel.
- Coach marks: `coach.js` 329 + 49, `coach-check` 222. Help is the keys list and the help pages.
- The chrome's colour scheme editor and eight of the eleven schemes. The tool's own colours follow light, dark or
  the system's choice.
- The second 2.0 example library (`format/examples/library-2.0`). Nothing a user sees.
- `tests/twins/` (format 1 twins of the 2.0 example). Nothing a user sees.
