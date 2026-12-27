# Writing slides, by hand or with Claude

Everything here works by hand: `./slide new`, edit files in `slides/` and the presentation's
`presentations/<name>/presentation.json` in any editor, and look in the tool (<https://benjaminsundvall-bots.github.io/slidekit-serverless/>, which shows
the library once it has synced). `./slide …` here is the command line of a clone of the tool, written since 2026-12-26
as `python3 -B app/cli/main.py slide …`, on a library that is a folder on the computer; `./convert DIR import|export` is
the PowerPoint and Beamer converter. Claude is an add-on for drafting, never a
requirement, and every file it writes is an ordinary slide file that can be changed by hand
afterwards.

## Slide files

One folder per slide in the library, `slides/<topic>/<id>/` (format 2.0; a library not yet migrated keeps the
folders it has), always: `slide.html` in it,
and everything the slide uses beside it (pictures, videos, data, code, sources). The topic is
a folder named for what the slides are about. The slide's identity is its id, two plain words
on its `<section id="quiet-otter">`, which is also its folder's name, and presentations name it by
that id alone, so a slide (or a topic) can be moved to another topic by hand, with `git mv`, `./slide
move` or the library page, and no presentation breaks. What the slide is called is its name,
`data-name` on its section (`./slide rename`, the library card's Rename…), else its first heading,
never where it stands in a presentation; the order and the sections are the outline's business (README shows a
presentation file). A slide no presentation names is simply in the library, which is how to park one.
`slide.html` holds only the slide's content, no page around it. The tutorial's slides,
`slides/tutorial/`, show one of each kind to copy from.

The rule: `slide.html` is one `<section id="…">`, the slide itself. Keep its id: never change
it and never copy it to another slide (`./slide new` and `./slide copy` give fresh ids; a
folder copied by hand gets a fresh id with a notice when the library is next read, and a
`slide.html` without an id gets one).

- Every thing on the slide is a wrapper, `<div class="el el-TYPE">` holding what it shows (text, an equation
  among it, picture, video, audio, table, chart, code, shape, line, contents, group). The wrapper carries the thing's
  place and size (`style`), `id`, `fragment`, name, hidden, locked and box's look; the element inside what it
  shows. Nothing stands bare in the section, an area or a group (`./slide validate` says so, and
  `./slide migrate <slide>` wraps it); inside a thing there are no wrappers.
- Text: `<div class="el el-text"><h2>…</h2></div>` for the heading, then a text thing holding `<p>`, `<ul><li>`,
  `<b>`, `<i>`, `<a href="…">`.
- A picture: `<div class="el el-picture"><img src="picture.png" alt="what it shows"></div>`, with the file in the slide's own folder, beside `slide.html`. Any file of the slide is named relative to its folder; a file another slide uses is copied into this one's folder, never named across folders.
- Layouts, as `<section id="…" class="…">`: `title`, `section`, `two-col`, `statement`
  (a quote or a closing line), `blank` (no areas: all placed by hand); no class: plain. README has the table;
  `app/theme/layouts/<name>.json` defines them. A picture that fills the slide is its background: `data-background-image`.
- `<div class="el el-video"><youtube-video src="https://youtu.be/ID" start="1:15:26"></youtube-video></div>` is a player that
  loads only while its slide is shown. `start` and `end` take seconds or h:mm:ss; `autoplay` exists.
