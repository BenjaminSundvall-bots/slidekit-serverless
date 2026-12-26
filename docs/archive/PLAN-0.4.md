# Plan for 0.4 — Import & Export

Written 2026-12-06 from ROADMAP's 0.4 and Benjamin's direction of the same day (through RELAY). Export
comes first: sending slides to others in a format they can use, PowerPoint and then Beamer. Import comes
second: others bringing their own presentations in. Audio on slides comes with it. Branch
`0.4/import-export` in the worktree `slide-tool-wt/v04`; main and 0.3 are left alone from here. One
session leads and decides, cheaper agents do the edits. Sizes: S under a session's day, M one to three, L more.

## Rules for all of it

- Best effort. Full parity with PowerPoint or Beamer is not a goal. What does not map cleanly falls back
  to something sensible, and the user is told what was simplified: every export and import ends with a
  short report, per slide, in plain words.
- No new dependency. A `.pptx` is a zip of XML and a `.tex` is text: both are read and written with
  Python's standard library (`zipfile`, `xml.etree`), in `scripts/`, with no browser needed.
- An export writes one file into `exports/`, as `./slide export` does today, with the text editable as
  text there (never a picture of each slide).
- An import makes ordinary slides: a folder each with a two-word id, text in a layout's areas where the
  original used a placeholder, hand-placed only where the original was. It writes only new folders, as
  one version in the library's history, and the result passes `./slide validate`.
- Nothing of the other format is kept beside a slide. A round trip gets better only by the tool
  learning the feature (the gap list below), never by saved PowerPoint data.
- Google Slides goes through PowerPoint files, which it reads and writes. No path of its own.
- The commands: `./slide export <presentation> --pptx | --beamer` and `./slide import <file> [--as <name>]`;
  in the editor File → Download as PowerPoint and File → Import…, which stand in the menu stamped SOON today.

## Structure (Benjamin, 2026-12-06): one package, apart from the editor

- The contract is the format on disk, not the editor. A converter reads and writes presentation folders
  and never sees the editor's state.
- Places come from a browser when there is one (Benjamin, 2026-12-06: an export needs the boxes' real
  places, and the Auto layouts get theirs from CSS). Decided: the model is still made in one place, by
  `deck_in.py` from the files; the browser only measures. `deck_in.py` stamps each element it makes a box
  of with a key, a small measuring page draws those slides with the tool's own viewer code and sends
  back each key's rectangle and font size, and `deck_in.py` puts them into the model. The editor's and
  the library page's button loads that page out of sight; the command line opens it in the headless
  browser that already draws slide pictures. Without any browser the places are estimated from the
  layout's areas and the report says so. Rejected: the page building the whole model as JSON (a second
  reader of our format, in JavaScript, to keep in step with the Python one); a layout engine in Python
  (a second CSS).
- In the pages, one small module (`app/core/convert.js`) calls the route for both buttons; nothing of
  any format is in `editor.js` or the library page.
- One package, `app/convert/`, around one small neutral slide model (`model.py`): boxes with a place and
  a size, text runs with style, pictures, shapes, tables, notes, audio, and the list of what was simplified.
- Each format is one reader and one writer and nothing else: `deck_in.py` and `deck_out.py` (our own
  format), `pptx_out.py` and `pptx_in.py`, `beamer_out.py` and `beamer_in.py`. Our format → the model →
  PowerPoint or Beamer, and the reverse. A new format adds its two files and one line in the table.
- The export there is today (`scripts/export.py`, the one HTML file and the PDF) moves into the package
  too, so every output format has one place (item X below, after the converters work).
- The entry points are thin: `./slide export` and `./slide import`, and one server route. The library
  page and the editor's File menu only call that route.
- `repo-check` holds the boundary: nothing under `app/editor/` names the package, and the package reads
  nothing of the editor's.
- The round-trip check and the gap list come from the model: what the model cannot hold is the gap list.

## 1. Export

- **C. PowerPoint** — L, first. C1 the writer (`app/convert/pptx_out.py`, from the model that
  `deck_in.py` makes of a presentation): a valid file that PowerPoint,
  Keynote, LibreOffice and Google Slides open, one slide master in the presentation's theme colours and
  fonts, our layouts as its layouts. C2 the slides: headings and layout areas as real placeholders,
  lists with levels, runs, pictures, tables, shapes, lines, speaker notes, sections, hidden slides,
  backgrounds, footers. C3 places measured in a browser when one is there (several things sharing one
  area are placed by an even split without it), and maths and code as a picture of the element then;
  without a browser, maths is its TeX and code a monospace box. C4 `./slide export --pptx`, the report,
  File → Download as PowerPoint, `pptx-out-check`.
- **G. Beamer** — M. `./slide export --beamer`: a `.tex` and its pictures in a folder, compiling with a
  plain `pdflatex`: frames, lists, columns from the layout, blocks, pictures, maths as it is, code as
  `lstlisting`, citations with the `.bib`, speaker notes as `\note`, builds as `\pause`, sections.

