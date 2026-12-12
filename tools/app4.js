
// ------------------------------------------------------------------ planning
let planT = 0, planId = 0;
function schedulePlan(ms) { clearTimeout(planT); planT = setTimeout(runPlan, ms === undefined ? 180 : ms); }
function runPlan() {
  if (!live.ready || !state.start) return;
  if (state.shape === 'oneway' && !state.end) { live.routes = []; renderCards('Pick a finish and the route appears here.'); drawRoutes(); drawProfile(); return; }
  const vias = state.vias.filter(Boolean).map((v) => v.v);
  planId++; live.planning = true; live.edited = false; live.history = []; $('#undo').hidden = true; live.emptyMsg = '';
  if (!live.routes.length) renderCards();
  $('#pbar').classList.add('on'); $('#pbar i').style.width = '8%';
  worker.postMessage({ t: 'profile', profile: engineProfile() });
  worker.postMessage({ t: 'plan', req: { id: planId, start: state.start.v, vias, end: state.end ? state.end.v : -1, shape: state.shape, targetType: state.targetType, target: state.targetType === 'time' ? state.time : state.dist, count: 3, seed: live.seed } });
  if (!ui.hint) showCoach();
}
function onPlanMsg(m) {
  if (m.id !== planId) return;
  if (m.t === 'progress') { $('#pbar i').style.width = Math.max(8, Math.round((m.done / Math.max(1, m.total)) * 100)) + '%'; return; }
  if (m.t === 'top') { const first = !live.routes.length || m.final; live.routes = m.routes.map(prepRoute); nameRoutes(); live.sel = 0; renderCards(); drawRoutes(); drawProfile(); if (m.final || first) fitRoute(false); return; }
  if (m.t === 'cand') { if (m.rank === 0) live.routes = []; live.routes.push(prepRoute(m.route)); nameRoutes(); if (m.rank === 0) live.sel = 0; renderCards(); drawRoutes(); drawProfile(); if (m.rank === 0) fitRoute(false); return; }
  if (m.t === 'done') {
    live.planning = false; $('#pbar i').style.width = '100%'; setTimeout(() => { if (!live.planning) $('#pbar').classList.remove('on'); }, 350);
    if (!m.n) { live.routes = []; drawRoutes(); drawProfile(); renderCards(m.reason === 'noroute' ? 'No rideable connection between those points with these settings. Try allowing highways or unpaved roads.' : 'Nothing fits those settings from here. Try a different distance, start or shape.'); }
  }
}
function prepRoute(r) {
  const n = r.n, gr = new Float32Array(n), ds = r.ds, zs = r.zs;
  for (let i = 0, a = 0, b = 0; i < n; i++) { while (a < i && ds[i] - ds[a] > 90) a++; while (b < n - 1 && ds[b] - ds[i] < 90) b++; const dd = ds[b] - ds[a]; gr[i] = dd > 20 ? (zs[b] - zs[a]) / dd : 0; }
  r.gr = gr; r.uid = ++prepRoute.n; return r;
}
prepRoute.n = 0;
const GENERIC = /^\d+(st|nd|rd|th)\b|^(main|cross|service|link|ring) road$|^road$|^unnamed|^service road|^NH \d+[A-Z]?$|^SH \d+[A-Z]?$/i;
const shortRoad = (n) => n.replace(/\bRoad\b/g, 'Rd').replace(/\bMain Rd\b/, 'Main Rd').replace(/\bNational Highway\b/, 'NH');
function signatures(r) {
  const D = r.stats.dist || 1, out = [];
  for (const c of r.climbs.filter((c) => c.cat || c.gain >= 90).sort((a, b) => b.gain - a.gain)) {
    let i = 0; while (i < r.n - 1 && r.ds[i] < c.d1) i++;
    const pk = GAZ.raw ? nearestOf(GAZ.items.filter((e) => e.kind === 'peak' || e.kind === 'view'), r.xs[i] * 1e-5, r.ys[i] * 1e-5, 1.6) : null;
    if (pk) out.push(pk.name.replace(/\s+(Betta|Hill|Hills)$/i, (m) => m)); else if (c.name && !GENERIC.test(c.name)) out.push(shortRoad(c.name));
  }
  for (const x of r.roads) if (x.d > D * 0.1 && !GENERIC.test(x.name)) out.push(shortRoad(x.name));
  return [...new Set(out)];
}
function placesOn(r) {
  const home = state.start ? townOf(state.start.lon, state.start.lat) : '', seen = new Set([home]), nm = [], cand = [];
  if (r.ctrl) for (let k = 1; k < r.ctrl.length - 1; k++) { const i = r.ctrlIdx[k]; cand.push([r.xs[i] * 1e-5, r.ys[i] * 1e-5]); }
  cand.push(r.far);
  for (const c of cand) { const p = nearestOf(GAZ.towns, c[0], c[1], 8); if (p && !seen.has(p.name)) { seen.add(p.name); nm.push(p.name); } }
  return nm;
}
function nameRoutes() {
  const used = new Set();
  live.routes.forEach((r, i) => {
    r.color = i % 4;
    if (r.custom) return;
    const sh = r.meta.shape, far = nearestOf(GAZ.towns, r.far[0], r.far[1], 10), sigs = signatures(r), places = placesOn(r);
    let title;
    if (r.meta.imported) title = r.meta.name;
    else if (sh === 'custom') title = r.meta.name || 'Your route';
    else if (sh === 'oneway') { title = `${state.start.label.split(',')[0]} to ${state.end ? state.end.label.split(',')[0] : 'finish'}`; if (used.has(title) && sigs.length) title += ` via ${sigs[0]}`; }
    else if (sh === 'outback') title = far ? `Out to ${far.name} and back` : 'Out and back';
    else {
      const opts = sigs.slice(0, 2).map((s) => `${s} loop`).concat(places.length ? [`${places.slice(0, 2).join(' & ')} loop`] : []).concat(sigs.slice(2).map((s) => `${s} loop`));
      title = opts.find((t) => !used.has(t)) || opts[0] || 'Loop';
    }
    used.add(r.title = title);
    const roadNames = r.roads.filter((x) => !GENERIC.test(x.name)).map((x) => shortRoad(x.name)).filter((x) => !title.includes(x));
    const pl = places.filter((p) => !title.includes(p)).slice(0, 2);
    r.sub = sh === 'loop' && !r.meta.imported && pl.length ? ['via ' + pl.join(' & '), ...roadNames.slice(0, 1)].join(' · ') : roadNames.slice(0, 3).join(' · ');
  });
}
const KIND_COL = ['#159A63', '#2FA39B', '#4F86D0', '#C9A000', '#D7301F', '#A8722B', '#6B3F1D'], KIND_NAME = ['Cycle track', 'Cycle lane', 'Quiet street', 'Minor road', 'Main road', 'Gravel or track', 'Trail'];
const GRADE_COL = ['#3D6FB4', '#7FB2DA', '#2F9E7E', '#E3B505', '#F0801A', '#D7301F', '#7A0177'];
function gradeIdx(g) { return g < -0.06 ? 0 : g < -0.02 ? 1 : g < 0.02 ? 2 : g < 0.05 ? 3 : g < 0.08 ? 4 : g < 0.11 ? 5 : 6; }
function kindOf(code) { const cls = code & 15, surf = (code >> 4) & 3, inf = (code >> 6) & 3; if (cls === 7 && surf > 0) return 6; if (surf > 0 || cls === 6) return 5; if (cls === 0) return 0; if (inf >= 2) return 1; if (cls === 1 || cls === 9 || cls === 7) return 2; if (cls === 2) return 3; return 4; }

