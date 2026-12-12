"""Search gazetteer + refill stops for Dawnline.
usage: python3 build_pois.py extract.pkl roads.json out_dir
stop types: 0 chai/coffee, 1 bakery, 2 eatery, 3 petrol pump, 4 shop, 5 drinking water, 6 toilet   (flag 1 = open 24 hours)
"""
import sys, pickle, json, gzip, re
from shapely import wkb as swkb

W, S, E, N = 77.10, 12.45, 78.00, 13.55
LATIN = re.compile(r'^[\x20-ɏ‐-‧]+$')
def nm(t):
    n = t.get('name:en') or t.get('name') or ''
    if n and not LATIN.match(n):
        m = re.sub(r'\s*\(.*?\)\s*', ' ', n).strip()
        n = m if m and LATIN.match(m) else n
    return re.sub(r'\s+', ' ', n).strip()[:70]
def ix(v): return int(round(v * 1e5))
def inb(lon, lat): return W <= lon <= E and S <= lat <= N

d = pickle.load(open(sys.argv[1], 'rb')); roads = json.load(open(sys.argv[2])); out = sys.argv[3]
G = {k: [] for k in ('place', 'station', 'peak', 'park', 'lake', 'view', 'sight', 'bikeshop', 'stop', 'hospital')}
G['road'] = roads
RANK = {'city': 5, 'town': 4, 'suburb': 3, 'village': 3, 'neighbourhood': 2, 'quarter': 2, 'hamlet': 1, 'locality': 1, 'isolated_dwelling': 0}
BRANDS = {'indian oil': 'Indian Oil', 'iocl': 'Indian Oil', 'hp': 'HP', 'hindustan petroleum': 'HP', 'bharat petroleum': 'Bharat Petroleum',
          'bpcl': 'Bharat Petroleum', 'shell': 'Shell', 'nayara': 'Nayara', 'essar': 'Nayara', 'reliance': 'Jio-bp', 'jio-bp': 'Jio-bp'}
TEA = re.compile(r'\b(chai|tea|coffee|kaapi|kapi|darshini|cafe|café|filter)\b', re.I)
BAKE = re.compile(r'\b(bakery|bakers|iyengar|sweets?)\b', re.I)
seen = set()
def add_stop(name, lon, lat, typ, t):
    if not inb(lon, lat): return
    key = (round(lon, 4), round(lat, 4), typ)
    if key in seen: return
    seen.add(key)
    oh = t.get('opening_hours', '')
    G['stop'].append([name, ix(lon), ix(lat), typ, 1 if oh.strip() in ('24/7', '00:00-24:00', 'Mo-Su 00:00-24:00') else 0])

def poi(t, lon, lat):
    n = nm(t); a, sh, tu, nat = t.get('amenity'), t.get('shop'), t.get('tourism'), t.get('natural')
    if not inb(lon, lat): return
    if t.get('place') in RANK and n:
        try: pop = int(re.sub(r'\D', '', t.get('population', '0')) or 0)
        except ValueError: pop = 0
        G['place'].append([n, ix(lon), ix(lat), RANK[t['place']], pop]); return
    if nat == 'peak' and n:
        try: e = int(float(re.sub(r'[^\d.]', '', t.get('ele', '')) or 0))
        except ValueError: e = 0
        G['peak'].append([n, ix(lon), ix(lat), e]); return
    if tu == 'viewpoint': G['view'].append([n or 'Viewpoint', ix(lon), ix(lat)]); return
    if t.get('railway') in ('station', 'halt') or (t.get('public_transport') == 'station' and t.get('railway')):
        if n:
            metro = t.get('station') in ('subway', 'light_rail') or t.get('subway') == 'yes' or 'metro' in (t.get('network', '') + n).lower()
            G['station'].append([re.sub(r'\s+(Metro\s+)?Station$', '', n), ix(lon), ix(lat), 'metro' if metro else 'rail'])
        return
    if sh == 'bicycle': G['bikeshop'].append([n or 'Bike shop', ix(lon), ix(lat)]); return
    if a in ('hospital',) or t.get('healthcare') == 'hospital':
        if n: G['hospital'].append([n, ix(lon), ix(lat)])
        return
    if a == 'fuel':
        b = (t.get('brand') or n or '').lower()
        brand = next((v for k, v in BRANDS.items() if k in b), '')
        add_stop(n or (brand + ' petrol pump' if brand else 'Petrol pump'), lon, lat, 3, t); return
    if a == 'drinking_water' or t.get('drinking_water') == 'yes' and a in (None, 'water_point'): add_stop(n or 'Drinking water', lon, lat, 5, t); return
    if a == 'toilets': add_stop(n or 'Public toilet', lon, lat, 6, t); return
    if a == 'cafe' or sh in ('tea', 'coffee') or (a in ('restaurant', 'fast_food') and TEA.search(n + ' ' + t.get('cuisine', '')) and 'tea' in (n + t.get('cuisine', '')).lower()):
        add_stop(n or 'Tea stall', lon, lat, 0, t); return
    if sh in ('bakery', 'pastry', 'confectionery') or (a in ('restaurant', 'fast_food') and BAKE.search(n)):
        add_stop(n or 'Bakery', lon, lat, 1, t); return
    if a in ('restaurant', 'fast_food', 'food_court'):
        if n: add_stop(n, lon, lat, 2, t)
        return
    if sh in ('convenience', 'supermarket', 'general', 'kiosk', 'beverages', 'water', 'greengrocer'):
        add_stop(n or {'kiosk': 'Kiosk', 'greengrocer': 'Fruit stall'}.get(sh, 'Shop'), lon, lat, 4, t); return
    if n and (tu in ('attraction', 'museum', 'zoo', 'theme_park') or ((t.get('historic') or a == 'place_of_worship') and t.get('wikidata'))):
        G['sight'].append([n, ix(lon), ix(lat)])

for nid, t, lon, lat in d['nodes']: poi(t, lon, lat)
for t, lon, lat in d['wayp']: poi(t, lon, lat)
for t, g, from_way, oid in d['areas']:
    n = nm(t)
    try: geom = swkb.loads(g)
    except Exception: continue
    if geom.is_empty: continue
    c = geom.representative_point(); lon, lat = c.x, c.y
    if not inb(lon, lat): continue
    area = geom.area * 111000 * 108000
    if n and (t.get('natural') == 'water' or t.get('landuse') == 'reservoir'):
        if area > 4000: G['lake'].append([n, ix(lon), ix(lat), int(area)])
    elif n and (t.get('leisure') in ('park', 'garden', 'nature_reserve') or t.get('boundary') in ('national_park', 'protected_area')):
        if area > 3000: G['park'].append([n, ix(lon), ix(lat), int(area)])
    elif any(k in t for k in ('amenity', 'shop', 'tourism')):
        poi(t, lon, lat)
# one entry per name for big things that are mapped as several pieces
for k in ('lake', 'park'):
    best = {}
    for r in G[k]:
        if r[0] not in best or r[3] > best[r[0]][3]: best[r[0]] = r
    G[k] = list(best.values())
for k, v in G.items(): print(k, len(v))
open(f'{out}/pois.wasm', 'wb').write(gzip.compress(json.dumps(G, separators=(',', ':'), ensure_ascii=False).encode(), 9))
