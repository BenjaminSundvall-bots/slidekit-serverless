"""./slide list: every presentation (or one) with its slides, or the library's slides by topic."""
from deck import library, print_listing


def add(sub):
    p = sub.add_parser("list", prog="./slide list", help="list presentations and their slides, or the library",
                       description="List every presentation (or one) with its slides, or with --library every slide of the library by topic and where it is used.")
    p.add_argument("presentation", nargs="?")
    p.add_argument("--library", action="store_true", help="the slides of the library by topic, with the presentations that use each")


def run(args, argv):
    print_library() if args.library else print_listing(args.presentation)


def print_library():
    _talks, slides = library()
    slides = sorted(slides, key=lambda s: (s["topic"], s["slide"]))  # (each folder once: the slides directly in slides/ first)
    topic = None
    width = max((len(s["slide"]) for s in slides), default=0)
    for s in slides:
        if s["topic"] != topic:
            topic = s["topic"]
            print(f"slides/{topic}/" if topic else "slides/")  # (a slide directly in slides/ is in no topic)
        used = ", ".join(f"{u['talk']} ({u['n']})" for u in s["uses"]) or "not used"
        print(f"  {s['id']:<20}  {s['folder']:<{width}}  {s['title']}  [{used}]")
    if not slides:
        print("the library has no slides yet; make one with ./slide new <topic>/<words>")
