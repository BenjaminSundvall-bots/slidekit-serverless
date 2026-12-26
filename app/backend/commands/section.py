"""./slide section: a presentation's sections listed, made or renamed."""
from deck import DeckError, chapter_add, chapter_rename, load, walk


def add(sub):
    p = sub.add_parser("section", prog="./slide section", help="list or make sections",
                       description="A section is an item of the outline with a title and items of its own. Without more: list them. "
                                   "add \"Title\" [first [last]] makes one (around those slides); rename <section> \"Title\" renames one.")
    p.add_argument("presentation")
    p.add_argument("names", nargs="*")


def run(args, argv):
    name, given = args.presentation, args.names
    manifest = load(name)
    if not given:
        tops = [item for item in manifest["outline"] if "chapter" in item]
        for n, item in enumerate(tops, start=1):
            print(f"{n}  {item['chapter']}  ({len(list(walk(item['items'])))} slides)")
        if not tops:
            print(f"{name} has no sections")
    elif given[0] == "add" and 2 <= len(given) <= 4:
        chapter_add(name, given[1], *[int(n) for n in given[2:]])
        print(f"{name} has the section '{given[1]}'")
    elif given[0] == "rename" and len(given) == 3:
        chapter_rename(name, given[1], given[2])
        print(f"the section is called '{given[2]}'")
    else:
        raise DeckError('use: section <presentation> [add "Title" [first [last]] | rename <section> "Title"]')
