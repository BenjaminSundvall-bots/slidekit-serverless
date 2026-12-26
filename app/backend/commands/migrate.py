"""./slide migrate: a library in format 1 brought to format 2.0 (scripts/migrate.py, from a checkout only)."""
import os
import sys

import deck


def add(sub):
    sub.add_parser("migrate", prog="./slide migrate", add_help=False, help="a library in format 1 brought to format 2.0, every thing on a slide in its wrapper "
                   "(kept until after Slide as a Page; removed then)",
                   description="./slide migrate [--library DIR] [SLIDE ...] [--dry-run] [--allow-listed]; ./slide migrate --help says more.")


def forward(argv):
    # scripts/migrate.py: the one reader of format 1's form, a developer's script kept until after Slide as a Page: from a checkout only
    if not os.path.isfile(os.path.join(deck.ROOT, "scripts", "migrate.py")):
        print("slide migrate: migrate from a checkout of the tool (git clone); an installed package cannot migrate a library.", file=sys.stderr)
        return 1
    sys.path.append(os.path.join(deck.ROOT, "scripts"))
    import migrate
    return migrate.main(argv[1:])
