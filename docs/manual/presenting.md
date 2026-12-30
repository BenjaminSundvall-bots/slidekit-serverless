# Presenting

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

| Key | What it does |
| --- | --- |
| → ↓ Space Enter Page Down | next step or slide, straight through the sections (as in PowerPoint, Google Slides and Keynote) |
| ← ↑ Backspace Page Up | previous step or slide, also with a marking tool in hand |
| Home, End | first and last slide |
| Shift+↓ Shift+↑ | in a presentation with sections: first slide of the next and the previous section |
| O | overview of all slides |
| Esc | close what is open (the help, the overview, the pen) and leave full screen; it never opens the overview, and in the presenter view it does nothing at all |
| Q | end the presentation, in the presenter view and in the audience's window: asks first in the presenter view, Q again or Enter ends it; in a presentation that is only shown, or an exported file, it only leaves full screen |
| F | full screen |
| B or . | black out the screen; W or , makes it white |
| a number, then Enter | go to that slide; 0 is the first, a number past the end the last. With a marking tool in hand the digits are its colours, so put the tool away first (Esc) |
| V | play or pause the slide's video (in the presenter view: in the audience's window) |
| E | open the editor page on the slide on screen (see [Editing a slide](editing-a-slide.md)) |
| S | switch between the presenter view and Read (from the presenter view, Read opens over it and the audience sees nothing of it) |
| Ctrl+← Ctrl+→ | back to the slide you jumped from, and forward again (see *Jumps* below) |
| N | in Read: your notes beside the slide, on or off (off stays off) |
| / | in Read: search the slides, their slide notes and your notes |
| ? | all keys |

**One control bar** is in every way a presentation is shown, with the same buttons in the same order:
previous, the place ("12 / 49"), next, overview, pen, full screen, help, and then a switch between the
three modes: **Slides** (the presentation on this screen), **Presenter** (the presenter view) and **Read**. The
one in use is lit; a click on another opens it at the same slide. Where a presentation is only shown, and in Read, the bar
floats bottom right over the slide: moving the mouse (in Read: over the slide) brings it up, and it fades out two
seconds after the mouse stops, together with the pointer, and stays while the pointer rests on it. In the
presenter view it is docked along the bottom and always there, with what only that view has after it. On a narrow
screen the switch is icons only, and on a phone Help is left out.

A click on the place opens a small box: type a slide's number and Enter to go there, or **Copy link** for the
address of the slide on show. The link names the slide by its id (`…/?single#good-results`), so it holds when
slides are moved about, and it opens that slide in every mode.

**A link's slide.** Resting the pointer on a link to another slide (or reaching it with Tab) shows that slide small, with
its title and number; a click still jumps. It shows in Read, in the presenter view, in the editor, and in Slides while
not in full screen; never in the audience's window, never by touch, not in an exported file.

**Jumps.** The viewer keeps its own list of jumps: following a link from one slide to another, choosing a slide
in the overview, in a contents list or the filmstrip, going to a slide by its number, a search result in Read.
Next and previous are not jumps. **Ctrl+←** goes back to where you jumped from and **Ctrl+→** forward again; a
new jump after going back drops the forward part, as in a browser. After a jump a Back button appears at the
start of the bar (and Forward once you have gone back); its hover text names the slide it returns to. It is the
way on a touch screen and on a Mac, where Ctrl+arrows belong to the system. The browser's own Back is untouched:
it still leaves the presentation in one step. In the presenter view the audience's window follows a jump and a
jump back as any other move. The list is forgotten when the mode is switched or the page loaded again.

![The control bar](../screenshots/controls.png)

In a presentation with sections the overview has one row per section, with the section's title at
the left and its slides from left to right. There ← → move along a row and on into the next
row at its end, ↑ ↓ change row and keep the column, Enter or a click opens the slide, and
Esc leaves with the presentation where it was (O there starts a search, below). A long row scrolls. A presentation without sections keeps
reveal.js's own overview, except in the presenter view, where it is the same overview as one grid.

![The overview of a presentation with sections](../screenshots/overview-sections.png)

