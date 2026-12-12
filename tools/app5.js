
// ------------------------------------------------------------------ export
const xmlEsc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
function refillPoints(r) { const p = refillPlan(r); return p.plan.concat(p.food ? [p.food] : []).sort((a, b) => a.d - b.d); }
function toGpx(r, name) {
  const s = r.stats, p = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="Dawnline" xmlns="http://www.topografix.com/GPX/1/1">', `<metadata><name>${xmlEsc(name)}</name><desc>${xmlEsc(`${fmt.km(s.dist)} km, ${fmt.m(s.asc)} m climbing`)}</desc></metadata>`];
  for (const q of refillPoints(r)) p.push(`<wpt lat="${q.lat.toFixed(5)}" lon="${q.lon.toFixed(5)}"><name>${xmlEsc(q.name.slice(0, 30))}</name><desc>${xmlEsc(STOP_T[q.t].n + ' at km ' + fmt.km(q.d))}</desc><sym>${q.t <= 2 ? 'Restaurant' : 'Drinking Water'}</sym></wpt>`);
  p.push(`<trk><name>${xmlEsc(name)}</name><trkseg>`);
  for (let i = 0; i < r.n; i++) p.push(`<trkpt lat="${(r.ys[i] * 1e-5).toFixed(5)}" lon="${(r.xs[i] * 1e-5).toFixed(5)}"><ele>${r.zs[i].toFixed(1)}</ele></trkpt>`);
  p.push('</trkseg></trk></gpx>'); return p.join('\n');
}
function toTcx(r, name) {
  const t0 = Date.UTC(2026, 0, 1), iso = (s) => new Date(t0 + s * 1000).toISOString().replace('.000', ''), pos = (i) => `<Position><LatitudeDegrees>${(r.ys[i] * 1e-5).toFixed(5)}</LatitudeDegrees><LongitudeDegrees>${(r.xs[i] * 1e-5).toFixed(5)}</LongitudeDegrees></Position>`;
  const short = xmlEsc(name.slice(0, 15)), last = r.n - 1;
  const p = ['<?xml version="1.0" encoding="UTF-8"?>', '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">', `<Folders><Courses><CourseFolder Name="Courses"><CourseNameRef><Id>${short}</Id></CourseNameRef></CourseFolder></Courses></Folders>`, `<Courses><Course><Name>${short}</Name>`,
    `<Lap><TotalTimeSeconds>${r.ts[last].toFixed(0)}</TotalTimeSeconds><DistanceMeters>${r.ds[last].toFixed(0)}</DistanceMeters><BeginPosition>${pos(0).slice(10, -11)}</BeginPosition><EndPosition>${pos(last).slice(10, -11)}</EndPosition><Intensity>Active</Intensity></Lap>`, '<Track>'];
  for (let i = 0; i < r.n; i++) p.push(`<Trackpoint><Time>${iso(r.ts[i])}</Time>${pos(i)}<AltitudeMeters>${r.zs[i].toFixed(1)}</AltitudeMeters><DistanceMeters>${r.ds[i].toFixed(1)}</DistanceMeters></Trackpoint>`);
  p.push('</Track>');
  const pts = [];
  const typ = { left: 'Left', right: 'Right', 'slight-left': 'Left', 'slight-right': 'Right', 'sharp-left': 'Left', 'sharp-right': 'Right', straight: 'Straight' };
  for (const q of r.cues) if (typ[q.type]) pts.push([q.i, typ[q.type], typ[q.type], q.name ? shortRoad(q.name) : '']);
  for (const c of r.climbs) { let i = 0; while (i < r.n - 1 && r.ds[i] < c.d1) i++; pts.push([i, 'Summit', 'Summit', `Top of ${c.name ? shortRoad(c.name) : 'climb'}`]); }
  for (const q of refillPoints(r)) { const i = nearestIdx(r, q.lon, q.lat); pts.push([i, q.t <= 2 ? 'Food' : 'Refill', q.t <= 2 ? 'Food' : 'Water', q.name]); }
  pts.sort((a, b) => a[0] - b[0]);
  for (const [i, label, kind, note] of pts) p.push(`<CoursePoint><Name>${xmlEsc(label.slice(0, 10))}</Name><Time>${iso(r.ts[i])}</Time>${pos(i)}<PointType>${kind}</PointType>${note ? `<Notes>${xmlEsc(note.slice(0, 60))}</Notes>` : ''}</CoursePoint>`);
  p.push('</Course></Courses></TrainingCenterDatabase>'); return p.join('\n');
}
function toCues(r) {
  const rows = [['km', 'Cue', 'Road']]; for (const q of r.cues) rows.push([fmt.km(q.d, 2), cueText(q), q.name || '']);
  for (const q of refillPoints(r)) rows.push([fmt.km(q.d, 2), 'Refill: ' + STOP_T[q.t].n, q.name]);
  rows.sort((a, b) => (a[0] === 'km' ? -1 : b[0] === 'km' ? 1 : a[0] - b[0]));
  return rows.map((x) => x.map((c) => (/[",\n]/.test(c) ? '"' + String(c).replace(/"/g, '""') + '"' : c)).join(',')).join('\n');
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const d = new Date(), dosT = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosD = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const nm = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
    parts.push(new Uint8Array(h.buffer), nm, data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nm); off += 30 + nm.length + data.length;
  }
  let cs = 0; for (const c of central) cs += c.length;
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'ride';
const cap = { dl: null, sample: null, db: null };
// inside Claude a page saves through the downloads capability; on its own website a plain link download works
const canSave = () => !!cap.dl || !(window.claude && window.claude.use);
async function saveBlob(filename, blob) {
  if (cap.dl) return cap.dl.save({ filename, data: blob });
  if (window.claude && window.claude.use) throw { code: 'unavailable' };
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
}
function closeOverlay() { $('#overlay').innerHTML = ''; }
function sheet(html) {
  $('#overlay').innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  const sc = $('#overlay .scrim'); sc.addEventListener('mousedown', (ev) => { if (ev.target === sc) closeOverlay(); });
  return $('#overlay .sheet');
}
function openExport(r) {
  const s = r.stats, nm0 = r.title || 'Dawnline ride', np = refillPoints(r).length;
  const el = sheet(`<div class="hd"><h2>Send to your device</h2><button type="button" class="pill sq" data-x aria-label="Close">${ic('x')}</button></div>
    <input class="name" id="ex-name" value="${esc(nm0)}" aria-label="Route name" maxlength="80">
    <p class="num">${fmt.km(s.dist)} km · ${fmt.m(s.asc)} m climbing · ${r.cues.length > 2 ? `${r.cues.length - 2} turn cues · ` : ''}${np} refill stop${np === 1 ? '' : 's'} marked</p>
    <div class="acts" style="flex-wrap:wrap">${canSave() ? `<button type="button" class="btn" id="ex-gpx">${ic('dl')}GPX</button><button type="button" class="btn alt" id="ex-tcx">${ic('dl')}TCX course</button><button type="button" class="btn alt" id="ex-zip">${ic('dl')}All as .zip</button>` : `<button type="button" class="btn" id="ex-copy">${ic('copy')}Copy GPX</button><button type="button" class="btn alt" id="ex-copyt">${ic('copy')}Copy TCX</button>`}</div>
    <p id="ex-msg">${canSave() ? 'GPX has the route with refill stops as waypoints. The TCX course adds turn cues, summits and refills for Garmin. The .zip holds both plus a cue sheet.' : 'Downloads are not available here, so copy the file text and save it as a .gpx or .tcx file.'}</p>
    <textarea id="ex-text" readonly hidden aria-label="Route file contents"></textarea>
    <div class="dest">
      <div><b>Garmin</b><span>Connect → Training &amp; Planning → Courses → Import, pick the .tcx, then send it to your Edge.</span></div>
      <div><b>Wahoo</b><span>In the ELEMNT app, Routes → import from file, or let it sync from Strava.</span></div>
      <div><b>Strava</b><span>Routes → New route → upload the .gpx. It syncs to most bike computers.</span></div>
      <div><b>Phone</b><span>Komoot, Ride with GPS and OsmAnd all open the .gpx for turn-by-turn.</span></div>
    </div>`);
  const name = () => ($('#ex-name').value.trim() || nm0);
  const copy = async (txt, what) => { const ta = $('#ex-text'); try { await navigator.clipboard.writeText(txt); $('#ex-msg').textContent = `${what} copied to the clipboard.`; } catch (e) { ta.hidden = false; ta.value = txt; ta.focus(); ta.select(); $('#ex-msg').textContent = `Copy the ${what} below and save it as a file.`; } };
  el.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-x]')) return closeOverlay();
    if (ev.target.closest('#ex-copy')) return copy(toGpx(r, name()), 'GPX');
    if (ev.target.closest('#ex-copyt')) return copy(toTcx(r, name()), 'TCX');
    const dl = ev.target.closest('#ex-gpx,#ex-tcx,#ex-zip'); if (!dl) return;
    const base = slug(name());
    const file = dl.id === 'ex-gpx' ? [base + '.gpx', new Blob([toGpx(r, name())], { type: 'application/gpx+xml' })]
      : dl.id === 'ex-tcx' ? [base + '.tcx', new Blob([toTcx(r, name())], { type: 'application/vnd.garmin.tcx+xml' })]
      : [base + '.zip', zipStore([{ name: base + '.gpx', text: toGpx(r, name()) }, { name: base + '.tcx', text: toTcx(r, name()) }, { name: base + '-cues.csv', text: toCues(r) }])];
    try { await saveBlob(file[0], file[1]); $('#ex-msg').textContent = `Saved ${file[0]}. Import it in Garmin Connect, Wahoo or Strava.`; }
    catch (e) { $('#ex-msg').textContent = e && e.code === 'declined' ? 'Download cancelled.' : 'The download did not go through here. Try another button.'; }
  });
}

// ------------------------------------------------------------------ share links (#r-<id>)
function rideDoc(r) {
  const s = r.stats, e = { v: 1, name: r.title, when: Date.now(), dist: Math.round(s.dist), asc: Math.round(s.asc), time: Math.round(s.time) };
  if (r.meta.imported) { const step = Math.max(1, Math.ceil(r.n / 1200)), pts = []; for (let i = 0; i < r.n; i += step) pts.push(r.xs[i], r.ys[i], Math.round(r.zs[i])); e.track = pts; }
  else { e.ctrl = r.ctrl.map((v, k) => { const i = r.ctrlIdx[k]; return [r.xs[i], r.ys[i]]; }); e.shape = r.meta.shape; e.profile = { bike: state.bike, speed: state.speed, surface: state.surface, hills: state.hills, traffic: state.traffic, nh: state.nh }; e.start = state.start ? state.start.label : ''; }
  return e;
}
function sanitizeProfile(p) {
  if (!p || typeof p !== 'object') return null; const o = {};
  if (Object.keys(BIKE).includes(p.bike)) o.bike = p.bike;
  if (Number.isFinite(p.speed)) o.speed = clamp(Math.round(p.speed), 12, 40);
  for (const k of ['surface', 'hills', 'traffic']) if (Number.isInteger(p[k])) o[k] = clamp(p[k], 0, k === 'surface' ? 2 : 4);
  if (typeof p.nh === 'boolean') o.nh = p.nh;
  return o;
}
async function shareRide(r) {
  if (!cap.db) return;
  const el = sheet(`<div class="hd"><h2>Share this ride</h2><button type="button" class="pill sq" data-x aria-label="Close">${ic('x')}</button></div><p id="sh-msg">Making a link…</p><div id="sh-body"></div>`);
  el.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-x]')) return closeOverlay();
    if (ev.target.closest('#sh-copy')) { const inp = $('#sh-url'); try { await navigator.clipboard.writeText(inp.value); $('#sh-msg').textContent = 'Link copied. Send it to your riding group.'; } catch (e) { inp.focus(); inp.select(); $('#sh-msg').textContent = 'Select the link and copy it.'; } }
  });
  const id = Math.random().toString(36).slice(2, 6) + Date.now().toString(36).slice(-5);
  try {
    await Promise.race([cap.db.doc('rides/' + id).set(rideDoc(r)), new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), 10000))]);
    if (!$('#sh-msg')) return;
    openedHash = id; try { location.hash = 'r-' + id; } catch (e) { /* the link below still works */ }
    const url = (MAN.url || '') + '#r-' + id;
    $('#sh-msg').textContent = `“${r.title}” opens from this link with the same route and settings.`;
    $('#sh-body').innerHTML = `<input class="name" id="sh-url" readonly value="${esc(url)}" aria-label="Share link"><div class="acts" style="margin-top:10px"><button type="button" class="btn" id="sh-copy">${ic('copy')}Copy link</button></div>`;
  } catch (e) {
    const c = e && e.code; if (!$('#sh-msg')) return;
    $('#sh-msg').textContent = c === 'not_granted' ? 'Sharing needs permission to save rides with this page, and that was declined.' : c === 'quota_exceeded' ? 'This page has stored as many shared rides as it can hold.' : 'The link could not be made just now. Try again in a moment.';
  }
}
let openedHash = '';
async function openFromHash() {
  const m = /^#r-([a-z0-9]{6,14})$/.exec(location.hash || ''); if (!m || !live.ready || openedHash === m[1] || !cap.db) return;
  openedHash = m[1];
  try {
    const snap = await Promise.race([cap.db.doc('rides/' + m[1]).get(), new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), 10000))]);
    if (!snap.exists) return toast('That shared ride is no longer here.');
    const e = snap.data(); if (!e || (!Array.isArray(e.ctrl) && !Array.isArray(e.track))) return toast('That shared ride could not be read.');
    await openRide({ name: String(e.name || 'Shared ride').slice(0, 80), ctrl: e.ctrl, track: e.track, shape: e.shape, profile: sanitizeProfile(e.profile), start: e.start && String(e.start).slice(0, 80) });
  } catch (err) { toast('That shared ride could not be opened.'); }
}

