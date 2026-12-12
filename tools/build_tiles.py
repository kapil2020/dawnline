"""Basemap vector tiles for Dawnline, packed like Fogline: base pack z0-10, one chunk per z10 tile holding z11-13.
usage: python3 build_tiles.py extract.pkl out_dir
"""
import sys, pickle, gzip, struct, math, re, time, os
import numpy as np, shapely
from shapely import wkb as swkb
from shapely.geometry import LineString, Point
import mapbox_vector_tile as mvt
from multiprocessing import Pool

W, S, E, N = 77.10, 12.45, 78.00, 13.55
R = 6378137.0
t0 = time.time()
def log(*a): print(f'[{time.time() - t0:6.1f}s]', *a, flush=True)
def merc(lon, lat):
    lon = np.asarray(lon); lat = np.asarray(lat)
    return lon * math.pi / 180 * R, np.log(np.tan(math.pi / 4 + np.radians(lat) / 2)) * R
def tile_bounds(z, x, y):
    n = 2 ** z; size = 2 * math.pi * R / n
    minx = -math.pi * R + x * size; maxy = math.pi * R - y * size
    return minx, maxy - size, minx + size, maxy
def lon2x(lon, z): return int((lon + 180) / 360 * 2 ** z)
def lat2y(lat, z): return int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** z)
LATIN = re.compile(r'^[\x20-ɏ‐-‧]+$')
def lname(t):
    n = t.get('name:en') or t.get('name') or ''
    if n and not LATIN.match(n):
        n = re.sub(r'\s*\(.*?\)\s*', ' ', n).strip()
        if not LATIN.match(n): return ''
    return n[:60]

def project_line(xs, ys):
    mx, my = merc(np.asarray(xs), np.asarray(ys)); return LineString(np.column_stack([mx, my]))
def project_geom(g):
    return shapely.transform(g, lambda c: np.column_stack(merc(c[:, 0], c[:, 1])))

# ------------------------------------------------------------------ features: (layer, minzoom, props, geom)
ROADK = {'trunk': ('trunk', 5), 'trunk_link': ('trunk', 9), 'motorway': ('trunk', 5), 'motorway_link': ('trunk', 9),
         'primary': ('primary', 7), 'primary_link': ('primary', 10), 'secondary': ('secondary', 8), 'secondary_link': ('secondary', 11),
         'tertiary': ('tertiary', 10), 'tertiary_link': ('tertiary', 11), 'unclassified': ('minor', 11), 'road': ('minor', 11),
         'residential': ('minor', 12), 'living_street': ('minor', 12), 'service': ('service', 13), 'track': ('track', 12),
         'cycleway': ('cycle', 12), 'path': ('path', 13), 'footway': ('path', 13), 'pedestrian': ('path', 13), 'bridleway': ('path', 13), 'steps': ('path', 13)}

