Being built now, as 0.6 Toolbars and Menus, before Slide as a Page (Benjamin, 2026-12-23: "Do the toolbar changes now, and also make a way to reorganize the toolbars"). The questions are answered, all but the first his to confirm: (1) its own update, 0.6; (2) the narrow menu bar keeps its one "Menu ▾"; (3) the screen to reorganise bars and menus is part of this update (his own answer), designed after step 4 and described to RELAY before it is built; (4) the first step is the pen bar; (5) the viewer pages share the small core registry. Storage, which replaces the per-tool differences below: a bar or menu he changed is kept whole in the settings file, as its list of sections and tool ids; one he did not change follows the defaults; a tool a later version adds to a bar he changed shows in that bar's "⋯" (a menu's end); Reset deletes his entry.

# Plan: tool containers (Bar and Menu), with the Your Way changes that belong to them

Written 2026-12-23 for Benjamin, from RELAY's brief. A plan only: no code has changed. Line numbers are from main at v0.5.0.

- **Goal** (his three)
  - Less duplicate code: one menu, one bar, one icon set, one way from a tool to what is drawn.
  - More consistency: every menu and every bar takes the same keys, folds the same way and looks the same.
  - Easier to change later: a bar or a menu is a list of tool ids in data, so moving a tool means editing a list and not code.

- **What exists today**
  - The registry, `app/editor/tools.js` (170 lines), with tools defined in `app/editor/tools/*.js`.
    - A tool already carries id, name, tip, icon, key, type (action, toggle, choice, colour, panel, widget), `state(ctx)` giving on, enabled, why and value, `run`, `options` and `soon`.
    - It is the editor's only. The pen bar, the Presenter view, Read, the shown talk and the library page have tools that are not in it.
  - Menus: seven separate implementations, about 430 lines.
    - The row's dropdowns: `toolbar.js` `openMenu`, `openRows`, `showMenu` (lines 219–359, about 140 lines, `.tb-menu`). Arrows, Home, End and Esc work.
    - The menu bar's menus, submenus and the right-click menu: `menubar.js` `itemButton`, `panel`, `place`, `context`, `menuKeys` (lines 134–292, about 160 lines, `.mb-menu`). This one has the full set of keys, including Right and Left for submenus.
    - The slide list's right-click: `outline.js` `menu` (lines 912–932, `.ws-menu`, which borrows `.tb-menu`'s look). It has no arrow keys of its own.
    - The library page's ⋯ and right-click menu: `library/tab.js` `menu`, `menuKeys` (lines 71–113, `.row-menu`). Up, Down and Esc only.
    - Read's and the Presenter view's small menus: `viewer/shell.js` `menu` (lines 121–157, `.vw-menu`). Up, Down and Esc only.
    - "Runs over ▾": `editor/overflow.js` `overflowMenu` (lines 109–140). Esc only.
    - The New slide ▾ menu in `toolbar.js` `build()` is made by hand.
  - Bars: eight separate implementations, about 540 lines.
    - The editor's row: `toolbar.js` `build`, `update`, `fill` (lines 533–710, about 180 lines). It folds in five stages (names hidden, groups to one button, lead groups made tiny, whole groups into "More for this ⋯"), with Insert and Layout kept.
    - The floating toolbar: `toolbar.js` lines 717–823 (about 107 lines), with its own Left, Right and Esc keys and its own placing.
    - The menu bar: `menubar.js` `start` (lines 421–506, about 86 lines). In a narrow window everything goes into one "Menu ▾".
    - The pen bar: `theme/markbar.js` (300 lines; the bar and its fold about 60 of them). It folds single buttons into "⋯" in its own order, `FOLDS`.
    - The Presenter view's bar and its video bar: `viewer/present.js` `tool` (lines 500–589, about 30 lines of bar code). Neither folds.
    - The shown talk's control bar: `theme/deck.js` `controlBar` (lines 890–945, about 55 lines). It does not fold.
    - Read's top bar: `viewer/shell.js` `bar` and `button` (lines 28–69).
    - The rail at the right: `editor/panel.js` `railButton` and `start` (lines 249–320).
    - Smaller ones: the library's selection bar `.picked-bar` (`tab.js`) and a shape's text bar (`tools/shape.js` line 101).
  - Duplicates, counted.
    - There are 7 menu renderers, with 5 separate sets of menu keys and 6 ways of placing a menu.
    - There are 8 bars, of which 3 fold, each by its own rule.
    - There are 5 icon sets: `toolbar.js` (about 135 icons), `markbar.js` (13), `present.js` (about 16), `shell.js` (13) and `deck.js` (9). The pen, overview, help, read, previous and next icons are drawn more than once.
    - There are 2 adapters from a tool to a menu row (`toolbar.js` `asTool`/`asEntry` and `menubar.js` `toolItem`/`entriesOf`), and a third that converts between the two (`contextmenu.js` `tableItems`).
    - `contextmenu.js` writes its id lists twice, once to draw and once to register the surface for the check.
    - The menu CSS is spread over 6 files (about 40 rules for `.tb-menu`, `.mb-menu`, `.vw-menu`, `.row-menu` and the overflow menu), plus the pen bar's own styles inside `markbar.js`. The colours and radii already come from one set of tokens (DECISIONS 2026-12-05); the rest does not.

