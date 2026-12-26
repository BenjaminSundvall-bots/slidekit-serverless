"""./slide check: a presentation (or all) looked at before presenting; with a tier, the tool's own checks (tests/suite.py)."""
import os
import re
import subprocess
import sys
import time

import deck
from deck import PLAYWRIGHT, DeckError, check, check_library, count_steps, eventlist, folder_of, is_examples, is_missing, load, names, read_slide, walk


def add(sub):
    p = sub.add_parser("check", prog="./slide check", help="check a presentation before presenting",
                       description="Look for slides an outline names that are not in the library and assets a slide uses that are missing. "
                                   "With --browser, also open each presentation in a headless browser and try it, and run every one of "
                                   "the tool's own checks in Chromium and Firefox (tests/suite.py); --quick runs the core ones in "
                                   "Chromium; --affected those the files changed since main can touch.")
    p.add_argument("presentation", nargs="?")
    tier = p.add_mutually_exclusive_group()
    tier.add_argument("--browser", action="store_true", help="the presentations in a browser, and every check in both browsers")
    tier.add_argument("--quick", action="store_true", help="the core checks, Chromium")
    tier.add_argument("--affected", action="store_true", help="the checks the changes since main can touch")
    p.add_argument("--shots", metavar="DIR")
    p.add_argument("--jobs", type=int, help="checks run at once (default 2, or SLIDE_DECK_JOBS)")
    p.add_argument("--no-wait", action="store_true", help="when the machine's check slots are taken (6, or SLIDE_DECK_SLOTS; a bench takes them all), end at once with exit code 75 "
                   "instead of waiting (or SLIDE_DECK_NO_WAIT=1)")
    p.add_argument("--time", action="store_true", help="the time the checks took in this checkout (out/TEST-TIME.md): today's runs, and each day of the last week")
    p.add_argument("--status", action="store_true", help="one line on the run of the tool's checks under way in this checkout, or the last one: "
                   "runs done of all, failures, the time gone and the time left")


def run(args, argv):
    import slot  # app/backend/slot.py: one check run at a time on the machine, at the lowest priority, written down
    if args.time:
        print(slot.summary())
        return 0
    if args.status:  # (the suite keeps the state and the words: tests/progress.py)
        return subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "tests", "suite.py"), "--status"]).returncode
    failed = False
    if not args.presentation:
        wrong = check_library()
        for problem in wrong:
            print(f"library: ! {problem}")
        failed = bool(wrong)
    # (With --browser, the open library's presentations are walked here; the tool's examples are walked by the suite.)
    walk_talks = args.browser and (args.presentation or not is_examples())
    tier = "full" if args.browser else "quick" if args.quick else "affected" if args.affected else None
    if walk_talks or (tier and not args.presentation):
        # Browsers from here: this process holds the slot, and what it starts (browser-check, the suite) is in it.
        if not slot.take(" ".join(["slide", *argv]), wait=False if args.no_wait else None):
            return slot.NO_WAIT
        slot.lower()
    walked, began = [], time.time()
    for name in [args.presentation] if args.presentation else names():
        problems = check(name)
        print(f"{name}: " + ("in order" if not problems else f"{len(problems)} thing(s) to look at"), flush=True)
        for problem in problems:
            print(f"  ! {problem}")
        failed = failed or bool(problems)
        for hint in hints(name):
            print(f"  · {hint}")  # (a hint, not a problem: the check does not fail)
        if walk_talks:
            command = ["uv", "run", "--quiet", "--with", PLAYWRIGHT, "python", "-B", os.path.join(deck.ROOT, "tests", "browser-check.py"), name]
            if args.shots:
                command += ["--shots", args.shots]
            walked.append(subprocess.run(command).returncode == 0)
            failed = not walked[-1] or failed
    if walked:  # (the suite writes its own line)
        slot.log(f"browser-check of {len(walked)} presentation(s)", "chromium", 1, len(walked), sum(walked), time.time() - began)
    if tier and not args.presentation:
        # The tool's own checks (the tool's examples walked among them): tests/suite.py, in parallel.
        command = [sys.executable, "-B", os.path.join(deck.ROOT, "tests", "suite.py"), "--tier", tier] + (["--jobs", str(args.jobs)] if args.jobs else [])
        sys.stdout.flush()
        failed = subprocess.run(command).returncode != 0 or failed
    return 1 if failed else 0


def hints(name):
    """Gentle notes for the author, never a failure: slides whose steps (fragments) outnumber the
    [step] cues in their speaker notes, so the Teleprompter cannot show a cue at every press."""
    out, seen = [], set()
    for entry in walk(load(name)["outline"]):
        slide = entry["slide"]
        if slide in seen or is_missing(slide):
            continue
        seen.add(slide)
        try:
            text = read_slide(slide)
        except (OSError, DeckError):
            continue
        shown = re.sub(r"(?is)<aside\b.*?</aside>|<(code|pre)\b.*?</\1>", " ", text)  # (the slide itself: not its notes, nor code that names the class)
        listed = eventlist()  # (a slide with an events list: its click events are its steps, format/SPEC.md Events)
        steps = listed.clicks(listed.read(text)[0]) if listed.lines_in(text) else count_steps(shown)
        notes = " ".join(re.findall(r"(?is)<aside\b[^>]*class\s*=\s*[\"'][^\"']*\bnotes\b[^\"']*[\"'][^>]*>(.*?)</aside>", text))
        cues = len(re.findall(r"(?i)\[step(?:\s+auto)?\]", notes))  # ([step auto]: the Teleprompter does the click)
        if steps > cues:
            out.append(f"{folder_of(slide)} has {steps} step(s) and {cues} [step] cue(s) in its speaker notes: the Teleprompter shows \"▸ click\" only where there is one")
    return out
