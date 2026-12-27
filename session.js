// State of the interface: the two surfaces, their spheres and maps, and the registrations between them. The same as that of the Python version, in the browser.
import { zip, readTransform, writeTransform } from './archive.js?v=4002e472';
import { Locator, count, det3, icosphere, unitAll, vertexAreas } from './engine/math.js?v=4002e472';
import { DEFAULTS, register } from './engine/register.js?v=4002e472';
import { carry, places, thin } from './engine/remesh.js?v=4002e472';
import { alignment, areaChange, areaChangeGradient, check, median, orient, patchCorrelation, shapeChange, total } from './engine/surface.js?v=4002e472';
import { Field, moved } from './engine/tasks.js?v=4002e472';
import { isRegions, readMap, readMask, readRegions, readSurface, writeMap, writeRegions, writeSurface } from './io.js?v=4002e472';
import { FORMATS, formats, safe } from './formats.js?v=4002e472';

export const VERSION = '1.0.1';
const ROLES = ['reference', 'moving'], other = r => ROLES[r === 'reference' ? 1 : 0], KNOWN = ['sulc', 'curv', 'thickness', 'area', 'volume', 'myelin'], TRANSFORMS = ['rotation', 'mobius', 'polymobius'], MAPS = ['sulc', 'curv', 'hull_depth', 'wese'];
const TUNABLE = { iterations: [1, 100], ring: [1, 8], smooth: [0.05, 5], sigma_fusion: [0.1, 10], sigma: [0.2, 5], sigma_elastic: [0.05, 10], spin_max: [0.1, 180] };   // settings of the levels and their bounds
const FIELD = ['sigma_fusion', 'sigma', 'sigma_elastic', 'spin_max'], camel = k => k.replace(/_(.)/g, (_, c) => c.toUpperCase()), now = () => Date.now() / 1000, last = a => a[a.length - 1];
const ORIGINAL = 'original_vertices';   // folder of the files on the vertices from before a remeshing
const scaled = X => X.map(x => 100 * x);   // the gradients are per unit of a sphere of radius 100
const growth = (V, F, X) => { const a = vertexAreas(V, F); return vertexAreas(X, F).map((x, i) => Math.log(Math.max(x, 1e-300) / Math.max(a[i], 1e-300))); };
const upper = ({ triangles: x, areas: a }, p) => { const o = Uint32Array.from(x.keys()).sort((i, j) => x[i] - x[j]), all = total(a); let s = 0; for (const i of o) if ((s += a[i]) >= p * all) return x[i]; return x[o.at(-1)]; };
const SPHERES = { conformal: 'conformal sphere', min_distortion: 'sphere with minimal distortion' };

const field = ({ P, sigma, bg, L }) => Object.assign(new Field(P, sigma, bg, L), { sigma });
const mapName = file => {   // lh.sulc, subject.sulc.gii and sulc_lh.txt are all 'sulc'
  const n = file.replace(/(\.(surf|func|shape))?\.gii$|\.txt\.gz$|\.txt$|\.csv$/i, ''), k = n.toLowerCase().split(/[._-]/).find(p => KNOWN.includes(p)); return k || (/^[lr]h\../.test(n) ? n.slice(3) : n);
};
const extension = file => ['.surf.gii', '.gii', '.vtk', '.vtp', '.ply', '.obj'].find(e => file.toLowerCase().endsWith(e)) || '';
const flips = (V, F, own = null) => { let n = 0; for (let f = 0; f < F.length; f += 3) if (det3(V, F[f], F[f + 1], F[f + 2]) <= 0 && (!own || det3(own, F[f], F[f + 1], F[f + 2]) > 0)) n++; return n; };
const radii = V => { let lo = Infinity, hi = 0, s = 0; for (let i = 0; i < V.length; i += 3) { const r = Math.hypot(V[i], V[i + 1], V[i + 2]); lo = Math.min(lo, r); hi = Math.max(hi, r); s += r; } return (hi - lo) / (s / (V.length / 3)); };
const within = (name, x, [lo, hi]) => { x = Number(x); if (!(lo <= x && x <= hi)) throw new Error(`${name}: expected a value between ${lo} and ${hi}`); return x; };
const quantile = (a, q) => { const s = Float64Array.from(a).sort(), k = q * (s.length - 1), i = Math.floor(k); return s[i] + (k - i) * (s[Math.min(i + 1, s.length - 1)] - s[i]); };

function sides(V) {   // axis from left to right: that of the mirror symmetry if the surface has a clear one (both hemispheres), x otherwise
  const n = V.length / 3, lo = [0, 1, 2].map(k => { let m = Infinity; for (let i = k; i < V.length; i += 3) m = Math.min(m, V[i]); return m; }), hi = [0, 1, 2].map(k => { let m = -Infinity; for (let i = k; i < V.length; i += 3) m = Math.max(m, V[i]); return m; }), size = Math.max(...hi.map((h, k) => h - lo[k])), N = 24, cs = size / N * 1.0001, c = (x, k) => Math.max(0, Math.min(N - 1, Math.floor((x - lo[k]) / cs))), cells = Array.from({ length: N ** 3 }, () => []);
  for (let i = 0; i < n; i++) cells[(c(V[3 * i], 0) * N + c(V[3 * i + 1], 1)) * N + c(V[3 * i + 2], 2)].push(i);
  const nearest = p => { const o = p.map(c); let best = Infinity; for (let r = 0; r < N && best > ((r - 1) * cs) ** 2 * (r > 0); r++) for (let i = Math.max(0, o[0] - r); i <= Math.min(N - 1, o[0] + r); i++) for (let j = Math.max(0, o[1] - r); j <= Math.min(N - 1, o[1] + r); j++) { const edge = Math.abs(i - o[0]) === r || Math.abs(j - o[1]) === r; for (let k = Math.max(0, o[2] - r); k <= Math.min(N - 1, o[2] + r); k++) if (edge || Math.abs(k - o[2]) === r) for (const q of cells[(i * N + j) * N + k]) best = Math.min(best, (V[3 * q] - p[0]) ** 2 + (V[3 * q + 1] - p[1]) ** 2 + (V[3 * q + 2] - p[2]) ** 2); } return Math.sqrt(best); };
  const step = Math.max(1, Math.floor(n / 3000)), e = [0, 1, 2].map(a => { let s = 0, m = 0; for (let i = 0; i < n; i += step, m++) s += nearest([0, 1, 2].map(k => (k === a ? lo[k] + hi[k] - V[3 * i + k] : V[3 * i + k]))); return s / m; }), [a, b] = [0, 1, 2].sort((p, q) => e[p] - e[q]);
  return e[a] < 0.6 * e[b] && e[b] > 0.01 * size ? 'xyz'[a] : 'x';
}

