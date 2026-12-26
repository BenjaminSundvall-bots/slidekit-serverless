"""How far a suite run is and how long it has left: one line, and the same as a small file.

The suite (tests/suite.py) tells a Progress when a run of a check starts and ends. While it goes the Progress draws
one line that updates in place in a terminal (a bar, runs done of all, failures, the time gone and the time left), and
without a terminal adds the count and the time left to each finished check's line. Each time something starts or ends
the state is written to out/progress.json (not in git); `suite.py --status` and `./slide check --status` read it and
print that one line, worked out again for the moment it is asked.

The time left comes from what each run took before, by check and browser (out/times.json's "@history": the last few
runs that passed; their median; a run never seen counts as the median of all), laid out on the lanes that run at once:
what is running first, each with what is left of its time, then the queue in its order on whichever lane is free.
Standard library only; nothing here starts a browser.
"""
import json
import os
import statistics
import sys
import threading
import time

KEPT = 5  # runs remembered for each check and browser
UNKNOWN = 30.0  # seconds for a run when no run at all has been timed
WIDTH = 24  # the bar's cells


def key(task):
    return f"{task['check']} {task['browser']}"


def remember(took, results):
    """Adds each passed run's seconds to took["@history"] ({"check browser": the last few}); a failed run's time (a
    timeout, a crash) says nothing of how long the check takes."""
    history = took.setdefault("@history", {})
    for r in results:
        if r.get("ok"):
            history[key(r)] = (history.get(key(r), []) + [round(r["wall"], 2)])[-KEPT:]
    return took


def expected(keys, took):
    """Each run's expected seconds: the median of its last few, else its last time (a record from before the history
    was kept), else the median of all that are known."""
    history = took.get("@history") or {}
    known = {k: statistics.median(v) for k, v in history.items() if v}
    known.update({k: v for k, v in took.items() if k not in known and isinstance(v, (int, float))})
    typical = statistics.median(known.values()) if known else UNKNOWN
    return {k: float(known.get(k, typical)) for k in keys}


def left(running, queued, jobs):
    """Seconds until everything has run on `jobs` lanes: `running` is what is left of each run under way, `queued` the
    expected seconds of those that wait, in their order, each taken by the lane that is free first."""
    lanes = sorted(running)[-max(1, jobs):] if len(running) > max(1, jobs) else list(running)
    lanes += [0.0] * (max(1, jobs) - len(lanes))
    for seconds in queued:
        lanes.sort()
        lanes[0] += seconds
    return max(lanes)


def remaining(state, now):
    """The seconds a state (as written to the file) has left at `now`. A run past its expected time is given a tenth of
    it more, so the time left does not stand at nothing while something still runs. The machine's pace today counts:
    what the runs that ended took against what they were expected to take (a machine busy with other runs is slower),
    between half and five times."""
    pace = min(5.0, max(0.5, state["took"] / state["meant"])) if state.get("meant") else 1.0
    running = [max(r["expected"] * pace - (now - r["started"]), 0.1 * r["expected"] * pace) for r in state["running"]]
    return left(running, [seconds * pace for seconds in state["queued"]], state["jobs"])


def clock(seconds):
    seconds = max(0, int(round(seconds)))
    return f"{seconds // 3600}:{seconds % 3600 // 60:02d}:{seconds % 60:02d}" if seconds >= 3600 else f"{seconds // 60}:{seconds % 60:02d}"


def bar(done, total, width=WIDTH):
    filled = width * done // total if total else width
    return "[" + "#" * filled + "." * (width - filled) + "]"


def short(state, now):
    """The count and the time left, for the end of a finished check's line."""
    return f"{state['done']} of {state['total']}, about {clock(remaining(state, now))} left"


