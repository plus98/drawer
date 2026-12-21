#!/usr/bin/env python3
"""Add one photo to the wardrobe: a new garment, another view of one, or a
replacement for a photo that's already there. Called by the app's server.

  # a new garment (gets its own item; tag it later, see tools/TAGGING.md)
  .venv/bin/python tools/add_photo.py photo.heic --new --slot top --layer base --name "بلوز تازه"
  # another view (back, detail…) of an item
  .venv/bin/python tools/add_photo.py back.jpg --view-of IMG_1734 --view back
  # a new image for an existing photo (e.g. a cutout cleaned up in an editor)
  .venv/bin/python tools/add_photo.py edited.png --replace IMG_1734 --mode asis
  # take an added view away again
  .venv/bin/python tools/add_photo.py --remove IMG_1734-B1

--mode process (default) runs the same pipeline as tools/process_images.py:
cut-out, trim to the garment, square canvas, real size from the 40 cm hanger.
--mode asis keeps the picture as it is (a transparent PNG keeps its
transparency) and only places it on the same square canvas.

Nothing is deleted: a replaced image stays on disk (its manifest entry keeps
the old one under "history"), and the original upload is kept in uploads/.
Prints one JSON line: {"photo": ..., "item": ..., "size_cm": ..., "scale": ...}.
"""

import argparse
import json
import os
import shutil
import sys
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_catalog  # noqa: E402
import process_images as pipe  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(os.environ.get("WARDROBE_PROCESSED", ROOT / "processed"))  # override for tests
UPLOADS = OUT.parent / "uploads"
CANVAS, OCCUPANCY = 1024, 0.88

FAMILY_FA = {
    "black": "مشکی", "white": "سفید", "grey": "طوسی", "beige": "کرم", "brown": "قهوه‌ای", "red": "قرمز",
    "pink": "صورتی", "orange": "نارنجی", "yellow": "زرد", "green": "سبز", "blue": "آبی", "navy": "سرمه‌ای",
    "purple": "بنفش", "multi": "چندرنگ",
}
NEUTRAL = {"black", "white", "grey", "beige", "brown", "navy"}
WARM_BY_SLOT = {"top": 2, "bottom": 3, "full_body": 2}


def lit_colour(path: Path):
    """Median colour of the garment's lit pixels (60th to 90th brightness percentile),
    so shadows and folds don't pull it towards grey."""
    a = np.asarray(Image.open(path).convert("RGBA").resize((256, 256)))
    px = a[a[..., 3] > 200][:, :3].astype(float)
    if not len(px):
        return np.array([128.0, 128.0, 128.0])
    lum = px @ [0.299, 0.587, 0.114]
    lo, hi = np.percentile(lum, [60, 90])
    return np.median(px[(lum >= lo) & (lum <= hi)], axis=0)


def colour_space(rgb):
    """Lightness plus a chroma vector, scaled so the families separate reasonably."""
    import colorsys
    h, l, s = colorsys.rgb_to_hls(*(rgb / 255))
    c = s * (1 - abs(2 * l - 1))
    return np.array([l * 2, 3 * c * np.cos(2 * np.pi * h), 3 * c * np.sin(2 * np.pi * h)])


def guess_colour(image: Path, items, k=5):
    """Colour family and a corrected hex for a new garment, learned from the tagged
    garments photographed in the same room light: the k nearest by lit colour vote
    on the family, and their (tagged − measured) difference corrects the hex.
    About 70% right on the existing closet; the person fixes the rest in the app."""
    cache_path = OUT / "colour-reference.json"
    cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
    ref = []
    for it in items:
        if it.get("needs_tagging") or it["colors"].get("family") in (None, "multi"):
            continue
        key = it["image"]
        if key not in cache:
            cache[key] = lit_colour(OUT.parent / key).round(1).tolist()
        tagged = np.array([int(it["colors"]["primary"]["hex"][i : i + 2], 16) for i in (1, 3, 5)], float)
        ref.append((np.array(cache[key]), tagged, it["colors"]["family"]))
    cache_path.write_text(json.dumps(cache), encoding="utf-8")
    rgb = lit_colour(image)
    if not ref:
        return "multi", "#%02x%02x%02x" % tuple(rgb.astype(int))
    d = np.array([np.linalg.norm(colour_space(r[0]) - colour_space(rgb)) for r in ref])
    near = np.argsort(d)[:k]
    votes = {}
    for n in near:
        votes[ref[n][2]] = votes.get(ref[n][2], 0) + 1 / (d[n] + 1e-3)
    family = max(votes, key=votes.get)
    shift = np.mean([ref[n][1] - ref[n][0] for n in near], axis=0)
    return family, "#%02x%02x%02x" % tuple(np.clip(rgb + shift, 0, 255).astype(int))


def load_any(path: Path) -> Image.Image:
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    return im.convert("RGBA") if "A" in im.getbands() or im.mode == "P" else im.convert("RGB")


