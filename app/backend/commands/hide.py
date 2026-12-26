"""./slide hide and ./slide show: a slide hidden in one presentation, or shown again."""
from deck import resolve, set_hidden

WRITES = True


def add(sub):
    for command, what in (("hide", "hide a slide in a talk: it stays in the outline but is not presented or exported"), ("show", "show a hidden slide again")):
        p = sub.add_parser(command, prog=f"./slide {command}", help=what,
                           description=what[0].upper() + what[1:] + '. It is "hidden": true on the reference in the presentation file, so the same slide can be hidden in one presentation and shown in another.')
        p.add_argument("slide", help="<presentation>/<its number, or the slide's path or name>")


def run(args, argv):
    name, slide, at = resolve(args.slide)
    set_hidden(name, slide, args.command == "hide", at)
    print(f"{slide} is {'hidden' if args.command == 'hide' else 'shown again'} in {name}, as slide {at + 1}")
