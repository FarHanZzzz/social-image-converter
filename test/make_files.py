"""Makes awkward test pictures. Usage: python make_files.py OUT_FOLDER (needs pillow and pillow-heif)"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageCms, ImageDraw, ImageFilter
import pillow_heif
pillow_heif.register_heif_opener()
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)

def photo(w, h, seed=1):
    """A photo-like picture: smooth light, grain, and a red marker in its top-left corner."""
    r = np.random.default_rng(seed)
    base = Image.fromarray(r.integers(30, 226, (9, 9, 3), dtype=np.uint8)).resize((w, h), Image.BICUBIC)
    a = np.asarray(base).astype(np.int16) + r.normal(0, 6, (h, w, 1)).astype(np.int16)
    im = Image.fromarray(a.clip(0, 255).astype(np.uint8)); d = ImageDraw.Draw(im); s = max(2, min(w, h) // 8)
    d.rectangle([0, 0, s, s], fill=(230, 20, 20)); d.line([0, h - 1, w, 0], fill=(250, 250, 250), width=max(1, min(w, h) // 200))
    return im

p = photo(4032, 3024); p.save(out / 'photo landscape.jpg', quality=95)
for o in (3, 6, 8):
    ex = Image.Exif(); ex[0x0112] = o
    {3: p.rotate(180), 6: p.transpose(Image.ROTATE_90), 8: p.transpose(Image.ROTATE_270)}[o].save(out / f'phone rotated {o}.jpg', quality=95, exif=ex)
photo(3024, 4032, 2).save(out / 'portrait 3x4.heic', quality=92)
P3 = Path('C:/Windows/System32/spool/drivers/color')
solid = Image.new('RGB', (1200, 1200), (255, 0, 0))
photo(1596, 2000, 3).save(out / 'post 1596x2000.png'); photo(1080, 1350, 4).save(out / 'exact 1080x1350.png')
photo(2000, 2000, 5).save(out / 'square.webp', lossless=True); photo(1920, 1080, 6).save(out / 'wide.avif', quality=90)
photo(1600, 1200, 7).save(out / 'old.bmp'); photo(1800, 1200, 8).save(out / 'scan.tif', compression='tiff_lzw')
photo(1800, 1200, 8).save(out / 'scan deflate.tiff', compression='tiff_adobe_deflate')
photo(1500, 1500, 9).convert('CMYK').save(out / 'print cmyk.jpg', quality=95); photo(1500, 1000, 9).convert('L').save(out / 'grey.jpg', quality=95)
g = [photo(600, 600, s).quantize(128) for s in (1, 2, 3)]; g[0].save(out / 'moving.gif', save_all=True, append_images=g[1:], duration=200, loop=0); g[0].save(out / 'still.gif')
logo = Image.new('RGBA', (900, 900), (0, 0, 0, 0)); ImageDraw.Draw(logo).ellipse([150, 150, 750, 750], fill=(14, 127, 144, 255)); logo.filter(ImageFilter.GaussianBlur(6)).save(out / 'logo see-through.png')
photo(1080, 1920, 10).save(out / 'story tall.jpg', quality=95); photo(6000, 900, 11).save(out / 'panorama.jpg', quality=95)
photo(60, 45, 12).save(out / 'tiny.png'); photo(12000, 9000, 13).save(out / 'huge 108MP.jpg', quality=90)
flat = Image.new('RGB', (1000, 2000), (255, 255, 255)); ImageDraw.Draw(flat).rectangle([200, 400, 800, 1600], fill=(17, 24, 39)); flat.save(out / 'flat white poster.png')
two = Image.new('RGB', (700, 1400), (238, 245, 248)); ImageDraw.Draw(two).rectangle([350, 0, 700, 1400], fill=(14, 127, 144)); two.save(out / 'split colours.png')
im16 = Image.fromarray((np.linspace(0, 65535, 1200 * 900).reshape(900, 1200)).astype(np.uint16)); im16.save(out / 'sixteen bit.png')
(out / 'drawing.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30"><rect width="40" height="30" fill="#0e7f90"/><circle cx="20" cy="15" r="10" fill="#fff"/></svg>')
(out / 'broken.jpg').write_bytes((out / 'grey.jpg').read_bytes()[:40]); (out / 'notes.png').write_text('this is only text'); (out / 'empty.png').write_bytes(b'')
(out / 'layers.psd').write_bytes(b'8BPS' + bytes(500)); (out / 'raw photo.nef').write_bytes(b'MM\0*' + bytes(500)); (out / 'paper.pdf').write_bytes(b'%PDF-1.7\n' + bytes(500))
print(len(list(out.iterdir())), 'files', round(sum(f.stat().st_size for f in out.iterdir()) / 1e6), 'MB')
