// Möbius transformations as 4x4 Lorentz matrices (row-major Float64Array), icospheres, point location, kernels.

export const mat4 = () => new Float64Array(16);
export const eye4 = () => { const M = mat4(); M[0] = M[5] = M[10] = M[15] = 1; return M; };
export function mul(A, B) {
  const C = mat4();
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += A[4 * i + k] * B[4 * k + j]; C[4 * i + j] = s; }
  return C;
}
export function generator(w, b) {
  return Float64Array.of(0, -w[2], w[1], b[0], w[2], 0, -w[0], b[1], -w[1], w[0], 0, b[2], b[0], b[1], b[2], 0);
}
export function expm(w, b) {
  let A = generator(w, b), n = 0, s = 0;
  for (const x of A) n = Math.max(n, Math.abs(x));
  while (n > 0.1) { n /= 2; s++; }
  const f = 2 ** -s; A = A.map(x => x * f);
  let E = eye4(), T = eye4();
  for (let k = 1; k <= 12; k++) { T = mul(T, A); for (let i = 0; i < 16; i++) { T[i] /= k; E[i] += T[i]; } }
  for (; s > 0; s--) E = mul(E, E);
  return E;
}
export function inverse(E) {
  const M = mat4();
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) M[4 * i + j] = (i === 3) !== (j === 3) ? -E[4 * j + i] : E[4 * j + i];
  return M;
}
export function solve(A, b, n) {   // Gaussian elimination with pivoting, in place; the solution is left in b
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r * n + i]) > Math.abs(A[p * n + i])) p = r;
    if (p !== i) { for (let c = i; c < n; c++) { const t = A[i * n + c]; A[i * n + c] = A[p * n + c]; A[p * n + c] = t; } const t = b[i]; b[i] = b[p]; b[p] = t; }
    const d = A[i * n + i];
    for (let r = i + 1; r < n; r++) { const f = A[r * n + i] / d; if (f !== 0) { for (let c = i; c < n; c++) A[r * n + c] -= f * A[i * n + c]; b[r] -= f * b[i]; } }
  }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i * n + c] * b[c]; b[i] = s / A[i * n + i]; }
  return b;
}
function inv4(A) {
  const M = mat4();
  for (let j = 0; j < 4; j++) { const e = new Float64Array(4); e[j] = 1; solve(A.slice(), e, 4); for (let i = 0; i < 4; i++) M[4 * i + j] = e[i]; }
  return M;
}
export function rotationLog(G) {
  const v = [G[9] - G[6], G[2] - G[8], G[4] - G[1]], a = Math.acos(Math.max(-1, Math.min(1, (G[0] + G[5] + G[10] - 1) / 2)));
  const f = a > 1e-8 ? a / (2 * Math.sin(a)) : 0.5; return v.map(x => x * f);
}
export const rotation = w => expm(w, [0, 0, 0]);
export function half(G) {   // square root
  if (Math.max(Math.abs(G[12]), Math.abs(G[13]), Math.abs(G[14])) < 1e-14) return rotation(rotationLog(G).map(x => x / 2));
  let Y = G, Z = eye4();
  for (let k = 0; k < 40; k++) { const a = inv4(Z), b = inv4(Y); Y = Y.map((x, i) => (x + a[i]) / 2); Z = Z.map((x, i) => (x + b[i]) / 2); }
  return Y;
}
export function applyTo(E, X, Y = new Float64Array(X.length), n = X.length / 3) {
  for (let i = 0; i < 3 * n; i += 3) {
    const x = X[i], y = X[i + 1], z = X[i + 2], t = E[12] * x + E[13] * y + E[14] * z + E[15];
    let a = (E[0] * x + E[1] * y + E[2] * z + E[3]) / t, b = (E[4] * x + E[5] * y + E[6] * z + E[7]) / t, c = (E[8] * x + E[9] * y + E[10] * z + E[11]) / t;
    const r = 1 / Math.sqrt(a * a + b * b + c * c); Y[i] = a * r; Y[i + 1] = b * r; Y[i + 2] = c * r;
  }
  return Y;
}
export function unitAll(V) {
  const X = new Float64Array(V.length);
  for (let i = 0; i < V.length; i += 3) { const r = 1 / Math.hypot(V[i], V[i + 1], V[i + 2]); X[i] = V[i] * r; X[i + 1] = V[i + 1] * r; X[i + 2] = V[i + 2] * r; }
  return X;
}
export function det3(V, a, b, c) {
  a *= 3; b *= 3; c *= 3;
  return V[a] * (V[b + 1] * V[c + 2] - V[b + 2] * V[c + 1]) - V[a + 1] * (V[b] * V[c + 2] - V[b + 2] * V[c]) + V[a + 2] * (V[b] * V[c + 1] - V[b + 1] * V[c]);
}

