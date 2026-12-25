// Even triangulation of a closed surface: long edges split, short ones collapsed, edges flipped, vertices spread along the surface and put back on it (Botsch and Kobbelt 2004). Same passes as polymobius/remesh.py
import { check } from './surface.js?v=b545447c';

const next = h => (h % 3 === 2 ? h - 2 : h + 1), prev = h => (h % 3 ? h - 1 : h + 2);   // half-edge h = 3 f + i goes from F[h] to F[next(h)]
const dist2 = (V, a, b) => { const x = V[3 * a] - V[3 * b], y = V[3 * a + 1] - V[3 * b + 1], z = V[3 * a + 2] - V[3 * b + 2]; return x * x + y * y + z * z; };

class Closest {   // closest points on a surface: triangles listed in the cells of a grid that they cross
  constructor(V, F) {
    this.V = V; this.F = F; this.N = normals(V, F); const lo = this.lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < V.length; i++) { const k = i % 3; if (V[i] < lo[k]) lo[k] = V[i]; if (V[i] > hi[k]) hi[k] = V[i]; }
    const m = F.length / 3; let area = 0; for (let f = 0; f < m; f++) area += Math.hypot(this.N[3 * f], this.N[3 * f + 1], this.N[3 * f + 2]) / 2;
    const size = hi.map((h, k) => h - lo[k]); let s = 2 * Math.sqrt(area / m); while (size.reduce((p, x) => p * (Math.floor(x / s) + 1), 1) > 4e6) s *= 1.3; this.s = s; const n = this.n = size.map(x => Math.floor(x / s) + 1), c = (x, k) => Math.max(0, Math.min(n[k] - 1, Math.floor((x - lo[k]) / s)));
    const ptr = this.ptr = new Int32Array(n[0] * n[1] * n[2] + 1), each = go => { for (let f = 0; f < m; f++) { const b = [0, 1, 2].map(k => { const [p, q, r] = [V[3 * F[3 * f] + k], V[3 * F[3 * f + 1] + k], V[3 * F[3 * f + 2] + k]]; return [c(Math.min(p, q, r), k), c(Math.max(p, q, r), k)]; }); for (let i = b[0][0]; i <= b[0][1]; i++) for (let j = b[1][0]; j <= b[1][1]; j++) for (let k = b[2][0]; k <= b[2][1]; k++) go((i * n[1] + j) * n[2] + k, f); } };
    each(q => ptr[q + 1]++); for (let i = 1; i < ptr.length; i++) ptr[i] += ptr[i - 1]; const at = ptr.slice(), item = this.item = new Int32Array(ptr[ptr.length - 1]); each((q, f) => { item[at[q]++] = f; }); this.seen = new Int32Array(m).fill(-1); this.count = 0; this.w = [0, 0, 0];
  }
  test(f, x, y, z) {   // squared distance to a triangle; the weights of the closest point are left in w (Ericson, Real-time collision detection)
    const { V, F, w } = this, a = 3 * F[3 * f], b = 3 * F[3 * f + 1], c = 3 * F[3 * f + 2], ax = V[a], ay = V[a + 1], az = V[a + 2], ux = V[b] - ax, uy = V[b + 1] - ay, uz = V[b + 2] - az, vx = V[c] - ax, vy = V[c + 1] - ay, vz = V[c + 2] - az, px = x - ax, py = y - ay, pz = z - az;
    const d1 = ux * px + uy * py + uz * pz, d2 = vx * px + vy * py + vz * pz, uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, d3 = d1 - uu, d4 = d2 - uv, d5 = d1 - uv, d6 = d2 - vv, vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4; let s, t;
    if (d1 <= 0 && d2 <= 0) s = t = 0; else if (d3 >= 0 && d4 <= d3) { s = 1; t = 0; } else if (vc <= 0 && d1 >= 0 && d3 <= 0) { s = d1 / (d1 - d3); t = 0; } else if (d6 >= 0 && d5 <= d6) { s = 0; t = 1; } else if (vb <= 0 && d2 >= 0 && d6 <= 0) { s = 0; t = d2 / (d2 - d6); }
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { t = (d4 - d3) / (d4 - d3 + (d5 - d6)); s = 1 - t; } else { const d = va + vb + vc; s = vb / d; t = vc / d; }
    w[0] = 1 - s - t; w[1] = s; w[2] = t; const ex = px - s * ux - t * vx, ey = py - s * uy - t * vy, ez = pz - s * uz - t * vz; return ex * ex + ey * ey + ez * ez;
  }
  find(x, y, z, out) {   // out: { f, w, d2 }
    const { lo, n, s, ptr, item, seen } = this, id = this.count++, o = [x, y, z].map((v, k) => Math.max(0, Math.min(n[k] - 1, Math.floor((v - lo[k]) / s)))), p = [x, y, z], most = Math.max(...n); out.d2 = Infinity;
    for (let r = 0; r <= most; r++) {
      if (r) { let edge = Infinity; for (let k = 0; k < 3; k++) edge = Math.min(edge, p[k] - lo[k] - (o[k] - r + 1) * s, lo[k] + (o[k] + r) * s - p[k]); if (edge > 0 && out.d2 <= edge * edge) break; }   // the cells up to r - 1 hold everything closer than edge
      for (let i = Math.max(0, o[0] - r); i <= Math.min(n[0] - 1, o[0] + r); i++) for (let j = Math.max(0, o[1] - r); j <= Math.min(n[1] - 1, o[1] + r); j++) {
        const step = Math.abs(i - o[0]) === r || Math.abs(j - o[1]) === r || !r ? 1 : 2 * r;
        for (let k = o[2] - r; k <= o[2] + r; k += step) if (k >= 0 && k < n[2]) { const q = (i * n[1] + j) * n[2] + k; for (let e = ptr[q]; e < ptr[q + 1]; e++) { const f = item[e]; if (seen[f] === id) continue; seen[f] = id; const d = this.test(f, x, y, z); if (d < out.d2) { out.d2 = d; out.f = f; out.w[0] = this.w[0]; out.w[1] = this.w[1]; out.w[2] = this.w[2]; } } }
      }
    }
    return out;
  }
  // Triangles, weights and distances of the closest points. A triangle facing the other way than the normal U (another part of the surface, close by) is avoided if one facing the same way is found within 8 steps
  places(X, U, step) {
    const n = X.length / 3, f = new Int32Array(n), w = new Float64Array(3 * n), d = new Float64Array(n), a = { f: 0, w: [0, 0, 0], d2: 0 }, { N, V, F } = this;
    for (let i = 0; i < n; i++) {
      const x = X[3 * i], y = X[3 * i + 1], z = X[3 * i + 2], ux = U[3 * i], uy = U[3 * i + 1], uz = U[3 * i + 2], facing = g => N[3 * g] * ux + N[3 * g + 1] * uy + N[3 * g + 2] * uz; this.find(x, y, z, a); f[i] = a.f; w.set(a.w, 3 * i); d[i] = Math.sqrt(a.d2);
      if (facing(a.f) < 0) for (const k of [1, -1, 2, -2, 4, -4, 8, -8]) { const e = k * step; this.find(x + e * ux, y + e * uy, z + e * uz, a); if (facing(a.f) > 0) { f[i] = a.f; w.set(a.w, 3 * i); let s = 0; for (let c = 0; c < 3; c++) s += (a.w[0] * V[3 * F[3 * a.f] + c] + a.w[1] * V[3 * F[3 * a.f + 1] + c] + a.w[2] * V[3 * F[3 * a.f + 2] + c] - X[3 * i + c]) ** 2; d[i] = Math.sqrt(s); break; } }
    }
    return { F, f, w, d };
  }
}

