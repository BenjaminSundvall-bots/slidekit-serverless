"""./slide copy: a slide copied to a folder of its own, with a fresh id."""
from deck import copy_slide, folder_of, id_of, record

WRITES = True


def add(sub):
    p = sub.add_parser("copy", prog="./slide copy", help="copy a slide to a folder of its own",
                       description="Copy a slide of the library, its folder and every file in it, with a fresh id, into the folder of that id "
                                   "in TOPIC (default: the original's). The copy says what it was copied from (data-copy-of). Nothing refers to the "
                                   "copy until a presentation is given it.")
    p.add_argument("slide")
    p.add_argument("copy", nargs="?", metavar="TOPIC")


def run(args, argv):
    made, written = copy_slide(args.slide, args.copy)
    record(written, f"slide: {folder_of(made)} copied from {folder_of(args.slide)}")
    print(f"copied slides/{folder_of(args.slide)} -> slides/{folder_of(made)}, id {id_of(made)}")
