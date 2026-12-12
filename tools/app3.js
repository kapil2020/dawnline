
// ------------------------------------------------------------------ time (India Standard Time, no daylight saving)
const IST = 5.5 * 3600000;
const DOW = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function istParts(ms) { const d = new Date(ms + IST); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), dow: (d.getUTCDay() + 6) % 7 }; }
const isoOf = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
function todayIso() { const p = istParts(Date.now()); return isoOf(p.y, p.m, p.d); }
function addDays(iso, n) { const [y, m, d] = iso.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + n)); return isoOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
function rollMin() { const m = /^(\d\d):(\d\d)$/.exec(state.rollout || '') || [0, '06', '00']; return +m[1] * 60 + +m[2]; }
function autoDay() { const p = istParts(Date.now()), t = todayIso(); return p.h * 60 + p.mi > rollMin() + 60 ? addDays(t, 1) : t; }
function rideDay() {
  const t = todayIso(), iso = state.rideDate && state.rideDate >= t ? state.rideDate : autoDay(), [y, m, d] = iso.split('-').map(Number);
  return { iso, y, m, d, dow: (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7, today: iso === t, tomorrow: iso === addDays(t, 1) };
}
function dayLabel(ri) { ri = ri || rideDay(); return ri.today ? 'today' : ri.tomorrow ? 'tomorrow' : `${DOW[ri.dow]} ${ri.d} ${MON[ri.m - 1].slice(0, 3)}`; }
function rideStartMs() { const r = rideDay(); return Date.UTC(r.y, r.m - 1, r.d, 0, rollMin()) - IST; }
const istHour = (ms) => { const p = istParts(ms); return p.h + p.mi / 60; };
const clock = (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440, h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
function sunTimes(ms, lat, lon) {
  const rad = Math.PI / 180, J = ms / 86400000 + 2440587.5, n = Math.round(J - 2451545.0009 - (-lon) / 360), Js = n + (-lon) / 360;
  const M = (357.5291 + 0.98560028 * Js) % 360, C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad), lam = (M + C + 180 + 102.9372) % 360;
  const Jt = 2451545.0009 + Js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad), dec = Math.asin(Math.sin(lam * rad) * Math.sin(23.4397 * rad));
  const w0 = Math.acos((Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec))) / rad;
  const toMs = (j) => (j - 2440587.5) * 86400000; return { rise: toMs(Jt - w0 / 360), set: toMs(Jt + w0 / 360) };
}
function sunFor(lat, lon) { const s = sunTimes(rideStartMs(), lat || HOME[1], lon || HOME[0]); return { rise: istHour(s.rise), set: istHour(s.set) }; }
// weekday rush hours (8-11 am, 5-9 pm): share of the planned ride inside them; Saturdays count half, Sundays not at all
function rushFactor() {
  const ri = rideDay(); if (ri.dow === 6) return 0;
  const a = rollMin(), dur = state.targetType === 'time' ? state.time / 60 : state.dist / 1000 / state.speed * 60 * 1.15, b = a + dur;
  const ov = (x, y) => Math.max(0, Math.min(b, y) - Math.max(a, x));
  return Math.min(1, (ov(480, 660) + ov(1020, 1260)) / Math.max(30, dur) * 1.3) * (ri.dow === 5 ? 0.5 : 1);
}

// ------------------------------------------------------------------ climate: IMD Bengaluru City normals, 1991-2020
const CLIM = {
  max: [28.4, 30.9, 33.4, 34.1, 33.1, 29.7, 28.3, 28.1, 28.6, 28.5, 27.4, 26.9],
  min: [16.1, 17.6, 20.2, 22.1, 21.8, 20.6, 20.1, 20.0, 20.0, 19.8, 18.3, 16.4],
  dew: [13, 12, 13, 17, 19, 19, 19, 19, 19, 18, 17, 15],
  rainDays: [0.2, 0.3, 1.1, 4.0, 7.5, 6.8, 8.0, 10.2, 9.5, 9.6, 4.2, 1.3],
  rain: [1.6, 7.1, 14.7, 61.7, 128.7, 110.3, 116.4, 162.7, 208.3, 186.4, 64.5, 15.4],
  elev: 920,
};
const MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const forecasts = () => store.get('dawn:fc', {});
function climFor(ri) {
  ri = ri || rideDay();
  const doy = (Date.UTC(ri.y, ri.m - 1, ri.d) - Date.UTC(ri.y, 0, 1)) / 86400000, t = (doy - 15.2) / 30.44, i0 = ((Math.floor(t) % 12) + 12) % 12, f = t - Math.floor(t), i1 = (i0 + 1) % 12;
  const at = (a) => a[i0] * (1 - f) + a[i1] * f;
  const c = { max: at(CLIM.max), min: at(CLIM.min), dew: at(CLIM.dew), rainDays: CLIM.rainDays[ri.m - 1], rainP: CLIM.rainDays[ri.m - 1] / MDAYS[ri.m - 1], rain: CLIM.rain[ri.m - 1], month: MON[ri.m - 1], fc: false };
  const ov = forecasts()[ri.iso];
  if (ov) { if (Number.isFinite(ov.hi)) c.max = ov.hi; if (Number.isFinite(ov.lo)) c.min = Math.min(ov.lo, c.max - 2); c.fc = true; }
  return c;
}
// a typical day: coolest just after sunrise, warmest at half past two
function tempAt(c, h, rise) {
  const r = rise + 0.3, top = 14.5;
  if (h >= r && h <= top) return c.min + (c.max - c.min) * Math.sin(Math.PI / 2 * (h - r) / (top - r));
  if (h < r) h += 24;
  return c.max - (c.max - c.min) * Math.pow(Math.min(1, (h - top) / (r + 24 - top)), 0.75);
}
function feels(T, Td) {
  if (T < 26.7) return T;
  const rh = clamp(100 * Math.exp(17.625 * Td / (243.04 + Td)) / Math.exp(17.625 * T / (243.04 + T)), 5, 100), F = T * 9 / 5 + 32;
  let HI = 0.5 * (F + 61 + (F - 68) * 1.2 + rh * 0.094);
  if (HI >= 80) HI = -42.379 + 2.04901523 * F + 10.14333127 * rh - 0.22475541 * F * rh - 0.00683783 * F * F - 0.05481717 * rh * rh + 0.00122874 * F * F * rh + 0.00085282 * F * rh * rh - 0.00000199 * F * F * rh * rh;
  return Math.max(T, (HI - 32) * 5 / 9);
}
const HEAT = ['Cool', 'Pleasant', 'Warm', 'Hot', 'Very hot'];
const heatLvl = (fl) => (fl < 23 ? 0 : fl < 27.5 ? 1 : fl < 31 ? 2 : fl < 34.5 ? 3 : 4);
const heatCol = (lvl) => `var(--t${lvl})`;
function heatRGB(fl) {
  const stops = [[18, [63, 127, 208]], [24, [46, 156, 110]], [29, [217, 154, 11]], [33, [232, 86, 28]], [37, [191, 51, 40]]];
  if (fl <= stops[0][0]) return `rgb(${stops[0][1]})`;
  for (let i = 1; i < stops.length; i++) if (fl <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i], f = (fl - a) / (b - a); return `rgb(${ca.map((v, k) => Math.round(v + (cb[k] - v) * f)).join(',')})`; }
  return `rgb(${stops[4][1]})`;
}
const waterRate = (fl) => clamp(0.35 + 0.045 * (fl - 16), 0.35, 1.25) * (state.bike === 'ebike' ? 0.75 : 1);   // litres an hour