def gather(d):
    F = []
    for wid, t, nids, xs, ys in d['roads']:
        hw = t.get('highway')
        if hw not in ROADK or t.get('area') == 'yes': continue
        if hw in ('footway', 'pedestrian') and t.get('footway') in ('sidewalk', 'crossing'): continue
        if hw == 'service' and t.get('service') in ('parking_aisle', 'driveway'): continue
        k, mz = ROADK[hw]
        if hw.startswith('motorway'): k = 'motorway'
        p = {'k': k}
        n = lname(t)
        if n: p['n'] = n
        if t.get('ref') and k in ('trunk', 'motorway', 'primary', 'secondary'): p['r'] = t['ref'].split(';')[0][:12]
        if t.get('bridge') not in (None, 'no'): p['b'] = 1
        if t.get('tunnel') not in (None, 'no'): p['t'] = 1
        F.append(('roads', mz, p, project_line(xs, ys)))
    for t, xs, ys in d['rails']:
        k = 'metro' if t.get('railway') in ('subway', 'light_rail') else 'rail'
        F.append(('roads', 9 if k == 'rail' else 10, {'k': k}, project_line(xs, ys)))
    for t, xs, ys in d['waterlines']:
        k = t['waterway']; mz = 10 if k in ('river', 'canal') else 12
        p = {'k': k}; n = lname(t)
        if n and k in ('river', 'canal'): p['n'] = n
        F.append(('water', mz, p, project_line(xs, ys)))
    labels = []
    for t, g, from_way, oid in d['areas']:
        try: geom = swkb.loads(g, hex=True) if isinstance(g, str) else swkb.loads(g)
        except Exception: continue
        if geom.is_empty: continue
        nat, lu, le = t.get('natural'), t.get('landuse'), t.get('leisure')
        layer = k = None
        if nat == 'water' or lu in ('reservoir', 'basin') or t.get('waterway') == 'riverbank': layer, k = 'water', 'lake'
        elif le in ('park', 'garden', 'nature_reserve') or t.get('boundary') in ('national_park', 'protected_area'): layer, k = 'land', 'park' if le != 'nature_reserve' and t.get('boundary') is None else 'nature'
        elif lu == 'forest' or nat == 'wood': layer, k = 'land', 'forest'
        elif nat in ('scrub', 'bare_rock', 'heath'): layer, k = 'land', 'scrub'
        elif lu in ('grass', 'meadow', 'recreation_ground', 'village_green') or le in ('golf_course', 'pitch', 'stadium'): layer, k = 'land', 'grass'
        elif lu == 'cemetery': layer, k = 'land', 'grass'
        elif t.get('aeroway') == 'aerodrome': layer, k = 'land', 'airport'
        elif lu == 'farmland' or lu == 'orchard' or lu == 'plantation': layer, k = 'land', 'farm'
        if not layer: continue
        pg = project_geom(geom)
        a = pg.area
        mz = 6 if a > 5e6 else 8 if a > 5e5 else 10 if a > 5e4 else 11 if a > 5e3 else 12
        if k == 'farm': mz = max(mz, 11)
        F.append((layer, mz, {'k': k}, pg))
        n = lname(t)
        if n and k in ('lake', 'park', 'nature') and a > 8e3:
            c = pg.representative_point()
            labels.append(('labels', 9 if a > 2e6 else 11 if a > 2e5 else 13, {'k': k, 'n': n}, c, a))
    for nid, t, lon, lat in d['nodes']:
        n = lname(t)
        if not n: continue
        mx, my = merc(lon, lat)
        if t.get('natural') == 'peak':
            p = {'k': 'peak', 'n': n}
            try:
                e = int(float(re.sub(r'[^\d.]', '', t.get('ele', '')) or 0))
                if e > 0: p['e'] = e
            except ValueError: pass
            labels.append(('labels', 10, p, Point(float(mx), float(my)), 0))
        pl = t.get('place')
        if pl in ('city', 'town', 'suburb', 'village', 'neighbourhood', 'quarter', 'hamlet'):
            k = {'quarter': 'hood', 'neighbourhood': 'hood'}.get(pl, pl)
            mz = {'city': 4, 'town': 8, 'suburb': 10, 'village': 11, 'hood': 12, 'hamlet': 13}[k]
            try: pop = int(re.sub(r'\D', '', t.get('population', '0')) or 0)
            except ValueError: pop = 0
            F.append(('places', mz, {'k': k, 'n': n, 'p': pop}, Point(float(mx), float(my))))
    for l in labels: F.append(l[:4])
    return F

def build_index(F):
    by = {}
    for i, f in enumerate(F): by.setdefault(f[0], []).append(i)
    idx = {}
    for layer, ids in by.items():
        geoms = np.array([F[i][3] for i in ids], dtype=object)
        idx[layer] = (np.array(ids), geoms, shapely.STRtree(geoms))
    return idx

