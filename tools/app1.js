(() => {
'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n) => `<svg class="i"><use href="#i-${n}"/></svg>`;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
};
const MAN = window.DAWN_MANIFEST;
const HOME = MAN.home;   // default start

// ------------------------------------------------------------------ state
const DEF = {
  v: 1, shape: 'loop', targetType: 'distance', dist: 60000, time: 180 * 60,
  bike: 'road', speed: 25, surface: 0, hills: 2, traffic: 1, nh: true,
  rollout: '06:00', rideDate: '', bottles: 2, hotAt: 30,
  colorBy: 'route', layers: { hill: true, stops: false, shop: false, metro: false, hosp: false, peak: false },
  start: null, vias: [], end: null,
};
const state = Object.assign({}, DEF, store.get('dawn:plan', {}));
if (state.v !== DEF.v) Object.assign(state, DEF);
state.layers = Object.assign({}, DEF.layers, state.layers);
const live = { routes: [], sel: 0, planning: false, ready: false, seed: 0, edited: false, history: [], pick: null, threeD: false, fly: null, hoverI: -1 };
const ui = Object.assign({ style: false, tab: 'heat', hint: false, sheet: 1 }, store.get('dawn:ui', {}));
const saveUi = () => store.set('dawn:ui', ui);
let saveT = 0;
function persist() { clearTimeout(saveT); saveT = setTimeout(() => { const o = {}; for (const k of Object.keys(DEF)) o[k] = state[k]; store.set('dawn:plan', o); }, 300); }
const fmt = {
  km(m, d) { const v = m / 1000; return v.toFixed(d === undefined ? (v < 100 ? 1 : 0) : d); },
  m(m) { return Math.round(m).toLocaleString('en-IN'); },
  dur(s) { const m = Math.round(s / 60), h = Math.floor(m / 60); return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`; },
  speed(mps) { return (mps * 3.6).toFixed(1) + ' km/h'; },
  pct(f) { return Math.round(f * 100) + '%'; },
  deg(t) { return Math.round(t) + '°C'; },
};
function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms || 2800); }

// ------------------------------------------------------------------ data loading
const prog = { total: 0, got: {} };
async function fetchBin(path, track) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  let blob;
  if (track && r.body && r.body.getReader) {
    const rd = r.body.getReader(), parts = []; let got = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; prog.got[path] = got; onProgress(); }
    blob = new Blob(parts);
  } else blob = await r.blob();
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
function onProgress() {
  let g = 0; for (const k in prog.got) g += prog.got[k];
  const f = prog.total ? Math.min(1, g / prog.total) : 0;
  $('#loadbar').style.width = (f * 100).toFixed(1) + '%';
  $('#loadnum').textContent = `${(g / 1e6).toFixed(1)} of ${(prog.total / 1e6).toFixed(1)} MB`;
}

// ------------------------------------------------------------------ elevation grid
const DEM = { ok: false };
function loadDem(buf) {
  const dv = new DataView(buf), hl = dv.getUint32(0, true), b = new Uint8Array(buf);
  const h = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + hl)));
  const W = h.w, H = h.h, n = W * H, res = b.subarray(4 + hl, 4 + hl + n), escv = new DataView(buf, 4 + hl + n);
  const g = new Int16Array(n); let ei = 0;
  for (let r = 0, i = 0; r < H; r++) for (let c = 0; c < W; c++, i++) {
    let z = res[i]; if (z === 255) { z = escv.getUint16(ei, true); ei += 2; }
    const d = (z >>> 1) ^ -(z & 1);
    const p = r === 0 ? (c === 0 ? 0 : g[i - 1]) : (c === 0 ? g[i - W] : g[i - 1] + g[i - W] - g[i - W - 1]);
    g[i] = p + d;
  }
  Object.assign(DEM, { ok: true, g, W, H, west: h.west, north: h.north, step: h.step });
}
function elevAt(lon, lat) {
  if (!DEM.ok) return 0;
  const { g, W, H } = DEM; const c = (lon - DEM.west) / DEM.step, r = (DEM.north - lat) / DEM.step;
  if (c < 0 || r < 0 || c > W - 1 || r > H - 1) return 0;
  const c0 = Math.min(W - 2, c | 0), r0 = Math.min(H - 2, r | 0), fc = c - c0, fr = r - r0, i = r0 * W + c0;
  return g[i] * (1 - fc) * (1 - fr) + g[i + 1] * fc * (1 - fr) + g[i + W] * (1 - fc) * fr + g[i + W + 1] * fc * fr;
}
function demTile(z, x, y) {
  const S = 256, img = new ImageData(S, S), d = img.data, n = 2 ** z;
  const { g, W, H } = DEM, cubic = z >= 11;
  const cols = new Float64Array(S), rows = new Float64Array(S);
  for (let i = 0; i < S; i++) {
    cols[i] = (((x + (i + 0.5) / S) / n) * 360 - 180 - DEM.west) / DEM.step;
    const my = Math.PI * (1 - 2 * (y + (i + 0.5) / S) / n);
    rows[i] = (DEM.north - Math.atan(Math.sinh(my)) * 180 / Math.PI) / DEM.step;
  }
  const w = (t, k) => { const t2 = t * t, t3 = t2 * t; return k === 0 ? -0.5 * t3 + t2 - 0.5 * t : k === 1 ? 1.5 * t3 - 2.5 * t2 + 1 : k === 2 ? -1.5 * t3 + 2 * t2 + 0.5 * t : 0.5 * t3 - 0.5 * t2; };
  const wx = new Float64Array(S * 4), cx = new Int32Array(S);
  for (let i = 0; i < S; i++) { const c = clamp(cols[i], 1, W - 3), c0 = Math.floor(c), f = c - c0; cx[i] = c0; for (let k = 0; k < 4; k++) wx[i * 4 + k] = w(f, k); }
  let o = 0;
  for (let j = 0; j < S; j++) {
    const r = clamp(rows[j], 1, H - 3), r0 = Math.floor(r), fr = r - r0;
    const wy0 = w(fr, 0), wy1 = w(fr, 1), wy2 = w(fr, 2), wy3 = w(fr, 3);
    for (let i = 0; i < S; i++) {
      let e; const c0 = cx[i], base = r0 * W + c0;
      if (cubic) { const a = i * 4; e = 0; for (let k = 0; k < 4; k++) { const q = base + k - 1; e += wx[a + k] * (wy0 * g[q - W] + wy1 * g[q] + wy2 * g[q + W] + wy3 * g[q + 2 * W]); } }
      else { const fc = clamp(cols[i], 1, W - 3) - c0; e = g[base] * (1 - fc) * (1 - fr) + g[base + 1] * fc * (1 - fr) + g[base + W] * (1 - fc) * fr + g[base + W + 1] * fc * fr; }
      const v = Math.max(0, e) + 32768, hi = Math.floor(v / 256);
      d[o++] = hi; d[o++] = Math.floor(v - hi * 256); d[o++] = Math.floor((v - Math.floor(v)) * 256); d[o++] = 255;
    }
  }
  return img;
}

// ------------------------------------------------------------------ tile packs + protocol
const packs = { base: null, chunks: new Map() };
function readPack(buf) {
  const dv = new DataView(buf), n = dv.getUint32(0, true), m = new Map(); let off = 4 + n * 13;
  for (let i = 0; i < n; i++) { const p = 4 + i * 13, z = dv.getUint8(p), x = dv.getUint32(p + 1, true), y = dv.getUint32(p + 5, true), len = dv.getUint32(p + 9, true); m.set(z + '/' + x + '/' + y, [off, len]); off += len; }
  return { buf, m };
}
function packTile(pk, key) { const e = pk.m.get(key); return e ? pk.buf.slice(e[0], e[0] + e[1]) : new ArrayBuffer(0); }
const chunkSet = new Set(MAN.chunks);
function loadChunk(k) {
  let p = packs.chunks.get(k);
  if (!p) { p = fetchBin(`${MAN.dir}/c_${k}.wasm`).then(readPack).catch((e) => { packs.chunks.delete(k); throw e; }); packs.chunks.set(k, p); }
  return p;
}
const glyphCache = new Map();
maplibregl.addProtocol('dawn', async (params) => {
  const u = params.url.slice(7).split('/');
  if (u[0] === 't') {
    const z = +u[1], x = +u[2], y = +u[3], key = z + '/' + x + '/' + y;
    if (z <= 10) return { data: packTile(await packs.base, key) };
    const s = z - 10, ck = (x >> s) + '_' + (y >> s);
    if (!chunkSet.has(ck)) return { data: new ArrayBuffer(0) };
    return { data: packTile(await loadChunk(ck), key) };
  }
  if (u[0] === 'dem') { await DEM.ready; const img = demTile(+u[1], +u[2], +u[3]); return { data: await createImageBitmap(img, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) }; }
  if (u[0] === 'g') {
    const stack = decodeURIComponent(u[1]).split(',')[0].replace(/ /g, ''), range = u[2].split('-')[0], key = stack + '-' + range;
    if (!MAN.glyphs.includes(key)) return { data: new ArrayBuffer(0) };
    let p = glyphCache.get(key); if (!p) { p = fetchBin(`${MAN.dir}/g_${key}.wasm`); glyphCache.set(key, p); }
    return { data: (await p).slice(0) };
  }
  throw new Error('unknown resource ' + params.url);
});
