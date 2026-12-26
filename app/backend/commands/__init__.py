"""./slide's commands, one file each (docs/DECISIONS.md, 2026-12-09); app/backend/deck.py's main() runs main(argv) here.

A command's file has add(sub), which registers its parser (what `./slide <command> --help` prints), and either
run(args, argv), given the arguments parsed, or forward(argv), which reads the line itself (a command whose parser
is elsewhere: shot, export, validate …). It may have WRITES = True (refused while the open library is read only:
deck.readonly_said) and usage(args), an exit code when the arguments do not go together, said before anything else.
ORDER is the order the files register in, which is the order `./slide --help` lists the commands in.
A new command is a file here and its name in ORDER; nothing else names it.
"""
import argparse
import importlib
import sys

import deck

ORDER = ("new", "list", "add", "remove", "copy", "move", "move_topic", "delete", "refs", "hide", "search", "archive", "section",
         "check", "library", "shot", "thumbnails", "validate", "format_docs", "tools", "bench", "export", "examples", "import_",
         "fonts", "migrate")


def register(sub, files=ORDER):
    """Each file's parsers added to `sub`, in order: {command: its file's module}."""
    owner = {}
    for name in files:
        module = importlib.import_module("commands." + name)
        before = set(sub.choices)
        module.add(sub)
        owner.update({command: module for command in sub.choices if command not in before})
    return owner


def main(argv):
    parser = argparse.ArgumentParser(prog="deck.py", description="Presentations (presentations/<name>.json) and the slides they name by id "
                                     "(a folder each, slides/<topic>/<id>/slide.html). A slide is given as its id, or its folder <topic>/<id>.")
    sub = parser.add_subparsers(dest="command", required=True)
    owner = register(sub)
    if argv and hasattr(owner.get(argv[0]), "forward"):
        return owner[argv[0]].forward(argv)
    args = parser.parse_args(argv)
    command = owner[args.command]
    if hasattr(command, "usage"):
        said = command.usage(args)
        if said is not None:
            return said
    if getattr(command, "WRITES", False) and deck.readonly_said():
        print(f"slide: {deck.readonly_said()}", file=sys.stderr)
        return 1

    try:
        done = command.run(args, argv)
    except deck.DeckError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0 if done is None else done
