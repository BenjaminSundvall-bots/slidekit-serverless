# Roadmap

slidekit grows in themed updates: each release has a name and a theme, so a new idea has an
obvious home. This says what each update is about, not how it is built. The order may change.
What has changed so far is in [CHANGELOG.md](CHANGELOG.md).

How releases work: a minor version (0.2.0) is a feature release, and a patch version (0.2.x) holds
bug fixes only. Each update has a core and a stretch list. A release ships when its core is ready;
stretch items that are not finished by then move to the next update instead of holding it back.

## 0.1 — The Foundation *(released 2026-12-02 as 0.1.0)*

Something to hand to friends and colleagues, to test and to hear back from. Make, present, read and
export presentations from reusable slides: a library of slides, each a small folder of plain files,
and presentations that name them; a light, offline, file-over-app format with a written
specification; runs on Linux, Windows and Mac. The first thing a newcomer sees is the slide-tool
pitch: a short deck about the tool itself, brought up to date, that comes with it as the example.
Several libraries side by side, with slides, presentations, themes and layouts moved or copied
between them, and the tool's own examples as a read-only library to copy from. The pitch is also
on the web (GitLab Pages). In the Presenter view, slides and whole sections are shown or hidden for
one run only, with "stop after this section" to cut a talk to the time available.

## 0.2 — Editor & Library *(released 2026-12-04 as 0.2.0)*

The editor and the library page made friendlier, with the features people use most in PowerPoint
and Google Slides. The core, in order:

1. A newcomer usability pass: watching someone who knows PowerPoint use the editor and fixing what
   trips them (done in 0.2).
2. One editor with modes: layouts and themes edited inside the same editor as a full mode, with the
   current slide as the live preview, a breadcrumb such as "FIA Robotics › slide 7 › Layout: Two
   columns", Back or Esc returning exactly where one was, the same keys and one undo history.
3. Slides made and edited on their own, without a presentation (the presentation in the side bar,
   the slide in the centre).
4. A library page with tabs for Presentations, Slides, Layouts and Themes, working with several
   libraries.
5. Alignment that makes placing by hand rare: on top of layouts, smart guides while dragging that
   show alignment and equal spacing, snapping to other elements and to the layout's places,
   Distribute and Line up, and keyboard nudging in sensible steps.
6. Easier maths, edited in place (Benjamin, 2026-12-02): an equation clicked turns into a slim TeX
   field under it while the formula re-renders live above (the last good render kept, dimmed, with
   the error in plain words while the TeX is invalid); Enter or a click outside commits, Shift+Enter
   a line, Esc keeps the edit and leaves (Ctrl+Z undoes), one undo step. `$…$` in any text (typed or pasted) becomes inline maths and
   `$$…$$` on its own line a display equation, by Pandoc's rule so prices stay text ("$5 and $10";
   `\$` a dollar), with a Preferences switch to turn it off. On the field: quick buttons (fraction,
   root, sum, integral, sub/sup, Greek, matrix, brackets, aligned) and a symbol search by name or
   meaning (the shared fuzzy scorer). The same in slide notes and speaker notes; it replaces the TeX window.
7. Help as coach marks on every page (? outlines and labels what is where, with the keys beside),
   the groundwork 0.18 The Journey builds its hints on.
8. References and citations (moved here from Lectures, since researchers asked for them): BibTeX in the
   library, citing on a slide, footnotes or a References slide, picture credits.

Stretch, in if ready, otherwise in the next update: comments on a slide's elements (notes to self,
or instructions the chat can be asked to carry out), kept beside the slide, never exported; new
layouts (built, and since 2026-12-22 taken out again: six built-in layouts and one's own); a QR code element (built 2026-12-29: Insert → QR code…, `el-qr`);
steps on shapes with a build-order panel; pictures of the tool's own pages (`./slide shot --page`);
module READMEs and a lint of the JSON keys the code reads; 0.1's leftovers (the slide number on a
phone held sideways, the flaky carousel check); a live embed of another slide or presentation.

## 0.3 — Cleanup & Docs *(released 2026-12-08 as 0.3.0)*

No new features: the code, the repository and the documentation put in order after two fast
updates, so that what comes next is built on firm ground and newcomers to the project can find
their way. The core:

