# core/

What the tool's pages have in common. The library page, the editor and the viewer each live in a
folder of their own and never load one another's files; they share this folder and `theme/`.
Nothing here draws a slide (that is `theme/deck.js`).

| File | What it is |
|---|---|
| `core.js` | `window.SlideCore`: the server's file API (`get`, `post`), preferences (`pref`), keys (`keys.is(event, action)`, `keys.label`), the cog, the History clock, theme swatches, the mark and tab icons, the presenter channel between a speaker view and the audience's window |
| `chrome.css` | the pages' colours as `--ui-*` custom properties, with fallback values; one's own scheme is served on top as `/core/chrome-user.css` |
| `settings.defaults.jsonc` | every preference and every key action, each documented by the comment above it; the one source the Preferences popup is built from |
| `schemes/` | the built-in schemes (`*.json`, one format: every colour role and the shape roles; slidekit-light and -dark the defaults) and `roles.json`, the roles, their defaults and the contrast each pair must hold (docs/DESIGN-LANGUAGE.md) |
| `settings.keysets.jsonc` | the base key sets besides the tool's own (PowerPoint, Google Slides): each the actions it changes from the defaults, with the published list it was read from; chosen by the setting `keyset` |
| `prefs.js`, `prefs.css` | `window.SlidePrefs`: the Preferences popup, loaded on the cog's first click |
| `history.js`, `history.css` | `window.SlideHistory`: the clock's dropdown of recent versions (`menu(anchor)`; this slide's shown in its place through `SlideHistoryContext().versions`, then the presentation's or the library's); the same list as the editor's rail panel (`embed(container, leave)`, `unembed()`, from editor/panel.js); and the whole History panel behind Show all versions (`open()`: versions, upstream, Sync); loaded on first use (`SlideCore.historyModule()`) |
| `export.js`, `export.css` | `window.SlideExport`: the one Export dialog, for the editor, the library page and the Checklist |
| `fonts.js`, `fonts.css` | `window.SlideFonts`: the one Fonts window (`open({toast, changed, use, useTip})`; with `use`, each font has Use, and a font added is used once kept), from the editor's font list and theme's More fonts… and the library page's Fonts…: the library's, your own, the tool's and the installed fonts, each drawn once in view; Google Fonts' families searched offline (`theme/fonts/google-fonts.json`) and Add, its size and licence asked about before anything is kept; Remove. `offer(fonts)`: after an import, Get or Not now for the fonts Google Fonts has. Loaded on first use (`SlideCore.fontsWindow`, `fontsOffer`) |
| `delete.js`, `delete.css` | `window.SlideDelete`: the one warning before anything is deleted for good (`SlideCore.deleteWarning(how)`, resolves true to delete): what goes with its picture (a slide's own, a theme's card, a layout's picture, a font's sample), every other presentation or slide that loses it with where, what happens to them and what keeps a copy, in plain words; its red button "Delete everywhere" when something else loses it, "Delete" when nothing does, never on Enter (`SlideCore.ask`'s `firm`); Cancel has the focus. The editor's Delete slide file…, the library page's Slides tab and a presentation's ticked shared slides, the Theme and Layout panels and the Fonts window's Remove ask through it. Loaded on first use |
| `looks-forms.js` | `window.SlideLookForms`: a new look's file name from the name typed (`fileName`) what a new layout starts with (`newLayoutData`), a look's name as it is shown (`shown`; `taken`: the layout already called that), and a layout's Rename… and Delete… (`renameLayout`, `deleteLayout`), for the library page's Themes and Layouts tabs (`library/looks.js`), the editor's Layout panel and the Layout menu |
| `coach.js`, `coach.css` | `window.SlideCoach`: the help as coach marks (? on every page): the areas a page gives to `SlideCore.coach.guide(mode, …)` outlined a few at a time, its keys searched; `point(element, line)` one area alone, for 0.18's hints. Loaded on first use; inline in an exported file |
| `sanitize.js` | `window.SlideSanitize`: what a reader must not run (format/SPEC.md §6), taken out of a slide before it is drawn: scripts, frames, objects, `on…` handlers, `javascript:` addresses (`element`, `clean`, `fragment`, `html`, `unsafeUrl`). Loaded before `theme/deck.js` wherever slides are drawn, and in an exported file; `format/sanitize.py` is the same rules for what is written without a browser. With the preference `slides.scripts` on, `theme/deck.js` keeps a slide's own code where the slide is shown (`element(el, true)`: scripts, handlers, `javascript:` addresses; never in its notes) and runs the scripts (`code`, `runs` say what is code) |
| `bar.js`, `menu.js`, `registry.js`, `icons.js` | 0.6 Toolbars and Menus (`docs/PLAN-TOOL-CONTAINERS.md`): `window.SlideBar` the one bar (sections of tool ids, what does not fit under its "⋯", one's own arrangement the preference `bars.<name>`), `window.SlideMenu` the one menu (the same keys everywhere), `window.SlideRegistry` the tools by namespace, `window.SlideIcons` the one icon set. The pen's bar (`theme/markbar.js`) is on them so far; loaded with it, and inline in an exported file |
| `fuzzy.js` | `window.SlideFuzzy`: the one search scorer (Reuse slides, the overviews, the maths symbol search); no DOM but in `marked()` |
| `icons/` | the mark (`mark-plain`, `-yellow`, `-one`.svg, `mark-16` to `-512`.png) and the tab icons, written by `scripts/icons.py` from core.js |
| `fonts/` | Cantarell, the interface's font (`chrome.css` @font-face), with its licence |

How it talks to the others: pages reach the server only through `SlideCore.get` and `SlideCore.post`
on `/api/...` addresses (`app/backend/routes/__init__.py` lists them all); preferences go through
`app/backend/prefs.py`, which writes `~/.config/slide-deck/settings.json` with only what differs
from the defaults. A new preference or shortcut is a key appended in its section of
`settings.defaults.jsonc` and read with `SlideCore.pref` or `SlideCore.keys.is`, never a
hard-coded key; `tests/prefkeys-check.py` fails when the code reads a name the file lacks.
