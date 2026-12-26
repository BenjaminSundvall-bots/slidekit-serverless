# Plan: a design language for slide-deck's own interface

Proposed 2026-12-23 by RELAY at Benjamin's request. Nothing here is built. The twelve candidate
languages and the page that shows them are in `out/looks-2026-12-23/` (not in git): `design-languages-iteration-2.html` (and iteration 1),
its `-sheet.png`, `languages-2.json`. Iteration 2 adds three optional things to the file: a top `band` in the brand's colour, a `pattern` around the slide, and `primary` to say dark is the main face.

- **Goal**
  - The tool gets its own identity, written down once, so any person or LLM building interface follows it.
  - Picking a theme for the tool is picking a design language; a person can make their own.
  - One file restyles everything: colour, type, shape, spacing, icons.

- **What exists today**
  - Colour is already done the right way: twenty roles (`--ui-*`) in `app/core/chrome.css`, schemes as
    JSON in `app/core/schemes/`, contrast held by `roles.json`, a scheme editor in Preferences.
  - Everything else is not: radii, control heights, type sizes and the selected state are literal
    values spread over the stylesheets (three different accent strengths mean "this is on").
  - A scheme is one mode only; light and dark are chosen separately.

- **What a design language is** (one small file, written by hand or in an editor)
  - `name`, three `character` words, one sentence `about`.
  - `colour`: seven values for light and seven for dark (four surfaces, the desk, the ink, the accent).
    - The other thirteen roles are derived, and every text pair is moved until its contrast holds.
    - Any derived role may be written out to override it.
  - `type`: the interface face, an optional heading face, the fixed-width face, size, two weights.
    - Only fonts the tool ships or the system has, so nothing is downloaded.
  - `shape`: radius, control height, spacing step, line strength and width, shadow kind.
  - `selected`: one of tint, fill, bar, invert. One decision for "this is on", used everywhere.
  - `icon`: stroke width and corner style.
  - Everything is optional; what is left out comes from the default language.

- **What changes for him as a user**
  - Preferences → Colours becomes Preferences → Look: a list of languages with a small preview each.
    - Light, Dark or System stays, as a switch beside the list (default light).
  - "New…" copies the current language into his config folder and opens it for editing with a live preview.
    - The scheme editor becomes this editor, with type and shape added to the colours.
  - Today's schemes (gruvbox, dracula, catppuccin, one) stay as colour-only languages.
  - His own schemes keep working: a scheme is a language that names only colours.

- **What the code needs first** (the real cost)
  - New roles beside the colours: `--ui-radius`, `--ui-control`, `--ui-step`, `--ui-size`,
    `--ui-weight-strong`, `--ui-line-width`, `--ui-icon-stroke`, and the selected state as one rule.
  - The literals in the stylesheets replaced by those roles.
    - Cheapest inside the toolbar work: Bar and Menu are being written now and should use only roles.
    - The rest file by file, when touched.

- **The document for Claude and people** (`docs/DESIGN-LANGUAGE.md`, short)
  - Generated from the chosen language's file: the roles by name with their values and jobs, the
    scales, the contrast numbers.
  - Hand-written, a few lines: the rules.
    - Components use roles only, never a raw colour, size or radius.
    - No value outside the scales.
    - Text contrast 7:1, quiet text 5.5:1, accent 4.5:1.
    - The accent means "on", "primary" or "focus", nothing else.
    - Status is never shown by colour alone.
  - `repo-check` fails on a raw colour or a pixel radius in a component's stylesheet.

- **Order of work** (each step ships alone)
  1. He picks one language (or a mix) from the twelve. It becomes the default, colours only at first,
     which needs no code beyond two scheme files. He can try it the same day.
  2. The new roles, used by Bar and Menu as the toolbar work builds them.
  3. The language file format and its resolver in the server; schemes read as languages.
  4. Preferences → Look with the list and previews.
  5. The remaining literals replaced, page by page; the check that keeps them out.
  6. The editor for one's own language; the generated document.

- **Risks**
  - Type and density change layout: a wider face or taller controls fold the toolbar sooner. Checked per language in Firefox.
  - Exports carry the viewer's bars: a language must not change what a shared talk looks like (keep the default there).
  - Twelve built-in languages is too many to maintain. Ship three or four.

- **Open questions for him**
  1. Which language, or which parts of which. Recommended: choose by the sheet, then live with it for a week before the rest is built.
  2. How many ship built in. Recommended: the chosen one, Blackboard (today's), Monochrome, and one more.
  3. Where his own languages live. Recommended: `~/.config/slide-deck/looks/`, beside today's `schemes/`, since a look is a person's and not a library's.
  4. Whether this rides with 0.6 Toolbars and Menus. Recommended: steps 1 and 2 with 0.6, the rest in Your Way.

## Locked on 2026-12-23 (after nine iterations)

- Working name: `slidekit`, written lower case. Not final: the name exists elsewhere and has not been searched properly.
- Logo
  - Mark: the winking slide, one line weight (3.5 of 48 units), black face `#1d1c1a` on yellow `#ffc82e`, corner radius 6 of 48.
  - Lettering: Cantarell, weight 600, lower case, set at 0.64 of the mark's height, where its upright strokes equal the mark's lines.
  - Shown three ways: on white, on black, and on yellow (slide black, face yellow).
  - Animation: a slide (bullet, title line, text line) turns into the face. `out/looks-2026-12-23/gif.py`.
- Colour
  - Surfaces, light: bg `#f3f1ee`, sunken `#e6e3dd`, bar `#ffffff`, raised `#ffffff`, desk `#d6d2ca`, text `#1d1c1a`.
  - Surfaces, dark: bg `#1d1c1a`, sunken `#131211`, bar `#292826`, raised `#33322f`, desk `#0c0b0a`, text `#f3f2ef`.
  - "On" is yellow `#ffc82e` behind dark ink: solid in light, a tint with yellow writing in dark. Yellow is never a text colour on light.
  - On the slide (the same in both modes): frame and handles `#3b82f6`, guides `#f0445a`, no white edge; the Manual/Auto pill is blue, under the selection frame.
- Type: Cantarell for the app's text at 14 px; tabular numbers in tables; nothing under 12 px; no all-capital labels.
- Open: Cantarell has no italic and is not shipped yet; the app itself has not been restyled.
- The record: `out/looks-2026-12-23/design-language-locked.html`, and `design-languages-iteration-1` to `-9.html` beside it.
