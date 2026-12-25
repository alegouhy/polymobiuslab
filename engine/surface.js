// Closed surfaces: orientation and checks, cotangent Laplacian, areas, distortion of a map to the sphere
import { adjacency, vertexAreas } from './math.js?v=457849e3';

const pairs = (F, n) => { const k = new Float64Array(F.length); for (let f = 0; f < F.length; f += 3) for (let e = 0; e < 3; e++) { const a = F[f + e], b = F[f + (e + 1) % 3]; k[f + e] = Math.min(a, b) * n + Math.max(a, b); } return k; };
export function orient(F, n) {   // the triangles with consistent orientations, that of the majority; as they are if the surface is not closed
  const m = F.length / 3, H = 3 * m, mate = new Int32Array(H).fill(-1), next = h => h - h % 3 + (h + 1) % 3, low = h => Math.min(F[h], F[next(h)]), high = h => Math.max(F[h], F[next(h)]), ptr = new Int32Array(n + 1), item = new Int32Array(H);
  for (let h = 0; h < H; h++) ptr[low(h) + 1]++; for (let i = 0; i < n; i++) ptr[i + 1] += ptr[i]; const at = ptr.slice(); for (let h = 0; h < H; h++) item[at[low(h)]++] = h;
  for (let v = 0; v < n; v++) for (let i = ptr[v]; i < ptr[v + 1]; i++) { let k = 0; const h = item[i]; for (let j = ptr[v]; j < ptr[v + 1]; j++) if (j !== i && high(item[j]) === high(h)) { k++; mate[h] = item[j]; } if (k !== 1) return F; }
  const sign = new Int8Array(m), dir = h => (F[h] < F[next(h)] ? 1 : -1), G = F.slice();
  for (let s = 0; s < m; s++) if (!sign[s]) {
    const q = [s]; sign[s] = 1; let sum = 1; for (let a = 0; a < q.length; a++) for (let e = 0; e < 3; e++) { const h = 3 * q[a] + e, g = mate[h], f = (g / 3) | 0; if (!sign[f]) { sum += sign[f] = dir(h) === dir(g) ? -sign[q[a]] : sign[q[a]]; q.push(f); } }
    for (const f of q) if (sum < 0 ? sign[f] > 0 : sign[f] < 0) { G[3 * f] = F[3 * f + 2]; G[3 * f + 2] = F[3 * f]; }
  }
  return G;
}

export function check(F, n) {   // the surface must be closed, connected, consistently oriented and of genus 0
  if (!F.length) throw new Error('the surface needs triangles');
  const used = new Uint8Array(n); let bad = 0, free = n; for (let f = 0; f < F.length; f += 3) { const [a, b, c] = [F[f], F[f + 1], F[f + 2]]; if (Math.min(a, b, c) < 0 || Math.max(a, b, c) >= n) throw new Error(`triangles refer to vertices outside 0..${n - 1}`); if (a === b || b === c || c === a) bad++; for (const v of [a, b, c]) if (!used[v]) { used[v] = 1; free--; } }
  if (bad) throw new Error(`${bad} degenerate triangles (a vertex repeated)`); if (free) throw new Error(`${free} vertices belong to no triangle`);
  const key = pairs(F, n), s = key.slice().sort(); let one = 0, many = 0, E = 0; for (let i = 0, j; i < s.length; i = j) { for (j = i + 1; j < s.length && s[j] === s[i]; j++); E++; if (j - i === 1) one++; if (j - i > 2) many++; }
  if (one) throw new Error(`the surface is not closed: ${one} edges belong to a single triangle (holes or a cut, e.g. of the medial wall)`);
  if (many) throw new Error(`the surface is not manifold: ${many} edges belong to more than two triangles`);
  const way = key.map((k, i) => 2 * k + (F[i] < F[i - i % 3 + (i + 1) % 3] ? 1 : 0)).sort(); let twice = 0; for (let i = 1; i < way.length; i++) if (way[i] === way[i - 1]) twice++;
  if (twice) throw new Error(`the triangles are not consistently oriented (${twice} edges traversed twice in the same direction)`);
  const { ptr, idx } = adjacency(F, n), seen = new Uint8Array(n); let k = 0; for (let v = 0; v < n; v++) if (!seen[v]) { k++; const q = [v]; seen[v] = 1; while (q.length) { const a = q.pop(); for (let e = ptr[a]; e < ptr[a + 1]; e++) if (!seen[idx[e]]) { seen[idx[e]] = 1; q.push(idx[e]); } } }
  if (k > 1) throw new Error(`the surface has ${k} connected components; keep only the cortical one`);
  const chi = n - E + F.length / 3; if (chi !== 2) throw new Error(`the surface has genus ${Math.floor((2 - chi) / 2)} (Euler characteristic ${chi}, 2 expected): it has handles, e.g. uncorrected topological defects`);
}

