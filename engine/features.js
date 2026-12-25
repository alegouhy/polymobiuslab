// Maps of a surface: sulcal depth (sulc), mean curvature (curv) and depth from the convex hull (hull_depth), one value per vertex
import { adjacency, rings, solve, vertexAreas } from './math.js?v=b545447c';
import { Solver } from './sparse.js?v=b545447c';
import { Mesh, centred, total } from './surface.js?v=b545447c';

export function normals(V, F) {   // outward
  const N = new Float64Array(V.length); for (let f = 0; f < F.length; f += 3) { const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2], x = V[b] - V[a], y = V[b + 1] - V[a + 1], z = V[b + 2] - V[a + 2], u = V[c] - V[a], v = V[c + 1] - V[a + 1], w = V[c + 2] - V[a + 2]; for (const q of [a, b, c]) { N[q] += y * w - z * v; N[q + 1] += z * u - x * w; N[q + 2] += x * v - y * u; } }
  const C = centred(V); let s = 0; for (let i = 0; i < V.length; i += 3) { const r = 1 / Math.max(Math.hypot(N[i], N[i + 1], N[i + 2]), 1e-300); for (let k = 0; k < 3; k++) { N[i + k] *= r; s += N[i + k] * C[i + k]; } } return s < 0 ? N.map(x => -x) : N;
}

export function sulc(V, F, { time = 0.0015, steps = 10 } = {}) {   // displacement along the normal during a conformalized mean curvature flow
  const n = V.length / 3, mesh = new Mesh(F, n), L = mesh.laplacian(V), S = new Solver(mesh); let X = centred(V), scale = 1; const A0 = total(vertexAreas(X, F)), dt = time * A0 / steps, val = L.val.map(x => dt * x), s = new Float64Array(n);
  for (let k = 0; k < steps; k++) {
    const M = vertexAreas(X, F), N = normals(X, F); S.factor(val, L.diag.map((x, i) => M[i] + dt * x)); const Y = new Float64Array(3 * n);
    for (let c = 0; c < 3; c++) { const y = S.solve(M.map((m, i) => m * X[3 * i + c])); for (let i = 0; i < n; i++) { Y[3 * i + c] = y[i]; s[i] += (y[i] - X[3 * i + c]) * N[3 * i + c] * scale; } }
    const a = vertexAreas(Y, F), r = Math.sqrt(A0 / total(a)); X = centred(Y, a).map(x => x * r); scale /= r;
  }
  const a = vertexAreas(V, F); let m = 0; for (let i = 0; i < n; i++) m += a[i] * s[i]; m /= total(a); return s.map(x => x - m);
}

export function smooth(x, V, F, { time = 5e-5, edges = 2 } = {}) {   // heat diffusion
  const mesh = new Mesh(F, V.length / 3), a = vertexAreas(V, F), L = mesh.laplacian(V); let e2 = 0; for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) e2 += (V[3 * F[f] + k] - V[3 * F[f + 1] + k]) ** 2; const t = Math.max(time * total(a), edges * e2 / (F.length / 3));
  return new Solver(mesh).factor(L.val.map(v => t * v), L.diag.map((v, i) => a[i] + t * v)).solve(x.map((v, i) => a[i] * v));
}

