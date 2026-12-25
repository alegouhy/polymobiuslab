// The heavy steps of the registration, each on a range of points or blocks, so that several threads can share them.
import { CubeGrid, Hash, KernelTable, Locator, adjacency, applyTo, count, icosphere, inverse, kernel, rings, rotation, solve, spacing, vertexAreas } from './math.js?v=b545447c';

const g = new Float64Array(6), v = new Float64Array(3), R = new Float64Array(9);

export class Field {   // velocity field: generators (ω, β) at the anchors, blended by Gaussian kernels
  constructor(P, sigma, bg = 0.1, L = new Float64Array(2 * P.length)) {   // P: the anchors
    this.P = P; this.support = Math.min(3 * sigma, Math.PI); this.bg = bg; this.set(L);
    this.grid = new CubeGrid(Math.max(2, Math.ceil(12 / this.support))); this.tab = this.grid.table(P, new Float64Array(P.length / 3).fill(this.support)); this.K = new KernelTable(sigma);
  }
  set(L) { this.L = L; this.live = L.some(x => x !== 0); }
  add(x, y, z) {
    const { ptr, items } = this.tab, P = this.P, L = this.L, T = this.K.c, max = this.K.max, sc = this.K.s, n = this.K.n, k = this.grid.cell(x, y, z);
    let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, W = this.bg;
    for (let q = ptr[k], end = ptr[k + 1]; q < end; q++) {
      const j = items[q], dx = P[3 * j] - x, dy = P[3 * j + 1] - y, dz = P[3 * j + 2] - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= max) continue;
      const t = d2 * sc; let i = t | 0; if (i >= n) i = n - 1; const u = t - i, o = 4 * i, w = T[o] + u * (T[o + 1] + u * (T[o + 2] + u * T[o + 3])), l = 6 * j;
      W += w; a += w * L[l]; b += w * L[l + 1]; c += w * L[l + 2]; d += w * L[l + 3]; e += w * L[l + 4]; f += w * L[l + 5];
    }
    W = 1 / W; g[0] += a * W; g[1] += b * W; g[2] += c * W; g[3] += d * W; g[4] += e * W; g[5] += f * W;
  }
}

function velocity(F, x, y, z) {
  g.fill(0); for (const f of F) f.add(x, y, z);
  const s = g[3] * x + g[4] * y + g[5] * z;
  v[0] = g[1] * z - g[2] * y + g[3] - s * x; v[1] = g[2] * x - g[0] * z + g[4] - s * y; v[2] = g[0] * y - g[1] * x + g[5] - s * z;
}

// Move the point i of X along the flow for a time t; the points where the velocity is evaluated are recorded in rec
function flow(F, X, i, t, steps, order, rec, at) {
  let x = X[i], y = X[i + 1], z = X[i + 2]; const h = t / steps;
  const ev = (a, b, c) => { if (rec) { rec[at++] = a; rec[at++] = b; rec[at++] = c; } velocity(F, a, b, c); };
  for (let s = 0; s < steps; s++) {
    let a, b, c, r, dx, dy, dz;
    if (order === 2) {
      ev(x, y, z); a = x + h / 2 * v[0]; b = y + h / 2 * v[1]; c = z + h / 2 * v[2]; r = 1 / Math.sqrt(a * a + b * b + c * c); ev(a * r, b * r, c * r); dx = h * v[0]; dy = h * v[1]; dz = h * v[2];
    } else {
      ev(x, y, z); dx = v[0]; dy = v[1]; dz = v[2];
      for (let k = 0; k < 3; k++) { const e = k === 2 ? h : h / 2, w = k === 2 ? 1 : 2; a = x + e * v[0]; b = y + e * v[1]; c = z + e * v[2]; r = 1 / Math.sqrt(a * a + b * b + c * c); ev(a * r, b * r, c * r); dx += w * v[0]; dy += w * v[1]; dz += w * v[2]; }
      dx *= h / 6; dy *= h / 6; dz *= h / 6;
    }
    x += dx; y += dy; z += dz; r = 1 / Math.sqrt(x * x + y * y + z * z); x *= r; y *= r; z *= r;
  }
  X[i] = x; X[i + 1] = y; X[i + 2] = z;
}

export function moved({ G, pre, fields, steps = 8, order = 4 }, X, back = false) {   // the points X through G ∘ exp(v) ∘ pre, or its inverse
  const F = fields.filter(f => f.live), [a, b] = back ? [G && inverse(G), pre && inverse(pre)] : [pre, G], Y = a ? applyTo(a, X) : X.slice();
  if (F.length) for (let i = 0; i < Y.length; i += 3) flow(F, Y, i, back ? -1 : 1, steps, order); return b ? applyTo(b, Y, Y) : Y;
}