1. Code cleanup: unused code removed; what can be made a module and reused found and shared (the
   editor's files in particular); refactoring and a clearer structure, with every check still green.
2. A documentation site or wiki generated from the code itself: the features, the menus, the keys,
   the preferences and the format, so it never falls behind the tool.
3. Repository size: most screenshots under `docs/` removed, keeping only those a reader of a doc
   needs; the checks' screenshots written to a git-ignored output folder instead.
4. Repository hygiene: stale audit documents folded into the docs or archived, unused test fixtures
   and dead files removed.
5. `ui.scale` reaching the editor's side panels (chat, code, notes) and its menus, which stay at 1
   today.
6. A git history cleanup: noise commits squashed or dropped, and large files removed from the
   history. This rewrites history and needs a force push, so it is done once, right before the
   project goes internal, and only with Benjamin's yes at that time.
7. One tool registry (Benjamin, 2026-12-04). Every tool is defined once, in `editor/tools.js`: its
   fixed parts (id, name, tip, icon, the named key action, the kinds of thing it is for) and its live
   part, `state(ctx)`, which gives on, enabled, why (when greyed), value and soon. A tool has a type:
   action, toggle, choice (with `options(ctx)`), colour, panel or widget. `ctx` is passed explicitly,
   never read from globals. There is one id per meaning, and a check fails on duplicates. Each surface
   (the menu bar, the right-click menus, Search the menus, Preferences → Keys, the row, the floating
   toolbar, the Format panel and the small ones) is a list of ids, groups and a fold order, and the
   surface decides how a tool looks there: an icon alone in the row, icon, name and key in a menu,
   and so on. Modules register their own tools. Lists drawn from content stay out: galleries,
   swatches, symbols and the slide list's rows. Manual/Auto under the selection and the slide's edge
   buttons are registry tools in fixed places. Each tool also has aliases, the words PowerPoint and
   Google Slides use for it (Reuse slides, Selection pane, Format Painter, Arrange and so on), and
   Search the menus (Alt+/) and Preferences → Keys find a tool by them; that is how someone coming
   from either finds their way in the one interface. The work goes in this order, each step with every
   check green:
   1. the registry itself, with no visible change;
   2. the consistency check (duplicate ids, a tool no surface lists, a key on two tools);
   3. the menu bar, the right-click menus and Search the menus;
   4. Preferences → Keys;
   5. the row, the floating toolbar and the Format panel;
   6. the small surfaces.

   0.6 Toolbars and Menus makes every surface such a list, and 0.9 Your Way then only adds a simple editor for these lists. A customisation is stored as a
   change to the defaults, never as a full copy, so a new tool lands in its default place for
   everyone.
8. One tab component for the library page (Benjamin, 2026-12-04). Presentations, Slides, Layouts and
   Themes are built from one reusable part: the top bar (the search box and the tab's New button), a
   grid or a list, the selection as in a file manager, and the actions on what is selected. It shares
   its tiles with the editor's pickers where it can, as the Themes and Layouts tabs already share
   `core/picker.js` with the editor's Themes and Layout panels since 0.2.
9. The check suite restructured for testing time (Benjamin, 2026-12-04). The full run has grown slow,
   and each check starts its own server and browser. In this order:
   1. Each check's time measured first, with a timing report kept from run to run, so every later
      step can be judged by it.
   2. One shared server and browser per run instead of one per check.
   3. Parallel shards, across Chromium and Firefox both.
   4. Tiers: a quick smoke set that runs in under a minute; the affected set, picked from the files
      changed since main; the full set before a release.
   5. The checks that run outside `./slide check` folded into it.
   6. Shared fixtures and helpers instead of each check's own copies.
   7. Known timing flakes marked: retried once and reported apart from real failures.
   8. A bisect helper that always works in a throwaway clone. On 2026-12-04 a `git bisect run` in
      the shared repository leaked `GIT_DIR` into the checks' fixtures and set `core.bare=true` on it.

After this update the GitLab project goes from invite-only to internal.

## 0.4 — Import & Export *(released 2026-12-09 as 0.4.0)*

Out to other tools and in from them (Benjamin, 2026-12-06; the plan is `docs/archive/PLAN-0.4.md`). Export comes
first: a PowerPoint file, then Beamer, so slides can be sent to others in a format they can use. Import
comes second, PowerPoint then Beamer, so others can bring their own presentations in. Google Slides goes
through PowerPoint files, which it reads and writes.

Both ways are best effort: full parity with PowerPoint or Beamer is not a goal. What does not map cleanly
falls back to something sensible, and the user is told what was simplified. A gap list in the plan names
the common PowerPoint and Beamer features the tool lacks, by payoff against effort, to pick from.

A lossless round trip (PowerPoint to the tool and back) is nice to have and may only come from real
feature parity, never from extra PowerPoint data kept beside the slides. A round-trip check over sample
presentations reports what survives.

Audio on slides comes here, since PowerPoint files bring it (0.2's review; its SOON note said "later").
An optional clean-up of imported slides by an AI assistant is asked of Benjamin before any of it is built.

Later, not in 0.4 (Benjamin, 2026-12-09): a xelatex or lualatex route for the Beamer export (fontspec), so that a theme's own fonts, such as Inter, draw in the PDF; 0.4's export is for pdflatex only.

Later, more sources for the library page's Import presentation (Benjamin, 2026-12-09; it takes PowerPoint
and Beamer in 0.4): a compiled one-file HTML presentation exported by the tool itself (Export…'s HTML file,
whose slides it carries, so a file sent to someone comes back as a presentation), a reveal.js presentation
of one's own, an OpenDocument presentation (.odp) read directly, Markdown slides (Marp, reveal.js Markdown)
and a PDF as one picture per slide. Not planned yet; each is a reader beside pptx_in and beamer_in, and the
dialog stays the same.

## Web edition *(planned, an update of its own; its place in the order is not decided)*

Moved out of 0.4 on 2026-12-06 (Benjamin). The tool as a static site (e.g. GitLab Pages). The library is a GitLab repo edited
through GitLab's REST API (works in every browser, Firefox included). CI builds thumbnails, PDFs and
exported copies. Claude runs straight from the page with the user's own API key. The local install stays
the full version. Confirmed so far (2026-12-01): gitlab.liu.se's API answers web pages
(Access-Control-Allow-Origin: *), and Anthropic's API allows direct calls from a browser. Signing in
with OAuth from Pages is still untested.

## Shared Libraries *(planned, an update of its own; its place in the order is not decided)*

From Benjamin, 2026-12-26. A person has one library of their own and mostly uses that; other libraries are
added by their GitHub address, to look in, borrow from, or work in together. Built first, in the browser
version (2026-12-26): the library switcher and adding a library by its address (read-only where GitHub says
so, and trusted or not, asked once), copying a slide or a presentation from another library into one's own
with a note of where it came from and at which version, and "the original has changed" on such a copy, with
a comparison and an update. The rest, *ask Benjamin before implementing*:

- **A team slide bank.** A group keeps one shared library of its standard slides (the introduction, the
  method figure, the acknowledgements); everyone's presentations borrow from it, so one correction reaches
  every talk that took the slide.
- **A slide used without copying it.** A presentation points at a slide that lives in another library and
  shows its changes as they come. A snapshot is kept in one's own library with the version it was taken
  at, so presenting always works; when the original is deleted or out of reach the slide only stops updating.
- **Send a fix back.** A change made to a borrowed slide is offered to the library it came from (a pull
  request on GitHub), from a Suggest this change button.
- **Course hand-over.** A course's library is shared; the next teacher adds it, takes what they want and
  improves it, with the history saying who changed what.
- **Theme and layout libraries.** A library holding only themes, layouts and fonts: add it and one's
  presentations get the house style, kept up to date in one place.
- **One search over every library added.**
- **Public template galleries.** A public read-only library is a gallery: anyone adds it and copies from it.
- **Separate libraries of one's own** (work and private, one per client), each with its own repository.
- **Trust per library.** A library from someone else does not run its slides' code until it is trusted;
  built with the first part, to be extended to who may change what.
- **Who changed this.** The name in the history comes from the GitHub account (see Sign In).

Live editing by several people at once is 0.17 Together, not this.

## Sign In *(partly built 2026-12-27; the rest an update of its own, its place in the order not decided)*

From Benjamin, 2026-12-26. The browser version reached GitHub only with a token the person made by hand
and pasted in (and carried to another device as a code to scan). This update replaces that.

Built (2026-12-27; `app/core/backup.js`, `app/server/github.js`, `worker/`; tried against a stand-in only,
not yet against GitHub itself): Sign in with GitHub in "Back up to GitHub…" and in "I already have a library on
GitHub", access renewed by itself, Sign out; the repositories the tool may use listed and chosen with a click;
the history written in the GitHub account's name. Remaining: making a repository from the tool (today a link to
GitHub's page, filled in), seeing who a library is shared with and inviting someone, the account's picture,
names on comments, GitLab.

- **Sign in with GitHub.** A button; GitHub asks which repositories the tool may use; each device gets its
  own access, renewed by itself, with nothing to copy. It is a GitHub App, and it needs one small hosted
  piece (a Cloudflare Worker, free) because GitHub's sign-in cannot be finished from a web page. The Worker
  only completes the sign-in: no slides pass through it.
- **Repositories from the tool.** Make a new private repository for a library, list the ones the tool may
  use and add one as a library with a click, see who a library is shared with and invite someone.
- **Identity.** The name and picture in the history, on comments and on "who changed this" come from the
  GitHub account.
- **GitLab** (gitlab.com and a university's own) the same way, as a second kind of account.
- The token stays as the way without the Worker (someone hosting the tool themselves).

## 0.5 — Building Blocks *(released 2026-12-23 as 0.5.0)*

The ground under everything later (Benjamin, 2026-12-09 to 2026-12-11; the plan is `docs/PLAN-0.5.md`):
slide format 2.0, where every thing on a slide sits in one wrapper `<div class="el el-TYPE">`, a slide's
folder is its id and its name is its own; `./slide migrate` for a 0.4 library; a custom slide size; one
warning for every permanent delete; slides that run no script. It was item 1 of Superpowers below and was
released on its own, as it stood, with no new features after it. The name is a working name.

## 0.6 — Toolbars and Menus *(the next update, being built; the plan is `docs/PLAN-TOOL-CONTAINERS.md`)*

Every menu, toolbar and right-click menu becomes a container for a list of tools (Benjamin, 2026-12-23):
a container has sections, and a bar that has no room folds whole sections into a "⋯" menu. Two shared
parts draw them all: a Bar, across or down (the editor's row, the floating toolbar, the menu bar, the pen
bar, the Presenter view's bars, the shown talk's controls, Read's buttons, the rail), and a Menu (every
dropdown, right-click menu, submenu and a bar's "⋯"), each written once for keys, tooltips, folding and
touch size. A container is data, a list of tool ids by section, and one icon set and one small registry in
`app/core/` serve every page, the viewer's included. The goals are his three: less duplicate code, one
consistent behaviour, and code that is easier to change. The side panels are forms and stay outside.

It takes from Your Way the parts that are tool lists: which tools sit in the row and in what order, what
the rail holds, the menus and the Presenter view's bar. A bar or menu he has changed is kept in the
settings file as its whole list, readable and editable by hand; one he has not changed follows the
defaults; a tool added later to a bar he changed shows in its "⋯"; Reset takes his list away. A plain
screen reorganises them: pick a bar or menu, drag tools and sections, take one out, put one back, Reset.
The narrow menu bar keeps its one "Menu ▾". The first step is the pen bar, for him to try before the rest.

The update is split (Benjamin, 2026-12-23: "do the split as you suggest"). In 0.6 go the pen bar, the
screen to reorganise, every editor menu on the shared Menu, the menu bar on Bar, and the library page's
menus and selection bar. The editor's row and floating toolbar on Bar, the viewer pages' bars and the rail
on Bar wait until after 0.7 Slide as a Page, because that update reworks the viewer and the row's step is
the one most likely to move a pixel. Their arrangement is already his to change in 0.6, laid as data over
today's renderers.

## 0.7 — Slide as a Page *(planned, the update after Toolbars and Menus; the spec comes first)*

A slide becomes a complete web page (Benjamin, 2026-12-11). This takes the place of the Second cleanup
and absorbs the reveal.js replacement that was planned there. Its guiding rule, in his words: simplify as
much as possible, even trading away functionality for simplicity. Its parts:

- a `slide.html` is a complete web page that opens on its own;
- a theme is CSS variables, plus an optional `header.html` and `footer.html`;
- a presentation overrides a slide's theme and footer;
- the presenter, the reader and the editor all show the slide in a sandboxed iframe with an overlay;
- maths as MathML;
- one migration, with no backward compatibility;
- after it, the three steps of Toolbars and Menus held back from 0.6 (its plan's steps 4, 5 and 7): the
  editor's row and floating toolbar on Bar, the viewer pages' bars, and the rail.

The starting point is outside this repository, in `/home/benjamin/projects/slide-page-mock`: the mock (one
slide, `.slide/base.css`, two themes, one presentation) and `proto/`, a throwaway editor that edits the
slide inside a same-origin frame without scripts. What the tool's own presenting code takes over from
reveal.js is the list the Second cleanup held: navigation and state (which slide, which step, the address
in the browser, going back), plain click steps, scaling the slide to the window, the overview, pause and
the black screen, the keys and their help, backgrounds and transitions. `docs/ARCHITECTURE.md` lists what
could go on the way. The spec is written first, before any code. The library conversion it brings waits
for it (Benjamin, 2026-12-23), and so does removing format 1 and `./slide migrate`.

## 0.8 — Superpowers *(planned, the update after Slide as a Page; it was 0.5's name)*

Features beyond what regular slide tools do (Benjamin, 2026-12-04): what HTML slides can do and
PowerPoint cannot, for teaching and research talks above all. Everything here stays plain files in the
slide's folder, works offline and in an export, and degrades to a still picture on paper and in a PDF.
The core (items 1 and 8 of this list, every element in a wrapper and the one warning for every permanent
delete, shipped in 0.5 Building Blocks; the others keep their numbers):

2. Talks that fit any length. Each slide's place in a presentation is core, optional or if time; the
   presentation has a time budget, and the Presenter view says, from the clock and the plan, what to
   skip to land on time ("skip the next two optional slides"). Builds on 0.1's shown and hidden slides
   for one run and "stop after this section", and gives 0.15 Presenting's planned times a home.
3. Interactive figures. Sliders and other controls bound to named parameters, which drive plots,
   equations (the numbers in the TeX follow them) and pictures, live while presenting and in Read.
4. Runnable code cells: Python through Pyodide and JavaScript in the page, with their output shown on
   the slide; the output kept with the slide so an export and a PDF show the last run.
5. Algorithm step-throughs: search trees, graphs and data structures animated one step per click from
   a small script beside the slide, so the steps are the build order and the presenter's arrows.
6. Loading and visualising data (decided, Benjamin, 2026-12-05): a slide reads a data file from the
   library, such as CSV or JSON, and draws a chart from it that is drawn again when the data changes.
   The first use: the pitch's performance slides draw the latest `./slide bench` results (its JSON
   output, or docs/BENCH-RESULTS) instead of numbers typed by hand.

7. Code that runs in the slides, and an API for it (Benjamin, 2026-12-06): code written in a slide runs
   there, and a small set of functions lets it act on the presentation itself. Benjamin will say more;
   nothing is designed yet.

Candidates, *ask Benjamin before implementing*:
- Derivations step by step: one equation becoming the next, line by line, the changed part marked.
- Diagrams as code: Mermaid, Graphviz and TikZ written in the slide and drawn offline.
- Live polls and quizzes by QR: the room answers on their phones, the answers shown live.
- Variables and audiences: a presentation's values (a course name, a date, a level) used in its text,
  and text that changes with the audience chosen.
- Slides from data: a slide repeated per row of a CSV or spreadsheet in the library.
- Embedded live apps: a web page or a small app of one's own running inside a slide.
- Automatic quality checks: too much text, small type, poor contrast, a slide too long for its time.
- Diff two versions of a talk: what changed between two versions, slide by slide, as pictures.

## 0.9 — Your Way *(planned)*

Anything someone would prefer to be different can be. Which tools sit in the row and in what order,
what the rail holds, where the editor's panels go and what shows, what the Presenter view shows and
where, the menus, the keys, the names and the defaults: each can be changed, and each has a way
back. The tool lists (the row, the rail, the menus and the Presenter view's bar, as data with a Reset
each, and a screen to reorganise them) come earlier, in 0.6 Toolbars and Menus; what stays here is the rest.

Not in this release any more: `./slide migrate` and scripts/migrate.py, with `migrate-check`, the
rules' `things.format-1` and the validator's hint that reads them, were to be removed here (RELAY,
2026-12-09). They go after 0.7 Slide as a Page, with the library conversion it brings (Benjamin,
2026-12-23), and stay until then for libraries made with 0.4 and slides restored from before the
migration. Settings work one clear way on top of the single preferences file, in layers: one's own, then
a library's, then a presentation's, the nearest winning, with a Reset at every layer and a plain mark
on what is set by hand. Plain Preferences screens show them all, and the file stays readable and
editable for those who prefer it. It comes early, before the bigger features, because layered
settings touch everything: what is built after it is built configurable from the start.

There is one interface, a blend of PowerPoint's and Google Slides', never a PowerPoint layout and a
Google Slides layout side by side (Benjamin, 2026-12-04). Familiarity comes from three things instead:
the registry's aliases in 0.3 (a tool found by the word either program uses for it); key presets,
PowerPoint keys or Google Slides keys, chosen on the first run and in Preferences and built on the
registry's key action ids, as Blender and VS Code offer other programs' keymaps; and the simple editor
below for a personal arrangement. A key preset is nothing more than a bundle of settings, so it can be
changed afterwards one key at a time. Small defaults become preferences too, such as whether a
picture's corner keeps its proportions while resizing (today it resizes freely and Shift keeps them).

Fonts of one's own: a font box in the row and Format → Font… (both stamped SOON in 0.2) give any font to
the words selected or a whole text, from the theme's, the computer's or the library's own. A font that
is used is kept with the presentation, so it looks the same on every computer, offline and in an export.
Done in 0.4 (2026-12-09): one font list behind the row's font box, the floating toolbar's Aa, Format →
Colour and font → Font and the Themes panel's Choose a font…; a font picked is manual formatting
(`font-family` in the style), one of this computer's copied into the library's `fonts/` (DECISIONS, 2026-12-09).

Customising the row, the menus and the panels is a simple editor over 0.3's tool registry: each
surface is a list of tool ids, and one's own lists are stored as changes to the defaults, so tools
added later still appear in their default places.

Underneath, more modularity: clear boundaries between the parts, so a part can be turned off or
swapped for another without the rest noticing. Those boundaries are drawn so that plugins fit later
(after 1.0), without a plugin system now.

A review of every shortcut (Benjamin, 2026-12-04): no key changes before it. Alt cannot be a
modifier on many Linux desktops (Alt+drag moves windows, and Alt combinations are taken), so the
review starts from Alt-free defaults; only Move up and Move down in the slide list, Builds and Layers
changed already (Ctrl+↑ ↓, Alt+↑ ↓ kept as extras). The proposals, as input (each new key the main
one, the Alt key kept as an extra):
- Menus (Alt+F, E, V, I, O, S, A, T, H): F10 then the letter, Alt+letter kept.
- Search the menus (Alt+/): Ctrl+Shift+P, the command palette's key elsewhere (Ctrl+/ is Show code).
- The Insert menu (Alt+N): Ctrl+Shift+I.
- Present this slide alone (Alt+F5): Ctrl+Shift+Enter, beside Present's Ctrl+Enter.
- Read (Alt+Shift+F5): Ctrl+Shift+F5, after a test in each browser (some F5 keys reload the page).
- The floating toolbar's keys (Alt+F10, which GNOME uses to maximise a window): Ctrl+Shift+F10.
- The Presenter view's notes nudged (Alt+↑ ↓): Ctrl+↑ ↓, free there.
- List levels (Alt+Shift+→ ←, PowerPoint's): Tab and Shift+Tab first, as they already work in lists.
- The Ctrl+Alt keys (Export, Paste in place, Copy and Paste format, the history, zoom, Add comment):
  kept, if they reach the page on Benjamin's desktop (Ctrl+Alt usually does on Linux, except with T,
  Delete, the arrows and the F-keys, which none of them use).

## 0.10 — AI *(planned)*

Working with AI: a better chat with Claude Code inside the tool, possibly other assistants, and
possibly a companion app in the same family in place of the chat window.

Ideas from a comparison with Figma, PowerPoint, Google Slides and Canva (2026-12-04), *ask Benjamin before implementing*:
- Background remover: a picture's background taken away, kept as a copy beside the original.

## 0.11 — Editor *(planned)*

Polish for the editor: missing features, Benjamin's feedback after using 0.2, and tweaks.

From 0.2's review (Benjamin, 2026-12-04): a spelling check of our own (today only the browser's, by
Shift+right-click); Special characters, Animation effects, Ruler and gridlines and the Slide sorter
(their SOON notes said "later"); Word art dropped, since box styling and themes cover it. If the red
distances while placing feel busy after real use, pointing at another thing needs Ctrl too.

Titled blocks, as Beamer's (Benjamin, 2026-12-04): boxes for definitions, theorems, proofs,
examples, ideas and alerts. Each has a title bar ("Example 3.1 (Decide if F is satisfiable.)") and a
body that holds any text, lists, maths and steps.
- The look comes from the theme, one style per kind: the title bar's colour, the body's tint, the
  shadow and the corners (an example green, an alert red, a plain block grey, for instance).
- Optional numbering per kind (Definition 2.3).
- Insert ▸ Block ▸ and the kind.
- A proof ends with a QED mark.
- Beamer import (0.4) maps block, exampleblock, alertblock and the theorem environments onto them.

Cross-references, as LaTeX's \label and \ref (Benjamin, 2026-12-04), tied to the blocks' numbering:
- Any numbered or named thing can carry a label: blocks (definition, theorem, proof, example),
  sections, slides, figures and pictures, tables, equations.
- Text refers to a label and shows its current number or title ("Definition 2.3", "Section 4",
  "Figure 7", "slide 12"), kept up to date as things move. When presenting and in Read it links there.
- Insert ▸ Reference to… picks the target from a searchable list.
- A reference to a missing label shows plainly as broken.
- It works across the slides of a presentation, and references into reused slides keep working.
- Beamer import (0.4) maps \label, \ref and \autoref.

Harder to delete a slide by accident when several presentations show it (Benjamin, 2026-12-09). What
there is today, read from the code on that day:
- In the editor, Delete in the slide list asks one question with the slides as pictures and where else
  each is used. Enter is "Remove from this presentation" (the file stays, Ctrl+Z puts it back); "Delete
  slide file…" is a separate red button, and when other presentations would lose the slide a second
  question, "Delete from N other presentations too?", has to be answered. So the editor already removes
  by default and shows the use first.
- The gaps: on the library page's Slides tab, Delete is one question with one red button; it names the
  presentations that lose the slide in a sentence, with no second step, no pictures, and the same
  button whether the slide is in no presentation or in ten. After a delete nothing in either page brings
  the slide back (only the library's history), while a removal is undone with Ctrl+Z. And the editor's
  first question offers both actions side by side, so the dangerous one is always one click away.
- The direction: removing from this presentation stays the default everywhere; deleting from every
  presentation is a separate, clearly named step ("Delete from the library and from 3 presentations…")
  that shows where the slide is used, the same on the library page as in the editor, with a way to bring
  a deleted slide back from the page (the "Recently deleted" place noted under 0.12 Library).
- The one standard warning for every permanent delete is in 0.5's core (item 8), moved there from 0.4
  at its release (Benjamin, 2026-12-09).

The Code view checks what is written, and shows more than the slide (Benjamin, 2026-12-09):
- A linter as you type: the same rules as `./slide validate` and the format guide, with each problem
  marked on its line and explained in plain words (a bare `p` that the editor will read as a text
  element, an unknown class). It runs from one source, shared with `./slide validate`, never a second
  set of rules.
- Tabs to switch between the current slide's HTML, the presentation's JSON, and the theme and layout
  files in use, each with the same linter.

Ideas from the comparison (2026-12-04), *ask Benjamin before implementing*:
- (Live charts linked to a data file: decided and moved to 0.8 Superpowers' core, Benjamin, 2026-12-05.)
- Picture frames: a placeholder of any shape that crops a picture dropped on it to its frame.

## 0.12 — Library *(planned)*

Polish for the library page, slides and presentations: missing features, Benjamin's feedback after using 0.2, and tweaks.

From 0.2's review: a "Recently deleted" place on the library page, if Benjamin finds he misses it (today
Bring back is offered for 20 seconds after a deletion, then only through git).

*Ask Benjamin before implementing*:
- Filtering on every library tab (Benjamin, 2026-12-04), beside the search box: presentations by theme, date or
  section, slides by topic, layout or where they are used, themes and layouts by where they come from (built in or
  the library's own) and whether anything uses them. Built on 0.3's one tab component, so every tab filters alike.

## 0.13 — Layouts *(planned)*

Polish for layouts and the layout editor: missing features, Benjamin's feedback after using 0.2, and tweaks.

From 0.2's review: Slide size (its SOON note said "later"), beside Magic resize below. A pass over the
layout editor with Benjamin, wanted before 0.2's release and not done as a session of its own
(skipped for now).

Ideas from the comparison (2026-12-04), *ask Benjamin before implementing*:
- Magic resize: a presentation made again at another slide size (4:3, A4, square, portrait), its things placed anew.

## 0.14 — Themes *(planned)*

Polish for themes and the theme editor: missing features, Benjamin's feedback after using 0.2, and tweaks.

Ideas from the comparison (2026-12-04), *ask Benjamin before implementing*:
- A brand kit: a library's colours, fonts and logos in one place, offered first in every picker.

## 0.15 — Presenting *(planned)*

Polish for presenting (missing features, Benjamin's feedback after using 0.2, and tweaks), and a
presenter view and exports reliable enough for real talks, the checklist before a talk included.
The guiding idea: the Presenter view as "a window into the presentation". Its big preview is the
audience's slide, and whatever is done on it shows live, with the tools around its edges; content
can be pulled in for a moment (another slide, a picture, a blank whiteboard) and the talk then
carries on where it was. Audiences: a slide's place in a presentation is shown to all audiences,
to none, or to named ones ("teachers", "researchers"); the Presenter view and the export pick who
this run is for, and the right slides are shown by themselves.

From Benjamin, 2026-12-09 (what there is today was read from the code on that day):

- **Present starts from the current slide.** Present, by its button and its key, starts where one is, and
  Present from the start is the option beside it, as Google Slides' Slideshow button and PowerPoint's
  status-bar button do. Today it is the other way round: the ▶ Present button, F5, Ctrl+Enter and View →
  Present with presenter view start from the first slide, and "from this slide" is the second choice
  (Shift+F5 and the ▾ menu); Present on this screen only and Read already start from the current slide.
  On the library page, where there is no current slide, Present keeps starting from the first. Which key
  does which is left to 0.9's review of every shortcut.
- **A clip playing for the audience plays in the Presenter view too,** in step (the same position, play
  and pause), so the presenter sees what is happening; it is muted there, so the sound comes from one
  place. Today the Presenter view's slide shows a still (the poster and a play mark), with a strip of
  controls under it that play, pause, seek and mute the audience's clip and show its time. The audience's
  window already reports each clip's position; a sound clip (`<audio>`) is not reported or steered at all.
- **The Presenter view's slide is an almost exact mirror of what the audience sees:** the same drawing,
  click steps, events, video frames, pen and laser marks, black screen and zoom, kept in step, with
  nothing presenter-only drawn on the mirror itself. Today it is the same page as the audience's, and
  click steps, a thing's own events and pen and laser marks are in step both ways. What differs:
  - events happen at once there (no effect plays), and transitions are off;
  - video frames are a still (above);
  - the black or white screen is shown as a dimmed slide with an outline and a sentence, not as black;
  - content marked "Only in the Presenter view" is drawn on it, and the pointer over a thing does
    nothing there (a click does its next event);
  - the pen's toolbar, the Go to slide box and the clip controls sit on or against it, and the slide is
    moved up to make room for the controls;
  - the audience's pointer is not shown.
  What is only for the presenter then moves beside the mirror, never onto it.
- **Draw, then hold still, and the stroke straightens** (Benjamin, 2026-12-22): the pen held still for half a
  second at the end of a stroke makes it a straight line, as Shift held from the start does today, for use without a keyboard.
- **Keep the last run time on the presentation,** for talk timing (Benjamin, 2026-12-22): today the message after
  presenting says how long it ran, and nothing keeps it.

Ideas from the comparison (2026-12-04), *ask Benjamin before implementing*:
- Morph: things with the same name on two slides glide from one place, size and colour to the other.
- Zoom slides: a slide of section pictures that jumps to a section and comes back when it ends.
- Rehearse with timings: a run that records the time on each slide and compares it with the plan.

## 0.16 — Lectures *(planned)*

Read, slide notes and Your notes ready for teaching with students (references and citations moved to 0.2).
Several languages: slides and slide notes can
carry translations, so readers pick their language in Read; translations can be drafted
automatically (with AI) and then checked by hand.

## 0.17 — Together *(planned)*

Live collaboration, which many people expect from a slide tool, especially those who do not use
git: several people editing the same library or presentation at once, seeing who is where, and
never overwriting each other. Keeping each slide in a file of its own makes this much easier than
in other tools, since two people rarely edit the same slide at the same moment. It shares its
groundwork with letting phones follow a lecture over the network. It is the hardest update, so it
comes late, once the data model has settled.

Ideas from the comparison (2026-12-04), *ask Benjamin before implementing*:
- Comments assigned to a person, with a list of what is still open for each.
- Live co-editing, several people on one slide (see above).

From Benjamin, 2026-12-22: a **follow-along link**. The tool serves an address, and the browsers of those who open
it follow the presenter's slide live, in place of sharing a screen in a meeting.

## 0.18 — The Journey *(planned)*

Familiar first, discovered gradually. A newcomer starts on familiar ground and already knows what to
do, because the tool works as PowerPoint and Google Slides do, and then finds the new and
impressive things along the way, just by using it. Good video games are the model: a quiet hint at
the moment a feature becomes useful, one feature at a time, a "did you know" after a natural action,
an optional sense of progress, and design that teaches by doing, never a wall of tutorials. Nothing
is forced: every hint is quiet, can be dismissed, and turns off for good. It builds on 0.2's coach
marks (? stays the help on demand) and takes the place of a first tour. It comes last before 1.0,
after Your Way, once the interface has settled (configurable included) and every feature it
introduces exists.

The first run asks which program one comes from, PowerPoint or Google Slides, and sets that
program's keys (0.9's key presets; the interface stays the one blended interface). A short list of
recommended changes that suit this tool better follows, each of which can be turned down. The choice
can be changed later in Preferences.

It also brings a help view built like the ? coach marks (areas outlined and named on the page
itself, a few at a time), with two kinds of page. **Where things are**: everything a PowerPoint or
Google Slides user expects (New slide, Insert, Format, the Slide Master as Edit the theme, Present,
Speaker notes, Version history, Export) pointed out where it lives here, each under the name they
know. **Only here**: the features unique to this tool (a slide in several presentations at once,
Slide notes and Read, the Code panel, the chat, live slide links, the insert popup, plain files
in git) highlighted so they can be found among the rest, each with one line on what it is for.

The first minutes belong here too (Benjamin, 2026-12-26). The welcome's "Start with the tutorial" is
stamped Soon until then, and an empty library offers New presentation only. A four-step tour was
proposed and turned down as forced and boring: the first experience should be fun and exciting. Most
newcomers know PowerPoint, Google Slides or Keynote, so the plan teaches nothing up front:

1. **A real presentation, not a lesson.** New presentation lands on a title slide ready to type in,
   and what is familiar (click to edit, a new slide, Present) works as expected, unexplained.
2. **Only what is new, when it is useful.** Reusing a slide, version history, layout areas, code in a
   slide and syncing each get one quiet hint the first time they matter (at the second presentation:
   slides can be reused instead of copied). Shown once, dismissed for good.
3. **A showpiece, not a tutorial.** One short, good-looking presentation that is the demonstration: a
   live chart, code that runs, a reused slide. It is presented first; whoever wonders how a slide does
   that opens it in the editor. This is what "Start with the tutorial" becomes.
4. **Coming from PowerPoint? on demand.** One page: where things are, what has another name, and the
   choice of PowerPoint's or Slides' keys (Preferences → Keys already has both), offered once.

## To decide before 1.0: the backend's language

A decision to take, not a plan (Benjamin, 2026-12-09): whether to rewrite the backend (the command line,
the server and the model, `app/backend/`) in another language, to make it faster, lighter and easier to
install. The candidates:
- JavaScript or TypeScript with Deno or Bun: one language with the browser code; the converters could
  run in the page for the Web edition; a single executable for each operating system.
- Go: a small static binary.
- Keep Python.

It is decided together with the Web edition and the install on Windows and macOS, from `./slide bench`'s
numbers on where the time actually goes.

## 1.0 — Ready *(planned)*

Ready to replace the old tools, for its first users and their colleagues, each working on their own.
The final name, and the licence chosen deliberately (MIT for now). Until then the tool keeps its
working name and the MIT licence.

## After 1.0: ideas, in no order

- Rehearsal: planned times and a rehearse run, drafting the script by speaking it, a teleprompter
  that follows your voice.
- Classroom: students following the lecture on their phones, quizzes (live polls and quizzes by QR are
  a candidate in 0.8 Superpowers), a lecture recording in step with the slides.
- Knowledge: studying across lectures. Following links from slide to slide and from lecture to
  lecture, rabbit-hole style; a map of how lectures and concepts build on each other; key words that
  lead to where a concept is explained, or to a quick recap; a "prerequisites and recap" view to
  brush up on what a presentation assumes. Slides and presentations keep their ids for good, which
  is what makes such links hold when folders move.
- Interactive: moved earlier, to 0.8 Superpowers (interactive figures, code cells, step-throughs;
  plots from data kept with the presentation are a candidate there).
- Plugins and community: a plugin system on the module boundaries drawn in 0.9 Your Way, and a
  place to share themes, layouts and plugins with others.
- Posters.
- A wider family of sister tools on the same format.
- Possibly a document editor for people coming from Word or Google Docs, as a separate product on
  the same format and parts.

## After 1.0: a researcher's suite *(an idea, not planned; ask Benjamin before implementing any of it)*

From Benjamin, 2026-12-29. The slide tool as one of several small apps for a researcher's work, bundled as
Google's and Microsoft's are, on the same foundation: plain files in a git repository, edited in a browser,
kept in step with GitHub, pieces reused by id. What would make it a suite and not a bundle is that the
pieces are shared: a figure made once is in the slide, on the page and in the paper, and a correction
reaches all three; one list of references serves everything that cites. Nothing here starts before the
slide tool has been used for real talks and 1.0 is out.

In the order they would be built:

1. **References, as a layer every app shares.** The editor cites already (Cite, Manage references…); this
   makes the library's references a thing of their own: one plain file in the library, a reference added
   by its DOI or a pasted BibTeX entry, found and cited from a slide, a page or a paper. Not a replacement
   for Zotero (its capture from the browser and its handling of PDFs are years of work): a library can
   import from Zotero or follow a Zotero collection, for people who keep theirs there.
2. **Project pages.** The page a paper gets nowadays: a readable account of the work for a wider audience
   with links to the paper, the code and the data. It is HTML and CSS, which the tool already edits,
   themes and exports; the library is on GitHub already, so GitHub Pages can show it. Slides, figures and
   references are used as they are, and the talk itself can be shown on the page.
3. **Papers in LaTeX**, last, and thin first. An editor for the `.tex` files of a library, citing from the
   shared references and using the library's figures. What compiles them is the open question, since a
   page in a browser cannot run a program installed on the computer:
   - *The person's own LaTeX.* The library is a folder on the computer (pick-a-folder, below) and the
     person runs `latexmk -pvc` there, or a small helper does; the tool shows the PDF as it changes.
     Needs a computer with LaTeX and a browser that can open a folder (Chrome and Edge today): no phone.
   - *GitHub compiles it.* A workflow in the library's repository builds the PDF at every push; the tool
     shows the result. Works from any device and needs nothing installed; a minute or so behind.
   - *In the browser.* A LaTeX engine compiled for the browser. Possible, but a large download, a slow
     first run, and missing packages are a constant source of failures.
   - *Elsewhere.* The repository is a git repository: Overleaf can follow it. The tool edits and cites;
     Overleaf compiles.
   Not attempted: Overleaf's live editing by several people at once, which needs a server.

### The structural question: one library for everything, or one per project

Benjamin wants slides (and later figures and references) shared between everything he does, not tied to one
project. A presentation uses a slide by its id, which works inside one library; between libraries a slide
is copied with a note of its origin, and the copy is told when the original changes (Shared Libraries,
above). So the two ways are:

- **One personal library for everything.** Reuse is exact and instant: one file, shown wherever it is
  used. One repository to back up. The costs: every device holds everything (a phone too, and a browser's
  storage has a limit); the history is one stream for all projects (to be eased by showing a
  presentation's or a folder's own history); and nothing smaller than the whole library can be shared
  with someone else.
- **One library per project, with sharing between libraries.** Each repository is small, has its own
  history and its own collaborators. The cost is that sharing is never exact: a slide used in two
  projects is two copies kept in step by asking ("Update available"), changes made on both sides have to
  be reconciled by a person, and a slide's "used in" stops at the library's edge.

Recommended (Claude, 2026-12-29), for Benjamin to decide: **the personal library is the home, and a project
gets a library of its own only when other people work in it.** Everything one person makes lives in one
library, organised by folders, so reuse stays exact. When a project is shared, its presentations and the
slides they use are sent out as a library of their own ("Share as its own library…"), which keeps the
origin of each slide, so that the personal library and the project's follow each other by the mechanism
that exists. What this needs, whichever way is chosen:

- A library that holds more than slides: `figures/`, `references`, later `pages/` and `papers/` beside
  `slides/` and `presentations/`, each with an id as slides have. The format should leave room for this
  before 1.0 even if nothing uses it (the library page of 2026-12-29 has sections; more sections fit).
- History by presentation or folder, so one library's single history reads as several.
- A device that does not hold everything: pictures and videos fetched when first shown, for phones.
- "Share as its own library…" and its reverse, taking a project's library back into the personal one.
