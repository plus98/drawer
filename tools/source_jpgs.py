#!/usr/bin/env python3
"""Make small JPEG copies of the raw photos, for viewing and tagging.

  .venv/bin/python tools/source_jpgs.py raw-images processed/source-jpg

HEIC photos can't be opened by most viewers (or by the tagging agents), so each
photo gets an upright JPEG copy, at most --max-side px. Existing copies are kept.
"""

import argparse
from pathlib import Path

from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

register_heif_opener()
EXTS = {".heic", ".heif", ".jpg", ".jpeg", ".png", ".webp"}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input_dir", type=Path)
    ap.add_argument("output_dir", type=Path)
    ap.add_argument("--max-side", type=int, default=1600)
    args = ap.parse_args()

    args.output_dir.mkdir(parents=True, exist_ok=True)
    made = 0
    for path in sorted(p for p in args.input_dir.iterdir() if p.suffix.lower() in EXTS):
        target = args.output_dir / f"{path.stem}.jpg"
        if target.exists():
            continue
        with Image.open(path) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((args.max_side, args.max_side))
            im.save(target, quality=85)
        made += 1
    print(f"{made} new copies → {args.output_dir}")


if __name__ == "__main__":
    main()
