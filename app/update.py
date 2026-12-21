#!/usr/bin/env python3
"""Update an installed copy (the Windows bundle) from the latest GitHub Release.

app/launch.py runs this before starting the app, so the person never has to do
anything. It only replaces code (app/, tools/, web/dist/, README.txt, VERSION);
the wardrobe itself (processed/, uploads/, data/) is never in an update. Any
problem (no internet, GitHub unreachable, a bad download) leaves the installed
version as it is and the app starts normally.

Releases are built by .github/workflows/release.yml when a tag like v1.2.0 is
pushed. A release that needs new Python packages can't be installed this way:
send a new full bundle instead (tools/make_windows_bundle.py).

  python app/update.py            # check and install
  python app/update.py --check    # only say whether there is an update
"""

import io
import json
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

REPO = "plus98/drawer"
ASSET = "Kamad-update.zip"
ROOT = Path(__file__).resolve().parent.parent
VERSION_FILE = ROOT / "VERSION"
# What an update may replace. Start.bat is left alone: Windows reads a running
# batch file as it goes, so rewriting it mid-run would break it.
REPLACE_DIRS = ("app", "tools", "web/dist")
REPLACE_FILES = ("README.txt", "VERSION")


def installed():
    return VERSION_FILE.read_text(encoding="utf-8").strip() if VERSION_FILE.exists() else None


def is_install():
    """Only an installed bundle updates itself, never a development checkout."""
    return VERSION_FILE.exists() and not (ROOT / ".git").exists()


def parse(v):
    try:
        return tuple(int(x) for x in v.lstrip("v").split("."))
    except (AttributeError, ValueError):
        return None


def latest():
    req = urllib.request.Request(f"https://api.github.com/repos/{REPO}/releases/latest",
                                 headers={"Accept": "application/vnd.github+json", "User-Agent": "drawer-updater"})
    with urllib.request.urlopen(req, timeout=8) as r:
        rel = json.load(r)
    asset = next((a for a in rel.get("assets", []) if a["name"] == ASSET), None)
    return rel["tag_name"], asset and asset["browser_download_url"]


def newer(remote, local):
    r, l = parse(remote), parse(local)
    return r > l if r and l else remote != local


def download(url):
    req = urllib.request.Request(url, headers={"User-Agent": "drawer-updater"})
    with urllib.request.urlopen(req, timeout=30) as r:
        total = int(r.headers.get("Content-Length") or 0)
        buf, done = io.BytesIO(), 0
        while chunk := r.read(256 * 1024):
            buf.write(chunk)
            done += len(chunk)
            if total:
                print(f"\r  downloading {done * 100 // total}%", end="", flush=True)
        print()
    return buf


def apply(data):
    """Unpack into a staging folder first; replace the code only once all of it is there."""
    with zipfile.ZipFile(data) as z:
        if z.testzip() is not None:
            raise ValueError("damaged download")
        names = z.namelist()
        prefix = names[0].split("/")[0] + "/"
        if f"{prefix}app/server.py" not in names or f"{prefix}VERSION" not in names:
            raise ValueError("not an update of this app")
        with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
            stage = Path(tmp)
            for name in names:
                rel = name[len(prefix):]
                if not rel or name.endswith("/") or ".." in Path(rel).parts:
                    continue
                if rel in REPLACE_FILES or any(rel.startswith(d + "/") for d in REPLACE_DIRS):
                    target = stage / rel
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(z.read(name))
            # All or nothing: old folders are moved aside and put back if anything
            # fails (on Windows a file held open, e.g. by antivirus, blocks a rename).
            moved = []
            try:
                for d in REPLACE_DIRS:
                    if not (stage / d).is_dir():
                        continue
                    old, backup = ROOT / d, ROOT / f"{d}.old"
                    shutil.rmtree(backup, ignore_errors=True)
                    if old.exists():
                        old.rename(backup)
                    moved.append((old, backup))
                    shutil.move(str(stage / d), str(old))
            except Exception:
                for old, backup in reversed(moved):
                    shutil.rmtree(old, ignore_errors=True)
                    if backup.exists():
                        backup.rename(old)
                raise
            for _, backup in moved:
                shutil.rmtree(backup, ignore_errors=True)
            for f in REPLACE_FILES:  # VERSION last: it marks the update as complete
                if (stage / f).exists():
                    shutil.copyfile(stage / f, ROOT / f)


def main():
    if not is_install():
        return
    local = installed()
    try:
        remote, url = latest()
    except Exception:
        return  # offline or GitHub unreachable: start what is installed
    if not newer(remote, local):
        return
    if "--check" in sys.argv:
        print(f"Update available: {local} -> {remote}")
        return
    if not url:
        return
    print(f"Updating the wardrobe: {local} -> {remote}")
    try:
        apply(download(url))
        print("  updated.")
    except Exception as e:
        print(f"  update skipped ({e}); starting the installed version.")


if __name__ == "__main__":
    main()
