# Every feature, briefly

Sourced from the tool's manual (docs/manual/) and docs/WORKFLOW.md (in the tool's folder), which say more.
Four constraints hold for all of it: light and fast, any device with a browser, fully offline,
file over app (plain files the user owns, readable without the tool).

## Pages (`<tool>/run`)

- **Library page** (`/`): every presentation (newest first; open, present, read, duplicate,
  archive, new), a search over every slide, a **Slides** tab with every slide by topic (its
  picture, id, folder, the presentations that show it; Show in…, Copy, Move to topic, Rename (its name, data-name), Delete (one warning
  for every permanent delete, slides, themes, layouts and fonts alike: the picture, every presentation or slide that loses
  it, "Delete everywhere" or "Delete", never on Enter); a topic's
  Rename or move), and **Themes** and **Layouts** tabs with their editors. "Start with the
  examples" copies the tool's two example presentations, the pitch and the tutorial, into a library.
- **Editor** (`/editor/?talk=<name>`): the outline at the left (drag, Alt+arrows, sections,
  hide, take out, duplicate, show again, Undo), the slide in the middle, edited in place and
  saved by itself (one version-history entry per visit to a slide; a save indicator), a row of
  tools for what is selected under the bar; a list or text box is typed in as in PowerPoint (Enter
  a new bullet or paragraph in the same box, the arrows across it); a drag keeps how a thing is
  placed (layout or by hand), Tab during the drag or Ctrl+Shift+A switches it. **Insert**: Text box, Picture, Video, Audio, Table,
  **Chart…** (bars, stacked bars, lines or a pie from numbers typed in a small grid; a second click on it
  opens them again), Equation, Code, Shape, Line or arrow, Quote, Link, **Reference…** (search the library's
  references.bib, or paste BibTeX, a DOI or a web address to add one; cites at the cursor, at the
  end of the chosen text, or as a chosen picture's credit; hovering a citation shows it with Edit
  entry). The menu bar (File … Help, Alt+/ searches every command); the side panel (Themes, Layout, Background, Transition, Format options); the layout gallery; the
  **Code** view (the slide's HTML under it, both edited at once; right-click → Show code; View → Layout view with the layout outlines); **History** (look
  at, compare, restore a version); **Find and replace** across the presentation; the speaker-notes
  strip under the slide; the **Slide notes** focus (the readers' text of the whole presentation as one
  document); **Slides from the library** (Insert → Slides from the library…, PowerPoint's Reuse slides: a searched grid, Insert linked or Insert copy);
  **Chat** with Claude Code (optional; Direct or Suggest); familiar PowerPoint keys (Ctrl+M new
  slide, Ctrl+D duplicate, right-click menus, cut/copy/paste of things and slides).
- **Viewer** (`/presentations/<name>/`): `?present` the presenter view (called the speaker view or
  cockpit before 2026-12-01) with a window for the audience; `?read` Read (`?study` still works); `?single` the presentation on this
  screen only. An exported file is this same viewer.

## Presenting

- Present (F5 or Ctrl+Enter) from the start, Shift+F5 from this slide; a split button with
  every way to open the presentation. The audience's window goes to the projector; in a meeting
  (Teams, Zoom, Meet) share the window named Audience View: <name>, not Presenter View: <name>.
- The presenter's view: the slide large, a filmstrip by section, notes (larger or smaller), a
  clock, black or white screen (B, W), the slide's video for the audience (V), go to slide by
  number, the overview searched by typing (every letter, O too; Esc closes), the contents.
- **Pen**: laser, pen, arrow, box, circle, numbered marker, eraser (L P A R C N X; Shift held: a straight segment in the pen's stroke), six colours and one of your own, width, dash;
  marks live in memory only.
- **Teleprompter** (T, off by default): the notes in big type in a band at the top near the
  camera, scrolling at a pace in words a minute (exact; following the next lines, smoothed) or
  steady lines a minute; the text brightest at the reading line; `[pause]` markers hold it; Space pauses; + and -
  change the pace; it can be dragged, resized, made see-through, popped out (Chrome, Edge).
- Keys: → ↓ Space Enter next, ← ↑ Backspace previous, Home End first and last, Shift+↓ ↑ sections, O overview, Esc closes, Q ends (asks first, Q again or Enter), F full screen, S Read, ? keys.

## Read and sharing

- **Read**: the presentation for reading and learning: the slide, the readers' text under it on
  paper, Your notes (the reader's own) beside it (optional, N), contents, search (/), where one left
  off, Follow the lecture while it is presented from the tool, Print and Print with your notes (the
  whole presentation with its slide notes), notes downloaded as Markdown. The same in the tool and in an export.
- `<tool>/slide export <presentation>`: one self-contained HTML file (opens in Read, Present one click away; no server or
  internet; YouTube becomes its poster with a link). `--with-notes`: the presenter's own copy.
  `--pdf`: each slide then its text, in pairs; `--slides-only`: one slide a page. In the tool, Export (the
  editor's bar, Ctrl+Alt+E; the library page; the Checklist's "Make a backup") is one dialog that opens with
  the last settings, Enter exporting at once.
- PowerPoint and Beamer: `--pptx` a .pptx with its text editable (placeholders, lists, tables, shapes, equations as
  PowerPoint's own, clicks as Appear, pictures, videos and sounds inside); `--beamer` a .tex for a plain pdflatex run
  twice. Each comes with a list of what it shows differently (`<name>.pptx.txt`, `<name>.tex.txt`); read it before
  saying the file is right. Both are for sharing and editing and hide nothing: the speaker notes are in them (a
  .tex's as `\note`) unless `--no-notes`, and presenter-only slides, events and what only they show are ordinary
  content unless `--no-presenter` (Leave out presenter-only parts); a copy to hand out is both. In the tool: Export…
  with PowerPoint or Beamer chosen as the format (the editor's File menu, the library page's bar and ⋯ menu), the same
  two choices as boxes; Beamer downloads as one `<name>-beamer.zip`. Google Slides opens the .pptx.
- `<tool>/slide import <file.pptx | file.tex>`: a new presentation in the library, what was not carried in
  `presentations/<name>/import-report.md`; Google Slides via File → Download → .pptx. In the tool: Import presentation… on the library page,
  beside New presentation… (not in the editor). Its fonts go into a theme of its own; a PowerPoint file by default keeps its whole look:
  that theme carries its colours and text sizes too, its layouts become the library's, named after the presentation, and
  what its master draws is on each slide (named "From the slide master"). `--plain` (in the tool: tick Use this
  library's usual theme instead of the file's own look) leaves the rest to the generic theme; a Beamer file always is
  plain; `--theme` is the default, still taken. Slide → Use the presentation's theme (and Tools → … on every slide)
  takes a slide's own background, text colours and sizes and the master's things away, for an imported slide reused in
  another talk; one Ctrl+Z. A missing font is drawn in one of the same widths
  (Carlito for Calibri, Caladea for Cambria, Liberation for Arial, Times New Roman, Courier New) and the report says
  so; Liberation Sans, Serif and Mono, Carlito and Caladea come with the tool. A PowerPoint export puts the fonts PowerPoint lacks inside
  the file where their licence allows it and a TrueType copy is at hand, and says which; a presenter-only slide goes in
  as a hidden slide and comes back presenter-only.
- Opened in PowerPoint at a first look only and not in Google Slides; a Beamer export compiles with pdflatex: say so when handing a file over.

## References

- One `references.bib` (BibTeX) per library, and optionally one in a presentation's folder; slides cite
  by key (`<cite data-ref="key">`), pictures are credited (`data-ref`, `data-credit`). Per presentation
  (library.json the default): author-year or numeric; footnotes on the citing slide (three, then
  "+N more, see References"), a References slide at the end (split over slides when long), both, or
  none; order of appearance or alphabetical. Read shows the full references with the slide's text;
  exports carry them offline; `./slide validate` checks the .bib and the keys.

## Looks

- Themes built in (generic, generic-dark, liu, and pitch, the example's: Generic light with a QR code in the footer) and the library's own; layouts built in and the
  library's own; editors on the library page with a contrast check; Customise and Reset.
- The library's own fonts: files in its `fonts/` folder (.woff2, .woff, .ttf, .otf), used where a theme names
  their family. Looked for there first, then in the user's own fonts folder (beside the preferences), then the tool's
  own, then the installed ones. `<tool>/slide fonts get "Name"` fetches one from Google Fonts (the only source) after
  showing its name, licence and size and asking; run it only when the user asks for that font, never with `--yes` on
  your own, and never fetch a font by other means. In the tool, the Fonts window (More fonts… in the font list and the
  theme editor, Fonts… on the library page) lists every font in four groups, adds from Google Fonts and removes. The
  font list (the row's font box, the floating toolbar's Aa, Format → Colour and font → Font, the theme editor's Choose
  a font…) puts a font on words or a whole text as manual formatting, `style="font-family:'Carlito'"`; an installed
  font picked through More fonts… is copied into the library's `fonts/`. An
  import lists the file's fonts that are not here; `<tool>/slide import --get-fonts` fetches those Google Fonts has,
  only when the user asked for that.
- Headers and footers in three layers: the theme's default slots, the presentation's `"footer"`
  (and `"header": false`), a slide's own `<section data-footer-right="…">` or `data-footer="none"`
  / `data-header="none"` (rare: a full-page picture). In the editor a click on a footer slot edits
  the presentation's text. Change the presentation's, not each slide's.
- Code blocks coloured by language (detected, or set by hand) in the theme's colours.
- Preferences (the cog, `~/.config/slide-deck/settings.json`): colour schemes of the tool's
  pages, fonts, size, layout defaults, every key as a named action.

## Safety and history

- The library is a git repository of its own. Every change is on disk at once; a visit to a slide
  is one commit when it ends, marked `auto slide/<id>: edit · <title>` with the trailer
  `Slide-Deck: auto` (Automatic history, the default), or nothing is committed until Save version
  (Manual history, Preferences → History). Nothing is amended, and nothing is ever pushed by the tool.
- A file changed on disk meanwhile is never written over without asking.
- Heavy media (videos) stay out of git, listed in media.json by content hash; they need a backup.
- A slide's id and its folder: duplicates repaired with a notice, missing slides shown and
  relinked, slides and topics moved freely.
