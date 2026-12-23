#!/usr/bin/env python3
"""Build a portable Windows copy of the wardrobe: unzip, double-click Start.bat.

  python3 tools/make_windows_bundle.py              # full: Python, models, app and all data
  python3 tools/make_windows_bundle.py --app-only   # an update: app code only, keeps their data

Needs, in build/cache/ (see the commands at the end of this docstring):
  python-3.12.10-embed-amd64.zip   the official "embeddable" Windows Python
  site-packages/                   the pipeline's packages, Windows builds
and the two cut-out models in ~/.rembg/models/ (or $REMBG_HOME/models/).

Output: build/Kamad/ and build/Kamad-windows.zip (or build/Kamad-update.zip).

The full bundle carries a copy of processed/, data/wardrobe.db and uploads/: from
then on the copy on the Windows PC is the real wardrobe. It updates its code by
itself from GitHub Releases (app/update.py); a release is the --app-only zip,
built by .github/workflows/release.yml when a tag like v1.2.0 is pushed. It holds
no data, so their edits, outfits and photos stay. Releases that need new Python
packages need a new full bundle.

  curl -fLO --output-dir build/cache https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip
  uv pip install --target build/cache/site-packages --python-platform x86_64-pc-windows-msvc \\
     --python-version 3.12 --only-binary :all: -r tools/requirements.txt
  uv pip install --target build/cache/msvc --python-platform x86_64-pc-windows-msvc \
     --python-version 3.12 --only-binary :all: msvc-runtime
"""

import argparse
import os
import shutil
import sqlite3
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
CACHE = BUILD / "cache"
PY_ZIP = CACHE / "python-3.12.10-embed-amd64.zip"
MODELS = ("isnet-general-use", "u2net_cloth_seg")
SKIP = shutil.ignore_patterns("__pycache__", "*.pyc")

START_BAT = r"""@echo off
title Wardrobe
cd /d "%~dp0"
"python\python.exe" -X utf8 "app\launch.py"
if errorlevel 1 pause
"""

README = """کمد من
=======

باز کردن
--------
۱. روی «Start.bat» دو بار کلیک کنید.
۲. یک پنجره‌ی سیاه باز می‌شود و چند ثانیه بعد، کمد در مرورگر باز می‌شود.
۳. تا وقتی با کمد کار می‌کنید، پنجره‌ی سیاه را نبندید (می‌توانید کوچکش کنید).
۴. برای بستن کمد، پنجره‌ی سیاه را ببندید.

بار اول ممکن است ویندوز بگوید «Windows protected your PC».
روی «More info» و بعد «Run anyway» بزنید. این فقط یک بار است.

اگر مرورگر خودش باز نشد، این نشانی را در مرورگر بزنید:
http://localhost:8765

روی گوشی یا آیپد
----------------
تا وقتی کمد روی رایانه باز است، روی گوشی و آیپدِ همان وای‌فای هم کار می‌کند:
۱. در کمد روی رایانه، دکمه‌ی «روی گوشی» (بالای صفحه) را بزنید.
۲. دوربین گوشی را روی کدی که نشان می‌دهد بگیرید و نشانی را باز کنید.
۳. در سافاری: دکمه‌ی اشتراک‌گذاری، بعد «افزودن به صفحه‌ی اصلی».
بار اول ممکن است ویندوز درباره‌ی دسترسی شبکه بپرسد؛ «Allow access» را بزنید.
اگر گوشی باز نکرد، در تنظیمات وای‌فای ویندوز نوع شبکه را «Private» کنید.
هر کسی که به همان وای‌فای وصل باشد می‌تواند کمد را باز کند.

عکس کاتالوگی
------------
هوش مصنوعی از عکس هر لباس نسخه‌ای اتوکشیده، از روبه‌رو و روی زمینه‌ی سفید می‌سازد.
۱. در صفحه‌ی «کمد»، دکمه‌ی «عکس کاتالوگی» را بزنید.
۲. کلید API حساب GapGPT را یک بار وارد کنید (فقط روی همین کامپیوتر ذخیره می‌شود).
۳. «ساخت برای … لباس» را بزنید. ساخت هر عکس چند ثانیه طول می‌کشد و به اینترنت نیاز دارد.
لباس‌های تازه خودشان عکس کاتالوگی می‌گیرند. عکس واقعی هر لباس سر جایش می‌ماند: در صفحه‌ی لباس
بین «کاتالوگی» و «عکس واقعی» انتخاب کنید، یا اگر عکسی خوب نشد «ساخت دوباره» را بزنید.
عکس‌ها برای ساخت به GapGPT فرستاده می‌شوند.
اگر فایل «Kamad-catalog-pack.zip» برایتان فرستاده‌اند، به کلید نیازی نیست: در همان پنجره
«وارد کردن بسته» را بزنید و فایل را انتخاب کنید. چند دقیقه طول می‌کشد.

نکته‌ها
-------
• همه‌چیز (لباس‌ها، ست‌ها، عکس‌ها) داخل همین پوشه ذخیره می‌شود. پوشه را جابه‌جا یا پاک نکنید.
• برای پشتیبان‌گیری، کافی است کل پوشه را جایی دیگر کپی کنید (وقتی کمد بسته است).
• افزودن لباس با «دوربُری خودکار» حدود یک دقیقه طول می‌کشد. پنجره‌ی سیاه را نبندید.
• دوربُری خودکار برای عکس‌هایی است که روی بخارگیر و چوب‌لباسی ۴۰ سانتی گرفته شده‌اند.
• به اینترنت نیازی نیست (جز دکمه‌ی «هوای محل من» و عکس کاتالوگی).
• به‌روزرسانی خودکار است: هر بار که «Start.bat» را باز می‌کنید، اگر اینترنت وصل باشد و نسخه‌ی تازه‌ای آمده باشد،
  کمد خودش را به‌روز می‌کند. لباس‌ها، ست‌ها و عکس‌های شما دست نمی‌خورند.
"""