function routeHeat(r) {
  const ri = rideDay(), key = `${state.rollout}|${ri.iso}|${JSON.stringify(forecasts()[ri.iso] || 0)}|${state.bike}`;
  if (r.heat && r.heat.key === key) return r.heat;
  const c = climFor(ri), lat = r.ys[0] * 1e-5, lon = r.xs[0] * 1e-5, sun = sunFor(lat, lon), h0 = rollMin() / 60, n = r.n;
  const FL = new Float32Array(n), W = new Float32Array(n);
  let peak = -99, peakI = 0, darkD = 0, lateD = 0;
  for (let i = 0; i < n; i++) {
    const h = h0 + r.ts[i] / 3600, T = tempAt(c, h, sun.rise) + (CLIM.elev - r.zs[i]) * 0.0065;
    FL[i] = feels(T, c.dew);
    if (FL[i] > peak) { peak = FL[i]; peakI = i; }
    if (i) W[i] = W[i - 1] + waterRate((FL[i] + FL[i - 1]) / 2) * (r.ts[i] - r.ts[i - 1]) / 3600;
    if (h < sun.rise - 0.2) darkD = r.ds[i];
    if (h > sun.set + 0.25 && !lateD) lateD = r.ds[i] || 0.1;
  }
  return (r.heat = { key, c, sun, FL, W, peak, peakI, start: FL[0], end: FL[n - 1], darkD, lateD, litres: W[n - 1] });
}
// earliest hour the city itself reaches the rider's "too hot" mark, or null when the typical day never gets there
function hotHour(c, rise, mark) { for (let h = rise; h <= 15; h += 1 / 12) if (feels(tempAt(c, h, rise), c.dew) >= mark) return h; return null; }

