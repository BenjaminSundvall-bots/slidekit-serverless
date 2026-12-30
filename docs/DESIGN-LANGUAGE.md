# Design language

How the tool's own interface looks, and the rules for building any part of it. Read this before touching a
stylesheet, an icon or UI text. `DESIGN.md` holds the principles; this file holds the look. Chosen by Benjamin
over ten iterations on 2026-12-23 (`docs/DECISIONS.md`). Working name of the tool: **slidekit**, always lower case.

A design language is one file of named roles. Every scheme (the default and all others) sets the same roles under
the same names, so schemes are interchangeable. A stylesheet names a role, never a raw colour or size.

## Logo

- Mark: a slide that winks and smiles. Drawn in a 48-unit box: slide `rect x=3 y=7 w=42 h=34 rx=6` in yellow
  `#ffc82e`; face in ink `#1d1c1a`: eye `circle cx=16 cy=20 r=3.5`; wink `M28.95 20 H35.05`; smile
  `M16 30 Q24 36 32 30`; both lines 3.5 wide with round ends.
- Name: `slidekit` in Cantarell, weight 600, lower case, at 0.64 of the mark's height (letter strokes then equal
  the face's lines).
- Three grounds: on white (ink letters), on black (light letters), on yellow (face only, no slide drawn, the face at its normal size, moved right so it ends where the slide's edge would: the
  ground is the slide). One colour: ink slide, white face.
- Clear space half the mark's height. Never under 16 px. Never recoloured, stretched or shadowed.
- Animation: a slide (bullet, title line, text line, all between the same two verticals) turns into the face.
  Plays once, on the start page and an empty library; never loops in the app.
  A live mark inside the app (the editor's and library's top-left) rests as the slide and turns into the
  winking face under the pointer or keyboard focus (about 250 ms), then back: the tool winks at you. With
  reduced motion it rests as the face and does not move. Everywhere the mark cannot move (tab icon, launcher,
  packages, README, documents) it is the face.

## Colour roles

| role | light | dark | for |
|---|---|---|---|
| bg | `#f3f1ee` | `#1d1c1a` | the window |
| sunken | `#e6e3dd` | `#131211` | wells, inputs |
| bar | `#ffffff` | `#292826` | tool and menu bars |
| raised | `#ffffff` | `#33322f` | popups, cards, buttons |
| desk | `#eceae6` | `#201f1d` | around the slide: close to the panels, never a black hole (light: a shade under bg; dark: a shade over bg) |
| line | text at 12% | text at 12% | every border |
| text | `#1d1c1a` | `#f3f2ef` | normal text |
| text-soft | `#3f3e3c` | `#d1d0cd` | secondary text |
| muted | `#5a5856` | `#adacab` | captions, hints |
| faint | `#565554` | `#adacaa` | placeholders |
| accent | `#ffc82e` | `#ffc82e` | what is on; the main button |
| accent-ink | `#1d1c1a` | `#1d1c1a` | writing on the accent |
| focus | `#1d1c1a` | `#ffc82e` | keyboard focus ring |
| ok | `#2a703e` | `#93d6a2` | saved, passed |
| warn | `#b13f1b` | `#ff9473` | needs attention |
| danger | `#b0261d` | `#ff8c80` | errors, deleting |

Light is the default. On the slide, in every scheme and mode: frame, handles and the Manual/Auto pill `#3b82f6`,
alignment guides `#f0445a`, no white edge. They sit on slide content, so no scheme changes them. Outlines (Shift+F9)
add three: placed by the layout `#00856a` (solid), placed by hand `#b5309a` (dashed, with a pin), the layout's areas
`#ea7814` (dashed); each line has a thin light edge so it reads on a dark slide, and line style tells them apart without colour.

The speaker-notes panel, the slide list and every other panel use `bar`, never `sunken` or `desk`: all the
"white" parts are one colour.

## Rules

- **The accent has a faint gradient.** Wherever the accent is a solid fill (the logo's slide, the main button, a
  selected menu item, tab, rail button or switch) it is drawn on the diagonal, top left to bottom right (135deg), from the accent mixed 14% toward
  white to the accent mixed 5% toward black: for `#ffc82e`, `#ffd04b` to `#f2be2c`. Faint enough to pass for
  flat at a glance. One role (`accent-fill`) holds it, derived from each scheme's accent the same way. Not on
  tints, rings, bars or text; pressed is the flat accent.
