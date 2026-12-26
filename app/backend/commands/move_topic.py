"""./slide move-topic: a topic renamed or moved, with all its slides."""
from deck import record, rename_topic

WRITES = True


def add(sub):
    p = sub.add_parser("move-topic", prog="./slide move-topic", help="rename or move a topic, with all its slides",
                       description="Rename or move a folder of slides/ that holds slides, with git. Nothing else changes.")
    p.add_argument("topic")
    p.add_argument("new")


def run(args, argv):
    touched = rename_topic(args.topic, args.new)
    history = record(touched, f"topic: {args.topic} moved to {args.new}")
    print(f"slides/{args.topic} -> slides/{args.new}" + (f" ({history})" if history else ""))