// ------------------------------------------------------------------ stops along a route + refill plan
function stopsAlong(r) {
  if (r.stopsAll) return r.stopsAll;
  const list = GAZ.raw && GAZ.raw.stop; if (!list) return [];
  const CELL = 150, kx = Math.cos(r.ys[0] * 1e-5 * Math.PI / 180), H = new Map(), sx = [], sy = [], sd = [];
  let w = 1e9, s = 1e9, e = -1e9, n = -1e9;
  for (let i = 0; i < r.n; i++) { const x = r.xs[i], y = r.ys[i]; if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  const put = (x, y, d) => { const k = Math.floor(x * kx / CELL) + ':' + Math.floor(y / CELL), j = sx.length; sx.push(x); sy.push(y); sd.push(d); const l = H.get(k); if (l) l.push(j); else H.set(k, [j]); };
  for (let i = 1; i < r.n; i++) {
    const L = r.ds[i] - r.ds[i - 1], steps = Math.max(1, Math.ceil(L / 25));
    for (let k = 0; k < steps; k++) { const f = k / steps; put(r.xs[i - 1] + (r.xs[i] - r.xs[i - 1]) * f, r.ys[i - 1] + (r.ys[i] - r.ys[i - 1]) * f, r.ds[i - 1] + L * f); }
  }
  put(r.xs[r.n - 1], r.ys[r.n - 1], r.ds[r.n - 1]);
  const out = [], MAXD = 65 / 1.11;
  for (const p of list) {
    const x = p[1], y = p[2]; if (x < w - 100 || x > e + 100 || y < s - 100 || y > n + 100) continue;
    const cx = Math.floor(x * kx / CELL), cy = Math.floor(y / CELL), hits = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = H.get((cx + a) + ':' + (cy + b)); if (!l) continue; for (const j of l) { const dx = (sx[j] - x) * kx, dy = sy[j] - y, dd = Math.sqrt(dx * dx + dy * dy); if (dd < MAXD) hits.push([sd[j], dd]); } }
    if (!hits.length) continue;
    hits.sort((u, v) => u[0] - v[0]);
    let grp = [hits[0]];
    const flush = () => { const best = grp.reduce((m, q) => (q[1] < m[1] ? q : m)); out.push({ name: p[0], lon: x * 1e-5, lat: y * 1e-5, t: p[3], h24: p[4], d: best[0], off: best[1] * 1.11 }); };
    for (let k = 1; k < hits.length; k++) { if (hits[k][0] - hits[k - 1][0] > 3000) { flush(); grp = []; } grp.push(hits[k]); }
    flush();
  }
  out.sort((u, v) => u.d - v.d);
  return (r.stopsAll = out);
}
const STOP_W = [0.92, 0.92, 0.85, 0.95, 0.9, 1, 0];
function refillPlan(r) {
  const h = routeHeat(r), key = h.key + '|' + state.bottles;
  if (r.plan && r.plan.key === key && r.plan.n === (GAZ.raw ? 1 : 0)) return r.plan;
  const all = stopsAlong(r), D = r.stats.dist, cap = state.bottles * 0.75, reserve = 0.12;
  const idxAt = (d) => { let lo = 0, hi = r.n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (r.ds[m] < d) lo = m + 1; else hi = m; } return lo; };
  const cands = all.filter((s) => STOP_W[s.t] > 0).map((s) => Object.assign({}, s, { w: h.W[idxAt(s.d)], i: idxAt(s.d) }));
  // as few refills as the bottles allow, spaced evenly by water drunk rather than as late as possible
  const plan = [], gaps = [], total = h.W[r.n - 1], avail = cap - reserve; let curW = 0, curD = 0, guard = 0;
  while (guard++ < 40) {
    const left = total - curW;
    if (left <= avail + reserve * 0.8) break;
    const k = Math.ceil(left / avail) - 1, target = curW + left / (k + 1), lim = curW + avail;
    const ok = (c) => c.d > curD + 1500 && c.w <= lim && c.d < D - 3000;
    let reach = cands.filter((c) => ok(c) && c.w >= curW + avail * 0.25);
    if (!reach.length) reach = cands.filter(ok);
    if (reach.length) {
      const sc = (q) => Math.abs(q.w - target) / avail - STOP_W[q.t] * 0.35;
      const pick = reach.reduce((m, c) => (sc(c) < sc(m) ? c : m));
      plan.push(pick); curW = pick.w; curD = pick.d;
    } else {
      let j = r.n - 1; for (let i = 0; i < r.n; i++) if (h.W[i] > lim + reserve * 0.8) { j = i; break; }
      const next = cands.find((c) => c.d > curD + 1500);
      gaps.push({ from: curD, out: r.ds[j], to: next ? next.d : D });
      if (!next) break;
      plan.push(Object.assign({ late: true }, next)); curW = next.w; curD = next.d;
    }
  }
  // a proper breakfast stop on longer rides: the best tea, bakery or darshini near the middle
  let food = null;
  if (D > 40000 || r.stats.time > 2 * 3600) {
    const mid = cands.filter((c) => c.t <= 2 && c.d > D * 0.3 && c.d < D * 0.72);
    if (mid.length) food = mid.reduce((m, c) => { const sc = (q) => Math.abs(q.d / D - 0.5) - (q.t === 1 ? 0.06 : q.t === 0 ? 0.04 : 0) + (/^(Tea stall|Bakery)$/.test(q.name) ? 0.05 : 0); return sc(c) < sc(m) ? c : m; });
    const twin = food && plan.find((p) => Math.abs(p.d - food.d) < 6000);
    if (twin) { plan[plan.indexOf(twin)] = Object.assign({}, food, { food: true }); food = null; }
  }
  const stopMin = plan.length * 7 + (food || plan.some((p) => p.food) ? 18 : 0);
  return (r.plan = { key, n: GAZ.raw ? 1 : 0, all, plan, gaps, food, cap, litres: h.litres, stopMin });
}
// the whole ride summary the cards, the heat tab and the strip share
function rideSum(r) {
  const h = routeHeat(r), p = refillPlan(r), roll = rollMin(), total = r.stats.time + p.stopMin * 60, back = roll + total / 60;
  const hot = hotHour(h.c, h.sun.rise, state.hotAt), latest = hot === null ? null : hot * 60 - total / 60;
  const endH = back / 60, lvl = heatLvl(Math.max(h.end, h.peak));
  return { h, p, roll, back, total, latest, hot, lvl, endFeels: h.end, peak: h.peak };
}

