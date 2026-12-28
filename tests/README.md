# tests/

The tool itself is the hosted page; to see it from a clone, `node tests/server/static.mjs 8790 /tool/` and open
<http://127.0.0.1:8790/tool/>. The checks of the browser backend are `tests/server/` (`app/server/README.md`).

The tool's checks, what they share, and their data. The tool itself is in `app/` (its Python in
`app/backend/`), the developer's helpers in `scripts/`.

- `*-check.py`: the checks, each a small script for one area (`docs/CHECKS.md` says which covers what). Every
  check is here and nowhere else (`repo-check` holds it): the suite finds them by name.
- `paths.py`: imported first by every check (`import paths`): it puts `app/backend/` on the import path (and
  `scripts/` behind it), so a check runs alike by hand, in the suite and from `python3 -B app/cli/main.py slide check`.
- `fixture.py`: what the checks work on and share (`expect`, the library's copy, the server, the browser).
- `suite.py`: runs the checks; `affected.py`: which checks a change can touch (the map).
- `kinds_sample.py`, `pptx_samples.py`, `convert_samples.py`, `roundtrip-floors.json`: the converters' checks'
  samples; `convert_samples.py` makes `convert/`'s sample PowerPoint files and pictures again, the same inside
  whichever zlib compresses them.
- `library/`: the checks' own slides. `convert/`: sample PowerPoint and Beamer files for the round trip.
  `twins/`: format 1 twins of format 2.0's example library (`scripts/parity.py twins`). `format1/library`:
  format 1's example library as it was before the switch, the specimen migrate-check migrates (it goes with
  `scripts/migrate.py`). `fake-claude`: a stand-in
  for Claude Code (chat-check).

Most checks drive a real browser with Playwright on a fixture library that `fixture.py` copies from
`library/`, with its own config folder so one's own preferences are never read. Run one with
`uv run --quiet --with playwright==1.64.1 python -B tests/<x>-check.py`; the plain-Python ones
(`repo`, `format`, `flat`, `prefkeys`, `affected`, `slot`, `migrate`, `progress`, `package`, `pptx`, `convert-out`,
`beamer-out`, `beamer-compile`, `roundtrip`: `PLAIN` in `suite.py`) run with `python3`. `suite.py` runs them all, or some by
name, in workers (2 by default; `--jobs N` or `SLIDE_DECK_JOBS=N` for more) (`--tier quick | affected | full`,
`--browser both`); a new `*-check.py` is in it by itself. The converters' checks: `convert-out`, `convert-page`,
`pptx`, `beamer-out`, `beamer-compile` (pdflatex, when it is here), `roundtrip`, `import-draw`, `fonts`; the fonts:
`fonts`, `fonts-get` (against a stand-in server, never the internet).

At most 6 check runs at once on the machine (`app/backend/slot.py`, Benjamin's rules of 2026-12-09, 4 until 2026-12-22: the checks had
taken every core). Every entry that starts checks holds a slot first: `python3 -B app/cli/main.py slide check` with a browser or a tier,
`suite.py`, a `*-check.py` started by hand (through `fixture.py`), `scripts/find-break.py`, `scripts/parity.py`.
The number is `SLIDE_DECK_SLOTS` (default 6; 1 is one run at a time; the preferences hold no check settings, so
the variable alone). The slots are `fcntl.flock` on files per user and machine, shared by every checkout and
worktree, in `$XDG_RUNTIME_DIR` (else the temporary folder, with the uid in the names): `slide-deck-check.lock`
(slot 1), `slide-deck-check-2.lock` …, and `slide-deck-check.gate`. The kernel frees them when a run ends or dies.
A run takes the gate, the first free slot of its 1…N without waiting, and lets the gate go; when all are taken it
waits, saying in one line which runs hold them (start, folder and command), and looks again every half second;
`--no-wait` (or `SLIDE_DECK_NO_WAIT=1`) ends it at once with exit code 75. `python3 -B app/cli/main.py slide bench` runs alone: it keeps the
gate, so no new run starts (one that comes says it waits for the bench), waits for every slot file there is and holds
them all, at its usual priority, since it measures speed. Runs with different numbers do not deadlock: a run holds
one slot at most and never waits while it holds one; runs with 2 beside runs with 4 share slots 1 and 2, so at most
the larger number run at once, and the bench waits for every slot file, a larger number's too. What the holder
starts inherits `SLIDE_DECK_CHECK_SLOT` and does not wait for it. A run drops to the lowest CPU priority (`nice -n
19`) before it starts anything, and its 2 workers inherit it. Each run appends one line to its checkout's `out/TEST-TIME.md`
(when it ended, what ran, the browser, workers, runs, passed, wall seconds), and `python3 -B app/cli/main.py slide check --time` totals it:
today's runs, and each day of the last week. Windows has no `fcntl`: there the runs go on without the slot, said
in one line. What each run printed is in `out/logs/`, its seconds in `out/times.json`, the tool's files its
browser fetched in `out/loads.json`.

