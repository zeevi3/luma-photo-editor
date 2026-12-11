import {
  DEFAULTS, MASK_DEFAULTS, MASK_TYPES, ASPECTS, freshParams, aspectValue, fitCrop, viewGeometry, Renderer, makeBlur,
} from './engine.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');
const stage = $('#stage');
const wrap = $('#canvasWrap');
const view = $('#view');
const panel = $('#panel');
const tabsEl = $('#tabs');
const cropBox = $('#cropBox');

export const VERSION = '4';
const GEO_KEYS = ['rot90', 'flip', 'straighten', 'aspect', 'crop'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- slider definitions ----------
const S = (key, name, min, max, opts = {}) => ({ key, name, min, max, step: 1, ...opts });
const HUE_TRACK = 'linear-gradient(to right,#f44,#fb3,#ee4,#4d4,#4dd,#48f,#a4f,#f4c,#f44)';
const TEMP_TRACK = 'linear-gradient(to right,#3b7bff,#d8d8d8,#ffbb33)';
const TINT_TRACK = 'linear-gradient(to right,#3fbf4f,#d8d8d8,#e04ed8)';
const fmtEv = (v) => (v > 0 ? '+' : '') + v.toFixed(2);

const TABS = [
  { id: 'presets', name: 'פילטרים', icon: '<circle cx="9" cy="10" r="5"/><circle cx="15" cy="10" r="5"/><circle cx="12" cy="15" r="5"/>' },
  {
    id: 'light', name: 'אור', icon: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
    groups: [[null, [
      S('exposure', 'חשיפה', -4, 4, { step: 0.01, fmt: fmtEv }),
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
        S('temp', 'טמפרטורה', -100, 100, { track: TEMP_TRACK }),
        S('tint', 'גוון', -100, 100, { track: TINT_TRACK }),
      ]],
      ['נוכחות', [
        S('vibrance', 'חיוניות', -100, 100),
        S('saturation', 'רוויה', -100, 100),
      ]],
    ],
  },
  { id: 'masks', name: 'מסכות', icon: '<circle cx="12" cy="12" r="8"/><path d="M5 9c3 2 11 2 14 0" /><circle cx="12" cy="14.5" r="2.2" class="fill"/>' },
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

const MASK_SLIDERS = [
  S('exposure', 'חשיפה', -2, 2, { step: 0.01, fmt: fmtEv }),
  S('contrast', 'ניגודיות', -100, 100),
  S('highlights', 'בהירים', -100, 100),
  S('shadows', 'צללים', -100, 100),
  S('temp', 'טמפרטורה', -100, 100, { track: TEMP_TRACK }),
  S('tint', 'גוון', -100, 100, { track: TINT_TRACK }),
  S('saturation', 'רוויה', -100, 100),
  S('clarity', 'בהירות מקומית', -100, 100),
  S('dehaze', 'הסרת אובך', -100, 100),
];
const MASK_INFO = {
  sky: { name: 'שמיים', icon: '<path d="M7 17a4 4 0 010-8 5.5 5.5 0 0110.6 1.5A3.3 3.3 0 0117 17z"/>' },
  people: { name: 'אנשים', icon: '<circle cx="12" cy="7" r="3.2"/><path d="M5 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5"/>' },
};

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
let params = freshParams();
let history = [];
let hIndex = -1;
let activeTab = 'presets';
let activePreset = 0;
let renderer = null;
let source = null; // { file, name, full, preview, blur }
let maskData = null; // { w, h, data, found: { sky, people } } once detected
let detecting = null; // promise while the model runs
let selectedMask = null;
let showOverlay = false;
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
  const cropping = activeTab === 'crop';
  const r = stage.getBoundingClientRect();
  const { a } = renderer.outputSize(params, cropping);
  const pad = cropping ? 28 : 16;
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
  const overlay = activeTab === 'masks' && showOverlay && selectedMask ? MASK_TYPES.indexOf(selectedMask) : -1;
  renderer.render(params, w, h, { bypass: comparing, full: cropping, showMask: overlay });
  placeCropBox();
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
  if (selectedMask && !params.masks[selectedMask]) selectedMask = MASK_TYPES.find((t) => params.masks[t]) || null;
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
  maskData = null;
  detecting = null;
  selectedMask = null;
  showOverlay = false;

  params = freshParams();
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
      if (activeTab === 'crop' && t.id !== 'crop') commit();
      activeTab = t.id;
      renderTabs();
      renderPanel();
      scheduleRender();
    };
    tabsEl.appendChild(b);
  }
  markTabs();
}

