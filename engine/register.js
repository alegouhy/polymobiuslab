// Registration of two spherical surfaces: rotation search, global Möbius transformation, then polymöbius levels from coarse to fine.
// The same method and settings as the Python package (variants A and B, three similarities, forward or symmetric).
import { Hash, Locator, adjacency, applyTo, count, det3, eye4, expm, fill, half, icosphere, inverse, kernel, meanEdge, mul, rotation, rotationLog, solve, spacing, unitAll, vertexAreas } from './math.js?v=457849e3';
import { Tasks, restrict } from './tasks.js?v=457849e3';

const RAD = Math.PI / 180;
export const DEFAULTS = {
  variant: 'B', symmetric: true, metric: 'cc', search: true, maxAngle: 180, foldGuard: true, stages: [[12, 8, 3], [3, 4, 4]],
  ring: 3, smooth: 0.35, sigma: 0.6, sigmaFusion: { A: 1.5, B: 0.6 }, outlier: 3, fade: 0.22, contrast: 0.3, radiusDecay: 0.7, radiusMin: 0.25, radiusDiscrete: 0.5, stopUpdate: 0.05, stopCC: 1e-3, margin: 0.05,   // ring to sigmaFusion can also be set for each level
  levels: [{ centres: 2, work: 4, spins: [0, -20, 20], iterations: 5, global: true }, { centres: 3, work: 5, spins: [0, -20, 20], iterations: 10, spinMax: 20, sigmaElastic: 0.85 },
    { centres: 4, work: 6, spins: [0, -10, 10], iterations: 10, spinMax: 10, sigmaElastic: 2.1 }, { centres: 5, work: 7, spins: [0], iterations: 10, spinMax: 5, sigmaElastic: 2.1 }],
};

export class Single {   // everything in this thread
  constructor() { this.t = new Tasks(); this.size = 1; }
  async all(name, a) { return [this.t[name](a)]; }
  async run(name, n, a = {}) { return n ? [this.t[name]({ ...a, s: 0, e: n })] : []; }
  close() {}
}

const join = (parts, n, w = 1) => { const out = new Float64Array(n * w); for (const { s, out: o } of parts) out.set(o, s * w); return out; };
const joinMaps = (parts, n) => parts[0].out.map((_, c) => { const D = new Float64Array(n); for (const { s, out } of parts) D.set(out[c], s); return D; });
const total = a => { let s = 0; for (const x of a) s += x; return s; };
const now = () => performance.now() / 1000;

function candidates(r, spins) {
  const c = []; for (const s of spins) for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (Math.abs(i + j) <= 3) c.push(r / 3 * (i + 0.5 * j), r / 3 * Math.sqrt(0.75) * j, s * RAD);
  return Float64Array.from(c);
}

class Blend {   // normalised Gaussian average between the block centres
  constructor(P, sigma) {
    const n = P.length / 3, h = new Hash(P, 3 * sigma), j = [], K = []; this.n = n; this.ptr = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) { h.each(P[3 * i], P[3 * i + 1], P[3 * i + 2], (q, d2) => { j.push(q); K.push(kernel(d2, sigma)); }); this.ptr[i + 1] = j.length; }
    this.j = Int32Array.from(j); this.K = Float64Array.from(K);
  }
  apply(L, w = null, eps = 0) {
    const out = new Float64Array(6 * this.n), s = new Float64Array(6);
    for (let i = 0; i < this.n; i++) { let W = 0; s.fill(0); for (let q = this.ptr[i]; q < this.ptr[i + 1]; q++) { const j = this.j[q], k = w ? this.K[q] * w[j] : this.K[q]; W += k; for (let c = 0; c < 6; c++) s[c] += k * L[6 * j + c]; } W = 1 / Math.max(W + eps, 1e-300); for (let c = 0; c < 6; c++) out[6 * i + c] = s[c] * W; }
    return out;
  }
}
function fuse(blend, L, w, eps, outlier) {   // the average, then once more with the outliers down-weighted
  const f = blend.apply(L, w, eps), n = w.length, e = new Float64Array(n); let a = 0, b = 0;
  for (let i = 0; i < n; i++) { for (let c = 0; c < 6; c++) e[i] += (L[6 * i + c] - f[6 * i + c]) ** 2; a += w[i] * e[i]; b += w[i]; }
  const m = Math.max(outlier * a / Math.max(b, 1e-300), 1e-300); return blend.apply(L, w.map((x, i) => x * Math.exp(-e[i] / m)), eps);
}

