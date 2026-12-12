"""Routing graph for Dawnline (same binary layout Fogline's engine reads).
usage: python3 build_graph.py extract.pkl dem_src.npz out_dir
eattr bits: 0-3 class | 4-5 surface | 6-7 bike infra | 8 on-route | 9 fwd | 10 back | 11 lit | 12 speed bumps
            13-15 bridge id (unused) | 16-19 speed bucket (km/h / 10) | 20-23 signals | 24-25 lanes | 26 technical | 27 bridge/tunnel
classes: 0 cycle track, 1 residential/service, 2 tertiary/unclassified, 3 secondary, 4 primary, 5 trunk (NH),
         6 track, 7 path, 8 (unused: ferry/train), 9 walk-only (push)
"""
import sys, pickle, json, gzip, struct, math, re, time
from collections import defaultdict
import numpy as np
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from dem2 import Sampler

t0 = time.time()
def log(*a): print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)

EXCL = {'motorway', 'motorway_link', 'construction', 'proposed', 'abandoned', 'platform', 'raceway', 'bus_guideway', 'corridor',
        'elevator', 'escape', 'busway', 'via_ferrata', 'emergency_bay', 'rest_area', 'services', 'crossing', 'no', 'planned',
        'disused', 'razed', 'dismantled', 'trailhead', 'bus_stop', 'street_lamp', 'traffic_signals', 'turning_circle', 'mini_roundabout'}
CLS = {'cycleway': 0, 'residential': 1, 'living_street': 1, 'service': 1, 'road': 2, 'unclassified': 2, 'tertiary': 2, 'tertiary_link': 2,
       'secondary': 3, 'secondary_link': 3, 'primary': 4, 'primary_link': 4, 'trunk': 5, 'trunk_link': 5, 'track': 6, 'path': 7,
       'bridleway': 7, 'footway': 9, 'pedestrian': 9, 'steps': 9}
PAVED = {'asphalt', 'paved', 'concrete', 'concrete:plates', 'concrete:lanes', 'paving_stones', 'sett', 'metal', 'wood', 'chipseal',
         'bricks', 'brick', 'tarmac', 'cobblestone', 'unhewn_cobblestone', 'interlock', 'paving_stones:30', 'grass_paver'}
GRAVEL = {'compacted', 'fine_gravel', 'gravel', 'pebblestone', 'unpaved', 'rock', 'laterite', 'murram', 'stone'}
DIRT = {'dirt', 'earth', 'ground', 'mud', 'sand', 'grass', 'woodchips', 'soil', 'clay', 'dirt/sand'}
BIKE_OK = {'yes', 'designated', 'permissive', 'official'}

def kmh(v):
    if not v: return 0
    m = re.match(r'\s*(\d+(?:\.\d+)?)\s*(mph)?', v)
    if not m: return 0
    x = float(m.group(1)); return x * 1.609 if m.group(2) else x

