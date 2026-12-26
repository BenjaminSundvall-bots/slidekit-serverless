"""./slide examples: the tool's pitch and tutorial from the library they are written in, or into it (app/backend/examples.py)."""


def add(sub):
    sub.add_parser("examples", prog="./slide examples", add_help=False, help="the tool's pitch and tutorial from the library they are written in (a release step), or into it",
                   description="./slide examples from-library | to-library [--keep <topic>]")


def forward(argv):
    import examples  # app/backend/examples.py
    return examples.main(argv[1:])
