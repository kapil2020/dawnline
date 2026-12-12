
'use strict';
/* Dawnline routing engine (from Fogline). Runs in a Web Worker (and under Node for tests). */
const G = {};
let P = null;           // active profile
let planSeq = 0;

// ---------------------------------------------------------------- graph load
function loadGraph(buf) {
  const b = new Uint8Array(buf);
  const hl = new DataView(buf).getUint32(0, true);
  const hdr = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + hl)));
  const NV = hdr.nv, NE = hdr.ne, NP = hdr.npts;
  let i = 4 + hl, n, s, c;
  const vx = new Int32Array(NV), vy = new Int32Array(NV), vz = new Float32Array(NV);
  let x = 0, y = 0, z = 0;
  for (let k = 0; k < NV; k++) {
    n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128);
    x += (n >>> 1) ^ -(n & 1); vx[k] = x;
    n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128);
    y += (n >>> 1) ^ -(n & 1); vy[k] = y;
  }
  for (let k = 0; k < NV; k++) {
    n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128);
    z += (n >>> 1) ^ -(n & 1); vz[k] = z / hdr.zscale;
  }
  const eu = new Int32Array(NE), ev = new Int32Array(NE), eattr = new Int32Array(NE), ename = new Int32Array(NE), goff = new Uint32Array(NE + 1);
  let u = 0, np = 0;
  for (let k = 0; k < NE; k++) {
    n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128); u += n; eu[k] = u;
    n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128); ev[k] = u + n;
    n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128); eattr[k] = n;
    n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128); ename[k] = n;
    n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128); goff[k] = np; np += n;
  }
  goff[NE] = np;
  const gx = new Int32Array(NP), gy = new Int32Array(NP), gz = new Float32Array(NP);
  for (let k = 0; k < NE; k++) {
    let cx = vx[eu[k]], cy = vy[eu[k]], cz = Math.round(vz[eu[k]] * hdr.zscale);
    for (let j = goff[k], je = goff[k + 1]; j < je; j++) {
      n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128); cx += (n >>> 1) ^ -(n & 1); gx[j] = cx;
      n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128); cy += (n >>> 1) ^ -(n & 1); gy[j] = cy;
      n = 0; s = 0; do { c = b[i++]; n |= (c & 127) << s; s += 7; } while (c >= 128); cz += (n >>> 1) ^ -(n & 1); gz[j] = cz / hdr.zscale;
    }
  }
  const names = [''].concat(new TextDecoder().decode(b.subarray(i)).split('\n'));
  // adjacency
  const adjOff = new Uint32Array(NV + 1);
  for (let k = 0; k < NE; k++) { adjOff[eu[k] + 1]++; adjOff[ev[k] + 1]++; }
  for (let k = 0; k < NV; k++) adjOff[k + 1] += adjOff[k];
  const adj = new Int32Array(2 * NE), fill = adjOff.slice(0, NV);
  for (let k = 0; k < NE; k++) { adj[fill[eu[k]]++] = k << 1; adj[fill[ev[k]]++] = (k << 1) | 1; }
  // lengths
  const elen = new Float32Array(NE);
  const KY = 1.1095, KXB = 1.1132;  // metres per 1e-5 degree
  for (let k = 0; k < NE; k++) {
    let px = vx[eu[k]], py = vy[eu[k]], L = 0;
    const kx = KXB * Math.cos(py * 1e-5 * Math.PI / 180);
    for (let j = goff[k], je = goff[k + 1]; j <= je; j++) {
      const qx = j < je ? gx[j] : vx[ev[k]], qy = j < je ? gy[j] : vy[ev[k]];
      const dx = (qx - px) * kx, dy = (qy - py) * KY;
      L += Math.sqrt(dx * dx + dy * dy); px = qx; py = qy;
    }
    elen[k] = L;
  }
  const ferryDur = new Float32Array(NE);
  for (const f of hdr.ferries) ferryDur[f[0]] = f[1] * 60;
  // vertex grid for snapping
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (let k = 0; k < NV; k++) { if (vx[k] < minx) minx = vx[k]; if (vx[k] > maxx) maxx = vx[k]; if (vy[k] < miny) miny = vy[k]; if (vy[k] > maxy) maxy = vy[k]; }
  const CELL = 400, gw = Math.ceil((maxx - minx + 1) / CELL), gh = Math.ceil((maxy - miny + 1) / CELL);
  const cellOff = new Uint32Array(gw * gh + 1);
  for (let k = 0; k < NV; k++) cellOff[((vy[k] - miny) / CELL | 0) * gw + ((vx[k] - minx) / CELL | 0) + 1]++;
  for (let k = 0; k < gw * gh; k++) cellOff[k + 1] += cellOff[k];
  const cellV = new Int32Array(NV), cf = cellOff.slice(0, gw * gh);
  for (let k = 0; k < NV; k++) cellV[cf[((vy[k] - miny) / CELL | 0) * gw + ((vx[k] - minx) / CELL | 0)]++] = k;
  // how built-up is it around each vertex: 0 rural, 1 suburban, 2 urban (vertices in the surrounding 3x3 cells)
  const vden = new Uint8Array(NV);
  for (let k = 0; k < NV; k++) {
    const cxk = (vx[k] - minx) / CELL | 0, cyk = (vy[k] - miny) / CELL | 0; let cnt = 0;
    for (let yy = cyk - 1; yy <= cyk + 1; yy++) { if (yy < 0 || yy >= gh) continue; const x0 = Math.max(0, cxk - 1), x1 = Math.min(gw - 1, cxk + 1); cnt += cellOff[yy * gw + x1 + 1] - cellOff[yy * gw + x0]; }
    vden[k] = cnt < 26 ? 0 : cnt < 95 ? 1 : 2;
  }
  Object.assign(G, { vden, NV, NE, NP, vx, vy, vz, eu, ev, eattr, ename, goff, gx, gy, gz, names, adjOff, adj, elen, ferryDur, hdr,
    grid: { minx, miny, gw, gh, CELL, cellOff, cellV }, KY, KXB,
    timeF: new Float32Array(NE), timeB: new Float32Array(NE), costF: new Float32Array(NE), costB: new Float32Array(NE),
    vok: new Uint8Array(NV), pen: new Uint32Array(NE), penId: 0 });
  let km = 0; for (let k = 0; k < NE; k++) if ((eattr[k] & 15) !== 8) km += elen[k];
  return { nv: NV, ne: NE, km: km / 1000, bridges: hdr.bridges, ferries: hdr.ferries.map(f => f[2]) };
}

