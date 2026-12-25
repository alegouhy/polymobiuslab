// Two invented surfaces: a folded ball, and the same one folded a little differently after a smooth deformation of the sphere
import { count, expm, icosphere, applyTo } from './engine/math.js?v=b545447c';

const unit = (x, y, z) => { const r = 1 / Math.hypot(x, y, z); return [x * r, y * r, z * r]; };
function random(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
function waves(seed, n, f) { const r = random(seed), g = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(6.283 * r()); return Array.from({ length: n }, () => { const [x, y, z] = unit(g(), g(), g()), k = f * (0.7 + 0.6 * r()); return [k * x, k * y, k * z, 6.283 * r()]; }); }
const field = (W, x, y, z) => { let s = 0; for (const [a, b, c, p] of W) s += Math.sin(a * x + b * y + c * z + p); return s / Math.sqrt(W.length / 2); };

export function example(order = 5) {
  const { V, F } = icosphere(order), n = count(order), folds = waves(7, 40, 11), own = [waves(11, 40, 13), waves(13, 40, 13)], bend = [1, 2, 3].map(s => waves(100 + s, 8, 2.5)), E = expm([0.35, -0.5, 0.3], [0.08, -0.05, 0.1]), X = applyTo(E, V);
  for (let i = 0; i < n; i++) for (let s = 0; s < 10; s++) { const [x, y, z] = X.subarray(3 * i, 3 * i + 3), [a, b, c] = bend.map(W => 0.022 * field(W, x, y, z)); X.set(unit(x + a, y + b, z + c), 3 * i); }
  const surface = (P, own) => {
    const S = new Float64Array(3 * n);
    for (let i = 0; i < n; i++) { const p = P.subarray(3 * i, 3 * i + 3), r = 50 * (1 - 0.11 * Math.tanh(1.2 * (field(folds, ...p) + 0.25 * field(own, ...p)))); S.set([0.85 * r * V[3 * i], 1.15 * r * V[3 * i + 1], 0.9 * r * V[3 * i + 2]], 3 * i); }
    return { V: S, F };
  };
  return [surface(V, own[0]), surface(X, own[1])];
}
