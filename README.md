# Social image converter

Turns any picture into Facebook, Instagram and LinkedIn versions. It runs in the browser, uses no AI and uploads nothing.

**To use it:** open https://farhanzzzz.github.io/social-image-converter/ on a phone or computer.

**To use it offline:** open `docs/index.html`. That one file is the whole program. You can copy it anywhere or send it to someone.

## What it does

- Keeps the whole picture. It never crops, stretches, sharpens or redraws.
- Resizes once with Lanczos resampling. A picture already at the right size comes out identical as PNG.
- Adds space only when a feed would otherwise crop the picture.

| Shape | Facebook | Instagram | LinkedIn |
|---|---|---|---|
| Portrait 4:5 | 1080 x 1350 | 1080 x 1350 | 1080 x 1350 |
| Square | 1200 x 1200 | 1080 x 1080 | 1200 x 1200 |
| Landscape | 1200 x 630 | 1080 x 566 | 1200 x 627 |

"Best fit" keeps the picture's own shape when it is between 4:5 and 1.91:1. Otherwise it uses the nearest shape above and adds space.

## Opens

JPG, PNG, HEIC, WebP, AVIF, GIF (first frame), BMP, SVG, TIFF. Camera raw, PSD and PDF files need exporting to JPG or PNG first.

## Changing it

Edit `engine.js` (sizes and resizing), `worker.js` (opening files), `app.js` (page behaviour) or `index.template.html` (look and wording). Then run `python build.py`. Do not edit the files in `docs` or `dist`.

## Tests

- `python test/quality.py WORK_FOLDER` compares the resizing with Pillow.
- `python test/make_files.py FILES` makes test pictures (needs pillow and pillow-heif).
- `node test/server.js FILES OUT` serves the page for browser testing.
- `python test/check_zip.py FILES ZIP` checks a downloaded ZIP against the originals.
- `node test/open_file.js WORK_FOLDER PICTURE` opens the page as a plain file in Edge, uploads and downloads.

## Other people's code inside

libheif-js 1.23.7 (LGPL-3.0), UTIF2 4.1.0 (MIT), pako 2.1.0 (MIT), Inter font (OFL). Licence files are in `vendor`.
