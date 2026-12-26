"""The launcher, `slide-deck launcher`: a small window that is slide-deck while it is open. What a
desktop's menu entry starts (the .deb and the Arch package: scripts/package.py), for someone who
never opens a terminal.

    slide-deck launcher [<presentation>] [--port N] [--library PATH]

It starts the server (app/backend/serve.py, as ./run does, a process of its own) and shows whether
it runs, which library it serves, and two ways in: Open in browser, and Open in its own window (a
Chrome, Chromium, Edge or Brave already installed, in its app mode: no tabs, no address bar).
Closing the window stops the server, which first closes the history's open entries as on Ctrl+C.
The way opened last is remembered (config.json, "launcher": "browser" | "window") and opened by
itself the next time. Started a second time it brings the first window forward and opens the page
again (a desktop may refuse to raise a window, and a click should always show something).

Started from a menu there is no terminal to read, so what goes wrong is shown: an error in a window
of its own and in launcher.log in the data folder; without Tk, a desktop notification.

Tk draws the window (it comes with Python on Windows and macOS; python3-tk on Debian and Ubuntu,
tk on Arch). Without Tk or a screen it says so and serves as ./run does. Standard library only;
everything but window() works without Tk (tests/package-check.py).
"""
import collections
import os
import queue
import re
import signal
import socket
import subprocess
import sys
import threading
import time
import traceback
import webbrowser

CLI = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(CLI))
BACKEND = os.path.join(ROOT, "app", "backend")
sys.path.insert(0, BACKEND)
import browsers  # noqa: E402
import places  # noqa: E402
sys.path.insert(0, CLI)
import desktop  # noqa: E402  (app/cli/desktop.py: the windows' one class, the menu entries)

HELLO, SHOW = b"slide-deck launcher\n", b"show\n"
SERVING = re.compile(r"^Serving (?:the library (?P<library>.+?)|the tool's examples.*?) at (?P<url>http://127\.0\.0\.1:\d+/\S*)")


def serving(line):
    """What the server's first line says: {"url", "library"} (library None: the examples, no
    library set yet), or None for any other line."""
    found = SERVING.match(line.strip())
    return {"url": found.group("url"), "library": found.group("library")} if found else None


class Server:
    """The server as a process of its own. Its lines are read on a thread; what happens is put on
    `events` as ("serving", {"url", "library"}) and ("stopped", exit code)."""

    def __init__(self, arguments=(), events=None):
        self.events = events if events is not None else queue.Queue()
        self.lines = collections.deque(maxlen=12)  # its last words, shown when it stops by itself
        self.said = None
        env = {**os.environ, "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUNBUFFERED": "1"}
        self.process = subprocess.Popen(
            [sys.executable, "-B", os.path.join(BACKEND, "serve.py"), "--no-open", *arguments],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True,
            encoding="utf-8", errors="replace", env=env)
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.process.stdout:
            if line.strip():
                self.lines.append(line.rstrip())
            found = None if self.said else serving(line)
            if found:
                self.said = found
                self.events.put(("serving", found))
        self.events.put(("stopped", self.process.wait()))

    def stop(self, wait=8):
        """Asks the server to stop (it commits the history's open entries first), then makes sure."""
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(wait)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()


class Single:
    """One launcher per user: the first listens on a local port written to launcher.port in the
    data folder; a second finds it there, asks it to show its window, and is told so."""

    def __init__(self, folder=None):
        self.file = os.path.join(folder or places.data_dir(), "launcher.port")
        self.listener = None

    def other(self):
        """True when another launcher answered and was asked to show itself."""
        try:
            with open(self.file, encoding="utf-8") as f:
                port = int(f.read().strip())
            with socket.create_connection(("127.0.0.1", port), timeout=1) as s:
                s.settimeout(1)
                if s.recv(len(HELLO)) != HELLO:
                    return False
                s.sendall(SHOW)
                return True
        except (OSError, ValueError):
            return False

    def listen(self, asked):
        """Becomes the one: asked() is called (on a thread) each time another launcher starts."""
        listener = self.listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(2)
        os.makedirs(os.path.dirname(self.file), exist_ok=True)
        places.write_atomic(self.file, f"{listener.getsockname()[1]}\n")

        def accept():
            while True:
                try:
                    peer, _ = listener.accept()
                except OSError:
                    return  # closed
                with peer:
                    try:
                        peer.sendall(HELLO)
                        peer.settimeout(1)
                        if peer.recv(len(SHOW)) == SHOW:
                            asked()
                    except OSError:
                        pass
        threading.Thread(target=accept, daemon=True).start()

    def close(self):
        if self.listener:
            self.listener.close()
            self.listener = None
            try:
                os.remove(self.file)
            except OSError:
                pass


