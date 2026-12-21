#!/usr/bin/env python3
"""Turn raw clothing photos into standardized transparent product images.

For every photo in the input folder:
  1. load it (HEIC/JPEG/PNG), fix orientation, and crop to the area in front of
     the wall, so the models see the garment at higher detail
  2. cut out the foreground with a general background-removal model
  3. trim it to the garment's box (found by a clothing model) and keep the largest
     piece, which drops the hanger above and the stand below
  4. crop to the garment, then center it on a square transparent canvas
  5. measure the dominant colors of the garment pixels
  6. write <stem>.png (transparent), a white-background preview, a debug sheet,
     and one entry per image in manifest.json

Usage:
  python tools/process_images.py raw-images-mvp processed
  python tools/process_images.py raw-images-mvp processed --model birefnet-general --keep-hanger
"""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps
from scipy import ndimage

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except ImportError:  # HEIC support is optional if inputs are JPEG/PNG
    pillow_heif = None

import onnxruntime as ort
from rembg import new_session, remove

IMAGE_EXTS = {".heic", ".heif", ".jpg", ".jpeg", ".png", ".webp"}


def low_memory_opts() -> ort.SessionOptions:
    """Trade a little speed for a much smaller memory peak on small machines."""
    o = ort.SessionOptions()
    o.enable_cpu_mem_arena = False
    o.enable_mem_pattern = False
    return o


def load_image(path: Path) -> Image.Image:
    img = Image.open(path)
    return ImageOps.exif_transpose(img).convert("RGB")


# Measured on the black hanger used in these photos: its tip-to-tip width is
# 3.78× the width of its hook head. The hook is never covered by clothes, so it
# is the fallback when sleeves hide the tips.
HANGER_TIPS_PER_HOOK = 3.78


def measure_hanger(fg: np.ndarray):
    """Width in px of the hanger at the top of the foreground (the stand and garment
    as one piece). Its width profile rises from the hook to the hanger's tips, then
    dips where the garment's shoulders begin. Returns (px, method) or (None, None)."""
    rows = np.flatnonzero(fg.any(axis=1))
    if len(rows) == 0:
        return None, None
    top, w = rows[0], fg.shape[1]

    def span(y):
        xs = np.flatnonzero(fg[y])
        return xs.max() - xs.min() if len(xs) else 0

    hook = float(np.median([span(y) for y in range(top + int(w * 0.008), top + int(w * 0.016))]))
    ys = list(range(top, min(fg.shape[0], top + int(w * 0.15)), 2))
    prof = np.convolve([span(y) for y in ys], np.ones(5) / 5, mode="same")
    for i in range(5, len(prof) - 30):
        if prof[i] == prof[i - 5 : i + 6].max() and prof[i + 1 : i + 31].min() < 0.97 * prof[i]:
            if 3.5 <= prof[i] / max(hook, 1) <= 4.1:  # same shape as the hanger: trust it
                return float(prof[i]), "tips"
            break
    if hook > 0:
        return hook * HANGER_TIPS_PER_HOOK, "hook"
    return None, None


def focus_crop(full: Image.Image, session, work_side: int, pad: float):
    """Pass 1: find everything in front of the wall on a small copy, then crop the
    full-resolution photo to that area. The models shrink their input to ~1024px,
    so cropping away the empty wall gives them several times more detail on the
    garment (enough to separate trouser legs from the stand's pole).
    Also measures the hanger on the small copy, for real-world scale.
    Returns the crop (shrunk to work_side), its box in the full photo, and the
    hanger width in px of the crop (or None)."""
    small = full.copy()
    small.thumbnail((work_side, work_side), Image.LANCZOS)
    fg = np.asarray(foreground_mask(small, session)) > 128
    hanger_px, method = None, None
    if fg.any():
        fg = largest_component(fg)
        hanger_px, method = measure_hanger(fg)
        ys, xs = np.where(fg)
        p = int(pad * max(small.size))
        f = full.width / small.width
        box = (
            int(max(0, xs.min() - p) * f),
            int(max(0, ys.min() - p) * f),
            int(min(small.width, xs.max() + p) * f),
            int(min(small.height, ys.max() + p) * f),
        )
    else:
        box = (0, 0, full.width, full.height)
    crop = full.crop(box)
    crop.thumbnail((work_side, work_side), Image.LANCZOS)
    if hanger_px:  # small px → full px → crop px
        hanger_px *= (full.width / small.width) * (crop.width / (box[2] - box[0]))
    return crop, box, hanger_px, method


