import { DEFAULTS, ASPECTS, Renderer, makeBlur, clampCenter } from './engine.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const stage = $('#stage');
const wrap = $('#canvasWrap');
const view = $('#view');
const panel = $('#panel');
const tabsEl = $('#tabs');

const GEO_KEYS = ['rot90', 'flip', 'straighten', 'aspect', 'zoom', 'cx', 'cy'];

// ---------- slider definitions ----------
const S = (key, name, min, max, opts = {}) => ({ key, name, min, max, step: 1, ...opts });
const HUE_TRACK = 'linear-gradient(to right,#f44,#fb3,#ee4,#4d4,#4dd,#48f,#a4f,#f4c,#f44)';
const TABS = [
  { id: 'presets', name: 'פילטרים', icon: '<circle cx="9" cy="10" r="5"/><circle cx="15" cy="10" r="5"/><circle cx="12" cy="15" r="5"/>' },
  {
    id: 'light', name: 'אור', icon: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
    groups: [[null, [
      S('exposure', 'חשיפה', -4, 4, { step: 0.01, fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(2) }),
      S('contrast', 'ניגודיות', -100, 100),
      S('highlights', 'בהירים', -100, 100),
      S('shadows', 'צללים', -100, 100),
      S('whites', 'לבנים', -100, 100),
      S('blacks', 'שחורים', -100, 100),
    ]]],
  },
  {
    id: 'color', name: 'צבע', icon: '<path d="M12 3c4 5 6 8 6 11a6 6 0 01-12 0c0-3 2-6 6-11z"/>',
    groups: [
      ['איזון לבן', [
        S('temp', 'טמפרטורה', -100, 100, { track: 'linear-gradient(to right,#3b7bff,#d8d8d8,#ffbb33)' }),
        S('tint', 'גוון', -100, 100, { track: 'linear-gradient(to right,#3fbf4f,#d8d8d8,#e04ed8)' }),
      ]],
      ['נוכחות', [
        S('vibrance', 'חיוניות', -100, 100),
        S('saturation', 'רוויה', -100, 100),
      ]],
    ],
  },
  {
    id: 'grade', name: 'גרייד', icon: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" class="fill"/>',
    groups: [
      ['צללים', [
        S('shHue', 'גוון', 0, 360, { track: HUE_TRACK, neutral: true, fmt: (v) => v + '°' }),
        S('shSat', 'עוצמה', 0, 100),
      ]],
      ['בהירים', [
        S('hiHue', 'גוון', 0, 360, { track: HUE_TRACK, neutral: true, fmt: (v) => v + '°' }),
        S('hiSat', 'עוצמה', 0, 100),
      ]],
      [null, [S('balance', 'איזון', -100, 100)]],
    ],
  },
  {
    id: 'effects', name: 'אפקטים', icon: '<path d="M12 3l2.2 5.6L20 9l-4.5 3.8L17 19l-5-3.2L7 19l1.5-6.2L4 9l5.8-.4z"/>',
    groups: [[null, [
      S('clarity', 'בהירות מקומית', -100, 100),
      S('dehaze', 'הסרת אובך', -100, 100),
      S('vignette', 'וינייט', -100, 100),
      S('fade', 'דהייה', 0, 100),
      S('grain', 'גרעיניות', 0, 100),
    ]]],
  },
  {
    id: 'detail', name: 'פרטים', icon: '<path d="M4 20L20 4"/><path d="M14 4h6v6"/><circle cx="7" cy="7" r="2"/><circle cx="17" cy="17" r="2"/>',
    groups: [[null, [S('sharpen', 'חדות', 0, 100)]]],
  },
  { id: 'crop', name: 'חיתוך', icon: '<path d="M6 2v16h16"/><path d="M2 6h16v16"/>' },
];
const SLIDERS = Object.fromEntries(TABS.flatMap((t) => (t.groups || []).flatMap((g) => g[1])).map((s) => [s.key, s]));