def attrs(t):
    hw = t.get('highway')
    if hw in EXCL or hw not in CLS: return None
    bic, acc, veh = t.get('bicycle'), t.get('access'), t.get('vehicle')
    ok = bic in BIKE_OK
    if bic in ('no', 'use_sidepath'): return None
    if acc in ('no', 'private', 'delivery', 'agricultural', 'forestry', 'military', 'customers') and not ok: return None
    if veh in ('no', 'private') and not ok: return None
    if t.get('motorroad') == 'yes' and not ok: return None
    if hw == 'service' and t.get('service') in ('parking_aisle', 'driveway', 'drive-through', 'emergency_access', 'parking'): return None
    if hw in ('footway', 'pedestrian') and t.get('footway') in ('sidewalk', 'crossing', 'traffic_island') and not ok: return None
    cls = CLS[hw]
    sf = t.get('surface', '').split(';')[0]
    if hw in ('footway', 'pedestrian', 'bridleway', 'path') and ok:
        cls = 0 if (bic == 'designated' and (sf in PAVED or (not sf and hw != 'path'))) else 7
    if hw == 'steps' or bic == 'dismount': cls = 9
    if sf in PAVED: surf = 0
    elif sf in GRAVEL: surf = 1
    elif sf in DIRT: surf = 2
    elif cls == 6: surf = {'grade1': 0, 'grade2': 1}.get(t.get('tracktype'), 1 if t.get('tracktype') in (None, 'grade3') else 2)
    elif cls == 7: surf = 2
    else: surf = 0
    if surf == 0 and t.get('smoothness') in ('very_bad', 'horrible', 'very_horrible', 'impassable'): surf = 1
    cw = [t.get(k, '') for k in ('cycleway', 'cycleway:both', 'cycleway:left', 'cycleway:right')]
    inf = 3 if 'track' in cw or 'separate' in cw else 2 if 'lane' in cw else 1 if any(c in ('shared_lane', 'share_busway') for c in cw) else 0
    ow = t.get('oneway', ''); fwd = back = 1
    if cls != 9:
        if ow in ('yes', 'true', '1'): back = 0
        elif ow in ('-1', 'reverse'): fwd = 0
        elif t.get('junction') in ('roundabout', 'circular') and ow != 'no': back = 0
        if t.get('oneway:bicycle') == 'no': fwd = back = 1
    sp = kmh(t.get('maxspeed'))
    spb = min(15, int(round(sp / 10))) if sp else 0
    try: ln = int(float(t.get('lanes', '0').split(';')[0]))
    except ValueError: ln = 0
    if ow in ('yes', '-1', 'true', '1') and ln: ln *= 2
    lanes = 0 if ln <= 2 else 1 if ln == 3 else 2 if ln <= 5 else 3
    lit = 1 if t.get('lit') in ('yes', '24/7', 'automatic', 'sunset-sunrise') else 0
    tech = 1 if (t.get('mtb:scale', '0')[:1] in '2345' and t.get('mtb:scale')) or t.get('sac_scale') in ('mountain_hiking', 'demanding_mountain_hiking', 'alpine_hiking') else 0
    struct_ = 1 if t.get('bridge') not in (None, 'no') or t.get('tunnel') not in (None, 'no', 'building_passage') else 0
    name = t.get('name:en') or t.get('name') or ''
    if not name and t.get('ref'): name = t['ref'].split(';')[0].replace('NH', 'NH ').replace('SH', 'SH ').replace('  ', ' ').strip()
    name = name.replace('\n', ' ').strip()[:80]
    a = cls | surf << 4 | inf << 6 | fwd << 9 | back << 10 | lit << 11 | spb << 16 | lanes << 24 | tech << 26 | struct_ << 27
    return a, name

# ----------------------------------------------------------------------------- load + split
d = pickle.load(open(sys.argv[1], 'rb')); smp = Sampler(sys.argv[2]); out = sys.argv[3]
signals, bumps = d['signals'], d['bumps']
ways = []
for wid, t, nids, xs, ys in d['roads']:
    r = attrs(t)
    if r is None or len(nids) < 2: continue
    ways.append((r[0], r[1], nids, xs, ys))
log('routable ways', len(ways), 'of', len(d['roads']))
use = defaultdict(int)
for a, nm, nids, xs, ys in ways:
    for n in nids: use[n] += 1