function rodrigues(a, b, c) {   // rotation by the vector (a, b, c), in R
  const t2 = a * a + b * b + c * c, t = Math.sqrt(t2), A = t2 < 1e-8 ? 1 - t2 / 6 : Math.sin(t) / t, B = t2 < 1e-8 ? 0.5 - t2 / 24 : (1 - Math.cos(t)) / t2;
  R[0] = 1 - B * (b * b + c * c); R[1] = B * a * b - A * c; R[2] = B * a * c + A * b; R[3] = B * a * b + A * c; R[4] = 1 - B * (a * a + c * c); R[5] = B * b * c - A * a; R[6] = B * a * c - A * b; R[7] = B * b * c + A * a; R[8] = 1 - B * (a * a + b * b);
  return [A, B, t2 < 1e-8 ? 1 / 6 : (1 - A) / t2];
}

export function restrict({ idx, num, Q }, valid) {   // the blocks without the vertices that are not valid
  const out = new Int32Array(idx.length), n = new Int32Array(num.length); for (let i = 0; i < n.length; i++) for (let p = 0; p < num[i]; p++) { const j = idx[i * Q + p]; if (valid[j]) out[i * Q + n[i]++] = j; } return { idx: out, num: n, Q };
}

export class Tasks {
  constructor() { this.fields = []; this.maps = {}; this.hash = {}; this.loc = {}; }

  surfaces(S) { this.S = S; for (const s of S) if (s.M) s.D = s.D.map(D => D.map((x, i) => (s.M[i] ? x : 0))); }   // M: the mask, 1 where the maps are used, or null

  setField({ i, k, sigma, L }) {
    if (k !== undefined) this.fields[i] = new Field(icosphere(k).V.subarray(0, 3 * count(k)), sigma);
    if (L) this.fields[i].set(L);
  }

  // maps smoothed by a Gaussian and resampled on an icosphere

  smooth({ s, e, id, V, F, D, M, k, sigma }) {   // surface 0 or 1, or maps D on the icosphere k; with a mask M, the average over the mask, NaN where it is too far
    const S = V === undefined ? this.S[id] : { V, F, D, M }, X = icosphere(k).V, key = `${id} ${k} ${sigma} ${V !== undefined}`;
    if (this.hash.key !== key) this.hash = { key, h: new Hash(S.V, 3 * sigma), A: vertexAreas(S.V, S.F) };
    const { h, A } = this.hash, m = S.M, C = S.D.length, out = S.D.map(() => new Float64Array(e - s)), sum = new Float64Array(C);
    for (let i = s; i < e; i++) {
      let W = 0; sum.fill(0);
      h.each(X[3 * i], X[3 * i + 1], X[3 * i + 2], (j, d2) => { const w = A[j] * kernel(d2, sigma); W += m ? w * m[j] : w; for (let c = 0; c < C; c++) sum[c] += w * S.D[c][j]; });
      for (let c = 0; c < C; c++) out[c][i - s] = W > 0 ? sum[c] / W : m ? NaN : this.native(id).sample(S.D[c], X, i, i + 1)[0];
    }
    return { s, out };
  }
  native(id) { return this.loc[id] ||= new Locator(this.S[id].V, this.S[id].F); }
  resample({ s, e, id, k }) { const X = icosphere(k).V; return { s, out: [...this.S[id].D, ...(this.S[id].M ? [this.S[id].M] : [])].map(D => this.native(id).sample(D, X, s, e)) }; }   // the mask last
  sampleRange({ s, e, id, X }) { return { s, out: [...this.S[id].D, ...(this.S[id].M ? [this.S[id].M] : [])].map(D => this.native(id).sample(D, X, s, e)) }; }

  // exhaustive search of a rotation

