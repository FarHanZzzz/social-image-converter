"""Opens the ZIP the page made and compares every picture with Pillow's own resize of the original.
Usage: python check_zip.py FILES_FOLDER ZIP (needs pillow and pillow-heif)"""
import io, sys, zipfile
from pathlib import Path
import numpy as np
from PIL import Image, ImageOps
import pillow_heif
pillow_heif.register_heif_opener(); Image.MAX_IMAGE_PIXELS = None
files, z = Path(sys.argv[1]), zipfile.ZipFile(sys.argv[2])
print('ZIP test:', z.testzip() or 'every file intact', '|', len(z.namelist()), 'files')
EXACT = {'.png', '.webp', '.bmp', '.tif', '.tiff', '.gif'}; RANGE = (4 / 5, 1.91); bad = 0
for src in sorted(files.iterdir()):
    got = [n for n in z.namelist() if n.split('/')[1].startswith(src.stem + '_')]
    if not got or src.suffix == '.svg' or 'sixteen' in src.name or 'cmyk' in src.name or 'wide colour' in src.name: 
        if got: print('--  ', src.name, 'checked separately')
        continue
    im = ImageOps.exif_transpose(Image.open(src)).convert('RGBA'); w, h = im.size
    a = np.asarray(im).astype(np.float32); al = a[..., 3:] / 255; a = a[..., :3] * al + 255 * (1 - al)
    line = []
    for n in got:
        o = Image.open(io.BytesIO(z.read(n))); W, H = o.size; o = np.asarray(o.convert('RGB')).astype(int)
        assert f'_{W}x{H}.' in n; ok = RANGE[0] - .001 <= W / H <= RANGE[1] + .01
        # Where the whole picture must sit, worked out here on its own.
        k = min(W / w, H / h); pw, ph = min(W, round(w * k)), min(H, round(h * k))
        if W - pw <= 1 and H - ph <= 1: pw, ph = W, H
        x, y = (W - pw) // 2, (H - ph) // 2
        ref = np.dstack([np.asarray(Image.fromarray(a[..., c]).resize((pw, ph), Image.LANCZOS)) for c in range(3)])
        d = np.abs(o[y:y + ph, x:x + pw] - np.clip(np.rint(ref), 0, 255))
        limit = (1, 1) if src.suffix in EXACT else (24, 2.0)
        good = ok and d.max() <= limit[0] and d.mean() <= limit[1]; bad += not good
        line.append(f"{'ok' if good else 'BAD'} {W}x{H} gap max {d.max():.0f} mean {d.mean():.3f}")
    print(f'{src.name:26} {w}x{h}: ' + ' | '.join(dict.fromkeys(line)))
def px(name, x, y):
    n = next(n for n in z.namelist() if n.startswith('facebook') and name in n); return Image.open(io.BytesIO(z.read(n))).convert('RGB').getpixel((x, y))
print('wide colour photo', [px('iphone wide', x, 450) for x in (200, 600, 1000)], 'should be (200,60,50) (60,170,80) (14,127,144)')
print('drawing', px('drawing', 5, 5), 'should be (14,127,144) | see-through corner', px('logo', 2, 2), 'should be white')
print('flat poster side', px('flat white', 2, 700), 'should be white | split sides', px('split', 2, 700), px('split', 1077, 700), 'should be (238,245,248) (14,127,144)')
sys.exit(bad)