// Icospheres: the vertices of order k are the first count(k) of the finer ones

export const count = k => 10 * 4 ** k + 2, spacing = k => Math.atan(2) / 2 ** k;
const ICO = [];
export function icosphere(k) {
  if (!ICO.length) {
    const p = (1 + Math.sqrt(5)) / 2;
    const V = unitAll(Float64Array.from([-1, p, 0, 1, p, 0, -1, -p, 0, 1, -p, 0, 0, -1, p, 0, 1, p, 0, -1, -p, 0, 1, -p, p, 0, -1, p, 0, 1, -p, 0, -1, -p, 0, 1]));
    const F = Int32Array.from([0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1]);
    for (let f = 0; f < F.length; f += 3) if (det3(V, F[f], F[f + 1], F[f + 2]) < 0) { const t = F[f + 1]; F[f + 1] = F[f + 2]; F[f + 2] = t; }
    ICO.push({ V, F });
  }
  while (ICO.length <= k) ICO.push(subdivide(ICO.at(-1)));
  return ICO[k];
}
function subdivide({ V, F }) {
  const n = V.length / 3, m = F.length / 3, key = new Float64Array(3 * m);
  for (let f = 0; f < m; f++) for (let e = 0; e < 3; e++) { const a = F[3 * f + e], b = F[3 * f + (e + 1) % 3]; key[3 * f + e] = Math.min(a, b) * n + Math.max(a, b); }
  const s = key.slice().sort(), id = new Map(); let u = 0;
  for (let i = 0; i < s.length; i++) if (i === 0 || s[i] !== s[i - 1]) id.set(s[i], u++);
  const W = new Float64Array(3 * (n + u)), G = new Int32Array(12 * m); W.set(V);
  for (const [q, i] of id) {
    const a = Math.floor(q / n), b = q - a * n, x = V[3 * a] + V[3 * b], y = V[3 * a + 1] + V[3 * b + 1], z = V[3 * a + 2] + V[3 * b + 2], r = 1 / Math.sqrt(x * x + y * y + z * z);
    W[3 * (n + i)] = x * r; W[3 * (n + i) + 1] = y * r; W[3 * (n + i) + 2] = z * r;
  }
  for (let f = 0; f < m; f++) {
    const a = F[3 * f], b = F[3 * f + 1], c = F[3 * f + 2], ab = n + id.get(key[3 * f]), bc = n + id.get(key[3 * f + 1]), ca = n + id.get(key[3 * f + 2]);
    G.set([a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca], 12 * f);
  }
  return { V: W, F: G };
}
export function adjacency(F, n) {   // neighbours of each vertex of a closed mesh, as { ptr, idx }
  const m = F.length, ptr = new Int32Array(n + 1), idx = new Int32Array(m);
  for (let i = 0; i < m; i++) ptr[F[i] + 1]++;
  for (let i = 0; i < n; i++) ptr[i + 1] += ptr[i];
  const at = ptr.slice(0, n);
  for (let f = 0; f < m; f += 3) for (let e = 0; e < 3; e++) idx[at[F[f + e]]++] = F[f + (e + 1) % 3];   // each neighbour once on an oriented closed mesh
  return { ptr, idx };
}
export function rings(A, n, q) {   // the q-ring of each of the first n vertices, itself included
  const list = [], seen = new Int32Array(A.ptr.length - 1).fill(-1); let Q = 0;
  for (let c = 0; c < n; c++) {
    const S = [c]; seen[c] = c;
    for (let k = 0, from = 0; k < q; k++) { const to = S.length; for (let i = from; i < to; i++) for (let j = A.ptr[S[i]]; j < A.ptr[S[i] + 1]; j++) { const v = A.idx[j]; if (seen[v] !== c) { seen[v] = c; S.push(v); } } from = to; }
    list.push(S); Q = Math.max(Q, S.length);
  }
  const idx = new Int32Array(n * Q), num = new Int32Array(n);
  for (let c = 0; c < n; c++) { num[c] = list[c].length; for (let i = 0; i < Q; i++) idx[c * Q + i] = i < num[c] ? list[c][i] : c; }
  return { idx, num, Q };
}
export function vertexAreas(V, F) {
  const A = new Float64Array(V.length / 3);
  for (let f = 0; f < F.length; f += 3) {
    const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2], ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
    const s = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 6; A[F[f]] += s; A[F[f + 1]] += s; A[F[f + 2]] += s;
  }
  return A;
}
export function meanEdge(V, F) {
  const n = V.length / 3, seen = new Set(); let s = 0;
  for (let f = 0; f < F.length; f += 3) for (let e = 0; e < 3; e++) { const a = F[f + e], b = F[f + (e + 1) % 3], k = Math.min(a, b) * n + Math.max(a, b); if (!seen.has(k)) { seen.add(k); s += Math.hypot(V[3 * a] - V[3 * b], V[3 * a + 1] - V[3 * b + 1], V[3 * a + 2] - V[3 * b + 2]); } }
  return s / seen.size;
}