// ------------------------------------------------------------------ gazetteer
const GAZ = { items: [], towns: [], named: [], ready: false, raw: null };
const KIND_LABEL = { place: 'Place', peak: 'Hill', park: 'Park', lake: 'Lake', view: 'Viewpoint', sight: 'Landmark', station: 'Station', road: 'Road', bikeshop: 'Bike shop', stop: 'Stop', hospital: 'Hospital' };
const KIND_ICON = { place: 'place', peak: 'mountain', park: 'tree', lake: 'lake', view: 'sun', sight: 'pin', station: 'train', road: 'road', bikeshop: 'bike', hospital: 'hosp', coord: 'pick' };
function loadGaz(obj) {
  GAZ.raw = obj; const it = GAZ.items;
  const add = (kind, name, x, y, w, extra) => it.push({ kind, name, lc: name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), lon: x * 1e-5, lat: y * 1e-5, w, extra });
  for (const p of obj.place || []) { add('place', p[0], p[1], p[2], p[3] * 1.1 + Math.log10((p[4] || 0) + 10) * 0.35, p[3]); if (p[3] >= 3) GAZ.towns.push({ name: p[0], lon: p[1] * 1e-5, lat: p[2] * 1e-5, rank: p[3] }); if (p[3] >= 2) GAZ.named.push({ name: p[0], lon: p[1] * 1e-5, lat: p[2] * 1e-5 }); }
  for (const p of obj.station || []) add('station', p[0] + (p[3] === 'metro' ? ' Metro' : ' Station'), p[1], p[2], p[3] === 'metro' ? 2.8 : 3, p[3]);
  for (const p of obj.peak || []) add('peak', p[0], p[1], p[2], 3.4 + (p[3] >= 1000 ? 1.6 : p[3] >= 800 ? 0.6 : 0), p[3]);
  for (const p of obj.lake || []) { add('lake', p[0], p[1], p[2], 2.4 + Math.min(1.4, Math.log10(p[3] + 1) / 5)); GAZ.named.push({ name: p[0], lon: p[1] * 1e-5, lat: p[2] * 1e-5 }); }
  for (const p of obj.park || []) add('park', p[0], p[1], p[2], 2.2 + Math.min(1.4, Math.log10(p[3] + 1) / 5));
  for (const p of obj.view || []) add('view', p[0], p[1], p[2], 1.6);
  for (const p of obj.sight || []) add('sight', p[0], p[1], p[2], 2);
  for (const p of obj.road || []) add('road', p[0], p[1], p[2], 1.1 + Math.min(1.2, p[4] / 15000), p[3]);
  for (const p of obj.bikeshop || []) add('bikeshop', p[0], p[1], p[2], 1.2);
  for (const p of obj.hospital || []) add('hospital', p[0], p[1], p[2], 0.8);
  for (const p of obj.stop || []) if (!/^(Tea stall|Bakery|Shop|Kiosk|Fruit stall|Petrol pump|Public toilet|Drinking water)$/.test(p[0])) add('stop', p[0], p[1], p[2], 0.6, p[3]);
  GAZ.ready = true;
}
function nearestOf(list, lon, lat, maxKm) {
  let best = null, bd = Infinity; const kx = Math.cos(lat * Math.PI / 180);
  for (const t of list) { const dx = (t.lon - lon) * kx, dy = t.lat - lat, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = t; } }
  return best && Math.sqrt(bd) * 111 <= (maxKm || 1e9) ? best : null;
}
function townOf(lon, lat) { const t = nearestOf(GAZ.towns, lon, lat, 25); return t ? t.name : ''; }
function searchGaz(q, limit) {
  q = q.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const ll = q.match(/^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/);
  if (ll) { let a = +ll[1], b = +ll[2]; if (a > b) [a, b] = [b, a]; return [{ kind: 'coord', name: `${a.toFixed(4)}, ${b.toFixed(4)}`, lon: b, lat: a }]; }
  if (!q) return [];
  const toks = q.split(/\s+/), out = [];
  for (const e of GAZ.items) {
    let ok = true, sc = e.w;
    for (const t of toks) { let i = e.lc.indexOf(t); if (i < 0 && t.length > 3 && t.endsWith('s')) i = e.lc.indexOf(t.slice(0, -1)); if (i < 0) { ok = false; break; } if (i === 0) sc += 1.2; else if (e.lc[i - 1] === ' ') sc += 0.6; }
    if (!ok) continue;
    if (e.lc === q) sc += 5; else if (e.lc.startsWith(q)) sc += 2.5;
    sc -= e.lc.length * 0.012; out.push({ e, sc });
  }
  out.sort((a, b) => b.sc - a.sc);
  const seen = new Set(), res = [];
  for (const o of out) { const k = o.e.name + '|' + o.e.kind; if (seen.has(k)) continue; seen.add(k); res.push(o.e); if (res.length >= (limit || 8)) break; }
  return res;
}
function ctxOf(e) {
  if (e.kind === 'coord') return 'Map point';
  if (e.kind === 'place') return ['', 'Locality', 'Neighbourhood', 'Area or village', 'Town', 'City'][e.extra] || 'Place';
  if (e.kind === 'road') return e.extra || 'Road';
  if (e.kind === 'peak') return (e.extra ? e.extra + ' m · ' : '') + townOf(e.lon, e.lat);
  if (e.kind === 'stop') return STOP_T[e.extra].n + (townOf(e.lon, e.lat) ? ' · ' + townOf(e.lon, e.lat) : '');
  return [KIND_LABEL[e.kind], townOf(e.lon, e.lat)].filter(Boolean).join(' · ');
}
function labelFor(lon, lat, road) {
  const near = nearestOf(GAZ.named, lon, lat, 2.5) || nearestOf(GAZ.towns, lon, lat, 30);
  if (road && near) return `${road}, ${near.name}`;
  return road || (near ? near.name : `${lat.toFixed(4)}, ${lon.toFixed(4)}`);
}
const STARTS = [['Cubbon Park', 'park', 77.5929, 12.9763], ['Hebbal Lake', 'lake', 77.5890, 13.0450], ['Lalbagh Botanical Garden', 'park', 77.5848, 12.9507], ['Yelahanka New Town', 'place', 77.5810, 13.1003],
  ['Kengeri', 'place', 77.4826, 12.9116], ['Whitefield', 'place', 77.7500, 12.9698], ['Electronic City', 'place', 77.6602, 12.8452], ['Banashankari', 'place', 77.5468, 12.9255], ['Hesaraghatta Lake', 'lake', 77.4795, 13.1393]];