// ---------------------------------------------------------------- profile -> edge costs
const DEFAULT_PROFILE = {
  bike: 'road',          // road | gravel | ebike
  flatKmh: 25,           // cruising speed on flat pavement
  surface: 0,            // 0 paved only, 1 mixed (unpaved allowed), 2 dirt first (unpaved sought out)
  traffic: 0.5,          // 0 = quietest streets, 1 = most direct
  hills: 0,              // -1 avoid .. +1 seek
  maxGrade: 0.14,        // discourage sustained grades beyond this
  bridges: [1, 1, 1, 1, 1, 1, 1, 1],  // index = bridge id (0 unused)
  ferries: false,
  ferryWait: 12,         // minutes boarding/wait per ferry
  trains: false, trainWait: 10,
  nh: false,             // steer hard away from national highways (class 5)
  rush: 0,               // 0..1: how much of the ride falls in weekday rush hour
  sigWait: 8,            // seconds lost per traffic light, averaged
};
const GRADE0 = -0.25, GSTEP = 0.005, GN = 101;
function speedTable(p, crrAdd, cap) {
  const bike = p.bike, m = bike === 'ebike' ? 105 : bike === 'hybrid' ? 88 : 86, cda = bike === 'road' ? 0.36 : bike === 'hybrid' ? 0.47 : 0.42, crr = (bike === 'road' ? 0.0050 : bike === 'hybrid' ? 0.0062 : 0.0068) + crrAdd, rho = 1.10, g = 9.81;
  const vflat = p.flatKmh / 3.6;
  const crrFlat = bike === 'road' ? 0.0050 : bike === 'hybrid' ? 0.0062 : 0.0068;
  let Pw = vflat * (m * g * crrFlat) + 0.5 * rho * cda * vflat * vflat * vflat;   // sustained power on the flat
  const assist = bike === 'ebike' ? Math.min(250, Pw * 1.2) : 0;
  if (bike === 'ebike') Pw = Math.max(60, Pw - assist * 0.6);  // rider puts in less on the flat, motor covers the rest
  const t = new Float32Array(GN);
  for (let i = 0; i < GN; i++) {
    const gr = GRADE0 + i * GSTEP, th = Math.atan(gr), F = m * g * (Math.sin(th) + crr * Math.cos(th));
    const solve = (pw) => {
      let lo = 0.3, hi = 30;
      for (let k = 0; k < 40; k++) { const v = (lo + hi) / 2; if (v * F + 0.5 * rho * cda * v * v * v > pw) hi = v; else lo = v; }
      return lo;
    };
    // riders push a bit harder uphill, ease off downhill
    const effort = gr > 0 ? 1 + Math.min(0.45, gr * 7.5) : (gr < -0.02 ? 0.5 : 1);
    let v = solve(Pw * effort);
    if (assist) { const va = solve(Pw * effort + assist); v = va < 8.9 ? va : Math.max(8.9, v); }
    let vcap = cap;
    if (gr < -0.03) vcap = Math.min(cap, 12.8 - Math.min(1, (-gr - 0.03) / 0.07) * 3.6);   // braking on real descents
    else vcap = Math.min(cap, 13.5);
    t[i] = Math.max(1.0, Math.min(v, vcap));
  }
  return t;
}
function setProfile(p) {
  P = Object.assign({}, DEFAULT_PROFILE, p);
  const { NE, eu, ev, eattr, goff, gx, gy, gz, vx, vy, vz, elen, timeF, timeB, costF, costB, ferryDur, KY, KXB } = G;
  const tabs = [speedTable(P, 0, 30), speedTable(P, 0.005, 7.2), speedTable(P, 0.014, P.bike === 'road' ? 3.6 : 5.0)];
  const pathTab = speedTable(P, 0, 7.6);
  const k = 0.35 + (1 - P.traffic) * 1.35;          // exponent on stress multipliers: 0.35 (direct) .. 1.7 (quiet)
  const hill = P.hills, kUp = hill < 0 ? -hill * 7 : 0, climbDisc = hill > 0 ? 1 - 0.45 * hill : 1;
  const gmax = P.maxGrade;
  // multiplier by class x infra
  const rush = P.rush || 0;
  const base = [0.86, 1.0, 1.02, 1.22 * (1 + 0.2 * rush), 1.5 * (1 + 0.35 * rush), 3.2 * (1 + 0.5 * rush) * (P.nh ? 4 : 1), 1.15, 1.25, 1, 2.2];
  const laneF = [1, 1.12, 1.4, 1.8];
  const vden = G.vden;
  const mult = new Float32Array(10 * 4 * 2);
  for (let cls = 0; cls < 10; cls++) for (let inf = 0; inf < 4; inf++) for (let onr = 0; onr < 2; onr++) {
    let m = base[cls];
    if (cls >= 2 && cls <= 5) { if (inf === 3) m = 1 + (m - 1) * 0.2; else if (inf === 2) m = 1 + (m - 1) * 0.45; else if (inf === 1) m = 1 + (m - 1) * 0.8; }
    if (onr) m *= 0.9;
    mult[cls * 8 + inf * 2 + onr] = cls === 8 ? 1 : Math.pow(m, k);
  }
  let minCpm = Infinity;
  for (let e = 0; e < NE; e++) {
    const a = eattr[e], cls = a & 15, surf = (a >> 4) & 3, inf = (a >> 6) & 3, onr = (a >> 8) & 1, fwd = (a >> 9) & 1, back = (a >> 10) & 1, bid = (a >> 13) & 7, spb = (a >> 16) & 15, nsig = (a >> 20) & 15;
    if (cls === 8) {
      // scheduled crossing time for the chosen day when a timetable is known; -1 = no sailings that way that day
      const train = surf === 1, allow = train ? P.trains : P.ferries;
      const fd = P.ferryDay ? P.ferryDay[e] : null, w = (train ? P.trainWait : P.ferryWait) * 60;
      const tf = (fd && fd[0] >= 0 ? fd[0] : ferryDur[e]) + w, tb = (fd && fd[1] >= 0 ? fd[1] : ferryDur[e]) + w;
      timeF[e] = tf; timeB[e] = tb;
      costF[e] = allow && !(fd && fd[0] < 0) ? tf * 1.15 : Infinity;
      costB[e] = allow && !(fd && fd[1] < 0) ? tb * 1.15 : Infinity;
      continue;
    }
    const tech = (a >> 26) & 1;
    let ok = surf === 0 || P.surface >= 1;
    if (bid && !P.bridges[bid]) ok = false;
    const tab = cls === 0 || cls === 7 ? (surf === 0 ? pathTab : tabs[surf]) : tabs[surf];
    let px = vx[eu[e]], py = vy[eu[e]], pz = vz[eu[e]], tF = 0, tB = 0, xF = 0, xB = 0;
    const kx = KXB * Math.cos(py * 1e-5 * 0.017453292519943295);
    if (cls === 9) { tF = tB = elen[e] / 1.25; }
    else {
      for (let j = goff[e], je = goff[e + 1]; j <= je; j++) {
        const last = j === je, qx = last ? vx[ev[e]] : gx[j], qy = last ? vy[ev[e]] : gy[j], qz = last ? vz[ev[e]] : gz[j];
        const dx = (qx - px) * kx, dy = (qy - py) * KY, L = Math.sqrt(dx * dx + dy * dy);
        if (L > 0.01) {
          const dz = qz - pz, gr = dz / L;
          let gi = Math.round((gr - GRADE0) / GSTEP); gi = gi < 0 ? 0 : (gi > 100 ? 100 : gi);
          let gj = 100 - gi;
          const sF = L / tab[gi], sB = L / tab[gj];
          tF += sF; tB += sB;
          if (dz > 0) { xF += dz * kUp + (gr > gmax ? L * (gr - gmax) * 40 : 0) + (climbDisc < 1 && gr > 0.03 ? sF * (climbDisc - 1) : 0); }
          else { xB += -dz * kUp + (-gr > gmax ? L * (-gr - gmax) * 40 : 0) + (climbDisc < 1 && -gr > 0.03 ? sB * (climbDisc - 1) : 0); }
        }
        px = qx; py = qy; pz = qz;
      }
    }
    const sig = Math.min(nsig, 2 * Math.ceil(elen[e] / 110)) * P.sigWait + ((a >> 12) & 1) * 3;
    tF += sig; tB += sig;
    timeF[e] = tF; timeB[e] = tB;
    let m = mult[cls * 8 + inf * 2 + onr];
    if (cls >= 2 && cls <= 5 && inf < 3) {
      let f = laneF[(a >> 24) & 3] * (spb >= 9 ? 1.22 : spb >= 7 ? 1.12 : spb >= 6 ? 1.05 : 1);
      if (inf === 2) f = 1 + (f - 1) * 0.5;
      const den = vden[eu[e]];
      if (den === 2 && cls >= 3) f *= 1.12;
      if (f !== 1) m *= Math.pow(f, k);
    }
    if (surf === 0 && cls >= 1 && cls <= 4 && vden[eu[e]] === 0 && vden[ev[e]] === 0) m *= 0.86;   // open country: the roads people ride for fun
    if (surf > 0) {
      // mixed: unpaved is fine when it is the sensible way; dirt first: go looking for it
      const road = P.bike === 'road';
      if (P.surface === 2) m *= (cls === 7 ? 0.66 : 0.58) * (tech ? 1.5 : 1);
      else m *= (surf === 1 ? (road ? 1.3 : 1.0) : (road ? 2.0 : 1.12)) * (cls === 7 ? 1.25 : 1) * (tech ? 2.2 : 1);
    } else if (P.surface === 2 && cls >= 2 && cls <= 5) m *= 1.12;
    const cf = ok && fwd ? Math.max(tF * 0.35, tF * m + xF) : Infinity, cb = ok && back ? Math.max(tB * 0.35, tB * m + xB) : Infinity;
    costF[e] = cf; costB[e] = cb;
    if (cf < Infinity && elen[e] > 30) { const c1 = cf / elen[e]; if (c1 < minCpm) minCpm = c1; const c2 = cb / elen[e]; if (c2 < minCpm) minCpm = c2; }
  }
  G.minCpm = Math.max(minCpm, 1 / 16);   // heuristic slope (s per metre); slight over-estimate tolerated
  // vertices usable as snap targets
  const { NV, adjOff, adj, vok } = G;
  for (let v = 0; v < NV; v++) {
    let good = 0;
    for (let j = adjOff[v]; j < adjOff[v + 1]; j++) { const e = adj[j] >> 1, cls = eattr[e] & 15; if (cls !== 8 && cls !== 9 && cls !== 5 && (costF[e] < Infinity || costB[e] < Infinity)) { good = 1; break; } }
    vok[v] = good;
  }
  mainPiece();
}
// the largest piece of network you can ride both into and out of with these settings; snapping stays on it
function mainPiece() {
  const { NV, adjOff, adj, eu, ev, costF, costB, vok, vx, vy } = G;
  const stack = new Int32Array(NV);
  const sweep = (src, mark, rev) => {
    let sp = 0, n = 1; stack[sp++] = src; mark[src] = 1;
    while (sp) {
      const v = stack[--sp];
      for (let j = adjOff[v], je = adjOff[v + 1]; j < je; j++) {
        const a = adj[j], e = a >> 1, d = a & 1, c = (d ^ (rev ? 1 : 0)) ? costB[e] : costF[e];
        if (c === Infinity) continue;
        const w = d ? eu[e] : ev[e];
        if (!mark[w]) { mark[w] = 1; n++; stack[sp++] = w; }
      }
    }
    return n;
  };
  // seeds: well-connected junctions spread over the box, best first
  let cx = 0, cy = 0; for (let v = 0; v < NV; v += 97) { cx += vx[v]; cy += vy[v]; } const k = Math.ceil(NV / 97); cx /= k; cy /= k;
  const seeds = [];
  for (let v = 0; v < NV; v += 13) { if (!vok[v] || adjOff[v + 1] - adjOff[v] < 3) continue; const dx = vx[v] - cx, dy = vy[v] - cy; seeds.push([dx * dx + dy * dy, v]); if (seeds.length > 4000) break; }
  seeds.sort((a, b) => a[0] - b[0]);
  let best = null, bestN = -1;
  for (let t = 0; t < Math.min(6, seeds.length); t++) {
    const src = seeds[Math.floor(t * seeds.length / 6)][1], fw = new Uint8Array(NV), bw = new Uint8Array(NV);
    sweep(src, fw, false); sweep(src, bw, true);
    let n = 0; for (let v = 0; v < NV; v++) if (fw[v] & bw[v]) n++;
    if (n > bestN) { bestN = n; best = fw; for (let v = 0; v < NV; v++) best[v] &= bw[v]; }
    if (n > NV * 0.5) break;
  }
  if (!best) return;
  G.inMain = best;
  for (let v = 0; v < NV; v++) if (!best[v]) vok[v] = 0;
}
// a stored point that the current settings cut off moves to the nearest junction on the main network
function fixV(v) {
  if (v < 0 || !G.inMain || G.inMain[v]) return v;
  const s = snap(G.vx[v] * 1e-5, G.vy[v] * 1e-5, 4000);
  return s ? s.v : v;
}

