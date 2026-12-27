# With Claude, if you want

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

*The tool in the browser has no Chat panel yet: what this page says about the chat and about Claude's suggestions in the editor describes the installed tool that was removed. The skill works as before, on a library that is a folder on a computer.*

1. `./slide new <name>`, then fill in `presentations/<name>/brief.md`.
2. Ask Claude for an outline; it proposes one, a line per slide, naming library slides that fit.
3. Change the outline until it is the presentation you want, then say so.
4. Claude writes the missing slide files and the outline into `presentations/<name>/presentation.json`.
5. Change any slide by hand; Claude asks before touching a slide you edited.
6. `./slide check <name> --browser` walks through the result in a real browser.

**The Claude skill.** The tool comes with a Claude Code skill (`plugin/skills/slide-deck/`, in a
plugin with a one-entry marketplace in `.claude-plugin/`) that teaches Claude all of this: the
file model (slide folders, ids, presentation files, themes, layouts), how to write a good
slide, how to make a presentation from scratch with `./slide new` and the rest of `./slide`, to look at every slide it
changed with `./slide shot`, and the rules (never push; file over app; ask before rewriting a
slide you edited). Install it once, so it works in any folder, the library included:

```
claude plugin marketplace add ~/ailab-tools/slide-tool
claude plugin install slide-deck@slide-tool
```

or for one session: `claude --plugin-dir ~/ailab-tools/slide-tool/plugin`. Its text comes from
this README and docs/WORKFLOW.md; when they change, it is brought in step.

## The Chat panel in the editor

With Claude Code installed (the `claude` command), Chat on the editor's side rail opens a chat about
the presentation in the panel at the right, where Code is; opening one closes the other. The
editor works fully without it, and without Claude Code the panel says so. A chat is a Claude Code
session run in the library folder, so it sees the whole library. Each message is
one `claude -p --resume <id>` turn, started for the message and ended with the answer, and the
answer streams into the panel. Which sessions a presentation has used, and which one is
connected, is kept in the library's git-ignored `.cache/chat.json`, never in the presentation
file, so a chat is still there after everything is restarted.

- **What Claude is told.** The first turn of a session starts with the rules (where things are,
  one element per line, the layouts and the theme's tokens, notes and handout asides, nothing
  about a presentation in a slide) and every turn with which presentation is open, which slide is on
  screen and which are chosen in the outline. A presentation's brief is pointed to, not pasted.
- **Editing or Suggesting** (as in Google Docs). The panel's header has two buttons for how Claude changes things, per
  chat; a new chat is **Editing**. (They were called Direct and Suggest; the files still say "direct" and "suggest".)
- **Editing: what Claude may do.** It changes your files now, with Undo per turn. As much as a `claude` started in a terminal in the library:
  fetch the web (the links in speaker notes, say), run commands, and read and write anything in
  the library, slides, presentations, assets, and themes and layouts of its own, which it makes
  as files in the form of the tool's own. It runs in Claude Code's auto mode, which decides by
  itself what is safe, and since nobody is there to answer a question during a turn, whatever
  would still ask is refused (`--permission-prompts none`). Only the hard limits are refused
  outright (`--disallowed-tools`): `git push`, and writing into the tool's own folder; it is
  told also to stay inside the library and not to commit. What a turn changed is one commit,
  "chat: <talk>: Claude changed N files", shown under the answer as **Changed N files** with
  **Undo**, which reverts that commit (a commit of its own; refused once a file of it has
  changed again). Files you had changed and not committed before the turn are left out of it.
  The editor follows at once, without loading the page: the slides on screen take their new
  text (one you are editing with unsaved changes is left alone, and it says so), a theme or
  layout Claude made or changed is in the Theme menu, the layout gallery and the library
  page's Themes and Layouts tabs, and a change to the presentation file (its outline, its
  theme) loads the page again when nothing is unsaved.
- **Suggesting: changes proposed, accepted one by one.** Claude may read, search, fetch the web and
  run `./slide shot`, and write slides and presentations only into a staging copy of the
  library, `.cache/proposals/<presentation>/work/`, never into your files (themes and layouts are not
  staged: use Editing for those). Claude Code's own permission rules enforce this
  (`--permission-mode dontAsk`, with `Edit(//<that folder>/**)`, `Write(…)` and
  `Bash(<tool>/slide shot:*)` allowed). What Claude wrote into the staging copy is compared
  with your files when the turn ends. Slide files are one element per line, so each changed run
  of lines is one suggestion: changed, added or removed (speaker notes and slide notes say so).
  A new slide, a slide taken away and a change to a presentation file ("adds examples/summary.html
  as slide 17", "changes the order") are one each. The panel lists them grouped by slide, each
  with Accept and Discard, and Accept all and Decline all. On a slide that has suggestions, a
  bar over it shows **Before** (the slide as it is, what would change outlined) and **After**
  (Claude's version, outlined: amber changed, green added, red dashed removed), read-only until
  Esc. Accepting writes exactly that piece into the real file through the normal save path:
  one entry in the slide's History (quick decisions are merged as quick saves are), the
  question for a slide that other presentations show, and the slide on screen takes the new
  text. A piece whose lines you changed meanwhile is a conflict and is not written; unsaved
  changes of your own to that slide must be saved or undone first. Suggestions not decided stay
  in the staging copy, so the next turn builds on them, and Claude is told how many wait.
- **Pictures.** `./slide shot <presentation> <n> [--staged]` draws slide n (or a slide named by its
  path) at 1280×720 (960×720 in a 4:3 presentation) through the thumbnail renderer and prints where the PNG is; with
  `--staged`, as Claude's suggestions would have it, a staged change to the presentation's
  theme included. Claude is told to check its own work with it (overflow, overlap, contrast). "Show Claude this slide" beside Send attaches a picture of the
  slide on screen, as saved, to the next message.
- **One writer at a time.** While a turn runs, the panel shows it and a message sent meanwhile
  waits in a queue and goes next. The same holds while the session is working in a terminal.
  New chat, switching and disconnecting wait until the turn has ended.
- **The same chat in a terminal.** The chat's menu (its name ▾) shows the command, `cd <library>
  && claude --resume <id>`. Turns made there show in the panel, marked, when Claude Code's
  transcript can be read; its format is Claude Code's own and may change, and when it is not
  understood the panel says that there are turns it cannot show.
- **Several chats.** The menu also switches between this presentation's chats, renames one,
  starts a new one, disconnects (the session stays) and forgets one (only takes it off the
  list). With none connected the panel offers New chat, the recent chats, and "Connect to
  another session…", which lists Claude Code's sessions in the library folder or takes a pasted
  id. A session belongs to one presentation at a time; taking one from another asks first.
- **Cost.** Each turn says how long it took and what Claude Code reckons it would cost at API
  prices; with a subscription it counts against that instead. A turn that edits a slide takes
  about ten seconds, one that also looks at a picture of it about twenty-five.

![Claude's suggestions on the slide (After) and in the panel, grouped by slide](../screenshots/suggestions.png)

![The Chat panel in Editing (then called Direct): a turn that changed two files, with Undo, and one undone](../screenshots/chat-panel.png)

![With no chat connected: New chat, the recent chats, another session](../screenshots/chat-start.png)

The chat is not offered on the tutorial that comes with the tool, since that is the tool's own
repository; it needs a library of your own (`./slide library init`). `tests/chat-check.py`
tries all of this offline with `tests/fake-claude`, a stand-in that answers as `claude -p`
does.

`docs/DECISIONS.md` says why things are the way they are.
