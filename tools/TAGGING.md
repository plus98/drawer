# Tagging brief (for the agents that catalogue new photos)

You are cataloguing clothing items for a personal wardrobe app. The app
recommends outfits by combining items per body slot, using colour harmony,
warmth and formality, and its interface is in **Persian (Farsi)**. Look
carefully at each photo and write one JSON file per photo.

Photos: `processed/source-jpg/<ID>.jpg` (view each with the Read tool). A
cut-out version may exist at `processed/previews/<ID>.jpg`; it can help with
the colour, but describe the garment from the original photo.

Context: garments hang on a clothes-steamer stand (black hanger, grey panel,
black base with "PRESS & STEAM", hose) against a beige wall, with a plant and
a door at the edges. Ignore all of that and describe only the garment(s).

Consecutive photos often show the **same garment** (front and back, a detail
shot, or a second try). Compare them and fill `same_garment_as` both ways. If
one photo shows more than one garment, describe the main one and mention the
others in `notes`.

Write each result to `processed/meta/<ID>.json` with exactly this shape:

```jsonc
{
  "id": "IMG_1739",
  "same_garment_as": [],            // other photo IDs that show the same physical garment
  "view": "front",                  // front | back | side | detail | other
  "name": "بلوز ساتن صورتی دکمه‌دار",     // short catalogue-style name, in Persian
  "name_en": "Pink satin button-up blouse",
  "slot": "top",                    // head | top | bottom | full_body | feet | accessory
  "layer": "base",                  // for tops/full_body: base | mid | outer ; otherwise null
  "category": "بلوز",                // in Persian: تی‌شرت، پیراهن مردانه، بلوز، تونیک، ژاکت بافت، سویشرت، جلیقه، کت، کاپشن، پالتو، مانتو، شلوار، شلوار جین، دامن، شلوارک، پیراهن (dress)، سرهمی، شال، روسری، …
  "category_en": "blouse",
  "colors": {
    "primary": {"name": "صورتی چرک", "name_en": "dusty pink", "hex": "#d9a7a0"},  // true colour; compensate for the warm indoor light
    "secondary": [],                // same shape, for clearly visible other colours
    "family": "pink",               // black | white | grey | beige | brown | red | pink | orange | yellow | green | blue | navy | purple | multi
    "is_neutral": false,
    "tone": "warm"                  // warm | cool | neutral
  },
  "pattern": "solid",               // solid | striped | checked | floral | geometric | animal | graphic | other
  "material_guess": "polyester satin",
  "texture": "crinkled, slight sheen",
  "fit": "relaxed",                 // fitted | regular | relaxed | oversized
  "length": "hip",                  // tops: cropped|waist|hip|thigh|knee+ ; bottoms: shorts|knee|midi|ankle|full ; else null
  "sleeves": "long",                // sleeveless | short | elbow | three-quarter | long | null
  "neckline_or_collar": "point collar",
  "closure": "front buttons",
  "details": ["button cuffs"],
  "formality": 3,                   // 1 lounge, 2 casual, 3 smart-casual, 4 business, 5 formal
  "warmth": 2,                      // 1 very light/summer … 5 heavy winter
  "seasons": ["spring", "summer", "autumn"],
  "occasions": ["work", "casual outing"],
  "style_tags": ["feminine", "classic"],
  "photo_issues": ["hanger visible"],   // anything that affects a clean cut-out
  "confidence": 0.8,
  "notes": ""
}
```

Rules:
- The example values show the format only, not your photos.
- Persian text: natural Iranian shop wording, ZWNJ in compounds (راه‌راه،
  گل‌دار), Persian ی and ک. Keep names short (2–5 words): garment, then
  colour, then one distinguishing detail.
- Codes (`slot`, `layer`, `family`, `pattern`, `seasons`, `view`, …) stay in English.
- Coats, jackets, blazers, cardigans and manteaus worn over other clothes are
  `slot: "top", layer: "outer"`. Dresses and jumpsuits are `full_body`.
- Be precise and honest: if something can't be seen, use null and say why in `notes`.
  Do not invent brand names.
- When done, reply with a compact table: ID | name | slot/category | primary colour | same_garment_as | photo issues.

## Photos added from the app

`tools/add_photo.py` (the app's «افزودن لباس») writes a basic meta file with
`"needs_tagging": true` and guessed colour, formality and seasons. To tag them
properly, list them with `grep -l '"needs_tagging": true' processed/meta/*.json`,
look at `processed/source-jpg/<ID>.jpg`, rewrite the file in the shape above
(keep the `id`, and keep the name/slot the person chose unless clearly wrong),
set `"needs_tagging": false`, then run `.venv/bin/python tools/build_catalog.py`.
Edits the person made in the app live in data/wardrobe.db and still win.
