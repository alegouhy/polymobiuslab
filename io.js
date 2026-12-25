// Files of surfaces, maps and regions: FreeSurfer, GIFTI, VTK, VTP, PLY, OBJ and text, also compressed (.gz)

const through = async (bytes, t) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(t)).arrayBuffer());
export const inflate = (bytes, format) => through(bytes, new DecompressionStream(format)), deflate = (bytes, format) => through(bytes, new CompressionStream(format));
const text = b => new TextDecoder('latin1').decode(b), view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const TYPES = { float32: ['getFloat32', 4], float64: ['getFloat64', 8], int8: ['getInt8', 1], uint8: ['getUint8', 1], int16: ['getInt16', 2], uint16: ['getUint16', 2], int32: ['getInt32', 4], uint32: ['getUint32', 4], int64: ['getBigInt64', 8], uint64: ['getBigUint64', 8] };
const NAMES = { float: 'float32', double: 'float64', char: 'int8', uchar: 'uint8', short: 'int16', ushort: 'uint16', int: 'int32', uint: 'uint32', long: 'int64', unsigned_char: 'uint8', vtktypeint64: 'int64', vtkidtype: 'int32', unsigned_short: 'uint16', unsigned_int: 'uint32', unsigned_long: 'uint64' };
const base64 = s => { const t = atob(s.replace(/\s+/g, '')), b = new Uint8Array(t.length); for (let i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; };
function values(b, at, n, type, little, Out = Float64Array) {
  const [get, size] = TYPES[NAMES[type] || type] || []; if (!get) throw new Error(`numbers of type ${type} are not supported`);
  if (at + n * size > b.length) throw new Error('the file is truncated');
  const d = view(b), out = new Out(n); for (let i = 0; i < n; i++) out[i] = Number(d[get](at + i * size, little)); return out;
}
const numbers = s => { const a = s.trim().split(/[\s,;]+/).map(Number); if (a.some(Number.isNaN) && !/nan/i.test(s)) throw new Error('some values are not numbers'); return a; };

async function open(file) {
  let name = file.name.toLowerCase(), b = new Uint8Array(await file.arrayBuffer());
  if (b[0] === 0x1f && b[1] === 0x8b) { b = await inflate(b, 'gzip'); name = name.replace(/\.gz$/, ''); }
  return { name, b };
}
const guard = f => async (file, ...a) => { try { return await f(file, ...a); } catch (e) { throw new Error(`${file.name}: ${e.message}`); } };

async function gifti(b) {
  const s = text(b), out = [], attr = (t, k) => t.match(new RegExp(`\\b${k}\\s*=\\s*["']([^"']*)["']`))?.[1];
  for (const m of s.matchAll(/<DataArray\b([^>]*)>([\s\S]*?)<\/DataArray>/g)) {
    const dims = []; for (let k = 0, d; (d = attr(m[1], `Dim${k}`)) !== undefined; k++) dims.push(Number(d));
    const n = dims.reduce((a, b) => a * b, 1), type = attr(m[1], 'DataType').replace('NIFTI_TYPE_', '').toLowerCase(), enc = attr(m[1], 'Encoding'), data = m[2].match(/<Data>([\s\S]*?)<\/Data>/)?.[1] ?? ''; let v;
    if (enc === 'ASCII') v = Float64Array.from(numbers(data));
    else if (enc === 'Base64Binary' || enc === 'GZipBase64Binary') { let d = base64(data); if (enc[0] === 'G') d = await inflate(d, 'deflate'); v = values(d, 0, n, type, attr(m[1], 'Endian') !== 'BigEndian'); }
    else throw new Error(`the encoding ${enc} is not supported`);
    if (dims.length === 2 && attr(m[1], 'ArrayIndexingOrder') === 'ColumnMajorOrder') { const [r, c] = dims, w = v.slice(); for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) v[i * c + j] = w[j * r + i]; }
    out.push({ intent: attr(m[1], 'Intent'), v });
  }
  if (!out.length) throw new Error('no data in this GIFTI file'); return out;
}

