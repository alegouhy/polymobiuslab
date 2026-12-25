import { Tasks } from './tasks.js?v=457849e3';
const t = new Tasks(), node = typeof process !== 'undefined' && !!process.versions?.node, port = node ? (await import('node:worker_threads')).parentPort : self; let held = {};
const on = ({ id, name, a }) => {
  try {
    if (name === 'hold') { held = a; return port.postMessage({ id }); }
    const r = t[name](a?.held ? { ...held, s: a.s, e: a.e } : a); port.postMessage({ id, r });
  } catch (e) { port.postMessage({ id, error: e.stack }); }
};
if (node) port.on('message', on); else self.onmessage = e => on(e.data);
