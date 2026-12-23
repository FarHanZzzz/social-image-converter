/*
  The image maths. No AI, no network, no page code: plain functions, so it runs in the page,
  in a background worker and in the Node tests.

  Nothing here crops, stretches, sharpens or recolours. It resizes the whole image with
  Lanczos resampling and, only when a platform would otherwise crop it, adds space around it.
*/
function makeEngine() {
  // Feed sizes in pixels. Feeds show 4:5 to 1.91:1 without cropping.
  const PLATFORMS = {
    facebook: { name: 'Facebook', portrait: [1080, 1350], square: [1200, 1200], landscape: [1200, 630] },
    instagram: { name: 'Instagram', portrait: [1080, 1350], square: [1080, 1080], landscape: [1080, 566] },
    linkedin: { name: 'LinkedIn', portrait: [1080, 1350], square: [1200, 1200], landscape: [1200, 627] },
  };

  // Works out the finished size, and where the whole image sits inside it.
  function plan(sw, sh, platform, shape) {
    const p = PLATFORMS[platform], r = sw / sh;
    let W, H;
    if (shape !== 'auto') [W, H] = p[shape];
    else if (r <= p.portrait[0] / p.portrait[1]) [W, H] = p.portrait;
    else if (r >= p.landscape[0] / p.landscape[1]) [W, H] = p.landscape;
    else { W = r < 1 ? p.portrait[0] : p.square[0]; H = Math.round(W / r); }
    const own = shape === 'auto' && r > p.portrait[0] / p.portrait[1] && r < p.landscape[0] / p.landscape[1];
    const k = Math.min(W / sw, H / sh);
    const w = own ? W : Math.max(1, Math.min(W, Math.round(sw * k)));
    const h = own ? H : Math.max(1, Math.min(H, Math.round(sh * k)));
    return { W, H, w, h, x: (W - w) >> 1, y: (H - h) >> 1, enlarged: k > 1.001 };
  }

  const sinc = x => x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
  const LANCZOS = { r: 3, f: x => Math.abs(x) < 3 ? sinc(x) * sinc(x / 3) : 0 };
  const SOFT = { r: 2, f: x => (x = Math.abs(x)) < 1 ? 2 / 3 - x * x + x * x * x / 2 : x < 2 ? (2 - x) ** 3 / 6 : 0 };

  // For every finished pixel: which source pixels it reads, and how much of each.
  function weights(from, to, kernel) {
    const scale = from / to, spread = Math.max(scale, 1), reach = kernel.r * spread;
    const span = Math.ceil(reach) * 2 + 1;
    const start = new Int32Array(to), count = new Int32Array(to), w = new Float64Array(to * span);
    for (let i = 0; i < to; i++) {
      const centre = (i + 0.5) * scale;
      const a = Math.max(0, Math.trunc(centre - reach + 0.5));
      const b = Math.min(from, Math.trunc(centre + reach + 0.5));
      let sum = 0;
      for (let s = a; s < b; s++) sum += w[i * span + s - a] = kernel.f((s - centre + 0.5) / spread);
      for (let s = a; s < b; s++) w[i * span + s - a] /= sum;
      start[i] = a; count[i] = b - a;
    }
    return { start, count, w, span };
  }

  /*
    Resizes to dw x dh and returns RGB as floats. read(y, n) hands over n source rows as RGBA bytes.
    Rows are used once and dropped, so memory depends on the finished size, not on the photo's.
  */
  function resize(read, sw, sh, dw, dh, kernel) {
    const X = weights(sw, dw, kernel), Y = weights(sh, dh, kernel);
    const out = new Float32Array(dw * dh * 3), line = new Float64Array(dw * 3), src = new Float64Array(sw * 3);
    let first = 0;
    for (let top = 0; top < sh; top += 128) {
      const n = Math.min(128, sh - top), rgba = read(top, n);
      for (let j = 0; j < n; j++) {
        const y = top + j;
        for (let i = 0, p = j * sw * 4, q = 0; i < sw; i++, p += 4, q += 3) {
          src[q] = rgba[p]; src[q + 1] = rgba[p + 1]; src[q + 2] = rgba[p + 2];
        }
        for (let i = 0; i < dw; i++) {
          let r = 0, g = 0, b = 0, s = X.start[i] * 3;
          for (let k = i * X.span, end = k + X.count[i]; k < end; k++, s += 3) {
            const w = X.w[k]; r += w * src[s]; g += w * src[s + 1]; b += w * src[s + 2];
          }
          line[i * 3] = r; line[i * 3 + 1] = g; line[i * 3 + 2] = b;
        }
        while (first < dh && Y.start[first] + Y.count[first] <= y) first++;
        for (let o = first; o < dh && Y.start[o] <= y; o++) {
          const w = Y.w[o * Y.span + y - Y.start[o]];
          for (let i = 0, t = o * dw * 3; i < dw * 3; i++, t++) out[t] += w * line[i];
        }
      }
    }
    return out;
  }

  // The colour of one edge, or null if that edge is not a single flat colour.
  function flatEdge(rgb, w, h, side) {
    const n = side === 'left' || side === 'right' ? h : w;
    const at = i => 3 * (side === 'left' ? i * w : side === 'right' ? i * w + w - 1 : side === 'top' ? i : (h - 1) * w + i);
    const mid = [0, 1, 2].map(c => Float32Array.from({ length: n }, (_, i) => rgb[at(i) + c]).sort()[n >> 1]);
    let same = 0;
    for (let i = 0; i < n; i++) if ([0, 1, 2].every(c => Math.abs(rgb[at(i) + c] - mid[c]) < 9)) same++;
    return same / n > 0.97 ? mid : null;
  }

  // A soft, blurred copy of the image that covers W x H. It only ever sits behind the image.
  function softCopy(rgb, w, h, W, H) {
    const k = Math.min(w / W, h / H), cw = Math.max(1, Math.round(W * k)), ch = Math.max(1, Math.round(H * k));
    const cx = (w - cw) >> 1, cy = (h - ch) >> 1, big = Math.max(W, H);
    const tw = Math.max(2, Math.round(20 * W / big)), th = Math.max(2, Math.round(20 * H / big));
    const rows = (get, width) => (top, n) => {
      const out = new Uint8ClampedArray(width * n * 4);
      for (let j = 0, q = 0; j < n; j++) for (let i = 0; i < width; i++, q += 4) {
        const p = get(i, top + j); out[q] = p[0][p[1]]; out[q + 1] = p[0][p[1] + 1]; out[q + 2] = p[0][p[1] + 2]; out[q + 3] = 255;
      }
      return out;
    };
    const tiny = resize(rows((i, j) => [rgb, ((cy + j) * w + cx + i) * 3], cw), cw, ch, tw, th, SOFT);
    return resize(rows((i, j) => [tiny, (j * tw + i) * 3], tw), tw, th, W, H, SOFT);
  }

  // Puts the resized image on its finished canvas. fill: 'auto', 'blur' or 'white'.
  function compose(rgb, p, fill) {
    const { W, H, w, h, x, y } = p, out = new Uint8ClampedArray(W * H * 4).fill(255);
    let used = 'none';
    if (w < W || h < H) {
      const sides = w < W, [a, b] = sides ? ['left', 'right'] : ['top', 'bottom'];
      const A = fill === 'auto' && flatEdge(rgb, w, h, a), B = fill === 'auto' && flatEdge(rgb, w, h, b);
      used = fill === 'white' ? 'white' : fill === 'auto' && Math.max(W - w, H - h) <= 6 ? 'edge' : A && B ? 'match' : 'blur';
      const soft = used === 'blur' && softCopy(rgb, w, h, W, H);
      if (used !== 'white') for (let j = 0, q = 0; j < H; j++) for (let i = 0; i < W; i++, q += 4) {
        let from, s = 0;
        if (soft) { from = soft; s = (j * W + i) * 3; }
        else if (used === 'match') from = (sides ? i < x + w / 2 : j < y + h / 2) ? A : B;
        else { from = rgb; s = (Math.min(h - 1, Math.max(0, j - y)) * w + Math.min(w - 1, Math.max(0, i - x))) * 3; }
        out[q] = from[s]; out[q + 1] = from[s + 1]; out[q + 2] = from[s + 2];
      }
    }
    for (let j = 0, s = 0; j < h; j++) for (let i = 0, q = ((y + j) * W + x) * 4; i < w; i++, q += 4, s += 3) {
      out[q] = rgb[s]; out[q + 1] = rgb[s + 1]; out[q + 2] = rgb[s + 2];
    }
    return { pixels: out, used };
  }

  // One image in, one finished picture per platform out. canvas(w, h) makes a canvas.
  async function convert(image, sw, sh, shape, fill, type, canvas) {
    const strip = canvas(sw, Math.min(128, sh)), pen = strip.getContext('2d', { willReadFrequently: true });
    if (!pen) throw new Error('too large');
    pen.imageSmoothingEnabled = false;
    pen.fillStyle = '#fff';
    // See-through parts are laid over white, because feeds have no transparency.
    const read = (top, n) => {
      pen.fillRect(0, 0, sw, n);
      pen.drawImage(image, 0, top, sw, n, 0, 0, sw, n);
      return pen.getImageData(0, 0, sw, n).data;
    };
    const resized = {}, done = {}, out = {};
    for (const id of Object.keys(PLATFORMS)) {
      const p = plan(sw, sh, id, shape), size = p.w + 'x' + p.h, key = size + 'in' + p.W + 'x' + p.H;
      if (!done[key]) {
        const rgb = resized[size] ||= resize(read, sw, sh, p.w, p.h, LANCZOS);
        const { pixels, used } = compose(rgb, p, fill), c = canvas(p.W, p.H);
        c.getContext('2d').putImageData(new ImageData(pixels, p.W, p.H), 0, 0);
        const blob = c.convertToBlob ? await c.convertToBlob({ type, quality: 1 }) : await new Promise(ok => c.toBlob(ok, type, 1));
        done[key] = { ...p, used, blob };
      }
      out[id] = done[key];
    }
    return out;
  }

  return { PLATFORMS, LANCZOS, plan, weights, resize, compose, convert };
}
if (typeof module === 'object') module.exports = makeEngine;