F = IDX = None
def encode_tile(args):
    z, x, y = args
    minx, miny, maxx, maxy = tile_bounds(z, x, y)
    size = maxx - minx; buf = size * 48 / 4096
    tol = size / 4096 * (0.9 if z >= 13 else 1.3)
    layers = []
    for layer in ('land', 'water', 'roads', 'places', 'labels'):
        if layer not in IDX: continue
        ids, geoms, tree = IDX[layer]
        hit = tree.query(shapely.box(minx - buf, miny - buf, maxx + buf, maxy + buf))
        if not len(hit): continue
        sel = [k for k in hit if F[ids[k]][1] <= z]
        if not sel: continue
        gs = geoms[sel]
        if layer in ('places', 'labels'):
            feats = []
            for k, g in zip(sel, gs):
                if minx <= g.x < maxx and miny <= g.y < maxy: feats.append({'geometry': g, 'properties': dict(F[ids[k]][2])})
            if layer == 'places': feats.sort(key=lambda f: -f['properties'].get('p', 0))
            if feats: layers.append({'name': layer, 'features': feats})
            continue
        cl = shapely.clip_by_rect(gs, minx - buf, miny - buf, maxx + buf, maxy + buf)
        cl = shapely.simplify(cl, tol, preserve_topology=layer != 'roads')
        groups = {}
        for k, g in zip(sel, cl):
            if g is None or g.is_empty: continue
            if g.geom_type in ('Polygon', 'MultiPolygon') and g.area < tol * tol * 6: continue
            if g.geom_type in ('LineString', 'MultiLineString') and g.length < tol * 1.5: continue
            p = F[ids[k]][2]; key = tuple(sorted(p.items()))
            groups.setdefault(key, []).append(g)
        feats = []
        for key, gl in groups.items():
            if layer == 'roads' or (layer == 'water' and gl[0].geom_type in ('LineString', 'MultiLineString')):
                parts = []
                for g in gl: parts.extend(g.geoms if hasattr(g, 'geoms') else [g])
                parts = [p for p in parts if p.geom_type == 'LineString']
                if not parts: continue
                g = shapely.line_merge(shapely.multilinestrings(parts))
            else:
                parts = []
                for g in gl: parts.extend(g.geoms if hasattr(g, 'geoms') else [g])
                parts = [p for p in parts if p.geom_type == 'Polygon']
                if not parts: continue
                g = shapely.multipolygons(parts) if len(parts) > 1 else parts[0]
            feats.append({'geometry': g, 'properties': dict(key)})
        if feats: layers.append({'name': layer, 'features': feats})
    if not layers: return (z, x, y, b'')
    data = mvt.encode(layers, default_options={'quantize_bounds': (minx, miny, maxx, maxy), 'extents': 4096, 'y_coord_down': False})
    return (z, x, y, data)

def pack(tiles):
    tiles = [t for t in tiles if t[3]]
    head = struct.pack('<I', len(tiles)); body = b''
    for z, x, y, data in tiles: head += struct.pack('<BIII', z, x, y, len(data))
    return gzip.compress(head + b''.join(t[3] for t in tiles), 9)

def init(path):
    global F, IDX
    F = pickle.load(open(path, 'rb')); IDX = build_index(F)

if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    d = pickle.load(open(src, 'rb'))
    feats = gather(d); del d
    log('features', len(feats))
    fp = os.path.join(out, 'features.pkl'); pickle.dump(feats, open(fp, 'wb'), protocol=5); del feats
    jobs_base = [(z, x, y) for z in range(0, 11) for x in range(lon2x(W, z), lon2x(E, z) + 1) for y in range(lat2y(N, z), lat2y(S, z) + 1)]
    chunks = [(x, y) for x in range(lon2x(W, 10), lon2x(E, 10) + 1) for y in range(lat2y(N, 10), lat2y(S, 10) + 1)]
    jobs_c = [(z, x, y) for (cx, cy) in chunks for z in range(11, 14) for x in range(cx << (z - 10), (cx + 1) << (z - 10)) for y in range(cy << (z - 10), (cy + 1) << (z - 10))]
    log('tiles', len(jobs_base), 'base,', len(jobs_c), 'in', len(chunks), 'chunks')
    with Pool(2, initializer=init, initargs=(fp,)) as pool:
        base = pool.map(encode_tile, jobs_base, chunksize=4)
        open(os.path.join(out, 'base.wasm'), 'wb').write(pack(base))
        log('base', sum(len(t[3]) for t in base))
        res = pool.map(encode_tile, jobs_c, chunksize=4)
    names = []
    for cx, cy in chunks:
        sel = [t for t in res if (t[1] >> (t[0] - 10)) == cx and (t[2] >> (t[0] - 10)) == cy]
        data = pack(sel)
        if len(data) > 40:
            open(os.path.join(out, f'c_{cx}_{cy}.wasm'), 'wb').write(data); names.append(f'{cx}_{cy}')
    log('chunks', len(names), 'total raw', sum(len(t[3]) for t in res))
    open(os.path.join(out, 'chunks.txt'), 'w').write('\n'.join(names))
    os.remove(fp)
