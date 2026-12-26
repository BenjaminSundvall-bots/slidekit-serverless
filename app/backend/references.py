#!/usr/bin/env python3
"""References: the library's references.bib, what a presentation cites, and adding entries.

The format (format/SPEC.md, References): references.bib at the library's top, plain BibTeX, and
optionally presentations/<name>/references.bib, whose entries win over the library's of the same
key. A slide cites with <cite data-ref="key" data-page="…">, credits a picture with data-ref on
an <img> or <figure>. The pages draw the citations, the footnotes and the References slide
(theme/references.js); this file gives them what a presentation cites, as plain text
(format/bibtex.py reads the .bib), with the presentation's settings, and makes the References
slides that end it (as many as the entries need), which the bundle carries like any other slide,
marked "generated", so the presenter's windows, pictures and exports count them as slides.

Adding an entry (the editor's Insert → Reference…): BibTeX pasted, or fetched for a DOI from
doi.org (content negotiation) or made from a web page's metadata, written to the end of the
library's references.bib, never twice: an entry whose key or DOI is there already is that one.
"""
import datetime
import html
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

import deck
import places

sys.path.insert(0, os.path.join(deck.ROOT, "format"))
import bibtex  # noqa: E402  (format/bibtex.py: the format's own reader)

FILE = "references.bib"
DEFAULTS = {"style": "author-year", "show": "both", "order": "appearance", "title": "References"}
CHOICES = {"style": ("author-year", "numeric"), "show": ("both", "footnotes", "slide", "none"), "order": ("appearance", "alphabetical")}
PER_SLIDE = 6  # entries on one References slide; more go on to the next
_CACHE = {}


def library_file():
    return os.path.join(deck.HOME, FILE)


def own_file(name):
    """A presentation's own references.bib, in its folder."""
    try:
        return os.path.join(deck.presentation_dir(name), FILE)
    except deck.DeckError:
        return None


def read(path):
    """(entries by key, problems) of one .bib file, read again only when it changed."""
    if not path or not os.path.isfile(path):
        return {}, []
    stamp = os.stat(path)
    key = (path, stamp.st_mtime_ns, stamp.st_size)
    if key not in _CACHE:
        try:
            found, problems = bibtex.read(path)
        except (OSError, UnicodeDecodeError) as e:
            found, problems = [], [(1, str(e))]
        _CACHE[key] = ({e["key"]: e for e in found}, problems)
    return _CACHE[key]


def entries(name=None):
    """Every entry a presentation can cite, by key: the library's, then its own over them."""
    found = dict(read(library_file())[0])
    if name:
        found.update(read(own_file(name))[0])
    return found


def settings(name=None, manifest=None):
    """How a presentation shows its references: the defaults, the library's "references", its own."""
    out = dict(DEFAULTS)
    for given in (deck.settings().get("references"), (manifest if manifest is not None else (deck.load(name) if name else {})).get("references")):
        if isinstance(given, dict):
            for key, value in given.items():
                if key in CHOICES and value in CHOICES[key] or key == "title" and isinstance(value, str) and value.strip():
                    out[key] = value
    return out


def shown(entry):
    """An entry as a page gets it: its fields as plain text, without its BibTeX source and line."""
    return {k: v for k, v in entry.items() if k not in ("source", "line")}


def sort_key(entry):
    names = entry.get("author") or entry.get("editor") or []
    first = next((n.get("family", "") for n in names if not n.get("others")), "") or entry.get("title", "") or entry["key"]
    return (first.lower(), entry.get("year", ""), entry.get("title", "").lower(), entry["key"])


def for_talk(name, texts, manifest=None, more=()):
    """What a presentation's pages need to draw its citations: {"settings", "cited" (the keys in
    the order the shown slides first cite them), "order" (the References' order, and the numbers
    of the numeric style), "entries" (those cited, plain), "missing" (cited keys no .bib has)}.
    `more` are the hidden slides' texts: their entries come along (the presenter may show one for
    a run) but they add nothing to the References. None when nothing is cited at all."""
    def keys_of(group):
        out = []
        for text in group:
            for key in bibtex.cited(text):
                if key not in out:
                    out.append(key)
        return out
    cited, hidden = keys_of(texts), keys_of(more)
    if not cited and not hidden:
        return None
    known = entries(name)
    chosen = settings(name, manifest)
    found = [k for k in cited if k in known]
    order = sorted(found, key=lambda k: sort_key(known[k])) if chosen["order"] == "alphabetical" else found
    return {"settings": chosen, "cited": cited, "order": order,
            "entries": {k: shown(known[k]) for k in dict.fromkeys(cited + hidden) if k in known},
            "missing": [k for k in dict.fromkeys(cited + hidden) if k not in known]}