function defaultStarts() {
  return STARTS.map(([n, k, lon, lat]) => { const e = GAZ.items.find((x) => x.kind === k && x.name.toLowerCase() === n.toLowerCase()); return Object.assign({ pop: true }, e || { kind: k, name: n, lon, lat, extra: 3 }); });
}

// ------------------------------------------------------------------ start, stops and finish
let sugg = null;
function slotGet(slot) { return slot === 'start' ? state.start : slot === 'end' ? state.end : state.vias[+slot.slice(1)]; }
function renderStops() {
  const rows = [];
  const row = (slot, cls, tag, val, ph, removable) => `<div class="stop" data-slot="${slot}"><span class="pin ${cls}">${tag}</span><input type="text" id="in-${slot}" value="${esc(val ? val.label : '')}" placeholder="${ph}" autocomplete="off" spellcheck="false" aria-label="${ph}"><button type="button" class="x" data-pick="${slot}" aria-pressed="${live.pick === slot}" title="Pick on the map" aria-label="Pick on the map">${ic('pick')}</button>${removable ? `<button type="button" class="x" data-rm="${slot}" title="Remove" aria-label="Remove this stop">${ic('x')}</button>` : ''}</div>`;
  rows.push(row('start', '', 'S', state.start, 'Start: area, lake, park, metro or road', false));
  state.vias.forEach((v, i) => rows.push(row('v' + i, 'via', i + 1, v, 'Ride through here', true)));
  if (state.shape === 'oneway') rows.push(row('end', 'end', 'E', state.end, 'Finish', false));
  if (state.vias.length < 4) rows.push(`<button type="button" class="addstop" id="addstop">${ic('plus')}Add a place to ride through</button>`);
  $('#stops').innerHTML = rows.join('');
}
function showSugg(slot, list, hd) {
  closeSugg(); if (!list.length) return;
  const host = $('#stops'), box = document.createElement('div'), rowEl = $(`.stop[data-slot="${slot}"]`, host);
  box.className = 'sugg'; box.id = 'sugg'; box.style.top = (rowEl.offsetTop + rowEl.offsetHeight) + 'px';
  box.innerHTML = (hd ? `<div class="hd">${hd}</div>` : '') + list.map((e, i) => `<button type="button" data-i="${i}"><span class="ki">${ic(e.kind === 'stop' ? STOP_T[e.extra].ic : KIND_ICON[e.kind] || 'pin')}</span><span class="tx"><b>${esc(e.name)}</b><span class="c">${esc(ctxOf(e))}</span></span></button>`).join('');
  host.appendChild(box); sugg = { slot, list, idx: -1 };
}
function closeSugg() { const b = $('#sugg'); if (b) b.remove(); sugg = null; }
async function setSlot(slot, lon, lat, label) {
  const s = await snapTo(lon, lat, 4000);
  if (!s) { toast('No rideable road within 4 km of that point.'); return false; }
  const val = { v: s.v, lon: s.lon, lat: s.lat, label: label || labelFor(s.lon, s.lat, s.name) };
  if (slot === 'start') state.start = val; else if (slot === 'end') state.end = val;
  else if (slot === 'new') state.vias.push(val); else state.vias[+slot.slice(1)] = val;
  live.pick = null; $('#map').style.cursor = '';
  renderStops(); drawMarkers(); persist(); renderWhen(); schedulePlan();
  return true;
}
function bindStops() {
  const host = $('#stops');
  host.addEventListener('focusin', (ev) => { const inp = ev.target.closest('input'); if (!inp) return; inp.select(); showSugg(inp.closest('.stop').dataset.slot, defaultStarts(), 'Popular starts'); });
  host.addEventListener('input', (ev) => { const inp = ev.target.closest('input'); if (!inp) return; const slot = inp.closest('.stop').dataset.slot, q = inp.value; if (!q.trim()) showSugg(slot, defaultStarts(), 'Popular starts'); else showSugg(slot, searchGaz(q, 8)); });
  host.addEventListener('keydown', (ev) => {
    const inp = ev.target.closest('input'); if (!inp || !sugg) { if (ev.key === 'Escape' && inp) inp.blur(); return; }
    const btns = $$('#sugg button');
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); sugg.idx = (sugg.idx + (ev.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length; btns.forEach((b, i) => b.classList.toggle('on', i === sugg.idx)); btns[sugg.idx].scrollIntoView({ block: 'nearest' }); }
    else if (ev.key === 'Enter') { ev.preventDefault(); const e = sugg.list[Math.max(0, sugg.idx)]; if (e) { const slot = sugg.slot; closeSugg(); inp.blur(); pickEntry(slot, e); } }
    else if (ev.key === 'Escape') { closeSugg(); inp.blur(); }
  });
  host.addEventListener('focusout', (ev) => {
    const inp = ev.target.closest('input'); if (!inp) return;
    setTimeout(() => { if (document.activeElement && document.activeElement.closest('#sugg')) return; closeSugg(); const slot = inp.closest('.stop') && inp.closest('.stop').dataset.slot; if (!slot) return; const cur = slotGet(slot); if (inp.isConnected) inp.value = cur ? cur.label : ''; }, 150);
  });
  host.addEventListener('mousedown', (ev) => { if (ev.target.closest('#sugg')) ev.preventDefault(); });
  host.addEventListener('click', (ev) => {
    const sb = ev.target.closest('#sugg button');
    if (sb) { const e = sugg.list[+sb.dataset.i], slot = sugg.slot; closeSugg(); if (document.activeElement) document.activeElement.blur(); pickEntry(slot, e); return; }
    const rm = ev.target.closest('[data-rm]');
    if (rm) { state.vias.splice(+rm.dataset.rm.slice(1), 1); renderStops(); drawMarkers(); persist(); schedulePlan(); return; }
    const pk = ev.target.closest('[data-pick]');
    if (pk) { live.pick = live.pick === pk.dataset.pick ? null : pk.dataset.pick; $('#map').style.cursor = live.pick ? 'crosshair' : ''; renderStops(); if (live.pick) toast('Click the map to set this point.'); if (isPhone() && live.pick) setSheet(0); return; }
    if (ev.target.closest('#addstop')) { state.vias.push(null); renderStops(); const inp = $('#in-v' + (state.vias.length - 1)); if (inp) inp.focus(); }
  });
}
function pickEntry(slot, e) { setSlot(slot, e.lon, e.lat, e.kind === 'coord' ? null : e.name).then((ok) => { if (ok && map && !live.routes.length) map.easeTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 12), duration: 600 }); }); }

