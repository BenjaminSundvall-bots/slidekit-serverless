# app/server/

The tool's backend, in the browser. What `app/backend/` (Python) did behind the server's addresses is done
here by a service worker (`sw.js` at the top of the repository) over files kept in the browser, so the tool is a
folder of static files anyone can host. The pages (`app/core/`, `editor/`, `library/`, `viewer/`, `theme/`) are
unchanged: they ask the same addresses (`/api/deck/pitch`, `/theme/looks/…`, `/slides/…`) and the worker answers.

Each file is one Python file carried over, function for function, with the same names:

| Here | Was |
|---|---|
| `server.js` | the namespace `SlideServer` (`S`), the errors, `S.py` (what stood in for Python's standard library) |
| `fs.js` | the files: one tree, `/tool` (read only), `/lib/<name>` (libraries), `/config`, `/data` |
| `serve.js` | `serve.py`: one request in, one answer out; static files, the pages' addresses, the gates of a write; asked ahead (a GET of `/api/…` sent with `X-Warm: 1` is kept five seconds and given to the same address asked again, while the files are as they were and nothing was posted); `/api/server` says the files' state in `X-Files` |
| `routes/table.js` | `routes/__init__.py`: every address in one table |
| `routes/<area>.js` | `routes/<area>.py`: the handlers, `S.routes.<area>.<name>` |
| `deck-*.js` | `deck.py`, in parts; all of them fill `S.deck` |
| `<name>.js` | `<name>.py` (`looks`, `prefs`, `ids`, `places`, …): `S.<name>` |
| `git.js` | the `git` program Python ran, as far as the tool runs it: `S.git` |
| `folders.js`, `routes/folders.js` | not Python's (2026-12-28): `S.folders`, the folders a person makes for slides (list, new, rename, delete, move slides, Keep one of several the same) and what the library page's filters are told of a slide (`facts`: what it has, its layout, a hash of its content); `/api/folders` and `/api/folders/<act>`; `tests/server/folders-check.mjs` |
| `borrow.js`, `routes/borrow.js` | not Python's (Shared Libraries): `S.borrow`, a slide or presentation copied between libraries with a note of where it came from (`origin.json`), and "the original has changed"; `libraries.js` also keeps, per added library, where it came from, read only and trust (`/config/config.json`, `shared`) |

No build step and no modules: every file is a plain script that adds to `self.SlideServer`, as the pages' own
files add to `SlideCore`. `sw.js` loads them with `importScripts`; `tests/server/harness.mjs` loads them in Node.

## Rules for carrying a Python file over

**Shape.** One file per Python file (or per part of `deck.py`), same function names (snake_case stays), same
order, the docstrings kept as comments (the reasons in them matter). Begin with

```js
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const deck = S.deck = S.deck || {};
  …
})(typeof self !== "undefined" ? self : globalThis);
```

and put every function and constant other files may use on the module's object (`deck.load = async (name) => …`).
A module-level value Python changed while running (`deck.HOME`) is a property read where it is used, never copied.
**Never read another module while the file loads** (no `const SLIDE = S.deck.SLIDE` at the top of another file):
files load in name order, and functions find each other when they are called.

**Async.** Reading or writing a file is async here. A function that does it, or calls one that does, is `async`
and its callers `await` it. A function that only works on its arguments stays sync. Calling a function of
another file: `await` it unless you have read its Python and it touches no file (awaiting a plain value is
harmless; forgetting an `await` is the commonest fault of a port). Mind callbacks: `Array.sort`, `String.replace`
with a function, `filter`, `some` cannot await; gather what they need first, or use a `for` loop.

**Files.** Paths are "/"-separated strings in one tree: `deck.ROOT` is `/tool`, a library is `/lib/<name>`,
`places.config_dir()` is `/config`, `places.data_dir()` is `/data`. `os.path.join` → `py.path.join`;
`os.path.isfile(p)` → `await fs.isfile(p)`; `open(p).read()` → `await fs.read_text(p)` (bytes: `fs.read`);
`places.write_atomic(p, text)` and any write → `await fs.write(p, text)` (it makes the folders);
`os.listdir`/`os.scandir`/`os.walk` → `fs.listdir`/`fs.scandir`/`fs.walk` (names come sorted; see `fs.js`);
`shutil.rmtree`/`copytree`/`move`, `os.rename`/`replace`/`remove` → `fs.rmtree`/`copytree`/`rename`/`remove`;
`os.path.realpath`/`abspath` → `py.path.normpath`; `expanduser` → nothing. `/tool` cannot be written (OSError).
There are no links, no permissions, no `os.access`: `/tool` is never writable, everything else is.
`os.environ.get("X")` → `S.env.X` (an object the host fills; usually empty).

**What is kept in memory.** Python kept answers for a second or until a file's date changed (`_INDEX["at"]`,
`time.monotonic()`). Here `fs.generation` is a number that changes with every write: keep the answer with the
generation it was made at and make it again when the number differs. Do not use clocks for this.