- **What will be built**
  - One small registry in `app/core/` that every page can use, the exported files included.
    - The editor's registry keeps its editor-only parts (kinds, the PowerPoint and Google Slides words, the one tools rule) and adds itself on top.
    - The pen tools, the Presenter view's tools, the shown talk's controls and Read's buttons are registered there in place of their hand-made buttons.
  - **Menu**, one component (`app/core/menu.js` with one stylesheet).
    - It draws every dropdown, right-click menu, submenu and a bar's "⋯".
    - Its rows: icon, words, a tick or a dot, the key at the right, ▸ for a submenu, SOON, headings, lines, and the font and colour previews the row's menus have today.
    - It is written once for keys (Up, Down, Home, End, Right and Left for submenus, Enter, Esc one layer), for placing (under its button, or at the pointer, always inside the window) and for closing on a click outside.
  - **Bar**, one component (`app/core/bar.js`) with a direction, across or down.
    - It is used by the editor's row, the floating toolbar, the menu bar (a bar whose items are menus), the pen bar, the Presenter view's bars, the shown talk's controls, Read's buttons and the rail.
    - It is written once for keys (Left and Right across, Up and Down down, Home, End, Esc), tooltips with the key, the button size per bar (40 px, 44 px for a finger), and updates that touch only the buttons whose state changed.
    - Folding: the bar measures itself and moves whole sections into its "⋯" Menu, lowest priority first. A section may first fold into one button with a menu (as Insert does today), and a section marked `keep` never folds. The tool in hand stays on the bar, as the pen bar does now.
    - Options cover what the viewer pages need: a click gives the keys back to the talk, and Space and Enter on a button do not turn the slide.
  - A container is data: sections, each a list of tool ids or a nested container, with an optional priority and `keep`.
    - The defaults live in `app/core/toolbars.defaults.jsonc`, beside the keys' defaults. One's own changes go in the preferences file as changes to the defaults (see Your Way below).
    - A real example, the pen bar as it is today:
      ```jsonc
      "pen": { "bar": "across", "more": true, "sections": [
        { "id": "tools",   "tools": ["laser", "pen", "arrow", "box", "circle", "number", "eraser"], "fold": [8, null, 7, 6, 5, 4, 10] },
        { "id": "colours", "tools": ["colour-1", "colour-5", "colour-6", "stroke"], "fold": [1, 1, 1, null] },
        { "id": "undo",    "tools": ["undo-pen", "redo-pen", "clear-marks"], "fold": [9, 3, 2] }
      ] }
      ```
      (`fold` gives each tool's place in the folding order, and `null` means it never folds: the pen and the stroke's button, as today. The pen bar is the one bar that folds single buttons, so it needs this; the other bars fold whole sections and take one `priority` per section.)
    - The editor's row is the same thing per kind of selection: the `GROUPS` table in `toolbar.js` (lines 427–469) already is sections with a fold priority and becomes this data almost line for line.
  - What a tool must carry that it does not today.
    - `split`: a tool that is both a press and a menu (New slide ▾, Present ▾). Today these are made by hand.
    - `short`: the one word under an icon on the rail ("Back­ground"), which `panel.js` holds today.
    - Its icon by name from the one icon set in `app/core/icons.js`, in place of five tables.
    - Nothing else is needed. `state(ctx)` returning null already means "not shown here", and `options(ctx)` already gives a menu's rows.

