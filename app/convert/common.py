"""What the readers and writers share about files, in one place: the kinds of file a slide shows or plays (by extension
and content type), a picture's size from its header, and the addresses of a YouTube video. Nothing of any format's
words: those stay in its own two modules (`tests/repo-check.py` holds this). Standard library and app/backend/deck.py.
"""
import mimetypes
import os
import re
import struct

import deck

# The files a browser shows or plays, by extension: what a slide's folder may hold (deck.ASSET_KINDS) and a little more.
PICTURES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml",
            ".webp": "image/webp", ".avif": "image/avif"}
VIDEOS = {".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4", ".ogv": "video/ogg"}
SOUNDS = deck.SOUNDS
TYPES = {**PICTURES, **VIDEOS, **SOUNDS}
EXTENSION = {mime: ext for ext, mime in reversed(PICTURES.items())}  # a picture's content type → its usual extension (.jpg)
YOUTUBE = re.compile(r"(?:[?&]v=|youtu\.be/|/embed/|/shorts/|/live/|/v/)([A-Za-z0-9_-]{11})")
MARKED = re.compile(r"(?i)<(b|strong|i|em|u|s|a|span)(\s[^<>]*)?>")  # a line of a shape's data-text holding inline elements (SPEC; theme/deck.js's)
YOUTUBE_HOST = re.compile(r"(?i)https?://([\w-]+\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)/")


def type_of(name):
    """A file's content type by its extension: TYPES', else what Python's mimetypes says, else application/octet-stream."""
    return TYPES.get(os.path.splitext(name)[1].lower()) or mimetypes.guess_type(name)[0] or "application/octet-stream"


def sniff(data):
    """A PNG's, GIF's or JPEG's content type from its first bytes (the kinds pdflatex reads), "" for any other."""
    return "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "image/gif" if data[:4] == b"GIF8" else "image/jpeg" if data[:2] == b"\xff\xd8" else ""


def picture_size(data, mime):
    """(width, height) of a picture's own pixels from its header (PNG, GIF, JPEG, WebP, SVG), None when it cannot be told."""
    try:
        if mime == "image/png" and data[12:16] == b"IHDR":
            return struct.unpack(">II", data[16:24])
        if mime == "image/gif":
            return struct.unpack("<HH", data[6:10])
        if mime == "image/jpeg":
            i = 2
            while i < len(data) - 9:
                marker, length = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
                if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                    h, w = struct.unpack(">HH", data[i + 5:i + 9])
                    return w, h
                i += 2 + length
        if mime == "image/webp":
            chunk = data[12:16]
            if chunk == b"VP8 ":
                return struct.unpack("<HH", data[26:30])[0] & 0x3FFF, struct.unpack("<HH", data[26:30])[1] & 0x3FFF
            if chunk == b"VP8L":
                b = int.from_bytes(data[21:25], "little")
                return (b & 0x3FFF) + 1, ((b >> 14) & 0x3FFF) + 1
            if chunk == b"VP8X":
                return int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1
        if mime == "image/svg+xml":
            top = re.search(r"<svg\b[^>]*>", data[:4000].decode("utf-8", "replace"))
            box = re.search(r"""viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)""", top.group(0)) if top else None
            w = re.search(r"""\swidth\s*=\s*["']([\d.]+)(px)?["']""", top.group(0)) if top else None
            h = re.search(r"""\sheight\s*=\s*["']([\d.]+)(px)?["']""", top.group(0)) if top else None
            if w and h:
                return float(w.group(1)), float(h.group(1))
            if box:
                return float(box.group(1)), float(box.group(2))
    except (struct.error, IndexError, ValueError):
        pass
    return None


def youtube(url):
    """A YouTube address's video id and start in seconds (?t=90, ?t=1m30s or ?start=90), or None for any other address."""
    found = YOUTUBE.search(url or "")
    start = re.search(r"[?&#](?:t|start)=((?:\d+[hms]?)+)", url or "")
    seconds = sum(int(n) * {"h": 3600, "m": 60}.get(unit, 1) for n, unit in re.findall(r"(\d+)([hms]?)", start[1])) if start else 0
    return (found[1], seconds) if found and YOUTUBE_HOST.match(url) else None


def watch(video, start=0):
    """The watch page of a YouTube video from `start` seconds: the address Media.url holds for one."""
    return f"https://www.youtube.com/watch?v={video}" + (f"&t={int(start)}s" if start else "")
