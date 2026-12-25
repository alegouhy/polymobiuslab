// Sparse symmetric positive definite systems on surface meshes: nested dissection, then a Cholesky factorisation by dense fronts

const LEAF = 48;

export class Solver {   // { n, ptr, idx }: neighbours of each unknown, itself excluded
  constructor({ n, ptr, idx }) {
    Object.assign(this, { n, ptr, idx }); const nodes = this.nodes = [], part = new Int32Array(n), level = new Int32Array(n).fill(-1); let id = 0;
    const search = (from, p) => {   // breadth first, in the part p
      const q = [from]; level[from] = 0; for (let a = 0; a < q.length; a++) { const v = q[a]; for (let e = ptr[v]; e < ptr[v + 1]; e++) { const w = idx[e]; if (part[w] === p && level[w] < 0) { level[w] = level[v] + 1; q.push(w); } } } return q;
    };
    const add = (own, children) => { nodes.push({ own: Int32Array.from(own), children }); return nodes.length - 1; };
    const cut = list => {
      if (list.length <= LEAF) return list.length ? add(list, []) : -1;
      const p = ++id; for (const v of list) part[v] = p;
      let q = search(list[0], p);
      if (q.length < list.length) {   // several pieces; the small ones are put together
        const big = [], groups = [[]], put = c => { if (c.length > LEAF) big.push(c); else { if (groups.at(-1).length + c.length > LEAF) groups.push([]); groups.at(-1).push(...c); } }; put(q);
        for (const v of list) if (level[v] < 0) put(search(v, p)); for (const v of list) level[v] = -1;
        let c = [...big, ...groups].map(cut).filter(k => k >= 0); while (c.length > 1) { const d = []; for (let i = 0; i < c.length; i += 2) d.push(i + 1 < c.length ? add([], [c[i], c[i + 1]]) : c[i]); c = d; } return c[0];
      }
      for (let k = 0; k < 2; k++) { const last = q.at(-1); for (const v of q) level[v] = -1; q = search(last, p); }
      const m = q.length, size = new Int32Array(level[q[m - 1]] + 1); for (const v of q) size[level[v]]++;
      let best = Infinity, L = -1; for (let l = 1, before = size[0]; l < size.length - 1; before += size[l++]) { const a = before / m, b = 1 - (before + size[l]) / m, s = size[l] / Math.max(1e-9, Math.min(a, b, 0.35)); if (s < best) { best = s; L = l; } }
      if (L < 0) { for (const v of q) level[v] = -1; return add(q, []); }
      const own = [], A = [], B = []; for (const v of q) { if (level[v] < L) A.push(v); else if (level[v] > L) B.push(v); else { let edge = false; for (let e = ptr[v]; e < ptr[v + 1] && !edge; e++) edge = part[idx[e]] === p && level[idx[e]] > L; (edge ? own : A).push(v); } }
      for (const v of q) level[v] = -1; const c = [cut(A), cut(B)].filter(k => k >= 0); return add(own, c);
    };
    cut(Array.from({ length: n }, (_, i) => i));
    const at = this.at = new Int32Array(n), of = this.of = new Int32Array(n); let k = 0; for (const t of nodes) { t.first = k; for (const v of t.own) { of[k] = v; at[v] = k++; } }
    const seen = new Int32Array(n).fill(-1), place = new Int32Array(n); this.size = 0;
    nodes.forEach((t, j) => {   // unknowns of each front: its own, then those it touches among the later ones
      const end = t.first + t.own.length, up = []; const see = i => { if (i >= end && seen[i] !== j) { seen[i] = j; up.push(i); } };
      for (const v of t.own) for (let e = ptr[v]; e < ptr[v + 1]; e++) see(at[idx[e]]); for (const c of t.children) for (const i of nodes[c].up) see(i);
      t.k = t.own.length; t.up = Int32Array.from(up).sort(); t.m = t.k + t.up.length; this.size += t.m * t.k; t.up.forEach((i, q) => { place[i] = t.k + q; }); const where = i => (i < end ? i - t.first : place[i]);
      for (const c of t.children) nodes[c].rel = nodes[c].up.map(where);
      const from = [], to = []; t.own.forEach((v, a) => { for (let e = ptr[v]; e < ptr[v + 1]; e++) { const i = at[idx[e]]; if (i > t.first + a) { from.push(e); to.push(where(i) * t.k + a); } } }); t.from = Int32Array.from(from); t.to = Int32Array.from(to);
    });
  }
  factor(val, diag) {
    for (const t of this.nodes) {
      const { k, m, from, to } = t, u = m - k, L = t.L ||= new Float64Array(m * k), S = u ? new Float64Array(u * u) : null; L.fill(0);
      for (let q = 0; q < from.length; q++) L[to[q]] += val[from[q]]; for (let a = 0; a < k; a++) L[a * k + a] += diag[t.own[a]];
      for (const c of t.children) {
        const { rel, S: D } = this.nodes[c], w = rel.length;
        for (let i = 0; i < w; i++) for (let j = 0, r = rel[i]; j <= i; j++) { const s = rel[j], hi = r > s ? r : s, lo = r > s ? s : r; if (lo < k) L[hi * k + lo] += D[i * w + j]; else S[(hi - k) * u + lo - k] += D[i * w + j]; }
        this.nodes[c].S = null;
      }
      const inv = t.inv = new Float64Array(k);
      for (let i = 0; i < m; i++) {
        const n = Math.min(i, k), I = i * k;
        for (let j = 0; j < n; j++) { const s = L[I + j] - dot(L, I, j * k, j); L[I + j] = s * inv[j]; }
        if (i < k) { const d = L[I + i] - dot(L, I, I, i); if (!(d > 0)) throw new Error('the system of this surface cannot be solved: it may have damaged triangles'); inv[i] = 1 / Math.sqrt(d); L[I + i] = Math.sqrt(d); }
        else { let j = k; for (; j + 3 <= i; j += 4) dot4(L, I, j * k, k, S, (i - k) * u + j - k); for (; j <= i; j++) S[(i - k) * u + j - k] -= dot(L, I, j * k, k); }
      }
      t.S = S;
    }
    return this;
  }
  solve(b) {   // one right-hand side
    const x = new Float64Array(this.n), { nodes, of } = this; for (let i = 0; i < this.n; i++) x[i] = b[of[i]];
    for (const { k, m, L, inv, first, up } of nodes) { const y = x.subarray(first, first + k); for (let i = 0; i < k; i++) { let s = y[i]; for (let j = 0, I = i * k; j < i; j++) s -= L[I + j] * y[j]; y[i] = s * inv[i]; } for (let i = k; i < m; i++) { let s = 0; for (let j = 0, I = i * k; j < k; j++) s += L[I + j] * y[j]; x[up[i - k]] -= s; } }
    for (let t = nodes.length - 1; t >= 0; t--) { const { k, m, L, inv, first, up } = nodes[t], y = x.subarray(first, first + k); for (let i = m - 1; i >= k; i--) { const s = x[up[i - k]]; for (let j = 0, I = i * k; j < k; j++) y[j] -= L[I + j] * s; } for (let i = k - 1; i >= 0; i--) { const s = y[i] *= inv[i]; for (let j = 0, I = i * k; j < i; j++) y[j] -= L[I + j] * s; } }
    const out = new Float64Array(this.n); for (let i = 0; i < this.n; i++) out[of[i]] = x[i]; return out;
  }
}
function dot(L, a, b, n) { let s = 0, t = 0, i = 0; for (; i + 1 < n; i += 2) { s += L[a + i] * L[b + i]; t += L[a + i + 1] * L[b + i + 1]; } return i < n ? s + t + L[a + i] * L[b + i] : s + t; }
function dot4(L, a, b, n, S, o) { let p = 0, q = 0, r = 0, s = 0; const c = b + n, d = c + n, e = d + n; for (let i = 0; i < n; i++) { const x = L[a + i]; p += x * L[b + i]; q += x * L[c + i]; r += x * L[d + i]; s += x * L[e + i]; } S[o] -= p; S[o + 1] -= q; S[o + 2] -= r; S[o + 3] -= s; }

