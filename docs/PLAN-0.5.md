# Plan for 0.5 — Every element in a wrapper

Written 2026-12-09 from Benjamin's decision of the same day (through RELAY; docs/DECISIONS.md, the entry
of that date). Each thing on a slide becomes one `<div>` with a class naming its type, and the content
sits inside it: text, a picture, a table, a video. Layout is meant to be one of the tool's strengths, and
this makes it simple: layouts and themes place and style the wrappers and nothing else, the editor
selects, sizes and moves every kind of thing the same way, and each tool follows the type of what is
selected. Today text has two forms (a bare `<p>` or `<ul>`, or a `div.text-box`), each other kind is its
own element, and a layout's CSS has to know every tag that may stand in an area. The files are rewritten
once, by a migration, and from then on there is one form: slide-deck format 2.0. 0.5's first core item
(ROADMAP.md). Sizes are agent days, estimated from reading the code, not measured.

## Rules for all of it

- One form. After the migration a slide has wrappers only; the validator reports a bare element at a
  slide's top level, in an area or in a group as an error, with the fix (`./slide migrate <slide>`).
- No pixel moves. Every slide is drawn before and after the migration and compared pixel by pixel; the
  comparison is the gate for each step that touches drawing (`scripts/parity.py`). Exactly equal (0/255)
  where that takes little effort; otherwise the small tolerance (24/255), and every slide that differs
  at all is looked at (Benjamin, 2026-12-09).
- Plain files still. A wrapper is a plain `<div>` with two classes; a slide stays readable and writable
  by hand. Inside a wrapper the content is the same HTML as today.
- Inline things stay inline, with no wrapper: a link, a citation, a cross reference, a comment's anchor,
  a special character, inline maths, a `<span>` of a colour or size, a list item.
- No backward compatibility (Benjamin, 2026-12-09). The tool is in development, so the slides are
  brought to the new form instead of the code carrying the old one. After step 6 the editor, the reader,
  the server and the converters handle format 2.0 only: no implied wrappers, no reading of bare
  elements, no upgrade on save. The one code that knows the old form is `scripts/migrate.py`, run once:
  on the examples, every check's own slides and fixtures, and Benjamin's library (a dry run and his
  go-ahead first). The validator says the old form is wrong and points to `./slide migrate`.
- Where migrate.py lives and when it goes (RELAY's choice): a developer script in `scripts/`, not in
  `app/`, still reachable as `./slide migrate` through the 0.5 release, because people on 0.4 have
  libraries to migrate and a slide restored from History from before the migration comes back in the
  old form. It was to be removed in the release after 0.5; Benjamin, 2026-12-23: the library
  conversion (`./slide migrate` and the removal of what is left of format 1) goes after Slide as a Page,
  not before. Where this plan says "through 0.5" or "after 0.5" of the command below, read that.
- Transition scaffolding, until step 6 only. Until step 6 switches the repository's own slides, the
  tool still has to draw and validate them, so it keeps what that needs: the reader's rules for the bare
  form beside the wrapper's (step 2), the validator checking a 1.x library as before with its note
  (step 1), `reads` 1 and 2 in format/version.json. Step 6 deletes all of it in the same commit as the
  switch; after 0.5 nothing but migrate.py knows the old form.
- Benjamin's own library is migrated with step 6, on the go-ahead he gave on 2026-12-09 (step 7).

## The model

```
<section id="quiet-otter" class="two-col" data-layout="two-col 5c1e">
  <div data-area="title">
    <div class="el el-text"><h2>Kinetic energy</h2></div>
  </div>
  <div data-area="left">
    <div class="el el-text fragment" data-valign="middle" data-h="fill">
      <p>It grows with the speed:</p>
      <ul><li>twice as fast,</li><li>four times the energy.</li></ul>
    </div>
    <div class="el el-text"><p>\[ E = \tfrac12 m v^2 \]</p></div>
  </div>
  <div data-area="right">
    <div class="el el-picture"><img src="graph.png" alt="Energy against speed"></div>
  </div>
  <div class="el el-shape" id="badge" style="position:absolute; left:1100px; top:40px; width:120px; height:60px">
    <svg class="shape" data-shape="rounded" data-text="New"></svg>
  </div>
</section>
```

- **The wrapper is the thing.** It is what one clicks once to select, what the layout places, what is
  sized, moved, put in front or behind, hidden, locked, named and stepped in. Its type class says which
  tools it has.
- **The content is what it shows.** Text holds paragraphs, headings and lists, mixed. A table's cells hold
  words, paragraphs and lists as today, with no wrapper inside a cell: a cell's content is text content.
- **Areas, groups and layers do not change.** An area holds wrappers in stack order. A group is a wrapper
  holding wrappers, nested as deep as groups are. Things placed by hand stay outside the areas, behind or
  in front (TEXT-AND-LAYOUT §3b).
- **Header and footer** are not in slide files and stay that way: the reader draws them from the theme,
  the layout and the presentation, and from 2.0 it draws each one as `el el-header` and `el el-footer`, so
  a theme styles them as it styles any thing.

### The class names

One scheme (Benjamin, 2026-12-09): `el` on every wrapper, and `el-<type>` for its type. `.el` is "a thing" in one short
selector (`.slide-body > .el`), and the `el-` prefix cannot clash with a library's own classes (`.quote`,
`.code` and `.table` are common names in themes and in reveal.js's own CSS).

The other choice is to reuse today's classes (`text-box`, `group`, `deck-table`, `shape`, `chart`).
It was weighed and is not recommended. Three of those five classes sit on the inner element today
(`deck-table` on the `<table>`, `shape` on the `<svg>`, `chart` on the `<figure>`), so the inner element
would have to be renamed, or the same class would mean the wrapper on one kind and the content on
another. There is also no common class to place every thing by.

What happens to today's classes: `text-box` and `group` are renamed in place (`el el-text`,
`el el-group`; the `<div>` is kept, no new element). `deck-table`, `shape`, `chart` and `video-box` keep
their meaning on the inner element, so every rule that styles a table, a shape or a chart still applies.