// Neighbour search: points sorted in cubic cells

export class Hash {
  constructor(P, radius) {
    this.P = P; this.rc2 = (2 * Math.sin(Math.min(radius, Math.PI) / 2)) ** 2; this.cs = Math.max(Math.sqrt(this.rc2), 2 / 128); this.nc = Math.ceil(2 / this.cs) + 1;
    const n = P.length / 3, nc = this.nc, key = new Int32Array(n); this.ptr = new Int32Array(nc ** 3 + 1); this.items = new Int32Array(n);
    for (let i = 0; i < n; i++) { key[i] = (this.c(P[3 * i]) * nc + this.c(P[3 * i + 1])) * nc + this.c(P[3 * i + 2]); this.ptr[key[i] + 1]++; }
    for (let i = 0; i < nc ** 3; i++) this.ptr[i + 1] += this.ptr[i];
    const at = this.ptr.slice(); for (let i = 0; i < n; i++) this.items[at[key[i]]++] = i;
  }
  c(x) { return Math.max(0, Math.min(this.nc - 1, Math.floor((x + 1) / this.cs))); }
  each(x, y, z, f) {   // f(j, squared distance) for the points within the radius; stops when f returns true
    const nc = this.nc, a = this.c(x), b = this.c(y), c = this.c(z), P = this.P, c0 = Math.max(0, c - 1), c1 = Math.min(nc - 1, c + 1);
    for (let i = Math.max(0, a - 1); i <= Math.min(nc - 1, a + 1); i++) for (let j = Math.max(0, b - 1); j <= Math.min(nc - 1, b + 1); j++) {
      const k = (i * nc + j) * nc;
      for (let q = this.ptr[k + c0]; q < this.ptr[k + c1 + 1]; q++) { const p = this.items[q], dx = P[3 * p] - x, dy = P[3 * p + 1] - y, dz = P[3 * p + 2] - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 <= this.rc2 && f(p, d2)) return true; }
    }
    return false;
  }
}

// Cells of the sphere (a grid on the faces of a cube) and the caps that meet each of them

