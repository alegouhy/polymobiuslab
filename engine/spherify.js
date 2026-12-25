// Maps of a closed surface of genus 0 to the unit sphere: conformal, or with the least distortion of both areas and shapes
import { applyTo, det3, expm, vertexAreas } from './math.js?v=b545447c';
import { Solver, restrict, solveFixed } from './sparse.js?v=b545447c';
import { Mesh, alignment, centred, median, total, turn } from './surface.js?v=b545447c';

const unit = X => { for (let i = 0; i < X.length; i += 3) { const r = 1 / Math.max(Math.sqrt(X[i] ** 2 + X[i + 1] ** 2 + X[i + 2] ** 2), 1e-300); X[i] *= r; X[i + 1] *= r; X[i + 2] *= r; } return X; };
const turned = (X, F) => { const out = new Uint8Array(F.length / 3); for (let f = 0; f < out.length; f++) out[f] = det3(X, F[3 * f], F[3 * f + 1], F[3 * f + 2]) <= 0 ? 1 : 0; return out; };

export function unfold(X, mesh, rings = 2, rounds = 8) {   // smooths the neighbourhood of the triangles turned over
  const { F, n, ptr, idx } = mesh, L = mesh.uniform();
  for (let r = 0; r < rounds; r++) {
    const bad = turned(X, F); if (!bad.includes(1)) break;
    let v = new Uint8Array(n); bad.forEach((b, f) => { if (b) for (let k = 0; k < 3; k++) v[F[3 * f + k]] = 1; });
    for (let k = 0; k < rings + 2 * r; k++) { const w = v.slice(); for (let i = 0; i < n; i++) if (v[i]) for (let e = ptr[i]; e < ptr[i + 1]; e++) w[idx[e]] = 1; v = w; }
    solveFixed(L, v, X, 3); for (let i = 0; i < n; i++) if (v[i]) unit(X.subarray(3 * i, 3 * i + 3));
  }
  return X;
}

export function conformal(V0, F, { region = 0.1, align = true, mesh = new Mesh(F, V0.length / 3) } = {}) {
  const V = centred(V0), n = V.length / 3, m = F.length / 3, L = mesh.laplacian(V), area = new Float64Array(m), round = new Float64Array(m), at = (i, k) => V[3 * i + k], dist = (i, j) => Math.hypot(at(i, 0) - at(j, 0), at(i, 1) - at(j, 1), at(i, 2) - at(j, 2));
  for (let f = 0; f < m; f++) {
    const [a, b, c] = F.subarray(3 * f, 3 * f + 3), u = [0, 1, 2].map(k => at(b, k) - at(a, k)), v = [0, 1, 2].map(k => at(c, k) - at(a, k)); area[f] = 0.5 * Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); round[f] = 4 * Math.sqrt(3) * area[f] / (dist(a, b) ** 2 + dist(b, c) ** 2 + dist(c, a) ** 2);
  }
  const mid = median(area); let f0 = 0, top = -1; for (let f = 0; f < m; f++) { const q = area[f] >= mid ? round[f] : 0; if (q > top) { top = q; f0 = f; } }
  // the pole: a dipole at the most regular of the large triangles
  const [a, b, c] = F.subarray(3 * f0, 3 * f0 + 3), ab = dist(a, b); let t = 0; for (let k = 0; k < 3; k++) t += (at(c, k) - at(a, k)) * (at(b, k) - at(a, k)) / ab ** 2;
  const ce = Math.hypot(...[0, 1, 2].map(k => at(c, k) - at(a, k) - t * (at(b, k) - at(a, k)))), rhs = [new Float64Array(n), new Float64Array(n)]; rhs[0][a] = -1 / ab; rhs[0][b] = 1 / ab; rhs[1][a] = (1 - t) / ce; rhs[1][b] = t / ce; rhs[1][c] = -1 / ce;
  let pin = (a + 1) % n; if ([a, b, c].includes(pin)) pin = (Math.max(a, b, c) + 1) % n;
  const keep = new Uint8Array(n).fill(1); keep[pin] = 0; const R = restrict(L, keep), S = new Solver(R).factor(R.val, R.diag), z = rhs.map(r => { const x = S.solve(R.free.map(v => r[v])), y = new Float64Array(n); R.free.forEach((v, i) => { y[v] = x[i]; }); const q = median(y); return y.map(v => v - q); });
  const s = 1 / median(z[0].map((x, i) => Math.hypot(x, z[1][i]))), X = new Float64Array(3 * n); for (let i = 0; i < n; i++) { const x = z[0][i] * s, y = z[1][i] * s, r2 = x * x + y * y; X.set([2 * x / (1 + r2), 2 * y / (1 + r2), (r2 - 1) / (1 + r2)], 3 * i); }
  const signs = new Float64Array(m); for (let f = 0; f < m; f++) signs[f] = det3(X, F[3 * f], F[3 * f + 1], F[3 * f + 2]); if (median(signs) < 0) for (let i = 0; i < n; i++) X[3 * i + 1] *= -1;
  if (region > 0) {   // the vertices nearest to the pole again, seen from the opposite one
    const o = new Uint32Array(n).map((_, i) => i).sort((i, j) => X[3 * j + 2] - X[3 * i + 2] || i - j), near = new Uint8Array(n); for (let i = 0; i < Math.max(3, Math.floor(region * n)); i++) near[o[i]] = 1;
    const w = new Float64Array(2 * n); for (let i = 0; i < n; i++) if (!near[i]) { const d = 1 / Math.max(1 + X[3 * i + 2], 1e-300); w[2 * i] = -X[3 * i] * d; w[2 * i + 1] = -X[3 * i + 1] * d; }
    solveFixed(L, near, w, 2); for (let i = 0; i < n; i++) { const x = w[2 * i], y = w[2 * i + 1], r2 = x * x + y * y; X.set([-2 * x / (1 + r2), -2 * y / (1 + r2), (1 - r2) / (1 + r2)], 3 * i); }
  }
  unfold(unit(X), mesh); const A = vertexAreas(V, F), W = total(A); let Y = X;
  for (let k = 0; k < 200; k++) { const g = [0, 0, 0]; for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) g[q] += A[i] * Y[3 * i + q] / W; if (Math.hypot(...g) < 1e-10) break; Y = applyTo(expm([0, 0, 0], g.map(x => -x)), Y); }   // the areas balanced by a Möbius transformation
  return align ? turn(alignment(Y, V, A, false), Y) : Y;
}