export function curv(V, F, { ring = 2, time = 5e-5 } = {}) {   // quadric fitted around each vertex, then diffusion; positive in sulci
  const n = V.length / 3, N = normals(V, F), { idx, num, Q } = rings(adjacency(F, n), n, ring), H = new Float64Array(n), b = new Float64Array(5);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = N.subarray(3 * i, 3 * i + 3), t = Math.abs(x) < 0.9 ? [1, 0, 0] : [0, 1, 0]; let e = [y * t[2] - z * t[1], z * t[0] - x * t[2], x * t[1] - y * t[0]]; const r = Math.hypot(...e); e = e.map(v => v / r); const g = [y * e[2] - z * e[1], z * e[0] - x * e[2], x * e[1] - y * e[0]], G = new Float64Array(25), c = new Float64Array(5);
    for (let q = 0; q < num[i]; q++) { const j = idx[i * Q + q]; if (j === i) continue; const dx = V[3 * j] - V[3 * i], dy = V[3 * j + 1] - V[3 * i + 1], dz = V[3 * j + 2] - V[3 * i + 2], u = dx * e[0] + dy * e[1] + dz * e[2], v = dx * g[0] + dy * g[1] + dz * g[2], w = dx * x + dy * y + dz * z; b[0] = u * u; b[1] = u * v; b[2] = v * v; b[3] = u; b[4] = v; for (let p = 0; p < 5; p++) { c[p] += b[p] * w; for (let q = 0; q < 5; q++) G[5 * p + q] += b[p] * b[q]; } }
    const d = 1e-12 * (G[0] + G[6] + G[12] + G[18] + G[24]); for (let p = 0; p < 25; p += 6) G[p] += d; solve(G, c, 5); H[i] = c[0] + c[2];
  }
  return smooth(H, V, F, { time });
}