## 2. Import

- **A. PowerPoint, the text and pictures** — L. A1 the reader (`app/convert/pptx_in.py`): slides in order,
  titles, body placeholders with list levels, runs, pictures, speaker notes, sections, hidden slides.
  A2 the writer of slides (`app/convert/deck_out.py`): PowerPoint's layouts mapped onto ours, everything
  else placed by hand at its place. A3 `./slide import`, the report, `pptx-check`.
- **B. PowerPoint, the rest** — M. Tables; shapes and lines with fill and outline; groups; text boxes'
  fill and padding; video and audio files; a picture's crop. Charts and SmartArt come in as the picture
  PowerPoint stored for them where there is one, and are named in the report.
- **X. Today's export into the package** — M. `scripts/export.py`, `export_thumbs.py` and `print-pdf.py`
  become `app/convert/`'s HTML and PDF writers with the commands unchanged, and the route and the two
  menus are wired; the export checks are the guard.
- **F. Beamer** — M. `app/convert/beamer_in.py`: `frame`, lists, `columns`, the block and theorem
  environments, `\includegraphics`, the common text commands, `\cite` with the `.bib`, `\section`,
  `\note`, `\pause` and simple overlays as builds, maths left as it is. What it does not know stays in
  the slide as code and is listed.

## 3. Round trip and audio

- **D. The round-trip check** — M. Sample presentations (the tutorial, the pitch, files the check makes,
  and real PowerPoint files once Benjamin gives some) go tool → PowerPoint → tool and PowerPoint → tool
  → PowerPoint; the check reports what survives as a table (text, formatting, places, pictures, tables,
  notes, sections) and fails only when a number gets worse. Its report feeds the gap list.
- **E. Google Slides' differences** — S. What Google's `.pptx` files do differently (fonts, placeholder
  names, autofit), found on real files.
- **I. Audio on slides** — M. The format has `<audio>` already. Insert → Audio… and a dropped or pasted
  sound file; a small player in the editor; in Present it starts on a click or with the slide; exports
  carry the file; PowerPoint's audio comes in and goes out with it.

## Phases (each ends with its checks green on the branch)

1. **PowerPoint out.** C. (A1–A3 were begun before the order changed and are finished alongside.)
2. **Beamer out.** G.
3. **PowerPoint in**, then the round-trip check. A, B, D, E.
4. **Beamer in.** F.
5. **Audio.** I. Then the gaps Benjamin picks.

All five phases are done on the branch as of 2026-12-06, except E (Google Slides' differences), which waits
for real files, and the gaps, which wait for Benjamin's pick.

## The gap list: what PowerPoint and Beamer have and the tool lacks

A first version from reading the format, best payoff for the effort first; the round-trip check (D) and
real files will correct it. "Cost" is the cost of the tool learning the feature, not of importing it.
Until then each is simplified as said and named in the report.

First what the round-trip check measures (ours → PowerPoint → ours, the evening of 2026-12-06): the pitch keeps
23,056 of 23,057 things and the tutorial 4,766 of 4,768; the check's own PowerPoint files keep 88 to 97 % going
PowerPoint → ours → PowerPoint, most of the loss being places, because an imported placeholder takes our
layout's area and not the file's own.

Converter work, where our format has the word: done on 2026-12-06 for a table's column widths and
cell borders, groups, a click step on one list item, attached connectors, a text box's padding and
text size, a video's still picture, a YouTube video as PowerPoint's online video, equations as
PowerPoint's own. Left: a PowerPoint file's own theme colours and fonts made a theme of the library,
and its layouts made layouts, so placeholders keep the file's places (M, and it touches the library:
ask first).

True gaps of our format that the round trip found (the cost is of the tool learning each): bold or a
link inside a shape's words (M); a picture's own corners, since every picture gets the theme's (S); a
cell border that differs by side (S–M); a group inside a group (M).

Where the list stands on the evening of 2026-12-06. Closed, with format, viewer, editor, converters and a check each:
audio (1), spacing and indents (3), a list's own marks and first number (4), blocks (6), equations (11), a table's
look (12), shrink to fit (13), a contents list and the section bar (15), cross references (16), comments (19), and of
the true gaps a picture's corners and a cell's border per side. Closed by Events as far as they go: builds that hide
or change (5), timings and automatic advance (14); transitions (17) only as effects on Show and Hide. Fonts (18) are
named and stood in for, not embedded. Being built: slide sizes (2), fills and shadows (7), freeform shapes (8), charts
(9), SmartArt (10), vertical text and columns (20), formatted words in a shape, groups inside groups.

