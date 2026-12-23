"""Joins the source files into one page that works by double click, offline.
Run: python build.py   ->   dist/social-image-converter.html, and the same page as docs/index.html for GitHub Pages"""
import base64, re
from pathlib import Path

here = Path(__file__).parent
read = lambda p: (here / p).read_text('utf-8')
parts = {
    'FONT': base64.b64encode((here / 'vendor/inter-latin.woff2').read_bytes()).decode(),
    'HEIC': '/* libheif-js 1.23.7, LGPL-3.0, github.com/catdad-experiments/libheif-js */\n' + read('vendor/libheif.js'),
    'PAKO': '/* pako 2.1.0, MIT, github.com/nodeca/pako */\n' + read('vendor/pako.js'),
    'TIFF': '/* UTIF2 4.1.0, MIT, github.com/photopea/UTIF.js */\n' + read('vendor/utif.js'),
    'WORKER': read('worker.js'), 'ENGINE': read('engine.js'), 'APP': read('app.js'),
}
for name, code in parts.items():
    if re.search(r'</script|<!--', code, re.I): raise SystemExit(f'{name} would close the script tag early')
page = re.sub(r'\{\{([A-Z]+)\}\}', lambda m: parts[m[1]], read('index.template.html'))
for name in ('dist/social-image-converter.html', 'docs/index.html'):
    out = here / name
    out.parent.mkdir(exist_ok=True)
    out.write_text(page, 'utf-8', newline='\n')
    print(out, f'{out.stat().st_size / 1e6:.2f} MB')
