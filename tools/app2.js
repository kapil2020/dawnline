
// ------------------------------------------------------------------ map style
function theme() {
  const t = document.documentElement.getAttribute('data-theme');
  if (t === 'dark' || t === 'light') return t;
  return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
const PAL = {
  light: { land: '#F1EFEA', farm: '#EAEBDE', green: '#D5E7CA', forest: '#C7DDBB', scrub: '#E2E4D0', air: '#E7E4EE', water: '#9FCDE3', waterline: '#86BFD8',
    trunk: '#F8D49A', trunkc: '#D6A257', major: '#FFFFFF', majorc: '#CEC7BB', minor: '#FFFFFF', minorc: '#DAD4CA', service: '#FBFAF7', track: '#B49A72', path: '#9A8E7E', cycle: '#159A63', rail: '#A9A3B6', metro: '#8A55C9',
    label: '#272140', label2: '#5A5470', halo: '#F6F5F1', wlabel: '#2C7CA1', glabel: '#3A7142', shade: '#4A4458', hilite: '#FFFFFF', casing: '#FFFFFF', ink: '#1B1530', sky: '#F6D9C0', horizon: '#FBE8D8', fog: '#F1EFEA' },
  dark: { land: '#15131F', farm: '#181824', green: '#162820', forest: '#13261C', scrub: '#1B1F1D', air: '#1D1A2B', water: '#0B2A38', waterline: '#0F3647',
    trunk: '#5E4624', trunkc: '#0B0A12', major: '#3C3753', majorc: '#0B0A12', minor: '#2B2741', minorc: '#0E0C18', service: '#24213A', track: '#7A6A4E', path: '#6E6680', cycle: '#3CC98A', rail: '#4A4560', metro: '#A98BF2',
    label: '#E9E5F5', label2: '#A9A2C2', halo: '#0C0A15', wlabel: '#62ABCB', glabel: '#6DB47A', shade: '#000000', hilite: '#5E5A78', casing: '#0C0A15', ink: '#F2EFFA', sky: '#1B1530', horizon: '#2C2246', fog: '#15131F' },
};
const RCOL = () => { const cs = getComputedStyle(document.documentElement); return ['--r1', '--r2', '--r3', '--r4'].map((v) => cs.getPropertyValue(v).trim()); };
const zi = (stops, base) => ['interpolate', ['exponential', base || 1.5], ['zoom'], ...stops.flat()];
const F = { med: ['Anek Medium'], semi: ['Anek SemiBold'], cs: ['Anek Cond SemiBold'], cm: ['Anek Cond Medium'] };
function buildStyle() {
  const p = PAL[theme()], k = ['get', 'k'], dark = theme() === 'dark';
  const empty = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
  const W = (m) => ['match', k, 'trunk', 1.3 * m, 'motorway', 1.3 * m, 'primary', 1.15 * m, 'secondary', 1 * m, 'tertiary', 0.85 * m, 0.7 * m];
  const isMajor = ['in', k, ['literal', ['primary', 'secondary', 'tertiary']]];
  const isTrunk = ['in', k, ['literal', ['trunk', 'motorway']]];
  const layers = [
    { id: 'bg', type: 'background', paint: { 'background-color': p.land } },
    { id: 'farm', type: 'fill', source: 'b', 'source-layer': 'land', minzoom: 11, filter: ['==', k, 'farm'], paint: { 'fill-color': p.farm, 'fill-opacity': zi([[11, 0], [13, 0.9]]) } },
    { id: 'green', type: 'fill', source: 'b', 'source-layer': 'land', filter: ['in', k, ['literal', ['park', 'nature', 'grass']]], paint: { 'fill-color': p.green, 'fill-opacity': zi([[7, 0.6], [12, 0.95]]) } },
    { id: 'forest', type: 'fill', source: 'b', 'source-layer': 'land', filter: ['in', k, ['literal', ['forest', 'scrub']]], paint: { 'fill-color': ['match', k, 'forest', p.forest, p.scrub], 'fill-opacity': 0.85 } },
    { id: 'air', type: 'fill', source: 'b', 'source-layer': 'land', filter: ['==', k, 'airport'], paint: { 'fill-color': p.air } },
    { id: 'hills', type: 'hillshade', source: 'dem', layout: { visibility: state.layers.hill ? 'visible' : 'none' }, paint: { 'hillshade-shadow-color': p.shade, 'hillshade-highlight-color': p.hilite, 'hillshade-accent-color': p.shade, 'hillshade-exaggeration': zi([[8, dark ? 0.5 : 0.36], [14, dark ? 0.32 : 0.24]], 1) } },
    { id: 'water', type: 'fill', source: 'b', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': p.water } },
    { id: 'river', type: 'line', source: 'b', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': p.waterline, 'line-width': ['match', k, 'river', 1.6, 'canal', 1.2, 0.7], 'line-opacity': zi([[10, 0.5], [14, 1]]) } },
    { id: 'rail', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 9, filter: ['==', k, 'rail'], paint: { 'line-color': p.rail, 'line-width': zi([[9, 0.6], [15, 1.8]]), 'line-dasharray': [4, 2] } },
    { id: 'metro', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 10, filter: ['==', k, 'metro'], paint: { 'line-color': p.metro, 'line-width': zi([[10, 1], [15, 3]]), 'line-opacity': 0.7 } },
    { id: 'path', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 13, filter: ['==', k, 'path'], paint: { 'line-color': p.path, 'line-width': zi([[13, 0.6], [17, 1.6]]), 'line-dasharray': [2, 1.6] } },
    { id: 'track', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 12, filter: ['==', k, 'track'], paint: { 'line-color': p.track, 'line-width': zi([[12, 0.7], [17, 2.2]]), 'line-dasharray': [3, 1.5] } },
    { id: 'minor-c', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 13, filter: ['in', k, ['literal', ['minor', 'service']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.minorc, 'line-width': zi([[13, 1.6], [15, 5], [18, 20]]) } },
    { id: 'major-c', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 10, filter: isMajor, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.majorc, 'line-width': zi([[10, W(1.4)], [12, W(3)], [14, W(6.5)], [16, W(14)], [18, W(30)]]) } },
    { id: 'minor', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 11, filter: ['in', k, ['literal', ['minor', 'service']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', k, 'service', p.service, p.minor], 'line-width': zi([[11, 0.35], [13, 0.9], [15, 3.4], [18, 17]]) } },
    { id: 'major', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 7, filter: isMajor, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.major, 'line-width': zi([[7, W(0.4)], [10, W(0.9)], [12, W(2)], [14, W(4.6)], [16, W(11)], [18, W(26)]]) } },
    { id: 'trunk-c', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 8, filter: isTrunk, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.trunkc, 'line-width': zi([[8, 1.8], [12, 4.4], [14, 8], [16, 16], [18, 34]]) } },
    { id: 'trunk', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 5, filter: isTrunk, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.trunk, 'line-width': zi([[5, 0.7], [8, 1.2], [12, 3], [14, 6], [16, 13], [18, 30]]) } },
    { id: 'cycle', type: 'line', source: 'b', 'source-layer': 'roads', minzoom: 12, filter: ['==', k, 'cycle'], layout: { 'line-cap': 'round' }, paint: { 'line-color': p.cycle, 'line-width': zi([[12, 1], [16, 3]]) } },
    // routes
    { id: 'hl', type: 'line', source: 'hl', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.ink, 'line-width': 16, 'line-opacity': 0.2 } },
    { id: 'alts-c', type: 'line', source: 'alts', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.casing, 'line-width': zi([[8, 4.5], [14, 7]], 1), 'line-opacity': 0.9 } },
    { id: 'alts', type: 'line', source: 'alts', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': zi([[8, 2.4], [14, 3.8]], 1), 'line-opacity': 0.7 } },
    { id: 'preview', type: 'line', source: 'preview', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': zi([[8, 4.5], [14, 6.5]], 1) } },
    { id: 'alts-hit', type: 'line', source: 'alts', paint: { 'line-color': '#000', 'line-width': 18, 'line-opacity': 0 } },
    { id: 'route-sh', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0B0716', 'line-width': zi([[8, 10], [14, 15], [17, 19]], 1), 'line-blur': 7, 'line-opacity': dark ? 0.55 : 0.22, 'line-translate': [0, 2] } },
    { id: 'route-c', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.casing, 'line-width': zi([[8, 7], [14, 10], [17, 13.5]], 1) } },
    { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': zi([[8, 4], [14, 6], [17, 8.5]], 1) } },
    { id: 'route-arrows', type: 'symbol', source: 'route', minzoom: 10.5, layout: { 'symbol-placement': 'line', 'symbol-spacing': 120, 'icon-image': 'arrow', 'icon-size': 0.5, 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map' } },
    { id: 'route-hit', type: 'line', source: 'route', paint: { 'line-color': '#000', 'line-width': 20, 'line-opacity': 0 } },
    // labels
    { id: 'street-l', type: 'symbol', source: 'streets', minzoom: 14, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': F.cm, 'text-size': zi([[14, 11], [17, 13.5]], 1), 'symbol-spacing': 320, 'text-max-angle': 35 }, paint: { 'text-color': p.label2, 'text-halo-color': p.halo, 'text-halo-width': 1.5 } },
    { id: 'road-l', type: 'symbol', source: 'b', 'source-layer': 'roads', minzoom: 12, filter: ['all', ['has', 'n'], ['in', k, ['literal', ['trunk', 'primary', 'secondary', 'tertiary', 'minor']]]], layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': F.cm, 'text-size': zi([[12, 10.5], [16, 13.5]], 1), 'symbol-spacing': 360, 'text-max-angle': 32 }, paint: { 'text-color': p.label2, 'text-halo-color': p.halo, 'text-halo-width': 1.6 } },
    { id: 'ref-l', type: 'symbol', source: 'b', 'source-layer': 'roads', minzoom: 8, filter: ['all', ['has', 'r'], isTrunk], layout: { 'symbol-placement': 'line', 'text-field': ['get', 'r'], 'text-font': F.cs, 'text-size': 11, 'symbol-spacing': 440, 'text-rotation-alignment': 'viewport', 'text-padding': 6 }, paint: { 'text-color': dark ? '#F8D49A' : '#7A4A0C', 'text-halo-color': p.halo, 'text-halo-width': 2 } },
    { id: 'water-l', type: 'symbol', source: 'b', 'source-layer': 'labels', filter: ['==', k, 'lake'], layout: { 'text-field': ['get', 'n'], 'text-font': F.cm, 'text-size': zi([[9, 11], [14, 14]], 1), 'text-max-width': 7, 'text-letter-spacing': 0.02 }, paint: { 'text-color': p.wlabel, 'text-halo-color': p.halo, 'text-halo-width': 1.2 } },
    { id: 'green-l', type: 'symbol', source: 'b', 'source-layer': 'labels', filter: ['in', k, ['literal', ['park', 'nature']]], layout: { 'text-field': ['get', 'n'], 'text-font': F.cm, 'text-size': 12, 'text-max-width': 7 }, paint: { 'text-color': p.glabel, 'text-halo-color': p.halo, 'text-halo-width': 1.2 } },
    { id: 'peak-l', type: 'symbol', source: 'b', 'source-layer': 'labels', minzoom: 10, filter: ['==', k, 'peak'], layout: { 'text-field': ['case', ['has', 'e'], ['concat', '▲ ', ['get', 'n'], '\n', ['to-string', ['get', 'e']], ' m'], ['concat', '▲ ', ['get', 'n']]], 'text-font': F.med, 'text-size': 11.5, 'text-max-width': 9 }, paint: { 'text-color': p.label2, 'text-halo-color': p.halo, 'text-halo-width': 1.4 } },
    { id: 'hood-l', type: 'symbol', source: 'b', 'source-layer': 'places', minzoom: 11.5, filter: ['in', k, ['literal', ['hood', 'hamlet']]], layout: { 'text-field': ['get', 'n'], 'text-font': F.cm, 'text-size': zi([[11.5, 11], [15, 13.5]], 1), 'text-max-width': 7 }, paint: { 'text-color': p.label2, 'text-halo-color': p.halo, 'text-halo-width': 1.4 } },
    { id: 'place-l', type: 'symbol', source: 'b', 'source-layer': 'places', filter: ['in', k, ['literal', ['city', 'town', 'suburb', 'village']]], layout: { 'text-field': ['get', 'n'], 'text-font': ['match', k, 'city', ['literal', F.semi], 'town', ['literal', F.semi], ['literal', F.med]], 'text-size': ['interpolate', ['linear'], ['zoom'], 8, ['match', k, 'city', 16, 'town', 13, 11], 13, ['match', k, 'city', 22, 'town', 17, 'suburb', 14.5, 13]], 'text-max-width': 8, 'symbol-sort-key': ['match', k, 'city', 0, 'town', 1, 'suburb', 2, 3] }, paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.8 } },
    // stops, pois, markers
    { id: 'allstops', type: 'symbol', source: 'allstops', minzoom: 12.5, layout: { 'icon-image': ['concat', 'st-', ['to-string', ['get', 't']]], 'icon-size': zi([[12.5, 0.6], [16, 0.9]], 1), 'icon-allow-overlap': false, 'icon-padding': 1 } },
    { id: 'poi', type: 'symbol', source: 'poi', minzoom: 9.5, layout: { 'icon-image': ['get', 'im'], 'icon-size': zi([[9.5, 0.62], [15, 0.9]], 1), 'icon-allow-overlap': false, 'text-field': ['step', ['zoom'], '', 13, ['get', 'n']], 'text-font': F.med, 'text-size': 11.5, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 8 }, paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.4 } },
    { id: 'rstops', type: 'symbol', source: 'rstops', filter: ['==', ['get', 'p'], 0], minzoom: 12, layout: { 'icon-image': ['concat', 'st-', ['to-string', ['get', 't']]], 'icon-size': zi([[12, 0.62], [16, 0.95]], 1), 'icon-allow-overlap': false, 'icon-padding': 3, 'symbol-sort-key': ['get', 'r'], 'text-field': ['step', ['zoom'], '', 14.5, ['get', 'n']], 'text-font': F.med, 'text-size': 11.5, 'text-offset': [0, 1.25], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 8 }, paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.4 } },
    { id: 'marks', type: 'circle', source: 'marks', paint: { 'circle-radius': 9, 'circle-color': p.casing, 'circle-stroke-color': ['get', 'c'], 'circle-stroke-width': 1.6 } },
    { id: 'marks-l', type: 'symbol', source: 'marks', layout: { 'text-field': ['get', 't'], 'text-font': F.semi, 'text-size': 10.5, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': p.ink } },
    { id: 'pstops', type: 'symbol', source: 'rstops', filter: ['==', ['get', 'p'], 1], layout: { 'icon-image': ['concat', 'sp-', ['to-string', ['get', 't']]], 'icon-size': 0.8, 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'text-field': ['step', ['zoom'], '', 12.5, ['get', 'n']], 'text-font': F.semi, 'text-size': 12, 'text-offset': [0, 1.6], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 }, paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.6 } },
    { id: 'tags', type: 'circle', source: 'tags', paint: { 'circle-radius': ['case', ['==', ['get', 's'], 1], 12, 10.5], 'circle-color': ['get', 'c'], 'circle-stroke-color': p.casing, 'circle-stroke-width': 2.2 } },
    { id: 'tags-l', type: 'symbol', source: 'tags', layout: { 'text-field': ['get', 't'], 'text-font': F.semi, 'text-size': 13, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#FFFFFF' } },
  ];
  return {
    version: 8, glyphs: 'dawn://g/{fontstack}/{range}',
    sources: {
      b: { type: 'vector', tiles: ['dawn://t/{z}/{x}/{y}'], minzoom: 0, maxzoom: 13, bounds: MAN.bbox },
      dem: { type: 'raster-dem', tiles: ['dawn://dem/{z}/{x}/{y}'], tileSize: 256, minzoom: 7, maxzoom: 12, encoding: 'terrarium', bounds: MAN.bbox },
      dem3d: { type: 'raster-dem', tiles: ['dawn://dem/{z}/{x}/{y}'], tileSize: 256, minzoom: 7, maxzoom: 12, encoding: 'terrarium', bounds: MAN.bbox },
      alts: empty, route: empty, marks: empty, hl: empty, poi: empty, streets: empty, preview: empty, tags: empty, rstops: empty, allstops: empty,
    },
    sky: { 'sky-color': p.sky, 'horizon-color': p.horizon, 'fog-color': p.fog, 'fog-ground-blend': 0.55, 'horizon-fog-blend': 0.6, 'sky-horizon-blend': 0.7, 'atmosphere-blend': 0 },
    layers,
  };
}

// refill stop types; icon paths are the same drawings as the page's symbols
const STOP_T = [
  { k: 'chai', n: 'Tea & coffee', ic: 'cup', c: '#9C4F1F', d: 'M5 9h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 4h-2M9 3c0 1.5 1 1.5 1 3M13 3c0 1.5 1 1.5 1 3' },
  { k: 'bakery', n: 'Bakery', ic: 'bun', c: '#B77300', d: 'M4 15a8 6 0 0 1 16 0v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM9 10l1 3M14 10l-1 3' },
  { k: 'eat', n: 'Darshini or eatery', ic: 'plate', c: '#C2412D', d: 'M7 13a6 6 0 1 0 12 0a6 6 0 1 0-12 0M10.5 13a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M4 4v6a1.5 1.5 0 0 0 3 0V4M5.5 10v10' },
  { k: 'fuel', n: 'Petrol pump', ic: 'fuel', c: '#2B62B0', d: 'M4 20V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v15M3 20h12M6 8h6M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3' },
  { k: 'shop', n: 'Shop', ic: 'bag', c: '#6A4BC4', d: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2' },
  { k: 'water', n: 'Drinking water', ic: 'drop', c: '#0E8DC1', d: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z' },
  { k: 'wc', n: 'Toilet', ic: 'wc', c: '#5F6B7A', d: 'M5 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M15 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5 21v-6H4l1-6h4l1 6H9v6M15 9h4v6h-1v6h-2v-6h-1z' },
];
const POI_IM = {
  'pi-shop': { c: '#6A4BC4', d: 'M2 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M6 16l4-8h5l3 8M10 8l4 8M9 8h3' },
  'pi-metro': { c: '#7E3FB8', d: 'M8 4h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM5 11h14M8 18l-2 3M16 18l2 3' },
  'pi-hosp': { c: '#BF3328', d: 'M12 6v12M6 12h12' },
  'pi-peak': { c: '#4B5D3A', d: 'M2 20l7-12 4 7 2-3 7 8z' },
};
function drawIcon(id) {
  const dpr = 2;
  let col, d, big = false, ring = false;
  if (id.startsWith('st-') || id.startsWith('sp-')) { const t = STOP_T[+id.slice(3)]; if (!t) return null; col = t.c; d = t.d; big = id[1] === 'p'; ring = big; }
  else if (POI_IM[id]) { col = POI_IM[id].c; d = POI_IM[id].d; }
  else if (id === 'arrow') {
    const c = document.createElement('canvas'); c.width = c.height = 28; const x = c.getContext('2d');
    x.strokeStyle = theme() === 'dark' ? '#0C0A15' : '#FFFFFF'; x.lineWidth = 4.5; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath(); x.moveTo(9, 6); x.lineTo(19, 14); x.lineTo(9, 22); x.stroke();
    return x.getImageData(0, 0, 28, 28);
  } else return null;
  const S = (big ? 40 : 28) * dpr, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const R = S / 2;
  if (ring) { x.fillStyle = 'rgba(0,0,0,.28)'; x.beginPath(); x.arc(R, R + 1.5 * dpr, R - 2 * dpr, 0, 7); x.fill(); x.fillStyle = '#FFFFFF'; x.beginPath(); x.arc(R, R, R - 2 * dpr, 0, 7); x.fill(); }
  x.fillStyle = col; x.beginPath(); x.arc(R, R, R - (ring ? 5 : 2) * dpr, 0, 7); x.fill();
  if (!ring) { x.strokeStyle = '#FFFFFF'; x.lineWidth = 1.6 * dpr; x.stroke(); }
  const s = (big ? 20 : 15) * dpr / 24; x.save(); x.translate(R - 12 * s, R - 12 * s); x.scale(s, s);
  x.strokeStyle = '#FFFFFF'; x.lineWidth = 2.1; x.lineCap = 'round'; x.lineJoin = 'round'; x.stroke(new Path2D(d)); x.restore();
  return { img: x.getImageData(0, 0, S, S), pr: dpr };
}

// ------------------------------------------------------------------ map
let map;
const srcData = {};
function setSrc(name, features) {
  srcData[name] = { type: 'FeatureCollection', features: features || [] };
  const s = map && map.getSource(name); if (s) s.setData(srcData[name]);
}
function initMap() {
  const [w, s, e, n] = MAN.bbox;
  map = new maplibregl.Map({
    container: 'map', style: buildStyle(), center: [HOME[0], HOME[1]], zoom: 11.2, minZoom: 8, maxZoom: 17.5, maxPitch: 75,
    maxBounds: [[w - 0.4, s - 0.3], [e + 0.4, n + 0.3]], attributionControl: false, dragRotate: true, pitchWithRotate: true, fadeDuration: 150,
  });
  map.on('styleimagemissing', (ev) => {
    const r = drawIcon(ev.id); if (!r) return;
    if (r instanceof ImageData) map.addImage(ev.id, r, { pixelRatio: 2 }); else map.addImage(ev.id, r.img, { pixelRatio: r.pr });
  });
  map.on('style.load', () => { for (const k in srcData) if (srcData[k]) { const s2 = map.getSource(k); if (s2) s2.setData(srcData[k]); } if (live.threeD) map.setTerrain({ source: 'dem3d', exaggeration: 1.4 }); });
  const retheme = () => { if (map._dTheme === theme()) return; map._dTheme = theme(); if (map.hasImage('arrow')) map.removeImage('arrow'); map.setStyle(buildStyle()); if (live.routes.length) { drawRoutes(); drawProfile(); } };
  map._dTheme = theme();
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);
  applyMapPad();
  new ResizeObserver(() => { map.resize(); applyMapPad(); drawProfile(); }).observe($('#mapwrap'));
  return map;
}
function applyMapPad() { if (!map) return; const p = $('#panel'), left = isPhone() ? 0 : p.offsetLeft + p.offsetWidth; if (map._dPad === left) return; map._dPad = left; map.setPadding({ left, top: 0, right: 0, bottom: 0 }); }

// ------------------------------------------------------------------ worker RPC
let worker, rpcId = 0;
const rpcWait = new Map();
function startWorker(graphBuf) {
  const src = $('#worker-src').textContent;
  worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.t === 'ready') { rpcWait.get('ready')(m.info); return; }
    if (m.t === 'error') { console.error('engine', m.message); const w = rpcWait.get(m.id); if (w) { rpcWait.delete(m.id); w(null); } onPlanMsg({ t: 'done', id: m.id, n: 0, reason: 'error' }); return; }
    if (m.t === 'top' || m.t === 'cand' || m.t === 'progress' || m.t === 'done') { onPlanMsg(m); return; }
    const w = rpcWait.get(m.id); if (w) { rpcWait.delete(m.id); w(m); }
  };
  return new Promise((res) => { rpcWait.set('ready', res); worker.postMessage({ t: 'init', graph: graphBuf, profile: engineProfile() }, [graphBuf]); });
}
function rpc(msg) { return new Promise((res) => { const id = ++rpcId; msg.id = id; rpcWait.set(id, res); worker.postMessage(msg); }); }
async function snapTo(lon, lat, maxM) { const m = await rpc({ t: 'snap', lon, lat, maxM: maxM || 2500 }); return m && m.res; }
function engineProfile() {
  return { bike: state.bike, flatKmh: state.speed, surface: state.surface, traffic: [0, 0.25, 0.5, 0.75, 1][state.traffic], hills: [-1, -0.5, 0, 0.5, 1][state.hills], nh: !!state.nh, rush: rushFactor(), sigWait: 8 };
}
