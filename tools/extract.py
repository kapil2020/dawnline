"""One pass over an OSM extract: pull everything Dawnline needs inside the Bengaluru box into a pickle.
usage: python3 extract.py out.pkl input.osm.pbf [more.osm.pbf ...]
"""
import sys, pickle, time
from array import array
import osmium

W, S, E, N = 77.10, 12.45, 78.00, 13.55          # padded riding box
def inb(lon, lat): return W <= lon <= E and S <= lat <= N

ROAD_KEYS = ['highway', 'name', 'name:en', 'ref', 'oneway', 'oneway:bicycle', 'cycleway', 'cycleway:left', 'cycleway:right',
             'cycleway:both', 'surface', 'tracktype', 'smoothness', 'access', 'bicycle', 'motor_vehicle', 'vehicle', 'motorroad',
             'maxspeed', 'lanes', 'lit', 'bridge', 'tunnel', 'layer', 'junction', 'service', 'mtb:scale', 'sac_scale', 'toll',
             'area', 'covered', 'segregated', 'footway', 'informal']
POI_KEYS = ['name', 'name:en', 'brand', 'amenity', 'shop', 'tourism', 'natural', 'place', 'railway', 'station', 'subway', 'network',
            'ele', 'population', 'opening_hours', 'cuisine', 'leisure', 'public_transport', 'highway', 'traffic_calming', 'drinking_water',
            'toilets', 'healthcare', 'emergency', 'landuse', 'water', 'waterway', 'aeroway', 'wikidata']
POI_NODE = {'amenity', 'shop', 'tourism', 'natural', 'place', 'railway', 'leisure', 'public_transport', 'traffic_calming', 'highway'}
AREA_KEYS = {'natural', 'landuse', 'leisure', 'waterway', 'water', 'amenity', 'aeroway', 'shop', 'tourism', 'place', 'boundary'}

def sub(tags, keys):
    return {k: tags[k] for k in keys if k in tags}

class H:
    def __init__(self):
        self.roads = []        # (id, tags, node ids array, xs array, ys array)
        self.rails = []        # (tags, coords)
        self.waterlines = []   # (tags, coords)
        self.nodes = []        # (id, tags, lon, lat)
        self.signals = set()   # node ids with traffic lights
        self.bumps = set()     # node ids with speed bumps
        self.areas = []        # (tags, wkb multipolygon)
        self.wayp = []         # tagged POI ways: (tags, centroid lon, lat)
        self.n = 0

def main(dst, srcs):
    h = H(); t0 = time.time()
    wkb = osmium.geom.WKBFactory()
    seen_n, seen_w, seen_a = set(), set(), set()
    for src in srcs:
      fp = (osmium.FileProcessor(src).with_locations().with_areas()
            .with_filter(osmium.filter.KeyFilter('highway', 'railway', 'waterway', 'natural', 'landuse', 'leisure', 'amenity', 'shop',
                                                  'tourism', 'place', 'traffic_calming', 'water', 'aeroway', 'public_transport')))
      for o in fp:
          h.n += 1
          if h.n % 500000 == 0: print(h.n, round(time.time() - t0), 's', flush=True)
          if o.is_node():
              loc = o.location
              if not loc.valid() or not inb(loc.lon, loc.lat) or o.id in seen_n: continue
              seen_n.add(o.id)
              t = o.tags
              hw = t.get('highway')
              if hw == 'traffic_signals' or t.get('crossing') == 'traffic_signals': h.signals.add(o.id)
              if 'traffic_calming' in t and t.get('traffic_calming') in ('bump', 'hump', 'table', 'rumble_strip', 'yes', 'cushion'): h.bumps.add(o.id)
              if any(k in t for k in ('amenity', 'shop', 'tourism', 'natural', 'place', 'railway', 'leisure', 'public_transport')):
                  h.nodes.append((o.id, sub(t, POI_KEYS), loc.lon, loc.lat))
          elif o.is_way():
              t = o.tags
              try:
                  xs = array('d', (n.lon for n in o.nodes)); ys = array('d', (n.lat for n in o.nodes))
              except osmium.InvalidLocationError:
                  continue
              if not any(inb(x, y) for x, y in zip(xs, ys)) or o.id in seen_w: continue
              seen_w.add(o.id)
              if 'highway' in t and t.get('area') != 'yes':
                  h.roads.append((o.id, sub(t, ROAD_KEYS), array('q', (n.ref for n in o.nodes)), xs, ys))
              elif t.get('railway') in ('rail', 'subway', 'light_rail', 'narrow_gauge') and t.get('service') not in ('yard', 'siding', 'spur'):
                  h.rails.append((sub(t, ['railway', 'name', 'name:en', 'tunnel', 'bridge', 'layer', 'usage']), xs, ys))
              elif t.get('waterway') in ('river', 'stream', 'canal', 'drain', 'ditch') and not o.is_closed():
                  h.waterlines.append((sub(t, ['waterway', 'name', 'name:en', 'tunnel', 'intermittent']), xs, ys))
              if not o.is_closed() and any(k in t for k in ('amenity', 'shop', 'tourism')):
                  h.wayp.append((sub(t, POI_KEYS), sum(xs) / len(xs), sum(ys) / len(ys)))
          elif o.is_area():
              t = o.tags
              if not any(k in t for k in AREA_KEYS) or o.id in seen_a: continue
              seen_a.add(o.id)
              try: g = wkb.create_multipolygon(o)
              except Exception: continue
              tt = sub(t, POI_KEYS + ['boundary', 'admin_level', 'intermittent', 'seasonal', 'reservoir_type'])
              h.areas.append((tt, g, o.from_way(), o.orig_id()))
    print('done', h.n, 'objects', round(time.time() - t0), 's; roads', len(h.roads), 'nodes', len(h.nodes), 'areas', len(h.areas), flush=True)
    pickle.dump({k: getattr(h, k) for k in ('roads', 'rails', 'waterlines', 'nodes', 'signals', 'bumps', 'areas', 'wayp')}, open(dst, 'wb'), protocol=5)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
