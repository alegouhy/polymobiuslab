// Spheres and maps, in a thread of their own
import { curv, hull_depth, sulc, wese } from './features.js?v=b545447c';
import { remesh } from './remesh.js?v=b545447c';
import { conformal, minDistortion } from './spherify.js?v=b545447c';
export const SHAPES = { remesh: (V, F, o, progress) => remesh(V, F, { ...o, progress }), conformal: (V, F) => conformal(V, F), min_distortion: (V, F, o, progress) => minDistortion(V, F, { progress }), sulc, curv, hull_depth, wese };
if (typeof WorkerGlobalScope !== 'undefined' && self.name === 'shape') self.onmessage = ({ data: { what, V, F, options } }) => { try { const x = SHAPES[what](V, F, options, done => self.postMessage({ done })); self.postMessage({ x }, x.buffer ? [x.buffer] : []); } catch (e) { self.postMessage({ error: e.message }); } };
