# Slide Editor (proof of concept)

A serverless, browser-only editor for HTML/CSS slide decks. It is a folder of static
files: no build step, no backend.

## Run it

Any static file server works. From this folder:

    python3 -m http.server 8000

then open http://localhost:8000. (Opening `index.html` directly from disk does not work:
browsers only allow local storage and offline mode on `http://localhost` or `https://`.)

To host it for free, upload the folder as it is to GitHub Pages, Cloudflare Pages or
Netlify.

## What is in it

| Area | File |
|---|---|
| Local storage (OPFS in a worker; falls back to IndexedDB, then memory, where OPFS is blocked) | `js/fs-core.js`, `js/fs-worker.js`, `js/fs.js` |
| Deck format and project list | `js/projects.js` |
| Slide → self-contained page | `js/compile.js` |
| Code injected into every slide | `js/runtime/` |
| Editor screen | `js/editor.js` |
| Player (Present and exported file) | `js/player.js` |
| Export to one HTML file | `js/exporter.js` |
| GitHub sync through the REST API | `js/github.js`, `js/github-ui.js` |
| Source view (CodeMirror, loaded on demand) | `js/source-editor.js`, `vendor/codemirror.js` |
| Offline cache | `sw.js` |

## Deck format

    deck.json                 { format, title, width, height, slides: [id, ...] }
    theme.css                 shared by every slide
    slides/<id>/slide.html    one ordinary HTML page per slide
    slides/<id>/thumb.jpg     320 px wide thumbnail
    slides/<id>/assets/...    images used by that slide

A slide may reference local files through `<link rel="stylesheet">`, `<script src>`,
`src`/`poster` attributes and CSS `url(...)`. Those are inlined whenever the slide is
shown or exported.

Slide scripts get a small `deck` object:

    deck.get(key)   deck.set(key, value)   deck.all()   deck.onChange(fn)
    deck.next()     deck.prev()            deck.goTo(slideNumberOrId)
    deck.index      deck.count             deck.id

A slide whose `<head>` contains `<meta name="slide-embed" content="https://...">` is
shown as that web page.

## How slides are isolated

Slides run in an `<iframe sandbox="allow-scripts">`. The browser gives such a frame its
own throwaway origin, so slide code cannot read the editor's storage or the GitHub token.
The editor talks to the frame only through messages.

## GitHub

Paste a fine-grained personal access token (Contents: Read and write, limited to the
repositories you choose). "Save version" makes one commit on the default branch. Unsaved
changes are also pushed automatically to `backup/<device id>` after 30 seconds of quiet.

## Known limits of the prototype

- JavaScript modules that import other local files are not inlined.
- Web pages placed inside a normal slide (not as a whole-slide embed) run without their
  cookies and storage, so many will not work there.
- Pull keeps your local version of any file changed on both sides; there is no merge.
- No version restore, branch switching or zip import yet.
- One storage worker is shared by all projects.
