# Trying 0.4

What is new in 0.4, and where to click to see it.

## Start on a throwaway library

The three variables keep your own library, settings and data out of it; everything goes under `/tmp/try-0.4`.

```
cd ~/ailab-tools/slide-tool-wt/v04
export SLIDE_DECK_HOME=/tmp/try-0.4/library SLIDE_DECK_CONFIG_DIR=/tmp/try-0.4/config SLIDE_DECK_DATA_DIR=/tmp/try-0.4/data
./slide library init /tmp/try-0.4/library
./run --port 8790
```

The browser opens `http://127.0.0.1:8790/` (the address is also printed). The library is empty: **Start
with the examples** on that page copies the pitch and the tutorial in, which is useful for the exports.
For `./slide` commands, open a second terminal, `cd` there and paste the `export` line again first.

One sample below is made by a command (a PowerPoint file with SmartArt, charts, sound and click effects):

```
python3 -B -c "import sys; sys.path.insert(0, 'tests'); import pptx_samples as s; s.things('/tmp/try-0.4/Things.pptx')"
```

Afterwards: Ctrl+C in the first terminal, then `rm -rf /tmp/try-0.4`.

## Bringing slides in

1. **A PowerPoint file from the library page.** On the Presentations tab, **Import presentation…** beside
   New presentation… (the New presentation dialog and the editor's File menu have no import any more; on a
   narrow window the button says Import…) → Choose files… → `tests/convert/PowerPoint lecture.pptx`. You see
   "Imported PowerPoint lecture.pptx", "8 slides as the presentation powerpoint-lecture" and a list of what
   was simplified; Open it goes to the editor. The same list is in `presentations/powerpoint-lecture/import-report.md`.
2. **Fonts and their stand-ins.** That list names Calibri with Carlito, its stand-in of the same widths,
   which comes with the tool: the list says "comes with the tool, stands in for it on every computer", and
   the text keeps its widths with nothing installed. The same for Cambria (Caladea) and for a file in
   Arial, Times New Roman or Courier New (or Helvetica, Times, Courier): Liberation Sans, Serif or Mono.
   Type "Smörgåsbord, Łódź, Žižkov" in a Calibri text: every letter is drawn in Carlito.
3. **A Beamer file, and the old place.** In the editor, Search the menus (Alt+/) for `Import`: it finds
   Open…, saying "Import presentation… is on the library page it opens"; choose it. There, Import
   presentation… → Choose a folder… → `tests/convert/beamer-lecture/` (the browser asks once whether to upload its files). Its two
   pictures, in `figures/`, are on their slides. Choose files… with `lecture.tex` alone instead: the answer
   says "These files it uses did not come with it: step-response, block-diagram." and how to bring them
   (the .tex chosen together with them, or the folder). The command line finds them beside the file:
   `./slide import tests/convert/beamer-lecture/lecture.tex --as lecture-cli`.
