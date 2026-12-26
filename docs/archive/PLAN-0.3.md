# Plan for 0.3 — Cleanup & Docs

Revised 2026-12-04 on Benjamin's direction: go through all the code and de-slop and de-spaghettify it.
No new features; the tool does what 0.2.0 does, every check green. Three goals, then three small
extras. Owners are the three worktree sessions: **core** (`editor/`, shared UI in `core/`), **home**
(checks, `scripts/`, viewer, docs site) and **library** (library page, repository, releases). Sizes:
S under a session's day, M one to three, L more. No version branches for now: everything lands on main.

## 1. Maintainable: one way per thing

- **A. One tool registry** (ROADMAP 0.3.7) — core, L. A1 `editor/tools.js` with no visible change;
  A2 the consistency check; A3 menu bar, right-click menus, Search the menus; A4 Preferences → Keys;
  A5 row, floating toolbar, Format panel; A6 the small surfaces. Others stay off menubar, toolbar and
  contextmenu meanwhile.
- **C. One tab component for the library page** (ROADMAP 0.3.8) — library, M. Top bar (search, New),
  grid or list, file-manager selection, actions on the selection; the four tabs on it, sharing
  `core/picker.js`'s tiles; net code smaller.
- **D. Refactor in each area** — each session, M each. Repeated helpers shared once (`h()`, dialogs,
  toasts, script loading, pointer maths); `editor/editor.js` (307 KB) split along the seams A leaves,
  after A. Rule: no behaviour change, checks as guard, `scripts/parity.py` for anything that draws.
- **G. `ui.scale`** in the editor's side panels and menus — core, S, after A3.

## 2. Clean: old code, files and history out

- **S. Dead-code and unused-file sweep** — library leads, each owner removes in its area, M.
  A coverage run of the full suite (Chromium's JS coverage, Python's `coverage`) lists functions that
  never run; a reference scan lists files nothing loads, imports or links (scripts, CSS, fixtures,
  `docs/screenshots/`, templates, `core/looks-forms.js`-style leftovers named in comments as gone);
  preference keys, CSS classes and API routes nothing uses. Each removal checked by the checks of its
  area; anything doubtful listed for Benjamin instead of deleted.
- **F. Repository hygiene** — library, M. `docs/screenshots/` (13 MB) down to what a doc shows; the
  checks' `--shots` to a git-ignored `out/` (home); the eight `AUDIT-*.md` and old plans deleted, not
  archived (git keeps them until H; REVIEW-0.2 already is); the pitch's screenshots with the old
  notes' names (handout-focus, study, study-phone, README's) taken again; NEXT.md folded to one 0.3
  State; CLAUDE.md back to a short map.
- **H. History rewrite** (ROADMAP 0.3.6) — one session alone, M, high risk: noise commits squashed,
  large files out, force push, clones remade. Whether and how is decided when most of 0.3 is done.

## 3. Faster: app and tests

- **P. App performance** — library measures, owners fix, M. The goal (Benjamin) is no exact number:
  the tool feels smooth and responsive and nobody waits. So the work finds where waiting happens and
  removes it: the first frame of each page (library, editor, viewer, an export), a panel opening, a
  slide switch, a save, a search. One script (`./slide bench`, first `scripts/weight.py`) times those moments and counts
  what each page loads (bytes, scripts, stylesheets, JS heap after load and after visiting every
  slide), in Chromium and Firefox, into a table kept in git; the biggest waits go first. Today's
  rough figure: about 2 MB of our own unminified JS, the editor loading most of it at once. Internal
  guides only, not targets: the editor's first frame under 1 s on a 75-slide presentation, a third
  less JS before first use (panels loaded when opened), no growth in `memory-check`.
- **B. The check suite for time** (ROADMAP 0.3.9) — home, L, after the docs. B1 timings per check
  (the baseline); B2 one server and browser per run; B3 parallel shards in both browsers; B4 tiers
  (smoke under a minute, affected since main, full); B5 the 18 outside checks folded in; B6 shared
  fixtures; B7 flakes retried once and reported apart; B8 a bisect helper in a throwaway clone only.

## Extras

- **E. Docs** — home, M. A deliberately small site on GitLab Pages (`/docs/`), Benjamin's wish: Install
  plus three pages generated from the code (Tools with a search, Quick reference of keys and settings,
  Coming from PowerPoint or Google Slides), plain HTML from a Python script with no dependencies;
  no format or checks pages. README's install steps moved there.
- **Feedback link** — home, S. "Send feedback" in Help and the library page, opening a new GitLab
  issue with the version and browser filled in.
- **R. One release format** — library, S. CHANGELOG stays the source (Keep a Changelog, one section
  per version: Added, Changed, Fixed, Removed); a CI job on a `v*` tag makes the GitLab release from
  that section through one template (`.gitlab/release.md`), so the tag, CHANGELOG and release page
  always say the same. The skill's version follows the tool's at each minor release (patch versions
  apart). Tagging still needs Benjamin's review; RELAY pushes.

## Phases (each ends merged on main with the suite green)

1. **Ground.** Benjamin's decisions (below, all in); B1 timings, P's baseline; CLAUDE.md and NEXT.md folded.
2. **Foundations.** core A1–A3; home E and the feedback link; library C, S's report, R.
3. **Through.** core A4–A6, G; home B2–B5, B7; library F, S's removals with each owner, P's fixes.
4. **Tidy.** D in every area (editor.js split last), B6, B8; 0.3.0 after Benjamin's review.
5. **Going internal**, on Benjamin's yes: H if he decides for it, then the GitLab project internal.

## Benjamin's decisions (2026-12-04)

1. No patch releases during 0.3: fixes go straight to main, with no 0.2.x tags or releases.
2. Old screenshots and audits are deleted, not archived.
3. Performance has no exact targets: smooth and responsive, no waiting (P above).
4. The history rewrite (H) is decided later, when most of 0.3 is done.
5. REVIEW-0.2's 17 questions of 2026-12-04: every recommendation taken but q17 (skipped for now);
   what is still to do is in ROADMAP and above (DECISIONS), and REVIEW-0.2.md is deleted.

## Cut or deferred

NEXT.md's small polish lists (to 0.8–0.12); the QR code element (0.4); a docs site generator with
its own dependencies; splitting files for size alone; sharding the suite across machines.