function markTabs() {
  for (const b of tabsEl.children) {
    const t = TABS.find((x) => x.id === b.dataset.id);
    let edited = false;
    if (t.groups) edited = t.groups.some((g) => g[1].some((s) => isChanged(s, params, DEFAULTS)));
    else if (t.id === 'crop') edited = GEO_KEYS.some((k) => !same(params[k], DEFAULTS[k]));
    else if (t.id === 'presets') edited = activePreset > 0;
    else if (t.id === 'masks') edited = MASK_TYPES.some((k) => params.masks[k]);
    b.classList.toggle('edited', edited);
  }
}

function isChanged(s, target, defaults) {
  if (s.neutral) return false;
  return target[s.key] !== defaults[s.key];
}

// ---------- panel ----------
function renderPanel() {
  panel.innerHTML = '';
  stage.classList.toggle('cropping', activeTab === 'crop');
  if (!source) return;
  const tab = TABS.find((t) => t.id === activeTab);
  if (tab.id === 'presets') return renderPresets();
  if (tab.id === 'crop') return renderCrop();
  if (tab.id === 'masks') return renderMasks();
  for (const [title, sliders] of tab.groups) {
    if (title) addHeading(title);
    for (const s of sliders) panel.appendChild(makeSlider(s));
  }
  panel.scrollTop = 0;
}

function addHeading(text) {
  const h = document.createElement('h3');
  h.textContent = text;
  panel.appendChild(h);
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
  const zero = ((Math.min(Math.max(0, s.min), s.max) - s.min) / (s.max - s.min)) * 100;
  const a = Math.min(pos, zero);
  const b = Math.max(pos, zero);
  input.style.setProperty('--fill',
    `linear-gradient(to right, transparent ${a}%, var(--accent) ${a}%, var(--accent) ${b}%, transparent ${b}%)`);
}