4. **The file's own look, the default.** The same dialog (Import presentation…), Choose files… → `tests/convert/Company
   template.pptx`, leaving **Use this library's usual theme instead of the file's own look** unticked.
   The list ends with the library's new theme `company-template` and its layouts; View → Edit the theme
   changes them. The logo and band on the file's master are on each slide, behind its own things, named
   "From the slide master" in Arrange → Layers. Import it again with the box ticked: the presentation is
   in the library's usual theme, without the logo and band, and the list says so.
5. **The command line.** `./slide import "tests/convert/Old 4x3.pptx"` makes a 4:3 presentation in its
   own theme; `--plain` makes it in the library's usual theme (`--theme` is still taken: it is the default
   now). `./slide import --help` says the rest.
6. **Use the presentation's theme.** Start with the examples, open the tutorial, Slide → Slides from the
   library… and add a slide of `company-template` from item 4: it keeps the company's colours and logo
   (a slide shown in both presentations changes in both; a copy of it only here).
   Slide → Use the presentation's theme (or right-click the slide): its own colours, text sizes,
   background and the master's logo and band go, and it looks like the tutorial's other slides; Ctrl+Z
   brings them back. In the company-template presentation itself, Tools → Use the presentation's theme on
   every slide… says how many slides change and that its theme was made from the file; Change N slides,
   then choose Generic light in the Themes panel that opens. One Ctrl+Z takes the slides back.

## Sending slides out

7. **PowerPoint and Beamer in Export.** In the editor, File → Export… (there is no Download as PowerPoint…
   any more; Search the menus, Alt+/, finds Export… by that name). In **As**, choose **PowerPoint**: Where,
   Shrink and Advanced go, a line says the file hides nothing, and two boxes show, **Include the speaker
   notes** (ticked) and **Leave out presenter-only parts** (not ticked); click **Export**. A notice
   "Downloaded <name>.pptx" lists what shows differently and says "The file holds your speaker notes." Do it
   again with the first box unticked and the second ticked (a copy to hand out): the notice says "The
   speaker notes are not in the file. Presenter-only parts are left out." Open the dialog again: PowerPoint
   is chosen and it remembers both boxes; choose the HTML file in As and the notes box is HTML's own choice
   (not ticked at first). On the library page: click a presentation's card, then Export… in the bar (the
   same dialog, as you left it). Choose **Beamer** there: `<name>-beamer.zip` downloads, a folder `<name>/`
   with `<name>.tex`, its pictures in `<name>-files/` and `<name>.tex.txt`; the notice says so.
8. **From the command line** (after Start with the examples). `./slide export tutorial --pptx` (speaker notes in, slide notes after a line
   "Slide notes", presenter-only parts as ordinary content), `./slide export tutorial --pptx --no-notes`
   (the notes out), `./slide export tutorial --pptx --no-presenter` (presenter-only parts out, the notes
   in), `./slide export tutorial --pptx --no-notes --no-presenter` (a copy to hand out) and
   `./slide export tutorial --beamer` (the speaker notes as `\note`; `--no-notes` and `--no-presenter` work
   the same). `./slide export --help` says a copy to hand out is both. Each writes a `.txt` beside the file
   with what was simplified. In the Beamer folder, `pdflatex tutorial.tex` twice makes the PDF (35 pages;
   compiled so with TeX Live 2026); put it beside the tool's own Read view to compare.
9. **Open the files in real PowerPoint and Google Slides** (upload the .pptx to Drive, open it with
   Google Slides). Benjamin has opened exported files in PowerPoint and they look right at a first look (2026-12-09); nothing
   has been checked in depth, and Google Slides has not opened one. Look at: the title slide's colours, footer and
   logo; tables (the theme's look, no black grid); equations (double-click one: is it editable?); click
   steps (Animations pane: Appear on each click); speaker notes; fonts (Segoe UI and other names
   PowerPoint lacks are listed in the notice); a chart's Edit Data; comments.
10. **Side by side.** `python3 -B scripts/compare-shots.py /tmp/try-0.4/compare` draws our slides beside
   the PowerPoint file as LibreOffice draws it, and imports the other way; open
   `/tmp/try-0.4/compare/index.html`. It needs soffice, pdftoppm and ImageMagick, and uses its own scratch library.

## Events (was Build order)

11. **A worked example, about two minutes.** In any presentation, Ctrl+M for a new slide; type a title
    "Three steps" and three bullets First, Second, Third. Then Ctrl+M once more, so there is a slide after it.
    - Go back to "Three steps" and click **Events** on the rail at the right.
    - Click the list on the slide; in the panel click **Each item on its own click**. Three rows appear,
      "On a click: Show “First”" and so on, with click numbers beside the things on the slide.
    - Click row 2 to select it, then its **On a click** → **After the last one…** → `1s` → OK. The row reads
      "After the last one, 1s": Second follows First by itself.
    - **+ Add an event** → **Highlight** → click the title. **+ Add an event** → **Hide** → click First.
    - Select row 1, click its **Show “First”** → **Grow** (the effect).
    - Click a row: the slide shows how it stands after that row. Esc takes it off.
    - **+ Add an event** → **Go to a slide…** → OK (next). Select that row, then **On a click** →
      **After a time on the slide…** → `20s`. The row reads "20s after the slide opens".
    - Present (F5) and press → four times: First grows in, Second follows a second later, Third, the title
      lights up, First goes. Wait 20 seconds and the talk moves on by itself.
    - **A thing's own sequence.** Back in the editor, Insert → Text box twice: "Answer A" and "Answer B",
      and a third, "Press me". **+ Add an event** → **Show** → click Answer A; on that row **On a click** →
      **When a thing is clicked…** → click Press me. Do the same for Answer B. The two rows read
      "When “Press me” is clicked", have no number and sit under "Started by a thing on the slide, apart
      from the clicks". Present, press → once (First), click Press me (Answer A comes, nothing else), click
      it again (Answer B), then → goes on with Second where the clicks were; ← twice takes Second, then First
      and both answers away, and Press me starts again at Answer A. The trigger **When the pointer is
      over…** works the same with the pointer (a tap on a touch screen). With the Presenter view (Present
      with presenter view), a click on Press me in the audience's window shows the answer in the Presenter
      view too, and a click on it in the Presenter view's slide shows it to the audience; there the pointer
      passing over a thing does nothing, and a click on it does its next event, even one written as the
      pointer over it.
12. **Cues in the speaker notes.** Under the slide, type `Intro. [step] First. [step] Third. [step auto] Title.`
    In the Presenter view press T for the Teleprompter: `[step]` shows a quiet "▸ click" cue, `[step auto]` a
    filled "⚡ auto" chip, and that click is done for you as the text scrolls past it.
    Click in the speaker notes between two words, then in the Events panel a row's trigger menu → **At a cue in
    the speaker notes**: a "⚡ auto" chip comes where the text cursor was. On another slide, without clicking in
    its notes first, the same puts it at the end of the notes.
13. **Stamped SOON:** in a row's trigger menu, If time allows and From the audience's phones; in the +
    menu, Next code lines, Next data in a chart and Choose where the talk goes.
14. **Imported clicks.** Import `/tmp/try-0.4/Things.pptx`; its slide 5 has PowerPoint's click effects as events.
    A PowerPoint file with a trigger (Animations → Trigger → On Click of a shape) comes in as that shape's own
    events, "When “…” is clicked", apart from the clicks; an Export… as PowerPoint writes them back as a trigger.
    Every emphasis effect (Pulse, Spin, Teeter, a colour change…) comes in as Highlight, and the import report
    says so in one line for the whole file. Make an event "Only in the Presenter view" (an action's menu →
    Only in the Presenter view; the line reads `click if presenter: …`). File → Export…, As PowerPoint →
    Export: the event is an ordinary click in the file, what it shows ordinary content, and the notice says
    "Presenter-only parts are ordinary content in the file…". Again with **Leave out presenter-only parts**
    ticked: the event and what only it shows are gone, the click after it comes on its place, and the notice
    says how many of each were left out ("…: 1 box, 1 event."). `./slide export <name> --beamer` and
    `--beamer --no-presenter` do the same in Beamer.

## Audio, charts, slide sizes, text direction

15. **Audio.** Insert → Audio… → a sound file of your own (or drop one on the slide). A player sits on
    the slide and plays when presenting; exports carry the sound. (The samples' sounds are silent stubs.)
16. **Charts.** Insert → Chart…: the "Insert a chart" dialog has Bars side by side, Bars stacked, Lines or
    Pie, a title, two axis labels and a grid of numbers (Add a row, Add a series); Insert chart. A second
    click on the chart, or Format → Chart → Chart data…, opens the numbers again. It goes to PowerPoint as
    PowerPoint's own chart.
17. **Slide size.** File → Slide size… → Standard (4:3) → Use this size. The slides become 960 × 720;
    the same dialog puts it back to Widescreen (16:9). `Old 4x3.pptx` comes in at 4:3.
18. **Text direction and columns.** Select a text box placed by hand, then Format → Text direction →
    Turned up (read from bottom to top), and Format → Columns in the box → Two columns.

## Shapes

19. **Formatted words in a shape.** Insert → Shape → Rectangle, drag it on the slide, press Enter and type
    "Hello world". Select "world" and press Ctrl+B: a shape's words start bold, so it turns plain. The bar
    over the words has Bold, Italic, Underline, Strikethrough, Colour and Link.
20. **A group in a group.** Draw an ellipse and a triangle too. Click the rectangle, Shift+click the
    ellipse, Arrange → Group. Then click that group, Shift+click the triangle, Arrange → Group again.
21. **Gradient, shadow, soft edges.** Select the rectangle; in the row of tools: Gradient → Corner to
    corner, Shadow → Soft, below, Soft edges → 4 px (also Format → Shape). For a picture as the fill, select the ellipse, then Fill →
    Picture… → a picture of your own: it covers the shape, cut to its outline.
22. **A freeform shape.** Insert → Line or arrow → Freeform shape (click its corners). Click four corners
    and press Enter (or click the first corner again).
23. **SmartArt.** In the imported Things, slide 4: the SmartArt is the shapes PowerPoint drew of it
    ("Plan", "Do") in a group; the list says it no longer lays itself out.

Download the slide as PowerPoint and import that file back: the words' looks, the nested groups, the
gradient, shadow, soft edges and picture fill, the chart and the comments (32 below) come back.

## Text and tables

24. **A picture's own corners.** Select a picture (PowerPoint lecture has some); in the row, Corners → 30 px.
25. **A table.** Click a cell of the table in Things (slide 1); in the row, **Table look** switches between
    the theme's look and plain lines, and **Border sides** sets borders per side (All, Outside, Top …).
26. **Spacing and indents.** Select a text, then Format → Line and paragraph spacing → Line spacing: 1.5;
    the same menu has Space before, Space after and Indent (First line, Hanging, Whole paragraph).
27. **A list's own marks.** Select a list; in the row, **Bullet and number style** → ★ Star (or Dash,
    Square, Arrow, Tick, None). A numbered list offers letters, roman numbers and its first number.
28. **Shrink to fit.** Select a text box placed by hand; in the row, its size (Fit text) → Shrink text to fit.
    A title imported from PowerPoint (Import → `tests/convert/Fitted text.pptx`, slide 3) is shrunk to fit its
    place already; select it: its size says Shrink, and As set gives it back its full size, running over.
29. **Titled blocks.** Select a text box, then Format → Titled block → Block, Alert block or Example
    block. The imported `lecture.tex` has Beamer's blocks.
30. **Contents and the section bar.** Import `tests/convert/beamer-sections/sections.tex`: slide 2 is a
    contents list made from the sections, and the section bar runs across the top. Insert → Contents and
    cross references → Contents makes one; Format → Mark this slide's section lights the current one.
31. **Cross references.** In that presentation, Insert → Contents and cross references → Cross
    reference → 5 · The site → Its number: "See slide 5". Move slides and the number follows.
32. **Comments to and from PowerPoint.** Insert → Comment, type it, then Comment. File → Export…, As PowerPoint:
    the comment is a PowerPoint comment; importing the file brings it back.
33. **Typing in a table.** Insert → Table (3 × 3). Click a cell, click it again, type `Mass`, then
    **Shift+Enter** `kg` (a second line), **Enter** `grams too` (a second paragraph). **Tab** goes to the
    next cell with its words chosen, **Shift+Tab** back; **Tab** in the last cell adds a row. **↓** from a
    cell's last line goes to the cell below, **→** at a cell's end to the next; at the table's edges they
    stay. **Backspace** at the start of a cell never joins it to the one before. In the row: **Centre**
    centres that cell, **Bullets** makes its paragraphs points (**Alt+Shift+→** a level in, **Alt+Shift+←**
    out; Bullets again turns them back), **A+** sizes all its words. **Ctrl+A** chooses the cell's words, a
    second **Ctrl+A** all the cells. In a spreadsheet, copy 2 × 3 cells; click a table's last column,
    click again and **Ctrl+V**: the cells fill from there, a column and a row added, and one **Ctrl+Z**
    takes it all back. Click a cell twice and press **Esc** without typing: no change to undo.

## Fonts

34. **A font of the library's own.** Put a font file in the library's `fonts/` folder, for example one
    no computer has installed:
    ```
    mkdir -p /tmp/try-0.4/library/fonts
    cp vendor/katex/dist/fonts/KaTeX_Main-Regular.ttf /tmp/try-0.4/library/fonts/
    ```
    Reload the editor on powerpoint-lecture, then View → Edit the theme → Advanced → Fonts by name →
    Sans-serif: `KaTeX_Main, sans-serif`. The slides redraw in it at once. `./slide validate` warns about
    a file in `fonts/` that is not a font.
35. **A font inside a PowerPoint file: to be tried in real PowerPoint.** After 34, File → Export…, As
    PowerPoint. The notice says "The font KaTeX_Main … is put inside the file as PowerPoint embeds fonts"
    (only its regular face). Open the file in PowerPoint on a computer that does not have KaTeX_Main
    (Windows or macOS): the text should be drawn in it, not in a stand-in; File → Info (or Options → Save)
    should list it as embedded, no "repair" question should come, and saving from PowerPoint should keep
    it. LibreOffice draws it; PowerPoint has never opened such a file. Also try a talk in Liberation Sans
    (an import of an Arial file uses it): inside from this computer's own copy when one is installed. A
    talk in the generic theme (the pitch) carries Inter the same way, from the tool's own copy (40).
36. **A font from Google Fonts, only when asked.** In the second terminal (the `export` line pasted):
    ```
    ./slide fonts get "Open Sans"
    ```
    It prints the name, the styles, the size and "open licence (Google Fonts)" with the licence page's
    address, then asks "Keep it? [y/N]". Press Enter: "Nothing was kept.", and `ls /tmp/try-0.4/library/fonts
    /tmp/try-0.4/config/fonts` shows no Open Sans. Run it again and answer `y`: four `OpenSans-*.woff2` files
    in both folders, and the library's history has a version "fonts: Open Sans from Google Fonts". Run it a
    third time: "already in your fonts folder, so nothing is fetched". With the network off, the answer is one
    sentence: "Google Fonts could not be reached (no network?): nothing was fetched." Then in the theme
    editor, Fonts by name → Sans-serif: `Open Sans, sans-serif`: the slides draw in it. A second library
    (`./slide library init /tmp/try-0.4/other`) that names Open Sans in a theme gets the files copied into its
    `fonts/` from your fonts folder when the theme is saved.
37. **The Fonts window.** On the library page, click **Fonts…** (beside Themes). Four headings: In this
    presentation or library, Yours (your fonts folder), Shipped with the tool, Installed on this computer;
    each font draws "The quick brown fox…" in itself, and scrolling the long installed list stays smooth.
    Type `Lato` in "Get a font from Google Fonts" (nothing is sent while typing), click **Add**: a question
    names Lato, its styles, its size and "open licence (Google Fonts)" with a link to its licence. Cancel
    keeps nothing; Add again and **Keep it** puts it under the first heading and under Yours. Click
    **Remove** on Lato in the first heading: the question says whether a theme or slide still uses it;
    Remove takes it out of the library (the history keeps it; Yours still has it). Esc closes the window
    and nothing else. In the editor the same window opens from a selected text's font list (the row's
    font box → **More fonts…**, item 46) and from View → Edit the theme → Advanced → Fonts by
    name → **More fonts…**; with Preferences → Size of bars and panels at 125 % it is drawn larger too.
38. **An import whose fonts Google Fonts has.** Make a file in Lato and Calibri:
    ```
    python3 -B -c "import sys; sys.path.insert(0, 'tests'); import pptx_samples as s; s.lettered('/tmp/try-0.4/Lato.pptx', fonts=('Lato', 'Calibri'))"
    ```
    (Remove Lato from both headings of the Fonts window first if 37 kept it.) On the library page, Import presentation… → Lato.pptx.
    One question: "This file uses Lato; get it from Google Fonts?", naming its licence, and saying Google
    Fonts does not have Calibri and Carlito stands in for it. **Not now**: nothing is fetched, the import
    goes on as before. Import it again and choose **Get**: the size is shown and **Keep it** keeps Lato;
    the slides' headings draw in it.
39. **The same on the command line.**
    ```
    ./slide import /tmp/try-0.4/Lato.pptx --as lato-cli
    ./slide import /tmp/try-0.4/Lato.pptx --as lato-get --get-fonts
    ```
    The first prints "fonts not available here: Lato (the theme font stands in), Calibri (Carlito stands
    in). Google Fonts does not have Calibri. Google Fonts has Lato …; nothing was fetched: import with
    --get-fonts …" and fetches nothing (when Lato is not already kept); the second says "got Lato from
    Google Fonts" with its size and licence.
40. **Inter, the default font.** Open the pitch (its theme extends the generic one) on a computer without
    Inter installed: the slides are drawn in Inter, the same as on any other computer; Download as one HTML file and open it
    with the network off: still Inter. Fonts… lists Inter under Shipped with the tool. Export… as PowerPoint:
    the notice says "The font Inter … is put inside the file as PowerPoint embeds fonts" (all four faces);
    open it in PowerPoint on a computer without Inter: the text should be in Inter, as in 35.

## Text styles

41. **Pick a style.** In powerpoint-lecture, click a text box once (Selected). The row's first control,
    **Text style**, is a box with the style's name in it: Normal text. Click it: the box stays pressed
    while its list is open, and each of the eight is drawn as the slide draws it (Title large, Heading in
    the headings' font, Quote in italics if the theme has it so), Normal text ticked. Esc, a click
    elsewhere or the box again closes the list, and the box is no longer pressed. Click it → **Subtitle**: every paragraph of the box is a Subtitle,
    in the theme's muted colour; their own sizes and colours are gone, while bold, italic, links and
    maths in them stay. **Ctrl+Z** once brings back all of it. The same list is in Format → Text style
    and in the right-click menu (Text → Text style). Tools → Search the menus (**Alt+/**), type
    `Heading 1`: it finds Text style.
42. **While typing.** Click the box again (Editing), put the cursor in its second paragraph, Text style →
    **Heading**: only that paragraph becomes a heading, and the box says Heading. Select across a heading and a paragraph: the box
    says **Several**. At 1280 px wide the row folds Box and Arrange (each to its icon and ▾) for a text or
    a heading, and Size too for a text box; from 1366 px a text box's Size (Fit text) is open, from 1700 px its Box; never the list levels nor the two boxes; typing in a table's cell it folds Rows & columns and
    Cells to their icons. Click a list: Text style is not in its row (a list's points are Normal text, and the row keeps its room for the list's levels).
    Click a table cell twice: Text style is not offered there (a cell follows the table's look).
43. **Change a style for the whole presentation.** View → Edit the theme (or Tools → Edit the theme). Below Text, **Text styles**
    lists the eight: Normal text, Title, Subtitle, Heading, Subheading, Small heading, Quote, Caption.
    Open **Heading**, set Colour → Accent and Bold off: every heading of every slide changes at once; the
    one you made in 42 too. Save, and theme.json has `"styles": {"heading": {...}}`; its theme.css is
    unchanged. An older theme without Text styles draws as before, and the Text sliders still set the
    sizes of Normal text and the headings.
44. **What wins.** On a slide with a heading, select it and set its colour by hand (row → Colour → red):
    red wins over the Heading style; take the colour off (row → Text colour → Default) and the style's
    colour is back. Highest first: the element's own formatting, its text style, the theme, the tool's
    defaults (docs/TEXT-AND-LAYOUT.md 8).
45. **Styles through import and export.** Import `tests/convert/beamer-sections/sections.tex`: the
    figure's caption ("The meadow, with the ten quadrats marked.") is a Caption; a frame's
    `\framesubtitle` comes in as Subtitle (italics before) and a quote environment as Quote.
    `./slide export <name> --beamer` writes a frame's first Subtitle as its `\framesubtitle` and a Quote
    as a quote environment. Import a PowerPoint file with a title slide (`tests/convert/Company
    template.pptx`, or one of your own): the words in its subtitle placeholder are a Subtitle; a text box drawn exactly as the master's title (same size, font, colour and weight)
    becomes a Heading, and the import report says so. On an imported slide, Slide → Use the
    presentation's theme leaves those to their style.
46. **A font of its own, from one list.** In powerpoint-lecture, click a text box once (Selected). In the
    row, just after Text style, the font box says the font the text is drawn in. Click it: a menu like
    every other menu (the same corners, shadow and hover), the box pressed while it is open, in headed
    groups: THE THEME'S (Body text, Headings, Serif, Monospace, each with its family at the right), then
    IN THIS PRESENTATION, THE LIBRARY'S, YOURS and SHIPPED WITH THE TOOL (Carlito, Caladea, Inter,
    Liberation Sans, Serif and Mono), each name written in itself, the current one ticked, then **More
    fonts…**; ↑ ↓, Home, End and Enter move and choose, Esc closes; nothing is stamped SOON. Click
    **Carlito**: the whole box is drawn in it, the box says Carlito, and the file has
    `style="font-family:'Carlito'"` on it. **Ctrl+Z** once takes it off. Click the box again (Editing),
    select one word, font box → **Caladea**: only that word changes (a `<span>`); Ctrl+A, and the box says
    **Several**; Format → Clear formatting takes it off. Format → Colour and font → **Font** opens the
    same list. With a word selected, the small floating toolbar starts with **Aa**: it opens the same
    list (Alt+F10 reaches it from the keyboard, Enter opens it, Esc closes it). Click a table's cell
    twice, then the font box → Liberation Serif: that cell's words; Clear formatting takes it off.
    Pick a text style (Text style → Heading) for a paragraph with a font of its own: the font goes too.
    **A font of this computer**: font box → More fonts… → under Installed on this computer, **Use** on
    one (DejaVu Sans, say): the window closes, the text is in it and the library's `fonts/` has its
    files (the history says "font for a slide's text"); one whose licence forbids copying is said so
    and not copied. **The theme's**: View → Edit the theme (a theme of the library's) → Text →
    **Choose a font…** → **Body text…**: the same list without the theme's own four; Carlito sets the
    body text's font by name (Advanced → Fonts by name shows it, and Body text in now offers it).
    Export the presentation as PowerPoint: the words in Carlito are in Carlito there too.

## Not yet, or not verified

- Exported PowerPoint files have been opened in PowerPoint and look right at a first look; they are not yet
  checked in depth there, and not at all in Google Slides. The checks draw them with LibreOffice.
- Beamer exports are compiled with pdflatex only (pdfTeX 1.40.29 of TeX Live 2026, without fonts-extra; see
  DECISIONS 2026-12-09); xelatex and lualatex were not tried, and the fonts of fonts-extra not drawn.
- A PowerPoint file carries the fonts PowerPoint lacks inside it (35), tried with LibreOffice only.
- The layout panel's preview shows a shape without its picture fill.
- A font of its own (46) goes to PowerPoint and back; a Beamer export draws it in the theme's font (Beamer
  carries no run's own font, as before). In a shape, the font is the whole shape's words', not some of them.
- Part 3 of Events (If time allows, Next code lines, Next data in a chart, branching) waits for 0.5.