const PRESETS = [
  { name: 'מקור', p: {} },
  { name: 'חי', p: { contrast: 15, vibrance: 30, saturation: 5, clarity: 10 } },
  { name: 'בהיר', p: { exposure: 0.3, shadows: 30, highlights: -25, whites: 10, vibrance: 15, contrast: -5 } },
  { name: 'מדבר', p: { temp: 30, tint: 5, contrast: 15, dehaze: 15, vibrance: 15, hiHue: 32, hiSat: 25, clarity: 10 } },
  { name: 'שקיעה', p: { temp: 35, tint: 15, vibrance: 20, hiHue: 22, hiSat: 35, shHue: 280, shSat: 20, highlights: -15 } },
  { name: 'קולנועי', p: { contrast: 20, saturation: -10, highlights: -20, shHue: 195, shSat: 35, hiHue: 35, hiSat: 30, fade: 15, vignette: -25 } },
  { name: 'פילם', p: { fade: 40, contrast: -15, saturation: -15, grain: 25, temp: 8, hiHue: 45, hiSat: 15 } },
  { name: 'קר', p: { temp: -25, tint: 5, contrast: 10, saturation: -5 } },
  { name: 'דרמטי', p: { clarity: 45, dehaze: 20, contrast: 25, highlights: -40, shadows: 30, saturation: -15, vignette: -35 } },
  { name: 'שחור לבן', p: { saturation: -100, contrast: 25, clarity: 15 } },
  { name: 'ש״ל רך', p: { saturation: -100, fade: 30, contrast: -10, grain: 20, shadows: 15 } },
];

// ---------- state ----------
let params = { ...DEFAULTS };
let history = [];
let hIndex = -1;
let activeTab = 'presets';
let activePreset = 0;
let renderer = null;
let source = null; // { file, name, full: ImageBitmap, preview: ImageBitmap, blur }
let comparing = false;
let pending = false;

try {
  renderer = new Renderer(view);
} catch (e) {
  toast('המכשיר לא תומך ב‑WebGL');
  console.error(e);
}

// ---------- rendering ----------
function scheduleRender() {
  if (pending || !source) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    draw();
  });
}

function draw() {
  const r = stage.getBoundingClientRect();
  const { a } = renderer.outputSize(params);
  const pad = 16;
  const availW = r.width - pad * 2;
  const availH = r.height - pad * 2;
  let cssW = Math.min(availW, availH * a);
  let cssH = cssW / a;
  cssW = Math.max(1, Math.floor(cssW));
  cssH = Math.max(1, Math.floor(cssH));
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const w = Math.min(Math.round(cssW * dpr), renderer.maxTex);
  const h = Math.min(Math.round(cssH * dpr), renderer.maxTex);
  view.style.width = cssW + 'px';
  view.style.height = cssH + 'px';
  renderer.render(params, w, h, { bypass: comparing });
}

new ResizeObserver(scheduleRender).observe(stage);

// ---------- history ----------
function snapshot() { return JSON.stringify({ params, activePreset }); }

function commit() {
  const snap = snapshot();
  if (history[hIndex] === snap) return;
  history = history.slice(0, hIndex + 1);
  history.push(snap);
  if (history.length > 80) history.shift();
  hIndex = history.length - 1;
  updateHistoryButtons();
  markTabs();
}

function restore(i) {
  hIndex = i;
  const s = JSON.parse(history[i]);
  params = s.params;
  activePreset = s.activePreset;
  updateHistoryButtons();
  renderPanel();
  markTabs();
  scheduleRender();
}

function updateHistoryButtons() {
  $('#btnUndo').disabled = hIndex <= 0;
  $('#btnRedo').disabled = hIndex >= history.length - 1;
}

$('#btnUndo').onclick = () => hIndex > 0 && restore(hIndex - 1);
$('#btnRedo').onclick = () => hIndex < history.length - 1 && restore(hIndex + 1);

// ---------- loading ----------
const fileInput = $('#file');
$('#btnOpen').onclick = () => fileInput.click();
$('#btnOpenBig').onclick = () => fileInput.click();
fileInput.onchange = () => {
  const f = fileInput.files[0];
  fileInput.value = '';
  if (f) loadFile(f);
};

async function loadFile(file) {
  if (!renderer) return;
  let full;
  try {
    full = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    toast('לא הצלחתי לפתוח את הקובץ הזה');
    return;
  }
  const previewMax = Math.min(2048, renderer.maxTex);
  const preview = await fitBitmap(full, previewMax);
  const blur = makeBlur(preview);
  renderer.setImage(preview, blur);
  if (source) source.full.close?.();
  source = { file, name: file.name.replace(/\.[^.]+$/, '') || 'photo', full, preview, blur };

  params = { ...DEFAULTS };
  activePreset = 0;
  history = [];
  hIndex = -1;
  commit();
  app.classList.remove('empty');
  renderPanel();
  renderTabs();
  scheduleRender();
}

