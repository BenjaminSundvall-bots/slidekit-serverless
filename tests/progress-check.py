#!/usr/bin/env python3
"""The suite's progress line: the arithmetic of the time left, the words, and the file --status reads.

Plain Python, no browser: tests/progress.py is given made-up times and a made-up run. Checked: a run's expected
time is the median of its last few, an old record's single time where there is no history, and the median of all for
a run never seen; the time left lays the queue on the lanes that run at once, after what is running; a run past its
time still counts for something; the line's words; without a terminal each finished run's line carries the count
and the time left and nothing is drawn in place; the file says the same as the line, and --status says a run that
stopped before its end. Run by `./slide check --browser`.

usage: progress-check.py
"""
import io
import json
import os
import sys
import tempfile

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
import progress  # noqa: E402
from fixture import expect  # noqa: E402


def main():
    # What a run is expected to take.
    took = {"a chromium": 99, "old chromium": 40, "@history": {"a chromium": [10, 50, 20, 30, 1000], "b chromium": [8, 12]}}
    got = progress.expected(["a chromium", "b chromium", "old chromium", "new firefox"], took)
    expect(got == {"a chromium": 30.0, "b chromium": 10.0, "old chromium": 40.0, "new firefox": 30.0},
           f"the median of the last few; an old record's one time; a run never seen as the median of all: {got}")
    expect(progress.expected(["x chromium"], {}) == {"x chromium": progress.UNKNOWN}, "with nothing timed at all, a run counts as half a minute")
    kept = progress.remember({}, [{"check": "a", "browser": "chromium", "ok": True, "wall": float(n)} for n in range(8)]
                             + [{"check": "a", "browser": "chromium", "ok": False, "wall": 300.0}])
    expect(kept["@history"] == {"a chromium": [3.0, 4.0, 5.0, 6.0, 7.0]}, f"the last five passed runs are remembered, a failed one's time is not: {kept}")

    # The time left, on the lanes that run at once.
    expect(progress.left([], [30, 20, 10], 1) == 60, "one lane: the sum")
    expect(progress.left([], [30, 20, 10], 2) == 30, f"two lanes, the longest first: 30 beside 20 + 10: {progress.left([], [30, 20, 10], 2)}")
    expect(progress.left([], [10, 10, 10, 10], 4) == 10 and progress.left([], [10, 10, 10, 10, 10], 4) == 20, "four lanes: four at once, the fifth after")
    expect(progress.left([25, 5], [10, 10], 2) == 25, f"what is running comes first: 25 beside 5 + 10 + 10: {progress.left([25, 5], [10, 10], 2)}")
    expect(progress.left([], [], 3) == 0, "nothing left: no time")
    state = {"what": "made up", "pid": os.getpid(), "began": 1000.0, "jobs": 2, "total": 10, "done": 4, "failed": 1, "again": 1,
             "running": [{"run": "a chromium", "started": 1090.0, "expected": 30.0}, {"run": "b chromium", "started": 1040.0, "expected": 20.0}],
             "queued": [15.0, 10.0]}
    # (at 1100: a has 20 left, b is 40 past its 20 and counts 2; the queue of 15 and 10 goes after b: 27 beside 20)
    expect(abs(progress.remaining(state, 1100.0) - 27.0) < 0.01, f"a run past its time counts a tenth of it: {progress.remaining(state, 1100.0)}")
    # (the runs that ended took 60 s where 40 were expected: everything counts one and a half times; a has 35 left, b 3,
    # the queue 22.5 and 15: 3 + 22.5 beside 35, then 15 after the 25.5)
    slow = progress.remaining({**state, "took": 60.0, "meant": 40.0}, 1100.0)
    expect(abs(slow - 40.5) < 0.01, f"a machine slower today than the record: the time left grows by the pace of the runs that ended: {slow}")
    expect(abs(progress.remaining({**state, "running": [], "queued": [10.0], "took": 900.0, "meant": 10.0}, 1100.0) - 50.0) < 0.01, "the pace is at most five times")

    # The words.
    expect(progress.clock(0) == "0:00" and progress.clock(59.6) == "1:00" and progress.clock(605) == "10:05" and progress.clock(3725) == "1:02:05", "times as m:ss and h:mm:ss")
    said = progress.line(state, 1100.0)
    expect(said == "[#########...............] 4 of 10 runs, 1 failed, 1 to run again, 1:40 gone, about 0:27 left", f"the line: {said}")
    expect(progress.short(state, 1100.0) == "4 of 10, about 0:27 left", f"the short form: {progress.short(state, 1100.0)}")
    expect(progress.bar(0, 0) == "[" + "#" * progress.WIDTH + "]" and progress.bar(10, 10).count("#") == progress.WIDTH, "the bar is full at the end, and with nothing to run")

    # A run, without a terminal: one line a finished run, nothing in place; the file as it goes.
    folder = tempfile.mkdtemp(prefix="slide-deck-progress-check-")
    path, out = os.path.join(folder, "out", "progress.json"), io.StringIO()
    tasks = [{"check": c, "browser": "chromium"} for c in ("a", "b", "c")]
    shown = progress.Progress(tasks, 2, took, path, "made up", out=out)
    read = lambda: json.load(open(path, encoding="utf-8"))  # noqa: E731
    expect(read()["total"] == 3 and read()["queued"] == [30.0, 10.0, 30.0] and read()["done"] == 0, f"the file at the start: {read()}")
    expect(abs(shown.first - 40.0) < 0.01, f"the estimate at the start: 30 + 10 beside 30: {shown.first}")
    shown.started(tasks[0])
    shown.started(tasks[1])
    expect([r["run"] for r in read()["running"]] == ["a chromium", "b chromium"] and read()["queued"] == [30.0], f"two running, one waiting: {read()}")
    shown.again(tasks[1])
    expect(read()["again"] == 1 and read()["queued"] == [30.0, 10.0] and read()["done"] == 0, f"one that failed waits again, and is not done: {read()}")
    shown.ended(tasks[0], True, "a [chromium]: ok in 1.0 s")
    shown.started({**tasks[1], "again": "why"})
    shown.ended({**tasks[1], "again": True}, False, "b [chromium]: FAILED twice (1)")
    lines = out.getvalue().splitlines()
    expect(len(lines) == 2 and lines[0].startswith("a [chromium]: ok in 1.0 s (1 of 3, about ") and lines[1].startswith("b [chromium]: FAILED twice (1) (2 of 3, about ")
           and "\r" not in out.getvalue() and "\033" not in out.getvalue(), f"without a terminal: a line a finished run, with the count and the time left, nothing in place: {lines}")
    expect(read()["failed"] == 1 and read()["again"] == 0 and read()["done"] == 2, f"the file after two: {read()}")
    expect(progress.status(path).startswith("suite: made up: [################........] 2 of 3 runs, 1 failed, "), f"--status while it runs: {progress.status(path)}")
    shown.ended(tasks[2], True, "c [chromium]: ok in 1.0 s")
    shown.close()
    expect("ended after" in progress.status(path) and "3 of 3 runs, 1 failed" in progress.status(path), f"--status after the end: {progress.status(path)}")
    state = read()
    del state["ended"]
    state["pid"] = 2 ** 22 + 12345  # (no such process)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(state, f)
    expect("stopped before its end" in progress.status(path), f"--status of a run that was stopped: {progress.status(path)}")
    expect("no run" in progress.status(os.path.join(folder, "none.json")), "--status with no file")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
