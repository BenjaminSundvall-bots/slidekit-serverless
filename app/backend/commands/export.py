"""./slide export: one file to share (app/convert/cli.py has its own parser)."""
import sys

from deck import APP


def add(sub):
    sub.add_parser("export", prog="./slide export", add_help=False, help="one file to share: the presentation as one HTML file, or a PDF",
                   description="./slide export <presentation> [--with-notes] [--pdf [--slides-only]] …; ./slide export --help says more.")


def forward(argv):
    sys.path.insert(0, APP)  # app/convert/: every output format (html_out.py the one HTML file and its PDF)
    from convert import cli
    return cli.export(argv[1:])