// ------------------------------------------------------------------ cards
function sparkPath(r, w, h) {
  const n = r.n, D = r.ds[n - 1] || 1, lo = r.stats.minEl, hi = Math.max(r.stats.maxEl, lo + 60); let d = '';
  const step = Math.max(1, Math.floor(n / 90));
  for (let i = 0; i < n; i += step) d += `${i ? 'L' : 'M'}${(r.ds[i] / D * w).toFixed(1)} ${(h - 2 - (r.zs[i] - lo) / (hi - lo) * (h - 4)).toFixed(1)}`;
  return d + `L${w} ${h}L0 ${h}Z`;
}
function chipList(r, all) {
  const s = r.stats, d = s.dist || 1, out = [], S = rideSum(r);
  out.push(`<span class="chip t" style="background:${heatCol(S.lvl)}">${ic('therm')}Back ${clock(S.back)} · ${fmt.deg(S.h.end)}</span>`);
  const np = S.p.plan.length;
  out.push(S.p.gaps.length ? `<span class="chip warn">${ic('drop')}${np} refill${np === 1 ? '' : 's'}, one long gap</span>` : `<span class="chip">${ic('drop')}${np ? `${np} refill${np > 1 ? 's' : ''} · ${S.h.litres.toFixed(1)} L` : `No refill · ${S.h.litres.toFixed(1)} L`}</span>`);
  if (S.h.darkD > 400) out.push(`<span class="chip">${ic('moon')}${fmt.km(S.h.darkD)} km before sunrise</span>`);
  const nh = s.nh / d; if (nh > 0.04) out.push(`<span class="chip warn">${fmt.pct(nh)} on national highway</span>`);
  const busy = s.kind[4] / d; if (busy > 0.15) out.push(`<span class="chip warn">${fmt.pct(busy)} main roads</span>`);
  if (s.rural / d > 0.4) out.push(`<span class="chip good">${fmt.pct(s.rural / d)} countryside</span>`);
  const unp = (s.kind[5] + s.kind[6]) / d; if (unp > 0.04) out.push(`<span class="chip">${fmt.pct(unp)} unpaved</span>`);
  if (r.meta.shape === 'loop' && !r.meta.imported && Math.abs(r.err) > 0.06 && !live.edited) out.push(`<span class="chip warn">${r.err > 0 ? 'Longer' : 'Shorter'} than asked</span>`);
  if (all && r.overlap > 0.18 && r.meta.shape === 'loop') out.push(`<span class="chip">${fmt.pct(r.overlap)} ridden twice</span>`);
  return out;
}
function renderCards(emptyMsg) {
  const host = $('#cards'), cols = RCOL(), lab = $('#rlab');
  if (!live.routes.length) {
    lab.textContent = 'Routes'; $('#detail').innerHTML = ''; $('#peek').innerHTML = `<b>Dawnline</b><span>${live.ready ? 'Pull up to plan a ride' : 'Loading the map…'}</span>`;
    if (emptyMsg) live.emptyMsg = emptyMsg;
    const msg = emptyMsg || (!live.ready || live.planning ? '' : !state.start ? 'Choose a start to see routes.' : live.emptyMsg || '');
    host.innerHTML = msg ? `<div class="empty">${esc(msg)}</div>` : '<div class="skel"><i></i><i></i><i></i><i></i></div>'.repeat(3);
    return;
  }
  lab.textContent = live.edited ? (live.routes[0].meta.imported ? 'Imported ride' : 'Your route') : `${live.routes.length} ${live.routes.length === 1 ? 'route' : state.shape === 'loop' ? 'loops' : 'routes'} from ${state.start ? state.start.label.split(',')[0] : 'start'}`;
  host.innerHTML = live.routes.map((r, i) => {
    const s = r.stats, sel = i === live.sel, c = cols[r.color], S = rideSum(r);
    return `<article class="card${sel ? ' sel' : ''}" style="--c:${c}" data-sel="${i}">
      <button type="button" class="top" aria-pressed="${sel}"><span class="badge">${'ABCD'[i] || i + 1}</span><span><div class="ttl">${esc(r.title)}</div><div class="via">${esc(r.sub || '')}</div></span>
      <svg class="spark" viewBox="0 0 86 34" preserveAspectRatio="none" aria-hidden="true"><path d="${sparkPath(r, 86, 34)}" fill="${c}" fill-opacity=".16" stroke="${c}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg></button>
      <div class="nums"><span>${fmt.km(s.dist)}<small>km</small></span><span>${fmt.m(s.asc)}<small>m up</small></span><span>${fmt.dur(S.total)}</span></div>
      <div class="meta">${chipList(r).slice(0, 3).join('')}</div>
    </article>`;
  }).join('');
  const r = live.routes[live.sel], S = rideSum(r);
  updateDayWin();
  $('#peek').innerHTML = `<b>${esc(r.title)}</b><span class="num">${fmt.km(r.stats.dist)} km · back ${clock(S.back)}</span>`;
  renderDetail();
}

