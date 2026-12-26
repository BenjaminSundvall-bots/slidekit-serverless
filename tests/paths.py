"""Where the checks find the tool: every check and helper here imports this first (`import paths`), so that
`python -B tests/<x>-check.py`, the suite and `./slide check` find the tool's own Python alike, with nothing set
outside. It puts the tool's Python (deck.py, serve.py and the rest) on the import path behind tests/ itself, and
scripts/ behind that (the developer's helpers a check tries: migrate.py).
"""
import os
import sys

TESTS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TESTS)
BACKEND = os.path.join(ROOT, "app", "backend")  # the tool's own Python
SCRIPTS = os.path.join(ROOT, "scripts")  # the developer's helpers

for folder in (SCRIPTS, BACKEND):  # (each put right behind tests/: BACKEND ends up first)
    if folder not in sys.path:
        sys.path.insert(1, folder)