| Type | Wrapper class | Inside | Today's form | What the migration does |
|---|---|---|---|---|
| Text | `el el-text` | paragraphs, headings (`h1`–`h4`), lists, quotes (`blockquote`, the Quote text style), mixed; a display equation line among them | a bare `p`, `h1`–`h4`, `ul`, `ol`, `dl`, `blockquote`; or `div.text-box`; or a plain `div` holding only paragraphs and lists (the pitch's hand-placed text, the tutorial's columns) | wraps each bare one in its own wrapper (no merging); renames `text-box` in place; adds the classes to a plain `div` of text in place |
| Equation | none (decided 2026-12-10: a formula is text, `el el-text`) | `<p>\[ … \]</p>` in a text | a bare `<p>` holding only `\[ … \]` (or the older `$$ … $$`) | wraps it as `el-text`; `$$` stays as written |
| Picture | `el el-picture` | `<img>`, or `<figure>` holding it and a caption; a slide link, `figure.slide-link` (step 1's choice, to confirm) | a bare `img`, `figure`, `picture` | wraps it |
| Video | `el el-video` | `<video>` or `<youtube-video>` | bare | wraps it; deck.js draws the player inside the wrapper, not in a `.video-box` of its own |
| Audio | `el el-audio` | `<audio>` | bare | wraps it; the same for `.audio-box` |
| Table | `el el-table` | `table.deck-table` | bare | wraps it |
| Chart | `el el-chart` | `figure.chart` and its data table | bare | wraps it |
| Code | `el el-code` | `<pre><code>` | bare | wraps it |
| Shape | `el el-shape` | `svg.shape` (its words in `data-text`, as today) | bare | wraps it |
| Line or arrow | `el el-line` | `svg.shape` of a line kind | bare | wraps it |
| Contents | `el el-contents` | the list the reader makes | `div[data-contents]` | adds the classes in place |
| Group | `el el-group` | wrappers | `div.group` | renames in place; its members are wrapped |
| Header, footer | `el el-header`, `el el-footer` | drawn by the reader | drawn by the reader | nothing (no file holds them) |
| Later | `el el-qr`, `el el-quiz` | – | – | – |
| (no type) | – | – | a step's `div`: `<div class="fragment">` holding things placed by hand (three pitch slides: alignment, hook, one-idea) | open for step 3: the step onto each member's wrapper (with one `data-fragment-index`), or a group; the validator at 2.0 calls it "no thing" |

The rows' data is `format/rules/slide-html.json` (`things`: the types, what each holds, format 1's forms
in the order they are told apart, the attributes of each side); the validator reads it, and the
migration and a browser linter are to read the same.

**A quote is text** (Benjamin, 2026-12-09). There is no quote type: Insert → Quote makes a text thing
in the Quote text style, and a top-level `<blockquote>` of format 1 becomes an `el-text` holding it.

**Headings are text** (Benjamin, 2026-12-09). A title is an `el-text` whose first block is a heading. The
alternatives were a type of its own (`el-title`) or a heading as a type. Text styles already treat
Title, Heading and Subheading as kinds of paragraph, and PowerPoint's title is a text placeholder. A
layout's title area finds its title as the `el-text` in `data-area="title"`, or, on a slide without
areas, the first `el-text` that starts with a heading: the same rule its CSS uses today, one level up.
A title wrapper is never merged with the text after it.

**Placeholders** keep `data-placeholder` on the inner element (the greyed words, the dashed picture). A
wrapper holding only placeholders is not drawn when presenting, in thumbnails and in exports, so an
empty Fill box takes no room (one rule in deck.css).

**Shapes with words** keep their words in `data-text` on the `<svg>` in 0.5. Turning a shape's words into
real text inside the wrapper is a separate choice, for later. The tools rule below already gives a
shape's words the text tools.

### What moves to the wrapper, what stays inside

| On the wrapper (the thing) | On the inner element (the content) |
|---|---|
| its place: `style` `position`, `left`, `top`, `width`, `height`, `transform` (turned) | what it is: `src`, `data-src`, `alt`, `poster`, `controls`, `start`, `end`, `loop` |
| its size in a stack: `data-w`, `data-h`, a Fixed `width` and `height`; its fit, `data-fit` | a picture's crop (`object-view-box` in its `style`, drawn at the wrapper's size) |
| its area on a slide without area boxes: `data-in-area` (the reader's and the editor's, on the page only: no file holds it) | a shape's geometry and words: `data-shape`, `data-text`, `data-path`, `data-fill` of the shape |
| its id (events and connectors name things by id), `class="fragment"`, `data-fragment-index` | a chart's `data-chart`, `data-x`, `data-y`; a table's own `style` (`--cell-pad`), its rows and cells |
| `data-hidden`, `data-locked`, `data-name` | each paragraph's text style (`h2`, `p.subtitle`, `blockquote`), classes and spacing |
| the box's look: `data-fill`, `data-stroke`, `data-width`, `data-dash`, `data-radius`, `data-pad`, `data-valign`, `data-block`, `data-direction`, `data-columns`, `data-shadow`, `data-soft-edge` | a paragraph's or list item's own step (`fragment` on a `<p>` or `<li>`) and id |
| formatting of the whole thing: `tone-`, `size-`, `font-` classes and `color`, `font-size`, `font-family`, `line-height` in its `style` (inherited by its content) | `data-placeholder`, `data-meta`, citations and every inline element |

