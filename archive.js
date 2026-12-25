// Zip archives, and the transformations saved by polymobius (.pt: dictionaries of tensors in a zip archive)
import { deflate, inflate } from './io.js?v=b545447c';

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc = b => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const bytes = s => new TextEncoder().encode(s), view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);

export async function zip(files, compress = true) {   // [name, bytes]
  const parts = [], list = [], t = new Date(), time = (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1), date = ((t.getFullYear() - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate(); let at = 0;
  const add = (to, b) => { to.push(b); return b.length; };
  for (const [name, data] of files) {
    const n = bytes(name), z = compress ? await deflate(data, 'deflate-raw') : data, h = new Uint8Array(30), c = new Uint8Array(46), common = (d, o) => { d.setUint16(o, 20, true); d.setUint16(o + 2, 0x800, true); d.setUint16(o + 4, compress ? 8 : 0, true); d.setUint16(o + 6, time, true); d.setUint16(o + 8, date, true); d.setUint32(o + 10, sum, true); d.setUint32(o + 14, z.length, true); d.setUint32(o + 18, data.length, true); d.setUint16(o + 22, n.length, true); }, sum = crc(data);
    view(h).setUint32(0, 0x04034b50, true); common(view(h), 4); view(c).setUint32(0, 0x02014b50, true); view(c).setUint16(4, 20, true); common(view(c), 6); view(c).setUint32(42, at, true); list.push(c, n); at += add(parts, h) + add(parts, n) + add(parts, z);
  }
  const size = list.reduce((s, b) => s + b.length, 0), e = new Uint8Array(22), d = view(e); d.setUint32(0, 0x06054b50, true); d.setUint16(8, files.length, true); d.setUint16(10, files.length, true); d.setUint32(12, size, true); d.setUint32(16, at, true);
  return new Uint8Array(await new Blob([...parts, ...list, e]).arrayBuffer());
}
async function unzip(b) {
  const d = view(b), out = new Map(); let e = b.length - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('this is not a transformation saved by polymobius');
  for (let i = 0, at = d.getUint32(e + 16, true); i < d.getUint16(e + 10, true); i++) {
    const method = d.getUint16(at + 10, true), size = d.getUint32(at + 20, true), n = d.getUint16(at + 28, true), from = d.getUint32(at + 42, true), name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + n)), start = from + 30 + d.getUint16(from + 26, true) + d.getUint16(from + 28, true), data = b.subarray(start, start + size);
    out.set(name.replace(/^[^/]*\//, ''), method ? await inflate(data, 'deflate-raw') : data); at += 46 + n + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
  }
  return out;
}

const STORAGES = { DoubleStorage: Float64Array, FloatStorage: Float32Array, LongStorage: BigInt64Array, IntStorage: Int32Array };
function unpickle(b, storage) {   // only what a dictionary of numbers, texts, lists and tensors needs
  const d = view(b), stack = [], marks = [], memo = {}, pop = () => stack.pop(), marked = () => stack.splice(marks.pop()), line = () => { const s = at; while (b[at] !== 10) at++; return new TextDecoder().decode(b.subarray(s, at++)); }, word = n => { const s = new TextDecoder().decode(b.subarray(at, at + n)); at += n; return s; }; let at = 0;
  const call = (f, a) => { if (f === 'collections.OrderedDict') return {}; if (f !== 'torch._utils._rebuild_tensor_v2') throw new Error('this file holds something else than a transformation'); const [data, offset, size, stride] = a, n = size.reduce((p, q) => p * q, 1), out = new Float64Array(n); for (let i = 0; i < n; i++) { let r = i, o = offset; for (let k = size.length - 1; k >= 0; k--) { o += (r % size[k]) * stride[k]; r = Math.floor(r / size[k]); } out[i] = Number(data[o]); } return { data: out, size }; };
  const set = pairs => { const o = stack.at(-1); for (let i = 0; i < pairs.length; i += 2) o[pairs[i]] = pairs[i + 1]; };
  for (;;) {
    const c = b[at++], k = String.fromCharCode(c);
    if (c === 0x80) at++; else if (k === '.') return pop(); else if (k === '}') stack.push({}); else if (k === ']') stack.push([]); else if (k === ')') stack.push([]); else if (k === '(') marks.push(stack.length); else if (k === 'N') stack.push(null); else if (c === 0x88 || c === 0x89) stack.push(c === 0x88);
    else if (k === 'q') memo[b[at++]] = stack.at(-1); else if (k === 'r') { memo[d.getUint32(at, true)] = stack.at(-1); at += 4; } else if (k === 'h') stack.push(memo[b[at++]]); else if (k === 'j') { stack.push(memo[d.getUint32(at, true)]); at += 4; }
    else if (k === 'K') stack.push(b[at++]); else if (k === 'M') { stack.push(d.getUint16(at, true)); at += 2; } else if (k === 'J') { stack.push(d.getInt32(at, true)); at += 4; } else if (k === 'G') { stack.push(d.getFloat64(at, false)); at += 8; } else if (c === 0x8a) { const n = b[at++]; let x = 0n; for (let i = 0; i < n; i++) x |= BigInt(b[at++]) << BigInt(8 * i); stack.push(Number(BigInt.asIntN(8 * n || 1, x))); }
    else if (k === 'X') { const n = d.getUint32(at, true); at += 4; stack.push(word(n)); } else if (k === 'c') stack.push(`${line()}.${line()}`); else if (k === 't') stack.push(marked()); else if (c >= 0x85 && c <= 0x87) stack.push(stack.splice(-(c - 0x84)));
    else if (k === 's') { const v = pop(), q = pop(); set([q, v]); } else if (k === 'u') set(marked()); else if (k === 'a') { const v = pop(); stack.at(-1).push(v); } else if (k === 'e') { const v = marked(); stack.at(-1).push(...v); } else if (k === 'Q') { const [, type, key] = pop(); stack.push(storage(type.split('.').at(-1), key)); } else if (k === 'R') { const a = pop(), f = pop(); stack.push(call(f, a)); } else if (k === 'b') pop();
    else throw new Error('this file holds something else than a transformation');
  }
}
function pickle(x, data) {   // numbers that must stay floating point are given as { float }
  const out = [], put = (...b) => { for (const v of b) typeof v === 'string' ? out.push(...bytes(v)) : out.push(v); }, int = n => { const b = new Uint8Array(4); view(b).setInt32(0, n, true); put(0x4a, ...b); }, word = s => { const b = new Uint8Array(4), t = bytes(s); view(b).setUint32(0, t.length, true); put(0x58, ...b, ...t); }, tuple = (...f) => { put('('); for (const g of f) g(); put('t'); };
  const write = x => {
    if (x === null) put('N'); else if (typeof x === 'string') word(x); else if (typeof x === 'number') int(x); else if ('float' in x) { const b = new Uint8Array(8); view(b).setFloat64(0, x.float, false); put(0x47, ...b); }
    else if (Array.isArray(x)) { put(']('); x.forEach(write); put('e'); }
    else if (x.size) { const n = data.push(x.data) - 1, stride = x.size.map((_, i) => x.size.slice(i + 1).reduce((p, q) => p * q, 1)); put('ctorch._utils\n_rebuild_tensor_v2\n'); tuple(() => { tuple(() => word('storage'), () => put('ctorch\nDoubleStorage\n'), () => word(String(n)), () => word('cpu'), () => int(x.data.length)); put('Q'); }, () => int(0), () => tuple(...x.size.map(k => () => int(k))), () => tuple(...stride.map(k => () => int(k))), () => put(0x89), () => put('ccollections\nOrderedDict\n)R')); put('R'); }
    else { put('}('); for (const [k, v] of Object.entries(x)) { word(k); write(v); } put('u'); }
  };
  put(0x80, 2); write(x); put('.'); return Uint8Array.from(out);
}

export function writeTransform({ G, pre, fields, steps = 8, order = 4 }) {   // fields: { P: anchors, sigma, bg, L }
  const data = [], t = (d, ...size) => (d ? { data: Float64Array.from(d), size } : null), p = pickle({ G: t(G, 4, 4), pre: t(pre, 4, 4), steps, order, fields: fields.map(f => ({ nodes: t(f.P, f.P.length / 3, 3), sigma: { float: f.sigma }, bg: { float: f.bg }, L: t(f.L, f.L.length / 6, 6), cutoff: { float: 3 } })) }, data);
  return zip([['archive/data.pkl', p], ['archive/byteorder', bytes('little')], ...data.map((d, i) => [`archive/data/${i}`, new Uint8Array(d.buffer)]), ['archive/version', bytes('3\n')]], false);
}
export async function readTransform(b) {
  const z = await unzip(b), x = unpickle(z.get('data.pkl') || new Uint8Array([0]), (type, key) => { const T = STORAGES[type]; if (!T) throw new Error(`numbers of type ${type} are not supported`); return new T(z.get(`data/${key}`).slice().buffer); });
  if (x.type) throw new Error('only the transform.pt files can be read here, not the velocities or the sampled transformations'); if (!Array.isArray(x.fields) || !('G' in x)) throw new Error('this file does not hold a transformation');
  if (x.fields.some(f => (f.cutoff ?? 3) !== 3)) throw new Error('the kernels of this transformation are not supported');
  return { G: x.G?.data || null, pre: x.pre?.data || null, steps: x.steps, order: x.order, fields: x.fields.map(f => ({ P: f.nodes.data, sigma: f.sigma, bg: f.bg ?? 0.1, L: f.L.data })) };
}