export class Mesh {   // the neighbours of the vertices, and where the edges of each triangle are among them
  constructor(F, n) {
    this.F = F; this.n = n; const { ptr, idx } = adjacency(F, n); this.ptr = ptr; this.idx = idx; this.slot = new Int32Array(2 * F.length);
    const at = (i, j) => { let e = ptr[i]; while (idx[e] !== j) e++; return e; }; for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) { const i = F[f + (k + 1) % 3], j = F[f + (k + 2) % 3]; this.slot[2 * (f + k)] = at(i, j); this.slot[2 * (f + k) + 1] = at(j, i); }
  }
  laplacian(V, w = null) {   // cotangent weights, times w for each triangle
    const { F, n, ptr, idx, slot } = this, val = new Float64Array(idx.length), diag = new Float64Array(n);
    for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) {
      const o = 3 * F[f + k], i = F[f + (k + 1) % 3], j = F[f + (k + 2) % 3], ux = V[3 * i] - V[o], uy = V[3 * i + 1] - V[o + 1], uz = V[3 * i + 2] - V[o + 2], vx = V[3 * j] - V[o], vy = V[3 * j + 1] - V[o + 1], vz = V[3 * j + 2] - V[o + 2], a = uy * vz - uz * vy, b = uz * vx - ux * vz, c = ux * vy - uy * vx;
      const cot = 0.5 * (w ? w[f / 3] : 1) * (ux * vx + uy * vy + uz * vz) / Math.max(Math.sqrt(a * a + b * b + c * c), 1e-300); val[slot[2 * (f + k)]] -= cot; val[slot[2 * (f + k) + 1]] -= cot; diag[i] += cot; diag[j] += cot;
    }
    return { n, ptr, idx, val, diag };
  }
  uniform() { return { n: this.n, ptr: this.ptr, idx: this.idx, val: new Float64Array(this.idx.length).fill(-1), diag: Float64Array.from({ length: this.n }, (_, i) => this.ptr[i + 1] - this.ptr[i]) }; }
}

export const median = a => { const s = Float64Array.from(a).sort(), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
export const total = a => { let s = 0; for (const x of a) s += x; return s; };

export function centred(V, A = null) {   // minus the mean of the vertices, weighted by A if given
  const c = [0, 0, 0], n = V.length / 3; let w = 0; for (let i = 0; i < n; i++) { const a = A ? A[i] : 1; w += a; for (let k = 0; k < 3; k++) c[k] += a * V[3 * i + k]; } return V.map((x, i) => x - c[i % 3] / w);
}
const CLAMP = 6 * Math.log(2);
export function areaChange(V, F, X) {   // log of the ratio of the vertex areas on X to those on V, both with the same total
  const a = vertexAreas(V, F), b = vertexAreas(X, F), r = total(a) / total(b); return a.map((x, i) => Math.log(Math.max(b[i] * r, 1e-300) / Math.max(x, 1e-300)));
}
export function areaChangeGradient(V, F, X) {   // norm of the gradient on V of the log area change to X: that of the triangles averaged to the vertices (without those turned over), then derived in each triangle and averaged again
  const n = V.length / 3, m = F.length / 3, f = new Float64Array(n), w = new Float64Array(n), out = new Float64Array(n), W = new Float64Array(n), cross = (Y, i) => { const a = 3 * F[i], b = 3 * F[i + 1], c = 3 * F[i + 2], x = Y[b] - Y[a], y = Y[b + 1] - Y[a + 1], z = Y[b + 2] - Y[a + 2], u = Y[c] - Y[a], v = Y[c + 1] - Y[a + 1], t = Y[c + 2] - Y[a + 2], N = [y * t - z * v, z * u - x * t, x * v - y * u]; return [Math.hypot(...N), N[0] * Y[a] + N[1] * Y[a + 1] + N[2] * Y[a + 2] > 0]; };
  const A = new Float64Array(m), r = total(vertexAreas(V, F)) / total(vertexAreas(X, F)); for (let i = 0; i < 3 * m; i += 3) { const [a, up] = cross(V, i), [b, on] = cross(X, i); A[i / 3] = a; if (up !== on) continue; const l = Math.max(-CLAMP, Math.min(CLAMP, Math.log(Math.max(r * b, 1e-300) / Math.max(a, 1e-300)))); for (let e = 0; e < 3; e++) { f[F[i + e]] += a * l; w[F[i + e]] += a; } }
  for (let i = 0; i < n; i++) f[i] /= Math.max(w[i], 1e-300);
  const per = new Float64Array(m);
  for (let i = 0; i < 3 * m; i += 3) { const a = 3 * F[i], b = 3 * F[i + 1], c = 3 * F[i + 2], p = f[F[i + 1]] - f[F[i]], q = f[F[i + 2]] - f[F[i]], s = Math.max(A[i / 3], 1e-300); let g = 0; for (let k = 0; k < 3; k++) g += (p * (V[c + k] - V[a + k]) - q * (V[b + k] - V[a + k])) ** 2; per[i / 3] = Math.sqrt(g) / s; for (let e = 0; e < 3; e++) { out[F[i + e]] += A[i / 3] * per[i / 3]; W[F[i + e]] += A[i / 3]; } }
  return { vertices: out.map((x, i) => x / Math.max(W[i], 1e-300)), triangles: per, areas: A };
}
export function shapeChange(V, F, X) {   // log of the ratio of the two stretches of each triangle, from V to X
  const out = new Float64Array(F.length / 3), form = (Y, f) => { const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2], x = Y[b] - Y[a], y = Y[b + 1] - Y[a + 1], z = Y[b + 2] - Y[a + 2], u = Y[c] - Y[a], v = Y[c + 1] - Y[a + 1], w = Y[c + 2] - Y[a + 2]; return [x * x + y * y + z * z, x * u + y * v + z * w, u * u + v * v + w * w, Math.max(Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u), 1e-300)]; };
  for (let f = 0; f < F.length; f += 3) { const [a, b, c, s] = form(V, f), [p, q, r, t] = form(X, f); out[f / 3] = Math.acosh(Math.max(1, (c * p - 2 * b * q + a * r) / (s * t) / 2)); } return out;
}
export function alignment(X, V, A, weighted = true) {   // rotation that best turns the points X towards the directions of V, by quaternions (row-major)
  const C = centred(V, weighted ? A : null), H = new Float64Array(9); for (let i = 0; i < A.length; i++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) H[3 * a + b] += A[i] * X[3 * i + a] * C[3 * i + b];
  const s = Math.max(...H.map(Math.abs)) || 1, [a, b, c, d, e, f, g, h, i] = H.map(x => x / s), M = [[a + e + i, f - h, g - c, b - d], [f - h, a - e - i, b + d, c + g], [g - c, b + d, e - a - i, f + h], [b - d, c + g, f + h, i - a - e]], Q = [0, 1, 2, 3].map(r => [0, 1, 2, 3].map(k => +(r === k)));
  for (let k = 0; k < 60; k++) for (let p = 0; p < 3; p++) for (let q = p + 1; q < 4; q++) if (Math.abs(M[p][q]) > 1e-300) {   // Jacobi
    const t0 = (M[q][q] - M[p][p]) / (2 * M[p][q]), t = (t0 >= 0 ? 1 : -1) / (Math.abs(t0) + Math.sqrt(1 + t0 * t0)), co = 1 / Math.sqrt(1 + t * t), si = t * co;
    for (let r = 0; r < 4; r++) { const x = M[r][p], y = M[r][q]; M[r][p] = co * x - si * y; M[r][q] = si * x + co * y; } for (let r = 0; r < 4; r++) { const x = M[p][r], y = M[q][r]; M[p][r] = co * x - si * y; M[q][r] = si * x + co * y; const u = Q[r][p], v = Q[r][q]; Q[r][p] = co * u - si * v; Q[r][q] = si * u + co * v; }
  }
  const j = [0, 1, 2, 3].reduce((m, k) => (M[k][k] > M[m][m] ? k : m)), [w, x, y, z] = Q.map(r => r[j]);
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
}
export const turn = (R, X) => { const Y = new Float64Array(X.length); for (let i = 0; i < X.length; i += 3) for (let k = 0; k < 3; k++) Y[i + k] = R[3 * k] * X[i] + R[3 * k + 1] * X[i + 1] + R[3 * k + 2] * X[i + 2]; return Y; };

