// Bengaluru classics: find each named place in the gazetteer, route through them with the engine, record km and climbing.
// usage: node classics.js data_dir   (reads graph.wasm + pois.wasm, writes classics.json)
const fs = require('fs'), zlib = require('zlib');
const E = require(__dirname + '/engine.js');
const dir = process.argv[2];
const raw = zlib.gunzipSync(fs.readFileSync(dir + '/graph.wasm'));
E.loadGraph(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
E.setProfile({ traffic: 0.25, hills: 0, nh: true, rush: 0, surface: 0 });
const P = JSON.parse(zlib.gunzipSync(fs.readFileSync(dir + '/pois.wasm')).toString());
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
// [kind list, name pattern, fallback lon, lat]
function find(spec) {
  const [kinds, pat, lon, lat] = spec, re = new RegExp(pat, 'i');
  let best = null;
  for (const k of kinds) for (const p of P[k] || []) {
    if (!re.test(norm(p[0]))) continue;
    const x = p[1] * 1e-5, y = p[2] * 1e-5, d = Math.hypot((x - lon) * 0.97, y - lat);
    if (d > 0.08) continue;   // must be near where we expect it
    if (!best || d < best.d) best = { name: p[0], lon: x, lat: y, d, kind: k };
  }
  return best || { name: null, lon, lat, d: -1, kind: 'fallback' };
}
const C = [
  { name: 'Nandi Hills sunrise', start: 'Yelahanka New Town', shape: 'outback',
    blurb: "Bengaluru's favourite sunrise ride: north past Yelahanka and Devanahalli's back roads, then the winding climb to the hilltop fort.",
    pts: [[['place'], '^yelahanka new town$', 77.5810, 13.1003], [['peak', 'view', 'place'], '^nandi (hills?|betta)$', 77.68478, 13.37001], [['place'], '^yelahanka new town$', 77.5810, 13.1003]] },
  { name: 'Hesaraghatta lake and grasslands', start: 'Yelahanka New Town',
    blurb: 'Flat and open: west through the villages to the lake and the grasslands beside it, back past the dairy farms.',
    pts: [[['place'], '^yelahanka new town$', 77.5810, 13.1003], [['lake'], 'hesaragh?atta', 77.4795, 13.1393], [['place', 'station'], '^rajan[au]kunte$', 77.56394, 13.16919], [['place'], '^yelahanka new town$', 77.5810, 13.1003]] },
  { name: 'Kanakapura Road and the Art of Living', start: 'Banashankari',
    blurb: 'South out of the city to the Art of Living campus on the Udayapura hills, with a long gentle drop home.',
    pts: [[['place'], '^banashankari$', 77.5468, 12.9255], [['sight', 'place', 'stop'], 'art of living', 77.5100, 12.8270], [['place'], '^banashankari$', 77.5468, 12.9255]] },
  { name: 'Bannerghatta forest edge', start: 'JP Nagar',
    blurb: 'Out to the national park gates and round the quiet roads on its eastern edge, where the city gives way to scrub and granite.',
    pts: [[['place'], '^j ?p nagar$', 77.5857, 12.9063], [['place', 'sight'], '^banner[a-z]*atta$', 77.57895, 12.81334], [['place'], '^jigani$', 77.6380, 12.7860], [['place'], '^j ?p nagar$', 77.5857, 12.9063]] },
  { name: 'Savandurga monolith', start: 'Kengeri', shape: 'outback',
    blurb: 'West on Magadi side roads to the foot of one of the biggest granite monoliths in Asia, through farmland and small hills.',
    pts: [[['place'], '^kengeri$', 77.4826, 12.9116], [['peak', 'place'], 'savandurga|savana ?durga', 77.2924, 12.9196], [['place'], '^kengeri$', 77.4826, 12.9116]] },
  { name: 'Muthyala Maduvu', start: 'Electronic City', shape: 'outback',
    blurb: 'South-east through Chandapura and Anekal to the little waterfall valley, a favourite Sunday breakfast ride.',
    pts: [[['place', 'station', 'sight', 'park'], '^electronics? city', 77.6602, 12.8452], [['sight', 'view', 'place', 'lake'], 'muthyala ?maduvu|pearl valley', 77.66511, 12.68623], [['place', 'station', 'sight', 'park'], '^electronics? city', 77.6602, 12.8452]] },
  { name: 'Makalidurga hill fort', start: 'Yelahanka New Town', shape: 'outback',
    blurb: 'A long ride north-west via Doddaballapura to the rocky hill fort and the railway line at its foot.',
    pts: [[['place'], '^yelahanka new town$', 77.5810, 13.1003], [['peak', 'station'], '^makali ?durga$', 77.5015, 13.43287], [['place'], '^yelahanka new town$', 77.5810, 13.1003]] },
  { name: 'Hoskote lake loop', start: 'K R Puram',
    blurb: 'East past Old Madras Road to the big lake at Hoskote and back through the farms around Budigere.',
    pts: [[['place', 'station'], '^k ?r ?puram|krishnarajapuram', 77.6955, 13.0076], [['lake'], '^hosa?kote lake$', 77.76678, 13.07421], [['place'], '^budigere$', 77.7472, 13.13515], [['place', 'station'], '^k ?r ?puram|krishnarajapuram', 77.6955, 13.0076]] },
  { name: 'TG Halli and Manchanabele reservoirs', start: 'Nagarabhavi',
    blurb: 'West into the hills beyond Kengeri on farm roads, past the TG Halli reservoir and round to the Manchanabele dam.',
    pts: [[['place'], '^nagara?bhavi$', 77.5131, 12.9664], [['lake'], '^(thippagondanahalli|tg halli) reservoir$', 77.33702, 12.98115], [['lake'], '^manchanabele', 77.32695, 12.89887], [['place'], '^nagara?bhavi$', 77.5131, 12.9664]] },
  { name: 'Cubbon Park and Lalbagh dawn loop', start: 'Cubbon Park',
    blurb: 'Short and early: the two great gardens of the city joined by its quietest morning streets. Good for a weekday before work.',
    pts: [[['park'], '^cubbon park$', 77.5929, 12.9763], [['park'], '^lal ?bagh', 77.5848, 12.9507], [['park'], '^cubbon park$', 77.5929, 12.9763]] },
];
E.ensureStates();
const out = [];
for (const c of C) {
  const found = c.pts.map(find), vs = [];
  let bad = false;
  for (const f of found) { const s = E.snap(f.lon, f.lat, 4000); if (!s) { bad = true; break; } vs.push(s.v); }
  const tag = found.map((f) => (f.name ? `${f.name} [${f.kind}${f.d >= 0 ? ' ' + (f.d * 111).toFixed(1) + 'km off' : ''}]` : 'FALLBACK')).join(' -> ');
  if (bad) { console.log('SKIP (off the network)', c.name, '|', tag); continue; }
  const r = E.reroute({ ctrl: vs, meta: { shape: 'custom', name: c.name } });
  if (!r) { console.log('SKIP (no route)', c.name, '|', tag); continue; }
  const km = r.stats.dist / 1000, m = r.stats.asc;
  console.log(`${c.name}: ${km.toFixed(1)} km, ${Math.round(m)} m up, ${(r.stats.time / 3600).toFixed(1)} h | ${tag}`);
  out.push({ name: c.name, blurb: c.blurb, start: c.start, shape: c.shape || 'loop', km: Math.round(km * 10) / 10, m: Math.round(m), pts: found.map((f) => [Math.round(f.lon * 1e5) / 1e5, Math.round(f.lat * 1e5) / 1e5]) });
}
fs.writeFileSync(dir + '/classics.json', JSON.stringify(out));
console.log('wrote', out.length, 'classics');
