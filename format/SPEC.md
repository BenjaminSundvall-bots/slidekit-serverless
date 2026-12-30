# The slide-deck format

<!-- generated:version -->
This is **slide-deck format 2.0**.
<!-- /generated:version -->
It is a draft until the tool's first release; it may still change, and every change is listed in
[CHANGELOG.md](CHANGELOG.md). It is what binds the slide-deck tools together: the editor, the
viewer and any tool that reads or writes a library (a converter, a script drafter, a checker)
depend on this format and on nothing else of each other.

The machine-readable part is the source: the JSON Schemas in [schemas/](schemas/) and the rules
for slide HTML in [rules/slide-html.json](rules/slide-html.json). The reference sections below are
made from them (`./slide format-docs`); the prose explains them and does not restate them.
[validate.py](validate.py) checks a library against them: `python format/validate.py <library>`
or `./slide validate`. [examples/library](examples/library/) is a small valid library.

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are meant as in RFC 2119.

## 1. A library

A library is a folder that a person owns and can read without any tool:

```
library.json                         its settings (optional; it marks a library of its own)
slides/<id>/slide.html               a slide, with every file it uses beside it
slides/<id>/<file>                   a picture, a video, data: named relative to the slide's folder
slides/<id>/comments.json            its comments (optional; see 3, Comments): never exported
slides/<folder>/<id>/slide.html      the same, in a folder a person made (any depth; optional)
presentations/<name>/presentation.json   a presentation
presentations/<name>/brief.md        its brief (optional): purpose, audience, key messages
presentations/<name>/exports/        its exported copy (made again on demand; not in git)
themes/<name>/theme.json             a theme of the library's own, with its theme.css, fonts, logos
layouts/<name>.json                  a layout of the library's own
fonts/<file>                         the library's own fonts: .woff2, .woff, .ttf, .otf (see 5, Fonts)
media.json                           heavy files kept out of git, by content hash
references.bib                       its references, in BibTeX (optional; see 3, References)
presentations/<name>/references.bib  more references for one presentation (optional)
.gitignore                           what git leaves out (see 7)
```

The folders a slide is in are names for people: a reader MUST find slides by their ids, never
by their folders, so that folders can be moved and renamed freely (by hand, with git, with a file
manager). The same holds for a presentation's folder and its id.

From 2.0 a slide's own folder is its id: `slides/<id>/slide.html`, or `slides/<folder>/<id>/slide.html`
when it is in a folder. It never changes. Where that folder stands under `slides/` means nothing to a
reader: directly in `slides/` (where the browser version of the reference tool puts every new slide,
2026-12-28), or inside folders a person made to keep slides in order, to any depth. A reader MUST accept
both, in one library. No folder belongs to a presentation: a presentation names its slides by id and
they may be anywhere. A folder's name is the person's own words (letters and digits of any language,
spaces, `.`, `-` and `_` inside; it does not start with `.` or `_`). An empty folder is not part of a
library (git keeps none). Earlier text of this document, and the reference tool's command line and its
Python reader, call the folders a slide is in its "topic" (`slides/<topic>/<id>/`); a slide directly in
`slides/` has the empty topic. A slide's name is `data-name` on its `<section>` (§3, A slide's
name), not its folder. A validator reports a slide whose own folder is not its id as an error;
`./slide migrate` moves the folders of a 1.x library once.

Validation today (2026-12-28): the one validator is the reference tool's Python one (`format/validate.py`,
`./slide check`); the browser version has none of its own. The Python reader, `./convert` and the validator
read the layout above: a slide directly in `slides/` and one in folders, in one library. What Python itself
writes (an import, `./slide new <topic>/<words>`) still goes into a folder: the presentation's name, or the
topic named.

library.json MAY say the library's `name`, what people call it (at most 80 characters); without it a reader shows
the folder's name. The name is not an address: the folder and the repository keep their own.

A writer SHOULD write `formatVersion` into library.json. A reader MUST refuse, or open read-only,
a library whose `formatVersion` has a major version it does not know. A library without
`formatVersion` is read as the reader's own version.

From 2.0 every thing on a slide is a wrapper `<div>` holding what it shows (§3, Things and wrappers).
The validator checks a library at 2.x; one at 1.x is one error naming `./slide migrate`, and the
reference tool opens it read only. `./slide migrate` brings a 1.x library to 2.0 (each slide's things in
wrappers, the library's own CSS rewritten where that is mechanical, `formatVersion` last, one commit);
`--dry-run` says what it would change.

<!-- generated:library -->
From `schemas/library.schema.json`. A library's own settings, at its top. Its presence makes a folder with slides/ and presentations/ a library of its own.

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `formatVersion` | MAY | text matching `^[0-9]+\.[0-9]+(-[a-z]+)?$` | The version of this format the library is written in. |
| `name` | MAY | string | The library's name as people read it. Without it a reader shows the folder's name. |
| `media` | MAY | object | Which files are kept out of git and listed in media.json instead. |
| `media.max_mb` | MAY | number |  |
| `media.patterns` | MAY | list of string |  |
| (other keys of media) | MUST NOT | | |
| `merge_minutes` | MAY | number | Application: the reference tool's longest version-history entry, in minutes. |
| `history` | MAY | `"automatic"` \| `"manual"` | Application: the reference tool's history mode. |
| `references` | MAY | object | The library's default for how citations and references are shown; a presentation's own "references" wins key by key (see presentation.schema.json). |
| `references.style` | MAY | `"author-year"` \| `"numeric"` |  |
| `references.show` | MAY | `"both"` \| `"footnotes"` \| `"slide"` \| `"none"` |  |
| `references.order` | MAY | `"appearance"` \| `"alphabetical"` |  |
| `references.title` | MAY | string |  |
| (other keys of references) | MUST NOT | | |
| `sync` | MAY | object | Application: the reference tool's syncing with the upstream. |
| `sync.auto` | MAY | boolean |  |
| `sync.interval` | MAY | number |  |
| (other keys of sync) | MUST NOT | | |
<!-- /generated:library -->

## 2. Ids

An id is text: lower-case letters, digits and dashes, starting with a letter or a digit, at most
64 characters. It MUST be unique among the library's slides, and among its presentations (a slide
and a presentation may share one, though a writer SHOULD avoid it). It SHOULD be readable: the
reference tool draws two short words, as `quiet-otter`, from about a million pairs, but that is its
generator, not a requirement; any id that matches the grammar is valid.

An id never changes and is never copied: a copy of a slide gets a new one. Two slides with one id
(a folder copied by hand, a merge of two libraries) are an error; a writer that finds them SHOULD
give the newer a fresh id and say so, and MUST NOT resolve it silently. A presentation that names an
id the library does not have shows a placeholder for the missing slide; it is not an error.

## 3. A slide

A slide is one HTML file, `slide.html`, that holds exactly one `<section>`, whose `id` is the
slide's id and whose `class` names its layout and any of the section's own classes. In format 2.0
each thing on it (a text, a picture, a table, a shape) is a `<div>` of its own, its wrapper, holding
what it shows:

```html
<section id="quiet-otter" class="two-col" data-layout="two-col c888">
  <div data-area="1">
    <div class="el el-text"><h2>Kinetic energy</h2></div>
  </div>
  <div data-area="2">
    <div class="el el-text fragment" data-valign="middle" data-h="fill">
      <p>It grows with the speed:</p>
      <ul><li>twice as fast,</li><li class="fragment">four times the energy.</li></ul>
    </div>
    <div class="el el-text"><p>\[ E = \tfrac12 m v^2 \]</p></div>
  </div>
  <div data-area="3">
    <div class="el el-picture" id="graph"><img src="graph.svg" alt="Energy against speed"></div>
  </div>
  <div class="el el-shape" id="badge" style="position:absolute; left:1100px; top:40px; width:120px; height:60px">
    <svg class="shape" data-shape="rounded" data-fill="accent" data-text="New"></svg>
  </div>
  <aside class="lecture-notes">
    <p>Kinetic energy grows with the square of the speed.</p>
  </aside>
  <aside class="notes">
    <p>Ask first what doubling the speed does. [pause] [step]</p>
  </aside>
</section>
```

Read from the top: the section names its layout (`two-col`) and the copy of its areas it holds
(Areas, below). Area 1, over the columns, holds one text thing, a heading. Area 2, on the left, holds a text thing that
appears on a click (`fragment` on the wrapper), sits in the middle of its room and fills the column's
height, with a list whose second point has a step of its own; under it a text holding one display
equation. Area 3, on the right,
holds a picture. The badge is a shape placed by hand, in front of the layout because it comes after
it. The two asides are the slide notes and the speaker notes. The slide is
[examples/library-2.0](examples/library-2.0/slides/things/quiet-otter/slide.html), with three more that
hold every other type.

### Things and wrappers (format 2.0)

A **thing** is what one clicks once to select: a text, a picture, a video, a sound, a table, a chart, a QR code, code, a shape, a line, a contents list or a group. In format 2.0 every thing
is a `<div>` with two classes, `el` (a thing) and `el-<type>` (which thing), holding what it shows:
the same HTML a format 1 slide holds for it. The wrapper carries the thing's place, size, look, step,
id and name; the element inside carries what it shows (a picture's file, a table's rows, a paragraph's
text style). A layout and a theme place and style the wrappers (`.slide-body > .el`), and an editor
sizes, moves, hides, locks and steps every type the same way.

