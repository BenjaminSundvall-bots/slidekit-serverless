# Installing

Part of [the manual](README.md).

The steps are on the [Install page](https://ailab-tools.gitlab-pages.liu.se/slide-tool/docs/). The tool is
one command, `slide-deck`; `slide-deck --help` lists the others (run, launcher, new, slide, export, import, validate, install, uninstall).

The package has no dependencies. reveal.js and KaTeX are not inside it. The first run fetches them once,
at pinned versions with checksums, into the user's data folder: `~/.local/share/slide-deck`,
`~/Library/Application Support/slide-deck` on macOS, or `%LOCALAPPDATA%\slide-deck` on Windows. That
download is the only time the tool needs the internet. The settings live in `~/.config/slide-deck`, or
`%APPDATA%\slide-deck` on Windows. `slide-deck uninstall` lists what the tool made, and it never
removes your library.

Two things are optional, and the tool says when one is missing. **git** keeps the history of your
slides; without it the tool works and keeps no versions. **uv with a Chromium browser** draws the
library page's pictures of slides, `./slide shot` and the PDF; without it the library page shows live
slides instead of pictures. The tool uses a Chrome, Chromium or Edge you already have, and only when
there is none does install ask once whether to download a private one of about 150 MB
(`--chromium` or `--no-chromium` answer without asking; Firefox is not used). The tool is developed and checked on Linux; Windows and macOS are untested so far.

The first time, the library page welcomes you and offers to make your library: a folder of your own,
`~/slides` unless you choose another, kept as a git repository, with the two examples below in it.
After that, every run opens it.

On a Linux desktop there are two packages as well, on the [latest
release](https://gitlab.liu.se/ailab-tools/slide-tool/-/releases/permalink/latest): the
[.deb](https://gitlab.liu.se/ailab-tools/slide-tool/-/releases/permalink/latest/downloads/slide-deck.deb) for Ubuntu
and Debian and the [Arch
package](https://gitlab.liu.se/ailab-tools/slide-tool/-/releases/permalink/latest/downloads/slide-deck.pkg.tar.zst)
. Install the file you downloaded, whatever name it was saved under (it may carry the version):
`sudo apt install ./` and the .deb file's name, or `sudo pacman -U` and the Arch package's. CI builds them at each version tag; `scripts/package.py deb` and
`scripts/package.py arch` make the same into `out/packages/`. They hold reveal.js and KaTeX, so nothing is fetched, and they put
slide-deck in the desktop's menu. That entry starts the launcher (`slide-deck launcher`): a small window that says
slide-deck is running, with Open in browser and Open in its own window (a Chrome, Chromium, Edge or Brave in its
app mode). Closing the window stops the server; starting it again brings the window forward and opens the page.
The menu entry starts the package's own copy, `/usr/bin/slide-deck`. A copy installed with uv, pipx or pip as well
(in `~/.local/bin`) may be the one a terminal's `slide-deck` finds first: keep one of the two (`uv tool uninstall
slide-deck`, or `which -a slide-deck` to see both).

The dock shows slide-deck's icon and name for the launcher and for the page in its own window, under one entry: both
windows have the class the menu entry names (`app/cli/desktop.py`). This holds for Chrome and Chromium on GNOME,
Wayland and X11 alike. Brave's and Edge's own window on Wayland gets the icon and name too, as an entry of its own.

In a clone, `./install` and `./run` do the same as `slide-deck install` and `slide-deck`, and `./uninstall`
removes what `./install` made. On Linux `./install` also puts slide-deck in the desktop's menu, starting the
clone's launcher, with the same icon and window class as the packages.
