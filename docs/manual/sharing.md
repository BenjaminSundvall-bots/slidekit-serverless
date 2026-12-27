# Sharing: a snapshot file, and paper

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

*The page in the browser makes the HTML file and downloads it. It makes no PDF yet, and no PDF backup: print the exported file from the browser instead.*

```
./slide export robots-2027                  presentations/robots-2027/exports/robots-2027.html: one file, opens by double-click,
                                            and robots-2027.pdf beside it, the slides only: a backup to present from
./slide export robots-2027 --with-notes     ... "robots-2027 (with notes).html": your own copy, with your speaker notes
./slide export robots-2027 --pdf            robots-2027.pdf: each slide, then a page with its slide notes
./slide export robots-2027 --pdf --slides-only    one slide per page, nothing else
```

The exported file is a **snapshot** of the presentation, and it is the tool's own viewer compiled
into one page: the same code and the same look as presenting from the editor, with every
slide, picture and local video packed in, so it needs neither a server nor the internet and
nothing in it can be changed. Only where the presentation comes from differs (and the links back to
the editor and the library, which only the tool has). It opens in **Read**: the slides
to step through (keys, a click, a swipe on a phone), each with its slide notes and a box for
Your notes, the reader's own (see below), and the overview with its search.
**Present** starts the real presenter view from inside the file: the filmstrip, the
Teleprompter, the overview's search and every control, and the audience's window, opened from
the same file and kept in step with it, with no server (from `file://`, in Chromium and
Firefox; Safari is untried). `?single` after the file's name shows the presentation on this screen only.
`--open single` makes it open that way. A line under the slide notes in Read and with the
control bar says when the file was made and from which version of the slides (the git commit,
and whether there were changes not yet committed then).

![An exported file in Read](../screenshots/export-study.png)

**Export** (the button in the editor's bar, Ctrl+Alt+E; on the library page, beside each
presentation, and the Checklist's "Make a backup") opens one dialog, filled with the last settings
and its Export button focused, so Ctrl+Alt+E then Enter repeats the last export. In it: where to save it (the browser's own save dialog in Chrome and
Edge; in Firefox the system's, opened by the tool; or a path typed in), **Include the speaker notes**
(off by default), **Shrink embedded pictures** to at most so many pixels, and HTML or PDF; under
Advanced, whether to keep a copy in the presentation's folder too (on), the pictures' quality and the
file name's pattern (`{name}{notes}`, also `{title}` and `{date}`). The dialog's settings, and the
folder chosen, are what it opens with next time.

**Print** (Ctrl+P, or File → Print… in the editor) is the same dialog as Export: a PDF of the slides, or of
each slide with its slide notes, and its Print… button focused, so Ctrl+P then Enter makes the PDF and
opens the system's print dialog for it (where the browser cannot, the PDF opens in a tab to print from
there); Save as PDF beside it saves the file instead. Print keeps its own choice of PDF, so Export still
makes what it made last. The browser never prints the editor page itself.

Without the notes the file holds **no speaker notes** and no slides marked
`<section data-export="presenter-only">`: they are taken out of the file, not hidden, so it can be
handed to anyone, and its presenter view runs without notes or a Teleprompter text. With them,
notes and presenter-only slides are in it, and it says "Holds the speaker notes: not for the audience" in red in every
view and in its title. Both have Present, so the presenter view is in both. Hidden slides are in neither.

Every export also refreshes the presentation's **own copy**, one file in
`presentations/<name>/exports/` (not in git): `<name>.html`, or `<name> (with notes).html` when the
notes are in it, and the other one is removed, so the copy one hands to students never has notes by
surprise; the PDF likewise, `<name>.pdf`. Beside the HTML copy, every export also keeps `<name>.pdf` of
the slides only, without notes: a **PDF backup** to present from if the tool or the browser lets you
down (it needs Chromium, and is skipped with a notice without it; the Export dialog's Advanced, or
`--no-pdf-backup`, turns it off). The Checklist's "Make a backup" makes both. No date in the name: the file's own date says when, and the
library page shows it beside the presentation, a click opens it. After an export a note offers
**Open**, **Show in folder** and **Copy path**. From the command line: `./slide export <name>
[--with-notes] [--pdf] [--shrink [PX]] [--out FILE [--no-copy]]`.

The tool itself needs no internet either, once the page has been opened. The exception is YouTube: a player needs the internet, and
YouTube refuses to play inside a file opened from disk. In an exported file and in a PDF a
YouTube slide is therefore the video's poster picture with a link that opens the video at the
right time; the posters are fetched once, when exporting (`--no-posters` stays offline), unless the
video has a poster of its own, which is used and nothing is fetched. A
presentation that must play offline needs the clip as a local file in the slide's folder.
`--no-video` leaves local videos and sounds out of the file. A PDF cannot play either: a video
shows its poster picture and a note, a sound the player's bar with the file's name, and the
export says so.

**The PDF** is landscape pages in pairs: a cover pair (title, then contents and the line
saying what the file is), then each slide on a page of its own followed by a page with its
slide notes. The pairing is strict: a slide without text is followed by a page that only
names it, faintly, so a printout folds and binds as pairs. A text too long for one page goes
on over more pairs, whose slide page shows the slide again, small. `--notes` adds the
speaker notes to the text pages; `--slides-only` prints one slide per page as before, with
`--steps` a page per step. The PDF is printed by a headless Chromium through uv and
Playwright; without them, open the exported file with `?pairs` or `?print-pdf` after its name
and print.

![The PDF's pages: the cover pair, then a slide and its text](../screenshots/pdf-pairs.png)

Exporting is quick: on this machine the snapshot of any of the presentations below took about a
tenth of a second, and a PDF about one second, most of it starting Chromium and laying out
the pages. Measured on 2026-11-29, the median of three runs:

| Presentation | Snapshot | PDF (pairs) | PDF (slides only) |
| --- | --- | --- | --- |
| Bitforce, 5 slides with YouTube videos | 0.10 s, 0.34 MB (0.14 s and 0.40 MB with the posters fetched) | 0.83 s, 12 pages | 0.81 s, 5 pages |
| Examples, 16 slides with code and maths | 0.08 s, 1.9 MB | 0.98 s, 34 pages | 1.05 s, 16 pages |
| 60 slides, each with a 1280×720 picture (3.3 MB in all) | 0.10 s, 4.7 MB | 1.36 s, 122 pages | 1.32 s, 60 pages |

Any exported file opens as one page for printing, every slide with its slide notes, with `?page`
after its name.