function ply(b) {
  const s = text(b.subarray(0, 65536)), end = s.search(/end_header\r?\n/); if (end < 0) throw new Error('this is not a PLY file');
  let at = s.indexOf('\n', end) + 1, format = '', V, F; const els = [];
  for (const l of s.slice(0, end).split(/\r?\n/)) { const t = l.trim().split(/\s+/); if (t[0] === 'format') format = t[1]; else if (t[0] === 'element') els.push({ name: t[1], n: Number(t[2]), props: [] }); else if (t[0] === 'property') els.at(-1).props.push(t[1] === 'list' ? { list: t[2], type: t[3], name: t[4] } : { type: t[1], name: t[2] }); }
  let read;
  if (format === 'ascii') { const a = text(b.subarray(at)).trim().split(/\s+/); let i = 0; read = () => Number(a[i++]); }
  else { const d = view(b), little = format === 'binary_little_endian'; read = type => { const [get, size] = TYPES[NAMES[type] || type], x = d[get](at, little); at += size; return Number(x); }; }
  for (const e of els) {
    const xyz = ['x', 'y', 'z'].map(k => e.props.findIndex(p => p.name === k)), isF = e.name === 'face', isV = e.name === 'vertex'; if (isV) V = new Float64Array(3 * e.n); if (isF) F = new Int32Array(3 * e.n);
    for (let i = 0; i < e.n; i++) for (let k = 0; k < e.props.length; k++) { const p = e.props[k]; if (p.list) { const m = read(p.list), index = isF && /^vert/.test(p.name); if (index && m !== 3) throw new Error('only triangle meshes are supported'); for (let q = 0; q < m; q++) { const x = read(p.type); if (index) F[3 * i + q] = x; } } else { const x = read(p.type), q = isV ? xyz.indexOf(k) : -1; if (q >= 0) V[3 * i + q] = x; } }
  }
  return { V, F };
}

function vtk(b) {
  let at = 0, V, F; const line = () => { let e = at; while (e < b.length && b[e] !== 10) e++; const s = text(b.subarray(at, e)).trim(); at = e + 1; return s; };
  if (!line().startsWith('# vtk')) throw new Error('this is not a VTK file'); line(); const binary = line().toUpperCase() === 'BINARY';
  const take = (n, type) => {
    if (binary) { const v = values(b, at, n, type, false); at += n * TYPES[NAMES[type] || type][1]; return v; }
    const v = new Float64Array(n); for (let i = 0; i < n;) { const l = line(); if (at > b.length + 1) throw new Error('the file is truncated'); if (l) for (const x of l.split(/\s+/)) v[i++] = Number(x); } return v;
  };
  const maps = {}, keep = (name, v, c) => { if (points && c === 1) maps[decodeURIComponent(name)] = v; }; let points = false, n = 0;
  try {
    while (at < b.length) {
      const t = line().split(/\s+/), k = t[0].toUpperCase();
      if (k === 'POINTS') V = take(3 * Number(t[1]), t[2].toLowerCase());
      else if (['POLYGONS', 'VERTICES', 'LINES', 'TRIANGLE_STRIPS'].includes(k)) {
        const n = Number(t[1]), m = Number(t[2]), old = at, l = line().split(/\s+/), polygons = k === 'POLYGONS'; let c;
        if (l[0].toUpperCase() === 'OFFSETS') { const o = take(n, l[1].toLowerCase()); let h; do h = line().split(/\s+/); while (!h[0]); c = take(m, h[1].toLowerCase()); if (polygons) { if (m !== 3 * (n - 1) || o[1] !== 3) throw new Error('only triangle meshes are supported'); F = Int32Array.from(c); } }
        else { at = old; c = take(m, 'int'); if (polygons) { if (m !== 4 * n) throw new Error('only triangle meshes are supported'); F = new Int32Array(3 * n); for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) F[3 * i + q] = c[4 * i + q + 1]; } }
      }
      else if (k === 'POINT_DATA' || k === 'CELL_DATA') { points = k === 'POINT_DATA'; n = Number(t[1]); }
      else if (k === 'SCALARS') { const old = at; if (!/^lookup_table/i.test(line())) at = old; const c = Number(t[3] || 1); keep(t[1], take(c * n, t[2].toLowerCase()), c); }
      else if (k === 'VECTORS' || k === 'NORMALS') take(3 * n, t[2].toLowerCase());
      else if (k === 'TEXTURE_COORDINATES') take(Number(t[2]) * n, t[3].toLowerCase());
      else if (k === 'COLOR_SCALARS') take(Number(t[2]) * n, binary ? 'uchar' : 'float');
      else if (k === 'LOOKUP_TABLE') take(4 * Number(t[2]), binary ? 'uchar' : 'float');
      else if (k === 'FIELD') for (let i = 0; i < Number(t[2]);) { const a = line().split(/\s+/); if (a[0].toUpperCase() === 'METADATA') { while (line()); continue; } if (!a[0]) { if (at >= b.length) break; continue; } const c = Number(a[1]); keep(a[0], take(c * Number(a[2]), a[3].toLowerCase()), c); i++; }
      else if (k === 'METADATA') while (at < b.length && line());
    }
  } catch (e) { if (!V || !F) throw e; }   // what follows the triangles is optional
  return { V, F, maps };
}