// Part of a matrix { n, ptr, idx, val, diag } on the unknowns kept, and its product with the fixed values of the others
export function restrict(A, keep) {   // keep: 1 for the unknowns
  const id = new Int32Array(A.n).fill(-1), free = []; for (let i = 0; i < A.n; i++) if (keep[i]) { id[i] = free.length; free.push(i); }
  const n = free.length, ptr = new Int32Array(n + 1), idx = [], val = []; free.forEach((v, i) => { for (let e = A.ptr[v]; e < A.ptr[v + 1]; e++) if (id[A.idx[e]] >= 0) { idx.push(id[A.idx[e]]); val.push(A.val[e]); } ptr[i + 1] = idx.length; });
  return { n, ptr, idx: Int32Array.from(idx), val: Float64Array.from(val), diag: Float64Array.from(free, v => A.diag[v]), free };
}
export function solveFixed(A, keep, X, w) {   // the unknowns kept in the w columns of X, the others fixed: harmonic for a Laplacian
  const R = restrict(A, keep); if (!R.n) return X; const S = new Solver(R).factor(R.val, R.diag);
  for (let c = 0; c < w; c++) { const b = Float64Array.from(R.free, v => { let s = 0; for (let e = A.ptr[v]; e < A.ptr[v + 1]; e++) if (!keep[A.idx[e]]) s -= A.val[e] * X[w * A.idx[e] + c]; return s; }), x = S.solve(b); R.free.forEach((v, i) => { X[w * v + c] = x[i]; }); }
  return X;
}