// ------------------------------------------------------------------ detail pane
const CUE_ICON = { left: 'left', right: 'right', 'slight-left': 'sleft', 'slight-right': 'sright', 'sharp-left': 'left', 'sharp-right': 'right', straight: 'straight', start: 'play', finish: 'flag' };
function cueText(q) {
  if (q.type === 'start') return `Start${q.name ? ' on ' + shortRoad(q.name) : ''}`;
  if (q.type === 'finish') return 'Finish';
  return `${{ left: 'Left', right: 'Right', 'slight-left': 'Bear left', 'slight-right': 'Bear right', 'sharp-left': 'Sharp left', 'sharp-right': 'Sharp right', straight: 'Continue' }[q.type] || 'Continue'}${q.name ? ' onto ' + shortRoad(q.name) : ''}`;
}
function timeAt(r, d) { let i = 0; while (i < r.n - 1 && r.ds[i] < d) i++; return rollMin() + r.ts[i] / 60; }
function stopRow(r, s, extra) {
  const T = STOP_T[s.t];
  return `<button type="button" class="row${extra && extra.plan ? ' plan' : ''}" data-stop="${s.lon},${s.lat},${s.d}"><span class="ic" style="${extra && extra.plan ? `background:${T.c}` : `color:${T.c}`}">${ic(T.ic)}</span><span><b>${esc(s.name)}</b><span>${esc(extra && extra.label ? extra.label : T.n)}${s.h24 ? ' · open 24 hours' : ''} · about ${clock(timeAt(r, s.d))}</span></span><em>${fmt.km(s.d)}<small>km</small></em></button>`;
}
function renderDetail() {
  const host = $('#detail'), r = live.routes[live.sel]; if (!r) { host.innerHTML = ''; return; }
  const c = RCOL()[r.color], s = r.stats, d = s.dist || 1, S = rideSum(r), h = S.h, p = S.p, imp = !!r.meta.imported;
  const tabs = [['heat', 'Heat & water'], ['stops', 'Stops'], ['climbs', 'Climbs'], ['roads', imp ? 'Roads' : 'Turns']];
  if (!tabs.some((t) => t[0] === ui.tab)) ui.tab = 'heat';
  let body = '';
  if (ui.tab === 'heat') {
    const lv = S.lvl, notes = [];
    if (h.darkD > 300) notes.push(`<p class="note">${ic('moon')}<span>The first <b>${fmt.km(h.darkD)} km</b> are before sunrise (${clock(h.sun.rise * 60)}). Front and rear lights on.</span></p>`);
    if (h.lateD) notes.push(`<p class="note warn">${ic('moon')}<span>You'd still be riding after sunset (${clock(h.sun.set * 60)}) from km ${fmt.km(h.lateD, 0)}.</span></p>`);
    if (h.peak >= state.hotAt) {
      let i = 0; while (i < r.n - 1 && h.FL[i] < state.hotAt) i++;
      notes.push(`<p class="note bad">${ic('warn')}<span>It feels above <b>${state.hotAt}°C from km ${fmt.km(r.ds[i], 0)}</b> (about ${clock(rollMin() + r.ts[i] / 60)}).${S.latest !== null && S.latest > h.sun.rise * 60 - 75 ? ` Roll out by <b>${clock(S.latest)}</b> to finish before then, or shorten the ride.` : ' Start at first light and keep the ride shorter.'}</span></p>`);
    }
    if (h.c.rainP > 0.18) notes.push(`<p class="note">${ic('rain')}<span>Rain falls on about ${Math.round(h.c.rainP * 100)}% of ${h.c.month} days in Bengaluru. Pack a light shell.</span></p>`);
    if (S.back > 9.5 * 60 && S.roll < 15 * 60) notes.push(`<p class="note">${ic('sun')}<span>Sun is strong from mid-morning (UV index 10 or more most of the year): sunscreen and sleeves.</span></p>`);
    const latestTxt = S.latest === null ? 'any time' : S.latest < h.sun.rise * 60 - 75 ? 'too long' : clock(S.latest);
    const plan = p.plan.length ? p.plan.map((q) => stopRow(r, q, { plan: true, label: q.food ? 'Breakfast and refill' : q.late ? 'Next stop after a dry stretch' : STOP_T[q.t].n + ', refill' })).join('') : '';
    const gaps = p.gaps.map((g) => `<div class="gap">${ic('warn')}<span>No mapped stop from km ${fmt.km(g.from, 0)} to ${fmt.km(g.to, 0)}. Your bottles run low around km ${fmt.km(g.out, 0)}: carry another bottle or ask at a village shop.</span></div>`).join('');
    body = `<div class="hero"><span class="th" style="background:${heatCol(lv)}">${ic('therm')}</span><b>Back about ${clock(S.back)} · ${HEAT[lv].toLowerCase()}</b><span>${fmt.deg(h.start)} at the start, warming to ${fmt.deg(h.peak)}. ${h.c.fc ? 'From your forecast.' : `Based on typical ${h.c.month} weather.`}</span></div>
      <div class="kv">
        <div><b>${clock(S.roll)}</b><span>roll out</span></div>
        <div><b>${clock(h.sun.rise * 60)}</b><span>sunrise</span></div>
        <div><b>${clock(S.back)}</b><span>back${p.stopMin ? `, with ${p.stopMin} min of stops` : ''}</span></div>
        <div><b>${h.litres.toFixed(1)} L</b><span>water to drink</span></div>
        <div><b>${fmt.deg(h.peak)}</b><span>hottest, feels-like</span></div>
        <div><b>${latestTxt}</b><span>latest start to stay under ${state.hotAt}°C</span></div>
      </div>
      ${notes.join('')}
      <div><div class="lab" style="margin-bottom:4px">Refill plan<span class="sp"></span>${state.bottles} × 750 ml</div>
      ${!GAZ.raw ? '<p class="note">Loading stops…</p>' : plan || gaps ? plan + gaps : `<p class="note">${ic('drop')}<span>Your bottles cover it: about ${h.litres.toFixed(1)} L for this ride.</span></p>`}
      ${p.food ? stopRow(r, p.food, { label: 'Breakfast stop near halfway' }) : ''}</div>`;
  } else if (ui.tab === 'stops') {
    const all = p.all, counts = STOP_T.map((_, t) => all.filter((x) => x.t === t).length);
    ui.stopF = ui.stopF === undefined ? -1 : ui.stopF;
    const list = all.filter((x) => ui.stopF < 0 || x.t === ui.stopF);
    body = `<div class="qchips" style="margin:0"><button type="button" data-sf2="-1" aria-pressed="${ui.stopF < 0}">All ${all.length}</button>${STOP_T.map((T, t) => (counts[t] ? `<button type="button" data-sf2="${t}" aria-pressed="${ui.stopF === t}">${T.n.split(' ')[0]} ${counts[t]}</button>` : '')).join('')}</div>
      <div>${list.slice(0, 60).map((q) => stopRow(r, q)).join('') || `<p class="note">${ic('info')}<span>No mapped stops of this kind within about 60 m of the route.</span></p>`}</div>
      ${list.length > 60 ? `<p class="note">${ic('info')}<span>Showing the first 60 of ${list.length}. All of them are on the map.</span></p>` : ''}
      <p class="note">${ic('info')}<span>Places mapped in OpenStreetMap within about 60 m of the route. Plenty of tea stalls and tender-coconut carts are not mapped, so there are usually more.</span></p>`;
  } else if (ui.tab === 'climbs') {
    body = r.climbs.length ? `<div>${r.climbs.map((cl) => `<button type="button" class="row" data-climb="${cl.d0},${cl.d1}"><span class="ic cat c${cl.cat}">${cl.cat || ic('climb')}</span><span><b>${esc(shortRoad(cl.name || 'Unnamed climb'))}</b><span>${fmt.km(cl.len)} km at ${(cl.grade * 100).toFixed(1)}% · steepest ${(cl.maxGrade * 100).toFixed(0)}% · about ${fmt.dur(climbTime(r, cl))}</span></span><em>${fmt.m(cl.gain)}<small>m up</small></em></button>`).join('')}</div>`
      : `<p class="note">${ic('info')}<span>No sustained climbs. The steepest 150 m is ${(s.maxGrade * 100).toFixed(0)}%.</span></p>`;
  } else {
    const mix = s.kind.map((k, i) => (k / d > 0.005 ? `<i style="width:${(k / d * 100).toFixed(1)}%;background:${KIND_COL[i]}" title="${KIND_NAME[i]} ${fmt.pct(k / d)}"></i>` : '')).join('');
    const leg = s.kind.map((k, i) => (k / d >= 0.03 ? `<span><i style="background:${KIND_COL[i]}"></i>${KIND_NAME[i]} ${fmt.pct(k / d)}</span>` : '')).join('');
    body = `<div class="kv"><div><b>${fmt.speed(d / Math.max(1, s.time))}</b><span>average moving</span></div><div><b>${(s.maxGrade * 100).toFixed(0)}%</b><span>steepest 150 m</span></div><div><b>${fmt.m(s.maxEl)} m</b><span>high point</span></div><div><b>${s.signals}</b><span>traffic lights</span></div><div><b>${fmt.pct((s.nh || 0) / d)}</b><span>national highway</span></div><div><b>${fmt.pct(s.rural / d)}</b><span>countryside</span></div></div>
      <div><div class="mix">${mix}</div><div class="legend">${leg}</div></div>
      <div class="meta" style="display:flex;flex-wrap:wrap;gap:6px">${chipList(r, true).slice(2).join('')}</div>
      ${imp ? '' : `<div class="cuelist">${r.cues.map((q) => `<button type="button" class="cue" data-cue="${q.i}"><span class="d">${fmt.km(q.d)}</span>${ic(CUE_ICON[q.type] || 'straight')}<span>${esc(cueText(q))}</span></button>`).join('')}</div>`}`;
  }
  host.innerHTML = `<div class="pane" style="--c:${c}">
    <div class="acts"><button type="button" class="btn wide" data-act="export">${ic('dl')}Send to Garmin, Wahoo or Strava</button></div>
    <div class="tools">
      <button type="button" class="tool" data-act="save">${ic('save')}Save</button>
      <button type="button" class="tool" data-act="share"${cap.db ? '' : ' hidden'}>${ic('share')}Share</button>
      <button type="button" class="tool" data-act="fly">${ic('play')}Flyover</button>
      ${imp ? '' : `<button type="button" class="tool" data-act="reverse">${ic('rev')}Reverse</button>`}
    </div>
    <div class="tabs" role="tablist">${tabs.map((t) => `<button type="button" role="tab" data-tab="${t[0]}" aria-selected="${ui.tab === t[0]}">${t[1]}</button>`).join('')}</div>
    <div class="tabbody">${body}</div>
  </div>`;
  if (!cap.db) { const t = $('#detail .tools'); if (t) t.style.gridTemplateColumns = `repeat(${imp ? 2 : 3},minmax(0,1fr))`; }
}
function climbTime(r, cl) { let a = 0, b = r.n - 1; while (a < r.n - 1 && r.ds[a] < cl.d0) a++; while (b > 0 && r.ds[b] > cl.d1) b--; return Math.max(60, r.ts[b] - r.ts[a]); }
function previewRoute(i) {
  $$('#cards .card').forEach((c) => c.classList.toggle('hov', +c.dataset.sel === i));
  const r = live.routes[i];
  setSrc('preview', r && i !== live.sel ? [{ type: 'Feature', properties: { c: RCOL()[r.color] }, geometry: { type: 'LineString', coordinates: lineCoords(r, 0, r.n - 1) } }] : []);
}
function bindCards() {
  const cards = $('#cards');
  cards.addEventListener('click', (ev) => { const c = ev.target.closest('[data-sel]'); if (!c) return; const i = +c.dataset.sel; if (i !== live.sel) selectRoute(i); else fitRoute(true); });
  cards.addEventListener('mouseover', (ev) => { const c = ev.target.closest('[data-sel]'); if (c) previewRoute(+c.dataset.sel); });
  cards.addEventListener('mouseleave', () => previewRoute(-1));
  $('#detail').addEventListener('click', (ev) => {
    const r = live.routes[live.sel]; if (!r) return;
    const tab = ev.target.closest('[data-tab]'); if (tab) { ui.tab = tab.dataset.tab; saveUi(); renderDetail(); return; }
    const sf = ev.target.closest('[data-sf2]'); if (sf) { ui.stopF = +sf.dataset.sf2; renderDetail(); return; }
    const act = ev.target.closest('[data-act]');
    if (act) { const a = act.dataset.act; if (a === 'export') openExport(r); else if (a === 'save') saveRide(r); else if (a === 'share') shareRide(r); else if (a === 'fly') startFly(); else if (a === 'reverse') reverseRoute(); return; }
    const cl = ev.target.closest('[data-climb]'); if (cl) { const [a, b] = cl.dataset.climb.split(',').map(Number); focusSpan(r, a, b); return; }
    const stp = ev.target.closest('[data-stop]'); if (stp) { const [lo, la, d] = stp.dataset.stop.split(',').map(Number); map.easeTo({ center: [lo, la], zoom: Math.max(map.getZoom(), 15.5), duration: 800 }); setCursor(nearestIdx(r, lo, la)); if (isPhone()) setSheet(0); return; }
    const cue = ev.target.closest('[data-cue]'); if (cue) { const i = +cue.dataset.cue; map.easeTo({ center: [r.xs[i] * 1e-5, r.ys[i] * 1e-5], zoom: Math.max(map.getZoom(), 15), duration: 700 }); setCursor(i); }
  });
}
function selectRoute(i) { live.sel = i; previewRoute(-1); renderCards(); drawRoutes(); drawProfile(); fitRoute(true); }

