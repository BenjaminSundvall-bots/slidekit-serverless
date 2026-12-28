#!/usr/bin/env python3
"""The check suite (0.3, B): runs the checks in Chromium, Firefox or both, times each one and writes a report.

The browser checks run in workers: each worker is one process with one Playwright driver and one browser per
kind, and runs check after check in itself. A check still gets everything of its own: a fresh library copy and
server (fixture.py), a fresh browser context (its launch() hands it the shared browser, its close() closes only
its own contexts), and its own environment, modules and output, put back or thrown away when it ends. Several
workers run at once (--jobs, by default 2, or SLIDE_DECK_JOBS), the longest first by the times of the last run
(out/times.json); a run that fails goes once more at the end, and one that passes then is reported as flaky. A check runs in the browser asked (its --browser,
fixture.options()); one that runs both browsers by itself (`for kind in fixture.BOTH:`) runs once, in the Chromium pass. The plain-Python
checks run as processes of their own, without a browser.

--tier affected picks the checks by tests/affected.py (the map, worked out from the code); --list says what would run.

At most 6 runs at once on the machine (SLIDE_DECK_SLOTS), at the lowest CPU priority, each written down in out/TEST-TIME.md
(app/backend/slot.py): a seventh waits for a slot and says so; --no-wait (or SLIDE_DECK_NO_WAIT=1) ends it at once with exit code 75.

A run of more than one check says how far it is and how long it has left (tests/progress.py): one line that updates in
place in a terminal, the count and the time left on each finished check's line without one, and the same in
out/progress.json, which --status prints as one line. The time left comes from each run's last few times (out/times.json).

usage: suite.py [CHECK ...] [--tier quick|affected|full] [--since REF] [--list] [--browser chromium|firefox|both] [--jobs N]
                [--no-wait] [--report FILE] [--json FILE] [--logs DIR]
       suite.py --status
"""
import argparse
import glob
import json
import os
import queue
import re
import signal
import subprocess
import sys
import threading
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import places  # noqa: E402
import progress  # noqa: E402  (tests/progress.py: the line that says how far and how long)
import slot  # noqa: E402

CHECKS = os.path.join(deck.ROOT, "tests")  # every *-check.py, beside this file
PLAIN = {"affected", "repo", "format", "flat", "prefkeys", "pptx", "convert-out", "beamer-out", "beamer-compile", "roundtrip", "slot", "migrate", "package", "progress"}  # plain Python and git: no browser
SETUP = ("make", "serve", "close", "launch")
TIMEOUT = 300  # seconds for one check; the slowest (workspace in Firefox) takes about 60
JOBS = slot.jobs()  # (2, or SLIDE_DECK_JOBS: the machine stays usable while the checks run)
TIMES = os.path.join(deck.ROOT, "out", "times.json")  # (git-ignored, as all of out/)
PROGRESS = os.path.join(deck.ROOT, "out", "progress.json")  # how far the run of several checks is (--status reads it)
LOADS = os.path.join(deck.ROOT, "out", "loads.json")  # each check: the tool's files its browser fetched (the affected map is checked against it)
# The quick tier: the core flows, each well under a minute, in Chromium (under a minute on 8 lanes).
QUICK = ("editor", "viewer", "library", "typing", "pointer", "menubar", "familiar", "esc", "draw", "study-shell", "prefs",
         "firstrun", "looks", "ids", "link", "deselect", "tools", "format", "repo", "slot", "wrappers")
SINCE = os.environ.get("SLIDE_DECK_SINCE") or "main"  # --tier affected counts the changes from here (on a stream: its integration branch)


def names():
    """Every check by its short name (tests/<name>-check.py); browser-check once per example presentation."""
    found = sorted(os.path.basename(p)[:-len("-check.py")] for p in glob.glob(os.path.join(CHECKS, "*-check.py")))
    return [n for n in found if n != "browser"] + [f"browser:{example}" for example in deck.EXAMPLES]


def affected(every, since=SINCE, why=None):
    """The checks the files changed since `since` can touch (tests/affected.py: the map, worked out from the code);
    `why`, a dict, gets each changed file's rule."""
    import affected as mapped  # noqa: PLC0415 (tests/affected.py)
    chosen, said = mapped.select(mapped.changed(since), every)
    if why is not None:
        why.update(said)
    return chosen


