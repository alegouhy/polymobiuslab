// Threads: each has its own copy of the data; ranges are handed out as the threads become free
export class Pool {
  constructor(size, where = 'browser') {
    this.size = size; this.next = 0; this.wait = new Map();
    this.ready = (async () => {
      const make = where === 'node' ? (({ Worker }) => () => new Worker(new URL('./worker.js?v=b545447c', import.meta.url)))(await import('node:worker_threads')) : () => new Worker(new URL('./worker.js?v=b545447c', import.meta.url), { type: 'module' });
      this.w = Array.from({ length: size }, () => { const w = make(), got = m => { const { id, r, error } = m, p = this.wait.get(id); this.wait.delete(id); error ? p[1](new Error(error)) : p[0](r); }; if (where === 'node') w.on('message', got).on('error', e => { throw e; }); else { w.onmessage = e => got(e.data); w.onerror = e => this.wait.forEach(p => p[1](new Error(e.message))); } return w; });
    })();
  }
  send(w, name, a) { return new Promise((ok, no) => { const id = this.next++; this.wait.set(id, [ok, no]); w.postMessage({ id, name, a }); }); }
  all(name, a) { return Promise.all(this.w.map(w => this.send(w, name, a))); }
  async run(name, n, a = {}) {
    const size = Math.max(1, Math.ceil(n / (this.size * 6))), out = []; let s = 0; const arg = this.next++;
    await this.all('hold', a);   // shared arguments sent once
    await Promise.all(this.w.map(async w => { while (s < n) { const from = s; s = Math.min(n, s + size); out.push(await this.send(w, name, { s: from, e: s, held: true })); } }));
    return out;
  }
  close() { for (const w of this.w) w.terminate(); }
}