  searchMaps({ k, maps, masks, cand, symmetric, weights, metric }) { const W = icosphere(k); this.rs = { metric, masks: masks.some(Boolean) ? masks.map(m => m || new Float64Array(W.V.length / 3).fill(1)) : null, u: [0, 1].map(() => new Float64Array(W.V.length / 3)), X: W.V, loc: new Locator(W.V, W.F, true), maps, cand, symmetric, weights, Y: new Float64Array(W.V.length), a: new Float64Array(W.V.length / 3), b: new Float64Array(W.V.length / 3), h: [0, 1].map(() => new Int32Array(W.V.length / 3).fill(-1)) }; }
  rotations({ s, e }) {
    const { X, loc, maps, masks, u, cand, symmetric, weights, metric, Y, a, b, h } = this.rs, n = a.length, out = new Float64Array(e - s);
    for (let i = s; i < e; i++) {
      const w = [cand[3 * i], cand[3 * i + 1], cand[3 * i + 2]], H = rotation(symmetric ? w.map(x => x / 2) : w); let q = 0, sw = 0;
      const at = symmetric ? [applyTo(inverse(H), X, Y).slice(), applyTo(H, X, Y)] : [null, applyTo(H, X, Y)];
      let on = null; if (masks) {   // compared where both masks are, which must overlap enough
        const [p, r] = masks.map((m, k) => (at[k] ? loc.sample(m, at[k], 0, n, u[k], h[k]) : m)); on = []; for (let j = 0; j < n; j++) if (p[j] >= 0.5 && r[j] >= 0.5) on.push(j); if (on.length < 0.5 * Math.min(...masks.map(m => m.reduce((s, x) => s + (x >= 0.5), 0)))) { out[i - s] = -Infinity; continue; }
      }
      const N = on ? on.length : n;
      for (let c = 0; c < weights.length; c++) {
        if (symmetric) loc.sample(maps[0][c], at[0], 0, n, a, h[0]); else a.set(maps[0][c]);
        loc.sample(maps[1][c], at[1], 0, n, b, h[1]); sw += weights[c]; let ma = 0, mb = 0, ab = 0, aa = 0, bb = 0; if (on) for (let j = 0; j < N; j++) { a[j] = a[on[j]]; b[j] = b[on[j]]; }
        if (metric === 'mse') { for (let j = 0; j < N; j++) aa += (a[j] - b[j]) ** 2; q -= weights[c] * aa / N; continue; }
        for (let j = 0; j < N; j++) { ma += a[j]; mb += b[j]; } ma /= N; mb /= N;
        for (let j = 0; j < N; j++) { const x = a[j] - ma, y = b[j] - mb; ab += x * y; aa += x * x; bb += y * y; }
        const r = ab / Math.max(Math.sqrt(aa) * Math.sqrt(bb), 1e-30); q += weights[c] * (metric === 'cc2' ? r * r : r);
      }
      out[i - s] = q / sw;
    }
    return { s, out };
  }

  // one level: blocks on the working mesh

  level({ k, work, q, maps, masks, weights, metric }) {
    const W = icosphere(work), n = count(k), r = rings(adjacency(W.F, W.V.length / 3), n, q), sw = weights.reduce((a, b) => a + b), E = new Float64Array(9 * n);
    for (let i = 0; i < n; i++) {   // frames (e1, e2, centre)
      const x = W.V[3 * i], y = W.V[3 * i + 1], z = W.V[3 * i + 2], up = Math.abs(z) < 0.9, d = up ? z : x; let a = (up ? 0 : 1) - d * x, b = -d * y, c = (up ? 1 : 0) - d * z; const s = 1 / Math.sqrt(a * a + b * b + c * c); a *= s; b *= s; c *= s;
      E.set([a, b, c, y * c - z * b, z * a - x * c, x * b - y * a, x, y, z], 9 * i);
    }
    this.lv = { n, metric, X: W.V, W, loc: this.lv?.work === work ? this.lv.loc : new Locator(W.V, W.F, true), work, ...r, maps, masks, w: weights.map(x => x / sw), E, h: spacing(k), nb: rings(adjacency(icosphere(k).F, n), n, 1), hints: [0, 1].map(() => new Int32Array(W.V.length / 3).fill(-1)) };
  }

  // both maps moved by the current transformation, on the working mesh
  images({ s, e, pre, steps, order }) {
    const { X, loc, hints, masks } = this.lv, maps = this.lv.maps.map((D, m) => (masks[m] ? [...D, masks[m]] : D)), F = this.fields.filter(f => f.live);
    return { s, out: pre.map(({ H, t }, m) => {   // with its mask, last
      if (!H) return maps[m].map(D => D.slice(s, e));
      const Y = X.slice(3 * s, 3 * e); if (F.length) for (let i = 0; i < Y.length; i += 3) flow(F, Y, i, t, steps, order);
      applyTo(H, Y, Y); const h = hints[m].subarray(s, e); return maps[m].map(D => loc.sample(D, Y, 0, e - s, undefined, h));
    }) };
  }
  setImages({ im, valid }) { this.I = im; this.part = valid ? restrict(this.lv, valid) : this.lv; }

  points(theta, i, Y, o) {   // the block i moved by its rotation
    const { X, idx, num, Q, E } = this.lv, [t1, t2, t3] = [theta[3 * i], theta[3 * i + 1], theta[3 * i + 2]], e = 9 * i;
    rodrigues(t1 * E[e + 3] - t2 * E[e] + t3 * E[e + 6], t1 * E[e + 4] - t2 * E[e + 1] + t3 * E[e + 7], t1 * E[e + 5] - t2 * E[e + 2] + t3 * E[e + 8]);
    for (let p = 0; p < num[i]; p++) { const j = 3 * idx[i * Q + p], x = X[j], y = X[j + 1], z = X[j + 2]; Y[o++] = R[0] * x + R[1] * y + R[2] * z; Y[o++] = R[3] * x + R[4] * y + R[5] * z; Y[o++] = R[6] * x + R[7] * y + R[8] * z; }
  }

