# Where things are

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

```
slides/<id>/slide.html             one slide, with <section id="<id>">: where the browser version puts a new one
slides/<id>/…                      everything else the slide uses: pictures, videos, data, code, sources
slides/<folder>/<id>/slide.html    the same in a folder you made (folders may have folders in them)
presentations/<name>/presentation.json   one presentation: its id, title, "meta", theme and outline (slides by id)
media.json                         heavy files kept out of git, by content hash, with every path that holds one
presentations/<name>/brief.md     optional notes about the presentation; delete it if you like
presentations/<name>/exports/     its exported copy (not in git)
```

These live in the **library**: a folder that holds `slides/` and `presentations/`. In the browser a library is kept
by the browser itself, on the device, and in a GitHub repository when it is backed up (Back up to GitHub… on the library page; History → More holds the address); a clone of that
repository is the same folder on a disk. The commands below are for such a folder. The tool's
own folder has a small demo library, the pitch and the tutorial (see [The examples](examples.md)), so everything works out of the box.
Your own slides belong in a library of their own, outside the tool's folder, so that deleting
the tool never deletes them:

```
./slide library init [PATH]      make one (default ~/slides) and open it from now on
./slide library                  which library is open, and how it is kept
./slide library adopt [--dry-run]   move the talks that are not the demo out of the tool's folder into it, with history
./slide library use PATH         open another library that exists
```

In a clone the setting is one line in
`~/.config/slide-deck/config.json`; `SLIDE_DECK_HOME` overrides it. The library page shows
which library is open.

A library is a git repository of its own, and its history is the slides' history: the
editor's saves and the outline changes commit there, and the tool's repository gets none of
them. `adopt` keeps that history: it copies the tool's repository to a temporary folder, cuts
the copy's history down to the files that move (with `git filter-branch`; the tool's own
repository is not rewritten), merges the result into the library, and then removes the files
from the tool's folder in one commit there, whose history still has them. `git log --follow`
in the library reaches a slide's first versions.

