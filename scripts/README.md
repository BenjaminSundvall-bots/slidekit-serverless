# scripts/

The developer's helpers: run by hand from a checkout of the tool, at a release or by CI, never by the tool
itself, and not in the installed package. The tool's own Python is in `app/backend/` (its README), the checks
in `tests/` (its README).

- `bench.py`, `bench_data.py`, `bench_report.py`: the benchmark (`python3 -B app/cli/main.py slide bench`, `docs/BENCH.md`): speed, memory
  and size on generated data. `--compare` an older tag measures that version's tree too (its Python in `scripts/` before the folder split of
  2026-12-09, `app/backend/` since).
- `migrate.py`: `python3 -B app/cli/main.py slide migrate`, format 1 to 2.0: every thing in its wrapper, a library's own CSS rewritten where
  mechanical; the one reader of the old form, its pure `migrate.slide(text)` for any slide HTML; kept through 0.5,
  removed after it; its check `migrate`. From a checkout only: an installed package cannot migrate.
- `server-build.mjs`: after a change to any tool file: the file list the service worker serves, the browser backend as
  one file and the pages' files as two packs (`app/server/build.js`, `bundle.js`, `pack-*`).
- `release-notes.py`: a release's notes from CHANGELOG.md, with the bench's short table (CI's release job).
- `find-break.py GOOD CHECK`: the commit that broke a check, by git bisect in a throw-away clone (`tests/README.md`).
- `docs-dump.py`, `docs-site.py`: the docs site, made from the running tool (CI, `docs-check`).
- `emoji-names.mjs FILE COMMIT`: the emoji names the editor's `:name` list reads (`app/editor/emoji-names.json`), from a downloaded copy of gemoji's `db/emoji.json`; it fetches nothing itself.
- `google-fonts-list.py`: Google Fonts' family list that comes with the tool, made again at a release.
- `icons.py`: the tabs' icons as files (`app/core/icons/`), from core.js.
- `compare-shots.py`: our slides beside their PowerPoint and Beamer exports, to look at.

Pixel parity (`parity.py`, not a check: it holds the slot as one). It draws every slide of a library, each
slide in a presentation of its own making (`parity-every-slide`, every slide shown), in four ways: a thumbnail
(`thumb`), the presenting page (`present`), Read (`read`) and the one-file export opened from disk (`export`),
pictures named `<talk>-<n>-<way>.png`, and compares two folders of them pixel by pixel (`--tolerance N`, 0 by
default: exact). `twins A B FOLDER` draws two libraries of the same slides with this tool and compares them
(`python3 -B app/cli/main.py slide migrate --dry-run --pictures`: a library and its migrated copy). This tool draws format 2.0 only since
0.5's step 6, so a format 1 library is not drawn as 0.4 drew it: for a faithful "before", `shoot` it with
`--tool` set to a 0.4 tool and `compare` the two folders; `before REF FOLDER [LIBRARY…]` draws
each library with the tool at a git ref (extracted with `git archive`, never a checkout; its pictures kept for the
next run) and with this one (the tool's examples, `tests/library` and `format/examples/library` by default);
`shoot LIBRARY FOLDER [LIBRARY FOLDER…]` draws libraries with this tool alone, in one hold of the slot. The
every-slide presentation shows the slides in the order of their ids, so a library's pictures keep their numbers
when its folders are renamed.
`migrate.compare_pictures` calls its `twins`. Each run says the slides compared, how many differ and the largest
difference. Run it with uv and playwright as a check, `SLIDE_DECK_HOME` and `SLIDE_DECK_CONFIG_DIR` set (it copies
each library, so the open one is not read).