  match({ s, e, r, cand, keep, iters = 8 }) {   // matches of the blocks s to e, in each direction
    const { Q, E, loc, w, metric } = this.lv, { idx, num } = this.part, mse = metric === 'mse', square = metric === 'cc2', C = w.length, dirs = keep.length, F = loc.F, CN = loc.C, N = cand ? cand.length / 3 : 0;
    const theta = keep.map(() => new Float64Array(3 * (e - s))), weight = keep.map(() => new Float64Array(e - s)), boxed = keep.map(() => new Uint8Array(e - s));
    const a = new Float64Array(C * Q), b = new Float64Array(C * Q), db = new Float64Array(3 * C * Q), face = new Int32Array(Q), trial = new Int32Array(Q), best = [0, 1].map(() => new Int32Array(Q)), faces = new Int32Array(N * Q), Y = new Float64Array(3 * Q), one = new Float64Array(3 * N * Q), th = new Float64Array(3), nw = new Float64Array(3);
    const hi = [1.5 * r, 1.5 * r, Math.PI / 6], eps = 1e-12, H = new Float64Array(9), J = new Float64Array(3), A = new Float64Array(9), u = new Float64Array(9);
    const normal = (x, n) => { for (let c = 0; c < C; c++) { let m = 0, q = 0; const o = c * Q; for (let p = 0; p < n; p++) m += x[o + p]; m /= n; for (let p = 0; p < n; p++) { x[o + p] -= m; q += x[o + p] * x[o + p]; } q = 1 / Math.max(Math.sqrt(q), eps); for (let p = 0; p < n; p++) x[o + p] *= q; } };
    for (let i = s; i < e; i++) {
      const n = num[i], o = 9 * i; if (!keep.some(k => k[i])) continue;
      const pts = (t, Y, at) => {
        const x = t[0] * E[o + 3] - t[1] * E[o] + t[2] * E[o + 6], y = t[0] * E[o + 4] - t[1] * E[o + 1] + t[2] * E[o + 7], z = t[0] * E[o + 5] - t[1] * E[o + 2] + t[2] * E[o + 8], AB = rodrigues(x, y, z), X = this.lv.X;
        for (let p = 0; p < n; p++) { const j = 3 * idx[i * Q + p], q = at + 3 * p; Y[q] = R[0] * X[j] + R[1] * X[j + 1] + R[2] * X[j + 2]; Y[q + 1] = R[3] * X[j] + R[4] * X[j + 1] + R[5] * X[j + 2]; Y[q + 2] = R[6] * X[j] + R[7] * X[j + 1] + R[8] * X[j + 2]; }
        return [x, y, z, ...AB];
      };
      if (N) for (let c = 0, f = -1; c < N; c++) { pts(cand.subarray(3 * c, 3 * c + 3), one, 3 * c * Q); for (let p = 0; p < n; p++) { const q = 3 * (c * Q + p); f = faces[c * Q + p] = loc.find(one[q], one[q + 1], one[q + 2], c ? faces[(c - 1) * Q + p] : f); } }
      for (let d = 0; d < dirs; d++) {
        if (!keep[d][i]) continue;
        const ref = this.I[d], mov = this.I[1 - d];
        for (let c = 0; c < C; c++) for (let p = 0; p < n; p++) a[c * Q + p] = ref[c][idx[i * Q + p]];
        let own = 0; if (mse) for (let c = 0; c < C; c++) { let m = 0, q = 0; for (let p = 0; p < n; p++) m += a[c * Q + p]; m /= n; for (let p = 0; p < n; p++) q += (a[c * Q + p] - m) ** 2; own += w[c] * q; } else normal(a, n);
        th.fill(0); let hint = -1;
        if (N) {
          let top = Infinity, k = 0;
          for (let c = 0; c < N; c++) {
            let l = 0;
            for (let ch = 0; ch < C; ch++) {
              const D = mov[ch]; let m = 0, q = 0, ab = 0;
              for (let p = 0; p < n; p++) { const f = faces[c * Q + p], j = 9 * f, t = 3 * (c * Q + p), x = one[t], y = one[t + 1], z = one[t + 2], b0 = CN[j] * x + CN[j + 1] * y + CN[j + 2] * z, b1 = CN[j + 3] * x + CN[j + 4] * y + CN[j + 5] * z, b2 = CN[j + 6] * x + CN[j + 7] * y + CN[j + 8] * z, val = (b0 * D[F[3 * f]] + b1 * D[F[3 * f + 1]] + b2 * D[F[3 * f + 2]]) / (b0 + b1 + b2); if (mse) { const d = val - a[ch * Q + p]; q += d * d; } else { m += val; q += val * val; ab += val * a[ch * Q + p]; } }
              l += w[ch] * (mse ? q : 2 - 2 * (square ? Math.abs(ab) : ab) / Math.max(Math.sqrt(Math.max(0, q - m * m / n)), eps));
            }
            if (l < top) { top = l; k = c; }
          }
          th.set(cand.subarray(3 * k, 3 * k + 3)); for (let p = 0; p < n; p++) face[p] = faces[k * Q + p]; hint = 0;
        }
        for (let c = 0; c < 3; c++) th[c] = Math.max(-hi[c], Math.min(hi[c], th[c]));
        const locate = (Y, from, to, first) => { for (let p = 0; p < n; p++) to[p] = loc.find(Y[3 * p], Y[3 * p + 1], Y[3 * p + 2], first ? (p ? to[p - 1] : -1) : from[p]); };
        const values = (Y, fc) => {
          for (let p = 0; p < n; p++) {
            const f = fc[p], j = 9 * f, x = Y[3 * p], y = Y[3 * p + 1], z = Y[3 * p + 2], b0 = CN[j] * x + CN[j + 1] * y + CN[j + 2] * z, b1 = CN[j + 3] * x + CN[j + 4] * y + CN[j + 5] * z, b2 = CN[j + 6] * x + CN[j + 7] * y + CN[j + 8] * z, t = 1 / (b0 + b1 + b2);
            for (let c = 0; c < C; c++) { const D = mov[c]; b[c * Q + p] = (b0 * D[F[3 * f]] + b1 * D[F[3 * f + 1]] + b2 * D[F[3 * f + 2]]) * t; }
          }
        };
        const loss = () => { if (!mse) normal(b, n); let l = 0; for (let c = 0; c < C; c++) { let q = 0, s = 1; if (square) { let ab = 0; for (let p = 0; p < n; p++) ab += a[c * Q + p] * b[c * Q + p]; if (ab < 0) s = -1; } for (let p = 0; p < n; p++) { const x = a[c * Q + p] - s * b[c * Q + p]; q += x * x; } l += w[c] * q; } return l; };
        let G = pts(th, Y, 0); locate(Y, face, face, hint < 0); values(Y, face); let L = loss(), mu = 1e-3, fresh = true;
        for (let it = 0; it < iters; it++) {
          if (fresh) {
            // derivatives of the rotated points: u × y, with u the left Jacobian of the rotation applied to each parameter
            const [x, y, z, , B, D3] = G;
            for (let k = 0; k < 3; k++) {
              const p = k === 0 ? [E[o + 3], E[o + 4], E[o + 5]] : k === 1 ? [-E[o], -E[o + 1], -E[o + 2]] : [E[o + 6], E[o + 7], E[o + 8]], c = [y * p[2] - z * p[1], z * p[0] - x * p[2], x * p[1] - y * p[0]], cc = [y * c[2] - z * c[1], z * c[0] - x * c[2], x * c[1] - y * c[0]];
              for (let q = 0; q < 3; q++) u[3 * k + q] = p[q] + B * c[q] + D3 * cc[q];
            }
            H.fill(0); J.fill(0);
            for (let ch = 0; ch < C; ch++) {
              const D = mov[ch]; let m = 0, q = 0; const md = [0, 0, 0], ad = [0, 0, 0], bd = [0, 0, 0], hh = [0, 0, 0, 0, 0, 0];
              for (let p = 0; p < n; p++) {
                const f = face[p], j = 9 * f, px = Y[3 * p], py = Y[3 * p + 1], pz = Y[3 * p + 2], v0 = D[F[3 * f]], v1 = D[F[3 * f + 1]], v2 = D[F[3 * f + 2]];
                const sx = CN[j] + CN[j + 3] + CN[j + 6], sy = CN[j + 1] + CN[j + 4] + CN[j + 7], sz = CN[j + 2] + CN[j + 5] + CN[j + 8], gx = v0 * CN[j] + v1 * CN[j + 3] + v2 * CN[j + 6], gy = v0 * CN[j + 1] + v1 * CN[j + 4] + v2 * CN[j + 7], gz = v0 * CN[j + 2] + v1 * CN[j + 5] + v2 * CN[j + 8];
                const t = 1 / (sx * px + sy * py + sz * pz), val = (gx * px + gy * py + gz * pz) * t, ax = (gx - val * sx) * t, ay = (gy - val * sy) * t, az = (gz - val * sz) * t, cx = py * az - pz * ay, cy = pz * ax - px * az, cz = px * ay - py * ax;
                b[ch * Q + p] = val; m += val; for (let k = 0; k < 3; k++) { const e = u[3 * k] * cx + u[3 * k + 1] * cy + u[3 * k + 2] * cz; db[3 * p + k] = e; md[k] += e; }
              }
              if (mse) {
                for (let p = 0; p < n; p++) { const x = w[ch] * (b[ch * Q + p] - a[ch * Q + p]), d0 = db[3 * p], d1 = db[3 * p + 1], d2 = db[3 * p + 2]; J[0] += x * d0; J[1] += x * d1; J[2] += x * d2; hh[0] += d0 * d0; hh[1] += d0 * d1; hh[2] += d0 * d2; hh[3] += d1 * d1; hh[4] += d1 * d2; hh[5] += d2 * d2; }
                H[0] += w[ch] * hh[0]; H[1] += w[ch] * hh[1]; H[2] += w[ch] * hh[2]; H[4] += w[ch] * hh[3]; H[5] += w[ch] * hh[4]; H[8] += w[ch] * hh[5]; continue;
              }
              m /= n; for (let k = 0; k < 3; k++) md[k] /= n; for (let p = 0; p < n; p++) { const x = b[ch * Q + p] - m; q += x * x; } q = Math.max(Math.sqrt(q), eps); let ab = 0;
              for (let p = 0; p < n; p++) { const x = (b[ch * Q + p] - m) / q, y = a[ch * Q + p], d0 = db[3 * p] - md[0], d1 = db[3 * p + 1] - md[1], d2 = db[3 * p + 2] - md[2]; ab += x * y; ad[0] += y * d0; ad[1] += y * d1; ad[2] += y * d2; bd[0] += x * d0; bd[1] += x * d1; bd[2] += x * d2; hh[0] += d0 * d0; hh[1] += d0 * d1; hh[2] += d0 * d2; hh[3] += d1 * d1; hh[4] += d1 * d2; hh[5] += d2 * d2; }
              const f = w[ch] / (q * q); H[0] += f * (hh[0] - bd[0] * bd[0]); H[1] += f * (hh[1] - bd[0] * bd[1]); H[2] += f * (hh[2] - bd[0] * bd[2]); H[4] += f * (hh[3] - bd[1] * bd[1]); H[5] += f * (hh[4] - bd[1] * bd[2]); H[8] += f * (hh[5] - bd[2] * bd[2]);
              const g = (square && ab < 0 ? -w[ch] : w[ch]) / q; for (let k = 0; k < 3; k++) J[k] -= g * (ad[k] - bd[k] * ab);
            }
            H[3] = H[1]; H[6] = H[2]; H[7] = H[5];
          }
          const top = 1e-9 * Math.max(H[0], H[4], H[8], 1e-30); A.set(H); nw.set(J); for (let k = 0; k < 3; k++) A[4 * k] += mu * Math.max(H[4 * k], top) + 1e-12;
          solve(A, nw, 3); let move = 0; for (let k = 0; k < 3; k++) { nw[k] = Math.max(-hi[k], Math.min(hi[k], th[k] - nw[k])); move = Math.max(move, Math.abs(nw[k] - th[k])); }
          if (move === 0) { mu *= 4; fresh = false; continue; }   // blocked by the bounds: more damping
          const G2 = pts(nw, Y, 0); locate(Y, face, trial, false); values(Y, trial); const l = loss();
          if (l < L) { th.set(nw); L = l; mu /= 3; face.set(trial); G = G2; fresh = true; } else { mu *= 4; fresh = false; }
        }
        const box = Math.abs(th[0]) >= hi[0] * (1 - 1e-6) || Math.abs(th[1]) >= hi[1] * (1 - 1e-6) || Math.abs(th[2]) >= hi[2] * (1 - 1e-6);
        theta[d].set(th, 3 * (i - s)); boxed[d][i - s] = box ? 1 : 0; weight[d][i - s] = (mse ? Math.exp(-L / Math.max(own, 1e-12 * n)) : square ? (1 - L / 2) ** 2 : Math.max(0, 1 - L / 2)) * (box ? 0.5 : 1);
      }
    }
    return { s, theta, weight, boxed };
  }