// ------------------------------------------------------------------ route drawing
function lineCoords(r, a, b) { const out = []; for (let i = a; i <= b; i++) out.push([r.xs[i] * 1e-5, r.ys[i] * 1e-5]); return out; }
function drawRoutes() {
  if (!map) return;
  const cols = RCOL(), sel = live.routes[live.sel];
  setSrc('alts', live.routes.map((r, i) => (i === live.sel ? null : { type: 'Feature', properties: { i, c: cols[r.color] }, geometry: { type: 'LineString', coordinates: lineCoords(r, 0, r.n - 1) } })).filter(Boolean));
  if (!sel) { for (const k of ['route', 'marks', 'hl', 'tags', 'rstops']) setSrc(k, []); drawHandles(); return; }
  const base = cols[sel.color], mode = state.colorBy, feats = [], H = mode === 'heat' ? routeHeat(sel) : null;
  const colAt = (i) => mode === 'grade' ? GRADE_COL[gradeIdx((sel.gr[i] + sel.gr[i - 1]) / 2)] : mode === 'kind' ? KIND_COL[kindOf(sel.at[i])] : mode === 'heat' ? heatRGB(Math.round(H.FL[i] * 2) / 2) : base;
  let cur = null;
  for (let i = 1; i < sel.n; i++) { const c = colAt(i); if (!cur || cur.c !== c) { cur = { c, a: i - 1, b: i }; feats.push(cur); } else cur.b = i; }
  setSrc('route', feats.map((f) => ({ type: 'Feature', properties: { c: f.c }, geometry: { type: 'LineString', coordinates: lineCoords(sel, f.a, f.b) } })));
  const D = sel.stats.dist, every = D > 90000 ? 10000 : D > 35000 ? 5000 : D > 12000 ? 2000 : 1000, marks = [];
  for (let k = every, j = 0; k < D - 400; k += every) { while (j < sel.n - 1 && sel.ds[j] < k) j++; marks.push({ type: 'Feature', properties: { t: String(k / 1000), c: base }, geometry: { type: 'Point', coordinates: [sel.xs[j] * 1e-5, sel.ys[j] * 1e-5] } }); }
  setSrc('marks', marks);
  const samp = live.routes.map((r) => { const o = []; for (let k = 1; k < 40; k++) o.push(Math.floor(r.n * k / 40)); return o; }), kxm = Math.cos(sel.ys[0] * 1e-5 * Math.PI / 180);
  setSrc('tags', live.routes.length < 2 ? [] : live.routes.map((r, i) => {
    let best = samp[i][12], bd = -1;
    for (const a of samp[i]) { let md = 1e18; for (let j = 0; j < live.routes.length; j++) { if (j === i) continue; const q = live.routes[j]; for (const b of samp[j]) { const dx = (r.xs[a] - q.xs[b]) * kxm, dy = r.ys[a] - q.ys[b], dd = dx * dx + dy * dy; if (dd < md) md = dd; } } if (md > bd) { bd = md; best = a; } }
    return { type: 'Feature', properties: { t: 'ABCD'[i] || String(i + 1), c: cols[r.color], s: i === live.sel ? 1 : 0, i }, geometry: { type: 'Point', coordinates: [r.xs[best] * 1e-5, r.ys[best] * 1e-5] } };
  }));
  drawRouteStops(sel);
  drawHandles();
}
function drawRouteStops(r) {
  if (!GAZ.raw) { setSrc('rstops', []); return; }
  const p = refillPlan(r), planned = new Set(p.plan.concat(p.food ? [p.food] : []).map((q) => q.lon + ',' + q.lat));
  const f = [];
  const RANK = [2, 3, 5, 1, 4, 0, 6];
  for (const q of p.all) if (!planned.has(q.lon + ',' + q.lat)) f.push({ type: 'Feature', properties: { t: q.t, p: 0, n: q.name, r: RANK[q.t] + (/^(Tea stall|Bakery|Shop|Kiosk|Petrol pump)$/.test(q.name) ? 0.5 : 0) }, geometry: { type: 'Point', coordinates: [q.lon, q.lat] } });
  for (const q of p.plan.concat(p.food ? [p.food] : [])) f.push({ type: 'Feature', properties: { t: q.t, p: 1, n: q.name }, geometry: { type: 'Point', coordinates: [q.lon, q.lat] } });
  setSrc('rstops', f);
}
function fitRoute(anim) {
  const r = live.routes[live.sel]; if (!r || !map) return;
  let w = 1e9, s = 1e9, e = -1e9, n = -1e9;
  for (let i = 0; i < r.n; i += 3) { const x = r.xs[i], y = r.ys[i]; if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  const H = $('#mapwrap').clientHeight, sheet = isPhone() ? Math.min(sheetH(), H * 0.6) : 0;
  map.fitBounds([[w * 1e-5, s * 1e-5], [e * 1e-5, n * 1e-5]], { padding: isPhone() ? { top: 60, bottom: sheet + 24, left: 28, right: 60 } : { top: 60, bottom: 210, left: 50, right: 70 }, duration: anim === false ? 0 : 700, maxZoom: 14.5, pitch: live.threeD ? 55 : 0 });
}
function focusSpan(r, d0, d1) {
  let a = 0, b = r.n - 1; while (a < r.n - 1 && r.ds[a] < d0) a++; while (b > 0 && r.ds[b] > d1) b--;
  if (b <= a) return;
  setSrc('hl', [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: lineCoords(r, a, b) } }]);
  let w = 1e9, s = 1e9, e = -1e9, n = -1e9; for (let i = a; i <= b; i++) { const x = r.xs[i], y = r.ys[i]; if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  map.fitBounds([[w * 1e-5, s * 1e-5], [e * 1e-5, n * 1e-5]], { padding: isPhone() ? { top: 60, bottom: sheetH() + 30, left: 40, right: 60 } : { top: 80, bottom: 230, left: 80, right: 90 }, duration: 700, maxZoom: 15 });
  profSpan = [d0, d1]; drawProfile();
  clearTimeout(focusSpan.t); focusSpan.t = setTimeout(() => { setSrc('hl', []); profSpan = null; drawProfile(); }, 6000);
}

