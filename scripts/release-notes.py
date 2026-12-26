#!/usr/bin/env python3
"""A release's notes from CHANGELOG.md, through the one template .gitlab/release.md.

CHANGELOG.md is the source: its section `## [X.Y.Z] — <date>: <title>` (Keep a Changelog) is the
release's text. Before writing anything this checks that the tag, the CHANGELOG, pyproject.toml and,
at a minor release, the Claude skill's version (plugin.json, marketplace.json) all say the same
version, so the tag, the CHANGELOG and the release page cannot disagree. A short Speed and size table
against the previous tag is added from docs/BENCH-RESULTS.json when that file is this version's
comparison (`./slide bench --full --compare <previous tag>`; docs/NEXT.md has the steps). From 0.5.0 on a
section begins with a summary of at most 500 words (150 to 250 the aim) and holds the rest under
`### In detail`: the page shows the summary and folds the detail, and a section without one, or with one
too long, is refused here and by repo-check. CI runs it on a v* tag
(.gitlab-ci.yml); run it by hand before tagging to see the page and catch a version out of step.

usage: release-notes.py <vX.Y.Z | X.Y.Z> [--out FILE] [--name-out FILE] [--root DIR]
  --out       the release's text (default: printed)
  --name-out  the release's name, "slide-deck X.Y.Z: <title>", as the tag's own message says
Exits 1, saying why, when the versions disagree or the CHANGELOG has no section for it.
"""
import argparse
import json
import os
import re
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEADING = re.compile(r"^## \[(\d+\.\d+\.\d+)\] — (\d{4}-\d{2}-\d{2})(?::\s*(.+))?$")
KINDS = ("Added", "Changed", "Deprecated", "Removed", "Fixed", "Security")


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def section(changelog, version):
    """(date, title, intro, body) of the version's section, or None."""
    lines, found = changelog.split("\n"), None
    for i, line in enumerate(lines):
        m = HEADING.match(line)
        if m and m.group(1) == version:
            found = i
            date, title = m.group(2), (m.group(3) or "").strip()
            break
    if found is None:
        return None
    end = next((j for j in range(found + 1, len(lines)) if lines[j].startswith("## [") or re.match(r"^\[[^\]]+\]:\s", lines[j])), len(lines))
    text = "\n".join(lines[found + 1:end]).strip("\n")
    intro, _, rest = text.partition("\n### ")
    body = ("### " + rest) if rest else ""
    if intro.startswith("### "):
        intro, body = "", text
    return date, title, intro.strip(), body.strip()


# A version's section begins with a summary a person reads in a minute (what he will notice, what may surprise
# him, what to do when updating), and everything else stands under "### In detail". The release page shows the
# summary and folds the rest. From 0.5.0 on; the sections before it are as they were written.
DETAIL, LIMIT, SINCE = "In detail", 500, (0, 5, 0)


def words(text):
    return len(re.sub(r"[*_`]", "", text).split())


def summary_problems(version, intro, body):
    """What is wrong with the summary of a version from 0.5.0 on: [] for an older version or a good one."""
    if tuple(int(n) for n in version.split(".")) < SINCE:
        return []
    out = []
    if not intro:
        out.append(f"CHANGELOG's section for {version} has no summary: a short text right under its heading, before '### {DETAIL}'")
    elif words(intro) > LIMIT:
        out.append(f"CHANGELOG's summary for {version} is {words(intro)} words; {LIMIT} is the most, 150 to 250 the aim")
    if not body.startswith(f"### {DETAIL}\n"):
        out.append(f"CHANGELOG's section for {version} has no '### {DETAIL}' heading after its summary, above Added, Changed and the rest")
    return out


def every_summary(changelog):
    """summary_problems for every version the CHANGELOG has (the repo check asks this)."""
    out = []
    for line in changelog.split("\n"):
        m = HEADING.match(line)
        if m:
            _date, _title, intro, body = section(changelog, m.group(1))
            out += summary_problems(m.group(1), intro, body)
    return out


def folded(body):
    """The detail for the release page: folded under one line when the section has the heading, else as it is."""
    if not body.startswith(f"### {DETAIL}\n"):
        return body
    rest = body[len(f"### {DETAIL}\n"):].strip("\n")
    return f"<details>\n<summary><b>{DETAIL}: every change</b> (click to open)</summary>\n\n{rest}\n\n</details>"


