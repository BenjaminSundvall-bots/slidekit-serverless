#!/usr/bin/env python3
"""The machine's slots for check runs (app/backend/slot.py) hold: with SLIDE_DECK_SLOTS=1 two suites started together
do not overlap and the second says in one line that it waits and for whom; by default six run at once (slot.SLOTS) and
one more waits, naming the six; --no-wait and SLIDE_DECK_NO_WAIT=1 end at once with exit code 75, a check started by hand
too; the bench waits for the run that holds a slot, a run that comes meanwhile waits for the bench though slots are
free, and nothing runs beside the bench; a check the suite starts does not wait for its parent and runs at the lowest
priority; each run writes its line in out/TEST-TIME.md (when, what, browser, workers, runs, passed, wall) under one
header; 2 workers unless SLIDE_DECK_JOBS or --jobs says more; `./slide check --time` totals the day. Plain Python,
no browser: the suite runs in a copy of the tool's Python and tests/ whose `repo` check is a fake that sleeps a
moment, beside a fake bench that takes the slots as bench.py does, with lock files of their own (XDG_RUNTIME_DIR in
a temporary folder), so a real run elsewhere is never waited for or disturbed.

usage: slot-check.py
"""
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
import slot  # noqa: E402
from fixture import expect  # noqa: E402

FAKE = '''import json, os, sys, time
import paths
import slot
slot.check("repo", sys.argv[1:])  # (what fixture.py does for a check: nothing when the suite started it)
runs = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runs.jsonl")
began = time.time()
with open(runs, "a") as f:
    f.write(json.dumps({"start": began, "mark": os.environ.get(slot.MARK)}) + "\\n")
time.sleep(float(os.environ.get("SLOT_CHECK_SLEEP", "1")))
with open(runs, "a") as f:
    f.write(json.dumps({"began": began, "ended": time.time(), "mark": os.environ.get(slot.MARK), "nice": os.nice(0) if hasattr(os, "nice") else None}) + "\\n")
'''
BENCH = '''import json, os, sys, time
import paths
import slot
if not slot.take("bench.py fake", every=True):  # (as scripts/bench.py takes them)
    sys.exit(slot.NO_WAIT)
runs = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runs.jsonl")
began = time.time()
with open(runs, "a") as f:
    f.write(json.dumps({"start": began, "mark": "bench"}) + "\\n")
time.sleep(1)
with open(runs, "a") as f:
    f.write(json.dumps({"began": began, "ended": time.time(), "mark": "bench"}) + "\\n")
slot.release()
'''