// ------------------------------------------------------------------ markers + editing
const mk = { start: null, end: null, vias: [], handles: [], cursor: null, rider: null };
function mkEl(cls, txt) { const d = document.createElement('div'); d.className = 'mk ' + cls; d.textContent = txt || ''; return d; }
function drawMarkers() {
  if (!map) return;
  const put = (cur, val, cls, txt, slot) => {
    if (!val) { if (cur) cur.remove(); return null; }
    if (!cur) { cur = new maplibregl.Marker({ element: mkEl(cls, txt), draggable: true }).setLngLat([val.lon, val.lat]).addTo(map); cur.on('dragend', () => { const q = cur.getLngLat(); setSlot(cur._slot, q.lng, q.lat).then((ok) => { if (!ok) drawMarkers(); }); }); }
    cur._slot = slot; cur.setLngLat([val.lon, val.lat]); cur.getElement().textContent = txt; return cur;
  };
  mk.start = put(mk.start, state.start, 's', 'S', 'start');
  mk.end = put(mk.end, state.shape === 'oneway' ? state.end : null, 'e', 'E', 'end');
  const vs = state.vias.filter(Boolean);
  while (mk.vias.length > vs.length) mk.vias.pop().remove();
  vs.forEach((v, i) => { mk.vias[i] = put(mk.vias[i], v, 'v', String(i + 1), 'v' + state.vias.indexOf(v)); });
}
function drawHandles() {
  for (const h of mk.handles) h.remove(); mk.handles = [];
  const r = live.routes[live.sel]; if (!r || r.meta.imported || !r.ctrl || live.fly) return;
  const fixed = new Set([state.start && state.start.v, state.end && state.end.v, ...state.vias.filter(Boolean).map((v) => v.v)]), col = RCOL()[r.color];
  r.ctrl.forEach((v, k) => {
    if (k === 0 || k === r.ctrl.length - 1 || fixed.has(v)) return;
    const i = r.ctrlIdx[k], el = mkEl('h'); el.style.setProperty('--c', col); el.title = 'Drag to reshape; double-click to remove';
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([r.xs[i] * 1e-5, r.ys[i] * 1e-5]).addTo(map);
    m.on('dragend', async () => { const q = m.getLngLat(), s = await snapTo(q.lng, q.lat, 3000); if (!s) { drawHandles(); return; } const c = r.ctrl.slice(); c[k] = s.v; applyEdit(c); });
    el.addEventListener('dblclick', (ev) => { ev.stopPropagation(); const c = r.ctrl.slice(); c.splice(k, 1); applyEdit(c); });
    mk.handles.push(m);
  });
}
async function applyEdit(ctrl) {
  const r = live.routes[live.sel]; if (!r) return;
  $('#pbar').classList.add('on'); $('#pbar i').style.width = '60%';
  worker.postMessage({ t: 'profile', profile: engineProfile() });
  const m = await rpc({ t: 'reroute', req: { ctrl, meta: Object.assign({}, r.meta) } });
  $('#pbar i').style.width = '100%'; setTimeout(() => $('#pbar').classList.remove('on'), 300);
  if (!m || !m.route) { toast('Could not route through that point with these settings.'); drawHandles(); return; }
  planId++;
  live.history.push(r); if (live.history.length > 30) live.history.shift();
  const nr = prepRoute(m.route); nr.title = r.title; nr.sub = r.sub;
  live.routes = [nr]; live.sel = 0; live.edited = true; $('#undo').hidden = false;
  nameRoutes(); nr.color = r.color; renderCards(); drawRoutes(); drawProfile();
}
function undoEdit() {
  const prev = live.history.pop(); if (!prev) return;
  live.routes = [prev]; live.sel = 0; $('#undo').hidden = !live.history.length; if (!live.history.length) live.edited = false;
  renderCards(); drawRoutes(); drawProfile();
}
function reverseRoute() { const r = live.routes[live.sel]; if (!r || !r.ctrl) return; applyEdit(r.ctrl.slice().reverse()); }
function setCursor(i) {
  const r = live.routes[live.sel];
  if (!r || i < 0) { if (mk.cursor) { mk.cursor.remove(); mk.cursor = null; } live.hoverI = -1; drawProfileCursor(); $('#pread').innerHTML = r ? profSummary(r) : ''; return; }
  live.hoverI = i;
  if (!mk.cursor) mk.cursor = new maplibregl.Marker({ element: mkEl('cur') }).setLngLat([0, 0]).addTo(map);
  mk.cursor.setLngLat([r.xs[i] * 1e-5, r.ys[i] * 1e-5]);
  drawProfileCursor();
  const st = r.st; let nm = ''; if (st) { for (let k = st.length - 1; k >= 0; k--) if (st[k][0] <= i) { nm = st[k][1]; break; } }
  const h = routeHeat(r);
  $('#pread').innerHTML = `<b>${fmt.km(r.ds[i])} km</b> · ${clock(rollMin() + r.ts[i] / 60)} · ${fmt.deg(h.FL[i])} · ${fmt.m(r.zs[i])} m · ${(r.gr[i] * 100 >= 0 ? '+' : '') + (r.gr[i] * 100).toFixed(1)}%${nm ? ' · ' + esc(shortRoad(nm)) : ''}`;
}
function nearestIdx(r, lon, lat) {
  const X = lon * 1e5, Y = lat * 1e5, kx = Math.cos(lat * Math.PI / 180); let best = -1, bd = Infinity;
  for (let i = 0; i < r.n; i++) { const dx = (r.xs[i] - X) * kx, dy = r.ys[i] - Y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
  return best;
}
function bindMap() {
  let dragNew = null;
  map.on('mousemove', 'route-hit', (ev) => { if (live.fly || dragNew) return; const r = live.routes[live.sel]; if (!r) return; map.getCanvas().style.cursor = r.meta.imported ? 'pointer' : 'grab'; setCursor(nearestIdx(r, ev.lngLat.lng, ev.lngLat.lat)); });
  map.on('mouseleave', 'route-hit', () => { if (dragNew) return; map.getCanvas().style.cursor = live.pick ? 'crosshair' : ''; if (!live.fly) setCursor(-1); });
  map.on('mousemove', 'alts-hit', (ev) => { map.getCanvas().style.cursor = 'pointer'; const f = ev.features && ev.features[0]; if (f && previewRoute.i !== f.properties.i) { previewRoute.i = f.properties.i; previewRoute(f.properties.i); } });
  map.on('mouseleave', 'alts-hit', () => { map.getCanvas().style.cursor = live.pick ? 'crosshair' : ''; previewRoute.i = -1; previewRoute(-1); });
  map.on('mousedown', 'route-hit', (ev) => {
    const r = live.routes[live.sel]; if (!r || r.meta.imported || live.fly || ev.originalEvent.button !== 0 || ev.originalEvent.target !== map.getCanvas()) return;
    ev.preventDefault();
    const i = nearestIdx(r, ev.lngLat.lng, ev.lngLat.lat); let k = 1; while (k < r.ctrlIdx.length - 1 && r.ctrlIdx[k] < i) k++;
    const el = mkEl('h'); el.style.setProperty('--c', RCOL()[r.color]);
    dragNew = { k, moved: false, m: new maplibregl.Marker({ element: el }).setLngLat(ev.lngLat).addTo(map), p0: ev.point };
    map.getCanvas().style.cursor = 'grabbing';
    const move = (e2) => { if (Math.hypot(e2.point.x - dragNew.p0.x, e2.point.y - dragNew.p0.y) > 4) dragNew.moved = true; dragNew.m.setLngLat(e2.lngLat); };
    const up = async (e2) => { map.off('mousemove', move); const dn = dragNew; dragNew = null; map.getCanvas().style.cursor = ''; dn.m.remove(); if (!dn.moved) return; const s = await snapTo(e2.lngLat.lng, e2.lngLat.lat, 3000); if (!s) return; const c = r.ctrl.slice(); c.splice(dn.k, 0, s.v); applyEdit(c); };
    map.on('mousemove', move); map.once('mouseup', up);
  });
  map.on('click', (ev) => {
    closeCtx();
    if (dragNew || ev.originalEvent.target !== map.getCanvas()) return;
    if (live.pick) { setSlot(live.pick, ev.lngLat.lng, ev.lngLat.lat); return; }
    const hit = map.queryRenderedFeatures([[ev.point.x - 8, ev.point.y - 8], [ev.point.x + 8, ev.point.y + 8]], { layers: ['alts-hit', 'route-hit', 'tags', 'pstops', 'rstops'] });
    const tag = hit.find((f) => f.layer.id === 'tags'); if (tag && tag.properties.i !== live.sel) { selectRoute(tag.properties.i); return; }
    const st = hit.find((f) => f.layer.id === 'pstops' || f.layer.id === 'rstops'); if (st) { toast(`${st.properties.n} · ${STOP_T[st.properties.t].n}`); return; }
    const alt = hit.find((f) => f.layer.id === 'alts-hit'), onSel = hit.find((f) => f.layer.id === 'route-hit');
    if (alt && !onSel) { selectRoute(alt.properties.i); return; }
    if (onSel) return;
    openCtx(ev);
  });
  map.on('movestart', closeCtx);
  document.addEventListener('pointerdown', (ev) => { const l = $('#layers'); if (!l.hidden && !ev.target.closest('#layers') && !ev.target.closest('#blayers')) { l.hidden = true; $('#blayers').setAttribute('aria-expanded', 'false'); } });
  map.on('moveend', streetLabels);
  $('#zin').onclick = () => map.zoomIn(); $('#zout').onclick = () => map.zoomOut();
  $('#bfit').onclick = () => fitRoute(true);
  $('#b3d').onclick = () => set3D(!live.threeD);
  $('#blayers').onclick = () => { const l = $('#layers'); l.hidden = !l.hidden; $('#blayers').setAttribute('aria-expanded', !l.hidden); };
  for (const k of Object.keys(state.layers)) { const cb = $('#ly-' + k); if (!cb) continue; cb.checked = !!state.layers[k]; cb.onchange = () => { state.layers[k] = cb.checked; applyLayers(); persist(); }; }
  $('#colorby').addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; state.colorBy = b.dataset.cb; $$('#colorby button').forEach((x) => x.setAttribute('aria-pressed', x === b)); drawRoutes(); drawProfile(); persist(); });
  $$('#colorby button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.cb === state.colorBy));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { closeCtx(); if (live.pick) { live.pick = null; $('#map').style.cursor = ''; renderStops(); } $('#layers').hidden = true; closeOverlay(); }
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'z' && !ev.target.closest('input,textarea')) { ev.preventDefault(); undoEdit(); }
    if (ev.key === ' ' && live.fly && !ev.target.closest('input,textarea,button')) { ev.preventDefault(); toggleFly(); }
  });
}
function openCtx(ev) {
  const c = $('#ctx'), { lng, lat } = ev.lngLat;
  const items = [['start', 'Start here', 'S', '']];
  if (state.start) { if (state.vias.filter(Boolean).length < 4) items.push(['new', 'Ride through here', '+', ' via']); if (state.shape === 'oneway') items.push(['end', 'Finish here', 'E', ' end']); }
  c.innerHTML = `<div class="where">${esc(labelFor(lng, lat, ''))}</div>` + items.map(([slot, txt, tag, cls]) => `<button type="button" data-slot="${slot}"><span class="pin${cls}">${tag}</span>${txt}</button>`).join('');
  c.style.left = clamp(ev.point.x, 100, $('#mapwrap').clientWidth - 100) + 'px'; c.style.top = Math.min(ev.point.y, $('#mapwrap').clientHeight - 160) + 'px'; c.hidden = false;
  c.onclick = (e2) => { const b = e2.target.closest('button'); if (!b) return; closeCtx(); setSlot(b.dataset.slot, lng, lat); };
}
function closeCtx() { $('#ctx').hidden = true; }

