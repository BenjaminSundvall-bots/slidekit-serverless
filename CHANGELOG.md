# Changelog

Where it is heading: [ROADMAP.md](ROADMAP.md).

What changed in slide-deck, newest first. The format is [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [semantic versioning](https://semver.org/): 0.x until the first release; after it, a
minor version for features and a patch version for fixes. Versions mark releases, not commits. The version
itself lives in `pyproject.toml` only (Preferences → About shows it). The reasons behind each change are in
`docs/DECISIONS.md`. A version's section here is its GitLab release's text: CI makes the release from a
`vX.Y.Z` tag through `.gitlab/release.md` (`scripts/release-notes.py vX.Y.Z` shows it before tagging), so
a section's headings are Keep a Changelog's own (Added, Changed, Deprecated, Removed, Fixed, Security).
From 0.5.0 on a section begins with a summary to read in a minute (500 words at most), and everything else
is under "In detail", which the release page folds.

## [0.5.1] — 2026-12-23: The words catch up

A patch with no new features. A look through every text after 0.5.0 found places where the tool and its
documents still described an older version, and this corrects them.

**What you will notice**
- The tutorial describes the tool as it is: the keys for sections, how a slide is hidden, where a slide's versions are, and how Manual and Auto are switched.
- Renaming a presentation calls what is renamed a folder, which it is. It said a .json file.
- Keyboard shortcuts lists a table's keys, and Read's list gives N and F one meaning each.
- The README is now a short pitch with four pictures. The manual it held is in `docs/manual/`, one page per subject.

**When updating:** nothing to do. A library and its preferences are read as 0.5.0 read them.

### In detail

### Fixed

- **The tutorial's slides**, in words only: Shift+↓ and Shift+↑ go between sections; Q asks before it ends; a
  slide is hidden with the eye or Slide → Hide slide (the slide list has no key for it); a slide's versions are
  under File → Version history (Ctrl+Alt+Shift+H); Manual and Auto are switched with their buttons,
  Ctrl+Shift+A, or Tab during a drag, never Alt; the library page has four tabs; slides come in through Slides
  from the library…; the speaker notes' strip is not yellow; a new library is `~/slides`.
- **Renaming a presentation**: the dialog and the message after it say the presentation's folder
  (`presentations/<name>/`), where they said `<name>.json`.
- **Read's key list** gives N and F one meaning each: a pen letter that one of Read's own keys has is no longer
  listed with the pen, and F is the slide alone.
- **Keyboard shortcuts** has a part In a table: the arrows, Tab, Shift+Tab, Enter and F2.
- **The documents**: the developer documents, the Claude skill, the format examples' READMEs and the roadmap
  said four check runs, fourteen layouts, Alt for Manual and Auto, named areas and other things that 0.5.0 had
  already changed. They say what the code does.

### Changed

- **The README is a pitch.** It went from about 34,000 words to under 600: what the tool is, where to go, what it
  does that PowerPoint does not, what you already expect, and how to install it. Everything else moved to
  `docs/manual/`, with an index. The passages that were out of date were rewritten against the code as they
  moved: Preferences' six tabs, a layout's areas as numbers, maths without typed dollars, the Slide notes view,
  the library page's bar. "How light it is" no longer carries measurements from 2026-12-01 and points at
  `docs/BENCH-RESULTS.md` and `./slide bench`.
- **Pictures.** 34 of the manual's pictures were taken again from the tutorial and the pitch as 0.5 is, by
  `scripts/readme-shots.py`, and one that was missing was added. 23 are still made by hand, and some of those
  show older versions.
- **Release notes begin with a summary.** `scripts/release-notes.py` puts it first and folds the rest under
  In detail on the release page, and refuses a version from 0.5.0 on without one or with one over 500 words.
- **For developers:** `history-check` and `tables-check` wait less (107 s to about 60 s, 125 s to 70 s).

## [0.5.0] — 2026-12-23: Building Blocks

0.5 changes how a slide is stored, so **a library made with 0.4 has to be migrated once**.

**What you will notice**
- Six built-in layouts instead of thirteen. Any area takes anything, and what you insert goes in the first empty area. Areas are changed in a layout editor (Layout → Edit layout…).
- A table works as a spreadsheet does: move with the arrows and Tab, copy and paste ranges, resize the table to resize its cells.
- The save status is two small pictures beside the title, a disk and a cloud.
- Presenting has PowerPoint's keys, a pen with Redo and straight lines, and ends back where you started.
- New: a slide size of your own, a picture as a slide's background, your references listed when citing, single keys that insert, and Send feedback.

**What may surprise you**
- A corner drag on a picture resizes it freely; Shift keeps its proportions. It was the other way round.
- Enter in a table cell goes to the cell below; Shift+Enter makes a new line.
- Five layouts are gone. A slide that used one is drawn as Plain.
- A slide no longer runs scripts.

**When updating**
1. Update every computer that opens the library first.
2. Copy the library's folder. Then, from a checkout of the tool, run `./slide migrate --dry-run` to see what would change and `./slide migrate` to do it. Until then the library opens read only.
3. Rename `preferences.json` to `settings.json` (in `~/.config/slide-deck`), or every preference is at its default.

**Known issue:** in Firefox, Ctrl+Z may now and then take back something other than your last change. Please report it with Send feedback.

### In detail

0.5 "Building Blocks" changes how a slide is written. Every thing on a slide, such as a text, a picture, a table or a shape,
now sits in one wrapper, and a slide's folder is its two-word id while its name is its own. This is slide
format 2.0, and it is not compatible with what 0.4 wrote. **A library made with 0.4 has to be migrated.**
Make a copy of its folder first, then run `./slide migrate` (add `--dry-run` first to see what it would
change, with a report and before and after pictures). The migration is one entry in the library's history,
and it moves every slide folder to its id once. A library that is not migrated opens read only: nothing in
it is changed, its slides are not drawn as they were made, they cannot be exported to PowerPoint or
Beamer, and the tool points to `./slide migrate`. Update every machine that opens the library to 0.5
before migrating it, since 0.4 would open the migrated library and write the old form into it. The
command runs from a checkout of the tool; an installed package cannot migrate. The plan is
`docs/PLAN-0.5.md`, the format's own change is in `format/CHANGELOG.md`, and the reasons are in
`docs/DECISIONS.md`.

The known issue: one of the tool's own checks (`box-check`, its undo case) fails now and then in Firefox,
and the cause is not known.

### Changed
- **The save status is two small pictures beside the presentation's title, always there:** a disk for this computer and a cloud for the remote the library syncs with, each with a badge. A green check is done, a grey dot is waiting, and an exclamation mark is a failure (red on the disk with Retry beside it, orange on the cloud). The number of versions not sent yet stands on the cloud's badge, and a library with no remote has the cloud faint. Hover says both in one line; a click shows the two times, Version history and Sync now. It replaces the words "Saved on disk just now · version 14:02", which a screen reader still gets, and the Save button is put away while the tool saves by itself.
- **The frame shows whether a thing is Selected or Editing:** solid with filled handles when selected, thin and dashed with small hollow handles while its text is typed in.
- **A table has three levels.** A click selects the table, a click in a cell selects that cell, and a click in the selected cell puts the cursor in it; a double click, Enter, F2 or a letter go straight to typing. Esc goes back out one level at a time, a click on another cell while typing selects that cell, and Delete with the whole table selected deletes it. While typing, the arrows stay inside the cell.
- With cells selected, Underline, Strikethrough, Highlight colour and Text style act on those cells' words, as Bold and Italic do. They are a group of their own, Words, in the table's row.
- **Selected cells are copied, cut and pasted as a block.** Ctrl+C and Ctrl+X take them as a table and as lines parted by tabs, so they paste into a spreadsheet too; cut empties the cells and keeps the rows and columns. Ctrl+V with a cell selected fills from that cell, right and down. A block that runs past the table's edge adds the rows and columns it needs, and one cell's worth pasted on several selected cells fills each of them.
- A column fitted to its words by a double click on its edge stops where the table has no more room, and a table let go smaller than its words need is given the size it has, so Size says the truth.
- A command that is not built yet says what it will do and no longer names a version.
- A chart is resized as a picture is: a corner changes its width and height freely, the top and bottom handles its height, and it is drawn again at its new size. A new chart is placed as other new things are, 640 by 384, and Preferences → New things: Auto is followed by a chart and a sound too.
- **A video has a floating toolbar** (Replace, Poster, Autoplay, Reset place, Area, Size), and a second click or Enter plays a video file in place; Esc stops it. A YouTube video is not played in the editor.
- A sound looks the same presented as in the editor, also in an exported file: a bar with its name that plays and pauses on a click, Enter or Space. It has no seeking and no volume.
- New code is coloured as soon as it is inserted, also in a presentation that had no code before; it used to need a reload.
- **Plain text pasted on the slide takes its shape:** lines parted by tabs become a table and lines with indentation a code block, as one step. Ctrl+Shift+V pastes them as plain paragraphs, and the message after the paste says so.
- Reference has an icon of its own in the Insert menu, an open book, which Cite and Manage references share.
- The editor's page no longer asks YouTube for a player when it opens at a slide with a YouTube video.
- A drag with the Code panel open is no longer let go by itself when the slide saves in the middle of it, and something tall dragged to the top of a column lands in that column and not under the title.
- **Several things selected look and act as one.** Each has the same thin outline, and one box around them all has the handles, the turn handle and the Manual and Auto buttons, which were on one of them before. Placed by hand, they are resized and turned together, places and sizes both; where the layout places any of them, the left and right handles change their widths. Click one alone to resize only that one.
- **Your preferences file has a new name: `settings.json`.** Rename `~/.config/slide-deck/preferences.json` to `settings.json` yourself (on Windows it is in `%APPDATA%\slide-deck`). The tool no longer reads the old name, so until you rename it every preference is at its default; nothing in the file changes. The popup is still called Preferences.
- What the pages remember by themselves is now in `settings.json`, so every browser on the computer agrees and you can set it by hand: the editor's Chat, Code and Comments panels open, the layout overlay, the slide notes folded and the speaker notes shown with them, Advanced open in Themes, and the library page's Grid or List, Pictures, Archived and its start row. Dragged widths and heights stay in the browser, since they depend on the screen. What your browser had kept for these is no longer read, so each starts once at its default.
- **The keys in a table are a spreadsheet's.** With a cell selected the arrows move, Shift with an arrow extends, Tab and Shift+Tab go to the next and previous cell (Tab in the last cell adds a row), Enter goes to the cell below, F2 types after the cell's words and a letter types over them. While typing, Tab and Enter end the typing and select the next cell or the one below, and Esc keeps the cell selected. Enter no longer makes a new paragraph in a plain cell: a new line is Shift+Enter. The keys are in Preferences → Keys under "In a table".
- Selected table cells are drawn as a spreadsheet draws them: one outline around the range, an even tint inside, and the cell the range started from left clear. Thumbnails never show it.
- Formatting keeps the cells selected, so several changes can follow one another: bold, italic, alignment, Align text, fill, borders and the new Cell text colour reach the selected cells alone. Alignment used to change the whole column.
- Several ranges of cells can be selected at once: Ctrl+click (⌘ on a Mac) adds a cell, Ctrl+drag a range, and Ctrl+click on a selected cell takes it away. Merge cells and inserting or deleting rows and columns act on the range selected last.
- **Resizing a table resizes its cells.** A table has top and bottom handles and fills its box: its columns share a change of width and its rows a change of height, each in proportion. The box never gets lower than the rows' words need. The edge between two rows drags as a column's edge does, and a double click on a column's edge makes the column as wide as its words.
- Distribute columns evenly and Distribute rows evenly, in a table's Cells tools and its right-click menu: the columns or rows of the selected cells, or all of them with none selected.
- The speaker notes under the slide are drawn in the colour scheme's own surface, no longer a yellow slip in the light schemes, and the slide's Footer row has some air above them.
- **Cues are inserted from the speaker notes.** "+ Cue" in the notes' corner, or Ctrl+Shift+U, offers Pause, Next slide, Click and Auto click for the Teleprompter and puts the cue where the text cursor is. Cues are tinted chips. They are the same `[pause]`, `[next]`, `[step]` and `[step auto]` as before in the file.
- The cues in the speaker notes look the same in the editor and the presenter view.
- **There are six built-in layouts instead of thirteen:** Title, Plain, Section header, Two columns, Statement and Blank. Quote and Closing are one layout, Statement: a large statement with a smaller line under it. Picture left and Picture right are Two columns with the picture in either column, and PowerPoint's Picture with Caption comes in as that. A layout of your own is kept as it is.
- A slide without a name or a heading is called by the first words in its layout's areas, in the name field over the slide and wherever slides are listed. A title slide whose words all come from the presentation is called by the presentation's title. A slide with no words at all is "Untitled" everywhere; lists used to say its layout's name.
- **Any layout area takes anything.** A picture can be dragged, moved or copied into the area a layout has for text or a title, and the other way round; areas that refused a kind of thing do not any more.
- **Changing a slide's layout keeps things in the area of the same number.** What was in the second area is in the new layout's second area, whatever kind of thing it is, and the heading follows the heading. When the new layout has fewer areas, the rest goes last in its last one, in order. Things placed by hand do not move. Before, pictures and text were sorted into areas by kind.
- **Text that runs on into the right column moves as whole things.** The first text, list or picture that does not fit on the left goes on in the right column with everything after it, in order. A list is no longer split between the columns: one taller than its column stays there and is marked as running over. Two shorter lists do what one long list did. The PowerPoint and Beamer exports write each thing in the column the slide draws it in.
- Words pasted on the slide and a new quote stay on one line in Firefox; their last word went to a second line.
- Typing in a new quote keeps it a quote in Firefox, where it turned into plain text.
- Several lines pasted as plain text on the slide keep their lines, a paragraph each in one text box, and several files dropped or pasted together all come in, not only the first. A contents list says "No sections to list yet" while editing when the presentation has none.
- A second click on a shape types in it, as on a text box; the letters typed after one were lost. A double click on a line opens its words, as its tooltip says, and Enter on a chart opens its data. A click on a slide shown small or live takes the whole of it; it took only the picture inside, which could then be dragged out of it.
- The right-click menu has Edit text on every text box, Text in the shape on a shape and Chart data… on a chart.
- A picture or video put on a new slide takes the empty text's place in that text's own area (it went into the title's), and a video in Two columns has a size again (it was drawn 0 px wide).
- Inserting a picture keeps it whole on the slide, no larger than it is. It came in as wide as the slide's text and could run off the bottom. New things are placed by hand (Manual) on every slide now, also where the layout's areas have been changed; they came in as Auto there. A new text box is 480 px wide, so a sentence fits on a line, and a quote's frame goes round the whole quote.
- **A layout's areas are numbers.** They have no names and no kinds any more, on a slide, in a layout and in every menu; area 1 is the first in the layout's order. `./slide migrate` numbers them in your library's slides and layouts together with the rest (try `--dry-run` first); a library already migrated to 0.5 before this change needs it once more, and `./slide validate` lists the slides that do.
- **A new slide holds only what its layout starts with,** in most layouts the title's grey words. An empty area shows nothing, and the first thing you insert goes in it: on a new Two columns slide the first thing lands on the left and the second on the right. With no area empty, a new thing is placed by hand as before. Ctrl+Enter from the title goes on with a text in the first empty area, and makes a new slide when no area is empty.
- The Layout menu's tiles show each layout's areas as plain boxes, with a new slide's title sketched in its box, no longer this slide squeezed into each. The library page's Layouts tab draws them the same way. Pointing at a tile still shows the slide in that layout.
- **The Layout panel does one job at a time.** It opens on the layouts to choose from, with the switches of the slide's layout under them and one line when the slide differs from it. **Edit layout…** opens the layout editor, where the areas are outlined on the slide with a small number each and nothing else.
- **Areas are changed in the layout editor only,** not on a single slide. The slide keeps its own things while you edit, and nothing is written to it until you save the layout, which it then takes. For a chosen area you set what a new slide has in it (a heading, text, a picture or nothing), which area it continues into, and its place in the order with Earlier and Later. An arrangement for one slide only is made by placing its things by hand. Use these changes on other slides and Preview with my slides are gone: saving a layout asks about the other slides in it.
- Things inserted one after another on a full slide no longer land on each other: the next one goes right under the last, or a step aside where the slide ends.
- **Save changes to a layout of your own** is one button in the layout editor. Its question says how many other slides use the layout and can update them at the same time. It replaces the Overwrite a layout… menu.
- **Save this slide's arrangement as a layout…** is in the Layout menu: it asks for a name and saves the slide's areas as a layout of your own, without opening the Layout panel. The name of a layout you have overwrites that one, after a question. Things placed by hand are not part of a layout, and the question says so.
- **A layout of your own can be renamed and deleted from its tile**, with ⋯ in the tile's corner or a right-click, in the Layout menu, the Layout panel and the library page's Layouts tab. Rename changes the name you see; the layout's file keeps its name, because the slides hold that one. Delete lists the slides that use the layout first; they keep their things where they are and have the layout Plain from then on.
- Manual and Auto (Ctrl+Shift+A, the switch under the selection, Placement in the right-click menu) work on several selected things at once, as one step.
- The list of every setting and its default is now `app/core/settings.defaults.jsonc` (it was `preferences.defaults.jsonc`); nothing in it changed.
- Guides and distances while dragging work as Figma's: a thin magenta-red line from the thing to what it lines up with, an x at each point and that thing outlined; equal gaps marked; a W × H pill while resizing; the distances only while Alt is held (or with Preferences → Show distances while dragging).
- Dragging a corner of a picture or shape now resizes it freely, and Shift keeps its proportions, as in
  other tools; before, it was the other way round. Text boxes are resized as before.
- Slide format 2.0: each thing on a slide is a `<div class="el el-TYPE">` that holds what it shows. The
  types are text, picture, video, audio, table, chart, code, shape, line, contents and group. A formula
  is text: Insert → Equation makes a text holding the formula on its own line, and a formula alone in its
  paragraph is no longer turned into a thing of its own when typing ends.
  The wrapper carries the thing's place, size, steps, name and the look of its box, so layouts and themes
  place and style wrappers only. A title is a text thing that starts with a heading, and a quote is text
  in the Quote style. Links, citations, cross references and maths in a line stay inline. The tool's
  editor, reader, server and converters handle format 2.0 only, and `./slide validate` reports a bare
  thing on a slide as an error that names the migration.
- A slide's folder is its id and never moves: `slides/<topic>/<id>/slide.html`. A slide's name is
  `data-name` on its `<section>` and is what the library, search, Reuse, the outline, cross references and
  history show. A slide without a name shows its first heading, else its first words, else its layout's
  name, and nothing is written. Search also finds ids. A copy records the slide it came from in
  `data-copy-of`, which Used in reads. The addresses `?slide=` take an id, or `topic/id`.
- The migration keeps what a folder's words said: a slide with no heading gets its old folder's words as its
  name. It lists what it cannot move on its own, such as a text box that 2.0 would draw differently, and
  migrates a library whole or not at all unless `--allow-listed` is given. It also rewrites a library's
  own theme and layout CSS where that is mechanical and lists the rest with file and line. On the tool's
  examples every slide is drawn the same before and after, compared pixel by pixel.
- A long slide name wraps over the slide, up to three lines, growing upward; Header and the id stay on the
  line next to the slide.
- Several things put into one layout column with Arrange → Put in the layout's area sit one after another
  in it, each still its own thing, as one undo step. Before, they were wrapped in a plain `<div>` that
  format 2.0 refuses.
- Export to PowerPoint writes each table row's own height, where it used to share the table's height out
  evenly. The slide's name goes through the exports: in PowerPoint a slide without a visible heading gets
  its name as a title placed above the slide. In Beamer a slide with a visible heading gets it as the
  frame title, and a slide without one gets its name in the PDF's bookmarks only. An import writes the
  name from the file's slide title.
- A text style changes only how that text looks. A slide is a title slide by its layout alone: before, a
  slide whose first text began with a Title line was drawn as a title slide, so choosing Title changed the
  background, hid the footer and logo and moved the text. A slide of one's own that looked like a title
  slide only for that reason is now plain until it is given the Title layout.
- Text style offers every style while typing in a table cell, and only that cell's row grows.
- Continue on a new slide makes a new slide with its own id, no longer marked as a copy of the first.
- The slide's right-click menu starts with Insert, then a line, then the rest.
- A new slide, a copy and a presentation's title slide are written in format 2.0, in the folder of their id.
- Typing in a text works on one thing: paragraphs, headings, quotes and lists are typed as one text, Enter
  makes the next paragraph or point, and Bullets and Numbering act on the paragraphs at the cursor. A
  table's cell works the same way, and pasted paragraphs and lists come in as one text.
- The row and menus follow the selection's type and the things it sits in. Typing in a table cell adds
  the table's tools in one Table menu, a member of a group gets Group (Ungroup, Fit text), and Select
  matching → Same kind means the type.
- For developers: the tool's own Python is in `app/backend/` (the model, the server, the command line),
  with one file per command in `app/backend/commands/` and one per route area in `app/backend/routes/`.
  The commands, flags and web addresses are the same. Every check, `fixture.py` and `suite.py` are in
  `tests/`, and `scripts/` holds the developer's helpers (`bench`, `migrate.py`, `parity.py`,
  `find-break.py` and others). `./slide bench` and `./slide migrate` run from a checkout only.
- For developers: the editor's tools are defined one file per type in `app/editor/tools/`; the row, menus
  and right-click menus only say where each shows, and `tools-check` fails when one defines a tool again.
- For developers: six check runs can go at once on a machine (`SLIDE_DECK_SLOTS`, default 6, each with 2
  workers at the lowest priority), and `./slide bench` takes every slot. `./slide bench` gives each
  version its slides in the format that version reads, so a comparison with 0.4.0 measures each on its
  own files and says that the change includes the wrappers' cost.

### Added
- Preferences has a button beside its title, Open settings.json…, that opens your preferences file in your computer's editor for it; its tooltip shows where the file is.
- Cite a reference lists your references under its field, the one cited last first, and shows a card before anything is cited: paste a DOI, link or BibTeX and it is looked up by itself, with one button, Add and cite. The Page field appears once a reference is chosen.
- Tools → Manage references…: every reference with the slides that cite it, Edit entry, Delete (it names the slides first), and Open references.bib….
- Preferences → Keys shows one mode at a time: Editor (with the menu bar's keys), Slide list, Library, Presenter and Read, opened on the page you are on. The search goes through every mode and says which mode each hit is in. Each mode has Reset this mode, and Reset all keys resets them all.
- One key inserts in the editor when no text is being typed: T text box, R rectangle, O ellipse, L line, A arrow, I picture, Shift+T table, C code, M equation. The Insert menu shows them and Preferences → Keys changes them.
- Sharing in a meeting: the windows are titled Audience View and Presenter View with the presentation's name, and the presenter view says which one to share and brings it to the front.
- Ending a presentation goes straight back to where it was started from, with no dialog: a small message, closed with × or Esc, says how long it ran and offers Resume from the slide it stopped on, the clock going on.
- The audience sees a stroke, arrow, box or circle as it is drawn, not only when it is finished.
- Q asks before it ends the presentation, where only the presenter sees it: Stop presenting (Q, or Enter) or Cancel (Esc). The End button ends at once. Esc with nothing to close does nothing, and no longer says so.
- Fixed: closing the audience's window with the Audience button also ended a presentation started from the editor.
- A Redo button beside Undo in the pen's tools when presenting; each is greyed when there is nothing to do.
- The pen's tools are larger, for a finger, when presenting.
- Code is typed on the slide: a second click, a double click, Enter, F2 or a letter types in a code block, coloured as you type. Before, its words could only be changed in the Code view.
- Fixed: a code block just inserted was not selected.
- Presenting keys as in PowerPoint, Google Slides and Keynote: ↓ and Enter are next too, ↑ and Backspace previous, Home and End the first and last slide. The sections moved to Shift+↓ and Shift+↑, and taking away all of a slide's marks is Delete only.
- A slide's number and Enter goes to that slide wherever the keyboard is: also after a click on the slide in the presenter view, in the audience's window and in an exported file being presented.
- The name over the slide in the editor shows the slide's heading in grey until it has a name of its own, and follows it; Untitled only shows for a slide with no words.
- Fixed: selected text could not be seen on a slide whose background is the theme's accent, as LiU's title and section slides. It is white on dark blue, or dark on white where the background is dark, also when presenting, in Read and in exported files.
- A code block's box is the card one sees, as wide as its longest line, starting where the text does; a long line scrolls inside it, and the empty first line is gone.
- Presenting started from the library page ends back there, with the same message and Resume, no longer in Read.
- Presenting from the library page reaches the audience's window: it opened, but did not follow the slides.
- Numbered markers while presenting (N, no longer a key for the next slide): each press on the slide places the next number, and a drag gives it an arrow to what it points at.
- The eraser takes a stroke only where it passes over the line, no longer when it is inside a curve.
- Esc closes the help in a shown presentation again.
- In a presentation shown in one window the pen's bar is folded to a small button in the corner until it is pressed, and fades out while a stroke is drawn.
- In the presenter view's filmstrip a slide you have drawn on has a small pen badge until its marks are gone.
- A picture as the slide's background (Background panel): from the computer, the library or the clipboard; it fills the slide or shows whole, and can be darkened or lightened so that text on it is easy to read. PowerPoint and Beamer exports keep it.
- Feedback, at the top right of the editor: a new issue on GitLab in a new tab, begun for you with the version and its commit, the browser, the system and the window's size, and nothing from your slides.
- A package built by CI says which commit it was made from in Send feedback.
- Size in the layout is two short rows, Width and Height with Fit, Fill and Fixed side by side, and stays open while you set both.
- Insert a table: a tidier grid that grows as you go past its edge (to 20 × 20), its size said in short above it; a drag picks the size too.
- A table's box is the table: as wide as it needs, starting where the text does (it was as wide as the slide, the table in its middle); a width you set is filled.
- The pen's tools have a row of their own under the slide in the presenter view, always in sight, never over the slide.
- A press on a colour takes the pen, when no tool that draws is in hand.
- The pen has one button for the stroke, a wave in its colour, width and type. Its popup has a preview, a slider for any width, the line types, every colour and, behind a plus, one you mix yourself, and stays open while you try them; red, blue and black are on the bar. The bar is always one row; what does not fit is behind a button with three dots.
- Fixed: a text box whose text was deleted while typing shrank until it could not be clicked. It keeps a line's height and shows the greyed Click to add text.
- Fixed: drawing with a finger on a touch screen also changed slide.
- Holding Shift with the pen draws a straight segment from where Shift went down, exactly level or upright when nearly so; letting go of Shift goes on freehand from its end. When presenting and in the Comments panel.
- `./slide migrate`: brings a 0.4 library to format 2.0 (see above), with `--dry-run`, `--library DIR` and
  single slides by path. A slide restored from History from before the migration comes back in the old
  form, and `./slide migrate` on that slide brings it to 2.0. The command stays through 0.5 and is removed
  in the release after it.
- `./slide move SLIDE TOPIC` moves a slide to another topic, and `./slide rename SLIDE "Name"` gives it its
  name (an empty name goes back to its heading). Neither changes its folder or any presentation.
- The slide's name in a row directly above the slide, with the Header button on the left and the id small
  and grey on the right. A click edits the name in place, a slide without a name shows a grey "Untitled",
  and Ctrl+Z takes a change back. The row is not shown on a phone. The library card's Rename edits the same
  name.
- Custom slide size (File → Slide size…): a width and height of one's own, such as 1080 by 1920, written
  `"size": "1080x1920"` in the presentation. Each side may be 96 to 5376 px and the longer side at most four
  times the shorter; portrait is allowed. PowerPoint exports it as the slide's size, Beamer takes the
  nearest aspect ratio and sets the paper size to the exact proportions, and an import keeps a file's own
  size. The dialog's names and descriptions line up in two columns.
- One warning for every permanent delete: a slide, a theme, a layout or a font. It shows the picture and
  name, lists every other presentation or slide that would lose it with a link to each, and says what
  happens. Its red button is "Delete everywhere" when something else uses it and "Delete" when nothing
  does. Enter never presses it: Cancel has the focus, and a click or Space presses the red button. It
  replaces the separate questions the editor, the library page, the Themes panel, the Layout panel and the
  Fonts window asked before.
- A Blank layout, last in every layout list: no areas, no title and no placeholders, so everything on it
  is placed by hand. Applying it to a slide in the editor keeps each thing where it is drawn and takes the
  empty "Click to add…" places away; text may grow a little where its old layout set a smaller size.
- Double-click on a resize handle fits the thing to its content: left and right fit the width, top and
  bottom the height, a corner both. A picture or video takes its own proportions. Double-click on the
  rotation handle turns the thing straight. Each is one undo step. A shape, line, table, chart, group or
  turned thing is left as it is.

### Removed
- The layouts Video, Picture filling the slide, Picture over everything, Big picture short list and Number tiles. A picture that fills the slide is its background now, in the Background panel. The tool does not read the old names: a slide of your own that uses one is drawn as Plain until you choose a layout for it.

### Security
- A slide no longer runs code. A slide file can come from someone else (a shared library, an imported
  presentation, pasted HTML), and until now a `<script>` in it ran with the tool's own rights. Before a
  slide is drawn or exported, the tool takes out `script`, `iframe`, `object` and `embed`, every `on…=`
  handler, and `javascript:` addresses. The file itself is left as it is: the editor says once that the
  slide holds a script it does not run, and the Code view shows it so it can be deleted. `./slide
  validate` reports each as an error. The tool's own video player and live slide links work as before.
- The presenting windows take messages only from the tool's own pages and windows, so another web page
  open in the browser cannot steer a presentation.

### Fixed
- What is typed right after Ctrl+M, or after the Ctrl+Enter that makes a new slide, is the new slide's title. It was lost while the slide before it was being saved.
- A save or any other request that gets no answer says "slide-deck does not answer. Is it still running?" instead of the browser's own error.
- Exports to PowerPoint and Beamer put each thing in the area the slide draws it in, also where one area continues in another.
- A cropped picture keeps the proportions of the part shown in Firefox.
- Dragging between columns: the outline stands in the column the pointer is over and where the thing will land, a thing alone in its column can be let go there, and in linked columns nothing lands on top of another or leaves a hole.
- The Manual and Auto buttons no longer cover the thing right under the selected one: they stand inside its bottom edge then, at the right end of a low thing, and are away while its text is typed in.
- The outline that shows where Auto would put a thing appears once the pointer moves onto the Auto button, not when the button turns up under it after a drop.
- A shape or line being resized is drawn at its new size during the drag: a rounded rectangle's corners
  no longer bulge and its outline no longer thickens until it is let go.

Found while the tool's checks and their slides were moved to format 2.0.
- A selected title takes typing again: a letter, Enter, Ctrl+B, Edit text and a click after its end all
  work, and a letter typed with a title chosen types over it.
- New slides are written in format 2.0, every starter's thing in its wrapper.
- A shape or line put into the layout kept its place and lost its size, so it vanished from the slide while
  still in the file. It keeps its size now.
- The format brush no longer wipes a shape's fill and outline with a plain text's format.
- Ctrl+wheel zooms about the pointer again, at the scale the slide is drawn at.
- A colour given to a whole heading is drawn, where the heading kept the theme's colour.
- Export to PowerPoint placed a turned shape at the box around its turn, larger and off its place.
- A sound plays again in the editor, and a second click plays it again.
- Things inserted or placed by hand are no longer as wide as the slide; they take the width of what they
  hold.
- Quick insert's text box keeps the first letter typed, and Make it live is offered again for a pasted
  slide link.
- The link card's Edit and Remove work on a paragraph's link again, and a citation put in at a
  paragraph's end stays in the paragraph.
- A picture chosen for "Click to add picture" goes on the picture, not on its wrapper. A connector pointed
  at a picture attaches to the picture, and Auto → Manual no longer makes it jump bigger.
- Box size is offered again for a title in a layout's boxed place. A drag from the room above the slide
  draws the selection rectangle again, and a drag over the Auto and Manual buttons keeps its outline.
- Bold, Italic and Underline on a chosen table style every cell again.
- A comment on a heading or a picture names what the thing holds, where it said "On: Text".
- A heading in a comment or a code block that mentions areas is no longer read as the slide's title or
  content.
- Setting the history mode no longer makes a library read only.
- The name field is not drawn on a phone.

## [0.4.0] — 2026-12-09: Import & Export

0.4 "Import & Export" takes slides out to PowerPoint and Beamer and brings presentations in from them,
best effort both ways: what does not map cleanly becomes something sensible, and a list says what was
simplified. Exported PowerPoint files have been opened in PowerPoint and look right at a first look; they
are not yet checked in depth there, and not at all in Google Slides (the checks draw them with
LibreOffice). Beamer exports compile with pdflatex. The plan is `docs/PLAN-0.4.md`, what to try is
`docs/TRY-0.4.md`, and the reasons are in `docs/DECISIONS.md`.

### Added
- Export to PowerPoint and to Beamer: two more formats in Export… (the editor's and the library page's)
  and `./slide export NAME --pptx` and `--beamer`. A slide looks as it does in the tool: places, text
  with its sizes, colours and spacing, lists, tables, pictures, shapes, groups, gradients and shadows,
  equations, charts as PowerPoint's own charts, click steps and events, speaker notes, comments and the
  theme's colours and fonts. Nothing is hidden by default; "Include the speaker notes" and "Leave out
  presenter-only parts" (`--no-notes`, `--no-presenter`) make a copy to hand out, and the dialog
  remembers them. Each export says what was simplified, in the page and in a `.txt` beside the file.
- Import presentation… on the library page, beside New, and `./slide import FILE`: a PowerPoint file
  (Google Slides through its PowerPoint download) or a Beamer `.tex` with its pictures (the files
  chosen together, or their folder) becomes a presentation of ordinary slides, with a report of what
  was simplified kept beside it. A PowerPoint file keeps its own look by default, as a theme and layouts
  of the library made from its master; "Use this library's usual theme instead of the file's own look"
  (`--plain`) is the other way.
- Use the presentation's theme (Slide menu, right-click; Tools for every slide): takes a slide's own
  colours, sizes, fonts, background and master parts off, so an imported or borrowed slide looks like
  the presentation around it. One Ctrl+Z brings them back.
- Text styles: Normal text, Title, Subtitle, Heading, Subheading, Small heading, Quote and Caption,
  picked from Text style in the row, Format and the right-click menu, their look set per style in the
  theme editor (font, size, colour, bold, italic, capitals, spacing). The box in the row names the
  current style, and its list draws each style as the slide does. Picking one clears the paragraph's
  own formatting; changing the theme restyles every paragraph that uses it. A PowerPoint subtitle and a
  text box drawn exactly as the master's title come in as Subtitle and Heading; Beamer's
  `\framesubtitle`, `quote` and `\caption` go both ways.
- Fonts that come with the tool, so text looks the same on every computer and offline: Inter (the
  default theme's font now, in place of the computer's own), Carlito and Caladea (the stand-ins for
  Calibri and Cambria) and Liberation Sans, Serif and Mono (for Arial, Times New Roman and Courier New),
  all under open licences. A library's own `fonts/` folder, a Fonts window (Fonts… on the library page,
  More fonts… in the editor) and `./slide fonts get "Name"`, which fetches a font from Google Fonts only
  when asked, after showing its name, licence and size. A PowerPoint export carries Inter and a
  library's own fonts inside the file.
- One font control: the font box in the row and in Format, and an Aa button on the floating toolbar,
  give the selected words or a whole text any font, each name drawn in its own face under group
  headings, with More fonts… at the end; Choose a font… in the Themes panel does the same for the theme.
- The button that opened a menu stays pressed while the menu is open, in every menu of the app.
- Events (was Build order): what happens on a slide and when. Triggers: on a click, after the last one,
  after a time on the slide, at a cue in the speaker notes, when a thing is clicked or the pointer is
  over it (a thing's own sequence, apart from the clicks). Actions: show (with an effect), hide, highlight
  and go to a slide, each for everyone or only in the Presenter view. PowerPoint's click effects and triggers
  come in as events and go back out.
- Audio on a slide (Insert → Audio…, or a sound file dropped on it), played when presenting and carried
  by the exports.
- Charts (Insert → Chart…): bars, stacked bars, lines or a pie from a small grid of numbers.
- Slide size (File → Slide size…): 16:9, 4:3, 16:10 or A4, per presentation.
- For shapes and text: formatted words in a shape, groups inside groups, gradient fills, a picture as a
  fill, shadows and soft edges, freeform shapes, a picture's own corners, text direction and columns in a
  box, line and paragraph spacing and indents, a list's own marks and first number, shrink text to fit
  (for titles too), all caps and small caps, titled blocks (Block, Alert block, Example block), a
  contents list and section bar, cross references, and a video's poster picture.
- Tables: a cell is typed in as a text box is (Enter a paragraph, Shift+Enter a line break, bullets and
  numbering, Tab and the arrows between cells, Ctrl+A twice for all cells), a spreadsheet range pasted
  into a cell fills the cells from there, and Table look and Border sides are in the row.
- `./slide check`: a `beamer-compile` check compiles an exported talk when pdflatex is there, and
  `--affected` now picks only the checks that read the changed code (a docs-only change runs two or
  three checks where it ran 116).

### Changed
- Export has one place: PowerPoint and Beamer are formats of Export…, and a whole presentation is
  imported from the library page.
- A slide's formatting has four levels, the nearer winning whatever the selector: what is set on the
  element, its text style, the theme, the tool's defaults. They are CSS cascade layers (`vendor, app,
  theme, styles, manual`), so a theme's own CSS no longer beats a slide's own settings. A library's
  `theme.css` is read into its layer as it is; no file changes.
- The default themes draw in Inter. Headings are a little heavier (Inter's bold) than the computer's own
  font drew them, and the tutorial's theme draws in Carlito where Calibri is missing.
- As fast as 0.3 and heavier, measured by `./slide bench` against 0.3.0 (Chromium, one computer, 16 cores,
  load about 4 during the run; all numbers in `docs/BENCH-RESULTS.md`). Opening, presenting, typing and
  searching are the same. The tool's own files are 10.7 MB where they were 6.8 MB (the converters, and
  2.6 MB of fonts). A default-theme talk carries Inter: a page's first visit downloads about 250 kB more
  in Read and 480 kB more in the editor, and a one-file export is about 0.4 MB larger. Making an export of
  300 slides takes 253 ms where it took 211 ms.
- A copy of a slide or presentation is a copy-on-write clone where the disk can make one, so it takes no
  room until it changes; pictures an import or an export meets twice are stored once.
- A list mark's colour has one way: `--mark`, the theme's accent without it.

### Fixed
- A slide's events list no longer shows as text on the slide.
- Ending typing in a table's cell without a change saves no undo step, and a slide's small picture no
  longer shows the cell highlight.
- A drag across a table's cells in Firefox selects them.

## [0.3.0] — 2026-12-08: Cleanup & Docs

0.3 "Cleanup & Docs" adds no new features: it puts the code, the repository and the docs in order and
makes the tool lighter to load, with every command defined once and the docs made from the code. The
plan is ROADMAP.md's section 0.3 and `docs/PLAN-0.3.md`; the reasons are in `docs/DECISIONS.md`.

### Added
- A docs site made from the code by CI, on GitLab Pages under `/docs/`: Install (where README's install
  steps moved), Tools (every tool, with search), Quick reference (each page's keys and the settings) and
  Coming from PowerPoint or Google Slides (`scripts/docs-dump.py`, then `scripts/docs-site.py`).
- Send feedback: Help → Send feedback… in the editor, View → Send feedback… on the library page and
  "Something wrong or missing?" on each docs page open a new GitLab issue with the version, browser and
  page filled in (`app/core/feedback.js`).
- `./slide tools --json` prints every tool of the editor: its name, tip, keys, icon, every place it shows
  and its PowerPoint and Google Slides words. Search the menus and Preferences → Keys find a tool by
  those words too ("format painter" finds Copy format) and say which word matched.
- `./slide bench`: how fast and how light the tool is, measured in about a minute on libraries the
  command generates itself (1 slide, a 30-slide talk, a 300-slide talk, 1,500 slides in 50 talks):
  pages opening, keys and clicks answered, memory, download and file sizes, each number with a word
  (instant, smooth, noticeable) and the result as JSON. `--compare` with a saved result or a tag such
  as `v0.2.0` shows before and after. The method is `docs/BENCH.md`, the numbers `docs/BENCH-RESULTS.md`.
- `./slide check --quick` (the core checks in Chromium, under a minute), `--affected` (only the checks
  the files changed since main can touch) and `--browser` (every check in Chromium and Firefox).
  The checks run in parallel, never reach the internet, and a check that fails and then passes is
  reported as flaky: every check in both browsers takes about 7 minutes on 7 workers, against 54 before.
  `scripts/find-break.py` finds the commit where a check broke, always in a throw-away clone.
- `./slide examples from-library` copies the pitch and the tutorial from the configured library into the
  tool (a release step; the examples are written in the owner's library), and `to-library` the other way.
- CI makes a release from a `vX.Y.Z` tag with this file's section as its text, and refuses when the
  tag, this file and `pyproject.toml` disagree (`scripts/release-notes.py`).

### Changed
- Lighter, and no slower to open, measured by `./slide bench` against 0.2.0 on generated talks (Chromium, one
  computer, 16 cores; a change is named only when it is beyond the spread; all numbers in
  `docs/BENCH-RESULTS.md`):

  | | 0.2.0 | 0.3 | |
  |---|---:|---:|---|
  | Editor ready (30 slides) | 223 ms | 207 ms | same |
  | Read ready (live) (30 slides) | 147 ms | 137 ms | same |
  | Editor ready (300 slides) | 531 ms | 499 ms | same |
  | Presenting: next slide (30 slides) | 28 ms | 27 ms | same |
  | Library page: a letter in the search to the list drawn (1,500 slides) | 140 ms | 142 ms | same |
  | Editor: memory (30 slides) | 7.1 MB | 5.1 MB | 39 % lighter |
  | Editor: code downloaded on a first visit (30 slides) | 3,334 kB | 2,403 kB | 39 % lighter |
  | The exported file (30 slides) | 2.8 MB | 2.0 MB | 39 % lighter |
  | On disk: the tool's own files | 7.9 MB | 6.8 MB | 15 % lighter |
- Pages load less. The code highlighter holds only the 29 languages it guesses among (920 kB → 137 kB);
  the others are fetched when a code block names one, and an export holds the ones its slides use.
  Pictures in Read, Present and the editor load as their slide comes near. The pitch's pictures are
  lossless WebP (5.8 MB → 3.0 MB, the same pixels): Read on the pitch went from 5198 kB to 1137 kB. The
  editor fetches the Layout panel, the theme editor, the chat and the Layers panel when first opened
  (171 kB and four requests fewer at the start).
- Without slide pictures, the library page's search shows found slides as their words until they have
  been in view a moment (a letter on 1,500 slides took 4.2 s, now 131 ms).
- Preferences → "Size of bars and panels" (`ui.scale`) now also scales the editor's menus, popups and
  side panels, not only its bars.
- Every menu and popup has one look (radius, shadow, padding, the accent on hover), from one set of
  `--menu-*` colours and sizes in `app/core/chrome.css`; the menu bar and right-click menus are unchanged.
- Every tool of the editor is defined once (`app/editor/tools.js`): the menus, right-click menus, the
  row, the floating toolbar, the Format panel, the rail, the slide's edges and the Manual/Auto button all
  read it, so a tool has one name everywhere. Names made one: Paste without formatting, Change
  background…, Header and footer…, Align text vertically, Padding. The format painter in the row is
  greyed when nothing is selected, as Edit → Copy format was.
- The layout gallery under Layout ▾ uses the same tiles as the Layout panel, grouped "Built in" and
  "Your library"; in it and in the panels the arrow keys step across the groups.
- The library page's four tabs share one top bar, search box, New button, selection and action bar;
  Themes and Layouts tiles are selected like presentations (Shift, Ctrl, Ctrl+A, arrows). The Slides
  tab has a Grid as well as its List: a card per slide by topic, with its picture and where it is used.
- `./slide new` makes both: a name with a slash is a slide, a name without is a presentation (as `./new`
  did, `--from` and `--copy` kept), and says what it made. `./slide export` is `./export`, every option.
- The app's code is in `app/` (`core`, `editor`, `library`, `viewer`, `theme`, `cli`); the web addresses
  (`/core/…`, `/editor/…`) are the same, and libraries and exports store none of these paths.
- A folder opened as the library keeps its slide pictures in its own `.cache/thumbnails`. The pitch
  shows the app as it is now: 31 pictures taken again and three new slides.

### Removed
- `./new` and `./export`, with no forwarding stubs: type `./slide new` and `./slide export` instead.
- `scripts/weight.py` and `docs/WEIGHT.md`: `./slide bench` measures what they did, on fixed data.
- Older forms no longer read, only the current one: a slide as one file (`slides/<topic>/<name>.html`,
  also not as a name for a slide in an outline or a command), a presentation as one file
  (`presentations/<name>.json` with `<name>.brief.md`), a section written `"chapter"` in a presentation
  file, `<aside class="manuscript">` for the slide notes (the editor too), a presentation's `"theme":
  {"mode": "dark"}` and a theme with light and dark in one (`"dark"` palette, `"code": {"light",
  "dark"}`), `media.json` as it was before 2026-12-01, `slides/renames.json` and notes in an export kept
  under a slide's one-file path, and preferences under their names before 2026-12-01 (`keys.study.*`,
  `keys.presenter.study`, `keys.editor.study`, `font.study.size`, `keys.editor.export-as`: now unknown
  keys, listed as such in Preferences). `./slide validate` reports a one-file slide, a one-file
  presentation, "chapter" and "manuscript" as errors.
- Gone: `./slide chapter` and `--chapter` (`./slide section`, `--section`), `./slide migrate` with
  `scripts/migrate.py` and `scripts/migrate-to-library.py`, `--student` for exports (every export is that
  file) and `--open study` (`--open read`); `--handout --pdf` is an error (`--pdf` makes that PDF).
- The preference `presenter.preflight.offer` (unread), four server routes nothing called, and from the
  repository 0.2's audits and review notes and the screenshots no file showed (git keeps them).

### Fixed
- Two lines of the 0.2.0 entry below were out of date when it was released. Maths: Tab inside an
  equation's TeX field does not go back to the text (it does nothing for now); Esc folds the full editor
  back to the small popup with the equation still selected, and a second Esc lets it go. Menus: the Alt
  shortcuts the menus list (Alt+letter, Alt+/ and the others) are unchanged in 0.2.0, but every one of
  them is under review in 0.6 Your Way, since Alt is taken on many Linux desktops; Alt-free keys are
  proposed there, with the Alt keys kept as extras.
- Smart paste in Firefox left a pasted slide id, video, picture address or DOI as plain text on a slide
  with a picture.
- With several things selected, an arrow key moved only the first; it now moves every hand-placed thing
  by the same step, as one undo step. A picture copied before it had loaded now pastes centred.
  Commands that measure the slide (nudge, Fit text, Tidy up, crop) wait for its pictures to arrive.
- Read keeps the slide's id as its address: reveal.js no longer writes `#/N` over it, and a new `#id` on
  an open page is followed.
- Delete left a slide's folder behind when its picture had been drawn, or a late picture brought it back.
- Sync: a conflict resolved while git's lock was held could commit git's conflict marks. A pull or a
  resolve now refuses, saying why, when unsaved changes are in files the upstream changed, and never puts
  them in git's stash. After an error the watcher rests instead of retrying every five seconds. The
  tool's own repository is never synced.
- A presentation copied or moved between libraries left its `references.bib` behind (a move deleted
  it); it now takes its whole folder. Delete presentation no longer removes files through a linked folder.
- Preferences: typing in the Keys search, a hex field or a scheme's name was lost when the popup was
  drawn again, and a redraw just after + could stop a key being recorded.
- Smaller ones: a second theme or layout with the same long title could not be made; the save popup
  ("Saved on disk") did not close by Esc; the New slide dialog could show "null"; screen reader labels
  on the Checklist, the teleprompter and the chat's mode buttons never reached the page; the pitch
  theme's footnotes ran into its QR code.
- `./slide section <presentation>` crashed; `./slide validate` skipped slides in nested topics; the
  installed `slide-deck slide new` made a presentation.

## [0.2.0] — 2026-12-04: Editor & Library

The editor and the library page made friendly for anyone who knows PowerPoint or Google Slides, with the
features people use most there. The tour of what changed, with things to try: `docs/REVIEW-0.2.md`.

### Added
- The editor looks like PowerPoint and Google Slides: a menu bar (File, Edit, View, Insert, Format, Slide,
  Arrange, Tools, Help; Alt+letter, F10, Alt+/ searches every command), one row of tools, a side panel with
  its rail (Themes, Layout, Background, Transition, Format, Slide notes, Chat, History, Builds), and a
  status bar. Planned commands are in the menus already, marked SOON with roughly which version.
- One click selects a thing and a second click edits it, everywhere. Drag a box round several things to
  select them, move them together, line them up, spread them out or arrange them as a column or row.
- Groups: Ctrl+G and Ctrl+Shift+G, entered with a double click, moved and scaled as one.
- Smart guides while dragging: lines to everything a thing lines up with, equal gaps drawn and snapped to,
  the layout's area under it named; Ctrl held turns snapping off and Shift locks a move across or down. Arrange → Put in the layout's area places
  things in one of the layout's areas, so they follow when the layout changes.
- The layout overlay (Shift+F9, View → Layout outlines) outlines boxes, lines, places and margins.
- Themes and layouts are edited inside the editor, with the slide on show as the preview (View → Edit the
  theme, Edit this slide's layout); Esc goes back to where you were.
- Maths edited in place: equations are text. Insert → Equation puts one at the cursor while you type, or
  makes a text box holding one; the cursor reaching an equation selects it, and Tab (or a click) types its
  TeX in a field above it while it redraws, Tab again going back to the text. "On its own line" makes it a
  centred display line. Mistakes come in plain words with the last good drawing kept; quick buttons and a
  symbol search ("integral" finds `\int`). A typed `$` is just a dollar. The same in the notes.
- References: a `references.bib` in the library (and per presentation), Insert → Reference… (search, paste
  BibTeX, look up a DOI or address), citations drawn author-year or numbered, footnotes, picture credits and a
  References slide made for you; all of it offline in exports.
- Comments on a slide's things (Ctrl+Alt+M), kept in `comments.json` beside the slide and never exported;
  a comment can carry a drawing (Pen, Arrow, Box) or point at a place; "Ask Claude to do these" hands them to
  the chat with a picture of the marks.
- Build order: any thing can appear on a click (Format → Appear on a click), and the Builds panel lists the
  steps in order, reordered by dragging, On click or With previous.
- Three new layouts: Picture over everything, Big picture with a short list, Number tiles.
- Headers and footers in three layers (theme, presentation, slide), edited by clicking them or with Edit
  header and Edit footer by the slide.
- Slides made and edited on their own, without a presentation (Slides tab → New slide…), with "Add to a
  presentation…" in their side bar.
- "Used in N" in the status bar opens every place a slide is shown and its likely copies, with "Show this
  slide there instead".
- Ctrl+Z stops at the start of this session with a note; Edit → Undo older version steps back through the
  slide's saved versions, one at a time.
- Smart paste: a pasted YouTube address becomes a video, a picture's address the picture, a DOI a
  citation, a slide id a link to that slide (Ctrl+Z or "Keep as link" undoes it; Ctrl+Shift+V pastes plain).
- Live slide links: another slide or a whole presentation shown live inside a slide (Insert → Another
  slide, live…).
- Help as coach marks on every page: ? or F1 dims the page and labels its areas a few at a time; typing
  searches the keys.
- The library page: tabs for Presentations, Slides, Layouts and Themes; a Start a new presentation strip;
  presentations as a grid of their first slides (or a list), sorted by Last opened; search finds
  presentations first; pictures in the Layouts and Themes lists; dialogs in the page instead of pop-ups.
- A README in each module folder, and a check that every preference and key the code reads is documented.
- docs/DESIGN.md: the design principles in one place.
- One colour picker for everything that takes a colour: Default, No fill, the theme's colours (which
  follow a change of theme), the presentation's own colours with a picker in the page, and a grid.
  Table cells take a fill and borders. In the format, highlights in a theme colour (`mark-<role>`) and
  four more text colour classes (`tone-text`, `tone-heading`, `tone-background`, `tone-panel`).
- Every text box, and the slide's heading, can have a fill, a border (colour, weight, dash: solid,
  dashed, dotted or double), rounded corners and padding. One set of buttons everywhere: a paint
  bucket for every fill, a pencil for every border or line colour, then weight and dash with
  previews; table cells gained border weight and dash. In the format, a heading carries
  `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius` and `data-pad` itself, and a
  text box the border and corners too.
- A Layers panel in the rail (Arrange → Layers…), as PowerPoint's Selection pane: the slide's things
  front to back in three parts (in front, the layout, behind), groups nested. Click a row to select,
  drag it or press Ctrl+↑ ↓ to reorder within the layering rule, double-click or F2 to rename, and per
  row hide it on the slide, hide it while editing only (nothing saved), or lock it so clicks pass
  through to what is behind. In the format: `data-name`, `data-hidden` and `data-locked` on any thing.
- Tidy up (Arrange and right-click) turns roughly placed things into a neat row, column or grid with
  even gaps; evenly spaced things get a handle in each gap that changes every gap at once.
- Select matching (right-click and Edit): same fill, outline, text style or kind on this slide.
- Red distances while placing by hand, as Figma's: to the nearest thing, the shape it lies on or the
  slide's edge, while dragging, after a nudge, pointing at another thing, or holding Ctrl.
- Right-click menus in the menu bar's look on every surface: the slide's background (Change background…,
  Layout, Theme, Transition, Hide slide, Edit header and footer…), each kind of thing (its own entries,
  Arrange, Placement, Select matching), and typing (Paste without formatting, Bold, Text colour).
  Shift+right-click gives the browser's own menu, with spelling.
- The Layout panel in two parts: choosing a layout (search, compact tiles, the slide drawn in a layout while
  you point at it) and this slide's own copy (areas dragged or split on the slide, Reset, Save as new
  layout…, Overwrite a layout…, Use these changes on other slides…). The Themes panel chooses and edits
  themes the same way; built-in themes and layouts are copied before they are changed, and a change of
  theme is drawn in place without a reload. The library page's Themes and Layouts tabs use the same tiles.
- Header and Footer at the slide's edges, each with a pen (edit it) and an eye (hide or show it on this
  slide, one Ctrl+Z).