class Subject {
  static ids = 0;
  constructor(name, { V, F }, ext) {
    Object.assign(this, { name, V, F, n: V.length / 3, ext, sphere: null, id: Subject.ids++, radius: 100, maps: {}, labels: null, mask: null, legend: {}, table: null, report: {}, frame: [1, 0, 0, 0, 1, 0, 0, 0, 1], sides: sides(V), thin: thin(V, F), original: null });   // original: before a remeshing
    this.source = { surface: null, sphere: null, maps: {}, labels: null, mask: null, remesh: null };   // ['file', name, true], ['surface', map of the file] or ['computed', function, options]; maps carried from the original triangles end with true; remesh: the number of vertices asked for
    this.before = {};   // what the spherification has replaced
  }
  get locator() { return this._locator ||= new Locator(this.sphere, this.F); }
  setSphere(V, origin) {
    this.sphere = unitAll(V); this._locator = null; this.frame = alignment(this.sphere, this.V, vertexAreas(this.V, this.F));
    this.report = { origin, method: null, shape: median(shapeChange(this.V, this.F, this.sphere)), flips: flips(this.sphere, this.F), distortion: median(areaChange(this.V, this.F, this.sphere).map(Math.abs)) };
  }
  setMask(v, source) {   // 1 for the vertices used by the registration and the scores
    const m = v && Uint8Array.from(v, x => (x ? 1 : 0)), a = vertexAreas(this.V, this.F); this.kept = m && a.reduce((s, x, i) => s + x * m[i], 0) / total(a); this.mask = m; this.source.mask = m && source;
  }
  keep(n) { if (!(n in this.before)) { const { sphere, _locator, frame, report, radius } = this; this.before[n] = n === 'sphere' ? { sphere, _locator, frame, report, radius, from: this.source.sphere } : [this.maps[n], this.source.maps[n]]; } }
  restore() {
    for (const [n, x] of Object.entries(this.before)) if (n === 'sphere') { const { from, ...rest } = x; this.source.sphere = from; Object.assign(this, rest); } else [this.maps, this.source.maps].forEach((there, k) => { delete there[n]; if (x[k]) there[n] = x[k]; });
    this.before = {};
  }
  remeshed({ V, F, place, distance }, vertices) {   // the same with other triangles; its maps and regions are carried over, except those computed here
    const s = new Subject(this.name, { V, F }, this.ext), { surface, sphere, maps, labels } = this.source; Object.assign(s, { radius: this.radius, original: this, place, distance, legend: this.legend, table: this.table });
    for (const n of Object.keys(this.maps)) { const [v, m] = this.before[n] || [this.maps[n], maps[n]]; if (v && m[0] !== 'computed') { s.maps[n] = s.carried(v); s.source.maps[n] = [...m, true]; } }
    if (this.labels) { s.labels = s.carried(this.labels, true); s.source.labels = [...labels, true]; } if (this.mask) s.setMask(s.carried(this.mask, true), this.source.mask); Object.assign(s.source, { surface, remesh: vertices }); if (sphere?.[0] === 'surface') { s.setSphere(V, 'loaded'); s.source.sphere = sphere; } return s;
  }
  carried(v, labels = false) { return labels ? vote(this.place, v) : carry(v, this.place); }
  originalSphere() { if (this._of !== this.sphere) { const o = this.original; this._of = this.sphere; this._original = unitAll(carry(this.sphere, places(o.V, o.F, this.V, this.F), 3)); } return this._original; }   // the original vertices on the sphere of the new triangles
  state() {
    return { thin: this.thin, original: this.original && { vertices: this.original.n, distance: this.distance }, id: this.id, name: this.name, folder: '', vertices: this.n, triangles: this.F.length / 3, sphere: !!this.sphere, radius: this.radius, report: this.report, frame: this.frame, sides: this.sides, formats: formats(this.ext), files: [], maps: Object.keys(this.maps), made: Object.keys(this.before),
      computed: Object.keys(this.source.maps).filter(n => this.source.maps[n][0] === 'computed'), labels: !!this.labels, legend: this.legend, mask: this.mask && { kept: this.kept, from: this.source.mask } };
  }
}

// Positions on a sphere: triangle and weights of each point
function locate(L, Y) { const n = Y.length / 3, f = new Int32Array(n), w = new Float64Array(3 * n); for (let i = 0; i < n; i++) { const x = Y[3 * i], y = Y[3 * i + 1], z = Y[3 * i + 2]; f[i] = L.find(x, y, z, i ? f[i - 1] : -1); w.set(L.bary(f[i], x, y, z), 3 * i); } return { F: L.F, f, w }; }
function interpolate({ F, f, w }, D, c = 1) { const out = new Float64Array(f.length * c); for (let i = 0; i < f.length; i++) for (let e = 0; e < 3; e++) for (let k = 0, a = c * F[3 * f[i] + e]; k < c; k++) out[c * i + k] += w[3 * i + e] * D[a + k]; return out; }
function vote({ F, f, w }, D) { return Int32Array.from(f, (t, i) => { const v = [0, 1, 2].map(e => D[F[3 * t + e]]), s = v.map(a => v.reduce((q, b, e) => q + (a === b ? w[3 * i + e] : 0), 0)); return v[s.indexOf(Math.max(...s))]; }); }
function correlation(w, a, b) { let W = 0, p = 0, q = 0, aa = 0, bb = 0, ab = 0; for (let i = 0; i < w.length; i++) if (w[i]) { W += w[i]; p += w[i] * a[i]; q += w[i] * b[i]; } p /= W; q /= W; for (let i = 0; i < w.length; i++) if (w[i]) { const x = a[i] - p, y = b[i] - q; aa += w[i] * x * x; bb += w[i] * y * y; ab += w[i] * x * y; } return ab / Math.max(Math.sqrt(aa * bb), 1e-300); }
const mean = (w, x) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) if (!Number.isNaN(x[i])) { a += w[i] * x[i]; b += w[i]; } return b ? a / b : null; };   // without the vertices that have no value