export function cell(x, y, z, n) {
  const a = Math.abs(x), b = Math.abs(y), c = Math.abs(z); let f, u, v;
  if (a >= b && a >= c) { f = x < 0 ? 1 : 0; u = y / a; v = z / a; } else if (b >= c) { f = y < 0 ? 3 : 2; u = z / b; v = x / b; } else { f = z < 0 ? 5 : 4; u = x / c; v = y / c; }
  let i = ((u + 1) / 2 * n) | 0, j = ((v + 1) / 2 * n) | 0; if (i >= n) i = n - 1; if (j >= n) j = n - 1;
  return (f * n + i) * n + j;
}
function centre(c, n) {
  const j = c % n, i = Math.floor(c / n) % n, f = Math.floor(c / n / n), ax = f >> 1, u = (2 * i + 1) / n - 1, v = (2 * j + 1) / n - 1, r = 1 / Math.sqrt(1 + u * u + v * v), p = [0, 0, 0];
  p[ax] = (f & 1 ? -1 : 1) * r; p[(ax + 1) % 3] = u * r; p[(ax + 2) % 3] = v * r; return p;
}
function faces(F, n) {   // triangles around each vertex
  const ptr = new Int32Array(n + 1), idx = new Int32Array(F.length); for (const v of F) ptr[v + 1]++; for (let i = 0; i < n; i++) ptr[i + 1] += ptr[i];
  const at = ptr.slice(0, n); for (let i = 0; i < F.length; i++) idx[at[F[i]]++] = (i / 3) | 0; return { ptr, idx };
}

export class CubeGrid {
  constructor(n) {
    this.n = n; const N = 6 * n * n; this.centers = new Float64Array(3 * N); this.radius = new Float64Array(N);
    const p = [0, 0, 0], point = (f, u, v) => { const ax = f >> 1, r = 1 / Math.sqrt(1 + u * u + v * v); p[ax] = (f & 1 ? -1 : 1) * r; p[(ax + 1) % 3] = u * r; p[(ax + 2) % 3] = v * r; return p; };
    for (let f = 0, k = 0; f < 6; f++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++, k++) {
      const [x, y, z] = point(f, (2 * i + 1) / n - 1, (2 * j + 1) / n - 1); this.centers.set([x, y, z], 3 * k); let r = 0;
      for (let q = 0; q < 4; q++) { const c = point(f, 2 * (i + (q & 1)) / n - 1, 2 * (j + (q >> 1)) / n - 1); r = Math.max(r, Math.acos(Math.min(1, x * c[0] + y * c[1] + z * c[2]))); }
      this.radius[k] = r;
    }
  }
  cell(x, y, z) { return cell(x, y, z, this.n); }
  table(g, r) {   // caps of centres g and angular radii r: { ptr, items } per cell
    const m = r.length, N = this.radius.length, rm = this.radius.reduce((a, b) => Math.max(a, b), 0), q = [], j = [], order = Array.from(r).sort((a, b) => a - b), top = order[m - 1];
    for (let lo = -1, hi = Math.max(2 * order[m >> 1], 1e-9); lo < top; lo = hi, hi *= 2) {
      const sel = []; for (let i = 0; i < m; i++) if (r[i] > lo && r[i] <= hi) sel.push(i); if (!sel.length) continue;
      const P = new Float64Array(3 * sel.length); sel.forEach((s, i) => { P[3 * i] = g[3 * s]; P[3 * i + 1] = g[3 * s + 1]; P[3 * i + 2] = g[3 * s + 2]; });
      const h = new Hash(P, hi + rm);
      for (let c = 0; c < N; c++) h.each(this.centers[3 * c], this.centers[3 * c + 1], this.centers[3 * c + 2], (i, d2) => { if (2 * Math.asin(Math.min(1, Math.sqrt(d2) / 2)) <= r[sel[i]] + this.radius[c] + 1e-9) { q.push(c); j.push(sel[i]); } });
    }
    const ptr = new Int32Array(N + 1), items = new Int32Array(q.length); for (const c of q) ptr[c + 1]++; for (let c = 0; c < N; c++) ptr[c + 1] += ptr[c];
    const at = ptr.slice(); for (let i = 0; i < q.length; i++) items[at[q[i]]++] = j[i];
    return { ptr, items };
  }
}

// Point location: triangle containing a point and barycentric weights

