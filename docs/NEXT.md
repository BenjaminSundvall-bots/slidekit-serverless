# Next: the work that is queued

A handover for the next session. The tool lives in `~/ailab-tools/slide-tool`
(`git@gitlab.liu.se:ailab-tools/slide-tool.git`), Benjamin's library in `~/slide-deck`
(`git@gitlab.liu.se:bensu30/slide-deck.git`). Commits stay local until Benjamin says push; RELAY pushes.
Remove the parts that are done as the work is done. Git keeps the older handovers: the four 0.2 tracks
and their logs are in this file's history up to 2026-12-04 (the last commit before the fold).

## Releases

Each area's state is its line in CLAUDE.md's Status, and every step has its entry in `docs/DECISIONS.md`.
The plans of the releases that are out (0.3, 0.4) are in `docs/archive/`.
Hand-written docs stay short and grow only when someone asks; prefer generated pages (Benjamin, 2026-12-23; `docs/manual/` is kept, not maintained).

Releases: CHANGELOG's section for a version is the release's text; a `vX.Y.Z` tag makes the GitLab release
through `.gitlab/release.md` (`scripts/release-notes.py vX.Y.Z` shows it and checks the versions first),
with the .deb and the Arch package CI builds at the tag beside the notes (`.gitlab-ci.yml`: `package-deb`,
`package-arch`; the release waits for both, so a failed package build holds the release back).
The examples (the pitch and the tutorial) are written in Benjamin's own library and copied into the tool at
each release, never edited here in between. Before a tag, in this order: (0) with his library open
(`./slide library use <folder>`), `./slide examples from-library`: its pitch and tutorial replace the
tool's `slides/` and `presentations/` (his folder names become pitch and tutorial) and are validated; read
`git diff`, run `./slide check --affected`, commit; (0b) `python3 scripts/google-fonts-list.py`: Google Fonts'
family list (`app/theme/fonts/google-fonts.json`, what the Fonts window searches and an import asks about,
offline) made again from its public metadata, one request; read `git diff --stat`, commit; (1) the version bumped and CHANGELOG's section dated; (2) on a quiet machine
(nothing else running), `./slide bench --full --compare <previous tag> --out docs/BENCH-RESULTS.json --md
docs/BENCH-RESULTS.md`, both files committed: the release page then gets a short Speed and size table
against the previous tag (without it the page has none, and `release-notes.py` says so); (3)
`./slide check --browser`; (4) `scripts/release-notes.py vX.Y.Z` read. Never tag or bump without Benjamin.
A version's section begins with a summary a person reads in a minute (what he will notice, what may surprise
him, what to do when updating; 150 to 250 words, 500 at most, no commit ids, check counts or source file
names), and the rest is under `### In detail`, which the release page folds (`repo-check` and the script
refuse a section without it). A fix after a tag goes out as a patch release (0.5.1, 0.5.2…), routinely: a
tag that is out is never moved.

