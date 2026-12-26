"""./slide bench: speed, memory and size measured (scripts/bench.py, from a checkout only)."""
import os
import subprocess
import sys

import deck
from deck import PLAYWRIGHT


def add(sub):
    sub.add_parser("bench", prog="./slide bench", add_help=False, help="measure speed, memory and size on generated data (docs/BENCH.md); --compare FILE or a tag",
                   description="./slide bench [--rounds N] [--data one,talk,long,library] [--only opening,working,memory,size] [--compare FILE|TAG]; ./slide bench --help says more.")


def forward(argv):
    # scripts/bench.py: its own servers and a headless browser, on libraries it generates in a temporary folder; a
    # developer's tool, so in a checkout only (an installed package has no scripts/)
    bench = os.path.join(deck.ROOT, "scripts", "bench.py")
    if not os.path.isfile(bench):
        print("slide bench: the benchmark runs from a checkout of the tool (git clone), not from an installed package.", file=sys.stderr)
        return 1
    return subprocess.run(["uv", "run", "--offline", "--quiet", "--with", PLAYWRIGHT, "python", "-B", bench, *argv[1:]]).returncode