- The format painter (the brush, Ctrl+Alt+C and Ctrl+Alt+Shift+V), carrying text formats and a box's or
  shape's look.
- Tables as PowerPoint's: cells selected by dragging, merged and split, column widths dragged; a new
  table sized on a grid.
- 17 more shapes, with pictures in the menus; words on lines and arrows; rotation, flipping and crop.
- Layout areas written in each slide's file, linked areas (a list running on into the next column) and
  the layout editor on a test slide; a thing that runs over its area is marked red with Fit text or
  Continue on a new slide.
- Sections fold in the slide list and a new section asks where it ends; a click between two slides puts an
  insertion line there for Paste or New slide.
- Find next and Replace one; Ctrl+P prints (the Export dialog as Print).
- Text pasted from Word, Google Docs or a web page keeps its bold, lists and tables and goes into the
  layout.
- Each thing on a slide is one layer and the layout one more; new things go on top.
- History is a panel on the rail, with this slide's versions shown in its place.
- Dragging: Shift keeps a drag straight, Ctrl stops snapping, a drag never changes whether a thing is
  placed by hand or by the layout, and Tab while dragging switches it (several things dragged into the
  layout land in it together).
- New slide appears at once (about 100 ms from Ctrl+M); Ctrl+wheel and a trackpad pinch step through the
  zoom box's stops about the pointer.