  // variant B: one Möbius transformation (rotation, and dilation along the centre) per neighbourhood of blocks

  setMatches({ theta, weight }) {
    const { n, Q } = this.lv; this.m = { weight, Y: theta.map(t => { const Y = new Float64Array(3 * n * Q); for (let i = 0; i < n; i++) this.points(t, i, Y, 3 * i * Q); return Y; }) };
  }
  fit({ s, e, iters = 2, outlier = 3 }) {
    const { X, idx, num, Q, nb } = this.lv, N = nb.Q * Q, P = new Float64Array(3 * N), Z = new Float64Array(3 * N), w = new Float64Array(N), err = new Float64Array(N), res = this.m.Y.map(() => ({ L: new Float64Array(6 * (e - s)), conf: new Float64Array(e - s) }));
    for (let d = 0; d < res.length; d++) for (let i = s; i < e; i++) {
      const c = [X[3 * i], X[3 * i + 1], X[3 * i + 2]]; let n = 0, sum = 0;
      for (let q = 0; q < nb.num[i]; q++) { const j = nb.idx[i * nb.Q + q], l = this.m.weight[d][j]; for (let p = 0; p < num[j]; p++, n++) { const o = 3 * idx[j * Q + p], y = 3 * (j * Q + p); for (let k = 0; k < 3; k++) { P[3 * n + k] = X[o + k]; Z[3 * n + k] = this.m.Y[d][y + k]; } w[n] = l; sum += l; } }
      if (!(sum > 0)) continue;
      let p = fitMobius(P, Z, w, n, c, iters, err), a = 0, b = 0;
      for (let q = 0; q < n; q++) { a += w[q] * err[q]; b += w[q]; } const eb = Math.max(outlier * Math.max(a / b, 1e-300), 1e-300); b = 0;
      for (let q = 0; q < n; q++) { w[q] *= Math.exp(-err[q] / eb); b += w[q]; }
      p = fitMobius(P, Z, w, n, c, iters, null); res[d].L.set([p[0], p[1], p[2], p[3] * c[0], p[3] * c[1], p[3] * c[2]], 6 * (i - s)); res[d].conf[i - s] = b / n;
    }
    return { s, res };
  }

