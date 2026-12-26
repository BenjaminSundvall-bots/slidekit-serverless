"""./slide shot: one slide drawn to a PNG (app/backend/shot.py has its own parser)."""


def add(sub):
    sub.add_parser("shot", prog="./slide shot", add_help=False, help="draw one slide to a PNG (for Claude to look at)",
                   description="./slide shot <presentation> <n | id | topic/name> [--staged] [--final] [--out FILE]; ./slide shot --help says more.")


def forward(argv):
    import shot  # app/backend/shot.py: it starts a server of its own and draws through the thumbnail renderer
    return shot.main(argv[1:])