// target(): the object the slider edits (params, or one mask's settings)
function makeSlider(s, target = () => params, defaults = DEFAULTS) {
  const el = document.createElement('div');
  el.className = 'slider';
  el.innerHTML = `<div class="slider-head"><span class="name">${s.name}</span><span class="val"></span></div>
    <input type="range" dir="ltr" min="${s.min}" max="${s.max}" step="${s.step}">`;
  const input = el.querySelector('input');
  const val = el.querySelector('.val');
  const sync = () => {
    const v = target()[s.key];
    input.value = v;
    val.textContent = fmt(s, v);
    el.classList.toggle('changed', isChanged(s, target(), defaults));
    paintTrack(input, s, v);
  };
  sync();
  // keyboard / accessibility path
  input.addEventListener('input', () => {
    target()[s.key] = parseFloat(input.value);
    sync();
    scheduleRender();
  });
  input.addEventListener('change', commit);

  // Touch: only a finger that lands on the white thumb can move the value,
  // and only by dragging sideways. Taps elsewhere on the track do nothing,
  // and vertical swipes are left to the browser to scroll the panel.
  let g = null;
  const THUMB = 22; // px, matches the CSS thumb size
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.slider-head') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const r = input.getBoundingClientRect();
    const t = (target()[s.key] - s.min) / (s.max - s.min);
    const thumbX = r.left + THUMB / 2 + t * (r.width - THUMB);
    const thumbY = r.top + r.height / 2;
    const reach = e.pointerType === 'mouse' ? THUMB / 2 + 4 : THUMB / 2 + 14;
    if (Math.abs(e.clientX - thumbX) > reach || Math.abs(e.clientY - thumbY) > reach + 4) return;
    g = { id: e.pointerId, x: e.clientX, y: e.clientY, v: target()[s.key], active: false };
    el.classList.add('grab');
  });
  el.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.active) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.5) { g = null; el.classList.remove('grab'); return; }
      if (Math.abs(dx) < 4) return;
      g.active = true;
      g.x = e.clientX;
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
      return;
    }
    const range = s.max - s.min;
    let v = g.v + ((e.clientX - g.x) / input.getBoundingClientRect().width) * range;
    const def = defaults[s.key];
    if (!s.neutral && Math.abs(v - def) < range * 0.015) v = def; // gentle snap to the default
    v = Math.min(s.max, Math.max(s.min, Math.round(v / s.step) * s.step));
    v = parseFloat(v.toFixed(4));
    if (v !== target()[s.key]) {
      target()[s.key] = v;
      sync();
      scheduleRender();
    }
  });
  const end = (e) => {
    if (!g || e.pointerId !== g.id) return;
    if (g.active) commit();
    g = null;
    el.classList.remove('dragging', 'grab');
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  let last = 0;
  el.querySelector('.slider-head').addEventListener('pointerup', () => {
    const now = Date.now();
    if (now - last < 350) {
      target()[s.key] = defaults[s.key];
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
    const va = viewGeometry(DEFAULTS, thumbRenderer.srcW, thumbRenderer.srcH).va;
    PRESETS.forEach((pr, i) => {
      const p = { ...freshParams(), ...pr.p, crop: fitCrop(1, va) };
      thumbRenderer.render(p, 156, 156);
      canvases[i].getContext('2d').drawImage(thumbRenderer.canvas, 0, 0);
    });
  } catch (e) {
    console.warn('thumbnails', e);
  }
}

function applyPreset(i, row) {
  const keep = Object.fromEntries([...GEO_KEYS, 'masks'].map((k) => [k, params[k]]));
  params = { ...freshParams(), ...PRESETS[i].p, ...keep };
  activePreset = i;
  [...row.children].forEach((b, j) => b.classList.toggle('active', j === i));
  scheduleRender();
  commit();
}

// ---------- masks (sky / people) ----------
function renderMasks() {
  const active = MASK_TYPES.filter((t) => params.masks[t]);
  if (selectedMask && !params.masks[selectedMask]) selectedMask = null;
  if (!selectedMask && active.length) selectedMask = active[0];

  const chips = document.createElement('div');
  chips.className = 'chips';
  for (const t of MASK_TYPES) {
    const on = !!params.masks[t];
    const c = document.createElement('button');
    c.className = 'chip mask-chip' + (t === selectedMask ? ' active' : '') + (on ? '' : ' add');
    c.innerHTML = `<svg viewBox="0 0 24 24">${MASK_INFO[t].icon}</svg> ${on ? '' : '+ '}${MASK_INFO[t].name}`;
    c.onclick = () => (on ? selectMask(t) : addMask(t));
    chips.appendChild(c);
  }
  panel.appendChild(chips);

  const status = document.createElement('p');
  status.className = 'hint';
  status.id = 'maskStatus';
  panel.appendChild(status);

  if (!selectedMask) {
    status.textContent = 'בחר שמיים או אנשים. Luma תזהה אותם אוטומטית בתמונה, ואז תוכל לשנות רק אותם.';
    return;
  }
  const m = params.masks[selectedMask];
  status.remove();

  const tools = document.createElement('div');
  tools.className = 'chip-row';
  const mk = (label, onClick, activeState) => {
    const b = document.createElement('button');
    b.className = 'chip' + (activeState ? ' active' : '');
    b.textContent = label;
    b.onclick = onClick;
    tools.appendChild(b);
  };
  mk('הצג מסכה', () => { showOverlay = !showOverlay; renderPanel(); scheduleRender(); }, showOverlay);
  mk('הפוך', () => { m.invert = !m.invert; commit(); renderPanel(); scheduleRender(); }, m.invert);
  mk('מחק', () => {
    params.masks = { ...params.masks, [selectedMask]: null };
    selectedMask = null;
    commit();
    renderPanel();
    scheduleRender();
  });
  panel.appendChild(tools);

  const target = () => params.masks[selectedMask];
  for (const s of MASK_SLIDERS) panel.appendChild(makeSlider(s, target, MASK_DEFAULTS));
}

function selectMask(t) {
  selectedMask = t;
  renderPanel();
  scheduleRender();
}

function setStatus(text) {
  const el = $('#maskStatus');
  if (el) el.textContent = text;
}

async function addMask(type) {
  if (!maskData) {
    if (!detecting) detecting = runDetection();
    setStatus('מזהה שמיים ואנשים… (בפעם הראשונה יורד מודל קטן, כ‑4MB)');
    panel.querySelectorAll('.mask-chip').forEach((c) => (c.disabled = true));
    try {
      await detecting;
    } catch (e) {
      console.error(e);
      detecting = null;
      toast('הזיהוי נכשל, בדוק חיבור לאינטרנט ונסה שוב');
      renderPanel();
      return;
    }
  }
  if (!maskData.found[type]) {
    toast(type === 'sky' ? 'לא נמצאו שמיים בתמונה' : 'לא נמצאו אנשים בתמונה');
    renderPanel();
    return;
  }
  params.masks = { ...params.masks, [type]: { ...MASK_DEFAULTS } };
  selectedMask = type;
  commit();
  flashOverlay();
  renderPanel();
}

async function runDetection() {
  const forSource = source;
  const { detect, hasContent } = await import('./segment.js');
  const r = await detect(forSource.preview);
  if (forSource !== source) throw new Error('image changed');
  const data = new Uint8Array(r.w * r.h * 4);
  for (let i = 0; i < r.w * r.h; i++) {
    data[i * 4] = r.sky[i] * 255;
    data[i * 4 + 1] = r.people[i] * 255;
    data[i * 4 + 3] = 255;
  }
  maskData = { w: r.w, h: r.h, data, found: { sky: hasContent(r.sky), people: hasContent(r.people, 0.0005) } };
  renderer.setMask(maskData);
}

let flashTimer;
function flashOverlay() {
  showOverlay = true;
  scheduleRender();
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    showOverlay = false;
    if (activeTab === 'masks') renderPanel();
    scheduleRender();
  }, 1400);
}