async function fitBitmap(bmp, max) {
  const s = max / Math.max(bmp.width, bmp.height);
  if (s >= 1) return bmp;
  const w = Math.round(bmp.width * s);
  const h = Math.round(bmp.height * s);
  try {
    return await createImageBitmap(bmp, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  } catch {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    return createImageBitmap(c);
  }
}

// ---------- tabs ----------
function renderTabs() {
  tabsEl.innerHTML = '';
  for (const t of TABS) {
    const b = document.createElement('button');
    b.className = 'tab' + (t.id === activeTab ? ' active' : '');
    b.dataset.id = t.id;
    b.innerHTML = `<svg viewBox="0 0 24 24">${t.icon}</svg><span>${t.name}</span><i class="dot"></i>`;
    b.onclick = () => {
      activeTab = t.id;
      renderTabs();
      renderPanel();
    };
    tabsEl.appendChild(b);
  }
  markTabs();
}

function markTabs() {
  for (const b of tabsEl.children) {
    const t = TABS.find((x) => x.id === b.dataset.id);
    let edited = false;
    if (t.groups) edited = t.groups.some((g) => g[1].some((s) => isChanged(s.key)));
    else if (t.id === 'crop') edited = GEO_KEYS.some((k) => params[k] !== DEFAULTS[k]);
    else if (t.id === 'presets') edited = activePreset > 0;
    b.classList.toggle('edited', edited);
  }
}

function isChanged(key) {
  const s = SLIDERS[key];
  if (s?.neutral) return false;
  return params[key] !== DEFAULTS[key];
}

// ---------- panel ----------
function renderPanel() {
  panel.innerHTML = '';
  stage.classList.toggle('cropping', activeTab === 'crop');
  if (!source) return;
  const tab = TABS.find((t) => t.id === activeTab);
  if (tab.id === 'presets') return renderPresets();
  if (tab.id === 'crop') return renderCrop();
  for (const [title, sliders] of tab.groups) {
    if (title) {
      const h = document.createElement('h3');
      h.textContent = title;
      panel.appendChild(h);
    }
    for (const s of sliders) panel.appendChild(makeSlider(s));
  }
  panel.scrollTop = 0;
}

function fmt(s, v) {
  if (s.fmt) return s.fmt(v);
  return (v > 0 && s.min < 0 ? '+' : '') + Math.round(v);
}

function paintTrack(input, s, v) {
  if (s.track) {
    input.style.setProperty('--track', s.track);
    return;
  }
  const pos = ((v - s.min) / (s.max - s.min)) * 100;
  const zero = ((Math.max(s.min, 0) - s.min) / (s.max - s.min)) * 100;
  const a = Math.min(pos, zero);
  const b = Math.max(pos, zero);
  input.style.setProperty('--fill',
    `linear-gradient(to right, transparent ${a}%, var(--accent) ${a}%, var(--accent) ${b}%, transparent ${b}%)`);
}

function makeSlider(s) {
  const el = document.createElement('div');
  el.className = 'slider';
  el.innerHTML = `<div class="slider-head"><span class="name">${s.name}</span><span class="val"></span></div>
    <input type="range" dir="ltr" min="${s.min}" max="${s.max}" step="${s.step}">`;
  const input = el.querySelector('input');
  const val = el.querySelector('.val');
  const sync = () => {
    const v = params[s.key];
    input.value = v;
    val.textContent = fmt(s, v);
    el.classList.toggle('changed', isChanged(s.key));
    paintTrack(input, s, v);
  };
  sync();
  input.addEventListener('input', () => {
    params[s.key] = parseFloat(input.value);
    sync();
    scheduleRender();
  });
  input.addEventListener('change', commit);
  // double-tap the label to reset
  let last = 0;
  el.querySelector('.slider-head').addEventListener('pointerup', () => {
    const now = Date.now();
    if (now - last < 350) {
      params[s.key] = DEFAULTS[s.key];
      sync();
      scheduleRender();
      commit();
    }
    last = now;
  });
  return el;
}

// ---------- presets ----------
let thumbRenderer = null;
let thumbSrc = null;

async function renderPresets() {
  const row = document.createElement('div');
  row.className = 'presets';
  panel.appendChild(row);
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = 'בחר פילטר ואז כוונן באור ובצבע. הקשה כפולה על שם של סליידר מאפסת אותו.';
  panel.appendChild(hint);

  const canvases = [];
  PRESETS.forEach((pr, i) => {
    const b = document.createElement('button');
    b.className = 'preset' + (i === activePreset ? ' active' : '');
    const c = document.createElement('canvas');
    c.width = c.height = 156;
    b.append(c);
    const label = document.createElement('span');
    label.textContent = pr.name;
    b.append(label);
    b.onclick = () => applyPreset(i, row);
    row.appendChild(b);
    canvases.push(c);
  });
  row.children[activePreset]?.scrollIntoView({ inline: 'center', block: 'nearest' });

  try {
    if (!thumbRenderer) thumbRenderer = new Renderer(document.createElement('canvas'), { preserve: true });
    if (thumbSrc !== source) {
      const small = await fitBitmap(source.preview, 320);
      thumbRenderer.setImage(small, source.blur);
      thumbSrc = source;
    }
    PRESETS.forEach((pr, i) => {
      const p = { ...DEFAULTS, ...pr.p, aspect: '1:1' };
      thumbRenderer.render(p, 156, 156);
      canvases[i].getContext('2d').drawImage(thumbRenderer.canvas, 0, 0);
    });
  } catch (e) {
    console.warn('thumbnails', e);
  }
}

function applyPreset(i, row) {
  const geo = Object.fromEntries(GEO_KEYS.map((k) => [k, params[k]]));
  params = { ...DEFAULTS, ...PRESETS[i].p, ...geo };
  activePreset = i;
  [...row.children].forEach((b, j) => b.classList.toggle('active', j === i));
  scheduleRender();
  commit();
}

// ---------- crop ----------
const ICON_ROT = '<svg viewBox="0 0 24 24"><path d="M4 4v6h6"/><path d="M5 10a8 8 0 112 7"/></svg>';
const ICON_FLIP = '<svg viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M8 7L3 12l5 5z"/><path d="M16 7l5 5-5 5z"/></svg>';
const ASPECT_LABEL = { orig: 'מקורי' };

function renderCrop() {
  const chips = document.createElement('div');
  chips.className = 'chips';
  for (const k of Object.keys(ASPECTS)) {
    const c = document.createElement('button');
    c.className = 'chip' + (params.aspect === k ? ' active' : '');
    c.textContent = ASPECT_LABEL[k] || k;
    c.onclick = () => {
      params.aspect = k;
      params.zoom = 1;
      params.cx = params.cy = 0.5;
      geoChanged();
      renderPanel();
    };
    chips.appendChild(c);
  }
  panel.appendChild(chips);

  const row = document.createElement('div');
  row.className = 'chip-row';
  const rot = document.createElement('button');
  rot.className = 'chip';
  rot.innerHTML = ICON_ROT + ' סובב';
  rot.onclick = () => { params.rot90 = (params.rot90 + 3) % 4; params.cx = params.cy = 0.5; geoChanged(); };
  const flip = document.createElement('button');
  flip.className = 'chip';
  flip.innerHTML = ICON_FLIP + ' הפוך';
  flip.onclick = () => { params.flip = !params.flip; params.cx = 1 - params.cx; geoChanged(); };
  const reset = document.createElement('button');
  reset.className = 'chip';
  reset.textContent = 'אפס';
  reset.onclick = () => { for (const k of GEO_KEYS) params[k] = DEFAULTS[k]; geoChanged(); renderPanel(); };
  row.append(rot, flip, reset);
  panel.appendChild(row);

  panel.appendChild(makeGeoSlider(S('straighten', 'יישור', -45, 45, { step: 0.1, fmt: (v) => v.toFixed(1) + '°' })));
  panel.appendChild(makeGeoSlider(S('zoom', 'זום', 1, 4, { step: 0.01, fmt: (v) => v.toFixed(2) + '×' })));
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = 'גרור את התמונה כדי למקם, צבוט כדי להתקרב.';
  panel.appendChild(hint);
}

function makeGeoSlider(s) {
  SLIDERS[s.key] = s;
  const el = makeSlider(s);
  el.querySelector('input').addEventListener('input', () => {
    Object.assign(params, clampCenter(params, source.preview.width, source.preview.height));
  });
  return el;
}

function geoChanged() {
  Object.assign(params, clampCenter(params, source.preview.width, source.preview.height));
  scheduleRender();
  commit();
}

// ---------- stage gestures: compare (hold) / pan + pinch in crop ----------
const pointers = new Map();
let pinchStart = null;

function setCompare(on) {
  if (comparing === on) return;
  comparing = on;
  stage.classList.toggle('comparing', on);
  scheduleRender();
}

stage.addEventListener('pointerdown', (e) => {
  if (!source || !wrap.contains(e.target)) return;
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activeTab !== 'crop') { setCompare(true); return; }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchStart = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: params.zoom };
  }
});