// ---------------------------------------------------------------- snapping
function snap(lon, lat, maxM) {
  const { vx, vy, vok, grid } = G, { minx, miny, gw, gh, CELL, cellOff, cellV } = grid;
  const X = Math.round(lon * 1e5), Y = Math.round(lat * 1e5), kx = Math.cos(lat * Math.PI / 180);
  const cx = Math.floor((X - minx) / CELL), cy = Math.floor((Y - miny) / CELL);
  let best = -1, bd = Infinity;
  const maxR = Math.ceil((maxM || 3000) / 1.11 / CELL) + 1;
  for (let r = 0; r <= maxR; r++) {
    if (best >= 0 && Math.sqrt(bd) < (r - 1) * CELL * kx) break;
    for (let yy = cy - r; yy <= cy + r; yy++) {
      if (yy < 0 || yy >= gh) continue;
      const edge = yy === cy - r || yy === cy + r;
      for (let xx = cx - r; xx <= cx + r; xx += (edge ? 1 : 2 * r || 1)) {
        if (xx < 0 || xx >= gw) continue;
        const c = yy * gw + xx;
        for (let j = cellOff[c]; j < cellOff[c + 1]; j++) {
          const v = cellV[j]; if (!vok[v]) continue;
          const dx = (vx[v] - X) * kx, dy = vy[v] - Y, d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = v; }
        }
      }
    }
  }
  if (best < 0 || Math.sqrt(bd) * 1.11 > (maxM || 3000)) return null;
  return { v: best, lon: vx[best] * 1e-5, lat: vy[best] * 1e-5, dist: Math.sqrt(bd) * 1.11, name: vertexName(best) };
}
function vertexName(v) {
  const { adjOff, adj, ename, names, elen } = G; let best = '', bl = -1;
  for (let j = adjOff[v]; j < adjOff[v + 1]; j++) { const e = adj[j] >> 1; if (ename[e] && elen[e] > bl) { bl = elen[e]; best = names[ename[e]]; } }
  return best;
}

// ---------------------------------------------------------------- search
class Heap {
  constructor(cap) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(key, val) {
    if (this.n === this.k.length) { const k2 = new Float64Array(this.n * 2); k2.set(this.k); this.k = k2; const v2 = new Int32Array(this.n * 2); v2.set(this.v); this.v = v2; }
    const k = this.k, v = this.v; let i = this.n++;
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0]; this.topKey = k[0];
    const n = --this.n;
    if (n > 0) {
      const key = k[n], val = v[n]; let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = key; v[i] = val;
    }
    return top;
  }
}
function newState() {
  const n = G.NV;
  return { cost: new Float64Array(n), pred: new Int32Array(n), dist: new Float32Array(n), time: new Float32Array(n), stamp: new Uint32Array(n), done: new Uint8Array(n), tr: new Uint8Array(n), cur: 0, heap: new Heap(1 << 16), settled: null, nSettled: 0 };
}
/* Generic Dijkstra / A*.
   opt.rev      : search the reversed graph (costs of travelling *to* src)
   opt.target   : stop when this vertex is settled
   opt.maxDist / opt.maxTime : stop expanding beyond this
   opt.hArr     : exact-ish heuristic array (lower bound on remaining cost), with opt.hStamp/opt.hCur to check validity
   opt.geo      : use straight-line heuristic to target
   opt.penF     : multiply cost of edges stamped with G.penId
   opt.collect  : Int32Array to receive settled vertices in order */
function search(st, src, opt) {
  const { adjOff, adj, eu, ev, costF, costB, timeF, timeB, elen, eattr, pen, vx, vy } = G;
  const rev = !!opt.rev, target = opt.target === undefined ? -1 : opt.target, maxDist = opt.maxDist || Infinity, maxTime = opt.maxTime || Infinity;
  const penF = opt.penF || 1, penId = G.penId, hArr = opt.hArr || null, hSt = opt.hStamp, hCur = opt.hCur, rideOnly = !!opt.rideOnly;
  const geo = !!opt.geo && target >= 0, tx = geo ? vx[target] : 0, ty = geo ? vy[target] : 0, kx = geo ? Math.cos(ty * 1e-5 * 0.0174533) : 0, hk = G.minCpm * 1.11;
  const cost = st.cost, pred = st.pred, dist = st.dist, time = st.time, stamp = st.stamp, done = st.done, heap = st.heap, trf = st.tr;
  const cur = ++st.cur; heap.n = 0;
  const collect = opt.collect || null; let nc = 0;
  stamp[src] = cur; cost[src] = 0; pred[src] = -1; dist[src] = 0; time[src] = 0; done[src] = 0; trf[src] = 0;
  heap.push(0, src);
  let found = false;
  while (heap.n > 0) {
    const v = heap.pop();
    if (done[v]) continue;
    done[v] = 1;
    if (collect) collect[nc++] = v;
    if (v === target) { found = true; break; }
    const cv = cost[v], dv = dist[v], tv = time[v];
    if (dv > maxDist || tv > maxTime) continue;
    for (let j = adjOff[v], je = adjOff[v + 1]; j < je; j++) {
      const a = adj[j], e = a >> 1, d = a & 1;
      let c = (d ^ (rev ? 1 : 0)) ? costB[e] : costF[e];
      if (c === Infinity || (rideOnly && (eattr[e] & 15) === 8)) continue;
      if (penF !== 1 && pen[e] === penId) c *= penF;
      const w = d ? eu[e] : ev[e];
      const nc2 = cv + c;
      if (stamp[w] !== cur) { stamp[w] = cur; done[w] = 0; }
      else if (done[w] || cost[w] <= nc2) continue;
      cost[w] = nc2; pred[w] = a;
      const boat = (eattr[e] & 15) === 8;
      dist[w] = dv + (boat ? 0 : elen[e]); trf[w] = boat ? 1 : trf[v];
      time[w] = tv + ((d ^ (rev ? 1 : 0)) ? timeB[e] : timeF[e]);
      let h = 0;
      if (hArr) { h = hSt[w] === hCur ? hArr[w] : 1e9; }
      else if (geo) { const dx = (vx[w] - tx) * kx, dy = vy[w] - ty; h = Math.sqrt(dx * dx + dy * dy) * hk; }
      heap.push(nc2 + h, w);
    }
  }
  st.nSettled = nc;
  return found;
}
// path from search state as list of steps (edge<<1 | travelDir), in travel order
function pathTo(st, v, rev) {
  const { eu, ev } = G, out = [];
  while (st.pred[v] >= 0) {
    const a = st.pred[v], e = a >> 1, d = a & 1;
    out.push(rev ? (e << 1) | (d ^ 1) : a);
    v = d ? ev[e] : eu[e];
  }
  if (!rev) out.reverse();
  return out;
}
const reached = (st, v) => st.stamp[v] === st.cur && st.done[v] === 1;
function markPen(steps) { const pen = G.pen, id = G.penId; for (let i = 0; i < steps.length; i++) pen[steps[i] >> 1] = id; }
function stepsMetric(steps) {
  const { elen, eattr, timeF, timeB } = G; let d = 0, t = 0;
  for (const s of steps) { const e = s >> 1; if ((eattr[e] & 15) !== 8) d += elen[e]; t += (s & 1) ? timeB[e] : timeF[e]; }
  return { d, t };
}

