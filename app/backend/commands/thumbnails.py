"""./slide thumbnails: the slides' own pictures that are missing (app/backend/shot.py has its own parser)."""


def add(sub):
    sub.add_parser("thumbnails", prog="./slide thumbnails", add_help=False, help="draw the slides' own pictures (thumbnail.png in each folder) that are missing",
                   description="./slide thumbnails [--all] [--no-commit]: one commit; ./slide thumbnails --help says more.")


def forward(argv):
    import shot
    return shot.own_pictures(argv[1:])