def own_window(url, browser=None, start=subprocess.Popen):
    """Opens the address in a window of its own: an installed Chrome-family browser's app mode, with the
    launcher's class, so that the dock shows slide-deck's icon and name for it (app/cli/desktop.py).
    False when there is none (a Firefox alone has no such mode)."""
    browser = browser or browsers.system()
    if not browser:
        return False
    start([browser, *desktop.browser_flags(url)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
          stderr=subprocess.DEVNULL, start_new_session=True)
    return True


def remembered():
    """The way opened last: "browser" (also the first time) or "window"."""
    return "window" if places.config().get("launcher") == "window" else "browser"


class NoWindow(Exception):
    """Tk or a screen is missing: why, in words."""


def log(text):
    """A line (or a traceback) in launcher.log in the data folder: what a start from a menu cannot say elsewhere."""
    try:
        path = os.path.join(places.data_dir(), "launcher.log")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        fresh = not os.path.isfile(path) or os.path.getsize(path) > 200_000  # (never a file that grows for ever)
        with open(path, "w" if fresh else "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {text.rstrip()}\n")
    except OSError:
        pass


def notify(title, text):
    """A desktop notification, where notify-send is (GNOME, KDE and most others); nothing without it."""
    try:
        subprocess.run(["notify-send", "--app-name=slide-deck", title, text], timeout=5,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError):
        pass


def screen():
    """Tk and its first window: (tk, ttk, root). Raises NoWindow before anything is started."""
    try:
        import tkinter as tk
        from tkinter import ttk
    except ImportError:
        raise NoWindow("the window needs Tk (Ubuntu and Debian: sudo apt install python3-tk; Arch: sudo pacman -S tk)") from None
    try:
        return tk, ttk, tk.Tk(className="slide-deck")
    except tk.TclError as e:
        raise NoWindow(f"no window could be opened ({e})") from None


def window(arguments, single, tk, ttk, root):
    """The window; returns when it is closed. It is a Toplevel, not Tk's own first window: only a Toplevel's
    class is kept exactly as given (Tk changes the case of its first window's), and the dock matches it to
    slide-deck.desktop by that class, as it does the page's own window (app/cli/desktop.py)."""
    try:
        root.iconphoto(True, tk.PhotoImage(file=os.path.join(ROOT, "app", "core", "icons", "mark-256.png")))
    except tk.TclError:
        pass
    root.withdraw()
    top = tk.Toplevel(root, class_=desktop.WINDOW_CLASS, name="slide-deck")  # (WM_CLASS: "slide-deck", the class)
    top.title("slide-deck")
    top.resizable(False, False)
    if root.tk.call("tk", "windowingsystem") == "x11":
        try:
            ttk.Style(root).theme_use("clam")  # (X11's default theme is the 1990s' one)
        except tk.TclError:
            pass
    events = queue.Queue()
    browser = browsers.system()
    state = {"url": None, "closing": False}

    frame = ttk.Frame(top, padding=18)
    frame.grid()
    status = ttk.Label(frame, text="Starting slide-deck…", font=("TkDefaultFont", 13, "bold"))
    status.grid(row=0, column=0, columnspan=2, sticky="w")
    detail = ttk.Label(frame, text="", wraplength=420, justify="left")
    detail.grid(row=1, column=0, columnspan=2, sticky="w", pady=(4, 14))

    def open_browser():
        webbrowser.open(state["url"])
        places.set_config({"launcher": "browser"})

    def open_window():
        if own_window(state["url"], browser):
            places.set_config({"launcher": "window"})

    in_browser = ttk.Button(frame, text="Open in browser", command=open_browser, state="disabled")
    in_browser.grid(row=2, column=0, sticky="ew", padx=(0, 6))
    in_window = ttk.Button(frame, text="Open in its own window", command=open_window, state="disabled")
    in_window.grid(row=2, column=1, sticky="ew", padx=(6, 0))
    hint = "Closing this window stops slide-deck. Your work is saved as you go."
    if not browser:
        hint = "Its own window needs Chrome, Chromium, Edge or Brave.\n" + hint
    ttk.Label(frame, text=hint, wraplength=420, justify="left", foreground="#555").grid(
        row=3, column=0, columnspan=2, sticky="w", pady=(14, 10))
    close_button = ttk.Button(frame, text="Stop and close")
    close_button.grid(row=4, column=1, sticky="e")
    frame.columnconfigure((0, 1), weight=1, uniform="ways")

    def close():
        if state["closing"]:
            return
        state["closing"] = True
        status.config(text="Stopping slide-deck…")
        for button in (in_browser, in_window, close_button):
            button.config(state="disabled")
        root.update_idletasks()
        server.stop()
        single.close()
        root.destroy()
    close_button.config(command=close)
    top.protocol("WM_DELETE_WINDOW", close)
    # Told to end from outside (logging out, kill): the same close, so the server never outlives the window.
    for name in ("SIGTERM", "SIGHUP", "SIGINT"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), lambda *_: events.put(("close", None)))

    def show():
        top.deiconify()
        top.lift()
        top.attributes("-topmost", True)  # (most window managers only then bring it forward)
        top.after(300, lambda: top.attributes("-topmost", False))
        top.focus_force()

    def pump():
        if state["closing"]:
            return
        while True:
            try:
                kind, told = events.get_nowait()
            except queue.Empty:
                break
            if kind == "serving":
                state["url"] = told["url"]
                status.config(text="slide-deck is running")
                where = f"Library: {told['library']}" if told["library"] else "Showing the examples: no library of your own yet (the page offers to make one)."
                detail.config(text=f"{where}\n{told['url']}")
                in_browser.config(state="normal")
                if browser:
                    in_window.config(state="normal")
                (open_window if remembered() == "window" and browser else open_browser)()
            elif kind == "stopped":
                log(f"the server stopped by itself ({told}):\n" + "\n".join(server.lines))
                state["url"] = None
                status.config(text="slide-deck stopped")
                detail.config(text="\n".join(server.lines) or "The server stopped without a word.")
                in_browser.config(state="disabled")
                in_window.config(state="disabled")
                close_button.config(text="Close")
            elif kind == "show":
                show()
                if state["url"]:  # (a desktop may refuse to raise the window: the page opens in any case)
                    (open_window if remembered() == "window" and browser else open_browser)()
            elif kind == "close":
                return close()
        root.after(100, pump)
    server = Server(arguments, events)  # (started once the window is whole: nothing above leaves it running)
    try:
        single.listen(lambda: events.put(("show", None)))
        root.after(100, pump)
        root.mainloop()
    finally:  # (also when the window is taken away without a close: the server never outlives it)
        server.stop()
        single.close()
    return 0