export class Session {   // tools: compute(what, V, F, options, progress) and pool(), which run elsewhere and can be stopped
  constructor(tools) { Object.assign(this, { tools, subjects: { reference: null, moving: null }, revision: 0, job: null, result: null, live: null, compared: {}, comparison: {}, cache: new Map(), runs: 0, ids: 1, lives: 0, version: 0, example: false }); }

  // state

  state() {
    const j = this.job, q = this.result, l = this.live;
    return { version: VERSION, revision: this.revision, cuda: false, host: null, example: this.example, job: j && { ...j, seconds: (j.end || now()) - j.start }, live: l && { id: l.id, stage: l.stage, level: l.level, iteration: l.iteration }, settings: { ...this.settings(), metric: DEFAULTS.metric },
      result: q && { stages: q.stages, cc: q.cc, dice: q.dice, flips: q.flips, saved: q.saved, name: q.name || null, ...this.summary(q) }, comparison: this.comparison,
      compared: Object.entries(this.compared).map(([id, c]) => ({ id, name: c.name, file: c.source[1], direction: c.direction, ambiguous: c.ambiguous, ...(c.result ? this.summary(c.result) : {}) })), subjects: Object.fromEntries(ROLES.map(r => [r, this.subjects[r]?.state() || null])) };
  }
  summary({ run, seconds, features, weights, info, registration: r }) { return { run, seconds, features, weights, transformations: info.transformations || [], levels: info.polymobius_levels || [], changed: info.changed_settings || {}, masks: !!info.masks, ...(r ? { metric: r.metric, variant: r.variant, symmetric: r.symmetric } : {}) }; }
  settings() {
    const level = v => DEFAULTS.levels.map(lv => Object.fromEntries(Object.keys(TUNABLE).filter(k => !(lv.global && FIELD.includes(k))).map(k => [k, lv[camel(k)] ?? (k === 'sigma_fusion' ? DEFAULTS.sigmaFusion[v] : DEFAULTS[camel(k)]) ?? null])));
    return { levels: { A: level('A'), B: level('B') }, max_angle: DEFAULTS.maxAngle, bounds: TUNABLE, formats: FORMATS };
  }
  changed(keep = false) { this.revision++; this.cache.clear(); if (!keep) { this.result = null; this.compared = {}; this.comparison = {}; this.runs = 0; } }
  idle() { if (this.job?.running) throw new Error('a computation is running: wait for it or stop it first'); }
  subject(role, sphere = false) { const s = this.subjects[role]; if (!s) throw new Error(`load the ${role} surface first`); if (sphere && !s.sphere) throw new Error(`the ${role} surface has no sphere yet`); return s; }
  both() { return ROLES.map(r => this.subject(r, true)); }
  shared() { const [R, M] = ROLES.map(r => this.subjects[r]); return Object.keys(R.maps).filter(n => n in M.maps); }

  // files

  async load(role, kind, file) {
    this.idle(); const source = ['file', file.name, true], name = file.name; let x;
    if (kind === 'surface') { x = await readSurface(file); x.F = orient(x.F, x.V.length / 3); check(x.F, x.V.length / 3); this.idle(); this.addSurface(role, name, x, source); this.example = false; }
    else if (kind === 'sphere') {
      const s = this.subject(role); x = await readSurface(file); this.idle(); if (x.V.length !== s.V.length) throw new Error(`${name} has ${x.V.length / 3} vertices but the surface has ${s.n}${s.original?.V.length === x.V.length ? ': go back to the original triangles to use it' : ''}`);
      this.centred(x.V, name); if (flips(unitAll(x.V), s.F) > s.F.length / 6) throw new Error(`${name} does not go with this surface: most of its triangles are turned inside out`);
      s.setSphere(x.V, 'loaded'); s.source.sphere = source; delete s.before.sphere; this.changed();
    } else if (kind === 'map') {
      const s = this.subject(role), regions = isRegions(name); x = await (regions ? readRegions : readMap)(file); this.idle(); let v = regions ? x.v : x, from = source; const o = s.original, n = mapName(name);
      if (o && v.length === o.n && o.n !== s.n) { if (regions) { o.labels = v; o.legend = x.legend; o.table = x.table; o.source.labels = source; } else { o.maps[n] = v; o.source.maps[n] = source; delete o.before[n]; } v = s.carried(v, regions); from = [...source, true]; }   // also for the original triangles
      if (v.length !== s.n) throw new Error(`${name} has ${v.length} values but the surface has ${s.n} vertices`);
      if (regions) { s.labels = v; s.legend = x.legend; s.table = x.table; s.source.labels = from; } else { s.maps[n] = v; s.source.maps[n] = from; delete s.before[n]; } this.changed(true); this.scores();
    } else if (kind === 'mask') { const s = this.subject(role), o = s.original; let v; try { v = await readMask(file, o?.n ?? s.n); } catch (e) { if (!o) throw e; v = await readMask(file, s.n); } this.idle(); this.setMask(role, v, source, name); }
    else if (kind === 'transform') { this.both(); x = await this.transform(file); this.idle(); this.setResult({ full: x }); this.result.file = source; }
    else if (kind === 'result') await this.addResult(file, source); else throw new Error(`unknown kind of file: ${kind}`);
  }
  setMask(role, v, source, name = 'this mask') {   // one value per vertex, also of the original triangles
    const s = this.subject(role), o = s.original; if (v) { if (v.length !== s.n && v.length !== o?.n) throw new Error(`${name} has ${v.length} values but the surface has ${s.n} vertices`); if (!v.some(x => x)) throw new Error(`${name} keeps no vertex`); if (v.every(x => x)) throw new Error(`${name} keeps every vertex`); }
    if (o) { const first = !v || v.length === o.n; if (first) o.setMask(v, source); else o.setMask(vote(places(o.V, o.F, s.V, s.F), v), source); s.setMask(first && v ? s.carried(v, true) : v, source); } else s.setMask(v, source); this.changed(true); this.scores();
  }
  mask({ role, regions = null, both = false, invert = false }) {   // from the regions left out, by name; the others instead; or none
    this.idle(); const s = this.subject(role); if (invert) { if (!s.mask) throw new Error('there is no mask'); return this.setMask(role, s.mask.map(x => 1 - x), s.source.mask); } if (!regions) return this.setMask(role, null, null);
    for (const r of both ? [role, other(role)] : [role]) { const s = this.subjects[r]; if (!s?.labels) { if (r === role) throw new Error('no regions on this surface'); continue; } if (r !== role && !s.labels.some(l => regions.includes(s.legend[l]?.[0] || ''))) continue; this.setMask(r, s.labels.map(l => (regions.includes(s.legend[l]?.[0] || '') ? 0 : 1)), ['regions', regions], 'this choice'); }
  }
  used(role, at) {   // 1 for the vertices in the mask of their surface and, at their places on the other one, in its mask too; null without masks
    const s = this.subjects[role], o = this.subjects[other(role)]; if (!s.mask && !o.mask) return null; const there = o.mask && interpolate(at, o.mask); return Uint8Array.from({ length: s.n }, (_, i) => ((!s.mask || s.mask[i]) && (!there || there[i] > 1 - 1e-9) ? 1 : 0));
  }
  centred(V, name) { if (!(radii(V) <= 0.01)) throw new Error(`${name} is not a sphere centred at the origin`); }
  addSurface(role, name, { V, F, maps = {} }, source) {
    const s = new Subject(name, { V, F }, extension(name)); s.maps = maps; s.source.surface = source; s.source.maps = Object.fromEntries(Object.keys(maps).map(k => [k, ['surface', k]]));
    if (radii(V) < 1e-3) { s.setSphere(V, 'loaded'); s.source.sphere = ['surface']; } this.subjects[role] = s; this.changed(); return s;   // the file may already be a sphere
  }
  async loadExample() { this.idle(); const { example } = await import('./example.js?v=4002e472'); example().forEach((x, i) => this.addSurface(ROLES[i], `example_${ROLES[i]}.ply`, x, ['file', `example_${ROLES[i]}.ply`, true])); this.example = true; }
  async transform(file) { try { const T = await readTransform(new Uint8Array(await file.arrayBuffer())); return { ...T, fields: T.fields.map(field) }; } catch (e) { throw new Error(`${file.name}: ${e.message}`); } }