def foreground_mask(img: Image.Image, session, max_hole=0.003) -> Image.Image:
    """The cutout model's mask, with small holes filled. Busy prints (polka dots,
    lace) can read as holes; holes bigger than max_hole of the image are real
    gaps and stay open."""
    mask = np.asarray(remove(img, session=session, only_mask=True, post_process_mask=True).convert("L")).copy()
    solid = mask > 127
    holes, n = ndimage.label(ndimage.binary_fill_holes(solid) & ~solid)
    if n:
        sizes = ndimage.sum(np.ones_like(solid), holes, range(1, n + 1))
        small = np.flatnonzero(sizes < max_hole * solid.size) + 1
        mask[np.isin(holes, small)] = 255
    return Image.fromarray(mask)


def largest_component(binary: np.ndarray) -> np.ndarray:
    labels, n = ndimage.label(binary)
    if n == 0:
        return binary
    sizes = ndimage.sum(binary, labels, range(1, n + 1))
    return labels == (int(np.argmax(sizes)) + 1)


def garment_box(img: Image.Image, cloth_session):
    """Where the garment is, from u2net_cloth_seg. Its masks have holes, so we only
    trust the bounding box of their largest blob, not the shape. Returns
    (top, bottom, left, right) in pixels, or None if no clothing was found."""
    masks = cloth_session.predict(img)
    union = np.max([np.asarray(m.convert("L").resize(img.size)) for m in masks], axis=0) > 128
    if not union.any():
        return None
    union = ndimage.binary_closing(union, iterations=8)
    blob = largest_component(union)
    rows, cols = np.where(blob)
    return rows.min(), rows.max(), cols.min(), cols.max()


def garment_palette(rgb: np.ndarray, fg: np.ndarray, box, band=(0.05, 0.35), k: int = 6) -> np.ndarray:
    """The garment's main colours, sampled from a horizontal band of its box (as
    fractions of the box height), away from the hanger above and the stand below."""
    top, bottom, left, right = box
    bh = bottom - top
    r0, r1 = top + int(bh * band[0]), top + int(bh * band[1])
    sample = rgb[r0:r1, left : right + 1][fg[r0:r1, left : right + 1]]
    if len(sample) == 0:
        return np.zeros((0, 3))
    strip = Image.fromarray(sample.reshape(1, -1, 3).astype("uint8"), "RGB")
    q = strip.quantize(colors=k, method=Image.Quantize.MEDIANCUT)
    pal = np.array(q.getpalette()[: k * 3]).reshape(-1, 3)
    counts = q.getcolors()
    total = sum(c for c, _ in counts)
    return np.array([pal[i] for c, i in counts if c / total >= 0.05], dtype=float)