// ------------------------------------------------------------------ saved rides, classics, import
function rides() { return store.get('dawn:rides', []); }
function saveRide(r) {
  const list = rides(), e = Object.assign(rideDoc(r), { id: Date.now().toString(36) });
  list.unshift(e);
  if (store.set('dawn:rides', list.slice(0, 60))) toast(`Saved “${r.title}”. It's under Rides.`); else toast('This browser is not letting the page store rides.');
}
const CLASSICS = window.DAWN_CLASSICS || [];
let ridesTab = 'classics';
function openRides(tab) {
  if (tab) ridesTab = tab;
  const list = rides(), cl = ridesTab === 'classics';
  const el = sheet(`<div class="hd"><h2>Rides</h2><button type="button" class="pill sq" data-x aria-label="Close">${ic('x')}</button></div>
    <div class="seg" role="group" aria-label="Which rides"><button type="button" data-tab="classics" aria-pressed="${cl}">Bengaluru classics</button><button type="button" data-tab="saved" aria-pressed="${!cl}">Saved${list.length ? ' · ' + list.length : ''}</button></div>
    ${cl ? `<div class="saved">${CLASSICS.map((c, i) => `<button type="button" class="srow cl" data-classic="${i}"><div><b>${esc(c.name)}</b><span class="bl">${esc(c.blurb)}</span></div><div class="cs num"><b>${Math.round(c.km)} km</b><span>${fmt.m(c.m)} m up</span></div></button>`).join('')}</div>`
    : `<div class="saved">${list.length ? list.map((e) => `<div class="srow"><div><b>${esc(e.name)}</b><span>${fmt.km(e.dist)} km · ${fmt.m(e.asc)} m · ${new Date(e.when).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })}</span></div><button type="button" class="pill" data-open="${esc(e.id)}">Open</button><button type="button" class="pill sq" data-del="${esc(e.id)}" aria-label="Delete">${ic('trash')}</button></div>`).join('') : '<p>Rides you save appear here. They stay in this browser.</p>'}</div>
    <div class="drop" id="drop">Bring in a ride from Strava or Garmin: drop a .gpx or .tcx here, or <button type="button" class="pill" id="pickfile">${ic('up')}Choose a file</button><input type="file" id="file" accept=".gpx,.tcx,.xml,application/gpx+xml" hidden></div>`}`);
  el.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-x]')) return closeOverlay();
    const tb = ev.target.closest('[data-tab]'); if (tb) return openRides(tb.dataset.tab);
    const c = ev.target.closest('[data-classic]'); if (c) { closeOverlay(); return openClassic(CLASSICS[+c.dataset.classic]); }
    const o = ev.target.closest('[data-open]'); if (o) { const e = rides().find((x) => x.id === o.dataset.open); closeOverlay(); if (e) openRide(e); return; }
    const d = ev.target.closest('[data-del]'); if (d) { if (d.dataset.arm) { store.set('dawn:rides', rides().filter((x) => x.id !== d.dataset.del)); openRides(); } else { d.dataset.arm = 1; d.classList.remove('sq'); d.textContent = 'Delete?'; } return; }
    if (ev.target.closest('#pickfile')) $('#file').click();
  });
  if (cl) return;
  $('#file').addEventListener('change', (ev) => { const f = ev.target.files[0]; if (f) importFile(f); });
  const drop = $('#drop');
  drop.addEventListener('dragover', (ev) => { ev.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (ev) => { ev.preventDefault(); const f = ev.dataTransfer.files[0]; if (f) importFile(f); });
}
function openClassic(c) {
  if (!live.ready) return toast('Still loading the road network.');
  return openRide({ name: c.name, ctrl: c.pts.map((p) => [p[0] * 1e5, p[1] * 1e5]), shape: c.shape || 'loop', start: c.start });
}
async function openRide(e) {
  if (Array.isArray(e.track)) { const n = Math.floor(e.track.length / 3), xs = new Int32Array(n), ys = new Int32Array(n), zs = new Float32Array(n); for (let i = 0; i < n; i++) { xs[i] = e.track[i * 3]; ys[i] = e.track[i * 3 + 1]; zs[i] = e.track[i * 3 + 2]; } return showTrack(xs, ys, zs, e.name); }
  if (e.profile) Object.assign(state, e.profile);
  const vs = []; for (const c of (e.ctrl || []).slice(0, 40)) { if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue; const s = await snapTo(c[0] * 1e-5, c[1] * 1e-5, 1500); if (s) vs.push(s); }
  if (vs.length < 2) return toast('That ride could not be matched to the road network.');
  state.start = { v: vs[0].v, lon: vs[0].lon, lat: vs[0].lat, label: e.start || labelFor(vs[0].lon, vs[0].lat, vs[0].name) }; state.vias = []; state.shape = e.shape === 'oneway' ? 'oneway' : e.shape === 'outback' ? 'outback' : 'loop';
  if (state.shape === 'oneway') { const l = vs[vs.length - 1]; state.end = { v: l.v, lon: l.lon, lat: l.lat, label: labelFor(l.lon, l.lat, l.name) }; }
  renderStops(); renderTarget(); renderSetup(); renderWhen(); drawMarkers(); persist();
  clearTimeout(planT); planId++;
  worker.postMessage({ t: 'profile', profile: engineProfile() });
  const m = await rpc({ t: 'reroute', req: { ctrl: vs.map((s) => s.v), meta: { shape: 'custom', name: e.name } } });
  if (!m || !m.route) return toast('That ride no longer routes with the current map data.');
  const r = prepRoute(m.route); live.routes = [r]; live.sel = 0; live.edited = true; live.history = [];
  nameRoutes(); renderCards(); drawRoutes(); drawProfile(); fitRoute(true);
  if (isPhone()) setSheet(1);
}
async function importFile(f) {
  try {
    const txt = await f.text(), doc = new DOMParser().parseFromString(txt, 'application/xml');
    let pts = [...doc.getElementsByTagName('trkpt')]; if (!pts.length) pts = [...doc.getElementsByTagName('rtept')];
    let xs, ys, zs, n;
    if (pts.length) { n = pts.length; xs = new Int32Array(n); ys = new Int32Array(n); zs = new Float32Array(n); pts.forEach((p, i) => { xs[i] = Math.round(+p.getAttribute('lon') * 1e5); ys[i] = Math.round(+p.getAttribute('lat') * 1e5); const e = p.getElementsByTagName('ele')[0]; zs[i] = e ? +e.textContent : NaN; }); }
    else { pts = [...doc.getElementsByTagName('Trackpoint')].filter((p) => p.getElementsByTagName('LatitudeDegrees')[0]); n = pts.length; xs = new Int32Array(n); ys = new Int32Array(n); zs = new Float32Array(n); pts.forEach((p, i) => { xs[i] = Math.round(+p.getElementsByTagName('LongitudeDegrees')[0].textContent * 1e5); ys[i] = Math.round(+p.getElementsByTagName('LatitudeDegrees')[0].textContent * 1e5); const a = p.getElementsByTagName('AltitudeMeters')[0]; zs[i] = a ? +a.textContent : NaN; }); }
    if (!n || n < 2) throw new Error('no track points');
    for (let i = 0; i < n; i++) if (!isFinite(zs[i])) zs[i] = elevAt(xs[i] * 1e-5, ys[i] * 1e-5);
    const nmEl = doc.getElementsByTagName('name')[0] || doc.getElementsByTagName('Name')[0];
    closeOverlay(); await showTrack(xs, ys, zs, (nmEl && nmEl.textContent.trim()) || f.name.replace(/\.[a-z]+$/i, ''));
  } catch (e) { toast('That file did not contain a GPX or TCX track.'); }
}
async function showTrack(xs, ys, zs, name) {
  clearTimeout(planT); planId++;
  const m = await rpc({ t: 'analyze', xs, ys, zs, name });
  if (!m || !m.route) return toast('Could not read that track.');
  const r = prepRoute(m.route); r.title = name; r.sub = 'Imported track'; r.custom = true; r.color = 0;
  live.routes = [r]; live.sel = 0; live.edited = true; live.history = []; $('#undo').hidden = true;
  renderCards(); $('#rlab').textContent = 'Imported ride'; drawRoutes(); drawProfile(); fitRoute(true);
}