def copy_app(out: Path):
    """The code: server, launcher, pipeline tools and the built web app."""
    (out / "app").mkdir(parents=True, exist_ok=True)
    for f in ("server.py", "launch.py", "update.py"):
        shutil.copy2(ROOT / "app" / f, out / "app" / f)
    (out / "tools").mkdir(exist_ok=True)
    for f in ("add_photo.py", "process_images.py", "build_catalog.py", "catalog_image.py", "catalog_pack.py", "source_jpgs.py", "TAGGING.md"):
        shutil.copy2(ROOT / "tools" / f, out / "tools" / f)
    dist = ROOT / "web" / "dist"
    if not (dist / "index.html").exists():
        raise SystemExit("web/dist is missing: run `npm run build` in web/ first")
    shutil.rmtree(out / "web" / "dist", ignore_errors=True)
    shutil.copytree(dist, out / "web" / "dist")
    (out / "Start.bat").write_bytes(START_BAT.replace("\n", "\r\n").encode("ascii"))
    (out / "README.txt").write_text(README.replace("\n", "\r\n"), encoding="utf-8-sig", newline="")


def copy_python(out: Path):
    """The embeddable Python, told to load site-packages, plus the Windows packages."""
    if not PY_ZIP.exists() or not (CACHE / "site-packages").is_dir():
        raise SystemExit(f"missing {PY_ZIP.name} or site-packages in {CACHE}; see this script's docstring")
    py = out / "python"
    with zipfile.ZipFile(PY_ZIP) as z:
        z.extractall(py)
    pth = next(py.glob("python3*._pth"))
    pth.write_text("python312.zip\r\n.\r\nLib\\site-packages\r\nimport site\r\n")
    shutil.copytree(CACHE / "site-packages", py / "Lib" / "site-packages", ignore=SKIP)
    # The C++ runtime onnxruntime needs, in case the PC lacks the "Visual C++
    # Redistributable": next to python.exe, where Windows looks first. Microsoft-
    # signed DLLs from the msvc-runtime package (uv pip install --target build/cache/msvc ...).
    for dll in (CACHE / "msvc").glob("*.dll"):
        if dll.name.startswith(("msvcp140", "concrt140", "vcomp140", "vcruntime140_threads")):
            shutil.copy2(dll, py / dll.name)


def copy_models(out: Path):
    home = Path(os.environ.get("REMBG_HOME", Path.home() / ".rembg")) / "models"
    for name in MODELS:
        src = home / name / f"{name}.onnx"
        if not src.exists():
            raise SystemExit(f"model missing: {src}")
        dst = out / "rembg" / "models" / name
        dst.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst / src.name)


def copy_data(out: Path):
    """The wardrobe itself: catalogue and images, uploads, and a consistent copy of the database."""
    shutil.copytree(ROOT / "processed", out / "processed",
                    ignore=shutil.ignore_patterns("debug", "contact-sheet.jpg", "__pycache__"))
    if (ROOT / "uploads").is_dir():
        shutil.copytree(ROOT / "uploads", out / "uploads")
    (out / "data").mkdir(exist_ok=True)
    src = sqlite3.connect(ROOT / "data" / "wardrobe.db")
    dst = sqlite3.connect(out / "data" / "wardrobe.db")
    src.backup(dst)  # safe even while the server is running
    src.close()
    dst.close()


def zip_dir(folder: Path, target: Path):
    target.unlink(missing_ok=True)
    stored = {".onnx", ".png", ".jpg", ".webp", ".heic", ".zip", ".woff2"}  # already compressed
    with zipfile.ZipFile(target, "w") as z:
        for path in sorted(folder.rglob("*")):
            if path.is_file():
                kind = zipfile.ZIP_STORED if path.suffix.lower() in stored else zipfile.ZIP_DEFLATED
                z.write(path, path.relative_to(folder.parent).as_posix(), compress_type=kind, compresslevel=6)


def current_version():
    """The latest tag (e.g. v1.2.0); the installed copy compares it with GitHub's latest release."""
    try:
        return subprocess.run(["git", "describe", "--tags", "--abbrev=0"], cwd=ROOT, capture_output=True,
                              text=True, check=True).stdout.strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return "v0.0.0"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--app-only", action="store_true", help="only the code, to update an installed copy")
    ap.add_argument("--version", help="version to stamp, e.g. v1.2.0 (default: the latest git tag)")
    args = ap.parse_args()

    out = BUILD / ("Kamad-update" if args.app_only else "Kamad") / "Kamad"
    shutil.rmtree(out.parent, ignore_errors=True)
    out.mkdir(parents=True)
    copy_app(out)
    version = args.version or current_version()
    (out / "VERSION").write_text(version + "\n", encoding="utf-8")
    if not args.app_only:
        copy_python(out)
        copy_models(out)
        copy_data(out)

    longest = max((len(p.relative_to(out.parent).as_posix()) for p in out.rglob("*")), default=0)
    target = BUILD / ("Kamad-update.zip" if args.app_only else "Kamad-windows.zip")
    zip_dir(out, target)
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print(f"version {version}")
    print(f"{out} ({size / 1e6:.0f} MB unzipped)\n{target} ({target.stat().st_size / 1e6:.0f} MB)")
    print(f"longest path inside: {longest} characters (Windows' limit is 260 including the folder it's unzipped to)")


if __name__ == "__main__":
    main()