function normals(V, F) {   // of the triangles, with twice their areas as lengths
  const N = new Float64Array(F.length); for (let f = 0; f < F.length; f += 3) { const a = 3 * F[f], b = 3 * F[f + 1], c = 3 * F[f + 2], ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2]; N[f] = uy * vz - uz * vy; N[f + 1] = uz * vx - ux * vz; N[f + 2] = ux * vy - uy * vx; } return N;
}
function vertexNormals(N, F, n) { const U = new Float64Array(3 * n); for (let h = 0; h < F.length; h++) { const f = h - h % 3; for (let k = 0; k < 3; k++) U[3 * F[h] + k] += N[f + k]; } for (let i = 0; i < U.length; i += 3) { const l = Math.max(Math.hypot(U[i], U[i + 1], U[i + 2]), 1e-300); U[i] /= l; U[i + 1] /= l; U[i + 2] /= l; } return U; }
const long = (N, f) => Math.sqrt(N[f] * N[f] + N[f + 1] * N[f + 1] + N[f + 2] * N[f + 2]);

function around(F, n) {   // the half-edges leaving each vertex, order[start[v] .. start[v + 1]], and the opposite of each
  const start = new Int32Array(n + 1), order = new Int32Array(F.length), twin = new Int32Array(F.length); for (const v of F) start[v + 1]++; for (let i = 0; i < n; i++) start[i + 1] += start[i]; const at = start.slice(); for (let h = 0; h < F.length; h++) order[at[F[h]]++] = h;
  for (let h = 0; h < F.length; h++) { const a = F[h], b = F[next(h)]; for (let e = start[b]; e < start[b + 1]; e++) if (F[next(order[e])] === a) { twin[h] = order[e]; break; } } return { start, order, twin };
}

