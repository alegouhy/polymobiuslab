// The session, in a thread of its own so that the interface stays free; it starts the threads of the computations
import { Pool } from './engine/pool.js?v=b545447c';
import { Single } from './engine/register.js?v=b545447c';
import { SHAPES } from './engine/shape.js?v=b545447c';
import { Session } from './session.js?v=b545447c';

const cores = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1)), start = () => new Worker(new URL('./engine/shape.js?v=b545447c', import.meta.url), { type: 'module', name: 'shape' });
const threads = new Promise(ok => {   // some browsers do not let a thread start others: everything is then computed in this one
  if (typeof Worker === 'undefined') return ok(false); const w = start(), end = x => { w.terminate(); ok(x); }; w.onmessage = () => end(true); w.onerror = () => end(false); setTimeout(() => end(false), 10000); w.postMessage({});
});
function compute(what, V, F, options, progress) {   // [the result, how to stop]
  let w = null, stopped = false; const run = async () => {
    if (!await threads) return SHAPES[what](V, F, options, progress); if (stopped) throw new Error('Stopped.');
    w = start(); return new Promise((ok, no) => { w.onmessage = ({ data: { done, x, error } }) => { if (done !== undefined) return progress(done); w.terminate(); error ? no(new Error(error)) : ok(x); }; w.onerror = e => no(new Error(e.message || 'the computation could not start')); w.postMessage({ what, V, F, options }); });
  };
  return [run(), () => { stopped = true; w?.terminate(); }];
}
const session = new Session({ compute, pool: async () => (cores > 1 && await threads ? new Pool(cores) : new Single()) });
self.onmessage = async ({ data: { id, path, a } }) => { try { self.postMessage({ id, x: await session.handle(path, a) }); } catch (e) { self.postMessage({ id, error: e.message || String(e) }); } };
