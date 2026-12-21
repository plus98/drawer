#!/usr/bin/env python3
"""Draw the app icons (home screen, browser tab) from lucide's "shirt" icon, in the
paper theme's colours. Needs resvg-py and pillow:

  uv venv /tmp/iconenv && uv pip install --python /tmp/iconenv/bin/python resvg-py pillow
  /tmp/iconenv/bin/python tools/make_icons.py

Writes web/public/favicon.svg, apple-touch-icon.png (iPhone/iPad home screen),
icon-192.png and icon-512.png (web manifest).
"""

import io
from pathlib import Path

import resvg_py
from PIL import Image

PUBLIC = Path(__file__).resolve().parent.parent / "web" / "public"
SHIRT = ("M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10"
         "c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23")  # lucide, ISC licence
INK, PAPER = "#1f1b17", "#faf8f4"  # the paper theme's --primary and --background


def svg(radius=0):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
            f'<rect width="512" height="512" rx="{radius}" fill="{INK}"/>'
            f'<g transform="translate(256 262) scale(13) translate(-12 -12)">'
            f'<path d="{SHIRT}" fill="none" stroke="{PAPER}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
            f'</g></svg>')


def main():
    (PUBLIC / "favicon.svg").write_text(svg(radius=112), encoding="utf-8")
    big = Image.open(io.BytesIO(bytes(resvg_py.svg_to_bytes(svg_string=svg(), width=1024, height=1024)))).convert("RGB")
    for name, px in (("apple-touch-icon.png", 180), ("icon-192.png", 192), ("icon-512.png", 512)):
        big.resize((px, px), Image.LANCZOS).save(PUBLIC / name, optimize=True)
    print("icons written to", PUBLIC)


if __name__ == "__main__":
    main()
