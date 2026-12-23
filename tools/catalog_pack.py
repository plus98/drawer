#!/usr/bin/env python3
"""Move catalogue images (tools/catalog_image.py) from one copy of the wardrobe
to another without making them again: no key, no cost, and fixes made by hand
(a Gemini redraw, a new try) come along.

  .venv/bin/python tools/catalog_pack.py export build/Kamad-catalog-pack.zip
  .venv/bin/python tools/catalog_pack.py import Kamad-catalog-pack.zip

The pack holds processed/ai/ as WebP and its index (with the measured lengths).
It contains pictures of the person's clothes: send it privately, never publish it.
Importing takes an image only for a photo this copy has, in the same version (a
replaced photo needs a new one), and never replaces the same or a newer image made here (importing twice is harmless).
Prints one JSON line with the counts.
"""

import argparse
import io
import json
import os
import re
import sys
import zipfile
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_catalog  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("WARDROBE_PROCESSED", ROOT / "processed"))
KIND = "wardrobe-catalog-pack"
SAFE_NAME = re.compile(r"^ai/[A-Za-z0-9_.-]+\.(webp|png)$")


def export(dest: Path):
    index = json.loads((OUT / "ai" / "index.json").read_text(encoding="utf-8"))
    current = {m["id"]: m.get("image") for m in json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))}
    packed = {}
    dest.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_STORED) as z:  # WebP is compressed already
        for photo, e in sorted(index.items()):
            src = OUT / e["image"]
            if current.get(photo) != e.get("source_image") or not src.exists():
                continue  # out of date here: not worth sending
            name = f"ai/{Path(e['image']).stem}.webp"
            buf = io.BytesIO()
            Image.open(src).save(buf, "WEBP", quality=88, method=6)
            z.writestr(name, buf.getvalue())
            packed[photo] = {**e, "image": name}
        z.writestr("pack.json", json.dumps({"kind": KIND, "version": 1, "index": packed}, ensure_ascii=False, indent=1))
    print(json.dumps({"exported": len(packed), "file": str(dest), "mb": round(dest.stat().st_size / 1e6, 1)}))


def import_pack(src: Path):
    try:
        z = zipfile.ZipFile(src)
        pack = json.loads(z.read("pack.json"))
    except (zipfile.BadZipFile, KeyError, ValueError):
        raise SystemExit("not_a_pack")
    if pack.get("kind") != KIND:
        raise SystemExit("not_a_pack")
    current = {m["id"]: m.get("image") for m in json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))}
    index_path = OUT / "ai" / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    names = set(z.namelist())
    counts = {"imported": 0, "unknown_photo": 0, "kept_newer": 0}
    (OUT / "ai").mkdir(parents=True, exist_ok=True)
    for photo, e in pack.get("index", {}).items():
        name = e.get("image", "")
        if not SAFE_NAME.match(name) or name not in names:
            continue  # only plain files inside ai/
        if current.get(photo) is None or current.get(photo) != e.get("source_image"):
            counts["unknown_photo"] += 1  # not here, or a different version of the photo
            continue
        mine = index.get(photo)
        if mine and mine.get("source_image") == e.get("source_image") and (OUT / mine["image"]).exists() \
                and (mine.get("created") or "") >= (e.get("created") or ""):  # the same image, or newer
            counts["kept_newer"] += 1
            continue
        (OUT / name).write_bytes(z.read(name))
        if mine and mine.get("image") != name:
            (OUT / mine["image"]).unlink(missing_ok=True)  # the old file of this photo
        index[photo] = e
        counts["imported"] += 1
    tmp = index_path.with_suffix(".tmp")
    tmp.write_text(json.dumps(index, indent=1, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, index_path)
    if counts["imported"]:
        build_catalog.build(OUT, quiet=True)
    print(json.dumps(counts))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("action", choices=["export", "import"])
    ap.add_argument("file", type=Path)
    args = ap.parse_args()
    export(args.file) if args.action == "export" else import_pack(args.file)


if __name__ == "__main__":
    main()