def slides(refs):
    """The References slides that end a presentation: [] unless it shows them ("slide" or "both")
    and cites something the .bib holds. Each one names the keys it lists (data-refs), in order; the
    page writes the entries out (theme/references.js), so each is drawn in the talk's own style."""
    if not refs or refs["settings"]["show"] not in ("slide", "both") or not refs["order"]:
        return []
    keys = refs["order"]
    parts = [keys[k:k + PER_SLIDE] for k in range(0, len(keys), PER_SLIDE)]
    title = refs["settings"]["title"]
    out = []
    for n, part in enumerate(parts, start=1):
        heading = title + (f" ({n}/{len(parts)})" if len(parts) > 1 else "")
        text = (f'<section id="{"references" if n == 1 else f"references-{n}"}" class="references-slide" data-generated="references">\n'
                f"  <h2>{html.escape(heading)}</h2>\n"
                f'  <ol class="references-list" data-refs="{html.escape(" ".join(part))}" start="{1 + (n - 1) * PER_SLIDE}"></ol>\n'
                "</section>\n")
        out.append({"file": "@" + ("references" if n == 1 else f"references-{n}"), "id": "references" if n == 1 else f"references-{n}",
                    "generated": "references", "chapter": "", "sub": [], "text": text, "assets": ""})
    return out


# ---------------------------------------------------------------- adding entries

def cited_in():
    """Where each reference is cited: {key: [{"slide", "id", "name"}]}, over every slide of the library (its text
    and a picture's credit), in the slides' order."""
    deck._INDEX["at"] = 0.0  # (looked at afresh: a citation saved a moment ago counts, as deck.library() does for the library page)
    scanned, uses = deck.index(), deck.references()
    found = {}
    for slide in sorted(scanned["texts"]):
        text = scanned["texts"][slide]
        for key in dict.fromkeys(bibtex.cited(text)):
            found.setdefault(key, []).append({"slide": slide, "id": scanned["of"].get(slide, ""), "name": deck.slide_title(text, uses.get(slide))})
    return found


def listing(name=None, uses=False):
    """Every entry a presentation can cite, plain, for the editor's search (the page scores them with
    core/fuzzy.js), with the problems of the .bib files so that a broken file is said, not hidden.
    `uses` (Manage references): each entry also says the slides that cite it ("cited")."""
    problems = [{"file": FILE, "line": line, "text": text} for line, text in read(library_file())[1]]
    if name and own_file(name):
        problems += [{"file": os.path.relpath(own_file(name), deck.HOME), "line": line, "text": text} for line, text in read(own_file(name))[1]]
    where = cited_in() if uses else {}
    return {"entries": [{**shown(e), "source": e["source"], **({"cited": where.get(e["key"], [])} if uses else {})} for e in entries(name).values()],
            "problems": problems, "settings": settings(name) if name else settings(), "file_path": library_file()}


def delete(key, where=None):
    """Takes the entry `key` out of references.bib. The slides that cite it keep their citations (drawn as key?)."""
    path = where or library_file()
    old = read(path)[0].get(key)
    before = ""
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as f:
            before = f.read()
    if not old or old["source"] not in before:
        raise deck.DeckError(f"references.bib has no entry {key}")
    places.write_atomic(path, re.sub(r"\n{3,}", "\n\n", before.replace(old["source"], "", 1)).lstrip("\n"))
    return {"deleted": key}


def file_to_open():
    """The library's references.bib for the system's editor, made empty first when there is none."""
    if not os.path.exists(library_file()):
        places.write_atomic(library_file(), "")
    return library_file()


def free_key(wanted, taken):
    wanted = re.sub(r"[^A-Za-z0-9_:.+/-]", "", wanted) or "ref"
    if wanted not in taken:
        return wanted
    for suffix in "bcdefghijklmnopqrstuvwxyz":
        if wanted + suffix not in taken:
            return wanted + suffix
    n = 2
    while f"{wanted}-{n}" in taken:
        n += 1
    return f"{wanted}-{n}"


def made_key(entry):
    """A key as reference managers make them: the first author's family name and the year, shannon1948."""
    names = entry.get("author") or entry.get("editor") or []
    family = next((n.get("family", "") for n in names if not n.get("others")), "") or (entry.get("title", "").split() or ["ref"])[0]
    import unicodedata
    family = unicodedata.normalize("NFKD", family.split()[-1] if family.split() else "ref").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", family) + re.sub(r"\D", "", entry.get("year", ""))[:4]