stage.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev || activeTab !== 'crop') return;
  const cur = { x: e.clientX, y: e.clientY };
  pointers.set(e.pointerId, cur);
  const W = source.preview.width;
  const H = source.preview.height;
  if (pointers.size >= 2 && pinchStart) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    params.zoom = Math.min(4, Math.max(1, (pinchStart.zoom * d) / pinchStart.d));
  } else if (pointers.size === 1) {
    // move the crop opposite to the finger, in rotated-source space
    const rect = view.getBoundingClientRect();
    const { w, h } = renderer.outputSize(params);
    const dx = ((cur.x - prev.x) / rect.width) * w;
    const dy = ((cur.y - prev.y) / rect.height) * h;
    const th = (-params.straighten * Math.PI) / 180;
    const rx = Math.cos(th) * dx - Math.sin(th) * dy;
    const ry = Math.sin(th) * dx + Math.cos(th) * dy;
    const odd = params.rot90 % 2 === 1;
    params.cx -= rx / (odd ? H : W);
    params.cy -= ry / (odd ? W : H);
  }
  Object.assign(params, clampCenter(params, W, H));
  scheduleRender();
});

function endPointer(e) {
  if (!pointers.delete(e.pointerId)) return;
  if (pointers.size < 2) pinchStart = null;
  if (activeTab !== 'crop') setCompare(false);
  else if (pointers.size === 0) {
    if (activeTab === 'crop') renderPanel();
    commit();
  }
}
stage.addEventListener('pointerup', endPointer);
stage.addEventListener('pointercancel', endPointer);