def unmapped(results):
    """The tool's files a browser check fetched in this run that the affected map does not give it: {check: [files]}."""
    import affected as mapped  # noqa: PLC0415
    fetched = {}
    for r in results:
        if r.get("loads"):
            fetched.setdefault(r["check"], set()).update(r["loads"])
    return mapped.misses({c: sorted(f) for c, f in fetched.items()}, names())


def job(name, kind, logs):
    """What one check in one browser needs, or None when that run is covered elsewhere."""
    script = os.path.join(CHECKS, name.split(":")[0] + "-check.py")
    log = os.path.join(logs, f"{name.replace(':', '-')}-{kind}.log")
    if name in PLAIN:
        return {"check": name, "browser": kind, "script": script, "args": [], "env": {}, "log": log, "plain": True} if kind == "chromium" else None
    with open(script, encoding="utf-8") as f:
        text = f.read()
    args, env = [], {"SLIDE_DECK_CHECK_BROWSER": kind}  # (fixture.options() takes its --browser from it)
    if name.startswith("browser:"):
        args, env["SLIDE_DECK_HOME"] = [name.split(":")[1]], deck.ROOT  # (browser-check walks a copy of the examples)
    elif re.search(r"^\s*for \w+ in fixture\.BOTH\b", text, re.M) and kind == "firefox":
        return None  # (runs both browsers by itself, in the Chromium pass)
    return {"check": name, "browser": kind, "script": script, "args": args, "env": env, "log": log}


# ------------------------------------------------------------------ the worker (a process of its own)

