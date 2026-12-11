// Luma render engine: one WebGL pass that applies crop/rotation and every
// adjustment. The same class renders the live preview, the preset thumbnails
// and the full-resolution export, each on its own canvas.

export const MASK_DEFAULTS = Object.freeze({
  invert: false, exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  temp: 0, tint: 0, saturation: 0, clarity: 0, dehaze: 0,
});
export const MASK_TYPES = ['sky', 'people'];

export const DEFAULTS = Object.freeze({
  // light
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
  // color
  temp: 0, tint: 0, vibrance: 0, saturation: 0,
  // grading
  shHue: 220, shSat: 0, hiHue: 40, hiSat: 0, balance: 0,
  // effects
  clarity: 0, dehaze: 0, vignette: 0, grain: 0, fade: 0,
  // detail
  sharpen: 0,
  // geometry: crop is a rectangle (0..1) inside the straightened picture
  rot90: 0, flip: false, straighten: 0, aspect: 'free', crop: Object.freeze({ x: 0, y: 0, w: 1, h: 1 }),
  // local adjustments: null or an object like MASK_DEFAULTS
  masks: Object.freeze({ sky: null, people: null }),
});

export const freshParams = () => JSON.parse(JSON.stringify(DEFAULTS));

const VERT = `
attribute vec2 aPos;
varying vec2 vUV;
void main() {
  vUV = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); // (0,0) = top-left
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uImg;
uniform sampler2D uBlur;
uniform mat3 uXform;
uniform vec2 uTexel;
uniform float uAspect;
uniform float uBypass;

uniform sampler2D uMask;
uniform float uExposure, uContrast, uHighlights, uShadows, uWhites, uBlacks;
uniform float uTemp, uTint;
// per mask (0 = sky in R, 1 = people in G):
// A = exposure, contrast, highlights, shadows ; B = temp, tint, saturation, clarity
// C = dehaze, invert, enabled, -
uniform vec4 uMA0, uMB0, uMC0, uMA1, uMB1, uMC1;
uniform float uShowMask;
uniform vec4 uWin; // visible part of the output (zoomed preview)
uniform float uVibrance, uSaturation;
uniform vec3 uShTint, uHiTint;
uniform float uBalance;
uniform float uClarity, uDehaze, uVignette, uGrain, uFade, uSharpen;

const vec3 LW = vec3(0.2126, 0.7152, 0.0722);

vec3 wbMul(float t, float ti) {
  vec3 wb = vec3(1.0 + 0.35 * t, 1.0 - 0.25 * ti, 1.0 - 0.45 * t);
  return wb / dot(wb, LW);
}

vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 toGam(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }

float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}

void main() {
  vec2 ouv = uWin.xy + vUV * uWin.zw;
  vec2 suv = (uXform * vec3(ouv, 1.0)).xy;
  if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec3 c = texture2D(uImg, suv).rgb;
  if (uBypass > 0.5) { gl_FragColor = vec4(c, 1.0); return; }

  // Sharpen: unsharp mask from the 4 neighbours of the source pixel.
  if (uSharpen > 0.0) {
    vec3 n = texture2D(uImg, suv + vec2(uTexel.x, 0.0)).rgb
           + texture2D(uImg, suv - vec2(uTexel.x, 0.0)).rgb
           + texture2D(uImg, suv + vec2(0.0, uTexel.y)).rgb
           + texture2D(uImg, suv - vec2(0.0, uTexel.y)).rgb;
    c += (c - n * 0.25) * uSharpen * 1.6;
  }

  vec3 b = texture2D(uBlur, suv).rgb; // low-frequency copy for local ops

  // Local (masked) adjustments add on top of the global sliders.
  vec2 mk = texture2D(uMask, suv).rg;
  float w0 = mix(mk.r, 1.0 - mk.r, uMC0.y) * uMC0.z;
  float w1 = mix(mk.g, 1.0 - mk.g, uMC1.y) * uMC1.z;
  vec4 pA = vec4(uExposure, uContrast, uHighlights, uShadows) + uMA0 * w0 + uMA1 * w1;
  vec4 pB = vec4(uTemp, uTint, uSaturation, uClarity) + uMB0 * w0 + uMB1 * w1;
  float pDehaze = uDehaze + uMC0.x * w0 + uMC1.x * w1;

  // White balance and exposure in linear light.
  vec3 wbm = wbMul(pB.x, pB.y) * exp2(pA.x);
  vec3 lin = toLin(c) * wbm;
  vec3 linB = toLin(b) * wbm;

  // Dehaze: remove a veil estimated from the local minimum channel.
  if (pDehaze != 0.0) {
    float veil = min(min(linB.r, linB.g), linB.b);
    float k = clamp(pDehaze, -1.0, 1.0) * 0.85;
    lin = (lin - veil * k) / max(1.0 - veil * k, 0.15);
    linB = (linB - veil * k) / max(1.0 - veil * k, 0.15);
  }

  c = toGam(lin);
  float Lb = clamp(dot(toGam(linB), LW), 0.0, 1.0);

  // Whites / blacks: move the end points.
  float bp = -uBlacks * 0.12;
  float wp = 1.0 - uWhites * 0.25;
  c = (c - bp) / max(wp - bp, 0.05);

  // Highlights / shadows on luminance, masked by local brightness.
  float L = max(dot(c, LW), 1e-4);
  float shW = 1.0 - smoothstep(0.05, 0.65, Lb);
  float hiW = smoothstep(0.35, 0.95, Lb);
  float L2 = clamp(L, 0.0, 1.0);
  L2 = pow(L2, exp2(-pA.w * shW * 1.1));
  L2 = 1.0 - pow(1.0 - L2, exp2(pA.z * hiW * 1.1));
  L2 += max(L - 1.0, 0.0) * (1.0 + clamp(pA.z, -1.0, 0.0)); // keep overs, tame on recovery
  c *= L2 / L;

  // Clarity: local contrast boost, strongest in the midtones.
  if (pB.w != 0.0) {
    float Lc = dot(c, LW);
    float mid = 1.0 - pow(abs(Lc * 2.0 - 1.0), 2.0);
    c += (Lc - Lb) * pB.w * 1.4 * mid;
  }

  // Contrast: smooth S-curve around mid grey, per channel.
  c += clamp(pA.y, -1.0, 1.5) * 2.0 * c * (1.0 - c) * (2.0 * c - 1.0);

  // Saturation and vibrance.
  float g = dot(c, LW);
  float mx = max(max(c.r, c.g), c.b);
  float mn = min(min(c.r, c.g), c.b);
  float sat = mx - mn;
  float vib = uVibrance * (1.0 - smoothstep(0.0, 0.7, sat));
  c = mix(vec3(g), c, max(0.0, 1.0 + pB.z + vib));

  // Split toning (color grading) for shadows and highlights.
  float gl = clamp(dot(c, LW), 0.0, 1.0);
  float pivot = 0.5 + uBalance * 0.35;
  float wS = 1.0 - smoothstep(0.0, pivot + 0.15, gl);
  float wH = smoothstep(pivot - 0.15, 1.0, gl);
  c += uShTint * wS * 0.35 + uHiTint * wH * 0.35;

  // Fade: lift the black point and soften the toe.
  c = c * (1.0 - uFade * 0.25) + uFade * 0.12;

  // Vignette, measured in an aspect-correct ellipse.
  if (uVignette != 0.0) {
    vec2 d = (ouv - 0.5) * vec2(uAspect, 1.0) / max(uAspect, 1.0) * 2.0;
    float r = length(d);
    float v = smoothstep(0.45, 1.35, r);
    c *= 1.0 + uVignette * v * (uVignette < 0.0 ? 0.9 : 0.6);
    if (uVignette > 0.0) c = mix(c, vec3(1.0), uVignette * v * 0.35);
  }

  // Film grain, sized relative to the picture so preview matches export.
  if (uGrain > 0.0) {
    vec2 gp = floor(ouv * vec2(uAspect, 1.0) * 900.0);
    float n = hash(gp) + hash(gp + 17.3) - 1.0;
    c += n * uGrain * 0.12;
  }

  c = clamp(c, 0.0, 1.0);
  if (uShowMask > -0.5) {
    float wm = uShowMask < 0.5 ? w0 / max(uMC0.z, 1e-3) : w1 / max(uMC1.z, 1e-3);
    c = mix(c, vec3(1.0, 0.18, 0.22), wm * 0.55);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

function hueToRgb(h) {
  const k = (n) => (n + h / 30) % 12;
  const f = (n) => 0.5 - 0.5 * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}

function tint(hue, amount) {
  const [r, g, b] = hueToRgb(hue);
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [(r - l) * amount, (g - l) * amount, (b - l) * amount];
}

// 2x3 affine matrices: [a, b, c, d, e, f] => x' = ax + by + c ; y' = dx + ey + f
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[3], m[0] * n[1] + m[1] * n[4], m[0] * n[2] + m[1] * n[5] + m[2],
  m[3] * n[0] + m[4] * n[3], m[3] * n[1] + m[4] * n[4], m[3] * n[2] + m[4] * n[5] + m[5],
];

export const ASPECTS = { free: null, orig: 'orig', '1:1': 1, '4:5': 4 / 5, '3:4': 3 / 4, '9:16': 9 / 16, '16:9': 16 / 9, '3:2': 3 / 2 };

// The "view" is the picture after rot90 / flip / straighten, trimmed to the
// largest upright rectangle with the picture's own aspect. Sizes are in
// source pixels; W x H is the picture after rot90.
export function viewGeometry(p, srcW, srcH) {
  const odd = p.rot90 % 2 === 1;
  const W = odd ? srcH : srcW;
  const H = odd ? srcW : srcH;
  const a = W / H;
  const th = (-p.straighten * Math.PI) / 180;
  const cs = Math.abs(Math.cos(th));
  const sn = Math.abs(Math.sin(th));
  const vh = Math.min(W / (cs * a + sn), H / (sn * a + cs));
  return { W, H, th, vw: vh * a, vh, va: a };
}

// Aspect ratio (w/h in pixels) that a preset asks for, or null for free.
export function aspectValue(p, srcW, srcH) {
  const v = ASPECTS[p.aspect];
  if (v === 'orig') return viewGeometry(p, srcW, srcH).va;
  return v ?? null;
}

// Largest crop of the given pixel aspect, centred on (cx, cy) where possible.
export function fitCrop(ratio, va, cx = 0.5, cy = 0.5) {
  let w = 1;
  let h = va / ratio; // normalized: (w * va) / h = ratio
  if (h > 1) { w = 1 / h; h = 1; }
  const x = Math.min(1 - w, Math.max(0, cx - w / 2));
  const y = Math.min(1 - h, Math.max(0, cy - h / 2));
  return { x, y, w, h };
}

const FULL = { x: 0, y: 0, w: 1, h: 1 };

function buildXform(p, srcW, srcH, full) {
  // maps output uv (0..1 over the whole cropped picture) to source uv
  const g = viewGeometry(p, srcW, srcH);
  const cr = full ? FULL : p.crop;
  const cos = Math.cos(g.th);
  const sin = Math.sin(g.th);
  let m = [cr.w, 0, cr.x, 0, cr.h, cr.y];
  m = mul([g.vw, 0, -g.vw / 2, 0, g.vh, -g.vh / 2], m);
  m = mul([cos, -sin, 0, sin, cos, 0], m);
  m = mul([1 / g.W, 0, 0.5, 0, 1 / g.H, 0.5], m);
  if (p.flip) m = mul([-1, 0, 1, 0, 1, 0], m);
  const rots = [
    [1, 0, 0, 0, 1, 0],
    [0, 1, 0, -1, 0, 1],
    [-1, 0, 1, 0, -1, 1],
    [0, -1, 1, 1, 0, 0],
  ];
  m = mul(rots[p.rot90 % 4], m);
  const w = g.vw * cr.w;
  const h = g.vh * cr.h;
  // column-major mat3 for GLSL
  return { mat: new Float32Array([m[0], m[3], 0, m[1], m[4], 0, m[2], m[5], 1]), w, h, a: w / h };
}

export class Renderer {
  constructor(canvas, { preserve = false } = {}) {
    this.canvas = canvas;
    const opts = { premultipliedAlpha: false, preserveDrawingBuffer: preserve, antialias: false };
    let gl = canvas.getContext('webgl2', opts);
    this.isGL2 = !!gl;
    if (!gl) gl = canvas.getContext('webgl', opts);
    if (!gl) throw new Error('WebGL לא נתמך במכשיר הזה');
    this.gl = gl;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);

    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.prog = prog;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(prog, i).name;
      this.u[name] = gl.getUniformLocation(prog, name);
    }
    gl.uniform1i(this.u.uImg, 0);
    gl.uniform1i(this.u.uBlur, 1);
    gl.uniform1i(this.u.uMask, 2);
    this.texImg = gl.createTexture();
    this.texBlur = gl.createTexture();
  }

  _upload(tex, unit, source, mip) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const useMip = mip && this.isGL2;
    if (useMip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, useMip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setImage(image, blur) {
    this.srcW = image.width;
    this.srcH = image.height;
    this._upload(this.texImg, 0, image, true);
    this._upload(this.texBlur, 1, blur, false);
    this.setMask(null);
  }

  // mask: { w, h, data: Uint8Array RGBA } with sky in R and people in G
  setMask(mask) {
    const gl = this.gl;
    if (!this.texMask) this.texMask = gl.createTexture();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texMask);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (mask) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, mask.w, mask.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, mask.data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  // Output size in source pixels (full = ignore the crop rectangle).
  outputSize(p, full = false) {
    const x = buildXform(p, this.srcW, this.srcH, full);
    return { w: x.w, h: x.h, a: x.a };
  }

  render(p, w, h, { bypass = false, full = false, showMask = -1, win = null } = {}) {
    const gl = this.gl;
    const c = this.canvas;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    const xf = buildXform(p, this.srcW, this.srcH, full);
    const U = this.u;
    gl.uniformMatrix3fv(U.uXform, false, xf.mat);
    gl.uniform2f(U.uTexel, 1 / this.srcW, 1 / this.srcH);
    gl.uniform1f(U.uAspect, xf.a);
    gl.uniform1f(U.uBypass, bypass ? 1 : 0);
    gl.uniform1f(U.uShowMask, showMask);
    const wv = win || { x: 0, y: 0, w: 1, h: 1 };
    gl.uniform4f(U.uWin, wv.x, wv.y, wv.w, wv.h);

    MASK_TYPES.forEach((type, i) => {
      const m = p.masks?.[type];
      const q = m || MASK_DEFAULTS;
      gl.uniform4f(U['uMA' + i], q.exposure, q.contrast / 100, q.highlights / 100, q.shadows / 100);
      gl.uniform4f(U['uMB' + i], q.temp / 100, q.tint / 100, q.saturation / 100, q.clarity / 100);
      gl.uniform4f(U['uMC' + i], q.dehaze / 100, q.invert ? 1 : 0, m ? 1 : 0, 0);
    });

    gl.uniform1f(U.uExposure, p.exposure);
    gl.uniform1f(U.uContrast, p.contrast / 100);
    gl.uniform1f(U.uHighlights, p.highlights / 100);
    gl.uniform1f(U.uShadows, p.shadows / 100);
    gl.uniform1f(U.uWhites, p.whites / 100);
    gl.uniform1f(U.uBlacks, p.blacks / 100);

    gl.uniform1f(U.uTemp, p.temp / 100);
    gl.uniform1f(U.uTint, p.tint / 100);
    gl.uniform1f(U.uVibrance, p.vibrance / 100);
    gl.uniform1f(U.uSaturation, p.saturation / 100);

    gl.uniform3fv(U.uShTint, tint(p.shHue, p.shSat / 100));
    gl.uniform3fv(U.uHiTint, tint(p.hiHue, p.hiSat / 100));
    gl.uniform1f(U.uBalance, p.balance / 100);

    gl.uniform1f(U.uClarity, p.clarity / 100);
    gl.uniform1f(U.uDehaze, p.dehaze / 100);
    gl.uniform1f(U.uVignette, p.vignette / 100);
    gl.uniform1f(U.uGrain, p.grain / 100);
    gl.uniform1f(U.uFade, p.fade / 100);
    gl.uniform1f(U.uSharpen, p.sharpen / 100);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    const ext = this.gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
}

// Low-frequency copy of the picture used by clarity, dehaze and the
// highlight/shadow masks. Fixed size, so preview and export look the same.
export function makeBlur(image) {
  const long = 160;
  const s = long / Math.max(image.width, image.height);
  const w = Math.max(8, Math.round(image.width * s));
  const h = Math.max(8, Math.round(image.height * s));
  const pad = 12;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const tmp = document.createElement('canvas');
  tmp.width = w + pad * 2;
  tmp.height = h + pad * 2;
  const t = tmp.getContext('2d');
  t.imageSmoothingQuality = 'high';
  // stretch edges into the padding so the blur does not darken the borders
  t.drawImage(image, 0, 0, tmp.width, tmp.height);
  t.drawImage(image, pad, pad, w, h);
  if ('filter' in ctx) ctx.filter = 'blur(4px)';
  ctx.drawImage(tmp, -pad, -pad);
  return c;
}
