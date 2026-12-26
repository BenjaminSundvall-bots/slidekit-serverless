"""./slide add: slides of the library shown in a presentation."""
from deck import add_reference

WRITES = True


def add(sub):
    p = sub.add_parser("add", prog="./slide add", help="show slides of the library in a presentation",
                       description="Add references to slides to a presentation's outline: last, at slide number --at, or last in --section.")
    p.add_argument("presentation")
    p.add_argument("slides", nargs="+", help="each its id, or its folder <topic>/<id>")
    p.add_argument("--at", type=int, metavar="N")
    p.add_argument("--section", dest="chapter", metavar="TITLE", help="into this section")


def run(args, argv):
    for offset, slide in enumerate(args.slides):
        add_reference(args.presentation, slide, args.at + offset if args.at else None, args.chapter)
        print(f"{args.presentation} shows {slide}")
