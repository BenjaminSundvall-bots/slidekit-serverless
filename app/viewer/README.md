# viewer/

The one viewer: every `/presentations/<name>/` the server answers is `index.html` here, and
`python3 -B app/cli/main.py slide export` writes the same page, with every script and style inside, into one HTML file. So a
presentation looks and behaves alike in the tool and in a file opened from disk, a phone included.

The mode is in the address: `?present` the Presenter view (the cockpit), `?read` Read (Study mode,
`?study` its earlier name), `?single` the talk full screen on this screen only, `?audience` the
audience's window that the cockpit opens; with nothing, the talk as shown (an exported file opens
in Read instead). The pages themselves use `?thumb=N`, `?receiver`, `?page` and `?pairs`.

| File | Global | What it is |
|---|---|---|
| `viewer.js` | `SlideViewer`, `SLIDE_HOST` | reads the mode and sets the host for `theme/deck.js`; the adapter, the only place the tool and an exported file differ |
| `shell.js`, `.css` | `SlideShell` | what Read and Present share: the top bar and the contents. The switch between Slides, Presenter and Read is in the control bar, `SlideControls` in `app/theme/deck.js` (one bar for all three modes, with the jump history; styles in `deck.css`) |
| `present.js`, `.css` | `SlidePresent`, `SlidePresenter`, `SlideTeleprompter` | the Presenter view: previews, notes, filmstrip, Pen, black and white screens, Teleprompter (its `[step auto]` cues do the click as it scrolls past); the previews are where events `if presenter` happen (theme/events.js) |
| `preflight.js` | `SlidePreflight` | the Checklist before a talk |
| `study.js`, `.css` | `SlideReading`, `SlideReadFull` | Read: slides with their handout text, one's own notes, Follow the lecture; the paper pages a PDF is printed from |

How it talks to the others: the slides themselves are drawn by `theme/deck.js`, which calls the
host's `start(view)` when it is done; the viewer knows nothing of the editor or the library page
but their addresses. In the tool the talk comes from `GET /api/deck/<name>`; in an exported file
from `window.SLIDE_DECK`, written in by `app/convert/html_out.py` (`python3 -B app/cli/main.py slide export`). Whatever has to differ between the two
(where the talk comes from, the filmstrip's pictures, where a preference goes, the links back to
the editor) goes through the adapter in `viewer.js` and nowhere else. The cockpit and the audience's
window speak over `SlideCore.channel`.

Started from the editor (2026-12-29): `?single` tells the page around it when the slide is drawn (`deck-single`,
`ready`; the editor shows the slide's picture until then), and `?single&warm` is the same page loaded out of sight
before Present is pressed: it starts nothing by itself until the editor says `go`. `?audience&pic=<margin>` shows
the picture of the slide it opens on, on black, until that slide is drawn (`viewer.js`).
