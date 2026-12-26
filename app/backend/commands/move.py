"""./slide move (a slide's folder, named by its id, to another topic, with git) and ./slide rename (a slide's own name)."""
from deck import folder_of, id_of, move_slide, record, set_name

WRITES = True


def add(sub):
    p = sub.add_parser("move", prog="./slide move", help="move a slide to another topic",
                       description="Move a slide's folder (named by its id) to another topic, with git so its history follows. Presentations "
                                   "name it by id, so none changes. Moving the folder by hand, or with git mv, does the same.")
    p.add_argument("slide")
    p.add_argument("new", metavar="topic")
    p = sub.add_parser("rename", prog="./slide rename", help="give a slide a name of its own",
                       description="Set the slide's name, data-name on its <section> (format SPEC §3): what the library, search and outlines "
                                   "show. \"\" takes it away, and its first heading or words show again. Its folder and id stay.")
    p.add_argument("slide")
    p.add_argument("new", metavar="name")


def run(args, argv):
    if args.command == "rename":
        named = set_name(args.slide, args.new)
        history = record([named["file"]], f"slide: {id_of(named['slide'])} named {named['title']}") if named["file"] else ""
        print((f"slides/{folder_of(named['slide'])} is called {named['title']!r}" if named["name"] else
               f"slides/{folder_of(named['slide'])} has no name of its own; it shows as {named['title']!r}") + (f" ({history})" if history else ""))
        return
    was = folder_of(args.slide)
    made, touched = move_slide(args.slide, args.new)
    history = record(touched, f"slide: {was} moved to {folder_of(made)}")
    print(f"slides/{was} -> slides/{folder_of(made)}; its id {id_of(made)} is unchanged, so every presentation still shows it"
          + (f" ({history})" if history else ""))