def add(text, where=None):
    """Adds the BibTeX `text` to the library's references.bib (or `where`): each entry whose key or
    DOI the file holds already is not added again (that one is used). Returns {"added": [keys],
    "existing": [keys], "problems": [...]}; the keys are what to cite."""
    path = where or library_file()
    found, problems = bibtex.parse(text)
    if not found:
        raise deck.DeckError("no BibTeX entry to add" + (f": {problems[0][1]}" if problems else ""))
    have = read(path)[0] if os.path.isfile(path) else {}
    by_doi = {e["doi"]: k for k, e in have.items() if e.get("doi")}
    added, existing, chunks = [], [], []
    for entry in found:
        if entry.get("doi") and entry["doi"] in by_doi:
            existing.append(by_doi[entry["doi"]])
            continue
        if entry["key"] in have:
            same = {k: v for k, v in shown(have[entry["key"]]).items()} == {k: v for k, v in shown(entry).items()}
            if same or not entry.get("doi") and have[entry["key"]].get("title", "").lower() == entry.get("title", "").lower():
                existing.append(entry["key"])
                continue
            key = free_key(entry["key"], set(have) | set(added))
            source = re.sub(r"^(@\s*\w+\s*[{(]\s*)[^,\s]*", lambda m: m.group(1) + key, entry["source"], count=1)
        else:
            key, source = entry["key"], entry["source"]
        added.append(key)
        have[key] = entry
        chunks.append(source.strip())
    if chunks:
        before = ""
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as f:
                before = f.read()
        places.write_atomic(path, before.rstrip("\n") + ("\n\n" if before.strip() else "") + "\n\n".join(chunks) + "\n")
    return {"added": added, "existing": existing, "problems": [m for _l, m in problems], "file": os.path.relpath(path, deck.HOME)}


def update(key, text, where=None):
    """Replaces the entry `key` of references.bib with the BibTeX `text` (one entry; its key may change)."""
    path = where or library_file()
    found, problems = bibtex.parse(text)
    if len(found) != 1:
        raise deck.DeckError("one BibTeX entry, please" + (f": {problems[0][1]}" if problems else ""))
    with open(path, encoding="utf-8") as f:
        before = f.read()
    old = read(path)[0].get(key)
    if not old or old["source"] not in before:
        raise deck.DeckError(f"references.bib has no entry {key}")
    places.write_atomic(path, before.replace(old["source"], found[0]["source"].strip(), 1))
    return {"key": found[0]["key"]}


def bibtex_of(entry):
    """An entry ({"type", "key", fields as text, "author" as names}) written as BibTeX."""
    def value(v):
        return "{" + str(v).replace("{", "").replace("}", "") + "}"
    lines = [f"@{entry.get('type', 'misc')}{{{entry['key']},"]
    for name, v in entry.items():
        if name in ("type", "key") or v in (None, "", []):
            continue
        if name in ("author", "editor"):
            v = " and ".join(f"{n['family']}, {n['given']}" if n.get("given") else "{" + n["family"] + "}" for n in v if n.get("family"))
        lines.append(f"  {name} = {value(v)},")
    lines[-1] = lines[-1].rstrip(",")
    return "\n".join(lines) + "\n}\n"


def fetch(url, accept):
    """A web address's text, or a DeckError that says plainly why not (offline, not found)."""
    stub = os.environ.get("SLIDE_DECK_REFERENCE_STUB")  # the checks' stand-in for the web: a folder of answers
    if stub:
        name = re.sub(r"[^A-Za-z0-9.-]+", "_", url)[:150]
        try:
            with open(os.path.join(stub, name), encoding="utf-8") as f:
                return f.read()
        except OSError:
            raise deck.DeckError("nothing found there (the checks' stand-in has no answer for " + url + ")")
    request = urllib.request.Request(url, headers={"Accept": accept, "User-Agent": "slide-deck (references)"})
    try:
        with urllib.request.urlopen(request, timeout=15) as r:
            return r.read(2_000_000).decode(r.headers.get_content_charset() or "utf-8", "replace")
    except urllib.error.HTTPError as e:
        raise deck.DeckError("nothing found there" if e.code == 404 else f"the site answered {e.code}")
    except (urllib.error.URLError, OSError) as e:
        raise deck.DeckError("cannot reach the web (offline?): paste the BibTeX instead, or write the entry by hand") from e


