#!/usr/bin/env python3
"""Images for the «خرید» page: one catalogue picture per garment in
web/src/data/shop-pool.json, made once by an image model (GapGPT, Qwen Image
2.1, about $0.005 each) and shipped with the app in web/public/shop/.

  .venv/bin/python tools/make_shop_images.py            # the ones not made yet
  .venv/bin/python tools/make_shop_images.py --redo top-breton

These are generic garments, not the person's clothes: the app ranks them against
the closet when the page opens (web/src/lib/shop.ts), so nothing here depends on
the wardrobe and the page needs no key or model at run time.
Writes web/public/shop/<id>.webp and their real sizes to web/src/data/shop-images.json.
"""

import argparse
import base64
import io
import json
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import catalog_image as cat  # noqa: E402  (the key, the model's address)
import process_images as pipe  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
POOL = ROOT / "web" / "src" / "data" / "shop-pool.json"
SIZES = ROOT / "web" / "src" / "data" / "shop-images.json"
OUT = ROOT / "web" / "public" / "shop"
CANVAS, OCCUPANCY = 768, 0.88


def prompt_for(g):
    if g["slot"] == "bottom":
        pose = "Front view, flat and symmetrical, waistband at the top"
        pose += ", hem at the bottom." if "skirt" in g["prompt"] else ", both legs straight down side by side."
    else:
        pose = "Front view, straight-on and symmetrical, on an invisible mannequin (ghost mannequin)."
    return (f"Professional e-commerce catalogue photo of {g['prompt']}. {pose} Freshly ironed, no wrinkles. "
            "Plain pure white background, soft even studio light, neutral white balance, no shadow, no text, "
            "no person, no hanger, no props. The whole garment is visible, centered, filling most of the frame.")


def generate(g, key):
    for attempt in range(3):
        try:
            r = requests.post(f"{cat.BASE_URL}/images/generations", headers={"Authorization": f"Bearer {key}"}, timeout=180,
                              json={"model": cat.MODEL, "prompt": prompt_for(g), "n": 1, "size": "1024x1024"})
            r.raise_for_status()
            item = r.json()["data"][0]
            raw = base64.b64decode(item["b64_json"]) if item.get("b64_json") else requests.get(item["url"], timeout=120).content
            return Image.open(io.BytesIO(raw)).convert("RGB")
        except Exception:
            if attempt == 2:
                raise


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--redo", nargs="*", default=[], help="make these again")
    args = ap.parse_args()
    key = cat.api_key()
    if not key:
        raise SystemExit("no GapGPT key")
    pool = json.loads(POOL.read_text(encoding="utf-8"))
    sizes = json.loads(SIZES.read_text(encoding="utf-8")) if SIZES.exists() else {}
    OUT.mkdir(parents=True, exist_ok=True)
    todo = [g for g in pool if g["id"] in args.redo or not (OUT / f"{g['id']}.webp").exists() or g["id"] not in sizes]
    print(f"{len(todo)} to make")
    session = pipe.new_session("isnet-general-use", sess_opts=pipe.low_memory_opts())
    with ThreadPoolExecutor(max_workers=4) as ex:
        futures = {ex.submit(generate, g, key): g for g in todo}
        for fut in as_completed(futures):
            g = futures[fut]
            try:
                rgb = fut.result()
                result, bbox = pipe.standardize(rgb, pipe.foreground_mask(rgb, session), CANVAS, OCCUPANCY)
                if result is None:
                    raise ValueError("nothing cut out")
                result.save(OUT / f"{g['id']}.webp", "WEBP", quality=86, method=6)
                h = g["length_cm"]
                w = round(h * (bbox[2] - bbox[0]) / (bbox[3] - bbox[1]), 1)
                sizes[g["id"]] = {"size_cm": {"w": w, "h": h}, "canvas_cm": round(max(w, h) / OCCUPANCY, 1)}
                SIZES.write_text(json.dumps(sizes, indent=1, sort_keys=True), encoding="utf-8")
                print("ok", g["id"], sizes[g["id"]]["size_cm"])
            except Exception as e:
                print("failed", g["id"], e)


if __name__ == "__main__":
    main()