// ------------------------------------------------------------------ 3D + flyover
function set3D(on) {
  live.threeD = on; $('#b3d').setAttribute('aria-pressed', on);
  if (on) { map.setTerrain({ source: 'dem3d', exaggeration: 1.4 }); map.easeTo({ pitch: 58, duration: 900 }); }
  else { map.easeTo({ pitch: 0, bearing: 0, duration: 700 }); setTimeout(() => { if (!live.threeD) map.setTerrain(null); }, 750); }
}
function posAt(r, d) {
  let lo = 0, hi = r.n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (r.ds[m] < d) lo = m + 1; else hi = m; }
  const i = Math.max(1, lo), span = r.ds[i] - r.ds[i - 1], f = span > 0 ? clamp((d - r.ds[i - 1]) / span, 0, 1) : 1;
  return { i, lon: (r.xs[i - 1] + (r.xs[i] - r.xs[i - 1]) * f) * 1e-5, lat: (r.ys[i - 1] + (r.ys[i] - r.ys[i - 1]) * f) * 1e-5 };
}
function startFly() {
  const r = live.routes[live.sel]; if (!r) return;
  if (!live.threeD) set3D(true);
  live.fly = { p: 0, playing: true, mult: 1, last: 0, bearing: null, D: r.ds[r.n - 1] };
  $('#fly').hidden = false; $('#fly-play').innerHTML = ic('pause'); $('#fly-speed').textContent = '1×';
  if (!mk.rider) mk.rider = new maplibregl.Marker({ element: mkEl('rider') }).setLngLat([r.xs[0] * 1e-5, r.ys[0] * 1e-5]).addTo(map);
  drawHandles(); setCursor(-1); if (isPhone()) setSheet(0);
  setTimeout(() => { if (live.fly) requestAnimationFrame(flyTick); }, 950);
}
function flyTick(t) { const f = live.fly; if (!f) return; const dt = f.last ? Math.min(0.1, (t - f.last) / 1000) : 0; f.last = t; if (f.playing) flyFrame(dt, false); requestAnimationFrame(flyTick); }
function flyFrame(dt, jump) {
  const f = live.fly, r = live.routes[live.sel]; if (!f || !r) return;
  f.p = Math.min(f.D, f.p + (f.D / 80) * f.mult * dt);
  const a = posAt(r, f.p), b = posAt(r, Math.min(f.D, f.p + 320));
  const bt = Math.atan2((b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180), b.lat - a.lat) * 180 / Math.PI;
  if (f.bearing === null || jump) f.bearing = bt; else { let d = bt - f.bearing; while (d > 180) d -= 360; while (d < -180) d += 360; f.bearing += d * Math.min(1, dt * 1.6); }
  map.jumpTo({ center: [a.lon, a.lat], bearing: f.bearing, pitch: 64, zoom: 14.4 });
  mk.rider.setLngLat([a.lon, a.lat]); live.hoverI = a.i; drawProfileCursor();
  $('#fly-read').textContent = `${fmt.km(f.p)} of ${fmt.km(f.D)} km · ${clock(rollMin() + r.ts[a.i] / 60)} · ${fmt.m(r.zs[a.i])} m`;
  if (f.p >= f.D && f.playing) { f.playing = false; $('#fly-play').innerHTML = ic('play'); }
}
function toggleFly() { const f = live.fly; if (!f) return; if (f.p >= f.D) f.p = 0; f.playing = !f.playing; $('#fly-play').innerHTML = ic(f.playing ? 'pause' : 'play'); }
function stopFly() { live.fly = null; $('#fly').hidden = true; if (mk.rider) { mk.rider.remove(); mk.rider = null; } live.hoverI = -1; drawProfileCursor(); drawHandles(); fitRoute(true); }