**Searching the overview.** In the overview, typing searches it, with no key to press first:
a letter starts the search, shown at the top, and from then on every key typed goes into it
(Backspace takes one back). It uses the same scorer as Slides from the library (`app/core/fuzzy.js`): title
first, then the section, then the slide's words, then its speaker notes, and letters in order
find a title ("hdng" finds "A heading…"). The slides that match stay lit with their title
under them and the matched letters marked, or "in its words" or "in its notes" when that is
where it matched; the others dim, and nothing moves, so the grid stays where you remember it.
The mark starts on the best match; the arrows go from match to match, Enter goes to the marked
slide and closes the overview, and Esc clears the search first and closes the overview
second. Until a letter is typed, Space, the arrows and the digits (slide by number) keep their
meaning; every letter starts the search, O too, and Esc (or the bar's Overview button) closes it. In the presenter view the audience sees none of
this and stays on its slide until Enter.

![Searching the presenter view's overview: the matches lit with their titles, the rest dim](../screenshots/overview-search.png)

## The checklist before a presentation

**Checklist** (the checklist button in the presenter view's bar; offered in a small card when
the presenter view opens, with *Not now* and *Don't offer again*) is one screen of everything to
check before a presentation, so that you can just do it, not think about it. What the browser can check,
it checks, live, each with ✓, ! or ✗ and one line saying what to do: a second screen (Window
Management), the audience's window (open, on the other screen, full screen, with *Open it*),
the microphone with a level meter and the camera with a small preview (for calls; nothing is
recorded, and both are boxes to tick when not needed), every picture and video of the presentation
loading (and whether YouTube can play), the fonts, the battery and charger, working offline (an
exported file), the clicker (*Test*, then press its next key: it arrives, the presentation does not
move), the Teleprompter's pace and the clock at 0:00, and the hidden slides it will skip. What
a browser cannot tell (Firefox has no Window Management or Battery) becomes a box to tick; it is
never guessed. *Fine as is* accepts a warning you know about. Below are the things to do by
hand, as boxes: notifications off, other apps closed, screen sharing tested, water, a backup
copy (*Make a backup export* does it), the clicker charged, the room's screen. *Edit the list…*
changes them for this computer (`presenter.preflight.items`), and *This presentation's own…*
adds items to the presentation file (`meta.preflight`, a line each). When all is green it says
**Ready**, and *Start presenting* starts from the first slide with the clock at 0:00. *Run a
30-second dry run* steps the audience's window through the first three slides and back. The
ticks are this run's; the last run's result is remembered in the browser with its date.

![Checklist, ready](../screenshots/preflight.png)

## Shown and hidden, for this run only

The presenter view can change which slides this run shows, without touching the presentation file.
In the filmstrip, every slide has an eye: **hide** takes it out of this run, **show** brings it back,
including a slide the presentation itself hides. Each section has **hide** and **stop after**; stop after
ends this run after that section, so a talk can be cut to the time there is. **H** hides the slide on
show and goes on to the next. While the run differs from the presentation, a bar over the strip says
how, with **Reset**. The audience never sees a hidden slide, and every number and "N / total" counts
only the slides shown. The run is kept if the presenter view is loaded again, and the next
presentation starts afresh. An exported file works the same, except that it holds no hidden slides
to show.

## The filmstrip

Under the slide on show, the presenter view shows a filmstrip: a few slides before and after it
(two each side, three on a wide screen; `"presenter.strip.around"` sets it), the one on show in
the middle, larger and outlined in the accent, those already shown dimmed more than those to
come. It glides as the slides change (not with reduced motion), and a click on a slide goes
there. Each section's slides sit on a faint band with the section's title above, the innermost
one with the sections around it as a quiet prefix ("RESULTS › DETAIL"); the bands alternate, a
new section starts a new band, and the section on show is the lit one. The bar names it too,
with the slide's place in it: "Results · 3/7". Hidden slides are in the strip, hatched and
struck through, and are never gone to. The pictures are the library page's, drawn once and kept;
a slide whose picture is not ready yet shows its title. An exported file carries its own small
pictures (240×135, WebP), drawn by `./slide export` with Chromium as the audience sees each slide, every
step shown; a file exported without Chromium (or with `--no-thumbs`) shows the titles. The strip takes the place of the "next
slide" preview (the next slide is its right neighbour), so the notes beside get that room;
`"presenter.strip": false` brings the preview back.

![The presenter view's filmstrip, by section, the slide on show in the middle](../screenshots/speaker-filmstrip-1366.png)

## Teleprompter (an experiment)

To look close to the camera while reading your notes, press **T** in the presenter view (or its
button in the bar). The notes become a floating panel at the top centre of the screen, right
under a laptop's webcam: big type, about 40 characters a line, with a reading line a third of
the way down. The panel is translucent, the slide showing through it blurred; the slider in its
head sets how much (`"presenter.teleprompter.opacity"`, 0.8), and its head shows only when the
pointer is over it, so it is calm while you speak. The presenter view lays out as always under it,
with the slide, the filmstrip, the clock and the controls. The notes scroll past the reading
line at your reading pace, 140 words a minute to start with; **+** and **-** change it, and the
bar shows it. The pace is kept exactly (the lines holding N words take N ÷ pace minutes to pass
the line), and the speed follows the next two or three lines, smoothed: a dense line passes
slower and a short one faster, without jerks, and the space between paragraphs holds about as
long as an average line. Nothing marks the reading line but the text itself: it is brightest
there and fades gently towards the panel's top and bottom. The other way to pace it is
**steady** (`"presenter.teleprompter.pacing": "steady"`): a constant number of lines a minute
(`"presenter.teleprompter.lpm"`, 20), as an operator scrolls a real prompter, for timing your
presentation by how you spread the text over lines. **Space** pauses and goes on (Space no longer means "next" while it is on: → and
PageDown still do). The wheel or Alt+↑/↓ nudge the notes, and the scroll goes on from there. A
new slide starts its notes from the top; when they run out, it waits.

Write `[pause]` (2 seconds), `[pause 5s]`, `[pause 1.5s]` or `[pause 2m]` in a slide's speaker notes to hold the scroll there
that long, for a question to the room, say (a bare number, `[pause 5]`, is seconds); `[next]` where you move on to the next slide (a quiet "→ next
slide" cue, and the scroll holds there until the slide changes); and `[step]` at each press that shows
the slide's next item (a fragment): the band shows a quiet "▸ click" cue there, told apart from "→ next
slide", and each step forward moves the notes on to the next `[step]`, never back. With a `[step]`
for every step there is a cue at every press; `./slide check` notes a slide that has more steps than cues.
`[step auto]` is a click the Teleprompter does by itself as it scrolls past: a filled "⚡ auto"
chip, apart from the outlined "▸ click" that only reminds you to press. Stepping through a slide's items never sends the notes back to the top; only
a new slide does. Elsewhere the markers show as small chips, never as text. In the editor's notes a cue is a chip too, but shows as its text while the text cursor is on it, to change (a pause's length, say); typed by hand, it becomes a chip when the cursor leaves, as **+ Cue** makes one. Drag the panel by its head to put it anywhere (it snaps to the top centre, the
top corners and the sides) and by its corner to resize it; it is remembered, and a double-click
on its head puts it back at the top. In Chrome and Edge, **Pop out** in its head puts it in a
window of its own that stays on top of other programs (Document Picture-in-Picture), over a
video call next to the camera, say; Firefox has no such window, so there the button is not shown.
It is off by default; `"presenter.teleprompter": true` in Preferences turns it on whenever the
presenter view opens, and `"presenter.teleprompter.wpm"` sets the pace. Planned times per slide
and a rehearsal mode are not built yet.

![The Teleprompter: a translucent panel at the top centre, near the camera, with the reading line and a pause](../screenshots/teleprompter.png)

## The pen: drawing on a slide while presenting

One key takes a tool in hand, the same key or Esc puts it away, and the mouse (or a finger or
pen) then draws on the slide. Arrows, Space, PageUp/PageDown and a clicker still change
slide with a tool in hand. In the presenter view the same tools, colours, line, undo, redo and clear
are buttons in a row of their own under the slide on show, always in sight and never over the slide;
in a narrow window those that do not fit are behind the button with three dots, the tool in hand never. The buttons are large enough for a finger, and while a tool is in hand a finger only draws: a swipe does
not change slide. With the tool put away it does again.

| Key | Tool or setting |
| --- | --- |
| L | laser pointer: a bright dot with a short tail, nothing is left behind |
| P | pen, freehand. While Shift is held the stroke goes on as a straight segment from where Shift went down to the pointer, exactly level or upright when within 3 degrees of it; let go of Shift and the segment stays and freehand goes on from its end, as many times as you like in one stroke; Shift held from the start makes the whole stroke a straight line |
| A | arrow, dragged from tail to head (Shift keeps it to 0, 45 or 90 degrees) |
| R | box (Shift: a square) |
| C | ellipse (Shift: a circle) |
| N | numbered marker (in Read, N is your notes): each press places the next number, 1, 2, 3, on this slide; press where the number is to stand and drag to what it points at for an arrow from it (Shift keeps it to 0, 45 or 90 degrees). Undo takes the last one away and its number is used again; the eraser takes one and the others keep theirs |
| X | eraser: a click or a drag over a mark takes that mark away |
| 1 to 6 | colour: red, orange, yellow, green, blue, and black or white, whichever reads on the slide |
| [ and ] | thinner and thicker, six steps from the thinnest to the thickest; the slider in the stroke button's popup takes any width between |
| D | solid, dashed, dotted (also in the stroke button's popup) |
| Ctrl+Z, or U | take away the last mark on this slide, step by step; Ctrl+Z works wherever the pen's buttons show, U with a tool in hand |
| Ctrl+Y or Ctrl+Shift+Z | bring back what Ctrl+Z took away, in order (clearing the slide is one step); a new mark on the slide ends what can be brought back. Each slide has its own steps, kept when you go to another slide and back |
| Delete | take away all marks on this slide |
| Esc, or the tool's key again | back to the normal pointer |

The audience sees a stroke, an arrow, a box or a circle while it is being drawn, not only when it is done.

Red, blue and black (white on a dark slide) are on the bar. With no tool in hand, or the laser or the eraser, a press on a colour also takes the pen; its key does not, since without a tool the digits are a slide's number. The stroke button beside them, a wave in the colour, width and
type in hand, opens the rest: a preview, the width, the line type, every colour and, behind the plus, one you mix yourself. It
stays open while you try things, until a press outside it, Esc, its button again or a stroke on the slide; the audience never sees it.

In a presentation shown in one window the same bar floats over the slide's lower right. A tool taken by its key shows it folded to one small button with that tool on it; a press unfolds it, and the arrow at the bar's end folds it again, remembered while the page is open. The marker button in the control bar opens it unfolded. It fades out while a stroke is drawn, so you can draw where it sits.
Esc closes an open popup first, then puts the tool away, and only then closes the help or the overview or leaves full screen (in full screen the browser itself takes Esc, except in Chrome and its relatives). L and P are thereby no longer reveal.js's
second keys for "next" and "previous". The colour, width and line keys work only while a
tool is in hand.

Marks are never saved. They stay with their slide while the page is open, so going to
another slide and back shows them again, and they are gone when the page is reloaded.
Nothing is written to a slide file or to git, and thumbnails, the exported file and the PDF
never show them. In the presenter view, marks and the laser made on its large preview of the
slide appear in the audience's window and the other way round; click in the preview
once so that it has the mouse. Over a video the marks lie on top only while a tool is in hand,
so the player stays clickable otherwise. The pen is not there while editing a slide.

![Marks on a slide, with the tool strip](../screenshots/annotate.png)

Moving fast stays fast: a video player loads when its slide has been on screen for a third
of a second, so slides you pass over load nothing, and keys pressed in the presenter view
reach the audience's window at once.

After clicking inside a video the keys go to the video; click outside it to get them back.
For the same reason, moving the mouse inside a YouTube player does not bring up the bar:
the player keeps those movements to itself. Move over the slide around it.