def worker():
    """Reads jobs (JSON lines) on stdin and answers each on the stdout it started with."""
    import atexit
    import runpy
    import shutil
    import traceback
    import urllib.parse
    from playwright.sync_api import _context_manager, _generated, sync_playwright

    answer = os.fdopen(os.dup(1), "w", buffering=1)
    playwright = sync_playwright().start()
    shared, now = {}, {"kind": "chromium", "contexts": [], "own": [], "launch": 0.0, "loads": set()}

    def watched(context):
        """Offline (fixture.offline: every context made in a worker, a check's own too), and notes each of the tool's own
        files the context fetches from a check's server (for --tier affected)."""
        import fixture
        fixture.offline(context)

        def seen(request):
            parts = urllib.parse.urlsplit(request.url)
            rel = urllib.parse.unquote(parts.path).lstrip("/")
            if parts.hostname in ("127.0.0.1", "localhost"):
                files = (deck.tool_file(p) for p in (rel, rel + "index.html")[:1 + rel.endswith("/")] if p)
                now["loads"].update(os.path.relpath(f, deck.ROOT).replace(os.sep, "/") for f in files if os.path.isfile(f))
        context.on("request", seen)
        return context
    new_context, new_page = _generated.Browser.new_context, _generated.Browser.new_page
    _generated.Browser.new_context = lambda self, *a, **k: watched(new_context(self, *a, **k))
    _generated.Browser.new_page = lambda self, *a, **k: (lambda page: (watched(page.context), page)[1])(new_page(self, *a, **k))

    # (Firefox's prefs and the permissions it lacks are fixture's, read when a check, which has imported it, asks.)
    def browser(kind):
        import fixture
        for other in [k for k in shared if k != kind]:  # (one browser open at a time: memory, with many workers)
            shared.pop(other).close()
        if kind not in shared or not shared[kind].is_connected():
            began = time.time()
            shared[kind] = getattr(playwright, kind).launch(**({"firefox_user_prefs": fixture.FIREFOX_PREFS} if kind == "firefox" else {}))
            now["launch"] += time.time() - began
        return shared[kind]

    def allowed(kind, permissions):
        import fixture
        return fixture.permitted(kind, permissions)

    grant = _generated.BrowserContext.grant_permissions
    _generated.BrowserContext.grant_permissions = lambda self, permissions, **kw: grant(self, allowed(self.browser.browser_type.name if self.browser else "chromium", permissions), **kw)
    sleep = _generated.Page.wait_for_timeout

    def counted_sleep(self, timeout):
        began = time.time()
        try:
            return sleep(self, timeout)
        finally:
            if "fixture" in sys.modules:
                sys.modules["fixture"].TIMES["sleep"] += time.time() - began
    _generated.Page.wait_for_timeout = counted_sleep

    class Browser:
        """The shared browser as a check sees it: its contexts are its own, close() closes them."""
        def __init__(self, real):
            self._real = real

        def new_context(self, **options):
            if "permissions" in options:
                options["permissions"] = allowed(self._real.browser_type.name, options["permissions"])
            context = self._real.new_context(**options)
            now["contexts"].append(context)
            return context

        def new_page(self, **options):
            return self.new_context(**options).new_page()

        @property
        def contexts(self):
            return [c for c in now["contexts"] if c in self._real.contexts]

        def close(self, **_):
            close_contexts()

        def __getattr__(self, name):
            return getattr(self._real, name)

    class BrowserType:
        def __init__(self, kind):
            self._kind = kind

        def launch(self, **options):
            if options.get("args") and self._kind == "chromium":  # (a check that needs flags of its own gets a browser of its own)
                own = playwright.chromium.launch(**options)
                now["own"].append(own)
                return own
            return Browser(browser(self._kind))

        def __getattr__(self, name):
            return getattr(getattr(playwright, self._kind), name)

    class Playwright:
        def __getattr__(self, name):
            if name in ("chromium", "firefox"):
                return BrowserType("firefox" if now["kind"] == "firefox" else name)
            return getattr(playwright, name)

    _context_manager.PlaywrightContextManager.__enter__ = lambda self: Playwright()
    _context_manager.PlaywrightContextManager.__exit__ = lambda self, *_: None

    def close_contexts():
        for context in now["contexts"]:
            try:
                context.close()
            except Exception:  # noqa: BLE001 (already closed, or its browser gone)
                pass
        now["contexts"].clear()

    def ours(module):
        path = getattr(module, "__file__", None) or ""
        return path.startswith(deck.ROOT + os.sep) and not path.startswith(os.path.join(deck.ROOT, ".venv"))

    def forget():
        for name in [n for n, m in sys.modules.items() if ours(m) and n != "__main__"]:
            del sys.modules[name]  # (deck, fixture, looks…: fresh for each check, read with its environment)

    for line in sys.stdin:
        task = json.loads(line)
        environment, path, cwd, argv, rmtree = dict(os.environ), list(sys.path), os.getcwd(), list(sys.argv), shutil.rmtree
        log = open(task["log"], "w", encoding="utf-8")
        sys.stdout.flush()
        sys.stderr.flush()
        os.dup2(log.fileno(), 1)
        os.dup2(log.fileno(), 2)
        os.environ.update(task["env"])
        forget()  # (the first check in a worker too: this file imported deck before any check's SLIDE_DECK_HOME)
        now.update(kind=task["env"].get("SLIDE_DECK_CHECK_BROWSER", "chromium"), launch=0.0, loads=set())
        sys.argv = [task["script"], *task["args"]]
        handlers, register = [], atexit.register
        atexit.register = lambda function, *a, **k: (handlers.append((function, a, k)), function)[1]
        began, code = time.time(), 0
        try:
            runpy.run_path(task["script"], run_name="__main__")
        except SystemExit as e:
            code = e.code if isinstance(e.code, int) else (0 if e.code is None else (print(e.code) or 1))
        except BaseException:  # noqa: BLE001 (a check that breaks is a failed check, not a broken worker)
            traceback.print_exc()
            code = 1
        for function, a, k in reversed(handlers):
            try:
                function(*a, **k)
            except SystemExit as e:
                code = code or (e.code if isinstance(e.code, int) else 1) or 0
            except BaseException:  # noqa: BLE001
                traceback.print_exc()
                code = code or 1
        atexit.register = register
        close_contexts()
        for own in now["own"]:
            own.close()
        now["own"].clear()
        times = dict(sys.modules["fixture"].TIMES) if "fixture" in sys.modules else {}
        sys.stdout.flush()
        sys.stderr.flush()
        log.close()
        os.environ.clear()
        os.environ.update(environment)
        sys.path[:], sys.argv, shutil.rmtree = path, argv, rmtree
        os.chdir(cwd)
        forget()
        answer.write(json.dumps({"code": code, "wall": time.time() - began, "launch": now["launch"], "loads": sorted(now["loads"]), **times}) + "\n")


