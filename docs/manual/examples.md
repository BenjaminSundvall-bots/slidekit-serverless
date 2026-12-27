# The examples: the pitch and the tutorial

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

The tool comes with two presentations, both made with it. The first is **Make each slide once**
(`presentations/pitch/`, slides in `slides/pitch/`, its theme `pitch`): why one would use slide-deck
rather than PowerPoint or Google Slides, in five parts (the problem, superpowers, feature parity, how it works, get
started) that can stop after about 1, 3 or 5 minutes, then an optional how-to section. Slides for one
audience (teachers, researchers, developers, students) are hidden until shown for a room, and a small
QR code in every slide's corner opens the talk on the phones in the room. It has one slide on when the
usual tools are the better choice. It is the first thing to open, and it is on the web
as well: [ailab-tools.gitlab-pages.liu.se/slide-tool](https://ailab-tools.gitlab-pages.liu.se/slide-tool/) (the
tutorial beside it, [tutorial.html](https://ailab-tools.gitlab-pages.liu.se/slide-tool/tutorial.html)), made by
`.gitlab-ci.yml` on every push to main. The address is the GitLab Pages pattern; it works once the site is live.

The second is **slide-deck: a tutorial** (`presentations/tutorial/`,
slides in `slides/tutorial/`). It teaches the tool by being an example of it: about thirty
slides in seven sections (Getting started, Building a presentation, Slides, Script, Presenting live,
Sharing, History and safety), ten minutes to click through. Every slide uses what it
describes: each layout explains when to pick it, one section holds a section of its own, one
slide is hidden and one is shown twice. Every slide has slide notes that explain it in
full, so the tutorial in Read is the manual (and its PDF, from a clone: `./slide export tutorial --pdf`).

A library of your own starts empty; its library page then offers "Start with the examples",
which copies both into it as presentations you can change and take slides from (one commit, and
the pitch opens), and "New presentation".

![The tutorial in the overview](../screenshots/tutorial.png)