def as_is(src: Path, stem: str):
    """Place the picture on the standard square canvas without cutting it out."""
    im = load_any(src)
    if im.mode == "RGBA" and np.asarray(im.getchannel("A")).min() < 250:
        mask = im.getchannel("A")
    else:
        im = im.convert("RGB")
        mask = Image.new("L", im.size, 255)
    result, bbox = pipe.standardize(im.convert("RGB"), mask, CANVAS, OCCUPANCY)
    if result is None:
        raise SystemExit("the picture is fully transparent")
    result.save(OUT / f"{stem}.png", optimize=True)
    pipe.on_background(result).save(OUT / "previews" / f"{stem}.jpg", quality=90)
    return {"image": f"{stem}.png", "preview": f"previews/{stem}.jpg", "canvas": CANVAS, "model": None,
            "garment_only": False, "crop_box_in_focus": bbox, "colors": pipe.dominant_colors(result),
            "upload_size": list(im.size)}, bbox


def processed(src: Path, stem: str):
    """The full pipeline, as for the original photos."""
    args = SimpleNamespace(model="isnet-general-use", canvas=CANVAS, occupancy=OCCUPANCY, max_side=2048,
                           hanger_cm=40.0, margin=0.01)
    session = pipe.new_session(args.model, sess_opts=pipe.low_memory_opts())
    cloth = pipe.new_session("u2net_cloth_seg", sess_opts=pipe.low_memory_opts())
    entry = pipe.process_one(src, OUT, session, cloth, args)
    if "error" in entry:
        raise SystemExit(f"processing failed: {entry['error']}")
    bbox = entry["crop_box_in_focus"]
    return entry, bbox


def sized(entry, bbox, old, length_cm):
    """Real size: a length typed by the person wins; then the hanger; then, for an
    edited image of the same garment, the old scale."""
    w_px, h_px = bbox[2] - bbox[0], bbox[3] - bbox[1]
    size = entry.get("size_cm")
    method = (entry.get("scale") or {}).get("method")
    if length_cm:
        size, method = {"w": length_cm * w_px / h_px, "h": length_cm}, "typed"
    elif not size and old and old.get("canvas_cm") and entry.get("upload_size"):
        uw, uh = entry["upload_size"]
        if abs(uw - uh) <= 2:
            # A square image, most likely the downloaded cutout edited: same px per cm as before.
            px_per_cm = uw / old["canvas_cm"]
            size, method = {"w": w_px / px_per_cm, "h": h_px / px_per_cm}, "kept"
    if not size and old and old.get("size_cm"):
        h = old["size_cm"]["h"]
        size, method = {"w": h * w_px / h_px, "h": h}, "kept-length"
    if not size:
        entry.update({"size_cm": None, "canvas_cm": None, "scale": None})
        return entry
    size = {k: round(v, 1) for k, v in size.items()}
    entry["size_cm"] = size
    entry["canvas_cm"] = round(max(size.values()) / OCCUPANCY, 1)
    entry["scale"] = {**(entry.get("scale") or {}), "method": method}
    return entry


def source_copy(src: Path, stem: str):
    """An upright JPEG of the upload, for downloading and for the tagging agents."""
    im = load_any(src)
    if im.mode == "RGBA":
        im = pipe.on_background(im)
    im.thumbnail((1600, 1600))
    (OUT / "source-jpg").mkdir(exist_ok=True)
    im.convert("RGB").save(OUT / "source-jpg" / f"{stem}.jpg", quality=85)


def free_stem(base):
    n = 2
    while (OUT / f"{base}-{n}.png").exists():
        n += 1
    return f"{base}-{n}"


def new_id(prefix):
    return f"{prefix}_{datetime.now().strftime('%Y%m%d_%H%M%S')}"


