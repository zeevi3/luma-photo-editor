// On-device sky / people detection. A small SegFormer model (ADE20K classes)
// runs in the browser; its probabilities are refined along the picture's
// edges with a guided filter. Nothing leaves the phone. The model (~4.4 MB)
// is downloaded once and then served from the browser cache.

const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const MODEL = 'Xenova/segformer-b0-finetuned-ade-512-512';
const CLASS = { sky: 2, people: 12 };
const INPUT_LONG = 768;
export const MASK_LONG = 1024;

let modelPromise = null;
let T = null;

function loadModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      T = await import(LIB);
      T.env.allowLocalModels = false;
      return T.AutoModel.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm' });
    })().catch((e) => {
      modelPromise = null;
      throw e;
    });
  }
  return modelPromise;
}

// Returns { w, h, sky: Float32Array, people: Float32Array } in 0..1 at mask size.
export async function detect(image) {
  const model = await loadModel();

  // model input: keep aspect, sides a multiple of 32
  const s = INPUT_LONG / Math.max(image.width, image.height);
  const W = Math.max(32, Math.round((image.width * s) / 32) * 32);
  const H = Math.max(32, Math.round((image.height * s) / 32) * 32);
  const px = pixels(image, W, H);
  const N = W * H;
  const data = new Float32Array(3 * N);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < 3; k++) data[k * N + i] = (px[i * 4 + k] / 255 - mean[k]) / std[k];
  }
  const { logits } = await model({ pixel_values: new T.Tensor('float32', data, [1, 3, H, W]) });
  const [, C, lh, lw] = logits.dims;
  const ld = logits.data;
  const n = lh * lw;
  const sky = new Float32Array(n);
  const people = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let mx = -Infinity;
    for (let k = 0; k < C; k++) mx = Math.max(mx, ld[k * n + i]);
    let sum = 0;
    for (let k = 0; k < C; k++) sum += Math.exp(ld[k * n + i] - mx);
    sky[i] = Math.exp(ld[CLASS.sky * n + i] - mx) / sum;
    people[i] = Math.exp(ld[CLASS.people * n + i] - mx) / sum;
  }

  // refine at mask resolution, guided by the picture itself
  const ms = Math.min(1, MASK_LONG / Math.max(image.width, image.height));
  const mw = Math.round(image.width * ms);
  const mh = Math.round(image.height * ms);
  const gp = pixels(image, mw, mh);
  const guide = new Float32Array(mw * mh);
  for (let i = 0; i < guide.length; i++) {
    guide[i] = (0.299 * gp[i * 4] + 0.587 * gp[i * 4 + 1] + 0.114 * gp[i * 4 + 2]) / 255;
  }
  return {
    w: mw,
    h: mh,
    sky: refine(upsample(sky, lw, lh, mw, mh), guide, mw, mh, 10, 4e-4),
    people: refine(upsample(people, lw, lh, mw, mh), guide, mw, mh, 3, 2e-3),
  };
}

export function hasContent(m, min = 0.004) {
  let s = 0;
  for (let i = 0; i < m.length; i++) s += m[i] > 0.5 ? 1 : 0;
  return s / m.length > min;
}

function pixels(image, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(image, 0, 0, w, h);
  return x.getImageData(0, 0, w, h).data;
}

function upsample(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / dh - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / dw - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      const a = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx;
      const b = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx;
      out[y * dw + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

// separable box mean with radius r (edges clamped)
function box(src, w, h, r) {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / (2 * r + 1);
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function refine(p, I, w, h, r, eps) {
  const n = w * h;
  const Ip = new Float32Array(n);
  const II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = box(I, w, h, r);
  const mp = box(p, w, h, r);
  const mIp = box(Ip, w, h, r);
  const mII = box(II, w, h, r);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = mII[i] - mI[i] * mI[i];
    a[i] = (mIp[i] - mI[i] * mp[i]) / (v + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = box(a, w, h, r);
  const mb = box(b, w, h, r);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // gentle contrast so solid regions reach full strength
    const v = (ma[i] * I[i] + mb[i] - 0.5) * 1.25 + 0.5;
    q[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return q;
}