A heading's box look (`data-fill` and the rest on an `h1`–`h4` today) moves to its wrapper.

**Spacing.** A paragraph's margins stay where the theme puts them, inside its wrapper. This keeps every
pixel, because a grid or flex item never collapses margins, and in a block flow they collapse through a
plain `<div>`. The editor frames a thing by its wrapper, minus its first and last child's outer margins,
so the frame fits the words (2026-12-09: today a `div.text-box` in two columns is framed 38 px taller
than a bare `<p>` holding the same line, for this reason). Turning the spacing between things into the
layout's even gap (`--stack-gap`) would move pixels; that is a theme's choice for later.

### Tools follow the type and its parents

The row and the menus are decided by one rule in the tool registry: the groups of the selected thing's
type, then, for each thing it sits in, that parent's groups, folded. Some examples:
- a cell typed in: text, then table;
- a picture in an entered group: picture, then group;
- a shape's words typed in: text, then shape.

Each tool acts on the nearest thing of its own type. Today `kindOf` (toolbar.js) reads one kind from the
selected element's tag, and `GROUPS` lists each kind's groups by hand. The `cell` kind is a hand-written
union of the text groups and the table groups, and several tools branch on `c.kind === "cell"`. Shapes
carry a Text group of their own. An entered group's tools vanish. The rule replaces all four.

**Lists are text.** Bullets and Numbering turn paragraphs into points and back inside one text thing, as
in a table's cell today. The list levels act per point. Text style is offered for a list's row too,
its points being Normal text. A text thing mixing paragraphs and lists is typed in as one.

## Steps, in build order

Each step merges alone with the suite green. Until step 6 the tool still writes 1.x (format/version.json
stays 1.x) while each part learns to read and write the wrappers; step 6 switches to 2.0 in one commit.

1. **The format, 2.0 in writing.**
   - Files: format/SPEC.md (§3 things and wrappers, the class table, the reference sections made again),
     format/rules/slide-html.json (the `el-` classes, which attributes belong on a wrapper), format/validate.py
     (for a library at 2.0: a bare thing is an error naming its fix; an attribute on the wrong side is an
     error; 1.x libraries are checked as before, with a note "./slide migrate makes it 2.0"),
     format/CHANGELOG.md, format/examples (a valid 2.0 library and invalid cases); app/backend/deck.py and
     app/backend/serve.py open a library of an unknown major version read-only, with a message (SPEC §1).
   - Size: about 2 days.
   - Checks: `format`, `docs`, `repo`.
   - Exit: `format-check` green on 1.x and 2.0 examples; each invalid case fails with its fix.
   - Built (2026-12-09): format/version.json `reads` 1 and 2. So from step 1 the tool opens a 2.0 library to
     change it, and until steps 4 to 6 it writes things into it in the 1.x form, which the validator then
     reports. No library is at 2.0 before step 7 but format/examples/library-2.0 and the checks' cases.
   - The validator between now and step 6 (scaffolding): a library at 2.x is checked by the things' rules,
     a bare thing an error naming `./slide migrate <slide>`; a library at 1.x, or without `formatVersion`,
     is checked as format 1 always was, with one note that `./slide migrate` makes it 2.0 (the repository's
     own slides are 1.x until step 6 and must stay valid). From step 6: only 2.x is valid, and a library
     at 1.x is one error naming `./slide migrate`.
2. **The reader draws wrappers.**
   - Files: app/theme/deck.css (18 direct-child rules, the text-box and group rules, the layer rule),
     app/theme/deck.js (8 direct-child selectors, `BOX` and `EFFECTS`, areas and `data-in-area`, shrink,
     the video and audio boxes, fragments), the 13 built-in layouts' `css` (48 rules), the four themes'
     theme.css (5), app/backend/looks.py, Read (app/viewer/study.js), the one-file export (app/convert/html_out.py).
   - The rules are written to match a wrapper and, until step 6, the bare form beside it, so nothing moves
     in between. The bare form's rules are scaffolding, marked as such where they stand, and step 6
     deletes them.
   - Size: about 2.75 days (no quote type to style).
   - Checks: `cascade`, `layouts`, `layout-areas`, `areas`, `layers`, `viewer`, `reading`, `export`,
     `thumbs`, `shapes`, `chart`, `tables`, `audio`, `events`, `headers`.
   - Exit: parity for every slide of the examples, tests/library and format/examples (0/255 where it
     comes cheaply, else 24/255 with each differing slide looked at); hand-wrapped twins of a few slides in
     tests/library draw the same as the bare originals.
