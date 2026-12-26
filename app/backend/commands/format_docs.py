"""./slide format-docs: format/SPEC.md's reference sections from the schemas (format/docs.py has its own parser)."""
import os
import sys

import deck


def add(sub):
    sub.add_parser("format-docs", prog="./slide format-docs", add_help=False, help="write format/SPEC.md's reference sections from the schemas (--check: are they up to date?)")


def forward(argv):
    sys.path.insert(0, os.path.join(deck.ROOT, "format"))
    import docs  # format/docs.py
    return docs.main(argv[1:])
