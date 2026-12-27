---
name: slide-deck
description: Make, change and check presentations in a slide-deck library (plain HTML slide folders with two-word ids, presentation JSON files, themes and layouts) with ./slide (./slide new, ./slide shot and the rest). Use when the user asks for slides, a presentation, a lecture or a presentation, to add, reuse, reorder or fix slides, speaker notes or slide notes (once called lecture notes), to make a theme or layout, to send a presentation as PowerPoint or Beamer or bring one in, or works in a folder holding slides/ and presentations/.
---

# slide-deck

slide-deck is a slide tool whose presentations are plain files the user owns. You change those files
directly; the tool (a page in the browser, https://benjaminsundvall-bots.github.io/slidekit-serverless/) shows every change once the library has synced. Everything works by hand
too, so what you write must stay readable and editable by a person.

## Where things are

- **The tool**: three folders up from this skill's base directory (`…/slide-tool/plugin/skills/slide-deck`
  → `…/slide-tool`). Its commands: `<tool>/slide` (`new`, `export` and the rest), `<tool>/run`.
- **The library** (the user's slides and presentations): a folder with `slides/` and `presentations/`,
  usually `~/slide-deck`. `python3 -B <tool>/app/cli/main.py slide library` prints which one is open. Work there, never
  in the tool's folder.
- `./slide X` in this skill is written `python3 -B <tool>/app/cli/main.py slide X` since 2026-12-26 (the `./slide` file was
  removed; the commands are the same), on a library that is a folder on this computer, usually a clone of the
  repository the user's browser syncs with. `<tool>/convert DIR import|export` converts PowerPoint and Beamer.
- Run the tool's commands by their full path, one command per call, from wherever you are:
  `python3 -B /home/me/ailab-tools/slide-tool/app/cli/main.py slide library`, never `cd <tool> && …`. They find the
  library themselves (SLIDE_DECK_HOME, else the user's settings), and a permission list can name them.

## The file model, in short (the format: `<tool>/format/SPEC.md`; validate with `<tool>/slide validate`)

- A **slide** is a folder, always: `slides/<topic>/<id>/slide.html` (the folder is its id; its name
  is `data-name` on its section, else its first heading; never rename the folder), with every file it uses
  beside it (pictures, videos, data), named relative to the folder: `<img src="robot.svg">`.
- `slide.html` is one `<section id="quiet-otter" …>`: the id is two words and is the slide's
  identity. **Never change an id, never copy one to another slide.** `./slide new` and
  `./slide copy` give fresh ids; a slide.html without an id gets one when the library is read.
- A **presentation** is a folder, `presentations/<name>/` with `presentation.json` (an id, `"id": "brave-lynx"`, never to change or copy; title, meta, theme) and an outline that
  names slides **by id only**: `{"slide": "quiet-otter"}`, in sections
  `{"section": "Method", "items": [ … ]}`. A slide shown in three presentations is one folder; editing
  it changes all three. Copy it when one presentation needs its own version.
- A slide can be moved to another topic and a topic renamed freely (`./slide move`, `./slide move-topic`,
  `git mv`, a file manager): presentations name ids, so nothing breaks. The slide's own folder keeps its id's name.
- **Comments** on a slide live in `comments.json` in its folder, never in slide.html:
  `{"comments": [{"id": "c1", "on": "<element id>", "text": "…", "kind": "note" | "todo", "resolved": true, "answer": "…"}]}`
  (no `"on"`: the whole slide). Asked to "do the comments", carry out each open `"todo"` on its
  element, then set `"resolved": true` with a one-sentence `"answer"`; leave `"note"`s alone.
  A comment with `"area"` (`[x, y, width, height]`, a place on the slide) or `"marks"` (pen
  strokes, arrows, boxes; 1280×720 coordinates) is about what they point at: look first with
  `./slide shot <presentation> <slide id> --comments` (each comment's marks carry its number).
  A PowerPoint export carries them as PowerPoint's comments, and a PowerPoint import brings its comments in.

## Writing a good slide (details: references/writing-slides.md)

- Every thing on a slide is a wrapper, `<div class="el el-TYPE">` (text, an equation among it, picture, video, audio,
  table, chart, code, shape, line, contents, group) holding what it shows: `<div class="el el-text"><h2>Why</h2></div>`.
  Its place, size, step (`fragment`), name and box's look are on the wrapper. Nothing stands bare.
- One element per line, two spaces of indentation inside `<section>`; little text on the slide.
- Layout as the section's class: `title`, `section`, `two-col`, `statement`, `blank` (none: plain); a
  library may add its own. A picture that fills the slide is `data-background-image` on the section.
- Theme tokens, never pixel sizes or colour codes: `size-s size-l size-xl`, `tone-accent
  tone-muted tone-alert tone-ok`, `font-heading font-mono`, `bg-accent bg-dark bg-light bg-white`.
- Text styles, which the theme draws: `<h1>` title, `<h2>` heading, `<h3>` subheading, `<h4>` small heading,
  `<p>` normal text, `<p class="subtitle">`, `<p class="caption">`, `<blockquote>` quote. Change a style's
  look in the theme's `theme.json` (`"styles"`), not on each slide. What wins: the element's own classes
  and style, then its text style, then the theme, then the tool's defaults.
- Shapes: write the `data-` settings (`<div class="el el-shape" style="…"><svg class="shape" data-shape="ellipse" data-fill="accent"></svg></div>`);
  the geometry is drawn for you. Tables: `<div class="el el-table"><table class="deck-table">…</table></div>`, `size-xs` from about 9 rows.
- Speaker notes in `<aside class="notes">` (only the speaker sees them; `[pause]` or `[pause 5s]`
  holds the Teleprompter, `[next]` marks the move to the next slide, `[step]` each press that shows the next fragment: one per fragment; `[step auto]` a press the Teleprompter does itself); the text for readers in `<aside class="lecture-notes">`, before the notes.
- Nothing about a presentation in a slide: `<span data-meta="title"></span>` (title, author, date, event) is filled per presentation.
- Cite, never type a reference out: the work goes into the library's `references.bib` (BibTeX; look
  for the entry there first, add it at the end if missing, key `familyYEAR` as `shannon1948`), and the
  slide says `<cite data-ref="shannon1948"></cite>` (`data-page="12"` for a page, `data-ref="a, b"` for
  several). A picture's source: `data-ref="key"` or `data-credit="Photo: A. Person, CC BY 4.0"` on the
  `<img>` inside its wrapper. The tool draws (Shannon, 1948) or [1], the footnotes and the References slide itself; how is
  the presentation's `"references": {"style": "numeric", "show": "slide"}`. Details: references/writing-slides.md.

## Making a presentation from scratch

When writing or reshaping a talk, read references/presenting.md first: the story, stages that can
stop, the language, cues and the room, as learned from real talks.

```
<tool>/slide new robots-2027 --title "Robots that fight"   no slash: a presentation, presentations/robots-2027/ + a title slide
<tool>/slide new robots/why --title "Why robots fight" --to robots-2027     a slash: a slide (prints its id); the talk shows it
<tool>/slide search gripper                                 slides the library has already (by words or id)
<tool>/slide add robots-2027 quiet-otter --section "Method" show an existing slide
<tool>/slide section robots-2027 add "Method" 2 4           a section of slides 2 to 4
```

`./slide new <name>` also writes `presentations/<name>/brief.md` (purpose, audience, key messages) and the
theme `generic` unless told otherwise. Set sections before taking any shot:
they change every slide's header and footer. Then fill each new `slide.html`. Reuse before writing: search the library first, and copy
(`./slide copy`) rather than change a slide other presentations show, unless the user wants all changed.
More commands: references/commands.md.

## Sending it elsewhere, bringing it in

```
<tool>/slide export robots-2027 --pptx            a PowerPoint file, text editable (Google Slides opens it), hiding nothing; --no-notes --no-presenter for a copy to hand out
<tool>/slide export robots-2027 --beamer          a Beamer .tex: pdflatex it twice in exports/
<tool>/slide import "Robot fights.pptx"           a .pptx or .tex as a new presentation (Google Slides: download as .pptx first)
```

Each writes a list of what was simplified (`<name>.pptx.txt`, `<name>.tex.txt`,
`presentations/<name>/import-report.md`): read it and tell the user what it says. Opened in
PowerPoint at a first look only and not in Google Slides; a Beamer export compiles with pdflatex: say so. After an import, look at its slides
with `./slide shot` before changing them.

## Check your work, every time

- `<tool>/slide shot <presentation> <n | id | topic/id>` draws a slide to a PNG and prints its path:
  Read the picture. Look for overflowing text, overlap, low contrast, before saying you are done.
- `<tool>/slide check <presentation>` names missing slides and files.
- `<tool>/slide validate` checks the whole library against the format: fix every error it names.

## Rules

- **Never push** (no `git push`); commit only when the user asks, or let the editor's chat do it;
  the library's commit convention is in references/writing-slides.md (With the user, 6).
- **File over app**: plain files the user can read and edit; no generated blobs, no frameworks, no new dependencies.
- Never change the tool's own folder; stay in the library.
- A slide with uncommitted changes or a last commit without `Co-Authored-By: Claude` is the user's own:
  ask before rewriting it.
- Ask about purpose and audience when they are not given; never invent them. When you were handed
  the work with the outline given (by the user, or another session for them), go ahead without asking.

Every feature of the tool, for questions about it: references/features.md.
