// Rutopolis · motor de rutas a medida en el móvil (port de tech-gps/zancada_geo/router.py + street.py).
// Todo se calcula en el dispositivo: la ubicación no sale del móvil.
(function (G) {
'use strict';
const ER = 6371000, rad = x => x * Math.PI / 180;
function hav(la1, lo1, la2, lo2) { const a = Math.sin(rad(la2 - la1) / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(rad(lo2 - lo1) / 2) ** 2; return 2 * ER * Math.asin(Math.sqrt(a)); }
function Proj(lat0, lon0) { const kx = Math.cos(rad(lat0)) * Math.PI / 180 * ER, ky = Math.PI / 180 * ER; return { xy: (la, lo) => [(lo - lon0) * kx, (la - lat0) * ky], ll: (x, y) => [lat0 + y / ky, lon0 + x / kx] }; }

// ---------------------------------------------------------------- red de calles
class Graph {
  constructor(J) {
    const n = J.n.length / 2; this.n = n;
    this.lat = new Float64Array(n); this.lon = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.lat[i] = J.n[2 * i] / 1e5; this.lon[i] = J.n[2 * i + 1] / 1e5; }
    const E = J.e; this.E = E; this.ple = J.ple;
    const deg = new Int32Array(n + 1);
    for (const e of E) { deg[e[0] + 1]++; deg[e[1] + 1]++; }
    for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
    this.off = deg; const m = deg[n];
    this.to = new Int32Array(m); this.len = new Float32Array(m); this.cost = new Float64Array(m); this.eid = new Int32Array(m);
    const fill = deg.slice(0, n);
    E.forEach((e, k) => {
      const c = e[2] * (J.fac[e[3]] || 1);
      let p = fill[e[0]]++; this.to[p] = e[1]; this.len[p] = e[2]; this.cost[p] = c; this.eid[p] = k;
      p = fill[e[1]]++; this.to[p] = e[0]; this.len[p] = e[2]; this.cost[p] = c; this.eid[p] = -k - 1;
    });
    this.grid = new Map();
    for (let i = 0; i < n; i++) { const k = Math.round(this.lat[i] * 500) + ':' + Math.round(this.lon[i] * 500); let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(i); }
    this.cache = new Map();
  }
  snap(la, lo) {
    const a = Math.round(la * 500), b = Math.round(lo * 500); let best = -1, bd = 1e18;
    for (let r = 0; r < 8; r++) {
      for (let i = a - r; i <= a + r; i++) for (let j = b - r; j <= b + r; j++) {
        if (Math.abs(i - a) !== r && Math.abs(j - b) !== r) continue;
        const L = this.grid.get(i + ':' + j); if (!L) continue;
        for (const u of L) { const d = hav(la, lo, this.lat[u], this.lon[u]); if (d < bd) { bd = d; best = u; } }
      }
      if (best >= 0 && r >= 1) break;
    }
    return best;
  }
  tree(src) {
    let t = this.cache.get(src); if (t) return t;
    const n = this.n, dist = new Float64Array(n).fill(Infinity), ln = new Float64Array(n), prev = new Int32Array(n).fill(-1);
    dist[src] = 0; const H = [[0, src]];
    const push = x => { H.push(x); let i = H.length - 1; while (i) { const p = (i - 1) >> 1; if (H[p][0] <= H[i][0]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } };
    const pop = () => { const top = H[0], last = H.pop(); if (H.length) { H[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < H.length && H[l][0] < H[m][0]) m = l; if (r < H.length && H[r][0] < H[m][0]) m = r; if (m === i) break; [H[m], H[i]] = [H[i], H[m]]; i = m; } } return top; };
    while (H.length) {
      const [d, u] = pop(); if (d > dist[u]) continue; if (d > 16000) break;
      for (let p = this.off[u]; p < this.off[u + 1]; p++) { const v = this.to[p], nd = d + this.cost[p]; if (nd < dist[v]) { dist[v] = nd; prev[v] = p; ln[v] = ln[u] + this.len[p]; push([nd, v]); } }
    }
    t = { dist, ln, prev };
    if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(src, t); return t;
  }
  edgePts(p) { // puntos (lat,lon) del arco p en el sentido de la marcha, sin el primero
    const k = this.eid[p], e = this.E[k >= 0 ? k : -k - 1];
    let a = e[0], b = e[1]; const mid = []; for (let i = 4; i < e.length; i += 2) mid.push([e[i] / 1e5, e[i + 1] / 1e5]);
    if (k < 0) { mid.reverse(); [a, b] = [b, a]; }
    mid.push([this.lat[b], this.lon[b]]); return { pts: mid, cls: e[3] };
  }
  matrix(pts) {
    const nodes = pts.map(p => this.snap(p[0], p[1]));
    return nodes.map(a => { const t = this.tree(a); return nodes.map(b => isFinite(t.dist[b]) ? t.ln[b] : 1e7); });
  }
  route(wps) {
    const nodes = wps.map(p => this.snap(p[0], p[1]));
    const pts = [[this.lat[nodes[0]], this.lon[nodes[0]]]]; let L = 0, pl = 0;
    for (let i = 0; i + 1 < nodes.length; i++) {
      const a = nodes[i], b = nodes[i + 1]; if (a === b) continue;
      const t = this.tree(a);
      if (!isFinite(t.dist[b])) { pts.push([this.lat[b], this.lon[b]]); L += hav(this.lat[a], this.lon[a], this.lat[b], this.lon[b]); continue; }
      const arcs = []; let u = b; while (u !== a) { const p = t.prev[u]; arcs.push(p); const k = this.eid[p], e = this.E[k >= 0 ? k : -k - 1]; u = k >= 0 ? e[0] : e[1]; }
      arcs.reverse();
      for (const p of arcs) { const { pts: q, cls } = this.edgePts(p); if (this.ple[cls]) pl += this.len[p]; for (const x of q) pts.push(x); }
      L += t.ln[b];
    }
    return { points: pts, length: L, pleasant: pl };
  }
}

// ---------------------------------------------------------------- planificador
const PRM = { maxCand: 35, spRun: 250, spWalk: 80, maxJac: 0.5, maxOver: 0.6, seeds: 16, iters: 8, runnerBonus: 0.3 };
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

class Planner {
  constructor(graph, places, zones) { this.b = graph; this.places = places.map(p => ({ id: p[0], lat: p[1], lon: p[2], score: p[3], radius: p[4] })); this.zones = zones || []; }
  propose(req) {
    const D = req.distance; req.shape = req.shape || 'circular'; req.tol = req.tol || 0.05; req.visited = new Set(req.visited || []);
    const cands = this.candidates(req, D);
    const pts = [req.start].concat(cands.map(c => [c.lat, c.lon]));
    const M = cands.length ? this.b.matrix(pts) : [[0]];
    const R = rng(42), tours = [];
    for (let k = 0; k < PRM.seeds; k++) { const th = 2 * Math.PI * k / PRM.seeds + (R() * 0.4 - 0.2); const t = this.buildTour(req, cands, M, D, th); if (t) tours.push(t); }
    let props = []; const seen = new Set();
    const ok = pr => pr && pr.places.length && this.diverse(pr, props);
    for (const t of tours) { const key = t.slice().sort().join(','); if (seen.has(key)) continue; seen.add(key); const pr = this.realize(req, cands, t, D); if (ok(pr)) props.push(pr); if (props.length >= 6) break; }
    if (props.length < 2) {
      const s = [PRM.maxJac, PRM.maxOver]; PRM.maxJac = 0.75; PRM.maxOver = 0.85;
      for (const t of tours) { const pr = this.realize(req, cands, t, D); if (ok(pr)) props.push(pr); if (props.length >= 3) break; }
      [PRM.maxJac, PRM.maxOver] = s;
    }
    for (let s = 0; props.length < 2 && s < 6; s++) { req.seed = s; const pr = this.realize(req, cands, [], D); if (pr && this.diverse(pr, props)) props.push(pr); }
    const bonus = PRM.runnerBonus * (req.mode === 'correr' ? 1 : 0.5);
    props.sort((a, b) => (b.score * (1 + bonus * b.runner) - a.score * (1 + bonus * a.runner)) || (b.ppk - a.ppk));
    return props.slice(0, req.n || 3);
  }
  candidates(req, D) {
    const reach = D / 2 * (req.shape === 'circular' ? 0.9 : 1), out = [];
    for (const p of this.places) { if (req.visited.has(p.id)) continue; const d = hav(req.start[0], req.start[1], p.lat, p.lon); if (d <= reach) out.push([p.score / (1 + d / D), p]); }
    out.sort((a, b) => b[0] - a[0]); return out.slice(0, PRM.maxCand).map(x => x[1]);
  }
  tourLen(M, t, shape) { let s = 0, prev = 0; for (const i of t) { s += M[prev][i + 1]; prev = i + 1; } if (shape === 'ida_vuelta') return 2 * s; return s + M[prev][0]; }
  buildTour(req, cands, M, D, th) {
    if (!cands.length) return null;
    const P = Proj(req.start[0], req.start[1]); let best = -1, bv = -1;
    cands.forEach((c, i) => {
      const [x, y] = P.xy(c.lat, c.lon), dd = Math.abs(((Math.atan2(y, x) - th + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI), far = M[0][i + 1];
      const [lo, hi] = req.shape === 'circular' ? [0.15 * D, 0.45 * D] : [0.2 * D, 0.5 * D];
      if (dd <= Math.PI / 3 && far >= lo && far <= hi) { const v = c.score * (1 - dd / Math.PI); if (v > bv) { bv = v; best = i; } }
    });
    if (best < 0) return null;
    let tour = [best]; const budget = D * (req.shape === 'circular' ? 0.92 : 0.95), gap = req.mode === 'correr' ? PRM.spRun : PRM.spWalk;
    for (;;) {
      let bo = null, bs = -1; const cur = this.tourLen(M, tour, req.shape);
      cands.forEach((c, i) => {
        if (tour.includes(i) || !tour.every(j => M[i + 1][j + 1] >= gap)) return;
        for (let pos = 0; pos <= tour.length; pos++) { const t2 = tour.slice(0, pos).concat([i], tour.slice(pos)); const L = this.tourLen(M, t2, req.shape); if (L <= budget) { const s = c.score / (1 + Math.max(L - cur, 0) / 100); if (s > bs) { bs = s; bo = t2; } } }
      });
      if (!bo) break; tour = this.twoOpt(bo, M, req.shape);
    }
    return tour;
  }
  twoOpt(t, M, shape) {
    if (shape !== 'circular') return t.slice().sort((a, b) => M[0][a + 1] - M[0][b + 1]);
    let imp = true; while (imp) { imp = false; for (let a = 0; a < t.length - 1; a++) for (let b = a + 1; b < t.length; b++) { const t2 = t.slice(0, a).concat(t.slice(a, b + 1).reverse(), t.slice(b + 1)); if (this.tourLen(M, t2, shape) + 1e-6 < this.tourLen(M, t, shape)) { t = t2; imp = true; } } }
    return t;
  }
  waypoints(req, cands, tour, pad) {
    const w = [req.start].concat(tour.map(i => [cands[i].lat, cands[i].lon]));
    if (pad) w.splice(pad.at, 0, pad.p);
    return req.shape === 'circular' ? w.concat([req.start]) : w.concat(w.slice(0, -1).reverse());
  }
  realize(req, cands, tour, D) {
    tour = tour.slice(); let pad = null;
    for (let k = 0; k < PRM.iters; k++) {
      const leg = this.b.route(this.waypoints(req, cands, tour, pad)), dev = (leg.length - D) / D;
      if (Math.abs(dev) <= req.tol) return this.proposal(req, cands, tour, leg, D);
      if (dev > 0 && tour.length) { let w = 0; tour.forEach((t, i) => { if (cands[t].score < cands[tour[w]].score) w = i; }); tour.splice(w, 1); pad = null; }
      else pad = this.padding(req, cands, tour, leg, D, pad);
    }
    return null;
  }
  padding(req, cands, tour, leg, D, pad) {
    const P = Proj(req.start[0], req.start[1]), missing = D - leg.length, prev = pad ? pad.off : 0;
    if (req.shape === 'ida_vuelta' || !tour.length) {
      const base = [req.start].concat(tour.map(i => [cands[i].lat, cands[i].lon]));
      const [fx, fy] = P.xy(...base[base.length - 1]); const r = Math.hypot(fx, fy);
      let ux = 1, uy = 0; if (r > 1) { ux = fx / r; uy = fy / r; } else if (pad && pad.u) { [ux, uy] = pad.u; } else { const a = (req.seed || 0) * 2.1; ux = Math.cos(a); uy = Math.sin(a); }
      const step = req.shape === 'ida_vuelta' ? missing / 2 : missing / Math.PI;
      const off = Math.max(30, prev + step);
      return { at: base.length, p: P.ll(fx + ux * off, fy + uy * off), off, u: [ux, uy] };
    }
    const xy = this.waypoints(req, cands, tour).map(w => P.xy(w[0], w[1]));
    let k = 0, bl = -1; for (let i = 0; i + 1 < xy.length; i++) { const d = Math.hypot(xy[i + 1][0] - xy[i][0], xy[i + 1][1] - xy[i][1]); if (d > bl) { bl = d; k = i; } }
    const [x1, y1] = xy[k], [x2, y2] = xy[k + 1], mx = (x1 + x2) / 2, my = (y1 + y2) / 2, L = Math.hypot(x2 - x1, y2 - y1) || 1;
    let nx = -(y2 - y1) / L, ny = (x2 - x1) / L; const off = Math.max(50, prev + missing / (req.shape === 'circular' ? 2 : 4));
    const a = P.ll(mx + nx * off, my + ny * off), b = P.ll(mx - nx * off, my - ny * off), wa = this.rw(a), wb = this.rw(b);
    let p; if (wa !== wb) p = wa > wb ? a : b; else { if ((mx + nx * off) ** 2 + (my + ny * off) ** 2 < mx * mx + my * my) { nx = -nx; ny = -ny; } p = P.ll(mx + nx * off, my + ny * off); }
    return { at: k + 1, p, off };
  }
  along(poly, r = 60) {
    const out = [];
    for (const p of this.places) { for (let i = 0; i < poly.length; i++) { if (Math.abs(poly[i][0] - p.lat) > 0.001) continue; if (hav(p.lat, p.lon, poly[i][0], poly[i][1]) <= r) { out.push(p); break; } } }
    return out;
  }
  proposal(req, cands, tour, leg, D) {
    const passed = this.along(leg.points), ids = new Set(tour.map(i => cands[i].id));
    // orden de paso por la ruta
    const order = tour.map(i => cands[i]).concat(passed.filter(p => !ids.has(p.id)));
    const score = order.reduce((s, p) => s + p.score, 0), km = leg.length / 1000;
    return { places: order, line: leg.points, m: leg.length, dev: 100 * (leg.length - D) / D, score, ppk: order.length / km, pleasant: leg.pleasant / leg.length, runner: this.rshare(leg.points) };
  }
  rw(p) { let w = 0; for (const z of this.zones) { if (z.p.some(q => hav(p[0], p[1], q[0], q[1]) <= z.r)) w = Math.max(w, z.w); } return w; }
  rshare(poly) { if (!this.zones.length || poly.length < 2) return 0; let t = 0, a = 0; for (let i = 0; i + 1 < poly.length; i += 3) { const j = Math.min(i + 3, poly.length - 1), d = hav(poly[i][0], poly[i][1], poly[j][0], poly[j][1]); t += d; a += d * this.rw([(poly[i][0] + poly[j][0]) / 2, (poly[i][1] + poly[j][1]) / 2]); } return t ? a / t : 0; }
  diverse(pr, props) {
    const A = new Set(pr.places.map(p => p.id)), ea = edges(pr.line);
    for (const q of props) {
      const B = new Set(q.places.map(p => p.id)); let inter = 0; for (const x of A) if (B.has(x)) inter++;
      const uni = new Set([...A, ...B]).size; if (uni && inter / uni > PRM.maxJac) return false;
      const eb = edges(q.line); let c = 0; for (const x of ea) if (eb.has(x)) c++;
      if (c / Math.max(1, Math.min(ea.size, eb.size)) > PRM.maxOver) return false;
    }
    return true;
  }
}
function edges(poly) { const s = new Set(); for (let i = 0; i + 1 < poly.length; i++) { const a = poly[i][0].toFixed(5) + ',' + poly[i][1].toFixed(5), b = poly[i + 1][0].toFixed(5) + ',' + poly[i + 1][1].toFixed(5); s.add(a < b ? a + '|' + b : b + '|' + a); } return s; }

G.ZRouter = { Graph, Planner, hav };
})(typeof window !== 'undefined' ? window : globalThis);
