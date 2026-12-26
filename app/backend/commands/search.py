"""./slide search: slides found by words."""
from deck import folder_of, search


def add(sub):
    p = sub.add_parser("search", prog="./slide search", help="find slides in the library",
                       description="Find slides by words: in their text, speaker notes and slide notes, their path, and the presentations that use them. Every word must be there.")
    p.add_argument("words", nargs="+")
    p.add_argument("--limit", type=int, default=30)


def run(args, argv):
    found, total = search(" ".join(args.words), args.limit)
    for hit in found:
        used = ", ".join(f"{u['talk']} ({u['n']})" for u in hit["uses"]) or "not used"
        print(f"{hit['id']:<20}  {folder_of(hit['slide'])}  {hit['title']}  [{used}]")
    print(f"{total} slide(s)" + (f", the first {len(found)} shown" if total > len(found) else ""))
