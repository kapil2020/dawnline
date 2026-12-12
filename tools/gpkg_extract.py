"""Same pickle as extract.py, read from a BBBike / GDAL OSM GeoPackage instead of a .pbf.
GDAL's export keeps geometry but not node ids, so ways are joined where they share exact coordinates
(which is where OSM ways share a node).
usage: python3 gpkg_extract.py out.pkl file.gpkg [more.gpkg ...]
"""
import sys, re, sqlite3, struct, pickle, time
from array import array
import shapely
from shapely import wkb as swkb
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from extract import W, S, E, N, inb, ROAD_KEYS, POI_KEYS, AREA_KEYS, sub

HS = re.compile(r'"((?:[^"\\]|\\.)*)"=>"((?:[^"\\]|\\.)*)"')
def hstore(s):
    if not s: return {}
    return {k.replace('\\"', '"').replace('\\\\', '\\'): v.replace('\\"', '"').replace('\\\\', '\\') for k, v in HS.findall(s)}
def geom(blob):
    if blob is None or blob[:2] != b'GP': return None
    flags = blob[3]; env = (flags >> 1) & 7
    if flags & 16: return None
    off = 8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[env]
    return swkb.loads(bytes(blob[off:]))

def main(dst, srcs):
    t0 = time.time()
    nid = {}
    def node_id(x, y):
        k = (round(x * 1e7), round(y * 1e7)); v = nid.get(k)
        if v is None: v = nid[k] = len(nid) + 1
        return v
    out = {'roads': [], 'rails': [], 'waterlines': [], 'nodes': [], 'signals': set(), 'bumps': set(), 'areas': [], 'wayp': []}
    seen_w, seen_n, seen_a = set(), set(), set()
    for src in srcs:
        c = sqlite3.connect(src)
        # ways
        for osm_id, g, name, hw, ww, rw, other in c.execute('select osm_id, geom, name, highway, waterway, railway, other_tags from lines'):
            if osm_id in seen_w: continue
            seen_w.add(osm_id)
            t = hstore(other)
            if name: t['name'] = name
            if hw: t['highway'] = hw
            if ww: t['waterway'] = ww
            if rw: t['railway'] = rw
            gg = geom(g)
            if gg is None or gg.is_empty: continue
            parts = list(gg.geoms) if gg.geom_type == 'MultiLineString' else [gg]
            for part in parts:
                co = shapely.get_coordinates(part)
                if len(co) < 2 or not any(inb(x, y) for x, y in co): continue
                xs = array('d', co[:, 0]); ys = array('d', co[:, 1])
                if 'highway' in t and t.get('area') != 'yes':
                    out['roads'].append((int(osm_id), sub(t, ROAD_KEYS), array('q', (node_id(x, y) for x, y in co)), xs, ys))
                elif t.get('railway') in ('rail', 'subway', 'light_rail', 'narrow_gauge') and t.get('service') not in ('yard', 'siding', 'spur'):
                    out['rails'].append((sub(t, ['railway', 'name', 'name:en', 'tunnel', 'bridge', 'layer', 'usage']), xs, ys))
                elif t.get('waterway') in ('river', 'stream', 'canal', 'drain', 'ditch'):
                    out['waterlines'].append((sub(t, ['waterway', 'name', 'name:en', 'tunnel', 'intermittent']), xs, ys))
                if any(k in t for k in ('amenity', 'shop', 'tourism')):
                    out['wayp'].append((sub(t, POI_KEYS), sum(xs) / len(xs), sum(ys) / len(ys)))
        print(f'[{time.time() - t0:5.1f}s] lines done: {len(out["roads"])} roads', flush=True)
        # points
        for osm_id, g, name, hw, place, other in c.execute('select osm_id, geom, name, highway, place, other_tags from points'):
            if osm_id in seen_n: continue
            seen_n.add(osm_id)
            gg = geom(g)
            if gg is None or gg.is_empty: continue
            x, y = gg.x, gg.y
            if not inb(x, y): continue
            t = hstore(other)
            if name: t['name'] = name
            if hw: t['highway'] = hw
            if place: t['place'] = place
            if hw == 'traffic_signals' or t.get('crossing') == 'traffic_signals': out['signals'].add(node_id(x, y))
            if t.get('traffic_calming') in ('bump', 'hump', 'table', 'rumble_strip', 'yes', 'cushion'): out['bumps'].add(node_id(x, y))
            if any(k in t for k in ('amenity', 'shop', 'tourism', 'natural', 'place', 'railway', 'leisure', 'public_transport')):
                out['nodes'].append((int(osm_id), sub(t, POI_KEYS), x, y))
        print(f'[{time.time() - t0:5.1f}s] points done: {len(out["nodes"])} places', flush=True)
        # areas (buildings left out unless they are also a shop, cafe, petrol pump ...)
        cols = ['osm_id', 'osm_way_id', 'geom', 'name', 'aeroway', 'amenity', 'boundary', 'landuse', 'leisure', 'natural', 'place', 'shop', 'tourism', 'other_tags']
        q = f'select {", ".join(cols)} from multipolygons where building is null or amenity is not null or shop is not null or tourism is not null'
        for row in c.execute(q):
            r = dict(zip(cols, row))
            key = ('r', r['osm_id']) if r['osm_id'] else ('w', r['osm_way_id'])
            if key in seen_a: continue
            seen_a.add(key)
            t = hstore(r['other_tags'])
            for k in ('name', 'aeroway', 'amenity', 'boundary', 'landuse', 'leisure', 'natural', 'place', 'shop', 'tourism'):
                if r[k]: t[k] = r[k]
            if not any(k in t for k in AREA_KEYS): continue
            gg = geom(r['geom'])
            if gg is None or gg.is_empty: continue
            b = gg.bounds
            if b[2] < W or b[0] > E or b[3] < S or b[1] > N: continue
            out['areas'].append((sub(t, POI_KEYS + ['boundary', 'admin_level', 'intermittent', 'seasonal', 'reservoir_type']), swkb.dumps(gg), r['osm_way_id'] is not None, key[1]))
        print(f'[{time.time() - t0:5.1f}s] areas done: {len(out["areas"])}', flush=True)
    pickle.dump(out, open(dst, 'wb'), protocol=5)
    print({k: len(v) for k, v in out.items()})

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