  remesh({ role, vertices = null }) {   // always from the original triangles; the sphere, the computed maps and the registrations are removed
    this.idle(); let o = this.subject(role); o = o.original || o; vertices = vertices === null ? o.n : Math.floor(within('number of vertices', vertices, [1000, 1e6]));
    this.run('load', [[`${role[0].toUpperCase() + role.slice(1)} triangles`, 8]], async job => {
      job.next(); job.log(`${o.name}: from ${o.n} vertices to about ${vertices}`); const [x, stop] = this.tools.compute('remesh', o.V, o.F, { vertices }, job.progress); this.stop = stop; const s = o.remeshed(await x, vertices); job.going(); this.stop = null;
      job.log(`${s.n} vertices; distance to the original surface: 99% below ${s.distance[0].toPrecision(3)}, at most ${s.distance[1].toPrecision(3)}`); this.subjects[role] = s; this.changed(); job.next();
    });
  }
  unmesh(role) { this.idle(); const s = this.subject(role); if (!s.original) throw new Error(`the ${role} surface has its original triangles`); this.subjects[role] = s.original; this.job = null; this.changed(); }
  swap() { this.idle(); const { reference, moving } = this.subjects; this.subjects = { reference: moving, moving: reference }; this.changed(); }
  reset(what, role) {   // undo a step
    this.idle();
    if (what === 'load') { this.subject(role); this.subjects[role] = null; if (ROLES.every(r => !this.subjects[r])) this.example = false; this.changed(); }
    else if (what === 'spherify') { const s = this.subject(role), sphere = 'sphere' in s.before && s.source.sphere !== s.before.sphere.from; s.restore(); this.changed(sphere ? false : true); this.scores(); }
    else if (what === 'register') { this.result = null; this.runs = 0; this.compared = Object.fromEntries(Object.entries(this.compared).filter(([, c]) => !c.result)); const k = Object.keys(this.compared); this.comparison = k.length ? Object.fromEntries(['before', ...k].map(k => [k, this.comparison[k]])) : {}; this.changed(true); }
    else throw new Error(`unknown step: ${what}`);
    if (this.job && (what === 'load' || this.job.kind === what)) this.job = null;
  }
  rename(role, old, name) {
    this.idle(); const s = this.subject(role); if (!(old in s.maps) || !name || (name in s.maps && name !== old)) throw new Error(`cannot rename '${old}' to '${name}'`);
    const move = x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k === old ? name : k, v])); s.maps = move(s.maps); s.source.maps = move(s.source.maps); s.before = move(s.before); this.changed(true); this.scores();
  }

  // results of other methods, and earlier registrations

  async addResult(file, source) {   // a transform.npz, or the vertices of one surface at their places on the sphere of the other
    const [R, M] = this.both(), { name } = file; let c;
    if (/\.(npz|pt)$/i.test(name)) { const T = await this.transform(file); c = { direction: 'both', ambiguous: false, moved: { reference: moved(T, R.sphere), moving: moved(T, M.sphere, true) } }; }
    else { const { V } = await readSurface(file), n = V.length / 3; if (n !== R.n && n !== M.n) throw new Error(`${name} has ${n} vertices, but the moving surface has ${M.n} and the reference ${R.n}`); this.centred(V, name); c = { placed: unitAll(V), ambiguous: R.n === M.n }; this.place(c, n === M.n ? 'moving' : 'reference'); }
    this.idle(); const id = `c${this.ids++}`; this.compared[id] = { ...c, name, source }; this.changed(true); this.compare([id]);
  }
  place(c, role) {
    const s = this.subjects[role], o = this.subjects[other(role)], Y = c.placed; if (flips(Y, s.F) > s.F.length / 6) throw new Error(`this sphere does not go with the ${role} surface: most of its triangles are turned inside out`);
    c.direction = role; c.moved = { [role]: Y, [other(role)]: unitAll(interpolate(locate(new Locator(Y, s.F), o.sphere), s.sphere, 3)) };
  }
  edit({ id, name, reverse, remove, current }) {
    this.idle(); name = name?.trim(); if (id === 'result' && this.result && name) { this.result.name = name; this.revision++; return; }
    const c = this.compared[id]; if (!c) throw new Error('no such result');
    if (current) { if (!c.result) throw new Error('only a registration made here can be the current one'); const x = this.comparison[id]; delete this.comparison[id]; delete this.compared[id]; this.keepResult(); this.result = { ...c.result, name: c.name }; this.comparison.result = x; if (this.result.maps !== this.version) this.stageScores(this.result); }
    else if (remove) { delete this.compared[id]; delete this.comparison[id]; } else if (reverse) { if (!c.ambiguous) throw new Error('the direction of this result is fixed by its number of vertices'); this.place(c, other(c.direction)); } else if (name) c.name = name;
    this.changed(true); if (reverse) this.compare([id]);
  }

  // computations

  run(kind, steps, work) {
    this.idle(); const job = this.job = { kind, running: true, error: null, log: [], steps: steps.map(([name, total]) => ({ name, total, done: 0, state: 'waiting', start: null, seconds: null })), start: now(), end: null };
    const end = error => { if (!job.running) return; Object.assign(job, { running: false, end: now(), error }); this.live = null; this.stop?.(); this.stop = null; }, going = () => { if (!job.running) throw new Error('Stopped.'); };
    this.end = end; work({ going, log: line => { going(); job.log.push(line); }, progress: done => { going(); const s = job.steps.find(s => s.state === 'running'); if (s) s.done = done; },
      next: iterations => { going(); const t = now(), s = job.steps.find(s => s.state === 'running'), w = job.steps.find(s => s.state === 'waiting'); if (s) Object.assign(s, { state: 'done', seconds: t - s.start }, iterations === undefined ? {} : { done: iterations }); if (w) Object.assign(w, { state: 'running', start: t }); } })
      .then(() => end(null), e => { if (job.running) console.error(e); end(e.message.split('\n')[0] || 'the computation failed'); });
  }
  cancel() { if (this.job?.running) this.end('Stopped.'); }

  spherify({ roles = ROLES, sphere = true, maps = ['sulc', 'curv'], replace = false, sulc_time = 0.0015, curv_ring = 2, curv_time = 5e-5, radius = null, method = 'conformal' }) {
    this.idle(); if (!SPHERES[method]) throw new Error(`unknown method: ${method}`); if (radius !== null) radius = within('radius', radius, [1e-3, 1e6]); if (maps.some(n => !MAPS.includes(n))) throw new Error('unknown map');
    const options = { sulc: { time: within('flow time', sulc_time, [1e-5, 0.1]) }, curv: { ring: Math.floor(within('neighbourhood', curv_ring, [1, 6])), time: within('smoothing time', curv_time, [0, 0.01]) }, hull_depth: {}, wese: {} }, S = roles.map(r => this.subject(r)), todo = S.flatMap(s => [...(sphere && (replace || !s.sphere || ![null, method].includes(s.report.method)) ? [[s, 'sphere']] : []), ...MAPS.filter(n => maps.includes(n) && (replace || !(n in s.maps))).map(n => [s, n])]);
    const resize = S.filter(s => sphere && radius !== null && radius !== s.radius); if (!todo.length && !resize.length) throw new Error('nothing to compute: the surfaces already have these spheres and maps');
    if (todo.length) this.run('spherify', todo.map(([s, n]) => [`${this.subjects.reference === s ? 'Reference' : 'Moving'} ${n}`, n === 'sphere' && method === 'min_distortion' ? 100 : null]), async job => {
      for (const [s, n] of todo) {
        job.next(); job.log(`${s.name}: ${n === 'sphere' ? SPHERES[method] : n}`); const [x, stop] = this.tools.compute(n === 'sphere' ? method : n, s.V, s.F, options[n] || {}, job.progress); this.stop = stop; const v = await x; job.going(); this.stop = null; s.keep(n);
        if (n === 'sphere') { s.setSphere(v, 'computed'); s.source.sphere = ['computed', method]; s.radius = radius || s.radius; s.report.method = method; } else { s.maps[n] = v; s.source.maps[n] = ['computed', n, options[n]]; }
        this.changed(n !== 'sphere'); this.scores();
      }
      job.next();
    });
    for (const s of resize) if (!todo.some(([t, n]) => t === s && n === 'sphere')) { s.keep('sphere'); s.radius = radius; } this.revision++;
  }

  tuned({ levels = [], max_angle = null, fold_guard = true } = {}) {   // the settings changed in the interface
    const changed = {}, every = DEFAULTS.levels.map((l, i) => { const lv = Object.fromEntries(Object.entries(levels[i] || {}).map(([k, v]) => { if (!TUNABLE[k]) throw new Error(`unknown setting: ${k}`); v = within(`${k} at level ${i}`, v, TUNABLE[k]); return [k, ['iterations', 'ring'].includes(k) ? Math.floor(v) : v]; })); if (Object.keys(lv).length) changed[`level ${i}`] = lv; return { ...l, ...Object.fromEntries(Object.entries(lv).map(([k, v]) => [camel(k), v])) }; });
    if (max_angle !== null && within('largest rotation', max_angle, [0, 180]) !== DEFAULTS.maxAngle) changed.max_angle = Number(max_angle); if (!fold_guard) changed.fold_guard = false; return [every, changed];
  }
  register({ maps, weights, transforms = TRANSFORMS, levels = null, variant = 'B', symmetric = true, settings, metric = 'cc', masks = true }) {
    this.idle(); const [R, M] = this.both(); if (!maps?.length) throw new Error('choose at least one map'); for (const n of maps) if (!(n in R.maps) || !(n in M.maps)) throw new Error(`the map '${n}' is not available on both surfaces`);
    const [every, changed] = this.tuned(settings); if (!transforms.length || transforms.some(t => !TRANSFORMS.includes(t))) throw new Error(`choose at least one transformation among ${TRANSFORMS.join(', ')}`); if (!['A', 'B'].includes(variant)) throw new Error(`unknown variant '${variant}'`); if (!['cc', 'cc2', 'mse'].includes(metric)) throw new Error(`unknown metric '${metric}'`);
    const search = transforms.includes('rotation'), mobius = transforms.includes('mobius'), poly = transforms.includes('polymobius'), chosen = every.map((_, i) => i).filter(i => !every[i].global && poly && (!levels || levels.includes(i))); if (poly && !chosen.length) throw new Error('choose at least one polymöbius level');
    const run = every.map((lv, i) => [i, lv]).filter(([i, lv]) => chosen.includes(i) || (lv.global && mobius)); weights = (weights || maps.map(() => 1)).map(Number); if (weights.some(w => !(w >= 0)) || !(total(weights) > 0)) throw new Error('the weights must be positive');
    masks = masks && [R, M].some(s => s.mask); const surface = s => ({ V: s.sphere, F: s.F, D: maps.map(n => s.maps[n]), M: masks ? s.mask : null }), source = Object.fromEntries(ROLES.map(r => [r, structuredClone(this.subjects[r].source)])), show = async (fr, stage, level = null, iteration = 0) => { const at = async id => (fr ? Float32Array.from((await fr.map(id, 4, 2)).Y) : Float32Array.from([R, M][id].sphere)); const moved = { reference: await at(0), moving: await at(1) }; if (this.job?.running) this.live = { id: this.lives++, stage, level, iteration, moved }; };
    this.run('register', [...(search ? [['Rotation', null]] : []), ...run.map(([i, lv]) => [lv.global ? 'Möbius' : `Polymöbius, level ${i}`, lv.iterations]), ['Final checks', null]], async job => {
      job.next(); await show(null, 'before'); const X = await this.tools.pool(); job.going(); this.stop = () => X.close(); await X.ready; let rotation = null;
      const r = await register(surface(R), surface(M), { variant, metric, symmetric, weights, search, maxAngle: changed.max_angle ?? DEFAULTS.maxAngle, foldGuard: changed.fold_guard ?? true, levels: run.map(x => x[1]), log: line => job.log(line.replace(/^level (\d+)/, (_, l) => `level ${run[l][0]}`)),
        each: async (l, done, fr) => { job.progress(done); if (done) await show(fr, run[l][1].global ? 'mobius' : 'full', run[l][0], done); }, callback: async (stage, fr, info) => { if (stage === 'init') { rotation = fr.G; await show(fr, 'rotation'); } job.next(info.history ? info.history.length - 1 : undefined); } }, X);
      r.levels.forEach((x, k) => { x.level = run[k][0]; }); job.log('comparing the maps'); const G = r.G, fields = r.fields.map(f => field({ P: icosphere(f.k).V.slice(0, 3 * count(f.k)), sigma: f.sigma, bg: 0.1, L: f.L })), global = G => ({ G, pre: null, fields: [] }), at = { reference: r.referenceOnMoving, moving: r.movingOnReference };
      const stages = { ...(rotation ? { rotation: global(rotation) } : {}), ...(mobius ? { mobius: global(G) } : {}), ...(poly ? { full: { G: symmetric ? r.H : G, pre: symmetric ? r.H : null, fields } } : {}) }, info = { device: 'cpu', dtype: 'float64', transformations: TRANSFORMS.filter(t => transforms.includes(t)), polymobius_levels: chosen, changed_settings: changed, ...(masks ? { masks: { reference: R.mask ? R.kept : 1, moving: M.mask ? M.kept : 1 } } : {}) };
      this.setResult(stages, { variant, metric, symmetric, seconds: r.seconds, levels: r.levels, init: r.init, cc: Object.fromEntries(maps.map((n, c) => [n, { before: r.cc[0][c], after: r.cc[1][c] }])) }, maps, weights, info, source, poly ? { full: at } : {}); job.next();
    });
  }

  keepResult() {   // the current registration, about to be replaced, among the results to compare
    const q = this.result; if (!q?.saved) return; const id = `c${this.ids++}`;
    this.compared[id] = { direction: 'both', ambiguous: false, moved: q.moved[last(q.stages)], name: q.name || `Run ${q.run}`, source: ['run', ''], result: q }; if (this.comparison.result) { this.comparison[id] = this.comparison.result; delete this.comparison.result; }
  }
  setResult(stages, r = null, features = [], weights = [], info = {}, source = null, known = {}) {
    const [R, M] = this.both(), at = { before: { reference: R.sphere, moving: M.sphere } }; for (const [n, T] of Object.entries(stages)) at[n] = known[n] || { reference: moved(T, R.sphere), moving: moved(T, M.sphere, true) };
    const q = { stages: ['before', ...Object.keys(stages)], moved: at, transforms: stages, flips: Object.fromEntries(Object.entries(at).map(([n, p]) => [n, flips(p.reference, R.F) + flips(p.moving, M.F)])), registration: r, seconds: r?.seconds ?? null, saved: !!r, features, weights, info, ...(source ? { source } : {}) }; this.stageScores(q);
    const rows = this.measures({ ...(this.comparison.before ? {} : { before: at.before }), result: at[last(q.stages)] }); this.keepResult(); if (r) this.runs++; this.result = { ...q, run: r ? this.runs : null }; this.comparison = { ...this.comparison, ...rows }; this.changed(true);
  }

  // scores

  scores() { this.version++; this.compare(); if (this.result) this.stageScores(this.result); }
  stageScores(q) {
    const [R, M] = ROLES.map(r => this.subjects[r]), names = this.shared(), w = vertexAreas(R.sphere, R.F); Object.assign(q, { cc: {}, dice: {}, maps: this.version });
    for (const [n, p] of Object.entries(q.moved)) { const at = locate(M.locator, p.reference), on = this.used('reference', at), W = on ? w.map((x, i) => x * on[i]) : w; if (names.length) q.cc[n] = Object.fromEntries(names.map(k => [k, correlation(W, R.maps[k], interpolate(at, M.maps[k]))])); if (R.labels && M.labels) q.dice[n] = this.dice(vote(at, M.labels), 'reference', on); }
  }
  compare(only = null) {   // the same measures for every result, or only for some and those not measured yet
    const [R, M] = ROLES.map(r => this.subjects[r]); if (!Object.keys(this.compared).length && !this.result) { this.comparison = {}; return; }
    const rows = { before: { reference: R.sphere, moving: M.sphere }, ...(this.result ? { result: this.result.moved[last(this.result.stages)] } : {}), ...Object.fromEntries(Object.entries(this.compared).map(([k, c]) => [k, c.moved])) }, keep = k => only && this.comparison[k] && !only.includes(k), fresh = this.measures(Object.fromEntries(Object.entries(rows).filter(([k]) => !keep(k))));
    this.comparison = Object.fromEntries(Object.keys(rows).map(k => [k, keep(k) ? this.comparison[k] : fresh[k]]));
  }
  measures(rows) {   // on the moving surface, with each vertex at its place on the reference sphere
    const [R, M] = ROLES.map(r => this.subjects[r]), names = this.shared(), w = vertexAreas(M.sphere, M.F);
    return Object.fromEntries(Object.entries(rows).map(([k, { moving: Y }]) => {
      const all = areaChange(M.sphere, M.F, Y), a = M.mask ? all.filter((_, i) => M.mask[i]) : all, m = total(a) / a.length, at = locate(R.locator, Y), on = this.used('moving', at), W = on ? w.map((x, i) => x * on[i]) : w, g = areaChangeGradient(scaled(M.sphere), M.F, Y); if (M.mask) g.areas = g.areas.map((x, f) => (M.mask[M.F[3 * f]] && M.mask[M.F[3 * f + 1]] && M.mask[M.F[3 * f + 2]] ? x : 0));
      const x = { flips: flips(Y, M.F, M.sphere), area_sd: Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length), area_p99: quantile(a.map(Math.abs), 0.99), grad_p95: upper(g, 0.95) };
      if (names.length) x.cc = Object.fromEntries(names.map(n => [n, correlation(W, M.maps[n], interpolate(at, R.maps[n]))])); if (R.labels && M.labels) x.dice = this.dice(vote(at, R.labels), 'moving', on); return [k, x];
    }));
  }
  dice(found, on, used = null) {   // area-weighted overlap, averaged over the regions with the same name in both
    const s = this.subjects[on], o = this.subjects[other(on)], A = vertexAreas(s.V, s.F), w = used ? A.map((x, i) => x * used[i]) : A, names = Object.fromEntries(Object.entries(o.legend).map(([k, v]) => [v[0], Number(k)])), out = [];
    for (const [k, [name]] of Object.entries(s.legend)) if (name && Number(k) > 0 && !['unknown', 'medial_wall', '???'].includes(name.toLowerCase()) && name in names) { let a = 0, b = 0, ab = 0; for (let i = 0; i < w.length; i++) { const p = s.labels[i] === Number(k), q = found[i] === names[name]; if (p) a += w[i]; if (q) b += w[i]; if (p && q) ab += w[i]; } if (a + b > 0) out.push(2 * ab / (a + b)); }
    return out.length ? total(out) / out.length : null;
  }

  // arrays for the views

  array({ what, role, stage = 'before', map, show = 'own', k }) {
    if (show === 'patch') { const x = this.patches(role, stage, k); if (what === 'means') return x.means; if (!x.maps[map]) throw new Error(`no map '${map}' on both surfaces`); return x.maps[map]; }
    const key = [what, role, stage, map, show].join('\n'); if (stage === 'live') return this.values(what, role, stage, map, show); if (!this.cache.has(key)) this.cache.set(key, this.values(what, role, stage, map, show)); return this.cache.get(key);
  }
  patches(role, stage, k = 3) {   // correlation of each map with that of the other surface around each vertex, and its mean weighted as the global correlation
    k = Math.round(within('k', k, [1, 10])); const key = ['patches', role, stage, k].join('\n'); if (this.cache.has(key)) return this.cache.get(key);
    const s = this.subject(role, true), names = this.shared(), at = stage === 'live' ? {} : { stage }, r = patchCorrelation(s.F, s.n, k, names.map(n => [s.maps[n], stage === 'live' ? this.values('values', role, 'live', n, 'other') : this.array({ what: 'values', role, map: n, show: 'other', ...at })]), this.used(role, locate(this.subjects[other(role)].locator, this.placed(stage)[role])));
    const w = vertexAreas(s.sphere, s.F), x = { maps: {}, means: {} }; names.forEach((n, i) => { x.maps[n] = Float32Array.from(r[i]); x.means[n] = mean(w, r[i]); }); if (stage !== 'live') this.cache.set(key, x); return x;
  }
  values(what, role, stage, name, show) {
    const s = this.subject(role, !(['faces', 'surface', 'mask'].includes(what) || (['values', 'labels'].includes(what) && show === 'own'))), f32 = a => (a instanceof Float32Array ? a : Float32Array.from(a)), map = s => { if (!s.maps[name]) throw new Error(`${s.name} has no map '${name}'`); return s.maps[name]; }, labels = s => { if (!s.labels) throw new Error(`${s.name} has no parcellation`); return s.labels; };
    if (what === 'mask') return s.mask; if (what === 'faces') return Uint32Array.from(s.F); if (what === 'surface') return f32(s.V); if (what === 'sphere') return f32(s.sphere); if (show === 'own' && what === 'values') return f32(map(s)); if (show === 'own' && what === 'labels') return labels(s);
    if (what === 'values' && show === 'distortion') return f32(areaChange(s.V, s.F, s.sphere));
    const Y = this.placed(stage)[role], o = this.subjects[other(role)]; if (what === 'moved') return f32(Y); if (what === 'values' && show === 'area') return f32(areaChange(s.sphere, s.F, Y));
    if (what === 'values' && show === 'gradient') return f32(areaChangeGradient(scaled(s.sphere), s.F, Y).vertices);
    const at = () => { if (stage === 'live') return locate(o.locator, Y); const k = `at ${role} ${stage}`; if (!this.cache.has(k)) this.cache.set(k, locate(o.locator, Y)); return this.cache.get(k); };
    if (what === 'used') return this.used(role, at()); if (what === 'match') return f32(interpolate(at(), o.V, 3)); if (what === 'values' && show === 'surfaces') return f32(growth(s.V, s.F, interpolate(at(), o.V, 3))); if (what === 'values' && show === 'other') return f32(interpolate(at(), map(o))); if (what === 'labels' && show === 'other') return vote(at(), labels(o)); throw new Error(`unknown array: ${what} ${show}`);
  }
  placed(stage) { if (this.compared[stage]) return this.compared[stage].moved; if (stage === 'before') return Object.fromEntries(ROLES.map(r => [r, this.subject(r, true).sphere])); const at = stage === 'live' ? this.live?.moved : this.result?.moved[stage]; if (!at) throw new Error('no such registration stage'); return at; }

  // downloads

  async write(what, chosen = {}, k = 3) {   // files of an item, [name, bytes]
    const text = s => new TextEncoder().encode(s), scale = (r, X) => X.map(x => r * x);
    if (ROLES.includes(what)) { const s = this.subject(what, true), e = formats(s.ext, chosen[what]), out = [[`sphere${e.mesh}`, await writeSurface(e.mesh, scale(s.radius, s.sphere), s.F)]]; for (const [n, v] of Object.entries(s.maps)) out.push([safe(n) + e.map, await writeMap(e.map, v)]); if (s.mask) out.push([`mask${e.map}`, await writeMap(e.map, Float64Array.from(s.mask))]); if (s.original) out.push([`surface${e.mesh}`, await writeSurface(e.mesh, s.V, s.F)], [`${ORIGINAL}/sphere${e.mesh}`, await writeSurface(e.mesh, scale(s.radius, s.originalSphere()), s.original.F)]); return out; }
    if (what !== 'result') throw new Error(`unknown download: ${what}`); const q = this.result, r = q?.registration; if (!r) throw new Error('no registration to save');
    const [R, M] = this.both(), e = formats(M.ext, chosen.result), T = q.transforms, end = last(q.stages), out = [];
    for (const [a, s, b, o, role] of [['mov', M, 'ref', R, 'moving'], ['ref', R, 'mov', M, 'reference']]) for (const [d, V, F, S, X, own, mine] of [['', s.V, s.F, s.sphere, q.moved[end][role], s.maps, s.mask], ...(s.original ? [[`${ORIGINAL}/`, s.original.V, s.original.F, s.originalSphere(), moved(T[end], s.originalSphere(), s === M), s.original.maps, s.original.mask]] : [])]) {   // each surface on the other, also with its vertices from before a remeshing
      const at = locate(o.locator, X), match = interpolate(at, o.V, 3), put = async (name, v) => out.push([d + name + e.map, await writeMap(e.map, v)]); out.push([`${d}${a}_on_${b}${e.mesh}`, await writeSurface(e.mesh, scale(o.radius, X), F)]);
      for (const [n, v] of Object.entries(o.maps)) await put(`${b}_${safe(n)}_on_${a}`, interpolate(at, v)); if (o.labels) out.push([`${d}${b}_regions_on_${a}${o.table.ext}`, await writeRegions(o.table, vote(at, o.labels))]);
      out.push([`${d}${b}_surf_on_${a}_vertices${e.mesh}`, await writeSurface(e.mesh, match, F)]); const both = this.shared().filter(n => own[n]); for (const [i, r] of patchCorrelation(F, V.length / 3, k, both.map(n => [own[n], interpolate(at, o.maps[n])]), mine || o.mask ? Uint8Array.from(interpolate(at, o.mask || new Uint8Array(o.n).fill(1)), (x, i) => (x > 1 - 1e-9 && (!mine || mine[i]) ? 1 : 0)) : null).entries()) await put(`${a}_${safe(both[i])}_patch_corr_k${k}`, r); await put(`${a}_logdetJ`, areaChange(S, F, X)); await put(`${a}_grad_logdetJ`, areaChangeGradient(scaled(S), F, X).vertices); await put(`${a}_surf_area_change`, growth(V, F, match));
    }
    out.push(['transform.npz', await writeTransform(T[last(q.stages)])]); for (const n of ['rotation', 'mobius']) if (T[n]) out.push([`${n}.npz`, await writeTransform(T[n])]);
    const rows = (G, n) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => G[4 * i + j])), { variant, metric, symmetric, seconds, cc, init, levels } = r; out.push(['registration.json', text(JSON.stringify({ variant, metric, symmetric, seconds, cc, init, levels, ...(T.rotation ? { rotation: rows(T.rotation.G, 3) } : {}), ...(T.mobius ? { mobius: rows(T.mobius.G, 4) } : {}), reference: R.name, moving: M.name, features: q.features, weights: q.weights, patch_correlation: { k, ...Object.fromEntries(q.stages.map(s => [s, this.patches('reference', s, k).means])) }, ...q.info }, null, 1))]); return out;
  }
  async download(what, chosen, k = 3) {   // a zip file; several items each in a folder
    const files = [];
    for (const w of what) for (const [n, b] of await this.write(w, chosen, within('k', k, [1, 10]))) files.push([what.length > 1 ? `${w === 'result' ? 'registration' : w}/${n}` : n, b]); return zip(files);
  }

  async handle(path, a = {}) {   // the requests of the interface
    if (path === 'state') return this.state(); if (path === 'array') return this.array(a); if (path === 'download') return this.download(a.what, a.formats, a.k);
    if (path === 'load') await this.load(a.role, a.kind, a.file); else if (path === 'example') await this.loadExample(); else if (path === 'compared') this.edit(a); else if (path === 'rename') this.rename(a.role, a.old, a.new.trim()); else if (path === 'swap') this.swap(); else if (path === 'mask') this.mask(a); else if (path === 'remesh') this.remesh(a); else if (path === 'unmesh') this.unmesh(a.role);
    else if (path === 'reset') this.reset(a.what, a.role); else if (path === 'spherify') this.spherify(a); else if (path === 'register') this.register(a); else if (path === 'cancel') this.cancel(); else throw new Error('not found'); return this.state();
  }
}