3. **`./slide migrate`.**
   - Files: scripts/migrate.py (on the pattern of the earlier app/backend/layers.py and areas.py: whole lines
     moved, indentation kept, `<pre>` untouched; it reads format 1's forms from format/rules/slide-html.json,
     `things.old-forms`), app/cli (the command), a new `migrate-check`.
   - migrate.py is the only code that knows the old form. It stays a developer script in scripts/, reachable
     as `./slide migrate`, and is removed, with the command and migrate-check, after Slide as a Page
     (Benjamin, 2026-12-23; the plan first said the release after 0.5).
   - Options: `--dry-run` (writes nothing: the report, the diff and before and after pictures);
     `--library DIR`; single slides by path.
   - Size: about 3 days.
   - Checks: `migrate` (new), parity.
   - Exit: on copies of the examples, tests/library and format/examples: parity passes, a second run
     changes nothing, `./slide validate` at 2.0 is clean but for the slides the report lists, and a
     library's own CSS is rewritten or listed with file and line (the built-in themes and layouts are
     step 2's, rewritten by hand).
   - Built (2026-12-09): scripts/migrate.py, `./slide migrate`, `migrate-check`. The step's div is taken
     apart onto its things' wrappers; a library is migrated whole or not at all (`--allow-listed`);
     formatting stays on the element inside (the rules allow either side, and a heading's own colour
     beats one inherited). On the tool's examples one slide is listed: pitch/showcase, whose two areas
     each hold a plain `<div>` around a code block and an equation, or a table.
4. **The editor's element layer**, in four parts. 4a comes first: it moves code without changing what
   it does, and the parts after it are then small diffs in small files instead of changes inside
   toolbar.js's 2,235 lines. Moving and changing in one diff would also make it hard to see that a move
   changed nothing. 4a touches no file format, so it may be done before steps 1–3 or beside them.
   - 4a, one file of tools per type (about 2 days; Benjamin, 2026-12-09). Details below the steps.
   - 4b, the thing is the wrapper (about 3.75 days; Insert → Quote makes a text thing in the Quote style): selecting, moving, sizing, layers, areas, groups,
     Insert, paste and drop make and keep wrappers. Files: app/editor/editor.js (`isObject`, `objectAt`,
     `insert`, `insertAll`, `byHand`, `setStyle` targets, stack sizes, `layer()`, areas; `boxed()` and
     `textBox(el, wrap)` go), draw.js, crop.js, tables.js, maths.js, quickinsert.js, painter.js,
     layers.js, contextmenu.js, smartpaste.js, richpaste.js.
     Every inserted thing is a wrapper from the start, whatever it holds (Benjamin, 2026-12-09: today
     Insert → Text box with one line saves a bare placed `<p>`, and only a second line makes it a
     `div.text-box`; he saw it in the Code view). A check inserts each kind with one line or one
     element, saves, and reads the file for its `el el-TYPE` wrapper.
   - 4c, text is one thing (about 2.5 days): paragraphs and lists mixed, typed in as one; Bullets and
     Numbering per paragraph; text style in a list's row; a cell's text on the same code. Mostly in
     tools/text.js after 4a.
   - 4d, the one tools rule (about 1.5 days): toolbar.js `kindOf` and `GROUPS` from type and ancestors,
     the `cell` kind and its branches gone (in tools/text.js and tools/table.js after 4a); tools.js says
     the rule.
   - Checks: `typing`, `box`, `valign`, `stack`, `selection`, `pointer`, `toolbar`, `tools`, `styles`,
     `maths`, `draw`, `group`, `tables`, `paste`, `smartpaste`, `layers`, `contextmenu`, `editor`,
     `deselect`, `esc`, `quickinsert`, `direction`, `painter`, `pictures`, `chart`, `code`, `audio`,
     `menus`, `menubar`.
   - Exit: those checks green with every new thing written as a wrapper; the rows for today's kinds are
     unchanged apart from the parents' groups.
5. **Converters, imports and new slides.**
   - Files: app/convert/deck_out.py (writes wrappers; its four "wrap only when needed" branches become
     one rule), deck_in.py (reads the kind from the wrapper's class; a folder in the old form is refused
     with `./slide migrate`, never read), app/backend/deck.py (`starter`, the area placeholders of a new slide), app/editor/layout-panel.js
     (sample content), templates/.
   - pptx_in, beamer_in and beamer_out work on the model only and do not change for the wrappers.
   - A fix rides along, decided for 0.5: a table's row heights. An export to PowerPoint writes every
     row the same height today, the table's height divided by the row count (app/convert/pptx_out.py:559).
     The import does read each row's own height (pptx_in.py:538, `Box.heights`, written by
     deck_out.py:486 as `height` on the `tr`). So ours → PowerPoint → ours loses uneven row heights.
     The fix: pptx_out writes each row's own height where the model has them, deck_in reads a `tr`'s
     height into the model, and `roundtrip-check` gets a case.
   - Size: about 2.25 days, the row heights half a day of it.
   - Checks: `pptx`, `pptx-out`, `beamer-in`, `beamer-out`, `beamer-compile`, `roundtrip`, `convert-out`,
     `convert-page`, `import-draw`, `export`.
   - Exit: those green; every imported slide and every new slide validates at 2.0.