// ------------------------------------------------------------------ plan a ride in words
async function askClaude(q) {
  const note = $('#asknote'), btn = $('#askgo'); note.hidden = false; note.textContent = 'Reading your ride…'; btn.disabled = true;
  const cur = { start: state.start && state.start.label, shape: state.shape, distance_km: Math.round(state.dist / 1000), hills: state.hills - 2, traffic: state.traffic, surface: ['paved', 'mixed', 'dirt'][state.surface], bike: state.bike, speed_kmh: state.speed, rollout: state.rollout, day: rideDay().iso, today: todayIso(), avoid_highways: state.nh };
  const prompt = `You turn a cyclist's request into settings for a Bengaluru (Bangalore, India) ride planner. Reply with only one JSON object and no other text.
Fields (leave a field out when the request does not speak to it):
"start": name of a Bengaluru area, lake, park, metro station, landmark or road to start from
"via": array of place names to ride through, in order (at most 3), e.g. "Nandi Hills", "Hesaraghatta Lake", "Devanahalli"
"end": place name, only for one-way rides
"shape": "loop", "outback" or "oneway"
"distance_km": number
"time_minutes": number, total riding time; use this instead of distance_km when they give a time budget
"hills": integer -2 (flattest possible) to 2 (as much climbing as possible)
"traffic": integer 0 (lanes and back roads only) to 4 (most direct roads)
"surface": "paved", "mixed" or "dirt"
"bike": "road", "hybrid", "gravel" or "ebike"
"speed_kmh": cruising speed on flat ground
"rollout": start time as "HH:MM", 24-hour
"day": the ride date as "YYYY-MM-DD" when they name a day (today is ${todayIso()}, a ${DOW[istParts(Date.now()).dow]})
"avoid_highways": true or false
"note": one plain sentence of at most 14 words saying how you read the request
Current settings: ${JSON.stringify(cur)}
Request: ${JSON.stringify(q.slice(0, 600))}`;
  try {
    const a = await cap.sample.json(prompt, { modelTier: 'quick' });
    if (!a || typeof a !== 'object') throw { code: 'invalid_json' };
    const miss = [];
    const geo = async (name, slot) => { const e = searchGaz(String(name), 1)[0]; if (!e) { miss.push(name); return; } const s = await snapTo(e.lon, e.lat, 4000); if (!s) { miss.push(name); return; } const val = { v: s.v, lon: s.lon, lat: s.lat, label: e.name }; if (slot === 'start') state.start = val; else if (slot === 'end') state.end = val; else state.vias.push(val); };
    if (['loop', 'outback', 'oneway'].includes(a.shape)) state.shape = a.shape;
    if (a.start) await geo(a.start, 'start');
    if (Array.isArray(a.via)) { state.vias = []; for (const v of a.via.slice(0, 3)) await geo(v, 'via'); }
    if (a.end) { state.shape = 'oneway'; await geo(a.end, 'end'); }
    if (+a.time_minutes > 0) { state.targetType = 'time'; state.time = clamp(Math.round(+a.time_minutes / 15) * 15, 30, 480) * 60; }
    else if (+a.distance_km > 0) { state.targetType = 'distance'; state.dist = clamp(+a.distance_km, 10, 200) * 1000; }
    if (Number.isFinite(+a.hills) && a.hills !== null && a.hills !== undefined) state.hills = clamp(Math.round(+a.hills) + 2, 0, 4);
    if (Number.isFinite(+a.traffic) && a.traffic !== null && a.traffic !== undefined) state.traffic = clamp(Math.round(+a.traffic), 0, 4);
    if (['paved', 'mixed', 'dirt'].includes(a.surface)) state.surface = ['paved', 'mixed', 'dirt'].indexOf(a.surface);
    if (Object.keys(BIKE).includes(a.bike)) state.bike = a.bike;
    if (+a.speed_kmh > 0) state.speed = clamp(Math.round(+a.speed_kmh), 12, 40);
    if (/^\d\d:\d\d$/.test(a.rollout || '')) state.rollout = a.rollout;
    if (/^\d{4}-\d\d-\d\d$/.test(a.day || '') && a.day >= todayIso()) state.rideDate = a.day;
    if (typeof a.avoid_highways === 'boolean') state.nh = a.avoid_highways;
    note.textContent = (a.note ? String(a.note).slice(0, 140) : 'Settings updated.') + (miss.length ? ` Could not place: ${miss.join(', ')}.` : '');
    renderStops(); renderTarget(); renderSetup(); renderWhen(); drawMarkers(); persist(); schedulePlan(0);
  } catch (e) {
    const c = e && e.code;
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(c)) { $('#asksec').hidden = true; note.hidden = true; }
    else note.textContent = c === 'rate_limited' ? 'Claude is busy right now. Try again in a moment, or set the ride by hand below.' : 'That did not come back as settings. Try rephrasing, or set the ride by hand below.';
  } finally { btn.disabled = false; }
}

