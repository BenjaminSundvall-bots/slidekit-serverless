"""./slide validate: the library against the format (format/validate.py has its own parser)."""
import os
import sys

import deck


def add(sub):
    sub.add_parser("validate", prog="./slide validate", add_help=False, help="check the library against the format (format/SPEC.md): file:line, errors and warnings",
                   description="./slide validate [<library>] [--quiet] [--json]")


def forward(argv):
    sys.path.insert(0, os.path.join(deck.ROOT, "format"))
    import validate  # format/validate.py: the format's own validator, the standard library only
    rest = argv[1:]
    return validate.main(rest if any(not a.startswith("--") for a in rest) else rest + [deck.HOME])