export function hull(V, shift = 0) {   // convex hull: planes [nx, ny, nz, d] with n·x <= d inside, and its volume
  const n = V.length / 3; let P = V, size = 0; for (let k = 0; k < 3; k++) { let lo = Infinity, hi = -Infinity; for (let i = k; i < V.length; i += 3) { lo = Math.min(lo, V[i]); hi = Math.max(hi, V[i]); } size = Math.max(size, hi - lo); }
  if (shift) { let s = 1; const r = () => (s = s * 16807 % 2147483647) / 2147483647 - 0.5; P = V.map(x => x + shift * size * r()); } const eps = 1e-12 * size, at = (i, k) => P[3 * i + k];
  const far = f => { let b = 0, m = -Infinity; for (let i = 0; i < n; i++) { const d = f(i); if (d > m) { m = d; b = i; } } return b; }, sub = (i, j) => [0, 1, 2].map(k => at(i, k) - at(j, k)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const faces = [], make = (a, b, c) => { const N = cross(sub(b, a), sub(c, a)), r = Math.hypot(...N) || 1, f = { v: [a, b, c], N: N.map(x => x / r), out: [], near: [null, null, null], top: 0, best: -1, live: true }; f.d = dot(f.N, [at(a, 0), at(a, 1), at(a, 2)]); faces.push(f); return f; }, above = (f, i) => f.N[0] * P[3 * i] + f.N[1] * P[3 * i + 1] + f.N[2] * P[3 * i + 2] - f.d, give = (i, list) => { for (const f of list) { const h = above(f, i); if (h > eps) { f.out.push(i); if (h > f.top) { f.top = h; f.best = i; } return; } } };
  const a = far(i => -at(i, 0)), b = far(i => Math.hypot(...sub(i, a))), ab = sub(b, a), c = far(i => Math.hypot(...cross(ab, sub(i, a)))), N = cross(ab, sub(c, a)), d = far(i => Math.abs(dot(N, sub(i, a)))); if (Math.abs(dot(N, sub(d, a))) < 1e-9 * size ** 3) throw new Error('the surface is flat');
  const first = (dot(N, sub(d, a)) > 0 ? [[a, c, b], [a, b, d], [b, c, d], [c, a, d]] : [[a, b, c], [a, d, b], [b, d, c], [c, d, a]]).map(t => make(...t)), join = list => { const m = new Map(); for (const f of list) f.v.forEach((u, k) => { const w = f.v[(k + 1) % 3], o = m.get(w * n + u); if (o) { f.near[k] = o[0]; o[0].near[o[1]] = f; } else m.set(u * n + w, [f, k]); }); };
  join(first); for (let i = 0; i < n; i++) give(i, first); const todo = first.slice();
  while (todo.length) {
    const f = todo.pop(); if (!f.live || !f.out.length) continue; const p = f.best, seen = [f], rim = []; f.live = false;
    for (let q = 0; q < seen.length; q++) seen[q].near.forEach((g, k) => { if (!g.live) return; if (above(g, p) > eps) { g.live = false; seen.push(g); } else rim.push([seen[q].v[k], seen[q].v[(k + 1) % 3], g]); });
    const edges = rim.filter(([, , g]) => g.live), next = new Map(edges.map(e => [e[0], e])), fan = []; let e = edges[0]; if (next.size !== edges.length) throw new Error('hull');
    for (let k = 0; k < edges.length; k++) { if (!e) throw new Error('hull'); const [u, w, g] = e, h = make(u, w, p); h.near[0] = g; g.near[g.v.indexOf(w)] = h; fan.push(h); e = next.get(w); } if (e !== edges[0]) throw new Error('hull');
    fan.forEach((h, k) => { h.near[1] = fan[(k + 1) % fan.length]; h.near[2] = fan[(k + fan.length - 1) % fan.length]; });
    for (const g of seen) { for (const i of g.out) if (i !== p) give(i, fan); g.out = []; } todo.push(...fan);
  }
  const live = faces.filter(f => f.live), o = [0, 1, 2].map(k => (at(a, k) + at(b, k) + at(c, k) + at(d, k)) / 4); let volume = 0; for (const { v } of live) { const [x, y, z] = v.map(i => [0, 1, 2].map(k => at(i, k) - o[k])); volume += dot(x, cross(y, z)) / 6; }
  return { planes: live.map(f => [...f.N, f.d]), volume };
}
const around = V => { for (const shift of [0, 1e-10, 1e-8, 1e-7]) try { return hull(V, shift); } catch (e) { if (e.message !== 'hull' || shift === 1e-7) throw e; } };
export function hull_depth(V, F, { smooth = 2 } = {}) {   // relative to the radius of the ball with the volume of the hull, averaged with the neighbours
  const h = around(V), n = V.length / 3, r = (3 * h.volume / (4 * Math.PI)) ** (1 / 3), pl = Float64Array.from(h.planes.flat()), { ptr, idx } = adjacency(F, n); let d = new Float64Array(n);
  for (let i = 0; i < n; i++) { let m = Infinity; const x = V[3 * i], y = V[3 * i + 1], z = V[3 * i + 2]; for (let k = 0; k < pl.length; k += 4) { const q = pl[k + 3] - pl[k] * x - pl[k + 1] * y - pl[k + 2] * z; if (q < m) m = q; } d[i] = Math.max(0, m) / r; }
  for (let k = 0; k < smooth; k++) d = d.map((x, i) => { let s = x; for (let e = ptr[i]; e < ptr[i + 1]; e++) s += d[idx[e]]; return s / (ptr[i + 1] - ptr[i] + 1); }); return d;
}
export function wese(V, F) {
  const n = V.length / 3, A = vertexAreas(V, F), c = [0, 0, 0], pl = Float64Array.from(around(V).planes.flat()), d = new Float64Array(n); let w = 0;
  for (let i = 0; i < n; i++) { w += A[i]; for (let k = 0; k < 3; k++) c[k] += A[i] * V[3 * i + k]; } for (let k = 0; k < 3; k++) c[k] /= w;
  for (let k = 0; k < pl.length; k += 4) pl[k + 3] -= pl[k] * c[0] + pl[k + 1] * c[1] + pl[k + 2] * c[2];
  for (let i = 0; i < n; i++) { const x = V[3 * i] - c[0], y = V[3 * i + 1] - c[1], z = V[3 * i + 2] - c[2]; let m = Infinity; for (let k = 0; k < pl.length; k += 4) { const s = pl[k] * x + pl[k + 1] * y + pl[k + 2] * z; if (s > 0 && pl[k + 3] / s < m) m = pl[k + 3] / s; } d[i] = Math.max(0, m - 1) * Math.hypot(x, y, z); }
  return d;
}
