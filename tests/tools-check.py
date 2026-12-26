#!/usr/bin/env python3
"""The editor's tool registry (editor/tools.js) is consistent: no id registered twice, every id a surface lists
is a tool, every tool shown somewhere, every tool's key action has a default, no key action on two tools; the one
tools rule (a selection's types from its wrapper and its groups, folded; every type has tools, a tool serves only
types). Read
from the editor page in a headless Chromium, on a throw-away copy of the library. With --json it also writes
every tool as data (id, label, icon, description, keys, where it shows, the words PowerPoint and Google Slides
use, soon) for the docs: ./slide tools --json [PATH].

usage: tools-check.py [--json [PATH]]   (PATH "-" or none: standard output)
"""
import json
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402


# The one tools rule (tools.js): a thing's types read from its wrapper and the groups it sits in, a cell's text first;
# the nearest type's groups as they are, each parent's tools not shown already folded into one group after them, a tool
# once; a tool serving no type reported.
RULE = """() => {
  const out = [], same = (a, b) => JSON.stringify(a) === JSON.stringify(b), types = (el, cell) => SlideTools.chain(el, cell).map((x) => x.type);
  const s = document.createElement('section');
  s.innerHTML = '<div class="el el-group"><div class="el el-group"><div class="el el-picture"><img></div></div></div><div class="el el-table"><table><tr><td>a</td></tr></table></div><span>?</span>';
  const picture = s.querySelector('.el-picture'), table = s.querySelector('.el-table');
  if (!same(types(picture), ['picture', 'group', 'group'])) out.push('a picture in a group in a group: ' + types(picture));
  if (!same(types(table, s.querySelector('td')), ['text', 'table'])) out.push("a table's cell typed in: " + types(table, s.querySelector('td')));
  if (!same(types(s.querySelector('span')), ['other'])) out.push('no type: ' + types(s.querySelector('span')));
  const G = { text: [['Style', 5, ['bold', 'italic']], ['Arrange', 0, ['delete']]], table: [['Style', 4, ['bold']], ['Rows', 5, ['row-above']], ['Arrange', 0, ['delete', 'forward']]] };
  const folded = SlideTools.fold(['text', 'table'], (t) => G[t]);
  if (!same(folded, [['Style', 5, ['bold', 'italic'], undefined], ['Arrange', 0, ['delete'], undefined], ['table', -0.5, ['row-above', 'forward'], { folded: true, bare: true, parent: 'table' }]]))out.push('folded: ' + JSON.stringify(folded));
  const bold = SlideTools.get('bold'), was = bold.kinds;
  bold.kinds = [...(was || []), 'cell'];
  if (!SlideTools.problems().some((p) => p.includes('"bold" serves "cell"'))) out.push('a tool serving "cell", no type, is not reported');
  bold.kinds = was;
  return out;
}"""


def main():
    # (its own count and words, not fixture.report(): with --json - the registry goes to standard output alone)
    args = fixture.options(lambda parser: parser.add_argument("--json", nargs="?", const="-", metavar="PATH", help="also write the registry as JSON (to standard output without PATH)"))
    s = fixture.session(viewport=(1440, 900), url="/editor/?talk=check", ready="html.deck-ready.editing")
    page = s.page
    problems = page.evaluate("SlideTools.problems()") + [f"the page: {e}" for e in s.errors]
    problems += [f"the one tools rule: {what}" for what in page.evaluate(RULE)]
    count = page.evaluate("SlideTools.all().length")
    tools = page.evaluate("SlideTools.dump()") if args.json else None
    version = page.evaluate("SlideCore.get('/api/about').then((a) => a.version || '')") if args.json else ""
    s.errors.clear()  # (said above, among its problems)
    s.close()
    if args.json:
        text = json.dumps({"version": version, "tools": tools}, indent=1, ensure_ascii=False) + "\n"
        if args.json == "-":
            sys.stdout.write(text)
        else:
            with open(args.json, "w", encoding="utf-8") as f:
                f.write(text)
    say = sys.stderr if args.json == "-" else sys.stdout
    if problems:
        print(f"tools-check: {count} tools, {len(problems)} problems", file=say)
        for what in problems:
            print("  - " + what, file=say)
        return 1
    print(f"tools-check: {count} tools, 0 problems", file=say)
    return 0


if __name__ == "__main__":
    sys.exit(main())