- `<div class="el el-video"><video data-src="clip.mp4" controls></video></div>` plays a local file (in the slide's folder) without the internet.
- `<div class="el el-audio" style="position:absolute; left:…px; top:…px; width:300px"><audio data-src="sound.mp3" controls></audio></div>` is a sound
  from the slide's folder (Insert → Audio… in the editor, or drop the file on the slide), a player's bar placed by
  hand; `data-autoplay` on the `<audio>` starts it with the slide, `loop` repeats it.
- Helper classes: `meta` (small muted text), `small`, `left`, `panel`, `accent`. A thing with
  `fragment` among its wrapper's classes, or a paragraph or list item inside text with `class="fragment"`,
  appears on a key press.
- Events, when a slide needs more than things shown on a click (a video that plays, a highlight, things
  that follow by themselves): the editor's Events panel (Slide → Events), or by hand
  `<aside class="events" hidden>` as the section's last child, one `<p>` per event, things named by id:
  `<p>click: show #chart fade, play #clip</p>`, `<p>after 2s: show #why</p>`, `<p>end #clip: highlight #why</p>`.
  Also `at 30s` (a time on the slide), `hover #map` and `click #map` (the pointer over a thing, a click on it: that thing's own sequence, apart from the
  slide's clicks, one event each time in the list's order, as PowerPoint's triggers; a tap on a touch screen), `countdown #clock 5:00`,
  `set #msg "Done"`, `add #votes 1`, `go next` (`at 30s: go next` moves the talk on by itself), and `if presenter` or
  `if audience` after the trigger (`open if presenter: show #reminder`).
  The list replaces the fragments on that slide (format/SPEC.md, Events).
- Text in its text style, which the theme draws: `<h2>` a heading (`<h3>`, `<h4>` smaller), `<p>` normal text,
  `<p class="subtitle">` and `<p class="caption">`, `<blockquote>` a quote. To change how every heading looks, change
  the theme's Text styles (View → Edit the theme, or `"styles"` in its theme.json), not each slide: a slide's own
  class or style wins over its text style, which wins over the theme (docs/TEXT-AND-LAYOUT.md, section 8).
- Code in `<div class="el el-code"><pre><code class="language-python" data-trim>…</code></pre></div>`; write `&lt;` and `&amp;` inside it.
- A table: `<div class="el el-table"><table class="deck-table">…</table></div>` with a `<thead>` row of `<th>` and a `<tbody>`; the theme styles it. A cell
  holds its words as they are (lines split by `<br>`), or `<p>`s or a list as a text thing holds them, with no wrapper.
- A shape or line: draw it in the editor (Insert ▸ Shape, Line or arrow), or write `<div class="el el-shape" style="position:absolute; …"><svg class="shape" data-shape="…" data-fill="accent"></svg></div>` by hand (a line in `el el-line`; the shape's settings stay on its `<svg>`): the geometry is drawn from the `data-` settings on every page. Its words are `data-text` (lines split by `|`); a word in bold, italic, a colour or a link takes a paragraph's tags inside it (`data-text="Say <b>this</b>"`, with `data-weight="normal"` when not all of them are bold). A colour gradient is `data-gradient="90deg, accent 0%, background 100%"` (a CSS angle, or `radial, …`) with `data-fill` its first colour; a picture filling the shape is `data-picture="url(photo.jpg)"`, the file in the slide's folder (it covers the shape, cut to its outline; `data-fill` stays the colour a reader without it draws); a shape (on its `<svg>`), a picture or a text (on its wrapper) may have `data-shadow="0 4 12 #000000 35%"` (x, y, blur in px, a colour, its opacity) and `data-soft-edge="8"` (px). A freeform shape is `data-shape="path" data-path="M 0.5 0 L 1 1 L 0 1 Z"` (SVG path data of M, L, C, Q and Z, its points fractions of the box), drawn in the editor with Insert ▸ Line or arrow ▸ Freeform shape. Things that move as one: Ctrl+G in the editor, or a `<div class="el el-group">` placed by hand holding their wrappers, each placed from its corner (a group may hold a group). `two-col top` starts both columns at the top.
- Maths between `\( … \)` or `\[ … \]`. A single `$` is left alone. A `<script>` does not run (see below).
- Speaker notes, seen only in the presenter view (S): `<aside class="notes">…</aside>`.
- Markers in the notes, for the presenter view's Teleprompter, written in the notes' text: `[pause]` (2 seconds) or `[pause 5s]` holds the scroll for that long; `[next]` marks where you move on to the next slide: the Teleprompter shows a quiet "→ next slide" cue there and holds until the slide changes; `[step]` marks each press that shows the slide's next item (a fragment): the Teleprompter shows a quiet "▸ click" cue there, told apart from "→ next slide", and each step forward moves the notes on to the next `[step]`, never back. Write one `[step]` per fragment, so there is a cue at every press (`./slide check` notes a slide with more steps than cues). `[step auto]` instead is a click the Teleprompter does itself as it scrolls past: a filled "⚡ auto" chip, told apart from the outlined "▸ click" reminder. Stepping through a slide's items never sends the notes back to the top; only a new slide does. In the editor's notes and the presenter view they are small chips; they never show to the audience, in the handout or in an export without notes (the notes are the speaker's only).
- The slide notes, what is said on the slide written out for readers: `<aside class="lecture-notes">`  with `<p>`, `<ul>`, `<strong>`, `<em>`, links and maths, placed before the speaker notes. It is
  never shown on the slide; the handout page, an exported file's Read mode and `./slide export <name> --pdf` show it with the slide.
- `<section data-export="presenter-only">` keeps a slide out of the handout page and of exports, except an export that includes your speaker notes (`--with-notes`, and a PowerPoint file unless `--no-notes`).
- Exports: `./slide export <name>` one HTML file, `--pdf` paper, `--pptx` a PowerPoint file (with the speaker notes; `--no-notes` without), `--beamer` a .tex for
  pdflatex (run it twice); `./slide import <file.pptx | file.tex>` brings one in as a new presentation (a PowerPoint file in its own
  look: its colours and text sizes in the theme of its own that holds its fonts, its layouts the library's, its master's
  things on each slide as "From the slide master"; `--plain` for the library's usual theme instead; `--theme` still taken).
  An imported slide reused in another talk takes that talk's theme with Slide → Use the presentation's theme. Each comes
  with a list of what was simplified (`<name>.pptx.txt`, `<name>.tex.txt`, `presentations/<name>/import-report.md`);
  read it, and keep to the elements above, which carry best. README, "PowerPoint, Google Slides and Beamer".
  An import's fonts go into a theme of its own, and the report names each font drawn in a stand-in of the same
  widths; a font for the library goes in its `fonts/` folder, never fetched from the web without asking.
  A font of its own for some words or a whole text (the editor's font list, or by hand) is manual formatting,
  `style="font-family:'Carlito'"`, above the text style and the theme; prefer the theme's classes
  (`font-heading font-serif font-mono`) unless the user asks for that font.
- Slide size: `"size": "4:3"` in the presentation's file (or `"16:10"`, `"a4"`, or a width and height of its own such as
  `"1080x1920"`: each side 96 to 5376 px, the longer at most 4 times the shorter; none is 16:9, 1280×720), File → Slide size…
  in the editor (Custom for one's own). Every size is drawn 720 px high (1080x1920 is 405 px wide); a 4:3 slide is 960 px wide, so place things by hand within it. A slide reused in a
  narrower presentation draws a thing placed past its right edge smaller; keep hand-placed things inside 960 px when a slide
  is meant for both. Imports keep a file's 4:3, 16:10 or A4.
- Turned or vertical text and columns are a text thing's own, on its wrapper: `<div class="el el-text" data-direction="down">` (`up`,
  `vertical` for East Asian writing, `stacked`) placed by hand with a width and height (its lines run along the height),
  and `data-columns="2"` (or `3`) for text running on from one column into the next. Both go to and from PowerPoint;
  Beamer turns a turned box placed by hand and runs the rest across in one column.
- A chart is its numbers, never a picture of them: `<div class="el el-chart"><figure class="chart" data-chart="bar" data-x="Year" data-y="Students">…</figure></div>`
  (`stacked`, `line`, `pie`), the figure holding a `<figcaption>` for its title and a `<table>` whose first row is the series' names (its first
  cell empty) and each row below a category with a number per series. Give its wrapper a style placed by hand, or none for the
  layout to place it. It goes to PowerPoint as its own chart and back; Beamer shows the table. Insert → Chart… in the editor.
- Never write a presentation's title, date, number or section into a slide: a slide knows nothing
  about the presentations that show it. The footer shows them per presentation; inside a slide,
  `<span data-meta="date"></span>` (title, short_title, author, date, event) is filled for
  each presentation from the `meta` of its presentation file.
- Cite by key, never by writing the reference out: the work is an entry of the library's
  `references.bib` (BibTeX), the slide says `<cite data-ref="key"></cite>` (`data-page="12"` for a
  page), a picture from elsewhere carries `data-ref="key"` or `data-credit="…"`. The presentation's
  `"references"` decides author-year or numeric, footnotes or a References slide (README, References
  and citations).
- Never write code into a slide: no `<script>`, `<iframe>`, `<object>`, `<embed>`, `on…` handler or
  `javascript:` address. A reader takes them out before it draws the slide (format SPEC §6, "What a
  reader must not run") and `./slide validate` reports each as an error.
- Write one element per line with two spaces of indentation inside `<section>`. The editor in
  the browser writes files that way, so a file kept in that form changes by single lines.

## The optional brief

`./slide new` puts a short template beside the presentation file, `presentations/<name>/brief.md`:
purpose, audience, occasion, key messages, material, style. Nothing reads it automatically
and nothing complains when it is empty or deleted. The presentation's outline is the `"outline"` of
its presentation file; there is no second outline to keep in step with it.

## With Claude (add-on)

1. Read `presentations/<name>/brief.md`. If it is marked `UPDATE ME` or a section is still a
   question, ask Benjamin; never invent a purpose or an audience.
2. Propose an outline from the brief, in the conversation: one line per slide, one idea per
   slide, and for each line either a slide the library already has, by id (`./slide search`,
   `./slide list --library`) or the path a new one would get.
3. Wait for Benjamin's OK on the outline. He changes it freely and his version wins.
4. Write the missing slides (`./slide new <topic>/<name> --title "…" --to <name>`, which prints the new id) and add
   the existing ones (`./slide add <name> <id>`). Little text on the slide;
   the detail goes in the speaker notes.
5. Never rewrite a slide Benjamin has edited by hand without asking. A slide is his when it has
   uncommitted changes (`git status --porcelain -- <folder>` prints a line) or when its last
   commit has no `Co-Authored-By: Claude` line (`git log -1 --format=%B -- <folder>/slide.html`).
   A library slide that other presentations show is changed for all of them: ask, or copy it first.
6. Run `./slide check <name> --browser` and fix what it reports.

Slide notes can be drafted the same way: ask Claude to "draft the slide notes for slides 3 to 8
of `<name>`" and it writes an `<aside class="lecture-notes">` into each of those slides' `slide.html`, from
the slide, its speaker notes and the brief. Read and correct them in the editor's Slide notes focus
(E, then Ctrl+Shift+H); step 5 holds for slide notes too.

These six steps are not in CLAUDE.md.
