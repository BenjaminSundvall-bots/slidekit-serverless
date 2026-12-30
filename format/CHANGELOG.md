# The format's changelog

Changes to the slide-deck format itself (format/SPEC.md, the schemas, the rules), newest first. The
tool's changes are in the top-level CHANGELOG.md. During development the schema, the code and the
prose change in the same commit; format-check fails when they do not agree.

## 2.0 (written down 2026-12-09; the tool writes it from 0.5's switch)

Every thing in a wrapper (docs/PLAN-0.5.md; SPEC §3, Things and wrappers). Not additive: a reader of 1.x
draws a 2.0 slide's things, but its layouts and themes place them as one block each, and a 1.x writer
puts bare things into it. The reference tool writes 2.0 from the switch (`format/version.json` is 2.0)
and opens a library in format 1, or one whose library.json does not say its format, read only, naming
`./slide migrate`. The validator checks 2.x only (`version.json` `reads` is `["2"]`, 2026-12-10).

- 2026-12-30: a slide MAY say the size it was made for, `data-size` on its `<section>` (a presentation's `"size"`, said the
  same way; without it 16:9), and a slide's place in an outline MAY say `"fit": "adapt"` (SPEC §3, A slide's size). A
  presentation still has one page; a slide made for a page of another shape is shown whole on it, scaled to fit and centred,
  or laid out at the page's size where its place says adapt. Additive for files (every slide and presentation from before is
  valid and unchanged); not for looks in one case: a reader from before lays every slide out at the page's size, which is
  what adapt means. A slide with no size that only presentations of one shape other than 16:9 show is read as made for it.
- 2026-12-30: library.json MAY say the library's `name` (a string, at most 80 characters): what people call it, apart
  from its folder's or its repository's name. Additive: a reader that does not know it shows the folder's name.
- 2026-12-29: a QR code is a type, `el el-qr`: a `<figure class="qr" data-qr="…">` that keeps what the code says and its
  drawing, one inline `<svg>` of a `<rect>` and a `<path>` in colours of its own (`data-dark`, `data-light` when they are not
  black on white), and a `<figcaption>` when the address is shown (SPEC §3, QR codes). Only a writer that changes the address
  or a colour draws it; a reader shows the drawing as it is. Additive: a reader that does not know the type draws the figure
  as any figure; a validator from before reports `el-qr` as not yet a type. `el-quiz` is still kept for later.
- 2026-12-26: a copied slide MAY say where it came from: `origin.json` in its folder (the library, the slide's id there, the
  commit and the folder's tree id it was taken at); a presentation copied whole MAY carry `"origin"` in its presentation.json
  (SPEC §3, Where a copy came from). Additive: a reader that does not know them ignores them, the validator reads past them.
- 2026-12-23: a pause cue takes minutes, `[pause 2m]`, as well as seconds; a bare number, `[pause 5]`, is seconds, and a writer
  writes the s. Additive, but a reader that knows only seconds does not take `[pause 2m]` for a cue.
- 2026-12-22: a layout's areas are numbers in its order (`data-area="1"`, `data-continues="3"`), with no names and no types.
  A layout's slot loses `name`, `kinds`, `many` and `placeholder` and may have `default` (`heading`, `text` or `picture`: what
  a new slide has there); a slide's areas lose `data-kinds` and `data-placeholder`. `./slide migrate` numbers named ones.
- 2026-12-22: linked areas (`data-continues`): what runs over goes on in the next area as whole things, never a part of a
  list; the first thing in an area stays there even when it is taller.
- 2026-12-22: six built-in layouts: `title`, `plain`, `section`, `two-col`, `statement`, `blank`. `quote` and `closing` are
  `statement`; `image-left` and `image-right` are `two-col` (its areas may carry a `data-box` each); `image-full` and
  `image-bleed` are a picture as the slide's background (`data-background-image`); `video`, `image-list` and `tiles` are gone,
  their things in Plain or Two columns, by hand where an area is missing. A slide naming an old one names no layout.
- Each thing on a slide is a `<div class="el el-<type>">` holding what it shows: text (an equation
  is text: a display line alone is `el-text` holding `<p>\[ … \]</p>`; there is no equation type), picture, video, audio, table, chart, code, shape, line, contents, group; `el-header` and `el-footer`
  are drawn by a reader and never in a file; `el-qr` and `el-quiz` are kept for later. The class names
  stand once, in `rules/slide-html.json` (`things`).
