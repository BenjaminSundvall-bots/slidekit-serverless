# How it is built

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

HTML presentations on reveal.js, built so that a new presentation is put together quickly from old
ones. There are two kinds of thing, and they are kept apart:

- A **slide** is a folder in the library, always: `slides/<id>/slide.html` (or inside folders of your
  own, `slides/<folder>/<id>/slide.html`), with
  everything the slide uses beside it (pictures, videos, data, code, sources), named in
  `slide.html` relative to the folder (`<img src="robot.svg">`). `slide.html` holds the slide's
  content, its layout, its speaker notes and its slide notes, and knows nothing about any
  presentation. Its identity is its **id**, two plain words on its `<section id="quiet-otter">`,
  which is also its folder's name and never changes. Its **name**, what the library and the
  outlines show, is its own (`data-name` on the section), else its first heading or words.
- A **presentation** is a folder, `presentations/<name>/`, with one JSON file, `presentation.json`, its
  brief and `exports/` (its exported copy, not in git) beside it. Its id (`"id": "brave-lynx"`) names it
  everywhere (links, chats, the History panel), so its folder can be renamed or moved by hand. It is the glue: the
  presentation's title and other meta, its theme, its footer, and its **outline**, which names the
  slides the presentation shows by id (`{"slide": "quiet-otter"}`), in order and in sections. It
  holds nothing of any slide.

So every slide is reused by naming it. A slide shown in three presentations is one folder named in
three outlines, and a change to it shows in all three. A copy is another folder with an id of
its own. Because presentations name slides by id and never by path, a slide's folder or a whole folder of slides
can be moved or renamed in a file manager, with `git mv`, or on the library page, and no presentation
notices.

The work is done on three pages, each with its own files, which share only `app/core/` (the
server's file API and the outline as a tree) and `app/theme/` (how a presentation is drawn):

| Page | Address | What it is for |
| --- | --- | --- |
| Library | `/` | every presentation, and on its second tab every slide, with its folders and filters |
| Editor | `/editor/?talk=<name>` | a presentation's outline at the left, and the slide to work on, or the whole presentation's handout as one document |
| Viewer | `/presentations/<name>/` | the one viewer of a presentation, in the mode its address names: `?present` the Presenter view, with the presentation in a window of its own for the audience; `?read` Read, the presentation as a reader has it (slide notes, Your notes, search; `?study` still works); `?single` the presentation on this screen only; nothing: the presentation as it is shown |

An exported file is this same viewer compiled into one page (see [Sharing](sharing.md)), so what
the editor's Present shows and what an exported file shows never diverge. The old addresses
`/presenter/?talk=<name>` and `/handout/?talk=<name>` still lead to the presenter view and to
Read. No page loads another page's code; they reach each other by these addresses and
through the files the server reads and writes.

What a slide holds is never run. A slide may come from someone else (a shared library, an imported
presentation, HTML pasted in), and the pages run with the right to change your files, so every slide is
drawn without `<script>`, `<iframe>`, `<object>`, `<embed>`, `on…` handlers (`onerror`, `onload`…) and
`javascript:` addresses: in the editor, when presenting, in Read, in pictures of slides, on paper and in
an exported file, which is written without them. A link, a picture, a shape, a video and maths are drawn
as written; a YouTube video gets the tool's own player as before. A file that holds a script is left as
it is: the editor says once that the slide holds a script, which slide-deck does not run, the Code view
shows it, and `./slide validate` names it as an error.

![The library page](../screenshots/picker.png)
