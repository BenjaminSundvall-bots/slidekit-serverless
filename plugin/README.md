# slide-deck (Claude skill)

The Claude skill that comes with slide-deck: how its files work (slide folders with two-word
ids, presentation JSON, themes, layouts), how to write a good slide, how to make a presentation from
scratch with `./slide new` and the rest of `./slide`, how to look at the result with `./slide shot`, and the
rules (never push; file over app). `skills/slide-deck/SKILL.md` is the part loaded every time;
`references/` holds the details, read when needed. It is written from the tool's manual (docs/manual/)
and docs/WORKFLOW.md; keep it in step with them.

Install it once, for every folder (the library included), from the tool's folder:

```
claude plugin marketplace add ~/ailab-tools/slide-tool
claude plugin install slide-deck@slide-tool
```

or for one session only: `claude --plugin-dir ~/ailab-tools/slide-tool/plugin`.

How it talks to the others: it holds no code. It tells Claude how to work with the files of
`format/` and the tool's command at its root (`./slide`: `./slide new`, `./slide shot` and the rest); the editor's
Chat panel (`app/editor/chat.js`, `app/backend/chat.py`) runs Claude Code in the library, where the skill
applies when it is installed. `.claude-plugin/marketplace.json` at the root makes it installable.
`references/` holds `commands.md`, `features.md`, `file-model.md`, `writing-slides.md` and
`presenting.md` (how to make a talk engaging, kept current from real talks).
