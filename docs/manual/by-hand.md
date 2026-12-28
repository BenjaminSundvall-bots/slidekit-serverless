# By hand, start to finish

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

```
./install                 once: fetches reveal.js and KaTeX into vendor/ (safe to repeat)
./slide new robots-2027   makes presentations/robots-2027/ and a title slide, slides/robots-2027/<its id>/
                          (a name with a slash, ./slide new robots/gripper, makes a slide instead)
./run                     opens the library page in the browser; click the talk
```

A slide is a few lines of plain HTML, just the slide's content, in its `slide.html`. Each thing on it
(a text, a picture, a table, a shape) is a `<div class="el el-…">` holding what it shows:

```html
<section id="quiet-otter">
  <div class="el el-text"><h2>Why robots fight</h2></div>
  <div class="el el-text">
    <ul>
      <li>One idea per slide</li>
      <li>A second one, if it must</li>
    </ul>
  </div>
  <aside class="notes">What I want to say here. Only I see this, in the speaker view.</aside>
</section>
```

To add a slide by hand, make a folder in `slides/` or in a folder of it (a topic), put such a
`slide.html` in it, and name the slide's id in the presentation's outline. A `slide.html` without an
id gets one written into it the next time the library is read, and `./slide new` makes the
folder with a fresh id in one step. A presentation file reads like this:

```json
{
  "title": "Robots that fight",
  "meta": {
    "author": "Benjamin Sundvall",
    "date": "auto",
    "event": "LiU Robotics Day"
  },
  "theme": {
    "name": "liu",
    "colour": "blue"
  },
  "outline": [
    {"slide": "bold-falcon"},
    {"section": "Why", "items": [
      {"slide": "quiet-otter"},
      {"slide": "brisk-anvil", "hidden": true}
    ]},
    {"section": "Results", "items": [
      {"slide": "sunny-harp", "transition": "fade"},
      {"section": "Details", "items": [
        {"slide": "steady-comet"}
      ]}
    ]}
  ]
}
```

The order of the outline is the order of the presentation; reordering is moving a line. An item is a
slide reference or a section, and a section has items of its own, so sections can hold
sections. On a reference, `"hidden": true` keeps the slide in the outline but out of what is
presented, exported and counted, and `"transition"` gives this slide another transition in
this presentation; both belong to the presentation, so the same slide can be hidden in one presentation and shown in
another. `"transition"` at the top is the presentation's default, `"header": false` takes the
section bar away, `"archived": true` takes the presentation out of the library page's list, and
`"reveal"` passes settings to reveal.js. The tools write the file as shown, one slide per
line with two spaces of indentation, and keep any key they do not know.

A presentation may name the same slide more than once. Each line of the outline is one occurrence:
it has its own place and number, and its own `"hidden"` and `"transition"`, so a slide can be
shown early in a presentation and hidden where it stands again. What belongs to the slide is the one
file's and the same at every place: its content, speaker notes, slide notes and history,
and the one note a reader takes on it. `./slide hide <presentation>/<n>` and `./slide remove
<talk>/<n>` name a place by its number.

A YouTube video from a timestamp is two lines:

```html
<div class="el el-text"><h2>Match 1 (Winners R1) vs. LiPo Checker</h2></div>
<div class="el el-video"><youtube-video src="https://youtu.be/4RzodaTA6g4" start="1:15:26"></youtube-video></div>
```

`poster="still.jpg"` on it (or on a `<video>`) shows a picture of the slide's folder before it plays,
under a play mark; nothing is fetched for it. An import from PowerPoint keeps the still the file holds
for each video this way.

## The command line

