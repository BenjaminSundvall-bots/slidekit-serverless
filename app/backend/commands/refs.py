"""./slide refs: which presentations show a slide."""
from deck import folder_of, id_of, slide_path, users_of


def add(sub):
    p = sub.add_parser("refs", prog="./slide refs", help="say which presentations show a slide")
    p.add_argument("slide")


def run(args, argv):
    slide_path(args.slide)
    users = users_of(args.slide)
    print(f"{folder_of(args.slide)} ({id_of(args.slide)}) is used in " + (", ".join(f"{u['talk']} (slide {u['n']})" for u in users) if users else "no presentation"))