function tensors(V, F, { twin }) {   // at each vertex, the squared distances to the planes of the triangles around, and to the lines of the edges where the surface bends sharply: xx xy xz yy yz zz
  const N = normals(V, F), T = new Float64Array(2 * V.length); for (let h = 0; h < F.length; h++) {
    const f = h - h % 3, g = twin[h] - twin[h] % 3, s = long(N, f), t = long(N, g), a = F[h], b = F[next(h)], i = Math.max(s, 1e-300), j = Math.max(t, 1e-300), ux = N[f] / i, uy = N[f + 1] / i, uz = N[f + 2] / i, w = (s + t) * (1 - (ux * N[g] + uy * N[g + 1] + uz * N[g + 2]) / j) / 2;
    let x = V[3 * b] - V[3 * a], y = V[3 * b + 1] - V[3 * a + 1], z = V[3 * b + 2] - V[3 * a + 2]; const l = Math.max(Math.sqrt(x * x + y * y + z * z), 1e-300); x /= l; y /= l; z /= l;
    const k = 6 * a; T[k] += s * ux * ux + w * (1 - x * x); T[k + 1] += s * ux * uy - w * x * y; T[k + 2] += s * ux * uz - w * x * z; T[k + 3] += s * uy * uy + w * (1 - y * y); T[k + 4] += s * uy * uz - w * y * z; T[k + 5] += s * uz * uz + w * (1 - z * z);
  } return T;
}

function split(V, F, longest) {
  for (;;) {
    const n = V.length / 3, m = F.length, { twin } = around(F, n), l = new Float64Array(m), id = h => Math.max(h, twin[h]), less = (g, h) => l[g] < l[h] || (l[g] === l[h] && id(g) < id(h)), top = f => { let h = f; if (less(h, f + 1)) h = f + 1; if (less(h, f + 2)) h = f + 2; return h; };
    for (let h = 0; h < m; h++) l[h] = dist2(V, F[h], F[next(h)]); const cut = []; for (let f = 0; f < m; f += 3) { const h = top(f), t = twin[h]; if (l[h] > longest * longest && h < t && top(t - t % 3) === t) cut.push(h); }
    if (!cut.length) return [V, F]; const X = new Float64Array(3 * (n + cut.length)), G = new Int32Array(m + 6 * cut.length); X.set(V); G.set(F);
    cut.forEach((h, k) => { const v = n + k, a = 3 * F[h], b = 3 * F[next(h)]; for (let c = 0; c < 3; c++) X[3 * v + c] = (V[a + c] + V[b + c]) / 2; [h, twin[h]].forEach((e, j) => { const f = e - e % 3, p = F[e], q = F[next(e)], r = F[prev(e)]; G.set([p, v, r], f); G.set([v, q, r], m + 3 * (j * cut.length + k)); }); }); V = X; F = G;
  }
}

