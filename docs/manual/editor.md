# The editor: where a presentation opens

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

"Open" on a presentation's line in the library, a click on one of its slides there, "New presentation…" (a title in your own words
and a theme chosen from cards; the file name is made from the title, under "File name") and
a link to it all open the presentation's editor, `/editor/?talk=<presentation>`. The presentation's outline is at the left, the
slide you are working on in the middle, always editable (see [Editing a slide](editing-a-slide.md)), and
across the top a bar with the way back to the presentations, the presentation's title, the editing
tools and **Present** (see "Presenting from the editor"). `/presentations/<presentation>/` only shows
the presentation, with nothing of the editor loaded.

![The editor page: the slide list, the slide, the bar](../screenshots/editor-main.png)

**Renaming a presentation.** Click its name in the bar and type: Enter or clicking elsewhere saves the
new title (a version of its own), Esc leaves it as
it was. The file keeps its name, so nothing that names it breaks. Beside the box,
**Rename the file too…** asks for a file name (made from the title), says what points at the
file (its brief, its chats with Claude, Claude's suggestions, exported files, any file in the
library that names it in its text) and how each is handled, and then renames
`presentations/<name>/presentation.json` in one commit that git sees as a rename, so `git log --follow`
keeps its history; the editor opens again on the new name.

**The slide on screen**: the status bar has a small number with a mark, how many presentations show
the slide. Hovering says which; a click lists them, each opening that presentation at this slide.
Where the slide is kept (its folder and id) is under the slide at the right, with Move to folder…;
see Editing a slide. Both follow the slide as you move.

## Preferences

The cog in a corner of the bar (library, editor, presenter view, Read)
opens **Preferences**, a popup with six tabs. Everything in it is the tool's own
pages, never the slides: their colours, fonts and keys are their theme's and the presentation's.

- **Colours.** Dark, Light or System (System follows the computer between the two), and a
  colour scheme for each mode. Built in: *Blackboard and chalk* (the default, dark and light),
  *Gruvbox* dark and light, *Dracula*, *Catppuccin* Mocha, Macchiato, Frappé and Latte, *One
  Dark* and *One Light*. Each takes its published palette; where a colour falls short of WCAG
  AA on a surface it stands on, it was nudged lighter or darker, and the scheme's file says
  which and by how much (`"nudged"` in `app/core/schemes/<name>.json`). A scheme under the pointer in the list is shown on the page until you move off it. **New scheme…**, last in a mode's list, copies the
  chosen scheme into one of your own and opens an editor in the popup: every token by role
  (surfaces, text, accent and focus, meanings and diffs, the code pane) with a colour picker
  and its value as text, the whole page as the live preview while you edit, a warning for each
  pair below AA, ↺ per colour and **Reset all** back to the scheme it came from, rename and
  delete. It is saved as you go.
- **Fonts and size.** The pages' font and the code pane's (a family from this computer's list,
  or any name), the code pane's size, the size of Read's text, and the size of the bars and panels.
- **Editing and presenting.** For the editor: the Code panel's width, whether the Chat panel is
  open, the floating toolbar, smart guides, distances while dragging, snapping, the Coming soon
  entries, smart paste, and whether new things are placed by hand or by the layout. For the
  Presenter view: the notes' size, the side's width, the Teleprompter's settings, whether the
  audience's window is offered, and the filmstrip.
- **History.** Automatic or Manual version history for this library, and when a visit to a slide
  becomes a version (after a pause, and at most after a set time).
- **Keys.** Every shortcut is a named action, shown one mode at a time: Editor, Slide list,
  Library, Presenter and Read, opened on the page you are on. The search goes through every mode.
  **+** records a key (press it), **×** takes one away, and a key bound to two actions that would
  both hear it is flagged.
- **About.** The version, the format it reads and writes, where the library, the tool and your
  preferences file are, and the licence.

