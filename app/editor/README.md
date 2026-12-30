# editor/

The editor page, `/editor/?talk=<name>` for a presentation or `/editor/?slide=<path>` for a slide
on its own. It is a page of its own: `index.html` loads `core/` and `theme/deck.js`, and `main.js`
says what deck.js is to draw (`window.SLIDE_HOST`, with `app: "editor"`). Once the presentation is
drawn, `main.js` fetches the editor's own files in a fixed order and starts `SlideWorkspace`.
No other page loads anything from this folder, and an exported file never holds it.

The layout is PowerPoint's and Google Slides': a menu bar, one row of tools, the slide list at
the left, the slide in the middle, the side panel and its rail at the right, a status bar.

| File | Global | What it is |
|---|---|---|
| `main.js` | `SLIDE_HOST` | where the page starts; the list of files it loads |
| `first.js`, `first.css` | (none) | the page's first script: a picture of the editor's frame drawn at once (the bands of the bar, list, rail and notes, the slide's place with its picture from `/thumbnails/`, the name), from what the page before handed over in `sessionStorage` (`slide-deck-handover`: `library/warm.js`, or this page itself when it is loaded again) and where things were last time at this window's size (`localStorage`, `slide-deck-editor-frames`), else as `workspace.js`'s `fit()` places them; it also asks ahead for what the editor asks for first (`X-Warm`, `app/server/serve.js`). Gone with `deck-ready`. `main.js` preloads the editor's files meanwhile. A change to the list's measures in `workspace.css` goes into `first.css` too |
| `workspace.js`, `.css` | `SlideWorkspace`, `SlideFind` | the frame: bars, Present, Find and Replace |
| (in `workspace.js`, `footer.js`) | | a slide's own size (format SPEC §3, A slide's size; drawn by `theme/deck.js` `fit()`): File → Page size… (`slideSize`: the presentation's page, by name) and Slide → Slide size… (`slideFit`: Show whole, Adapt to this page as `"fit": "adapt"` of the outline through `SlideOutline.act("fit")`, Make it this page's size through `host.setSize`, one undo step); the chip over the slide is footer.js's (`.ft-fit`), the hatched bands editor.css's. A slide shown whole is its own box on the page: `W` in editor.js is that slide's width, so every measure from the section's corner is the slide's own px |
| (in `workspace.js`) | | presenting starts at once: the slide's picture is shown in the click (`standIn`) until the viewer says it has drawn the slide; with the pointer resting on Present the viewer's answers are asked for ahead and, for "on this screen only", the viewer is loaded out of sight (`makeReady`, thrown away after 20 s or when the files changed; the preference `presenter.keep_ready` keeps it) |
| `editor.js`, `.css` | `SlideEditor` | the slide editor: selection (one click selects, a second edits), the text model, dragging, groups (Ctrl+G), undo, saving by itself and the save indicator |
| `slidetext.js` | `SlideSource` | a slide file's text and tree both ways (`parse`, `write`: one element a line) and its layout areas taken out and put back (`flatten`, `withAreas`); what a slide sets in place of the theme taken out (`themeOnly`: Slide → Use the presentation's theme, and on every slide from Tools); no editor state, loaded before `editor.js` |
| `savestatus.js` | `SlideSaveStatus` | the save status in the bar as two small pictures, always there: a disk (saved on this computer) and a cloud (sent to the remote), each with a badge, the number of versions not sent on the cloud's; `editor.js`'s `indicator()` writes the words and hands it the element (`dress`), the save popup takes its line and Sync now (`inPop`); asks `GET /api/sync/brief`, local git only |
| `placement.js` | `SlidePlacement` | where the layout puts a thing: the layout's areas where they really are on the slide now (`areasNow`, the one answer for the outlines, the Layout panel and a drop: measured from the page, never the layout's `slots` numbers; `host.areasNow()`), the places a slide has (`slotsFor`), the place at a point (`placeAt`: in the area the point is in, the `nearest` there), the area a new thing goes in (`areaForNew`), a thing moved to a place in the file (`moveTo`), and a drag among the places: the stand-in, the outline, the others gliding aside, for one thing and for several; made once by editor.js, whose state it reads through `now` |
| `overflow.js` | `SlideOverflow` | the "Runs over ▾" marks on a slide with layout areas (Fit text, Continue on a new slide); made once by `editor.js`, which hands it the slide's state read fresh (`now`) and its helpers |
| `several.js` | `SlideSeveral` | several things selected: the box around them (`frame`) and the drags of its handles and turn handle (`start`, `move`, `drop`); made once by `editor.js`, which draws the box (`place`) and hands it its helpers |
| `tools.js` | `SlideTools` | the one registry of tools: `register` (from a file of `tools/` only, `problems()`), `surface`, `state`, `ctx`, `dump`; the one tools rule (`chain`, `selection`, `fold`: below) |
| `tools/` | (below) | the tools themselves, a file per type of thing, each registering its own as it loads |
| `toolbar.js` | `SlideToolbar` | the row of tools and the floating toolbar, each type's groups of tools (`GROUPS`, keyed by type, and `FLOAT`), and the helpers several types' tools share |
| `text.js`, `.css` | `SlideText` | how text looks, whole or in part: the state at the cursor for the row's buttons, the size box (points), colour, size, highlight and font on the words selected, the colour picker (with the presentation's own `colours`), a link's card (Open link, Edit, Remove) |
| `fontpick.js` | `SlideFontPick` | the one font list (the `font-family` tool: the row's font box, the floating toolbar's Aa, Format → Colour and font → Font; the theme editor's Choose a font…): the theme's four, the fonts this presentation uses, the library's, yours, the tool's, each written in itself, then More fonts… (the Fonts window with Use); a family picked as `font-family` in the style of the words, the whole text, a cell or a shape; one of this computer's copied into the library's `fonts/` (`/api/fonts/bring`) |
| `menubar.js` | `SlideMenubar` | the menu bar, the full index of commands with their keys; SOON items; `context()` opens a menu in its look at the pointer |
| `contextmenu.js` | `SlideContext` | the right-click menus: the slide's background, a thing (its types' own entries, Arrange ▸, Placement ▸), typing; editor.js decides what the click is on |
| `customize.js`, `customize.css` | `SlideCustomize` | Customize toolbars…: the row as a strip of its tools to change in place and a panel of every tool with a search; saved as `bars.*` through `SlideArrange` (core/bar.js) |
| `zoom.js` | `SlideZoom` | zooming the slide: Ctrl and the wheel or a pinch about the pointer, the plain wheel moving a zoomed slide, the status bar's − 72% + Fit, View → Zoom; `place()` is asked by workspace.js's `fit()` where the stage goes |
| `panel.js` | `SlidePanel` | the side panel and its rail (Themes, Layout, Background, Transition, Format options, Events, Layers, History (core/history.js's list, embedded), Slide notes, Code, Chat, Comments); `add(id, spec)` for a panel kept in its own file, `later(file, global)` a part loaded when first used (layout-panel.js, layers.js, theme-panel.js, chat.js: not in main.js's list; a panel's spec here has `file` until then, the Layout button's dot and SlideChat's way in stand in), `row(label, note, on, run, icon)` a panel's row; `picker(body, spec)`, the Themes and Layout panels' one way to choose (search, tiles in groups, corner icons, the selected, changed and dot marks, usage on hover, a look on hover debounced, the library's page at the bottom) |
| `layout.css` | | the familiar layout's bar, menus, rail, panel and status bar |
| `phone.js`, `phone.css` | `SlidePhone` | the editor on a phone (`html.ws-phone`, under 600 px wide or 520 px high; nothing here reaches a wider window): the slide at the top as wide as the screen and the speaker notes in the room it leaves (`ph-stacked`), or the notes beside it on a phone on its side (`ph-side`), placed by workspace.js's `fit()` (`--ph-rest`, `--ph-strip`; the sizes are its `PHONE` table, which gives the stylesheet `--ph-bar` and `--ph-tools`); the bar one row (the mark, the name on two lines, the save status, Present, ⋮); the row of tools at the bottom, scrolling sideways; the floating toolbar docked over it; a side panel, the Layout gallery and the Code view as sheets under the slide; "Used in N" (the status bar's own button, moved by workspace.js `placeUsed`) first in the row of tools on a slide other presentations show; the strip of slides (the list's own pictures, `SlideOutline.picture`, made as they come into view, a tap goes, + adds; ☰ beside it opens the drawer); a swipe on the slide to the next or the one before; the on-screen keyboard (`visualViewport`, `--ph-keys`) |
| `outline.js` | `SlideOutline` | the slide list: the presentation's outline, sections, hidden slides, Reuse slides |
| `alone.js` | `SlideAlone` | the side bar of a slide opened by itself: its presentations, Add to a presentation… |
| `draw.js` | `SlideDraw` | shapes, lines and arrows, connectors, tables |
| `manuscript.js` | `SlideManuscript`, `SlideHandout` | speaker notes and slide notes, written under the slide |
| `maths.js`, `.css` | `SlideMaths` | maths edited in place: the TeX strip above an equation, inline maths opened as its `$…$`, quick buttons, symbol search |
| `code.js` | `SlideCode` | the Code panel (Code on the rail): the slide's HTML beside the slide, both edited at once; a drag on the slide followed live (`draft`, from editor.js's `codeDraft`); lines dragged by the margin's handle (between elements only, `<li>`/`<p>` changing kind, the layers' rule) |
| `overlay.js`, `.css` | `SlideOverlay` | Outlines (Shift+F9, View → Outlines, the bar's button, the Layout panel's legend; one state): things placed by the layout or by hand, each with its number in the drawing order (the file's order, 1 at the back), the layout's areas where they really are (`host.areasNow()`), the margins as measured, the padding of the thing pointed at, the area a drag lands in filled; Details (`editor.outlines.details`) adds element names and text lines; on while the Layout panel is open; the faint places while dragging; `onDrag(fn)` for guides |
| `emoji.js`, `.css`, `emoji-names.json` | `SlideEmoji` | emoji names while typing: `:ta` opens a list at the text cursor, in the slide's text, the notes and the comment field (`fieldOf` says where and why not); the names are gemoji's (MIT, `emoji-names.LICENSE.txt`), made by `scripts/emoji-names.mjs`, read on the first `:x` |
| `areas.js`, `.css` | `SlideAreas` | line up with the layout (Arrange → Put in the layout's area, the floating toolbar's Area) and the smart guides drawn through `SlideOverlay.onDrag` (lines, equal gaps, the area named; snapping to areas and gaps through `snapLines` and the move's hook in editor.js) |
| `crop.js` | `SlideCrop` | cropping a picture or shape: the whole picture with the part shown framed, its handles, Enter/Esc/a click outside keeps; written as object-view-box or data-crop (styles in editor.css); a large picture's offer to shrink it (when added, and Shrink picture…) |
| `edge.js`, `.css` | `SlideEdge` | the slide's edge over what sticks out of it: the outside dimmed toward the desk, a thin line on each edge crossed, above every element; nothing drawn when all fits |
| `ask.js`, `.css` | `SlideAsk` | questions asked in the page, never the browser's prompt box: `form`/`text` (a link's address, alt text, a video's start) and `grid`, Insert → Table…'s size grid |
| `quickinsert.js`, `.css` | `SlideQuickInsert` | the insert popup (/ or Ctrl+Shift+Space): the Insert menu's commands near the pointer or text cursor, searched by typing, Enter inserts there |
| `footer.js`, `.css` | `SlideFooter` | headers and footers: the slot panel, the Header and Footer edges with a pen (Whole presentation or Only this slide, the mark of a slide that sets its own, Back to the presentation's) and an eye (hide or show it on this slide, by the Layout panel's rule; the layout decides whether they show, looks.py frame_of) |
| `layout-panel.js`, `.css` | `SlideLayoutPanel` | the Layout panel (the rail's Layout), its first view: choosing a layout through `SlidePanel.picker` (`core/picker.js`, shared with the library page: tiles, ✎ and copy, Rename… and Delete…, a look on hover, a click applies), the layout's switches, Header and Footer, one line when the slide differs (Reset) or the layout has changed (Apply, Apply to all…), Edit layout…, All layouts…; and the library's side of the layout editor: Save changes to X (the other slides updated or left), Save as new layout…, Back to built-in; under the layouts the legend of Outlines (Show outlines, Details, how many things are placed by the layout and by hand, Select) |
| `layout-edit.js` | `SlideLayoutEdit` | the layout editor, the panel's second view (loaded before layout-panel.js when the panel is first opened; also View → Edit this slide's layout, the Layout menu's last button, `&look=layout:`): a draft of the layout, never the slide's text, drawn with the slide's own things in it (`transplant`) or Sample content; the areas on the slide with their numbers, edges dragged and snapping; the chosen area's default, Continues into, order, Split, Delete; Header, Footer, Mirror, Advanced; its own undo; `read`, `fractions` and `ticks` for the first view; `data-box` proportions (deck.js `proportional`) |
| `background.js`, `.css` | `SlideBackground` | the Background panel: the slide's colour, and a picture behind the slide (from the computer, the library or the clipboard) with its fit and veil |
| `cite.js`, `.css` | `SlideCite` | Insert → Reference…, the hover card of a citation, Tools → Manage references… |
| `uses.js`, `.css` | `SlideUses` | "Used in N": every place a slide shows, its likely copies |
| `older.js` | `SlideOlder` | Go back further…: a slide's older versions from git |
| `smartpaste.js`, `.css` | `SlideSmartPaste` | a pasted address becomes a video, picture, citation or slide link |
| `richpaste.js` | `SlideRichPaste` | what is pasted from Word, Docs, a page or an email keeps bold, italic, underline, strikethrough, links, lists (with levels) and tables, cleaned to the slide's markup; fonts, colours and sizes left to the theme |
| `live.js`, `.css` | `SlideLive` | Insert → Another slide, live…, Format → Show live: a slide or presentation shown live (drawn by `theme/embed.js`) |
| `builds.js`, `.css` | `SlideBuilds` | the slide's events and the Events panel on the rail (Slide → Events, Format → Appear on a click): a row a sentence (the trigger's menu, the actions' labels, "+"), a first click selects and previews, a second edits, reorder by drag, pointing at a thing, click numbers on the slide, Only in the Presenter view or for the audience, "At a cue in the speaker notes" (a `[step auto]` cue); fragments kept where they will do, the events list otherwise (theme/events.js reads and writes it); registered with `SlidePanel.add` |
| `comments.js`, `.css` | `SlideComments` | comments on elements or a place, kept in the slide's `comments.json`, with marks drawn on the slide (Pen, Arrow, Box, A place; drawn by `theme/comment-marks.js`, only while the panel is open) |
| `theme-panel.js`, `.css` | `SlideThemePanel` | the theme editor in the rail's Themes panel (as Google Slides' and PowerPoint's design panes): swatches, fonts, logos, footer, Advanced; drafts drawn on the slides, saved by itself, one Ctrl+Z; a built-in theme is copied to edit ("Generic light (copy)"), never changed directly; also the panel's compact cards, search and corner icons (✎, copy) |
| `looks-mode.js` | `SlideLooksMode` | what is left of the Theme mode: `enter`/`leave` and `&look=` handed on to the Themes or Layout panel |
| `chat.js` | `SlideChat` | the Chat panel with Claude Code, an add-on the editor works without |

`tools/`, served at `/editor/tools/<file>.js`: every command the editor has, a file per type of thing, loaded with
the editor after `contextmenu.js` (main.js's list). A file holds its type's tool definitions and their helpers and
registers them with `SlideTools.register`; the surfaces (`toolbar.js`, `menubar.js`, `contextmenu.js`, the floating
toolbar) only list ids. The work stays in the engines (`tables.js`, `draw.js`, `crop.js`, `maths.js`, `builds.js`,
`fontpick.js`, `text.js`, `painter.js`, `editor.js`).

| File | What it holds |
|---|---|
| `text.js` | a text's tools: bold to strikethrough, caps, link, cite, lists, levels and marks, alignment across and down, spacing, font, size, colours, text style, Clear formatting |
| `box.js` | a text box's look (fill, border, corners, padding, titled block, text direction, columns), Box size, shadow and soft edges |
| `table.js` | a table's rows and columns, header, bands, look, and its cells' fill, borders, merging and splitting |
| `picture.js` | a picture's crop, fill, corners, replace, shrink, alt text, reset size |
| `media.js` | a video's start, end, source, poster and playing; a sound's start and loop |
| `shape.js` | a shape's and a line's fill, gradient, picture fill, outline, weight, dash, ends, corners, kind, and the words typed in it (`SlideShapeTools`) |
| `chart.js` | Chart data… and Insert → Chart… (`SlideChartTools`) |
| `qr.js` | Insert → QR code… and a QR code's tools: its address, colours (with the contrast said), the address under it, Open the address. The only place a code is drawn (`/core/qr.js`, loaded when the form opens); the drawing is saved in the slide (format SPEC, QR codes); its form's styles are `/editor/qr.css` |
| `equation.js` | Insert → Equation and the equation at the cursor |
| `code.js` | a code block's language, colours, line numbers, lit lines, defaults (apart from `/editor/code.js`, the Code panel) |
| `group.js` | Group, Ungroup, Fit text |
| `arrange.js` | what every thing has (size in the layout, layers, Duplicate, Delete…), lining up and spreading with their previews, turning, flipping, Placement, Area (`SlideArrangeTools`) |
| `insert.js` | the row's Insert group and Insert ▾, and the menu bar's Insert |
| `slide.js` | the slide's own (Theme, Background, Transition, Hide, Layout…), the Slide menu, the header and footer, Appear on a click (`SlideSlideTools` for panel.js) |
| `file.js` | the File menu |
| `edit.js` | the Edit menu, Edit text and Show code |
| `view.js` | the View menu |
| `help.js` | the Tools and Help menus, Preferences, Help's dialogs |
| `notes.js` | the Slide notes' row, its definitions in `manuscript.js` (`noteTools`) |

A thing is its wrapper (format 2.0, `format/SPEC.md` §3; 0.5 step 4b). The selection (`selected`) is always the
thing's `<div class="el el-TYPE">`; `SlideSource.THINGS` (in `slidetext.js`) is the one place that knows the form,
from `format/rules/slide-html.json` (fetched by `main.js` as `window.SLIDE_RULES`): `inner(thing)` the element it
shows, `thingOf(el)` the thing an element belongs to, `sideOf(thing, attribute)` and `styleSideOf(thing, property)`
where a change goes (place, size, fit, id, steps and the box look on the wrapper; content and its formatting
inside), `wrap`, `asThing` and `make` for new things. A tool's context has `c.el`, the element inside, and
`c.thing`, the wrapper; `host.attr(el, name)` reads an attribute from the side it is kept on. Every way a thing comes
in (`insert`, paste, drop, duplicate) goes through `asThing`, so the file only ever gains wrappers;
`writeLines` keeps the reader's drawing classes (`video-box`, `audio-box`) out of the file. A format 1 library opens
read only, and its bare elements are no thing of any type (`other`).

Which tools a selection gets is one rule, in `tools.js` (docs/PLAN-0.5.md, "Tools follow the type and its parents";
step 4d): its type, read from the wrapper's `el-TYPE` through `SlideSource.THINGS.typeOf`, then each group it sits in; typing in a table's cell, the cell's text first (a cell's content is
text, with no wrapper), then the table. `SlideTools.selection()` gives the kind (a context, `slide`, `multi`,
`handout`, or the nearest type; `other` for an element in no wrapper) and the chain; `toolbar.js` takes each
type's `GROUPS` in that order through `SlideTools.fold`: the nearest's as they are, each parent's tools not shown yet
folded into one button after them (Table ▾, Group ▾), a tool once. The row, the Format panel and menu, the floating
toolbar (the nearest type's `FLOAT`), the right-click menu (each type's own entries), Select matching's Same kind and
the format painter read the same chain; no tool asks for a tag or a kind of its own. A tool acts on the nearest thing
of its type (`c.of(type)`; a cell's text: `c.cell`). Each type's tools name the types they serve (`kinds`), and
`problems()` (tools-check) reports a type with no tools and a tool or group naming no type.

The mouse on the selection: a handle's double click fits the box to what it holds along that side (`fitSide`), the
turn handle's turns it straight; both are written as a drag's end is (`placeDone`, `turnDone`), one step each.

The slide's name (docs/PLAN-0.5.md, "A slide's id is its folder, its name is its own"): a field over the slide
(`nameField`, `showName`, `setName` in editor.js; placed by workspace.js's `fit()` through `SlideEditor.placeName`, the
slide made room for it), the id beside it; `data-name` on the `<section>`, written by the editor's own save.

How it talks to the others: every change is written by the server, never by the page. The slide's
file goes to `POST /api/save-slide`, the outline and settings to `/api/outline` and
`/api/settings`, each one commit through `app/backend/history.py`; `app/backend/serve.py` lists every
address. The files above find one another only through their `window.Slide*` globals, and the
small ones hook into `editor.js` with a few lines rather than reaching into it (editor.js and
toolbar.js belong to the Editor core track; other tracks add hooks, never reflow them). A new
command is a tool in its type's file of `tools/`, its id in a menu in `menubar.js` and, where it
belongs, the row of tools or the rail; a new shortcut is a key action in `core/settings.defaults.jsonc`.
