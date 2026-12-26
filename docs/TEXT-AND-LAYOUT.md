# Text and layout: text boxes, equations and stacks

How text sits on a slide, and how things the layout places are arranged, from 0.2 on. It is the
proposal for the text track's Part B (Benjamin via RELAY, 2026-12-03), and the build follows it in
small steps (the last section). The starting points were SPEC.md §3 (text boxes, groups,
`data-fit`) and NEXT.md's "layout inspired by front-end work".

One rule runs through all of it: **the tool never makes text smaller by itself.** A box that is too
small lets its text run over and the slide's edge shows it (`editor/edge.js`); Shrink text
(`data-fit="shrink"`) stays something one picks for a box, never something the stack does. A title
(or other text) alone in an area with a box may be set to Shrink too (Box size → Shrink text to fit;
PowerPoint's Shrink text on overflow, which an import keeps, 2026-12-09): it is picked, not done by the stack.

## 1. A text box is one container

A text box is the thing one clicks once to select and again to type in (the click model). In the
file it is a text thing, `<div class="el el-text">`, that holds its paragraphs, lists and equation lines:

```
<div class="el el-text" data-valign="middle" data-fill="panel">  ┌──────────────────────┐
  <p>Kinetic energy grows with the speed,</p>                       │                      │
  <p>\[ E = \tfrac12 m v^2 \]</p>                                   │ Kinetic energy grows │
  <ul>                                                              │   E = ½ m v²         │
    <li>doubling it takes four times the work</li>                  │ • doubling it takes… │
  </ul>                                                             │                      │
</div>                                                              └──────────────────────┘
```

The box holds what a box has in PowerPoint and Google Slides, and its paragraphs keep only their
text and its look (bold, colour, size):
- **its place**: `style` when placed by hand, or the layout's (section 3), and its `id` and `fragment`;
- **vertical alignment**, `data-valign="middle"` or `"bottom"` (top without it): where the text sits
  when the box is taller than its text (a Fixed or Fill height). Format → Align text in the menus,
  the row's Align text group, as PowerPoint's Align Text;
- **spacing**, in the paragraphs' own `style`: `line-height` (on the box or a paragraph, its
  paragraphs following it), `margin-top` and `margin-bottom` (the space before and after a paragraph,
  px) and `margin-left` and `text-indent` (its indent and its first line's, px). Line and paragraph
  spacing in the row's Box group and Format, as PowerPoint's Line Spacing; without them the theme's;
- **fill**, `data-fill` with a theme role (`panel`, `accent`, …) or `#rrggbb`, as a shape's;
- **a shadow and soft edges**, `data-shadow="<x> <y> <blur> <colour> [<n>%]"` (px, a role or
  `#rrggbb`, its opacity) and `data-soft-edge="<px>"`, as a shape's and a picture's: Shadow and Soft
  edges in the row's Box group;
- **padding**, `data-pad="s"`, `"m"` or `"l"`: the theme's spacing steps. A box with a fill and no
  `data-pad` gets `m`, so its text never touches the fill's edge; a box without a fill has none, as
  today;
- **a titled block**, `data-block="block"`, `"alert"` or `"example"` (Beamer's blocks, a theorem's
  too): the first paragraph is the title, bold in a bar of the accent, alert or ok colour, the rest on
  the panel. Titled block in the row's Box group and Format; a block in a layout's area is a box of its
  own there, never merged into the area's text;
- **text direction**, `data-direction="down"`, `"up"`, `"vertical"` or `"stacked"` (across without
  it): turned a quarter right or left, East Asian vertical writing (CSS `writing-mode: vertical-rl`) or
  letters one under another. A turned box placed by hand keeps the box its style gives, as Fixed: its
  lines run along its height. Text direction in the row's Box group and Format, as PowerPoint's;
- **columns**, `data-columns="2"` or `"3"`: the text runs on from one column into the next, 1 em
  apart (CSS `column-count`). Columns in the box in the row's Box group and Format.

A shape's words are not a text box: they are its `data-text`, lines split by `|`, one size
(`data-size`) and colour (`data-color`), bold unless `data-weight="normal"`. Part of them may look
different with the same tags a paragraph uses (`<b>`, `<i>`, `<u>`, `<s>`, `<a href>`, a `<span>`
with a `tone-` class or a colour) inside `data-text`; the field typed on the shape has the text tools
for them (Bold, Italic, Underline, Strikethrough, Text colour, Link) on a bar over it.

(History: until format 2.0 a `<p>`, a heading, a list or a quote alone stood for itself as a text box
of one, and the editor wrapped it in a `<div class="text-box">` only when it got a second paragraph or
a setting of the box. From 2.0 every text is its wrapper from the start, and `./slide migrate` brings
an older slide to that form.)

Vertical alignment needs the container: a `<p>` laid out as a column would break its own line of
text into pieces, so alignment, fill and padding are only ever on the wrapper.

**The box is the wrapper (format 2.0, 0.5 step 4b, 2026-12-09).** Every thing is a
`<div class="el el-TYPE">` (`format/SPEC.md` §3), and a text box is `<div class="el el-text">`: the
box's settings above (`data-valign`, `data-fill`, `data-pad`, `data-block`, `data-direction`,
`data-columns`, the shadow), its place, size, `data-fit`, id and steps are on the wrapper; the
paragraphs' own spacing and look stay on them. The editor selects the wrapper, so one click selects
the box and the second types in it, and every new text, title, list or quote is a wrapper
from the start, even with one line. Typing Enter in a text wrapper adds a `<p>` inside it; a wrapper
holding one heading alone (a title) is typed in that heading.