6. **The switch to 2.0.**
   - format/version.json to 2.0. The tool's examples, tests/library and format/examples migrated with the
     command. The checks' own slides (about 70 checks hold slide HTML) rewritten by the migration's
     function, and their expectations updated.
   - The scaffolding deleted in the same commit, so that after it nothing but scripts/migrate.py knows
     the old form:
     - the bare form's rules in deck.css, deck.js, the layouts and the themes (step 2);
     - in format/validate.py: the 1.x mode (`check_slide`'s `two` branches, the format 1 placement
       warnings about `text-box`), `Findings.notes` and the note; a library not at 2.x becomes one error
       naming `./slide migrate`; `things.old-forms` stays, read by the validator's "here <div class=…>"
       and by migrate.py;
     - format/version.json `reads` becomes `["2"]` (with `format` 2.0). deck.format_unknown then calls a
       1.x library "a newer format": it needs a second sentence for an older one ("run ./slide migrate"),
       and stays read only. A library.json without `formatVersion` is read as the tool's own version, so
       after the switch an unstamped 1.x library opens as 2.0 and only the validator's errors show it:
       step 6 decides whether the migration stamps every library it finds without one first;
     - tests/format-check.py: format/examples/library (1.x) migrated to 2.0 or removed beside
       library-2.0, its note's expectation and its round trip; the 1.x invalid cases migrated;
     - nothing else in app/backend/deck.py or app/backend/serve.py carries 1.x and 2.x side by side (step 1 checked:
       the read-only refusal reads `reads` and stays).
   - The skill (plugin/skills/slide-deck/references/writing-slides.md), docs/WORKFLOW.md, README,
     docs/TEXT-AND-LAYOUT.md (§1, §3).
   - Size: about 2.75 days (no server migration of a stray slide, no first-save upgrade; the scaffolding's
     deletion added).
   - Checks: the full suite in Chromium and Firefox; `./slide bench` against 0.4.
   - Exit: all green; bench within its noise on load and drawing times.
7. **Benjamin's library**, with step 6. His go-ahead is given (2026-12-09, through RELAY): the library
   is all test material now, so it is migrated whole, without a dry run for him to approve first, and
   it need not be perfect.
   - When: as soon as the tool on main reads format 2.0 (step 6), so that he is never left with a
     library his tool draws wrongly. Not before, and nothing else touches the library until then.
   - A plain copy of the folder is made beside it first, and removed when he says.
   - The migration in his library as one commit, not pushed.
   - Odd cases, such as the showcase slide's plain `<div>` of things: the simplest fix by hand that
     works (the div becomes a group, or its children stand alone), in his library and in the tool's copy
     alike, each one listed. No new old-form rule is built into the migration for them.
   - CSS the migration cannot rewrite: fixed by hand where it is quick, the rest listed.
   - Pixel differences on his slides are acceptable when they are reported.
   - Then, at the 0.5 release: `./slide examples from-library` for the pitch and the tutorial as usual,
     and the tool's newer how-to slides taken into his library.
   - Size: about half a day.

## Step 4a in detail: one file of tools per type

The editor's tools move out of the surfaces into `app/editor/tools/`, one file per type of thing and
one per kind of work that is not a thing. Each file holds its type's tools and their state and run
helpers, and registers them with `SlideTools.register`. tools.js stays the registry. The surfaces
(toolbar.js for the row, the floating toolbar and the Format panel; menubar.js; contextmenu.js; the
edges in footer.js; the badge in editor.js) only say where tools show, never define one; any tool may
show on any surface. It is code moved, not changed.

**Where tools are defined today** (2026-12-09):
- toolbar.js (2,235 lines): the Insert tools (line 1164), the box and code tools (1205–1460) and
  `ROW_TOOLS` (1513–1827, about 140 tools), with their helpers in lines 360–1150 (formatting, lists,
  text styles, spacing, list marks, cross references).
- menubar.js (700 lines): about 100 commands of the File, Edit, View, Insert, Format, Slide, Arrange,
  Tools and Help menus (lines 35–190).
- contextmenu.js: three (Edit text, Show the code, Placement).
- footer.js: Edit header. areas.js: Put in the layout's area. manuscript.js: the Slide notes row's
  tools.