const cmp = $('#btnCompare');
cmp.addEventListener('pointerdown', () => setCompare(true));
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => cmp.addEventListener(ev, () => setCompare(false)));

// ---------- export ----------
const sheet = $('#sheet');
const quality = $('#quality');
const EXPORT_MAX = 6144;

function exportSize() {
  const full = source.full;
  const s = Math.min(1, Math.min(EXPORT_MAX, renderer.maxTex) / Math.max(full.width, full.height));
  const fw = Math.round(full.width * s);
  const fh = Math.round(full.height * s);
  const k = fw / source.preview.width;
  const { w, h } = renderer.outputSize(params);
  return { fw, fh, w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

$('#btnSave').onclick = () => {
  if (!source) return;
  const { w, h } = exportSize();
  $('#sheetInfo').textContent = `JPEG · ${w}×${h} פיקסלים · ${((w * h) / 1e6).toFixed(1)}MP`;
  sheet.hidden = false;
};
$('#btnCloseSheet').onclick = () => (sheet.hidden = true);
sheet.addEventListener('click', (e) => e.target === sheet && (sheet.hidden = true));
quality.oninput = () => ($('#qualityVal').textContent = quality.value);

async function renderExport() {
  const { fw, fh, w, h } = exportSize();
  const canvas = document.createElement('canvas');
  const r = new Renderer(canvas, { preserve: true });
  try {
    const img = await fitBitmap(source.full, Math.max(fw, fh));
    r.setImage(img, source.blur);
    r.render(params, w, h);
    return await new Promise((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/jpeg', quality.value / 100));
  } finally {
    r.dispose();
  }
}

function fileName() {
  return `${source.name}_luma.jpg`;
}

$('#btnDownload').onclick = async () => {
  sheet.hidden = true;
  toast('שומר…');
  try {
    const blob = await renderExport();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('נשמר בתיקיית ההורדות');
  } catch (e) {
    console.error(e);
    toast('השמירה נכשלה');
  }
};

$('#btnShare').onclick = async () => {
  sheet.hidden = true;
  try {
    const blob = await renderExport();
    const file = new File([blob], fileName(), { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
    } else {
      toast('השיתוף לא נתמך כאן, השתמש בשמירה');
    }
  } catch (e) {
    if (e.name !== 'AbortError') toast('השיתוף נכשל');
  }
};

// ---------- misc ----------
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
    e.preventDefault();
    (e.shiftKey ? $('#btnRedo') : $('#btnUndo')).click();
  }
});

renderTabs();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// test hook: lets the dev preview load a picture by URL (?src=...)
const qs = new URLSearchParams(location.search).get('src');
if (qs) fetch(qs).then((r) => r.blob()).then((b) => loadFile(new File([b], qs.split('/').pop(), { type: b.type })));