// ------------------------------------------------------------------ overlays from data
function applyLayers() {
  if (!map) return;
  if (map.getLayer('hills')) map.setLayoutProperty('hills', 'visibility', state.layers.hill ? 'visible' : 'none');
  const g = GAZ.raw, f = [];
  if (g) {
    const add = (list, im) => { for (const p of list || []) f.push({ type: 'Feature', properties: { im, n: p[0] }, geometry: { type: 'Point', coordinates: [p[1] * 1e-5, p[2] * 1e-5] } }); };
    if (state.layers.shop) add(g.bikeshop, 'pi-shop');
    if (state.layers.metro) add(g.station, 'pi-metro');
    if (state.layers.hosp) add(g.hospital, 'pi-hosp');
    if (state.layers.peak) { add(g.peak, 'pi-peak'); add(g.view, 'pi-peak'); }
    setSrc('allstops', state.layers.stops ? g.stop.map((p) => ({ type: 'Feature', properties: { t: p[3], n: p[0] }, geometry: { type: 'Point', coordinates: [p[1] * 1e-5, p[2] * 1e-5] } })) : []);
  }
  setSrc('poi', f);
}
let streetT = 0;
function streetLabels() {
  clearTimeout(streetT);
  streetT = setTimeout(async () => {
    if (!live.ready || map.getZoom() < 14) { if (srcData.streets && srcData.streets.features.length) setSrc('streets', []); return; }
    const b = map.getBounds(), m = await rpc({ t: 'streets', w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() });
    if (!m) return;
    setSrc('streets', m.list.map((s) => ({ type: 'Feature', properties: { n: shortRoad(s.n) }, geometry: { type: 'LineString', coordinates: s.c } })));
  }, 220);
}

