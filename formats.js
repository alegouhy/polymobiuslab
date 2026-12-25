// Extensions the files can be saved with
export const FORMATS = { mesh: { '': 'FreeSurfer', '.surf.gii': 'GIFTI', '.vtk': 'VTK', '.vtp': 'VTP', '.ply': 'PLY', '.obj': 'OBJ' }, map: { '': 'FreeSurfer', '.shape.gii': 'GIFTI', '.func.gii': 'GIFTI', '.txt': 'Text', '.csv': 'CSV' } };
export function formats(ext, chosen = {}) {   // by default, those that go with a surface loaded with the extension ext
  const out = { mesh: ext === '.gii' ? '.surf.gii' : ext, map: { '': '', '.gii': '.shape.gii', '.surf.gii': '.shape.gii' }[ext] ?? '.txt', ...chosen }; for (const [k, e] of Object.entries(out)) if (!(e in (FORMATS[k] || {}))) throw new Error(`unknown format: ${k} ${e}`); return out;
}
export const safe = name => name.replace(/[^\p{L}\p{N}._-]/gu, '_').replace(/^\.+/, '') || 'map';