Everything the pages do is done to these files, and `./slide` does the same in a terminal.
(The command is `./slide` because `slides/` is the library's folder.)

```
./slide                                         every presentation with its slides
./slide list --library                          every slide by topic (those directly in slides/ first), and which talks show it
./slide new robots/gripper --to robots-2027    make a slide in the topic robots (its folder is its fresh id; "Gripper" its heading, or --title); the talk shows it
./slide new robots/ --layout two-col            a slide nobody shows yet, starting from a layout
./slide add robots-2027 steady-comet --section "Results"     show a slide of the library (by id or by folder)
./slide remove robots-2027/3                    take slide 3 out of the talk; the slide stays in the library
./slide hide robots-2027/3                      hide it in this talk (./slide show brings it back)
./slide refs robots/gripper                     which talks show a slide
./slide copy robots/gripper hardware            a copy: the whole folder, with an id (and folder) of its own
./slide move robots/gripper hardware            another topic; no talk changes
./slide rename steady-comet "The arena"         the slide's name (its words, not its folder); "" goes back to its heading
./slide move-topic robots hardware              rename or move a topic with all its slides
./slide delete robots/gripper                   remove the slide, saying where it was used (refused while talks show it, unless --force)
./slide section robots-2027 add "Method" 3 6    make a section of slides 3 to 6
./slide search swarm robots                     find slides by words, or by id
./slide check [robots-2027] [--browser]         slides and pictures that are missing; with --browser, everything
./slide check --quick | --affected              the tool's own checks: the core ones, or those the changes touch
./slide check --time                            how long the checks ran here: today's runs, and each day of the last week
./slide new robots-2028 --from robots-2027      a new talk (no slash: a presentation) with the same outline: both show the same slides
./slide new robots-2028 --from robots-2027 --copy    a new talk with copies of the slides, in slides/robots-2028/
./slide migrate --dry-run                       a library made before 0.5: what bringing it to format 2.0 would change (a report, the whole diff)
./slide migrate                                 ... and the migration itself, one entry in the history (kept until after Slide as a Page)
                                                (from a checkout of the tool: an installed package cannot migrate)
```

A slide is given to `./slide` by its id or by its folder (`quiet-otter`, or `robots/quiet-otter` when it is
in a topic; the browser version puts new slides directly in `slides/`, the command line into the topic named). `./slide move` and `move-topic`
are a `git mv` of the folder, so the slide's history follows (`git log --follow`), and
nothing else changes: presentations name the slide by id. Moving a folder by hand, in a file manager
or with `git mv`, does exactly the same. A slide's id is what a reader's notes in an exported
file are kept under too, so they follow a moved slide.

**Ids.** An id is an adjective and a noun from two short lists of plain words
(`app/backend/ids.py`: short, unambiguous, inoffensive, and no two that sound alike), about a million
pairs, drawn at random and checked against the library, with a number added only when a pair
is taken many times over. Within one library two slides never get one id. Two libraries that
never met can draw the same pair, and a folder copied by hand carries its original's id; the
tool sees such a **duplicate** when it reads the library: the older slide (by its first commit
in git, or by its file's time without git) keeps the id, so presentations keep pointing at the
original, and the newer one gets a fresh id written into its `slide.html`, with a notice on the
library page and in the editor (and a commit, when git knows the file). It never resolves one
silently. Copy, Duplicate and Insert copy always give the copy a fresh id. An id a presentation names
and the library does not have (a slide deleted by hand, a presentation from another library) shows as
a **Missing slide** in the viewer and the editor; in the editor a search of the library links
that place to a slide again, or takes it out.

**A slide's own files.** Everything a slide uses is in its folder, so copying the folder
copies the slide whole and moving it moves everything. A picture uploaded or pasted in the
editor goes into the slide's folder. A picture, video or anything else copied on one slide and
pasted on another brings its file along: it is copied into the target slide's folder (renamed
`-2` when that folder has another file of the name). On the library page's Slides tab each
slide has **Rename…** (its name, `data-name`; its folder stays its id) and each topic **Rename or move…**
(the topic's folder with all its slides).

## Layouts

A slide that wants another arrangement names a layout as the class of its `<section>`.
`./slide new <topic>/<name> --layout two-col` writes the starting lines. The picture is
`robot.svg` in the slide's own folder.

```html
<section id="lucky-heron" class="two-col">
  <div class="el el-text"><h2>A picture and some words</h2></div>
  <div class="el el-picture"><img src="robot.svg" alt="A small robot"></div>
  <div class="el el-text"><p>The words stand in the column beside it.</p></div>
</section>
```

| Layout | What goes inside |
| --- | --- |
| `title` | `h1`, a `p` under it |
| (none: plain) | `h2`, then `p`, `ul`, `img`, a video, anything |
| `section` | `h2`, optionally a `p`: starts a part of the presentation |
| `two-col` | `h2`, then two things that sit side by side, centred in the height (`two-col top`, or the slide's "Columns from the top" button: both from the top); a picture in one column and words in the other is this layout too |
| `statement` | one large statement in the middle, a `p` or a `blockquote`, and a smaller line under it: a quote and whose words it is, or a closing slide |
| `blank` | nothing: no areas, no title, no placeholders; what is put on it is placed by hand (`style="position:absolute; left:…; top:…"`). Choosing Blank for a slide places its things by hand where they are drawn |

A layout is only a set of areas, and anything goes in any area, so these six are where one starts; the
Layout panel's **Edit layout…** makes a layout of your own from any of them. A picture
that fills the slide is not a layout but the slide's background: the Background panel, or
`data-background-image` on the `<section>`.

`code/`, `maths/` and `steps/` in the same topic show code, maths and
step-by-step lists, and every slide there has speaker notes and slide notes; copy the
file you need, or add it from the library in the editor. `docs/WORKFLOW.md` lists the details.

## Sections

A section is an item of the outline with a title and items of its own. Slides that stand
directly in the outline belong to no section. (Until 2026-12-01 the key was `"chapter"`; that is not read any more.) A section inside a section is written the same
way; the pages show two levels well and deeper ones without breaking.

A presentation with sections shows them in a header at the top of each slide, and the header holds
nothing else: every top-level section's title, the current one in bold with the name of the
inner section the slide is in beside it, and tucked under each a dot per slide, filled for
the slides already shown, coloured for the one on screen, hollow for those to come. It is
one line, 23 px high. A presentation without sections has no header at all, and its slides start
18 px higher. The presentation's title, the date and the slide number are in the footer (see "What a
presentation says about itself"). A click on a title goes to that section's first slide and a click
on a dot to its slide. The title layout leaves the bar out, and
`"header": false` turns it off for a presentation. The bar is also in the exported file (clickable)
and in the PDF. Long presentations stay on one line: a title that does not fit ends in "…", a
section with more than 15 slides shows a thin line that fills up instead of dots, and with
more than 8 sections (or more than 60 slides) only the current section keeps its dots and,
past 8 sections, the others show their number. The overview (O) has one row per top-level
section, and marks in the row where an inner section begins.

![The section bar](../screenshots/header.png)

![The header of a presentation with nine sections](../screenshots/header-long.png)

## What a presentation says about itself

Nothing about a presentation is written in a slide file. The slide's number, the total, the date,
the presentation's title, its author and event, and the section are worked out for the presentation being
shown and drawn around the slide by the theme, which is the presentation's too. So one slide shows
each presentation's own values and each presentation's own look. One place per presentation sets them, `"meta"` in
its presentation file:

```json
"meta": { "title": "Robots that fight", "short_title": "Robots", "author": "Benjamin Sundvall",
          "date": "2027-03-02", "event": "LiU Robotics Day" }
```

Everything is optional. `title` may also stand at the top of the file; `short_title` falls
back to the title; and any other key you add (`"room": "B2"`) becomes a token too. A date
you give stands (the day you hold the presentation). Without one, or with `"auto"`, the presentation's date
is the day its slides were last changed: the latest git commit that touched any slide it
names, today if one has changes not yet committed, and the files' own times where there is
no git.

The footer has three slots, and the theme says what goes in each, with tokens:

| Token | What it becomes |
| --- | --- |
| `{title}` `{short_title}` `{author}` `{date}` `{event}` | the presentation's `meta` (and `{anything}` else it holds) |
| `{n}` `{total}` | the slide's number and the number of slides |
| `{chapter}` `{chapter_n}` `{chapters}` | the section's title, its number, and how many there are |

The LiU theme's footer is the logo at the left, `{short_title}` in the middle and
`{date} · {n}/{total}` at the right; the neutral theme shows `{n} / {total}` at the right. A
theme states this in its CSS (`--deck-footer-left`, `-center`, `-right`; `"logo"` is the
theme's logo), and a presentation replaces single slots in its presentation file:

```json
"footer": { "center": "{event}", "right": "{chapter} · {n}/{total}" }
```

A separator next to an empty value disappears with it. The title, section and closing
layouts keep their own look and show only the logo.

Headers and footers come in three layers, the nearest winning: the theme's default, the
presentation's own text, and (rarely) a slide's own. In the editor, click a footer slot on the
slide: a small panel edits what it says **in this presentation**, with the token chips, and says
where the text comes from now ("The theme's default", "This presentation", "This slide only").
From there, *Reset to the theme's default*, *Use for the theme…* (every presentation in the theme,
written into your library's copy of it), *Own text for this slide…*, or *Hide the footer on this
slide* (a full-page picture, say). A click on the section bar at the top hides it on one slide or
turns it off for the presentation. In a slide's file these are attributes of its `<section>`:

```html
<section id="quiet-otter" data-footer-right="{n}" data-header="none">
```

(`data-footer="none"` leaves the whole footer off that slide; `data-footer-left`, `-center` and
`-right` replace one slot.)

![The footer of the LiU theme](../screenshots/footer.png)

For the rare slide that needs one of these values inside it, give an element `data-meta`
and leave it empty; it is filled for each presentation, also in thumbnails, the exported file and the
PDF, and shows nothing where the presentation has no such value:

```html
<div class="el el-text"><h1 data-meta="title"></h1></div>
<div class="el el-text"><p>Thanks, <span data-meta="event"></span>!</p></div>
```

The title slide that `./slide new <name>` and `./slide new <topic>/<name> --layout title` write takes its title, author,
date and event this way, so one title slide suits every presentation. In the editor such a value is
greyed and cannot be typed over, and the file keeps the empty marker.

## References and citations

A library keeps its references in one plain BibTeX file, `references.bib` at its top, which Zotero,
JabRef or any text editor reads and writes; a presentation may keep a `references.bib` of its own in
its folder, whose entries add to the library's or replace those with the same key. A slide cites a
work by its key and never holds the reference's text, so the same slide cites correctly in every
presentation, each in its own style:

```html
<div class="el el-text"><p>Information has a measure <cite data-ref="shannon1948" data-page="379"></cite>.</p></div>
<div class="el el-picture"><img src="robot.jpg" alt="A robot" data-ref="robot-photo"></div>
<div class="el el-picture"><img src="lab.jpg" alt="The lab" data-credit="Photo: A. Person, CC BY 4.0"></div>
```

In the editor, Insert → Reference… (or Cite in the row while typing) searches the references, and
takes pasted BibTeX, a DOI or a web address: a DOI is looked up at doi.org and a page's title,
authors and date are read from it (both need the internet), shown as BibTeX to check, then added to
`references.bib` and cited. The same work is never added twice (by key and DOI). The citation goes at
the cursor, at the end of the chosen text, or onto a chosen picture as its credit. Hovering a
citation on the slide shows its full reference, with Edit entry.

How references are shown is the presentation's choice, with `library.json`'s `"references"` as the
default for all of them:

```json
"references": { "style": "numeric", "show": "both", "order": "appearance", "title": "References" }
```

`style` is `author-year` (Shannon, 1948), the default, or `numeric` [1]. `show` is where the full
references go: `footnotes` at the foot of the slide that cites them (three, then "+2 more, see
References"), `slide` for a References slide at the end that the tool makes and splits over several
slides when it is long, `both` (the default) or `none`. `order` is that of first citation, or
`alphabetical`. Picture credits stand at the foot of the slide (a theme may put a figure's under it,
with `--deck-credits: "caption"`), Read shows each slide's full references with its text, and an
exported file carries them, so nothing needs the internet there. A key that no `.bib` holds shows as
"(key?)" and `./slide validate` names it.

![A slide that cites three works, with their full references at its foot](../screenshots/references.png)

## Code in a slide

A slide may bring its own code: a live demo, a small widget, a canvas that draws. Write it in the
slide's `slide.html`, last in the `<section>`:

```html
<section id="quiet-otter">
  <div class="el el-text"><h2>A bouncing dot</h2></div>
  <div class="el el-text"><p><canvas width="640" height="360"></canvas></p></div>
  <div class="el el-text"><p><button onclick="restart()">Again</button></p></div>
  <script>
    const slide = document.currentScript.closest("section");   // this script's own slide
    const pen = slide.querySelector("canvas").getContext("2d");
    function restart() { pen.clearRect(0, 0, 640, 360); pen.fillRect(20, 20, 40, 40); }
    restart();
  </script>
</section>
```

- **Where it runs.** Where the slide is shown: the presentation, the presenter view (its previews and the
  audience's window, each on its own), Read, a page to print, and an exported HTML file. It does not run
  in the editor, where the slide is the file being written, nor in a slide's picture. The editor says so
  once ("This slide runs code when it is presented or read") and saves the script exactly as written.
- **When.** Once each time the slide is drawn, which is when the presentation opens, not when the slide
  comes on show; reveal.js has started by then, so `Reveal.on("slidechanged", (e) => { if (e.currentSlide
  === slide) … })` starts something as the slide arrives. A slide is drawn again, and its code runs again,
  when the presenter view hides or shows slides during a run.
- **Its own slide.** `document.currentScript.closest("section")`, as above. A slide used twice in a
  presentation is in the page twice, and each has its own run of the script: look things up inside `slide`,
  not in `document`.
- **Its own names.** A script written in the slide runs in a block of its own: `const` and `let` stay in
  that slide, so two slides may both say `const canvas`. A `function` it declares is the page's, so a
  button's `onclick="restart()"` finds it; give such functions names no other slide uses.
- **Files.** `<script src="widget.js"></script>` reads a file in the slide's folder, as a picture is read,
  and the next script waits for it. An exported file holds it inside.
- **Modules.** `<script type="module">` runs too, a little later, as modules do. It has no
  `document.currentScript`: it finds its slide with
  `document.querySelector('section[data-slide-id="quiet-otter"]')`. A module read from a file
  (`type="module" src="…"`) runs once per page, however often the slide is drawn, and what it imports
  from other files is not in an exported file.
- **Data.** A script of another type (`type="application/json"`, `"text/template"`) never runs; it stays
  in the slide for the code to read.
- **Handlers and links.** `onclick` and the other `on…` attributes and a `javascript:` link work. In the
  speaker notes and slide notes they are still taken out, and so is any script there.
- **Still taken out everywhere:** `<iframe>`, `<object>`, `<embed>`, `<base>`, `<link>`, `<meta http-equiv>`.
  A video is `<youtube-video>` or `<video>`, a page shown live a slide link.

This is the browser version (the tool run without `./run`), with Preferences → Editing and presenting →
**Slides run their code** on, which it is unless you turn it off (`"slides.scripts"` in settings.json).
`./run`'s pages and `./slide export` never run a slide's code, and `./slide validate` still reports a
script as an error.

**What to know before you leave it on.** A slide's code runs as part of the tool's page. It can do
whatever the tool can do in this browser: read and change every library kept here, and use the access to
GitHub saved for syncing. Your own slides are yours to trust. Turn the setting off before you open a
library or a presentation that someone else wrote, and on again afterwards; with it off, slides are
shown without their code, as before, and their files are not changed.