const quad = (T, k, x, y, z) => T[k] * x * x + T[k + 3] * y * y + T[k + 5] * z * z + 2 * (T[k + 1] * x * y + T[k + 2] * x * z + T[k + 4] * y * z);
function collapse(V, F, shortest, longest, rounds = 30) {
  let T = tensors(V, F, around(F, V.length / 3));
  for (let round = 0; round < rounds; round++) {
    const n = V.length / 3, m = F.length, { start, order, twin } = around(F, n), l = new Float64Array(m), N = normals(V, F), valence = v => start[v + 1] - start[v], mark = new Int32Array(n).fill(-1), found = [], P = []; for (let h = 0; h < m; h++) l[h] = dist2(V, F[h], F[next(h)]);
    for (let h = 0; h < m; h++) {
      if (!(l[h] < shortest * shortest && h < twin[h])) continue; const a = F[h], b = F[next(h)], c = F[prev(h)], d = F[prev(twin[h])]; if (!(valence(c) > 3 && valence(d) > 3 && valence(a) + valence(b) > 6)) continue;
      let both = 0; for (let e = start[a]; e < start[a + 1]; e++) mark[F[next(order[e])]] = h; for (let e = start[b]; e < start[b + 1]; e++) if (mark[F[next(order[e])]] === h) both++; if (both !== 2) continue;   // no other vertex next to both
      const at = [[0.5, 0.5], [1, 0], [0, 1]].map(([s, t]) => [0, 1, 2].map(k => s * V[3 * a + k] + t * V[3 * b + k])); let best = Infinity, x = null;   // an end if it keeps the shape clearly better than the middle
      at.forEach((p, i) => { const q = [a, b].reduce((s, v) => s + quad(T, 6 * v, p[0] - V[3 * v], p[1] - V[3 * v + 1], p[2] - V[3 * v + 2]), 0); if (!i) { best = q / 2; x = p; } else if (q < best) { best = q; x = p; } });
      let ok = true; for (const v of [a, b]) for (let e = start[v]; ok && e < start[v + 1]; e++) {
        const g = order[e], p = F[next(g)], q = F[prev(g)], f = g - g % 3, ux = V[3 * p] - x[0], uy = V[3 * p + 1] - x[1], uz = V[3 * p + 2] - x[2]; if (p !== a && p !== b && ux * ux + uy * uy + uz * uz > longest * longest) ok = false; if (p === a || p === b || q === a || q === b) continue;
        const vx = V[3 * q] - x[0], vy = V[3 * q + 1] - x[1], vz = V[3 * q + 2] - x[2], mx = uy * vz - uz * vy, my = uz * vx - ux * vz, mz = ux * vy - uy * vx, s = long(N, f); if (s > 0 && mx * N[f] + my * N[f + 1] + mz * N[f + 2] <= 0.5 * Math.sqrt(mx * mx + my * my + mz * mz) * s) ok = false;
      } if (ok) { found.push(h); P.push(x); }
    }
    if (!found.length) break; const less = (g, h) => h < 0 || l[g] < l[h] || (l[g] === l[h] && g < h), one = new Int32Array(n).fill(-1), near = one.slice(), first = one.slice(), lost = new Int32Array(n);
    for (const h of found) for (const v of [F[h], F[next(h)]]) if (less(h, one[v])) one[v] = h; near.set(one); for (let h = 0; h < m; h++) { const e = one[F[next(h)]], v = F[h]; if (e >= 0 && less(e, near[v])) near[v] = e; }
    let go = found.map((h, i) => i).filter(i => near[F[found[i]]] === found[i] && near[F[next(found[i])]] === found[i]); const ends = h => [F[prev(h)], F[prev(twin[h])]]; for (const i of go) for (const v of ends(found[i])) { lost[v]++; if (less(found[i], first[v])) first[v] = found[i]; }
    go = go.filter(i => ends(found[i]).every(v => valence(v) - lost[v] >= 3 || first[v] === found[i]));   // each collapse takes an edge from these two vertices: at least 3 must remain
    V = V.slice(); T = T.slice(); const to = Int32Array.from({ length: n }, (_, i) => i), keep = new Int32Array(n).fill(1); for (const i of go) { const a = F[found[i]], b = F[next(found[i])]; V.set(P[i], 3 * a); for (let k = 0; k < 6; k++) T[6 * a + k] += T[6 * b + k]; to[b] = a; keep[b] = 0; }
    const place = new Int32Array(n); let c = 0; for (let v = 0; v < n; v++) if (keep[v]) { if (c !== v) { V.copyWithin(3 * c, 3 * v, 3 * v + 3); T.copyWithin(6 * c, 6 * v, 6 * v + 6); } place[v] = c++; } V = V.slice(0, 3 * c); T = T.slice(0, 6 * c);
    const G = new Int32Array(m); let g = 0; for (let f = 0; f < m; f += 3) { const p = to[F[f]], q = to[F[f + 1]], r = to[F[f + 2]]; if (p !== q && q !== r && r !== p) { G[g++] = place[p]; G[g++] = place[q]; G[g++] = place[r]; } } F = G.slice(0, g); if (go.length < n / 1000) break;   // the few left are for the next iteration
  }
  return [V, F];
}