def item_of(photo, items):
    for it in items:
        if it["id"] == photo or any(v["id"] == photo for v in it.get("views", [])):
            return it
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("upload", type=Path, nargs="?")
    what = ap.add_mutually_exclusive_group(required=True)
    what.add_argument("--new", action="store_true", help="a new garment")
    what.add_argument("--view-of", metavar="ITEM", help="another photo of this item")
    what.add_argument("--replace", metavar="PHOTO", help="a new image for this photo id")
    what.add_argument("--remove", metavar="PHOTO", help="take an added view away")
    ap.add_argument("--mode", choices=("process", "asis"), default="process")
    ap.add_argument("--view", default="back", choices=("front", "back", "side", "detail", "other"))
    ap.add_argument("--slot", default="top", choices=("top", "bottom", "full_body", "feet", "accessory", "head"))
    ap.add_argument("--layer", default=None, choices=("base", "mid", "outer"))
    ap.add_argument("--name", default="")
    ap.add_argument("--category", default="")
    ap.add_argument("--length-cm", type=float, default=None)
    args = ap.parse_args()

    for sub in ("meta", "previews", "debug", "source-jpg", "thumbs"):  # a copied wardrobe may lack some
        (OUT / sub).mkdir(parents=True, exist_ok=True)
    manifest_path = OUT / "manifest.json"
    manifest = {m["id"]: m for m in json.loads(manifest_path.read_text(encoding="utf-8"))}
    items = json.loads((OUT / "items.json").read_text(encoding="utf-8"))

    def save_manifest():
        manifest_path.write_text(json.dumps(sorted(manifest.values(), key=lambda m: m["id"]), indent=2), encoding="utf-8")

    if args.remove:
        item = item_of(args.remove, items)
        if not item or item["id"] == args.remove:
            raise SystemExit("only an extra view can be removed; archive the item instead")
        trash = OUT / "removed"
        trash.mkdir(exist_ok=True)
        shutil.move(OUT / "meta" / f"{args.remove}.json", trash / f"{args.remove}.json")
        (trash / f"{args.remove}.manifest.json").write_text(json.dumps(manifest.pop(args.remove), indent=2), encoding="utf-8")
        save_manifest()
        build_catalog.build(OUT, quiet=True)
        print(json.dumps({"photo": args.remove, "item": item["id"], "removed": True}))
        return

    if not args.upload or not args.upload.exists():
        raise SystemExit("no upload given")

    if args.replace:
        if args.replace not in manifest:
            raise SystemExit(f"no photo {args.replace}")
        photo, old = args.replace, manifest[args.replace]
        stem = free_stem(photo)
    elif args.view_of:
        owner = next((it for it in items if it["id"] == args.view_of), None)
        if not owner:
            raise SystemExit(f"no item {args.view_of}")
        photo = stem = new_id(f"{args.view_of}-V")
        old = manifest.get(args.view_of)
    else:
        photo = stem = new_id("NEW")
        old = None

    UPLOADS.mkdir(exist_ok=True)
    kept = UPLOADS / f"{stem}{args.upload.suffix.lower() or '.jpg'}"
    shutil.copyfile(args.upload, kept)
    # An edited cut-out sent back for the same photo still comes from the old camera
    # photo: «عکس اصلی» keeps pointing there. Anything else is a new original.
    original = None
    if args.replace and args.mode == "asis":
        original = old.get("original_stem") or Path(old["image"]).stem
    else:
        source_copy(kept, stem)

    entry, bbox = (processed if args.mode == "process" else as_is)(kept, stem)
    entry = sized(entry, bbox, old if not args.new else None, args.length_cm)
    entry.update({"id": photo, "source": str(kept.relative_to(OUT.parent)), "mode": args.mode})
    if original:
        entry["original_stem"] = original

    if args.replace:
        entry["history"] = [*old.get("history", []), {k: v for k, v in old.items() if k != "history"}]
    manifest[photo] = entry
    save_manifest()

    meta_dir = OUT / "meta"
    if args.view_of:
        main_meta = json.loads((meta_dir / f"{args.view_of}.json").read_text(encoding="utf-8"))
        meta = {**{k: v for k, v in main_meta.items() if k not in ("photo_issues", "notes", "confidence")},
                "id": photo, "same_garment_as": [args.view_of], "view": args.view, "added_in_app": True}
        (meta_dir / f"{photo}.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    elif args.new:
        fam, hex_ = guess_colour(OUT / entry["image"], items)
        meta = {
            "id": photo, "same_garment_as": [], "view": "front",
            "name": args.name.strip() or "لباس تازه", "name_en": "",
            "slot": args.slot,
            "layer": (args.layer or "base") if args.slot in ("top", "full_body") else None,
            "category": args.category.strip(), "category_en": "",
            "colors": {"primary": {"name": FAMILY_FA.get(fam, ""), "name_en": fam, "hex": hex_}, "secondary": [],
                       "family": fam, "is_neutral": fam in NEUTRAL, "tone": None},
            "pattern": "solid", "formality": 3, "warmth": WARM_BY_SLOT.get(args.slot, 3),
            "seasons": ["spring", "summer", "autumn", "winter"], "occasions": [], "style_tags": [],
            "photo_issues": [], "confidence": None, "notes": "",
            "needs_tagging": True, "added_in_app": True,
        }
        (meta_dir / f"{photo}.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")

    # A replaced main photo no longer has the old cut-out's problems.
    item = item_of(args.view_of or photo, items)
    if args.replace and item and item["id"] == photo:
        for f in build_catalog.REVIEW_FIELDS:
            item.pop(f, None)
        (OUT / "items.json").write_text(json.dumps(items, indent=2, ensure_ascii=False), encoding="utf-8")

    build_catalog.build(OUT, quiet=True)
    print(json.dumps({"photo": photo, "item": (item or {}).get("id", photo), "size_cm": entry.get("size_cm"),
                      "scale": entry.get("scale")}))


if __name__ == "__main__":
    main()
