# The manual

**This is the old README's text as of 0.5, kept but not maintained page by page.** Where it and the generated
[Quick reference](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/keys.html) disagree, the Quick reference wins.

**Since 2026-12-26 the tool is a page:** <https://benjaminsundvall-bots.github.io/slidekit-serverless/>, with nothing to install. Your libraries are kept in the
browser and are backed up to GitHub (Back up to GitHub… on the library page). These pages were written for the installed tool, so three things
to know while reading them: a `./slide …` command is the command line of a clone of the tool (`python3 -B app/cli/main.py slide …`);
`./run`, `./install` and `./uninstall` are gone; and the page in the browser does not yet make a PDF (print the exported file),
has no Chat panel, and does not import PowerPoint or Beamer files (`./convert DIR import|export` does, on a library folder).

Everything the tool does, in long form. The [README](../../README.md) is the short version, and
three pages on the [docs site](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/) are made
from the code at every change, so they are never behind it:
[every tool](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/tools.html),
[every key and setting](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/keys.html) and
[coming from PowerPoint](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/powerpoint.html).
Where a page here and one of those disagree about a key or a tool's name, the generated page is right.

## Getting going

- [Installing](installing.md): there is nothing to install; where the tool is, and where your library is kept.
- [The examples](examples.md): the pitch and the tutorial that come with the tool.
- [How it is built](how-it-is-built.md): slides, presentations, and the three pages.

## Making presentations

- [The library page](library-page.md): the list of presentations, every slide, and the search.
- [The editor](editor.md): where a presentation opens, its outline, Preferences, presenting from it.
- [Editing a slide](editing-a-slide.md): selecting, typing, the tools, Auto and Manual, history, maths.
- [Reusing slides, and several libraries](reuse.md): one slide in several presentations, linked or copied.
- [Themes, layouts and code](themes.md): choosing and making a theme, layouts and their areas, fonts.
- [By hand, start to finish](by-hand.md): a slide and a presentation as files, the command line, references.

## Showing and sharing

- [Presenting](presenting.md): the keys, the checklist, the filmstrip, the Teleprompter, the pen.
- [The slide notes, and Read](reading.md): what readers get, on a screen or a phone.
- [Sharing](sharing.md): one file anyone can open, and paper.
- [PowerPoint, Google Slides and Beamer](powerpoint-beamer.md): sending slides out and bringing them in.

## Under it

- [Where things are](where-things-are.md): your library, its folders, git and what is never touched.
- [How light it is](how-light.md): what loads, and measuring it yourself.
- [With Claude, if you want](claude.md): the skill, the Chat panel, comments for Claude.
- [Where the parts come from](parts.md): reveal.js, KaTeX and the rest.

For developers: [the design principles](../DESIGN.md), [the decisions](../DECISIONS.md),
[the file format](../../format/SPEC.md) and [the checks](../CHECKS.md).
