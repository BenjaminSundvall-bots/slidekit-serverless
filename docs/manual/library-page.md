# Many talks: the list and the search

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

The library page (the page the tool opens on) has four tabs. **Presentations** is a list of the presentations, one line each: title,
date, number of slides, sections, and when its slides last changed. A click on a column's
heading sorts by it. One presentation is open at a time and shows its slides as small pictures under
their sections' titles; View ▾ → "Pictures of slides" swaps the pictures for the slides' words. A
presentation you are done with can be archived (Archive in its ⋯ menu, `./slide archive <presentation>`, or
`"archived": true` in its presentation file): it leaves the list until View ▾ → "Archived presentations" is ticked,
and its slides are still found by the search. Each line has Present (the presenter view) and Open
(the editor; its title opens it too), and a ⋯ menu with Read, Present on this screen only (only the
presentation, in a new tab), Export… (HTML, PDF, PowerPoint or Beamer), the two kinds of Duplicate and Archive.
A selected presentation's bar has Open, Present, Export…, Archive
and Delete…. The tabs are
Presentations, Slides, Layouts and Themes, with Fonts… beside them; the bar's New button makes what the tab lists (**New
presentation…**, **New slide…**), **Import presentation…** brings in a PowerPoint or Beamer file, and
View ▾ → "Other libraries…" shows your other libraries side by side with this one. The demo
library offers "Make my own library…".

**Slides** is the library itself: every slide file under its topic, whether a presentation shows it or
not, with the presentations that do, each a link that opens that presentation at the slide. A click on a
slide's title, or Open in its menu, opens the slide by itself in the editor, drawn in the theme of the first
presentation that shows it (else the look of a new presentation), with nothing to present; saving there
asks once when presentations show the slide. Its side bar
names the presentations that show it, each opening that presentation at the slide, or says "Not part of
a presentation"; "Add to a presentation…" shows it in one more (the same file) or starts a new
presentation with it. "New slide…" in the bar, or "+ Slide" beside a topic, makes a slide on its own: a
title, a topic and a layout, and it opens by itself in the editor. "Use
in…" makes a presentation show it, and the slide's menu has Open, Rename… and Delete…, which
deletes the file through the same warning as the editor's: its picture, every presentation that loses
it, and **Delete everywhere** (or **Delete** when no presentation shows it), never on Enter. Deleting a
presentation asks which of its slides go too; a slide ticked there that other presentations show is
named in that warning before anything goes. Typing in the search box narrows the list
by title, path and presentation.

![The slide library](../screenshots/library.png)

The search box (key `/`) searches every slide of the library as you type, also slides that no
presentation shows: the words on the slide, its speaker notes, its path, and the sections, titles and
meta of the presentations that show it. Every word must be there. A slide is listed once and says in
how many presentations it is shown. `./slide search swarm robots` does the same in a terminal. The server
keeps the index in memory and reads a file again only when it has changed.

![Slides found by the search](../screenshots/search.png)
