{
  const $ = id => document.getElementById(id), text = id => $(id).textContent;
  const engine = makeEngine(), list = $('list'), status = $('status');
  const APPLE_TOUCH = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const RAW = /\.(cr2|cr3|crw|nef|nrw|arw|dng|raf|orf|rw2|pef|srw|raw)$/i;
  const SAY = {
    unreadable: 'This file could not be opened as a picture. It may be damaged, very large, or a type browsers cannot read. Save it as JPG or PNG and try again.',
    damaged: 'This picture seems to be damaged, so it could not be opened.',
    raw: 'This is a camera raw file. Export it as JPG, PNG or TIFF from your photo app first, then add that.',
    design: 'This is a design or document file, not a picture. Export it as PNG first, then add that.',
    empty: 'This file is empty.',
  };
  let items = [], serial = 0, round = 0, saver = null;

  // On claude.ai the page has to ask the app to save files. Opened as a normal file, it saves them itself.
  const hosted = !!window.claude?.use;
  if (hosted) window.claude.use('downloads').then(d => saver = d, () => {});

  /* ---------- opening files ---------- */

  async function kindOf(file) {
    if (!file.size) throw new Error('empty');
    if (RAW.test(file.name)) throw new Error('raw');
    const b = new Uint8Array(await file.slice(0, 4096).arrayBuffer()), s = new TextDecoder('latin1').decode(b);
    if (/^(8BPS|%PDF|%!PS)/.test(s)) throw new Error('design');
    if (s.slice(4, 8) === 'ftyp' && !/avi[fs]/.test(s.slice(8, 40)) && /hei|hev|mif1|msf1/.test(s.slice(8, 40))) return { kind: 'heic' };
    if (/^(II\*\0|MM\0\*)/.test(s)) return { kind: 'tiff' };
    if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name) || /^\s*(<\?xml[^]*)?<svg[\s>]/i.test(s)) return { kind: 'svg' };
    const moving = /^GIF8/.test(s) ? new TextDecoder('latin1').decode(await file.arrayBuffer()).split('\x21\xf9\x04').length > 2 : /^.PNG/s.test(s) ? s.includes('acTL') : /^RIFF....WEBP/s.test(s) && s.slice(0, 64).includes('ANIM');
    return { kind: 'photo', moving };
  }

  // Drawings have no pixels of their own, so they are drawn large and crisp first.
  async function drawSvg(source) {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
    if (svg.nodeName.toLowerCase() !== 'svg') throw new Error('unreadable');
    const box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number), size = n => /%/.test(svg.getAttribute(n) || '%') ? 0 : parseFloat(svg.getAttribute(n));
    const w = size('width') || box[2] || 300, h = size('height') || box[3] || 150, k = 2400 / Math.max(w, h);
    if (box.length !== 4) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    try { return await drawn(url, W, H); } finally { URL.revokeObjectURL(url); }
  }

  async function drawn(url, w, h) {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('unreadable')); img.src = url; });
    const c = Object.assign(document.createElement('canvas'), { width: w || img.naturalWidth, height: h || img.naturalHeight });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  /* ---------- converting ---------- */

  const workers = {}, waiting = new Map();
  function workerFor(kind) {
    const lib = { heic: ['lib-heic'], tiff: ['lib-pako', 'lib-tiff'] }[kind] || [], name = lib[0] || 'main';
    if (!workers[name]) {
      const code = [...lib.map(text), text('engine'), text('worker')].join('\n;');
      const w = workers[name] = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      w.onmessage = e => { waiting.get(e.data.job)?.ok(e.data); waiting.delete(e.data.job); };
      w.onerror = e => { e.preventDefault(); delete workers[name]; for (const [k, v] of waiting) if (v.name === name) { waiting.delete(k); v.no(new Error('worker')); } };
    }
    return { w: workers[name], name };
  }

  async function run(item, o) {
    item.info ||= item.kind ? item : await kindOf(item.file);
    const { kind } = item.info, job = ++serial;
    const bitmap = kind === 'svg' && await createImageBitmap(await drawSvg(await item.file.text()));
    let answer;
    try {
      if (typeof OffscreenCanvas === 'undefined') throw new Error('worker');
      const { w, name } = workerFor(kind);
      answer = await new Promise((ok, no) => {
        waiting.set(job, { ok, no, name });
        w.postMessage({ job, key: item.id, file: item.file, kind, bitmap: bitmap || null, ...o }, bitmap ? [bitmap] : []);
      });
    } catch (e) {
      // Older browsers cannot do this in the background, so do the same work here.
      const url = URL.createObjectURL(item.file);
      try {
        const c = kind === 'svg' ? await drawSvg(await item.file.text()) : await drawn(url);
        const make = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
        answer = { w: c.width, h: c.height, out: await engine.convert(c, c.width, c.height, o.shape, o.fill, o.type, make) };
      } finally { URL.revokeObjectURL(url); }
    }
    if (answer.error) throw new Error(answer.error);
    return answer;
  }

  const chosen = n => document.querySelector(`input[name=${n}]:checked`).value;
  const options = () => ({ shape: chosen('shape'), fill: chosen('fill'), type: chosen('type') });
  const size = n => n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : (n / 1e6).toFixed(1) + ' MB';
  const base = n => n.replace(/\.[^.]{1,5}$/, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').trim().slice(0, 80) || 'picture';

  // One at a time, so a big batch does not fill the computer's memory.
  let busy = false;
  async function work() {
    if (busy) return;
    busy = true;
    for (let item; (item = items.find(i => i.round !== round));) {
      const mine = round;
      show(item, 'busy');
      try {
        const r = await run(item, options());
        if (mine === round && items.includes(item)) { item.done = r; item.error = null; }
      } catch (e) { item.done = null; item.error = SAY[e.message] || 'This picture could not be converted on this device. It may be too large. Try a smaller copy.'; }
      if (mine === round) { item.round = mine; if (items.includes(item)) show(item); }
      tell();
    }
    busy = false;
  }

  function tell() {
    const left = items.filter(i => i.round !== round).length, ok = items.filter(i => i.done && !i.example).length;
    status.textContent = left ? `Converting ${items.length - left + 1} of ${items.length}` : ok ? `${ok} ${ok === 1 ? 'picture' : 'pictures'} ready, ${ok * 3} files` : '';
    $('all').hidden = !ok || !!left;
    $('clear').hidden = !items.some(i => !i.example);
  }

  /* ---------- showing results ---------- */

  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  function show(item, state) {
    item.box ||= list.appendChild(el('article'));
    item.box.classList.toggle('busy', state === 'busy');
    item.box.setAttribute('aria-busy', state === 'busy');
    if (state === 'busy' && item.box.children.length) return;
    item.urls?.forEach(URL.revokeObjectURL);
    item.urls = [];
    const d = item.done, first = d && d.out.facebook, head = el('header', {}, el('h2', { textContent: item.example ? 'Example' : item.file.name }));
    head.append(el('p', { textContent: item.example ? 'A drawing with a 3:2 shape. Add your own picture and it takes this place.' : d ? item.info.kind === 'svg' ? 'Drawing, sharp at any size' : `Original ${d.w} × ${d.h}, ${size(item.file.size)}` : state === 'busy' ? 'Opening…' : '' }));
    if (!item.example) {
      const x = el('button', { type: 'button', className: 'quiet', textContent: 'Remove' });
      x.setAttribute('aria-label', 'Remove ' + item.file.name);
      x.onclick = () => { drop(item); tell(); };
      head.append(x);
    }
    item.box.replaceChildren(head);
    if (item.error) return void item.box.append(el('p', { className: 'error', textContent: item.error }));
    if (!d) return void item.box.append(el('div', { className: 'wait' }));

    const notes = [];
    if (item.info.kind !== 'svg' && first.enlarged) notes.push('This picture is smaller than the feed size, so it was enlarged. Enlarging cannot add detail. A larger original will look sharper.');
    if (item.info.moving) notes.push('This is an animation. These versions show its first frame.');
    if (notes.length) item.box.append(el('p', { className: 'note', textContent: notes.join(' ') }));

    const row = el('div', { className: 'row' });
    for (const [id, p] of Object.entries(engine.PLATFORMS)) {
      const o = d.out[id], url = URL.createObjectURL(o.blob), ext = o.blob.type === 'image/png' ? 'png' : 'jpg';
      item.urls.push(url);
      const name = `${item.example ? 'example' : base(item.file.name)}_${id}_${o.W}x${o.H}.${ext}`;
      const pic = el('button', { type: 'button', className: 'pic', onclick: () => zoom(url, `${p.name}, ${o.W} × ${o.H}`) }, el('img', { src: url, width: o.W, height: o.H, alt: '' }));
      pic.setAttribute('aria-label', `See the ${p.name} version at full size`);
      const space = o.used === 'none' ? 'Whole picture, nothing added' : o.used === 'edge' ? 'Whole picture, edge evened by a few pixels' : `Whole picture, space added ${o.w < o.W ? 'at the sides' : 'above and below'}`;
      const get = el('button', { type: 'button', textContent: 'Download' });
      get.setAttribute('aria-label', `Download the ${p.name} version`);
      get.onclick = () => save(name, o.blob);
      row.append(el('section', {}, el('div', { className: 'stage' }, pic), el('h3', { textContent: p.name }), el('p', { textContent: `${o.W} × ${o.H} ${ext.toUpperCase()}, ${size(o.blob.size)}` }), el('p', { textContent: space }), get));
    }
    item.box.append(row);
  }

  function drop(item) {
    items = items.filter(i => i !== item);
    item.urls?.forEach(URL.revokeObjectURL);
    item.box?.remove();
  }

  function zoom(url, label) {
    $('big').src = url; $('biglabel').textContent = label + ', shown at actual pixels'; $('zoom').showModal();
  }

  /* ---------- saving ---------- */

  let quiet;
  function toast(m) { $('toast').textContent = m; clearTimeout(quiet); quiet = setTimeout(() => $('toast').textContent = '', 6000); }

  async function save(filename, data) {
    if (saver) {
      try { await saver.save({ filename, data }); toast('Saved ' + filename); }
      catch (e) { if (e?.code !== 'declined') toast(e?.code === 'rate_limited' ? 'Please wait a moment, then press download again.' : 'Saving is not available in this view. Open the picture at full size, then right-click or long-press it to save.'); }
      return;
    }
    if (hosted) return toast('Saving is not available in this view. Open the picture at full size, then right-click or long-press it to save.');
    // An iPhone puts downloads in Files. Its share sheet offers Save Image, which goes to Photos.
    if (APPLE_TOUCH && /^image/.test(data.type)) {
      const files = [new File([data], filename, { type: data.type })];
      if (navigator.canShare?.({ files })) {
        try { return await navigator.share({ files }); } catch (e) { if (e?.name === 'AbortError') return; }
      }
    }
    const url = URL.createObjectURL(data), a = el('a', { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // A plain ZIP: pictures are already compressed, so they are stored as they are.
  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
  async function zip(files) {
    const parts = [], index = [], now = new Date();
    const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, day = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
    let at = 0;
    for (const [name, blob] of files) {
      const bytes = new Uint8Array(await blob.arrayBuffer()), label = new TextEncoder().encode(name);
      let crc = -1;
      for (const b of bytes) crc = TABLE[(crc ^ b) & 255] ^ (crc >>> 8);
      const entry = (length, sig, skip) => {
        const u = new Uint8Array(length + label.length), v = new DataView(u.buffer);
        v.setUint32(0, sig, true); if (skip) v.setUint16(4, 20, true);
        [20, 0x800, 0, time, day].forEach((n, i) => v.setUint16(4 + skip + i * 2, n, true));
        [~crc >>> 0, bytes.length, bytes.length].forEach((n, i) => v.setUint32(14 + skip + i * 4, n, true));
        v.setUint16(26 + skip, label.length, true); u.set(label, length);
        return [u, v];
      };
      const [head] = entry(30, 0x04034b50, 0), [dir, v] = entry(46, 0x02014b50, 2);
      v.setUint32(42, at, true);
      parts.push(head, blob); index.push(dir);
      at += head.length + bytes.length;
    }
    const long = index.reduce((n, d) => n + d.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, long, true); end.setUint32(16, at, true);
    return new Blob([...parts, ...index, end.buffer], { type: 'application/zip' });
  }

  $('all').onclick = async () => {
    const files = [], seen = {};
    for (const i of items) if (i.done && !i.example) {
      let n = base(i.file.name); const k = n.toLowerCase();
      seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) n += '-' + seen[k];
      for (const [id, o] of Object.entries(i.done.out)) files.push([`${id}/${n}_${id}_${o.W}x${o.H}.${o.blob.type === 'image/png' ? 'png' : 'jpg'}`, o.blob]);
    }
    $('all').disabled = true;
    try { await save('social-images.zip', await zip(files)); } catch (e) { toast('The ZIP could not be made. Download the pictures one by one.'); }
    $('all').disabled = false;
  };

  /* ---------- adding files ---------- */

  function add(files) {
    files = [...files];
    if (!files.length) return;
    items.filter(i => i.example).forEach(drop);
    for (const file of files) items.push({ id: ++serial, file, round: -1 });
    items.forEach(i => i.box || show(i, 'busy'));
    tell(); work();
    $('list').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  $('file').onchange = e => { add(e.target.files); e.target.value = ''; };
  $('clear').onclick = () => { [...items].forEach(drop); tell(); };
  let depth = 0;
  const over = on => document.body.classList.toggle('over', on);
  addEventListener('dragenter', e => { e.preventDefault(); depth++; over(true); });
  addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; over(false); } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); depth = 0; over(false); if (e.dataTransfer.files.length) add(e.dataTransfer.files); else toast('That was a link, not a picture file. Save the picture first, then drop the file here.'); });
  addEventListener('paste', e => { if (e.clipboardData?.files.length) { e.preventDefault(); add(e.clipboardData.files); } });

  $('zoom').onclick = e => { if (e.target === $('zoom') || e.target.closest('#close')) $('zoom').close(); };

  const KEY = 'social-image-converter';
  try { for (const [n, v] of Object.entries(JSON.parse(localStorage[KEY] || '{}'))) { const r = document.querySelector(`input[name="${CSS.escape(n)}"][value="${CSS.escape(v)}"]`); if (r) r.checked = true; } } catch (e) {}
  $('options').onchange = () => {
    try { localStorage[KEY] = JSON.stringify(options()); } catch (e) {}
    round++; tell(); work();
  };

  items.push({ id: ++serial, example: true, round: -1, kind: 'svg', file: new File([text('example')], 'example.svg', { type: 'image/svg+xml' }) });
  work();
}