def main(arguments=()):
    arguments = list(arguments)
    if arguments and arguments[0] in ("-h", "--help"):
        print(__doc__.strip())
        return 0
    single = Single()
    if single.other():
        print("launcher: slide-deck is running already; its window was brought forward and its page opened")
        return 0
    try:
        tk, ttk, root = screen()
    except NoWindow as e:
        said = f"launcher: {e}; serving without it, as `slide-deck run`"
        print(said, file=sys.stderr)
        log(said)
        notify("slide-deck runs without its window", f"{e}. It is served in your browser; to stop it, log out or run: pkill -f serve.py")
        env = {**os.environ, "PYTHONUTF8": "1", "PYTHONDONTWRITEBYTECODE": "1"}
        return subprocess.call([sys.executable, "-B", os.path.join(BACKEND, "serve.py"), *arguments], env=env)
    try:
        return window(arguments, single, tk, ttk, root)
    except Exception:  # (from a menu nobody reads a traceback: it goes to the log and a window)
        told = traceback.format_exc()
        print(told, file=sys.stderr)
        log("the launcher failed:\n" + told)
        try:
            from tkinter import messagebox
            messagebox.showerror("slide-deck", "slide-deck could not start.\n\n" + told.strip().splitlines()[-1]
                                 + f"\n\nThe whole error is in {os.path.join(places.data_dir(), 'launcher.log')}")
        except Exception:
            notify("slide-deck could not start", told.strip().splitlines()[-1])
        return 1

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