// ---------- crop ----------
const ICON_ROT = '<svg viewBox="0 0 24 24"><path d="M4 4v6h6"/><path d="M5 10a8 8 0 112 7"/></svg>';
const ICON_FLIP = '<svg viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M8 7L3 12l5 5z"/><path d="M16 7l5 5-5 5z"/></svg>';
const ASPECT_LABEL = { free: 'חופשי', orig: 'מקורי' };

const viewAspect = () => viewGeometry(params, source.preview.width, source.preview.height).va;
const lockedRatio = () => aspectValue(params, source.preview.width, source.preview.height);

function refitCrop(center = true) {
  const r = lockedRatio();
  const c = params.crop;
  const cx = center ? 0.5 : c.x + c.w / 2;
  const cy = center ? 0.5 : c.y + c.h / 2;
  params.crop = r ? fitCrop(r, viewAspect(), cx, cy) : { x: 0, y: 0, w: 1, h: 1 };
}

function renderCrop() {
  const chips = document.createElement('div');
  chips.className = 'chips';
  for (const k of Object.keys(ASPECTS)) {
    const c = document.createElement('button');
    c.className = 'chip' + (params.aspect === k ? ' active' : '');
    c.textContent = ASPECT_LABEL[k] || k;
    c.onclick = () => {
      params.aspect = k;
      if (k !== 'free') refitCrop(false);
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
  rot.onclick = () => { params.rot90 = (params.rot90 + 3) % 4; refitCrop(); geoChanged(); };
  const flip = document.createElement('button');
  flip.className = 'chip';
  flip.innerHTML = ICON_FLIP + ' הפוך';
  flip.onclick = () => {
    params.flip = !params.flip;
    const c = params.crop;
    params.crop = { ...c, x: 1 - c.x - c.w };
    geoChanged();
  };
  const reset = document.createElement('button');
  reset.className = 'chip';
  reset.textContent = 'אפס';
  reset.onclick = () => { for (const k of GEO_KEYS) params[k] = structuredClone(DEFAULTS[k]); geoChanged(); renderPanel(); };
  row.append(rot, flip, reset);
  panel.appendChild(row);

  panel.appendChild(makeSlider(S('straighten', 'יישור', -45, 45, { step: 0.1, fmt: (v) => v.toFixed(1) + '°' })));
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = 'גרור את הפינות או את הצלעות כדי לחתוך, ואת המסגרת כדי להזיז אותה.';
  panel.appendChild(hint);
}

function geoChanged() {
  scheduleRender();
  commit();
}

function placeCropBox() {
  const on = activeTab === 'crop';
  cropBox.hidden = !on;
  if (!on) return;
  const c = params.crop;
  Object.assign(cropBox.style, {
    left: c.x * 100 + '%', top: c.y * 100 + '%', width: c.w * 100 + '%', height: c.h * 100 + '%',
  });
  cropBox.classList.toggle('locked', !!lockedRatio());
}

// drag handles: corners keep the opposite corner fixed, edges move one side
const MIN = 0.06;
let drag = null;

cropBox.addEventListener('pointerdown', (e) => {
  const handle = e.target.dataset.h || 'move';
  cropBox.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, handle, start: { ...params.crop }, x: e.clientX, y: e.clientY };
  e.stopPropagation();
});

cropBox.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const rect = view.getBoundingClientRect();
  const dx = (e.clientX - drag.x) / rect.width;
  const dy = (e.clientY - drag.y) / rect.height;
  const s = drag.start;
  const h = drag.handle;
  let c = { ...s };
  if (h === 'move') {
    c.x = Math.min(1 - s.w, Math.max(0, s.x + dx));
    c.y = Math.min(1 - s.h, Math.max(0, s.y + dy));
  } else if (h.length === 2) {
    const sx = h.includes('e') ? 1 : -1;
    const sy = h.includes('s') ? 1 : -1;
    const ax = sx > 0 ? s.x : s.x + s.w; // fixed corner
    const ay = sy > 0 ? s.y : s.y + s.h;
    const px = (sx > 0 ? s.x + s.w : s.x) + dx;
    const py = (sy > 0 ? s.y + s.h : s.y) + dy;
    let w = Math.max(MIN, (px - ax) * sx);
    let hh = Math.max(MIN, (py - ay) * sy);
    const r = lockedRatio();
    const nr = r ? r / viewAspect() : null; // normalized w/h
    if (nr) { if (w / hh > nr) w = hh * nr; else hh = w / nr; }
    const availW = sx > 0 ? 1 - ax : ax;
    const availH = sy > 0 ? 1 - ay : ay;
    let k = Math.min(1, availW / w, availH / hh);
    if (!nr) { w = Math.min(w, availW); hh = Math.min(hh, availH); k = 1; }
    w *= k; hh *= k;
    c = { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - hh, w, h: hh };
  } else {
    if (h === 'e') c.w = Math.min(1 - s.x, Math.max(MIN, s.w + dx));
    if (h === 'w') { const x = Math.min(s.x + s.w - MIN, Math.max(0, s.x + dx)); c.w = s.x + s.w - x; c.x = x; }
    if (h === 's') c.h = Math.min(1 - s.y, Math.max(MIN, s.h + dy));
    if (h === 'n') { const y = Math.min(s.y + s.h - MIN, Math.max(0, s.y + dy)); c.h = s.y + s.h - y; c.y = y; }
  }
  params.crop = c;
  placeCropBox();
});

