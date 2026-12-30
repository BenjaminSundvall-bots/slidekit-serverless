# The slide notes, and reading a presentation

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

A slide can carry its **slide notes**: what you say on it, written out for someone who reads
the presentation afterwards. They are an `<aside class="lecture-notes">` in the slide's own file, before
the speaker notes, written by hand or in the editor's Slide notes focus:

```html
<div class="el el-text"><h2>Kinetic energy</h2></div>
<div class="el el-text"><p>\( E = \tfrac{1}{2} m v^2 \)</p></div>
<aside class="lecture-notes">
  <p><strong>Definition.</strong> The kinetic energy of a body of mass \( m \) …</p>
</aside>
<aside class="notes">Ask who remembers the derivation.</aside>
```

The slide notes are never shown on the slide. The presenter view shows them under the speaker
notes, folded ("Slide notes, as readers get them"). Because they are in the slide's file, every
presentation that shows the slide has them. `./slide list` marks the slides that have them and
the search finds their words. Speaker notes stay what they were: reminders for you, shown only in
the presenter view.

So there are three kinds of notes, each with one name on screen. **Speaker notes** are the
presenter's cues under each slide. **Slide notes** are the written text that goes with each
slide, read as one document in Read, the handout and the PDF. **Your notes** are what a reader
writes for themselves in Read, kept in their browser and never in the slide's file. (Slide notes
were called lecture notes until 2026-12-03; the file still says `lecture-notes`.)

**Read** is the presentation for learning from, in the same shell as the presenter view: the same
bar along the top, the same control bar on the slide with its switch between Slides, Presenter and Read (S opens the presenter view), Back and Forward after a jump (Ctrl+← Ctrl+→) and *Copy link* in its place box (the link button at the top copies the same link), the same colours and type, the same
keys for moving (→ ↓ Space Enter for the next, ← ↑ Backspace for the previous, Shift+↑ ↓ by section, O for the overview, searched by typing). In the
middle is one slide at a time with its slide notes under it, on paper, in a column of about
70 characters made for reading at length; the slide stays in view while the text under it
scrolls. At the left are the **contents**: the sections and their slides, the one shown lit, a
filled dot on each slide already seen ("5 of 16 seen"), a pencil on each with a note of your
own. Read remembers where you were and opens there next time, with a line that offers
the beginning instead. The bar has a search over the slides, their slide notes and your notes
(/), the overview, *Your notes*, and a print menu: *Print* and *Print with your notes* print the whole
presentation with its slide notes, and *Download your notes* and *Load notes…* take your notes
out and back in. To scan the whole presentation, use the overview (O) and the search.
While someone presents from the tool, a *Follow the lecture* button keeps pace with the speaker;
stepping on your own pauses it.

**Swipe from slide to slide.** Each slide's page (the slide, its slide notes and your notes) is
one page of a strip you swipe sideways: a finger, a touchpad's two-finger swipe, a touch screen; the
arrow keys and buttons move it too. A page scrolls up and down on its own, and only a sideways
gesture changes slide; typing in your notes or selecting text never does. The slide stays at the
top while you read: on a phone it shrinks to about half as the text scrolls under it. **F** (or the
slide's full-screen button, or a double tap) shows the slide alone, as large as the screen allows,
with a small ✕; Esc comes back, and arrows and swipes still go from slide to slide. On a phone held
upright it says once that sideways the slide is larger.

**A link to one slide.** A slide's id after `#` opens the whole presentation at that slide, in Read:
`…/presentations/pitch/?read#formal-note` in the tool, or `…/pitch.html#formal-note` for an exported
file, and from there everything works as usual. The link follows the id, so moving slides about never
breaks it. Read keeps the address on the slide shown, so copying the address shares that slide, and
the print menu has *Copy link to this slide*; so does the editor's slide menu (right-click). A
presentation published somewhere says where in its file (`"meta": {"public_url": "https://…/"}`),
and the editor then offers that link too: the pitch's is the address it was first published at. `?present#formal-note`
opens the presenter view there. A link to a slide the presentation (or the exported copy) does not
have opens at the start, and says so.

**Your notes, if you want them.** Beside the slide, as tall as it and in view while you
read, is a panel for your notes on that slide ("Your notes for this slide" while it is
empty). It is saved as you type, slide by slide, and needs nothing else. It is a convenient
alternative for those who want to try taking notes here, not a replacement for paper or any
other way: one click on its × or N hides it, and it stays hidden (on every presentation, in this
browser) until the *Your notes* button or N brings it back, with nothing said about it in the
meantime. The contents follow: with the notes off there are no empty
note boxes anywhere. On a phone the notes are under the slide and fold away with a tap on
"Your notes"; the contents slide in from the left.

![Read: contents, the slide, your notes beside it, the slide notes under it](../screenshots/study.png)

![The presenter view, in the same shell](../screenshots/present.png)

![Read on a phone: the notes under the slide, folded with a tap](../screenshots/study-phone.png)

The reader's notes never leave the reader's computer: they live in that browser's storage,
and the file asks the network for nothing. The panel says so. They are the reader's own file,
easy to take out: *Download your notes* writes them as Markdown (the presentation's title, then each
slide's number and title as a heading with the note under it) and *Load notes* reads such a
file back, on another computer or into a newer copy. An exported file keeps them under the
presentation's name and the moment it was exported, so two copies keep apart; a newer copy of the same
presentation opened for the first time starts with the notes of the newest earlier one, and says so. A note belongs to its slide,
not to the slide's number: it stays with the slide when you reorder the presentation and export
again, since a slide is recognised by its id, which stays when its folder moves; files exported
before slides had ids kept notes under the path, and are matched to the id. Notes on a slide that is no longer in the presentation
are kept and come last in the download, under "Notes on removed slides". A slide with a
note has a pencil in the contents, a ring on its dot in the section bar and a mark in the overview.

**Read served live** (`/presentations/<presentation>/?read`, "Read" in the library, or *Read*
under the editor's Present ▾) is the same code on the presentation as it is now, without
the speaker notes and the presenter-only slides. A slide is named in its address by its id
(`&slide=bold-falcon`; its path works too), never by its number. The pen works there too. A
reader's notes are kept in the browser under the slide's id; marks are not kept, and are
gone when the page is closed. The line under the notes says so, in full on hover.

![Read served live: a reader's own note beside the slide, the slide notes under it](../screenshots/handout-app.png)

Neither Read nor the snapshot contains the editor, and only a snapshot made with
`--with-notes` has the speaker notes. A slide the audience should not get is written as
`<section data-export="presenter-only">` and is left out of both.
