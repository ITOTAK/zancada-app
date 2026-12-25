// Rutopolis · app de prueba con GPS real. Todo ocurre en el móvil: la ubicación no se envía a ningún servidor.
{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const R = 6371000, rad = x => x * Math.PI / 180, deg = x => x * 180 / Math.PI;
// puntos en [lon, lat]
const hav = (a, b) => { const dLa = rad(b[1] - a[1]), dLo = rad(b[0] - a[0]); const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const brg = (a, b) => { const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1])); const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0])); return (deg(Math.atan2(y, x)) + 360) % 360; };
const adiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const fmtT = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const fmtKm = m => (m / 1000).toFixed(2).replace('.', ',');
const fmtP = (t, m) => m < 50 || !t ? '–' : (t / (m / 1000) > 3600 ? '–' : fmtT(t / (m / 1000)));
const P = { lead: 4, minR: 30, maxR: 80, maxBrg: 100, close: 15, win: 300, gap: 3, qmax: 2, ttl: 60, qdist: 150, offDist: 40, offHold: 15, turnAhead: 45, maxAcc: 50 };
const T = {
  es: { left: 'izquierda', right: 'derecha', turnL: 'gira a la izquierda', turnR: 'gira a la derecha', in: 'En 50 metros', off: 'Te has salido del recorrido. Vuelve hacia la ruta', back: 'De vuelta en el recorrido', km: n => `Kilómetro ${n}`, pace: 'ritmo', end: 'Has llegado. Fin del recorrido', start: 'Empieza la salida', ahead: 'Delante de ti' },
  en: { left: 'left', right: 'right', turnL: 'turn left', turnR: 'turn right', in: 'In 50 metres', off: 'You are off the route. Head back to it', back: 'Back on the route', km: n => `Kilometre ${n}`, pace: 'pace', end: 'You have arrived. Route finished', start: 'Starting your run', ahead: 'Ahead of you' }
};
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const BG = NATIVE ? window.Capacitor.registerPlugin('BackgroundGeolocation') : null;
const fromBG = l => ({ coords: { longitude: l.longitude, latitude: l.latitude, accuracy: l.accuracy, heading: l.bearing, speed: l.speed }, timestamp: l.time || Date.now() });
let SIM = /sim/.test(location.hash), SIMK = SIM ? +(location.hash.match(/sim(\d+)/) || [0, 5])[1] : 1;
const VERSION = '1.1.1';
// Ciudades: calles, lugares y rutas van dentro de la app; los audios de Vitoria-Gasteiz también.
// Los del resto se descargan al salir, solo los de la ruta elegida (AUDIO_REMOTE).
// Las 4 ciudades de la app llevan calles y datos dentro. Las demás (ciudades.json, generado por build_es.py)
// se descargan al elegirlas y solo se muestran cuando son publicables (lista: true); #todas las enseña para probar.
const CITIES = [
  { id: 'mad', nombre: 'Madrid', c: [-3.7038, 40.4168], dentro: true },
  { id: 'bcn', nombre: 'Barcelona', c: [2.1700, 41.3870], dentro: true },
  { id: 'lis', nombre: 'Lisboa', c: [-9.1393, 38.7223], dentro: true },
  { id: 'vit', nombre: 'Vitoria-Gasteiz', c: [-2.6727, 42.8467], dentro: true }
];
const ALL = /todas/.test(location.hash);
const AUDIO_LOCAL = ['vit'], AUDIO_REMOTE = 'https://itotak.github.io/zancada-app/';
const cityOf = id => CITIES.find(c => c.id === id);
const dataUrl = f => NATIVE && !(cityOf(st.city) || {}).dentro ? AUDIO_REMOTE + f : f;
const cityName = () => (cityOf(st.city) || CITIES[0]).nombre;
// Plugins nativos: voz del sistema (Android WebView no tiene speechSynthesis) y botón atrás de Android
const TTS = NATIVE ? window.Capacitor.registerPlugin('TextToSpeech') : null;
const APP = NATIVE ? window.Capacitor.registerPlugin('App') : null;
const DEF = { city: '', tab: 'gen', mode: 'correr', unit: 'km', qty: 5, start: 'me', sound: 'narr', lang: 'es', dens: 'normal', turns: 'si', atajo: 'no' };
let st = Object.assign({}, DEF); try { Object.assign(st, JSON.parse(localStorage.getItem('zancada.st') || '{}')); } catch (e) {}
st.route = null;
const save = () => { try { const { route, ...x } = st; localStorage.setItem('zancada.st', JSON.stringify(x)); } catch (e) {} };
let D = null, G = null, planners = {}, cur = [], blobs = {}, run = null, here = null, cache = {};
const audioUrl = f => NATIVE && !AUDIO_LOCAL.includes(st.city) ? AUDIO_REMOTE + f : f;

// ---------------------------------------------------------------- GPS (real o simulado con #sim)
const Geo = {
  watchId: null, cb: null,
  start(cb) {
    this.cb = cb;
    if (SIM) { this.simT = setInterval(() => this.simStep(), 1000); return; }
    if (NATIVE) {
      BG.addWatcher({ backgroundMessage: 'Rutopolis sigue tu salida para avisarte de giros y lugares.', backgroundTitle: 'Rutopolis · salida en marcha', requestPermissions: true, stale: false, distanceFilter: 0 },
        (l, err) => { if (err) { gpsLine(err.code === 'NOT_AUTHORIZED' ? 'Sin permiso de ubicación: actívalo en Ajustes > Rutopolis' : 'Sin señal GPS…', true); return; } if (l) cb(fromBG(l)); })
        .then(id => { this.nid = id; }).catch(e => gpsLine('No se pudo iniciar el GPS: ' + e.message, true));
      return;
    }
    if (!navigator.geolocation) { gpsLine('Este navegador no da la ubicación', true); return; }
    this.watchId = navigator.geolocation.watchPosition(p => cb(p), e => gpsLine(e.code === 1 ? 'Permiso de ubicación denegado: actívalo en Ajustes' : 'Sin señal GPS…', true), { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  },
  stop() { if (this.nid != null) { BG.removeWatcher({ id: this.nid }).catch(() => {}); this.nid = null; } if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId); this.watchId = null; clearInterval(this.simT); },
  once() {
    if (SIM) { const s0 = D && D.starts[0] ? D.starts[0].ll : CITIES[0].c; return Promise.resolve({ coords: { longitude: s0[0], latitude: s0[1], accuracy: 8 }, timestamp: Date.now() }); }
    if (NATIVE) return new Promise((ok, ko) => {
      let id = null, best = null, done = false;
      const fin = (v, e) => { if (done) return; done = true; clearTimeout(t); if (id != null) BG.removeWatcher({ id }).catch(() => {}); v ? ok(v) : ko(e || { code: 2 }); };
      const t = setTimeout(() => fin(best), 20000);
      BG.addWatcher({ requestPermissions: true, stale: true }, (l, err) => { if (err) return fin(null, { code: err.code === 'NOT_AUTHORIZED' ? 1 : 2 }); if (!l) return; const p = fromBG(l); if (!best || p.coords.accuracy < best.coords.accuracy) best = p; if (p.coords.accuracy <= 30 && Date.now() - p.timestamp < 30000) fin(p); }).then(x => { id = x; if (done) BG.removeWatcher({ id }).catch(() => {}); }).catch(e => fin(null, e));
    });
    return new Promise((ok, ko) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(ok, ko, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 }) : ko({ code: 2 }));
  },
  simS: 0,
  simStep() {
    if (!run) return; const L = run.L, sp = (st.mode === 'correr' ? 3 : 1.3) * SIMK; this.clock = (this.clock || Date.now()) + 1000 * SIMK;
    this.simS = Math.min(L.len, this.simS + sp); const a = at(L, this.simS), n = () => (Math.random() - .5) * 8 / 111000;
    this.cb({ coords: { longitude: a.ll[0] + n(), latitude: a.ll[1] + n(), accuracy: 6 + Math.random() * 6, heading: a.h, speed: sp / SIMK }, timestamp: this.clock });
  }
};
function gpsLine(t, bad) { const g = $('#gpsLine'); if (g) { g.textContent = t; g.classList.toggle('bad', !!bad); } }

