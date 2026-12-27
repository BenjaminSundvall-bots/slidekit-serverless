# Where the parts come from

Part of [the manual](README.md).

- reveal.js 6.0.2 and KaTeX 0.19.1 are not in this repository: `python3 -B app/backend/fetch-vendor.py` fetches them from
  the npm registry, at those pinned versions and checked against their checksums, into
  `vendor/` (git-ignored), and keeps each package's own licence file there. Both are MIT-licensed.
- `app/theme/themes/liu/logo-black.svg` and `app/theme/themes/liu/logo-white.svg` are Linköping University's,
  taken from its PowerPoint template.
- The test fixture in `tests/library/` links to YouTube videos by address; nothing of them is stored.
- The tool itself is MIT-licensed (see LICENSE); the LiU logos are excluded.