Open questions (moved here from CLAUDE.md, 2026-12-06):
- Benjamin (Alt-free keys, 2026-12-04; for 0.9's shortcut review, listed in ROADMAP): proposed, not changed: menus by F10 then the letter (Alt+letter kept); Search the menus Ctrl+Shift+P; Insert menu Ctrl+Shift+I; Present this slide alone Ctrl+Shift+Enter, Read Ctrl+Shift+F5; the floating toolbar's keys Ctrl+Shift+F10; the presenter's notes Ctrl+↑ ↓; list levels Tab and Shift+Tab first (Alt+Shift+→ ← kept). Do Ctrl+Alt combinations (export, paste in place, copy and paste format, history, zoom, comment) reach the page on your desktop?
- Checks (2026-12-03): run-check's first count (16 in the filmstrip, 15 for the audience) failed once in the full suite and passed alone: flaky, watched.
- Later, not built: slides that refer to other slides (rabbit hole, tech tree), now by id.

## P: where the waiting is (2026-12-05; proposals, not built)

`./slide bench` now measures this on fixed data (`docs/BENCH.md`, results in `docs/BENCH-RESULTS.md`). The
figures below were taken on the pitch by its forerunner `scripts/weight.py` (gone), in order of what they would save:
- **highlight.js** (reveal.js's plugin, 871 kB, every language): loaded by any presentation with one code
  block. Without it Read live is ready 45–60 ms sooner and the editor 75–115 ms, with 3.2–3.4 MB less heap
  (Chromium). Proposal: highlight.js's core with `deck.js`'s DETECT languages, a block's other language
  fetched when named (fetch-vendor builds it); the export inlines the same.
- **Slide pictures**: every slide's pictures are fetched at load (4.2 MB of the editor's 7.7 MB, 3.3 MB of
  Read's 5.2), in an export inlined. Lossless WebP is 37% smaller for the pitch's 28; pictures of slides far
  from the one shown could wait (reveal.js's `data-src` with viewDistance). Cheap on localhost (18 ms), not
  over a network or on a phone.
- **The editor's panels** (layout, theme, chat, tables, comments, layers, cite, builds, painter, quick insert,
  crop and smaller ones): about 330 kB of the editor's 1.3 MB of its own JS, 15–30% of each run before first
  use; loaded when first opened, as `app/core/prefs.js` is, they would make PLAN's "a third less JS before first
  use" with the highlight.js change.

## Open from 0.2, small (not queued; pick up when nearby)

Editor:
- Line up and Distribute relative to the slide or the layout's area; Ctrl+A in the slide list.
- Groups: Tab inside an entered group steps through top-level things only; a group in a layout slot keeps its
  own size; Bring forward on a member compares with the slide's things; Ctrl+drag on a member of a selected
  group, or with a group and its member both selected, falls back to Ctrl+click.
- A Ctrl+drag copy of a connector comes loose from what it joined.
- Smart guides: the place outlines are labelled with the slot's code name ("left"); equal gaps are not
  snapped while several things move.
- Zoom: while zoomed, the floating toolbar can sit over the slide list when the selection is near the room's
  edge; the zoom's percentage is a native select.
- The History dropdown: the presentation's rows have no preview (Restore… asks instead) and say "Reload to
  see it" after a restore; it is not one of panel.js's THINGS (it closes on any click outside).
- Text: removing a colour from words inside a wider coloured span leaves the wider one; the size box has no
  keyboard path from the row except Tab; a lone slide's own colours last only the visit; the slide notes and
  speaker notes have no colour or size tools; a list pasted into a plain paragraph comes in as paragraphs;
  Word's numbered lists become `ol` only when the marker looks like "1." or "a)".
- Edit → Paste while typing pastes at the text's cursor only when the focus came back to it after the menu;
  Alt+/ (Search the menus) while typing probably ends the typing (it walks every menu).
- The crop's clip-path fallback is untried in a real Firefox or Safari.
- The selection frame's handles outside the slide are dimmed with the overflow.
- Comments: the slide list shows no comment marks (`GET /api/comments?slides=` already counts); "do all the
  comments in this presentation" would be one more prefill; comment marks have no colour picker and cannot
  be edited.
- Builds: a select inside a Builds row may let the editor's arrow keys through (untried); rows with alike
  words are hard to tell apart in a narrow panel.
- Closing a dialog with a focused text field leaves the selection in the body (live.js clears it; cite.js
  probably has the same); a chosen slide link's frame covers only the top of its picture.
- Coach marks: the lone slide's side bar has no guide; the editor's step texts are fixed at load; a label
  inside a large area has no arrow.
- The Layout and Themes panels: the status bar does not name the layout looked at while a look is on; a tile's
  name is cut short ("Two columns…") where its title says it whole; the theme swatch cards are not real
  slides; Show on test slide for themes is not built.
- `deck.slide_title` gave "Two columns narrow-cod" for the fixture's two-col slide; not looked into.

References: an entry added in the editor shows by key until a reload in numeric style when it sorts before
others; no built-in theme sets `--deck-credits: "caption"`; the References slide cannot be hidden or moved
from the outline; the slide notes strip has no Cite tool of its own.

Maths, possible next steps (not asked for): equation numbers, `\label`/`\ref`, a KaTeX macros file per
library, the symbol list grown from use.

Library page: Bring back after a delete is in the message only (about 20 seconds), and History's Restore
cannot yet restore a file that is gone (`sync.restore` writes into a folder that no longer exists); in Manual
history mode a deletion is not committed, so Bring back restores the last committed version; a slide deleted
from the Slides tab has no Bring back; slides inside a presentation's unfolded grid and in search results
cannot be selected (they stay links) and the grid's ⋯ still has "Use in another presentation…". Reuse slides
could mark a slide made under another theme; a lone slide could get a theme picker; headers and footers'
possible next steps (the Themes tab saying which presentations replace a footer, a presentation-wide "footer
off", keyboard access to the footer slots).

Pitch: the "Type maths as LaTeX" slide's notes still call the symbol search and BibTeX "coming" (both are
in 0.2); other pictures in the pitch may show the tool before 0.2.

Left from 0.2's stretch: the QR code element (0.4, docs/archive/PLAN-0.3.md); `./slide shot --page editor|present|read`,
pictures of the tool's own pages (the pitch's and README's are taken by hand-written scripts until then).

## Hooks for later work
- 0.18's hints: `SlideCore.coach.point(element, "one line", {dim: false, done: "OK", onClose})`.
- A new main area on a page goes into that page's coach guide (two to four per step); coach-check fails when
  labels overlap or leave the window. The library page's guide is the block before `load()` in library.js.
- New editor helpers inside the section go into overlay.js's HELPERS, or the overlay outlines them.
- A rail button takes one short word (`SlidePanel.add(id, {label, short, …})`); menubar-check fails on a cut
  word.
- A check never reads one's real preferences: `fixture.make()` sets SLIDE_DECK_CONFIG_DIR. Benjamin's own
  `~/.config/slide-deck/settings.json` says Present without an audience window; leave it.

## Layout ideas from front-end work (Benjamin, 2026-12-02; not built, only what he picks)

Built in 0.2: Fit / Fill / Fixed per axis, stacks, layouts as areas named by the overlay. Not built: a
box-model view in the layout overlay (padding, margin and gap as devtools show them); spacing from the
theme's scale (tokens), not pixels; the Code pane showing the selected element's effective CSS, editable;
constraints (what happens to an element when the slide's size changes). Plain words and simple choices in
the row; the flex and grid vocabulary only in an advanced panel and the Code pane.

## Kept for later updates (ROADMAP.md says which)
Order since 2026-12-23 (Benjamin via RELAY: "Do the toolbar changes now"; Toolbars and Menus put before Slide as a Page, every later update moved up by one): 0.3 Cleanup & Docs (the tool registry; `docs/archive/PLAN-0.3.md`), 0.4 Import & Export, 0.5 Building Blocks, 0.6 Toolbars and Menus (`docs/PLAN-TOOL-CONTAINERS.md`; its steps 1, 2, 3, 6, 8 and 9 only: Benjamin, 2026-12-23, "do the split as you suggest"), 0.7 Slide as a Page (then the plan's steps 4, 5 and 7, the row, the viewer's bars and the rail on Bar: 0.7 reworks the viewer, and step 4 is the one likely to move a pixel), 0.8 Superpowers (features beyond regular slide tools: scripting in slides, talks that fit any length, interactive figures, code cells, step-throughs), 0.9 Your Way (the shortcut review), 0.10 AI, then polish updates for each area (missing features, his feedback after using 0.2, tweaks): 0.11 Editor, 0.12 Library, 0.13 Layouts, 0.14 Themes, 0.15 Presenting; then 0.16 Lectures, 0.17 Together, 0.18 The Journey, then 1.0, then plugins and community.
- 0.8 Superpowers — talks that fit any length take over the Presenting wishlist's "present to a chosen length" below (core, optional and if-time places, a time budget, the Presenter view saying what to skip); the planned times and the run bar's time stay in 0.15 and build on it.
- 0.4 Import & Export — maybe, to decide when building 0.4 (not a plan; Benjamin via RELAY, 2026-12-02: not sure it is needed): near-lossless PowerPoint round trips, each imported slide keeping its original PPTX data beside it, untouched slides written back from it, edited ones made anew with a list of changes (ROADMAP's 0.4).
- 0.16 Lectures — several languages (a tester's request, 2026-12-01): the format needs a way to keep a slide's language variants with it (per-language files in the slide's folder, or lang-tagged elements), to be decided then.
- 0.15 Presenting — from the pitch session's wishlist (2026-12-01): present to a chosen length ("Present ▾ → 1/3/5 min"), from named lengths per presentation (built on the run's shown/hidden set); an "end slide" role for a section's last slide, shown when stopping there and skipped when going on; planned times with ahead/behind; mirror the Presenter view to the audience for a few seconds; "If asked" Q&A notes, folded, which the Teleprompter skips; speaker notes per place for a slide shown at several places; the footer and count scoped to a section.
- 0.15 Presenting — text highlighting in the Presenter view (Benjamin, 2026-12-01): selecting text on the preview highlights it on the audience's slide, snapped to whole words so it is easy on the fly; a soft marker highlight, nicer than the Pen; undone like the Pen (one step each).
- 0.15 Presenting — "a window into the presentation" (Benjamin's design principle for the Presenter view, 2026-12-01). The core: the big preview IS the audience's slide; anything done on it shows live (the Pen, text highlight, zooming into a region, the pointer or laser), with the tools around the window's edges, ready to pick up; the layout is reorganised around that. Plus "pulling things in": from the side panels, put content on the live slide for a while (a backup or other slide, a picture from the library, a blank whiteboard, perhaps a web page), shown until dismissed, after which the talk carries on where it was; the presentation file is never changed. Builds on the run's shown/hidden set and on text highlighting (above).
- 0.15 Presenting — audiences (merges RELAY's "audience presets", 2026-12-01, with a tester's audience tags, Jonatan Wästlund, 2026-12-02). Each place of a slide in a presentation is shown for one of three: all audiences (the default, as now), none (hidden, as now), or named audiences only ("teachers", "researchers"; tags kept in the presentation file on that place, so the same slide can be tagged differently in two presentations, and a section can be tagged as a whole). The Presenter view and the export dialog pick which audience this run is for (`./slide export --audience teachers` likewise), which shows and hides the tagged slides by itself; the run's own shown/hidden and "stop after" still apply on top. RELAY's presets fit in as an audience with its own run settings (stop after the first section for "stranger"), so a hand-made audience variant of the pitch becomes one file with tags. Open, to decide when building: how the editor's slide list shows a place's tags (a small chip, the hidden slides' strike-through for "none"), whether a slide can be tagged for "everyone but X", and whether the export's file name carries the audience. Together with "a presentation or section that follows another's outline" (an idea not yet written down anywhere else; noted here), variants also stop drifting apart in order.
- 0.15 Presenting — show the room a QR code to this slide (RELAY, 2026-12-02; docs only for now). A key and a button in the Presenter view briefly put a large QR code on the audience's screen that links to the slide on show: `meta.public_url` + `#<slide id>` (format/SPEC.md; such links already open that slide in Read and Present, link-check). Offered only when the presentation has a public address; without one the button is not there and the key does nothing (no nagging). Drawn in the browser from the address by a tiny QR encoder kept in `vendor/` (fetched by `./install` like the others; no network while presenting), so it also works in an export's Presenter view. The same key, or Esc, takes it away; the talk does not move meanwhile. The encoder can also serve the 0.2 wishlist's QR code element, so one is vendored for both. Later (0.17, once a room can follow a talk over the local network) it can point at that local address instead when there is no public one.
- 0.15 Presenting — time in the run bar: how many seconds a run adds or removes, once planned times exist.
- 0.9 Your Way — customizability and one settings model (Benjamin via RELAY, 2026-12-03; docs only for now). Anything someone would prefer to be different should be possible: the row of tools (which tools, their order), the rail, the editor's layout (panels, their positions, what shows), the Presenter view (what it shows and where), menus, keys and defaults. (a) One settings model on top of the single preferences file: layers per user, per library and per presentation, the nearest winning, each with a Reset; what is set by hand marked as such (DESIGN 3). (b) Discoverable through plain Preferences screens, with the file for power users; every setting has a documented key in `app/core/settings.defaults.jsonc`, as keys do now. (c) More modularity: clear module boundaries (the pages, the panels, the tools in the row, the Presenter view's parts) so a part can be swapped or turned off (DESIGN 4), designed so plugins fit later without building a plugin system now. Plugins and community sharing (themes, layouts, plugins) are after 1.0. Placed before The Journey (now 0.18), since hints need the settled, configurable interface. Open, to decide when building: where a library's and a presentation's settings live (a file beside `library.json`, a key in the presentation's file) and which settings may be set per library or presentation at all (keys and colour schemes likely per user only); how a customized row of tools stays in step when a new tool arrives; what the module boundary is concretely (a registry like `SlidePanel.add`, or one manifest per module), checked against how a plugin would use it. (d) Presets (RELAY, 2026-12-03): menus, row, panels, keys and names configurable enough for whole presets (like PowerPoint, like Google Slides, the tool's default), each just a bundle of settings, changed afterwards one at a time. (e) Keeping proportions while resizing by a corner (since 2026-12-11 a corner resizes freely and Shift keeps them) becomes a preference. Moved up from what was then 0.8 because layered settings touch everything, so what follows is built configurable from the start.
- 0.18 The Journey — familiar first, discovered gradually (Benjamin via RELAY, 2026-12-02; was 0.8, then 0.9, until 2026-12-03, 0.15 until 2026-12-22, and 0.17 until 2026-12-23; docs only for now). The feeling: a newcomer starts on familiar ground and already knows what to do (the PowerPoint familiarity, the Conventions' first rule), then discovers new and impressive features along the way just by using the tool. The model is a good video game. (a) Contextual hints at the moment a feature becomes useful: the third time someone drags a slide from one presentation into another, a line says a slide can be shown in several presentations at once; the first time a talk runs long, "stop after this section". (b) One feature at a time, never two hints at once, with a gap between them. (c) Gentle "did you know" moments after natural actions (after a first export: it opens in Read on a phone too). (d) An optional sense of progress or unlocking: a quiet list of what one has found, to look at if wanted; never badges that nag, and nothing locked for real. (e) Design that teaches by doing: the empty states, placeholders and hover texts say what to try. (f) Never a wall of tutorials; the 0.2 coach marks stay the help on demand (?), and the Journey uses them to point at one area when a hint needs to. Rules, from the Conventions' principles: every hint is quiet, dismissable in one click, and "no more hints" turns them off for good (Preferences, and in the hint itself); what someone already uses is never hinted at; hints are kept per person in the preferences, not per browser. Placed last before 1.0 (after 0.9 Your Way) so the interface has settled and every feature a hint names exists. Open, to decide when building: which twenty or so features earn a hint and their triggers (a short list first, from watching newcomers, which 0.2's rework starts with); whether the Presenter view gets hints at all (never during a talk; perhaps in a rehearsal); how the chat (0.10) fits, e.g. "ask Claude to…" as a hint. (g) A help view built like the ? coach marks with two kinds of page (Benjamin via RELAY, 2026-12-03): "Where things are", every usual PowerPoint or Google Slides thing pointed out where it lives here under the name one knows, and "Only here", the features unique to this tool highlighted so they can be found among the rest (ROADMAP 0.18). (h) The first run asks which look one wants (RELAY, 2026-12-03): like PowerPoint, like Google Slides, or the tool's own default (Benjamin's preference, recommended); picking PowerPoint or Google Slides brings a second step, a short list of recommended changes that suit the tool better, each refusable; the choice is a 0.9 preset, changed later in Preferences.
- 0.15 Presenting — the checklist's issues (Benjamin will list them).
- 0.15 Presenting: rehearsal ideas moved after 1.0: live script drafting by push-to-talk with a local speech-to-text add-on (~/projects/transcription), [pause] by holding P, [next] at each slide change, timings for planned times.

## Later, not built
- After 1.0 (ROADMAP.md, Rehearsal): live script drafting. Rehearse with push-to-talk: hold Space to record, let go to pause and think; speech is transcribed with timing; holding P while Space is held records a `[pause]` of that length; each slide change inserts `[next]`. The result is offered as the slide's speaker notes, a suggestion to accept, and its timings feed the Teleprompter's phase 2 (planned times). It needs a large speech-to-text model, so it is an optional add-on outside the light core: the tool talks to a local STT service only when one is installed; Benjamin's ~/projects/transcription is the natural provider.

- Teleprompter voice-following (RELAY, 2026-12-01): scroll by what the speaker says; could use the local transcription project.