- A slide server older than the page says so on the library page and in the editor ("restart it").

### Changed
- A new slide's folder takes its name from its heading once you leave it.
- Picture left and Picture right put the heading at the top of its half.
- Text boxes grow and shrink with their text (Fixed and Shrink are the other choices); a list or text box
  is typed in as one, as in PowerPoint.
- The Code view sits under the slide (View → Code, or right-click → Show code), apart from the chat.
- New presentations start in Generic light and ask for a title, then show the themes.
- Esc steps back one layer at a time and never throws work away.
- The Version history moved to Ctrl+Alt+Shift+H.
- Three kinds of notes, three names on screen: Lecture notes are now **Slide notes** (the text readers get
  with each slide), Speaker notes stay Speaker notes, and a reader's own notes in Read are **Your notes**
  (was My notes). The file is unchanged: slide notes are still `<aside class="lecture-notes">`.
- A click outside the selection lets it go, the room around the slide included, and a click on another
  thing while typing selects it at once.
- Move up and Move down in the slide list, Builds and Layers are Ctrl+↑ ↓ (Alt is taken on many Linux
  desktops; Alt+↑ ↓ still works where it reaches the page).
- The Header and Footer edge buttons are 44 px by touch.

### Fixed
- The carousel check waited for a swipe before the strip was at rest (a race seen on busy machines).
- The first letter typed in Slides from the library is drawn within a frame again on a large library
  (the search warms up while the dialog is idle).