**Text is one thing (0.5 step 4c, 2026-12-09).** A text thing holding paragraphs, headings, quotes and
lists, mixed, is typed in as one, and so is a table's cell (section 1b). Its *units* are its
paragraphs, headings and quotes and each point of its lists, in reading order (`editor.js`: `unitsOf`,
`readBox`, `writeBox`):
- the arrows, Home, End and Shift go across all of it; **Enter** makes the next unit of the same kind
  (a point in the same list), but at the end of a heading or a quote a Normal paragraph, as in Word
  and Google Docs; **Backspace and Delete** at a unit's edge join it to the unit before or after,
  across a list's edge too (a list left with no point goes); Backspace at the start of a list's first
  point takes its bullet away, a paragraph again; **Tab** sets a point's level;
- **Bullets and Numbering** act per paragraph: the units at the cursor or chosen become points of that
  kind of list, or, all of them such points already, paragraphs again. A paragraph of several lines
  gives a point a line; points next to each other in lists of one kind are one list, and a point taken
  out splits its list. With the text thing selected and not typed in, all of its units. Typing goes on;
  each change is one step;
- **Text style** is offered for a list too, its points being Normal text: a point given another style
  leaves its list as that paragraph, splitting the list there;
- **Paste** from Word, Docs or a page brings paragraphs, headings, quotes and lists next to each other
  in as one text thing (a table between them is a thing of its own);
