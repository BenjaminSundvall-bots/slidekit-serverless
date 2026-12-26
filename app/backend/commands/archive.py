"""./slide archive: a presentation left out of the library page's list (--undo: back in it)."""
from deck import set_archived

WRITES = True


def add(sub):
    p = sub.add_parser("archive", prog="./slide archive", help="leave a presentation out of the library page's list",
                       description='Mark a presentation as archived ("archived": true in its file); its slides stay searchable.')
    p.add_argument("presentation")
    p.add_argument("--undo", action="store_true")


def run(args, argv):
    set_archived(args.presentation, not args.undo)
    print(f"{args.presentation} is {'no longer ' if args.undo else ''}archived")