let S_fwd, S_rev, S_rr, S_a, S_b, S_c, collectBuf;
function ensureStates() { if (!S_fwd) { S_fwd = newState(); S_rev = newState(); S_rr = newState(); S_a = newState(); S_b = newState(); S_c = newState(); collectBuf = new Int32Array(G.NV); } }

function routeBetween(a, b, penF, rideOnly) {
  if (a === b) return [];
  const ok = search(S_c, a, { target: b, geo: true, penF: penF || 1, rideOnly: !!rideOnly });
  return ok ? pathTo(S_c, b, false) : null;
}
// route through an ordered list of vertices; later legs are discouraged from re-using earlier ones
function routeVia(pts, closed) {
  ensureStates();
  G.penId++;
  const legs = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const leg = routeBetween(pts[i], pts[i + 1], i > 0 ? 2.2 : 1);
    if (!leg) return null;
    markPen(leg); legs.push(leg);
  }
  return legs;
}

// ---------------------------------------------------------------- route assembly + analysis
// drop out-and-back stubs where a turning point sits off the through-route
function trimSpurs(legs, ctrl) {
  const { eu, ev } = G;
  for (let i = 0; i + 1 < legs.length; i++) {
    const a = legs[i], b = legs[i + 1]; let cut = 0;
    while (a.length - cut > 1 && b.length - cut > 1 && (a[a.length - 1 - cut] >> 1) === (b[cut] >> 1) && ((a[a.length - 1 - cut] ^ b[cut]) & 1)) cut++;
    if (cut) { a.length -= cut; b.splice(0, cut); const s = b[0]; ctrl[i + 1] = (s & 1) ? ev[s >> 1] : eu[s >> 1]; }
  }
}
function buildRoute(legs, ctrl, meta) {
  if (ctrl && ctrl.length === legs.length + 1 && !(meta && meta.keepSpurs)) { ctrl = ctrl.slice(); legs = legs.map(l => l.slice()); trimSpurs(legs, ctrl); }
  const { eu, ev, eattr, ename, names, goff, gx, gy, gz, vx, vy, vz, elen, timeF, timeB, KY, KXB, hdr } = G;
  let n = 1; for (const leg of legs) for (const s of leg) n += goff[(s >> 1) + 1] - goff[s >> 1] + 1;
  const xs = new Int32Array(n), ys = new Int32Array(n), zs = new Float32Array(n), ds = new Float32Array(n), ts = new Float32Array(n), at = new Uint8Array(n);
  const first = legs.find(l => l.length);
  if (!first) return null;
  const s0 = first[0], v0 = (s0 & 1) ? ev[s0 >> 1] : eu[s0 >> 1];
  xs[0] = vx[v0]; ys[0] = vy[v0]; zs[0] = vz[v0];
  let k = 1, D = 0, T = 0, ferryT = 0, ferryD = 0, sigs = 0;
  let ruralD = 0, nhD = 0, litD = 0; const vden = G.vden;
  const surfD = [0, 0, 0], kindD = [0, 0, 0, 0, 0, 0, 0], bridges = new Set(), ferries = [], trains = [], ctrlIdx = [0], steps = [];
  const fl = [], br = [];  // ferry legs and bridge entries, for timetable checks
  const stretches = [];   // merged by road name: {name, i0, d0, cls}
  for (let li = 0; li < legs.length; li++) {
    for (const s of legs[li]) {
      const e = s >> 1, back = s & 1, a = eattr[e], cls = a & 15, surf = (a >> 4) & 3, inf = (a >> 6) & 3, bid = (a >> 13) & 7;
      const isFerry = cls === 8, L = elen[e], t = back ? timeB[e] : timeF[e];
      const isTrain = isFerry && surf === 1;
      const code = isFerry ? (isTrain ? 254 : 255) : (cls | surf << 4 | inf << 6);
      // kind buckets: 0 bike path, 1 bike lane, 2 quiet street, 3 minor road, 4 busy road, 5 gravel or fire road, 6 singletrack
      let kind;
      if (cls === 7 && surf > 0) kind = 6; else if (surf > 0 || cls === 6) kind = 5; else if (cls === 0) kind = 0; else if (inf >= 2) kind = 1; else if (cls === 1 || cls === 9 || cls === 7) kind = 2; else if (cls === 2) kind = 3; else kind = 4;
      if (isFerry) { ferryT += t; ferryD += L; (isTrain ? trains : ferries).push(names[ename[e]]); }
      else { surfD[surf] += L; kindD[kind] += L; if (vden[eu[e]] === 0) ruralD += L; sigs += Math.min((a >> 20) & 15, 2 * Math.ceil(L / 110)) >> 1; if (cls === 5) nhD += L; if ((a >> 11) & 1) litD += L; }
      if (bid) bridges.add(bid);
      const nm = ename[e];
      const lastS = stretches[stretches.length - 1];
      if (!lastS || lastS.nm !== nm || lastS.ferry !== isFerry) stretches.push({ nm, name: names[nm], i0: k - 1, d0: D, cls, ferry: isFerry, kind });
      const g0 = goff[e], g1 = goff[e + 1], np = g1 - g0;
      const vEnd = back ? eu[e] : ev[e];
      const kx = KXB * Math.cos(ys[k - 1] * 1e-5 * 0.0174533);
      let segStartD = D, segLen = 0;
      const kStart = k;
      for (let q = 0; q <= np; q++) {
        let X, Y, Z;
        if (q === np) { X = vx[vEnd]; Y = vy[vEnd]; Z = vz[vEnd]; }
        else { const j = back ? g1 - 1 - q : g0 + q; X = gx[j]; Y = gy[j]; Z = gz[j]; }
        const dx = (X - xs[k - 1]) * kx, dy = (Y - ys[k - 1]) * KY, dl = Math.sqrt(dx * dx + dy * dy);
        segLen += dl;
        xs[k] = X; ys[k] = Y; zs[k] = Z; at[k] = code;
        ds[k] = isFerry ? D : segStartD + segLen;
        k++;
      }
      if (isFerry) fl.push({ e, back, i0: kStart - 1, i1: k - 1, name: names[ename[e]], train: isTrain });
      if (bid && !(br.length && br[br.length - 1].id === bid && kStart - 1 - br[br.length - 1].i1 < 3)) br.push({ id: bid, i: kStart - 1, i1: k - 1 }); else if (bid) br[br.length - 1].i1 = k - 1;
      // distribute time along the edge proportionally to distance
      for (let q = kStart; q < k; q++) ts[q] = T + t * (segLen > 0 ? ((isFerry ? (q - kStart + 1) / (k - kStart) : (ds[q] - segStartD) / segLen)) : 1);
      if (!isFerry) D += L; T += t;
      if (!isFerry) for (let q = kStart; q < k; q++) ds[q] = segStartD + (ds[q] - segStartD) * (L / (segLen || 1));
    }
    ctrlIdx.push(k - 1);
  }
  at[0] = at[1];
  const N = k;
  // elevation gain with hysteresis
  const TH = 2.5; let asc = 0, desc = 0, ref = zs[0], maxEl = -1e9, minEl = 1e9;
  for (let i = 0; i < N; i++) {
    if (zs[i] < 0 && zs[i] > -8) zs[i] = 0;
    const z = zs[i]; if (z > maxEl) maxEl = z; if (z < minEl) minEl = z;
    if (at[i] >= 254) { ref = z; continue; }
    const dz = z - ref;
    if (dz > TH) { asc += dz; ref = z; } else if (dz < -TH) { desc -= dz; ref = z; }
  }
  // max sustained grade over ~150 m windows
  let maxGrade = 0;
  for (let i = 0, j = 0; i < N; i++) {
    while (j < N - 1 && ds[j] - ds[i] < 150) j++;
    const dd = ds[j] - ds[i]; if (dd >= 120) { const g = (zs[j] - zs[i]) / dd; if (g > maxGrade) maxGrade = g; }
  }
  const climbs = findClimbs(xs, ys, zs, ds, at, N, stretches);
  const cues = buildCues(stretches, xs, ys, ds, N, KY, KXB);
  // top roads by distance
  const byName = new Map();
  for (let i = 0; i < stretches.length; i++) {
    const s = stretches[i]; if (!s.name || s.ferry) continue;
    const d1 = i + 1 < stretches.length ? stretches[i + 1].d0 : D;
    byName.set(s.name, (byName.get(s.name) || 0) + d1 - s.d0);
  }
  const roads = [...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => ({ name: x[0], d: x[1] }));
  // farthest point from start
  let far = 0, farD = 0; const kx0 = Math.cos(ys[0] * 1e-5 * 0.0174533);
  for (let i = 0; i < N; i += 4) { const dx = (xs[i] - xs[0]) * kx0, dy = ys[i] - ys[0], d = dx * dx + dy * dy; if (d > farD) { farD = d; far = i; } }
  // how round is it: 4*pi*area / perimeter^2 (1 = circle, ~0 = out-and-back)
  let area2 = 0; const ky0 = 1.11;
  for (let i = 1; i < N; i++) area2 += ((xs[i - 1] - xs[0]) * kx0 * ky0) * ((ys[i] - ys[0]) * ky0) - ((xs[i] - xs[0]) * kx0 * ky0) * ((ys[i - 1] - ys[0]) * ky0);
  const round = D > 0 ? Math.min(1, 4 * Math.PI * Math.abs(area2) * 0.5 / (D * D)) : 0;
  const farB = Math.atan2((xs[far] - xs[0]) * kx0, ys[far] - ys[0]);
  return {
    round, farB,
    n: N, xs: xs.slice(0, N), ys: ys.slice(0, N), zs: zs.slice(0, N), ds: ds.slice(0, N), ts: ts.slice(0, N), at: at.slice(0, N),
    ctrl, ctrlIdx, meta: meta || {},
    stats: { dist: D, time: T, ferryTime: ferryT, ferryDist: ferryD, asc, desc, maxEl, minEl, maxGrade, rural: ruralD, nh: nhD, lit: litD, surf: surfD, kind: kindD, bridges: [...bridges], ferries, trains, signals: sigs },
    climbs, cues, roads, far: [xs[far] * 1e-5, ys[far] * 1e-5], st: stretches.map(s => [s.i0, s.name]), fl, br,
  };
}
function findClimbs(xs, ys, zs, ds, at, N, stretches) {
  // resample to 50 m, smooth lightly, then find sustained rises
  const D = ds[N - 1]; if (D < 500) return [];
  const M = Math.floor(D / 50) + 1, z = new Float32Array(M);
  for (let i = 0, j = 0; i < M; i++) { const d = i * 50; while (j < N - 2 && ds[j + 1] < d) j++; const span = ds[j + 1] - ds[j]; z[i] = span > 0 ? zs[j] + (zs[j + 1] - zs[j]) * Math.min(1, Math.max(0, (d - ds[j]) / span)) : zs[j]; }
  const out = []; let i = 0;
  while (i < M - 1) {
    if (z[i + 1] <= z[i]) { i++; continue; }
    let start = i, top = i, j = i;
    // extend while we do not lose more than max(12 m, 20% of gain) from the running top
    while (j < M - 1) {
      j++;
      if (z[j] > z[top]) top = j;
      const gain = z[top] - z[start];
      if (z[top] - z[j] > Math.max(12, gain * 0.2) || (j - top) * 50 > 1500) break;
    }
    const gain = z[top] - z[start], len = (top - start) * 50;
    if (gain >= 30 && len >= 400 && gain / len >= 0.025) {
      // trim flat lead-in
      let s2 = start; while (s2 < top - 4 && z[s2 + 4] - z[s2] < 3) s2++;
      const len2 = (top - s2) * 50, gain2 = z[top] - z[s2], grade = gain2 / len2;
      let mx = 0; for (let q = s2; q + 4 <= top; q++) { const g = (z[q + 4] - z[q]) / 200; if (g > mx) mx = g; }
      const score = len2 * grade * 100;
      const cat = score >= 80000 ? 'HC' : score >= 64000 ? '1' : score >= 32000 ? '2' : score >= 16000 ? '3' : score >= 8000 ? '4' : '';
      // dominant road name
      const d0 = s2 * 50, d1 = top * 50; const nm = new Map();
      for (let q = 0; q < stretches.length; q++) { const a = stretches[q].d0, b = q + 1 < stretches.length ? stretches[q + 1].d0 : D; const ov = Math.min(b, d1) - Math.max(a, d0); if (ov > 0 && stretches[q].name) nm.set(stretches[q].name, (nm.get(stretches[q].name) || 0) + ov); }
      const name = [...nm.entries()].sort((a, b) => b[1] - a[1])[0];
      out.push({ d0, d1, gain: gain2, len: len2, grade, maxGrade: mx, cat, name: name ? name[0] : '' });
      i = top;
    } else i = Math.max(i + 1, top);
  }
  return out;
}
function buildCues(st, xs, ys, ds, N, KY, KXB) {
  const kx = KXB * Math.cos(ys[0] * 1e-5 * 0.0174533), D = ds[N - 1];
  const bearing = (i, j) => Math.atan2((xs[j] - xs[i]) * kx, (ys[j] - ys[i]) * KY) * 180 / Math.PI;
  const look = (i, dir) => { let j = i; while (j + dir >= 0 && j + dir < N && Math.abs(ds[j] - ds[i]) < 35) j += dir; return j; };
  const raw = [];
  for (let q = 1; q < st.length; q++) {
    const s = st[q], p = st[q - 1], len = (q + 1 < st.length ? st[q + 1].d0 : D) - s.d0;
    if (s.ferry) { raw.push({ d: s.d0, i: s.i0, type: 'ferry', name: s.name, keep: true }); continue; }
    if (p.ferry) { raw.push({ d: s.d0, i: s.i0, type: 'land', name: s.name, keep: true }); continue; }
    const i = s.i0; if (i <= 0 || i >= N - 1 || s.name === p.name) continue;
    const a = look(i, -1), b = look(i, 1); if (a === i || b === i) continue;
    let turn = bearing(i, b) - bearing(a, i); while (turn > 180) turn -= 360; while (turn < -180) turn += 360;
    const at = Math.abs(turn);
    if (!s.name && (len < 160 || at < 55)) continue;        // unnamed connector
    if (s.name && len < 45 && at < 55) continue;             // sliver of another street at a junction
    if (at < 25 && s.name && len < 400) continue;
    const type = at < 25 ? 'straight' : at < 55 ? (turn > 0 ? 'slight-right' : 'slight-left') : at < 130 ? (turn > 0 ? 'right' : 'left') : (turn > 0 ? 'sharp-right' : 'sharp-left');
    raw.push({ d: s.d0, i, type, name: s.name, at, len });
  }
  // two cues within a few metres of each other are one manoeuvre: keep the one that names the road you end up on
  const cues = [{ d: 0, i: 0, type: 'start', name: st[0] ? st[0].name : '' }];
  for (let k = 0; k < raw.length; k++) {
    const c = raw[k], nx = raw[k + 1];
    if (!c.keep && nx && !nx.keep && nx.d - c.d < 40) { if (nx.at < c.at && c.name) { nx.type = c.type; nx.at = c.at; } if (!nx.name) nx.name = c.name; continue; }
    const pv = cues[cues.length - 1];
    if (!c.keep && pv.name && pv.name === c.name && c.at < 55) continue;
    cues.push({ d: c.d, i: c.i, type: c.type, name: c.name });
  }
  cues.push({ d: D, i: N - 1, type: 'finish', name: '' });
  return cues;
}