A run of more than one check says how far it is and how long it has left (`tests/progress.py`): in a terminal one line
that updates in place (a bar, runs done of all, failures, the time gone, the time left), otherwise the count and the
time left at the end of each finished check's line. The same is in `out/progress.json`, and `python3 -B app/cli/main.py slide check --status`
(or `python3 -B tests/suite.py --status`) prints it as one line, for a run under way or the last one. The time left is
worked out from each run's last five passed times (`out/times.json`, under `@history`; their median, and the median of
all for a run never seen), laid out on the lanes that run at once. `scripts/find-break.py GOOD CHECK` finds the commit that broke a check with
git bisect, always in a throw-away clone with no `GIT_*` variable set (never `git bisect` in the repository itself).

Only the checks a change touches (`--tier affected`, `python3 -B app/cli/main.py slide check --affected`): `affected.py` works out
from the code, at each run, which files each check reads, and picks the checks that read a changed file
(changed since the merge base with `main`, or `--since REF`, or `SLIDE_DECK_SINCE=REF python3 -B app/cli/main.py slide check
--affected`; `--list` says each file's reason and the runs, and runs nothing; `python3 tests/affected.py
FILE…` asks about files). What it follows: a check's Python imports (ast), the files its code names
(`os.path.join(ROOT, …)`, `/core/x.js`), the pages it opens in a browser (each page's folder with
`app/core/` and `app/theme/`; the editor with the viewer it shows in frames), and a few doors written by
hand (`GATES`: deck.py's command line, the server's converters and picture drawer, each of
app/convert's readers and writers) opened only by what the check's own code says. The rules: a change to
`suite.py` picks every check; to a check, that check; to prose (`docs/`, a README, `ROADMAP.md`, `plugin/`)
`repo` and `docs`; to code no check is found to read, every check (the safe side). `deck.py`, `serve.py`
(with its `routes/` and `pictures.py`) and `fixture.py` themselves are read by nearly every check, so a change to
them still picks nearly all. A command's file (`app/backend/commands/`) is behind deck.py's command line: it picks
the checks that run `./slide` or Export.
After a run the suite says when a check's browser fetched a file the map does not give it, and
`affected-check.py` (plain, no browser) fails on it, on samples of what must and must not be picked, and on
a door whose file or function is gone.

`--affected` runs in Chromium only (the default of every tier but `full`); `--browser both` asks for Firefox
too. The way to run them:
- On a stream branch, while working: only the feature's own checks, by name, in Chromium.
- Before merging into the integration branch: rebase on it, then once `SLIDE_DECK_SINCE=<integration
  branch> python3 -B app/cli/main.py slide check --affected`, in Chromium.
- Once per stream at merge time, in Firefox too: the affected checks that touch what differs between the
  browsers (editing and typing, the pointer, paste, fonts): `suite.py --browser firefox NAME…`.
- At most 6 check runs at once on the machine, 2 workers each, the bench alone: `slot.py` enforces it (above).
- Before a release: the whole suite in both browsers (`python3 -B app/cli/main.py slide check --browser`), once.

The checks are per feature, not per file, and flat: the suite finds them by name here.