function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  drag = null;
  commit();
}
cropBox.addEventListener('pointerup', endDrag);
cropBox.addEventListener('pointercancel', endDrag);

// ---------- hold to compare ----------
function setCompare(on) {
  if (comparing === on) return;
  comparing = on;
  stage.classList.toggle('comparing', on);
  scheduleRender();
}

const holding = new Set();
stage.addEventListener('pointerdown', (e) => {
  if (!source || activeTab === 'crop' || !wrap.contains(e.target)) return;
  holding.add(e.pointerId);
  setCompare(true);
});
const release = (e) => { if (holding.delete(e.pointerId) && !holding.size) setCompare(false); };
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);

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
  if (activeTab === 'crop') commit();
  const { w, h } = exportSize();
  $('#sheetInfo').textContent = `JPEG · ${w}×${h} פיקסלים · ${((w * h) / 1e6).toFixed(1)}MP`;
  $('#sheetVer').textContent = `Luma גרסה ${VERSION}`;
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
    if (maskData) r.setMask(maskData);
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
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
    e.preventDefault();
    (e.shiftKey ? $('#btnRedo') : $('#btnUndo')).click();
  }
});

renderTabs();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then((reg) => reg.update())
    .catch(() => {});
  // a new version took over: reload once so the new code runs (not mid-edit)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !source) location.reload();
  });
}

// test hook: lets the dev preview load a picture by URL (?src=...)
const qs = new URLSearchParams(location.search).get('src');
if (qs) fetch(qs).then((r) => r.blob()).then((b) => loadFile(new File([b], qs.split('/').pop(), { type: b.type })));
