"""./slide delete: a slide removed from the library."""
import os

from deck import delete_slide, folder_of, slide_path, used_in_words, users_of

WRITES = True


def add(sub):
    p = sub.add_parser("delete", prog="./slide delete", help="remove a slide from the library",
                       description="Delete a slide's folder, and say where it was used. Refused while presentations name it, unless --force, which takes it out of them too, so none is left naming a slide that is gone. git keeps the files: they can be restored from the history; a file git does not keep (a heavy video) is left where it is.")
    p.add_argument("slide")
    p.add_argument("--force", action="store_true")


def run(args, argv):
    users = users_of(args.slide) if os.path.isfile(slide_path(args.slide)) else []
    delete_slide(args.slide, args.force)
    print(f"deleted slides/{folder_of(args.slide)}" + (f"; it was {used_in_words(users)}, and is taken out of them" if users else "; it was not used anywhere else"))
