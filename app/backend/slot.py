#!/usr/bin/env python3
"""At most 6 check runs at once on this machine, at the lowest CPU priority, each run written down (Benjamin, 2026-12-09;
4 until 2026-12-22, when all four taken left the 16 cores about 90 per cent idle; memory is the tighter limit, so 6).

The checks took every core, ran the fan at full and slowed his work. So every entry that starts browser checks
(`./slide check`, tests/suite.py, a `*-check.py` started by hand through fixture.py, scripts/find-break.py,
scripts/parity.py) first takes one of the machine's slots, and `./slide bench` takes them all:

- The slots are lock files shared by every checkout and worktree of the tool for this user on this machine, in
  `$XDG_RUNTIME_DIR` (else the temporary folder, with the uid in the names): `slide-deck-check.lock` is slot 1,
  `slide-deck-check-2.lock` … slot 2 …, and `slide-deck-check.gate` lets one run at a time choose. They are held with
  `fcntl.flock`: the kernel frees them when the run ends or dies, so a lock is never stale. The holder writes its
  line (pid, start, folder, command) into what it holds, for a run that waits to say whom it waits for.
- How many: SLIDE_DECK_SLOTS (default 6; 1 is one run at a time). A run takes the gate, the first free slot of its
  1…N without waiting, and lets the gate go. When none is free it waits, saying so in one line that names the runs
  holding them, and looks again every half second; with --no-wait or SLIDE_DECK_NO_WAIT=1 it ends at once with exit
  code 75 (NO_WAIT) instead.
- The bench runs alone: it takes the gate and keeps it, so no new run starts, then waits for every slot file there
  is (all N, and any a run with a larger N made) and holds them all. A run that comes meanwhile waits on the gate and
  says it waits for the bench. Nothing deadlocks when runs use different numbers: a run holds one slot at most, never
  waits while it holds one, and holds the gate only while it looks; runs with N = 2 beside runs with N = 4 share slots
  1 and 2, so at most the larger number run at once.
- Whatever the holder starts inherits SLIDE_DECK_CHECK_SLOT (the holder's pid) and does not wait for it.
- The run drops to the lowest CPU priority (`nice -n 19`, os.nice) before it starts anything; its children
  inherit it. ./slide bench holds the slots without it (it measures speed).
- Workers: 2 unless asked (`--jobs N`, SLIDE_DECK_JOBS=N).
- Each run appends one line to out/TEST-TIME.md of the checkout it ran in (git-ignored); `./slide check --time`
  totals it: today's runs, and each day of the last week.

Windows has no fcntl: there the runs go on without the slot, said in one line (the checks run on Linux and macOS).
Standard library only, and nothing of the tool's: find-break and bench use it as it is.
"""
import datetime
import os
import re
import sys
import tempfile
import time

try:
    import fcntl
except ImportError:  # (Windows)
    fcntl = None

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))  # (deck.ROOT, without importing deck)
MARK = "SLIDE_DECK_CHECK_SLOT"  # the holder's pid, in the environment of everything it starts
NO_WAIT = 75  # the exit code of a run that would have waited (EX_TEMPFAIL)
JOBS = 2
SLOTS = 6
LOG = os.path.join("out", "TEST-TIME.md")
HEAD = "| Ended | What ran | Browser | Workers | Runs | Passed | Wall |"
LINE = re.compile(r"pid (\d+), started (.+?), in (.+?): (.*)")
_held = {}


def _stem():
    """The lock files' folder and name without the ending: one set per user and machine, shared by every checkout."""
    runtime = os.environ.get("XDG_RUNTIME_DIR")
    if runtime and os.path.isdir(runtime):
        return os.path.join(runtime, "slide-deck-check")
    uid = os.getuid() if hasattr(os, "getuid") else os.environ.get("USERNAME", "user")
    return os.path.join(tempfile.gettempdir(), f"slide-deck-check-{uid}")


def path(number=1):
    """Slot `number`'s lock file (slot 1 has the one file's name of the single slot before)."""
    return _stem() + (".lock" if number == 1 else f"-{number}.lock")


def gate():
    return _stem() + ".gate"


def slots():
    """How many check runs at once: SLIDE_DECK_SLOTS, else SLOTS."""
    try:
        return max(1, int(os.environ.get("SLIDE_DECK_SLOTS") or SLOTS))
    except ValueError:
        return SLOTS


def _known():
    """Every slot's number: 1…slots(), and any a run with a larger number made (the bench waits for those too)."""
    folder, stem = os.path.split(_stem())
    found = set(range(1, slots() + 1))
    try:
        for name in os.listdir(folder):
            m = re.fullmatch(re.escape(stem) + r"-(\d+)\.lock", name)
            if m:
                found.add(int(m.group(1)))
    except OSError:
        pass
    return sorted(found)


def jobs():
    """Workers by default: SLIDE_DECK_JOBS, else 2."""
    try:
        return max(1, int(os.environ.get("SLIDE_DECK_JOBS") or JOBS))
    except ValueError:
        return JOBS