// ---------------------------------------------------------------- planning
const yieldNow = () => new Promise(r => setTimeout(r, 0));
function jaccard(a, b) { let inter = 0; for (const e of a) if (b.has(e)) inter++; return inter / (a.size + b.size - inter || 1); }
function edgeSet(legs) { const s = new Set(); for (const l of legs) for (const x of l) s.add(x >> 1); return s; }
function overlapFrac(legs) {
  const { elen, eattr } = G; const seen = new Set(); let dup = 0, tot = 0;
  for (const l of legs) for (const x of l) { const e = x >> 1; if ((eattr[e] & 15) === 8) continue; tot += elen[e]; if (seen.has(e)) dup += elen[e]; else seen.add(e); }
  return tot ? dup / tot : 0;
}
function vertexQuality(v) {
  // lower is better: prefer junctions on calm, paved, through roads
  const { adjOff, adj, eattr, costF, costB } = G; let best = 9, deg = 0;
  for (let j = adjOff[v]; j < adjOff[v + 1]; j++) {
    const e = adj[j] >> 1, a = eattr[e], cls = a & 15, surf = (a >> 4) & 3, inf = (a >> 6) & 3;
    if (costF[e] === Infinity && costB[e] === Infinity) continue;
    deg++;
    let q = cls === 0 ? 0.2 : cls === 1 ? 0.5 : cls === 2 ? 0 : cls === 3 ? 0.6 : cls === 4 ? 1.2 : 3;
    if (inf >= 2) q -= 0.3; if (surf) q += P.surface === 2 ? -0.4 : 0.7; if (cls === 8 || cls === 9) q = 9;
    if (q < best) best = q;
  }
  if (deg <= 1) best += 3;
  return best;
}