def line(state, now):
    """The one line: a bar, runs done of all, failures so far, the time gone and the time left."""
    failed = f"{state['failed']} failed" if state["failed"] else "none failed"
    again = f", {state['again']} to run again" if state.get("again") else ""
    if state.get("ended"):
        return f"{bar(state['done'], state['total'])} {state['done']} of {state['total']} runs, {failed}, ended after {clock(state['ended'] - state['began'])}"
    return (f"{bar(state['done'], state['total'])} {state['done']} of {state['total']} runs, {failed}{again}, "
            f"{clock(now - state['began'])} gone, about {clock(remaining(state, now))} left")


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        return True
    return True


def status(path, now=None):
    """The one line for the run the file tells of, or why there is none."""
    try:
        with open(path, encoding="utf-8") as f:
            state = json.load(f)
    except (OSError, ValueError):
        return "suite: no run of several checks has been started in this checkout"
    now = time.time() if now is None else now
    if not state.get("ended") and not alive(state.get("pid", -1)):
        return f"suite: the run ({state['what']}) stopped before its end, at {state['done']} of {state['total']} runs, {state['failed']} failed"
    return f"suite: {state['what']}: {line(state, now)}"


class Progress:
    """A suite run's progress: told of each start and end, it keeps the file and the line."""

    def __init__(self, tasks, jobs, took, path, what, out=None):
        self.out = out or sys.stdout
        self.live = self.out.isatty()
        self.path, self.lock = path, threading.Lock()
        self.expected = expected([key(t) for t in tasks], took)
        self.waiting = [key(t) for t in tasks]  # (in the order they will run)
        self.running = {}
        self.state = {"what": what, "pid": os.getpid(), "began": time.time(), "jobs": max(1, jobs), "total": len(tasks),
                      "done": 0, "failed": 0, "again": 0, "took": 0.0, "meant": 0.0, "running": [], "queued": []}
        self.first = left([], [self.expected[k] for k in self.waiting], jobs)  # (the estimate before anything ran, for the end's line)
        self.stop = threading.Event()
        self._write()
        if self.live:
            threading.Thread(target=self._tick, daemon=True).start()

    def _write(self):
        self.state["running"] = [{"run": k, "started": at, "expected": self.expected[k]} for k, at in self.running.items()]
        self.state["queued"] = [self.expected[k] for k in self.waiting]
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            with open(self.path + ".tmp", "w", encoding="utf-8") as f:
                json.dump(self.state, f)
            os.replace(self.path + ".tmp", self.path)
        except OSError:
            pass  # (the line still shows; only --status goes without)

    def _draw(self):
        self.out.write("\r\033[K" + line(self.state, time.time()))
        self.out.flush()

    def _tick(self):
        while not self.stop.wait(1):
            with self.lock:
                if not self.stop.is_set():
                    self._draw()

    def started(self, task):
        with self.lock:
            if key(task) in self.waiting:
                self.waiting.remove(key(task))
            self.running[key(task)] = time.time()
            self._write()

    def again(self, task):
        """A run that failed goes once more, at the end of the queue."""
        with self.lock:
            self.running.pop(key(task), None)
            self.waiting.append(key(task))
            self.state["again"] += 1
            self._write()

    def ended(self, task, ok, said):
        """A run is over for good; `said` is its line, printed here with the count and the time left."""
        with self.lock:
            began = self.running.pop(key(task), None)
            if began is not None and ok:  # (the pace: a failed run's time says nothing)
                self.state["took"] += time.time() - began
                self.state["meant"] += self.expected[key(task)]
            self.state["done"] += 1
            self.state["failed"] += 0 if ok else 1
            if task.get("again"):
                self.state["again"] = max(0, self.state["again"] - 1)
            self._write()
            if self.live:
                self.out.write("\r\033[K" + said + "\n")
                self._draw()
            else:
                self.out.write(f"{said} ({short(self.state, time.time())})\n")
                self.out.flush()

    def close(self):
        """The run is over (or was stopped): the line is taken away and the file says when it ended."""
        self.stop.set()
        with self.lock:
            self.state["ended"] = time.time()
            self._write()
            if self.live:
                self.out.write("\r\033[K")
                self.out.flush()
        return self.first
