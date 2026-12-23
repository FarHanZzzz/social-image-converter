/*
  Runs in the background so the page never freezes. Opens a picture, then hands it to the engine.
  build.py puts engine.js (and, for HEIC or TIFF, that decoder) in front of this file.
*/
const engine = makeEngine();
const canvas = (w, h) => new OffscreenCanvas(w, h);
let last = {};

// iPhone photos use a wider colour range. Saying so lets the browser convert the colours properly.
function isWideColour(bytes) {
  const s = new TextDecoder('latin1').decode(bytes.subarray(0, 1 << 20)), i = s.indexOf('colrnclx');
  return i >= 0 && !s.includes('colrprof') ? bytes[i + 9] === 12 : s.includes('Display P3') || s.includes('\0D\0i\0s\0p\0l\0a\0y\0 \0P\x003');
}

let heic;
async function openHeic(bytes) {
  heic ||= await libheif();
  const pictures = new heic.HeifDecoder().decode(bytes);
  if (!pictures.length) throw new Error('damaged');
  const main = pictures.find(p => p.is_primary?.()) || pictures[0], w = main.get_width(), h = main.get_height();
  const data = new ImageData(w, h, { colorSpace: isWideColour(bytes) ? 'display-p3' : 'srgb' });
  await new Promise((ok, no) => main.display(data, d => d ? ok() : no(new Error('damaged'))));
  for (const p of pictures) p.free?.();
  return createImageBitmap(data);
}

async function openTiff(bytes) {
  const buffer = bytes.buffer, pages = UTIF.decode(buffer).filter(p => p.t256 && p.t257);
  if (!pages.length) throw new Error('damaged');
  const page = pages[0];
  UTIF.decodeImage(buffer, page);
  const { width: w, height: h } = page, turn = page.t274?.[0] || 1;
  const flat = await createImageBitmap(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(page)), w, h));
  if (turn === 1) return flat;
  const c = turn > 4 ? canvas(h, w) : canvas(w, h), pen = c.getContext('2d');
  pen.setTransform(...[, , [-1, 0, 0, 1, w, 0], [-1, 0, 0, -1, w, h], [1, 0, 0, -1, 0, h], [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, h, 0], [0, -1, -1, 0, h, w], [0, -1, 1, 0, 0, w]][turn]);
  pen.drawImage(flat, 0, 0);
  return c.transferToImageBitmap();
}

async function open(file, kind) {
  // The browser's own decoder comes first: it applies the photo's rotation and colour profile.
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { if (kind !== 'heic' && kind !== 'tiff') throw new Error('unreadable'); }
  const bytes = new Uint8Array(await file.arrayBuffer());
  try { return await (kind === 'heic' ? openHeic(bytes) : openTiff(bytes)); }
  catch (e) { throw new Error('damaged'); }
}

onmessage = async ({ data: j }) => {
  try {
    if (last.key !== j.key) {
      last.image?.close();
      last = {};
      last = { image: j.bitmap || await open(j.file, j.kind), key: j.key };
    }
    const { image } = last;
    postMessage({ job: j.job, w: image.width, h: image.height, out: await engine.convert(image, image.width, image.height, j.shape, j.fill, j.type, canvas) });
  } catch (e) {
    last = {};
    postMessage({ job: j.job, error: String(e?.message || e) });
  }
};