  // the vertices of a surface moved by the current transformation; what is needed to update a part of them is kept

  map({ s, e, key, id, pre, post, t, steps, order, version }) {
    const F = this.fields.filter(f => f.live), ev = order === 2 ? 2 * steps : 4 * steps, Y = applyTo(pre, this.S[id].V.subarray(3 * s, 3 * e)), rec = F.length ? new Float32Array(3 * ev * (e - s)) : null;
    if (F.length) for (let i = 0; i < e - s; i++) flow(F, Y, 3 * i, t, steps, order, rec, 3 * ev * i);
    if (this.maps[key]?.version !== version) this.maps[key] = { version, parts: [] };
    this.maps[key].parts.push({ s, e, rec }); return { s, out: applyTo(post, Y) };
  }
  remap({ key, id, pre, post, t, steps, order, version, near, support }) {   // the vertices whose paths pass near the given centres
    const M = this.maps[key], F = this.fields.filter(f => f.live), ev = order === 2 ? 2 * steps : 4 * steps, h = new Hash(near, support), idx = [], V = this.S[id].V, hit = () => true; if (!M) return null;
    M.version = version;
    for (const { s, e, rec } of M.parts) for (let i = s; i < e; i++) for (let q = 3 * ev * (i - s), end = q + 3 * ev; q < end; q += 3) if (h.each(rec[q], rec[q + 1], rec[q + 2], hit)) { idx.push(i, s); break; }
    const Y = new Float64Array(idx.length / 2 * 3), id2 = new Int32Array(idx.length / 2), by = new Map(M.parts.map(p => [p.s, p.rec]));
    for (let k = 0; k < id2.length; k++) { const i = id2[k] = idx[2 * k], s = idx[2 * k + 1]; Y[3 * k] = V[3 * i]; Y[3 * k + 1] = V[3 * i + 1]; Y[3 * k + 2] = V[3 * i + 2]; const y = Y.subarray(3 * k, 3 * k + 3); applyTo(pre, y, y); flow(F, y, 0, t, steps, order, by.get(s), 3 * ev * (i - s)); }
    return { idx: id2, Y: applyTo(post, Y, Y) };
  }
}