async function plan(req, emit) {
  ensureStates();
  const my = ++planSeq;
  const { vx, vy, NV } = G;
  req.start = fixV(req.start); req.vias = (req.vias || []).map(fixV); if (req.end >= 0) req.end = fixV(req.end);
  const S = req.start, vias = req.vias || [], useTime = req.targetType === 'time';
  const target = req.target;                    // metres or seconds
  const M = (st) => useTime ? st.time : st.dist;
  const cands = [];
  const accept = (legs, ctrl, meta) => {
    const r = buildRoute(legs, ctrl, meta); if (!r) return null;
    r.es = edgeSet(legs); r.overlap = overlapFrac(legs);
    const got = useTime ? r.stats.time : r.stats.dist;
    r.err = (got - target) / target;
    return r;
  };
  if (req.shape === 'oneway') {
    const pts = [S, ...vias, req.end];
    G.penId++;
    const legs = routeVia(pts); if (!legs) { emit({ t: 'done', id: req.id, n: 0, reason: 'noroute' }); return; }
    const r1 = accept(legs, pts, { shape: 'oneway' }); emit({ t: 'cand', id: req.id, route: strip(r1), rank: 0 });
    const got = [r1];
    if (r1.fl.length) {
      // boats or trains made the first answer; also offer riding the whole way
      const legsR = []; let okR = true;
      for (let i = 0; i + 1 < pts.length; i++) { const l = routeBetween(pts[i], pts[i + 1], 1, true); if (!l) { okR = false; break; } legsR.push(l); }
      if (okR) { const rr = accept(legsR, pts, { shape: 'oneway' }); if (rr) { got.push(rr); emit({ t: 'cand', id: req.id, route: strip(rr), rank: 1 }); } }
    }
    for (let alt = 0; alt < 2 && got.length < 3; alt++) {
      await yieldNow(); if (my !== planSeq) return;
      G.penId++; for (const g of got) for (const e of g.es) G.pen[e] = G.penId;
      const legs2 = []; let ok = true;
      for (let i = 0; i + 1 < pts.length; i++) { const l = routeBetween(pts[i], pts[i + 1], 1.7 + alt * 0.6); if (!l) { ok = false; break; } legs2.push(l); }
      if (!ok) break;
      const r2 = accept(legs2, pts, { shape: 'oneway' });
      if (r2.stats.time > r1.stats.time * 1.7 + 900) continue;
      if (got.some(g => jaccard(g.es, r2.es) > 0.7)) continue;
      got.push(r2); emit({ t: 'cand', id: req.id, route: strip(r2), rank: got.length - 1 });
    }
    emit({ t: 'done', id: req.id, n: got.length }); return;
  }
  // --- trees from the start
  const bound = req.shape === 'outback' ? target * 0.56 : target * 0.75;
  const bopt = useTime ? { maxTime: bound } : { maxDist: bound };
  search(S_fwd, S, bopt);
  search(S_rev, S, Object.assign({ rev: true }, bopt));
  const transit = P.ferries || P.trains;
  if (transit && req.shape === 'loop') search(S_rr, S, Object.assign({ rev: true, rideOnly: true }, bopt));
  const modes = [{ st: S_rev, m: M(S_rev), ride: false }].concat(transit ? [{ st: S_rr, m: M(S_rr), ride: true }] : []);
  const mF = M(S_fwd), mR = M(S_rev);
  emit({ t: 'progress', id: req.id, done: 0, total: 1, phase: 'explore' });
  await yieldNow(); if (my !== planSeq) return;
  const kx = Math.cos(vy[S] * 1e-5 * 0.0174533);
  const seed = req.seed || 0, rot = (seed % 3) * (2 * Math.PI / 16 / 3);
  const bearingOf = (v) => { let a = Math.atan2((vx[v] - vx[S]) * kx, vy[v] - vy[S]) + rot; if (a > Math.PI) a -= 2 * Math.PI; return a; };
  const NB = 16;
  const emitTop = (final) => {
    // rank + diversify
    const scored = cands.map(r => ({ r, s: scoreRoute(r, req) })).sort((a, b) => a.s - b.s);
    const pick = [];
    const want = req.count || 4;
    // greedy: best first, then the best of what is left after charging for looking like something already picked
    const pool = scored.slice(0, 60);
    while (pick.length < want && pool.length) {
      let bi = -1, bs = Infinity;
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i]; let sim = 0;
        for (const p of pick) {
          const j = jaccard(p.r.es, c.r.es); let da = Math.abs(p.r.farB - c.r.farB); if (da > Math.PI) da = 2 * Math.PI - da;
          const bsim = req.shape === 'oneway' ? 0 : (1 - Math.min(da, 1.2) / 1.2) * 0.75;
          sim = Math.max(sim, j, bsim);
        }
        if (sim > 0.8) continue;
        const adj = c.s + sim * 1.6;
        if (adj < bs) { bs = adj; bi = i; }
      }
      if (bi < 0) break;
      pick.push(pool[bi]); pool.splice(bi, 1);
    }
    if ((P.ferries || P.trains) && pick.length) {
      // with boats or trains allowed, show at least one route that uses them and at least one that does not
      const need = !pick.some(p => p.r.fl.length) ? scored.find(c => c.r.fl.length && Math.abs(c.r.err) < 0.08) : !pick.some(p => !p.r.fl.length) ? scored.find(c => !c.r.fl.length && Math.abs(c.r.err) < 0.08) : null;
      if (need && !pick.includes(need)) { if (pick.length >= want) pick[pick.length - 1] = need; else pick.push(need); }
    }
    emit({ t: 'top', id: req.id, routes: pick.map(p => strip(p.r)), final: !!final });
  };

  if (req.shape === 'outback') {
    // turnaround points at half the target, one per direction
    const half = target / 2, best = new Array(NB).fill(null);
    for (let v = 0; v < NV; v++) {
      if (!reached(S_fwd, v) || !reached(S_rev, v)) continue;
      const m = (mF[v] + mR[v]) / 2; if (Math.abs(m - half) > half * 0.03) continue;
      const b = Math.floor(((bearingOf(v) + Math.PI) / (2 * Math.PI)) * NB) % NB;
      const q = vertexQuality(v) + (S_fwd.cost[v] / (S_fwd.time[v] + 1)) * 2;
      if (!best[b] || q < best[b].q) best[b] = { v, q };
    }
    for (let b = 0; b < NB; b++) {
      if (!best[b]) continue;
      let ctrl = [S, ...vias, best[b].v, S], legs;
      if (vias.length) { legs = routeVia(ctrl); if (!legs) continue; }
      else legs = [pathTo(S_fwd, best[b].v, false), pathTo(S_rev, best[b].v, true)];
      const r = accept(legs, ctrl, { shape: 'outback', bearing: b, keepSpurs: true }); if (r) cands.push(r);
    }
    emitTop(true); emit({ t: 'done', id: req.id, n: cands.length }); return;
  }

  // --- loops
  // anchor = last fixed point before the free part of the loop
  let fixedLegs = [], anchor = S, mFixed = 0;
  if (vias.length) {
    const pts = [S, ...vias]; fixedLegs = routeVia(pts);
    if (!fixedLegs) { emit({ t: 'done', id: req.id, n: 0, reason: 'noroute' }); return; }
    anchor = vias[vias.length - 1];
    for (const l of fixedLegs) { const mm = stepsMetric(l); mFixed += useTime ? mm.t : mm.d; }
  }
  const P1s = [];
  if (vias.length) {
    if (!reached(S_rev, anchor) && mFixed < target * 0.75) { /* anchor outside tree: enlarge */ search(S_rev, S, { rev: true }); }
    P1s.push({ v: anchor, m1: mFixed, legs: fixedLegs, ctrl: [S, ...vias] });
    // if the waypoint is already about half the target away, the best we can do is a different way home
  } else {
    for (const f of [[0.31, 0.24, 0.37], [0.28, 0.35, 0.21], [0.33, 0.26, 0.4]][seed % 3]) {
      const r = target * f, best = new Array(NB).fill(null);
      for (let v = 0; v < NV; v++) {
        if (!reached(S_fwd, v)) continue;
        const m = mF[v]; if (m < r * 0.94 || m > r * 1.06) continue;
        if (!reached(S_rev, v)) continue;
        const b = Math.floor(((bearingOf(v) + Math.PI) / (2 * Math.PI)) * NB) % NB;
        const dx = (vx[v] - vx[S]) * kx, dy = vy[v] - vy[S], crow = Math.sqrt(dx * dx + dy * dy) * 1.11;
        const q = vertexQuality(v) + (S_fwd.cost[v] / (S_fwd.time[v] + 1)) * 2.5 - (useTime ? 0 : crow / (m + 1)) * 1.5;
        if (!best[b] || q < best[b].q) best[b] = { v, q, b };
      }
      // interleave bearings so early results are diverse
      const order = []; for (let i = 0; i < NB; i++) order.push((i * 5 + (f > 0.3 ? 0 : 2)) % NB);
      for (const b of order) if (best[b]) P1s.push({ v: best[b].v, m1: mF[best[b].v], legs: [pathTo(S_fwd, best[b].v, false)], ctrl: [S, best[b].v], b, f });
    }
  }
  const total = P1s.length; let doneN = 0, lastEmit = Date.now();
  const t0 = Date.now(), budget = req.budgetMs || 6000;
  for (const p1 of P1s) {
    await yieldNow(); if (my !== planSeq) return;
    doneN++;
    if (Date.now() - t0 > budget && cands.length >= 4) break;
    const remain = target - p1.m1;
    if (remain <= 0) {
      // waypoint beyond half-range: return a different way
      G.penId++; for (const l of p1.legs) markPen(l);
      const back = search(S_c, p1.v, { target: S, geo: true, penF: 3 }) ? pathTo(S_c, S, false) : null;
      if (back) { const r = accept([...p1.legs, back], [...p1.ctrl, S], { shape: 'loop', over: true }); if (r) cands.push(r); }
      continue;
    }
    // explore from P1, discouraging the way we came
    G.penId++; for (const l of p1.legs) markPen(l);
    const maxM = Math.max(remain * 0.9, 0);
    search(S_a, p1.v, Object.assign({ penF: 2.5, collect: collectBuf, rideOnly: true }, useTime ? { maxTime: maxM } : { maxDist: maxM }));
    const mA = M(S_a), nS = S_a.nSettled;
    const x1 = (vx[p1.v] - vx[S]) * kx, y1 = vy[p1.v] - vy[S];
    const sideBest = [null, null];
    const minBack = vias.length ? remain * 0.2 : p1.m1 * 0.55;
    for (const RV of modes) {
    if (RV.ride && (doneN % 2 === 0 || S_fwd.tr[p1.v] || vias.length)) continue;
    const pickP2 = (tgt, side, tol, skip) => {
      let best = null;
      for (let i = 0; i < nS; i++) {
        const w = collectBuf[i]; if (!reached(RV.st, w)) continue;
        const tot = p1.m1 + mA[w] + RV.m[w]; if (Math.abs(tot - tgt) > target * tol) continue;
        if (mA[w] < remain * 0.12 || (RV.m[w] < minBack && !RV.st.tr[w])) continue;   // a short ride home is fine when a boat or train covers the rest
        const x2 = (vx[w] - vx[S]) * kx, y2 = vy[w] - vy[S];
        const cross = x1 * y2 - y1 * x2; if ((cross > 0 ? 0 : 1) !== side) continue;
        const bk = Math.floor(((Math.atan2(x2, y2) + Math.PI) / (2 * Math.PI)) * 12) % 12; if (skip && skip.has(bk)) continue;
        const area = Math.abs(cross) * 0.5 * 1.11 * 1.11;                // m^2
        const stress = (S_a.cost[w] + RV.st.cost[w]) / (S_a.time[w] + RV.st.time[w] + 1);
        const round = useTime ? 0 : area / (0.0285 * target * target);
        const q = stress * 1.0 - Math.min(1.2, round) * 0.55 + vertexQuality(w) * 0.12;
        if (!best || q < best.q) best = { w, q, tot, bk };
      }
      return best;
    };
    const variants = vias.length ? 3 : 1;
    for (let side = 0; side < 2; side++) for (let vr = 0, skip = new Set(); vr < variants; vr++) {
      let tgt = target, got = null;
      for (let iter = 0; iter < 3; iter++) {
        const p2 = pickP2(tgt, side, iter === 0 ? 0.02 : 0.012, iter === 0 ? skip : null); if (!p2) break;
        if (iter === 0) { skip.add(p2.bk); skip.add((p2.bk + 1) % 12); skip.add((p2.bk + 11) % 12); }
        const leg2 = pathTo(S_a, p2.w, false);
        // way home: exact lower bound from the reverse tree, avoid what we already rode
        const keep = G.penId; G.penId++; for (const l of p1.legs) markPen(l); markPen(leg2);
        const ok = search(S_b, p2.w, { target: S, hArr: RV.st.cost, hStamp: RV.st.stamp, hCur: RV.st.cur, penF: 3, rideOnly: RV.ride });
        const leg3 = ok ? pathTo(S_b, S, false) : null;
        G.penId = keep + 1;   // keep later penalties distinct
        if (!leg3) break;
        const r = accept([...p1.legs, leg2, leg3], [...p1.ctrl, p2.w, S], { shape: 'loop', bearing: p1.b, side });
        if (!r) break;
        if (!got || Math.abs(r.err) < Math.abs(got.err)) got = r;
        if (Math.abs(r.err) < 0.035) break;
        tgt -= r.err * target * 0.9;
      }
      // restore penalties for the next side (penId moved on, so re-mark)
      G.penId++; for (const l of p1.legs) markPen(l);
      if (got) cands.push(got);
    }
    }
    if (Date.now() - lastEmit > 450 && cands.length) { emitTop(false); lastEmit = Date.now(); }
    emit({ t: 'progress', id: req.id, done: doneN, total, phase: 'loops' });
  }
  if (my !== planSeq) return;
  emitTop(true);
  emit({ t: 'done', id: req.id, n: cands.length });
}
function scoreRoute(r, req) {
  const s = r.stats, moving = s.time - s.ferryTime, d = s.dist || 1;
  const busy = s.kind[4] / d, unp = (s.kind[5] + s.kind[6]) / d, nice = (s.kind[0] + s.kind[1] * 0.6 + s.kind[2] * 0.4 + s.kind[3] * 0.5) / d;
  let sc = Math.abs(r.err) * 6 + r.overlap * 3.2 + busy * 2.2 - nice * 0.5 - (s.rural / d) * 0.5 * (0.4 + P.traffic) + (s.nh / d) * (P.nh ? 6 : 1.5);
  if (P.surface === 0) sc += unp * 3; else if (P.surface === 2) sc -= Math.min(unp, 0.7) * 2.4;
  const climbRate = s.asc / (d / 1000);     // m per km
  if (P.hills < 0) sc += climbRate * 0.08 * -P.hills; else if (P.hills > 0) sc -= Math.min(climbRate, 28) * 0.06 * P.hills;
  if (req.maxTime && s.time > req.maxTime) sc += (s.time / req.maxTime - 1) * 12;
  if (req.maxClimb && s.asc > req.maxClimb) sc += (s.asc / req.maxClimb - 1) * 8;
  if (r.fl.length) sc += 0.15 + (r.fl.length - 1) * 1.3;
  if (req.sched && r.fl.length) {
    // real boats on the ride day: long waits cost, a missed last boat costs a lot
    let shift = 0;
    for (const f of r.fl) {
      const t = req.sched.trips[f.e]; if (!t) continue;
      const at = req.sched.roll + (r.ts[f.i0] + shift) / 60, list = f.back ? t.b : t.f; let nx = null;
      for (const x of list) if (x[0] >= at + 3) { nx = x; break; }
      if (!nx) { sc += 6; continue; }
      const wait = nx[0] - at; if (wait > 15) sc += Math.min(3, (wait - 15) / 40);
      shift += (nx[1] - at) * 60 - (r.ts[f.i1] - r.ts[f.i0]);
    }
  }
  if (r.meta.shape === 'loop') sc += (0.3 - Math.min(0.3, r.round)) * 4;
  if (req.seed) sc += (((r.stats.dist * 7919 + req.seed * 104729) % 1000) / 1000) * 0.5;
  return sc;
}
function strip(r) { const o = Object.assign({}, r); delete o.es; return o; }