- The wrapper carries the thing's place and size (`style`, `data-w`, `data-h`, `data-fit`), its id, step
  (`fragment`, `data-fragment-index`), name, hidden and locked flags and the box's look (`data-fill` and
  the rest, a heading's included); the element inside carries what it shows (`src`, `alt`, a shape's
  settings and words, a chart's data, a picture's crop, a table's `--cell-pad`, placeholders). Inside text
  a paragraph or a list's item keeps its own step and id.
- A slide's folder is its id (`slides/<topic>/<id>/slide.html`) and never changes; it moves only to
  another topic. Its name is `data-name` on the `<section>` (without it: its first heading, else its
  first words, else its layout's name), never its folder; `data-copy-of="<id>"` on a copy says what it
  was copied from. The validator, at 2.x: a folder that is not its slide's id is an error naming
  `./slide migrate` (Benjamin, 2026-12-09).
- Headings are text: a title is a text thing that starts with a heading. A quote is text too: a
  `<blockquote>` (the Quote text style) in an `el-text`; a top-level `<blockquote>` of format 1 becomes
  one (Benjamin, 2026-12-09: no `el-quote`).
- `text-box` and `group` are renamed `el el-text` and `el el-group` in place; `div[data-contents]` gets
  `el el-contents`; `deck-table`, `shape`, `chart` and `video-box` keep their meaning on the element
  inside. Table cells and inline things (links, citations, cross references, inline maths, spans) have
  no wrapper.
- The validator, for a library whose `formatVersion` is 2.x: a bare thing in the section, an area or a
  group is an error naming its fix (`./slide migrate <slide>`); so are a wrapper with no or an unknown
  type, one holding what its type does not hold, and an attribute on the wrong side. Until the tool's
  switch a 1.x library was checked as before, with a note that `./slide migrate` makes it 2.0; from
  2026-12-10 a library at 1.x is one error naming `./slide migrate`, its slides not checked, and the
  validator's format 1 warnings (a box's look or `data-valign` on a paragraph standing for itself,
  "belongs on a `<div class="text-box">`") are gone. A `formatVersion` of a major version the validator
  does not know is one error, and the tool opens such a library read only.
- `examples/library-2.0`: a valid 2.0 library holding every type; `examples/invalid/wrap-*`: one mistake
  each, with the error it gives.
- 2026-12-11: a built-in layout, `blank` ("Blank"): no areas, no title, no placeholders; what is on it is
  placed by hand. Additive: a reader without it draws such a slide as `plain`, with no heading.

## 1.0-draft (2026-12-01)

Removed since, while still a draft:
- 2026-12-04: older forms no longer read, and no aliases: a slide in the one-file form
  `slides/<topic>/<name>.html`; a presentation in the one-file form `presentations/<name>.json` with
  `<name>.brief.md`; a section written `"chapter"` (it is `"section"`); `<aside class="manuscript">`
  (it is `lecture-notes`); a theme's `"mode"` in a presentation (`theme.mode` is gone from the schema:
  light and dark are themes of their own); `media.json` in its form of before 2026-12-01
  (`{"<path>": {size, sha256}}`). The validator's warnings about a one-file slide, "chapter" and
  "manuscript" are errors now, and so is a one-file presentation (it says the form is not read); the
  schema's `x-aliases` and the rules' `aliases` are gone. Only the current form is read; a library
  holding them needs them brought to the current form first.