function flip(V, F, rounds = 60) {   // the edges whose two opposite angles add up to more than 180 degrees, where the surface is flat enough
  const n = V.length / 3, cross = (p, q, r) => { const a = 3 * p, b = 3 * q, c = 3 * r, ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2]; return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx, ux * vx + uy * vy + uz * vz]; };
  for (let round = 0; round < rounds; round++) {
    const m = F.length, { start, order, twin } = around(F, n), N = normals(V, F), cot = new Float64Array(m), found = [], best = new Int32Array(n).fill(-1), less = (g, h) => h < 0 || cot[g] < cot[h] || (cot[g] === cot[h] && g < h);
    for (let h = 0; h < m; h++) {
      const t = twin[h]; if (h > t) continue; const p = F[h], q = F[next(h)], c = F[prev(h)], d = F[prev(t)]; let s = 0; for (const x of [c, d]) { const u = cross(x, p, q); s += u[3] / Math.max(Math.hypot(u[0], u[1], u[2]), 1e-300); }
      if (!(s < -1e-6) || c === d || start[p + 1] - start[p] <= 3 || start[q + 1] - start[q] <= 3) continue; let there = false; for (let e = start[c]; e < start[c + 1]; e++) if (F[next(order[e])] === d) there = true; if (there) continue;
      const f = h - h % 3, g = t - t % 3, S = [0, 1, 2].map(k => N[f + k] + N[g + k]), sl = Math.hypot(...S); if ([cross(c, d, q), cross(d, c, p)].some(x => !(x[0] * S[0] + x[1] * S[1] + x[2] * S[2] > 0.7 * Math.hypot(x[0], x[1], x[2]) * sl))) continue; cot[h] = s; found.push([h, p, q, c, d]);
    }
    if (!found.length) break; for (const [h, ...v] of found) for (const x of v) if (less(h, best[x])) best[x] = h; F = F.slice(); for (const [h, p, q, c, d] of found) if (best[p] === h && best[q] === h && best[c] === h && best[d] === h) { F.set([c, d, q], h - h % 3); F.set([d, c, p], twin[h] - twin[h] % 3); }
  }
  return F;
}

function spread(T, k, d) {   // the displacement d without its parts across the surface and across a ridge
  const A = [[T[k], T[k + 1], T[k + 2]], [T[k + 1], T[k + 3], T[k + 4]], [T[k + 2], T[k + 4], T[k + 5]]], Q = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], scale = A[0][0] + A[1][1] + A[2][2];
  for (let i = 0; i < 12; i++) { if (Math.abs(A[0][1]) + Math.abs(A[0][2]) + Math.abs(A[1][2]) <= 1e-15 * scale) break; for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) if (A[p][q] !== 0) { const t0 = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (t0 >= 0 ? 1 : -1) / (Math.abs(t0) + Math.sqrt(1 + t0 * t0)), c = 1 / Math.sqrt(1 + t * t), s = t * c; for (let r = 0; r < 3; r++) { const x = A[r][p], y = A[r][q]; A[r][p] = c * x - s * y; A[r][q] = s * x + c * y; } for (let r = 0; r < 3; r++) { const x = A[p][r], y = A[q][r], u = Q[r][p], v = Q[r][q]; A[p][r] = c * x - s * y; A[q][r] = s * x + c * y; Q[r][p] = c * u - s * v; Q[r][q] = s * u + c * v; } } }
  const most = Math.max(A[0][0], A[1][1], A[2][2], 1e-300), out = [0, 0, 0]; for (let i = 0; i < 3; i++) { const free = Math.max(0, 1 - 5 * A[i][i] / most), s = free * (Q[0][i] * d[0] + Q[1][i] * d[1] + Q[2][i] * d[2]); for (let r = 0; r < 3; r++) out[r] += s * Q[r][i]; } return out;
}
function relax(V, F, surface, step, passes = 3) {   // each vertex towards the centre of its neighbours, then onto the surface; not where a triangle would turn over
  const n = V.length / 3, edges = around(F, n); for (let pass = 0; pass < passes; pass++) {
    const N = normals(V, F), area = new Float64Array(n), W = new Float64Array(n), G = new Float64Array(3 * n), T = tensors(V, F, edges); for (let h = 0; h < F.length; h++) area[F[h]] += long(N, h - h % 3);
    for (let h = 0; h < F.length; h++) { const a = F[h], b = F[next(h)], w = area[b]; W[a] += w; for (let k = 0; k < 3; k++) G[3 * a + k] += w * V[3 * b + k]; } for (let v = 0; v < n; v++) { const d = spread(T, 6 * v, [0, 1, 2].map(k => G[3 * v + k] / W[v] - V[3 * v + k])); for (let k = 0; k < 3; k++) G[3 * v + k] = V[3 * v + k] + d[k]; }
    const X = carry(surface.V, surface.places(G, vertexNormals(N, F, n), step), 3);
    for (let i = 0; i < 10; i++) { const M = normals(X, F), back = new Set(); for (let f = 0; f < F.length; f += 3) if (M[f] * N[f] + M[f + 1] * N[f + 1] + M[f + 2] * N[f + 2] <= 0.3 * long(M, f) * long(N, f)) for (let k = 0; k < 3; k++) back.add(F[f + k]); if (!back.size) break; for (const v of back) X.set(V.subarray(3 * v, 3 * v + 3), 3 * v); }
    V = X;
  }
  return V;
}