export class Locator {
  constructor(V, F, regular = false) {   // regular: all the triangles are well oriented (icospheres), so that one can walk from triangle to triangle
    const m = F.length / 3, C = this.C = new Float64Array(9 * m), g = new Float64Array(3 * m), r = new Float64Array(m); this.F = F; this.b = new Float64Array(3);
    for (let f = 0; f < m; f++) {
      const v = [3 * F[3 * f], 3 * F[3 * f + 1], 3 * F[3 * f + 2]]; let x = 0, y = 0, z = 0;
      for (let e = 0; e < 3; e++) {
        const a = v[(e + 1) % 3], b = v[(e + 2) % 3], o = 9 * f + 3 * e;
        C[o] = V[a + 1] * V[b + 2] - V[a + 2] * V[b + 1]; C[o + 1] = V[a + 2] * V[b] - V[a] * V[b + 2]; C[o + 2] = V[a] * V[b + 1] - V[a + 1] * V[b]; x += V[v[e]]; y += V[v[e] + 1]; z += V[v[e] + 2];
      }
      const s = 1 / Math.sqrt(x * x + y * y + z * z); g[3 * f] = x * s; g[3 * f + 1] = y * s; g[3 * f + 2] = z * s;
      for (let e = 0; e < 3; e++) r[f] = Math.max(r[f], Math.acos(Math.max(-1, Math.min(1, (V[v[e]] * x + V[v[e] + 1] * y + V[v[e] + 2] * z) * s))));
    }
    this.next = null;
    if (!regular) { this.grid = new CubeGrid(Math.max(2, Math.round(Math.sqrt(m / 12)))); this.tab = this.grid.table(g, r); return; }
    const A = faces(F, V.length / 3); this.next = new Int32Array(3 * m);   // triangle across the edge opposite to each corner
    for (let f = 0; f < m; f++) for (let e = 0; e < 3; e++) { const a = F[3 * f + (e + 1) % 3], b = F[3 * f + (e + 2) % 3]; for (let q = A.ptr[a]; q < A.ptr[a + 1]; q++) { const h = A.idx[q]; if (h !== f && (F[3 * h] === b || F[3 * h + 1] === b || F[3 * h + 2] === b)) { this.next[3 * f + e] = h; break; } } }
    this.n = Math.max(2, Math.round(Math.sqrt(m / 12))); this.start = new Int32Array(6 * this.n ** 2);
    for (let c = 0, f = 0; c < this.start.length; c++) { const [x, y, z] = centre(c, this.n); this.start[c] = f = this.walk(f, x, y, z, m); }
  }
  score(f, x, y, z) {
    const C = this.C, o = 9 * f, a = C[o] * x + C[o + 1] * y + C[o + 2] * z, b = C[o + 3] * x + C[o + 4] * y + C[o + 5] * z, c = C[o + 6] * x + C[o + 7] * y + C[o + 8] * z, s = a + b + c;
    return s > 0 ? Math.min(a, b, c) / s : -Infinity;
  }
  walk(f, x, y, z, most) {   // -1 if not found after that many triangles
    const C = this.C;
    for (let k = 0; k < most; k++) {
      const o = 9 * f, a = C[o] * x + C[o + 1] * y + C[o + 2] * z, b = C[o + 3] * x + C[o + 4] * y + C[o + 5] * z, c = C[o + 6] * x + C[o + 7] * y + C[o + 8] * z;
      if (a >= -1e-15 && b >= -1e-15 && c >= -1e-15) return f;
      f = this.next[3 * f + (a <= b ? (a <= c ? 0 : 2) : b <= c ? 1 : 2)];
    }
    return -1;
  }
  search(x, y, z) {
    const { ptr, items } = this.tab, k = this.grid.cell(x, y, z); let best = -Infinity, f = items[ptr[k]];
    for (let q = ptr[k]; q < ptr[k + 1]; q++) { const s = this.score(items[q], x, y, z); if (s > best) { best = s; f = items[q]; } }
    return f;
  }
  find(x, y, z, f = -1) {   // from the triangle f if given
    if (!this.next) return f >= 0 && this.score(f, x, y, z) > 0 ? f : this.search(x, y, z);
    if (f >= 0 && (f = this.walk(f, x, y, z, 12)) >= 0) return f;
    return this.walk(this.start[cell(x, y, z, this.n)], x, y, z, 1e6);
  }
  bary(f, x, y, z) {
    const C = this.C, o = 9 * f, a = C[o] * x + C[o + 1] * y + C[o + 2] * z, b = C[o + 3] * x + C[o + 4] * y + C[o + 5] * z, c = C[o + 6] * x + C[o + 7] * y + C[o + 8] * z, s = 1 / (a + b + c);
    this.b[0] = a * s; this.b[1] = b * s; this.b[2] = c * s; return this.b;
  }
  sample(D, X, s = 0, e = X.length / 3, out = new Float64Array(e - s), hint = null) {   // the map D at the points s to e of X
    for (let i = s; i < e; i++) {
      const x = X[3 * i], y = X[3 * i + 1], z = X[3 * i + 2], f = this.find(x, y, z, hint ? hint[i] : -1), b = this.bary(f, x, y, z); if (hint) hint[i] = f;
      out[i - s] = b[0] * D[this.F[3 * f]] + b[1] * D[this.F[3 * f + 1]] + b[2] * D[this.F[3 * f + 2]];
    }
    return out;
  }
}