- The engines that do a type's work and define no tools stay where they are, and the tool files call
  them: tables.js, draw.js, crop.js, maths.js (the equation's popup), builds.js, fontpick.js, text.js
  (colours and sizes of words), painter.js.

| File (app/editor/tools/) | What moves into it | About |
|---|---|---|
| text.js | Style, Paragraph, Size, Colour, Clear: bold to cite, caps, bullets, numbering, list marks, levels, alignment, align text, spacing and its menus, font, sizes, colours, text style, clear; the formatting, list, text-style and list-mark helpers | 520 lines |
| box.js | a box's look, shared by text, pictures and shapes: box fill, border, width, dash, corners, padding, titled block, direction, columns, Box size (`data-fit`), shadow, soft edges | 260 |
| table.js | rows and columns, header row, stripes, table look, the cells' fill, borders, sides, width, dash, merge and split | 130 |
| picture.js | crop, fit, corners, replace, shrink, alt text, reset size | 80 |
| media.js | video (start, end, replace, poster, autoplay, muted, loop) and sound (start, loop) | 70 |
| shape.js | fill, gradient, picture fill, outline, width, dash, corners, words, kind; a line's ends | 160 |
| chart.js | chart data, Insert → Chart | 40 |
| equation.js | Insert → Equation, Equation in the text | 30 |
| code.js | language, colours, tokens, line numbers, highlight, reset (served as /editor/tools/code.js, apart from the Code view's /editor/code.js) | 90 |
| group.js | ungroup, fit text, group | 30 |
| arrange.js | size in the layout, forward, backward, duplicate, reset place, delete, format options, align and distribute, tidy, row, column, line up, Placement, Put in the layout's area, the Arrange menu | 230 |
| insert.js | the Insert tools and menu: text box, picture, video, sound, table, shape, line, code, quote, link, reference, cross reference, contents, new slide | 130 |
| slide.js | theme, background, transition, hide, columns at the top, layout, new slide in a layout, the Slide menu, Slide notes on the rail, Edit header | 150 |
| file.js | the File menu | 60 |
| edit.js | the Edit menu (undo, redo, cut, copy, paste, find, the painter, older versions), Edit text, Show the code | 80 |
| view.js | the View menu (zoom, panels, guides, snapping, the theme and layout editors) | 80 |
| help.js | the Tools and Help menus (preferences, keys, feedback, the docs) | 50 |
| notes.js | the Slide notes row's tools (from manuscript.js) | 60 |

18 files and about 2,250 lines moved. What stays in each surface afterwards:
- toolbar.js, about 800 lines: drawing the row, its groups (`GROUPS` per type), folding, the floating
  toolbar's list (`FLOAT`), the Format panel, `openMenu` and the pickers the tools open.
- menubar.js, about 550 lines: the menu trees (lists of ids), drawing, keys and Search the menus.
- contextmenu.js, about 115 lines: its lists and the menu at the pointer.

**How a tool says where it shows.** Already today no tool carries its own places. A surface declares
them (`SlideTools.surface(name, places)`: the row from `GROUPS` and `LEAD`, the floating toolbar from
`FLOAT`, the Format panel from `KINDS`, the menu bar from its trees, the right-click menus, the edges,
the badge, the rail). `SlideTools.where(id)` reads them back for the docs and for Search. What changes is
only where the definitions live. One guard is added to `SlideTools.problems()`: a tool registered by a
file outside `/editor/tools/` (the registering script's address) is reported, so `tools-check` fails
when a surface defines a tool again.

**Loading: every tool file with the editor, not lazily.**
- Today the page holds 4 scripts, and main.js fetches about 40 of the editor's own in parallel,
  run in order (`ordered`). The bench's first visit to the editor is 102 requests and 2,882 kB.
- The server is Python's threaded `http.server`, answering HTTP/1.0 (`protocol_version` is not
  set), one connection per request, `Cache-Control: no-cache` on the app's files. A later visit asks
  again for each file and gets a short "not modified".
- 18 more files make about 120 requests (+18 %). The bytes stay about the same, since the code is
  moved, not added. On 127.0.0.1 a browser opens up to six connections per host on HTTP/1.x, so this is
  some three more rounds of small requests: an estimated 5–20 ms on Editor ready, 227 ms for a talk
  today. Step 6's `./slide bench` measures it, and the step is accepted while Editor ready keeps its
  word ("smooth").
- Lazy loading by type was weighed and is not recommended. The registry must know every tool when the
  editor starts: the menus, Search the menus, Preferences → Keys, the shortcuts, `tools-check` and the
  docs site's dump all read it at once. A lazy file would need a light manifest of every tool's entry
  loaded up front, which is a second place per tool, the opposite of this step's aim.
- The panels loaded when first opened today (layers.js, layout-panel.js, theme-panel.js, chat.js) stay
  so. A tool file may load a heavy helper of its own lazily, as the panels do, if one ever needs it.

**The guard.**
- `tools`, `toolbar`, `menubar`, `menus`, `contextmenu`, `pointer`, `uiscale`, `esc`, `quickinsert`,
  `prefkeys` and `docs` green.
- The registry's dump (`SlideTools.dump()`, what docs-dump.py writes: every tool's id, label, icon,
  description, keys, type, kinds, places, aliases and stamps) taken before and after the move is
  identical. A dozen lines of script, run once at the end of 4a.

## The migration in detail

- **One slide at a time, idempotent.** A slide already in 2.0 is left alone. A slide it cannot parse, or
  whose top level holds something it does not know, is not touched and is listed with the reason. The
  rest are rewritten.
- **What it writes.** Each bare thing gets its own wrapper, never merged with its neighbours, so order,
  steps, ids and pixels stay as they were. The attributes of the table above move to the wrapper; the
  rest stay. `text-box`, `group` and `data-contents` divs get their classes in place. A text box 2.0 would
  draw otherwise is listed instead: one of one element where a thing of one element is drawn as that
  element alone (placed by hand, unless a fill or padding took a paragraph's margins in the box too; a
  list in an area's box of several; a quote; a heading with the box's look, or with more after it), and
  one that starts the slide with a heading, which 2.0 takes for the title.
- **A library's CSS.** Its themes' theme.css and its layouts' `css` are rewritten where the rewrite is
  mechanical:
  - `X > T`, a tag or a class of content as a direct child of the slide body, an area or a section:
    - becomes `X > .el:has(> T)` when the rule places or sizes (grid, flex, order, align and justify,
      position, width, height, z-index; a margin styles, since a paragraph's margins stay inside its
      wrapper, Spacing above);
    - becomes `X > .el > T` when it only styles (colour, font, border, background);
    - a rule doing both is split in two.
  - `X > *` becomes `X > .el`; T may be a list, `:is(h1, h2)`.
  - The first thing if it is T, `X > T:first-child`, becomes `X > .el:first-child > T:first-child`: each
    thing of format 1 is one wrapper in the same place, so it is safe while no slide's first thing is a
    `<div>` made a thing in place or a step's `<div>` taken apart (what they held would match).
  - What it does not rewrite is listed with file and line in the report, and left as it was:
    `:nth-child`, `:last-child` and the other counts, `:first-child` where it is not safe, `+` and `~`
    between things, selectors it cannot parse.
  - The built-in layouts and themes are rewritten by hand in step 2, not by these rules.
- **The format version.** `formatVersion` in library.json becomes 2.0 in the same commit. SPEC §1 already
  says a reader must refuse, or open read-only, a library of a major version it does not know, but today's
  tool does not read the field. 0.5 adds that refusal (step 1, in app/backend/deck.py and the server), so
  later versions guard themselves. There is no 0.4 patch release, so a 0.4 tool would still open a 2.0
  library, draw its layouts wrong and write bare things into it: a library is migrated only with the
  0.5 tool, and the release notes say to update every machine that opens it.
- **History.** The migration is one commit in the library, "The slides in format 2.0 (./slide
  migrate)", shown as one entry in Version history. Restoring an older version of one slide from History
  puts a 1.x slide into a 2.0 library as it was: nothing converts it on the way, the validator reports
  it, and `./slide migrate <slide>` brings it to 2.0 (one reason the command stays through 0.5). The
  editor's undo starts afresh when a slide is opened, so no undo step crosses the migration.