// ------------------------------------------------------------------ phone sheet + first-run tips
const phoneMq = window.matchMedia ? matchMedia('(max-width: 860px)') : { matches: false, addEventListener() {} };
const isPhone = () => phoneMq.matches;
function sheetSnaps() { const H = $('#app').clientHeight; return [96, Math.round(H * 0.5), Math.max(Math.round(H * 0.5) + 40, H - 60)]; }
function sheetH() { return isPhone() ? $('#panel').offsetHeight : 0; }
function setSheet(i, anim) { if (!isPhone()) return; ui.sheet = clamp(i, 0, 2); const p = $('#panel'); p.style.transition = anim === false ? 'none' : ''; p.style.height = sheetSnaps()[ui.sheet] + 'px'; p.dataset.snap = ui.sheet; saveUi(); }
function initSheet() {
  const p = $('#panel'), g = $('#grab');
  const place = () => {
    const st = $('#strip');
    if (isPhone()) { if (st.parentNode !== $('#profslot')) $('#profslot').appendChild(st); setSheet(ui.sheet === 2 ? 1 : ui.sheet, false); }
    else { if (st.parentNode !== $('#mapwrap')) $('#mapwrap').insertBefore(st, $('#loading')); p.style.height = ''; delete p.dataset.snap; }
    if (map) { map.resize(); applyMapPad(); drawProfile(); }
  };
  phoneMq.addEventListener('change', place); window.addEventListener('resize', () => { if (isPhone()) setSheet(ui.sheet, false); });
  place();
  let drag = null;
  g.addEventListener('pointerdown', (ev) => { if (!isPhone()) return; drag = { y: ev.clientY, h: p.offsetHeight, moved: false, t: performance.now() }; g.setPointerCapture(ev.pointerId); p.style.transition = 'none'; });
  g.addEventListener('pointermove', (ev) => { if (!drag) return; const dy = drag.y - ev.clientY; if (Math.abs(dy) > 4) drag.moved = true; const s = sheetSnaps(); p.style.height = clamp(drag.h + dy, s[0] - 20, s[2]) + 'px'; });
  const end = () => {
    if (!drag) return; const d = drag; drag = null; const s = sheetSnaps(), h = p.offsetHeight;
    if (!d.moved) return setSheet(ui.sheet === 0 ? 1 : ui.sheet === 1 ? 2 : 1);
    const v = (d.h - h) / Math.max(1, performance.now() - d.t);
    let i = s.reduce((b, x, k) => (Math.abs(x - h) < Math.abs(s[b] - h) ? k : b), 0);
    if (v > 0.5) i = Math.max(0, s.findIndex((x) => x >= h) - 1); else if (v < -0.5) { const up = s.findIndex((x) => x > h); i = up < 0 ? 2 : up; }
    setSheet(i);
  };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setSheet((ui.sheet + 1) % 3); } });
}
function showCoach() {
  if (ui.hint || showCoach.done) return; showCoach.done = true;
  if (isPhone() || !matchMedia('(hover: hover)').matches) $('#coachlist').innerHTML = '<li>Tap the map to set a start or add a stop.</li><li>Tap another coloured line, or its letter, to switch routes.</li><li>Drag this sheet up for settings and the heat plan.</li>';
  $('#coach').hidden = false;
}