// Gaussian of the geodesic distance with a smooth end between 2 and 3 sigma

export function kernel(d2, sigma) {
  const d = 2 * Math.asin(Math.min(1, Math.sqrt(d2) / 2)), t = Math.max(0, Math.min(1, d / sigma - 2));
  return Math.exp(-d * d / (2 * sigma * sigma)) * (1 - t * t * t * (10 - 15 * t + 6 * t * t));
}
export class KernelTable {   // the same, by cubic interpolation in the squared chord (error about 1e-10)
  constructor(sigma, n = 4096) {
    const r = Math.min(3 * sigma, Math.PI); this.max = (2 * Math.sin(r / 2)) ** 2; this.n = n; this.s = n / this.max; const h = this.max / n, e = h * 1e-3, y = new Float64Array(n + 1), d = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) { const x = i * h; y[i] = kernel(x, sigma); d[i] = i === 0 ? (-3 * y[0] + 4 * kernel(e, sigma) - kernel(2 * e, sigma)) / (2 * e) * h : (kernel(x + e, sigma) - kernel(x - e, sigma)) / (2 * e) * h; }
    this.c = new Float64Array(4 * n);
    for (let i = 0; i < n; i++) { const a = y[i], b = d[i], p = y[i + 1] - a - b, q = d[i + 1] - b; this.c.set([a, b, 3 * p - q, q - 2 * p], 4 * i); }
  }
}

export function fill({ ptr, idx }, known, X, w = 1) {   // the values of the points that are not known (w for each), harmonic between those that are: no gap is too large
  const at = [], id = new Int32Array(known.length).fill(-1); for (let i = 0; i < known.length; i++) if (!known[i]) { id[i] = at.length; at.push(i); } if (!at.length) return X; if (at.length === known.length) throw new Error('nothing to interpolate from');
  const n = at.length, mul = (x, y) => { for (let i = 0; i < n; i++) { const a = at[i]; let s = (ptr[a + 1] - ptr[a]) * x[i]; for (let q = ptr[a]; q < ptr[a + 1]; q++) { const j = id[idx[q]]; if (j >= 0) s -= x[j]; } y[i] = s; } };
  for (let c = 0; c < w; c++) {   // conjugate gradient
    const x = new Float64Array(n), r = new Float64Array(n), q = new Float64Array(n); let m = 0, k = 0; for (let i = 0; i < n; i++) for (let e = ptr[at[i]]; e < ptr[at[i] + 1]; e++) if (known[idx[e]]) { m += X[w * idx[e] + c]; k++; } x.fill(m / k); mul(x, r);
    for (let i = 0; i < n; i++) { let b = 0; for (let e = ptr[at[i]]; e < ptr[at[i] + 1]; e++) if (known[idx[e]]) b += X[w * idx[e] + c]; r[i] = b - r[i]; }
    const p = r.slice(); let rr = 0; for (const v of r) rr += v * v; const end = 1e-24 * rr;
    for (let it = 0; it < 4 * n && rr > end; it++) { mul(p, q); let pq = 0; for (let i = 0; i < n; i++) pq += p[i] * q[i]; const a = rr / pq; let s = 0; for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * q[i]; s += r[i] * r[i]; } const b = s / rr; rr = s; for (let i = 0; i < n; i++) p[i] = r[i] + b * p[i]; }
    for (let i = 0; i < n; i++) X[w * at[i] + c] = x[i];
  }
  return X;
}