Added since, while still a draft:
- 2026-12-09: a slide size of one's own: a presentation's `"size"` may be `"<width>x<height>"` in px at 96 an inch
  (`"1080x1920"`), each side 96 to 5376 (1 to 56 inches, PowerPoint's bounds), the longer at most 4 times the shorter,
  portrait allowed. Drawn 720 px high like the others and as wide as its proportions make it; a writer of another
  format makes its page that width and height (PowerPoint's slide size). An area's box in px is scaled to a wider
  slide as to a narrower one. Additive: the four names are as before, and a file without it is 16:9 (Benjamin, 2026-12-09);
- 2026-12-08: `click #id` and `hover #id` are the thing's own sequence, apart from the slide's steps (as
  PowerPoint's triggers): each click on it, or each time the pointer comes over it, does the next of its events in
  the list's order; a hover is no longer one of the steps. A file is read the same; only when a hover's event
  comes while presenting changes (Benjamin, 2026-12-08);
- 2026-12-09: text styles. The classes `subtitle` and `caption` on a `<p>`, and a theme's `styles` (normal, title,
  subtitle, heading, subheading, small-heading, quote, caption: font, colour, bold, italic, caps, before, after, line;
  a size for subtitle, quote and caption). Additive: a reader without them draws a plain paragraph and the theme's
  look. SPEC 6 says what wins, highest first: what the slide says about the element, its text style, the theme and
  layout, the reader's defaults (Benjamin, 2026-12-09);
- 2026-12-09: a font of its own: `font-family` (a CSS font list) in the `style` of a `<span>`, a text element, a
  table's cell or a shape, as manual formatting over the text style and the theme; a reader SHOULD load the family
  from the library's `fonts/` as for a theme's. Additive: a reader without it draws the theme's font (Benjamin, 2026-12-09);

- 2026-12-09: `data-fit="shrink"` on a heading, paragraph, list or text box alone in a layout area with a box (a title's
  Shrink text on overflow): its text made smaller until it fits that box. Additive: a reader without it draws the text
  at its size, as before;
- 2026-12-09: a list mark's own colour: `--mark` in an `<li>`'s `style`, `#rrggbb` or `var(--role)`, held by the
  items inside it too; in a table's cell too, where an older file put the words' colour on the item (still read and
  drawn so). Additive: a reader without it draws the theme's mark colour;
- 2026-12-09: the space inside a table's cells: `--cell-pad` in a `<table>`'s `style` (as CSS's `padding`, in px), and
  a cell's own `padding` in its `style`. Additive: a reader without it draws the theme's;
- 2026-12-08: a table's own line height: `line-height` in a `<table>`'s `style`, its cells' lines following it.
  Additive: a reader without it draws the theme's;
- 2026-12-08: a header cell not drawn bold: `font-weight: normal` in a `<th>`'s `style`. Additive: a reader without
  it draws the header bold;
- 2026-12-08: capitals as a look: `text-transform: uppercase` (all capitals) and `font-variant: small-caps` in the
  `style` of a `<span>` or a whole text element, the letters kept as typed. Additive: a reader without it shows
  the letters as typed;
- 2026-12-08: a YouTube video's poster: `poster` on `<youtube-video>` as on `<video>`, a picture of the slide's own
  folder shown in the player's place, with a play mark, until it plays; never fetched. A file named in `poster`
  was already one of the slide's files. Additive: a reader without it shows the player, or its own still;
- 2026-12-08: a shape's picture fill: `data-picture="url(<file>)"`, a file of the slide's folder named in
  `url(…)`, where a slide's files were already found (so copying, moving and bundling a slide carry it as
  they do a style's background); the picture covers the shape's box with its middle and is cut to its
  outline, over a gradient; a reader that draws the geometry puts it in the shape's `<defs>` as a
  `<pattern>` holding an `<image>`. Additive: a reader without picture fills draws `data-fill`;
- 2026-12-06: charts: `<figure class="chart" data-chart="bar">` (`stacked`, `line`, `pie`), its title the
  `<figcaption>`, `data-x` and `data-y` the axes' labels, its numbers a plain `<table>` (the first row the
  series' names after an empty cell, each row below a category and a number per series). Additive: a
  reader that does not draw charts shows the title and the table;
- 2026-12-06: a text box's direction and columns: `data-direction` (`down`, `up`, `vertical`, `stacked`;
  across without it), a turned box placed by hand keeping the box its style gives; `data-columns` (`2`,
  `3`), its text in that many columns 1 em apart. Additive: a reader without them draws the text across,
  in one column;
- 2026-12-06: slide sizes: a presentation's `"size"`, `"16:9"` (the default, never written), `"4:3"`,
  `"16:10"` or `"a4"` (landscape), every one 720 px high and as wide as its proportions make it; a thing
  placed by hand keeps its left and top and is drawn smaller only where it would run past the right
  edge; an area's box in px is of the 1280 px slide (its left and width scaled). Additive: a
  presentation without it is 16:9 as before;
- 2026-12-06: a freeform shape: `data-shape="path"` with its outline in `data-path`, SVG path data of M, L, C, Q
  and Z, absolute, its points fractions of the shape's box. Additive: a reader that does not know the kind draws a
  rectangle in its box, as for any kind it does not know;
- 2026-12-06: a gradient, a shadow and soft edges: a shape's `data-gradient` (`<angle>deg, <colour> <n>%, …`
  or `radial, …`, its `data-fill` the first colour); `data-shadow` (`<x> <y> <blur> <colour> [<n>%]`) and
  `data-soft-edge` (px) on a shape, an `<img>` and a text box; the shape's markup may hold `defs`,
  `linearGradient`, `radialGradient`, `stop`, `filter`, `feMorphology`, `feGaussianBlur` and `feComposite`.
  Additive: a reader that does not know them draws the shape in its fill, without shadow or soft edges;
- 2026-12-06: a group inside a group: a member of a `<div class="group">` may be a group, placed in it as
  any member is, its own members from its corner. Additive: a reader that already drew a group placed by
  hand draws one inside another with the same CSS;
- 2026-12-06: a shape's words that look different in part: its `data-text` may hold the inline elements a
  paragraph holds for it (`b`, `i`, `u`, `s`, `a`, a `span` with a `tone-` class or a `color`), in the
  attribute's value with its quotes written `&quot;`; `data-weight="normal"` on a shape or line for words that are not all bold. Additive: a
  data-text without those elements is plain words as before; an older reader shows the markup as words;
- 2026-12-06: fonts: a library's own `fonts/` folder of font files (.woff2, .woff, .ttf, .otf), each read for
  its family, weight and style (`format/fontfile.py`), loaded where a theme's font list names the family;
  a theme's `fonts.body` and `fonts.heading` may be a font list of their own besides `"sans"` and
  `"serif"`; the validator warns about a file in `fonts/` that is not a font it can read. Additive: a
  reader that does not load them draws the next family of the list;
- 2026-12-06: events (SPEC §3, Events): a slide whose steps are more than things shown on a click holds
  `<aside class="events" hidden>`, one `<p>` per event, `<trigger>[ if <condition>]: <action>, …` with
  things named `#id` (triggers click, with, after, open, end, at, click on a thing; actions show and hide with
  an effect, highlight, dim-rest, play, pause, seek, zoom); `hidden` on `<aside>`. Additive: a slide of
  fragments is written as before, and a reader that does not know the list shows the whole slide;
- 2026-12-06: more events: the triggers `at <time>` (on the slide) and `hover #id` (a click too), the
  actions `countdown`, `set`, `add` and `go`, the conditions `presenter` and `audience`; `[step auto]` in
  speaker notes. Additive: an older reader takes a hover for a click and leaves the new actions out;
- 2026-12-06: comments MAY travel to and from a format that is edited and has comments of its own
  (PowerPoint); an export to be shown still never carries them;
- 2026-12-06: a cross reference, `data-show` (`number`, `title`) on a link to another slide, filled by a
  reader with that slide's number or title. Additive: a reader without it shows the link's words;
- 2026-12-06: a contents list, `<div data-contents>` (`="current"` marks the slide's own section), filled by a
  reader with the presentation's sections. Additive: a reader without it shows what the div holds;
- 2026-12-06: a titled block, `data-block` (`block`, `alert`, `example`) on a text box, Beamer's blocks: its
  first paragraph the title in a bar of the accent, alert or ok colour, the body on the panel. Additive: a
  reader without it draws the words as a text box;
- 2026-12-06: a table's look written down: `plain-rows` (no bands) beside `deck-table`, and a `<table>`
  without `deck-table` a plain one. Additive: both were drawn so already;
- 2026-12-06: a list's own marks written down: `list-style-type` (`none`, or a quoted bullet) on `<ul>` and
  `<li>`, `none` on an `<ol>`'s item, and `<ol type>` (`a`, `A`, `i`, `I`) beside `start`. Additive: CSS
  draws it (the reference theme lets the browser draw `type`);
- 2026-12-06: a text's spacing written down: `line-height` on a paragraph, list item, list or text box,
  `margin-top`, `margin-bottom`, `margin-left` and `text-indent` in px on a paragraph or list item.
  Additive: CSS draws it;
- 2026-12-06: a table cell's border per side, `border-top`, `-right`, `-bottom`, `-left` in its style beside
  `border` all round (written down with it: a cell's fill and border). Additive: CSS draws it;
- 2026-12-06: `data-radius` on `<img>`: a picture's own corners in px (`0` square). Additive: a reader
  that does not read it draws the theme's corners;
- 2026-12-06: `data-autoplay` on `<audio>` as on `<video>`: the sound starts when its slide comes on show.
  Additive: a reader that does not start it plays it on a click on its player;
- 2026-12-03: words on a line: `data-text` on a line or arrow, drawn level at the middle of its length,
  following it. Additive: a reader that does not draw them shows the line alone;
- 2026-12-03: more shapes (review item 20): `right-triangle`, `diamond`, `parallelogram`, `trapezoid`,
  `pentagon`, `hexagon`, `octagon`, `star`, `star-6`, `plus`, `heart`, `arrow-left`, `arrow-up`,
  `arrow-down`, `arrow-left-right`, `chevron`, `pointed-box`; each fills its box. Additive: older
  shapes are drawn as before;
- 2026-12-03: linked areas: an area without a box may carry `data-continues="<slot>"`; what runs past
  the slide body's bottom there goes on in that area, between things, a list between its items. Additive:
  a reader that does not draw it lets the text run over;
- 2026-12-03: layout areas: a slide may hold its layout's areas, `data-layout="<layout> <version>"`
  on the section and each area a `<div data-area="<slot>">` directly in it, with a px box (no
  `position`) for a positioned layout's areas; things placed by hand stand outside them;
  `./slide migrate --areas` writes them into older slides, each drawn as before. Additive: a slide
  without areas is read as before;
- 2026-12-03: layers: lower in the file is on top; the layout's things are one layer, together in
  the file, with things placed by hand before them (behind) or after them (in front); no `z-index` to
  order things (a warning, as is a thing placed by hand between two of the layout's things);
  `./slide migrate --layers` rewrites older slides;
- 2026-12-03: text boxes and stacks: a `<div class="text-box">` may carry `data-valign` (middle,
  bottom), `data-fill` (a role or #rrggbb) and `data-pad` (none, s, m, l); things the layout places
  stand in stacks (file order, no overlaps) and may be sized per axis with `data-w="fill"`,
  `data-h="fill"` or a px `width`/`height` in their style; a reader never shrinks text to fit a
  stack; equations are a text box's content (inline, or a paragraph holding a display line). All
  additive: no slide changes;
- 2026-12-03: a comment may carry `"marks"` (freehand strokes, arrows and boxes) and point at an
  `"area"` instead of an element, both in the slide's own coordinates; shown only with the comments;
- 2026-12-03: groups, `<div class="group">` holding its members one per line; the group carries the
  place and size (`style`, or the layout's place with its own width and height), its members are
  placed by `left` and `top` from the group's corner; a connector may attach to a member;
- 2026-12-03: live slide links: `data-embed="live"` on a `<figure class="slide-link">` shows the
  slide as it is now where a reader can draw it (the picture stays for one that cannot), and
  `data-presentation="<id>"` names a whole presentation to step through instead of one slide;
- 2026-12-03: three built-in layouts: `image-bleed` (the picture over the whole slide, footer and
  section bar too; the heading names the slide but is not drawn), `image-list` (a big picture and a
  short list beside it) and `tiles` (each point of a list a tile, its bold start the big number);
- 2026-12-03: comments, `comments.json` beside a slide's slide.html (`schemas/comments.schema.json`):
  notes and instructions ("todo") on an element, by its id, or on the whole slide; resolved with an
  answer; never shown when presenting nor exported; the validator checks the file and warns about a
  comment on an element the slide no longer has;
- 2026-12-02: headers and footers in three layers (theme, presentation, slide): on a slide's
  `<section>`, `data-footer-left` / `-center` / `-right` replace one footer slot on that slide, and
  `data-footer="none"` / `data-header="none"` leave the footer or the header off it;
- 2026-12-02: references: `references.bib` (BibTeX) at the library's top and optionally in a
  presentation's folder; `<cite data-ref="key" data-page="…">`; `data-ref` or `data-credit` on `<img>`
  and `<figure>` for picture credits; `"references": {style, show, order, title}` in presentation.json
  and library.json; `format/bibtex.py`, a reader; the validator checks .bib files and cited keys;
- 2026-12-02: a text box's size, `data-fit="fixed"` or `"shrink"` (without it, the box fits its text);
- 2026-12-02: a text box of several paragraphs, `<div class="text-box">` with its `<p>` one per line
  (the box has the place, id and fragment);
- 2026-12-02: connectors, a line's end attached to an element of the slide, `data-from-on` / `data-to-on`
  = `"<id>:<side>"` (top, right, bottom, left); readers lay the line anew between its attachments;
- 2026-12-02: `data-placeholder` also on an `<img>` without src (a picture's place) and on a heading.

The format written down for the first time, as the reference tool writes libraries today:
- a slide is a folder, `slides/<topic>/<name>/slide.html`, one `<section>` with the slide's id;
- a presentation is a folder, `presentations/<name>/presentation.json`, with an id, naming slides by id
  in an outline of sections (`"section"`; `"chapter"` read as an alias);
- lecture notes `<aside class="lecture-notes">` (`manuscript` read as an alias); the markers
  `[pause]`, `[pause Ns]`, `[next]`, `[step]` in speaker notes;
- shapes as `<svg class="shape" data-shape="…">` drawn by readers from their settings;
- themes and layouts, the library's first, with `extends`;
- ids: lower-case letters, digits and dashes, unique per kind;
- `formatVersion` in library.json.