// re-route an edited route through explicit control points
function reroute(req) {
  ensureStates();
  req.ctrl = req.ctrl.map(fixV);
  const legs = routeVia(req.ctrl); if (!legs) return null;
  const r = buildRoute(legs, req.ctrl, Object.assign({ shape: 'custom' }, req.meta, { keepSpurs: true }));
  if (r) { r.overlap = overlapFrac(legs); r.err = 0; }
  return r;
}

// street names for map labels in a viewport
function streets(w, s, e, n) {
  const { grid, adjOff, adj, ename, names, eu, ev, eattr, goff, gx, gy, vx, vy } = G, { minx, miny, gw, gh, CELL, cellOff, cellV } = grid;
  const x0 = Math.max(0, Math.floor((w * 1e5 - minx) / CELL)), x1 = Math.min(gw - 1, Math.floor((e * 1e5 - minx) / CELL)), y0 = Math.max(0, Math.floor((s * 1e5 - miny) / CELL)), y1 = Math.min(gh - 1, Math.floor((n * 1e5 - miny) / CELL));
  const list = [];
  for (let yy = y0; yy <= y1 && list.length < 1400; yy++) for (let xx = x0; xx <= x1; xx++) {
    const c = yy * gw + xx;
    for (let j = cellOff[c]; j < cellOff[c + 1]; j++) {
      const v = cellV[j];
      for (let q = adjOff[v]; q < adjOff[v + 1]; q++) {
        if (adj[q] & 1) continue;
        const ed = adj[q] >> 1; if (!ename[ed] || (eattr[ed] & 15) >= 8) continue;
        const co = [[vx[v] * 1e-5, vy[v] * 1e-5]];
        for (let g = goff[ed]; g < goff[ed + 1]; g++) co.push([gx[g] * 1e-5, gy[g] * 1e-5]);
        co.push([vx[ev[ed]] * 1e-5, vy[ev[ed]] * 1e-5]);
        list.push({ n: names[ename[ed]], c: co });
      }
    }
  }
  return list;
}
// every bike path (kind 0) and bike-lane street (kind 1), packed
function network() {
  const { NE, eattr, eu, ev, goff, gx, gy, vx, vy } = G; let ne = 0, np = 0;
  const pick = (a) => { const cls = a & 15, surf = (a >> 4) & 3, inf = (a >> 6) & 3; return surf === 0 && cls === 0 ? 0 : (surf === 0 && inf >= 2 && cls <= 5 ? 1 : -1); };
  for (let e = 0; e < NE; e++) if (pick(eattr[e]) >= 0) { ne++; np += goff[e + 1] - goff[e] + 2; }
  const xy = new Int32Array(np * 2), off = new Uint32Array(ne + 1), kind = new Uint8Array(ne); let k = 0, p = 0;
  for (let e = 0; e < NE; e++) {
    const kd = pick(eattr[e]); if (kd < 0) continue;
    off[k] = p; kind[k++] = kd;
    xy[p++] = vx[eu[e]]; xy[p++] = vy[eu[e]];
    for (let g = goff[e]; g < goff[e + 1]; g++) { xy[p++] = gx[g]; xy[p++] = gy[g]; }
    xy[p++] = vx[ev[e]]; xy[p++] = vy[ev[e]];
  }
  off[ne] = p;
  return { xy, off, kind };
}
// stats for a track that did not come from the graph (imported GPX/TCX)
function analyze(xs, ys, zsIn, name) {
  const n = xs.length, { KY, KXB } = G;
  // light smoothing of recorded elevation
  const zs = new Float32Array(n); for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { a += zsIn[j]; c++; } zs[i] = a / c; }
  const ds = new Float32Array(n), ts = new Float32Array(n), at = new Uint8Array(n).fill(2);
  const tab = speedTable(P, 0, 30); let D = 0, T = 0;
  for (let i = 1; i < n; i++) {
    const kx = KXB * Math.cos(ys[i] * 1e-5 * 0.0174533), dx = (xs[i] - xs[i - 1]) * kx, dy = (ys[i] - ys[i - 1]) * KY, L = Math.sqrt(dx * dx + dy * dy);
    D += L; ds[i] = D;
  }
  for (let i = 1, a = 0; i < n; i++) {
    while (a < i - 1 && ds[i] - ds[a] > 120) a++;
    const dd = ds[i] - ds[a], gr = dd > 5 ? (zs[i] - zs[a]) / dd : 0; let gi = Math.round((gr - GRADE0) / GSTEP); gi = gi < 0 ? 0 : gi > 100 ? 100 : gi;
    T += (ds[i] - ds[i - 1]) / tab[gi]; ts[i] = T;
  }
  const TH = 3; let asc = 0, desc = 0, ref = zs[0], maxEl = -1e9, minEl = 1e9;
  for (let i = 0; i < n; i++) { const z = zs[i]; if (z > maxEl) maxEl = z; if (z < minEl) minEl = z; const dz = z - ref; if (dz > TH) { asc += dz; ref = z; } else if (dz < -TH) { desc -= dz; ref = z; } }
  let maxGrade = 0; for (let i = 0, j = 0; i < n; i++) { while (j < n - 1 && ds[j] - ds[i] < 150) j++; const dd = ds[j] - ds[i]; if (dd >= 120) { const g = (zs[j] - zs[i]) / dd; if (g > maxGrade) maxGrade = g; } }
  const stretches = [{ nm: 0, name: '', i0: 0, d0: 0 }];
  let far = 0, farD = 0; const kx0 = Math.cos(ys[0] * 1e-5 * 0.0174533);
  for (let i = 0; i < n; i += 4) { const dx = (xs[i] - xs[0]) * kx0, dy = ys[i] - ys[0], d = dx * dx + dy * dy; if (d > farD) { farD = d; far = i; } }
  return { n, xs, ys, zs, ds, ts, at, ctrl: null, ctrlIdx: [], meta: { shape: 'custom', imported: true, name }, overlap: 0, err: 0,
    stats: { dist: D, time: T, ferryTime: 0, ferryDist: 0, asc, desc, maxEl, minEl, maxGrade, rural: 0, nh: 0, lit: 0, surf: [D, 0, 0], kind: [0, 0, 0, D, 0, 0, 0], bridges: [], ferries: [], trains: [], signals: 0 },
    climbs: findClimbs(xs, ys, zs, ds, at, n, stretches), cues: [{ d: 0, i: 0, type: 'start', name: '' }, { d: D, i: n - 1, type: 'finish', name: '' }], roads: [], far: [xs[far] * 1e-5, ys[far] * 1e-5], st: [] };
}