def column_tops(rgb, fg, box, palette, ext_up, ext_down, tol, gap=4):
    """For each column, find where the garment really starts. The clothing model's
    box top can be off by 10% of the image either way, so starting from the first
    garment-coloured pixel near the box top, walk upward while pixels are still
    foreground and close to the garment's colours. It stops at the grey panel,
    metal clips or wall above the garment, and skips hanger strips inside the box."""
    h, w = fg.shape
    top, bottom, left, right = box
    y0, y1 = max(0, top - ext_up), min(h, top + ext_down)
    region = rgb[y0:y1].astype(float)
    dist = np.min(
        [np.linalg.norm(region - c, axis=2) for c in palette], axis=0
    ) if len(palette) else np.full(region.shape[:2], np.inf)
    good = fg[y0:y1] & (dist < tol)
    anchor = top - y0
    tops = np.full(w, top)
    for x in range(left, right + 1):
        col = good[:, x]
        below = np.flatnonzero(col[anchor:])
        if len(below) == 0:
            tops[x] = y1  # nothing garment-coloured near the top here: trim the strip
            continue
        k = best = anchor + below[0]
        miss = 0
        while k > 0 and miss <= gap:
            k -= 1
            if col[k]:
                best, miss = k, 0
            else:
                miss += 1
        tops[x] = y0 + best
    smooth = max(5, (w // 70) | 1)  # odd window, ~1.5% of the width
    tops[left : right + 1] = ndimage.median_filter(tops[left : right + 1], size=smooth, mode="nearest")
    return tops


def trim_to_garment(img: Image.Image, fg: Image.Image, box, margin: float) -> Image.Image:
    """Keep the precise foreground mask, but only inside the garment box (its top
    edge refined per column by colour), and only its largest connected piece.
    This drops the hanger above, the stand/base/hose below and anything at the sides."""
    a = np.asarray(fg).copy()
    h, w = a.shape
    top, bottom, left, right = box
    my, mx = int(h * margin), int(w * margin * 2)
    rgb = np.asarray(img.filter(ImageFilter.GaussianBlur(3)))  # blur away mesh/crinkle texture
    fgb = a > 128
    tops = column_tops(rgb, fgb, box, garment_palette(rgb, fgb, box, (0.05, 0.35)),
                       ext_up=int(h * 0.12), ext_down=int(h * 0.06), tol=45)
    # The same walk, upside down, finds the hem and drops the stand's base and hose.
    flipped_box = (h - 1 - bottom, h - 1 - top, left, right)
    bottoms = h - 1 - column_tops(rgb[::-1], fgb[::-1], flipped_box,
                                  garment_palette(rgb, fgb, box, (0.45, 0.80)),
                                  ext_up=int(h * 0.05), ext_down=int(h * 0.15), tol=45)
    rows = np.arange(h)[:, None]
    keep = (rows >= tops[None, :]) & (rows <= bottoms[None, :])
    keep[:, : max(0, left - mx)] = False
    keep[:, right + mx + 1 :] = False
    # What was added above the box should be broad (shoulders, a waistband), not
    # narrow prongs (hanger ends that happen to share the garment's colour).
    above = keep & (rows < top) & (a > 128)
    broad = ndimage.binary_opening(above, structure=np.ones((1, max(3, w // 33))))
    keep &= ~(above & ~ndimage.binary_dilation(broad, iterations=2))
    a[~keep] = 0
    # Detach things hanging on by a thin link (the stand's base via its pole, the
    # hose): open the mask so thin links break, keep the biggest piece, then grow
    # it back so the garment's own edges and small details return.
    solid = a > 16
    r = max(3, int(h * 0.01))
    disk = ndimage.generate_binary_structure(2, 1)
    core = ndimage.binary_opening(solid, structure=disk, iterations=r)
    core = largest_component(core) if core.any() else largest_component(solid)
    main = ndimage.binary_dilation(core, structure=disk, iterations=r + 2) & solid
    main = ndimage.binary_dilation(main, iterations=2)  # keep the soft edge pixels
    a[~main] = 0
    return Image.fromarray(a)


def standardize(img: Image.Image, mask: Image.Image, canvas: int, occupancy: float):
    rgba = img.copy()
    rgba.putalpha(mask)
    bbox = mask.point(lambda v: 255 if v > 16 else 0).getbbox()
    if bbox is None:
        return None, None
    cut = rgba.crop(bbox)
    target = int(canvas * occupancy)
    scale = target / max(cut.size)
    cut = cut.resize((max(1, round(cut.width * scale)), max(1, round(cut.height * scale))), Image.LANCZOS)
    out = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    out.paste(cut, ((canvas - cut.width) // 2, (canvas - cut.height) // 2), cut)
    return out, bbox


def dominant_colors(rgba: Image.Image, k: int = 5):
    arr = np.asarray(rgba)
    px = arr[arr[..., 3] > 200][:, :3]
    if len(px) == 0:
        return []
    if len(px) > 60000:
        px = px[np.random.default_rng(0).choice(len(px), 60000, replace=False)]
    strip = Image.fromarray(px.reshape(1, -1, 3).astype("uint8"), "RGB")
    q = strip.quantize(colors=k, method=Image.Quantize.MEDIANCUT)
    palette = q.getpalette()[: k * 3]
    counts = sorted(q.getcolors(), reverse=True)
    total = sum(c for c, _ in counts)
    return [
        {
            "hex": "#{:02x}{:02x}{:02x}".format(*palette[i * 3 : i * 3 + 3]),
            "share": round(c / total, 3),
        }
        for c, i in counts
    ]


def real_size(bbox, hanger_px, method, hanger_cm, occupancy):
    """Garment size in cm, from its box in the crop and the hanger's px width there.
    canvas_cm is what the whole square PNG spans, so apps can draw every item at
    one shared scale."""
    if not hanger_px or not bbox:
        return {"size_cm": None, "canvas_cm": None, "scale": None}
    px_per_cm = hanger_px / hanger_cm
    w = (bbox[2] - bbox[0]) / px_per_cm
    h = (bbox[3] - bbox[1]) / px_per_cm
    return {
        "size_cm": {"w": round(w, 1), "h": round(h, 1)},
        "canvas_cm": round(max(w, h) / occupancy, 1),
        "scale": {"px_per_cm": round(px_per_cm, 2), "hanger_px": round(hanger_px, 1), "method": method},
    }


def on_background(rgba: Image.Image, color=(255, 255, 255)) -> Image.Image:
    bg = Image.new("RGB", rgba.size, color)
    bg.paste(rgba, mask=rgba.getchannel("A"))
    return bg


def debug_sheet(original, fg, final_mask, result, height=480) -> Image.Image:
    def fit(im):
        im = im.convert("RGB")
        return im.resize((round(im.width * height / im.height), height))

    checker = Image.new("RGB", result.size, (255, 255, 255))
    tile = 32
    for y in range(0, result.height, tile):
        for x in range(0, result.width, tile):
            if (x // tile + y // tile) % 2:
                checker.paste((220, 220, 220), (x, y, x + tile, y + tile))
    checker.paste(result, mask=result.getchannel("A"))
    panels = [fit(original), fit(fg), fit(final_mask), fit(checker)]
    sheet = Image.new("RGB", (sum(p.width for p in panels) + 10 * 3, height), (40, 40, 40))
    x = 0
    for p in panels:
        sheet.paste(p, (x, 0))
        x += p.width + 10
    return sheet


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input_dir", type=Path)
    ap.add_argument("output_dir", type=Path)
    ap.add_argument("--model", default="isnet-general-use",
                    help="rembg model for the cutout (birefnet-general is sharper but needs >5GB RAM)")
    ap.add_argument("--keep-hanger", action="store_true", help="skip the clothing-only mask")
    ap.add_argument("--canvas", type=int, default=1024, help="output square size in px")
    ap.add_argument("--occupancy", type=float, default=0.88, help="garment's longest side / canvas")
    ap.add_argument("--max-side", type=int, default=2048, help="working size of the cropped photo")
    ap.add_argument("--hanger-cm", type=float, default=40.0, help="real tip-to-tip width of the hanger, for scale")
    ap.add_argument("--margin", type=float, default=0.01, help="garment-box margin, as a fraction of image height")
    ap.add_argument("--force", action="store_true", help="reprocess photos already in the manifest")
    args = ap.parse_args()

    files = sorted(p for p in args.input_dir.iterdir() if p.suffix.lower() in IMAGE_EXTS)
    if not files:
        raise SystemExit(f"no images in {args.input_dir}")

    out = args.output_dir
    for sub in ("", "previews", "debug"):
        (out / sub).mkdir(parents=True, exist_ok=True)

    session = new_session(args.model, sess_opts=low_memory_opts())
    cloth_session = None if args.keep_hanger else new_session("u2net_cloth_seg", sess_opts=low_memory_opts())

    # The manifest is rewritten after every photo, so a long run can be stopped
    # and resumed: photos already in it are skipped unless --force.
    manifest_path = out / "manifest.json"
    done = {m["id"]: m for m in json.loads(manifest_path.read_text(encoding="utf-8"))} if manifest_path.exists() else {}
    todo = [p for p in files if args.force or p.stem not in done or "error" in done[p.stem]]
    print(f"{len(files)} photos, {len(files) - len(todo)} already done, {len(todo)} to process", flush=True)

    def save_manifest():
        manifest_path.write_text(json.dumps(sorted(done.values(), key=lambda m: m["id"]), indent=2), encoding="utf-8")

    for n, path in enumerate(todo, 1):
        print(f"→ [{n}/{len(todo)}] {path.name}", flush=True)
        try:
            entry = process_one(path, out, session, cloth_session, args)
        except Exception as e:  # one bad photo shouldn't stop the batch
            print(f"   failed: {e!r}", flush=True)
            entry = {"id": path.stem, "source": str(path), "error": repr(e)}
        done[path.stem] = entry
        save_manifest()
        if entry.get("size_cm"):
            print(f"   {entry['size_cm']['w']} × {entry['size_cm']['h']} cm  ({entry['scale']['method']})", flush=True)

    failed = [m["id"] for m in done.values() if "error" in m]
    print(f"done: {len(done) - len(failed)} images → {out}" + (f"; failed: {', '.join(failed)}" if failed else ""))


def process_one(path, out, session, cloth_session, args):
    """Cut out, standardize and measure one photo; returns its manifest entry."""
    img, focus, hanger_px, scale_method = focus_crop(load_image(path), session, args.max_side, pad=0.04)
    fg = foreground_mask(img, session)
    box = None if cloth_session is None else garment_box(img, cloth_session)
    mask = fg if box is None else trim_to_garment(img, fg, box, args.margin)
    result, bbox = standardize(img, mask, args.canvas, args.occupancy)
    if result is None:
        return {"id": path.stem, "source": str(path), "error": "empty mask"}

    result.save(out / f"{path.stem}.png", optimize=True)
    on_background(result).save(out / "previews" / f"{path.stem}.jpg", quality=90)
    debug_sheet(img, fg, mask, result).save(out / "debug" / f"{path.stem}.jpg", quality=85)
    return {
        "id": path.stem,
        "source": str(path),
        "image": f"{path.stem}.png",
        "preview": f"previews/{path.stem}.jpg",
        "canvas": args.canvas,
        "model": args.model,
        "garment_only": cloth_session is not None,
        "focus_box_in_source": focus,
        "crop_box_in_focus": bbox,
        "colors": dominant_colors(result),
        **real_size(bbox, hanger_px, scale_method, args.hanger_cm, args.occupancy),
    }


if __name__ == "__main__":
    main()
