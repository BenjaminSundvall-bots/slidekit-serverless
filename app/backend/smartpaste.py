"""Smart paste's server side (editor/smartpaste.js): a picture's web address pasted on a slide is
fetched once into the slide's own folder, so that the slide shows it offline from then on and the
file is the slide's like any other picture (deck.save_asset names it and never stores it twice).

Only http and https, only what answers as a picture, at most deck.MAX_ASSET. Anything else is a
DeckError in plain words, and the editor keeps the pasted address as it is."""
import os
import re
import urllib.error
import urllib.parse
import urllib.request

import deck

ENDINGS = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/avif": ".avif", "image/svg+xml": ".svg"}


def name_for(url, kind):
    """The file's name: the address's last part (without its ending), else 'picture', with the ending its type gives."""
    stem = os.path.splitext(os.path.basename(urllib.parse.urlparse(url).path))[0]
    return (re.sub(r"[^A-Za-z0-9_-]+", "-", urllib.parse.unquote(stem)).strip("-_")[:60] or "picture") + ENDINGS[kind]


def fetch_picture(slide, url):
    """Fetches the picture at `url` into the slide's folder. Returns the name to write in the slide."""
    url = str(url or "").strip()
    if not re.match(r"^https?://\S+$", url, re.I):
        raise deck.DeckError("only a web address (http:// or https://) can be fetched")
    deck.slide_path(slide)  # (refuses anything that is not a slide of the library)
    request = urllib.request.Request(url, headers={"Accept": "image/*", "User-Agent": "slide-deck (paste)"})
    try:
        with urllib.request.urlopen(request, timeout=15) as r:
            kind = (r.headers.get_content_type() or "").lower()
            if kind not in ENDINGS:
                raise deck.DeckError("that address is not a picture" + (f" (it is {kind})" if kind else ""))
            body = r.read(deck.MAX_ASSET + 1)
    except urllib.error.HTTPError as e:
        raise deck.DeckError("nothing found there" if e.code == 404 else f"the site answered {e.code}") from e
    except (urllib.error.URLError, OSError) as e:
        raise deck.DeckError("cannot reach the web (offline?)") from e
    if len(body) > deck.MAX_ASSET:
        raise deck.DeckError(f"the picture is larger than {deck.MAX_ASSET // 1048576} MB")
    return deck.save_asset(slide, name_for(url, kind), [body])
