"""./slide new: a new slide (<topic>/<words>) or a new presentation (<name>)."""
import argparse
import os
import sys

from deck import LAYOUTS, add_reference, folder_of, id_of, new, new_slide, presentation_path, shown, slide_dir

WRITES = True

# ./slide new's two forms, told apart by the slash: a slide, a presentation.
NEW_FORMS = ("./slide new <topic>/<words> [--to <presentation>]", "./slide new <name> [--from <old> [--copy]]")


def add(sub):
    p = sub.add_parser("new", prog="./slide new", help="a new slide (<topic>/<words>) or a new presentation (<name>)",
                       usage=f"{NEW_FORMS[0]}\n       {NEW_FORMS[1]}", formatter_class=argparse.RawDescriptionHelpFormatter,
                       description="A name with a slash is a slide: in the topic before the slash, the folder slides/<topic>/<its fresh id>/ with\n"
                                   "its slide.html, a heading (--title, else the words after the slash) and a bullet or the start of the\n"
                                   "layout named; with --to a presentation shows it too.\n"
                                   "A name without one is a presentation: presentations/<name>/, from the template with a title slide\n"
                                   "of its own, or with --from showing the same slides as another (--copy: copies of its own).")
    p.add_argument("name", nargs="?", help="<topic>/<words> for a slide (its folder is its fresh id; the words its heading), <name> for a presentation")
    p.add_argument("--title")
    p.add_argument("--layout", help="a slide's layout: " + ", ".join(LAYOUTS) + ", or one of the library's own")
    p.add_argument("--youtube", metavar="URL", help="a slide with this video")
    p.add_argument("--start", metavar="TIME", help="with --youtube: where the video starts")
    p.add_argument("--to", metavar="PRESENTATION", help="a slide: this presentation shows it")
    p.add_argument("--at", type=int, metavar="N", help="with --to: as slide N")
    p.add_argument("--section", dest="chapter", metavar="TITLE", help="with --to: in this section")
    p.add_argument("--from", dest="source", metavar="OLD", help="a presentation: with the outline and settings of this one")
    p.add_argument("--copy", action="store_true", help="with --from: copies of every slide, so the new presentation is independent of the old")


def usage(args):
    """No name, or a flag of the other form: said before anything else, with exit code 2."""
    slide = "/" in (args.name or "")
    astray = [flag for flag, given in (("--to", args.to), ("--at", args.at), ("--section", args.chapter), ("--layout", args.layout),
                                       ("--youtube", args.youtube), ("--start", args.start)) if given and not slide] \
        + [flag for flag, given in (("--from", args.source), ("--copy", args.copy)) if given and slide]
    if not args.name or astray:
        said = f"{astray[0]} goes with a {'presentation' if slide else 'slide'}: " if astray else "give a name: "
        print(f"slide new: {said}{NEW_FORMS[0]} makes a slide, {NEW_FORMS[1]} a presentation.", file=sys.stderr)
        return 2
    return None


def run(args, argv):
    if "/" in args.name:
        slide = new_slide(args.name, args.title, args.layout, args.youtube, args.start)
        if args.to:
            add_reference(args.to, slide, args.at, args.chapter)
        print(f"new slide {folder_of(slide)} in {shown(slide_dir(slide))} (id {id_of(slide)})" + (f"; {args.to} shows it" if args.to else ""))
    else:
        new(args.name, args.source, args.title, copy=args.copy)
        origin = ("from the template" if not args.source else f"with copies of {args.source}'s slides" if args.copy
                  else f"showing the same slides as {args.source}")
        print(f"new presentation {args.name} in {shown(os.path.dirname(presentation_path(args.name)))} ({origin}); open it with ./run {args.name}")