// ------------------------------------------------------------------ boot
async function boot() {
  $('#built').textContent = MAN.built;
  renderStops(); renderTarget(); renderWhen(); renderSetup(); renderCards();
  bindStops(); bindControls(); bindCards(); bindProfile();
  $('#open-rides').onclick = () => openRides();
  $('#scroll').addEventListener('scroll', () => $('#panel').classList.toggle('scrolled', $('#scroll').scrollTop > 2), { passive: true });
  $('#to-classics').onclick = () => openRides('classics');
  $('#fly-play').onclick = toggleFly; $('#fly-x').onclick = stopFly;
  $('#fly-speed').onclick = () => { const f = live.fly; if (!f) return; f.mult = f.mult >= 4 ? 0.5 : f.mult * 2; $('#fly-speed').textContent = f.mult + '×'; };
  $('#ask').addEventListener('submit', (ev) => { ev.preventDefault(); const q = $('#askq').value.trim(); if (q && cap.sample) askClaude(q); });
  if (window.claude && window.claude.use) {
    window.claude.use('downloads').then((d) => { cap.dl = d; }).catch(() => {});
    window.claude.use('sample').then((s) => { cap.sample = s; if (s) $('#asksec').hidden = false; }).catch(() => {});
    window.claude.use('db').then((d) => { cap.db = d; if (d) { renderDetail(); openFromHash(); } }).catch(() => {});
  }
  window.addEventListener('hashchange', openFromHash);
  initSheet();
  $('#coach-ok').onclick = () => { ui.hint = true; saveUi(); $('#coach').hidden = true; };
  setInterval(() => { const ri = rideDay().iso; if (boot.day && boot.day !== ri) refreshAll(); boot.day = ri; }, 60000);
  const need = [MAN.files.graph, MAN.files.dem, MAN.files.pois, MAN.files.base];
  prog.total = need.reduce((a, f) => a + (MAN.sizes[f] || 0), 0);
  let failed = false;
  const fail = (e) => { if (failed) return; failed = true; console.error(e); $('#loading h2').textContent = 'The map data did not load'; $('#loadmsg').textContent = 'A data file could not be fetched. Reload the page to try again.'; $('#loadnum').textContent = String(e && e.message || e).slice(0, 120); };
  DEM.ready = fetchBin(MAN.files.dem, true).then(loadDem);
  packs.base = fetchBin(MAN.files.base, true).then(readPack);
  DEM.ready.catch(fail); packs.base.catch(fail);
  try { initMap(); bindMap(); } catch (e) { return fail(new Error('This browser could not start WebGL for the map.')); }
  fetchBin(MAN.files.pois, true).then((b) => { loadGaz(JSON.parse(new TextDecoder().decode(b))); applyLayers(); if (live.routes.length) { for (const r of live.routes) { r.stopsAll = null; r.plan = null; } nameRoutes(); renderCards(); drawRoutes(); drawProfile(); } }).catch(fail);
  try {
    const g = await fetchBin(MAN.files.graph, true);
    $('#loadmsg').textContent = `Wiring up ${MAN.junctions} junctions for routing.`;
    await startWorker(g);
    live.ready = true;
    const fix = async (p) => { if (!p) return null; const s = await snapTo(p.lon, p.lat, 2500); return s ? { v: s.v, lon: s.lon, lat: s.lat, label: p.label } : null; };
    state.start = await fix(state.start); state.end = await fix(state.end);
    const vs = []; for (const v of state.vias) { const f = await fix(v); if (f) vs.push(f); } state.vias = vs;
    if (!state.start) { const s = await snapTo(HOME[0], HOME[1], 2500); state.start = { v: s.v, lon: s.lon, lat: s.lat, label: HOME[2] }; }
    $('#loading').hidden = true;
    renderStops(); renderWhen(); drawMarkers(); renderCards(); streetLabels();
    if (/^#r-/.test(location.hash) && cap.db) openFromHash(); else runPlan();
  } catch (e) { fail(e); }
}
boot();
})();
