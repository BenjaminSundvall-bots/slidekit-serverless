# Themes, layouts and code

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

New presentations get *Generic light*, a look without a brand: `"theme": {"name": "generic"}` in the presentation file (a presentation that names no theme gets it too, and `"accent": "#ff7a59"` changes its colour).
The Linköping University look is `"theme": {"name": "liu", "colour": "blue"}` (colour: `blue`, `turquoise` or `green`): the `title` and `section` layouts, and a `statement` on the accent colour, are coloured slides, and every other slide is white with the rule and the logo at the bottom.
The generic theme comes in two: `"theme": {"name": "generic-dark"}` is *Generic dark*. Light and dark are two themes, each with its own name, not two modes of one. Its text is in Inter, which comes with the tool (`app/theme/fonts/`), so a slide in it looks the same on every computer and in every export; the computer's own interface font (system-ui) is the fallback. The logo and frame come from the theme, never from the slide files. The editor's Theme button (in the bar) picks one: each theme is a small swatch card in its own colours and fonts (its background, a title in its heading colour and font, a line of body text, its accent), with its name, whether it is built-in, the library's or customised, and the presentation's own ringed. ↑ and ↓ move through them and Enter picks one.

![A content slide in the LiU theme](../screenshots/liu-content.png)

![The Theme menu: each theme a swatch card in its own colours](../screenshots/theme-picker.png)

## Code on a slide

A code block is `<pre><code>…</code></pre>`, highlighted by reveal.js's own highlight plugin
(highlight.js, which comes with the tool; nothing is fetched while a presentation runs, and an
exported file holds it). As everywhere in the tool, what happens by itself is a sane default
and anything can be set by hand, which then wins, is shown as set by hand, and can be taken back:

- **Words:** typed on the slide. A second click, a double click, Enter, F2 or a letter types in the
  selected block, and it is coloured as you type. Enter keeps the line's indentation, Tab and Shift+Tab
  move the line or the chosen lines in and out, a paste comes in as plain text with its line breaks, and
  Esc ends. Line numbers and lit lines are away while you type and come back after. Code with markup of
  its own inside it (`<mark>`, a step on a word) is changed in the Code view, where typing cannot lose it.
- **Language:** detected, among about thirty common ones (a presentation may name its own list with
  `"reveal": {"detect": ["python", "r"]}`). Select the block: the context row says
  "auto: python". Choose another there and it is written as `class="language-…"` on `<code>`
  and marked as set by hand; "Detect it" goes back.
- **Colours:** the theme's code palette (`"code"` in its theme.json, the
  theme editor's Code section, with the contrast of text and comments on the code background).
  For one block, the colours tool picks another style (monokai, zenburn, github, one-dark,
  solarized-light; `class="code-style-…"` on `<pre>`) or single colours (keywords, strings,
  comments…; `style="--code-keyword: #…"`), each marked and each with a way back.
- **Lines:** numbers, and lines lit up with the others dimmed, in reveal.js's own form:
  `3,5-7`, and `3|5-7` for steps.
- **Reset** on the block takes all of it back to the defaults at once.

![A code block selected: its language set by hand, its colours its own, and Reset](../screenshots/code-highlighting.png)

## Themes and layouts: the tool's own and your library's

The tool comes with four themes, LiU, Generic light (`generic`), Generic dark
(`generic-dark`) and the pitch's (`pitch`: Generic light with a QR code to the talk in the footer's
corner, its `follow-along.svg`), and six layouts. They stay in the tool
(`app/theme/themes/<name>/`, `app/theme/layouts/<name>.json`) and are never copied into a library, so
a fix to them reaches every library. A library can **customise** one: the library page's
Themes and Layouts tabs edit it, and the first save copies it into the library
(`themes/<name>/`, `layouts/<name>.json`), recorded as `"based_on": "<name>@<tool version>"`.
From then on the library's wins by name everywhere a presentation is drawn: the editor, the speaker
view, the handout, the thumbnails, `./slide shot` and `./slide export`, which puts the theme and its
logo inside the file. **Reset to built-in** throws the library's copy away. **Duplicate** makes
one of the library's own under another name, and the library's own can be deleted, through the warning
every permanent delete shares: the theme's card or the layout's picture, and every presentation drawn in
the theme or every slide laid out in the layout (with its picture), which then fall back to the generic
theme or the plain layout; **Delete everywhere** when something uses it, **Delete** when nothing does,
never on Enter. Each change is one commit in the library. In the tutorial that
comes with the tool nothing can be customised, since that is the tool's own repository. The
picker and the layout gallery mark the library's own and the customised ones.