def look_up(given):
    """BibTeX for a DOI (doi.org's content negotiation) or a web page (its title, authors and date
    from the page's metadata). Online only; the answer is BibTeX for the person to look at and add."""
    given = given.strip()

    def card(text, key, where, more=0):
        # With the BibTeX, what the Cite popup's card shows of it: the entry's fields as plain text, and where it was found.
        read_back, _p = bibtex.parse(text)
        return {"bibtex": text, "key": key, "entry": shown(read_back[0]) if read_back else None, "found": where, "more": more}
    if given.startswith("@"):  # BibTeX as pasted: nothing is fetched, it is only read
        found, problems = bibtex.parse(given)
        if not found:
            raise deck.DeckError("no entry could be read from it" + (f": {problems[0][1]}" if problems else ""))
        return card(given, found[0]["key"], "", len(found) - 1)
    doi = bibtex.doi(given)
    if re.match(r"^10\.\d{4,9}/\S+$", doi):
        try:
            text = fetch("https://doi.org/" + urllib.parse.quote(doi, safe="/:;()._-"), "application/x-bibtex; charset=utf-8")
        except deck.DeckError as e:
            if str(e).startswith("nothing found there"):
                raise deck.DeckError(f"nothing found for the DOI {doi}: check that all of it was pasted") from e
            raise
        found, _p = bibtex.parse(text)
        if not found:
            raise deck.DeckError("doi.org gave no BibTeX for that DOI")
        entry = found[0]
        key = made_key(entry)
        source = re.sub(r"^(@\s*\w+\s*[{(]\s*)[^,\s]*", lambda m: m.group(1) + key, entry["source"], count=1)
        return card(tidy(source), key, "doi.org")
    if not re.match(r"^https?://", given):
        raise deck.DeckError("a DOI (10.…) or a web address (https://…), please")
    page = fetch(given, "text/html")
    meta = {}
    for m in re.finditer(r"<meta\s+[^>]*>", page, re.I):
        tag = m.group(0)
        name = re.search(r"""(?:name|property)\s*=\s*["']([^"']+)["']""", tag, re.I)
        content = re.search(r"""content\s*=\s*["']([^"']*)["']""", tag, re.I)
        if name and content:
            meta.setdefault(name.group(1).lower(), []).append(html.unescape(content.group(1)).strip())
    first = lambda *names: next((meta[n][0] for n in names if meta.get(n) and meta[n][0]), "")  # noqa: E731
    title = first("citation_title", "dc.title", "og:title", "twitter:title")
    if not title:
        t = re.search(r"<title[^>]*>(.*?)</title>", page, re.I | re.S)
        title = html.unescape(re.sub(r"\s+", " ", t.group(1))).strip() if t else given
    people = meta.get("citation_author") or meta.get("dc.creator") or meta.get("author") or []
    date = first("citation_publication_date", "citation_date", "dc.date", "article:published_time", "date")
    year = (re.search(r"\b(1[5-9]\d\d|20\d\d)\b", date) or [""])[0] if date else ""
    authors = []
    for person in people:
        family, _, given_names = person.partition(",") if "," in person else (person.split()[-1] if person.split() else person, "", " ".join(person.split()[:-1]))
        authors.append({"family": family.strip(), "given": given_names.strip()})
    entry = {"type": "misc", "key": "", "author": authors, "title": title, "year": year,
             "howpublished": first("og:site_name", "citation_journal_title"), "url": given,
             "urldate": datetime.date.today().isoformat()}
    if first("citation_doi"):
        entry["doi"] = bibtex.doi(first("citation_doi"))
    entry["key"] = made_key(entry) or "web"
    return card(bibtex_of(entry), entry["key"], urllib.parse.urlsplit(given).hostname or "the page")


def tidy(source):
    """doi.org's BibTeX on one line, as an entry a field a line."""
    found, _p = bibtex.parse(source)
    if not found:
        return source
    m = re.match(r"\s*@\s*(\w+)\s*[{(]\s*([^,\s]*)\s*,", source)
    body = source[m.end():].rstrip().rstrip("})").strip() if m else ""
    fields = []
    depth, start, quote = 0, 0, False
    for k, ch in enumerate(body):
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
        elif ch == '"' and depth == 0:
            quote = not quote
        elif ch == "," and depth == 0 and not quote:
            fields.append(body[start:k].strip())
            start = k + 1
    fields.append(body[start:].strip())
    fields = [re.sub(r"^(\w+)\s*=\s*", lambda m: m.group(1).lower() + " = ", f) for f in fields if f]
    return f"@{m.group(1)}{{{m.group(2)},\n" + ",\n".join("  " + f for f in fields) + "\n}\n" if m else source
