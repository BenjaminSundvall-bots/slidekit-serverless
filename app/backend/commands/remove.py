"""./slide remove: a slide taken out of a presentation (its folder stays)."""
from deck import folder_of, is_missing, remove_reference, resolve

WRITES = True


def add(sub):
    p = sub.add_parser("remove", prog="./slide remove", help="take a slide out of a presentation",
                       description="Remove the reference from the presentation's outline. The slide's file stays in the library.")
    p.add_argument("slide", help="<presentation>/<its number, or the slide's path or name>")


def run(args, argv):
    name, slide, at = resolve(args.slide)
    remove_reference(name, slide, at)
    print(f"{name} no longer shows {slide} as slide {at + 1}; the slide is still in slides/{folder_of(slide) if not is_missing(slide) else ''}")
