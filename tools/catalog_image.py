#!/usr/bin/env python3
"""Catalogue images: an ironed, front-view, white-background version of each
garment, made by an image model (GapGPT, Qwen Image 2.1, about $0.005 each).

  .venv/bin/python tools/catalog_image.py --missing          # every item without one
  .venv/bin/python tools/catalog_image.py --redo IMG_1734 IMG_1770     # a new try
  .venv/bin/python tools/catalog_image.py --redo IMG_1835 --model gemini-2.5-flash-image
  .venv/bin/python tools/catalog_image.py --missing --measure-only     # lengths only

For each item's main photo: find the garment in processed/source-jpg/<photo>.jpg
(the same foreground model as the pipeline), send that crop with a prompt written
for its kind of garment, cut the answer out of its white background, and put it
on the standard square canvas. The model irons and straightens, so its width is
not the real one: build_catalog sizes the image to the garment's real length;
its width follows the model's picture. The length comes from a vision model's
box around the garment in the original photo (the pipeline's cut-out often kept
part of the steamer), scaled by the 40 cm hanger in the same photo.

Results go to processed/ai/<stem>.png, listed in processed/ai/index.json (photo id
→ entry). The real photo stays as it is; the app shows the catalogue image by
default and the real one on request. An entry belongs to one version of the photo:
replacing the photo makes it stale, and --missing makes it again.

The key: $GAPGPT_API_KEY, else data/settings.json (where the app saves it), else
GAPGPT_API_KEY in .env. Prints one JSON line per item, for the app's progress bar.
"""

import argparse
import base64
import io
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import requests
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_catalog  # noqa: E402
import process_images as pipe  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("WARDROBE_PROCESSED", ROOT / "processed"))
DATA = OUT.parent / "data"
BASE_URL = "https://api.gapgpt.ir/v1"
MODEL = "gapgpt/qwen-image-2.1"  # about $0.005 an image; --model gemini-2.5-flash-image is truer, ~$0.04
MEASURE_MODEL = "gemini-3.5-flash"  # finds the garment's box in the photo, for its real length
HANGER_CM = 40.0
PROMPT_VERSION = 2
CANVAS, OCCUPANCY = 1024, 0.88