- **Refusals.** It does not run on a library with unsaved changes or uncommitted edits, nor while an
  editor has a slide of it open. It says why and what to do.

## Cost

An estimate from reading the code, not measured:

| Step | Agent days | Before the answers |
|---|---|---|
| 1 format (built) | 2 | 2 |
| 2 reader | 2.75 | 3 |
| 3 migration | 3 | 3 |
| 4 editor (4a tools moved 2, 4b wrapper 3.75, 4c text 2.5, 4d tools rule 1.5) | 9.75 | 10 |
| 5 converters, with the row heights | 2.25 | 2.5 |
| 6 switch, with the scaffolding deleted | 2.75 | 3 |
| 7 Benjamin's library | 0.5 | 0.5 |
| **Total** | **about 23** | about 24 |

What Benjamin's answers of 2026-12-09 removed: the server drawing a stray 1.x slide through the migration
and writing it as 2.0 at its first save, with the editor's note; deck_in reading an old folder through
the migration; History's restore running it; the validator's 1.x mode living on after 0.5; and the quote
type in the reader, the editor and the converters. That saves about a day (estimated; the deletion of the
scaffolding at step 6 costs a little back, and step 1, built, does not get cheaper).

Most of the risk and most of the days are in step 4, because the editor's code is built on "the
top-level element is the thing", and in step 6's rewrite of the checks' expectations.

## Risks, and what guards each

| Risk | Guard |
|---|---|
| Pixels move | The parity comparison of every slide, before and after, at steps 2, 3, 6 and 7; nothing merges over it |
| A library's own direct-child CSS stops matching | The mechanical rewrite and its "could not rewrite" list in the dry run, for Benjamin to see before his yes |
| Slides written by hand or by an LLM in the old form, or restored from History from before the migration | The validator's error and its fix, `./slide migrate <slide>` (kept through 0.5); the skill teaches the wrapper. Nothing reads or upgrades the old form on the way (no backward compatibility) |
| Steps (`fragment`) and `data-in-area` on the wrong element | They move to the wrapper by the table above; `events`, `builds`, `layout-areas` and `areas` checks |
| Read, the one-file export, PDF and handouts | They draw with deck.css and read text through it: `reading`, `export`, `print`, `thumbs` checks, and parity on the exports |
| More elements on the page | One `<div>` per thing, some 5 to 20 a slide; `./slide bench` against 0.4 in step 6 |
| An old tool opening a 2.0 library | 0.5 honours `formatVersion` from now on; for 0.4 (no patch release), the release notes and migrating only with 0.5 |
| The Second cleanup (reveal.js replaced) later | It reads `section` and `fragment`, which this keeps; the wrappers give it one kind of thing to step through |

## Answered, 2026-12-09

Benjamin's answers to the plan's five questions (through RELAY; docs/DECISIONS.md, 2026-12-09):

1. The class names: `el`, with `el-text`, `el-picture` and the rest.
2. Titles are text: a text thing that starts with a heading.
3. No backward compatibility. The slides are brought to the new form instead of the code carrying the
   old one: after step 6 the editor, the reader, the server and the converters handle 2.0 only, with no
   implied wrappers, no reading of bare elements and no upgrade on save. The one-time `./slide migrate`
   is the only code that knows the old form; the validator says the old form is wrong and points to it.
   (Inside it: migrate.py in scripts/, as Benjamin said, so an installed package cannot migrate and the
   release notes say to migrate from a checkout; kept through the 0.5 release and removed after, and
   the transition scaffolding until step 6, deleted in the switch's commit: Claude's choices. Rules for
   all of it, above.)
4. The pixel gate is exact if that does not take much effort; otherwise the small tolerance, and
   whatever differs is looked at.
5. Quote is not a type. Insert → Quote makes a text thing in the Quote text style; `el-quote` is dropped,
   and a top-level `<blockquote>` is migrated to an `el-text` holding it.

## A slide's id is its folder, its name is its own (Benjamin, 2026-12-09)

Part of format 2.0, built with the migration. A slide's name is metadata, not slide content.

1. **Folders.** A slide lives at `slides/<topic>/<id>/slide.html`; the folder is the slide's two-word id
   (`pebbly-cleat`), the same as its `<section id>`, and it never changes. Topic folders stay. The
   rename by title (`name_by_title`), the first rename of `slide-N`, the remembered moves (`MOVED`,
   `moved()`) and the library page's rename of a slide's folder go; moving a slide to another topic stays. The
   validator says a folder that is not its slide's id is wrong and points to `./slide migrate`, which
   moves every folder once (as renames, in a commit of their own just before the wrappers' commit, one
   run: git tells a rename by likeness, and a small slide rewritten into wrappers in the same commit is
   too unlike itself for `git log --follow` to go on through it): the tool's three
   libraries, then Benjamin's at step 6 under the go-ahead he gave.