async function vtp(b) {
  const s = text(b), cut = s.indexOf('<AppendedData'), head = cut < 0 ? s : s.slice(0, cut), attr = (t, k) => t.match(new RegExp(`\\b${k}\\s*=\\s*"([^"]*)"`))?.[1], file = head.match(/<VTKFile\b[^>]*>/)?.[0]; if (!file) throw new Error('this is not a VTP file');
  const little = attr(file, 'byte_order') !== 'BigEndian', wide = attr(file, 'header_type') === 'UInt64', H = wide ? 8 : 4, sizes = (d, at, n) => values(d, at, n, wide ? 'uint64' : 'uint32', little), packed = attr(file, 'compressor'), coded = cut >= 0 && attr(s.slice(cut, s.indexOf('>', cut)), 'encoding') === 'base64', start = cut < 0 ? 0 : s.indexOf('_', cut) + 1;
  if (packed && packed !== 'vtkZLibDataCompressor') throw new Error('this compression is not supported');
  const chars = n => 4 * Math.ceil(n / 3), read = async (tag, inside) => {
    const type = attr(tag, 'type').toLowerCase(), size = TYPES[type]?.[1], format = attr(tag, 'format'); if (format === 'ascii') return Float64Array.from(numbers(inside));
    let get; if (format === 'appended' && !coded) { const at = start + Number(attr(tag, 'offset')); get = (from, n) => b.subarray(at + from, at + from + n); }
    else { const t = format === 'appended' ? s.slice(start + Number(attr(tag, 'offset'))) : inside.replace(/\s+/g, ''); get = (from, n, first = 0) => { const c = chars(first), k = Math.floor((from - first) / 3) * 4; return base64(t.slice(c + k, c + k + chars(n + (from - first) % 3))).subarray((from - first) % 3, (from - first) % 3 + n); }; }
    if (!packed) { const [n] = sizes(get(0, H), 0, 1); return values(get(H, n), 0, n / size, type, little); }
    const [n] = sizes(get(0, H), 0, 1), h = (3 + n) * H, z = sizes(get(0, h), 3 * H, n), out = []; let at = h; for (const m of z) { out.push(await inflate(get(at, m, coded || format !== 'appended' ? h : 0), 'deflate')); at += m; }
    const all = new Uint8Array(await new Blob(out).arrayBuffer()); return values(all, 0, all.length / size, type, little);
  };
  const part = async name => { const out = {}, p = head.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`))?.[1] || ''; for (const m of p.matchAll(/(<DataArray\b[^>]*?)(?:\/>|>([\s\S]*?)<\/DataArray>)/g)) if (name !== 'PointData' || Number(attr(m[1], 'NumberOfComponents') || 1) === 1) out[attr(m[1], 'Name') || 'points'] = await read(m[1], (m[2] || '').replace(/<InformationKey\b[\s\S]*?<\/InformationKey>/g, '')); return out; };
  const V = Object.values(await part('Points'))[0], { connectivity: c, offsets: o } = await part('Polys'); if (c && (c.length !== 3 * o.length || o[0] !== 3)) throw new Error('only triangle meshes are supported'); return { V, F: c && Int32Array.from(c), maps: await part('PointData') };
}

function obj(b) {
  const V = [], F = [], grey = []; for (const l of text(b).split('\n')) { const t = l.trim().split(/\s+/); if (t[0] === 'v') { V.push(+t[1], +t[2], +t[3]); if (t.length >= 7) grey.push((+t[4] + +t[5] + +t[6]) / 3); } else if (t[0] === 'f') { if (t.length !== 4) throw new Error('only triangle meshes are supported'); for (let i = 1; i < 4; i++) F.push(parseInt(t[i]) - 1); } }
  return { V: Float64Array.from(V), F: Int32Array.from(F), maps: grey.length === V.length / 3 ? { color: Float64Array.from(grey) } : {} };
}

function freesurfer(b) {
  if (b[0] !== 0xff || b[1] !== 0xff || b[2] !== 0xfe) throw new Error('unknown format; surfaces can be FreeSurfer, GIFTI, VTK, VTP, PLY or OBJ files');
  let at = 3; for (let k = 0; k < 2; k++) { while (b[at] !== 10) at++; at++; }
  const [n, m] = values(b, at, 2, 'int32', false); return { V: values(b, at + 8, 3 * n, 'float32', false), F: values(b, at + 8 + 12 * n, 3 * m, 'int32', false, Int32Array) };
}

export const readSurface = guard(async file => {
  const { name, b } = await open(file); let s;
  if (name.endsWith('.gii')) { const g = await gifti(b), V = g.find(a => a.intent === 'NIFTI_INTENT_POINTSET')?.v, F = g.find(a => a.intent === 'NIFTI_INTENT_TRIANGLE')?.v; s = { V, F: F && Int32Array.from(F) }; }
  else s = name.endsWith('.ply') ? ply(b) : name.endsWith('.vtk') ? vtk(b) : name.endsWith('.vtp') ? await vtp(b) : name.endsWith('.obj') ? obj(b) : freesurfer(b);
  if (!s.V?.length || !s.F?.length) throw new Error('no triangles in this file');
  const n = s.V.length / 3; if (s.V.some(x => !Number.isFinite(x)) || s.F.some(i => i < 0 || i >= n)) throw new Error('the mesh is damaged');
  s.maps = Object.fromEntries(Object.entries(s.maps || {}).filter(([, v]) => v.length === n).map(([k, v]) => [k, Float64Array.from(v)])); return s;
});

export const readMap = guard(async file => {
  const { name, b } = await open(file); let v;
  if (name.endsWith('.gii')) { const g = (await gifti(b)).filter(a => !/POINTSET|TRIANGLE/.test(a.intent)); if (!g.length) throw new Error('no map in this file'); v = g[0].v; }
  else if (/\.(txt|csv|tsv|1d|asc)$/.test(name)) {   // one value per line; the first line may be a header
    const rows = text(b).split(/\r?\n/).map(l => l.replace(/#.*/, '').trim()).filter(Boolean).map(l => l.split(/[\s,;]+/).filter(Boolean)), good = r => r.every(x => /^nan$/i.test(x) || !Number.isNaN(Number(x))); if (rows.length > 1 && (!good(rows[0]) || rows[0].length !== rows[1].length)) rows.shift();
    if (!rows.every(good)) throw new Error('some values are not numbers'); if (rows.length > 1 && rows.some(r => r.length > 1)) throw new Error('only one value per vertex is supported'); v = Float64Array.from(rows.flat(), Number);
  }
  else if (b[0] === 0xff && b[1] === 0xff && b[2] === 0xff) { const [n, , per] = values(b, 3, 3, 'int32', false); if (per !== 1) throw new Error('only one value per vertex is supported'); v = values(b, 15, n, 'float32', false); }
  else { const n = (b[0] << 16) + (b[1] << 8) + b[2]; if (b.length !== 6 + 2 * n) throw new Error('unknown format; maps can be FreeSurfer (sulc, curv…), GIFTI or text files'); v = values(b, 6, n, 'int16', false).map(x => x / 100); }
  if (v.some(x => !Number.isFinite(x))) throw new Error('some values are not finite'); return v;
});

export const isLabel = name => /\.label$/i.test(name);
export const readMask = guard(async (file, n) => {   // the vertices of a label of FreeSurfer, or those where a map is not 0
  if (!isLabel(file.name)) return Uint8Array.from(await readMap(file), x => (x ? 1 : 0));
  const rows = text((await open(file)).b).split(/\r?\n/).map(l => l.replace(/#.*/, '').trim()).filter(Boolean), out = new Uint8Array(n); if (Number(rows[0]) !== rows.length - 1) throw new Error('damaged label file');
  for (const r of rows.slice(1)) { const i = Number(r.split(/\s+/)[0]); if (!(i >= 0 && i < n)) throw new Error(`this label has a vertex ${i}, but the surface has ${n} vertices`); out[i] = 1; } return out;
});

// Regions: one label per vertex, { label: [name, [r, g, b]] }, and the table of the file, to write regions in the same format

export const isRegions = name => /\.(annot|label\.gii)$/i.test(name);
const GREY = [128, 128, 128];
export const readRegions = guard(async file => {
  const { name, b } = await open(file), legend = {};
  if (name.endsWith('.gii')) {
    const s = text(b), v = Int32Array.from((await gifti(b))[0].v), known = {}, attr = (t, k) => t.match(new RegExp(`\\b${k}\\s*=\\s*"([^"]*)"`))?.[1];
    for (const m of s.matchAll(/<Label\b([^>]*)>([\s\S]*?)<\/Label>/g)) known[attr(m[1], 'Key') ?? attr(m[1], 'Index')] = [new TextDecoder().decode(Uint8Array.from(/<!\[CDATA\[/.test(m[2]) ? m[2].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/, '$1') : m[2].replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[k]), c => c.charCodeAt(0))).trim(), ['Red', 'Green', 'Blue'].map(k => Math.round(255 * Number(attr(m[1], k) || 0)))];
    for (const x of new Set(v)) legend[x] = known[x] || [String(x), GREY]; return { v, legend, table: { ext: '.label.gii', xml: new TextDecoder().decode(Uint8Array.from(s.match(/<LabelTable\b[\s\S]*?<\/LabelTable>/)?.[0] || '<LabelTable/>', c => c.charCodeAt(0))) } };
  }
  const d = view(b); let at = 0; const int = () => { const x = d.getInt32(at, false); at += 4; return x; }, word = n => { const s = new TextDecoder().decode(b.subarray(at, at + n)).replace(/\0.*$/s, ''); at += n; return s; };
  const n = int(), v = new Int32Array(n), code = new Map(), names = []; for (let i = 0; i < n; i++) { const k = int(); v[k] = int(); }
  if (at < b.length && int()) { let m = int(); const old = m > 0, entry = i => { const name = word(int()), [r, g, b] = [int(), int(), int()]; names[i] = [name, [r, g, b], int()]; const c = r + (g << 8) + (b << 16); if (!code.has(c)) code.set(c, i); }; if (!old) int(); word(int()); if (!old) m = int(); for (let i = 0; i < m; i++) entry(old ? i : int()); }
  for (let i = 0; i < n; i++) v[i] = code.get(v[i]) ?? -1; for (const x of new Set(v)) legend[x] = names[x]?.slice(0, 2) || ['', GREY]; return { v, legend, table: { ext: '.annot', names } };
});

