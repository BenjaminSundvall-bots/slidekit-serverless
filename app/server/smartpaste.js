// smartpaste.py carried over (S.smartpaste). Smart paste's server side (editor/smartpaste.js): a picture's web
// address pasted on a slide is fetched once into the slide's own folder, so that the slide shows it offline from
// then on and the file is the slide's like any other picture (deck.save_asset names it and never stores it twice).
//
// Only http and https, only what answers as a picture, at most deck.MAX_ASSET. Anything else is a
// DeckError in plain words, and the editor keeps the pasted address as it is.
//
// (urllib is fetch() here. A browser lets a page's worker read another site's answer only when that site allows it
// (CORS): a picture it does not allow is "cannot reach the web (offline?)", as a failed connection is, since the
// browser does not say which it was. The request says no User-Agent of its own: a browser does not let it.)
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  const smartpaste = S.smartpaste = S.smartpaste || {};

  const ENDINGS = smartpaste.ENDINGS = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp", "image/avif": ".avif", "image/svg+xml": ".svg" };

  // ---- what Python did by itself, for this file only ----
  const WS = "\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const strip = (text) => String(text).replace(new RegExp(`^[${WS}]+|[${WS}]+$`, "g"), "");
  /** urllib.parse.urlparse(url).path: the address without its scheme, site, query, fragment and ;parameters. */
  const path_of = (url) => {
    let rest = url.replace(/^[A-Za-z][A-Za-z0-9+.-]*:/, "");
    if (rest.includes("#")) rest = rest.slice(0, rest.indexOf("#"));
    if (rest.includes("?")) rest = rest.slice(0, rest.indexOf("?"));
    if (rest.startsWith("//")) { const cut = rest.indexOf("/", 2); rest = cut < 0 ? "" : rest.slice(cut); }
    const last = rest.includes("/") ? rest.indexOf(";", rest.lastIndexOf("/")) : rest.indexOf(";");
    return last < 0 ? rest : rest.slice(0, last);
  };
  /** message.get_content_type(): the answer's kind, lower case, without its parameters; text/plain when it names none. */
  const content_type = (answer) => {
    const kind = strip(String(answer.headers.get("content-type") || "").split(";")[0]).toLowerCase();
    return kind.split("/").length === 2 ? kind : "text/plain";
  };
  /** r.read(limit): the answer's body, at most `limit` bytes of it. */
  const read_most = async (answer, limit) => {
    if (!answer.body || !answer.body.getReader) return new Uint8Array(await answer.arrayBuffer()).slice(0, limit);
    const reader = answer.body.getReader(), chunks = [];
    let size = 0;
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); size += value.length;
    }
    if (size >= limit) await reader.cancel().catch(() => {});
    return py.concat(chunks).slice(0, limit);
  };

  /** The file's name: the address's last part (without its ending), else 'picture', with the ending its type gives. */
  smartpaste.name_for = (url, kind) => {
    const stem = py.path.splitext(py.path.basename(path_of(url)))[0];
    return (py.unquote(stem).replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "").slice(0, 60) || "picture") + ENDINGS[kind];
  };

  /** Fetches the picture at `url` into the slide's folder. Returns the name to write in the slide. */
  smartpaste.fetch_picture = async (slide, url) => {
    url = strip(String(url || ""));
    if (!new RegExp(`^https?://[^${WS}]+$`, "i").test(url)) throw new S.DeckError("only a web address (http:// or https://) can be fetched");
    await S.deck.slide_path(slide);  // (refuses anything that is not a slide of the library)
    // (fetch fails for no connection, a refusal by the site's rules, a timeout: URLError and OSError in Python)
    const unreachable = () => new S.DeckError("cannot reach the web (offline?)");
    let r, body;
    try { r = await fetch(url, { headers: { Accept: "image/*" }, signal: AbortSignal.timeout(15000) }); } catch (e) { throw unreachable(); }
    if (!r.ok) throw new S.DeckError(r.status === 404 ? "nothing found there" : `the site answered ${r.status}`);
    const kind = content_type(r);
    if (!Object.hasOwn(ENDINGS, kind)) throw new S.DeckError("that address is not a picture" + (kind ? ` (it is ${kind})` : ""));
    try { body = await read_most(r, S.deck.MAX_ASSET + 1); } catch (e) { throw unreachable(); }
    if (body.length > S.deck.MAX_ASSET) throw new S.DeckError(`the picture is larger than ${Math.floor(S.deck.MAX_ASSET / 1048576)} MB`);
    return S.deck.save_asset(slide, smartpaste.name_for(url, kind), [body]);
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: the User-Agent "slide-deck (paste)" (a browser sends its own).