- Bold and links inside coloured words keep that colour (they turned the theme's bold or link colour).
- In Two columns, several rows under a heading follow one another from the top instead of leaving a gap.
- The small TeX popups show the whole TeX, wrapped over lines when long.
- A placeholder clicked straight from typing keeps its first letter; Ctrl+D and Ctrl+V in the slide list
  work after a new slide has been named from its heading.
- The pitch's Reuse slides picture shows the tool's own slides.
- In Firefox, pasting twice with the pointer on the original puts the copy a step away instead of 1 px off
  and nearly hiding the original.
- Ctrl+Z after choosing a layout takes back the layout, not an older change to the slide list.
- In Firefox, Ctrl+C, Ctrl+X and Ctrl+V of slides in the slide list work after typing on a slide.
- In Firefox, Edit → Paste and Paste as plain text paste.
- Present's ▾ sits against Present with no 1 px seam.

## [0.1.0] — 2026-12-02: The Foundation

### Added
- Pictures of slides (the library page, `./slide shot`, an export's filmstrip, the PDF) are drawn with a Chrome,
  Chromium or Edge already installed. Only when there is none do `./install`, `slide-deck install` and the
  first run's welcome offer a private Chromium (about 150 MB), once; `--chromium` and `--no-chromium` answer
  without asking. Firefox is not used.
- The Teleprompter shows a cue at every press: `[step]` a quiet "▸ click", apart from `[next]`'s "→ next slide";
  `./slide check` notes slides with more steps than cues.
- A PDF backup with every export: `<name>.pdf` of the slides only, beside the HTML copy (Advanced turns it off).
- `./slide shot --final`: a slide with every step (fragment) shown, none caught half faded in.
- An exported file served on the web (GitLab Pages) draws its filmstrip's slides live, near the slide on show.
- The presenter view: the Checklist opens from its button at the top right (no card pops up); "Present without an
  audience window", remembered; an Audience button opens or closes that window and says where it is.
- Read is a carousel: swipe sideways from slide to slide (each slide's page one item); the slide stays at the top
  while the text scrolls; F shows the slide alone, full screen. A swipe anywhere on the card turns it (notes and
  margins too), and each card is one slide with every step shown (steps matter only when presenting).
  The card moves as one piece: the slide coming in sits exactly where it stays, with no jump and no
  transition once it is there. Let go, it reaches its place in about 0.1 to 0.2 s (it took 0.15 to
  0.8 s), starting at the finger's own speed.
- The overview works as a slide sorter: each section's slides wrap into a grid, ↑ ↓ go to the slide
  above or below on screen, Home and End to the first and last slide, a click marks a slide and a
  double click opens it, and the slide on show is marked apart ("now"). In both overviews.
- The presenter view's Pen tools are over the slide on show, along its bottom edge: shown when the mouse
  is over the slide or a tool is in hand, out of sight otherwise; a faint pen opens them on a touch
  screen. The bottom bar no longer holds them.
- An exported file's filmstrip shows small pictures of its slides (240×135, WebP), drawn into the file
  by `./export` with Chromium as the audience sees them (about 4% of the pitch's file); without
  Chromium, or with `--no-thumbs`, the titles. The Pages copy has them too.
- Links to one slide by its id (`#formal-note`): the whole presentation opens at that slide, in Read or Present,
  live or exported; Read keeps the address on the slide; *Copy link to this slide*; `meta.public_url`.
- A hidden slide clicked in the Presenter view's filmstrip is shown to the audience on demand, and stays hidden.
- Show or hide slides and whole sections for one run from the Presenter view (the filmstrip's eyes, the
  sections' hide and stop after, H for the slide on show, Reset), the file unchanged; also in an exported file.
- Several libraries: the library page's Libraries panel shows another library beside the open one (your others,
  or the tool's own examples); presentations with their slides, slides, themes and layouts are copied or moved
  between them, with fresh ids where they clash and a commit in each library. The examples are read only in an
  installed package and an editable library in a clone.
- The first run: the library page welcomes a newcomer and makes their library (`~/slides` proposed, a git
  repository when git is there, with the pitch and the tutorial).
- Read's text is 18 px on screen by default, a preference (Read text size); paper keeps 17 px.
- A Python package for Linux, macOS and Windows: `uvx`/`uv tool install`/`pipx install`, one command `slide-deck`
  (run, new, slide, export, validate, install, uninstall); reveal.js and KaTeX fetched once on first run.
- The pitch comes with the tool as its first example (`presentations/pitch/`, `slides/pitch/`), next to the
  tutorial: *Make each slide once*, a talk that can stop after about 1, 3 or 5 minutes, slides for teachers,
  researchers, developers and students hidden until wanted, and an optional how-to section. Its theme, `pitch`
  (Generic light with a QR code to the talk in every slide's corner), comes with the tool. An empty library's
  "Start with the examples" copies both in.
- A slide is a folder (`slides/<topic>/<name>/slide.html` with its own files beside it) and has an id of two
  plain words on its `<section>`; presentations name slides by id, so folders move freely. `./slide migrate`.
- Each slide keeps a picture of its own (`thumbnail.png`, not in git), drawn after saves and in the background.
- Shapes, lines and tables, and an Insert menu with every kind; shapes are drawn from their `data-` settings
  on every page, the export and `./slide shot`.
- The Teleprompter keeps its pace, with a steady mode; the text is brightest at the reading line and fades towards the edges.
- A Claude skill comes with the tool (`plugin/`), installable from the repository, with a guide to making a
  talk engaging (`references/presenting.md`).
- The Checklist before a presentation, in the presenter view.
- Every page works at every size, from a phone to an ultrawide screen; 44 px controls on any touch screen.
- Read (was Study mode) can follow the lecture while it is presented from the tool.
- `two-col top`: both columns from the top.
- The History panel: the library's upstream, its status, its versions (the tool's marked "auto"), restoring,
  and syncing by itself once an upstream is set.
- Automatic or Manual history (Preferences → History).
- Recent steps (Ctrl+Z) kept across reloads, as diffs.
- Large pictures are offered a smaller copy; "Shrink picture…".
- Preferences → About shows the version.
- `[next]` in speaker notes: a quiet "→ next slide" cue, and the Teleprompter holds there until the slide changes; `[step]`: where a slide's next item is spoken.
- The Teleprompter's pause is a thin line that fills while the scroll stands still; an optional cue of where the pace is (Line or Word), off by default.
- A folder per presentation, with an id (`./slide migrate --presentations`).
- Export is one button (also Ctrl+Alt+E, Present ▾'s Export…, the library row and the Checklist) that opens one
  dialog, filled with the last settings, so Enter repeats an export: where, Include my speaker notes, Shrink
  embedded pictures, HTML or PDF. One copy is kept in the presentation's folder; Open, Show in folder, Copy path.
- The Pen in the presenter view: Ctrl+Z and Ctrl+Y undo and redo its marks step by step; clearing is one step.
- The format written down: format/SPEC.md, JSON Schemas, a validator (`./slide validate`), examples.

### Changed
- The version history: one commit per visit to a slide, made by the server when the visit ends; never amended.
  The tool's commits are `auto <kind>/<id>: <action>` with the readable part in the body and the trailer
  `Slide-Deck: auto`.
- Renamed on screen: Lecture notes (`<aside class="lecture-notes">`), Presenter view, Presentation, Section
  (the file's key `"section"`), the Pen, Checklist. The old names are still read.
- Study mode is now Read: the *Read | Present* switch, `?read` (`?study` still works), the keys `read.*`,
  the preference Read text size.
- Slide ids are drawn from about a million word pairs.
- The presenter view's preview changes slides at once (the audience keeps its transitions).
- A newcomer's default library is `~/slides`; existing setups keep theirs.
- `./run --help`, `./slide --help` and `./export`'s notes name today's keys and words.
- The editor bar's Present ▾ opens a menu under its button, ending at its right edge, keys muted at the right.

### Fixed
- Without a browser to draw pictures (an installed package, issue #1) the pages ask for none: the library page
  shows slides live, a stray request is answered 410, and a picture being drawn is asked for again with growing
  pauses, ten times at most. A favicon.
- An installed package with no library set shows its examples read only, keeps what it makes for them in the
  user's data folder, and offers to make a library; it no longer serves its own site-packages folder as one.
- Black and white screens (B . W , and their buttons) in the Presenter view, its preview, the audience's
  window and an exported file: W brings the slide back, and B and W switch the colour (issue #2).
- Layouts made in the layout editor place things where their slots say, alike in the viewer, the editor and an
  export, and are named by their label (they placed things oddly and showed the file name).
- Saving a slide with no change leaves its file as it was: the editor split a shape's label over lines, which
  was drawn as a stray space.
- `./slide shot --final` draws a picture placed full-slide as a step at its full size.
- `./slide check` counts things revealed together (one `data-fragment-index`) as one step.
- The overview's slide numbers and "now" mark show over full-bleed pictures.
- Stepping through a slide's items no longer sends the presenter view's notes (and the Teleprompter) back to the top.
- A Pen stroke begun while the presenter view's preview was still changing slide was lost.
- The editor did not draw a shape written by hand with only its settings (and its picture in the slide list was blank).
- A slide without a heading was titled by its id in the contents of Read (was Study mode); now by its first text, else its layout.
- `./slide shot` drew the next slide for any slide after a hidden one.
- The tutorial and the pitch that come with the tool use today's names and keys.
- What Claude changes (Direct turns, Undo, accepted suggestions), and changes made outside the tool (a git pull,
  a terminal), show in the open editor at once: slides take their new text, the outline is drawn again in place.
  A slide with unsaved edits of your own keeps them, and the editor says so. (It looked for the old
  `presentations/<name>.json` and otherwise needed a reload.)
- "+ Slide" made the new slide inside the current slide's folder.
- A slide without a heading was titled "slide" in the Handout focus, the viewer and Read (was Study mode).
- A slide made a moment before a presentation named it showed as missing.
- On Windows: git's output read as UTF-8, paths written with "/", exports to another drive.
- `./slide migrate --indent` committed even with `--dry-run`.

### Removed
- "For students" and "for me" exports: one kind, with an Include my speaker notes checkbox.
- Thumbnails in git (`./slide migrate --thumbnails` takes committed ones out).
- The reading view of Read (was Study mode), the whole presentation as one scrolling page: Print and Print
  with my notes print it, and the overview and the search scan it.
