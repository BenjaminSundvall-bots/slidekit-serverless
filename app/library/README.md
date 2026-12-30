# library/

The library page, what the tool opens on: a library's presentations, slides, layouts and themes, each on
a tab, with a strip to start a new presentation. It is a page of its own: `index.html` loads
`core/` and the files here, and nothing of the editor or the viewer.

| File | Global | What it is |
|---|---|---|
| `tab.js` | `SlideTab` | the one tab component: each tab is a spec given to `define` (title, hosts, search words, New, nouns, `show`, `filter`, `actions`, `remove`); it owns the section buttons (the side bar's column, a phone's bottom bar), the one search box (debounced; `hooks.search` gets its words, `results(host)` lets found things of several sections be selected in one host), the List | Grid switch, the selection as in a file manager (`item`, `listed`, `paint`: click, second click opens, Shift, Ctrl, Ctrl+A, Esc, arrows by row in a grid, Delete) and the bar of actions at the bottom |
| `library.js`, `library.css` | `SlideLibraryPage` | the page: the four tabs' specs, Presentations' grid or list and Slides' rows with their ⋯ menus, the New presentation strip |
| `looks.js`, `looks.css` | `SlideLooks` | the Themes and Layouts tabs, fetched when one is first opened: the editor's picker (`core/picker.js`: the Themes and Layout panels' tiles, built-ins copy-only, ✎ and copy in the corner, usage on hover), each tile one of the tab's things (tab.js), narrowed by the top bar's search; a second click opens the editor (`&look=theme:<name>`), where every change to a look is made; New theme… and New layout… (`make`), the copy icon "… (copy)" |
| `libraries.js` | `SlideLibraries` | the Libraries panel: several libraries side by side, copying and moving between them |
| `shared.js` | `SlideShared` | the browser version's several libraries: (2026-12-30: the first visit is one card in stages, `adder({first: true})`: Continue with GitHub, Start on this device only, Use a key instead; signed in, Open a library from GitHub and New library; `addAccount()` is the Add an account dialog, `useAccount()` the tab's Use another account…; the accounts menu is library.js `account()`.) the libraries as tabs under the top bar (`tabs`: one per library with its backup mark, the open one's menu; `backup` takes the open library's state from the page), the one component that adds a library (`adder`: the first visit's welcome and the switcher's "Add a library" dialog; its "from GitHub" half signs in or takes a key and lists the repositories with `core/backup.js`'s field and chooser; `fromGitHub()` opens it again when GitHub comes back from a sign-in), the trust question, "Copy to…" (offered at once: the libraries known at the last visit are kept in the browser, `library:known`), and on the Slides tab where a copied slide came from, "Update available" and the Borrowed slides filter (the comparison is `core/borrowed.js`) |
| `warm.js` | (none) | the editor made ready before the click: with the pointer resting on a presentation, one selected or touched, it asks for what the editor asks for first (`X-Warm`, `app/server/serve.js`) and hands the editor's first frame the title, size, first slide's picture and the list's first rows (`sessionStorage`, `slide-deck-handover`; read by `editor/first.js`). It listens on the whole page and no other file knows of it; nothing is written, and nothing is asked for under Save-Data |

How it talks to the others: it reads and writes through the server (`/api/presentations`,
`/api/library`, `/api/looks` and the rest, listed in `app/backend/routes/__init__.py`), and opens the other pages
by address: `/editor/?talk=<name>` or `?slide=<path>` to edit (with `&look=theme:<name>` or
`&look=layout:<name>` the editor opens that mode), `/presentations/<name>/` to show or present. It
manages files (new, delete, archive, the folders slides are kept in); what is in them is changed in the editor.

The Slides tab is one line of tools and the slides (2026-12-29, DECISIONS; the two rows of chips of 2026-12-28 are gone).
The folders are a tree under Slides in the side bar (`#tree`, `drawTree`) at 1000 px and wider, and one button at the left
of the line of tools below that (`folderButton`); the filters are one Filter button and its panel (`filterButton`,
`openFilters`: a `dialog`, a sheet on a phone), and those that are on are chips in `#active` (`activeLine`). The folders are the person's own
(`core/folders.js`, `SlideFolders`: a folder's name as people read it, the one folder picker `pick`/`move`, New, Rename
and Delete folder; the editor's place line and Slide menu use the same). The filters (`SlideFolders.filters`: `test`,
`sorted`, `twice`, `read`/`write`) work on what `/api/library` says of each slide (`uses`, `has`, `layout`, `same`,
`changed`) with no further request, and are written into the address by the tab's `address` hook (`tab.js`),
`#slides?folder=Diagrams&has=picture,table&sort=name&q=gripper`; `&slide=<id>` selects a slide once (the editor's
Show in the library).

The search is over everything (`searched`, `results` in `library.js`): while the field holds words and no section was
chosen for them, `#results` shows what matches under a heading per section (the first six: `talkRow`, `slideItem`,
`SlideLooks.found`), each with "Show all N in …" (`showAll`), which narrows that section by the words (`scoped`). The
address says which: `?search=` for the results, `?q=` for a narrowed section. Times in both lists come from `stamp`
("Today 09:24"); a slide's from `changed_at` of `/api/library`.

Where there is no `/api/folders` (the Python server) the folders are listed from the slides
and the actions that need the routes are left out. The
in-page questions are `core.js`'s `ask`, shared with the editor.

The frame (2026-12-29, DECISIONS) is one grid on `body`: the side bar (`#side`: the wordmark `#brand`, + New, the sections with the folders' tree under Slides, Fonts…, Send feedback…),
the top bar (`header.top`: ☰ on a phone, the search, Help, Version history, Preferences, the account), the libraries'
tabs (`#libs`), `main` (the line of tools `#tools`, then the section's host) and the panel of a second library (`#other`).
CSS alone makes it a rail of icons under 1000 px and, under 600 px, a bottom bar of sections with one `#fab`; the list's
compact lines come from a container query on `main`, so they also appear when a second library takes the room.