isv = set(n for n, c in use.items() if c >= 2)
for a, nm, nids, xs, ys in ways:
    isv.add(nids[0]); isv.add(nids[-1])
    if nids[0] == nids[-1] and len(nids) > 3: isv.add(nids[len(nids) // 2]); isv.add(nids[len(nids) // 4]); isv.add(nids[3 * len(nids) // 4])
coord = {}
edges = []   # [u, v, pts list[(x,y)], attr, name, nsig, bump]
for a, nm, nids, xs, ys in ways:
    s = 0; pts = [(int(round(xs[0] * 1e5)), int(round(ys[0] * 1e5)))]; sig = 0; bmp = 0
    coord[nids[0]] = pts[0]
    for i in range(1, len(nids)):
        p = (int(round(xs[i] * 1e5)), int(round(ys[i] * 1e5)))
        if p != pts[-1]: pts.append(p)
        n = nids[i]
        if n in signals: sig += 1
        if n in bumps: bmp = 1
        if n in isv:
            coord[n] = p
            if nids[s] != n and len(pts) >= 2: edges.append([nids[s], n, pts, a, nm, min(sig, 15), bmp])
            s = i; pts = [p]; sig = 0; bmp = 0
log('edges', len(edges))

# ----------------------------------------------------------------------------- largest component
par = {}
def find(x):
    while par.get(x, x) != x:
        par[x] = par.get(par[x], par[x]); x = par[x]
    return x
for e in edges:
    a, b = find(e[0]), find(e[1])
    if a != b: par[a] = b
size = defaultdict(int)
for n in coord: size[find(n)] += 1
root = max(size, key=size.get)
edges = [e for e in edges if find(e[0]) == root]
log('largest component', size[root], 'vertices;', len(edges), 'edges')

# ----------------------------------------------------------------------------- merge degree-2 chains
DIRMASK = (1 << 9) | (1 << 10)
inc = defaultdict(list)
for i, e in enumerate(edges): inc[e[0]].append(i); inc[e[1]].append(i)
alive = [True] * len(edges)
def flip(e):
    a = e[3]; f, b = (a >> 9) & 1, (a >> 10) & 1
    return [e[1], e[0], e[2][::-1], (a & ~DIRMASK) | (b << 9) | (f << 10), e[4], e[5], e[6]]
merged = 0
for v in list(inc.keys()):
    l = [i for i in inc[v] if alive[i]]
    if len(l) != 2 or l[0] == l[1]: continue
    e1, e2 = edges[l[0]], edges[l[1]]
    if e1[1] != v: e1 = flip(e1)
    if e2[0] != v: e2 = flip(e2)
    if e1[0] == v or e2[1] == v or e1[0] == e2[1]: continue
    if e1[3] != e2[3] or e1[4] != e2[4]: continue
    ne = [e1[0], e2[1], e1[2] + e2[2][1:], e1[3], e1[4], min(15, e1[5] + e2[5]), e1[6] | e2[6]]
    alive[l[0]] = alive[l[1]] = False
    edges.append(ne); alive.append(True); k = len(edges) - 1
    for x in (ne[0], ne[1]):
        inc[x] = [i for i in inc[x] if alive[i]] + [k]
    inc[v] = []
    merged += 1
edges = [e for i, e in enumerate(edges) if alive[i]]
verts = sorted(set([e[0] for e in edges] + [e[1] for e in edges]))
log('merged', merged, '->', len(edges), 'edges,', len(verts), 'vertices')

# ----------------------------------------------------------------------------- order vertices along a Hilbert curve
def hilbert(x, y, n=1 << 16):
    d = 0; s = n >> 1
    while s > 0:
        rx = 1 if (x & s) else 0; ry = 1 if (y & s) else 0
        d += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx == 1: x = n - 1 - x; y = n - 1 - y
            x, y = y, x
        s >>= 1
    return d
xs0 = min(coord[n][0] for n in verts); ys0 = min(coord[n][1] for n in verts)
verts.sort(key=lambda n: hilbert((coord[n][0] - xs0) // 4, (coord[n][1] - ys0) // 4))
vid = {n: i for i, n in enumerate(verts)}
VX = np.array([coord[n][0] for n in verts], np.int64); VY = np.array([coord[n][1] for n in verts], np.int64)

# ----------------------------------------------------------------------------- elevation
VZ = smp(VX * 1e-5, VY * 1e-5).astype(np.float64)
STRUCT = 1 << 27
# vertices that only touch bridges/tunnels float: relax them between their neighbours
only = defaultdict(lambda: [0, 0])
for e in edges:
    for n in (e[0], e[1]):
        only[n][0] += 1; only[n][1] += 1 if e[3] & STRUCT else 0
floaters = [vid[n] for n, (c, s) in only.items() if c == s]
nb = defaultdict(list)
for e in edges:
    nb[vid[e[0]]].append(vid[e[1]]); nb[vid[e[1]]].append(vid[e[0]])
for it in range(30):
    for v in floaters: VZ[v] = sum(VZ[w] for w in nb[v]) / len(nb[v])
log('floating structure vertices', len(floaters))

KY, KXB = 1.1095, 1.1132
def dp(idx, dist, val, tol):
    """indices to keep (Douglas-Peucker on a 1-D profile)"""
    keep = {0, len(idx) - 1}; st = [(0, len(idx) - 1)]
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        da, db = dist[a], dist[b]; va, vb = val[a], val[b]
        best, bi = tol, -1
        for i in range(a + 1, b):
            f = (dist[i] - da) / (db - da) if db > da else 0
            dv = abs(val[i] - (va + (vb - va) * f))
            if dv > best: best, bi = dv, i
        if bi >= 0: keep.add(bi); st.append((a, bi)); st.append((bi, b))
    return sorted(keep)
def dp2(pts, tol):
    keep = {0, len(pts) - 1}; st = [(0, len(pts) - 1)]
    kx = KXB * math.cos(pts[0][1] * 1e-5 * math.pi / 180)
    while st:
        a, b = st.pop()
        if b - a < 2: continue
        ax, ay = pts[a][0] * kx, pts[a][1] * KY; bx, by = pts[b][0] * kx, pts[b][1] * KY
        dx, dy = bx - ax, by - ay; L2 = dx * dx + dy * dy
        best, bi = tol, -1
        for i in range(a + 1, b):
            px, py = pts[i][0] * kx - ax, pts[i][1] * KY - ay
            if L2 > 0:
                t = max(0, min(1, (px * dx + py * dy) / L2)); ex, ey = px - t * dx, py - t * dy
            else: ex, ey = px, py
            dd = math.hypot(ex, ey)
            if dd > best: best, bi = dd, i
        if bi >= 0: keep.add(bi); st.append((a, bi)); st.append((bi, b))
    return [pts[i] for i in sorted(keep)]

# dense samples for every edge in one go
SPAC = 22.0
plan = []
lon_s = []; lat_s = []
for e in edges:
    pts = dp2(e[2], 1.0)
    kx = KXB * math.cos(pts[0][1] * 1e-5 * math.pi / 180)
    cum = [0.0]
    for i in range(1, len(pts)): cum.append(cum[-1] + math.hypot((pts[i][0] - pts[i - 1][0]) * kx, (pts[i][1] - pts[i - 1][1]) * KY))
    L = cum[-1]
    n = max(2, int(L / SPAC) + 1)
    sd = np.linspace(0, L, n) if L > 0 else np.array([0.0, 0.0])
    px = np.interp(sd, cum, [p[0] for p in pts]); py = np.interp(sd, cum, [p[1] for p in pts])
    plan.append((pts, cum, sd, len(lon_s)))
    lon_s.extend((px * 1e-5).tolist()); lat_s.extend((py * 1e-5).tolist())
log('dense elevation samples', len(lon_s))
ZS = smp(np.array(lon_s), np.array(lat_s))

ZSC = 4
G = []   # per edge: u, v, attr, name, geometry [(x, y, z)]
for e, (pts, cum, sd, off) in zip(edges, plan):
    u, v = vid[e[0]], vid[e[1]]
    zu, zv = VZ[u], VZ[v]
    L = cum[-1]
    if e[3] & STRUCT or L < 1:
        geo = [(p[0], p[1], zu + (zv - zu) * (c / L if L else 0)) for p, c in zip(pts[1:-1], cum[1:-1])]
    else:
        z = ZS[off:off + len(sd)].astype(np.float64).copy(); z[0] = zu; z[-1] = zv
        kz = dp(list(range(len(sd))), sd, z, 1.2)
        # merge geometry vertices and elevation breakpoints by distance
        marks = sorted(set([(c, 'g', i) for i, c in enumerate(cum)][1:-1] + [(sd[k], 'z', k) for k in kz[1:-1]]), key=lambda m: m[0])
        geo = []
        for c, kind, i in marks:
            if kind == 'g': x, y = pts[i]
            else:
                x = int(round(np.interp(c, cum, [p[0] for p in pts]))); y = int(round(np.interp(c, cum, [p[1] for p in pts])))
            zz = float(np.interp(c, sd, z))
            if geo and geo[-1][0] == x and geo[-1][1] == y: continue
            geo.append((x, y, zz))
    a = e[3] | (e[5] << 20) | (e[6] << 12)
    if u > v:
        u, v = v, u; geo = geo[::-1]
        f, b = (a >> 9) & 1, (a >> 10) & 1; a = (a & ~DIRMASK) | (b << 9) | (f << 10)
    G.append((u, v, a, e[4], geo))
G.sort(key=lambda g: (g[0], g[1]))
log('geometry points', sum(len(g[4]) for g in G))

# ----------------------------------------------------------------------------- encode
names = ['']; nidx = {'': 0}
for g in G:
    if g[3] not in nidx: nidx[g[3]] = len(names); names.append(g[3])
buf = bytearray()
def uv(n):
    while n >= 128: buf.append((n & 127) | 128); n >>= 7
    buf.append(n)
def zz(n): uv((n << 1) if n >= 0 else ((-n << 1) - 1))
px = py = 0
for i in range(len(verts)):
    zz(int(VX[i] - px)); zz(int(VY[i] - py)); px, py = int(VX[i]), int(VY[i])
VZi = np.round(VZ * ZSC).astype(np.int64); pz = 0
for i in range(len(verts)): zz(int(VZi[i] - pz)); pz = int(VZi[i])
pu = 0; npts = 0
for u, v, a, nm, geo in G:
    uv(u - pu); pu = u; uv(v - u); uv(a); uv(nidx[nm]); uv(len(geo)); npts += len(geo)
for u, v, a, nm, geo in G:
    cx, cy, cz = int(VX[u]), int(VY[u]), int(VZi[u])
    for x, y, z in geo:
        zi = int(round(z * ZSC)); zz(x - cx); zz(y - cy); zz(zi - cz); cx, cy, cz = x, y, zi
buf += '\n'.join(names[1:]).encode()
km = 0.0
for u, v, a, nm, geo in G:
    pts = [(VX[u], VY[u])] + [(x, y) for x, y, _ in geo] + [(VX[v], VY[v])]
    kx = KXB * math.cos(pts[0][1] * 1e-5 * math.pi / 180)
    km += sum(math.hypot((pts[i][0] - pts[i - 1][0]) * kx, (pts[i][1] - pts[i - 1][1]) * KY) for i in range(1, len(pts))) / 1000
hdr = json.dumps({'nv': len(verts), 'ne': len(G), 'npts': npts, 'zscale': ZSC, 'ferries': [], 'bridges': [], 'km': round(km)}).encode()
raw = struct.pack('<I', len(hdr)) + hdr + bytes(buf)
open(f'{out}/graph.wasm', 'wb').write(gzip.compress(raw, 9))
log('graph', len(verts), 'vertices', len(G), 'edges', npts, 'points', round(km), 'km; raw', len(raw), 'gz', len(gzip.compress(raw, 9)))

# named roads for search: [name, x, y, kind, metres]
KIND = {0: 'Cycle track', 1: 'Street', 2: 'Road', 3: 'Main road', 4: 'Main road', 5: 'Highway', 6: 'Track', 7: 'Trail', 9: 'Footpath'}
agg = {}
for u, v, a, nm, geo in G:
    if not nm: continue
    L = math.hypot((VX[v] - VX[u]) * 1.08, (VY[v] - VY[u]) * KY)
    r = agg.setdefault(nm, [0, 0, None, 9])
    r[0] += L
    if L > r[1]: r[1] = L; r[2] = (int((VX[u] + VX[v]) // 2), int((VY[u] + VY[v]) // 2))
    c = a & 15
    if c < 8 and (r[3] == 9 or c > r[3]): r[3] = c
roads = [[nm, r[2][0], r[2][1], KIND[r[3]], int(r[0])] for nm, r in agg.items() if r[0] > 150]
json.dump(roads, open(f'{out}/roads.json', 'w'))
log('named roads', len(roads))
