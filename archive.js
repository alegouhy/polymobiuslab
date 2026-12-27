// Zip archives, and the transformations saved by polymobius (.npz, and .pt for version 1.0)
import { deflate, inflate } from './io.js?v=4002e472';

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

// Arrays in the format of NumPy: .npy, and .npz (a zip archive of them)
const TYPES = { f8: Float64Array, f4: Float32Array, i8: BigInt64Array, i4: Int32Array };
function npy(x, type = 'f8') {   // a number, a text or { data, size }
  const text = typeof x === 'string', size = x.size || [], data = text ? Uint32Array.from(x, c => c.codePointAt(0)) : TYPES[type].from(x.data || [type === 'i8' ? BigInt(x) : x]);
  const h = `{'descr': '<${text ? 'U' + x.length : type}', 'fortran_order': False, 'shape': (${size.join(', ')}${size.length === 1 ? ',' : ''}), }`, n = Math.ceil((h.length + 11) / 64) * 64, out = new Uint8Array(n + data.byteLength);
  out.set([0x93, ...bytes('NUMPY'), 1, 0]); view(out).setUint16(8, n - 10, true); out.set(bytes(h.padEnd(n - 11) + '\n'), 10); out.set(new Uint8Array(data.buffer), n); return out;
}
function unnpy(b) {   // a text, or { data, size }
  const d = view(b), v = b[6], n = v > 1 ? 12 + d.getUint32(8, true) : 10 + d.getUint16(8, true), h = new TextDecoder().decode(b.subarray(v > 1 ? 12 : 10, n)), type = h.match(/'descr': '[<|]?(\w+)'/)?.[1], size = (h.match(/'shape': \(([^)]*)\)/)?.[1] || '').split(',').filter(s => s.trim()).map(Number), raw = b.slice(n).buffer;
  if (type?.[0] === 'U') return String.fromCodePoint(...new Uint32Array(raw)).replace(/\0+$/, '');
  if (!TYPES[type]) throw new Error(`numbers of type ${type} are not supported`);
  let data = Float64Array.from(new TYPES[type](raw), Number); if (/'fortran_order': True/.test(h) && size.length === 2) { const [r, c] = size; data = data.map((_, i) => data[(i % c) * r + Math.floor(i / c)]); }
  return { data, size };
}

export function writeTransform({ G, pre, fields, steps = 8, order = 4 }) {   // fields: { P: anchors, sigma, bg, L }; the names are those of transform.py
  const files = [['type', npy('transform')], ['steps', npy(steps, 'i8')], ['order', npy(order, 'i8')], ['fields', npy(fields.length, 'i8')], ...Object.entries({ G, pre }).filter(e => e[1]).map(([n, data]) => [n, npy({ data, size: [4, 4] })])];
  fields.forEach((f, i) => files.push([`anchors_${i}`, npy({ data: f.P, size: [f.P.length / 3, 3] })], [`L_${i}`, npy({ data: f.L, size: [f.L.length / 6, 6] })], [`kernel_${i}`, npy({ data: [f.sigma, f.bg, 3], size: [3] })]));
  return zip(files.map(([n, b]) => [`${n}.npy`, b]), false);
}
export async function readTransform(b) {   // .npz, or the .pt of version 1.0
  const z = await unzip(b), get = n => { const f = z.get(`${n}.npy`); return f && unnpy(f); }, number = n => get(n).data[0]; let x;
  if (z.has('type.npy')) {
    x = { type: get('type') }; if (x.type === 'transform') x = { G: get('G'), pre: get('pre'), steps: number('steps'), order: number('order'), fields: Array.from({ length: number('fields') }, (_, i) => { const [sigma, bg, cutoff] = get(`kernel_${i}`).data; return { nodes: get(`anchors_${i}`), L: get(`L_${i}`), sigma, bg, cutoff }; }) };
  } else x = unpickle(z.get('data.pkl') || new Uint8Array([0]), (type, key) => { const T = STORAGES[type]; if (!T) throw new Error(`numbers of type ${type} are not supported`); return new T(z.get(`data/${key}`).slice().buffer); });
  if (x.type) throw new Error('only the transformations (transform.npz) can be read here, not the velocities or the sampled transformations'); if (!Array.isArray(x.fields) || !('G' in x)) throw new Error('this file does not hold a transformation');
  if (x.fields.some(f => (f.cutoff ?? 3) !== 3)) throw new Error('the kernels of this transformation are not supported');
  return { G: x.G?.data || null, pre: x.pre?.data || null, steps: x.steps, order: x.order, fields: x.fields.map(f => ({ P: f.nodes.data, sigma: f.sigma, bg: f.bg ?? 0.1, L: f.L.data })) };
}