def main():
    scratch = os.path.realpath(tempfile.mkdtemp(prefix="slide-deck-slot-check-"))  # (as slot.ROOT names the copy)
    try:
        return run(scratch)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def run(scratch):
    tool = os.path.join(scratch, "tool")
    backend = os.path.relpath(paths.BACKEND, paths.ROOT)  # (the tool's own Python, laid out as here: paths.py finds it)
    # (the tool's Python with its packages, commands/ and routes/; the checks' own folder flat)
    for folder in ("tests", backend, os.path.join(backend, "commands"), os.path.join(backend, "routes")):
        if not os.path.isdir(os.path.join(paths.ROOT, folder)):
            continue
        os.makedirs(os.path.join(tool, folder), exist_ok=True)
        for name in os.listdir(os.path.join(paths.ROOT, folder)):
            if name.endswith(".py"):
                shutil.copy(os.path.join(paths.ROOT, folder, name), os.path.join(tool, folder, name))
    for name, text in (("repo-check.py", FAKE), ("fake-bench.py", BENCH)):
        with open(os.path.join(tool, "tests", name), "w", encoding="utf-8") as f:
            f.write(text)
    env = {k: v for k, v in os.environ.items() if k not in (slot.MARK, "SLIDE_DECK_NO_WAIT", "SLIDE_DECK_JOBS", "SLIDE_DECK_SLOTS", "SLIDE_DECK_SUITE",
                                                             "SLIDE_DECK_CHECK_BROWSER")}
    env.update(XDG_RUNTIME_DIR=scratch, SLIDE_DECK_HOME=os.path.join(scratch, "library"), SLIDE_DECK_CONFIG_DIR=os.path.join(scratch, "config"),
               SLOT_CHECK_SLEEP="1.5")
    runs_file, logs = os.path.join(tool, "runs.jsonl"), iter(range(100))

    def suite(*args, **more):
        return subprocess.Popen([sys.executable, "-B", os.path.join(tool, "tests", "suite.py"), "repo", "--logs",
                                 os.path.join(scratch, f"logs-{next(logs)}"), *args],
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env={**env, **more})

    def records():
        try:
            with open(runs_file, encoding="utf-8") as f:
                return [json.loads(line) for line in f if line.strip()]
        except FileNotFoundError:
            return []

    def started(n):
        """Waits until the n-th fake run has begun (its suite holds a slot then)."""
        return fixture.until(lambda: sum("start" in r for r in records()) >= n, timeout=20)

    def of(process):
        """The fake check's or bench's run: {"began", "ended"} (the suite's pid is the mark its check inherits)."""
        mark = "bench" if process == "bench" else str(process.pid)
        return next((r for r in records() if "ended" in r and r["mark"] == mark), {"began": 0, "ended": 0})

    # SLIDE_DECK_SLOTS=1, as before: the second waits, says for whom, and runs after the first.
    first = suite(SLIDE_DECK_SLOTS="1")
    expect(started(1), "the first suite's check began")
    second = suite(SLIDE_DECK_SLOTS="1")
    out_first, out_second = (p.communicate(timeout=60)[0] for p in (first, second))
    expect(first.returncode == 0 and second.returncode == 0, f"both suites passed ({first.returncode}, {second.returncode}): {out_second[-300:]}")
    waiting = [line for line in out_second.splitlines() if line.startswith("slot: waiting")]
    expect(len(waiting) == 1 and "all 1 slots are taken by the check run started" in waiting[0] and f"in {tool} (suite.py repo --logs" in waiting[0]
           and re.search(r"started \d{4}-\d\d-\d\d \d\d:\d\d", waiting[0]), f"the second says once that it waits for the first, its start, folder and command: {waiting}")
    expect("slot: waiting" not in out_first, "the first does not wait")
    expect(of(second)["began"] >= of(first)["ended"] > 0, f"the two runs did not overlap: {records()}")
    done = [r for r in records() if "ended" in r]
    expect({r["mark"] for r in done} == {str(first.pid), str(second.pid)}, f"each check ran inside its own suite's slot, without waiting: {done}")
    if hasattr(os, "nice"):
        expect(all(r["nice"] == 19 for r in done), f"the checks ran at the lowest priority (nice 19): {[r['nice'] for r in done]}")

    # By default N at once (slot.SLOTS, six since 2026-12-22); one more waits, naming the N. Not waiting: --no-wait,
    # SLIDE_DECK_NO_WAIT=1, and a check started by hand all end at once with 75. ("four" and "fifth": the names from
    # when N was 4.)
    N = slot.SLOTS
    four = []
    for n in range(N):
        four.append(suite(SLOT_CHECK_SLEEP="4", **({"SLIDE_DECK_JOBS": "3"} if n == N - 1 else {})))
        expect(started(3 + n), f"suite {n + 1} of {N} began at once")
    fifth = suite()
    for how, args, more in (("--no-wait", ["--no-wait"], {}), ("SLIDE_DECK_NO_WAIT=1", [], {"SLIDE_DECK_NO_WAIT": "1"})):
        began = time.time()
        p = suite(*args, **more)
        out = p.communicate(timeout=30)[0]
        expect(p.returncode == slot.NO_WAIT and time.time() - began < 10, f"{how}: exit {slot.NO_WAIT} at once ({p.returncode}, {time.time() - began:.1f} s)")
        expect("slot: not waiting" in out and f"all {N} slots are taken" in out and str(tool) in out, f"{how}: one line saying who holds them: {out.strip()[-200:]}")
    p = subprocess.run([sys.executable, "-B", os.path.join(tool, "tests", "repo-check.py")], capture_output=True, text=True, timeout=30,
                       env={**env, "SLIDE_DECK_NO_WAIT": "1"})
    expect(p.returncode == slot.NO_WAIT, f"a check started by hand takes the same slots: exit {p.returncode}")
    outs = [p.communicate(timeout=60)[0] for p in four + [fifth]]
    expect(all(p.returncode == 0 for p in four + [fifth]), f"the {N + 1} suites passed: {[p.returncode for p in four + [fifth]]}")
    runs = [of(p) for p in four]
    expect(max(r["began"] for r in runs) < min(r["ended"] for r in runs), f"the {N} ran at the same time")
    expect(of(fifth)["began"] >= min(r["ended"] for r in runs), f"the one more began when one of the {N} had ended")
    waiting = [line for line in outs[N].splitlines() if line.startswith("slot: waiting")]
    expect(len(waiting) == 1 and f"all {N} slots are taken by" in waiting[0] and waiting[0].count("the check run started") == N,
           f"the one more says once that it waits, naming the {N}: {waiting}")
    expect(not any("slot: waiting" in out for out in outs[:N]), f"none of the {N} waits")

    # The bench runs alone: it waits for the run holding a slot, and a run that comes meanwhile waits for it.
    holding = suite(SLOT_CHECK_SLEEP="2.5")
    expect(started(N + 4), "the run before the bench began")
    bench = lambda **more: subprocess.Popen([sys.executable, "-B", os.path.join(tool, "tests", "fake-bench.py")], stdout=subprocess.PIPE,  # noqa: E731
                                            stderr=subprocess.STDOUT, text=True, env={**env, **more})
    p = bench(SLIDE_DECK_NO_WAIT="1")
    out = p.communicate(timeout=30)[0]
    expect(p.returncode == slot.NO_WAIT and "slot: not waiting" in out, f"a bench that does not wait ends with 75: {p.returncode} {out.strip()[-200:]}")
    measuring = bench()
    expect(fixture.until(lambda: "bench.py fake" in (open(os.path.join(scratch, "slide-deck-check.gate"), encoding="utf-8").read()), timeout=20),
           "the waiting bench holds the gate")
    newcomer = suite(SLOT_CHECK_SLEEP="0.5")
    outs = [p.communicate(timeout=60)[0] for p in (holding, measuring, newcomer)]
    expect(all(p.returncode == 0 for p in (holding, measuring, newcomer)), f"the run, the bench and the newcomer passed: {outs[1][-300:]}")
    expect(of("bench")["began"] >= of(holding)["ended"] > 0, "the bench began when the run before it had ended")
    expect(of(newcomer)["began"] >= of("bench")["ended"] > 0, f"the newcomer began when the bench had ended, though {N - 1} slots were free")
    expect("slot: the bench runs alone: waiting for the check run started" in outs[1], f"the bench says whom it waits for: {outs[1].strip()[-300:]}")
    expect("slot: waiting for the bench started" in outs[2] and "bench.py fake" in outs[2], f"the newcomer says it waits for the bench: {outs[2].strip()[-300:]}")

    # A check by hand (one line of its own) and --jobs 4.
    p = subprocess.run([sys.executable, "-B", os.path.join(tool, "tests", "repo-check.py")], capture_output=True, text=True, timeout=30,
                       env={**env, "SLOT_CHECK_SLEEP": "0.2"})
    expect(p.returncode == 0, f"a check by hand runs when the slot is free ({p.returncode}): {p.stdout[-200:]}{p.stderr[-200:]}")
    p = suite("--jobs", "4", SLOT_CHECK_SLEEP="0.2")
    p.communicate(timeout=60)

    # The log: one header, a line per run that ran, the right fields.
    with open(os.path.join(tool, "out", "TEST-TIME.md"), encoding="utf-8") as f:
        text = f.read()
    expect(text.startswith("# Check runs\n") and text.count(slot.HEAD) == 1, "out/TEST-TIME.md has its header once")
    lines = [line for line in text.splitlines() if line.startswith("| 20")]
    today = datetime.date.today().isoformat()
    cells = [[c.strip() for c in line.strip("|").split("|")] for line in lines]
    expect(sorted(c[3] for c in cells) == ["1"] + ["2"] * (N + 4) + ["3", "4"], f"workers: 2 by default, SLIDE_DECK_JOBS=3, 1 by hand, --jobs 4: {[c[3] for c in cells]}")
    expect(all(c[0].startswith(today) and c[1] == "repo" and c[2] == "chromium" and c[4:6] == ["1", "1"] and re.fullmatch(r"\d+ s", c[6]) for c in cells),
           f"each line: when it ended, what ran, the browser, runs, passed, wall: {lines}")
    expect(int(cells[0][6][:-2]) >= 1, f"the wall time is the run's ({cells[0][6]})")

    # ./slide check --time: today's runs and the week.
    p = subprocess.run([sys.executable, "-B", os.path.join(tool, backend, "deck.py"), "check", "--time"], capture_output=True, text=True, timeout=30, env=env)
    expect(p.returncode == 0 and f"Today ({today}): {N + 7} run(s)" in p.stdout and p.stdout.count("run(s)") == 8,
           f"./slide check --time totals today and the last 7 days: {p.stdout.strip()[:300]} {p.stderr[-300:]}")

    # The lock file: one per user and machine, outside every checkout; given back empty.
    files = ["slide-deck-check.gate", "slide-deck-check.lock"] + [f"slide-deck-check-{n}.lock" for n in range(2, N + 1)]
    expect(all(os.path.isfile(os.path.join(scratch, f)) and os.path.getsize(os.path.join(scratch, f)) == 0 for f in files),
           f"the gate and the {N} slots' files are in XDG_RUNTIME_DIR, empty once the runs ended")
    saved = os.environ.pop("XDG_RUNTIME_DIR", None)
    try:
        where = slot.path()
    finally:
        if saved is not None:
            os.environ["XDG_RUNTIME_DIR"] = saved
    expect(os.path.dirname(where) == tempfile.gettempdir() and str(os.getuid()) in os.path.basename(where),
           f"without XDG_RUNTIME_DIR, the temporary folder with the user's id: {where}")
    expect(not where.startswith(fixture.deck.ROOT), "never inside a checkout")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
