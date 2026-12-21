#!/usr/bin/env python3
"""Start the wardrobe and open it in the browser. This is what «Start.bat» runs
in the Windows bundle; it works the same anywhere:

  python3 app/launch.py

If the app is already running (a second double-click), it only opens the
browser. If the usual port is taken by another program, it uses the next one.
An installed copy first updates itself from GitHub (app/update.py).
"""

import json
import socket
import subprocess
import sys
import threading
import urllib.request
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # the Windows bundle's Python adds nothing by itself

PORTS = range(8765, 8776)


def ours(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=2) as r:
            return json.load(r).get("app") == "wardrobe"
    except Exception:
        return False


def busy(port):
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def main():
    updated = False
    for port in PORTS:
        url = f"http://localhost:{port}/"
        if ours(port):
            print(f"The wardrobe is already running: {url}")
            webbrowser.open(url)
            return
        if busy(port):
            continue
        if not updated:
            # In its own process, so the new code is what gets imported below.
            subprocess.run([sys.executable, "-X", "utf8", str(HERE / "update.py")], check=False)
            updated = True
        import server  # noqa: E402  (after the update)
        try:
            httpd = server.make_server("127.0.0.1", port)
        except OSError:
            continue
        print("=" * 56)
        print(f"  Wardrobe is running at {url}")
        print("  Keep this window open while you use it.")
        print("  Close this window to stop the wardrobe.")
        print("=" * 56)
        threading.Timer(0.8, webbrowser.open, (url,)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
        return
    print(f"No free port between {PORTS.start} and {PORTS.stop - 1}. Restart the computer and try again.")
    input("Press Enter to close.")


if __name__ == "__main__":
    main()
