# Commands

`<tool>` is the tool's folder. A slide is given by its id or its folder (`topic/id`); a place
in a presentation as `<presentation>/<n>` (n from 1, hidden slides counted, as the editor's list numbers them).

```
<tool>/install                                  once: fetches reveal.js and KaTeX (safe to repeat)
<tool>/run [presentation]                       the library page, or a presentation's editor, in the browser
<tool>/slide new <presentation> [--title "…"]           no slash: a presentation with a title slide of its own
<tool>/slide new <presentation> --from <old> [--copy]   the same outline as another presentation (--copy: copies of its slides)
<tool>/slide                                    every presentation with its slides
<tool>/slide list --library                     every slide by topic, with its id and the presentations that show it
<tool>/slide search <words…>                    slides by words, notes, path or id
<tool>/slide new <topic>/<words> (a slash: a slide, in the folder of its fresh id; the words its heading without --title) [--title …] [--layout two-col] [--youtube URL --start 1:15] [--to <presentation> [--at N | --section T]]
<tool>/slide add <presentation> <slide…> [--at N | --section T]
<tool>/slide remove <presentation>/<n>                  take a place out (the slide stays in the library)
<tool>/slide hide <presentation>/<n> ; show <presentation>/<n>  hidden at that place: not presented or exported
<tool>/slide copy <slide> [<topic>]             a copy: the whole folder, a fresh id and the folder of that id
<tool>/slide move <slide> <topic>               another topic (the folder keeps its name, the id); no presentation changes
<tool>/slide rename <slide> "<name>"            the slide's name (data-name on its section); "" goes back to its heading
<tool>/slide move-topic <topic> <new>           a whole topic
<tool>/slide delete <slide> [--force]           refused while presentations show it, unless --force
<tool>/slide refs <slide>                       which presentations show it
<tool>/slide section <presentation> [add "Title" [first [last]] | rename <n> "Title"]
<tool>/slide archive <presentation> [--undo]            out of the library page's list
<tool>/slide shot <presentation> <n | slide> [--staged] [--out FILE]   a 1280×720 PNG of a slide (960×720 at 4:3, 405×720 at 1080x1920); Read it
<tool>/slide thumbnails [--all]                 the slides' own pictures, drawn where missing (not in git)
<tool>/slide check [<presentation>] [--browser]         missing slides and files; with --browser, everything
    (at most six runs with a browser at once on the machine, at the lowest priority: a seventh waits and says for whom,
    --no-wait ends it at once with exit 75; --jobs N for more than 2 workers; --time: how long the checks ran here)
<tool>/slide library [init PATH | use PATH]     which library is open; make or open one
<tool>/slide export <presentation> [--with-notes] [--pdf [--slides-only]] [--shrink [PX]] [--out FILE [--no-copy]]   one self-contained HTML file, or a PDF;
    always refreshes the presentation's own copy, presentations/<name>/exports/<name>.html (or "<name> (with notes).html")
<tool>/slide export <presentation> --pptx | --beamer [--no-notes] [--no-presenter] [--no-browser]   a PowerPoint file (text
    editable) or a Beamer .tex (pdflatex, run twice; pictures in <name>-files/; notes as \note) in exports/, hiding nothing:
    the speaker notes in it unless --no-notes, presenter-only slides, events and what only they show as ordinary content
    unless --no-presenter (a copy to hand out: both); what it shows differently in <name>.pptx.txt / .tex.txt
<tool>/slide import <file.pptx | file.tex> [--as <name>] [--plain | --theme] [--get-fonts]   a new presentation, its slides in slides/<name>/;
    what was not carried in presentations/<name>/import-report.md (Google Slides, Keynote, .ppt: save as .pptx first);
    its fonts in a theme of its own; a PowerPoint file by default keeps its own look: its colours and text sizes in that
    theme too, its layouts as layouts of the library named after the presentation, what its master draws on each slide
    (data-name="From the slide master"); --plain: the library's generic theme and layouts instead (a Beamer file always);
    --theme: the default, still taken. To reuse an imported slide in another talk in that talk's theme: the editor's
    Slide → Use the presentation's theme (Tools → … on every slide), which takes the slide's own background, text
    colours and sizes and the master's things away; its fonts that are not here are listed, and
    --get-fonts (only when the user asks) fetches those Google Fonts has
<tool>/slide fonts get "Name" [--yes]           a font from Google Fonts, only when the user asks: its name, licence and size
    shown and asked first; kept in the library's fonts/ (one version) and the user's own fonts folder
<tool>/slide migrate [--library DIR] [SLIDE ...] [--dry-run] [--allow-listed]   a library made before 0.5 brought to
    format 2.0: every thing on a slide in its wrapper, the library's own CSS rewritten where mechanical; --dry-run first
    (a report and the whole diff, nothing written); then one entry in the history. Only when the user asks; kept until
    after Slide as a Page. From a checkout of the tool only (an installed package says it cannot migrate)
```

Every command prints what it did; `--help` on any of them says more.