- **On.** One look everywhere (selected slide, open menu, active tool, switch): light mode, solid accent behind
  accent-ink; dark mode, accent-coloured writing on a 17% accent tint. The accent is never a text colour on a
  light surface. This needs two uses kept apart in the stylesheets: accent as fill, and accent as text.
  A large selected thing (a slide in the list, a card, a row holding a picture) is not filled: it gets a 2 px
  accent ring round its picture and an 18% accent tint behind its row. Solid accent is for small things
  (a button, a menu item, a tab, a switch).
- **Slide pictures.** A slide's picture (in the slide list, the library, a picker, the filmstrip) always has a
  1 px line round it and a small soft shadow, so a white slide never melts into a white panel.
- **Chapters.** In the slide list a chapter is a band: its heading and slides sit on `bg` with a 3 px accent bar
  down the left edge and rounded ends, so where a chapter starts and stops is plain at a glance.
- **Selected text.** Text selected with the pointer or keyboard is the usual selection blue, `#3b82f6` at 30%
  behind unchanged text, in every scheme and mode: in inputs, the code view, the notes and on the slide. Never
  the accent. (The code view's current-line mark is a faint text tint, not yellow.)
- **Type.** Cantarell (fallback Inter, then system sans). Sizes 12 captions and shortcuts, 13 labels and menu rows
  and cells, 14 body and buttons, 16 panel and dialog headings, 18 the presentation's title. Nothing under 12.
  Weights 400 and 700 only (600 is the logo's). Line height 1.45 for text, 1.2 for headings. Tabular numbers in
  columns and counters. Sentence case; never all capitals. Monospace only for code and file contents.
- **Space.** A 4 px step: 4, 8, 12, 16, 24, 32. Inside a control 8; between controls in a group 4; between
  groups 12; panel padding 16; between sections 24.
- **Shape.** Radius 6 on controls, cards and popups; 10 on dialogs; fully round only on switches and the pill.
  Controls 30 px high for a pointer, 44 where a finger is expected (presenter view, annotation bar). Lines 1 px.
  Shadows only under what floats.
- **Icons.** 16 px, lines 1.6 thick with round ends and joins, in the text colour. An icon alone has a tooltip
  with its name and shortcut.
- **Buttons.** One main button per screen, solid accent. Others raised with a line. Quiet buttons are text only.
  Destructive ones use danger; an ellipsis when a confirmation follows.
- **States.** Hover: text at 7% laid over. Pressed: 12%. Disabled: 45% opacity. Focus: a 2 px ring 2 px outside,
  always visible.
- **Status.** Never by colour alone: always an icon or a word. The save status does not animate.
- **Motion.** Only in answer to an action: 120 ms hover and press, 180 ms a popup opening. Honour reduced motion.
- **Words.** Plain words; expert terms in an advanced panel only. Minimal popup text. A button says what it does.
  **Few of them** (Benjamin, 2026-12-30, of a dialog with three explained choices: "You use too much text. People
  are lazy and won't read anything if it just looks like a wall of text. Use icons and less text wherever possible,
  and save longer full sentences for where it is actually needed. Even then, prefer shorter sentences (but with
  proper grammar still)"). So: a choice is a drawing or an icon and a label of one to three words, with at most a
  note of a few words; choosing it does it. No paragraph explains what a label could say. A sentence is for what
  cannot be undone or would surprise, and it is one short, whole sentence. A dialog with more than two lines of
  running text is redrawn before it is shipped. What is left out goes in the manual, not in a tooltip essay.
- **Contrast.** text 7:1 on every surface; text-soft 5.5:1; accent-ink on accent and the status colours 4.5:1;
  focus 3:1. The scheme check enforces this for every scheme.
- **Other schemes.** A scheme sets every role above. The on-slide blue and red, the type scale, the space step and
  the logo are not a scheme's to change.
- **Slide tile.** A slide is shown small by one component (`app/core/tile.js`, `tile.css`): picture, title under it
  where there is room, the whole title as its tooltip. Corners are fixed: top left stays free (a slide's own title is
  there); top right the place's buttons, on hover or focus, always by touch; bottom left the number, then hidden, shown
  whole, runs over; bottom right the counts (comments, presentations). A mark is an icon, shown only when true, with a
  tooltip of one to three words. Selected or current: `--ui-picked` and `--ui-picked-ring`. No place draws its own marks.

## Not settled

The name exists elsewhere (check before the project is public). The italic comes from the older static Cantarell
(the variable one has none); look at the two side by side. The presenter and reader views were never drawn.

The record of how this was chosen is `out/looks-2026-12-23/design-languages-iteration-10-final.html` (not in git).
