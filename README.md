# Drawer (کمد من)

A personal wardrobe app in Persian: photos of clothes become transparent,
real-size cut-outs; the app suggests outfits by colour, warmth, formality and
weather, and keeps saved outfits and what was worn.

- `web/`: the interface (React + Vite + Tailwind, VibeFarsi components, RTL)
- `app/server.py`: local server and API (Python standard library, SQLite)
- `app/launch.py`: starts the server and opens the browser
- `tools/`: the image pipeline (cut-out, sizing from the 40 cm hanger, catalogue)

No photos or wardrobe data are in this repository: they stay on the computer
that uses the app (`processed/`, `uploads/`, `data/`).

## Develop

```sh
uv venv .venv && uv pip install -r tools/requirements.txt   # image pipeline
cd web && npm install && npm run build && cd ..
python3 app/launch.py                                       # http://localhost:8765
```

`npm run dev` in `web/` serves the UI with hot reload and proxies `/api` and
`/processed` to the Python server.

Adding photos in bulk: `tools/source_jpgs.py`, `tools/process_images.py`, tag
with `tools/TAGGING.md`, then `tools/build_catalog.py`.

## Catalogue images

`tools/catalog_image.py` asks an image model (GapGPT, `gapgpt/qwen-image-2.1`,
about $0.005 an image) for an ironed, front-view, white-background version of
each garment, with a prompt per kind of garment. Results go to `processed/ai/`;
`build_catalog.py` sizes them to the garment's measured length (the width comes
from the model's picture). The app shows them by default and keeps the real
photo one tap away (`photo_pref`). From the app: «کمد» → «عکس کاتالوگی»; new
photos get one automatically. The key is saved in `data/settings.json` by the
app, or read from `GAPGPT_API_KEY` in `.env` (ignored by git) when developing.

To give another copy the same images without making them again,
`tools/catalog_pack.py export build/Kamad-catalog-pack.zip` and import the file
there with «وارد کردن بسته». The pack shows the person's clothes: send it
privately, never commit or publish it.

## Phone and iPad

`app/launch.py` listens on the home network as well (`--local-only` to stop
that), so a phone or iPad on the same Wi-Fi can open the app and add it to the
home screen (`web/public/manifest.webmanifest`, icons from `tools/make_icons.py`).
The «روی گوشی» button, shown only on the computer itself, gives the address and
a QR code. There is no login: anyone on that Wi-Fi can open it.

## Windows

`tools/make_windows_bundle.py` builds a portable zip (Python, packages, cut-out
models, app and data) for a Windows PC: unzip, double-click `Start.bat`.

Installed copies update themselves: each start, `app/update.py` checks the
latest GitHub Release and replaces only the code (never `processed/`,
`uploads/` or `data/`). To ship a change:

```sh
git tag v1.0.1 && git push origin main v1.0.1
```

`.github/workflows/release.yml` then builds `Kamad-update.zip` and publishes the
release. A change that needs new Python packages needs a new full bundle.
