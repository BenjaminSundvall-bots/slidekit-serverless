"""./slide tools: the editor's tool registry checked, or written as data (tests/tools-check.py)."""
import os
import subprocess

import deck
from deck import PLAYWRIGHT


def add(sub):
    sub.add_parser("tools", prog="./slide tools", add_help=False, help="check the editor's tool registry; --json [PATH] writes every tool as data (for the docs)")


def forward(argv):
    # tests/tools-check.py: the editor page in a headless Chromium (as ./slide shot draws), on a copy of the checks' library
    return subprocess.run(["uv", "run", "--offline", "--quiet", "--with", PLAYWRIGHT, "python", "-B", os.path.join(deck.ROOT, "tests", "tools-check.py"), *argv[1:]]).returncode