def api_key():
    if os.environ.get("GAPGPT_API_KEY"):
        return os.environ["GAPGPT_API_KEY"].strip()
    settings = DATA / "settings.json"
    if settings.exists():
        key = (json.loads(settings.read_text(encoding="utf-8")).get("gapgpt_api_key") or "").strip()
        if key:
            return key
    env = OUT.parent / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("GAPGPT_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


# ---------- the prompt, by kind of garment ----------
STEAMER = ("In the photo the garment hangs on a clothes steamer, which is NOT part of the garment: a black plastic "
           "hanger with a hook, a flat grey rectangular panel behind the garment (with a black bar at its bottom), a metal "
           "pole and a black base. Remove all of it, also where it shows through an open front or below the hem: there, "
           "show the garment's own inside or the white background. ")
COMMON_START = ("Create a professional e-commerce catalogue photo of exactly this garment. {steamer}"
                "The garment is freshly ironed and steamed: smooth and crisp, no wrinkles or creases. ")
COMMON_END = ("No hanger, no clips, no stand, no person. Plain {background} background, soft even studio light, "
              "neutral white balance (remove the warm indoor tint), no shadow, no text. "
              "The garment fills most of the frame, centered. Keep it the SAME garment: identical colours, fabric, "
              "print, and every detail ({details}), and the same length. Do not add, remove or invent anything{forbid}.")


def prompt_for(meta, model=MODEL):
    """The instruction for one garment. Qwen draws whatever is named, even to leave it
    out: describing the steamer made it draw hangers and poles, so only models that
    follow negative instructions (Gemini) are told about it."""
    kind = (meta.get("category_en") or meta.get("name_en") or "garment").lower()
    what = meta.get("name_en") or kind
    slot, layer = meta.get("slot"), meta.get("layer")
    sleeves = meta.get("sleeves")
    # Tags sometimes describe the photo ("pink wire hanger"); asked to keep "every detail", the model drew it.
    details = ", ".join(d for d in meta.get("details") or [] if not any(w in d.lower() for w in ("hanger", "steamer", "stand", "clip"))) \
        or "collar, buttons, pockets, hem"
    forbid = ""
    if slot == "bottom":
        skirt = any(w in kind for w in ("skirt", "دامن"))
        pose = (f"This is a {what}. Front view, flat and symmetrical: waistband at the top, "
                + ("hem at the bottom. " if skirt else "both legs straight down side by side. ")
                + "It is a bottom garment: it has no sleeves and no top part. ")
        forbid = " (no sleeves, no buttons, fly or pockets that are not in the photo)"
    elif slot == "full_body":
        pose = (f"This is a {what}. Front view, full length, on an invisible mannequin (ghost mannequin), "
                "straight and symmetrical. ")
        forbid = " (no extra buttons, pockets, belts or seams)"
    else:  # tops and layers
        arms = "" if sleeves in (None, "sleeveless") else "sleeves hanging straight down beside the body, "
        open_ = "worn open as in the photo, " if layer == "outer" else ""
        pose = (f"This is a {what}. Front view, straight-on and symmetrical, on an invisible mannequin "
                f"(ghost mannequin), {open_}{arms}showing the neckline and collar. ")
        forbid = " (no extra buttons, pockets, seams or logos)"
    if meta.get("pattern") not in (None, "solid"):
        details += "; the print must match exactly: same motifs, same size, spacing and colours of every motif"
    notes = " ".join([meta.get("notes") or "", *(meta.get("details") or [])]).lower()
    if "gemini" in model and slot != "bottom" and any(w in notes for w in ("trousers behind", "matching trousers", "matching bottom", "suit")):
        pose += ("Matching trousers or a skirt hang behind it in the photo: leave them out and show only this "
                 "top piece. ")
    if "gemini" in model:  # Gemini likes to add a dress form, and hoods
        forbid = forbid[:-1] + ", no hood or collar that is not in the photo, no visible dress form or mannequin)" if forbid else \
            " (no hood or collar that is not in the photo, no visible dress form or mannequin)"
    start = COMMON_START.format(steamer=STEAMER if "gemini" in model else "")
    # White on white can't be cut out afterwards: light garments get a grey background.
    colours = " ".join([meta.get("colors", {}).get("family") or "", meta.get("name_en") or "", *(meta.get("details") or [])]).lower()
    light = meta.get("colors", {}).get("family") in ("white", "beige") or "white" in colours or "cream" in colours
    background = "medium grey" if light else "pure white"
    return start + pose + COMMON_END.format(details=details, forbid=forbid, background=background)


# ---------- one image ----------
def garment_crop(photo_id, session):
    """The garment area of the photo, as the pipeline's first pass finds it, and the
    hanger's width in px of that crop (None if it wasn't found)."""
    src = OUT / "source-jpg" / f"{photo_id}.jpg"
    if not src.exists():
        raise FileNotFoundError(f"no source photo {src.name}")
    crop, _, hanger_px, _ = pipe.focus_crop(pipe.load_image(src), session, 1024, pad=0.04)
    return crop, hanger_px


MEASURE_PROMPT = (STEAMER.replace("Remove all of it, also where it shows through an open front or below the hem: there, "
                                  "show the garment's own inside or the white background. ", "")
                  + "Detect the garment only, from its highest point (collar, shoulder or waistband) to its lowest hem "
                  "or sleeve end. Leave out every part of the steamer, even where it shows below or through the garment, "
                  "and loose ties, belts or strings hanging below the hem. The box ends where the garment's fabric ends, "
                  "not at the floor. Return JSON only: {\"box_2d\": [ymin, xmin, ymax, xmax]} normalized to 0-1000.")


def measure(crop, hanger_px, key):
    """The garment's hanging size in cm, from a vision model's box around it (the
    pipeline's cut-out often keeps part of the steamer, which made lengths too long)."""
    if not hanger_px:
        return None
    buf = io.BytesIO()
    crop.save(buf, "JPEG", quality=90)
    url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    for attempt in range(3):
        try:
            r = requests.post(f"{BASE_URL}/chat/completions", headers={"Authorization": f"Bearer {key}"}, timeout=120, json={
                "model": MEASURE_MODEL, "temperature": 0,
                "messages": [{"role": "user", "content": [{"type": "text", "text": MEASURE_PROMPT},
                                                          {"type": "image_url", "image_url": {"url": url}}]}]})
            if r.status_code == 401:
                raise PermissionError("the GapGPT key was refused")
            r.raise_for_status()
            text = r.json()["choices"][0]["message"]["content"]
            y0, x0, y1, x1 = json.loads(re.search(r"\[[^\]]*\]", text).group(0))[:4]
            if not (0 <= y0 < y1 <= 1000 and 0 <= x0 < x1 <= 1000):
                raise ValueError(f"odd box {text[:80]}")
            px_per_cm = hanger_px / HANGER_CM
            return {"h": round((y1 - y0) / 1000 * crop.height / px_per_cm, 1),
                    "w": round((x1 - x0) / 1000 * crop.width / px_per_cm, 1), "model": MEASURE_MODEL}
        except PermissionError:
            raise
        except Exception:
            if attempt == 2:
                return None  # the old length stays
            time.sleep(3 * (attempt + 1))


def ask_model(crop, prompt, key, model=MODEL):
    buf = io.BytesIO()
    crop.save(buf, "JPEG", quality=90)
    for attempt in range(3):
        try:
            r = requests.post(f"{BASE_URL}/images/edits", headers={"Authorization": f"Bearer {key}"},
                              files={"image": ("garment.jpg", buf.getvalue(), "image/jpeg")},
                              data={"model": model, "prompt": prompt, "n": 1}, timeout=180)
            if r.status_code == 401:
                raise PermissionError("the GapGPT key was refused")
            r.raise_for_status()
            item = r.json()["data"][0]
            raw = base64.b64decode(item["b64_json"]) if item.get("b64_json") else requests.get(item["url"], timeout=120).content
            return Image.open(io.BytesIO(raw)).convert("RGB")
        except PermissionError:
            raise
        except Exception:
            if attempt == 2:
                raise
            time.sleep(3 * (attempt + 1))


def finish(ai_rgb, real, session, model=MODEL):
    """Cut the model's picture out of its white background and put it on the
    standard canvas. Returns the index entry. Its real size is worked out by
    build_catalog: the measured length, and the width from this picture's aspect."""
    mask = pipe.foreground_mask(ai_rgb, session)
    result, bbox = pipe.standardize(ai_rgb, mask, CANVAS, OCCUPANCY)
    if result is None:
        raise ValueError("no garment in the model's picture")
    (OUT / "ai").mkdir(exist_ok=True)
    stem = Path(real["image"]).stem
    result.save(OUT / "ai" / f"{stem}.png", optimize=True)
    return {"image": f"ai/{stem}.png", "source_image": real["image"], "aspect": round((bbox[2] - bbox[0]) / (bbox[3] - bbox[1]), 4),
            "occupancy": OCCUPANCY, "model": model, "prompt_version": PROMPT_VERSION,
            "created": datetime.now(timezone.utc).isoformat(timespec="seconds")}


def write_index(path, index):
    """Atomic, so the server never reads half a file."""
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(index, indent=1, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ids", nargs="*", default=[], help="these items, if their catalogue image is missing or out of date")
    ap.add_argument("--redo", nargs="*", default=[], help="these items, always (a new try)")
    ap.add_argument("--missing", action="store_true", help="every item without an up-to-date catalogue image")
    ap.add_argument("--force", action="store_true", help="--ids and --missing make them again even if up to date")
    ap.add_argument("--workers", type=int, default=3, help="requests to the model at the same time")
    ap.add_argument("--no-build", action="store_true", help="leave items.json to the caller (the app's server)")
    ap.add_argument("--model", default=MODEL, help=f"image model (default {MODEL})")
    ap.add_argument("--measure-only", action="store_true",
                    help="only (re)measure the length of items that already have a catalogue image")
    args = ap.parse_args()

    key = api_key()
    if not key:
        raise SystemExit("no GapGPT key: set GAPGPT_API_KEY or save it in the app")
    items = json.loads((OUT / "items.json").read_text(encoding="utf-8"))
    manifest = {m["id"]: m for m in json.loads((OUT / "manifest.json").read_text(encoding="utf-8"))}
    index_path = OUT / "ai" / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}

    def up_to_date(i):
        e = index.get(i)
        return bool(e) and e.get("source_image") == manifest[i].get("image") and (OUT / e["image"]).exists()

    todo = []
    for it in items:
        i = it["id"]
        if i not in manifest:
            continue
        if args.measure_only:
            wanted = i in args.redo or i in args.ids or (args.missing and not it.get("archived"))
            if wanted and up_to_date(i) and (args.force or "measured" not in index[i]):
                todo.append(i)
        elif i in args.redo or ((i in args.ids or (args.missing and not it.get("archived")))
                                and (args.force or not up_to_date(i))):
            todo.append(i)
    print(json.dumps({"total": len(todo), "ids": todo}), flush=True)
    if not todo:
        return
    (OUT / "ai").mkdir(exist_ok=True)

    session = pipe.new_session("isnet-general-use", sess_opts=pipe.low_memory_opts())
    local_model = threading.Lock()  # one image at a time through the cut-out model: it needs the RAM

    def one(i):
        meta = json.loads((OUT / "meta" / f"{i}.json").read_text(encoding="utf-8"))
        with local_model:
            crop, hanger_px = garment_crop(i, session)
        measured = measure(crop, hanger_px, key)
        if args.measure_only:
            return {**index[i], "measured": measured}
        picture = ask_model(crop, prompt_for(meta, args.model), key, args.model)  # the slow part, side by side
        with local_model:
            return {**finish(picture, manifest[i], session, args.model), "measured": measured}

    done = failed = 0
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = {pool.submit(one, i): i for i in todo}
        for fut in as_completed(futures):
            i = futures[fut]
            try:
                index[i] = fut.result()
                write_index(index_path, index)
                done += 1
                print(json.dumps({"id": i, "ok": True}), flush=True)
            except PermissionError as e:
                print(json.dumps({"id": i, "ok": False, "error": str(e)}), flush=True)
                pool.shutdown(cancel_futures=True)
                raise SystemExit(str(e))
            except Exception as e:
                failed += 1
                print(json.dumps({"id": i, "ok": False, "error": f"{type(e).__name__}: {e}"[:200]}), flush=True)
    if done and not args.no_build:
        build_catalog.build(OUT, quiet=True)
    print(json.dumps({"finished": True, "done": done, "failed": failed}), flush=True)

if __name__ == "__main__":
    main()