// ------------------------------------------------------------------ ride strip: elevation, clock, heat, stops
let profSpan = null;
const prof = { cache: document.createElement('canvas'), geo: null };
function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
function profSummary(r) { const s = r.stats, S = rideSum(r); return `<b>${fmt.km(s.dist)} km</b> · ${fmt.m(s.asc)} m up · ${clock(S.roll)} to ${clock(S.back)} · ${fmt.deg(S.h.start)} to ${fmt.deg(S.h.peak)}`; }
function drawProfile() {
  const host = $('#strip'), r = live.routes[live.sel];
  host.hidden = !r; if (!r) return;
  const dpr = window.devicePixelRatio || 1, W = host.clientWidth, Hh = host.clientHeight; if (!W || !Hh) return;
  const cv = prof.cache; cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr);
  const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, Hh);
  const small = Hh < 160, L = 44, R = 14, T = small ? 50 : 58, B = small ? 22 : 36, pw = W - L - R, ph = Hh - T - B;
  const D = r.ds[r.n - 1] || 1, S = rideSum(r), h = S.h, roll = rollMin();
  let lo = r.stats.minEl, hi = r.stats.maxEl; if (hi - lo < 60) hi = lo + 60;
  const stepE = [10, 20, 50, 100, 200, 250, 500].find((s) => (hi - lo) / s <= 3.2) || 500;
  lo = Math.floor(lo / stepE) * stepE; hi = Math.max(hi + (hi - lo) * 0.1, lo + stepE);
  const X = (d) => L + d / D * pw, Y = (z) => T + ph - (z - lo) / (hi - lo) * ph;
  const ink = cssVar('--ink'), ink3 = cssVar('--ink3'), line = cssVar('--line'), base = RCOL()[r.color], mode = state.colorBy, font = cssVar('--f');
  const idxAtD = (d) => { let a = 0, b = r.n - 1; while (a < b) { const m = (a + b) >> 1; if (r.ds[m] < d) a = m + 1; else b = m; } return a; };
  const hourAtPx = new Float32Array(Math.ceil(pw) + 1), flAtPx = new Float32Array(Math.ceil(pw) + 1);
  for (let px = 0, i = 0; px <= pw; px++) { const d = px / pw * D; while (i < r.n - 2 && r.ds[i + 1] < d) i++; hourAtPx[px] = roll / 60 + r.ts[i] / 3600; flAtPx[px] = h.FL[i]; }
  // night before sunrise and after sunset
  x.fillStyle = cssVar('--night'); x.globalAlpha = theme() === 'dark' ? 0.22 : 0.1;
  for (let px = 0; px <= pw; px++) { const hh = hourAtPx[px]; if (hh < h.sun.rise - 0.15 || hh > h.sun.set + 0.2) x.fillRect(L + px, T - 16, 1.02, ph + 16); }
  x.globalAlpha = 1;
  // heat ribbon
  for (let px = 0; px <= pw; px++) { x.fillStyle = heatRGB(flAtPx[px]); x.fillRect(L + px, T - 16, 1.02, 7); }
  x.font = `600 11px ${font}`; x.fillStyle = ink3; x.textAlign = 'right'; x.textBaseline = 'middle'; x.fillText('°C', L - 7, T - 12.5);
  // elevation grid
  x.font = `500 11px ${font}`; x.strokeStyle = line; x.lineWidth = 1;
  for (let e = Math.ceil(lo / stepE) * stepE, k = 0; e <= hi; e += stepE, k++) { const yy = Math.round(Y(e)) + 0.5; x.setLineDash(k ? [2, 3] : []); x.beginPath(); x.moveTo(L, yy); x.lineTo(W - R, yy); x.stroke(); x.fillText(e.toLocaleString('en-IN'), L - 7, yy); }
  x.setLineDash([]);
  // axis: km and clock
  x.textAlign = 'center'; x.textBaseline = 'top';
  const stepD = [1, 2, 5, 10, 20, 25, 50].find((s) => D / 1000 / s <= Math.max(4, pw / 80)) || 50;
  for (let k = stepD; k * 1000 < D * 0.985; k += stepD) x.fillText(k + (k === stepD ? ' km' : ''), X(k * 1000), T + ph + 5);
  if (!small) {
    const tot = r.ts[r.n - 1] / 60, stepT = [15, 30, 60, 120].find((s) => tot / s <= Math.max(3, pw / 110)) || 120;
    x.fillStyle = ink;
    for (let t = Math.ceil(roll / stepT) * stepT; t <= roll + tot; t += stepT) { let i = 0; while (i < r.n - 1 && roll + r.ts[i] / 60 < t) i++; const xx = X(r.ds[i]); if (xx < L + 18 || xx > W - R - 18) continue; x.fillText(clock(t).replace(':00', ''), xx, T + ph + 19); }
    x.textAlign = 'right'; x.fillStyle = ink3; x.fillText('time', L - 7, T + ph + 19);
  }
  // sunrise mark (its label goes on last, above the fill)
  let sunX = null;
  if (h.sun.rise > roll / 60 && h.sun.rise < roll / 60 + r.ts[r.n - 1] / 3600) {
    let px = 0; while (px < pw && hourAtPx[px] < h.sun.rise) px++;
    const xx = L + px; x.strokeStyle = cssVar('--sun'); x.setLineDash([3, 3]); x.beginPath(); x.moveTo(xx + 0.5, T - 16); x.lineTo(xx + 0.5, T + ph); x.stroke(); x.setLineDash([]);
    sunX = xx;
  }
  // elevation fill
  const top = new Float32Array(Math.ceil(pw) + 1);
  for (let px = 0, i = 0; px <= pw; px++) {
    const d = px / pw * D; while (i < r.n - 2 && r.ds[i + 1] < d) i++;
    const span = r.ds[i + 1] - r.ds[i], f = span > 0 ? clamp((d - r.ds[i]) / span, 0, 1) : 0, z = r.zs[i] + (r.zs[i + 1] - r.zs[i]) * f, yy = Y(z); top[px] = yy;
    const j = f > 0.5 ? i + 1 : i;
    if (mode !== 'route') { x.globalAlpha = 0.75; x.fillStyle = mode === 'grade' ? GRADE_COL[gradeIdx(r.gr[j])] : mode === 'kind' ? KIND_COL[kindOf(r.at[Math.max(1, j)])] : heatRGB(h.FL[j]); x.fillRect(L + px, yy, 1.02, T + ph - yy); }
  }
  x.globalAlpha = 1;
  if (mode === 'route') {
    const g = x.createLinearGradient(0, T, 0, T + ph), m = /^#([0-9a-f]{6})$/i.exec(base), rgb = m ? [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16)).join(',') : '232,86,28';
    g.addColorStop(0, `rgba(${rgb},.4)`); g.addColorStop(1, `rgba(${rgb},.04)`); x.fillStyle = g;
    x.beginPath(); x.moveTo(L, T + ph); for (let px = 0; px <= pw; px++) x.lineTo(L + px, top[px]); x.lineTo(L + Math.floor(pw), T + ph); x.closePath(); x.fill();
  }
  if (profSpan) { x.fillStyle = ink; x.globalAlpha = 0.12; x.fillRect(X(profSpan[0]), T, X(profSpan[1]) - X(profSpan[0]), ph); x.globalAlpha = 1; }
  x.beginPath(); for (let px = 0; px <= pw; px++) { if (px) x.lineTo(L + px, top[px]); else x.moveTo(L, top[0]); }
  x.strokeStyle = mode === 'route' ? base : ink; x.lineWidth = mode === 'route' ? 2 : 1.4; x.lineJoin = 'round'; x.stroke();
  // every stop as a tick on the floor, planned refills as round badges
  const P = S.p;
  for (const q of P.all) { x.fillStyle = STOP_T[q.t].c; x.globalAlpha = 0.65; x.fillRect(Math.round(X(q.d)), T + ph - 4, 1.5, 4); }
  x.globalAlpha = 1;
  for (const q of P.plan.concat(P.food ? [P.food] : [])) {
    const xx = X(q.d), px = clamp(Math.round(xx - L), 0, Math.ceil(pw)), yy = Math.min(T + ph - 11, top[px] - 12);
    x.fillStyle = cssVar('--panel'); x.beginPath(); x.arc(xx, yy, 10, 0, 7); x.fill();
    x.fillStyle = STOP_T[q.t].c; x.beginPath(); x.arc(xx, yy, 8, 0, 7); x.fill();
    x.save(); x.translate(xx - 6, yy - 6); x.scale(0.5, 0.5); x.strokeStyle = '#fff'; x.lineWidth = 2.4; x.lineCap = 'round'; x.lineJoin = 'round'; x.stroke(new Path2D(STOP_T[q.t].d)); x.restore();
  }
  for (const g of P.gaps) { x.fillStyle = cssVar('--warn'); x.globalAlpha = 0.18; x.fillRect(X(g.out), T, Math.max(2, X(g.to) - X(g.out)), ph); x.globalAlpha = 1; }
  // climb labels
  if (!small) {
    x.textBaseline = 'bottom'; x.textAlign = 'center'; x.font = `600 11px ${font}`;
    let lastX = -1e9;
    for (const c of r.climbs.slice().sort((a, b) => b.gain - a.gain).slice(0, 3).sort((a, b) => a.d1 - b.d1)) {
      const cx = X(c.d1), txt = shortRoad(c.name || 'Climb').slice(0, 26), tw = x.measureText(txt).width;
      const tx = clamp(cx, L + tw / 2 + 2, W - R - tw / 2 - 2); if (tx - tw / 2 < lastX + 8) continue; lastX = tx + tw / 2;
      const px = clamp(Math.round(cx - L), 0, Math.ceil(pw)), ty = Math.max(T + 13, top[px] - 6);
      x.fillStyle = cssVar('--panel'); x.globalAlpha = 0.92; x.beginPath(); if (x.roundRect) x.roundRect(tx - tw / 2 - 6, ty - 15, tw + 12, 17, 6); else x.rect(tx - tw / 2 - 6, ty - 15, tw + 12, 17); x.fill(); x.globalAlpha = 1;
      x.fillStyle = ink; x.fillText(txt, tx, ty - 1);
    }
  }
  if (sunX !== null) {
    x.font = `600 11px ${font}`; const lab = 'Sunrise ' + clock(h.sun.rise * 60), lw = x.measureText(lab).width, lx = sunX + lw + 12 > W - R ? sunX - lw - 10 : sunX + 6;
    x.fillStyle = cssVar('--panel'); x.globalAlpha = 0.9; x.beginPath(); if (x.roundRect) x.roundRect(lx - 4, T + 2, lw + 8, 16, 5); else x.rect(lx - 4, T + 2, lw + 8, 16); x.fill(); x.globalAlpha = 1;
    x.fillStyle = cssVar('--sun'); x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(lab, lx, T + 10.5);
  }
  prof.geo = { L, R, T, B, pw, ph, D, W, H: Hh, lo, hi };
  drawProfileCursor();
  if (live.hoverI < 0) $('#pread').innerHTML = profSummary(r);
}
function drawProfileCursor() {
  const cv = $('#pcanvas'), g = prof.geo, r = live.routes[live.sel]; if (!g || !r) return;
  if (cv.width !== prof.cache.width || cv.height !== prof.cache.height) { cv.width = prof.cache.width; cv.height = prof.cache.height; }
  const x = cv.getContext('2d'), dpr = cv.width / g.W; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(prof.cache, 0, 0); x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const i = live.hoverI; if (i < 0 || i >= r.n) return;
  const px = g.L + r.ds[i] / g.D * g.pw, py = g.T + g.ph - (r.zs[i] - g.lo) / (g.hi - g.lo) * g.ph;
  x.strokeStyle = cssVar('--ink'); x.lineWidth = 1; x.globalAlpha = 0.5; x.beginPath(); x.moveTo(Math.round(px) + 0.5, g.T - 18); x.lineTo(Math.round(px) + 0.5, g.T + g.ph); x.stroke(); x.globalAlpha = 1;
  x.fillStyle = cssVar('--panel'); x.beginPath(); x.arc(px, py, 5, 0, 7); x.fill(); x.lineWidth = 2.5; x.stroke();
}
function bindProfile() {
  const cv = $('#pcanvas');
  const idxAt = (ev) => { const g = prof.geo, r = live.routes[live.sel]; if (!g || !r) return -1; const b = cv.getBoundingClientRect(), d = clamp((ev.clientX - b.left - g.L) / g.pw, 0, 1) * g.D; let lo = 0, hi = r.n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (r.ds[m] < d) lo = m + 1; else hi = m; } return lo; };
  cv.addEventListener('pointermove', (ev) => { if (live.fly && live.fly.playing) return; const i = idxAt(ev); if (i >= 0) { setCursor(i); if (live.fly) { live.fly.p = live.routes[live.sel].ds[i]; flyFrame(0, true); } } });
  cv.addEventListener('pointerleave', () => { if (!live.fly) setCursor(-1); });
  cv.addEventListener('click', (ev) => { const i = idxAt(ev), r = live.routes[live.sel]; if (i < 0 || !r) return; if (live.fly) { live.fly.p = r.ds[i]; flyFrame(0, true); return; } map.easeTo({ center: [r.xs[i] * 1e-5, r.ys[i] * 1e-5], zoom: Math.max(map.getZoom(), 13.5), duration: 600 }); });
}