def problems(root, version, body, intro=""):
    out = summary_problems(version, intro, body)
    project = re.search(r'^version\s*=\s*"([^"]+)"', read(os.path.join(root, "pyproject.toml")), re.M)
    if not project or project.group(1) != version:
        out.append(f"pyproject.toml says {project.group(1) if project else 'no version'}, the tag {version}")
    if version.split(".")[2] == "0":  # a minor release: the skill's version follows the tool's (patch versions apart)
        for where, get in (("plugin/.claude-plugin/plugin.json", lambda d: d.get("version")),
                           (".claude-plugin/marketplace.json", lambda d: next((p.get("version") for p in d.get("plugins", []) if p.get("name") == "slide-deck"), None))):
            try:
                said = get(json.loads(read(os.path.join(root, where))))
            except (OSError, ValueError):
                said = None
            if said != version:
                out.append(f"{where} says {said}, the tool {version} (the skill's version follows the tool's at a minor release)")
    kinds = re.findall(r"^### (.+)$", body, re.M)
    strange = [k for k in kinds if k not in KINDS and k != DETAIL]
    kinds = [k for k in kinds if k != DETAIL]
    if not kinds:
        out.append(f"CHANGELOG's section for {version} has no ### Added, Changed, Removed or Fixed")
    if strange:
        out.append(f"CHANGELOG's section for {version} has headings Keep a Changelog does not know: {', '.join(strange)} (use {', '.join(KINDS)})")
    return out


def bench(root, version):
    """The release's speed and size beside the previous tag's, from docs/BENCH-RESULTS.json (`./slide bench --full --compare
    <previous tag>`, kept in git); nothing, with a line saying so, when that file is not this version's comparison."""
    try:
        result = json.loads(read(os.path.join(root, "docs", "BENCH-RESULTS.json")))
    except (OSError, ValueError):
        result = {}
    import bench_report  # scripts/bench_report.py: the table's one maker
    table = bench_report.short(result) if result.get("tool", {}).get("version") == version else ""
    if not table:
        print(f"release-notes: no speed and size table: docs/BENCH-RESULTS.json is not {version} compared with a tag "
              "(./slide bench --full --compare <previous tag> --out docs/BENCH-RESULTS.json --md docs/BENCH-RESULTS.md)", file=sys.stderr)
        return ""
    m = result["machine"]
    return (f"### Speed and size\n\n{table}\n\nMeasured by `./slide bench` on generated talks, in {next(iter(result['browsers'])).title()} on one computer "
            f"({m['system'].split()[0]}, {m['cores']} cores); a change is named only when it is beyond the spread. All numbers: `docs/BENCH-RESULTS.md`.")


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("tag")
    parser.add_argument("--out")
    parser.add_argument("--name-out")
    parser.add_argument("--root", default=HERE)
    args = parser.parse_args()
    version = args.tag[1:] if args.tag.startswith("v") else args.tag
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        print(f"release-notes: {args.tag!r} is not a version (vX.Y.Z)", file=sys.stderr)
        return 1
    found = section(read(os.path.join(args.root, "CHANGELOG.md")), version)
    if not found:
        print(f"release-notes: CHANGELOG.md has no section '## [{version}] — <date>: <title>'", file=sys.stderr)
        return 1
    date, title, intro, body = found
    wrong = problems(args.root, version, body, intro)
    if wrong:
        for w in wrong:
            print(f"release-notes: {w}", file=sys.stderr)
        return 1
    template = read(os.path.join(args.root, ".gitlab", "release.md"))
    shown = "| Editor ready" in body  # (the section holds the table already: the page does not say it twice)
    text = template.replace("{bench}", "" if shown else bench(args.root, version)).replace("{intro}", intro).replace("{notes}", folded(body)).replace("{date}", date).replace("{version}", version)
    text = re.sub(r"\n{3,}", "\n\n", text).lstrip("\n")
    name = f"slide-deck {version}" + (f": {title}" if title else "")
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text)
    else:
        print(text)
    if args.name_out:
        with open(args.name_out, "w", encoding="utf-8") as f:
            f.write(name + "\n")
    print(f"release-notes: {name} ({len(text.splitlines())} lines)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
