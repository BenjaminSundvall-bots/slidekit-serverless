# Editing a slide

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

On the editor page the slide in the middle can be changed with the mouse and the keyboard,
and every change is saved by itself into that slide's own file, as in PowerPoint and Google
Slides: about a second after the last change, and always when you go to another slide, switch
to the Slide notes focus, hide the tab or leave the page. There is no question when you change
slides. Ctrl+S saves at once.

**The save status** beside the presentation's title is two small pictures, always there and always
in the same two places, so that editing never feels uncertain: a **disk** for this computer and a
**cloud** for the remote the library syncs with. Each has one badge at its lower right. On the
disk a green check says saved, a grey dot that a save waits or runs, and a red exclamation mark
that a save could not be made, with **Retry** beside it. On the cloud a green check says sent, a
grey dot not sent yet (with the number of versions that wait, when any do), and an orange
exclamation mark that syncing is in trouble while saving still works. A library with no remote
set up has the cloud faint and without a badge. Nothing in it moves. Hover says both in one line
("Saved 14:02 · 1 version to send"), and a click shows the two times, whether this visit's
changes are a version yet, **Version history** and, with a remote, **Sync now**. Saving by
itself, there is no Save button in the bar; a screen reader still gets the words ("Saved on disk
just now · version 14:02").

![The save indicator, and what a click on it shows](../screenshots/save-indicator.png)

Text typed in
place is saved the same way, after a second's pause, with the typing going on and the cursor where it was. A change made
to the file outside the editor meanwhile (a text editor, git, another window) is never written
over: the editor asks, as before. `"editor.autosave": false` in the preferences brings back
saving only when asked, with the Save, Discard or Cancel question. A presentation that is only being shown is not edited in place:
**E** or the pencil in its control bar opens the editor page on the slide on screen. An
exported file and a PDF have no editor.

![The editor with a picture selected](../screenshots/editor.png)

**Choosing, moving and typing** work as in PowerPoint. A press on a box and a drag moves it (a
few pixels first, so a click never nudges it), and keeps how it is placed: a box the layout places
(**Auto**) moves between the layout's places, a box placed by hand (**Manual**) moves freely. Tab
pressed during a drag switches between the two, live, and the drop keeps it; Ctrl+Shift+A and the
Manual and Auto buttons under the selection switch it without a drag. Shift held in a drag locks it
across or down, and Alt shows the distances to its neighbours. A click chooses a box; a second click, or a double click, types in it with the
cursor where you clicked, and a drag then chooses words. The frame's edge (the move cursor) moves
the box even while you type in it. Esc ends the typing with the box still chosen, so the arrow keys
nudge it (Shift: 10 px). A placeholder ("Click to add text") types on the first click, and a letter
typed with a box chosen types over it.

**Insert**, first in the row of tools, holds every kind of thing a slide can have, as PowerPoint's
Insert tab does: Text box, Picture, Shape, Line or arrow, Table, Equation and Code as buttons when
there is room, and its ▾ for everything, Video, Chart…, Quote, Link and a new slide too.

- **Shapes** (rectangle, rounded rectangle, ellipse, triangle, right triangle, diamond,
  parallelogram, trapezoid, pentagon, hexagon, octagon, star, six-pointed star, plus, heart, block
  arrows right, left, up, down and both ways, chevron, pointed box, callout; each with its picture,
  in two columns) and **lines
  and arrows** (line, arrow, double arrow, elbow arrow): choose one, then drag on the slide to
  draw it (a line is drawn from where you press to where you let go, shown as the line itself
  while you drag); Shift keeps a shape square or a line at 0°, 45° or 90°; a click without dragging
  puts one of the usual size there; Esc stops. A chosen line has a handle at each end: drag one to
  move that end. A line is taken by its stroke, not by the box around it. **Connectors:** near a
  shape, picture or text box, a line's end shows that element's four connection points (the
  middles of its sides) and snaps to the nearest; a connected end stays on its point when the
  element moves or is resized (an elbow arrow re-routes), in the editor and when presenting. The
  file keeps it as `data-from-on="<id>:<side>"` (`data-to-on` for the other end). Hold Alt while
  dragging an end to leave it loose; moving the whole line lets go of both. A selected shape has a **Draw** group in the row
  of tools: fill and outline in the theme's palette (Accent, Panel, Background, Text, Heading,
  Muted, Alert, Good, None) or any colour by hand, a **Gradient** (down, across, corner to corner or
  from the middle, from the fill's colour to a second one), a **Picture fill** (a picture of your own
  covering the shape, cut to its outline, kept beside the slide as `data-picture="url(photo.jpg)"`;
  also under the Fill's colours, with Gradient…; a colour chosen there or None takes it away; a
  picture dropped on a selected shape stays a picture of its own), outline width, dashes, corners, and its kind;
  an **Effects** group (on a shape, a picture and a text box's Box group) gives a **Shadow** (soft below,
  close, far and soft, solid offset) and **Soft edges**, kept as `data-shadow` and `data-soft-edge`;
  Insert ▸ Line or arrow ▸ **Freeform shape** draws one of your own: click each corner, then the first
  one again, double-click or press Enter (Backspace takes a corner back), kept as `data-shape="path"`
  with its outline in `data-path`, which stretches with its box;
  a line has its colour, width, dashes and arrowheads at either end or both. Double-click a shape
  (or Text in the shape) to write words in it, a line each; a bar over them has Bold, Italic,
  Underline, Strikethrough, Text colour and Link for the words selected (Ctrl+B, Ctrl+I, Ctrl+U and
  Ctrl+K as in a text box), and the file says those parts in `data-text` with the tags a paragraph
  uses (`<b>`, `<i>`, a `<span class="tone-accent">`, `<a href>`). A line or arrow takes words the same
  way (select it and type, or double-click it): they sit level on the middle of the line, on a
  break in it, and follow it when it or its ends move. Move, resize, align, distribute,
  bring forward and send back work as for anything placed by hand. In the file a shape is plain
  inline SVG in its wrapper, `<div class="el el-shape" style="…"><svg class="shape" data-shape="ellipse" data-fill="accent" …>`: its settings are the
  data attributes and its geometry is drawn from them, one element per line, in the theme's
  colours as CSS variables, so another theme recolours it and a resize never stretches its text.
  The drawing is `app/theme/deck.js`'s, so every page, an exported file and `./slide shot` draw a shape
  written by hand with only its settings and its box; the editor also writes the geometry into the
  file, for anyone who opens it without the tool.