- A thing stands directly in the section, in an area (`<div data-area>`) or in a group. Nothing else
  stands there but the areas and the asides. A bare element there (a `<p>`, an `<img>` with no
  wrapper: format 1's form) is an error, which `./slide migrate <slide>` puts right.
- **Text** holds paragraphs, headings (`h1` to `h4`) and lists, mixed, in reading order; a display
  equation line among them is text too, and **an equation is text**: there is no equation type, and an
  equation standing alone is a text thing holding one display line,
  `<div class="el el-text"><p>\[ … \]</p></div>`. **Headings are text**: a title is a text thing whose first
  block is a heading. A layout finds a slide's title as the first text thing that starts with a heading in the area it
  made for one (its `default` is `heading`) or, on a slide without areas, the first such thing; a writer never merges a title's
  wrapper with the text after it.
- **A quote is text**, not a type of its own: a `<blockquote>` (the Quote text style's element, §5)
  in a text thing, its source a `<p>` after it if it has one. A quote standing alone is
  `<div class="el el-text"><blockquote>…</blockquote></div>`.
- **Placeholders** keep `data-placeholder` on the element inside (the greyed words, the empty `<img>`);
  a wrapper that holds only placeholders is not drawn when presenting, in pictures of slides and in
  exports, so an empty box takes no room.
- **Groups** are things too: `el el-group` holds its members, each a wrapper placed by hand inside it
  (Groups, below); a member may be a group, as deep as groups go.
- **Inside a thing there are no wrappers.** A table's cells hold words, paragraphs and lists as
  in format 1, with no wrapper in a cell: a cell's content is text. Inline things stay inline with no
  wrapper of their own: a link, a citation, a cross reference, a special character, inline maths
  (`\( … \)`), a `<span>` of a colour or a size, a list's item.
- **A shape's words** stay in `data-text` on its `<svg>`, and its settings (fill, outline, crop,
  gradient, words' place) stay there too: the `<svg>` draws them. The wrapper carries its place.
- **The header and the footer** are never in a slide file. A reader draws them from the theme, the
  layout and the presentation (§4), from 2.0 as `el el-header` and `el el-footer`, so a theme styles
  them as any thing.

What sits where, and the types (made from the rules, which the validator and `./slide migrate` read):

<!-- generated:things -->
From `rules/slide-html.json`, format 2.0 on. A thing stands directly in the <section>, in a layout area (<div data-area>) or in a group (a wrapper of type group). Nothing else stands there but the areas and the asides (notes, slide notes, events).

| Type | Wrapper | Inside |
| --- | --- | --- |
| Text | `el el-text` | paragraphs, headings (h1 to h4) and lists, mixed, in the order they are read; a display equation line (<p>\[ … \]</p>) among them, or alone (an equation is text: there is no equation type); a quote in the Quote text style (<blockquote>), its source a <p> after it |
| Picture | `el el-picture` | one <img>, or a <figure> holding it and a <figcaption>, or a <picture>; a link to another slide shown small, <figure class="slide-link">, is a picture too |
| Video | `el el-video` | one <video> or <youtube-video> |
| Audio | `el el-audio` | one <audio> |
| Table | `el el-table` | one <table> (class deck-table for the theme's look); its cells hold words, paragraphs and lists with no wrapper |
| Chart | `el el-chart` | one <figure class="chart"> holding its data table (Charts) |
| QR code | `el el-qr` | one <figure class="qr" data-qr="…"> holding the code's drawing, one <svg> of a <rect> and a <path>, and a <figcaption> when the address is shown under it (QR codes) |
| Code | `el el-code` | one <pre><code class="language-…"> |
| Shape | `el el-shape` | one <svg class="shape"> of a kind that is not a line; its settings and words (data-text) stay on the <svg> |
| Line or arrow | `el el-line` | one <svg class="shape"> of a line's kind; its settings, ends and words stay on the <svg> |
| Contents | `el el-contents` | nothing, or the list as a reader last made it; data-contents on the wrapper |
| Group | `el el-group` | things (wrappers), a group among them as deep as groups go |
| Header | `el el-header` | the section bar, drawn by a reader from the theme, the layout and the presentation as <div class="el el-header">; never in a slide file |
| Footer | `el el-footer` | the footer, drawn by a reader as <div class="el el-footer">; never in a slide file |

Kept for later, not yet types: `el-quiz`.

- On the wrapper (the thing): `id`, `class`, `style`, `title`, `lang`, `dir`, `role`, `data-fragment-index`, `data-export`, `data-w`, `data-h`, `data-fit`, `data-hidden`, `data-locked`, `data-name`, `data-contents`, `data-valign`, `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-pad`, `data-block`, `data-direction`, `data-columns`, `data-shadow`, `data-soft-edge`, and `aria-*`. What is said on the wrapper: the thing. Any other attribute on a wrapper is the content's and belongs on the element inside.
- Only there, never inside: `data-w`, `data-h`, `data-fit`, `data-hidden`, `data-locked`, `data-name`, `data-contents`; and the box's look, `data-valign`, `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-pad`, `data-block`, `data-direction`, `data-columns`, `data-shadow`, `data-soft-edge`. The box's look, on the wrapper; a shape and a line keep theirs on their <svg>, which draws them.
- The thing's id and step, `id`, `fragment`, `data-fragment-index` (`fragment` a class): The thing's id and its step (class fragment) are the wrapper's; inside text a paragraph or a list's item may have its own step and id.
- In the wrapper's style: `position`, `left`, `top`, `right`, `bottom`, `width`, `height`, `transform`, `rotate`, `scale`, `z-index`. Its place and size are in the wrapper's style; formatting of the whole thing (colour, size, font, line height) may be there too, and its content inherits it.
- In the inner element's style only: `object-view-box`, `--cell-pad`. A picture's crop (drawn at the wrapper's size) and a table's own cell padding stay in the inner element's style.

A bare element, and the thing it is in 2.0. Which type a bare element stands for, in the order they are told apart. The editor wraps a new or pasted element as its type; the validator names the type a bare element in a file should be wrapped as. The two things format 1 wrote with a class of their own, told apart before the bare elements. Only ./slide migrate and the validator's hint read them.

- `div.text-box`: `el el-text`, renamed in place: text-box becomes el el-text
- `div.group`: `el el-group`, renamed in place: group becomes el el-group; its members are wrapped
- `div[data-contents]`: `el el-contents`, the classes added in place
- `p`: `el el-text`, wrapped, each alone
- `h1`: `el el-text`, wrapped, each alone
- `h2`: `el el-text`, wrapped, each alone
- `h3`: `el el-text`, wrapped, each alone
- `h4`: `el el-text`, wrapped, each alone
- `ul`: `el el-text`, wrapped, each alone
- `ol`: `el el-text`, wrapped, each alone
- `dl`: `el el-text`, wrapped, each alone
- `blockquote`: `el el-text`, wrapped, each alone: a quote is text in the Quote text style
- `figure.chart`: `el el-chart`, wrapped
- `figure.qr`: `el el-qr`, wrapped
- `img`: `el el-picture`, wrapped
- `figure`: `el el-picture`, wrapped
- `picture`: `el el-picture`, wrapped
- `video`: `el el-video`, wrapped
- `youtube-video`: `el el-video`, wrapped
- `audio`: `el el-audio`, wrapped
- `table`: `el el-table`, wrapped
- `pre`: `el el-code`, wrapped
- `svg.shape` of a line's kind: `el el-line`, wrapped
- `svg.shape`: `el el-shape`, wrapped
- `div` holding only text: `el el-text`, a <div> of paragraphs (placed by hand): the classes added in place
<!-- /generated:things -->

The rest of this section describes the things and the elements inside them. A thing's place, size,
step and box's look are its wrapper's; a text box is `el el-text` and a group `el el-group`.

A writer SHOULD put one element per line, indented by two spaces inside the section, so that a
change shows as changed lines; a reader MUST NOT depend on it. A thing placed by hand carries its
box in its wrapper's `style="position:absolute; left; top; width; height"`, in px of the 1280×720 slide;
otherwise the layout places it. A presentation of another size (its `size`: 4:3, 16:10, A4 or a size
of its own such as `"1080x1920"`, every one drawn 720 px high and as wide as its proportions make it)
is narrower or wider: a thing placed by hand keeps its left and top there, and one that would run past
a narrower slide's right edge is drawn smaller to fit (its left, top, width, height and text times
the slide's width / 1280), as if the 16:9 slide were made narrower; a reader SHOULD say so where it
edits the slide. An area's box in px (below) is of the 1280 px slide likewise: its left and width are
times the slide's width / 1280, on a narrower or a wider slide. `class="fragment"` on a wrapper makes the
thing appear on a key press (inside text, a paragraph or a list's item may carry its own).
A text thing of several paragraphs is `<div class="el el-text">` holding its `<p>` elements, one per
line; the wrapper carries the place (`style`, or the layout's), the `id` and `fragment`, its paragraphs
only their text and look.
Part of a text may look different: `<span>` around it with the theme's classes (`size-l`,
`tone-accent`), or with a `style` that holds only `color: #rrggbb`, `font-size: <n>px` (px of the
slide), `text-transform: uppercase` (drawn in capitals, its letters kept in the file as they were
typed; PowerPoint's All Caps), `font-variant: small-caps` (small capitals) or `font-family: <a font
list>` (a font of its own, see 5, Fonts), or several of them;
a highlight is `<mark>`, its colour in `style="background-color: #rrggbb"` or a theme
colour as a class (`mark-accent`; one per role: text, heading, background, panel, accent, muted,
alert, ok, as the `tone-` classes are for a text's colour), which follows a change of theme. A whole
element takes the same classes, or `color`, `font-size`, `text-transform`, `font-variant` and
`font-family` in its own `style`. A text's spacing is
in its own `style` too: `line-height` (a number, the line's height over the text's size) on a
paragraph, list item, list, text box or table, its paragraphs (a table's cells) following it; and on a paragraph or list item
`margin-top` and `margin-bottom` (px, the space before and after it) and `margin-left` and
`text-indent` (px, its indent and its first line's; a hanging indent is a negative `text-indent`);
without them the theme's. A list's marks are the theme's unless it says its own: on a `<ul>` or
`<li>`, `list-style-type` in its `style`, `none` (no mark: on an item, one without a mark in its
place) or a quoted string, the bullet and a space (`'– '`); an `<ol>` numbered from a number of its
own has `start`, in letters or roman numbers `type` (`a`, `A`, `i`, `I`), and an item of it may carry
`list-style-type: none`. A list mark's colour is said one way, `--mark`: in an item's `style`, its mark's
own colour, `#rrggbb` or a theme colour as `var(--text)` (an import from PowerPoint writes its marks' colour so, their
words' or one of their own); it holds for the items inside that item too, unless one says its own. Without it the
theme's (the reference tool's: the accent, LiU's the item's colour; a theme sets `--mark`, `currentColor` for the
item's), and in a table's cell the item's colour. A reader SHOULD draw
a link (`<a href>`) in one colour with one underline, whatever is styled inside it.
A text box placed by hand fits its text: its height follows the text and its `style` has none.
`data-fit="fixed"` keeps the height its `style` gives (text that does not fit runs over), and
`data-fit="shrink"` keeps it too while a reader makes the text smaller until it fits.
A text thing's wrapper may carry `data-valign` (`middle`, `bottom`; top without it), where its
text sits when the box is taller than the text. A thing's wrapper may carry the box's look: `data-fill`, a role, `none` or `#rrggbb`, its background; a border,
`data-stroke` (a role or `#rrggbb`; `none` or without it no border) with `data-width` (px, 2 without
it) and `data-dash` (`dash`, `dot`, `double`; solid without it); `data-radius`, the corners' radius
in px (10 without it while there is a fill or a border); and `data-pad` (`none`, `s`, `m`, `l`), the
theme's padding steps inside it (a box with a fill or a border and no `data-pad` is padded `m`). A
heading's look is its text thing's wrapper's too. A text box may be a titled block, Beamer's: `data-block="block"`, `"alert"` or `"example"`. Its first paragraph or
heading is the block's title, drawn bold in a bar across the box's top in the accent (alert: the
alert colour; example: the ok colour) with the background's colour for its words; the rest is its
body, on the panel colour unless the box has a `data-fill` of its own. A block is padded `m` unless
`data-pad` says otherwise, and has the rest of a text box's look. A theorem, a definition or a proof
is a block whose title names it ("Theorem (Pythagoras).").
A text thing's wrapper may carry `data-direction`, the way its lines run (across, left to right,
without it): `down`, each line turned a quarter to the right, read from top to bottom (PowerPoint's
Rotate all text 90°); `up`, turned a quarter to the left, read from bottom to top (Rotate all text
270°); `vertical`, East Asian writing, lines from top to bottom set from right to left, Chinese,
Japanese and Korean letters upright and others turned (CSS `writing-mode: vertical-rl`); `stacked`,
the letters upright one under another, lines from left to right (PowerPoint's Stacked). A turned text box placed by hand keeps the box its `style`
gives, height and width, as `data-fit="fixed"` does: its lines run along its height and follow one
another across its width. It may carry `data-columns`, `2` or `3`: its text runs in that many columns
side by side, from the top of the first, 1 em of its text apart (CSS `column-count`); a box that
grows with its text balances them, and its `data-valign` is not used. A picture's wrapper
may carry `data-radius` too, its own corners' radius in px (`0` square); without it it has the
theme's corners (the reference tool's: 10 px, none in a full-bleed layout). A shape, a picture and
a text box may carry a shadow (on the wrapper; a shape's on its `<svg>`), `data-shadow="<x> <y> <blur> <colour> [<n>%]"`: its offset to the
right and down and its blur in px, a role or `#rrggbb`, and how opaque (100% without it), drawn
under what the thing shows (a shape's outline, a picture, a text box's fill or, without one, its
words), as CSS's `drop-shadow()`; and soft edges, `data-soft-edge="<px>"`: it fades out over that
many px inside its edges. An equation is a text box's content: `\( … \)` in a line, or a paragraph of its own
holding `\[ … \]`, a display line, drawn centred in display size. An equation of its own on the
slide is a text holding one display line, `<div class="el el-text"><p>\[ … \]</p></div>`; the older `<p>$$ … $$</p>` is still read, and
the editor writes it `\[ … \]` when the line is next edited.
The things the layout places (no `position:absolute`) stand in the layout's areas as stacks: in
the file's order, never overlapping. Each is sized per axis: by what it holds (nothing said),
`data-w="fill"` or `data-h="fill"` (the room the stack has, along it shared with the other Fill
things, across it the stack's whole width), or `width` or `height` in px in its wrapper's `style` (fixed). A
reader MUST NOT make text smaller to fit a stack, with one exception: a text thing
alone in an area with a box of its own (below) may carry `data-fit="shrink"` (PowerPoint's
Shrink text on overflow on a title or other placeholder), and a reader makes its text smaller until it
fits that box; elsewhere it is drawn as without it. A picture or video in a stack keeps its
proportions: with one axis set the other follows the picture, and with both set (or one capped by
the theme) a reader draws it whole inside its box, never stretched (a layout that covers its box on
purpose, a full-bleed picture, crops it instead). (`docs/TEXT-AND-LAYOUT.md` in the reference tool
explains the model.)
Areas: a slide MAY hold its layout's areas in its own code, so that changing a layout in the library
never moves a slide made with it. The section then carries `data-layout="<layout> <version>"`, the
version four hex digits of the layout as it was when applied, and each area is a
`<div data-area="<number>">` directly in the section, holding the things the layout places there in
their stack's order. The number is the area's place in the layout's order, 1 the first. An area has no
name and no type: it is a region, and takes any thing:

```html
<section id="quiet-otter" class="two-col" data-layout="two-col c888">
  <div data-area="1">
    <div class="el el-text"><h2>Why robots fight</h2></div>
  </div>
  <div data-area="2">
    <div class="el el-text"><ul>…</ul></div>
  </div>
  <div data-area="3"></div>
</section>
```

An area of a built-in layout, which flows, has no box: a reader draws its things as though they
stood in the section themselves, in that area (two columns: 2 on the left, 3 on the right, 1 over both). An area MAY carry its
own box in its `style`, `left`, `top`, `width` and `height` in px of the 1280 px slide (on a slide
of another size its left and width are times the slide's width / 1280) with no `position`:
a reader draws its things as a stack in that box, and a thing alone in it fills the box (the areas of
a library's layout made in the layout editor are written so). Or it MAY carry a proportional box,
`data-box="x y w h"`: fractions of the room inside the theme's margins (`--pad-*`), an edge inside
that room keeping half the theme's gap (`--gap`) from its neighbour, so the area fits every theme
and every slide size (values a little below 0 or above 1 reach into the margins); a reader draws it as it would a box in
px. The layout editor writes these into a layout's slots, and a slot
with a `box` gives it to each slide the layout is applied to. Changing a slide's layout keeps what is in an
area in the area of the same number: the heading goes to the area made for one, and what was in
areas the new layout does not have goes last in its last. Things placed by hand stand outside
the areas, before or after them (Layers). A slide without areas is read as before, its layout placing
its things.
Linked areas: an area MAY carry `data-continues="<number>"`, another area of the same slide
(`<div data-area="2" data-continues="3">`): what runs past its bottom (its box's, or the slide
body's for an area without a box) goes on in that area: the first whole thing that runs over and every one after it, in order, before that
area's own things. A thing is never split; the first in an area stays there even when it is taller than the area. A reader SHOULD draw it so; the file keeps
every thing in the area it is written in, and a reader that does not lets it run over.
Layers: lower in the file is on top, always; each thing (and each member of a group) is drawn
wholly over what comes before it and under what comes after it. The layout is one layer: the things
it places stand together in the file in their stack's order, and things placed by hand come before
them (behind the layout, a background picture) or after them (in front of it, an arrow, a picture
over text). A reader MUST draw a thing placed by hand that follows any of the layout's things in
front of all of them, whatever the layout lifts with a z-index of its own, and one before them all
behind them. A writer SHOULD NOT order things with `z-index` nor write a thing placed by hand between
two of the layout's things (it is drawn in front of the layout).
A group's members follow the same rule. A thing placed by hand cannot stand between
two of the layout's things in depth.
Names, hiding and locking (an editor's list of layers): any thing MAY carry `data-name="<words>"`,
its name in that list, which a reader never shows; `data-hidden`, a flag without a value, hidden on
the slide: a reader MUST NOT show it (nor anything in it) when presenting or exporting, the thing keeping its place
in the layout (drawn invisible, not taken out); and `data-locked`, read by an editor only: a click
on the slide passes through it to what is behind, and it is chosen from the list of layers alone.
A group is `<div class="el el-group">` holding its members, each a wrapper, one per line: things that move, resize and
copy as one. The group carries the place and the size (`style` with `width` and `height`; placed by
the layout it keeps its own `width` and `height`), and each member is placed by hand inside it, its
`left` and `top` measured from the group's top left corner. A writer SHOULD keep the group's box the
bounding box of its members. A connector may attach to a member by its `id`. A member may itself
be a group (a group inside a group), placed in its outer group as any member is; a reader MUST
draw it at its outer group's corner plus its own `left` and `top`, and so on down.

<!-- generated:slide-elements -->
From `rules/slide-html.json`.

Elements, by kind:

- text: `<h1>`, `<h2>`, `<h3>`, `<h4>`, `<p>`, `<ul>`, `<ol>`, `<li>`, `<dl>`, `<dt>`, `<dd>`, `<blockquote>`, `<div>`, `<span>`, `<br>`, `<hr>`
- inline: `<a>`, `<abbr>`, `<b>`, `<cite>`, `<code>`, `<em>`, `<i>`, `<kbd>`, `<mark>`, `<q>`, `<s>`, `<small>`, `<strong>`, `<sub>`, `<sup>`, `<time>`, `<u>`, `<wbr>`
- media: `<img>`, `<figure>`, `<figcaption>`, `<picture>`, `<source>`, `<video>`, `<audio>`, `<track>`, `<youtube-video>`
- code: `<pre>`
- tables: `<table>`, `<caption>`, `<colgroup>`, `<col>`, `<thead>`, `<tbody>`, `<tfoot>`, `<tr>`, `<th>`, `<td>`
- shapes: `<svg>`, `<g>`, `<rect>`, `<ellipse>`, `<circle>`, `<polygon>`, `<polyline>`, `<line>`, `<path>`, `<text>`, `<tspan>`, `<defs>`, `<marker>`, `<linearGradient>`, `<radialGradient>`, `<stop>`, `<filter>`, `<feMorphology>`, `<feGaussianBlur>`, `<feComposite>`, `<pattern>`, `<image>`
- notes: `<aside>`
- structure: `<section>`

Elements a slide MUST NOT hold:

- `<script>`: a slide holds no script: a reader never runs code from a slide
- `<iframe>`: a slide holds no iframe (a YouTube video is <youtube-video src="…">); a reader leaves it out
- `<object>`: a slide holds no embedded program or page; a reader leaves it out
- `<embed>`: a slide holds no embedded program or page; a reader leaves it out
- `<applet>`: a slide holds no embedded program; a reader leaves it out
- `<frame>`: a slide holds no frame; a reader leaves it out
- `<frameset>`: a slide holds no frame; a reader leaves it out
- `<base>`: a slide holds no <base>: it would change where every address of the page points; a reader leaves it out
- `<meta>`: a slide holds no <meta>: a reader leaves one with http-equiv out
- `<style>`: a slide holds no <style>: its look is the theme's and the layout's (an element may carry style="…" for its place)
- `<link>`: a slide links no stylesheet
- `<form>`: a slide holds no form
- `<input>`: a slide holds no form field

Attributes on any element: `id`, `class`, `style`, `title`, `lang`, `dir`, `aria-label`, `aria-hidden`, `role`, `alt`, `data-meta`, `data-export`, `data-fragment-index`, `data-placeholder`, `data-fit`, `data-w`, `data-h`, `data-name`, `data-hidden`, `data-locked`, and `aria-*`.

Attributes by element:

- `<a>`: `href`, `target`, `rel`, `data-show`
- `<div>`: `data-valign`, `data-fill`, `data-pad`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-area`, `data-box`, `data-continues`, `data-block`, `data-contents`, `data-direction`, `data-columns`, `data-shadow`, `data-soft-edge`
- `<h1>`: `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-pad`
- `<h2>`: `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-pad`
- `<h3>`: `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-pad`
- `<h4>`: `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-pad`
- `<img>`: `src`, `alt`, `width`, `height`, `loading`, `data-ref`, `data-credit`, `data-radius`, `data-shadow`, `data-soft-edge`
- `<figure>`: `data-ref`, `data-credit`, `data-embed`, `data-presentation`, `data-chart`, `data-x`, `data-y`, `data-qr`, `data-dark`, `data-light`
- `<cite>`: `data-ref`, `data-page`
- `<video>`: `src`, `data-src`, `poster`, `controls`, `loop`, `muted`, `autoplay`, `playsinline`, `width`, `height`, `data-autoplay`
- `<audio>`: `src`, `data-src`, `controls`, `loop`, `data-autoplay`
- `<source>`: `src`, `data-src`, `type`, `srcset`
- `<track>`: `src`, `kind`, `srclang`, `label`
- `<youtube-video>`: `src`, `start`, `end`, `autoplay`, `poster`
- `<code>`: `data-trim`, `data-noescape`, `data-line-numbers`, `data-ln-start-from`
- `<pre>`: `data-id`
- `<aside>`: `hidden`
- `<td>`: `colspan`, `rowspan`
- `<th>`: `colspan`, `rowspan`, `scope`
- `<ol>`: `start`, `type`, `reversed`
- `<section>`: `data-background`, `data-background-color`, `data-background-image`, `data-background-size`, `data-background-position`, `data-background-video`, `data-background-opacity`, `data-transition`, `data-auto-animate`, `data-visibility`, `data-footer`, `data-header`, `data-footer-left`, `data-footer-center`, `data-footer-right`, `data-layout`, `data-copy-of`, `data-size`
- `<svg>`: `viewBox`, `preserveAspectRatio`, `width`, `height`, `xmlns`, `shape-rendering`, `data-shape`, `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-ends`, `data-from`, `data-to`, `data-from-on`, `data-to-on`, `data-text`, `data-size`, `data-color`, `data-weight`, `data-crop`, `data-valign`, `data-gradient`, `data-shadow`, `data-soft-edge`, `data-path`, `data-picture`
- `<rect>`: `x`, `y`, `width`, `height`, `rx`, `ry`
- `<ellipse>`: `cx`, `cy`, `rx`, `ry`
- `<circle>`: `cx`, `cy`, `r`
- `<polygon>`: `points`
- `<polyline>`: `points`
- `<line>`: `x1`, `y1`, `x2`, `y2`
- `<path>`: `d`
- `<text>`: `x`, `y`, `dx`, `dy`, `text-anchor`, `dominant-baseline`
- `<tspan>`: `x`, `y`, `dx`, `dy`
- `<marker>`: `markerWidth`, `markerHeight`, `refX`, `refY`, `orient`, `markerUnits`
- `<linearGradient>`: `x1`, `y1`, `x2`, `y2`, `gradientUnits`
- `<radialGradient>`: `cx`, `cy`, `r`, `gradientUnits`
- `<stop>`: `offset`
- `<filter>`: `x`, `y`, `width`, `height`
- `<feMorphology>`: `in`, `operator`, `radius`, `result`
- `<feGaussianBlur>`: `in`, `stdDeviation`, `result`
- `<feComposite>`: `in`, `in2`, `operator`, `result`
- `<pattern>`: `x`, `y`, `width`, `height`, `patternUnits`
- `<image>`: `href`, `x`, `y`, `width`, `height`, `preserveAspectRatio`

On SVG elements also: `fill`, `stroke`, `stroke-width`, `stroke-dasharray`, `stroke-linecap`, `stroke-linejoin`, `opacity`, `transform`.

What the editor adds while one works, which MUST NOT be in a saved slide: the attributes `contenteditable`, `spellcheck`, `data-deck-src`, `data-live`, `draggable`, and classes starting `edit-`, `ws-`, `tb-`, `pv-`, `vw-`, `st-`, `ev-`.
<!-- /generated:slide-elements -->

### A slide's name

`data-name="<words>"` on the `<section>` is the slide's name: what a reader shows wherever it lists or
names the slide (a library's cards, search, an outline, a cross reference's words, a commit message).
It is metadata, not slide content: a reader never draws it on the slide. A slide without it is shown
by its first heading, else the first words in its areas, from the first area on, else its first words
placed by hand, else, where its words are all its presentation's (`data-meta`: a title slide), the title of the
presentation it is shown in, or of the first that uses it, else "Untitled"; a writer writes nothing until a
person names it, and clearing the name takes the attribute away. Its id and folder never follow it.
A reader that searches slides SHOULD match their ids too.

A picture behind everything on the slide is `data-background-image="<file>"` on the `<section>`, a file of the slide's
folder. It covers the slide, its middle kept; `data-background-size="contain"` shows it whole instead, over the slide's
background colour (`data-background-color`, else the `bg-*` class's, else the theme's). `data-background-opacity`
(0 to 1) says how much of the picture shows over that colour, so the colour is a veil that keeps text readable: the
editor's Darken is `bg-dark` (light text) and Lighten `bg-white` (dark text) with an opacity below 1.

`data-copy-of="<id>"` on the `<section>` says the slide began as a copy of that slide (a writer puts
it on a copy it makes; it is never updated). A reader MAY use it to offer to show one slide in place
of its copies; nothing else depends on it, and the slide it names may be gone.

### A slide's size

A presentation has one page (its `"size"`, section 4). A slide says the size it was made for itself:
`data-size="<size>"` on its `<section>`, written as a presentation's `"size"` is (`16:9`, `4:3`, `16:10`, `a4`, or a
width and height in px, `1080x1350`, within the same bounds), and drawn as that is: 720 px high and as wide as its
proportions make it, so every place and size on the slide is in px of that box (a `16:9` slide's is 1280 × 720, a
`1080x1350` slide's 576 × 720). A slide without it was made for 16:9. A writer gives a new slide the size of the
presentation it is made in, leaves it out when that is 16:9, keeps it when the slide is copied or reused, and never
changes it when the slide is merely saved; it changes only when a person asks for that.

How a reader draws a slide on a presentation's page, where S is the slide's size and P the page's (both as drawn):

- **The same shape** (width over height within 1 %; `1920x1080` and `16:9` are one shape): the slide is laid out at
  P. Nothing is fitted.
- **Another shape, whole** (the default): the slide is laid out in a box of S, exactly as on a page of its own (its
  layout's areas, its `data-box` shares, its things placed by hand and what runs over are all measured in that box),
  and the box is scaled by min(Pw / Sw, Ph / Sh) and centred on the page. The bands this leaves beside the box, or
  above and below it, show the slide's own background colour when it has one (`data-background-color`, a `bg-*`
  class), else the theme's page background; a background picture or video covers the box only. What the
  presentation draws on every slide (the footer with the page number, the section bar) is drawn once, at P, as on
  every other slide.
- **Another shape, adapted**: where the slide's place in the outline says `"fit": "adapt"` (section 4; a fact of
  that place in that presentation, never written into the slide), the slide is laid out at P as if it had been made
  for it. The layout's areas flow or are shares of the page; a thing placed by hand keeps its left and top, and one
  that would run past the right edge of a narrower page is drawn smaller to fit (its place and size times the
  page's width / 1280).

A slide on no presentation's page (a library's card, a slide opened alone) is drawn on a page of its own size.

A slide from before `data-size` says none. One that only presentations of a single shape other than 16:9 show is
read as made for their size (the first such presentation's), so that a library made before the attribute looks as it
did; any other is 16:9. A writer writes that size into such a slide the next time it saves it. Because the rule reads
the presentations around the slide, a writer that changes them (a presentation's size, or which presentations show
the slide) in a way that would change what the rule gives first writes the size the slide had into it, `16:9`
included: `data-size="16:9"` is valid and means what leaving it out means everywhere else.

### Classes

<!-- generated:slide-classes -->
- Layout: The section's class names its layout: a built-in one (title, plain, section, two-col, statement, blank) or one of the library's layouts/.
- On the section also: `top`, `bg-accent`, `bg-dark`, `bg-light`, `bg-white`.
- Size: `size-xs`, `size-s`, `size-l`, `size-xl`, `size-xxl`.
- Tone: `tone-text`, `tone-heading`, `tone-background`, `tone-panel`, `tone-accent`, `tone-muted`, `tone-alert`, `tone-ok`, `mark-text`, `mark-heading`, `mark-background`, `mark-panel`, `mark-accent`, `mark-muted`, `mark-alert`, `mark-ok`.
- Font: `font-heading`, `font-serif`, `font-mono`.
- Text styles, on a `<p>` (the theme's Subtitle and Caption; see 5): `subtitle`, `caption`.
- Helpers: `fragment`, `meta`, `small`, `left`, `panel`, `accent`, `deck-table`, `plain-rows`, `shape`, `geom`, `head`, `label`, `video-box`, `text-box`, `slide-link`, `group`.
- Code: language-<name> on <code> names the language of highlighted code.

- `<aside class="notes">`: the speaker notes: only the speaker sees them, and an export without notes leaves them out.
- `<aside class="lecture-notes">`: the slide notes: the text a reader gets beside the slide (Read, the handout, exports).
- `<aside class="events">`: the slide's events, when its steps are more than things shown on a click (see Events); written with hidden, so that a reader that does not know it shows the whole slide.
<!-- /generated:slide-classes -->

### Notes and markers

The speaker notes, `<aside class="notes">`, are the speaker's only: a reader MUST NOT show them to
an audience, and an export meant for others MUST leave them out. The slide notes, `<aside
class="lecture-notes">`, are for readers: Read, handouts and exports show them beside the
slide. A slide SHOULD hold at most one of each, the slide notes before the speaker notes. (The
class keeps its earlier name, lecture notes; tools call them slide notes on screen.) A reader's
own notes, called "Your notes" on screen, are not part of the format: they stay in the reader's
browser.

<!-- generated:markers -->
In the text of <aside class="notes">. Markers SHOULD stand only in speaker notes; a reader MUST NOT show them as text.

- `[pause]`: hold the Teleprompter 2 seconds
- `[pause Ns]`: hold it N seconds (as [pause 5s] or [pause 1.5s]); a reader MUST take a bare number, as [pause 5], for seconds, and a writer SHOULD write the s
- `[pause Nm]`: hold it N minutes (as [pause 2m])
- `[next]`: where the speaker moves on to the next slide: hold until it changes
- `[step]`: where the slide's next fragment is spoken: a reminder to click
- `[step auto]`: where the slide's next step comes by itself: the Teleprompter does the click as it scrolls past
<!-- /generated:markers -->

### Events

A slide's steps, what happens on each click while it is presented, are usually things that appear:
`class="fragment"` on each, as reveal.js has it, with `data-fragment-index` when the order is not the
file's or several come on one click. That stays the whole of it for most slides. A slide that needs
more (a thing hidden again, an answer two seconds after its question without a click, a video that
plays when shown, a zoom on a part of a diagram) holds a short list of its events instead, plain text
in the slide's own file, one line per event:

```html
<section id="quiet-otter">
  <h2>Why does it level off?</h2>
  <video id="clip" data-src="clip.mp4"></video>
  <img id="chart" src="chart.svg" alt="The result">
  <p id="why">Why does it level off?</p>
  <aside class="events" hidden>
    <p>click: show #clip, play #clip</p>
    <p>end #clip: hide #clip, show #chart</p>
    <p>after 2s: show #why</p>
    <p>click: zoom #chart</p>
  </aside>
</section>
```

An event is one trigger (when it happens) and one or more actions (what happens). `hidden` keeps the
list off the slide in a reader that does not know it, which then shows the whole slide at once; the
reference tool's own pages load what plays the list only for a slide that has one.

<!-- generated:events -->
In <aside class="events" hidden>, the section's last child, holding one <p> per event. Each line: `<trigger>[ if <condition>]: <action>[, <action>…]`.

Triggers:

- `click`: on a click (a key, a remote, a tap): the slide's next step; these are numbered, in the list's order
- `with`: with the event before it in the list (the slide opening, for the first line)
- `after <time>`: that long after the event before it in the list (the slide opening, for the first line)
- `open`: when the slide opens
- `end #<id>`: when the video or sound #<id> ends
- `at #<id> <time>`: when the video or sound #<id> reaches that time
- `click #<id>`: a click on the thing #<id> while the slide is on show; not one of the slide's steps (see below)
- `at <time>`: that long after the slide opened
- `hover #<id>`: when the pointer comes over the thing #<id> (on a touch screen: a tap on it); not one of the slide's steps (see below)

Conditions (after if):

- `presenter`: the event happens only in the Presenter view (the speaker's screen)
- `audience`: the event happens only where the audience looks, not in the Presenter view

Actions:

- `show #<id> [<effect>]`: shows the thing
- `hide #<id> [<effect>]`: hides it
- `highlight #<id>`: marks it in the theme's accent colour
- `dim-rest #<id>`: dims the things beside it (the other items of its list, the others in its group or on the slide), and not it
- `play #<id>`: plays the video or sound
- `pause #<id>`: pauses it
- `seek #<id> <time>`: takes it to that time
- `zoom #<id>`: zooms the slide in until the thing fills it
- `zoom back`: zooms the slide back out
- `countdown #<id> <time>`: the thing's text counts down from that time to 0:00
- `set #<id> "<text>"`: the thing's text becomes that text
- `add #<id> <number>`: adds the number (negative to take away) to the number in the thing's text: a counter
- `go <where>`: goes to another slide: next, prev, first, last, its number in the talk or its id; after a delay, the talk moves on by itself

Effects (of show and hide): `fade` fades in or out (without a word: fade, as a fragment does); `none` at once; `slide` slides in from below, or out downwards; `grow` grows from small, or shrinks away. A time is seconds with an s (2s, 1.5s) or minutes and seconds (1:20, 1:02:03).

A slide whose steps are all things shown on a click is written with reveal.js's fragments (class="fragment", data-fragment-index) and has no list. Only a slide that needs more holds the list: then the list says every event of the slide, and its things carry no class fragment (a fragment beside a list is ignored). A thing is named by its id (#<id>), an element of the same slide. Before the first event, a thing whose first show or hide in the list is a show is hidden; everything else is shown. The click events are the slide's steps, in the list's order; with and after follow the event before them in the list, and so make a chain with it; the other triggers happen when their moment comes, whichever step the slide is at. The events with a click on the same thing (click #<id>), or with the pointer over the same thing (hover #<id>), are that thing's own sequence, apart from the steps (as PowerPoint's triggers): each click on it, or each time the pointer comes over it, does the next of them in the list's order, with the events that follow it; they never take the slide's steps on, so the next press does the next step as before. Going back one step undoes the click event of that step and everything that happened after it, last first: things shown, hidden, dimmed or zoomed go back, and a video or sound returns to its time, playing or paused as it was, and a text set, added to or counting down gets its words back. An event with a condition counts as without it (a click is a step everywhere), but its actions happen only where the condition holds. When the slide is reached going backwards, every step is done at once. Read, print and a PDF show the slide as it is after every event in the list (its last state). Room for later: a reader MUST ignore a condition it does not know (the event happens as without it), MUST take a trigger it does not know for click, and MUST ignore an action it does not know; a writer MUST keep a line it does not understand as it is.
<!-- /generated:events -->

### Shapes, tables, code, maths, media

<!-- generated:shapes -->
A shape is <svg class="shape" data-shape="<kind>" …> with its box in style="position:absolute; left; top; width; height" (px of the 1280×720 slide). Its data-* settings are the model; a reader MUST draw the geometry from them (a writer MAY write the geometry too, as the reference editor does). Each kind fills its box: a regular polygon or a star is stretched to touch all four sides, and the reference outlines (points in a 1 × 1 box) are theme/deck.js's POLYGONS and HEART. A freeform shape is data-shape="path" with its outline in data-path: SVG path data of M, L, C, Q and Z only, absolute, each point a fraction of the shape's box (0 0 its top left corner, 1 1 its bottom right: data-path="M 0.5 0 L 1 1 L 0 1 Z" is a triangle), so it stretches with its box as any shape; a reader fills it by the nonzero rule, and draws one without a data-path it can read as a rectangle. data-fill and data-stroke are a role, none, or #rrggbb. A shape's fill may be a gradient, data-gradient="<angle>deg, <colour> <n>%, <colour> <n>%, …" (as CSS's linear-gradient(): 0deg up, 90deg to the right, 180deg down; each colour a role or #rrggbb at a share of the way, spread evenly without one) or data-gradient="radial, <colour> <n>%, …" (from the middle out to its corners); data-fill is then its first colour, for a reader without gradients. A shape's fill may be a picture, data-picture="url(<file>)" (a file of the slide's folder, as every file a slide uses; url('<file>') when its name holds a space): the picture covers the shape's whole box at its own proportions, its middle kept and what is over cut away, and is cut to the shape's outline; it is the fill over a gradient, and data-fill stays the colour a reader without picture fills draws. A reader that draws the geometry puts the gradient in the shape's own <defs> (linearGradient or radialGradient and its stops), a picture there as a pattern of the box's size holding an <image> (preserveAspectRatio="xMidYMid slice"), and soft edges (data-soft-edge) as a filter there. A connector is a line whose end is attached to another element of the same slide: data-from-on or data-to-on="<that element's id>:<side>", side one of top, right, bottom, left (the middle of that side of the element's box). A reader SHOULD draw an attached end at that point, laying the line anew between its ends (an elbow leaving a top or bottom side goes up or down first); the line's own data-from, data-to and box are kept as well, so the file reads without the tool. An id an attachment names that the slide lacks leaves that end where the line's own geometry has it. A line's words (data-text, lines split by |) sit level, centred on the middle of the line's length (an elbow's too), in data-size px (24 without it), on a halo of the slide's background that breaks the line behind them; they follow the line as it moves. A shape's words (data-text) sit in its middle; data-valign="top" or "bottom" puts them against its top or bottom edge, a little in from it. A shape's or a line's words are bold unless data-weight="normal". Part of them may look different: data-text then holds the inline elements a paragraph holds for it, b, i, u, s, a with its href, and a span with a tone- class or a style of only color: #rrggbb, in the attribute's value with its quotes written &quot; (data-text="Red <b>and</b> blue"; &lt; and &gt; for < and > are the same); with data-weight="normal" only what b marks is bold. A data-text without one of those elements is plain words. The shape's size (data-size) and colour (data-color) are its words' own unless a part says another colour. A table cell's text sits at its top (the theme's baseline) unless its style says vertical-align: middle or bottom. A shape (not a line) may be cropped: data-crop="top right bottom left" in percent of the whole shape, and the box in its style is the part shown; a reader draws the whole shape as large as the box and those percentages make it, and shows only the part inside the box. A picture is cropped the same way with CSS: object-view-box: inset(top% right% bottom% left%) in its style, with the width and height of the part shown; a reader without object-view-box SHOULD show the same part (the reference tool does it with clip-path and a transform).

Kinds: `rect`, `rounded`, `ellipse`, `triangle`, `right-triangle`, `diamond`, `parallelogram`, `trapezoid`, `pentagon`, `hexagon`, `octagon`, `star`, `star-6`, `plus`, `heart`, `arrow`, `arrow-left`, `arrow-up`, `arrow-down`, `arrow-left-right`, `chevron`, `pointed-box`, `callout`, `path`, `line`, `arrow-line`, `arrow-both`, `elbow`.

Roles (a colour of the theme): `accent`, `panel`, `background`, `text`, `heading`, `muted`, `alert`, `ok`.

Any element on a slide may be turned: rotate: <n>deg in its style (CSS's rotate property, clockwise, about the element's centre). A picture or a shape may be mirrored: scale: -1 1 (left to right), 1 -1 (top to bottom) or -1 -1. The element's place (left, top, width, height, or its place in the layout) is that of the unturned box; turning never takes an element placed by the layout out of it. A reader draws both with CSS as written.
<!-- /generated:shapes -->

A table is a plain `<table class="deck-table">` with a `<thead>` row of `<th>` and a `<tbody>`.
A cell holds its words as a paragraph does (one paragraph, standing for itself, its lines split by
`<br>`), or `<p>`s or a list as a text box holds them; a cell of only `<p>`s draws them with no space
between them, as lines of one paragraph are drawn. Every text style (§5) may stand in a cell, written as
in a text thing (`<h1>` for a Title, `<p class="caption">` for a Caption…), and changes only that cell's text.
A cell's `style` may carry its fill, `background-color`, and a line of its own: `border` all round or
`border-top`, `border-right`, `border-bottom`, `border-left` for one side (each a width in px, `solid`,
`dashed`, `dotted` or `double`, and a colour, `#rrggbb` or a theme colour as `var(--accent)`; `0` none),
a side said by itself winning over `border`; a side said by neither has the theme's lines.
The space inside its cells is the theme's unless the table's `style` says `--cell-pad` (as CSS's `padding`: one, two
or four lengths in px, top, right, bottom, left), every cell's; a cell's own `padding` in its `style` wins over it.
A `<th>` draws its words bold; `font-weight: normal` in its `style` draws them as a cell's (a header
row whose look is not bold), its bold words then in `<b>`.
Code is `<pre><code class="language-…">`, its `<` and `&` escaped; `data-line-numbers` lights lines
up. A line break right after `<code>` is not a line of the code; with `data-trim` neither are the empty lines before
and after it, nor the indentation all its lines share. Where the layout places it, code is as wide as its longest line, at
most the area (then it scrolls), and a table as wide as it needs; a `width` in the thing's `style` is filled. Maths is TeX between `\( … \)` in a line or `\[ … \]` on a line of its own (the older `$$ … $$`
is read as `\[ … \]`); a single `$` is text. A YouTube video is `<youtube-video src="…" start="1:15">`; a local one is `<video
data-src="clip.mp4" controls>`. Either may carry `poster`, a picture of the slide's own folder shown in the video's place
before it plays (`poster="still.jpg"`, a still of it, as PowerPoint keeps one with every video); a reader MUST NOT fetch a
YouTube video's picture for it (the file is the picture), and shows the poster in the player's box, with a play mark,
until the video plays. A sound is `<audio data-src="clip.mp3" controls>` (mp3, m4a, wav, ogg, oga, opus,
aac or flac), its player as wide as its style says and as tall as the reader draws a player; `data-autoplay` on a
video or a sound starts it when its slide comes on show (it stops when the slide is left), and `loop` plays it again
and again. Without `data-autoplay` it plays on a click on its player. `<span data-meta="title"></span>` is filled with the
presentation's meta value of that name. A contents list is `<div data-contents>`: a reader fills it
with the sections of the presentation showing the slide, as a numbered list (a section's own sections
nested in it), each a way to the section's first slide, in place of what the div holds; a writer MAY
put the list as it last made it inside, so the file reads without the tool. `data-contents="current"`
marks the section the slide is in and dims the others (Beamer's `\tableofcontents[currentsection]`).
A link to another slide is `<a href="#<its id>">`, which a
reader showing a presentation with that slide in it follows to the slide. A cross reference is such a
link with `data-show="number"` (or `"title"`): a reader fills it with the slide's number as the
presentation counts it (or its title), in place of what the link holds, so "see slide 7" stays right
when slides move; a writer MAY put the words as last made inside, and where the presentation does not
show that slide the link keeps them (Beamer's `\ref` and `\pageref` to a frame's label). `<figure
class="slide-link">` holding such a link around a picture of that slide (a copy in this slide's own
folder) and a `<figcaption>` with its title shows the slide small, as a way to it.
`data-embed="live"` on that figure asks for the slide as it is now rather than the picture: a reader
that can draw the library's slides SHOULD show the slide drawn anew in the figure's place (the
reference tool draws it in the presentation's look, in a window loaded while the slide is on screen),
and one that cannot MUST show the picture, which stays in the file for it. `data-presentation="<id>"`
on the figure names a presentation instead of a slide (its link and picture are then of the
presentation's first slide); shown live, a reader SHOULD let the viewer step through its slides. A
live figure never shows another live figure inside it.

### Charts

The data is a plain table in the slide's own file, so that it reads without the tool and a later
version may take the same table from a data file.

<!-- generated:charts -->
A chart is a <figure class="chart" data-chart="<kind>"> holding its data as a <table>: its first row the series' names (its first cell empty), each row below a category, its name in the first cell and then a number per series (an empty cell: no value). A <figcaption> is its title; data-x and data-y label its axes. Kinds: bar (each category's bars side by side), stacked (one on another), line (a line per series), pie (the first series, a slice per category). A reader SHOULD draw it in the theme's colours with its axes, their labels and a legend of the series (of the categories, for a pie), and keep the table for those who read rather than see it; a reader that cannot draw it shows the table. A number is written with a point for its decimals (12.5), never a unit. Placed by hand its style gives its box, the title inside it; placed by the layout it is as wide as its room.

Kinds: `bar`, `stacked`, `line`, `pie`.
<!-- /generated:charts -->

### QR codes

A QR code is a thing of its own, `el el-qr` (since 2026-12-29), that keeps both what it says and its
drawing. The drawing is ordinary SVG in the slide's own file, so the code is sharp at any size, reads
without the tool, and a viewer, an export or a converter shows it as any drawing: none of them needs to
know how a QR code is made. Only a tool that changes the address or a colour makes the drawing again.

```html
<div class="el el-qr" style="position:absolute; left:1040px; top:500px; width:150px">
  <figure class="qr" data-qr="https://example.org/talk">
    <svg viewBox="0 0 33 33" role="img" aria-label="QR code: https://example.org/talk" shape-rendering="crispEdges">
      <rect width="33" height="33" fill="#ffffff"></rect>
      <path fill="#000000" d="M4 4h7v1h-7zM14 4h1v2h-1z…"></path>
    </svg>
    <figcaption>example.org/talk</figcaption>
  </figure>
</div>
```

The wrapper has a width and no height: the drawing is square at that width and the caption, when there
is one, stands under the square. The caption is the address as a person reads it (the reference tool
writes it without `https://` and a last slash, the middle of a long one left out); it is words, not a
link, and a reader MUST NOT make the code or its caption something to click.

<!-- generated:qr -->
A QR code is a <figure class="qr" data-qr="<what the code says>"> holding its drawing, one inline <svg>, and after it a <figcaption> when the address is shown under the code. data-qr is the truth: an address or any other text a code may hold, as it was typed. The drawing is made from it by the tool that writes the file and is kept in the file, so a reader draws the code without knowing what a QR code is: an <svg viewBox="0 0 N N" role="img" aria-label="QR code: <the text>" shape-rendering="crispEdges"> of one <rect> (the light plate: the whole square, the four modules of quiet around the code in it) and one <path> (every dark module), each with its colour in fill as #rrggbb. Nothing else is in it: no script, no style, no file, no colour of the theme, so the code scans on any slide. The colours are #000000 on #ffffff; others are said on the figure too, data-dark and data-light (#rrggbb), and the dark one MUST be the darker. A writer that changes data-qr or a colour MUST draw the code again; a reader MUST NOT draw it again when it opens the file.
<!-- /generated:qr -->

### Placeholders

<!-- generated:placeholders -->
data-placeholder="" marks an element whose text is a placeholder of a new slide ("Click to add title", "Click to add text"), or an <img> without src that holds a picture's place ("Click to add picture"): a reader MUST NOT show it when presenting or exporting, nor take a slide's title from it; an editor MAY show it, greyed, until it is typed over or given a picture, and then removes the attribute.
<!-- /generated:placeholders -->

### References

A slide cites a work as a paper does: the work is an entry of the library's `references.bib`, the
citation names its key, and the reader draws the short citation in the text and the full reference
where the presentation wants it. The `.bib` file is plain BibTeX, so any reference manager (Zotero,
JabRef, a text editor) reads and writes it, and a slide carries no reference text of its own: the
same slide cites the same work in every presentation, each in its own style.

```html
<p>Information has a measure <cite data-ref="shannon1948" data-page="379"></cite>.</p>
<img src="robot.svg" alt="A small robot" data-ref="robot-picture">
```

<!-- generated:references -->
- Files: references.bib at the library's top holds its references, in BibTeX; presentations/<name>/references.bib MAY add more for one presentation, and an entry there wins over the library's of the same key.
- Citing: <cite data-ref="key"></cite> cites the entry with that key where it stands; data-ref="a, b" cites several at once, and data-page="12" (or "12–14") names the page of a single one. What stands inside the <cite> is what an editor last drew there; a reader MUST draw the citation anew from the entry and the presentation's style, and MAY show the text inside when it has no entry for the key.
- Picture credits: data-ref="key" on an <img> or a <figure> credits the picture to an entry; data-credit="text" credits it in plain words ("Photo: A. Person, CC BY 4.0"). A reader SHOULD show the credit as the theme does it: as a caption under the picture or in the slide's footer.
- Keys: A key is what BibTeX allows: no white space and none of , { } ( ) " ' # % ~ = \. One that the presentation's references.bib and the library's both lack is shown as the key in brackets, [key]; it is not an error.

A reader MUST NOT fail on a citation it cannot resolve. Where the full references are shown is the presentation's "references" setting (with the library's as its default): footnotes on the citing slide, a References slide at the end, both, or neither; slide notes always show the full reference of what their slide cites.
<!-- /generated:references -->

A reader SHOULD know at least the BibTeX types `article`, `inproceedings`, `book` and `misc` (with
`url` or `howpublished`), and draw any other as `misc`. [bibtex.py](bibtex.py) reads a `.bib` file
into plain text with the standard library alone, for readers and tools written in Python.

### Files

<!-- generated:files -->
Every file a slide uses MUST be in the slide's own folder, named relative to it (src="robot.svg"), never ../ or an absolute path on the disk; addresses (https://…) are allowed. A file is named in one of the attributes below or in url(…) inside a tag (a style's background, a shape's data-picture="url(photo.jpg)"); a reader that copies, moves or bundles a slide's files finds them there.

Attributes that name a file: `src`, `href`, `data-src`, `poster`, `data-background`, `data-background-image`, `data-background-video`.
<!-- /generated:files -->

### Where a copy came from

A slide that was copied from another library MAY say so in a file `origin.json` in its folder. It is an
addition: a reader that does not know it ignores the file, shows the slide as any other, and keeps the
file with the slide's folder when it copies or moves the slide; nothing in `slide.html` refers to it,
so no edit of the slide loses it. The reference tool's validator reads past it (it reports nothing for
the file). A writer that copies a slide inside one library and gives the copy a new id SHOULD leave the
file as it is (the copy came from the same original).

```json
{
  "library": "acme/talks",
  "slide": "quiet-otter",
  "path": "slides/robots/quiet-otter",
  "commit": "9f2c…",
  "tree": "41ab…",
  "copy": "c07d…",
  "at": "2026-12-26T10:00:00Z"
}
```

| Key | | Value | What it is |
|---|---|---|---|
| `library` | MUST | text | the library it came from: `owner/repository` on GitHub, or the library's name where it has no repository |
| `slide` | MUST | an id | the slide's id in that library (the copy has an id of its own) |
| `path` | MAY | text | the slide's folder there, from the library's top |
| `commit` | MAY | 40 hex digits, or `""` | the commit of that library the copy was taken at |
| `tree` | MAY | 40 hex digits, or `""` | the git tree id of the slide's folder in that commit: the version that was copied. The original has changed when its folder's tree id is another one now |
| `copy` | MAY | 40 hex digits | the git tree id of the copy's own folder as it was taken, without `origin.json` and without the files git ignores: the copy was changed since when its folder's tree id is another one |
| `at` | MAY | a time (ISO 8601, UTC) | when it was copied |
| `updated` | MAY | a time | when the copy was last replaced by the original as it was then (`commit`, `tree` and `copy` are of that moment) |
| `declined` | MAY | 40 hex digits | a version of the original (a tree id) that was looked at and not taken: a tool offers that version no more |

A presentation that was copied whole MAY say the same of itself in its `presentation.json`, as
`"origin": {"library", "presentation" (its id there), "name" (its folder there), "commit", "at"}`; each
of its slides carries its own `origin.json`. Removing the file (or the key) is how a copy stops following
its original; nothing else changes.

### Comments

A slide MAY have comments: notes to self ("check this number") and instructions to carry out ("make
this a two-column slide"), kept in `comments.json` beside its slide.html, so that slide.html holds
nothing but the slide. A comment is about one element, named by that element's `id` (a writer gives
the element an id when it has none; the reference tool makes `<slide id>--<n>`), or about the whole
slide. Because the file is in the slide's folder, the comments go with the slide when it is copied,
moved or renamed, and git keeps their history. A reader MUST NOT show comments when presenting, and
an export (an HTML file, a PDF, a handout) MUST NOT carry them. A conversion to a format that is
edited rather than shown and has comments of its own (PowerPoint) MAY carry them as that format's
comments, and one from it MAY bring that format's comments in as these. A comment whose element is gone is
shown as one on the whole slide; it is not an error, though a validator MAY warn.

A comment of kind `"todo"` is an instruction: someone asked to "do the comments" (a person, or Claude
in the reference tool's chat) carries out the open ones on the slide, then sets `"resolved": true`
on each and says in `"answer"` what was done. Resolved comments stay until deleted.

A comment MAY point at a place instead of an element (`"area"`: x, y, width and height) and MAY
carry marks drawn on the slide (`"marks"`: freehand strokes, arrows and boxes), both in the slide's
own coordinates (the presentation's slide width and height, 1280 × 720 by default), so they land in
the same place whatever the screen. A reader shows them only while it shows the comments; like the
comments, they are never presented nor exported. Someone carrying out a comment should look at the
slide with its marks drawn on it (the reference tool: `./slide shot <presentation> <slide> --comments`).

<!-- generated:comments -->
From `schemas/comments.schema.json`. A slide's comments, beside its slide.html (optional): notes to self and instructions for someone (Claude, say) to carry out, each on an element of the slide or on the whole slide. They travel with the slide's folder and are never shown when presenting or exported.

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `comments` | MUST | list of object | The comments, oldest first. |
| (other keys) | MUST NOT | | |

A comment:

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `id` | MUST | text matching `^[a-z0-9][a-z0-9-]{0,63}$` | The comment's own id, unique in this file. |
| `on` | MAY | string | The id of the element of slide.html it is about; absent or empty: the whole slide (or its area). An id the slide no longer has leaves the comment on the whole slide. |
| `area` | MAY | list of number | [x, y, width, height] of the part of the slide it is about, when that is a place rather than an element ("put something here"); in the slide's own coordinates (its width and height, 1280 × 720 unless the presentation says otherwise). |
| `marks` | MAY | list of object | Marks drawn on the slide with the comment, in the slide's own coordinates; shown only with the comments, never when presenting nor in an export. |
| `text` | MUST | string | What it says, plain text. |
| `kind` | MAY | `"note"` \| `"todo"` | A note to self (the default), or an instruction to carry out ("todo"): what Claude does when asked to do the comments. |
| `resolved` | MAY | boolean | Done or no longer needed; kept until deleted, shown apart. |
| `answer` | MAY | string | What was done about it, said by whoever resolved it. |
| `by` | MAY | string | Who wrote it (a name, or "Claude"). |
| `made` | MAY | string | When it was written, an ISO 8601 date and time. |
| (other keys) | MUST NOT | | |
<!-- /generated:comments -->

## 4. A presentation

A presentation is `presentations/<name>/presentation.json`. It holds nothing of a slide: it names
slides by id, in order, in sections that may hold sections, and says per place whether a slide is
hidden and which transition leads to it. The same slide may stand at several places.

<!-- generated:presentation -->
From `schemas/presentation.schema.json`. A presentation: presentations/<name>/presentation.json. It names its slides by id, in an outline of sections.

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `id` | MUST | text matching `^[a-z0-9][a-z0-9-]{0,63}$` | The presentation's id: what everything else names it by. Unique among the library's presentations. |
| `title` | MUST | string | Its title, as shown and in {title}. |
| `meta` | MAY | object | Values a slide or a footer may show as {key} or <span data-meta="key">. Every value is text. |
| `meta.short_title` | MAY | string | A shorter title, for the footer. |
| `meta.author` | MAY | string |  |
| `meta.event` | MAY | string |  |
| `meta.date` | MAY | string | "auto" (the day its slides last changed) or a date as written. |
| `meta.public_url` | MAY | text matching `^https?://` | Where an exported copy of this presentation is published (a web address). A link to one slide there is this address with #<slide id> after it. |
| `meta.preflight` | MAY | string | The reference tool's checklist ticks, as it wrote them (an application setting kept here; see the audit). |
| `meta.teleprompter_wpm` | MAY | text matching `^[0-9]+$` | The reference tool's Teleprompter pace for this presentation, words a minute (an application setting kept here). |
| `meta.teleprompter_lpm` | MAY | text matching `^[0-9]+$` | The same, lines a minute, for its steady pacing. |
| `theme` | MAY | object | Its theme. Without a name, the reader's default theme (the reference tool's: generic). |
| `theme.name` | MAY | text matching `^[A-Za-z0-9][A-Za-z0-9_-]*$` | The theme: the library's themes/<name>/ first, else a built-in one. |
| `theme.colour` | MAY | text matching `^[a-z]+$` | One of the theme's accent colours where it offers several (LiU: blue, turquoise, green); a theme without them ignores it. |
| `footer` | MAY | object |  |
| `footer.left` | MAY | string |  |
| `footer.center` | MAY | string |  |
| `footer.right` | MAY | string |  |
| (other keys of footer) | MUST NOT | | |
| `header` | MAY | `false` \| `"chapters"` | false takes the section bar at the top of each slide away; "chapters" (the default, its name kept from before 2026-12-01) shows it. |
| `transition` | MAY | `"none"` \| `"fade"` \| `"slide"` \| `"convex"` \| `"concave"` \| `"zoom"` |  |
| `size` | MAY | `"16:9"` \| `"4:3"` \| `"16:10"` \| `"a4"` or text matching `^[1-9][0-9]{1,3}x[1-9][0-9]{1,3}$` | Its slides' size: 16:9 (the default, 1280 × 720 px), 4:3 (960 × 720), 16:10 (1152 × 720), a4 (A4 paper, landscape: 1018 × 720), or a size of its own, its width and height in px at 96 an inch ("1080x1920": each 96 to 5376, 1 to 56 inches, the longer at most 4 times the shorter; portrait allowed), which a writer of other formats makes its page (PowerPoint's slide size). The height drawn is always 720, a size of its own as wide as its proportions make it (1080x1920 is drawn 405 × 720), so a text size means the same at every size. This is the presentation's page; a slide says the size it was made for itself (data-size on its section) and one made for a page of another shape is shown whole on this page, or laid out at this size where its place in the outline says "fit": "adapt" (format/SPEC.md, A slide's size). Laid out at this size, a layout's areas flow or are shares of the slide, so they fit every size; a thing placed by hand keeps its left and top, and a reader draws one that would run past the right edge smaller (its place and size times the slide's width / 1280), so that it fits. |
| `reveal` | MAY | object | Options passed to the renderer (reveal.js) as they are; a reader that is not reveal.js may ignore them. |
| `archived` | MAY | boolean | Kept, but out of the library's list. |
| `references` | MAY | object | How citations and references are shown (format/SPEC.md, References); a key left out takes the library's, then the reader's default. |
| `references.style` | MAY | `"author-year"` \| `"numeric"` | A citation in the text: (Shannon, 1948) or [1]. Default: author-year. |
| `references.show` | MAY | `"both"` \| `"footnotes"` \| `"slide"` \| `"none"` | Where the full references are shown: as footnotes on the citing slide, on a References slide at the end, both (the default), or neither. |
| `references.order` | MAY | `"appearance"` \| `"alphabetical"` | The order of the References slide, and the numbers of the numeric style. Default: appearance. |
| `references.title` | MAY | string | The References slide's heading. Default: References. |
| (other keys of references) | MUST NOT | | |
| `colours` | MAY | list of text matching `^#[0-9a-f]{6}$` | The colours of its own an editor offers in its colour picker for this presentation, newest first (#rrggbb); they change nothing on a slide by themselves. |
| `outline` | MUST | list of a slide or a section |  |

An outline item, slide:

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `slide` | MUST | text matching `^[a-z0-9][a-z0-9-]{0,63}$` | The slide's id. |
| `hidden` | MAY | `true` | Kept at this place, but not shown when presenting or exported. |
| `transition` | MAY | `"none"` \| `"fade"` \| `"slide"` \| `"convex"` \| `"concave"` \| `"zoom"` |  |
| `fit` | MAY | `"whole"` \| `"adapt"` | How the slide is drawn at this place when it was made for a page of another shape than this presentation's (the slide's data-size): whole (the default, not written) shows it as it was made, scaled to fit and centred; adapt lays it out at this presentation's size. |

An outline item, section:

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `section` | MUST | string | The section's title. |
| `items` | MUST | list of a slide or a section |  |
<!-- /generated:presentation -->

Footer and header text may hold `{title}`, `{short_title}`, `{author}`, `{event}`, `{date}`, `{n}`,
`{total}`, `{chapter}` (the section's title), `{chapter_n}` and `{chapters}`; a reader fills them.

Headers and footers come in three layers, the nearest winning. Their text belongs to the
presentation and is never copied into slides, which are reused across presentations. The theme
gives each footer slot (`left`, `center`, `right`) its default text and says how the header (the
section bar) and footer look; a presentation replaces single slots with `footer` and turns the header
off with `"header": false`. Whether a slide shows them, and where, is its layout's to say (`header`
and `footer` in the layout's JSON, §5): a title, section or full-bleed picture layout leaves them
off, a content layout shows them. A slide, rarely, says otherwise for itself on its `<section>`:
`data-footer-left` (`-center`, `-right`) replaces one slot's text, `data-footer="none"` or
`data-header="none"` leaves it off, `data-footer="show"` or `data-header="show"` shows it though the
layout leaves it off. These travel with the slide when it is reused. A slot whose text is `logo`
shows the theme's logo. A theme that keeps something of its own in the footer where a layout leaves
it off (a logo on title slides) sets `--keep-footer: flex` on those slides; a slide's own
`data-footer="none"` still wins.

## 5. Themes and layouts

A presentation names a theme; a slide's section names a layout. Both are found in the library first
(`themes/<name>/`, `layouts/<name>.json`) and then among the reader's built-in ones, so a library may
customise a built-in theme by giving its own of the same name. A theme with `extends` takes the
theme it names first and its own values over them (recursively). A theme's `theme.css` and a
layout's `css` are free CSS: the format does not validate them (see 6).

Fonts. A theme names its fonts in `fonts`, as CSS font lists: the first family a computer has is
drawn. Where it may find one other than those installed:

- the library's `fonts/` folder: each file is one family's weight and style, which a .ttf, .otf or
  .woff file says itself (its name table and OS/2 table) and a .woff2 file says by its name,
  `Family-Style.woff2` (`Carlito-BoldItalic.woff2`). A reader SHOULD load a family the theme names
  from there (`@font-face`) and an export that stands alone SHOULD carry the file. A family's name
  is matched without case, spaces, dashes and underscores (`OpenSans` is `Open Sans`).
- the theme's own `fonts/` folder (`themes/<name>/fonts/<family>.<ext>`): the file's name is the family.

A slide's text takes the theme's body or heading font, or one of the classes `font-heading`,
`font-serif`, `font-mono`; it MAY name a font of its own as manual formatting, `font-family` in the
`style` of a `<span>`, a text element, a table's cell or a shape (`style="font-family:'Carlito'"`), which
wins over the text style and the theme. A reader SHOULD load such a family from the library's
`fonts/` folder as for a theme's, and an export that stands alone SHOULD carry its files. [fontfile.py](fontfile.py) reads a font file's
family, weight and style with the standard library.

Text styles. Every paragraph of a slide's text is of one of eight kinds, told by its element: Normal
text (`<p>`, `<li>`), Title (`<h1>`), Subtitle (`<p class="subtitle">`), Heading (`<h2>`), Subheading
(`<h3>`), Small heading (`<h4>`), Quote (`<blockquote>`) and Caption (`<p class="caption">`). A theme
MAY say how each looks in `styles` (below): its font, colour, bold, italic, capitals and spacing (the
space above and under it, its line spacing); Subtitle, Quote and Caption a size too, the others taking
theirs from `type`. What a style does not say is the theme's. A style's settings are over the theme's
CSS and under what the slide says about the element itself (see 6, What wins). A reader that does not
know text styles draws a subtitle or a caption as the paragraph it is.

<!-- generated:theme -->
From `schemas/theme.schema.json`. A theme: themes/<name>/theme.json, with its theme.css, fonts and logos beside it. One with "extends" gives only what differs from the theme it extends.

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `name` | MUST | text matching `^[A-Za-z0-9][A-Za-z0-9_-]*$` | Its name: the folder's. |
| `label` | MAY | string | Its name as shown. |
| `extends` | MAY | string | The theme it is based on: its values are taken first, this one's over them. |
| `based_on` | MAY | string | The built-in theme a customised copy was made from (the reference tool's Customise). |
| `scheme` | MAY | `"light"` \| `"dark"` |  |
| `palette` | MAY | object |  |
| `palette.accent` | MAY | text matching `^#[0-9a-fA-F]{6}$` |  |
| `palette.background` | MAY | text matching `^#[0-9a-fA-F]{6}$` |  |
| `palette.text` | MAY | text matching `^#[0-9a-fA-F]{6}$` |  |
| `palette.heading` | MAY | text matching `^#[0-9a-fA-F]{6}$` |  |
| `palette.muted` | MAY | text matching `^#[0-9a-fA-F]{6}$` |  |
| `palette.panel` | MAY | text matching `^#[0-9a-fA-F]{6}$` |  |
| `palette.alert` | MAY | text matching `^#[0-9a-fA-F]{6}$` |  |
| `palette.ok` | MAY | text matching `^#[0-9a-fA-F]{6}$` |  |
| (other keys of palette) | MUST NOT | | |
| `code` | MAY | object | Colours of highlighted code, by kind of token. |
| `type` | MAY | object |  |
| `type.base` | MAY | string |  |
| `type.h1` | MAY | string |  |
| `type.h2` | MAY | string |  |
| `type.h3` | MAY | string |  |
| `type.h4` | MAY | string |  |
| `type.steps` | MAY | object |  |
| (other keys of type) | MUST NOT | | |
| `fonts` | MAY | object | The fonts it names, each a CSS font list ("Carlito, Arial, sans-serif"): the first one a computer has is drawn. A family the library's fonts/ folder holds is loaded from there (see 5). |
| `fonts.sans` | MAY | string | The sans-serif font list. |
| `fonts.serif` | MAY | string | The serif font list. |
| `fonts.mono` | MAY | string | The font list of code. |
| `fonts.body` | MAY | string | The text's font: "sans" (the default), "serif", or a font list of its own. |
| `fonts.heading` | MAY | string | The headings' font: "sans" (the default), "serif", or a font list of its own. |
| (other keys of fonts) | MUST NOT | | |
| `styles` | MAY | object | The text styles: how each kind of paragraph looks (see 5). Each says only what differs from the theme. Normal text, Title, Heading, Subheading and Small heading take their size from type (base, h1, h2, h3, h4). |
| `styles.normal` | MAY | object | Normal text: a paragraph or a list's item. |
| `styles.title` | MAY | object | Title: <h1>. |
| `styles.subtitle` | MAY | object | Subtitle: <p class="subtitle">. |
| `styles.heading` | MAY | object | Heading: <h2>. |
| `styles.subheading` | MAY | object | Subheading: <h3>. |
| `styles.small-heading` | MAY | object | Small heading: <h4>. |
| `styles.quote` | MAY | object | Quote: <blockquote>. |
| `styles.caption` | MAY | object | Caption: <p class="caption">. |
| (other keys of styles) | MUST NOT | | |
| `footer` | MAY | object |  |
| `footer.left` | MAY | string |  |
| `footer.center` | MAY | string |  |
| `footer.right` | MAY | string |  |
| (other keys of footer) | MUST NOT | | |
| `header` | MAY | `"chapters"` \| `"none"` |  |
| `frame` | MAY | boolean |  |
| `logos` | MAY | object |  |
| `logos.light` | MAY | string |  |
| `logos.dark` | MAY | string |  |
| (other keys of logos) | MUST NOT | | |

A text style (`size` only in subtitle, quote and caption):

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `size` | MAY | text matching `^[0-9]+(\.[0-9]+)?(px|em)$` | Its size: px, or em of the normal text's. |
| `font` | MAY | string | "body", "heading", "sans", "serif", "mono" (the theme's fonts), or a font list of its own. |
| `colour` | MAY | text matching `^(#[0-9a-fA-F]{6}|text|heading|accent|muted|alert|ok)$` | A colour, or a colour of the theme's palette by its role. |
| `bold` | MAY | boolean |  |
| `italic` | MAY | boolean |  |
| `caps` | MAY | `"none"` \| `"all"` \| `"small"` | Capitals: as typed, all capitals, or small capitals. |
| `before` | MAY | text matching `^[0-9]+(\.[0-9]+)?(px|em)$` |  |
| `after` | MAY | text matching `^[0-9]+(\.[0-9]+)?(px|em)$` |  |
| `line` | MAY | number | The line spacing, a multiple of the size. |
| (other keys) | MUST NOT | | |
<!-- /generated:theme -->

<!-- generated:layout -->
From `schemas/layout.schema.json`. A layout: layouts/<name>.json. A slide picks it with its <section class="<name>">.

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `name` | MUST | text matching `^[a-z0-9][a-z0-9-]*$` | Its name: the file's, and the class a slide gives its <section>. |
| `label` | MAY | string |  |
| `positioned` | MAY | boolean | Whether its slots are placed at their x, y, w, h (true) or flow (false). |
| `header` | MAY | boolean or object | Whether slides in this layout show the header (the section bar): true where the theme puts it, false off, or a box {x, y, w, h} in slide pixels. Missing: as the built-in layout of its name (or the one it was copied from), else true. |
| `footer` | MAY | boolean or object | Whether slides in this layout show the footer (and the theme's rule over it): true, false or a box, as header. |
| `slots` | MUST | list of object | Its areas, in order: the first is area 1 of a slide in the layout (data-area="1"), the next 2. An area has no name and no type, and takes any thing. |
| `css` | MAY | list of string | Its CSS, a line each. It is free CSS and assumes the renderer's structure (.reveal section…): see SPEC.md, Rendering. |

An area (a slot):

| Key | | Value | What it is |
| --- | --- | --- | --- |
| `default` | MAY | `"heading"` \| `"text"` \| `"picture"` | What a new slide in the layout has in the area; nothing without it. The area with a heading is the title's: a changed layout puts the slide's heading there. |
| `continues` | MAY | integer | The number of the area that what runs past this one's bottom goes on in (a slide's data-continues). |
| `x` | MAY | number |  |
| `y` | MAY | number |  |
| `w` | MAY | number |  |
| `h` | MAY | number |  |
| `box` | MAY | list of number | Its proportional box, x y w h: fractions of the room inside the theme's margins (the layout editor's), so it fits every theme; x, y, w and h are then its box at the default margins. A slide in the layout copies it into its area's data-box. |
| (other keys) | MUST NOT | | |
<!-- /generated:layout -->

<!-- generated:builtin -->
The reference tool's built-in themes and layouts: a library's own come first, then these (another reader may have others).

- Themes: `generic`, `generic-dark`, `liu`, `neutral`, `pitch`.
- Layouts: `title`, `plain`, `section`, `two-col`, `statement`, `blank`.
<!-- /generated:builtin -->

## 6. Rendering

The format's structure (a section per slide, its elements, its classes) is renderer-neutral: a
reader may draw it however it likes. Its looks are not yet: a theme's `theme.css`, a layout's `css`
and a presentation's `reveal` options are written for reveal.js, the renderer of the reference
tool, and assume its structure (`.reveal .slides section`, `.slide-body`, its CSS variables). A
reader that is not reveal.js MAY ignore them and draw from theme.json and the layout's slots alone,
which carry the colours, fonts, sizes and regions. This dependency is stated here rather than hidden;
a renderer-neutral styling layer is future work.

What wins. For every property of an element's look, highest first: (1) what the slide's file says about
that element (its `style` attribute, and the classes and attributes of section 3 that set one thing: a
colour, a size, a fill, a place); (2) its text style, as the theme sets it (section 5); (3) the theme
and the layout; (4) the reader's own defaults. A reader that draws with CSS SHOULD keep this order
whatever the weight of the selectors; the reference tool does it with cascade layers named in that
order (`@layer vendor, app, theme, styles, manual;`) and puts a theme's `theme.css` and a layout's
`css` in the `theme` layer when it reads them, so they are written as plain CSS, with no `@layer` of
their own and no `!important` needed.

### What a reader must not run

A slide may come from someone else (a shared library, an imported presentation, HTML pasted in), and a
reader shows it with the rights of the page it is in. So a reader MUST NOT run anything a slide holds: before
it draws a slide (in every view: presenting, reading, editing, a picture of the slide, a page to print, an
exported file) it takes out `<script>` (an SVG one too), `<iframe>`, `<object>`, `<embed>`, `<frame>`,
`<frameset>`, `<applet>`, `<base>`, `<link>` and `<meta http-equiv>`, each with what it holds; every
attribute whose name starts with `on`; `srcdoc` and `data-background-iframe`; a `javascript:` or `vbscript:`
address, or a `data:` address that is HTML or script, in an attribute that holds an address (`href`,
`xlink:href`, `src`, `action`, `formaction`, `poster`, `srcset`…), read as a browser reads it (character
references decoded, tabs, line breaks and leading spaces ignored, any case); a `style` holding such an
address; an SVG animation setting one. Nothing else changes: a link, a picture, a shape, a video and maths
are drawn as written. A reader's own frames (a video's player, a live slide link) are made from the slide's
`<youtube-video>` and `<figure data-embed>` after this. A writer MUST NOT write any of it, and a reader
that edits SHOULD leave a file holding it as it is until the slide is changed. `format/sanitize.py` is the
reference tool's rules; `./slide validate` names each as an error.

## 7. Git

A library is usually a git repository, though the format does not require it. Its `.gitignore`
SHOULD leave out what can be made again: `slides/**/thumbnail.png` (each slide's picture),
`presentations/*/exports/`, `.cache/`, and heavy media, which `media.json` lists by content hash
(`{"<sha256>": {"size": n, "paths": [...]}}`) so that a missing or changed file can be told.

## 8. Compatibility

- A reader MUST ignore keys and attributes it does not know, and a writer MUST keep them when it
  writes a file back.
- Only the current form is read, and there are no aliases: an earlier name means nothing to a
  reader. A validator reports these earlier forms as errors: a section written `"chapter"` (it is
  `"section"`), `<aside class="manuscript">` (it is `lecture-notes`) and a slide in the one-file form
  (`slides/<topic>/<name>.html`; a slide is a folder) and a presentation in the one-file form
  (`presentations/<name>.json` with `<name>.brief.md`; a presentation is a folder). A theme's
  `"mode"` in a presentation is an unknown key: light and dark are themes of their own.
- A `media.json` in its form of before format 1.0 (`{"<path>": {"size": n, "sha256": "…"}}`) is not
  read; a writer lists the heavy files anew in the form of section 7.
- Changes per version: 2.0: every thing in a wrapper (§3, Things and wrappers); a slide's folder is
  its id and its name is `data-name` on its section (§1, §3 A slide's name); a 1.x library is not read
  to change (the reference tool opens it read only), and `./slide migrate` brings it to 2.0, each bare
  thing wrapped alone and its place, size, step and look moved to its wrapper, each slide's folder
  moved to its id.
  1.0 (from the drafts of 2026): a folder per slide with an id, lecture-notes,
  sections, the slides' pictures out of git, a folder per presentation with an id. (The tool's
  `./slide migrate` made these changes until 0.3; files older than 1.0 need them made before they
  are read.)

## 9. What is not the format

The format is the library's files above. It does not cover: one's preferences
(`~/.config/slide-deck/`), the reference tool's caches in `.cache/` (undo steps, thumbnails, chat
state, journals), exported files, and the tool's server and its API. A few settings of the
reference tool live in format files today and are marked as such in the reference sections
(library.json's `history`, `sync`, `merge_minutes`; a presentation's `meta.preflight` and
`meta.teleprompter_wpm`); other readers MAY ignore them.

## Appendix: git conventions of the reference tool

Optional for other tools; written down so that they can tell the reference tool's commits apart.
Its automatic commits have a short subject, `auto <kind>/<id>: <action>` (kinds `slide`, `pres`,
`theme`, `layout`, `lib`; actions `new`, `edit`, `delete`, `move`, `rename`, `restore`,
`reorder`), or `auto <kind>s: <action> ×N` for several, a body whose first line is the title (and
what changed, "text, +img"), and the trailer `Slide-Deck: auto`. A tool's migrations carry
`Slide-Deck-Migration: <what>`. `git log --invert-grep --grep='^Slide-Deck: auto$'` lists a
person's own commits.