function fitMobius(P, Q, w, n, c, iters, err) {   // parameters (ω, κ), with β = κ c
  const H = new Float64Array(16), J = new Float64Array(4), b = new Float64Array(12), u = new Float64Array(12), p = new Float64Array(4);
  const add = (l, r0, r1, r2, sign) => { for (let i = 0; i < 4; i++) { J[i] += sign * l * (b[3 * i] * r0 + b[3 * i + 1] * r1 + b[3 * i + 2] * r2); for (let j = i; j < 4; j++) H[4 * i + j] += l * (b[3 * i] * b[3 * j] + b[3 * i + 1] * b[3 * j + 1] + b[3 * i + 2] * b[3 * j + 2]); } };
  const step = () => { for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) H[4 * i + j] = H[4 * j + i]; const d = 1e-6 * Math.max((H[0] + H[5] + H[10] + H[15]) / 4, 1e-30) + 1e-18; for (let i = 0; i < 4; i++) H[5 * i] += d; solve(H, J, 4); };
  const basis = (x, y, z, u) => { for (let k = 0; k < 4; k++) { const o = 6 * k, s = u[o + 3] * x + u[o + 4] * y + u[o + 5] * z; b[3 * k] = u[o + 1] * z - u[o + 2] * y + u[o + 3] - s * x; b[3 * k + 1] = u[o + 2] * x - u[o] * z + u[o + 4] - s * y; b[3 * k + 2] = u[o] * y - u[o + 1] * x + u[o + 5] - s * z; } };
  const D = Float64Array.of(1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, c[0], c[1], c[2]);
  for (let i = 0; i < n; i++) {   // start: linear fit of the motions seen in the tangent planes
    const l = w[i]; if (l === 0) continue; const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], q = Math.max(-1, Math.min(1, x * Q[3 * i] + y * Q[3 * i + 1] + z * Q[3 * i + 2])); let a = Q[3 * i] - q * x, e = Q[3 * i + 1] - q * y, f = Q[3 * i + 2] - q * z; const r = Math.sqrt(a * a + e * e + f * f), k = r > 1e-300 ? Math.acos(q) / r : 0;
    basis(x, y, z, D); add(l, a * k, e * k, f * k, 1);
  }
  step(); p.set(J);
  for (let it = 0; it <= iters; it++) {
    if (it === iters && !err) break;
    const om = [p[0], p[1], p[2]], be = [p[3] * c[0], p[3] * c[1], p[3] * c[2]], E = expSmall(om, be), T = new Float64Array(24); H.fill(0); J.fill(0);
    if (it < iters) for (let k = 0; k < 4; k++) {   // left Jacobian of the exponential
      let a = Array.from(D.subarray(6 * k, 6 * k + 6)); for (let m = 1, f = 1; m <= 14; m++) { for (let j = 0; j < 6; j++) T[6 * k + j] += a[j] * f; f /= m + 1; const [x, y, z, r, s, t] = a; a = [om[1] * z - om[2] * y - be[1] * t + be[2] * s, om[2] * x - om[0] * z - be[2] * r + be[0] * t, om[0] * y - om[1] * x - be[0] * s + be[1] * r, om[1] * t - om[2] * s + be[1] * z - be[2] * y, om[2] * r - om[0] * t + be[2] * x - be[0] * z, om[0] * s - om[1] * r + be[0] * y - be[1] * x]; }
    }
    for (let i = 0; i < n; i++) {
      const l = w[i]; if (l === 0 && !err) continue; const px = P[3 * i], py = P[3 * i + 1], pz = P[3 * i + 2]; let x = E[0] * px + E[1] * py + E[2] * pz + E[3], y = E[4] * px + E[5] * py + E[6] * pz + E[7], z = E[8] * px + E[9] * py + E[10] * pz + E[11]; const s = 1 / Math.sqrt(x * x + y * y + z * z); x *= s; y *= s; z *= s;
      const a = x - Q[3 * i], e = y - Q[3 * i + 1], f = z - Q[3 * i + 2], r2 = a * a + e * e + f * f, r = Math.sqrt(r2);   // chord, brought to the geodesic distance
      const as = r < 1e-3 ? 1 + r2 / 24 + 3 * r2 * r2 / 640 : 2 * Math.asin(Math.min(1, r / 2)) / r; if (it === iters) { err[i] = r2 * as * as; continue; }
      const da = r < 1e-3 ? 1 / 12 + 3 * r2 / 160 : (1 / Math.sqrt(1 - r2 / 4) - as) / r2;   // derivative of the factor, divided by the chord
      basis(x, y, z, T); for (let k = 0; k < 4; k++) { const o = 3 * k, q = da * (a * b[o] + e * b[o + 1] + f * b[o + 2]); b[o] = as * b[o] + a * q; b[o + 1] = as * b[o + 1] + e * q; b[o + 2] = as * b[o + 2] + f * q; }
      add(l, as * a, as * e, as * f, 1);
    }
    if (it < iters) { step(); for (let k = 0; k < 4; k++) p[k] -= J[k]; }
  }
  return p;
}
function expSmall(w, b) {   // exponential of a generator by its series in the 4x4 matrices
  const A = Float64Array.of(0, -w[2], w[1], b[0], w[2], 0, -w[0], b[1], -w[1], w[0], 0, b[2], b[0], b[1], b[2], 0), E = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1); let T = E.slice();
  for (let k = 1; k <= 16; k++) { const N = new Float64Array(16); let m = 0; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const s = (T[4 * i] * A[j] + T[4 * i + 1] * A[4 + j] + T[4 * i + 2] * A[8 + j] + T[4 * i + 3] * A[12 + j]) / k; N[4 * i + j] = s; E[4 * i + j] += s; m = Math.max(m, Math.abs(s)); } T = N; if (m < 1e-17) break; }
  return E;
}
