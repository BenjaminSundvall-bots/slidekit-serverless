#!/usr/bin/env python3
"""Which commit broke a check: git bisect, always in a throw-away clone, never in the repository itself.

On 2026-12-04 a `git bisect run` in the shared repository leaked GIT_DIR into the checks' fixtures, which set
core.bare=true in the shared config. This helper clones the repository into a temporary folder, runs every git
command and every check there with no GIT_* variable in its environment, and says afterwards whether the
repository's own config is as it was. At each commit the check is run as that commit wrote it (a commit without
it is skipped); vendor/ is lent from here. First it makes sure the check fails at BAD and passes at GOOD.

usage: find-break.py GOOD [--bad REV] CHECK [ARGS...]  e.g. find-break.py 854de1b editor
       find-break.py GOOD [--bad REV] --command "SHELL"  any command: 0 is good, anything else bad, 125 skips
       [--keep] keeps the clone and says where it is
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
sys.path.insert(1, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "backend"))
import deck  # noqa: E402
import slot  # noqa: E402

CLEAN = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}  # (GIT_DIR leaking is what went wrong once)


def git(where, *args, check=True):
    return subprocess.run(["git", "-C", where, *args], env=CLEAN, capture_output=True, text=True, check=check).stdout.strip()


def step(args):
    """One commit, in the clone (the current folder): 0 good, 1 bad, 125 skip, as git bisect run reads them."""
    if args.command:
        code = subprocess.run(args.command, shell=True, env=CLEAN).returncode
        return 125 if code == 125 else (0 if code == 0 else 1)
    # (tests/ since the folder split of 2026-12-09; scripts/ in the commits before it)
    script = next((s for s in (os.path.join(folder, f"{args.check}-check.py") for folder in ("tests", "scripts")) if os.path.isfile(s)), None)
    if not script:
        print(f"bisect: no {args.check}-check.py at this commit: skipped", flush=True)
        return 125
    plain = "playwright" not in open(script, encoding="utf-8").read()
    command = ([sys.executable] if plain else ["uv", "run", "--quiet", "--with", deck.PLAYWRIGHT, "python"]) + ["-B", script, *args.rest]
    return 0 if subprocess.run(command, env=CLEAN).returncode == 0 else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("good")
    parser.add_argument("check", nargs="?")
    parser.add_argument("--bad", default="HEAD")
    parser.add_argument("--command")
    parser.add_argument("--keep", action="store_true")
    parser.add_argument("--step", action="store_true", help=argparse.SUPPRESS)
    args, args.rest = parser.parse_known_args()  # (what follows the check is the check's own)
    if args.step:
        return step(args)
    if bool(args.check) == bool(args.command):
        parser.error("name a check or give --command, one of the two")
    # The whole bisect is one check run: it holds the machine's slot at the lowest priority (app/backend/slot.py), and the
    # checks it runs at each commit are in it (the mark goes into their environment too).
    if not slot.take(" ".join(["find-break.py", *sys.argv[1:]])):
        return slot.NO_WAIT
    slot.lower()
    CLEAN[slot.MARK] = os.environ[slot.MARK]
    began, code = time.time(), 1
    try:
        code = bisect(args)
    finally:
        browser = args.rest[args.rest.index("--browser") + 1] if "--browser" in args.rest[:-1] else "chromium"
        slot.log(f"find-break {args.good}..{args.bad} {args.check or args.command}", browser, 1, 1, int(code == 0), time.time() - began)
        slot.release()
    return code


def bisect(args):
    good, bad = git(deck.ROOT, "rev-parse", args.good + "^{commit}"), git(deck.ROOT, "rev-parse", args.bad + "^{commit}")
    config = os.path.join(git(deck.ROOT, "rev-parse", "--git-common-dir"), "config")
    config = config if os.path.isabs(config) else os.path.join(deck.ROOT, config)
    with open(config, encoding="utf-8") as f:
        before = f.read()
    scratch = tempfile.mkdtemp(prefix="slide-deck-bisect-")
    clone = os.path.join(scratch, "repository")
    try:
        subprocess.run(["git", "clone", "--quiet", "--no-local", "--no-checkout", deck.ROOT, clone], env=CLEAN, check=True)
        if os.path.isdir(os.path.join(deck.ROOT, "vendor")):
            os.symlink(os.path.join(deck.ROOT, "vendor"), os.path.join(clone, "vendor"))
        again = [sys.executable, "-B", os.path.abspath(__file__), "--step", good] + (["--command", args.command] if args.command else [args.check, *args.rest])
        for rev, want, word in ((bad, 1, "fails"), (good, 0, "passes")):
            git(clone, "checkout", "--quiet", "--force", rev)
            print(f"bisect: {rev[:7]} should be where it {word}…", flush=True)
            got = subprocess.run(again, cwd=clone, env=CLEAN).returncode
            if got != want:
                print(f"bisect: it {'passes' if got == 0 else 'fails' if got == 1 else 'cannot run'} at {rev[:7]}: nothing to look for")
                return 1
        git(clone, "bisect", "start", bad, good)
        run = subprocess.run(["git", "-C", clone, "bisect", "run", *again], env=CLEAN, capture_output=True, text=True, cwd=clone)
        if "could be any of" in run.stdout or not re.search(r"is the first .?bad.? commit", run.stdout):
            print(run.stdout[-2000:])  # (skipped commits around it, or something went wrong: git's own words)
            return 1
        culprit = git(clone, "rev-parse", "refs/bisect/bad")
        print("bisect: the first commit where it fails:\n" + git(clone, "show", "--stat", "--format=%h %ad %an%n%n    %s%n", "--date=short", culprit))
        return 0
    finally:
        with open(config, encoding="utf-8") as f:
            if f.read() != before:
                print(f"bisect: ! the repository's config changed during the bisect: look at {config}", file=sys.stderr)
        if args.keep:
            print(f"bisect: the clone is kept in {clone}")
        else:
            shutil.rmtree(scratch, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
