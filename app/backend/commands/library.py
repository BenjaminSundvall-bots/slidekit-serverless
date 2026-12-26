"""./slide library: which library is open and how it is kept; init, use, adopt."""
import json
import os
import sys

import deck
import places
from deck import (DEFAULT_LIBRARY, MEDIA, DeckError, configured, git, is_library, library, library_adopt, library_init, media_problems,
                  media_sync, settings, tool_content, top_of)


def add(sub):
    p = sub.add_parser("library", prog="./slide library", help="which library is open; make one of your own",
                       description="Without more: say which library the tools open, and how it is kept. init [PATH] makes a library of your "
                                   "own (default ~/slides): a folder outside the tool's, a git repository of its own, and from then "
                                   "on the one the tools open. use PATH opens another library that exists. adopt moves what is not the demo "
                                   "from the tool's folder into the open library, with its history.")
    p.add_argument("action", nargs="?", choices=("init", "use", "adopt"))
    p.add_argument("path", nargs="?")
    p.add_argument("--tutorial", action="store_true", help="init: start with a copy of the tutorial (the library page offers it too)")
    p.add_argument("--dry-run", action="store_true", help="adopt: only say what would be moved")
    p.add_argument("--keep", action="store_true", help="adopt: leave the files in the tool's folder too")
    p.add_argument("--ask", action="store_true", help="init: ask first, and do nothing when there is nobody to ask (what ./install does)")


def run(args, argv):
    if args.action == "init":
        target = os.path.abspath(os.path.expanduser(args.path or DEFAULT_LIBRARY))
        if args.ask:
            if is_library() or configured().get("library"):
                print(f"install: the library is {deck.HOME}")
                return 0
            if not sys.stdin.isatty():
                print(f"install: slides are kept in the demo library inside the tool for now; ./slide library init makes a library of your own ({target})")
                return 0
            if input(f"Make a library for your slides at {target}? It is a folder and git repository of its own, outside this tool. [Y/n] ").strip().lower() not in ("", "y", "yes"):
                print("install: no library made; ./slide library init [PATH] makes one later")
                return 0
        for line in library_init(target, tutorial=args.tutorial):
            print(line)
        talks, topics = tool_content()
        if talks or topics:
            listed = ", ".join(talks + ["slides/" + t for t in topics])
            if args.ask and input(f"Move {listed} from the tool's folder into it, with their history? [Y/n] ").strip().lower() in ("", "y", "yes"):
                for line in library_adopt():
                    print(line)
            else:
                print(f"still in the tool's folder: {listed}; ./slide library adopt moves them into the library, with their history")
    elif args.action == "use":
        target = os.path.abspath(os.path.expanduser(args.path or ""))
        if not args.path or not os.path.isdir(os.path.join(target, "slides")) or not os.path.isdir(os.path.join(target, "presentations")):
            raise DeckError("use: ./slide library use <a folder that holds slides/ and presentations/>")
        os.makedirs(os.path.dirname(deck.CONFIG), exist_ok=True)
        with open(deck.CONFIG, "w", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps({**configured(), "library": target}, indent=2) + "\n")
        print(f"the tools now open {target}")
    elif args.action == "adopt":
        for line in library_adopt(dry=args.dry_run, keep=args.keep):
            print(line)
    else:
        print_library_state()


def print_library_state():
    own = is_library()
    talks, slides = library()
    print(f"library: {deck.HOME}" + ("" if own else "  (the demo library that comes with the tool)"))
    print(f"  {len(talks)} presentation(s), {len(slides)} slide(s)")
    if own:
        conf = settings()
        top = top_of(deck.HOME)
        print("  history: " + (f"its own git repository, {git(deck.HOME, 'rev-list', '--count', 'HEAD')[1].strip() or 0} commits" if top and os.path.realpath(top) == os.path.realpath(deck.HOME)
                               else "not a git repository of its own"))
        media_sync()
        heavy = places.read_json(os.path.join(deck.HOME, MEDIA), {})
        print(f"  saves within {conf['merge_minutes']:g} minutes become one history entry")
        print(f"  not in git: {', '.join(conf['media']['patterns'])} and files over {conf['media']['max_mb']:g} MB; "
              f"{len(heavy)} such file(s), {sum(v.get('size', 0) for v in heavy.values()) / 1048576:.1f} MB, listed in media.json. They need a backup of their own.")
        for problem in media_problems():
            print(f"  ! {problem}")
    else:
        talks_here, topics = tool_content()
        print("  ./slide library init [PATH] makes a library of your own (proposed: ~/slides), outside the tool's folder")
        if talks_here or topics:
            print(f"  not part of the demo and still in the tool's folder: {', '.join(talks_here + ['slides/' + t for t in topics])}; ./slide library adopt moves them, with history")