2. **The name** is `data-name` on the slide's `<section>`, beside its id: one self-contained file, read
   by the same code that reads the id, and the attribute a thing's own name already uses. It is the
   name shown everywhere: the library's cards, search, Reuse, the outline and film strip, the Presenter,
   a cross reference's text and commit messages. `deck.slide_title` and `SlideCore.slideTitle` return
   it, and the readers with a rule of their own move onto them (`history.human_title`, the layout
   panel's `titleOf`, the reader's in-talk search and cross-reference fallback, the Read page and
   manuscript, the converters). Search also matches ids.
3. **A slide without a name** shows what `slide_title` gives today (its first heading, else its first
   words, else its layout's name), in the field as grey text, and nothing is written. Typing a name
   writes `data-name`; clearing it goes back to that. This is the default name of a new slide: the first
   heading typed, until the user names it. The folder name is no longer the last fallback (it is the id).
4. **The editor**: one row directly above the slide (Benjamin's mockup, 2026-12-09): the Header button
   on its left, the name centred over the slide and edited in place (a grey "Untitled" without one; a long
   name wraps, up to three lines and then an ellipsis, the whole name its tooltip, all of it while typed in;
   the row grows and the slide moves down), "ID: <id>" small and grey on the right, ending at the slide's
   right edge, the name growing upward, its last line level with the Header button and the id next to the slide. On a phone the row is not shown. Changing the name moves nothing. The library card keeps Rename: it edits the same
   name (`data-name` in slide.html), never the folder, by the same rules (the placeholder is the
   heading or first words; clearing it goes back to that).
5. **The name is not slide content.** A heading on the slide is ordinary text. Title rule (b) is dropped;
   what the layouts' title area and the themes do with the first heading stays as it is for now.
6. **Exports and imports.** PowerPoint's slide title and Beamer's `\frametitle` take the visible heading
   when there is one. A slide without a visible heading gets the name as a hidden title in PowerPoint
   (for navigation and screen readers), and in Beamer as a PDF bookmark only, with no `\frametitle`
   (decided 2026-12-10). An import writes the name from the file's slide
   title and makes a new id.
7. **The migration** keeps what a folder's words said: a slide whose shown name would otherwise change
   (it has no heading, so its folder name or first words stood for it) gets its old folder's words as
   `data-name`; a slide with a heading gets none. A copy's folder suffix (`-2`, `-<talk>`) stops telling
   Used in that it is a copy, so the migration writes what the suffix said where the reader needs it
   (the builder finds what `uses.py` needs and says so).
8. **Addresses.** The editor's and the Read page's `?slide=` take the id alone or `topic/id`; an old
   address by folder name is not kept working (no backward-compatibility code).

Build order: the model, format, validator and migration after the commands and routes split has landed
(both rewrite `deck.py` and `serve.py`); the editor's name field after step 4b; the converters with
step 5. Checks: `ids`, `format`, `migrate`, `library`, `reuse`, `history`, `uses`, `references`,
`pptx`, `beamer-out`, and one new case in `editor` for the field. Cost: about 3 agent days.

## The structural moves, beside the wrapper work

Decided by Benjamin on 2026-12-09 (through RELAY). Each is moving only, with no behaviour change, under
the check rules; the map with every file and path is written before each move.

1. The tools in one file per type under `app/editor/tools/` (step 4a above), on its own branch, first.
2. The folder split, when the open branches are in: the tool's own Python out of `scripts/` into one
   folder, `app/backend/` (the name says the role, not the language); every check, `fixture.py` and
   `suite.py` into `tests/`; `scripts/` keeps developer helpers only. `fetch-vendor.py`, `slot.py` and
   `examples.py` ship, so they go to `app/backend/`. `bench.py`, `compare-shots.py`, `parity.py` and
   `migrate.py` stay in `scripts/`, so `./slide bench` and `./slide migrate` work from a checkout only and
   say so. Two rules join `repo-check` for good: no check outside `tests/`, and no moved path named
   outside the history files. `tests/` mirroring `app/`'s layout is noted for step 4, unless it turns out
   cheap in the move. Done on 2026-12-09 (`0.5/folders`; DECISIONS 2026-12-09).
3. Right after it: the command line as one file per command under `app/backend/commands/` with the model
   as the shared core, and the server's routes grouped by area under `app/backend/routes/`. The commands,
   flags and web addresses stay the same; every command's `--help` and every address's answer are
   compared before and after.
4. Replaced on 2026-12-22 (DECISIONS): no project of its own to split `deck.js`, `editor.js` or the
   converters. A part that is reworked anyway moves into its own file as part of that work.

## After the wrappers: scripting in slides

An item of 0.7 Superpowers, after 0.6 Slide as a Page (Benjamin, 2026-12-22: "put slide-as-page as the next
update. move scripting to the update after that"; it was the next 0.5 item on 2026-12-09; ROADMAP's
Superpowers items on runnable code and on code that acts on the presentation): real code written in a slide, for animations, simulations and the like, and the API
for it. No code before the wrapper work and the structural moves are done. It starts with a plain
playback for his yes: the language, where the code lives in the slide's folder, how it gets a canvas or
an element, its life (entering and leaving the slide, steps, events), its sandbox, what exports and
PDFs show, and a worked example.