What you set is marked *set by hand* with a ↺ back to the default. Each tab has **Reset
this tab**; Keys has **Reset this mode** and **Reset all keys** instead. **Open settings.json…**
beside the popup's title opens your preferences file in your computer's editor for it. Choices are remembered in a file, so every browser on the computer agrees, and
every open page follows a change at once (a hand edit of the file within a few seconds).

**The file.** `~/.config/slide-deck/settings.json` holds only what differs from the
defaults; a missing key is its default and `{}` is a valid file. Every key, its default and
what it means are in `app/core/settings.defaults.jsonc`, written to be copied from line by line.
Keys are flat, so a copied line works as it is:

```json
{
  "mode": "system",
  "scheme.dark": "gruvbox-dark",
  "scheme.light": "catppuccin-latte",
  "font.code": "JetBrains Mono",
  "font.code.size": 14,
  "ui.scale": 1.15,
  "keys.editor.history": ["J"],
  "keys.presenter.next": ["ArrowRight", "ArrowDown", "Space", "PageDown"]
}
```

A key is written as the browser names it (`S`, `/`, `ArrowLeft`, `PageDown`, `F5`, `Escape`,
`Space`), after any of `Mod+` (Ctrl, ⌘ on a Mac), `Alt+` and `Shift+`; `[]` unbinds an action.
A value that is not valid (a mode that does not exist, a number out of range, a key that is not
one) is named in the popup and ignored, and the default stands; a file that is not JSON at
all is reported and leaves everything at its defaults until it is fixed. Comments and trailing
commas are read, but the popup writes plain JSON. Colour schemes of your own are files in
`~/.config/slide-deck/schemes/` (`{"title", "mode", "based_on", "tokens": {"bg": "#…", …}}`;
the tokens and the contrast pairs are listed in `app/core/schemes/roles.json`). Last of all,
`~/.config/slide-deck/chrome.css` is loaded after everything, for anything else in CSS, for
example `:root, :root[data-ui] { --ui-accent: #d2462f; --ui-focus: #d2462f; }`. Automatic or Manual history, and the cap of an entry (`merge_minutes`), are the library's own
settings (its `library.json`; Preferences → History shows and switches the mode). The handout (the editor's Slide notes focus and the handout page) is always paper, a light page with dark ink, whatever the mode or the presentation's theme, on screen and in print.

![Preferences, the Colours tab](../screenshots/preferences.png)

![Editing a scheme of one's own: the page is the preview, a pair below AA is warned about](../screenshots/preferences-scheme-editor.png)

![The editor in Gruvbox dark](../screenshots/editor-gruvbox-dark.png)

![The editor in Dracula](../screenshots/editor-dracula.png)

![The editor in Catppuccin Latte](../screenshots/editor-catppuccin-latte.png)

The default scheme, before and after it replaced the first blue on near-black:

![The editor before: blue on near-black](../screenshots/ui-before.png)

![The editor now, dark](../screenshots/ui-dark-editor.png)

![The editor now, light](../screenshots/ui-light-editor.png)

![The library page, dark](../screenshots/ui-dark-library.png)

![The library page, light](../screenshots/ui-light-library.png)

## Presenting from the editor

**Present** (F5 or Ctrl+Enter) shows the presentation from its first slide on this screen, full screen (since
2026-12-30; Edit in the bar comes back; Esc only leaves full screen). **Presenter view** is the other entry in the ▾ beside it (Shift+F5 opens it at the slide you
are on), and the control bar's switch goes from one to the other during a presentation. With the presenter view the presentation opens in a window of its own for the audience:
move it to the projector and press F in it for full screen. The tab you pressed Present in
becomes the presenter view, which is where you work while you talk: the slide on show, large
enough to draw on, the next slide, your speaker notes with the slide notes folded under
them, and one bar along the bottom that is always shown:

| In the presenter view's bar | What it does |
| --- | --- |
| ‹ 12 / 31 › | previous and next (← →), and the slide's number among those shown |
| ⏶ ⏷ | the first slide of the section before and after (Shift+↑ Shift+↓) |
| overview | the overview, in the presenter view only (O); a click on a slide takes the audience there. Typing there searches it (see below) |
| laser, pen, arrow, box, circle, numbered marker, eraser | the pen (L P A R C N X; again, or Esc, puts the tool away), drawn on the large slide; Shift held makes a straight segment in the pen's stroke |
| red, blue, black, and one button for every other colour | for the tool in hand (1 – 6); the last button opens orange, yellow, green and two sliders for a colour of your own, and keeps the one you chose while the page is open |
| the line | a sample of the line as it is now; a click opens the three widths and the three line types (also [ ] and D). Colours and line are greyed with no tool in hand |
| undo, redo, clear | take away the last mark on the slide (Ctrl+Z, or U), bring it back (Ctrl+Y or Ctrl+Shift+Z), both greyed when there is nothing to do, or take away all of them (Delete) |
| black or white screen | the audience's screen goes black and back (B or .), or white (W or ,); your own still shows the slide |
| the slide's video (under the slide, when it has one) | play or pause for the audience (V), from the start the slide gives it, 10 s back or on, sound off or on, and where it is (m:ss / m:ss); a slide with several videos has a list to choose one |
| clock | the time since the start and the time of day; pause and start again, and back to 0:00 |
| Teleprompter | the Teleprompter on and off (T); the button says its name |
| Audience window | one button, lit while the window is open. A click opens the audience's window at the slide on show, its marks with it; a click again closes it (the presentation goes on here). Its hover text names the window to share in Teams, Zoom or Meet: "Audience View: …" |
| End | ends the presentation, at once (Q asks first) |

Along the top is **the bar the presenter view shares with Read**: the presentation's name and where
you are, the Checklist and the cog. The switch between Slides, Presenter and Read is in the control bar along the
bottom (see [Presenting](presenting.md)), with the keys (?). *Read* (or S) opens Read right there, at the slide on show, to
look something up or read ahead: the presenter view goes on underneath (the clock, the audience's
window, a clicker), and nothing you read there reaches the audience; a small "Live: slide 7" in
Read's bar says where they are. *Presenter* (or S again) comes back to the slide the audience
sees and says how to go to the one you were reading (its number, then Enter). With no
audience's window open yet, it simply comes back at the slide you read. The button at the left
of the bar opens the **contents** over the slide: the sections and their slides, the one on
show lit; a click takes the audience there too, as a click in the filmstrip does.

The presenter view is the viewer's cockpit, laid over the editor; opened by its own address
(`/presentations/<presentation>/?present`, or "Present" in the library) it does the same without the editor,
and offers to open the audience's window.

**Present is a split button**, as Google Slides' "Slideshow ▾" and PowerPoint's Slide Show
are. Its main part always does the same, from the start: the presentation on this screen, full screen
(F5 or Ctrl+Enter; since 2026-12-30, before that the presenter view). It never turns into whatever was used last, which would surprise
you right before a presentation; the preference `presenter.default_mode` (`cockpit`, `single` or
`read`) changes what it does, and its hover text says what that is. The ▾ beside it lists
every way to open the presentation, each with its key: *On this screen* (F5: the presentation full screen in
this tab, for presenting straight from a laptop; ← →, B and W, a slide's number and Enter, Esc to leave), *On
this screen, from this slide* (Alt+F5), *Presenter view* (from the start; F5 only when the preference says
`cockpit`), *Presenter view, from this slide* (Shift+F5), *Read* (Alt+Shift+F5, in a new tab) and *Export…*. All of them
are the same viewer. The two find each other by the presentation's name, so a
window that was closed can be opened again with the window button.

Presenting starts at once: the slide's picture is shown in the click and the presentation takes its place when
it is drawn; with the pointer resting on Present it is made ready before you click. The preference *Keep the
presentation ready* (`"presenter.keep_ready": true`, off by default, never on a phone) keeps "on this screen
only" loaded behind the editor after you have used it once, made again after each save; it uses more memory.
The notes can have more room: the left edge of the side with the notes is dragged to make it
wider, the edge between the next slide and the notes gives the notes more height (a
double-click on it folds the next slide away, and brings it back), and A− and A+ beside "Speaker
notes" set their type size. This browser remembers all three.

The audience's window shows the slides and nothing else: the section bar and the footer, but
no bar of buttons, no pen strip, and no pointer once the mouse has rested for two seconds.
Nothing of the editor is loaded in it, and hidden slides are not in it. Every mark and the
laser drawn in the presenter view show in it as they are made. It still takes keys and a
clicker, as a fallback: what they do (a slide, a mark, B) shows in the presenter view at once.
A presentation that is only shown, and an exported file's Present mode, are the only window there is,
so they keep their bar and the pen strip.

**In a meeting** (Teams, Zoom, Google Meet), share one window, not the whole screen: the one named
*Audience View: \<the presentation's name\>*. The title stays the same on every slide, so it is easy to find in the
list of windows. Yours, with the notes, is *Presenter View: \<the presentation's name\>*. Keep the audience's
window open beside or behind the others; many meeting apps show nothing of a window that is minimised.

**Videos** play in the audience's window and are started from the presenter view. When the slide
on show has a video, a strip under the large slide plays and pauses it (V; Space stays "next"),
starts it again where the slide starts it, goes 10 seconds back or on, turns the sound off and
on, and shows where it is. What the video does there, also when it is clicked in the audience's
window, shows in the strip. The presenter view's own pictures of the slide never play and never
make a sound. A YouTube player is steered with YouTube's own messages; while it is still loading
the button shows that it waits, and a press is done as soon as the player is ready. A video file
plays from any point because the server hands out parts of a file. A browser plays sound only
after something was clicked or pressed in that window; until then a video file plays without
sound and the strip says so, so press F in the audience's window (full screen) before the presentation.

**Q**, in the presenter view or in the audience's window, asks first, in the presenter
view only, never on the audience's screen: *Stop presenting (Q)* has the focus, so Enter ends it, and so does Q
again; *Cancel (Esc)* goes on. The question stays until it is answered, and the other keys work meanwhile. **End**, E in the audience's window,
or closing that window ends the presentation: the audience's window closes and you are back where you
started presenting: the editor or Read, on the slide where the presentation stopped, or the library page. Started from
its own address, it ends in Read. A small message there says how long it ran
("Presentation ended, 0:11") and goes by itself after 8 seconds, or at once with its × or Esc; its button, *Resume from slide 12*,
presents again from that slide with the audience's window, the clock going on from that time and the
slides hidden for that run still hidden. *Present on this screen only* (Edit in the bar comes back) says the same.
The time is not kept anywhere. If the browser blocks the new window, a line says so: allow pop-ups for
the page (the icon in the address bar) and press Present again. If the slide you were on has
unsaved changes the presentation shows it as last saved, and a line says that too.

The outline at the left is the presentation's presentation file drawn as a tree, sections inside
sections included, and it is where the presentation's disposition is changed. Several slides can be
chosen at once, and what is done then is done to all of them as one change:

| In the outline | What it does |
| --- | --- |
| click, ↑ ↓, Home, End | choose the slide to work on |
| Ctrl+click, Shift+click, Shift+↑ ↓, Ctrl+A | choose several slides; Esc goes back to one |
| drag, Ctrl+↑ / Ctrl+↓ (Alt+↑ / Alt+↓ too) | move what is chosen, also into and out of sections |
| a click between two slides (or above the first, below the last) | the insertion line, as PowerPoint's: no slide selected, the slide just above it shown (the first slide for a line above it); Enter or Ctrl+M adds a slide there, Ctrl+V pastes copied slides there, Slides from the library inserts there, Delete does nothing; ↑ ↓ go to the slide above or below, Esc or a click anywhere else (the slide, a panel, the menus) clears it and lights the slide on show again. On hover (and on the line) three small buttons sit centred on it: New slide, Slides from the library, Add section (then click where the section ends, or Enter for all that follows, ↑ ↓ to move the end, Esc to cancel; then type its name). A section's ⋯ has Set where it ends…; a slide's menu End "…" here and Take into "…" up to here |
| a click on a section's heading | select the section itself (lit as a slide is): Delete asks whether to keep its slides (Enter) or remove them with it (a tickbox also deletes the files of those no other presentation uses), F2 or Enter renames, Esc lets go; Ctrl+click and Shift+click choose its slides; its ⋯ (or a right-click) has Select slides in this section |
| the caret before a section's name, ← → on a selected section | fold the section to its heading with its number of slides (PowerPoint's Collapse), or open it; ↑ ↓ pass a folded section as one stop, and it opens by itself when the slide on show is in it; its ⋯ has Collapse all sections and Expand all sections. Remembered in this browser, never in the file |
| double-click a section's title, F2 | rename it |
| drag a section's heading | move the section with all it holds |
| right-click a section | move up or down, merge with the section above, remove the section and keep its slides |
| the eye beside a slide (no key by default; Preferences → Keys gives it one) | hide what is chosen, or show it again; a hidden slide's number is struck through. The eye shows at the picture's top right corner under the pointer |
| Enter, Ctrl+M | a new slide after this one |
| Ctrl+D | duplicate what is chosen into files of their own (independent copies) |
| Ctrl+C, Ctrl+X, Ctrl+V | copy, cut and paste slides: pasted as independent copies, here or in another presentation |
| right-click, or the menu key | new slide, duplicate slide (a file of its own), duplicate as linked slide (the same file once more), copy, paste, paste as linked slides, hide slide, move to a section, link into another presentation, unlink (a copy just for this presentation), new section from here, remove or delete (the same question as Delete) |
| Delete, Backspace | asks: remove what is chosen from this presentation (Enter; the files stay in the library), delete the slide files (the delete warning first, below), or Cancel (Esc) |
| New slide and its ▾ (in the bar) | a new slide after this one, the ▾ choosing its layout or "Slides from the library…" (it holds what its layout's areas start with, in most the title's grey words "Click to add title", shown while editing and never presented; an empty area shows nothing, and what is inserted goes in the first empty one. A layout's own picture area starts with "Click to add picture": a click on the picture's box, Insert → Picture, paste or drop fills it; a new text box starts as "Click to add text" too, and a text box emptied by typing shows its placeholder again, while Delete removes it); **Slides from the library** (below) |
| Ctrl+Z, "Undo" | take the last change to the outline back |

**Slides from the library** (PowerPoint calls it Reuse slides) shows every slide of the library
as a grid of cards: its picture, its title, its folder small and grey under it (its id on hover), and at the picture's
bottom right a chain with how many presentations use it (a slide this presentation shows already says "in this talk").
A card's three buttons (insert linked, insert a copy, preview) show at its top right under the pointer. The search runs in
the page on every keystroke, with nothing asked of the server: titles count most, then ids, paths and
folders, then the slides' words, then their notes; a match at the start of a word counts more, and
letters in order find a title or a path too ("hdng" finds "A heading…"). The matched letters are
marked. The chips are the library page's folders (All slides, Not in a folder, each folder); a chip, or
`folder:name` in the search, narrows to a folder. With nothing typed it
shows the slides changed most lately, then those used most, then the rest. Pointing at a card
(or moving to it with the arrow keys) shows its buttons: **Insert linked** (the same file, so an
edit shows everywhere), **Insert copy** (a file of its own) and **Preview** (the slide large, as
its presentation shows it, with its notes; ← and → step through the results, Esc goes back). Enter inserts
linked, Shift+Enter or C a copy, Space previews; Ctrl+click and Shift+click choose several, and
they go in in the order chosen. Pictures load as cards come into sight; a slide no presentation shows has
its title and first words instead. Over a library of 1,461 slides a keystroke is searched and drawn
in about 8 ms (at most 14 ms in the check).

![Slides from the library: a grid searched as you type, with the matched letters marked and a card's buttons](../screenshots/reuse-slides.png)

**Linked slides.** A slide that other presentations show too is one file: the list marks it
with a chain, and hovering names where else it is ("Linked: also in Robots, Fia. Edits show
there too"). This is what Google Slides calls linked slides; "Unlink" in the menu gives this
presentation a copy of its own.

**Removing or deleting.** Delete asks what is meant, with the chosen slides as pictures. Removing
(the default, Enter) takes the chosen places from this presentation and leaves the files in the
library; the question says when a slide also stands at other places of this presentation, which stay.
**Delete slide file…** goes on to the warning every permanent delete of the tool shares: the slide's
picture and name (its id small beside it where two have one name), what goes, and every other
presentation that would lose it, at which slides, each a link to look at first ("Used in 2 other
presentations: Robots, slide 4; Fia, slides 2, 9", then "They lose the slide too"), or "No
other presentation shows it". Its red button says what it does: **Delete everywhere** when other
presentations lose the slide, **Delete** when none does. Enter never presses it (Enter there is
Cancel, which has the focus); Esc and Cancel close it. A deletion is one commit: the files and every
reference to them in every presentation that shows them, so no presentation is left naming a file
that is gone. git keeps every version, so a deleted file can be restored from the library's history;
nothing in the editor brings it back.

A slide the presentation shows at several places carries "×2" (or more) in the outline, and the
editor says "appears 2 times in this presentation" beside the slide's name: a change made at
one place is saved to the one file and shows at every place.

Taking a slide out of the presentation and deleting its file are two different actions. The first
removes a line of this presentation's outline, the one at the place chosen, and nothing else. The second removes the file from the
library, says first which other presentations show it, and takes it out of their outlines
too when you go on.

Every one of these rewrites the outline in `presentations/<presentation>/presentation.json`, as you could do by
hand or with `./slide`; only a new slide, a duplicate and a deletion touch files in `slides/`.
A change is applied at once and recorded as one commit that says what it was, and the presentation
is drawn again in place: the page is not loaded again and nothing flashes. If the slide in the editor has unsaved changes you are asked
about them first, as when you go to another slide. A deleted file is not brought back by
Ctrl+Z; git has it.

A **hidden** slide stays in the outline, dimmed and without a number, but is not presented,
not exported (snapshot file or PDF) and not counted in the slide numbers. Hidden
is `"hidden": true` on the slide's line in this presentation's outline, never anything in the slide's
file, so a slide can be hidden here and shown in another presentation. `./slide hide <presentation>/<n>` and
`./slide show <presentation>/<n>` write it, and `./slide list` marks hidden slides.

A section of another presentation is used by naming its slides: "Duplicate…" on the library page
copies a whole outline, and in the editor the slides are added from the library and put in a
section. There is no section that follows another presentation's section as slides are added to it
later.

The pictures are kept in `thumbnails/` and drawn again only for a slide that changed, by one
headless Chromium that draws them one after another (about a tenth of a second each) and is stopped
a minute after the last one. They are drawn in the background, before a page asks for them: when the
server starts, after a pull, and a few seconds after any change (a slide saved, a presentation
reordered or given another theme); a picture still missing when a page asks is drawn first. Drawing needs uv and Playwright's Chromium; without them the library page shows each
slide live in a small frame, which is slower.

**Each slide also keeps a picture of its own**, `thumbnail.png` in its folder, so a slide no
presentation shows has one too. Slides from the library and the library page's Slides tab show it, and so do
the presentations' rows and search results wherever every presentation showing the slide has the same
theme (they then load a file that is always there, kept by the browser, so pictures show as you
type). It is drawn
a few seconds after you last saved the slide, never while saving, in the theme of the presentation you
saved it from (or of the presentation that shows it and changed last; the neutral generic theme for a
slide in no presentation), without footer text. It is not in git (each library's `.gitignore` has
`slides/**/thumbnail.png`): a fresh clone draws them in the background when the server starts, those
asked for first, and so is one older than its slide's file (changed by the chat, git or by hand);
`./slide thumbnails` draws every missing one at once (`--all`: every one again).
The presenter view's filmstrip and the overview keep the
presentation's own pictures above, which show the slide as it is in that talk: its number, section
bar and footer.
