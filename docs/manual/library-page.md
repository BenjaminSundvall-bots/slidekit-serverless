# Many talks: the list and the search

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

The library page (the page the tool opens on) is laid out as a file manager. On a computer the sections
(Presentations, Slides, Layouts, Themes) are in the side bar under the name slidekit and **+ New**; the search is at the top with Help,
Version history, Preferences and your accounts (the circle: one row per account, Add an account…) at its right; your libraries are tabs under it. On a phone the
sections are a bar at the bottom, one **+** floats above it, and ☰ at the top left holds the rest (what the list
shows, Import presentation…, Fonts…, Version history…, Preferences…, Help, Send feedback…). Each library's tab has
a small mark saying how it is backed up: a laptop (on this device only), a cloud with a tick (backed up to GitHub), a
cloud with an arrow (versions waiting to be sent), a cloud with a warning (the backup needs you). The open tab's ▾
opens the library's menu: its backup line (the repository and the account it is sent as; with several accounts, Use another account…) and what to do about it first, then Show another library beside this one…,
Add a library… and Remove from this device.

**Presentations** is a list of the presentations, one line each: title,
date, number of slides, sections, and when its slides last changed. A click on a column's
heading sorts by it. One presentation is open at a time and shows its slides as small pictures under
their sections' titles; the button beside List | Grid (☰ on a phone) → "Pictures of slides" swaps the pictures for the slides' words. A
presentation you are done with can be archived (Archive in its ⋯ menu, `./slide archive <presentation>`, or
`"archived": true` in its presentation file): it leaves the list until "Archived presentations" is ticked in the same place,
and its slides are still found by the search. Each line's title opens it in the editor, and its ⋯ menu has Open, Present (on this screen; since 2026-12-30), Read, Presenter view (before 2026-12-30: Present on this screen only; only the
presentation, in a new tab), Export… (HTML, PDF, PowerPoint or Beamer), the two kinds of Duplicate and Archive.
A selected presentation's bar has Open, Present, Export…, Archive
and Delete…. Fonts… is under the sections; **+ New** makes a presentation, a slide, a folder, a layout or a theme, and its
**Import presentation…** brings in a PowerPoint or Beamer file. The open library's tab → "Show another library beside
this one…" shows your other libraries side by side with this one. The demo
library offers "Make my own library…".

**Slides** is the library itself: every slide, whether a presentation shows it or
not, with the presentations that do, each a link that opens that presentation at the slide (folders and
filters: the section below). A click on a
slide's title, or Open in its menu, opens the slide by itself in the editor, drawn in the theme of the first
presentation that shows it (else the look of a new presentation), with nothing to present; saving there
asks once when presentations show the slide. Its side bar
names the presentations that show it, each opening that presentation at the slide, or says "Not part of
a presentation"; "Add to a presentation…" shows it in one more (the same file) or starts a new
presentation with it. "New slide…" in the bar makes a slide on its own: a
title, a layout and, if you want, a folder, and it opens by itself in the editor. "Add to
presentation…" makes a presentation show it, and the slide's menu has Open, Rename…, Move to folder… and Delete…, which
deletes the file through the same warning as the editor's: its picture, every presentation that loses
it, and **Delete everywhere** (or **Delete** when no presentation shows it), never on Enter. Deleting a
presentation deletes the presentation only: its slides stay in the library. The warning has one box, not
ticked, "Also delete its N slides that nothing else uses"; a slide another presentation shows is never
deleted with a presentation. Archive instead is beside Delete, and the message afterwards has Bring back. The search box at the top finds it by title, words, path and presentation.

![The slide library](../screenshots/library.png)

### Folders and filters

In the browser version a new slide is not put in any folder: it stands directly in the library's
`slides` folder, wherever it was made (a new presentation's first slide, New slide in the editor, a
duplicate, a copy from another library, an import). No folder is made for a presentation, because a slide
may be shown by many. Folders are yours to make, to keep slides in order by hand.

On a computer the **folders** are listed under Slides in the side bar: All slides, Not in a folder, and
each folder with how many slides it holds; choosing one shows only its slides. On a tablet or a phone the
folder is the button at the left over the list, and its menu holds the same. **+ New folder…** makes one.
A folder's ⋯ (or a right-click; on a phone the end of the folder button's menu) has **Rename folder…**,
**New slide here…** and **Delete folder…**, which takes only the folder away: its slides move out and are
listed under Not in a folder. To
move slides, select them and choose **Move to folder…** in the bar at the bottom (the list of folders,
Not in a folder, and New folder…), drag them onto a folder, or use a slide's ⋯ menu. Presentations keep
showing a moved slide: they name it by its id. Each of these is one step in the version history ("Moved 3
slides to Diagrams"). An empty folder is kept on this device only until a slide is in it, as git keeps
no empty folders. A folder's name is your own words: letters, digits, spaces, `.`, `-` and `_`. A folder
named by a presentation's id, from before slides were kept this way, is an ordinary folder and reads by
the presentation's title.

**Filter** opens one panel that narrows the list; each choice applies at once. The filters that are on
stand as chips over the list, each taken away with a press, with **Clear filters** last, and what holds is
counted ("12 of 340 slides"):

- **Used in**: any, one presentation, not used anywhere, or used in several presentations.
- **Has**: Picture, Table, Code, Maths, Chart, Video or sound, Speaker notes, No speaker notes. Several
  can be ticked, and a slide must have all of them.
- **Layout**: the layouts the library's slides use.
- **Changed**: today, the last 7 days, the last 30 days.
- **From another library** (when the library has copies): the copies, or those whose original has changed.
- **Duplicates**: slides whose content is the same, side by side under one line each, every copy saying
  where it is used. **Keep one…** asks which stays; every presentation that shows one of the others then
  shows the one you keep, and the others are deleted after the usual warning.

**Sort** (beside the folder on a phone, and the column headings on a computer): recently changed, name, most used.
The list says when each slide changed: "Today 09:24", "Yesterday 17:02", "Mon 14:30", then the date.

The folder, the filters, the order and the search are in the page's address, so a view survives a reload
and can be kept as a bookmark. With slides selected the bar offers Move to folder…, Add to presentation…,
New presentation from these (a new presentation that shows the same slides, no copies), Copy to… (another
of your libraries) and Delete…. On a phone, **Select more** in the bar makes each touch add a slide to the
selection.

The search box (key `/`) searches the whole library as you type, whatever section is open: presentations,
slides (also those no presentation shows: the words on the slide, its speaker notes, its path, and the
sections and titles of the presentations that show it), layouts and themes. Every word must be there. What
matches is listed under a heading for each kind, the first six of each, with **Show all N in Slides** to
see the rest in that section. Esc empties the search and the page is as it was. `./slide search swarm robots` does the same in a terminal. The server
keeps the index in memory and reads a file again only when it has changed.

![Slides found by the search](../screenshots/search.png)
