# slide-deck

> **Serverless rewrite in progress.** The tool is being moved from a local Python server to a service worker, so it
> runs from any static host with nothing to install: the pages are unchanged, and `app/server/` (its README says
> how) answers what `app/backend/` did, over files kept in the browser. Try it at
> <https://benjaminsundvall-bots.github.io/slidekit-serverless/>. Backing a library up to GitHub (Back up to GitHub…: Sign in with GitHub, or a key) is new and has not
> yet been tried against GitHub itself. Not there yet in the browser: PDF export (print the exported file), the chat. PowerPoint and Beamer conversion stays a command-line
> tool (`./convert DIR import|export`, on a library that is a folder on your computer).


A slide tool where you make each slide once and every presentation that needs it points to it.

**▶ [Try the pitch](https://ailab-tools.gitlab-pages.liu.se/slide-tool/)** in your browser, with nothing to install. It was made with this tool.

[Install](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/) · [Tutorial](https://ailab-tools.gitlab-pages.liu.se/slide-tool/tutorial.html) · [Docs](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/tools.html) · [Manual](docs/manual/README.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Feedback](https://gitlab.liu.se/ailab-tools/slide-tool/-/issues/new)

## What it does that PowerPoint does not

**One slide, many presentations.** A slide is a small folder of its own, and a presentation is a
short list of the slides it shows. A slide used in three talks is still one slide, so fixing it in
one of them fixes it in all three. Building a new talk is mostly picking slides you already have,
and a copy is there for when one talk needs its own version.

![Picking slides from the library: insert linked, or as a copy](docs/screenshots/reuse-slides.png)

- **Find any old slide by typing.** The search reads the words, the notes and the names of every
  slide you have ever made, whether a presentation shows it or not.
- **Every old version is kept.** Each edit is a version you can look at, compare and bring back.
  The store is git, kept with the library in your browser, and in your own GitHub repository if you sync.
- **Readers follow along on a phone.** Read shows a presentation one slide at a time with your
  slide notes under it, and readers can keep notes of their own.
- **Sharing is one file.** An export is a single HTML file that opens with a double-click on any
  computer; for paper, print it from the browser.
- **Plain files you own.** Slides are short HTML and a presentation is JSON, readable without the
  tool. It works with no internet and no account once the page has been opened.

![Read: a slide with its slide notes, as readers get it](docs/screenshots/study.png)

## What you already expect

The editor works the way PowerPoint and Google Slides do, with the same keys where they agree:
click to select, click again to type, drag to move. It has themes and layouts, pictures, video,
tables, charts, shapes, code and maths, references from BibTeX, a presenter view with speaker
notes, a timer and a pen, and it opens and writes PowerPoint and Beamer files.

![The editor](docs/screenshots/editor-main.png)

![The presenter view: the slide, the speaker notes, the slides around it](docs/screenshots/present.png)

Not everything is here yet. The [roadmap](ROADMAP.md) says what is planned, and the editor shows
planned commands stamped SOON.

## Install

Open <https://benjaminsundvall-bots.github.io/slidekit-serverless/> in a browser: nothing to install.
The library page offers to make your library, kept in the browser, with the pitch and the tutorial in
it. Open the tutorial and change things. Back up to GitHub… keeps a library in a GitHub repository of your own.

The local install (the Python server, the launcher window, the .deb and Arch packages) was removed on
2026-12-26; the Python that is left is the converter (`./convert DIR import|export` for PowerPoint and Beamer) and the reference the browser backend is checked against.

Developers run the same pages from a clone with `node tests/server/static.mjs 8790 /tool/` and open <http://127.0.0.1:8790/tool/>.

## Where to read more

- The [docs site](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/tools.html) lists every
  tool, key and setting, and has a page for people coming from PowerPoint. It is made from the
  code, so it is never behind it.
- The [manual](docs/manual/README.md) explains each part in long form.
- [How it is designed](docs/DESIGN.md) and [the file format](format/SPEC.md) are for the curious.

## Status

Version 0.5, in development. It is for trying out and telling us what you think: things still
change between versions, and the [changelog](CHANGELOG.md) says how. Feedback goes to
[an issue](https://gitlab.liu.se/ailab-tools/slide-tool/-/issues/new), or View → Send feedback… in the tool.

Free software under the [MIT licence](LICENSE). The LiU logos are LiU's own.