// ---------------------------------------------------------------- carga
function loadAll() {
  const c = st.city; D = null; G = null; cur = []; st.route = null; $('#to2').disabled = true; $('#propLbl').textContent = ''; cityUI();
  $('#cards').innerHTML = `<p class="note">Cargando mapa de ${esc(cityName())}…</p>`; $('#bPropose').disabled = true;
  const got = cache[c] || Promise.all([fetch(dataUrl(`data_${c}.json`)).then(r => r.json()), fetch(dataUrl(`graph_${c}.json`)).then(r => r.json())]).then(([d, g]) => {
    const G1 = new ZRouter.Graph(g), P1 = {};
    for (const m of ['correr', 'caminar']) P1[m] = new ZRouter.Planner(G1, d.places[m], d.zones);
    return { d, G: G1, P: P1 };
  });
  cache[c] = got;
  return got.then(x => {
    if (st.city !== c) return;
    D = x.d; G = x.G; planners = x.P; $('#bPropose').disabled = false;
    $('#cards').innerHTML = ''; setupStarts(); qty(); if (st.tab === 'pop') cards();
  }).catch(e => { console.error(e); cache[c] = null; $('#cards').innerHTML = '<p class="note">No se pudieron cargar los datos. Recarga la app.</p>'; });
}
function cityUI() {
  const vis = CITIES.filter(c => c.dentro || c.lista || ALL || c.id === st.city).slice().sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  const sel = $('#citySel'); sel.innerHTML = vis.map(c => `<option value="${esc(c.id)}"${c.id === st.city ? ' selected' : ''}>${esc(c.nombre + (c.dentro || c.lista ? '' : ' (prueba)'))}</option>`).join('');
  sel.onchange = () => { if (sel.value === st.city) return; st.city = sel.value; st.start = 'me'; save(); loadAll(); };
  $('#stepLbl').textContent = cityName(); $('#bDemo').textContent = `¿No estás en ${cityName()}? Ver una demostración`;
}
// ciudad más cercana a un punto [lon, lat], si está a menos de 25 km de su centro
function nearCity(ll) { let best = null, bd = 25000; for (const c of CITIES.filter(x => x.dentro || x.lista || ALL)) { const d = hav(ll, c.c); if (d < bd) { bd = d; best = c.id; } } return best; }
const short = n => { let x = String(n).split(/[:(/]/)[0].trim(); if (x.length > 26 && x.includes(' y ')) x = x.split(' y ')[0]; return x; };
const keyD = () => st.unit === 'km' ? st.qty * 1000 : Math.round(st.qty * 60 * D.speed[st.mode] / 100) * 100;
function segBtns(sel, items, val, fn) {
  $(sel).innerHTML = items.map(([v, l]) => `<button data-v="${esc(v)}" aria-pressed="${String(v) === String(val)}">${esc(l)}</button>`).join('');
  $$(sel + ' button').forEach(b => b.onclick = () => { $$(sel + ' button').forEach(x => x.setAttribute('aria-pressed', x === b)); fn(b.dataset.v); });
}
function bindSeg(sel, key, after) { const g = $(sel); g.querySelectorAll('button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.v === st[key]); b.onclick = () => { g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); st[key] = b.dataset.v; save(); after && after(); }; }); }
function clearProps() { st.route = null; cur = []; if (st.tab === 'gen') { $('#cards').innerHTML = ''; $('#propLbl').textContent = ''; } $('#to2').disabled = true; }
function qty() {
  const list = D[st.unit][st.mode]; if (!list.includes(+st.qty)) st.qty = list[Math.min(1, list.length - 1)];
  segBtns('#qtySeg', list.map(v => [v, st.unit === 'km' ? v + ' km' : v + ' min']), st.qty, v => { st.qty = +v; save(); qtyNote(); clearProps(); }); qtyNote();
}
function qtyNote() { const r = st.mode === 'correr' ? '5:33' : '12:49'; $('#qtyNote').textContent = st.unit === 'min' ? `Unos ${(keyD() / 1000).toFixed(1).replace('.', ',')} km a ${r} min/km.` : ''; }
function setupStarts() {
  segBtns('#startSeg', [['me', 'Mi posición']].concat(D.starts.map(x => [x.id, x.nombre])), st.start, v => { st.start = v; save(); clearProps(); startNote(); });
  startNote();
}
function startNote() { $('#gpsNote').textContent = st.start === 'me' ? 'La ruta sale y vuelve a donde estés. Te pediremos la ubicación.' : 'La ruta sale y vuelve a este punto: ve hasta allí antes de salir.'; }
function setup() {
  bindSeg('#actSeg', 'mode', () => { qty(); clearProps(); if (st.tab === 'pop') cards(); });
  bindSeg('#unitSeg', 'unit', () => { st.qty = null; qty(); clearProps(); });
  bindSeg('#tabs', 'tab', () => { $('#genBox').hidden = st.tab !== 'gen'; $('#popBox').hidden = st.tab !== 'pop'; st.route = null; if (st.tab === 'pop') cards(); else { cur = []; $('#cards').innerHTML = ''; $('#propLbl').textContent = ''; $('#to2').disabled = true; } });
  $('#genBox').hidden = st.tab !== 'gen'; $('#popBox').hidden = st.tab !== 'pop';
  $$('#s2 .seg').forEach(g => bindSeg('#s2 .seg[data-k=' + g.dataset.k + ']', g.dataset.k));
  $('#bPropose').onclick = propose;
}

async function propose() {
  if (!D) return; const b = $('#bPropose'); b.disabled = true;
  let s0;
  try {
    if (st.start === 'me') {
      b.textContent = 'Buscando tu posición…';
      const p = await Geo.once(); here = [p.coords.longitude, p.coords.latitude];
      const nc = !SIM && nearCity(here);
      if (nc && nc !== st.city) { st.city = nc; save(); b.textContent = 'Cargando ' + cityName() + '…'; await loadAll(); if (!D) return; }
      const n = G.snap(here[1], here[0]); const dn = n < 0 ? 1e9 : hav(here, [G.lon[n], G.lat[n]]);
      if (dn > 300) { $('#cards').innerHTML = `<p class="note">Estás fuera de la zona disponible de ${esc(cityName())}. Elige otra ciudad arriba, una de las salidas de la lista o mira cómo funciona con una salida de demostración.</p><button class="go ghost" id="bDemo2">Ver demostración</button>`; $('#bDemo2').onclick = demo; $('#propLbl').textContent = ''; return; }
      s0 = { ll: here, nombre: 'tu posición' };
    } else { const x = D.starts.find(z => z.id === st.start); s0 = { ll: x.ll, nombre: x.nombre }; }
    b.textContent = 'Calculando recorridos…'; await new Promise(r => setTimeout(r, 30));
    const t0 = performance.now();
    const props = planners[st.mode].propose({ start: [s0.ll[1], s0.ll[0]], distance: keyD(), mode: st.mode });
    console.log('rutas en', Math.round(performance.now() - t0), 'ms');
    cur = genRoutes(props, s0); st.route = null; cards();
  } catch (e) {
    console.error(e);
    $('#cards').innerHTML = `<p class="note">${e && e.code === 1 ? 'Necesito permiso de ubicación. Actívalo para este sitio en los ajustes del navegador, o elige una salida de la lista.' : 'No pude obtener tu posición. Sal a cielo abierto y vuelve a intentarlo, o elige una salida de la lista.'}</p>`;
  } finally { b.disabled = false; b.textContent = 'Proponer recorridos'; }
}
function genRoutes(props, s0) {
  const sets = props.map(p => new Set(p.places.map(x => x.id)));
  const rs = props.map((p, i) => {
    const pois = p.places.map(x => D.pois[x.id]).filter(Boolean);
    const own = id => sets.every((S2, j) => j === i || !S2.has(id));
    const sc = x => (x.pop || 0) + (x.audio ? 2 : 0) + (own(x.id) ? 4 : 0);
    const top = pois.slice().sort((a, b) => sc(b) - sc(a)).slice(0, 2).map(x => short(x.nombre));
    return { id: 'G' + (i + 1), gen: true, nombre: top.length ? 'Por ' + top.join(' y ') : 'Vuelta por el barrio', km: +(p.m / 1000).toFixed(1), forma: 'circular', atajo: null, line: p.line.map(q => [q[1], q[0]]), pois, runner: Math.round(100 * p.runner), from: s0.nombre };
  });
  for (const r of rs) {
    if (rs.filter(q => q.nombre === r.nombre).length < 2) continue;
    let cx = 0, cy = 0; for (const q of r.line) { cx += q[0]; cy += q[1]; } cx /= r.line.length; cy /= r.line.length;
    const b = brg(s0.ll, [cx, cy]); r.nombre += ' · hacia el ' + ['norte', 'este', 'sur', 'oeste'][Math.round(b / 90) % 4];
  }
  return rs;
}
function miniProj(line, W, pad) { let a = 1e9, b = 1e9, c = -1e9, e = -1e9; const k = Math.cos(rad(line[0][1])); for (const p of line) { a = Math.min(a, p[0] * k); c = Math.max(c, p[0] * k); b = Math.min(b, p[1]); e = Math.max(e, p[1]); } const s = (W - 2 * pad) / Math.max(c - a, e - b, 1e-6); const ox = (W - (c - a) * s) / 2, oy = (W - (e - b) * s) / 2; return p => [ox + (p[0] * k - a) * s, W - (oy + (p[1] - b) * s)]; }
const pathD = (f, l) => 'M' + l.map(p => f(p).map(v => v.toFixed(1)).join(' ')).join('L');
function cards() {
  if (!D) return;
  if (st.tab === 'pop') cur = D.featured;
  if (!cur.length) { $('#cards').innerHTML = '<p class="note">No hay lugares turísticos a esta distancia desde aquí. Prueba más km u otra salida.</p>'; $('#to2').disabled = true; return; }
  $('#propLbl').textContent = st.tab === 'gen' ? `${cur.length} propuesta${cur.length > 1 ? 's' : ''} desde ${cur[0].from}` : '';
  $('#cards').innerHTML = cur.map(r => {
    const f = miniProj(r.line, 84, 8), n = r.pois.filter(p => p.audio).length, places = r.pois.slice(0, 5).map(p => short(p.nombre)).join(' · ');
    let far = ''; if (!r.gen && here) { const d = hav(here, r.line[0]); far = d > 200 ? ` · salida a ${d >= 1000 ? (d / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(d) + ' m'}` : ''; }
    return `<button class="rc" data-id="${esc(r.id)}" aria-pressed="${st.route === r.id}"><svg viewBox="0 0 84 84" aria-hidden="true"><path d="${pathD(f, r.line)}" fill="none" stroke="#1f9bd1" stroke-width="3" stroke-linejoin="round"/><circle cx="${f(r.line[0])[0]}" cy="${f(r.line[0])[1]}" r="4" fill="#0f3d2e"/></svg><span><h3>${esc(r.nombre)}</h3><p><span class="tag">${String(r.km).replace('.', ',')} km</span>${esc(r.forma)}${r.atajo ? ' · con atajo' : ''} · ${r.pois.length} lugares${far}</p><p>${n ? n + ' con narración' : 'Sin narración todavía'}${r.gen && r.runner ? ` · ${r.runner} % por zonas de corredores` : ''}</p><p class="note">${esc(places)}</p></span></button>`;
  }).join('');
  $$('.rc').forEach(b => b.onclick = () => { st.route = b.dataset.id; cards(); $('#to2').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
  $('#to2').disabled = !cur.some(r => r.id === st.route);
}
const route = () => cur.find(r => r.id === st.route);
function show(n) { $$('.scr').forEach((s, i) => s.classList.toggle('on', i === n - 1)); $('#stepLbl').textContent = [cityName(), 'Modo', 'En marcha', 'Resumen'][n - 1]; window.scrollTo(0, 0); }
function demo() {
  SIM = true; SIMK = 5; document.body.classList.add('demo'); $('#demoNote').hidden = false;
  if (st.tab !== 'gen') $('#tabs button[data-v=gen]').click();
  st.start = 'me'; setupStarts(); propose();
}
$('#bDemo').onclick = demo;
$('#to2').onclick = () => { const r = route(); if (!r) return; $('#atajoBox').hidden = !r.atajo; payNote(); show(2); };
$('#back1').onclick = () => show(1);

// ---------------------------------------------------------------- compras: 3 rutas gratis, ciudad 0,99 €, toda España 9,99 €
// Cobra la tienda (Google Play o App Store). La app solo guarda en el móvil qué está desbloqueado y qué rutas
// gratis se han probado; no envía nada a ningún servidor. La demostración no gasta rutas.
const NP = NATIVE ? window.Capacitor.registerPlugin('NativePurchases') : null;
const FREE = 3, FREE_M = 300, PACK = 'run.zancada.pack.es';
const inPack = c => c !== 'lis'; // Lisboa no entra en el pack de España
const pid = c => 'run.zancada.city.' + c;
let pay = { own: [], tried: [] }; try { Object.assign(pay, JSON.parse(localStorage.getItem('zancada.pay') || '{}')); } catch (e) {}
const paySave = () => { try { localStorage.setItem('zancada.pay', JSON.stringify(pay)); } catch (e) {} };
const owns = c => pay.own.includes(pid(c)) || (inPack(c) && pay.own.includes(PACK));
const routeKey = r => st.city + ':' + (r.gen ? r.nombre + ':' + r.km : r.id);
const freeLeft = () => Math.max(0, FREE - pay.tried.length);
const canGo = r => SIM || owns(st.city) || pay.tried.includes(routeKey(r)) || freeLeft() > 0;
const prices = {};
async function storeSync(restore) {
  if (!NP) return;
  try {
    if (restore) await NP.restorePurchases();
    const { purchases } = await NP.getPurchases({ productType: 'inapp' });
    // Android: purchaseState "1" = comprado (no pendiente). iOS: transacción activa y no revocada.
    const ok = (purchases || []).filter(p => p.purchaseState != null ? String(p.purchaseState) === '1' : p.isActive !== false && !p.revocationDate).map(p => p.productIdentifier);
    pay.own = [...new Set(ok)]; paySave(); payNote(); ownNote();
  } catch (e) { console.warn('compras', e); if (restore) throw e; }
}
function payNote() {
  const r = route(), el = $('#payNote'); if (!el) return;
  if (!r || SIM || owns(st.city)) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = pay.tried.includes(routeKey(r)) ? 'Ya probaste esta ruta: repetirla no gasta otra prueba.'
    : freeLeft() ? `Rutas de prueba gratis: te ${freeLeft() === 1 ? 'queda 1' : 'quedan ' + freeLeft()} de ${FREE}. Se gasta al recorrer los primeros ${FREE_M} m.`
    : `Has usado tus ${FREE} rutas gratis. Desbloquea ${cityName()} para seguir.`;
}
function ownNote() {
  const el = $('#ownNote'); if (!el) return;
  const names = pay.own.map(id => id === PACK ? 'toda España' : (cityOf(id.replace('run.zancada.city.', '')) || { nombre: id }).nombre);
  el.textContent = (names.length ? 'Desbloqueado en este móvil: ' + names.join(', ') + '. ' : 'Aún no has comprado ninguna ciudad. ') + `Rutas gratis usadas: ${Math.min(FREE, pay.tried.length)} de ${FREE}.`;
}
function payLabels() {
  const c = st.city, n = cityName();
  $('#payCity').textContent = `Desbloquear ${n} · ${prices[pid(c)] || '0,99 €'}`;
  $('#payPack').textContent = `Toda España (${CITIES.filter(x => inPack(x.id) && (x.dentro || x.lista)).length} ciudades) · ${prices[PACK] || '9,99 €'}`;
}
function paywall(auto) {
  const c = st.city, n = cityName();
  $('#payTtl').textContent = owns(c) ? `${n} ya está desbloqueada` : auto ? `Has usado tus ${FREE} rutas gratis` : `Desbloquear ${n}`;
  $('#payTxt').textContent = owns(c) ? 'Puedes salir con todas sus rutas.' : `Con ${n} desbloqueada tienes para siempre todas sus rutas, a tu medida y populares, con narración. Pago único, sin suscripción.${inPack(c) ? ' El pack de España incluye también las ciudades que vayan llegando.' : ''}`;
  $('#payCity').hidden = !NP || owns(c); $('#payPack').hidden = !NP || !inPack(c) || pay.own.includes(PACK);
  $('#payRestore').hidden = !NP; $('#payLegal').hidden = !NP;
  $('#payMsg').textContent = NP ? '' : 'Las compras se hacen en la app de Rutopolis para Android y iPhone.';
  payLabels(); $('#pay').hidden = false;
  if (NP) NP.getProducts({ productIdentifiers: [pid(c), PACK], productType: 'inapp' })
    .then(({ products }) => { for (const p of products || []) prices[p.identifier] = p.priceString; payLabels(); }).catch(() => {});
}
async function buy(id) {
  const bs = ['#payCity', '#payPack', '#payRestore'].map(x => $(x)); bs.forEach(b => b.disabled = true); $('#payMsg').textContent = 'Abriendo la tienda…';
  try {
    await NP.purchaseProduct({ productIdentifier: id, productType: 'inapp' });
    if (!pay.own.includes(id)) pay.own.push(id); paySave(); await storeSync();
    $('#payMsg').textContent = 'Listo: desbloqueado. ¡Buena salida!'; payNote(); ownNote(); setTimeout(() => { $('#pay').hidden = true; }, 1200);
  } catch (e) {
    const m = String((e && (e.code || e.message)) || e);
    $('#payMsg').textContent = /cancel/i.test(m) ? 'Compra cancelada.' : /PENDING/i.test(m) ? 'Pago pendiente: se desbloqueará cuando la tienda lo confirme.'
      : /OWNED/i.test(m) ? (storeSync(), 'Ya lo tenías comprado: restaurando…') : /NOT_FOUND|UNAVAILABLE|not found|invalid/i.test(m) ? 'Esta compra aún no está disponible en la tienda.' : 'No se pudo completar la compra. Inténtalo de nuevo.';
  } finally { bs.forEach(b => b.disabled = false); }
}
async function restoreBuys(btn) {
  const msg = btn.id === 'bRestore' ? $('#ownNote') : $('#payMsg'); btn.disabled = true; msg.textContent = 'Buscando tus compras…';
  try { await storeSync(true); if (btn.id !== 'bRestore') { msg.textContent = owns(st.city) ? 'Compras restauradas.' : 'No hay compras que restaurar para esta ciudad.'; payLabels(); } }
  catch (e) { msg.textContent = 'No se pudo conectar con la tienda. Inténtalo con conexión.'; }
  finally { btn.disabled = false; }
}
$('#payCity').onclick = () => buy(pid(st.city));
$('#payPack').onclick = () => buy(PACK);
$('#payRestore').onclick = e => restoreBuys(e.currentTarget);
$('#bRestore').onclick = e => restoreBuys(e.currentTarget);
$('#payClose').onclick = () => { $('#pay').hidden = true; };
if (!NP) $('#bRestore').hidden = true;
if (NP) NP.addListener('transactionUpdated', () => storeSync()).catch(() => {});

// ---------------------------------------------------------------- salida
const PL = new Audio(); PL.preload = 'auto';
const SILENT = 'silence.m4a';
let wake = null;
async function keepAwake() { try { if ('wakeLock' in navigator) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener && wake.addEventListener('release', () => { wake = null; }); } } catch (e) { log('No se pudo mantener la pantalla encendida: ' + e.message); } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && run && !run.ended && !wake) keepAwake(); });

$('#to3').onclick = async () => {
  if (!canGo(route())) { paywall(true); return; }
  // desbloqueo de audio y voz en iOS: tiene que ocurrir dentro del toque
  try { PL.src = SILENT; PL.play().catch(() => {}); } catch (e) {}
  try { if (!NATIVE && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch (e) {}
  if (!NATIVE) keepAwake();
  const r = route(), files = [];
  if (st.sound === 'narr') for (const p of r.pois) if (p.audio && p.audio[st.lang]) for (const v of Object.values(p.audio[st.lang])) for (const x of Object.values(v)) files.push(x.f);
  const uniq = [...new Set(files)].filter(f => !blobs[f]); let done = 0, fail = 0; $('#to3').disabled = true;
  await Promise.all(Array.from({ length: 4 }, async () => { while (uniq.length) { const f = uniq.shift(); try { const res = await fetch(audioUrl(f)); if (!res.ok) throw 0; blobs[f] = await res.blob(); } catch (e) { fail++; } done++; $('#pkgBar').style.width = (done / (done + uniq.length) * 100) + '%'; $('#pkgNote').textContent = `Guardando audios: ${done} de ${done + uniq.length}`; } }));
  $('#pkgBar').style.width = '100%'; $('#pkgNote').textContent = fail ? `Faltan ${fail} audios (sin conexión): esos lugares mostrarán el texto.` : 'Audios guardados. La salida funciona sin conexión.'; $('#to3').disabled = false;
  if (!NATIVE) try { speechSynthesis.cancel(); } catch (e) {}
  show(3); start();
};

function buildLine(r) {
  const line = st.atajo === 'si' && r.atajo ? r.atajo : r.line;
  const pts = line.map(p => ({ ll: p })); let s = 0; pts[0].s = 0;
  for (let i = 1; i < pts.length; i++) { s += hav(pts[i - 1].ll, pts[i].ll); pts[i].s = s; }
  const L0 = { pts, len: s }, turns = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const q = pts[i].s; if (q < 40 || q > s - 30) continue;
    const a = brg(at(L0, q - 25).ll, pts[i].ll), b = brg(pts[i].ll, at(L0, q + 25).ll), d = ((b - a + 540) % 360) - 180;
    if (Math.abs(d) >= 50) { const last = turns[turns.length - 1]; if (last && q - last.s < 60) continue; turns.push({ s: q, dir: d > 0 ? 'R' : 'L', done: false }); }
  }
  return { pts, len: s, turns };
}
function at(L, s) { s = Math.max(0, Math.min(L.len, s)); let lo = 1, hi = L.pts.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (L.pts[m].s < s) lo = m + 1; else hi = m; } const a = L.pts[lo - 1], b = L.pts[lo], k = (s - a.s) / ((b.s - a.s) || 1); return { ll: [a.ll[0] + (b.ll[0] - a.ll[0]) * k, a.ll[1] + (b.ll[1] - a.ll[1]) * k], h: brg(a.ll, b.ll) }; }
// proyección del punto sobre la ruta; busca en una ventana [s0, s1]
function project(L, ll, s0 = -1, s1 = 1e9) {
  const kx = Math.cos(rad(ll[1])) * 111320, ky = 110540; let best = 1e9, bs = 0;
  for (let i = 1; i < L.pts.length; i++) {
    const a = L.pts[i - 1], b = L.pts[i]; if (b.s < s0 || a.s > s1) continue;
    const ax = (a.ll[0] - ll[0]) * kx, ay = (a.ll[1] - ll[1]) * ky, bx = (b.ll[0] - ll[0]) * kx, by = (b.ll[1] - ll[1]) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; let t = l2 ? -(ax * dx + ay * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(ax + dx * t, ay + dy * t); if (d < best) { best = d; bs = a.s + (b.s - a.s) * t; }
  }
  return { s: bs, d: best };
}

let map = null, layers = {};
function start() {
  const r = route(), L = buildLine(r);
  const pois = r.pois.map(p => { const o = project(L, p.ll); const big = o.d > 60 && o.d <= (p.radio || 0); return { ...p, s: o.s, dRoute: o.d, tp: big ? at(L, o.s).ll : p.ll, big }; }).filter(p => p.dRoute < 120 || p.big);
  run = { key: routeKey(r), city: st.city, r, L, pois, t: 0, s: 0, dist: 0, ll: null, h: 0, speed: st.mode === 'correr' ? 3 : 1.3, fired: new Set(), heard: [], queue: [], playing: null, lastEnd: -99, paused: false, offT: 0, isOff: false, kmDone: 0, track: [], last: null, ended: false, logs: [], fix: false, wall: Date.now(), dRoute: 0, acquired: false };
  Geo.simS = 0;
  $('#log').innerHTML = ''; log(`Salida: ${r.nombre} · ${fmtKm(L.len)} km · ${st.sound === 'narr' ? 'narración ' + st.lang.toUpperCase() + ' (' + st.dens + ')' : 'música'} · ${st.mode}${SIM ? ' · SIMULACIÓN' : ''}`);
  $('#now').innerHTML = `<h3>${st.sound === 'narr' ? 'Calentando motores' : 'Modo música'}</h3><p class="note">${st.sound === 'narr' ? 'La narración empieza un poco antes de llegar a cada lugar. ' + (NATIVE ? 'Puedes bloquear el móvil: el GPS y la narración siguen.' : 'Lleva la pantalla encendida: el navegador no da el GPS con el móvil bloqueado.') : 'Solo avisos de navegación sobre tu música.'}</p>`;
  $('#bPause').textContent = 'Pausa'; gpsLine('Buscando GPS…');
  drawMap(); say(T[st.lang].start);
  Geo.start(onPos);
  clearInterval(run.tick); run.tick = setInterval(tick, 1000);
}
function log(x) { const line = `${fmtT(run ? run.t : 0)}  ${x}`; if (run) run.logs.push(line); const li = document.createElement('li'); li.textContent = line; $('#log').prepend(li); }
function say(text, warn) {
  const b = $('#banner'); b.textContent = text; b.className = 'banner on' + (warn ? ' warn' : ''); clearTimeout(say.t); say.t = setTimeout(() => b.className = 'banner', 5000);
  const lang = st.lang === 'es' ? 'es-ES' : 'en-GB';
  const paused = run && run.playing && !PL.paused; if (paused) PL.pause();
  const resume = () => { if (paused && run && run.playing && !run.paused && !run.isOff) PL.play().catch(() => {}); };
  if (NATIVE) { TTS.speak({ text, lang, rate: 1.0, category: 'playback', queueStrategy: 1 }).catch(e => log('Voz no disponible: ' + (e.message || e))).finally(resume); return; }
  try {
    if (!window.speechSynthesis) { resume(); return; }
    const u = new SpeechSynthesisUtterance(text); u.lang = lang; u.rate = 1.05;
    u.onend = u.onerror = resume;
    speechSynthesis.speak(u);
  } catch (e) { resume(); }
}
const hush = () => { try { NATIVE ? TTS.stop().catch(() => {}) : speechSynthesis.cancel(); } catch (e) {} };
function onPos(p) {
  if (!run || run.ended) return;
  const c = p.coords, ll = [c.longitude, c.latitude], acc = c.accuracy || 99, ts = p.timestamp || Date.now();
  run.acc = acc; run.ll = ll; run.lastFixAt = Date.now();
  if (SIM) { gpsLine('Demostración: GPS simulado a velocidad ×' + SIMK); } else gpsLine(acc > P.maxAcc ? `GPS débil (±${Math.round(acc)} m). Espera a cielo abierto.` : `GPS ±${Math.round(acc)} m${wake ? ' · pantalla siempre encendida' : ''}`, acc > P.maxAcc);
  moveMe(ll);
  if (acc > P.maxAcc) return;
  if (!run.fix) { run.fix = true; log(`GPS listo (±${Math.round(acc)} m)`); }
  // distancia y rumbo
  if (run.last) {
    const d = hav(run.last.ll, ll), dt = Math.max(0.5, (ts - run.last.ts) / 1000);
    if (d / dt > 12) { run.jumps = (run.jumps || 0) + 1; if (run.jumps < 3) return; }
    run.jumps = 0;
    if (d >= Math.max(3, Math.min(acc, 20) * 0.5)) {
      if (!run.paused) { run.dist += d; run.track.push([ll[0], ll[1], ts]); trail(ll); }
      if (d >= 6) run.h = (c.heading != null && !isNaN(c.heading) && (c.speed || 0) > 0.8) ? c.heading : brg(run.last.ll, ll);
      run.last = { ll, ts };
    }
  } else { run.last = { ll, ts }; run.track.push([ll[0], ll[1], ts]); trail(ll); }
  // velocidad suavizada (últimos ~20 s)
  const tr = run.track; let j = tr.length - 1; while (j > 0 && ts - tr[j - 1][2] < 20000) j--;
  if (j < tr.length - 1) { let dd = 0; for (let k = j + 1; k < tr.length; k++) dd += hav(tr[k - 1], tr[k]); const dtt = (tr[tr.length - 1][2] - tr[j][2]) / 1000; if (dtt > 4) { run.vnow = dd / dtt; run.speed = Math.max(1.2, Math.min(6, run.vnow)); } }
  // progreso sobre la ruta
  const L = run.L;
  let o = run.acquired ? project(L, ll, run.s - 150, run.s + 500) : project(L, ll, -1, Math.min(L.len - 200, 400));
  if (o.d > 50) { const g = project(L, ll); if (g.d < 30) o = g; }
  if (!run.acquired && o.d > 50 && !run.r.gen) { const g = project(L, ll); if (g.d < 50) o = g; }
  run.dRoute = o.d;
  if (o.d <= 50) { if (!run.acquired) { run.acquired = true; log(`En la ruta (km ${fmtKm(o.s)})`); } if (o.s > run.s || run.s - o.s > 80) run.s = o.s; }
  if (document.hidden) tick();
}
function tick() {
  if (!run || run.ended) return;
  const now = Date.now(), dt = (now - run.wall) / 1000 * SIMK; run.wall = now;
  if (!run.paused && run.fix) { run.t += dt; step(dt); }
  if (!run.counted && !SIM && run.dist >= FREE_M) { run.counted = true; const k = run.key; if (!owns(run.city) && !pay.tried.includes(k)) { pay.tried.push(k); paySave(); log(`Ruta de prueba gratis gastada (${pay.tried.length} de ${FREE})`); } }
  if (!SIM && run.track.length > 1 && now - (run.savedAt || 0) > 15000) { run.savedAt = now; try { localStorage.setItem('zancada.live', JSON.stringify({ nombre: run.r.nombre, mode: st.mode, m: Math.round(run.dist), s: Math.round(run.t), at: now, track: run.track })); } catch (e) {} }
  if (run.lastFixAt && now - run.lastFixAt > 15000 && !SIM) gpsLine('Sin datos del GPS desde hace ' + Math.round((now - run.lastFixAt) / 1000) + ' s', true);
  ui();
}
function inQuiet() { return D.quiet.some(z => (run.r.gen || z.route_id.includes(run.r.id)) && hav([z.lon, z.lat], run.ll) <= z.radius_m); }
function allowed(p) { if (!p.audio || !p.audio[st.lang]) return false; if (st.dens === 'menos') return (p.pop || 5) >= 7; return true; }
function step(dt) {
  const lang = T[st.lang]; if (!run.ll) return;
  // fuera de ruta
  if (run.acquired && run.dRoute > P.offDist) { run.offT += dt; if (!run.isOff && run.offT >= P.offHold) { run.isOff = true; say(lang.off, true); log(`FUERA DE RUTA a ${Math.round(run.dRoute)} m`); if (run.playing) PL.pause(); } }
  else { if (run.isOff) { run.isOff = false; say(lang.back); log('DE VUELTA en la ruta'); if (run.playing) PL.play().catch(() => {}); } run.offT = 0; }
  if (!run.acquired) return;
  // giros
  for (const tn of run.L.turns) {
    if (tn.done) continue;
    if (run.s > tn.s) { tn.done = true; continue; }
    if (tn.s - run.s <= P.turnAhead && !run.isOff) { tn.done = true; log(`GIRO ${tn.dir === 'L' ? 'izquierda' : 'derecha'}`); if (st.turns === 'si') say(`${lang.in}, ${tn.dir === 'L' ? lang.turnL : lang.turnR}`); else { const b = $('#banner'); b.textContent = tn.dir === 'L' ? '← Gira a la izquierda' : 'Gira a la derecha →'; b.className = 'banner on'; clearTimeout(say.t); say.t = setTimeout(() => b.className = 'banner', 5000); } }
  }
  // km
  const k = Math.floor(run.dist / 1000); if (k > run.kmDone) { run.kmDone = k; run.kmPending = k; }
  if (run.kmPending && !run.playing && run.t - run.lastEnd >= P.gap) { say(`${lang.km(run.kmPending)}. ${lang.pace} ${fmtP(run.t, run.dist).replace(':', ' ')}`); log(`KM ${run.kmPending} · ritmo ${fmtP(run.t, run.dist)}`); run.kmPending = 0; }
  // disparos de narración
  if (st.sound === 'narr' && !run.isOff) {
    for (const p of run.pois) {
      if (run.fired.has(p.id) || !allowed(p)) continue;
      const d = hav(run.ll, p.tp);
      const base = p.big ? Math.min(p.radio, P.maxR) : Math.max(Math.min(p.radio || 40, P.maxR), p.dRoute + 20);
      const r = Math.max(P.minR, Math.min(P.maxR, base + run.speed * P.lead));
      const inWin = Math.abs(p.s - run.s) <= P.win, dirOk = d <= P.close || run.s < 30 || adiff(brg(run.ll, p.tp), run.h) <= P.maxBrg;
      if (inWin && d <= r && dirOk) { run.fired.add(p.id); run.queue.push({ p, t: run.t }); log(`COLA ${p.nombre} a ${Math.round(d)} m`); if (run.queue.length > P.qmax) { const x = run.queue.pop(); log(`DESCARTE ${x.p.nombre}`); } }
      else if (run.s - p.s > 120) { run.fired.add(p.id); log(`PERDIDO ${p.nombre}`); }
    }
    run.queue = run.queue.filter(q => { const ok = run.t - q.t <= P.ttl && hav(run.ll, q.p.tp) <= P.qdist; if (!ok) log(`CADUCA ${q.p.nombre}`); return ok; });
    if (!run.playing && run.queue.length && run.t - run.lastEnd >= P.gap) { if (inQuiet()) { if (!run.qlog) { log('ZONA DE SILENCIO: el audio espera'); run.qlog = true; } } else { run.qlog = false; play(run.queue.shift().p); } }
  }
  // llegada
  const end = run.L.pts[run.L.pts.length - 1].ll;
  if (!run.playing && run.s >= run.L.len - 60 && run.dist > 0.6 * run.L.len && hav(run.ll, end) < 50) finish(true);
}
function sideOf(p) { const d = hav(run.ll, p.ll); if (d < 10) return 'del'; const rel = ((brg(run.ll, p.ll) - run.h + 540) % 360) - 180; if (Math.abs(rel) <= 30) return 'del'; return rel > 0 ? 'der' : 'izq'; }
function pick(p) {
  const A = p.audio[st.lang]; let ver = 'larga';
  if (st.dens === 'todo') ver = 'larga'; else if (st.dens === 'menos' || run.queue.length) ver = 'corta';
  else { const nxt = run.pois.filter(q => !run.fired.has(q.id) && q.s > run.s && allowed(q)).sort((a, b) => a.s - b.s)[0]; if (nxt) { const meters = nxt.s - run.s - (Math.min(nxt.radio, P.maxR) + run.speed * P.lead); const lg = A.larga && (A.larga.fijo || A.larga.del); if (lg && lg.s + P.gap > meters / Math.max(run.speed, 1.2)) ver = 'corta'; } }
  const V = A[ver] || A.larga || A.corta, side = sideOf(p), x = V.fijo || V[side] || V.del || Object.values(V)[0];
  return { ver, side: V.fijo ? 'fijo' : side, x };
}
function play(p) {
  const { ver, side, x } = pick(p), L = T[st.lang];
  run.playing = { p, ver, side, x, t: run.t }; run.heard.push({ p, ver, side, x });
  log(`SUENA ${p.nombre} · ${ver} · ${side} · ${Math.round(x.s)} s`);
  $('#now').innerHTML = `<span class="side">${side === 'izq' ? 'A tu ' + L.left : side === 'der' ? 'A tu ' + L.right : side === 'del' ? L.ahead : ''}</span><h3>${esc(p.nombre)}</h3><p>${esc(x.t)}</p>`;
  const el = document.getElementById('pin-' + p.id); if (el) el.classList.add('heard');
  PL.onended = () => end(); PL.onerror = null;
  if (PL._u) { URL.revokeObjectURL(PL._u); PL._u = null; }
  const fallback = why => { log(why + ': se muestra el texto'); clearTimeout(run.fb); run.fb = setTimeout(end, Math.min(12000, x.s * 1000)); };
  if (blobs[x.f]) { PL._u = URL.createObjectURL(blobs[x.f]); PL.src = PL._u; } else PL.src = audioUrl(x.f);
  PL.onerror = () => fallback('Audio no disponible');
  PL.play().catch(() => fallback('El navegador bloqueó el audio'));
}
function end() { if (!run || !run.playing) return; clearTimeout(run.fb); log(`FIN ${run.playing.p.nombre}`); run.playing = null; run.lastEnd = run.t; }
$('#bPause').onclick = () => { if (!run) return; run.paused = !run.paused; $('#bPause').textContent = run.paused ? 'Seguir' : 'Pausa'; log(run.paused ? 'PAUSA' : 'SIGUE'); if (run.playing) { run.paused ? PL.pause() : PL.play().catch(() => {}); } };
$('#bRep').onclick = () => { if (!run) return; const h = run.heard[run.heard.length - 1]; if (!h) return; PL.onended = null; PL.pause(); run.playing = null; run.heard.pop(); play(h.p); };
$('#bSkip').onclick = () => { if (run && run.playing) { PL.onended = null; PL.pause(); log('SALTADO'); end(); } };
$('#bCenter').onclick = () => { if (map) { follow = true; if (run && run.ll) map.setView([run.ll[1], run.ll[0]], Math.max(map.getZoom(), 16)); } };
$('#bEnd').onclick = () => { $('#dlgTxt').textContent = '¿Terminar la salida?'; $('#dlg').hidden = false; };
$('#dlgNo').onclick = () => { $('#dlg').hidden = true; };
$('#dlgYes').onclick = () => { $('#dlg').hidden = true; finish(false); };

function alertBox(t) { $('#dlgTxt').textContent = t; $('#dlg').hidden = false; $('#dlgYes').hidden = true; $('#dlgNo').textContent = 'Vale'; $('#dlgNo').onclick = () => { $('#dlg').hidden = true; $('#dlgYes').hidden = false; $('#dlgNo').textContent = 'Seguir corriendo'; $('#dlgNo').onclick = () => { $('#dlg').hidden = true; }; }; }
function finish(done) {
  if (!run || run.ended) return; run.ended = true; clearInterval(run.tick); Geo.stop();
  PL.onended = null; PL.pause(); hush(); liveClear();
  if (done) say(T[st.lang].end);
  try { wake && wake.release(); } catch (e) {} wake = null;
  $('#sumTitle').textContent = done ? 'Salida completada' : 'Salida terminada';
  $('#rT').textContent = fmtT(run.t); $('#rD').textContent = fmtKm(run.dist); $('#rP').textContent = fmtP(run.t, run.dist);
  $('#heard').innerHTML = run.r.pois.map(p => { const h = run.heard.find(x => x.p.id === p.id); if (h) return `<li><b>${esc(p.nombre)}</b><small>Escuchado · versión ${h.ver}</small><details><summary>Texto</summary><p>${esc(h.x.t)}</p></details></li>`; return `<li class="no"><b>${esc(p.nombre)}</b><small>${p.audio ? (st.sound === 'music' ? 'Modo música' : 'No escuchado') : 'Sin narración todavía'}</small></li>`; }).join('');
  if (!SIM) try { const H = JSON.parse(localStorage.getItem('zancada.hist') || '[]'); H.unshift({ fecha: new Date().toISOString(), ruta: run.r.nombre, m: Math.round(run.dist), s: Math.round(run.t) }); localStorage.setItem('zancada.hist', JSON.stringify(H.slice(0, 30))); } catch (e) {}
  show(4); drawSummary();
}
function gpx(R0 = { nombre: run.r.nombre, mode: st.mode, track: run.track }) {
  const n = esc(R0.nombre);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Rutopolis" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${n}</name><desc>Ruta generada por Rutopolis con datos de © OpenStreetMap contributors (ODbL)</desc><copyright author="OpenStreetMap contributors"><license>https://opendatacommons.org/licenses/odbl/</license></copyright></metadata>\n<trk><name>${n}</name><type>${R0.mode === 'correr' ? 'running' : 'walking'}</type><trkseg>\n` +
    R0.track.map(p => `<trkpt lat="${p[1].toFixed(6)}" lon="${p[0].toFixed(6)}"><time>${new Date(p[2]).toISOString()}</time></trkpt>`).join('\n') + `\n</trkseg></trk></gpx>\n`;
}
async function saveGpx(text) {
  const d = new Date(), name = `rutopolis-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.gpx`;
  if (NATIVE) {
    try {
      const FS = window.Capacitor.registerPlugin('Filesystem'), SH = window.Capacitor.registerPlugin('Share');
      const w = await FS.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
      await SH.share({ title: 'Salida Rutopolis (GPX)', files: [w.uri], dialogTitle: 'Guardar o compartir el GPX' });
    } catch (e) { if (!/cancel/i.test(e.message || '')) alertBox('No se pudo compartir el GPX: ' + (e.message || e)); }
    return;
  }
  const b = new Blob([text], { type: 'application/gpx+xml' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
$('#bGpx').onclick = () => { if (run) saveGpx(gpx()); };
$('#bAgain').onclick = () => { run = null; show(1); };

// ---------------------------------------------------------------- mapa (calles propias; fondo OSM opcional)
let follow = true;
function streetLayers(bounds) {
  const b = bounds.pad(0.25), S = b.getSouth(), N = b.getNorth(), W = b.getWest(), E = b.getEast(), major = [], minor = [], green = [];
  for (const e of G.E) {
    const la1 = G.lat[e[0]], lo1 = G.lon[e[0]], la2 = G.lat[e[1]], lo2 = G.lon[e[1]];
    if ((la1 < S && la2 < S) || (la1 > N && la2 > N) || (lo1 < W && lo2 < W) || (lo1 > E && lo2 > E)) continue;
    const pts = [[la1, lo1]]; for (let i = 4; i < e.length; i += 2) pts.push([e[i] / 1e5, e[i + 1] / 1e5]); pts.push([la2, lo2]);
    const c = e[3]; (c === 2 || c === 3 || c === 12 ? major : (c === 6 || c === 7 || c === 8 || c === 10 || c === 11) ? green : minor).push(pts);
  }
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  return [L.polyline(green, { color: dark ? '#2f5532' : '#9fcf92', weight: 2, interactive: false }), L.polyline(minor, { color: dark ? '#3a4048' : '#c9ccc4', weight: 3, interactive: false }), L.polyline(major, { color: dark ? '#4b525c' : '#b3b7ad', weight: 5, interactive: false })];
}
let meMk = null, trailL = null;
function drawMap() {
  if (map) { map.remove(); map = null; }
  const r = run.r, lines = [r.line].concat(r.atajo ? [r.atajo] : []);
  map = L.map('map', { zoomControl: false, attributionControl: true, preferCanvas: true });
  map.attributionControl.setPrefix(false).addAttribution('© OpenStreetMap contributors · Overture Maps');
  const bounds = L.latLngBounds(lines.flat().map(p => [p[1], p[0]]));
  streetLayers(bounds).forEach(l => l.addTo(map));
  if (r.atajo) L.polyline(r.atajo.map(p => [p[1], p[0]]), { color: '#888', weight: 3, dashArray: '6 6' }).addTo(map);
  L.polyline(run.L.pts.map(p => [p.ll[1], p.ll[0]]), { color: '#1f9bd1', weight: 6, opacity: .9 }).addTo(map);
  trailL = L.polyline([], { color: '#13805a', weight: 4 }).addTo(map);
  r.pois.forEach((p, i) => L.marker([p.ll[1], p.ll[0]], { icon: L.divIcon({ className: '', html: `<div class="pin${p.audio ? '' : ' mute'}" id="pin-${esc(p.id)}">${i + 1}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }), title: p.nombre }).addTo(map));
  const s0 = run.L.pts[0].ll; L.circleMarker([s0[1], s0[0]], { radius: 7, color: '#fff', weight: 2, fillColor: '#14151a', fillOpacity: 1 }).bindTooltip('Salida').addTo(map);
  meMk = L.marker([s0[1], s0[0]], { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000, opacity: 0 }).addTo(map);
  map.fitBounds(bounds, { padding: [20, 20] });
  follow = true; map.on('dragstart', () => { follow = false; });
  setTimeout(() => map.invalidateSize(), 100);
}
function moveMe(ll) { if (!meMk) return; meMk.setLatLng([ll[1], ll[0]]).setOpacity(1); if (follow && map) map.setView([ll[1], ll[0]], Math.max(map.getZoom(), 16), { animate: false }); }
function trail(ll) { if (trailL) trailL.addLatLng([ll[1], ll[0]]); }
function drawSummary() {
  const m2 = L.map('map2', { zoomControl: false, attributionControl: true, preferCanvas: true, dragging: true });
  m2.attributionControl.setPrefix(false).addAttribution('© OpenStreetMap contributors · Overture Maps');
  const pts = run.track.map(p => [p[1], p[0]]), rl = run.L.pts.map(p => [p.ll[1], p.ll[0]]);
  const b = L.latLngBounds(rl.concat(pts)); streetLayers(b).forEach(l => l.addTo(m2));
  L.polyline(rl, { color: '#1f9bd1', weight: 4, opacity: .5 }).addTo(m2); if (pts.length) L.polyline(pts, { color: '#13805a', weight: 4 }).addTo(m2);
  m2.fitBounds(b, { padding: [16, 16] }); setTimeout(() => m2.invalidateSize(), 100);
  $('#bAgain').onclick = () => { m2.remove(); run = null; show(1); };
}
function ui() {
  if (!run) return;
  $('#stT').textContent = fmtT(run.t); $('#stD').textContent = fmtKm(run.dist);
  $('#stP').textContent = run.vnow > 0.5 ? fmtT(1000 / run.vnow) : '–'; $('#stA').textContent = fmtP(run.t, run.dist);
}

// ---------------------------------------------------------------- recuperar una salida que se cortó (app cerrada por el sistema o sin batería)
function liveClear() { try { localStorage.removeItem('zancada.live'); } catch (e) {} }
function recover() {
  let x = null; try { x = JSON.parse(localStorage.getItem('zancada.live') || 'null'); } catch (e) {}
  if (!x || !x.track || x.track.length < 2) return liveClear();
  if (Date.now() - x.at > 48 * 3600e3) return liveClear();
  $('#dlgTxt').textContent = `Tu última salida («${x.nombre}», ${fmtKm(x.m)} km en ${fmtT(x.s)}) se cortó antes de terminar. ¿Quieres guardar el GPX?`;
  $('#dlg').hidden = false; $('#dlgYes').textContent = 'Guardar GPX'; $('#dlgNo').textContent = 'Descartar';
  const reset = () => { $('#dlg').hidden = true; $('#dlgYes').textContent = 'Terminar'; $('#dlgNo').textContent = 'Seguir corriendo'; $('#dlgNo').onclick = () => { $('#dlg').hidden = true; }; $('#dlgYes').onclick = () => { $('#dlg').hidden = true; finish(false); }; };
  $('#dlgNo').onclick = () => { liveClear(); reset(); };
  $('#dlgYes').onclick = async () => { reset(); await saveGpx(gpx(x)); try { const H = JSON.parse(localStorage.getItem('zancada.hist') || '[]'); H.unshift({ fecha: new Date(x.at).toISOString(), ruta: x.nombre, m: x.m, s: x.s }); localStorage.setItem('zancada.hist', JSON.stringify(H.slice(0, 30))); } catch (e) {} liveClear(); };
}
// ---------------------------------------------------------------- botón atrás de Android: nunca cierra una salida en marcha
if (NATIVE) APP.addListener('backButton', () => {
  if (!$('#about').hidden) { $('#about').hidden = true; return; }
  if (!$('#dlg').hidden) { $('#dlgNo').click(); return; }
  const n = $$('.scr').findIndex(s => s.classList.contains('on')) + 1;
  if (n === 2) show(1);
  else if (n === 3) $('#bEnd').click();
  else if (n === 4) $('#bAgain').click();
  else APP.minimizeApp().catch(() => {});
});
// ---------------------------------------------------------------- acerca de, privacidad y créditos
$('#bAbout').onclick = () => { $('#about').hidden = false; $('#about').scrollTop = 0; };
$('#privLink').onclick = e => { e.preventDefault(); const f = $('#privFrame'); if (!f.src) f.src = 'privacidad.html'; f.hidden = !f.hidden; };
$('#aboutClose').onclick = () => { $('#about').hidden = true; };
$('#ver').textContent = VERSION;
$('#bForget').onclick = () => { try { localStorage.removeItem('zancada.hist'); localStorage.removeItem('zancada.st'); liveClear(); } catch (e) {} $('#bForget').textContent = 'Datos borrados'; $('#bForget').disabled = true; };
if (NATIVE) $$('#about a[href^="http"]').forEach(a => a.onclick = e => { e.preventDefault(); window.open(a.href, '_system'); });

// la primera vez, Madrid; al pulsar «Mi posición» la app cambia sola a la ciudad donde estés
function boot() { if (!CITIES.some(c => c.id === st.city && (c.dentro || c.lista || ALL))) st.city = CITIES[0].id; setup(); loadAll(); recover(); ownNote(); storeSync(); }
// lista de ciudades nuevas: la de la app y, si hay red, la de la web (así aparecen ciudades sin publicar otra versión)
const addCities = l => { for (const c of l || []) if (!cityOf(c.id)) CITIES.push(c); };
fetch('ciudades.json').then(r => r.json()).then(addCities).catch(() => {})
  .then(() => NATIVE ? Promise.race([fetch(AUDIO_REMOTE + 'ciudades.json', { cache: 'no-cache' }).then(r => r.json()).then(addCities), new Promise(r => setTimeout(r, 3000))]).catch(() => {}) : 0)
  .finally(boot);
if ('serviceWorker' in navigator && !SIM && !NATIVE) navigator.serviceWorker.register('sw.js').catch(() => {});
}