- **What changes for him as a user**
  - Every menu answers the same keys. The library's ⋯ menu, Read's menu and "Runs over ▾" gain Home, End and arrow keys, which they lack today.
  - Every menu looks the same. Today the library's and Read's menus differ slightly in spacing and in where the key stands.
  - Each bar keeps the folding order it has now, because its priorities are written to match today's order. The menu bar keeps its one "Menu ▾" in a narrow window (question 2).
  - The shown talk's control bar and the Presenter view's bar fold into "⋯" on a phone, where today they run off the edge.
  - Nothing moves and nothing is renamed. Where a step would move a tool, the step keeps it in place and says so.
  - What Your Way adds that he will see:
    - Any bar or menu can be changed in the preferences file: tools taken away, added or reordered, a section moved. Only the change is stored, so a tool added in a later version still appears in its default place.
    - Reset per bar or menu, in Preferences, and a plain mark on what he changed.
    - Possibly a simple screen for it (Preferences → Bars and menus) as the last step (question 3).

- **Your Way (0.8): which items belong here**
  - Belongs here: which tools sit in the row and in what order, what the rail holds, the menus, and the Presenter view's bar. Each is a container, so the container data is what makes them changeable.
  - Belongs here: customisations stored as changes to the defaults (ROADMAP 0.3 item 7 and 0.8 both ask for this), and a Reset per container.
  - Belongs here: the module boundary for tools. A module registers tools and names the container they go in by default, which is the boundary plugins would use later.
  - Does not belong here, and stays in 0.8:
    - Layered settings (one's own, a library's, a presentation's). Bars and menus are one's own only for now.
    - Key presets (PowerPoint keys, Google Slides keys) and the review of every shortcut. Tooltips read the keys from the registry, so they will follow whatever the review decides.
    - Where the editor's panels go and the Presenter view's panes. These are layout, not tool lists.
    - Keeping proportions as a preference.
  - Could go with it, as pure cleanup unrelated to containers: deleting `./slide migrate`, `scripts/migrate.py` and `migrate-check`, which ROADMAP 0.8 already plans for after 0.5. I recommend a separate commit for it, at any time.

- **Order of work** (each step ships alone with its checks green)
  - The split (Benjamin, 2026-12-23, on RELAY's suggestion: "do the split as you suggest"). Steps 2, 3 and 6 are built now in 0.6, after steps 1 and 9 (the screen to reorganise came first, laid as data over today's renderers). Steps 4, 5 and 7 wait until after 0.7 Slide as a Page, because that update reworks the viewer (step 5) and step 4 is the one most likely to move a pixel; step 7 goes with them. Until then the row, the viewer's bars and the rail keep their own renderers and read his arrangement as they do now.
  1. **The pen bar on Bar and Menu, its list in data.** This is the step to try first.
     - The core registry, `icons.js`, `bar.js` and `menu.js` are written, with only what the pen bar needs.
     - `markbar.js` keeps the stroke's popup (a form) and loses its own buttons, fold and "more" menu.
     - He can try it in the Presenter view and in a shown talk: the bar folds as before in a narrow window, and its "⋯" is the new Menu. He can reorder `pen` in the preferences file and see it on the bar.
     - Checks: `pen-check` in both browsers, `viewer-check`, `export-check` (the exported file must still work offline).
  2. **Every editor menu on Menu.** `openMenu`, `openRows`, the menu bar's panels, the right-click menu, the slide list's menu, "Runs over ▾" and New slide ▾ all go through it, and the three adapters become one.
     - Checks: `menus-check`, `menubar-check`, `contextmenu-check`, `toolbar-check`, `esc-check`, `familiar-check`.
  3. **The menu bar on Bar**, a bar whose items are menus, with its `menus()` lists becoming container data.
  4. **The editor's row and the floating toolbar on Bar.** `GROUPS`, `LEAD`, `INSERT_ROW` and `FLOAT` become data, and `fill` becomes the Bar's fold.
     - This is the largest step and the one most likely to move a pixel. It gets screenshots at 1280 px and at a narrow width, compared with today's.
  5. **The viewer pages**: the Presenter view's bar and video bar, the shown talk's controls, and Read's buttons and menu.
  6. **The library page**: the ⋯ and right-click menu, and the selection bar.
  7. **The rail on Bar**, down the right edge. The panels it opens stay as they are.
  8. **Your Way**: one's own changes stored as differences from the defaults, a Reset per container, and the docs site listing every container from the data.
  9. **Optional**: Preferences → Bars and menus, a plain screen to reorder, hide and restore (question 3).

- **What is removed** (estimates, to be measured as each step lands)
  - Menus: about 430 lines today in 7 places, about 220 after (Menu plus each caller's list). About 210 fewer.
  - Bars: about 540 lines today in 8 places, about 330 after (Bar about 250 plus the data about 80). About 210 fewer.
  - Icons: about 190 lines in 5 tables, about 150 in one. About 40 fewer.
  - Tool-to-row adapters: about 70 lines, about 30 after. About 40 fewer.
  - Menu and bar CSS: about 40 rules in 6 files plus the pen bar's styles, into one stylesheet per component, about half as many.
  - In total, about 1,250 lines of JavaScript become about 750, so roughly 500 fewer. `toolbar.js` goes from 860 to about 450 lines and `menubar.js` from 522 to about 300.

- **Risks**
  - The exported files inline the viewer's scripts, so Bar, Menu, the core registry and the icons go into every export. I expect a few KB; `./slide bench` will say.
  - About 60 checks find menus and buttons by their class names (`.tb-menu`, `.mb-item`, `.mk-b`, `.row-menu` and others). Each step keeps the old class names until its checks move to one `fixture.py` helper, so no check is rewritten twice.
  - The row's folding in step 4 has many small rules learned case by case (Insert's steps, Layout kept, a fold undone when it is not narrower). Each becomes a data flag, and any that does not fit is kept as an exception and named in the step's report.
  - Firefox measures widths a pixel differently, so folding is checked in Firefox at each step that touches a bar.
  - Other sessions often edit `toolbar.js` and `menubar.js`. Each step is short and rebased just before it merges.

- **What stays outside**
  - The side panels (Themes, Layout, Background, Transition, Format, Layers, Builds, History): these are forms. The rail that opens them becomes a vertical Bar.
  - The pen's stroke popup, the colour picker, the layouts gallery and the tiles of `core/picker.js`: these are forms or content, not tool lists.
  - Search the menus (Alt+/) and quick insert: they already read the registry; they keep their own dialog.
  - Lists made from content: the slide list's rows, symbols, swatches, fonts. They may be shown in a Menu (fonts already are), but they are not containers.
  - The selection's edge buttons and Manual/Auto: tools in fixed places, as the registry decided in 0.3.
  - Read's top bar outside its buttons (the title, Read | Present): only its group of buttons becomes a Bar.

- **Open questions for him** (each with a recommendation)
  1. Version. Recommended: this becomes its own update, 0.6, named "Toolbars and menus", with Slide as a Page moving to 0.7, Superpowers to 0.8 and Your Way to 0.9 (smaller, without the tool lists). Slide as a Page will add and move tools, so it is cheaper on top of containers. The alternative is to build it as the first part of 0.6 Slide as a Page without renumbering, which saves the doc edits but makes 0.6 large.
  2. The menu bar in a narrow window. Recommended: it keeps its one "Menu ▾" holding every menu, as now, so nothing is relearned. The alternative folds menus from the right into "⋯" as the other bars do, which is more consistent but different from today.
  3. The screen for changing bars. Recommended: in this update, only the preferences file and a Reset per container (step 8), and the screen (step 9) later in Your Way, after he has changed a bar or two by hand and knows what the screen should offer.
  4. The first step. Recommended: the pen bar (step 1), because it is small, it already folds, it shows Bar, Menu and the data together, and the editor is untouched if something is wrong. The alternative is the editor's menus first, which removes more code at once but shows him less of the design.
  5. Should the Presenter view, Read and the shown talk share the registry at all? Recommended: yes, through the small core registry, so one icon, one tooltip form and one set of keys hold on every page. The alternative keeps the viewer's bars outside, which leaves about a third of the duplication where it is.
