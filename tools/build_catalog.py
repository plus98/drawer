#!/usr/bin/env python3
"""Merge everything known about each item into processed/items.json.

Sources, per item id:
  processed/meta/<id>.json   what the item is (tags written by the tagging agents)
  processed/manifest.json    what the image pipeline measured (cutout, colours, real size)
  processed/ai/index.json    catalogue images made by an image model (tools/catalog_image.py)
  processed/items.json       the previous catalogue: human review fields are kept
It also writes small WebP thumbnails to processed/thumbs/ for grids.

Photos of the same garment (front, back, detail; linked by `same_garment_as`)
become one item: the best front view is the item, the rest are its `views`.

Usage:
  python tools/build_catalog.py            # defaults to processed/
  python tools/build_catalog.py processed
"""

import json
import sys
from pathlib import Path

from PIL import Image

THUMB_PX = 384  # grid thumbnails; the full 1024px cutout is only loaded on the board


def make_thumb(src: Path, dst: Path):
    """Small WebP with transparency, rebuilt only when the cutout is newer."""
    if dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    im = Image.open(src)
    im.thumbnail((THUMB_PX, THUMB_PX), Image.LANCZOS)
    im.save(dst, "WEBP", quality=82, method=6)


# Fields a person sets by reviewing; never overwritten by a rebuild.
REVIEW_FIELDS = ("cutout_quality", "cutout_notes")
VIEW_RANK = {"front": 0, "side": 1, "other": 2, "back": 3, "detail": 4}


def garment_groups(metas):
    """Photo ids grouped by physical garment, from `same_garment_as` links (in either direction)."""
    parent = {i: i for i in metas}

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, meta in metas.items():
        for j in meta.get("same_garment_as") or []:
            if j in parent:
                parent[find(j)] = find(i)
    groups = {}
    for i in metas:
        groups.setdefault(find(i), []).append(i)
    return list(groups.values())


def best_view(ids, metas):
    """The photo that should represent the garment: a front view with the fewest photo problems."""
    return min(ids, key=lambda i: (
        VIEW_RANK.get(metas[i].get("view"), 2),
        len(metas[i].get("photo_issues") or []),
        -(metas[i].get("confidence") or 0),
        i,
    ))


def build(root: Path, quiet=False):
    manifest = {m["id"]: m for m in json.loads((root / "manifest.json").read_text(encoding="utf-8"))}
    catalog_path = root / "items.json"
    previous = {}
    if catalog_path.exists():
        previous = {i["id"]: i for i in json.loads(catalog_path.read_text(encoding="utf-8"))}

    metas = {}
    for meta_path in sorted((root / "meta").glob("*.json")):
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        metas[meta["id"]] = meta

    def images(i):
        m = manifest.get(i)
        if not m or "image" not in m:
            return None
        stem = Path(m["image"]).stem
        thumb = Path("thumbs") / (stem + ".webp")
        make_thumb(root / m["image"], root / thumb)
        out = {"image": f"{root.name}/{m['image']}", "thumb": f"{root.name}/{thumb.as_posix()}", "preview": f"{root.name}/{m['preview']}"}
        # The photo the cutout was made from, for downloading and re-editing.
        original = root / "source-jpg" / f"{m.get('original_stem') or stem}.jpg"
        if original.exists():
            out["original"] = f"{root.name}/source-jpg/{original.name}"
        return out

    ai_path = root / "ai" / "index.json"
    ai_index = json.loads(ai_path.read_text(encoding="utf-8")) if ai_path.exists() else {}

    def catalog_image(i):
        """The model's ironed, front-view version of photo i, if it was made from the
        current photo. Its length is the garment's measured length; its width comes
        from the model's picture (the hanging garment is narrower than when ironed)."""
        e, m = ai_index.get(i), manifest[i]
        if not e or e.get("source_image") != m.get("image") or not (root / e["image"]).exists():
            return None
        stem = Path(e["image"]).stem
        thumb = Path("thumbs") / f"ai-{stem}.webp"
        make_thumb(root / e["image"], root / thumb)
        v = int((root / e["image"]).stat().st_mtime)  # same file name after a new try: make browsers fetch it
        out = {"image": f"{root.name}/{e['image']}?v={v}", "thumb": f"{root.name}/{thumb.as_posix()}?v={v}",
               "size_cm": None, "canvas_cm": None, "created": e.get("created")}
        if m.get("size_cm") and e.get("aspect"):
            h = m["size_cm"]["h"]
            got = (e.get("measured") or {}).get("h")
            # The cut-out's length often includes part of the steamer below the garment;
            # a vision model's box around the garment alone is better, unless the person
            # typed the length. It can only be shorter than the cut-out, not much longer.
            if got and (m.get("scale") or {}).get("method") != "typed" and 0.35 * h <= got <= 1.08 * h:
                h = got
            w = round(h * e["aspect"], 1)
            out["size_cm"] = {"w": w, "h": h}
            out["canvas_cm"] = round(max(w, h) / e.get("occupancy", 0.88), 1)
        return out

    items, missing = [], []
    for group in garment_groups(metas):
        ready = [i for i in group if images(i)]
        missing += [i for i in group if i not in ready]
        if not ready:
            continue
        # An item keeps its id once it has one: edits and outfits in the app refer to it.
        known = [i for i in ready if i in previous]
        main_id = known[0] if known else best_view(ready, metas)
        meta, m = metas[main_id], manifest[main_id]
        item = {
            **meta,
            **images(main_id),
            "source": m["source"],
            "measured_colors": m.get("colors", []),
            "size_cm": m.get("size_cm"),
            "canvas_cm": m.get("canvas_cm"),
            "scale": m.get("scale"),
            "ai": catalog_image(main_id),
            "views": [{"id": i, "view": metas[i].get("view"), **images(i)} for i in sorted(ready) if i != main_id],
        }
        old = previous.get(main_id, {})
        for f in REVIEW_FIELDS:
            if f in old:
                item[f] = old[f]
        items.append(item)
    items.sort(key=lambda it: it["id"])

    tmp = catalog_path.with_suffix(".tmp")  # atomic: the server may be reading it
    tmp.write_text(json.dumps(items, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(catalog_path)
    if not quiet:
        photos = sum(1 + len(i["views"]) for i in items)
        print(f"{len(items)} items from {photos} photos → {catalog_path}")
        if missing:
            print(f"no processed image yet for: {', '.join(missing)}")
    return items


def main():
    build(Path(sys.argv[1] if len(sys.argv) > 1 else "processed"))


if __name__ == "__main__":
    main()
