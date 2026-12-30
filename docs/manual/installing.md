# Installing

Part of [the manual](README.md).

There is nothing to install. Open <https://benjaminsundvall-bots.github.io/slidekit-serverless/> in a browser, on a computer, a tablet or a phone. The first
visit fetches the tool; after that the page opens with no internet.

The first time, the page says "Welcome to slidekit" and offers two ways to begin:

- **Continue with GitHub.** GitHub asks you to sign in and which repositories the tool may use, and you come back
  to the same card. Then either **Open a library from GitHub** (pick the repository, Open library) or **New
  library** (a name; it is backed up to the repository you pick).
- **Start on this device only.** A name and Create library; no account is needed.

A library is kept in the browser, on that device: clearing the site's data removes it, so a library you care about
should be backed up. A library made on this device only can be backed up later: its tab's menu has **Back up to
GitHub…**, which opens a short dialog (the editor's cloud and the History panel open the same one):

1. **Continue with GitHub.** GitHub asks you to sign in and which repositories the tool may use.
2. With no repository yet: **Create on GitHub** (the page comes filled in, private), then **Choose on GitHub**,
   where you pick that one repository. With one repository it is used at once;
   with several you choose from a list.
3. The library is sent, and the line says "Backed up to you/slides · just now". From then on every version is sent
   by itself.

On another device, open the page, choose **Continue with GitHub**, and pick the repository under Open a library
from GitHub.

The circle at the top right of the library page lists the accounts on the device. **Add an account…** adds another
one (a second GitHub account: switch accounts on GitHub when it asks); each library remembers the account it is
backed up through, and its tab says which ("Backed up to you/slides · as you"). **Sign out** removes one account
from that device only; a library that was backed up through it then says "Needs connecting again".

**Use a key instead** is the other way, with nothing between you and GitHub: make a repository, make a key on GitHub
that may write to it (GitHub calls it a fine-grained token; the dialog's link fills the page in), and paste it. The key
is kept on the device as one more account and goes to another device by a QR code or a link (the account's row → Use on another device…). It is
the only way where the tool is hosted by someone who has not set up the sign-in (`worker/README.md`).

Every version of every slide is kept, as git commits, without git installed: the tool has its own.

Three things the page does not do yet. It makes no PDF: export the presentation and print the exported file from
the browser. It has no Chat panel. And it does not open PowerPoint or Beamer files: that is a command, on a library
that is a folder on a computer (a clone of the library's repository), with Python 3.10 or later and nothing else:

```
./convert DIR import talk.pptx | talk.tex     a presentation in the library DIR from a PowerPoint or Beamer file
./convert DIR export NAME --pptx | --beamer   a presentation of that library as a PowerPoint file or a Beamer .tex
```

The local install (`./install`, `./run`, `./uninstall`, the `slide-deck` command, the launcher window, the .deb and
Arch packages) was removed on 2026-12-26.

For developers: the same pages run from a clone with `node tests/server/static.mjs 8790 /tool/`, at
<http://127.0.0.1:8790/tool/>. The tool is developed and checked in Chromium on Linux; Firefox and Safari are
untried so far.
