"""Assemble Dawnline's index.html from the parts and the built data.
usage: python3 assemble.py data_dir out_dir [--test]
data_dir holds graph.wasm dem.wasm pois.wasm base.wasm c_*.wasm g_*.wasm chunks.txt meta.json classics.json
"""
import sys, os, json, glob, shutil
B = os.path.dirname(os.path.abspath(__file__))
data, out = sys.argv[1], sys.argv[2]; test = '--test' in sys.argv
os.makedirs(os.path.join(out, 'd'), exist_ok=True)
for f in glob.glob(os.path.join(data, '*.wasm')):
    dst = os.path.join(out, 'd', os.path.basename(f))
    if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(f): shutil.copy(f, dst)
meta = json.load(open(os.path.join(data, 'meta.json')))
chunks = [c for c in open(os.path.join(data, 'chunks.txt')).read().split('\n') if c]
glyphs = sorted(os.path.basename(f)[2:-5] for f in glob.glob(os.path.join(out, 'd', 'g_*.wasm')))
files = {k: f'd/{k}.wasm' for k in ('graph', 'dem', 'pois', 'base')}
man = {'dir': 'd', 'files': files, 'sizes': {v: os.path.getsize(os.path.join(out, v)) for v in files.values()}, 'chunks': chunks, 'glyphs': glyphs,
       'bbox': [77.10, 12.45, 78.00, 13.55], 'built': meta.get('built', ''), 'url': meta.get('url', ''), 'home': [77.5929, 12.9763, 'Cubbon Park'], 'junctions': meta.get('junctions', '')}
classics = json.load(open(os.path.join(data, 'classics.json'))) if os.path.exists(os.path.join(data, 'classics.json')) else []
html = open(f'{B}/ui.html').read()
html = html.replace('/*@ENGINE@*/', open(f'{B}/engine.js').read())
html = html.replace('/*@MANIFEST@*/', 'window.DAWN_MANIFEST = ' + json.dumps(man, separators=(',', ':')) + ';\nwindow.DAWN_CLASSICS = ' + json.dumps(classics, separators=(',', ':'), ensure_ascii=False) + ';')
html = html.replace('/*@APP@*/', ''.join(open(f'{B}/app{i}.js').read() for i in range(1, 6)))
if '--standalone' in sys.argv:
    html = html.replace('      <claude-share></claude-share>\n', '')
    html = html.replace('claude-share{--claude-height:36px;--claude-radius:12px;--claude-background:var(--soft);--claude-color:var(--ink2);--claude-font-family:var(--f)}\n', '')
    a = html.index('<meta name="claude:search"'); b = html.index('>', a) + 1
    desc = 'Plan cycling loops around Bengaluru that beat the heat: sunrise and temperature along the ride, water and chai, bakery and petrol-pump refill stops, climbs and GPX export.'
    fav = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='12' fill='%231B1530'/%3E%3Ccircle cx='20' cy='24' r='10' fill='%23F7B32B'/%3E%3Crect y='24' width='40' height='16' fill='%231B1530'/%3E%3Cpath d='M17 40l2.2-14h1.6L23 40' fill='%23fff'/%3E%3Cpath d='M6 24h28' stroke='%23F7B32B' stroke-width='1.6'/%3E%3C/svg%3E"
    html = html[:a] + f'<meta name="description" content="{desc}">\n<meta property="og:title" content="Dawnline - Bengaluru ride planner">\n<meta property="og:description" content="{desc}">\n<meta name="theme-color" content="#1B1530">\n<link rel="icon" href="{fav}">' + html[b:]
    assert 'claude-share' not in html and 'claude:search' not in html
if test:
    html = html.replace('https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/5.6.0/maplibre-gl.min.js', 'maplibre-gl.js')
    shutil.copy(os.path.join(B, 'node_modules/maplibre-gl/dist/maplibre-gl.js'), os.path.join(out, 'maplibre-gl.js'))
open(os.path.join(out, 'index.html'), 'w').write(html)
print('index.html', len(html), 'bytes;', len(chunks), 'chunks;', len(glyphs), 'glyph files')