- **Tables**: Insert ▸ Table asks for rows × columns (3 × 3) and makes a plain `<table
  class="deck-table">` whose first row is its header. Click in it to type; a cell is typed in as a
  text box is, but for Enter, which ends the typing and selects the cell below (Shift+Enter is a new line), and the row has a text box's
  text tools (bold to bullets, numbering, alignment, size, colour, font, Clear formatting) beside
  the table's, acting on that cell. Tab and Shift+Tab go to the next and previous cell (Tab in the
  last one adds a row), the arrows past a cell's first or last line or its first or last character
  to the cell beside it, Alt+Shift+→ and ← set a point's level in a cell's list; Backspace and
  Delete never join two cells. Ctrl+A takes the cell's words, a second Ctrl+A all the cells. A range
  copied from a spreadsheet and pasted while typing in a cell fills the cells from there on, adding
  rows and columns as needed, as one step. Its row of tools inserts rows above or below and columns left or
  right of the cell last clicked, deletes them, turns the header row and the banded rows on and
  off (`plain-rows` without bands), aligns a column, and sizes the text. The theme gives the header,
  bands and borders; Table look makes it plain instead (a `<table>` without `deck-table`: lines under
  its rows, the header bold, as PowerPoint's No Style), and back. Cell
  fill and Cell borders give the selected cells their own, and Border sides says which sides have
  one (all, outside, inside, top, bottom, left, right or none, as PowerPoint's Borders).
  With the table selected, drag from one cell to another (or Shift+click) to select the cells
  between; Merge cells makes them one (`colspan`, `rowspan`), Split cell puts a merged cell back,
  Align text and Delete act on those cells only, and Esc lets them go. Rows and columns inserted or
  deleted across a merged cell make it taller, wider or smaller. Drag a column's edge to set the
  widths (`<colgroup>`). Right-click a cell for Rows ▸, Columns ▸, Merge cells and Split cell (while
  typing too; Ctrl+right-click gives the browser's own menu). A drag inside the cells of a selected
  table selects cells; the table moves by its frame's edge, as in PowerPoint. With cells selected,
  Bold, Italic, Underline, Strikethrough, Highlight colour and Text style act on those cells'
  words. Ctrl+C and Ctrl+X take the selected cells as a block (cut empties them and keeps the rows
  and columns), and Ctrl+V with a cell selected fills from that cell, right and down: cells copied
  here or in a spreadsheet, lines parted by tabs, or plain lines as one column. A block that runs
  past the table's edge adds the rows and columns it needs, and one cell's worth pasted on several
  selected cells fills each of them. A double click on a column's edge fits the column to its
  words, no wider than the table has room for.

| Key or action | What it does |
| --- | --- |
| Esc | step out of the text being typed, then out of the selection; it never leaves the page |
| going to another slide | with unsaved changes it asks first: Save (Enter), Discard, or Cancel (Esc) to stay |
| click on text | type in it; Ctrl+B bold, Ctrl+I italic, Ctrl+U underline, Ctrl+K link; a list or a text box is typed in as one, as in PowerPoint: Enter starts the next bullet or paragraph in the same box (in the file one `<div class="el el-text">` holding them), Shift+Enter a new line in it; Backspace at the start of a bullet or paragraph joins it to the one before, Delete at its end joins the next; the arrows, Home, End, Ctrl+Home, Ctrl+End and Shift+arrows go across its bullets and stay in the box; Tab and Shift+Tab take bullets a level in or out; a placeholder's grey goes at the first key; several lines pasted become several bullets or paragraphs; Ctrl+Z undoes the last burst of typing and typing goes on; Esc ends typing |
| `:` and a name while typing | `:ta` lists the emojis whose names match (`:tada:` 🎉) at the text cursor: ↓ ↑ choose, Enter or Tab puts the emoji in, Esc closes the list, and a whole name closed with `:` is replaced at once (Backspace right after gives the name back). In the slide's text, the speaker notes, the slide notes and comments, not in code or maths; the emojis are drawn by your device's own emoji font. Preferences → Emoji names while typing turns it off. |
| Box size (the row's Size group, a text box placed by hand) | **Fit text** (the default): the box's height follows its text as you type, its outline and handles with it; **Fixed**: it keeps its height, and a mark under it shows when the text runs over; **Shrink**: it keeps its height and its text gets smaller to fit (also when presented). Dragging a text box's top or bottom handle makes it Fixed, as in Figma; its side handles change only the width. In the file: `data-fit="fixed"` or `"shrink"`; Shrink goes to and comes from PowerPoint's Shrink text on overflow |
| Titled block (the row's Box group, Format) | **Block**, **Alert block** or **Example block**, as Beamer's: the box's first line is its title, bold in a bar of the accent, alert or ok colour across its top, the rest on the panel; a box of one paragraph gets a title "Title" above it, None leaves the words as they are. In the file: `data-block` on the text box. It goes to Beamer as `block`, `alertblock` or `exampleblock` (its theorems come in as blocks), and to PowerPoint as one text box on the panel named "Alert block" and so on, its title bold in the block's colour, which comes back as the block |
| Text direction (the row's Box group, Format) | **Across** (the usual), **Turned down** (read from top to bottom), **Turned up** (read from bottom to top), **Vertical (East Asian)** (lines from right to left, Chinese, Japanese and Korean letters upright) or **Stacked letters** (one under another). A text box placed by hand keeps its place and takes the turned shape, its width and height swapped, and keeps that size; turned back across it grows with its text again. In the file: `data-direction` on the text box. It goes to and comes from PowerPoint's Text Direction; in Beamer a turned box placed by hand is turned, the rest runs across (said in the report) |
| Columns in the box (the row's Box group, Format) | **One**, **Two** or **Three columns**: the box's text runs on from one column into the next, as in a newspaper, a letter's width apart. In the file: `data-columns`. It goes to and comes from PowerPoint's Columns; Beamer has one column (said in the report) |
| Insert → Chart… | a chart drawn from its numbers: **Bars side by side**, **Bars stacked**, **Lines** or **Pie** (the first series), with a title, a label under it and one beside it. The numbers are typed in a small grid, the first column the categories and the first row the series' names (Add a row, Add a series); the chart is placed by hand in the middle of the slide, in the theme's colours, with its axes and a legend. A second click on a chart (or Chart data… in the row) opens the same grid on its numbers. In the file: `<div class="el el-chart">` holding a `<figure class="chart" data-chart="bar">`, which holds a `<figcaption>` (the title) and a plain `<table>` of the numbers, which stays readable without the tool. It goes to PowerPoint as its own chart with its numbers and a workbook (Edit Data works) and comes back from PowerPoint's bar, line and pie charts; other charts come in as their picture. Beamer shows the numbers as a table (said in the report) |
| Insert → QR code… | a code a phone's camera reads. Type the address (where the presentation says where it is published, **Link to this presentation** and **Link to this slide** fill it in), tick **Show the address under it** for those who cannot scan, and see the code before it goes in. A long address makes a dense code that is hard to scan from the back of a room: the form says so. The code is placed as a new picture is, about a fifth of the slide's height, and stays square when resized. Click it again (or Enter, **Address…**, right-click → **Change address…**) to change it; the row and Format have **Code colour** and **Plate colour** (dark squares on a light plate only; with too little contrast it says "May not scan"), the address under it, and **Open the address**. The drawing is kept in the slide's file, so presenting, Read and an exported file show it with nothing extra; PowerPoint and Beamer get it as a picture |
| click a thing | select it; Shift+click or Ctrl+click chooses another thing as well, to line them up or delete together (Shift+click with nothing chosen selects text without typing); Ctrl+A chooses everything |
| double-click a handle | the box fits what it holds along that side: a side handle on the left or right fits the width, on the top or bottom the height, a corner both; text fits its words, a picture or video takes its own proportions along that side and keeps the other side. A thing with no size of its own (a shape, a table, a group) stays as it is. One Ctrl+Z takes it back; it is then placed by hand, as after a drag. On a thing the layout places, a double click on a handle gives that side back to Fit |
| double-click the turn handle | turn it straight again (0°), one Ctrl+Z |
| drag on empty slide | drag-to-select: a rectangle, and everything it touches chosen (as in Google Slides); with Shift or Ctrl it adds to what is chosen. Dragging one of several chosen things moves them all |
| the floating toolbar | a few tools used most for what is chosen, just above it (below when there is no room), never over it and inside the slide: text bold, italic, size − +, colour, link; a picture replace, crop, reset to layout; a shape fill, outline, text; a line colour, width, arrowheads; several things Line up and Distribute; and Area (into one of the layout's areas) for anything but a line, an equation or a video (Arrange has it for those). It hides while dragging, fades when the pointer is far, Alt+F10 moves the keys into it (← → between its buttons, Esc back); Preferences → Editor → Floating toolbar turns it off. The row of tools stays as it is |
| Alt+N | the whole Insert menu, whatever is chosen (also Insert ▸ on the right-click menu) |
| T, R, O, L, A, I | insert with one key: a text box (typed in at once), a rectangle, an ellipse, a line, an arrow (then drag on the slide), a picture (choose the file); also Shift+T a table, C code, M an equation. As the Insert menu's entries, which show the keys. Only where a letter would type nothing: with a text box, a table, a shape or a line selected a letter types in it, so press Esc first. Preferences → Keys changes them |
| right-click | cut, copy, paste, duplicate, delete, edit text, bring to front, forward, backward, send to back, reset to layout; on the empty slide: paste, select all, layout, new slide |
| Ctrl+C, Ctrl+X, Ctrl+V | copy, cut and paste things on the slide, also into another slide or presentation; text copied elsewhere pastes as a new text box. A copy keeps its original's mode: a Manual one is centred on the pointer (over the slide; else a step lower and to the right, a step more at each paste), an Auto one goes into the layout at the place nearest the pointer (else right after its original, or at its area's end on another slide). The copies are selected |
| Ctrl+Alt+V, Edit → Paste in place | paste at the original's very spot (Manual) or its area and place (Auto), on this slide or another |
| the brush beside Redo, Ctrl+Alt+C, Edit → Copy format | the format painter: copy the format of what is selected (a text's size, colour, alignment, bold…; a shape's fill and outline; a line's; a picture's corners and shadow; a table's size and bands), then click a thing to give it the same, or select words while typing; a double click on the brush paints several things until Esc |
| Ctrl+Alt+Shift+V, Edit → Paste format | give the format copied to what is selected, or to the words selected while typing |
| Ctrl+V of an address (smart paste) | a YouTube address becomes the video, a picture's address the picture (fetched once into the slide's folder), a DOI a citation (added to references.bib), `#quiet-otter` that slide shown small as a link to it (a presentation's id: its first slide; "Make it live" in the note shows it as it is now, see Insert → Another slide, live…); while typing, a DOI or a slide's id becomes a citation or a link where it was pasted. Ctrl+Z, or "Keep as link" in the note at the bottom, leaves the address as pasted; Ctrl+Shift+V always pastes plain text; Preferences → Editor → Smart paste turns it off |
| Ctrl+V of any other address | a web address (`https://…`, `www.…`) or an e-mail address pasted alone becomes a link: while typing, the selected words are linked, or the address itself is put in as a link with the cursor after it; with nothing being typed in, a new text box holding the link. One Ctrl+Z takes it back; Ctrl+Shift+V pastes the address as plain text; never in code or maths. |
| Ctrl+V of plain text with a shape | on the slide, lines parted by tabs (a spreadsheet's plain copy) become a table, a cell per part, and lines of which some are indented become a code block with the indentation kept; the message after the paste names the way out: Ctrl+Shift+V pastes the same lines as plain paragraphs, and Preferences → Editor → Smart paste turns it off |
| Insert → Contents and cross references ▸ Contents | the presentation's sections as a numbered list, each a way to its section's first slide, made again whenever the slide is drawn, so it follows the outline; Format → Mark this slide's section shows the slide's own in the accent and dims the others. In the file: `<div class="el el-contents" data-contents>` (`="current"`). It goes to Beamer as `\tableofcontents` (`[currentsection]`), and comes from there; to PowerPoint as its words, a text box named "Contents" that comes back as the list. The section bar at the top of the slides goes to Beamer as its headline, and a Beamer theme that shows the section there (Warsaw, Madrid, …) comes in with the bar; the default theme without it |
| Insert → Contents and cross references ▸ Cross reference | another slide of the presentation, picked from the list, shown by **Its number** ("See slide 7") or **Its title**, a way to it; the number is counted again whenever the slide is drawn, so it stays right when slides move (hidden slides are not counted). In the file: `<a href="#<id>" data-show="number">` (or `"title"`), the words as made inside. It goes to Beamer as `\hyperlink` to the frame with the words as made, and Beamer's `\ref`, `\pageref` and `\nameref` to a frame's label come in as cross references; to PowerPoint as a link to the slide with the words as made, which comes back as one |
| Insert → Another slide, live… | a slide or a whole presentation of the library, found by title or id, shown inside this slide as it is now (it changes when the original does); a presentation steps through its slides with ‹ › under it when presenting; Format → Show live turns it back into a picture. In the file it is a slide link with `data-embed="live"`; an export and any reader without the tool show its picture |
| drag a thing | it keeps its mode. A thing the layout places (Auto) moves among the layout's places: it follows the pointer, an outline shows where the layout would put it and the other things move aside for it, and at the drop it glides into that place. A thing placed by hand (Manual) moves freely; it snaps to the slide's and other things' edges and middles and to equal gaps. Smart guides show while it moves, as Figma's, in one magenta-red: a thin line from it to what it lines up with (the slide's edges and middle lines span the slide), a small x at each point that lines up and that thing outlined lightly; an equal gap marked with its size in each gap. No distances unless Alt is held (below). Ctrl held while dragging or resizing stops the snapping for that moment, View → Snap to guides turns it off; View → Smart guides (or Preferences → Editing and presenting) turns the guides off |
| Alt held | the distances, each a thin line with its number: with something selected and the pointer over another thing, between the two (that thing outlined); else from the selection to its neighbours on each side; while dragging, from what moves to its neighbours. Let go, they go. Alt+click and Alt+drag are a plain click and drag. Preferences → Editing and presenting → Show distances while dragging shows them in every drag |
| Shift while dragging | only across or down, whichever way the drag goes when Shift is pressed (as PowerPoint, Google Slides, Figma and Canva); let go, it moves freely again. A drag keeps a thing's mode (a Manual thing dropped on a layout's area stays Manual) unless Tab is pressed during it. (Shift on the press of another thing adds it to the selection, as PowerPoint) |
| Shift while resizing | a corner of a picture or shape keeps its proportions (without Shift it resizes freely); a text's corner changes its width as always |
| Ctrl while dragging or resizing | no snapping while it is held |
| several things selected | each has a thin outline, and one box around them has the handles, the turn handle and the Manual and Auto buttons. Placed by hand, they are resized and turned together (Shift: in proportion, turning in steps of 15°); where the layout places any of them only the left and right handles show, for their widths, and each turns where it stands. Click one alone to resize that one |
| several things dragged | they move together; all Auto (or after Tab) they go into the layout together where the outline is, after one another in their order (the file's for Auto things, as they stood for the rest) |
| Tab while dragging | Manual and Auto switched while the thing moves (the button under it lights up); each press switches again, and where it is let go it keeps the mode it has then |
| Manual and Auto under the selection, Ctrl+Shift+A, right-click → Placement ▸ | who places it, you (Manual) or the layout (Auto), and what a drag will do (their hover text); a click on one switches to it (see below), Ctrl+Shift+A switches to the other |
| Arrange → Put in the layout's area (or Area in the floating toolbar) | put what is selected into one of the layout's areas (by their numbers) in one click: it is then placed by the layout there and follows when the layout or theme changes. The one it is in is ticked, and pointing at one shows where it lands. Several things go into the area one after another, in their order, each still its own thing; a slide whose file has no areas yet gets them first, its other things staying where they are (one Ctrl+Z takes it all back) |
| the handles | resize it (a corner of a picture or shape resizes it freely; Shift held keeps its proportions; a text's corner changes its width); this places it by hand. The moving side snaps to the other things' and the slide's lines (a guide drawn to what it lines up with; a side reaching its area's edge, the guide spanning the area), the size to another thing's width or height. While resizing, a small W × H pill under it says its size in slide px; with Alt held, the equal sizes are marked and the distances shown |
| arrow keys | nudge the selection by 1 px, with Shift by 10 (this places it by hand); with nothing selected, ← → (and PageUp, PageDown) change slide |
| Delete | remove the selection |
| Ctrl+Z, Ctrl+Shift+Z | undo and redo, for the slide being edited |
| Ctrl+S | save now (changes are saved by themselves anyway), and close this entry of the version history: the next change starts a new one |
| Ctrl+Alt+Shift+H | the slide's version history: earlier versions to look at, compare and restore (as in Google Docs; also History on the side panel's rail) |
| typing a letter with a text box chosen | starts typing in it, over what it says, as in PowerPoint; a letter on the slide never runs a command |
| Ctrl+M | a new slide after this one, from anywhere on the page, as in PowerPoint |
| Ctrl+F, Ctrl+H | find, and find and replace, in this presentation's slides and speaker notes: Enter goes to the next match (marked on its slide), Shift+Enter the one before; Replace changes that one and goes on, Replace all every one |
| Ctrl+/ | the Code view open and closed: the slide's HTML under the slide (or beside it), both edited at once |
| Shift+F9 | Outlines on and off (also View → Outlines, the dashed-boxes button in the bar, and Show outlines in the Layout panel: one switch). Over the slide, in the editor only and never presented or exported: each thing outlined as placed by the layout (solid green) or placed by hand (dashed magenta with a pin), the layout's areas where they really are on this slide (dashed orange, named Area 1, Area 2, an empty one saying so), the margins as measured, in each thing's corner its number in the drawing order (1 at the back, the highest on top, one sequence for both kinds, as the Layers panel has them), and for the thing under the pointer or selected its size, padding and margin. Details: element names and text lines (Layout panel, or View → Outline details) adds every element's box with its name and the lines of the text. Opening the Layout panel turns Outlines on while it is open and puts them back as they were when it closes; untick Show outlines there and the panel leaves them alone from then on. |
| Ctrl+Alt+M | a comment on what is chosen (else on the whole slide), in the Comments panel (also the speech-bubble button in the bar): a note to self or one "For Claude to do"; a marker on the element; Draw: Pen (Shift: a straight line), Arrow, Box, or A place (the comment is about that place), kept with it and shown only with the comments; Resolve, Reopen, Delete; "Ask Claude to do these" puts a message ready in the Chat panel. Kept in comments.json beside the slide, never presented or exported. A PowerPoint file takes them as its comments, each at the top left of the thing it is about ("To do: " and "Resolved: " before the words, the answer after them; the drawn marks are left out), and a PowerPoint file's comments, the newer threaded ones too (a reply is the answer), come in as comments; Beamer leaves them out |
| Ctrl+Shift+H | the slide or the Slide notes view (see below) |
| Ctrl+[ and Ctrl+] | a step smaller or larger on the theme's scale |
| Ctrl+↑, Ctrl+↓ (with Shift: all the way) | bring forward, send backward (to front, to back), as in Google Slides |
| Ctrl+Shift+L, E, R | align left, centre, right |
| Ctrl+D | duplicate the selection (several things too): an Auto copy right after its original, a Manual one 24 px lower and to the right; move that copy and Ctrl+D again repeats the move, as PowerPoint's |
| Ctrl+G, Ctrl+Shift+G | group what is selected into one thing that moves, resizes and copies as one; ungroup it. A click selects the group, a second click one of its things, Esc the group again. A group and other things group again into a group holding that group: each click goes one group further in, Esc one out, and the Layers list shows it nested. In the file one `<div class="el el-group">` holding its things (and a group inside it, its own `<div class="el el-group">`) |

Every key here is a default: Preferences (the cog) rebinds any of them.

![The right-click menu on a thing on the slide](../screenshots/context-menu.png)

**The editor is laid out as PowerPoint's and Google Slides'**. At the top
left the mark (back to the library) and the presentation's title (a click renames it), with the
**menu bar** under it: File, Edit, View, Insert, Format, Slide, Arrange, Tools, Help, where every
command is, with its key. Alt and a letter opens a menu (Alt+F File, Alt+I Insert, …), F10 puts the
keys on the bar, and **Alt+/ searches every command by name**. Items that do not apply now are
greyed; things planned but not built yet are there too, greyed with a small red SOON stamp, and a
click on one says what it will do (Preferences → Editor → Coming soon hides
them). At the top right are **Feedback** (also Help → Send feedback… and the library page's View menu: a new issue on the
tool's GitHub repository, in a new tab, begun with the version, the browser, the system, the page and the window's size, and nothing
from your slides; you write and send it there, with an account in the project), **Export** (the presentation as one file
to hand out, your own copy with the speaker notes, or a PDF, made by `./slide export` and handed to the browser to
save), **Present ▾** and Preferences.

**What is where: press ? (F1 in the editor).** On every page (the library, the editor, the
Presenter view and Read) the page dims, its main areas are outlined a few at a time, each named
with a short line and an arrow, and Next (Enter, →, or a click) goes on. Typing, or All keys, shows
the page's keys as you have bound them, searched as you type, with a link to Preferences → Keys.
Esc takes away the search, then the list, then the help. In the editor ? works when nothing is
selected or being typed in (otherwise it is typed); Help → What is where and Help → Keyboard
shortcuts do the same. The audience's screen never shows it.

Under them **one row of tools** spans the page: Search the menus, Undo and Redo (one Undo for the
slide and the slide list, whichever changed last), New slide ▾, Insert's common things, then the
tools for what is selected; it is always there, so the slide never moves when the selection changes.
**The side panel** at the right opens from its rail: Themes (swatch cards; a new presentation opens
on it), Layout, Background, Transition and Format options, then History (Version history: this
slide's recent versions, each shown in the slide's place with Restore beside it, the presentation's
with Restore…, and Show all versions… for the library's, with syncing; File → Version history too),
then ours: Slide notes, Code, Chat and Comments. One is open at a time, and its button is lit.
**Events** on the rail (Slide → Events; PowerPoint's Animation pane) lists what happens on
each click when presenting and what follows by itself, one row a sentence: "On a click: Show
“Results”, Highlight “Results”". A click on a row selects it and shows the slide as it stands after
it; a second click edits: the trigger is a menu (On a click, With the last one, After the last one…,
When the slide opens, When a thing is clicked…, After a time on the slide…, When the pointer is over…
(a tap on a touch screen), At a cue in the speaker notes (a `[step auto]` where the text cursor is
in them, else at their end), When a video or sound ends or reaches a time), each action a label with its own menu (the effect: Fade, None, Slide in, Grow;
another thing; Remove; Only in the Presenter view or Only for the audience), and "+" adds one (Show,
Hide, Highlight, Dim the rest, Play, Pause, Go to a time, Zoom to, Zoom back, Start a countdown, Set a
text, Add to a counter, Go to a slide: after a time on the slide, the talk moves on by itself),
pointing at the thing on the slide. Rows are dragged to reorder; the click numbers stand by the things on the
slide. The events a thing starts ("When “Answer” is clicked", "When the pointer is over “Map”") have no
number and sit apart under "Started by a thing on the slide, apart from the clicks": as PowerPoint's
triggers, each click on that thing (each time the pointer comes over it) does its next one, in order,
and the arrow key goes on with the numbered clicks where they were. The audience's window and the
Presenter view keep them in step; in the Presenter view the pointer passing over a thing does nothing,
and a click on it does its next event. Format → Appear on a click and a list's "Each item on its own click" are the quick ways. A
slide of things shown on clicks stays written as plain fragments; anything more is written as the
slide's events list (format/SPEC.md, Events).
**The status bar** at the bottom says "Slide 4 of 16 · Layout: Two columns" and where else
the slide is used, and folds the speaker notes (Notes) or outlines the layout.

**Where the slide is kept** is under the slide, at the right end of the Footer row: its folder and its
id ("Diagrams / cocoa-hub"; only the id for a slide in no folder), the whole path on hover. A click
offers **Move to folder…** (the library page's list of folders, Not in a folder, New folder…; the slide
moves at once, one step in the history, and presentations keep showing it), **Copy the path** and **Show
in the library**. The same three are in the Slide menu, which is where a phone has them.

**Customize toolbars…** (View, a right-click on the row, or Preferences → Fonts and size → Toolbars)
changes which tools the bars hold and in what order, as Firefox's Customize toolbar does. The row
turns into a strip of its tools and a panel at the right lists every tool, grouped and with a search
by name or by what it does. You can drag a tool from the panel into the row, drag it along the row, or drag it out to take it off.
Without dragging, a click on a tool in the row gives Move left, Move right, Add a separator after it
and Take off (Shift+← → and Delete do the same), and a click in the panel gives Add to… and Use it
now. The chooser at the top of the panel picks which bar is shown: the row for each kind of thing,
each menu of the menu bar (a click on a menu's title shows it too), the three right-click menus, the
side panel's rail and the pen's bar for presenting. The rail and the pen's bar take only their own
buttons (any of the six colours on the pen's). What a bar had and lost is listed under "Not on this
bar" to put back where it was. Each change is kept at once in your preferences file (`bars.*`);
Undo (Ctrl+Z) takes back the last one while the panel is open, Reset this bar and Reset all put
the tool's own back, and Done or Esc leaves. A tool taken off every bar is still in the panel, the
menu search (Alt+/) and on its key, and a tool a later version adds shows in its own place.

![Customize toolbars with a search typed](../screenshots/customize-search.png)

**Code** is a view of its own for the rare cases (an attribute with no control, HTML pasted from
elsewhere, checking what Claude changed): Code on the rail, or View → Code (Ctrl+/), opens the
slide's HTML in a panel beside the slide (its width is dragged and remembered).
Selecting a thing lights its lines there, a click in the code selects it on the slide, and
right-click → **Show code** opens the pane at that thing. **View → Layout view** turns on the layout
outlines (Shift+F9) and the code together, the boxes and the HTML behind them side by side. While a
thing is dragged or resized, the layout's places show faintly and go on release.

One click **selects** a thing, a second click **edits** it (types in text, opens an equation's TeX);
the arrows nudge what is selected (Shift: 10 px), Esc goes from editing to selected, then deselects.
The frame shows which: solid with filled handles when Selected, thin and dashed with small hollow
handles when Editing. A table has one level more: a click selects the table, a click in a cell
selects that cell, and a click in the selected cell (or a double click, Enter, F2 or a letter)
puts the cursor in it; Esc goes back out one level at a time.
With nothing selected the row holds the slide's own tools and one **Layout ▾** button that opens the
gallery; with something selected, that thing's tools (Insert's whole menu also on Alt+N and the
right-click menu); as the window narrows Insert folds first, step by step, before the selection's own
groups fold:

| Selected | The tools in the row under the bar, by group |
| --- | --- |
| nothing | Slide: the background (the layout's own, a colour, or a picture behind the slide, darkened or lightened so that text on it can be read: Slide → Change background…), the transition to it at this place in the presentation · This place: hiding it here |
| a text | Style: text style, font, bold, italic, link · Paragraph: lists, alignment · Size: a step smaller or larger · Colour · Clear · Arrange |
| a picture | Picture: crop, fit or fill, replace · Details: alt text, its own size again · Arrange |
| a video | Playback: start and end time, playing by itself (YouTube); playing by itself, sound, looping (a file) · Source: another address or file, its picture before it plays · Arrange |
| code | Code: its language, line numbers, lines lit up · Size · Arrange |
| an equation (a text holding it: there is no equation thing) | the text's tools above; its TeX under it, and a second click on it opens it in a field while it is drawn anew as you type (see "Maths" below) |
| several things (Ctrl+click) | Align: edges and middles · Spread: evenly across or down · Delete |

Arrange is what every element has: forward, backward, duplicate, back to its place in the
layout, delete. The tools take as much of the row as there is, each group named while there is
room. When the window is too narrow for all of them, first the names go, then the groups used
least fold, from the end, each into one button named after the group that opens its tools (at
1280 px a text's or a heading's Box and Arrange fold, to their icons, and a text box's Size too; never the
list levels nor the Text style and font boxes; a fold no narrower than its group stays open). Only a row too narrow even for that puts whole groups under
"…". The row is laid out again when the window changes size. A button that cannot act now is greyed rather than taken away, so a context keeps its shape,
and its tooltip names it and its keys. The Style group starts with two boxes that say what the text
is now, as Google Docs' do: the text style's name (Normal text, Heading, "Several" for paragraphs in
more than one), whose list draws each style as the slide draws it, and the font's. While any menu or
popup is open, in the editor, on the library page or in the viewer, the button that opened it stays
pressed (`aria-expanded`, one look for all); a choice, Esc, a click elsewhere, another menu or the
button again closes it and lets the button go. What the tools write is meant to read well in the file
and to keep presentations alike: a size is a step of the theme's scale (`class="size-l"`), a colour one
of the theme's roles (`tone-accent`, `tone-muted`, `tone-alert`, `tone-ok`), a font one of its
fonts (`font-heading`, `font-serif`, `font-mono`), a background one of its colours
(`bg-accent`, `bg-dark`, `bg-light`), never a pixel size or a colour code, so a theme can change
them all. A font of its own is the one exception, as it is manual formatting by nature: the font box
(the Style group, also the floating toolbar's Aa and Format → Colour and font → Font) opens one list,
a menu like the others, in headed groups: the theme's fonts first (Body text, Headings, Serif,
Monospace: those classes), then the fonts this presentation already uses, the library's, yours and
the tool's, each name written in itself and the current one ticked, then More fonts…. A family picked is written as `style="font-family:'Carlito'"` on the words selected while
editing (a `<span>`), on the whole text when it is selected, on a table's cell typed in with no words
selected, or on a shape's words; one Ctrl+Z each. The box shows the font at the cursor, "Several" for
words in more than one. Clear formatting, Use the presentation's theme and a text style take it off.
The fonts of this computer are reached through More fonts… (the Fonts window's Use button): picked
there, one is copied into the library's `fonts/` (TrueType or OpenType files whose licence allows
installing them) so the talk travels with it. A crop is the part of the picture that is shown, written as
`style="object-view-box:inset(10% 0% 5% 20%)"`: Crop shows the whole picture with that part
framed, the frame's edges are dragged, and Enter takes it. A picture has the theme's corners unless
Corners gives it its own (`data-radius="0"` square, or a radius in px). A text's spacing has the
theme's unless Line and paragraph spacing (the row's Box group and Format, PowerPoint's Line Spacing) gives it
its own, in its `style`: `line-height`, the space before and after a paragraph (`margin-top`,
`margin-bottom`) and its indent (`margin-left`, `text-indent`); a table's on the `<table>`, its cells
following it, and the space inside its cells there too (`--cell-pad`, as an import from PowerPoint writes its cell
margins; a cell's own `padding`). Format → Text → All caps draws words in capitals as typed in lower case
(`text-transform:uppercase`; small capitals, from PowerPoint or Beamer, are `font-variant:small-caps`). A list's marks are the theme's unless
Bullet and number style (the Paragraph group, PowerPoint's Bullets and Numbering) gives it its own: a
bullet or none (`list-style-type:'■ '` or `none` on the list or one item), letters or roman numbers
(`<ol type="a">`) and the first number (`start`). Every tool's change is one step that
Ctrl+Z undoes and is saved like any other.

![The bar with a text selected](../screenshots/toolbar-text.png)

![The bar with a picture selected](../screenshots/toolbar-image.png)

![The bar with nothing selected: the slide's own tools](../screenshots/toolbar-none.png)

![The floating toolbar above a chosen text box](../screenshots/floating-toolbar.png)

**Choosing a layout.** Layout ▾ in the slide's row opens a small gallery: one tile per
layout, its areas drawn as plain boxes, with the layout's name under it and
the current one marked. Pointing at a tile, or moving to it with the arrow keys, shows the
slide itself in that layout at full size, as a look only: nothing in the file or the undo
steps changes, and moving away or Esc puts the slide back. A click or Enter takes the layout.
That is one step, undone by Ctrl+Z and saved with the slide like any other change.
The look is drawn by the layout's own rules from the slide's text, so it is exactly what taking
the layout gives; videos and embedded pages are stills in it. Under the tiles, **Save this slide's
arrangement as a layout…** asks for a name and keeps the slide's areas as a layout of your own
(what is placed by hand is not part of it). A layout of your own has **Rename…** and **Delete…**
under ⋯ on its tile, and on a right-click.

![The layout gallery, with the slide showing the layout under the pointer](../screenshots/layout-gallery.png)

**Placed by the layout, or by hand.** By default the layout places everything on a slide
("Auto"): an element has no position of its own in the file and stands where the layout puts
it. The regions a layout fills are its areas. They are numbers, in the layout's order, with no
names and no kinds: Two columns has area 1 for the heading and areas 2 and 3 for the columns, and
any area takes anything.
Dragging an Auto element, with the mouse or a finger, shows the layout's areas faintly where they
really are on this slide, and the area under the pointer is filled and named: that is the area it
lands in. In that area it stands before or after the things already there, whichever the pointer
is nearer, outlined, so you see where it ends up before you let go. One Ctrl+Z takes a drop back.
In the file only its area and the order of the lines change.
An area is drawn where its things stand under this theme (a theme has its own margins): an area
between others that holds nothing is a narrow strip where its first thing would come.
A new thing goes in the slide's first empty area; a file
dropped on the slide goes to the place nearest the drop.

![Dragging a picture: the layout's places as outlines](../screenshots/editor-slots.png)

The small control under a selected element shows who places it: every mode as an icon, the
one in force lit, its name in the tooltip. A click on the other one switches. **Auto → Manual**
pins the element where it is: it gets `style="position:absolute; left:…; top:…; width:…"` in
px of the 1280x720 slide, and from then on moves and resizes freely. **Manual → Auto** gives
it back to the layout, in the area its middle lies over, at the nearest place there; hovering the Auto icon shows
that place as an outline first. So on a touch screen, where there is no Tab: drag the thing over the area and tap Auto
under it, or tap Area in the toolbar under it and choose Area 1, 2 or 3. A drag keeps its mode, and Tab pressed during the drag makes it the other
one; the handles resize an Auto thing in the layout. New things (inserted or pasted) go in the slide's first empty area, as Auto; with none empty they come in Manual, where the layout put
them (Preferences → Editor → New things are). When the slide's layout is changed, what is Auto goes to the new layout's
places and what is Manual stays where it is.

Every save is kept as a version, and the store is git: a save makes one small commit that
holds just that slide's file (and a picture it brought along), named `auto slide/<id>: edit`. So the history is real, survives outside this tool, and also shows what you
committed by hand. "Version history" (History on the editor's rail, or Ctrl+Alt+Shift+H) lists a slide's versions with date and time; a click shows
that version in the slide's place, "Compare with current" puts the two side by side, and
"Restore this version" saves it as a new version, so nothing is ever lost or rewritten.
Nothing is pushed anywhere. Where the presentations are not in a git repository the panel
says so and saving works as before.

![The history panel showing an older version](../screenshots/history.png)

**The code pane: the slide and its HTML, edited together.** Code on the rail (Ctrl+/,
also while typing) opens the slide file's HTML in a panel beside the slide, and the slide stays
editable: click, drag and resize on it as always, and the code changes at once; type in the
code, and the slide is redrawn about a sixth of a second after you stop, with the cursor and
the scroll left where they were. The divider between the two can be dragged; its width, and
whether the panel was open, are remembered in this browser. Like the other panels on the rail
it takes turns with them: opening the Chat, Themes or Comments closes the code, and the other
way round.

- **Linked selection.** One element per line makes the file a map of the slide: what you
  choose on the slide lights up its lines in the code (and scrolls them into view), and
  putting the cursor on a line chooses that element on the slide. Hovering an element on the
  slide marks its lines lightly; hovering a line outlines its element on the slide lightly.
  Several at once work both ways: Ctrl+click on the slide lights them all; a selection over
  several elements' lines chooses them all on the slide.
- **One history.** Ctrl+Z and Ctrl+Y in the code take back changes made on the slide and the
  other way round; the unsaved mark, Save / Discard / Cancel, one version per save, the
  question before a shared slide is saved and History are the same for both.
- **Half-typed HTML never reaches the slide.** While it does not parse cleanly, the slide
  keeps its last good state, a line under the code says what is wrong, and nothing you typed
  is lost; saving it in that state asks first. Text saved from the code is saved exactly as
  typed, not in the visual editor's form.
- **Everything else keeps working with it open:** the context row for what is chosen, the
  slide and the Slide notes view, the notes strip, and the chat: an Editing turn that changes the
  slide shows in both panes, as does a file changed on disk.
- The text editor is a plain text area with line numbers and a little colour: Tab and
  Shift+Tab indent, Enter keeps the indentation, a tag typed at the end of a line gets its
  end tag, Esc leaves the code for the slide.

![The slide and its code together: the heading chosen on the slide, its line lit up](../screenshots/code-split.png)

**Two views: the slide, or the slide notes.** A slide carries two texts besides what it shows,
and **Slide notes** on the side rail (also View → Slide notes, Ctrl+Shift+H) chooses what you work on.

With the slide in view it is large and its **speaker notes** are a strip under
it, in the colour scheme's own surface: short cues that only you see, in the presenter view, written as plain lines, simple lists,
bold and italic. The strip's top edge is dragged to make it taller or shorter, from one line
to half of the editor's height; "Fold", or a double-click on that edge, puts the strip away and
gives the slide the room, and opens it again at the height it had. The height and the fold are
remembered in this browser. A slide without notes has none in its file: new slides start without them,
and an empty strip says "No speaker notes — click to add" in grey, which is not text and is never
saved or exported (empty slide notes likewise say "No slide notes — click to add").

In the **Slide notes** view the **slide notes** become the work, written as what it is, a
document. The whole presentation's handout is one page, a section per slide in the presentation's order, each
with a small picture of its slide and the slide's title, set exactly as Read mode, the handout
page and the PDF will set it. A section shows its text drawn, maths and all; a click into it
lets you write, the maths still drawn and edited in place as on a slide (see "Maths" below). The tools in the
row under the bar are a document's: a heading, bold, italic, link, lists, maths in the line and
on a line of its own, a box (definition, theorem, proof, note) for a lecture's notes, a
quote, a picture in the text, and showing each slide's speaker notes too. Writing in a
section changes only that slide's `<aside class="lecture-notes">`: the editor goes to that slide,
and it is saved by itself; one visit to a slide is one version in the history (see [Where things are](where-things-are.md));
a slide other presentations show asks first, as always. A hidden slide's section is
greyed. A slide the presentation shows twice has its text once; its later places say where it is. A
click on a section's picture goes to the Slide focus on that slide, and "History" beside the
title opens the slide's history. Choosing a slide in the outline brings its section into view;
switching focus keeps what is selected and what is not saved yet.

![The slide, its speaker notes under it](../screenshots/focus-slide.png)

![The Slide notes view: the presentation's slide notes as one document](../screenshots/focus-handout.png)

Each text changes only its own `<aside>` in the file (`lecture-notes` for the slide notes,
`notes` for the speaker notes), makes it when you first type and takes it out when you empty
it; looking without typing changes nothing.

Until 2026-12-03 the slide notes were called lecture notes, and until 2026-12-01 the handout text, and their class was
`manuscript`. The viewer and exports read only `<aside class="lecture-notes">`.

The file stays as readable as a hand-written one: one element per line, and only what you
changed changes. A thing you moved gets `style="position:absolute; left:120px; top:80px;
width:400px"`, in px of the 1280x720 slide measured from its top left corner, which reveal.js
scales as a whole to any screen; everything else keeps its place in the layout. **Page size**
(File → Page size…): a presentation's page may be 16:9 (the default, 1280×720), 4:3 (960×720), 16:10
(1152×720), A4 paper, landscape (1018×720), or Custom: a width and height of your own in pixels
(`"size": "1080x1920"` for a phone held upright; each side 96 to 5376, that is 1 to 56 inches as in
PowerPoint, the longer at most 4 times the shorter; portrait is allowed). The dialog says the
proportions as you type and what is wrong beside the fields. The height drawn stays 720, so text
sizes and themes mean the same. The dialog offers the pages by name (Widescreen, Standard, 16:10,
A4 landscape and portrait with their size in cm, Portrait 4:5, a phone held upright) and Custom.

**Slide size.** Each slide remembers the size it was made for (`data-size` on its `<section>`; none
is 16:9). Changing the page does not change the slides: a slide made for a page of another shape is
shown whole, as it was made, scaled to fit and centred, with empty bands beside it. In the editor
the bands are hatched, and a chip over the slide ("16:9 on a 4:5 page · shown whole") opens
Slide → Slide size…, with three things to do: Show whole; Adapt to this page (laid out at this
page's size, in this presentation only; things placed by hand keep their place, and one that would
run past the right edge is drawn smaller to fit); Make it this page's size (the slide itself
changes, wherever it is shown; Ctrl+Z takes it back). File → Page size… can make the
presentation's own slides the new size in one go; slides another presentation shows are left. An import keeps a
PowerPoint or Beamer file's size (one of the four, or its own), and an export writes the
presentation's size: PowerPoint gets the custom width and height as its slide size, Beamer its
nearest `aspectratio` with the page made the slide's exact proportions by `\geometry`. A file that
was not written one element per line is put in that form the first time it is saved. Text
that the page draws from the file (code, a bullet with a list inside) is changed in the file,
not in place; maths is the exception, below.

## Maths

An equation is edited where it stands. Choose it and click it again (or press Enter, or
Insert → Equation for a new one) and its TeX opens in a slim field right above it, while the
formula above is drawn anew at every key. While the TeX is not valid the last good drawing
stays, dimmed, the field says what is wrong in plain words ("A { is not closed: a } is
missing.") and underlines the culprit. Enter or a click elsewhere keeps it, Shift+Enter starts a
new line of the equation (`\\`), and Esc leaves the field and keeps what you typed (Ctrl+Z
undoes it, the whole edit as one step). An equation emptied goes, as an emptied text box does.

On the field, quick buttons insert a fraction, a root, a superscript or subscript, a sum, an
integral, a Greek letter, brackets that grow with what they hold, a matrix or aligned lines at
the cursor; what was chosen goes into the first slot, and Tab jumps to the next empty `{ }`. The
search beside them finds a symbol by its name or meaning ("integral", "approximately", "real
numbers", "not equal"), each shown drawn beside its command.

Maths in a text is put in with Insert → Equation at the cursor; a typed `$` is only a dollar
sign. The file keeps TeX between `\( \)` in a line and `\[ \]` on a line of its own. Maths inside
a sentence is one piece, like a picture in a line: the cursor reaching it selects it whole, with
its TeX shown in a small popup above it, and Tab or a click opens the field (Backspace or Delete
selects it first). The setting `editor.maths.inline-source` in `settings.json` opens it in the
text as its `$…$` instead. The speaker notes and the slide notes work the
same way. The TeX of every equation is also in the Code pane, where it is plain text.

![An equation edited in place: TeX that is not valid, the last good drawing dimmed](../screenshots/maths/maths-2-error.png)

![The symbol search on the field](../screenshots/maths/maths-3-search.png)

![Maths in a sentence, selected whole with its TeX above it](../screenshots/maths/maths-5-inline.png)
