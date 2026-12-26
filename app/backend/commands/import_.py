"""./slide import: a PowerPoint or Beamer file as a new presentation (app/convert/cli.py has its own parser).
(The file's name ends in _: import is a word of Python's.)"""
import sys

from deck import APP


def add(sub):
    sub.add_parser("import", prog="./slide import", add_help=False, help="a PowerPoint (.pptx) or Beamer (.tex) file as a new presentation, with a report of what was not carried",
                   description="./slide import <file.pptx | file.tex> [--as <name>] [--plain | --theme]")


def forward(argv):
    sys.path.insert(0, APP)  # app/convert/, the converters' front: its command line
    from convert import cli
    return cli.main(argv[1:])