class Distortion {   // mean of (s1² + s2² + 1/s1² + 1/s2²) / 4 over the surface, s1 and s2 the stretches of a triangle; beyond cap, through its logarithm
  constructor(V, F, cap = 100, thin = 0.15) {
    const m = F.length / 3, h = Math.sqrt(0.75), T = []; Object.assign(this, { F, cap, m, A: new Float64Array(m), aa: new Float64Array(m), ab: new Float64Array(m), bb: new Float64Array(m) });
    for (let f = 0; f < m; f++) {   // metric of each triangle, compared with an equilateral one; slivers are thickened
      const [a, b, c] = [3 * F[3 * f], 3 * F[3 * f + 1], 3 * F[3 * f + 2]], u = [0, 1, 2].map(k => V[b + k] - V[a + k]), v = [0, 1, 2].map(k => V[c + k] - V[a + k]), E = u.reduce((s, x) => s + x * x, 0), G = u.reduce((s, x, k) => s + x * v[k], 0), H = v.reduce((s, x) => s + x * x, 0);
      const p = E, q = (G - E / 2) / h, r = (H - G + E / 4) / (h * h), d = Math.hypot((p - r) / 2, q), l1 = (p + r) / 2 + d, l0 = d > 0 ? Math.max(0, (p * r - q * q) / l1) : l1, x = d > 0 ? 0.5 * Math.atan2(2 * q, p - r) : 0; T.push([l0, l1, Math.cos(x), Math.sin(x)]);
    }
    const least = 1e-6 * median(T.map(t => t[1]));
    T.forEach(([l0, l1, c, s], f) => { const t = Math.max(l1, least), b = Math.max(l0, thin * thin * t), p = t * c * c + b * s * s, q = (t - b) * c * s, r = t * s * s + b * c * c; this.aa[f] = p; this.ab[f] = p / 2 + h * q; this.bb[f] = p / 4 + h * q + h * h * r; this.A[f] = Math.sqrt(this.aa[f] * this.bb[f] - this.ab[f] ** 2) / 2; });
    const k = 4 * Math.PI / total(this.A); for (const x of [this.A, this.aa, this.ab, this.bb]) for (let f = 0; f < m; f++) x[f] *= k; this.t = new Float64Array(9);
  }
  terms(X, f) {
    const { F, A, aa, ab, bb, t } = this, a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2]; let uu = 0, uv = 0, vv = 0; for (let k = 0; k < 3; k++) { const u = X[b + k] - X[a + k], v = X[c + k] - X[a + k]; uu += u * u; uv += u * v; vv += v * v; }
    const q = 4 * A[f] * A[f], s = (bb[f] * uu - 2 * ab[f] * uv + aa[f] * vv) / q, r = q / Math.max(uu * vv - uv * uv, 1e-300); t[0] = uu; t[1] = uv; t[2] = vv; t[3] = s; t[4] = r; return s * (1 + r) / 4;
  }
  energy(X) { let s = 0; for (let f = 0; f < this.m; f++) { const e = this.terms(X, f); s += this.A[f] * (e < this.cap ? e : this.cap * (1 + Math.log(e / this.cap))); } return s / (4 * Math.PI); }
  gradient(X) {
    const g = new Float64Array(X.length), { F, A, aa, ab, bb, t } = this;
    for (let f = 0; f < this.m; f++) {
      const e = this.terms(X, f), [uu, uv, vv, s, r] = t, w = A[f] * Math.min(1, this.cap / e) / (16 * Math.PI), d = A[f] * A[f], p = w * (1 + r) / (2 * d), q = 2 * w * s * r * r / (4 * d), a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2], pu = p * bb[f] - q * vv, pw = p * ab[f] - q * uv, pv = p * aa[f] - q * uu;
      for (let k = 0; k < 3; k++) { const u = X[b + k] - X[a + k], v = X[c + k] - X[a + k], x = pu * u - pw * v, y = pv * v - pw * u; g[a + k] -= x + y; g[b + k] += x; g[c + k] += y; }
    }
    return tangent(g, X);
  }
  preconditioner(X, mesh, solver) {   // Laplacian of the sphere, each triangle weighted by the stiffness of its energy
    const w = new Float64Array(this.m), M = new Float64Array(mesh.n), k = 1 / (4 * Math.PI); for (let f = 0; f < this.m; f++) { const e = this.terms(X, f); w[f] = 2 * Math.sqrt(this.t[4]) * Math.min(e, this.cap) * k; for (let q = 0; q < 3; q++) M[this.F[3 * f + q]] += this.A[f] / 3 * k; }
    const L = mesh.laplacian(X, w); return solver.factor(L.val, L.diag.map((x, i) => x + M[i]));
  }
}
function tangent(g, X) { for (let i = 0; i < X.length; i += 3) { const s = g[i] * X[i] + g[i + 1] * X[i + 1] + g[i + 2] * X[i + 2]; g[i] -= s * X[i]; g[i + 1] -= s * X[i + 1]; g[i + 2] -= s * X[i + 2]; } return g; }
const inner = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export function minDistortion(V, F, { align = true, iters = 100, tol = 5e-4, progress } = {}) {   // preconditioned L-BFGS from the conformal map, without new flips
  const mesh = new Mesh(F, V.length / 3), E = new Distortion(V, F), solver = new Solver(mesh), n = V.length / 3; let X = conformal(V, F, { align: false, mesh });
  const flips = turned(X, F), split = b => [0, 1, 2].map(k => Float64Array.from({ length: n }, (_, i) => b[3 * i + k])); let e = E.energy(X), g = E.gradient(X), step = 1, age = null, P, memory = []; const past = [e];
  for (let i = 0; i < iters; i++) {
    progress?.(i); if (age === null || age === 10 || (step < 0.1 && age)) { P = E.preconditioner(X, mesh, solver); memory = []; age = 0; } age++;
    const q = g.slice(), a = []; for (const [s, y, r] of memory.slice().reverse()) { const c = r * inner(s, q); a.push(c); for (let j = 0; j < q.length; j++) q[j] -= c * y[j]; }
    const x = split(q).map(b => P.solve(b)), d = new Float64Array(3 * n); for (let j = 0; j < n; j++) for (let k = 0; k < 3; k++) d[3 * j + k] = x[k][j];
    a.reverse(); memory.forEach(([s, y, r], k) => { const c = a[k] - r * inner(y, d); for (let j = 0; j < d.length; j++) d[j] += c * s[j]; });
    tangent(d, X); let most = 0; for (let j = 0; j < d.length; j++) d[j] = -d[j]; for (let j = 0; j < d.length; j += 3) most = Math.max(most, Math.hypot(d[j], d[j + 1], d[j + 2]));
    const slope = inner(g, d); step = Math.min(1, 0.3 / Math.max(most, 1e-300)); let Y = null, f = 0;
    for (; step > 1e-8; step /= 2) { const Z = unit(X.map((v, j) => v + step * d[j])); if (turned(Z, F).some((b, j) => b && !flips[j])) continue; f = E.energy(Z); if (f <= e + 1e-4 * step * slope) { Y = Z; break; } }
    if (!Y) { if (age === 1) break; step = 0; continue; }
    const h = E.gradient(Y), s = tangent(Y.map((v, j) => v - X[j]), Y), y = tangent(g.slice(), Y).map((v, j) => h[j] - v), c = inner(s, y); if (c > 0) memory = [...memory, [s, y, 1 / c]].slice(-6);
    X = Y; g = h; e = f; past.push(e); if (past.length > 10 && past.at(-11) - e < tol * e) break;
  }
  return align ? turn(alignment(X, V, vertexAreas(V, F), false), X) : X;
}
