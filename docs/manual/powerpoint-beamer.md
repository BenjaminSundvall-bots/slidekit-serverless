# PowerPoint, Google Slides and Beamer

Part of [the manual](README.md).

*The page in the browser does not convert yet: there is no Import presentation… for these files and no PowerPoint or Beamer in its Export. The commands below work on a library that is a folder on a computer (a clone of the library's repository), written since 2026-12-26 as `./convert DIR import FILE` and `./convert DIR export NAME --pptx | --beamer`.*

```
./slide export robots-2027 --pptx      presentations/robots-2027/exports/robots-2027.pptx, and robots-2027.pptx.txt beside it
./slide export robots-2027 --beamer    robots-2027.tex there, its pictures in robots-2027-files/, and robots-2027.tex.txt
./slide import "Robot fights.pptx"     a new presentation in the library, in the file's own look (also a Beamer .tex); --as names it
./slide import "Robot fights.pptx" --plain   the same, in the library's usual theme instead (--theme, the default now, is still taken)
```

In the pages, **Export…** (the editor's File menu and Export button, Ctrl+Alt+E; on the library page
the bar of a selected presentation and its ⋯ menu) has **PowerPoint** and **Beamer** among its formats,
beside the HTML file and the PDFs: the same file as `./slide export`, downloaded by the browser, its
copy kept in `exports/`. Beamer comes as one `<name>-beamer.zip`, a folder `<name>/` when unpacked
with the .tex, its pictures in `<name>-files/` and, when something is shown differently,
`<name>.tex.txt`. Search the menus still finds the old name, Download as PowerPoint, at Export….
PowerPoint's notes under each slide hold its speaker notes and then its slide notes, after a line
"Slide notes". A PowerPoint or Beamer file is for sharing and editing, so nothing is hidden in it: the
speaker notes are in it (Beamer's as `\note`, which a compiled PDF shows only with notes switched on),
and the parts for the presenter only are ordinary content: a slide marked presenter-only is an
ordinary slide, an event only for the Presenter view an ordinary event, and what only it shows an
ordinary thing; the notice after says so ("Presenter-only parts are ordinary content in the file"), and
the file imported again has them as ordinary content. With PowerPoint or Beamer chosen, the Export
dialog shows two boxes, **Include the speaker notes** (ticked at first) and **Leave out presenter-only
parts** (not ticked), and opens as it was last left, the format too; its one notes box keeps one
meaning, but what it was left at is remembered apart for HTML and PDF (not ticked at first) and for
PowerPoint and Beamer. Where, Shrink and Advanced are the HTML file's and the PDF's, and hide for these
two. On the command line they
are `--no-notes` and `--no-presenter`, apart from each other. Leaving out presenter-only parts takes
out those slides, those events (the event after one comes in its place, with its own delay), and what
only they show, a box or a paragraph (the box kept), and the notice says how many of each. A copy to
hand out is both: `./slide export <name> --pptx --no-notes --no-presenter`. The HTML file and the PDF
are as they were (below).

What comes out editable in PowerPoint: each layout as a slide layout with its placeholders, so the
titles and text sit in placeholders and stay text; lists with their levels, tables, shapes, lines and
their connections, groups (a group inside a group too), freeform shapes, gradients, pictures filling
shapes, shadows and soft edges, equations as PowerPoint's own equations, charts as PowerPoint's own charts (their numbers in a
workbook inside, for Edit Data), a QR code as a picture (sharp squares, its address the alt text; the address shown
under it is not carried over, and the report says so), sections and hidden slides; what
appears on a click appears on that click (PowerPoint's Appear). Pictures, local videos and sounds are
inside the file. The places come from the tool's own drawing of each slide (a browser draws them out
of sight); without a browser they are estimated, and the list says so.

No format holds everything the other does, so **every file comes with a list of what was simplified**,
slide by slide, in plain sentences: `<name>.pptx.txt` or `<name>.tex.txt` beside an export (the
editor shows the same list after the download), and `presentations/<name>/import-report.md` for an
import. An equation PowerPoint has no way to write stays as its TeX text and is named there. A
SmartArt diagram comes in as the shapes PowerPoint drew of it, with their words, in a group (it no
longer lays itself out); a file that keeps no such drawing gives its words as a list.

**Fonts.** An import reads the fonts a file uses and writes them into a theme of the presentation's
own, the original's name first. A font neither installed here nor in the library's `fonts/` folder
is drawn in one with the same letter widths (Carlito for Calibri, Caladea for Cambria, Liberation
for Arial, Times New Roman and Courier New), and the report says so, once per font. All five come
with the tool: Liberation Sans, Serif and Mono, Carlito and Caladea (`app/theme/fonts/`, with their
licences, beside Inter, the generic theme's font), so a theme that names them draws in them on any computer, offline, in the editor, when
presenting, in thumbnails and in an exported file, with nothing to install; a library's own font of
the same name wins. Carlito and Caladea cover the Latin letters of Western, Central and Northern
Europe (Swedish too), not Greek, Cyrillic or Vietnamese. When a file uses fonts that are not
here and that Google Fonts has (by the list of its families that comes with the tool: nothing is
sent to find out), the import asks once: "This file uses X and Y; get them from Google Fonts?", with
Get and Not now. Not now keeps the look-alikes; Get fetches them and shows their size before anything
is kept. A font Google Fonts does not have (Calibri, Aptos …) is named with its look-alike and not
offered. On the command line the fonts are a printed line and nothing is fetched; `./slide import
--get-fonts` fetches those Google Fonts has. A PowerPoint
export names its fonts and puts the ones PowerPoint does not come with inside the file, as PowerPoint
embeds fonts, where it has a TrueType file of them (the library's `.ttf`, `.otf` with TrueType
outlines or `.woff`, else this computer's installed copy; the tool's own fonts are WOFF2, which it
cannot unpack, so they go in from an installed copy, except Inter, the generic theme's font, which
the tool has as WOFF and so always goes in) and the font's licence allows it; the list says
which went in and why any did not (a Restricted licence, PostScript outlines, WOFF2 only). Tried in
LibreOffice only. An import names the fonts a file carries inside it but does not take them out. A
Beamer export loads pdflatex's standard package for a font when there is one.

**Google Slides** goes through a PowerPoint file both ways: upload the .pptx to Google Drive and open
it with Google Slides; to bring slides in, File → Download → Microsoft PowerPoint (.pptx) there, then
`./slide import`. An old .ppt, a Keynote or a LibreOffice file is saved as .pptx first; `./slide import`
says so for those.

**Beamer**: the .tex is for pdflatex and needs only the packages of TeX Live's usual collections (beamer,
amsmath, amssymb, tikz, listings; T1 fonts from cm-super); a theme font whose package is in TeX Live's
fonts-extra (Calibri's Carlito, Cambria's Caladea, Georgia's Gelasio, Inter, Fira Sans, Roboto, Inconsolata) is used where it is
installed, and Beamer's own font is drawn where not. Run `pdflatex robots-2027.tex` twice in that folder: the first run finds where things placed
by hand on a title or section slide go and which slides hold more text than their page, the second puts
those things there and makes that text smaller until it fits (with `bibtex robots-2027` between the runs when the presentation
has a References slide). Videos and sounds are links there; a video with a poster is that picture,
linking to it. A slide's heading is its `\frametitle`; a slide with no visible heading has none, and its
name (Rename…), if it has one, is only in the PDF's bookmarks (the outline a PDF reader shows beside
the pages), under its section; imported again, that bookmark is the slide's name.

In the pages, **Import presentation…** on the library page, beside New presentation… on the Presentations
tab, does the same as `./slide import` (an import makes a new presentation, so it is where presentations
are made; the editor's Search the menus finds Open…, which goes there, by "Import"): choose
the .pptx or .tex, and it is written straight into the open library as one version; then what was
simplified is listed, with Open it to go to the new presentation. A Beamer file's pictures are files of
their own: **Choose files…** takes the .tex together with them (Ctrl or Cmd chooses several), and
**Choose a folder…** takes the folder that holds them all (pictures in its sub-folders, as
`\graphicspath{{figures/}}` names them, too). They are put beside the .tex as `./slide import` finds them;
a .tex chosen alone is imported with each missing picture's name in its place, and the answer names the
files that did not come and says how to bring them. All the files together are at most 256 MB.

A PowerPoint file keeps its own look: the theme of the presentation's own, named after it, carries its
colours and text sizes as well as its fonts, and each of its layouts the slides use becomes a layout of
the library with its placeholders' places; the presentation uses them, and they are changed as any other
(View → Edit the theme); when the file has sections, they show the section bar as the library's do. What
the slide master draws on every slide (a logo, a band, a line of words) is put on each slide behind its
own things, named **From the slide master** in the Layers list. A picture each slide holds itself, even
at the same place on every slide, stays on each slide in either kind of import. With
`--plain` (in the pages: tick **Use this library's usual theme instead of the file's own look** before
choosing the file) it comes in plain instead: the library's generic theme (or the theme of its own that
holds its fonts, above) and the library's layouts, without the master's things, and the report says so.
A Beamer file always comes in plain.

**Use the presentation's theme.** A slide imported in its file's own look keeps that look where it goes.
To reuse it in a talk of your own, put it there and choose **Slide → Use the presentation's theme** (or
right-click the slide): its own background, its words' own colours and text sizes, and what the file's
master put on it are taken away, so that it takes that presentation's theme; words, pictures, places,
shapes, tables, notes and events stay, and Ctrl+Z takes it back. **Tools → Use the presentation's theme
on every slide…** (also under the tiles of the Themes panel) does it to every slide of the presentation
after saying how many slides change; one Ctrl+Z takes it all back. A presentation still in the theme
made from the imported file goes on looking like the file: the question says so, and the Themes panel
opens after, to choose another.

<!-- untried: remove this line once Benjamin has opened the files in PowerPoint -->
**Tried so far:** the PowerPoint files were opened and checked with LibreOffice, not in PowerPoint
itself. The Beamer exports were compiled with pdflatex (pdfTeX 1.40.29, TeX Live 2026, without its
fonts-extra): the pitch and the tutorial with and without a browser, notes and presenter notes, every
sample the checks build at 16:9, 4:3, 16:10 and A4 in every font with a package, and three Beamer files
imported and exported again; all compile, and `beamer-compile-check` compiles one each time the checks
run. xelatex and lualatex were not tried: the export is for pdflatex.