export function thin(V, F) {   // part of the triangles with an angle below 20 degrees
  const c = Math.cos(Math.PI / 9); let n = 0; for (let f = 0; f < F.length; f += 3) { const l = [0, 1, 2].map(e => dist2(V, F[f + e], F[f + (e + 1) % 3])).sort((a, b) => a - b); if (l[1] + l[2] - l[0] > 2 * c * Math.sqrt(l[1] * l[2])) n++; } return n / (F.length / 3);
}
export function carry(D, { F, f, w }, c = 1) { const out = new Float64Array(f.length * c); for (let i = 0; i < f.length; i++) for (let e = 0; e < 3; e++) for (let k = 0, a = c * F[3 * f[i] + e]; k < c; k++) out[c * i + k] += w[3 * i + e] * D[a + k]; return out; }   // values of the vertices of a surface, at places on it
export function places(V, F, V2, F2) { const N = normals(V, F), n = V.length / 3; let s = 0; for (let f = 0; f < N.length; f += 3) s += long(N, f); return new Closest(V2, F2).places(V, vertexNormals(N, F, n), Math.sqrt(s / n) / 20); }   // of the vertices of a surface on another triangulation of it

export function remesh(V0, F0, { vertices = V0.length / 3, iterations = 8, progress } = {}) {   // { V, F, place: where the new vertices are on the original surface, distance: [99%, largest] }
  const surface = new Closest(V0, F0); let s = 0; for (let f = 0; f < F0.length; f += 3) s += long(surface.N, f); const L = Math.sqrt(s / (Math.sqrt(3) * vertices)), step = L / 20; let V = V0, F = F0, e = L;   // L: edge of the equilateral triangles with the same total area
  for (let i = 0; i < iterations; i++) { [V, F] = split(V, F, 4 / 3 * e); [V, F] = collapse(V, F, 4 / 5 * e, 4 / 3 * e); F = flip(V, F); V = relax(V, F, surface, step); if (i < iterations - 1) e *= Math.min(1.25, Math.max(0.8, Math.sqrt(V.length / 3 / vertices))); progress?.(i + 1); }
  F = flip(V, F); check(F, V.length / 3); const N = normals(V, F), place = surface.places(V, vertexNormals(N, F, V.length / 3), step), C = new Float64Array(F.length); for (let f = 0; f < F.length; f += 3) for (let k = 0; k < 3; k++) C[f + k] = (V[3 * F[f] + k] + V[3 * F[f + 1] + k] + V[3 * F[f + 2] + k]) / 3;
  const d = Float64Array.from([...new Closest(V, F).places(V0, vertexNormals(surface.N, F0, V0.length / 3), step).d, ...surface.places(C, N, step).d]).sort(), k = 0.99 * (d.length - 1), i = Math.floor(k); return { V, F, place, distance: [d[i] + (k - i) * (d[i + 1] - d[i]), d[d.length - 1]] };
}