function globalFit(T, P, w, outlier) {   // one generator (ω, β) for all the block rotations: ω_i ≈ ω + x_i × β
  const n = w.length, A = i => { const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2]; return [[1, 0, 0, 0, -z, y], [0, 1, 0, z, 0, -x], [0, 0, 1, -y, x, 0]]; };
  const fit = w => { const H = new Float64Array(36), g = new Float64Array(6); for (let i = 0; i < n; i++) A(i).forEach((r, k) => { for (let a = 0; a < 6; a++) { g[a] += w[i] * r[a] * T[6 * i + k]; for (let b = 0; b < 6; b++) H[6 * a + b] += w[i] * r[a] * r[b]; } }); let t = 0; for (let a = 0; a < 6; a++) t += H[7 * a]; for (let a = 0; a < 6; a++) H[7 * a] += 1e-12 * t; return solve(H, g, 6); };
  let x = fit(w); const e = new Float64Array(n); let a = 0, b = 0;
  for (let i = 0; i < n; i++) { A(i).forEach((r, k) => { e[i] += (T[6 * i + k] - r.reduce((s, v, q) => s + v * x[q], 0)) ** 2; }); a += w[i] * e[i]; b += w[i]; }
  const m = Math.max(outlier * a / b, 1e-300); return fit(w.map((v, i) => v * Math.exp(-e[i] / m)));
}