- a unit's own attributes stay as the file had them (its id, a step's number), its class and style as
  the page shows them (the row's tools change them there while typing).

A wrapper holding one heading alone stays typed in that heading, Enter a line break in it, so that a
title's wrapper never takes the text after it (`format/SPEC.md` §3).

**There is no equation thing** (Benjamin (RELAY), 2026-12-10). A text thing left holding one paragraph
that is only a display line, `<p>\[ … \]</p>`, stays `el-text`: nothing is retyped when typing ends or
text is pasted.

## 1b. A table's cell is typed in as a text box (Benjamin via RELAY, 2026-12-09)

A `<td>` or `<th>` is one more container of section 1: the editor types in it with the text box's own
code (`editor.js` startBox, readBox, writeBox, splitBox, joinBox, pasteBox), not a copy of it. A cell
holds its words in one of three forms, and the editor reads all three and writes the one it found:

```
<td>Mass</td>                                  words only: one paragraph standing for itself (lines split by <br>)
<td><p>Mass</p><p>in kg</p></td>               paragraphs, drawn with no space between them (deck.css)
<td><ul><li>one</li><li>two</li></ul></td>     a list, as in a text box
```

- **Enter** makes a new paragraph, never a new row; **Shift+Enter** a line break (`<br>`) in it. A cell
  of words that gets a second paragraph becomes `<p>`s; one left with one plain paragraph goes back to
  its words. A cell of `<p>`s stays `<p>`s. A cell left empty is `<td></td>`.
- **What is only opened is never written**: typing in a cell and leaving it unchanged makes no step and
  no redraw; the words-only form is wrapped in a `<p>` only on the page while it is typed in.
- **Tab and Shift+Tab** go to the next and previous cell, its words chosen; Tab in the last cell adds a
  row. **← and →** at a cell's first or last character, **↑ and ↓** at its first or last line, go to
  the cell beside it (↑ ↓ keep the column, by the table's grid, merged cells counted); at the table's
  edges they stay. **Backspace and Delete** at a cell's edge never join two cells.
- **Ctrl+A** chooses the cell's words; a second Ctrl+A ends typing and selects all the cells.
- **Lists**: Bullets and Numbering make the cell's paragraphs at the cursor a list's points and back,
  per paragraph as in a text thing (section 1, "Text is one thing"); Alt+Shift+→ and ← set a point's
  level (Tab is the next cell's). A cell mixing `<p>`s and a list (imported) is typed in as one.
- **The tools**: a cell's content is text in a table, by the one tools rule (`tools.js`: the type, then
  the things it sits in): the text's Style, Paragraph (with Align text down), Size, Colour, Clear and
  Arrange (acting on the table), then the table's tools not shown already in one Table ▾ (rows and
  columns, header, bands, look, the cells' fill, borders, merging). Alignment, Larger and
  Smaller with no words chosen, the font and Clear formatting act on that cell; the table stays
  selected, and Format's menus and the right-click menu follow.
- **A range pasted** (a table from a spreadsheet, a page or a document, or a spreadsheet's plain copy
  in tab-parted lines) while typing in a cell fills the cells from that one on, right and down, rows
  and columns added where it runs past the table, as one step (`tables.js` fill). With the table
  selected and no cell typed in, a paste is as before: a table of its own.
- A chart's data table (`figure.chart`) is not typed in this way: it is the chart's numbers.

Why the `:has()` in the CSS rule (`.reveal :is(th, td):not(:has(> :is(ul, ol))) > p { margin: 0 }`):
a cell of `<p>`s draws as the same cell with `<br>`s, to the pixel, and a cell mixing paragraphs and a
list (as imports make) keeps the spacing it had. Every cell written so far is words only, so nothing
moves.

## 2. Equations are content of a text box

An equation is TeX inside a text box's text, in one of two ways:
- **inline**, `\( … \)` in a line, which typing `$…$` makes (Pandoc's rule, built in 0.2);
- **a display line**, a paragraph of its own holding `\[ … \]`, drawn centred on its line with 0.5em
  above and below (deck.css, 2026-12-03).

```
 ┌ text box ──────────────────────────────┐
 │ The angular speed is                    │   <p>The angular speed is</p>
 │          ω = 2π · rpm / 60              │   <p>\[ \omega = \frac{2\pi\cdot\mathrm{rpm}}{60} \]</p>
 │ with rpm the turns a minute.            │   <p>with rpm the turns a minute.</p>
 └─────────────────────────────────────────┘
```

**Insert → Equation** makes a text thing holding one display line
(`<div class="el el-text"><p>\[ … \]</p></div>`), typed in with its formula selected and its TeX field
open; it is drawn as any display line (centred, display size), and a click on the formula opens the
field as for any maths in text. While typing in a box, Insert → Equation (and
the row's Equation) puts a display line after the paragraph at the cursor instead, inside the same
box; Equation in the text (the existing inline button) stays for maths in the line. The TeX field,
its errors, quick buttons and symbol search are unchanged (`editor/maths.js`).

**What migrates.** A format 1 paragraph holding only `\[ … \]` becomes a text thing holding it
(`./slide migrate`), and `$$ … $$` stays read as a display line.

## 3. Things the layout places stand in stacks

Every thing on a slide is placed one of two ways, as today: **Auto** (the layout places it, the
default) or **Manual** (placed by hand, `position:absolute` with `left`, `top`, `width` in its
wrapper's `style`). Manual is unchanged. Auto gets a model one can predict: each of a layout's areas (its slots: the body, the two
columns, the picture's side) is a **stack**, a column of its things in the file's order.

```
 Plain layout                 Two columns
 ┌───────────────────────┐    ┌───────────────────────────────┐
 │ title                 │    │ title                          │
 │ ┌───────────────────┐ │    │ ┌────────────┐ ┌────────────┐ │
 │ │ paragraph   (Fit) │ │    │ │ left stack │ │ right stack│ │
 │ └───────────────────┘ │    │ │            │ │            │ │
 │        ↕ gap          │    │ └────────────┘ └────────────┘ │
 │ ┌───────────────────┐ │    └───────────────────────────────┘
 │ │ list  (Fill tall) │ │
 │ │                   │ │    ↑ ↓ on a selected Auto thing: one place earlier or later in its stack
 │ └───────────────────┘ │    ← → in two columns: to the other column
 └───────────────────────┘
```

The rules of a stack:
1. **File order is the order.** The first thing in the file stands first; moving a thing in the
   stack moves its line in the file. Nothing else decides where an Auto thing goes.
2. **Nothing overlaps.** A thing that grows pushes the ones after it down; a stack that holds more
   than fits runs over the slide's edge (shown by the edge, never shrunk).
3. **Sizing per axis**: each thing's width and height is one of
   - **Fit** (Figma's "Hug"): as large as what it holds. The default, and all there is today.
   - **Fill**: the room the stack has left. Along the stack (height in a column) several Fill things
     share it equally; across it (width in a column) Fill is the stack's full width.
   - **Fixed**: a size in slide pixels, kept whatever the content.
4. **The gap** between things is the theme's. Today it is the spacing each kind of element has in
   the theme (a heading 0.55em below it, a paragraph 0.6em above and below), kept as it is so that no
   slide moves; a theme may add an even gap with `--stack-gap` (deck.css, 0 by default).
5. **A stack is centred, top-aligned or as the layout says**, as today: plain centres its stack in
   the slide, picture left starts at the top. Fill along the stack takes the room, so a Fill thing in
   a centred stack reaches from the title to the bottom.

**Keys.** With an Auto thing selected the arrow keys move it to the nearest place in that direction
among the places the layout has for it (the same places a drag shows): ↑ ↓ one step earlier or later
in a column, ← → across columns. A Manual thing still nudges by a pixel (Shift: ten), as today. The
Auto / Manual buttons under the selection say which it is; Tab during a drag, Ctrl+Shift+A and Arrange → Put in the layout's
area switch between them (Alt is not used: it moves windows on many Linux desktops).

**Sizes in the editor.** The row and the floating toolbar get Size for an Auto thing: Width Fit /
Fill / Fixed, Height Fit / Fill / Fixed, in plain words, the menu saying each axis's state and a
Fixed one's size. Only moving makes a thing hand-placed (Benjamin, 2026-12-03); resizing an Auto
thing keeps it Auto: a side handle sets that axis Fixed at the size it is let go at, the things after
it reflowing during the drag; a corner sets both (freely; Shift keeps a picture's or shape's proportions,
2026-12-11); a side dragged to the area's whole width or height snaps to Fill, a guide drawn at the edge
while it snaps (View → Snap to guides off: no snap); a double click on a handle sets that axis back to
Fit (a corner: both). Each resize is one Ctrl+Z; Esc in mid-air puts it back. A Manual thing keeps
its width and its existing height choice (Fit to text, Fixed, Shrink text), which is the same
three-way choice for one axis. On a Manual thing (2026-12-09) a double click on a handle fits the box
to what it holds along that side: a side the width or the height, a corner both; text to its words
(a fitted height is Fixed at that height), a picture or video to its own proportions keeping the
other side; a shape, line, table, chart, group or turned thing stays as it is. A double click on the
turn handle turns it straight. One Ctrl+Z each, written as a drag's end.

**Why a stack and not boxes placed by the layout's x, y, w, h.** The layouts' slot rectangles
(`layouts/<name>.json`) are a picture of the areas for the editor and other readers; drawing each
thing into a fixed rectangle would make a long list overlap the next thing, which is what a stack
prevents. The layouts' CSS already lays the body out as a column (plain, picture left and right) or a
grid of columns (two columns), so the stack is what readers draw today with sizes added.

**Pictures keep their proportions (Benjamin, 2026-12-03).** A picture or video in a stack is never
stretched: with one axis Fill or Fixed the other follows the picture; with both set (or one capped by
the theme's `max-height`) it is drawn whole inside its box (`object-fit: contain`, deck.css). A side handle on it grows it in
proportion: that axis set, the other back to Fit. With Shift only that side changes and the picture
fits inside the new box. A corner changes the box freely (the picture drawn whole inside it) and
Shift keeps the box's proportions, as for hand-placed pictures (2026-12-11; before, the other way
round), whose side handles still stretch them as PowerPoint's do. Before this, a Fill width (capped
in height by the theme) and two Fixed axes stretched a picture.

## 3b. Layers: the layout is one layer (2026-12-03, Benjamin's try-it-and-see)

Lower in the file is on top, always; each thing is one layer (deck.css isolates it), and there is no
z-index. A slide's content is three parts, top to bottom in the file:
1. things placed by hand **behind** the layout (a background picture);
2. **the layout**: every thing it places, together, in their stack's order;
3. things placed by hand **in front** of the layout (a picture over text, an arrow).

So the stack model and depth never fight: the layout's things keep their order for the stack, and a
hand-placed thing is either behind all of them or in front of all of them. The price, accepted: a
hand-placed thing cannot sit between two of the layout's things in depth.

- **New things** and things **taken out of the layout** (a drag by hand, Manual) go last,
  in front. A thing **put into the layout** joins the stack at its place; the arrow keys still move
  it among the layout's places.
- **Bring forward / Send backward** move a hand-placed thing one layer, the layout counting as one:
  from behind, Bring forward passes the whole layout and lands in front. **Bring to front / Send to
  back** go to the end or the start. For a thing the layout places they are greyed, the tip (and the
  keys' message) saying the layout is one layer.
- **Readers**: deck.css draws a hand-placed thing that follows any of the layout's things at
  z-index 10, so it stays in front even of what a layout lifts itself. A wrapper holding only hand-placed things (a click step's `<div class="fragment">`) counts as
  hand-placed. An older file with a hand-placed thing between the layout's things is drawn with it
  in front, which is where the editor and the migration put it.
- **Groups**: the same rule inside a group. A group's members are all placed by hand (from its
  corner), so inside a group it is simply the file's order. A group inside a group is one member of
  the outer one, its own members in their order inside it.
- **Editor**: `layer()` in `commit` keeps the rule (editor.js, "layers"), so every path that adds,
  lifts or drops things writes the three parts; `order()` moves through them.
- **Migration**: `./slide migrate --layers` (until 0.3; app/backend/layers.py) put older slides in this order,
  each thing keeping its depth (a z-index above 0, or standing after the first of the layout's things:
  in front; below 0, or before them all: behind), and took every z-index out, moving whole lines.

## 4. The format's changes

All additive; a slide without them reads and looks as before (format 1.0-draft, CHANGELOG entry; this
is history: in format 2.0 the box's settings are the text thing's wrapper's, `el el-text`, and the
validator's warnings about a paragraph standing for itself are gone):
- `<div class="text-box">` may carry `data-valign` (`middle`, `bottom`), `data-fill` (a role or
  `#rrggbb`) and `data-pad` (`none`, `s`, `m`, `l`). They belong on the div only; the validator warns
  when they are on a paragraph standing for itself.
- An Auto thing (no `position:absolute`) may carry `data-w="fill"` and `data-h="fill"`, and
  `width` and `height` in px in its `style` for Fixed. Without them it is Fit, as now.
- A reader lays the things of a layout area out as a stack: file order, no overlaps, Fill sharing
  the room left along the stack and the stack's width across it, Fixed as given.
- Nothing is removed and nothing is renamed; `data-fit` keeps its meaning for Manual boxes.
- Layers (§3b): the file's order is the depth, the layout's things together; `z-index` and a
  hand-placed thing between the layout's things are warnings now.

## 5. Migration and pixel parity

No slide needs to change to keep its look, so there is no migration step for this: the new
attributes are only written when one uses the new controls. Parity is shown instead: every slide of
the tool's examples (68 pictures) and of a copy of `~/slide-deck` (100 pictures) is drawn before the
viewer's CSS changes and after each step, and `scripts/parity.py compare` must find no difference.
Two things are left as they are on purpose:
- the pitch's slides are almost all placed by hand. Turning them into stacks would move them; they
  stay Manual, and a new slide starts Auto as always;
- the text a contenteditable left behind (a `<br>` at the end of a paragraph, as in `dev-testing`)
  is cleaned when that slide is next saved, not by a sweep.

If Benjamin wants the library tidied (hand-placed things that happen to stand in a column turned
back into a stack), that is a separate, optional step that moves pixels, and it is asked first.

## 6. Build order

Small commits on 0.2/core, each with a light check:
1. **Viewer and format**: deck.css draws `data-valign`, `data-fill`, `data-pad`, `data-w`, `data-h`,
   Fixed sizes on Auto things and `--stack-gap`; SPEC.md, rules, validator, format CHANGELOG; parity
   on both sets (`format-check`, parity).
2. **Arrow keys**: an Auto thing moves among its places, a Manual one nudges (`stack-check`, new).
3. **Size**: Width and Height Fit / Fill / Fixed in the row and the floating toolbar for Auto things;
   the handles resize an Auto thing in the layout (side: one axis Fixed, corner: both, the area's
   edge: Fill with a guide, double click: Fit), done (`stack-check`, `toolbar-check`).
4. **Text box settings**: Align text top / middle / bottom, Fill and Padding for a text box; a lone
   paragraph wrapped into the div when it gets one (`stack-check`, `typing-check`). Done 2026-12-03:
   Align text in 0e04c45, Box fill and Padding in the Paragraph group and Format after it (`valign-check`).
5. **Equations in a box**: Insert → Equation while typing adds a display line in the box
   (`maths-check`). Done 2026-12-03: after the paragraph at the cursor, a lone paragraph boxed first,
   a heading or a list as before.

## 7. Layout areas as copies in each slide (Benjamin's choice, 2026-12-03)

Each slide holds its own copy of its layout's areas, as PowerPoint's placeholders on a slide are its
own: a change to the layout in the library never moves an existing slide until it is applied again.
The areas themselves are changed in the layout editor only, not on one slide (Benjamin, 2026-12-22);
what one slide needs of its own is placed by hand.

**In the file.** The section names its layout and the version it was applied from; each area is a
container holding its things in stack order:

```
<section id="quiet-otter" class="two-col" data-layout="two-col 5c1e">
  <div data-area="1"><h2>Kinetic energy</h2></div>
  <div data-area="2"><p>It grows with the speed …</p></div>
  <div data-area="3"><img src="graph.png" alt="…"></div>
  <img src="badge.png" style="position:absolute; left:1100px; top:40px; width:120px">   ← by hand, in front
</section>
```

- **Where an area's box is copied.** A layout made in the layout editor is a set of boxes in px
  (`"positioned": true`); those are the layouts a library edits, and each area on the slide carries
  its own box: `style="left:80px; top:176px; width:544px; height:368px"` (no `position` property, so
  never mistaken for a thing placed by hand). The built-in layouts (plain, two columns
  …) are code, drawn by the talk's theme (its margins, gap and alignment), and a library never edits
  them (the layout editor edits a positioned copy); their areas carry no box, so a slide reused in a
  talk with another theme still looks right there and every slide keeps its pixels. The layout editor
  gives the areas it saves proportional boxes (`data-box`).
  (Considered and dropped: a grid template in `fr` copied into every slide; the picture layouts are
  not grids, and it would have needed a second form anyway.)
- **Slide sizes (2026-12-06).** A presentation of another size (4:3, 16:10, A4: its `"size"`) is
  720 px high and narrower. The built-in layouts flow into its width; a proportional box
  (`data-box`) is a share of the room inside the margins at every size; a box in px (an area's
  `style`, a positioned layout's slot) is the 1280 px slide's, its left and width times the slide's
  width / 1280 (`--slide-x`, set by deck.js; looks.py `across`). No layout needs a copy per size.
  A size of one's own (2026-12-09: `"1080x1920"`, File → Slide size… → Custom) is drawn 720 high the
  same way, narrower (portrait) or wider than 1280; a box in px is scaled across a wider slide too.
- `data-layout="<name> <version>"`: the version is the first four hex digits of a hash of the
  layout's file (its slots and CSS) when it was applied; the editor's layout gallery compares it with
  the library's layout now.
- **An area** is `<div data-area="2">`, a stack (§3) of its things in file order. It is only a region: it has a
  number, its place in the layout's order from 1, and no name and no kind, and it takes anything (Benjamin, 2026-12-22).
  A layout may say what a new slide gets in it (`"default": "heading"` and the like). It is
  never selected or moved itself while a slide is edited. Hand-placed things
  stay outside the areas, before them (behind) or after them (in front), by the layers rule (§3b):
  the areas together are the layout's one layer.
- **The plain layout is two areas** since 0.5: the first for its heading (`"default": "heading"`), the
  second for what follows (`app/theme/layouts/plain.json`). It was one area when this was written.

**Editing the areas** (`app/editor/layout-edit.js`). Edit layout… in the Layout panel edits a draft of
the layout, drawn with the slide's own things in it; the slide's file is not written. Saving puts the
draft in the library, and the slide takes it in one step (one Ctrl+Z); the other slides in the layout
are updated or left, asked then. The layout overlay (Shift+F9) shows a slide's areas as it has them.

**A new slide and new things.** A new slide holds only its layout's default elements; an empty area
shows nothing. A new thing goes in the first empty area, not the heading's and not one that only takes
what runs over; with none empty it is placed by hand (`areaForNew` in `app/editor/placement.js`).

**Several things into one area** (Arrange → Put in the layout's area, 2026-12-10): they go into
that area's `<div data-area>` one after another, in their order, each still its own thing; never
into a wrapping `<div>`, which format 2.0 refuses. A slide whose file has no areas gets its
layout's areas first, each thing in the area it is drawn in now, so nothing else moves; the areas
and the move are one Ctrl+Z.

**Choosing a layout** writes the new layout's areas (template or boxes, name and version) and keeps
each thing in the area of its number, counted in the layout's order (Benjamin, 2026-12-22): what was in
the first area is in the first, the second in the second, whatever it is. The one exception is the
heading of the old layout's heading area, which goes to the new layout's. With fewer areas, what was in
those that are gone goes last in the last one, in order, and nothing is dropped; with more, the others
are empty. Hand-placed things stay where they are. One Ctrl+Z undoes it all. `relaid` in
`app/editor/editor.js` and `by_number` in `app/backend/areas.py` (Apply to all) say the same.

**Blank** (`blank`, 2026-12-11) is the built-in layout with no areas at all: no title, no
placeholders, no CSS that places things by their order. Choosing it in the editor places each thing
the old layout placed by hand where it is drawn now (as a new thing is) and takes the areas out, so
nothing moves and nothing is lost; an empty placeholder ("Click to add…") goes. A slide changed to
Blank outside the editor (Apply to all, a file written by hand) has nobody to measure where things
are drawn: its things keep their order, outside any area, and are drawn one under the other as a
plain slide's until they are placed by hand. A new slide in Blank is an empty `<section>`.

**The library's layout changing.** Existing slides keep their copy. In the layout gallery a slide
whose layout changed in the library since it was applied shows a small dot, "Updated in the
library: apply again?"; applying again uses the rule above. In the Layout mode, **Apply to all
slides using it…** first lists the slides it would change, then applies the rule to each: one
commit for the whole library (the History panel restores it), and one Ctrl+Z per open presentation.

**Readers (as built).** deck.js, when it draws a slide, takes an area without a box out of the way:
its things stand in the slide body as they always did, each saying its area in `data-in-area`, so
every rule of deck.css, the layouts, the themes and a library's own CSS (`.slide-body > h2`) reaches
them unchanged, and a layout places by area where it matters (two columns: `[data-in-area="2"]`
in the first column, the grid packed densely). An area with a box holding one thing draws that
thing in the box itself (`.deck-slot`, as a positioned layout's slot always did, the theme's rules
still reaching it); one holding several is a stack in the box (`.deck-area`, a flex column). A
positioned layout's own placing rules skip a slide with `data-layout`. A slide without areas (written
by hand, older files) is read as before, so the change is additive, and the validator says nothing
of it.

**Areas are independent (Benjamin, 2026-12-03).** A thing the layout places never moves to another
area by itself. When an area's things do not fit, they run past its edge, marked as the slide's
edge is (red), with a small menu at the area: **Fit text** (the text made smaller until it fits, as
for a group; the one place the tool scales text, and only when asked) and **Continue on a new
slide** (the things that overflow move to a copy of the slide right after it, same layout). Moving a
thing to another area is by hand only: a drag, or right-click → Move to area ▸ (Shift held in a drag
locks it across or down).

**Linked areas** (`app/theme/flow.js`). In the layout editor an area may continue in
another (2 continues into 3; a chain, 2 into 3 into 4, too), one flow as threaded text frames are: the things fill the first
and the first whole thing that runs over goes on at the top of the next with every one after it, before what that
area holds of its own (Benjamin, 2026-12-22: a thing is never split, a list neither). The first thing in an area stays
there even when it is taller, and runs over. The file keeps every thing in the area it was written in. The built-in **Two
columns** layout offers it as a switch, Text runs on into the right column (until 2026-12-22 a layout of its own). No overflow area of its own: a link to an empty area is one.
Two things follow, both meant so. The last area of a chain has nowhere to send what does not fit, so it runs over its
bottom, off the slide if there is enough of it, and the editor marks it "Runs over" as it does any area. And an area
needs an edge to run past: a box of its own, which the layout editor always writes, or a layout whose CSS draws columns,
as Two columns does. In a layout written by hand with neither, all areas are one column, and a link there changes nothing.

**Migration and parity.** `./slide migrate --areas` (until 0.3) gave every slide its layout's areas, each
thing put in the area today's CSS puts it in (two columns: by the grid's order, first left, second
right, and so on; a positioned layout: by its slots' rule in looks.py). Every slide of the tool's
examples, the test library and a copy of ~/slide-deck is drawn before and after and must be alike
(no theme CSS needs rewriting, as above). Measured 2026-12-03: the tool's examples 68/68, the test
library 5/5, the format's example library 11/11, and `./slide migrate --areas` on a git clone of
~/slide-deck 101/101, all at 0/255. ~/slide-deck is migrated only after that report and Benjamin's
yes.

**Build order:** 1. this section; 2. format (SPEC, rules, validator, the version), deck.css,
layouts and themes drawing areas, parity on hand-written copies; 3. `./slide migrate --areas` and
parity on the tool's examples and the test library; 4. the editor working inside areas (selection,
typing, stacks, arrow keys, Size, layers, overlay), and the tool's slides migrated with it;
5. overflow marked at an area's edge with Fit text and Continue on a new slide, Move to area ▸ and
Shift-drag between areas; 6. choosing a layout by the rule, one Ctrl+Z, the notice; 7. dragging an
area's edge; 8. the library's dot and Apply to all slides using it…; 9. the report and
~/slide-deck. Linked areas come after the maths revision.

## 8. Four levels: what wins (Benjamin via RELAY, 2026-12-09)

For every property of a slide's text (its font, size, colour, weight, spacing …), highest first:

1. **The formatting on the element itself**: its style attribute, and what the editor writes as a class or
   attribute about that one thing (a colour from the palette `tone-accent`, a size `size-l`, a fill
   `data-fill`, Fill and Fixed, a place by hand, hidden). A font picked from the font list (the font box, the
   floating toolbar's Aa, Format → Colour and font → Font; `editor/fontpick.js`, 0.4) is here: `font-family`
   in the style attribute of the words selected (a span), of the whole text, of a table's cell or of a shape, so
   it wins over every layer; the list's theme entries (Headings, Serif, Monospace) are this level's classes
   `font-heading`, `font-serif`, `font-mono`, and Body text takes both off.
2. **Its text style**: Normal text, Title, Subtitle, Heading, Subheading, Small heading, Quote, Caption, as the
   theme sets them.
3. **The theme**: its values and its theme.css, and the layouts' CSS (a layout is the theme's for one kind of slide).
4. **The tool's defaults**: app/theme/deck.css.

It is done with CSS cascade layers, named once at the top of deck.css:
`@layer vendor, app, theme, styles, manual;`. A later layer wins over an earlier one whatever the weight of its
selectors and wherever it stands in the page; the style attribute wins over every layer; CSS in no layer (the
editor's marks, Read, the Presenter view, a step's state) wins over the slide. Where each kind of CSS sits:

| Layer | What is in it | Where it comes from |
|---|---|---|
| vendor | reveal.js's reset.css and reveal.css, KaTeX's CSS | `/vendor/…?layer=vendor` (serve.py), wrapped in an export |
| app | the tool's defaults | deck.css's `@layer app { … }`, references.css |
| theme | the layouts' CSS, then the theme's fonts, values and theme.css | looks.layouts_css, looks.theme_css |
| styles | the text styles' rules | looks.theme_css (from the theme's `styles`) |
| manual | the slide's own settings as classes and attributes, and the rules that fit the theme's look to one place (a heading last in its box, a cell's paragraphs, a footnote's lines) | deck.css's `@layer manual { … }`, deck.js's #deck-fills rules |
| (none) | the pages' own: the editor's marks, Read, Presenter view, events.js, the idle cursor | editor/viewer CSS, injected styles |

One helper puts CSS in a layer: `looks.layered(layer, css)` (app/backend/looks.py), which reads the order from
deck.css. Every place a slide is drawn uses it or the same order: the viewer and editor pages (deck.css linked
first, then reveal.js's), the theme editor's preview and a theme switched (both fetch looks.theme_css), thumbnails
and `./slide shot`, PDF, Read and handouts (drawn in those pages), and the one-file export (html_out.py: deck.css
first, the rest wrapped). A user's theme.css stays a plain file: it is put in `theme` when it is read. No
`!important` inside a layer: it would turn the order round. `tests/cascade-check.py` sets one property at all
four levels and takes them off one at a time, in the viewer, the editor and an export, in Chromium and Firefox.

A theme's rule that must reach a slide over the tool's default needs no weight now; a rule of the tool's that a
theme must not undo (a heading last in its box has no room under it) sits in `manual`. On a slide with a dark
background the footer's colour is set as the footer's own `--muted` as well, so a theme's `color: var(--muted)`
still draws it light.

**Text styles in practice.** Normal text sets its looks on the slide (`.reveal .slides section`, inherited), so a box
formatted by hand passes its own on to its paragraphs; its spacing goes on the paragraphs and items. Subtitle, Quote
and Caption have a size of their own; the other five take the theme's type scale (`type.base`, `type.h1` to `h4`),
the same values the theme editor's Text sliders set. The Statement layout scales its quote (`--quote-scale`). Picking a
style in the editor (tools/text.js `setTextStyle`) clears level 1 on the paragraph (its style attribute's text
properties; its size-, tone-, font- and alignment classes) and, inside it, spans' size, colour, font, line and letter
spacing (`<font>` and spans left bare unwrapped), keeping bold, italic, underline, highlight, links, maths and code,
and its place set by hand. A list's points are always Normal text; a table cell typed in, and a range of
selected cells, are offered every style (since 2026-12-10 and 2026-12-22). So a
font picked for a paragraph or its words goes when a text style is picked for it, as it does with Clear
formatting and Use the presentation's theme; the font box then says the style's font again.

Known limits: a theme.css rule set directly on `p` beats Normal text's inherited look (a rule on the element beats
an inherited value, whatever its layer); a library's own copy of the old Quote layout made before 2026-12-09 lacks `--quote-scale`, so its quote is
drawn at the Quote style's size.

## Open questions (with the choice made, to be revisited)

- The word for Hug: **Fit** on screen ("Fit to text" is already there; a newcomer reads it without
  decoding), Hug only in this document's mapping to Figma.
- Several Auto things in one column of two columns: each column is its own stack only once things
  are sorted into columns by the layout's rule (alternating without areas; with areas each column's
  things stand one after another, and Put in the layout's area gives a slide its areas for that,
  2026-12-10). Left as the grid it is; a
  "stack" container one can put things in (`<div class="stack">`, NEXT.md's auto-layout idea) is the
  next step if Benjamin wants it.
- An even theme gap instead of per-element spacing would be cleaner but moves every slide; kept as
  an opt-in `--stack-gap` until a theme wants it.