class Worker:
    """A worker process seen from the suite: a job in, its answer out, killed with everything it started."""
    def __init__(self):
        self.process = subprocess.Popen(["uv", "run", "--quiet", "--with", deck.PLAYWRIGHT, "python", "-B", os.path.abspath(__file__), "--worker"],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, cwd=deck.ROOT, start_new_session=True,
                                        env={**os.environ, "SLIDE_DECK_SUITE": "1"})
        self.answers = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.process.stdout:
            self.answers.put(line)
        self.answers.put(None)

    def run(self, task):
        try:
            self.process.stdin.write(json.dumps(task) + "\n")
            self.process.stdin.flush()
            line = self.answers.get(timeout=TIMEOUT)
        except (OSError, queue.Empty):
            line = None
        return json.loads(line) if line else None

    def stop(self, kill=False):
        if not kill:
            try:
                self.process.stdin.close()
                self.process.wait(timeout=20)
                return
            except (OSError, subprocess.TimeoutExpired):
                pass
        try:
            os.killpg(self.process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        self.process.wait()


def plain(task):
    """A plain-Python check, as a process of its own."""
    began = time.time()
    with open(task["log"], "w", encoding="utf-8") as log:
        try:
            code = subprocess.run([sys.executable, "-B", task["script"]], stdout=log, stderr=subprocess.STDOUT, cwd=deck.ROOT, timeout=TIMEOUT).returncode
        except subprocess.TimeoutExpired:
            code = "timeout"
    return {"code": code, "wall": time.time() - began}


def result(task, answer):
    """One run as the report has it."""
    answer = answer or {"code": "timeout", "wall": TIMEOUT}
    parts = {k: round(answer.get(k, 0.0), 2) for k in (*SETUP, "sleep")}
    try:
        with open(task["log"], encoding="utf-8", errors="replace") as f:
            last = [line.strip() for line in f if line.strip()][-1:] or [""]
    except OSError:
        last = [""]
    return {"check": task["check"], "browser": task["browser"], "ok": answer["code"] == 0, "code": answer["code"], "wall": round(answer["wall"], 2),
            "setup": round(sum(parts[k] for k in SETUP), 2), **parts, "summary": last[0][:160], "loads": answer.get("loads", [])}


def last_times():
    """Each run's seconds the last time it ran ("check browser": wall), for the order."""
    return places.read_json(TIMES, {})


def save_times(took, results):
    """out/times.json (each run's seconds) and out/loads.json (each browser check's files, both browsers together)."""
    took.update({f"{r['check']} {r['browser']}": r["wall"] for r in results})
    progress.remember(took, results)  # (the last few times of each, under "@history": the time left is worked out from them)
    os.makedirs(os.path.dirname(TIMES), exist_ok=True)
    with open(TIMES, "w", encoding="utf-8") as f:
        json.dump(took, f, indent=0, sort_keys=True)
    loads, fresh = places.read_json(LOADS, {}), {}
    for r in results:
        if r["loads"]:
            fresh.setdefault(r["check"], set()).update(r["loads"])
    loads.update({check: sorted(files) for check, files in fresh.items()})
    when = loads.setdefault("@when", {})  # (when each record was made, for the affected map: only of a run that passed, which fetched all the check fetches)
    for check in fresh:
        when.pop(check, None)
        if all(r["ok"] for r in results if r["check"] == check):
            when[check] = int(time.time())
    with open(LOADS, "w", encoding="utf-8") as f:
        json.dump(loads, f, indent=0, sort_keys=True)


def run_all(tasks, jobs, done, started=None, again=None):
    """Runs the tasks on `jobs` lanes, each with a worker of its own; done(result) as each one ends for good,
    started(task) as each begins and again(task) when one failed and goes once more (the progress line's)."""
    todo, lock = list(tasks), threading.Lock()  # (in order: the longest first)

    def take(kind):
        """The next task, one in the browser this lane's worker has open if there is one (a switch closes it)."""
        with lock:
            if not todo:
                return None
            k = next((i for i, t in enumerate(todo) if t["browser"] == kind or t.get("plain")), 0)
            return todo.pop(k)

    def finished(task, r):
        """A failed run goes once more, at the end of the queue (a timing flake under load passes then and is
        reported apart, its first log kept beside the new one); a second failure is a failure."""
        if not r["ok"] and not task.get("again"):
            if os.path.exists(task["log"]):
                os.replace(task["log"], task["log"][:-len(".log")] + "-first.log")
            with lock:
                todo.append({**task, "again": r["summary"] or str(r["code"])})
            if again:
                again(task)
            return
        done({**r, "flaky": task.get("again") if r["ok"] else None, "again": bool(task.get("again"))})

    def lane():
        held, kind = None, None
        while (task := take(kind)) is not None:
            kind = task["browser"]
            if started:
                started(task)
            if task.get("plain"):
                finished(task, result(task, plain(task)))
                continue
            held = held or Worker()
            answer = held.run(task)
            if answer is None:  # (hung or died: that check fails, the next one gets a new worker)
                held.stop(kill=True)
                held = None
            finished(task, result(task, answer))
        if held:
            held.stop()

    lanes = [threading.Thread(target=lane) for _ in range(max(1, jobs))]
    for t in lanes:
        t.start()
    for t in lanes:
        t.join()


def report(results, path):
    """The timings as a Markdown table: totals per browser, then each check, slowest first."""
    by = {(r["check"], r["browser"]): r for r in results}
    kinds = [k for k in ("chromium", "firefox") if any(r["browser"] == k for r in results)]
    lines = ["# Check timings", "", f"Written by `tests/suite.py` on {time.strftime('%Y-%m-%d %H:%M')}. Seconds; setup is the library's copy,",
             "servers, browser launches and clean-up; sleep is fixed waits (`wait_for_timeout`); work is the rest.", "",
             "| Browser | Checks | Failed | Wall | Setup | Sleep | Work |", "|---|---|---|---|---|---|---|"]
    for kind in kinds:
        rs = [r for r in results if r["browser"] == kind]
        wall, setup, sleep = (sum(r[k] for r in rs) for k in ("wall", "setup", "sleep"))
        lines.append(f"| {kind} | {len(rs)} | {sum(not r['ok'] for r in rs)} | {wall:.0f} | {setup:.0f} | {sleep:.0f} | {wall - setup - sleep:.0f} |")
    lines += ["", "Setup by part, both browsers: " + ", ".join(f"{k} {sum(r.get(k, 0) for r in results):.0f}" for k in SETUP) + ".", ""]
    head = "| Check | " + " | ".join(f"{k[:1].upper()} wall | {k[:1].upper()} setup | {k[:1].upper()} sleep | {k[:1].upper()} result" for k in kinds) + " |"
    lines += [head, "|---" * (1 + 4 * len(kinds)) + "|"]
    for check in sorted({r["check"] for r in results}, key=lambda c: -max(by[(c, k)]["wall"] for k in kinds if (c, k) in by)):
        cells = []
        for kind in kinds:
            r = by.get((check, kind))
            cells += [f"{r['wall']:.1f}", f"{r['setup']:.1f}", f"{r['sleep']:.1f}", "ok" if r["ok"] else f"**{r['code']}**"] if r else ["–"] * 4
        lines.append(f"| {check} | " + " | ".join(cells) + " |")
    failed, flaky = [r for r in results if not r["ok"]], [r for r in results if r.get("flaky")]
    if failed:
        lines += ["", "Failed (twice):", ""] + [f"- {r['check']} ({r['browser']}): {r['summary']}" for r in failed]
    if flaky:
        lines += ["", "Flaky (failed, then passed when run again):", ""] + [f"- {r['check']} ({r['browser']}): {r['flaky']}" for r in flaky]
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def main():
    if sys.argv[1:] == ["--worker"]:
        return worker()
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("checks", nargs="*", help="short names (default: every check)")
    parser.add_argument("--browser", choices=("chromium", "firefox", "both"), help="default: Chromium, both for --tier full")
    parser.add_argument("--tier", choices=("quick", "affected", "full"), help="quick: the core flows in Chromium; affected: "
                        "the checks the files changed since --since can touch, in Chromium; full: every check, both browsers")
    parser.add_argument("--since", default=SINCE, metavar="REF", help="--tier affected: count the changes from this branch's merge base "
                        "(default main, or SLIDE_DECK_SINCE; on a stream, its integration branch)")
    parser.add_argument("--list", action="store_true", help="say which checks would run (and, for --tier affected, each changed file's rule), run none")
    parser.add_argument("--jobs", type=int, default=JOBS, help=f"checks run at once, each lane with a worker of its own (default {JOBS}: 2, or SLIDE_DECK_JOBS)")
    parser.add_argument("--no-wait", action="store_true", help=f"when another check run holds the machine's slot, end at once with exit code {slot.NO_WAIT} "
                        "instead of waiting (or SLIDE_DECK_NO_WAIT=1)")
    parser.add_argument("--report", metavar="FILE", help="write the timings as Markdown")
    parser.add_argument("--json", metavar="FILE", help="write the results as JSON")
    parser.add_argument("--logs", metavar="DIR", default=os.path.join(deck.ROOT, "out", "logs"), help="each run's output (default out/logs)")
    parser.add_argument("--from", dest="saved", metavar="JSON", nargs="+", help="write --report from saved results instead of running (later files win)")
    parser.add_argument("--status", action="store_true", help="one line on the run of several checks under way in this checkout, or the last one: "
                        "runs done of all, failures, the time gone and the time left (out/progress.json); runs nothing")
    args = parser.parse_args()
    if args.status:
        print(progress.status(PROGRESS))
        return 0
    if args.saved:
        merged = {}
        for path in args.saved:
            with open(path, encoding="utf-8") as f:
                merged.update({(r["check"], r["browser"]): r for r in json.load(f)})
        report(list(merged.values()), args.report)
        return 0
    browser = args.browser or ("both" if args.tier == "full" else "chromium")
    kinds = ["chromium", "firefox"] if browser == "both" else [browser]
    why = {}
    chosen = args.checks or (list(QUICK) if args.tier == "quick" else affected(names(), args.since, why) if args.tier == "affected" else names())
    if args.list:
        for f, rule in sorted(why.items()):
            print(f"{f}: {rule}")
    if args.tier == "affected":
        print(f"suite: {len(chosen)} check(s) the changes since {args.since} can touch: {', '.join(chosen) or 'none'}", flush=True)
    tasks = [t for kind in kinds for name in chosen if (t := job(name, kind, args.logs))]
    if args.list:
        print(f"suite: {len(tasks)} run(s) in {browser}: " + ", ".join(f"{t['check']} [{t['browser']}]" for t in tasks))
        return 0
    if not slot.take(" ".join(["suite.py", *sys.argv[1:]]), wait=False if args.no_wait else None):
        return slot.NO_WAIT
    slot.lower()  # (before any worker: they inherit it)
    what = " ".join(args.checks) if args.checks else f"tier {args.tier} ({len(chosen)} checks)" if args.tier else f"every check ({len(chosen)})"
    os.makedirs(args.logs, exist_ok=True)
    took = last_times()
    tasks.sort(key=lambda t: -took.get(f"{t['check']} {t['browser']}", 60))  # (the longest first: no long one left alone at the end)
    results, lock, began = [], threading.Lock(), time.time()
    # More than one run: a line that says how far and how long (tests/progress.py), and the same in out/progress.json.
    shown = progress.Progress(tasks, args.jobs, took, PROGRESS, what) if len(tasks) > 1 else None

    def done(r):
        with lock:
            results.append(r)
            mark = ("ok, the second time (flaky)" if r.get("flaky") else "ok") if r["ok"] else f"FAILED twice ({r['code']})"
            said = f"{r['check']} [{r['browser']}]: {mark} in {r['wall']:.1f} s (setup {r['setup']:.1f}, sleep {r['sleep']:.1f})"
            if shown:
                shown.ended(r, r["ok"], said)
            else:
                print(said, flush=True)
            if args.json:
                with open(args.json, "w", encoding="utf-8") as f:
                    json.dump(results, f, indent=1)
    guessed = None
    try:
        run_all(tasks, args.jobs, done, shown.started if shown else None, shown.again if shown else None)
    finally:  # (a run stopped with Ctrl+C is written down too, with what it got through)
        guessed = shown.close() if shown else None
        slot.log(what, browser, args.jobs, len(results), sum(r["ok"] for r in results), time.time() - began)
        slot.release()
    save_times(took, results)
    for check, files in unmapped(results).items():  # (the map's own check: tests/affected-check.py fails on these too)
        print(f"suite: the affected map misses what {check} fetched: {', '.join(files[:5])}{' …' if len(files) > 5 else ''} (tests/affected.py)")
    if args.report:
        report(results, args.report)
    failed, flaky = [r for r in results if not r["ok"]], [r for r in results if r.get("flaky")]
    print(f"suite: {len(results) - len(failed)} of {len(results)} runs passed in {time.time() - began:.0f} s"
          + (f" (the estimate at the start was {guessed:.0f} s)" if guessed else "")
          + (f"; flaky, passed the second time: {', '.join(r['check'] + ' [' + r['browser'] + ']' for r in flaky)}" if flaky else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