export function patchCorrelation(F, n, k, pairs, used = null) {   // at each vertex, correlation of the two maps of each pair over its k-ring (over the vertices used); NaN where one of them is constant
  const { ptr, idx } = adjacency(F, n), seen = new Int32Array(n).fill(-1), S = new Int32Array(n), out = pairs.map(() => new Float64Array(n));
  const least = pairs.map(p => p.map(a => { const x = used ? a.filter((_, i) => used[i]) : a, m = total(x) / x.length; let s = 0; for (const v of x) s += (v - m) ** 2; return 1e-12 * s / x.length; }));
  for (let c = 0; c < n; c++) {
    if (used && !used[c]) { for (const o of out) o[c] = NaN; continue; }
    let m = 1; S[0] = c; seen[c] = c;
    for (let r = 0, from = 0; r < k; r++) { const to = m; for (let i = from; i < to; i++) for (let j = ptr[S[i]], e = ptr[S[i] + 1]; j < e; j++) { const v = idx[j]; if (seen[v] !== c) { seen[v] = c; S[m++] = v; } } from = to; }
    if (used) { let q = 0; for (let i = 0; i < m; i++) if (used[S[i]]) S[q++] = S[i]; m = q; }
    for (let p = 0; p < pairs.length; p++) {
      const [a, b] = pairs[p], a0 = a[c], b0 = b[c]; let x = 0, y = 0, xx = 0, yy = 0, xy = 0;
      for (let i = 0; i < m; i++) { const u = a[S[i]] - a0, v = b[S[i]] - b0; x += u; y += v; xx += u * u; yy += v * v; xy += u * v; }
      xx -= x * x / m; yy -= y * y / m; out[p][c] = xx > m * least[p][0] && yy > m * least[p][1] ? Math.max(-1, Math.min(1, (xy - x * y / m) / Math.sqrt(xx * yy))) : NaN;
    }
  }
  return out;
}
