# Writing slides

- One idea per slide, little text on it; the detail goes in the speaker notes and the reader's text.
- Write one element per line, two spaces of indentation inside `<section>`. The editor writes
  files that way, so a file kept in that form changes by single lines.
- Every thing on a slide is a wrapper, `<div class="el el-TYPE">` holding what it shows; the types are
  text (an equation is text), picture, video, audio, table, chart, code, shape, line, contents and group. The
  wrapper carries the thing's place and size (`style`), `id`, `fragment`, `data-name`, `data-hidden`,
  `data-locked` and its box's look; the element inside carries what it shows (`src`, `alt`, the text).
  Nothing stands bare in the section, an area or a group: `./slide validate` names such an element and
  `./slide migrate <slide>` wraps it. Inside a thing there are no wrappers (a table's cells, a link,
  inline maths, a `<span>`).
- Text: `<div class="el el-text"><h2>…</h2></div>` for the heading, then a text thing holding `<p>`,
  `<ul><li>`, `<b>`, `<i>`, `<a href="…">`. A heading is text: a title is a text thing that starts with one.
- A picture: `<div class="el el-picture"><img src="picture.png" alt="what it shows"></div>`, the file in
  the slide's folder.
- Layouts, as `<section id="…" class="…">`: `title` (h1 and a p), `section` (h2, starts a part),
  `two-col` (h2, then two things side by side; several paragraphs in one column are one text thing;
  a picture beside words is this one), `statement` (one large `<p>` or `<blockquote>` and a smaller `<p>` under it: a
  quote and whose words it is, or a closing line), `blank` (nothing: no areas, no title; every thing on it placed by
  hand with `position:absolute` in its wrapper's style). No class: plain.
- A picture that fills the slide is its background: `data-background-image="photo.jpg"` on the `<section>`, with `class="bg-dark"`
  and `data-background-opacity="0.6"` to darken it under words.
- A YouTube video from a time: `<div class="el el-video"><youtube-video src="https://youtu.be/ID" start="1:15:26"></youtube-video></div>`
  (`end`, `autoplay` too). A local video: `<div class="el el-video"><video data-src="clip.mp4" controls></video></div>`. A sound, its file in
  the slide's folder: `<div class="el el-audio" style="position:absolute; left:80px; top:600px; width:300px"><audio data-src="sound.mp3" controls></audio></div>`
  (a player's bar placed by hand; `data-autoplay` on the `<audio>` starts it with the slide, `loop` repeats it).
- Theme tokens only: sizes `size-xs size-s size-l size-xl size-xxl`; colours `tone-accent tone-muted
  tone-alert tone-ok tone-text tone-heading tone-background tone-panel`, a highlight in one `<mark class="mark-accent">` (any of the eight); fonts `font-heading font-serif font-mono` (a family of its own, `style="font-family:'Carlito'"`, only when the user asks for that font: one of the library's `fonts/` or the tool's); backgrounds on the section
  `bg-accent bg-dark bg-light bg-white`; helpers `meta small left panel accent`. A thing with `fragment` among
  its wrapper's classes (`class="el el-text fragment"`), or a paragraph or list item inside text with
  `class="fragment"`, appears on a key press; a slide needing more (play a video, highlight, things that
  follow by themselves) holds `<aside class="events" hidden>` as its last child instead, one `<p>` per event
  with things named by id, `<p>click: show #chart fade, play #clip</p>` (format/SPEC.md, Events); also
  `at 30s: go next` (moves on by itself), `hover #map: show #legend` and `click #map: …` (the thing's own sequence, apart from the
  slide's clicks: each time one event, in order), `open if presenter: countdown #clock 5:00`,
  `click: add #votes 1, set #msg "Thanks"`. A text thing's wrapper may carry a box: `data-fill` and `data-stroke` (a role or `#rrggbb`), `data-width` and `data-radius` (px), `data-dash` (dash, dot, double), `data-pad` (none, s, m, l). A picture's wrapper may carry `data-radius` (px, `0` square) for corners of its own. A text's or a picture's wrapper, or a shape's `<svg>`, may carry `data-shadow="<x> <y> <blur> <colour> [<n>%]"` and `data-soft-edge="<px>"`; a shape a colour gradient, `data-gradient="90deg, accent 0%, background 100%"` (or `radial, …`), with `data-fill` its first colour; a shape a picture fill, `data-picture="url(photo.jpg)"` (the file in the slide's folder; it covers the shape, cut to its outline). A freeform shape: `data-shape="path" data-path="M 0.5 0 L 1 1 L 0 1 Z"` (M, L, C, Q and Z, absolute, points as fractions of its box). A paragraph or list item's own spacing is in its `style`: `line-height` (a number), `margin-top`, `margin-bottom`, `margin-left`, `text-indent` (px); leave them out for the theme's. A table: `<table class="deck-table">` (the theme's header fill and bands; `plain-rows` beside it without bands; no class: plain). A list's own marks: `style="list-style-type:'■ '"` (or `none`) on a `<ul>` or one `<li>`, `<ol type="a">` (a, A, i, I) and `start="3"`. A titled block (Beamer's block, a theorem): `<div class="el el-text" data-block="block">` (or `alert`, `example`), its first `<p>` the title. Turned or vertical text: `<div class="el el-text" data-direction="down">` (`up`, `vertical` East Asian, `stacked`), placed by hand with a width and height, its lines along the height; text in columns: `data-columns="2"` (or `3`) on the text thing's wrapper. A contents list of the presentation's sections, kept up to date: `<div class="el el-contents" data-contents></div>` (`data-contents="current"` marks the slide's own section). A cross reference to another slide, its number kept right when slides move: `See slide <a href="#quiet-otter" data-show="number">7</a>` (`data-show="title"` for its title). A chart is its numbers, never a picture of them: `<div class="el el-chart"><figure class="chart" data-chart="bar" data-x="Year" data-y="Students">…</figure></div>` (`stacked`, `line`, `pie`), the figure holding a `<figcaption>` (its title) and a `<table>` whose first row is the series' names after an empty cell and each row below a category with a number per series (a point for decimals, no units); a style placed by hand on the wrapper, or none for the layout to place it.
- Code: `<div class="el el-code"><pre><code class="language-python" data-trim>…</code></pre></div>` with `&lt;` and `&amp;` inside.
  `data-line-numbers="3,5-7"` lights lines up.
- Maths: `\( … \)` in a line, `\[ … \]` alone in a paragraph for a display line (centred, larger); an equation standing alone is a text thing holding it, `<div class="el el-text"><p>\[ … \]</p></div>` (there is no equation type). A `$` is only a dollar sign, in a file and in the editor (typing `$…$` makes no maths), so write `\( \)` and `\[ \]`; the older `$$…$$` is still read.
- A table: `<div class="el el-table"><table class="deck-table">…</table></div>` with a `<thead>` row of `<th>` and a `<tbody>`. A cell holds its words as
  they are (lines split by `<br>`), or `<p>`s or a list as a text thing holds them, with no wrapper.
- Shapes and lines: write only the `data-` settings and the box, and the geometry is drawn for you,
  by every page, the exported file and `./slide shot` alike (the editor also writes it into the file):
  `<div class="el el-shape" style="position:absolute; left:…px; top:…px; width:…px; height:…px"><svg class="shape" data-shape="rect|rounded|ellipse|triangle|right-triangle|diamond|parallelogram|trapezoid|pentagon|hexagon|octagon|star|star-6|plus|heart|arrow|arrow-left|arrow-up|arrow-down|arrow-left-right|chevron|pointed-box|callout"
  data-fill="accent" data-stroke="text" data-width="3" data-text="Line one|Line two"></svg></div>`; a line (`line`, `arrow-line`, `arrow-both`, `elbow`) the same in `el el-line`.
  The place is the wrapper's; the shape's settings and words stay on its `<svg>`.
  Colours are the theme's roles (accent, panel, background, text, heading, muted, alert, ok) or `none`;
  a line takes `data-from="0,0.5" data-to="1,0.5"` (fractions of its box) and `data-ends="start|end|both"`, and may carry `data-text` (its words, level at the middle of the line).
  A shape's or line's words are bold; part of them may look different with a paragraph's tags inside `data-text`
  (`data-text="Say <b>this</b> <i>now</i>|<span class=&quot;tone-alert&quot;>red</span>"`, quotes as `&quot;`), and
  `data-weight="normal"` makes the rest not bold.
  Things that move as one are a group: `<div class="el el-group" style="position:absolute; left:…; top:…; width:…; height:…">`
  holding their wrappers, each placed from the group's corner; a group may hold a group the same way.
- Sizes that fit: a table of more than about 6 rows needs `class="deck-table size-s"`, 9 rows or
  more `size-xs`; a list of more than 6 points, `size-s` on the `<ul>`. `two-col` centres both
  columns in the height; `<section class="two-col top">` starts both at the top (a long list beside
  a short one). Always look with `./slide shot` rather than trust the numbers.
- A thing placed by hand: `style="position:absolute; left:120px; top:80px; width:400px"` on its wrapper, in px
  of the 1280×720 slide (960×720 in a presentation with `"size": "4:3"`; also `"16:10"` 1152, `"a4"`
  1018, and a size of its own `"<w>x<h>"` drawn 720 high, `"1080x1920"` 405 wide: keep such things inside
  the narrower width). Prefer the layout's own placing.
- A text of several paragraphs: one `<div class="el el-text">` (its place, if any, in its `style`)
  holding its `<p>` elements, one per line, as the editor writes it when Enter adds a paragraph.
  A text placed by hand fits its text (no height); `data-fit="fixed"` on the wrapper keeps the height in its
  style, `data-fit="shrink"` keeps it and makes the text smaller to fit.
- Any thing's wrapper may carry `data-name="…"` (its name in the editor's Layers panel), `data-hidden` (never
  shown when presenting, kept in its place) and `data-locked` (the editor lets clicks pass through it).
  Order in the file is depth: hand-placed things behind the layout come first, the layout's things
  together, then hand-placed things in front.
- Speaker notes: `<aside class="notes">…</aside>`, last in the slide. Markers for the Teleprompter,
  never shown as text: `[pause]` (2 s) or `[pause 5s]` holds it; `[next]` where the speaker moves to
  the next slide (it holds there, with a "→ next slide" cue); `[step]` at each press that shows the
  next fragment (a quiet "▸ click" cue; a step forward moves the notes on to it). Write one `[step]`
  per fragment, so every press has its cue; `./slide check` notes a slide with more steps than cues.
  `[step auto]` is a press the Teleprompter does itself as it scrolls past (a filled "⚡ auto" chip).
- The reader's text (shown as "slide notes" in the tool): `<aside class="lecture-notes">`
  with `<p>`, `<ul>`, `<strong>`, `<em>`, links and maths, before the notes. Exports and Read show it.
- `<section … data-export="presenter-only">` keeps a slide out of what readers get (the HTML file, the PDF); a
  PowerPoint or Beamer file has it as an ordinary slide unless `--no-presenter`.
- A value of the presentation inside a slide: `<span data-meta="date"></span>` (title, short_title, author, date, event).
- References: every work cited is one BibTeX entry in the library's `references.bib` (at its top; a
  presentation's own folder may hold a `references.bib` that adds or overrides). Look there first
  (`grep -n "title = " references.bib`); add a missing entry at the end, a field a line, key
  `familyYEAR` (`lamport1978`, then `lamport1978b`), with `doi` where there is one. Never write the
  reference's text into a slide: `<cite data-ref="lamport1978"></cite>` where it is cited (empty: the
  tool draws "(Lamport, 1978)" or "[3]"), `data-page="12"` or `"12–14"` for a page, `data-ref="a, b"`
  for several. A picture from elsewhere: `data-ref="key"` on its `<img>` or `<figure>`, or
  `data-credit="Photo: A. Person, CC BY 4.0"` without an entry. In slide notes cite the same way.
  The presentation decides the look: `"references": {"style": "author-year" | "numeric", "show":
  "both" | "footnotes" | "slide" | "none", "order": "appearance" | "alphabetical"}` (library.json the
  default); the References slide at the end is made by the tool, never written by hand. A key that
  no .bib has shows as "(key?)" and `./slide validate` warns about it.
- Never write code into a slide: no `<script>`, no `<iframe>`, `<object>` or `<embed>`, no `on…` handler
  (`onclick`, `onerror`, `onload`), no `javascript:` address. The tool removes them before it draws a slide
  (everywhere: the editor, presenting, Read, pictures, exports) and `./slide validate` reports each as an
  error. A video is `<youtube-video src="…">` or `<video>`, another slide shown live a slide link; the tool
  makes their players itself.
  The one exception is a slide Benjamin asks to run code (a live demo, a widget): the browser version runs a
  slide's `<script>`, handlers and `javascript:` links where the slide is shown, while Preferences → Slides
  run their code is on (`docs/manual/by-hand.md`, "Code in a slide": how it finds its slide, what still goes).

## With the user

1. Read `presentations/<name>/brief.md` if there is one. If it is marked `UPDATE ME` or a
   question is open, ask; never invent a purpose or an audience.
2. Propose an outline in the conversation, a line per slide: an existing slide by id
   (`./slide search`) or the folder a new one would get. Wait for an OK; the user's version wins.
   When the work was handed to you with the outline already given (by the user, or by another
   session acting for them), that is the OK: go ahead without waiting.
3. Make the missing slides with `./slide new` and add existing ones with `./slide add`. Set the
   sections (`./slide section`) before you look at any slide: the section bar and the footer's
   numbers are part of each slide's picture.
4. Look at every slide you changed with `./slide shot` and fix what you see.
5. A slide with uncommitted changes (`git status --porcelain -- <folder>`) or whose last commit
   has no `Co-Authored-By: Claude` line is the user's own: ask before rewriting it. A slide other
   presentations show changes for all of them: ask, or copy it first.
6. Commits, if the user asks you to commit (never push): one commit per change a person would name,
   with only the files you changed (`git add -- <those paths>`, never `git add -A`). Subjects start
   as the tool's do: `slide: <title> [<id>]`, `presentation: <name>: <what>`, `look: <theme or layout>`,
   `library: <what>`; end the message with a `Co-Authored-By: Claude …` line. Leave the tool's
   trailers (`Slide-Deck-…`) to the tool, and never write `auto …` subjects or the `Slide-Deck: auto` trailer:
   they mark the tool's automatic commits. Thumbnails are not in git; never commit them.
