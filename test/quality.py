"""Compares the engine's resize with Pillow's LANCZOS on the same pixels.
Usage: python quality.py WORK_FOLDER [picture ...]"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image

here, work = Path(__file__).parent, Path(sys.argv[1])
work.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)

def chart(w, h):
    y, x = np.mgrid[0:h, 0:w].astype(float)
    rings = 127.5 + 127.5 * np.cos((x - w / 2) ** 2 / w * 2 + (y - h / 2) ** 2 / h * 2)
    a = np.dstack([rings, x / w * 255, rng.integers(0, 256, (h, w)), np.full((h, w), 255.0)])
    a[h // 3:h // 3 + 4, :, :3] = 0
    return a.round().astype(np.uint8)

cases = [('chart down', chart(2400, 1800), 1200, 900), ('chart up', chart(500, 400), 1200, 960),
         ('same size', chart(1080, 1350), 1080, 1350), ('odd sizes', chart(1597, 2003), 1077, 1350),
         ('very wide', chart(6000, 300), 1200, 60), ('one pixel', chart(1, 1), 1080, 1080)]
for p in sys.argv[2:]:
    im = Image.open(p).convert('RGBA'); k = min(1080 / im.width, 1350 / im.height)
    cases.append((Path(p).name[:28], np.asarray(im), round(im.width * k), round(im.height * k)))

jobs = []
for i, (name, a, dw, dh) in enumerate(cases):
    a.tofile(work / f'{i}.rgba')
    jobs.append(dict(name=name, src=str(work / f'{i}.rgba'), out=str(work / f'{i}.f32'), sw=a.shape[1], sh=a.shape[0], dw=dw, dh=dh))
(work / 'jobs.json').write_text(json.dumps(jobs))
print(subprocess.run(['node', str(here / 'quality.js'), str(work / 'jobs.json')], capture_output=True, text=True, check=True).stdout)

bad = 0
for i, (name, a, dw, dh) in enumerate(cases):
    flat = a[..., :3].astype(np.float32)
    ref = np.dstack([np.asarray(Image.fromarray(flat[..., c]).resize((dw, dh), Image.LANCZOS)) for c in range(3)])
    ours = np.fromfile(work / f'{i}.f32', np.float32).reshape(dh, dw, 3)
    raw = np.abs(ours - ref).max()
    r8 = lambda v: np.clip(np.rint(v), 0, 255)
    d8 = np.abs(r8(ours) - r8(ref))
    same = bool((dw, dh) == a.shape[1::-1] and (r8(ours) == r8(flat)).all())
    ok = raw < 0.02 and d8.max() <= 1 and (name != 'same size' or same); bad += not ok
    print(f"{'ok ' if ok else 'BAD'} {name:28} {a.shape[1]}x{a.shape[0]} -> {dw}x{dh}  largest gap {raw:.5f} of 255, finished pixels that differ {(d8 > 0).mean() * 100:.4f}%{'  identical to the original' if same else ''}")
sys.exit(bad)