// ------------------------------------------------------------------ how far
const DCHIPS = [30, 50, 80, 100, 150], TCHIPS = [60, 120, 180, 240, 300];
function sliderSpec() { return state.targetType === 'time' ? { min: 30, max: 480, step: 15, val: Math.round(state.time / 60 / 15) * 15 } : { min: 10, max: 200, step: 2, val: Math.round(state.dist / 2000) * 2 }; }
function renderTarget() {
  const sp = sliderSpec(), sl = $('#tslider'), one = state.shape === 'oneway';
  sl.min = sp.min; sl.max = sp.max; sl.step = sp.step; sl.value = clamp(sp.val, sp.min, sp.max);
  sl.style.setProperty('--p', ((sl.value - sp.min) / (sp.max - sp.min) * 100) + '%'); sl.disabled = one;
  const big = $('#tbig'), est = $('#test');
  if (one) { big.innerHTML = `A<small>to</small> B`; est.textContent = 'The distance follows the road between them.'; }
  else if (state.targetType === 'time') { const m = Math.round(state.time / 60); big.innerHTML = `${Math.floor(m / 60)}<small>h</small> ${String(m % 60).padStart(2, '0')}<small>min</small>`; est.textContent = `about ${Math.round(m / 60 * state.speed * 0.85)} km at your pace, stops not included`; }
  else { big.innerHTML = `${Math.round(state.dist / 1000)}<small>km</small>`; est.textContent = `about ${fmt.dur(state.dist / (state.speed / 3.6) * 1.12)} riding at ${state.speed} km/h`; }
  const chips = state.targetType === 'time' ? TCHIPS : DCHIPS, cur = state.targetType === 'time' ? Math.round(state.time / 60) : Math.round(state.dist / 1000);
  $('#qchips').innerHTML = one ? '' : chips.map((v) => `<button type="button" data-q="${v}" aria-pressed="${v === cur}">${state.targetType === 'time' ? v / 60 + ' h' : v + ' km'}</button>`).join('');
  $$('#ttype button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tt === state.targetType));
  $$('#shape button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.shape === state.shape));
  $('#ttype').style.visibility = one ? 'hidden' : '';
  updateDayWin();
}

// ------------------------------------------------------------------ ride day
function renderWhen() {
  const t = todayIso(), ri = rideDay(), opts = [[t, 'Today'], [addDays(t, 1), 'Tomorrow']];
  for (let k = 2; k < 8 && opts.length < 4; k++) { const iso = addDays(t, k), [y, m, d] = iso.split('-').map(Number), dw = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; if (dw >= 5) opts.push([iso, DOW[dw].slice(0, 3)]); }
  const sub = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MON[m - 1].slice(0, 3)}`; };
  const inList = opts.some((o) => o[0] === ri.iso);
  $('#days').innerHTML = opts.map(([iso, lab]) => `<button type="button" data-day="${iso}" aria-pressed="${iso === ri.iso}">${lab}<small>${sub(iso)}</small></button>`).join('')
    + `<label aria-pressed="${!inList}" title="Pick another date">${inList ? ic('cal') : sub(ri.iso)}<small>${inList ? 'Other' : DOW[ri.dow].slice(0, 3)}</small><input type="date" id="in-date" min="${t}" value="${ri.iso}" aria-label="Ride date"></label>`;
  $('#roll').value = state.rollout;
  const s = state.start || { lon: HOME[0], lat: HOME[1] }, sun = sunFor(s.lat, s.lon), c = climFor(ri);
  $('#sunline').innerHTML = `${ic('sunrise')}Sunrise ${clock(sun.rise * 60)}`;
  const rollH = rollMin() / 60, fl = feels(tempAt(c, rollH, sun.rise), c.dew), hot = hotHour(c, sun.rise, state.hotAt), lv = heatLvl(fl);
  const dark = rollH < sun.rise - 0.2 ? ` · dark until ${clock(sun.rise * 60 - 12)}` : '';
  $('#heatnow').innerHTML = `<div class="heatbar"><span class="th" style="background:${heatCol(lv)}">${ic('therm')}</span><span class="tx"><b>${fmt.deg(fl)} at roll-out${dark}</b><span>${c.fc ? 'Your forecast' : `Typical ${c.month}`}: ${fmt.deg(c.min)} to ${fmt.deg(c.max)}${hot === null ? `, stays under ${state.hotAt}°C feels-like` : `, feels ${state.hotAt}°C from ${clock(hot * 60)}`}${c.rainP > 0.15 ? ` · rain on ${Math.round(c.rainP * 100)}% of days` : ''}</span></span><button type="button" class="edit" id="fc-edit" title="Enter a forecast for this day" aria-label="Enter a forecast for this day">${ic('edit')}</button></div>`;
  const H0 = 4, H1 = 16, pc = (h) => clamp((h - H0) / (H1 - H0) * 100, 0, 100).toFixed(2), stops = [];
  for (let h = H0; h <= H1 + 0.01; h += 0.5) stops.push(`${heatRGB(feels(tempAt(c, h, sun.rise), c.dew))} ${pc(h)}%`);
  $('#daybar').innerHTML = `<div class="dbar" style="background:linear-gradient(90deg,${stops.join(',')})" title="How hot it feels from 4 am to 4 pm"><i class="night" style="width:${pc(sun.rise)}%"></i>${hot !== null && hot < H1 ? `<i class="hot" style="left:${pc(hot)}%"></i>` : ''}</div><div class="dwin" id="dwin"></div><div class="dticks"><span style="left:0">4 am</span><span style="left:${pc(sun.rise)}%">sunrise</span><span style="left:${pc(10)}%">10 am</span><span style="left:100%">4 pm</span></div>`;
  updateDayWin();
}
// the ride's window on the day bar: the selected route, or an estimate before one exists
function updateDayWin() {
  const w = $('#dwin'); if (!w) return;
  const r = live.routes[live.sel], a = rollMin() / 60, b = r ? rideSum(r).back / 60 : a + (state.targetType === 'time' ? state.time / 3600 : state.dist / 1000 / state.speed * 1.15);
  const pc = (h) => clamp((h - 4) / 12 * 100, 0, 100);
  w.style.left = `calc(${pc(a)}% - 3px)`; w.style.width = `calc(${Math.max(1.5, pc(b) - pc(a))}% + 6px)`;
  w.title = `Your ride: ${clock(a * 60)} to ${clock(b * 60)}`;
}
function openForecast() {
  const ri = rideDay(), c = climFor(ri), fcs = forecasts(), cur = fcs[ri.iso] || {};
  const el = sheet(`<div class="hd"><h2>Forecast for ${esc(dayLabel(ri))}</h2><button type="button" class="pill sq" data-x aria-label="Close">${ic('x')}</button></div>
    <p>The planner uses typical ${esc(c.month)} weather for Bengaluru unless you give it a forecast. Enter the day's low and high from IMD or your weather app.</p>
    <div class="fc"><label>Low (°C)<input type="number" id="fc-lo" min="5" max="35" step="0.5" value="${Number.isFinite(cur.lo) ? cur.lo : ''}" placeholder="${c.min.toFixed(0)}"></label><label>High (°C)<input type="number" id="fc-hi" min="15" max="45" step="0.5" value="${Number.isFinite(cur.hi) ? cur.hi : ''}" placeholder="${c.max.toFixed(0)}"></label></div>
    <div class="acts"><button type="button" class="btn" id="fc-ok">Use this forecast</button>${fcs[ri.iso] ? '<button type="button" class="btn alt" id="fc-clear">Back to typical</button>' : ''}</div>`);
  el.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-x]')) return closeOverlay();
    const all = forecasts();
    if (ev.target.closest('#fc-ok')) { const lo = parseFloat($('#fc-lo').value), hi = parseFloat($('#fc-hi').value); if (!Number.isFinite(hi) && !Number.isFinite(lo)) return closeOverlay(); all[ri.iso] = { lo: Number.isFinite(lo) ? lo : undefined, hi: Number.isFinite(hi) ? hi : undefined }; for (const k of Object.keys(all)) if (k < todayIso()) delete all[k]; store.set('dawn:fc', all); closeOverlay(); refreshAll(); return; }
    if (ev.target.closest('#fc-clear')) { delete all[ri.iso]; store.set('dawn:fc', all); closeOverlay(); refreshAll(); }
  });
}

// ------------------------------------------------------------------ ride style
const HILL = ['Flattest', 'Flatter', 'As it comes', 'Hillier', 'Climb-hungry'];
const TRAF = ['Lanes & back roads', 'Quieter roads', 'Balanced', 'Faster roads OK', 'Most direct'];
const SURF = ['Paved', 'Mixed', 'Dirt first'], BIKE = { road: 'Road bike', hybrid: 'Hybrid', gravel: 'Gravel', ebike: 'E-bike' }, BIKE_SPEED = { road: 25, hybrid: 18, gravel: 21, ebike: 24 };
function renderSetup() {
  const sumA = `${BIKE[state.bike]}${state.bike === 'gravel' || state.bike === 'hybrid' ? ' bike' : ''} · ${state.speed} km/h · ${state.bottles} bottle${state.bottles > 1 ? 's' : ''}`;
  const sumB = [TRAF[state.traffic], HILL[state.hills].toLowerCase() === 'as it comes' ? 'any hills' : HILL[state.hills].toLowerCase(), SURF[state.surface].toLowerCase(), state.nh ? 'no highways' : 'highways OK'].join(' · ');
  $('#setup').innerHTML = `<button type="button" class="sumline" id="sum-style" aria-expanded="${ui.style}">${ic('sliders')}<span class="st"><b>${esc(sumA)}</b><span>${esc(sumB)}</span></span>${ic('chev')}</button>
  ${ui.style ? `<div class="prefs">
    <div class="pref" style="border-top:0"><div class="k">Bike</div><div class="seg sm">${Object.keys(BIKE).map((k) => `<button type="button" data-bike="${k}" aria-pressed="${state.bike === k}">${BIKE[k]}</button>`).join('')}</div></div>
    <div class="pref"><div class="prow"><span class="t">Pace on the flat<small>Climbs and descents are worked out from this</small></span><div class="step"><button type="button" data-sp="-1" aria-label="Slower">−</button><output>${state.speed} km/h</output><button type="button" data-sp="1" aria-label="Faster">+</button></div></div></div>
    <div class="pref"><div class="k">Traffic<span id="traf-l">${TRAF[state.traffic]}</span></div><div class="scale"><input type="range" class="plain" id="sl-traffic" min="0" max="4" step="1" value="${state.traffic}" style="--p:${state.traffic * 25}%" aria-label="Traffic"><div class="ends"><span>Calmest</span><span>Most direct</span></div></div></div>
    <div class="pref"><div class="k">Hills<span id="hill-l">${HILL[state.hills]}</span></div><div class="scale"><input type="range" class="plain" id="sl-hills" min="0" max="4" step="1" value="${state.hills}" style="--p:${state.hills * 25}%" aria-label="Hills"><div class="ends"><span>Flat</span><span>Climb-hungry</span></div></div></div>
    <div class="pref"><div class="k">Surface</div><div class="seg sm">${SURF.map((t, i) => `<button type="button" data-sf="${i}" aria-pressed="${state.surface === i}">${t}</button>`).join('')}</div></div>
    <div class="pref"><div class="prow"><span class="t">Keep off national highways<small>NH 44, 48, 75 and others, unless there is no other way</small></span><button type="button" class="sw" role="switch" id="sw-nh" aria-checked="${state.nh}" aria-label="Keep off national highways"></button></div></div>
    <div class="pref"><div class="prow"><span class="t">Water you carry<small>750 ml bottles; sets how often to refill</small></span><div class="step"><button type="button" data-bt="-1" aria-label="Fewer bottles">−</button><output>${state.bottles} × 750</output><button type="button" data-bt="1" aria-label="More bottles">+</button></div></div></div>
    <div class="pref"><div class="k">Too hot for me above<span>feels-like</span></div><div class="seg sm">${[28, 30, 32, 34].map((t) => `<button type="button" data-hot="${t}" aria-pressed="${state.hotAt === t}">${t}°C</button>`).join('')}</div></div>
  </div>` : ''}`;
}
function refreshAll() { renderTarget(); renderWhen(); renderSetup(); for (const r of live.routes) { r.heat = null; r.plan = null; } renderCards(); drawRoutes(); drawProfile(); }
function bindControls() {
  $('#shape').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; state.shape = b.dataset.shape; renderStops(); renderTarget(); drawMarkers(); persist(); schedulePlan(); if (state.shape === 'oneway' && !state.end) { const inp = $('#in-end'); if (inp) inp.focus(); } });
  $('#ttype').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; state.targetType = b.dataset.tt; renderTarget(); persist(); schedulePlan(); });
  $('#qchips').addEventListener('click', (ev) => { const b = ev.target.closest('[data-q]'); if (!b) return; const v = +b.dataset.q; if (state.targetType === 'time') state.time = v * 60; else state.dist = v * 1000; renderTarget(); persist(); schedulePlan(0); });
  $('#tslider').addEventListener('input', (ev) => { const v = +ev.target.value; if (state.targetType === 'time') state.time = v * 60; else state.dist = v * 1000; renderTarget(); persist(); schedulePlan(350); });
  $('#days').addEventListener('click', (ev) => { const b = ev.target.closest('[data-day]'); if (!b) return; state.rideDate = b.dataset.day; persist(); refreshAll(); schedulePlan(); });
  $('#days').addEventListener('change', (ev) => { if (ev.target.id !== 'in-date') return; const v = ev.target.value; if (v && v >= todayIso()) { state.rideDate = v; persist(); refreshAll(); schedulePlan(); } });
  $('#roll').addEventListener('change', (ev) => { if (!/^\d\d:\d\d$/.test(ev.target.value)) return; state.rollout = ev.target.value; persist(); refreshAll(); schedulePlan(600); });
  $('#heatnow').addEventListener('click', (ev) => { if (ev.target.closest('#fc-edit')) openForecast(); });
  const P = $('#setup');
  P.addEventListener('click', (ev) => {
    const t = ev.target.closest('button'); if (!t) return;
    if (t.id === 'sum-style') { ui.style = !ui.style; saveUi(); renderSetup(); return; }
    let replan = true;
    if (t.id === 'sw-nh') state.nh = !state.nh;
    else if (t.dataset.bike) { state.bike = t.dataset.bike; state.speed = BIKE_SPEED[state.bike]; if (state.bike === 'gravel' && state.surface === 0) state.surface = 1; if (state.bike !== 'gravel' && state.surface === 2) state.surface = 0; }
    else if (t.dataset.sp) state.speed = clamp(state.speed + (+t.dataset.sp), 12, 40);
    else if (t.dataset.sf) state.surface = +t.dataset.sf;
    else if (t.dataset.bt) { state.bottles = clamp(state.bottles + (+t.dataset.bt), 1, 3); replan = false; }
    else if (t.dataset.hot) { state.hotAt = +t.dataset.hot; replan = false; }
    else return;
    persist();
    if (replan) { renderSetup(); renderTarget(); renderWhen(); schedulePlan(); } else refreshAll();
  });
  P.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.id === 'sl-hills') { state.hills = +t.value; $('#hill-l').textContent = HILL[state.hills]; }
    else if (t.id === 'sl-traffic') { state.traffic = +t.value; $('#traf-l').textContent = TRAF[state.traffic]; }
    else return;
    t.style.setProperty('--p', (+t.value * 25) + '%');
    persist(); schedulePlan(350);
  });
  P.addEventListener('change', (ev) => { if (ev.target.id === 'sl-hills' || ev.target.id === 'sl-traffic') renderSetup(); });
  $('#shuffle').onclick = () => { live.seed++; schedulePlan(0); };
  $('#undo').onclick = undoEdit;
}