Where it stands on 2026-12-08: those eight are built too, each with format, viewer, editor, converters and a check.
Slide sizes (2: 16:9, 4:3, 16:10, A4; File → Slide size…), gradient and picture fills, shadows and soft edges (7),
freeform shapes (8; TikZ is not read), charts (9: bars, stacked bars, lines, pie, as PowerPoint's own chart), SmartArt
(10: the shapes PowerPoint drew of it, as a group that no longer lays itself out), text direction and columns (20),
formatted words in a shape, a group inside a group. What stays short of the list as written: paths and narration (14),
Morph and Zoom (17), fonts carried in the file (18). What to try is in `docs/archive/TRY-0.4.md`.

A real PowerPoint file (Benjamin's, kept out of git) showed what the samples had not: a background and the things a
master and layout draw must come from the layout and master, a generator's text sits in plain rectangles, empty
paragraphs are spacing, and a table has row heights. Those are read now, and `tests/convert/Generated course.pptx`
holds a made-up case of each. Still different: a video's still picture (the format has no poster), all-caps text,
spacing inherited from the master's text styles, PowerPoint's tighter line height in tables.

What the tool itself lacks:

1. Audio on a slide — a file that plays in Present; every lecture recording and many PowerPoint files have it. Done 2026-12-06 (item I).
2. Slide sizes other than 16:9 (4:3, A4) — old PowerPoint files and most Beamer talks are 4:3; today they are fitted into 16:9 with empty sides. Cost M (the SOON Slide size…).
3. Line and paragraph spacing, indents — PowerPoint text often relies on them; today the theme's spacing is used. Cost S.
4. A list starting at a number of one's own, and bullets of one's own (a character, none per item) — common in both; today plain bullets and 1, 2, 3. Cost S.
5. Builds that hide again or change (PowerPoint's exit and emphasis, Beamer's `\only<2-3>`, `\alert<2>`) — the tool has appear only; today everything is shown from its first step. Cost M.
6. Blocks (Beamer's `block`, `alertblock`, theorem boxes; PowerPoint's titled boxes) — today a text box with a bold first line. Cost S (planned in 0.8).
7. Gradient and picture fills, shadows and soft edges on shapes and text — common decoration in PowerPoint; today the first colour, no effect. Cost M.
8. Shapes drawn freely (PowerPoint's freeform, Beamer's TikZ) — today a picture of the shape when the file holds one, else left out. Cost L; TikZ needs LaTeX installed.
9. Charts — PowerPoint's live charts; today the picture PowerPoint stored. Cost L (0.5's data work may bring them).
10. SmartArt — today its stored picture, or its text as a list. Cost L, low payoff: not planned.
11. Equations in PowerPoint's own form (OMML) — done 2026-12-06 both ways for the common constructs (`app/convert/omml.py`); one it cannot write stays as its TeX and is said.
12. A table's style (banded rows, a header row's look) — today the cells' own fills and borders only. Cost S.
13. Text that shrinks to fit its box (PowerPoint's autofit) — the tool has Fit text as a command; a setting that keeps doing it is missing. Cost S.
14. Animations along a path, timings and automatic advance, narration — today left out. Cost L, low payoff: not planned.
15. A contents slide made from the sections (Beamer's `\tableofcontents`) and the section shown in the header — today a plain list made once at import. Cost S.
16. Cross references (`\label`, `\ref`) — today the number as text. Cost S (planned in 0.8).
17. Transitions other than reveal.js's own (Morph, Zoom) — today the nearest one or none. Cost L: not planned.
18. Fonts carried in the file — today the theme's font; a missing font is named in the report. Cost M.
19. Comments in a PowerPoint file — the tool has comments on elements; carrying them both ways is small. Cost S.
20. Vertical and rotated text, text in columns inside one box — rare; today plain text. Cost M: not planned.

## Answered by Benjamin, 2026-12-06

- An import writes straight into the open library: new folders only, one version in its history. File → Import… is turned on.
- A PowerPoint file carries the speaker notes by default (`--no-notes` leaves them out).
- A PowerPoint file's own theme and layouts may become a theme of the library, as an option: one theme per imported file, named after it. A theme per slide was weighed and not chosen, because a reused slide must take the theme of the presentation it lands in.
- Every gap in the list above is to be closed, all 20, cheapest first. Items 5, 14 and 17 (builds that hide or change, timings, transitions) are built as part of Events, below.
- Fonts are in 0.4 (item J below).
- WebP pictures become PNG in a PowerPoint file. The Beamer import uses `pdftocairo` when it is installed. Old `.ppt` and Keynote files are not read. No python-pptx. No Beamer zip download for now.
- Later, not in 0.4: the AI clean-up after an import; the QR code element.
- Benjamin opens the exports in PowerPoint and Google Slides himself. (Beamer: compiled with pdflatex of TeX Live 2026 on 2026-12-09, `beamer-compile-check`; DECISIONS.)
- The round-trip check makes its own sample PowerPoint and Beamer presentations, kept in the repository (`tests/convert/`).
- Earlier the same day: no PowerPoint data kept beside slides; the web edition is an update of its own (ROADMAP); Google Slides through PowerPoint files.

## J. Fonts

Without its fonts an imported presentation nearly always looks different.

- A library can hold its own fonts (a `fonts/` folder of plain font files), and a theme names its fonts.
- An import reads the font names a file uses. It uses a font when it is installed or in the library, and otherwise a
  stand-in with the same widths: Carlito for Calibri, Caladea for Cambria, Liberation Sans, Serif and Mono for Arial,
  Times New Roman and Courier New. The import report says so.
- An export names the fonts and embeds them where PowerPoint allows it.
- Ask first: downloading fonts from the web, shipping font files with the tool, any dependency.

### Fonts with the tool: a playback for Benjamin's yes (2026-12-08)

Answered already and being built: the tool ships a small set as WOFF2, and the export writes PowerPoint's embedded
fonts. What follows is the whole shape as I understand it; the part marked "waits" is not built until he says yes.

- **Shipped with the tool.** The look-alikes (Carlito, Caladea, Liberation Sans, Serif and Mono) and the default
  theme's font, each in regular, bold, italic and bold italic, as WOFF2 (Inter as WOFF), with their licences beside
  them. The tool works fully offline with these. What the set costs, as built: 2.52 MB of fonts with their licences
  (2,515,380 bytes): Liberation Sans 0.60 MB, Serif 0.58 MB and Mono 0.48 MB (2.1.5); Carlito 0.44 MB (1.104),
  Caladea 0.11 MB (1.001) and Inter 0.29 MB (4.001, 288,128 bytes of WOFF: one copy that the pages and HTML exports
  load and a PowerPoint export unpacks to put Inter inside the file; 74,428 bytes more than its WOFF2 would be),
  fetched once from Google Fonts (2026-12-09) with its Latin and Latin Extended letters (no Greek, Cyrillic or
  Vietnamese); the five OFL files 17 kB. With the list of Google Fonts' families (46 kB) the tool's `fonts/` is
  2.56 MB (2,561,776 bytes); `./slide bench` follows it (`size.fonts`). The default theme's font,
  answered by Benjamin on 2026-12-09: Inter, shipped, first in the generic theme's list, with system-ui and the old
  list after it as the fallback, so the default theme looks the same on every computer and in exports.
- **Where a font is looked for,** first found wins: the library's own `fonts/`, then your fonts folder (below), then
  the shipped set, then the fonts installed on the computer.
- **Your fonts folder (waits).** A folder beside your preferences, for fonts you have fetched or put there yourself.
  Every library on the computer can use them.
- **Fetching a font (waits).** Only when you ask: a command in the theme's font choices ("Get a font…") and
  `./slide fonts get "Name"`. It fetches from one named source of open-licence fonts (Google Fonts is the proposal),
  shows the font's name, licence and size before anything is kept, and puts the files in your fonts folder. Nothing
  is ever fetched by itself, and nothing about you or your talk is sent: the request holds the font's name only.
- **A talk travels with its fonts (waits).** When a presentation or its theme uses a font that is not in the shipped
  set, the library's `fonts/` gets a copy at that moment, so the talk draws the same from git, on another computer
  and in the exports. The library page says which fonts a library carries and what they weigh.
- **What I would not do:** fetch at import time without asking; keep fonts only in your fonts folder, where a talk
  would lose them on another computer; ship fonts whose licence does not allow it.

Questions with it: is Google Fonts the source, or a list of sources? Should a font fetched for one talk also stay in
your fonts folder, or only in that library?

Answered by Benjamin, 2026-12-08: yes to all of it. Google Fonts is the only source for now. A fetched font goes into
the library's `fonts/`, so the talk travels with it, and into your fonts folder, so it is never fetched twice.

### Where you meet fonts (Benjamin, 2026-12-08; being built)

- **The font dropdown** is where you look first. Its last item is **More fonts…**, which opens the Fonts window. The
  theme's font choices have the same item, and the library page reaches the same window.
- **The Fonts window** lists every font you can use, each with a line of text drawn in it and where it comes from: In
  this presentation or library, Yours (your fonts folder), Shipped with the tool, Installed on this computer. It has
  a search of Google Fonts, with Add, and Remove for the library's fonts and your own.
- **On import,** after the file is read, the fonts it uses that are not available are listed. For those Google Fonts
  has under the exact name there is one question: "This file uses X and Y; get them from Google Fonts?", naming each
  font, its licence and its size, with Get and Not now (the look-alikes are kept). Fonts Google does not have, such
  as Calibri and Aptos, are listed with their look-alike and are not offered.
- **That check is offline.** The tool ships the list of Google Fonts' family names as a small JSON file, made again
  at each release by a script. Nothing goes over the network until you say Get.

As built, one difference from this: the question before fetching names each font and its licence but not its size,
since the offline list holds no sizes and finding one would mean a request. The size is shown after the fetch and
before anything is kept, with Keep it and Cancel.

## K. Events: the Build order redesigned (Benjamin said yes on 2026-12-06; being built)

### What changes for the person making slides

Today a slide has steps: a thing appears on a click, and the Build order panel lists the steps. That stays true and
stays the simple case. What is new is that a step can start from something other than a click, and can do something
other than show a thing. A step is then called an event: one trigger (when it happens) and one or more actions (what
happens).

You would use it for things like these. The answer to a question appears two seconds after the question, without a
click. The slide moves on by itself when the video ends. A click on a part of a diagram zooms into that part. The next
bullet is shown and the earlier ones are dimmed. An example is skipped when the talk is running late.

### The panel

Slide → Build order opens the same panel on the rail as today, now called Events. Each row is one event and reads as
a sentence, the trigger on the left and the actions on the right:

```
Events                                                     + Add event
 1  On a click                 Show  "Three reasons"
 2  On a click                 Show  First reason  ·  Dim  the others
 3  2 s after the last one     Show  the chart
 4  When the video ends        Hide  the video  ·  Show  "Questions?"
 5  On a click, if time allows Zoom to  the chart's last bar
    When the slide opens       Play  the video
```

- A click on a row selects it, and the slide shows itself as it stands after that event, so you see what the audience
  will see. A second click edits the row.
- The trigger is a menu. The first entries are the ones used most: On a click, With the last one, After the last one
  (with a delay), When the slide opens. Below them: After a time on the slide, On a click on… (you then point at a
  thing on the slide), When the pointer is over…, When a video or sound ends or reaches a time, At a cue in the
  speaker notes, and the condition "if time allows".
- Each action is a small label with its thing: Show, Hide, Highlight, Dim the rest, Zoom to, Play, Pause, Go to a time,
  Next code lines, Next data in a chart, Set a text or counter, Go to a slide, Start a countdown. A + after the last
  label adds another action to the same event. Show and Hide have an effect (none, fade, slide in, grow), chosen in the
  label's own menu.
- A thing can be marked "only in the Presenter view" or "only for the audience" in the same menu.
- Rows are dragged to reorder, as today. Events that wait for a click are numbered, and the numbers stand by the
  things on the slide while the panel is open, as today. Events that do not wait for a click (the slide opening, a
  click on a thing, a video's time) have no number and sit below the numbered ones.
- The quick ways stay: Format → Appear on a click makes the selected thing an event "On a click: Show", and a list
  still gets "one item per click" in one go.

### A worked example

A slide has a title, a short video of an experiment, a chart of its result and a line of text, "Why does it level off?".

1. You select the video and choose Appear on a click. Row 1 appears: On a click, Show the video.
2. You add an action to row 1 with +: Play the video. One click now shows it and starts it.
3. You press + Add event, choose the trigger "When a video ends" and the action Hide the video, then + and Show the
   chart. Nobody has to click when the video is over.
4. You add an event with the trigger "After the last one" and 2 s, and the action Show "Why does it level off?".
5. You add an event On a click with the action Zoom to, and point at the flat end of the chart. In its trigger menu you
   tick "if time allows", so the Presenter view leaves it out when the talk is running long.

When presenting, the arrow key or the remote does row 1; rows 3 and 4 follow by themselves; the next press does row 5,
or goes to the next slide when time is short. Pressing back undoes exactly one event at a time: the zoom goes back,
then the question and the chart go away and the video returns at its end, then the video is hidden again.

### How old click steps carry over

- Nothing is converted and no file is rewritten. A step of today is read as the event "On a click: Show", and steps
  on the same click are one event with several Show actions (today's With previous).
- A slide that uses only clicks and Show keeps being written exactly as today (reveal.js's own `fragment`), so old
  slides, old exports and other readers of the format see no difference.
- Only a slide that uses something a plain step cannot say gets the new part: a short list of its events inside the
  slide's own file, readable as text, one line per event. A reader that does not know the list still shows the
  whole slide.
- In Read, on paper and in a PDF, a slide shows its last state, as today; an event that hides a thing for good is
  marked so that Read can show both states one after the other.

### In other formats

- PowerPoint has: on a click, with previous, after previous with a delay, appear and disappear with a few effects,
  play and pause of media, and a click on a shape as a trigger. Those are written as PowerPoint's own animations and
  read back.
- Everything else gets its closest stand-in, and the report lists it: a zoom becomes a click with nothing to see,
  "if time allows" becomes a plain click, a countdown becomes its starting text.
- Beamer has overlays: shown from, shown only on, and alert. Triggers other than a click become a click.
- PowerPoint cannot do these at all, and they are why the redesign is worth it: an event that depends on the time
  left; live data; code that runs (0.5); going back that undoes exactly one step; steps that follow on the
  audience's own devices.

### Proposed order of building

1. Triggers: a click, with the last one, after the last one with a delay, the slide opening, a media file ending or
   reaching a time, a click on a thing. Actions: Show and Hide with an effect, Highlight and Dim the rest, Play, Pause
   and Go to a time, Zoom to. The panel, exact undo when going back, and PowerPoint and Beamer both ways. This closes
   the gap list's items 5, 14 and 17 as far as they go.
2. A time on the slide, the pointer over a thing, a cue in the speaker notes, a countdown, Set a text or counter, Go
   to a slide, only for the presenter or only for the audience.
3. With 0.5 Superpowers, because they need its parts: "if time allows" (talks that fit any length), Next code lines
   and code cells, Next data in a chart, branching.

### Answered by Benjamin, 2026-12-06: yes to the design and the order of building

1. The panel is called Events.
2. The order of building is right; part 3 waits for 0.5.
3. A cue in the speaker notes comes in two kinds, and both are wanted. The reminder cue (today's `[step]`) only reminds
   the presenter to press. A new auto cue fires the event when the Teleprompter scrolls past it. The two must look
   clearly different, in the notes and in the Teleprompter.
4. The pointer over a thing counts as a click on it on touch screens and with a remote.
5. For steps that follow on the audience's devices it is enough in 0.4 that the design leaves room.
6. A slide may move on by itself after a set time.

### Answered by Benjamin, 2026-12-08: five changes to Events (built on 0.4/events2)

7. The auto cue's chip reads "⚡ auto", beside the reminder cue's "▸ click"; the two still look clearly different
   (filled in the accent, a dashed outline).
8. Events started by a click on a thing or the pointer over it run as that thing's own sequence, outside the click
   order, as PowerPoint's triggers: they never take the slide's clicks on or skip one; → then goes on with the clicks
   where they were; ← undoes exactly; several events on the same thing come in their written order, one each time
   (hover is a tap on a touch screen, as decided before). The panel shows them apart, without a number ("When “X” is
   clicked", "When the pointer is over “X”"); the line stays `click #x: …` and `hover #x: …`. PowerPoint's interactive
   sequences come in as these and go out as them.
9. "At a cue in the speaker notes" puts the `[step auto]` cue at the text cursor in the speaker notes, or at their end
   when there is no cursor there.
10. Every PowerPoint emphasis effect comes in as a highlight, said once in the import report.
11. Events only for the Presenter view stay out of PowerPoint and Beamer exports, with one line in the notice saying
    how many were left out. (Replaced by 12.)
12. A PowerPoint or Beamer file is for sharing and editing, so nothing is hidden by default: speaker notes (Beamer's as
    `\note`), presenter-only slides (ordinary shown slides, not hidden ones), presenter-only events and what only they
    show all go in as ordinary content, said once in the notice; imported again they are ordinary. One setting, Leave
    out presenter-only parts (`--no-presenter`, beside and apart from `--no-notes`), takes them out and says how many
    of each. The HTML file and the PDF stay as they are.
13. A pointer or a tap is enough to start a thing's event; nothing for remotes now.
14. A hand-written events list is fine as it is.
15. In the Presenter view the pointer passing over a thing does nothing; a click on it there does its next event,
    hover or click. Thing events stay in step between the audience's window and the Presenter view. This is the last
    change to Events in 0.4.

## L. An import's size (found on Benjamin's real file, 2026-12-08)

His 5.9 MB course file came to 7.5 MB imported. Two causes:

1. A picture used on several slides is copied into each slide's folder (one 1.9 MB PNG twice). That follows from a
   slide being a self-contained folder, which is what lets a slide be reused or copied alone.
2. The file's pictures are kept as they are, including PNG photos of 2 MB.

Answered by Benjamin, 2026-12-08. Slides stay independent folders; that is the whole point of the tool, and the format
does not change. The import's report names each picture stored more than once. Sharing happens only under the hood:
git already stores identical files once; on disk an import or a copy makes a copy-on-write clone where the filesystem
can (btrfs here), so identical pictures share storage until one is edited, and never a hardlink, since an edit would
change both; an export puts a picture used on several slides in once, by its content. No WebP on import and no
`cwebp` dependency: the option is dropped.

## Cut or deferred

Macros; `.odp`; tracked changes; embedded objects from other programs; custom slide shows.

## Text styles: a playback (2026-12-09; nothing built, waits for Benjamin)

**Decided (Benjamin, 2026-12-09), and built on 0.4/textstyles:** all of it in 0.4, nothing left for 0.8. Four levels,
highest first (the element's own formatting, its text style, the theme, the tool's defaults), done with CSS cascade
layers (DECISIONS, "Four levels of formatting"); the eight styles named Normal text, Title, Subtitle, Heading,
Subheading, Small heading, Quote and Caption, with Subtitle and Caption classes on a `<p>`; picking one clears the
paragraph's direct formatting, while bold, italic, links and maths stay and one Ctrl+Z brings it back; per style in
the theme editor, font, size, colour, bold, italic, capitals and spacing; on import a box drawn exactly as the master's
title is a Heading (DECISIONS, "Text styles"). Shortcuts for styles wait for 0.6. What follows is the playback as it was.

The idea, Benjamin's: text styles you pick from, as in Google Docs (Normal text, Title, Subtitle, headings, Quote,
Caption), whose look the theme decides. Picking one gives the paragraph that style instead of a look of its own, and
changing the theme restyles every paragraph that uses it. What follows is how I understand it after reading the code.

### What there is today

- **Most of the styles are in the format already, as the element's own name.** A title slide's title is `<h1>`, each
  slide's heading `<h2>`, and `<h3>` and `<h4>` are smaller headings a text box may hold; ordinary text is `<p>`, a
  quote `<blockquote>`, a chart's or a slide link's title `<figcaption>`. The theme gives each its size (`type.h1` to
  `type.h4` and `type.base`), all headings one colour (the heading colour) and one font (Headings in: sans-serif or
  serif). So a talk's `<h2>`s already follow the theme: this is the "changing the theme restyles it" half, working.
- **Subtitle and Caption have no name.** A title slide's subtitle is a plain `<p>` in its body area, and a caption
  under a picture is a plain `<p>` too.
- **There is no way to pick one in the editor.** Insert → Text makes a `<p>`, a layout's title area makes the
  heading, Insert → Quote makes a `<blockquote>`; nothing turns a paragraph into a heading or back (only the Slide
  notes have a Heading button). The row's font menu, "Font, from the theme's", has an entry called Heading, which
  means the headings' font, not a style.
- **The theme editor** (the Themes panel's Text part) has sliders for Body text, Title, Heading and Subheading, the
  exact sizes of all five under Advanced, and the two font choices. Nothing else per style.
- **Use the presentation's theme** takes away a slide's own sizes, fonts, text colours (except on a fill) and
  background, and what a PowerPoint master put on it. It never changes an element's name, so a heading stays a heading.

### The styles, and why those

| On screen | In the file | Its look from the theme |
| --- | --- | --- |
| Normal text | `<p>` | the body text's |
| Title | `<h1>` | a title slide's title |
| Subtitle | `<p class="subtitle">` (new) | new: under a title |
| Heading | `<h2>` | each slide's heading |
| Subheading | `<h3>` | as today |
| Small heading | `<h4>` | as today |
| Quote | `<blockquote>` | as today |
| Caption | `<p class="caption">` (new) | new: small, under a picture or table |

The names are the theme editor's own words, not Google Docs' "Heading 1 to 3": here the slide's heading is the
second level, and "Heading 1" would have to mean `<h2>`. "Heading 1", "Heading 2" and "Normal text" are kept as the
tool's other-program words, so Search the menus finds them. Two styles are new, because a talk has a subtitle on
nearly every title slide and captions under pictures, and both PowerPoint and Beamer have them.

### Where the picker sits

- **In the row,** just before the font menu: a box showing the style at the cursor ("Heading"), its menu listing the
  styles each drawn in its own look, as Google Docs' and Word's are.
- **In the Format menu,** a Text style ▸ submenu at the top, with the same list. In the right-click menu too.
- **Selected** (the whole box): the style goes to every paragraph in it. **Editing**: to the paragraphs the cursor or
  the selected words touch. Each pick is one Ctrl+Z.
- **A mixed selection** shows an empty box, its tip saying "Several styles". A paragraph that has a size or colour of
  its own on top of its style shows the style's name, the tip adding "with a size of its own".
- **Where a style cannot go,** it is in the list with a reason when pointed at, as now: a layout's title area takes
  Title and Heading only; a list item, a table cell and a shape's words have no picker (below).

### Picking, clearing

- **Picking a style** changes the element's name (a `<p>` becomes an `<h3>`) and keeps everything else the element
  carries: its id, its click step, its alignment, its box's look. It takes away the paragraph's own size and font,
  so the style shows. Bold, italic, links, maths, highlights and the words' own colours stay, because they say
  something about those words.
- **Clear formatting** (there today) takes the rest of the own look away and leaves the style.
- **Normal text** on a heading makes it a `<p>` again. A paragraph standing alone on the slide stays alone; a box of
  several stays one box.
- **Quote** puts the paragraph in a `<blockquote>`, and Normal text takes it out again.

### How the theme editor edits them

The Text part becomes a list of the styles, each line drawn in its style. A click opens that style: its font (the
body's, the headings', serif, or any font through More fonts…), its size, its colour (a theme colour), bold, italic,
capitals, and the space before and after it. Today's size sliders are the first part of this, and a theme that says
only `type.h2` keeps meaning what it means now. In the theme file it would be one new part, `styles`, beside `type`
(`"subtitle": {"size": "1.2em", "colour": "muted"}`), added and optional; a theme without it looks as it does today.
Later and only if wanted: "Update Heading to match", Google Docs' way of making a style from a paragraph.

### PowerPoint and Beamer, in and out

PowerPoint has no paragraph styles. It has placeholder kinds (title, centred title, subtitle, body), list levels, and
the master's three text styles (the title's, the body's for levels 1 to 9, and other text's for plain text boxes).

- **PowerPoint in, today:** a title placeholder becomes `<h2>` and a title slide's centred title `<h1>`; body
  placeholders become paragraphs and lists with their levels; the master's title and body sizes become the imported
  theme's Heading and Body text sizes (when the file keeps its own look); runs in a placeholder carry no size unless
  the file gives them one, but runs in a plain text box always do. A subtitle placeholder comes in as ordinary text.
- **PowerPoint in, with styles:** a subtitle placeholder becomes Subtitle and the master's subtitle look becomes the
  theme's; the text of the Picture with Caption layout becomes Caption. The real gain is in plain text boxes, which
  generated files use for everything (seen in Benjamin's course file): a box whose text has exactly the master's title
  look comes in as Heading, one with the body look as Normal text, with no size of its own, so Use the presentation's
  theme and a theme change reach it. A bold line a bit larger than the body is not guessed to be a Subheading.
- **PowerPoint out, today:** the theme's Heading and Body text go into the master's title and body styles; an `<h3>`
  inside a text box goes out as bold words with their size written on them.
- **PowerPoint out, with styles:** Title goes out as the centred title and Subtitle as the subtitle placeholder of the
  Title Slide layout, so PowerPoint and Google Slides see them as theirs. The master's title and body styles get the
  whole look (font, colour, weight), not only the size. Subheading, Small heading, Quote and Caption still go out as
  words with their look written on them: PowerPoint has nowhere else to put it.
- **Beamer in, today:** `\framesubtitle` becomes an italic first line, `quote` is read through as plain text, and
  `\caption` becomes a centred paragraph. **With styles** they become Subtitle, Quote and Caption.
- **Beamer out, with styles:** Title and Subtitle as `\title` and `\subtitle` on the title page (as now for the
  title), Heading as `\frametitle`, a Subtitle on another slide as `\framesubtitle`, Quote as `quote`, Caption as
  `\caption` when it follows a picture, Subheading as a line in `\structure`.

### The cost

| Part | What | Lines | Agent days |
| --- | --- | --- | --- |
| Format | `subtitle` and `caption` classes on `<p>`; the theme's `styles` part; SPEC, rules, validator, schema, format CHANGELOG. No migration: everything written so far already says its style. | ~120 | 0.5 |
| Viewer | the two new styles in deck.css; the theme's styles turned into CSS (looks.py) | ~100 | 0.5 |
| Editor | the picker in the row, Format and the right-click menu; changing an element's name with everything kept; the title area's limit; mixed selections; one Ctrl+Z | ~300 | 2 |
| Theme editor | the list of styles and each one's settings | ~250 | 1.5 |
| Converters | the model's paragraph gets a style; PowerPoint and Beamer both ways as above | ~350 | 2 |
| Checks | a new `styles-check`; the theme panel's, the PowerPoint and Beamer checks and their samples | ~250 | 1 |
| Docs | SPEC, TEXT-AND-LAYOUT, WORKFLOW, the skill, CHECKS | ~80 | 0.5 |
| **All of it** | | **~1,450** | **~8** |

The risks:
- **Talks whose headings have a size of their own.** Picking a style takes it away, which is the point; nothing
  changes until someone picks. In the tool's examples only one heading has a size of its own.
- **Layouts and theme CSS that draw text their own way.** The Quote layout makes its quote larger; LiU's own CSS
  sets its title slide's title at 60 px and its section heading at 54 px, so a Title size set in the theme editor
  would not show there. A layout's look wins over the style, as a PowerPoint layout's placeholder wins over its
  master; a theme's own CSS should be moved into its styles where it can. The theme editor should say when a style
  is overridden rather than look broken.
- **Shrink text to fit** makes every style in the box smaller together; nothing new to solve.
- **Table cells** are just now waiting for the text box's own editing (proposed 2026-12-08). Styles in cells should
  wait for that, or be built twice. List items keep Normal text for now; picking another style on one takes it out
  of the list, as Google Slides does.
- **Keys** (Google Docs' Ctrl+Alt+0 to 6) wait for 0.6's review of every shortcut, as the roadmap says.

### What I recommend

A small first slice in 0.4, because it makes imports cleaner and the converters are being worked on now: the picker
in the row and Format with the eight styles, the two new ones in the format with a size each in the theme (two more
sliders, `type.subtitle` and `type.caption`), and the PowerPoint and Beamer mappings above. About 4 agent days and
800 lines. The rest goes to 0.8, the Editor update (Polish for the editor): each style's font, colour, weight and
spacing in the theme editor, Update to match, styles in table cells once they share the text box's editing, and keys
after 0.6. If 0.4 should not grow at all, all of it goes to 0.8 and imports stay as they are now.

### Questions for Benjamin

1. Are these the eight styles, with these names (Heading for the slide's heading, Subheading and Small heading
   below it), or Google Docs' Heading 1 to 3?
2. Subtitle and Caption as classes on a paragraph (`<p class="subtitle">`): yes?
3. When you pick a style, should a colour you gave the whole paragraph go too, or only its size and font?
4. The first slice in 0.4 and the rest in 0.8, or all of it in 0.8?
5. In the theme editor, is font, size, colour, bold, italic, capitals and spacing per style the right set, or less?
6. On import, may text in a plain text box that looks exactly like the master's title become a Heading, even
   though PowerPoint itself does not treat it as a title?