The theme editor opens inside the editor, as PowerPoint's Slide Master view: **View → Edit the
theme** (also in the side panel's Themes). The menu bar and the row of tools give way to the
mode's own bar, which says where you are ("Bitforce fights › slide 2 › Theme: LiU") and has
**Back**; the form takes the right, and the slide you were on is the live preview. Ctrl+Z and
Ctrl+Y step through the changes there; Esc leaves a field, then the mode. Back or Esc returns to
the same slide with the same thing selected and saves the change (with saving by hand it asks
first), and Ctrl+Z right after takes the change back.

The **Layout** panel on the rail chooses a layout and edits one, in two views.

It opens on the layouts, as tiles under **Built in** and **Yours**, with the slide's own lit. Pointing at a
tile shows the slide in that layout, and a click takes it. Under the tiles are the switches that belong to
the slide's layout: its header and footer, and for Two columns whether the text runs on into the right
column. One line appears when it is needed: **This slide differs from the layout**, with **Reset**, or
that the layout has changed since the slide took it, with **Apply** and **Apply to all…**, which lists the
slides with an older copy first and rewrites the ticked ones in one commit. The rail's Layout button has
an orange dot then too.

**Edit layout…** (also **View → Edit this slide's layout**, the last button of the Layout menu, and a layout
opened in the library page's Layouts tab) opens the layout editor. Areas are changed there only. The slide
shows the layout's areas, each outlined with its number, and holds your own things meanwhile, so you see at
once how they fit; **Sample content** puts something in every area instead. The slide itself is not changed until
you save. Ctrl+Z and Ctrl+Y step through the changes to the layout, and **Done** or Esc goes back, asking first
when something is not saved.

- **Drag an area's edge** to change its size. An edge two areas share moves both. An edge catches at the
  theme's margins, the slide's own edges, halves, thirds and quarters, and the other areas' edges;
  **View → Snap to guides** turns that off, as it does for everything else on a slide. The sizes are
  kept as proportions of the room inside the theme's margins (`data-box`), so a layout fits every theme. An
  area whose content runs past its bottom is outlined red.
- **Click an area**, or press its number, to choose it. The panel then shows what a new slide has in it
  (a heading, text, a picture or nothing) and which area it **continues into** when something does not
  fit. An area takes anything, whatever a new slide starts with.
- **Order**: the number is the area's place in the layout, which decides where things go when a slide's
  layout changes. **Earlier** and **Later** move the chosen area one step.
- **Split across** and **Split down** cut the area in two. **Delete** gives its room to the neighbour that
  shares a whole edge with it, and says so when there is none.
- With no area chosen the panel has the layout's own settings: header and footer, **Mirror**, which swaps
  left and right, and **Back to built-in…** for a built-in layout you have changed.
- **Advanced** (folded) gives the chosen area's box in pixels, or the CSS of a layout of your own.

**Save changes to** a layout of your own asks whether the other slides in it are updated too. **Save as new
layout…** makes another one, and is the way for a built-in layout, which is never changed itself. The slide
you were on takes the layout, in one step that Ctrl+Z takes back. The library page's **New layout** starts one
(a title over a body) to split and shape.

- **A theme** is a folder: `theme.json` with its colours (eight roles: accent, background, text,
  headings, muted, panels, alert, OK) and whether its background is light or dark
  (`"scheme"`), its type scale (body,
  headings, the five size steps the editor's Smaller and Larger use), its font roles with their
  fallbacks (sans-serif, serif, monospace; which one body text and headings use), the footer's
  three slots with their tokens and the header, its logos for light and for dark slides,
  whether it frames every slide; then `theme.css` for everything else, and font files in
  `fonts/`. The theme editor shows each of these, with the contrast of every text role against
  what it stands on (WCAG AA: 4.5:1, 3:1 for headings and title slides; it warns and does not
  stop you, and it warns about LiU's own white titles on its cyan, 2.1:1), fonts from this
  computer and from the theme's folder (nothing is fetched from the web), logo upload, and
  token chips for the footer. Its preview draws real slides of the library (a title, a
  content slide, two columns, a picture, a closing slide) in what is being edited, before it
  is saved. The Themes tab lists each theme as the same swatch card the Theme menu shows.
- **Text styles** are eight looks a theme sets in its `theme.json` (`"styles"`), under Text styles in
  the theme editor: Normal text, Title, Subtitle, Heading, Subheading, Small heading, Quote and
  Caption, each with its font, size, colour, bold, italic, capitals and spacing. In a slide they are
  the elements themselves (`<h1>` to `<h4>`, `<p>`, `<blockquote>`) and two classes on a `<p>`
  (`subtitle`, `caption`). The row's first control for a text, **Text style** (also Format → Text
  style and the right-click menu; search words such as "Heading 1" find it), gives the paragraphs a
  style and clears their own size, font, colour and spacing; bold, italic, links and maths stay, and
  one Ctrl+Z brings it back. A list's points are always Normal text; a table cell typed in, and
  selected cells, take every style. What wins, highest first: the formatting on the thing itself, its text style, the
  theme, the tool's defaults (docs/TEXT-AND-LAYOUT.md, section 8).
- **The library's own fonts** are files in its `fonts/` folder (.woff2, .woff, .ttf, .otf), read
  for their family, weight and style. A theme of the library that names such a family (in its
  sans, serif or mono list, or a list of its own for body text or headings) draws in it, here, in
  an HTML export and when the slides are measured for PowerPoint. A .woff2 is named for its
  family by its file name: `Carlito-Bold.woff2`. `./slide validate` says when a file there is not
  a font. A font is looked for in the library's `fonts/` first, then in your own fonts folder
  (`fonts/` beside your preferences, for every library on the computer), then among those that come
  with the tool, then among those installed here; the first found wins.
- **The Fonts window** shows every font there is, each drawn in a line of its own, under four
  headings in that order: In this presentation or library, Yours (your fonts folder), Shipped with
  the tool, Installed on this computer. It opens from More fonts… at the end of the font list (the
  font box, the floating toolbar's Aa, the theme editor's Choose a font…), from More fonts… in the
  theme editor's fonts, and from Fonts… beside the library page's tabs. Opened from the font list,
  each line has Use, which puts that font on what the list was opened for (and a font added there
  from Google Fonts is put on it once kept). Its search goes through Google Fonts' families (a list that comes with the tool, so
  nothing is sent while you type); Add gets one. Remove takes a font out of the library or your
  folder, after saying what in the library still uses it.
- **Getting a font** happens only when you ask: Add in the Fonts window, or `./slide fonts get
  "Open Sans"`. Google Fonts is the only source. Before anything is kept the tool shows the font's name, its styles, its size and
  its licence, and asks; no keeps nothing. Yes puts its regular, bold, italic and bold italic, as
  WOFF2 (the Latin letters), into the library's `fonts/`, as one version, and into your fonts
  folder, so a second library gets it from there with nothing fetched. The request holds the font's
  name and nothing else (a generic browser's User-Agent). With no network it says so in one
  sentence. When a theme or a presentation starts using a font of your fonts folder that the library
  does not hold, the library's `fonts/` gets a copy then, so the talk travels with its fonts.
- **A font for the body text or the headings by name**: the theme editor's Text section has Choose
  a font… with Body text… and Headings…, which open the same font list as the font box; the family
  picked becomes the theme's font by name, as Advanced → Fonts by name writes it.
- **A dark theme** is a theme of its own that may *extend* its light twin: `"extends":
  "generic"` with only its palette, `"scheme": "dark"` and its code colours (as
  `app/theme/themes/generic-dark/`); its type, fonts, logos, footer and `theme.css` come from the
  one it extends, and so do later changes to that one. **Duplicate as dark** on a light theme
  makes one in the library (`<name>-dark`, "LiU dark", say), with a dark palette worked out
  from the light one (a near-black tinted with its accent, and the accent, alert and OK
  colours lightened until they read on it at 4.5:1); change its colours like any theme's. The
  editor shows such a theme as it draws, and a save writes only what differs from the one it
  extends.
- **A layout** is one file, `layouts/<name>.json`: its areas in order, each a box on the slide
  that takes anything, with what a new slide starts with in it (a heading, text, a picture or
  nothing) and the area it continues into, and the layout's own CSS. The areas have numbers, no
  names. They are changed in the layout editor described above. The library page's **New layout**
  starts one of the library's own, and the editor's layout gallery offers it at once.
- **Where the split between them does not hold:** layouts say where things go and themes how
  they look, but a theme may also place things on particular layouts. LiU pads its title,
  section and closing (`statement` with `bg-accent`) slides and puts a large logo on them, and the generic theme fills its
  title and section slides with the accent colour. Those rules are in the theme's
  `theme.css` and follow the layout's name, so a positioned copy of `title` still gets them.

The base every theme builds on is `app/theme/deck.css`; `app/backend/looks.py` puts a theme's CSS
together from its `theme.json` and `theme.css`, and the layouts' from their files. The shared
reveal.js settings are at the top of `app/theme/deck.js`. A presentation can override single reveal.js
settings under `"reveal"` in its presentation file.

![The theme editor: colours with their contrast, type scale, fonts](../screenshots/theme-editor.png)

![The layout editor: the areas outlined on the slide, each with its number](../screenshots/layout-editor.png)