// ---------------------------------------------------------------- messaging
function transferList(r) { return [r.xs.buffer, r.ys.buffer, r.zs.buffer, r.ds.buffer, r.ts.buffer, r.at.buffer]; }
if (typeof self !== 'undefined' && typeof module === 'undefined') {
  self.onmessage = async (ev) => {
    const m = ev.data;
    try {
      if (m.t === 'init') { const info = loadGraph(m.graph); setProfile(m.profile || {}); postMessage({ t: 'ready', info }); }
      else if (m.t === 'profile') { setProfile(m.profile); postMessage({ t: 'profiled', id: m.id }); }
      else if (m.t === 'snap') { postMessage({ t: 'snap', id: m.id, res: snap(m.lon, m.lat, m.maxM) }); }
      else if (m.t === 'plan') { await plan(m.req, (msg) => postMessage(msg)); }
      else if (m.t === 'cancel') { planSeq++; }
      else if (m.t === 'streets') { postMessage({ t: 'streets', id: m.id, list: streets(m.w, m.s, m.e, m.n) }); }
      else if (m.t === 'network') { const r = network(); postMessage({ t: 'network', id: m.id, xy: r.xy, off: r.off, kind: r.kind }, [r.xy.buffer, r.off.buffer, r.kind.buffer]); }
      else if (m.t === 'analyze') { const r = analyze(m.xs, m.ys, m.zs, m.name); postMessage({ t: 'analyzed', id: m.id, route: r }, transferList(r)); }
      else if (m.t === 'reroute') { planSeq++; const r = reroute(m.req); postMessage({ t: 'rerouted', id: m.id, route: r }, r ? transferList(r) : []); }
    } catch (err) { postMessage({ t: 'error', id: m.id || (m.req && m.req.id), message: String(err && err.stack || err) }); }
  };
} else if (typeof module !== 'undefined') {
  module.exports = { loadGraph, setProfile, snap, plan, reroute, G, routeVia, buildRoute, ensureStates, DEFAULT_PROFILE };
}