def waits():
    """Whether a run waits for the slot by default (SLIDE_DECK_NO_WAIT=1: it does not)."""
    return os.environ.get("SLIDE_DECK_NO_WAIT", "") in ("", "0")


def holder(file=None):
    """The line a holder wrote in a lock file (slot 1's by default): {"pid", "started", "folder", "command"}, or {}."""
    try:
        with open(file or path(), encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return {}
    m = LINE.match(text.strip())
    return {"pid": int(m.group(1)), "started": m.group(2), "folder": m.group(3), "command": m.group(4)} if m else {}


def holders(files=None):
    """The runs holding the gate or a slot, each once: [holder]."""
    seen = {}
    for file in files or [gate()] + [path(n) for n in _known()]:
        h = holder(file)
        if h:
            seen.setdefault(h["pid"], h)
    return list(seen.values())


def _alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        return True  # (there, someone else's)
    return True


def inherited():
    """Whether this process was started by the run that holds the slot (it must not wait for its own parent)."""
    mark = os.environ.get(MARK, "")
    return mark.isdigit() and int(mark) in {h["pid"] for h in holders()} and _alive(int(mark))


def said(runs):
    """The runs named for a waiting message."""
    return ("; ".join(f"the {'bench' if r['command'].startswith('bench') else 'check run'} started {r['started']} in {r['folder']} ({r['command']})"
                      for r in runs) or "another check run (it has not said what it is yet)")


def _open(file):
    return os.open(file, os.O_RDWR | os.O_CREAT, 0o600)


def _free(fd):
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


def _let_go(fds):
    for fd in fds:
        try:
            os.ftruncate(fd, 0)
        except OSError:
            pass
        os.close(fd)


def take(command, wait=None, every=False):
    """Takes a slot for this process (`every`: all of them, for the bench): True when it holds it, or its parent does;
    False when they are taken and it does not wait (the caller ends with NO_WAIT). Waits otherwise, saying so in one
    line naming the runs it waits for. `command` is what the holder's line says this run is."""
    if inherited() or _held:
        return True
    wait = waits() if wait is None else wait
    line = f"pid {os.getpid()}, started {datetime.datetime.now():%Y-%m-%d %H:%M}, in {ROOT}: {command}\n".encode()
    if fcntl is None:
        print("slot: this system has no file locks (fcntl): the checks run without waiting for others", flush=True)
        _held["fds"] = []
        os.environ[MARK] = str(os.getpid())
        return True
    told = set()
    while True:
        door = _open(gate())
        if not _free(door):  # (a bench holds it, or another run is choosing for a moment: only the bench writes its line)
            bench = holders([gate()])
            if bench and not wait:
                os.close(door)
                print(f"slot: not waiting (--no-wait): {said(bench)} holds every slot; exit {NO_WAIT}", flush=True)
                return False
            if bench and "gate" not in told:
                print(f"slot: waiting for {said(bench)}, which runs alone; this run goes on when it ends", flush=True)
                told.add("gate")
            fcntl.flock(door, fcntl.LOCK_EX)
        os.ftruncate(door, 0)  # (a crashed bench's line is not left to be said)
        if every:
            os.write(door, line)  # (said to a run that comes meanwhile)
            fds = [door]
            for number in _known():
                fd = _open(path(number))
                if not _free(fd):
                    if not wait:
                        os.close(fd)  # (not ours: its holder's line stays)
                        _let_go(fds)
                        print(f"slot: not waiting (--no-wait): {said(holders([path(n) for n in _known()]))} hold(s) a slot; exit {NO_WAIT}", flush=True)
                        return False
                    if "slots" not in told:
                        print(f"slot: the bench runs alone: waiting for {said(holders([path(n) for n in _known()]))} to end; "
                              "no new check run starts meanwhile", flush=True)
                        told.add("slots")
                    fcntl.flock(fd, fcntl.LOCK_EX)
                fds.append(fd)
            break
        fd = None
        for number in range(1, slots() + 1):
            fd = _open(path(number))
            if _free(fd):
                break
            os.close(fd)
            fd = None
        os.close(door)  # (the gate only while choosing)
        if fd is not None:
            fds = [fd]
            break
        busy = holders([path(n) for n in range(1, slots() + 1)])
        if not wait:
            print(f"slot: not waiting (--no-wait): all {slots()} slots are taken by {said(busy)}; exit {NO_WAIT}", flush=True)
            return False
        if "slots" not in told:
            print(f"slot: waiting: all {slots()} slots are taken by {said(busy)}; this run goes on when one is free", flush=True)
            told.add("slots")
        time.sleep(0.5)
    for fd in fds:
        os.ftruncate(fd, 0)
        os.write(fd, line)
    _held["fds"] = fds
    os.environ[MARK] = str(os.getpid())
    return True


def release():
    """Gives the slot (or the bench's slots and the gate) back; the end of the process does too."""
    fds = _held.pop("fds", None)
    if fds is not None:
        _let_go(fds)
        os.environ.pop(MARK, None)


def lower():
    """The lowest CPU priority for this process and all it starts (nice -n 19); nothing where there is none."""
    try:
        os.nice(19 - os.nice(0))
    except (AttributeError, OSError):
        pass


def log(what, browser, workers, runs, passed, wall, root=ROOT):
    """One line in <checkout>/out/TEST-TIME.md: when the run ended, what ran, the browser, workers, runs, passed, wall."""
    file = os.path.join(root, LOG)
    try:
        os.makedirs(os.path.dirname(file), exist_ok=True)
        try:
            with open(file, encoding="utf-8") as f:
                head = HEAD not in f.read()
            start = "\n" if head else ""
        except FileNotFoundError:
            head, start = True, ("# Check runs\n\nOne line per run of the checks in this checkout, written when it ends "
                                 "(app/backend/slot.py). Wall is seconds; `./slide check --time` totals it.\n\n")
        what = what.replace("|", "/")
        with open(file, "a", encoding="utf-8") as f:
            f.write(start + (HEAD + "\n|---|---|---|---:|---:|---:|---:|\n" if head else "")
                    + f"| {datetime.datetime.now():%Y-%m-%d %H:%M} | {what} | {browser} | {workers} | {runs} | {passed} | {wall:.0f} s |\n")
    except OSError as error:
        print(f"slot: {LOG} was not written: {error}", flush=True)


def check(name, argv):
    """A *-check.py started by hand (fixture.py calls this): it holds the slot as a run of its own, at the lowest
    priority, and writes its line when it ends. Nothing when the suite or another holder started it."""
    if os.environ.get("SLIDE_DECK_SUITE") or inherited():
        return
    if not take(" ".join([f"{name}-check.py", *argv])):
        sys.exit(NO_WAIT)
    lower()
    import atexit
    began, state = time.time(), {"code": 0}
    browser = argv[argv.index("--browser") + 1] if "--browser" in argv[:-1] else os.environ.get("SLIDE_DECK_CHECK_BROWSER", "chromium")
    real_exit, real_hook = sys.exit, sys.excepthook

    def noted_exit(code=0):
        state["code"] = code if isinstance(code, int) else (0 if code is None else 1)
        real_exit(code)

    def noted_hook(*error):
        state["code"] = 1
        real_hook(*error)
    sys.exit, sys.excepthook = noted_exit, noted_hook
    _held["check"] = (name, browser, began, state)
    atexit.register(ended)


def ended(code=None):
    """A check started by hand ends (atexit, or fixture.py before its os._exit): its line, once, and the slot back."""
    entry = _held.pop("check", None)
    if entry:
        name, browser, began, state = entry
        code = state["code"] if code is None else code
        log(name, browser, 1, 1, int(code == 0), time.time() - began)
    release()


def _seconds(text):
    s = int(round(text))
    return f"{s} s" if s < 60 else f"{s // 60} min {s % 60} s" if s < 3600 else f"{s // 3600} h {s % 3600 // 60} min"


def rows(root=ROOT):
    """The log's runs: [(datetime, cells, seconds)]; old lines of the first sketch (`- date | … | N s | code`) too."""
    try:
        with open(os.path.join(root, LOG), encoding="utf-8") as f:
            lines = f.read().splitlines()
    except FileNotFoundError:
        return []
    found = []
    for line in lines:
        cells = [c.strip() for c in line.strip().lstrip("-").strip("|").split("|")]
        when = re.fullmatch(r"(\d{4}-\d\d-\d\d) (\d\d:\d\d)", cells[0])
        walls = [m for c in cells if (m := re.fullmatch(r"(\d+(?:\.\d+)?) s", c))]
        if when and walls:
            found.append((datetime.datetime.strptime(cells[0], "%Y-%m-%d %H:%M"), cells, float(walls[-1].group(1))))
    return found


def summary(root=ROOT, today=None):
    """What `./slide check --time` prints: today's runs and their total, then the total of each of the last 7 days."""
    today = today or datetime.date.today()
    runs = rows(root)
    mine = [(when, cells, s) for when, cells, s in runs if when.date() == today]
    lines = [f"Check runs in {os.path.join(root, LOG)}", "",
             f"Today ({today}): {len(mine)} run(s), {_seconds(sum(s for *_, s in mine))}"]
    lines += [f"  {when:%H:%M}  " + (f"{cells[1]} ({cells[2]}), {cells[3]} worker(s), {cells[5]} of {cells[4]} passed, {_seconds(s)}"
                                     if len(cells) == 7 else " | ".join(cells[1:])) for when, cells, s in mine]
    lines += ["", "The last 7 days:"]
    for back in range(7):
        day = today - datetime.timedelta(days=back)
        theirs = [s for when, _c, s in runs if when.date() == day]
        lines.append(f"  {day}  {len(theirs):3} run(s)  {_seconds(sum(theirs))}")
    return "\n".join(lines)


if __name__ == "__main__":
    print(summary())