const same = (a, b) => { if (a === b) return true; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

class Frame {   // the transformation being estimated: G and the generators of the levels
  constructor(X, symmetric) { this.X = X; this.symmetric = symmetric; this.G = eye4(); this.L = []; this.version = 0; this.store = {}; }
  setG(G) { this.G = G; this.version++; this.H = this.symmetric ? half(G) : null; }
  move(w, b) { const E = expm(w, b); this.setG(this.symmetric ? mul(mul(this.H, E), this.H) : mul(this.G, E)); }
  async setL(i, L) { if (same(L, this.L[i])) { this.L[i] = L; return; } this.L[i] = L; this.version++; await this.X.all('setField', { i, L }); }
  images() { return this.symmetric ? [{ H: inverse(this.H), t: -0.5 }, { H: this.H, t: 0.5 }] : [{ H: null }, { H: this.G, t: 1 }]; }
  side(inv) { const I = eye4(); return this.symmetric ? (inv ? { pre: inverse(this.H), post: inverse(this.H), t: -1 } : { pre: this.H, post: this.H, t: 1 }) : inv ? { pre: inverse(this.G), post: I, t: -1 } : { pre: I, post: this.G, t: 1 }; }
  async map(id, steps, order) {   // the vertices of the surface id on the other sphere
    const key = `${id} ${steps}`, hit = this.store[key]; if (hit?.version === this.version) return hit;
    const n = this.S[id].V.length / 3, r = await this.X.run('map', n, { key, id, ...this.side(id === 1), steps, order, version: this.version });
    return this.store[key] = { version: this.version, Y: join(r, n, 3), key, id, steps, order };
  }
  async remap(m, near, support) {
    if (m.version === this.version) return;
    for (const r of await this.X.all('remap', { key: m.key, id: m.id, ...this.side(m.id === 1), steps: m.steps, order: m.order, version: this.version, near, support })) if (r) for (let k = 0; k < r.idx.length; k++) m.Y.set(r.Y.subarray(3 * k, 3 * k + 3), 3 * r.idx[k]);
    m.version = this.version;
  }
}

class Guard {   // triangles of the surfaces that flip (those without area are ignored: their sign is only rounding)
  constructor(fr, ids, margin, steps, order, base) { Object.assign(this, { fr, ids, margin, steps, order, base }); this.det0 = ids.map(i => fr.S[i].det); }
  async full() { this.maps = []; for (const i of this.ids) this.maps.push(await this.fr.map(i, this.steps, this.order)); if (!this.base) this.base = this.bad(true).map(b => { const s = new Set(b); return s; }); return this; }
  async part(near, support) { for (const m of this.maps) await this.fr.remap(m, near, support); }
  bad(all = false) { return this.maps.map((m, k) => { const F = this.fr.S[m.id].F, out = []; for (let f = 0; f < F.length / 3; f++) if (det3(m.Y, F[3 * f], F[3 * f + 1], F[3 * f + 2]) <= this.margin * Math.max(0, this.det0[k][f]) && (all || !this.base[k].has(f) && Math.abs(this.det0[k][f]) > 1e-14)) out.push(f); return out; }); }
  centres(bad) { const c = []; bad.forEach((b, k) => { const { V, F } = this.fr.S[this.ids[k]]; for (const f of b) { const s = [0, 1, 2].map(q => V[3 * F[3 * f] + q] + V[3 * F[3 * f + 1] + q] + V[3 * F[3 * f + 2] + q]), r = Math.hypot(...s); c.push(s.map(x => x / r)); } }); return c; }
}

async function damp(gd, fr, i, P, old, neu, radius, support, prior, fresh) {   // halve the update around the triangles that flip, until none does
  const n = P.length / 3, scale = prior ? prior.slice() : new Float64Array(n).fill(1), mix = () => old.map((x, k) => x + scale[(k / 6) | 0] * (neu[k] - x)); let count = 0;
  if (!fresh) { await fr.setL(i, prior ? mix() : neu); await gd.full(); }
  for (let bad = gd.bad(); bad.some(b => b.length); bad = gd.bad()) {
    count++; const hit = new Uint8Array(n), before = scale.slice(), mark = () => { const h = new Hash(P, radius); for (const c of gd.centres(bad)) h.each(...c, j => { hit[j] = 1; }); }; mark();
    if (!scale.some((x, j) => hit[j] && x)) { if (radius > Math.PI) { scale.fill(0); await fr.setL(i, old); await gd.full(); break; } radius *= 2; }
    for (let j = 0; j < n; j++) if (hit[j]) scale[j] = scale[j] > 0.25 ? scale[j] / 2 : 0;
    await fr.setL(i, mix()); const near = []; for (let j = 0; j < n; j++) if (scale[j] !== before[j]) near.push(P[3 * j], P[3 * j + 1], P[3 * j + 2]);
    if (near.length) await gd.part(Float64Array.from(near), support);
  }
  return { scale, count };
}

async function resample(X, S, id, k, sigma) {
  const n = count(k); if (S[id].M) {   // smoothed over the mask only, and extended outside it: nothing of what is outside is used
    const W = icosphere(k), D = joinMaps(await X.run('resample', n, { id, k }), n), M = D.pop(), out = joinMaps(await X.run('smooth', n, { id, k, sigma, ...(S[id].edge <= sigma ? {} : { V: W.V, F: W.F, D, M }) }), n), A = adjacency(W.F, W.V.length / 3), known = Uint8Array.from(out[0], x => !Number.isNaN(x));
    for (const x of out) fill(A, known, x); out.mask = M; return out;
  }
  if (S[id].edge <= sigma) return joinMaps(await X.run('smooth', n, { id, k, sigma }), n);
  const W = icosphere(k), D = joinMaps(await X.run('resample', n, { id, k }), n); return joinMaps(await X.run('smooth', n, { id, k, sigma, V: W.V, F: W.F, D }), n);
}

export async function register(reference, moving, options = {}, X = new Single()) {   // surfaces: { V, F, D: [map, ...], M }, D sorted as options.weights; M: mask, 1 for the vertices used, or nothing
  const o = { ...DEFAULTS, ...options }, t0 = now(), log = o.log || (() => {}), WORK = [4, 1, 7, 16, 60].slice(0, o.levels.length + 1), all = WORK.reduce((a, b) => a + b), progress = (stage, part, label) => o.progress?.((WORK.slice(0, stage).reduce((a, b) => a + b, 0) + part * WORK[stage]) / all, label), S = [reference, moving].map(s => { const V = unitAll(s.V), m = s.F.length / 3, det = new Float64Array(m); for (let f = 0; f < m; f++) det[f] = det3(V, s.F[3 * f], s.F[3 * f + 1], s.F[3 * f + 2]); const M = s.M?.some(x => !x) ? Float64Array.from(s.M, x => (x ? 1 : 0)) : null; return { V, F: s.F, D: s.D, M, det, edge: meanEdge(V, s.F) }; });
  const C = S[0].D.length, weights = o.weights || new Array(C).fill(1), fr = new Frame(X, o.symmetric), levels = []; fr.S = S;
  await X.all('surfaces', S.map(({ V, F, D, M }) => ({ V, F, D, M })));
  const name = o.metric === 'cc' ? 'cc' : `similarity (${o.metric})`; progress(0, 0, 'Search of the rotation'); let best = [0, 0, 0], radius = o.maxAngle * RAD, score = null;
  if (o.search) for (const [step, sig, k] of o.stages) {
    const maps = [await resample(X, S, 0, k, sig * RAD), await resample(X, S, 1, k, sig * RAD)], d = step * RAD, n = Math.floor(radius / d + 1e-9), cand = [];
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (let c = -n; c <= n; c++) if (Math.hypot(a, b, c) * d <= radius + 1e-9) cand.push(best[0] + a * d, best[1] + b * d, best[2] + c * d);
    await X.all('searchMaps', { k, maps, masks: maps.map(m => m.mask || null), cand: Float64Array.from(cand), symmetric: o.symmetric, weights, metric: o.metric });
    const sc = join(await X.run('rotations', cand.length / 3), cand.length / 3); let i = 0; for (let j = 1; j < sc.length; j++) if (sc[j] > sc[i]) i = j;
    if (sc[i] === -Infinity) throw new Error('the masks do not overlap enough'); best = cand.slice(3 * i, 3 * i + 3); score = sc[i]; radius = d; if (o.metric === 'mse') { let v = 0, w = 0; maps[0].forEach((D, c) => { if (maps[0].mask) D = D.filter((_, j) => maps[0].mask[j] >= 0.5); let m = 0, q = 0; for (const x of D) m += x / D.length; for (const x of D) q += (x - m) ** 2 / D.length; v += weights[c] * q; w += weights[c]; }); score = Math.exp(score / Math.max(v / w, 1e-30)); }
  }
  fr.setG(o.search ? rotation(best) : eye4()); let init = {};
  if (o.search) { init = { angle: Math.hypot(...rotationLog(fr.G)) / RAD, cc: score, seconds: now() - t0 }; log(`init: rotation ${init.angle.toFixed(1)} deg (${name} of the smoothed maps ${score.toFixed(3)}), ${init.seconds.toFixed(1)} s`); await o.callback?.('init', fr, init); }
  for (let l = 0; l < o.levels.length; l++) {
    const tl = now(), lv = { ring: o.ring, smooth: o.smooth, sigma: o.sigma, sigmaFusion: o.sigmaFusion[o.variant], ...o.levels[l] }, h = spacing(lv.centres), n = count(lv.centres), P = icosphere(lv.centres).V.subarray(0, 3 * n), nw = count(lv.work), sigma = lv.sigma * h;
    const maps = [await resample(X, S, 0, lv.work, lv.smooth * h), await resample(X, S, 1, lv.work, lv.smooth * h)], i = fr.L.length, tr = now(); const masks = maps.map(m => m.mask || null), masked = masks.some(Boolean), near = masked ? adjacency(icosphere(lv.centres).F, n) : null; await X.all('level', { k: lv.centres, work: lv.work, q: lv.ring, maps, masks, weights, metric: o.metric });
    const ids = o.symmetric ? [0, 1] : [0], hist = []; let gd, start, blend, elastic, prior = null, L0;
    if (!lv.global) {
      fr.L.push(new Float64Array(6 * n)); L0 = fr.L[i]; await X.all('setField', { i, k: lv.centres, sigma }); blend = new Blend(P, lv.sigmaFusion * h); elastic = new Blend(P, lv.sigmaElastic * h);
      if (o.foldGuard) { const b = (await new Guard(fr, ids, 0, 8, 4).full()).base; start = b.map((s, k) => { const r = new Set(s); S[ids[k]].det.forEach((d, f) => { if (d <= 0) r.add(f); }); return r; }); gd = await new Guard(fr, ids, o.margin, 4, 2).full(); }
    }
    const B = X.t ? X.t.lv : null, { idx, num, Q } = B || await blocks(lv, lv.ring);
    let r = h, prev = null, done = false;
    for (let it = 0; it <= lv.iterations; it++) {
      progress(l + 1, 1 - 0.75 ** it, lv.global ? 'Global Möbius transformation' : `Level ${l} of ${o.levels.length - 1}`); await o.each?.(l, it, fr);
      const I = await X.run('images', nw, { pre: fr.images(), steps: 4, order: 2 }), im = [0, 1].map(m => Array.from({ length: C + !!masks[m] }, (_, c) => { const D = new Float64Array(nw); for (const p of I) D.set(p.out[m][c], p.s); return D; }));
      let valid = null; if (masked) { const on = im.filter((_, m) => masks[m]).map(x => x.pop()); valid = Uint8Array.from(on[0], (_, j) => on.every(x => x[j] >= 0.5)); }   // where both masks are now
      const { keep, cc } = contrast(im, valid ? restrict({ idx, num, Q }, valid) : { idx, num }, num, Q, n, o, weights, valid); if (Number.isNaN(cc)) throw new Error('the masks leave too little to compare'); if (done || it === lv.iterations || (prev !== null && cc - prev < o.stopCC)) { hist.push({ iteration: it, cc }); break; }
      await X.all('setImages', { im, valid }); const M = await X.run('match', n, { r, cand: r > o.radiusDiscrete * h ? candidates(r, lv.spins) : null, keep }), dirs = keep.map((_, d) => d);
      const theta = dirs.map(d => join(M.map(m => ({ s: m.s, out: m.theta[d] })), n, 3)), weight = dirs.map(d => join(M.map(m => ({ s: m.s, out: m.weight[d] })), n)); let update;
      const own = () => theta.map(t => { const L = new Float64Array(6 * n), T = B || LV; for (let j = 0; j < n; j++) { const e = 9 * j; for (let c = 0; c < 3; c++) L[6 * j + c] = t[3 * j] * T.E[e + 3 + c] - t[3 * j + 1] * T.E[e + c] + t[3 * j + 2] * T.E[e + 6 + c]; } return L; });
      const LV = B ? null : { E: frames(P) };
      if (lv.global) {
        const x = own().map((L, d) => globalFit(L, P, weight[d], o.outlier)), y = x.length === 1 ? x[0] : x[0].map((v, c) => (v - x[1][c]) / 2); fr.move(y.subarray(0, 3), y.subarray(3)); update = Math.hypot(...y) / h;
      } else {
        let L = null, w = weight;
        if (o.variant === 'B') { await X.all('setMatches', { theta, weight }); const R = await X.run('fit', n, { outlier: o.outlier }); L = dirs.map(d => join(R.map(p => ({ s: p.s, out: p.res[d].L })), n, 6)); w = dirs.map(d => join(R.map(p => ({ s: p.s, out: p.res[d].conf })), n)); } else L = own();
        if (valid) for (const x of w) for (let j = 0; j < n; j++) if (!valid[j]) x[j] = 0;
        const f = dirs.map(d => fuse(blend, L[d], w[d], o.fade, o.outlier)), dL = f.length === 1 ? f[0] : f[0].map((v, c) => (v - f[1][c]) / 2); if (valid) fill(near, valid, dL, 6);   // outside the masks, the generators are interpolated from those inside
        const old = fr.L[i], neu = elastic.apply(old.map((v, c) => v + dL[c])), cap = lv.spinMax * RAD;
        for (let j = 0; j < n; j++) { const s = neu[6 * j] * P[3 * j] + neu[6 * j + 1] * P[3 * j + 1] + neu[6 * j + 2] * P[3 * j + 2], d = Math.max(-cap, Math.min(cap, s)) - s; if (d) for (let c = 0; c < 3; c++) neu[6 * j + c] += d * P[3 * j + c]; }
        let scale = new Float64Array(n).fill(1); if (gd) { ({ scale } = await damp(gd, fr, i, P, old, neu, 3 * sigma, 3 * sigma, prior, false)); prior = scale.map(x => Math.max(0.25, Math.min(1, 2 * x))); } else await fr.setL(i, neu);
        const u = Array.from({ length: n }, (_, j) => { const [a, b, c, d, e, g] = dL.subarray(6 * j, 6 * j + 6), x = P[3 * j], y = P[3 * j + 1], z = P[3 * j + 2], s = d * x + e * y + g * z; return scale[j] * Math.hypot(b * z - c * y + d - s * x, c * x - a * z + e - s * y, a * y - b * x + g - s * z); }).filter((_, j) => !valid || valid[j]).sort((a, b) => a - b), q = 0.95 * (u.length - 1), k = Math.floor(q); update = (u[k] + (q - k) * (u[Math.min(u.length - 1, k + 1)] - u[k])) / h;
      }
      hist.push({ iteration: it, radius: r / h, cc, update, kept: total(keep[0]), boxed: M.reduce((s, m) => s + total(m.boxed[0]), 0) }); r = Math.max(o.radiusDecay * r, o.radiusMin * h); prev = cc; done = update < o.stopUpdate;
    }
    let final = null; if (gd) { const g = await new Guard(fr, ids, o.margin, 8, 4, start).full(); final = await damp(g, fr, i, P, L0, fr.L[i], 3 * sigma, 3 * sigma, null, true); }
    levels.push({ level: l, centres: lv.centres, work: lv.work, glob: !!lv.global, seconds: now() - tr, resample: tr - tl, history: hist, repaired: final?.count }); log(`level ${l} (${lv.global ? 'global, ' : ''}ico${lv.centres} blocks, ico${lv.work} mesh): local ${name} ${hist[0].cc.toFixed(3)} -> ${hist.at(-1).cc.toFixed(3)}, ${hist.length - 1} it, ${(now() - tr).toFixed(1)} s`);
    await o.callback?.(`level ${l}`, fr, levels.at(-1));
  }
  const Y = [(await fr.map(0, 8, 4)).Y, (await fr.map(1, 8, 4)).Y], cc = [await similarity(X, S, S[0].V), await similarity(X, S, Y[0])], seconds = now() - t0;
  log(`cc of the maps on the reference vertices, before -> after: ${cc[0].map((x, c) => `${x.toFixed(3)} -> ${cc[1][c].toFixed(3)}`).join(', ')}`);
  const local = o.levels.filter(lv => !lv.global), fields = fr.L.map((L, i) => ({ k: local[i].centres, sigma: (local[i].sigma ?? o.sigma) * spacing(local[i].centres), L }));
  return { referenceOnMoving: Y[0], movingOnReference: Y[1], G: fr.G, H: fr.H, L: fr.L, fields, levels, init, cc, seconds };
}

let cache = {};
async function blocks(lv, ring) { const key = `${lv.centres} ${lv.work} ${ring}`; if (cache.key !== key) { const { adjacency, rings } = await import('./math.js?v=457849e3'), W = icosphere(lv.work); cache = { key, ...rings(adjacency(W.F, W.V.length / 3), count(lv.centres), ring) }; } return cache; }
function frames(P) {
  const E = new Float64Array(3 * P.length);
  for (let i = 0; i < P.length / 3; i++) { const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], up = Math.abs(z) < 0.9, d = up ? z : x; let a = (up ? 0 : 1) - d * x, b = -d * y, c = (up ? 1 : 0) - d * z; const s = 1 / Math.sqrt(a * a + b * b + c * c); a *= s; b *= s; c *= s; E.set([a, b, c, y * c - z * b, z * a - x * c, x * b - y * a, x, y, z], 9 * i); }
  return E;
}
function contrast(im, { idx, num }, full, Q, n, o, weights, valid) {   // blocks with enough contrast (and centred in the masks, with half of their vertices there), and mean similarity of the blocks as they are
  const C = im[0].length, sw = weights.reduce((a, b) => a + b), sd = [0, 1].map(() => new Float64Array(n)), cc = [0, 1].map(() => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    let s = 0, l = 0; const own = [0, 0], m = num[i];
    for (let c = 0; c < C; c++) {
      const A = im[0][c], B = im[1][c], w = weights[c] / sw; let a = 0, b = 0, aa = 0, bb = 0, ab = 0; for (let p = 0; p < m; p++) { const j = idx[i * Q + p]; a += A[j]; b += B[j]; l += w * (A[j] - B[j]) ** 2; } a /= m; b /= m;
      for (let p = 0; p < m; p++) { const j = idx[i * Q + p], x = A[j] - a, y = B[j] - b; aa += x * x; bb += y * y; ab += x * y; } sd[0][i] += Math.sqrt(aa / m) / C; sd[1][i] += Math.sqrt(bb / m) / C; own[0] += w * aa; own[1] += w * bb; const r = ab / (Math.max(Math.sqrt(aa), 1e-12) * Math.max(Math.sqrt(bb), 1e-12)); s += w * (o.metric === 'cc2' ? Math.abs(r) : r);
    }
    for (const d of [0, 1]) cc[d][i] = o.metric === 'mse' ? Math.exp(-l / Math.max(own[d], 1e-12 * m)) : o.metric === 'cc2' ? s * s : Math.max(0, s);
  }
  const used = i => !valid || (valid[i] && 2 * num[i] >= full[i]), keep = (o.symmetric ? sd : [sd[0]]).map(x => { const y = x.filter((_, i) => used(i)).sort(), t = o.contrast * y[(y.length - 1) >> 1]; return Uint8Array.from(x, (v, i) => used(i) && v >= t); });
  return { keep, cc: keep.reduce((q, k, d) => { let s = 0, m = 0; for (let i = 0; i < n; i++) if (k[i]) { s += cc[d][i]; m++; } return q + s / m; }, 0) / keep.length };
}
async function similarity(X, S, Y) {
  const n = Y.length / 3, [m] = [(await X.run('sampleRange', n, { id: 1, X: Y }))], A = vertexAreas(S[0].V, S[0].F), D = joinMaps(m, n), on = [S[0].M, S[1].M ? D.pop() : null].filter(Boolean); let W = 0; for (let i = 0; i < n; i++) { if (on.some(x => x[i] < 1 - 1e-9)) A[i] = 0; W += A[i]; }
  return S[0].D.map((R, c) => { let a = 0, b = 0, aa = 0, bb = 0, ab = 0; for (let i = 0; i < n; i++) { if (A[i]) { a += A[i] * R[i]; b += A[i] * D[c][i]; } } a /= W; b /= W; for (let i = 0; i < n; i++) if (A[i]) { const x = R[i] - a, y = D[c][i] - b; aa += A[i] * x * x; bb += A[i] * y * y; ab += A[i] * x * y; } return ab / Math.sqrt(aa * bb); });
}