**Regular expressions.** Python's `\w`, `\W`, `\d`, `\b` match any language's letters in text; JavaScript's only
ASCII. Where a pattern meets a person's words (a slide's name, a topic, a folder, a title: Swedish å, ä, ö are
everyday here), write `[\p{L}\p{N}_]` for `\w` with the `u` flag (and `[^\p{L}\p{N}_]` for `\W`). `(?i)`, `(?s)`,
`(?x)` at a pattern's start are flags (`i`, `s`; a verbose pattern is written compactly). `re.match` matches at the
start only (`^`), `re.fullmatch` the whole (`^…$`), `re.search` anywhere. `(?P<n>…)` → `(?<n>…)`. `\Z` → `$`.
`re.sub` changes every match (`g`), `count=1` the first. In a replacement, Python's `\1` is `$1`, and a `$` in
the replacement text is special in JavaScript: pass a function when the replacement holds text you do not control.

**Python and JavaScript differ quietly.** An empty list, dict or string is false in Python; `[]` and `{}` are
true here (`.length`, `Object.keys(x).length`). `a or b` gives `b` for an empty list. `sorted` → `py.sorted(list,
key, reverse)` (stable, Python's order; never `localeCompare`); a tuple key is an array. `x in dict` →
`key in obj` or `Object.hasOwn`; an object reorders keys that look like numbers, so use a `Map` when keys can.
`str.split()` without arguments → `.split(/\s+/).filter(Boolean)`; `.strip("x")` strips those characters, not
whitespace. `//` is `Math.floor(a / b)`; `int(x)` truncates; `round()` rounds half to even. `str(1.0)` is "1.0"
in Python: where a file's bytes depend on it, write it out. `len()` of text counts characters, `.length` UTF-16
units (the same outside emoji). `dict.get(k, d)` → `k in o ? o[k] : d` (not `o[k] || d`, when 0 or "" may be
stored). `json.dumps(x, …)` → `py.json_dumps(x, {indent, ensure_ascii, sort_keys})`: Python's default writes
non-ASCII as `\uXXXX` unless `ensure_ascii=False`, and so does this. `json.loads` → `py.json_loads` (ValueError).

**Errors.** `raise deck.DeckError("…")` → `throw new S.DeckError("…")`; `OSError`, `ValueError`, `UnicodeError`,
`KeyError` are `S.OSError` … (`server.js`); a module's own exception classes extend them and live on the module
(`deck.Changed`). `except OSError:` → `catch (e) { if (!(e instanceof S.OSError)) throw e; … }`: never swallow
an error Python would not have caught. Where Python relied on a `KeyError`/`TypeError`/`ValueError` being raised
by the language (a missing key, `int("x")`), JavaScript gives `undefined` or `NaN`: test for it and throw.

**No processes, no threads.** `deck.git(…)` is there: `git.js` is git as far as the tool runs it (`S.git.run(folder,
…arguments)` → `[worked, output]`, with git's exit status and words), over a real repository in the library's folder
(`.git`: loose objects, refs, a version 2 index; packs are read). Carry the code that calls git over as it is. An
invocation `git.js` does not know answers `[false, "git: '…' is not supported in the browser"]`: add the invocation to
`git.js`, checked against real git, rather than work around it. A remote is a repository on GitHub, reached through
its web API (`github.js`: `fetch`, `push`, `ls-remote` in `git.js` call it; the accounts kept in `/config/accounts.json` (2026-12-30: several, each a pasted key or a sign-in; a library's own is `remote.origin.slidekit-account` in its `.git/config`, and every call in `github.js` takes the account; the old `/config/github.json` becomes the first account when it is first read; `GET /api/accounts`, `POST /api/accounts/remove`, `/api/accounts/use`); a sign-in goes through the GitHub App of
`app/core/github-app.json`, renewed by `github.js` through `worker/slidekit-login.js`; `node tests/server/backup-check.mjs`);
`node tests/server/sync-check.mjs` tries it end to end against `tests/server/github-mock.mjs` and real git. Any other program (`fc-list`, a file
dialog, a browser) is not there: take the path Python took when it was missing, and say so in a comment. Locks go
away. A background loop (`history.start`, `pictures`, `sync.start`) is not started: keep the function that does one
round, leave the thread out, and say `// (no thread here: …)`.

**Slide pictures.** No headless browser draws them: `pictures.js` keeps Python's answers for a computer that could
not draw (`RENDER.possible` false), and the page that asks for a missing picture (410) draws it itself
(`app/core/slide-pictures.js`; `RENDER.page`, said to the pages as `by: "page"`): `GET /api/pictures/draw` says what
to show and the picture's key, `POST /api/pictures/draw` takes the PNG and keeps it where Python kept it
(`deck.thumbnails_dir()/<key>.png`, a slide's own `thumbnail.png`), refusing one whose key is no longer the slide's.
`node tests/server/pictures-check.mjs` tries the backend's part.

**Routes.** `routes/table.js` says what a handler is given. `self` is `h`: `h.send_json(payload, status)`,
`h.send_bytes(body, kind, status, keep)`, `h.send_empty(status, location)`, `h.send_error(status, message)`,
`await h.send_file(path)`, `await h.read_body(limit)`, `h.headers.get(name)`, `h.base`. Each `send_…` returns the
answer: a handler must `return` it. `given(key, kind, default)` takes the kind as a word: `"str"`, `"bool"`,
`"int"`, `"number"`, `"list"`, `"dict"`, or a list of them.

**What is not carried over.** The command line (`main`, argparse, printing), and what only the checks or a release
use. End the file with a comment `// Not carried over: name (why), …` so nothing is lost silently.

## Where the browser version differs

The port is the Python backend's twin except where this list says so. Each is decided, not drift; add to it when a
route's answer or what it writes is changed on purpose (and say `(here)` or "not Python's" in the code).

**The product's name (Benjamin, 2026-12-29).** What the worker writes says `S.PRODUCT` ("slidekit") where Python writes "slide-deck": a new library's README.md, an export's `generator` line and its report of scripts left out, the first commit of an empty GitHub repository, the "open it with a newer …" message. `tests/server/diff.mjs` makes these phrases alike before comparing. The format's name, the `.gitignore` marker and git's fallback author are unchanged.

**A slide's time (2026-12-29).** `/api/library` gives each slide `changed_at` (seconds; its last commit's time, else the file's) beside Python's `changed` (a day).

**Slides are flat (Benjamin, 2026-12-28).** A new slide's folder is `slides/<id>/`, not `slides/<topic>/<id>/`:

| Way of making a slide | Python | Here |
|---|---|---|
| a new presentation's first slide (`/api/new`, `deck.new`) | `slides/<presentation's id>/<id>/` | `slides/<id>/` |
| New slide in the editor (`/api/outline` with `{"new": …}`) | `slides/<topic named>/<id>/` | `slides/<id>/`, whatever topic is named |
| New slide on the library page (`/api/new-slide`) | `slides/<topic>/<id>/` (a topic is required) | `slides/<id>/`, or `slides/<folder>/<id>/` when a folder is named |
| a copy (`/api/copy-slide`, Duplicate with copies, a presentation's copy) | the topic named, else beside its original | beside its original; `"to": "/"` is no folder |
| a copy from another library (`borrow.take_slide`) | – (not Python's) | `slides/<id>/` (was `slides/<its topic or "borrowed">/<id>/`) |
| an import (`/api/convert` with a file) | a topic named by the presentation | not in the browser version (the route is Python's alone) |

No folder is made for a presentation. `deck.SLIDE` accepts `<id>/slide.html`; `deck.slide_folders`, the id index, the
thumbnails, history and sync take a slide at any depth. A slide's `topic` is `""` when it is in no folder. A key
that names a slide where it no longer is (a page that has not heard of a move) is found by its id
(`deck.moved_key`). `/api/move-slide` takes `"to": ""` (out of every folder). Python reads the same layout (2026-12-28: `deck.SLIDE`,
`deck.slide_folders`, `format/validate.py`, `./convert`; `tests/flat-check.py`), so `/api/library`'s slides agree
on a flat library; what Python writes still goes into a folder (the table above), and its routes are unchanged.

**Folders (not Python's).** `GET /api/folders` → `{folders: [{folder, count}], top, slides}`; `POST /api/folders/new
{name}`, `/rename {folder, to}`, `/delete {folder}` (its slides move to `slides/`; only the folder goes), `/move
{slides, to}`, `/keep-one {keep, drop}`. A name is refused, never rewritten, when it is empty, has `/ \ :`, starts with
`.` or `_`, is over 60 letters or is not a `deck.SEGMENT`. Each change is one version whose message is what the
page says ("Moved 3 slides to Diagrams"). An empty folder is a real directory, made without a version (git keeps
none), so it is on this device only until a slide is in it.

**`/api/library`.** Each slide also has `has` (of picture, table, code, maths, chart, media, notes), `layout`, `same`
(a hash of its content without its id and name: equal for duplicates) and `changed`; the answer also has `folders`
and `layouts` (labels). Cached by `fs.generation`, per slide by its text.

**`/api/delete-presentations`.** A slide another presentation shows is never deleted with a presentation, even when
named in `slides` (Python deletes what is named); such slides come back in `kept`. `"unused": true` deletes the
slides only these presentations show. The answer has `slides` (how many went). A folder named by the deleted
presentation's id that is left empty is removed.

**`/api/new`.** `"slides": [ids or keys]`: the new presentation also shows these slides, the same files, after its
title slide (the library page's "New presentation from these").

## Checking a port against Python

The Python backend is still in the repository and is the reference.

```sh
tests/server/ref.sh 8771 /tmp/pair          # two copies of the example library, and the Python server on one
python3 -B tests/server/pycall.py --lib /tmp/pair/ref-lib deck.load '["pitch"]' > a.json
node tests/server/jscall.mjs      --lib /tmp/pair/js-lib  deck.load '["pitch"]' > b.json && diff a.json b.json
node tests/server/diff.mjs --ref 8771 --dir /tmp/pair GET /api/presentations POST /api/retitle '{"deck":"pitch","title":"New"}'
```

`pycall`/`jscall` call one function (or `--eval` an expression) and print JSON in the same shape; `diff.mjs` sends
requests to both backends, compares the answers, then compares the two libraries file by file. A richer library
for checks is `tests/library/` (`ref.sh <port> <folder> tests/library`).