**Videos are not in git.** Files that match the library's media patterns (`*.mp4`, `*.mov`,
`*.m4v`, `*.webm`, `*.mkv`, `*.avi`) or are larger than its `max_mb` (10 MB) are git-ignored, and
`media.json`, which is in git, lists each by the sha256 of its content, with its size and
every path that holds it. A video two slides show is a copy in each slide's folder, but the
copy takes its room on the disk once: where the disk can clone files (btrfs, XFS on Linux) it is a
clone, a file of its own sharing the original's room until one of them is changed; elsewhere it is a
hard link. (A picture or any other file copied into another slide is a clone or a plain copy, never
a link.) An exported file (HTML, PowerPoint, Beamer's folder) packs each file once by its content
however many slides hold it. `./slide check` reports a listed file that
is missing (naming an identical copy in another slide when there is one) or not the file that
was listed; a save in the editor takes a changed one in. **Such files need a backup of their own.** The patterns and the limit are in
the library's `library.json`, together with `merge_minutes`.

**One visit to a slide is one version.** Every change is written to the slide's file at once
(atomically: a temporary file, flushed to the disk, then renamed), and git gets one commit per
*entry*, never amended. The entry is the server's: it is committed when you leave the slide,
press Ctrl+S, or close the page; when the page goes quiet (it says "still here" every two
seconds, so a browser killed or a laptop shut closes it within about 12 seconds); after a pause
longer than the idle gap (`editor.autosave.idle`, 5 minutes); at the cap (`editor.autosave.cap`;
0, the default, is the library's `merge_minutes`, 10); and when the server stops. The open
entries are journaled in `.cache/`, so after a crash or a `kill -9` the next start commits what
is on disk. The outline follows the same rule: the changes of one visit to the editor page are
one entry. A restored version, and every single action (a new slide, a move, a theme saved), is
an entry of its own. The save status's hover says both times, "Saved 14:02 · version 14:02": the
file, and the last version recorded.

**Automatic or Manual history** is the library's choice (`"history"` in its `library.json`; in
the tool, Preferences → History). *Automatic*, the default, asks nothing. Its commits are marked:
their subject is `auto <kind>/<id>: <action> · <what>`, such as `auto slide/quiet-otter: edit ·
Why drone swarms? (text, +img)`, `auto pres/fia-robotics: reorder · FIA Robotics (3 moved, 1
added)` or `auto slides: edit ×4 · quiet-otter, amber-falcon +2` (kinds slide, pres, theme,
layout, lib; actions new, edit, delete, move, rename, restore, reorder; the words are read off
the files, never made up), and they end with the trailer `Slide-Deck: auto`. So your own commits
are easy to see apart: `git log --invert-grep --grep='^Slide-Deck: auto$'` lists only yours,
`git log --grep='^Slide-Deck: auto$'` only the tool's, and `git log --oneline | grep -v '^\S* auto '`
does the same by subject. *Manual* writes to disk and commits nothing: the bar says "Saved on
disk · not committed (manual history)", and Save version (Ctrl+S) asks for a few words and commits
every changed file of slides/, presentations/, themes/ and layouts/ with them, as your commit.
Switching to Manual commits the open entries first; switching to Automatic commits what manual
mode left as one automatic entry (`auto lib: edit · changes made in manual mode (3 files)`).
Nothing is ever rewritten, and the tool never pushes.

**The History panel** (the clock in the library page's top bar; in the editor, Show all versions… at the foot of the rail's History panel) shows the
library's git as you need it. At the top: the branch, its upstream, how many versions are not
pushed (↑) and not here yet (↓), when it last fetched, the files changed and not recorded, and a
merge or rebase left half done, in words. Then the upstream: an address (or a folder), Test, and
Set and push, which makes it the remote `origin` and pushes with tracking; errors are said plainly
(not signed in, not found, not reachable). Then the settings: Automatic or Manual history, and
**Sync by itself**, on by default, which has an effect only once an upstream is set: it fetches
every few minutes (5; the number is there to change) and pushes a minute after the last version,
so several versions in that minute are one push. Off, there are Push and Pull buttons. Last, the
versions, newest first: the tool's own marked *auto* and gathered into runs, yours marked *yours*
and standing out, each with its time, the slides it touched (a click opens one), whether it is
pushed, and Restore…, which brings a slide or a presentation back to that version as a new one.
Filters: All, Yours only, This slide and This presentation (in the editor).

A pull brings the upstream's versions in. When every version here that is not pushed yet is one
of the tool's automatic ones, they are rebased onto the upstream's, so the history stays one line;
when any is yours, it is a merge, so nothing of yours is ever rewritten. A pull that would conflict
is tried first without touching anything, and then never done silently: syncing pauses, your work
stays committed as it is, and the panel names each file with *keep mine* or *take theirs* (or the
command for a terminal); Apply makes one merge of what you chose and syncing goes on. The tool
pushes only to the upstream you set, and only while Sync by itself is on or when you press Push.
Changes that are not yet a version (Manual history, a file edited by hand) are never put aside:
when one is in a file the upstream changed too, nothing is pulled and the panel names the file,
until it is a version.
The tool's own folder, whose examples open when no library is set, is never synced: the panel says
so there and offers no address.
After a pull, the pictures of new slides are drawn in the background, as they are when the
server starts, so a fresh clone has every picture before anyone looks.

**Your own git work in the library is left alone.** You may commit, branch, pull and push in
the library yourself; the editor works beside that:

- A save commits only the files it wrote (`git commit --only` with those paths). What you have
  staged or changed besides stays staged or changed, and never ends up in the editor's commit.
- No commit is ever amended, squashed or rebased, yours or the tool's.
- A file changed outside the editor since the page read it (in a text editor, by a pull or a
  checkout, in another window) is not written over. Saving a slide asks: load theirs, overwrite
  with yours, or cancel; an outline change asks the same about the presentation file.
- While a merge, rebase, cherry-pick, revert or bisect is in progress in the library, the editor
  saves nothing and says why; finish it with git first.
- Commits go to whatever branch is checked out. The tool never switches branches or resets; it
  pushes only to the upstream you set in the History panel, and only while Sync by itself is on or
  when you press Push.

The library page's pictures of slides are kept in the library's `.cache/` and its exports in
its `exports/`, both git-ignored there. In the browser both are drawn and kept by the page; clearing the site's data removes a library that does not sync.