// Writing

const bytes = s => new TextEncoder().encode(s), join = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
function pack(v, type, little) { const [set, size] = [TYPES[type][0].replace('get', 'set'), TYPES[type][1]], b = new Uint8Array(v.length * size), d = view(b); for (let i = 0; i < v.length; i++) d[set](i * size, v[i], little); return b; }
const code64 = b => { let s = ''; for (let i = 0; i < b.length; i += 32766) s += btoa(String.fromCharCode(...b.subarray(i, i + 32766))); return s; };
async function writeGifti(arrays, labels = '<LabelTable/>') {   // [intent, type, columns, values]
  const parts = []; for (const [intent, type, c, v] of arrays) parts.push(`<DataArray Intent="NIFTI_INTENT_${intent}" DataType="NIFTI_TYPE_${type.toUpperCase()}" ArrayIndexingOrder="RowMajorOrder" Dimensionality="${c > 1 ? 2 : 1}" Dim0="${v.length / c}"${c > 1 ? ` Dim1="${c}"` : ''} Encoding="GZipBase64Binary" Endian="LittleEndian" ExternalFileName="" ExternalFileOffset="">\n${intent === 'POINTSET' ? '<CoordinateSystemTransformMatrix><DataSpace>NIFTI_XFORM_UNKNOWN</DataSpace><TransformedSpace>NIFTI_XFORM_UNKNOWN</TransformedSpace><MatrixData>1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1</MatrixData></CoordinateSystemTransformMatrix>\n' : ''}<Data>${code64(await deflate(pack(v, type, true), 'deflate'))}</Data>\n</DataArray>\n`);
  return bytes(`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE GIFTI SYSTEM "http://www.nitrc.org/frs/download.php/115/gifti.dtd">\n<GIFTI Version="1.0" NumberOfDataArrays="${arrays.length}">\n<MetaData/>\n${labels}\n${parts.join('')}</GIFTI>\n`);
}
export async function writeSurface(ext, V, F) {
  const n = V.length / 3, m = F.length / 3;
  if (ext === '.ply') return writePly(V, F);
  if (ext === '.surf.gii') return writeGifti([['POINTSET', 'float32', 3, V], ['TRIANGLE', 'int32', 3, F]]);
  if (ext === '.obj') { const l = []; for (let i = 0; i < V.length; i += 3) l.push(`v ${V[i].toFixed(6)} ${V[i + 1].toFixed(6)} ${V[i + 2].toFixed(6)}`); for (let f = 0; f < F.length; f += 3) l.push(`f ${F[f] + 1} ${F[f + 1] + 1} ${F[f + 2] + 1}`); return bytes(l.join('\n') + '\n'); }
  if (ext === '.vtk') { const c = new Int32Array(4 * m); for (let f = 0; f < m; f++) c.set([3, F[3 * f], F[3 * f + 1], F[3 * f + 2]], 4 * f); return join([bytes(`# vtk DataFile Version 4.2\npolymobius\nBINARY\nDATASET POLYDATA\nPOINTS ${n} double\n`), pack(V, 'float64', false), bytes(`\nPOLYGONS ${m} ${4 * m}\n`), pack(c, 'int32', false), bytes('\n')]); }
  if (ext === '.vtp') { const a = (name, type, c, v, t) => { const d = pack(v, t, true); return `<DataArray type="${type}" Name="${name}" NumberOfComponents="${c}" format="binary">${code64(join([pack([d.length], 'uint32', true), d]))}</DataArray>`; };
    return bytes(`<?xml version="1.0"?>\n<VTKFile type="PolyData" version="1.0" byte_order="LittleEndian" header_type="UInt32">\n<PolyData><Piece NumberOfPoints="${n}" NumberOfVerts="0" NumberOfLines="0" NumberOfStrips="0" NumberOfPolys="${m}">\n<Points>${a('Points', 'Float64', 3, V, 'float64')}</Points>\n<Polys>${a('connectivity', 'Int32', 1, F, 'int32')}${a('offsets', 'Int32', 1, Int32Array.from({ length: m }, (_, i) => 3 * i + 3), 'int32')}</Polys>\n</Piece></PolyData>\n</VTKFile>\n`); }
  return join([Uint8Array.of(255, 255, 254), bytes('created by polymobius\n\n'), pack([n, m], 'int32', false), pack(V, 'float32', false), pack(F, 'int32', false)]);
}
export async function writeMap(ext, v) {
  if (ext.endsWith('.gii')) return writeGifti([['SHAPE', 'float32', 1, v]]);
  if (ext) return bytes(Array.from(v, x => x.toExponential(17)).join('\n') + '\n');
  return join([Uint8Array.of(255, 255, 255), pack([v.length, 0, 1], 'int32', false), pack(v, 'float32', false)]);
}
export async function writeRegions({ ext, xml, names }, v) {
  if (ext === '.label.gii') return writeGifti([['LABEL', 'int32', 1, v]], xml);
  const int = (...x) => pack(x, 'int32', false), word = s => { const b = bytes(s + '\0'); return join([int(b.length), b]); }, all = names.map((e, i) => [i, e]).filter(([, e]) => e), code = v => (names[v] ? names[v][1][0] + (names[v][1][1] << 8) + (names[v][1][2] << 16) : 0);
  return join([int(v.length), pack(Int32Array.from({ length: 2 * v.length }, (_, i) => (i % 2 ? code(v[i >> 1]) : i >> 1)), 'int32', false), int(1, -2, names.length), word('polymobius'), int(all.length), ...all.flatMap(([i, [name, rgb, t]]) => [int(i), word(name), int(...rgb, t)])]);
}
export function writePly(V, F) {
  const n = V.length / 3, m = F.length / 3, head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nelement face ${m}\nproperty list uchar int vertex_indices\nend_header\n`), b = new Uint8Array(head.length + 12 * n + 13 * m), d = view(b);
  b.set(head); let at = head.length; for (const x of V) { d.setFloat32(at, x, true); at += 4; } for (let i = 0; i < m; i++) { d.setUint8(at++, 3); for (let k = 0; k < 3; k++) { d.setInt32(at, F[3 * i + k], true); at += 4; } } return b;
}
