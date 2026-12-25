import * as COLORS from './colormaps.js?v=457849e3';

// 3D views of surfaces and spheres, on a grid, drawn in one WebGL canvas and moved by one camera.
const VERT = `#version 300 es
layout(location=0) in vec3 position; layout(location=1) in vec3 normal; layout(location=2) in float value; layout(location=3) in vec4 color; layout(location=4) in vec2 line;
uniform mat3 turn; uniform vec3 center; uniform vec2 scale, shift; uniform float depth; uniform float size, bias;
out vec3 n; out float v; out vec2 k; flat out vec4 c;
void main() { vec3 p = turn * (position - center); n = turn * normal; v = value; c = color; k = line;
  gl_Position = vec4(p.xy * scale + shift, -p.z * depth - bias, 1.0); gl_PointSize = size; }`;
const FRAG = `#version 300 es
precision highp float;
in vec3 n; in float v; in vec2 k; flat in vec4 c; uniform vec2 drawn; uniform float level, width, plain; uniform vec3 inks[2]; uniform int mode; uniform vec2 range; uniform sampler2D ramp; uniform vec4 ink; uniform sampler2D digits; uniform float number; out vec4 o;
void main() {
  if (mode == 3) { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
    float t = textureLod(digits, (vec2(mod(number, 10.0), floor(number / 10.0)) + gl_PointCoord) / 10.0, 0.0).a; o = vec4(d > 0.86 ? vec3(0.05) : mix(ink.rgb, vec3(0.05), t), ink.a); return; }
  if (mode == 2) { o = ink; return; }
  vec3 a = mode == 1 ? c.rgb : mode == 4 ? vec3(0.72) : abs(v) > 1e20 ? vec3(0.5) : texture(ramp, vec2(clamp((v - range.x) / (range.y - range.x), 0.002, 0.998), 0.5)).rgb;
  vec3 m = normalize(n); float l = 0.30 + 0.62 * max(m.z, 0.0) + 0.14 * max(dot(m, normalize(vec3(-0.5, 0.6, 0.6))), 0.0);
  a *= l;
  vec2 d = abs(k - level) / max(fwidth(k), 1e-9);   // pixels to the contours, the moving one above
  for (int i = 0; i < 2; i++) if (drawn[i] > 0.5) { if (plain < 0.5) a = mix(a, vec3(0.05), 0.7 * clamp(width + 0.7 - d[i] + 0.5, 0.0, 1.0)); a = mix(a, i == 0 && plain > 0.5 ? vec3(0.05) : inks[i], clamp(width - d[i] + 0.5, 0.0, 1.0)); }
  o = vec4(a, 1.0);
}`;

export const mul = (a, b) => { const o = new Float32Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j]; return o; };  // row-major
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const r = Math.hypot(...a) || 1; return a.map(x => x / r); };
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const rotation = (axis, t) => {
  const [x, y, z] = axis, c = Math.cos(t), s = Math.sin(t), d = 1 - c;
  return new Float32Array([c + x * x * d, x * y * d - z * s, x * z * d + y * s, y * x * d + z * s, c + y * y * d, y * z * d - x * s, z * x * d - y * s, z * y * d + x * s, c + z * z * d]);
};
// Rows: right, up, towards the viewer (x to the right, y to the front, z to the top of the brain).
const VIEWS = { Left: [0, -1, 0, 0, 0, 1, -1, 0, 0], Right: [0, 1, 0, 0, 0, 1, 1, 0, 0], Front: [-1, 0, 0, 0, 0, 1, 0, 1, 0], Back: [1, 0, 0, 0, 0, 1, 0, -1, 0], Top: [1, 0, 0, 0, 1, 0, 0, 0, 1], Bottom: [-1, 0, 0, 0, 1, 0, 0, 0, -1] };

export function ramp(name) {
  const out = new Uint8Array(1024).fill(255);
  if (name === 'grey') { for (let i = 0; i < 1024; i++) if (i % 4 < 3) out[i] = 95 + (i >> 2) * 0.6; return out; }
  for (let i = 0; i < 256; i++) for (let j = 0; j < 3; j++) out[4 * i + j] = parseInt(COLORS[name].substr(6 * i + 2 * j, 2), 16);
  return out;
}

function normals(V, F) {
  const N = new Float32Array(V.length);
  for (let t = 0; t < F.length; t += 3) {
    const a = 3 * F[t], b = 3 * F[t + 1], c = 3 * F[t + 2];
    const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { N[i] += x; N[i + 1] += y; N[i + 2] += z; }
  }
  for (let i = 0; i < N.length; i += 3) { const r = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= r; N[i + 1] /= r; N[i + 2] /= r; }
  return N;
}

export class Viewer {
  // Each view has a frame, the rotation from its own coordinates to those the camera turns (see VIEWS): it goes from a sphere to
  // its surface, and from the axes of the files to those of the brain, so that all the views show the same side.
  constructor(canvas, onpick, onturn, onhover) {
    this.canvas = canvas; this.onpick = onpick; this.onturn = onturn; this.onhover = onhover; this.views = []; this.cells = []; this.cols = this.rows = 1;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: true });
    if (!gl) throw new Error('This browser does not provide WebGL 2, which the 3D views need.');
    const p = this.program = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p); gl.useProgram(p);
    this.at = Object.fromEntries(['turn', 'center', 'scale', 'shift', 'depth', 'size', 'bias', 'mode', 'range', 'ink', 'digits', 'number', 'drawn', 'level', 'width', 'plain', 'inks'].map(n => [n, gl.getUniformLocation(p, n)]));
    this.camera = { turn: new Float32Array(VIEWS.Left), zoom: 1, shift: [0, 0] };
    this.edges = false; this.level = 0; this.grey = false; this.inks = [1, 1, 1, 0.93, 0.45, 0.12]; this.range = [-1, 1]; this.mode = 4;
    this.texture = gl.createTexture(); this.setRamp('managua'); this._digits();
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.SCISSOR_TEST); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // the page behind is the background
    new ResizeObserver(() => this.draw()).observe(canvas);
    this._input();
  }

  // Numbers 1 to 99 written in the marks: a texture of 10 x 10 cells.
  _digits() {
    const gl = this.gl, c = document.createElement('canvas'), n = 64, g = c.getContext('2d'); c.width = c.height = 10 * n;
    g.font = `700 ${0.62 * n}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    for (let i = 1; i < 100; i++) g.fillText(i, (i % 10 + 0.5) * n, (Math.floor(i / 10) + 0.54) * n);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.uniform1i(this.at.digits, 1); gl.activeTexture(gl.TEXTURE0);
  }

  setRamp(name) {
    const gl = this.gl; this.grey = name === 'grey';
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, ramp(name));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  _buffer(target, data, location, size, type, normalized) {
    const gl = this.gl, b = gl.createBuffer();
    gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW);
    if (location !== undefined) { gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, size, type, normalized, 0, 0); }
    return b;
  }

  // The views: their keys (a view already there is kept), the [column, row] of each (null: hidden) and the size of the grid
  arrange(keys, cells, [cols, rows]) {
    const old = this.views; this.views = keys.map(key => old.find(v => v.key === key) || { key, mesh: null, marks: [], cursor: null, frame: IDENTITY, size: 1 });
    for (const v of old) if (!this.views.includes(v)) this._free(v);
    this.cells = cells; this.cols = cols; this.rows = rows; this.draw();
  }

  _free(view) {
    const gl = this.gl, m = view.mesh; view.mesh = null;
    if (m) { gl.deleteVertexArray(m.vao); gl.deleteVertexArray(m.lines); m.buffers.forEach(b => gl.deleteBuffer(b)); }
  }

  // frame: 'sphere' keeps the centre and size of the unit sphere, so that stages are drawn at the same place
  setMesh(i, V, F, sphere) {
    const gl = this.gl, view = this.views[i], old = view.mesh;
    if (old && old.V === V && old.F === F) return;
    this._free(view);
    if (!V) return;
    let center = [0, 0, 0], radius = 1;
    if (!sphere) {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < V.length; k++) { const a = k % 3; if (V[k] < lo[a]) lo[a] = V[k]; if (V[k] > hi[a]) hi[a] = V[k]; }
      center = lo.map((x, a) => (x + hi[a]) / 2); radius = 0;
      for (let k = 0; k < V.length; k += 3) radius = Math.max(radius, Math.hypot(V[k] - center[0], V[k + 1] - center[1], V[k + 2] - center[2]));
    }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const A = gl.ARRAY_BUFFER, position = this._buffer(A, V, 0, 3, gl.FLOAT, false), normal = this._buffer(A, normals(V, F), 1, 3, gl.FLOAT, false);
    const index = this._buffer(gl.ELEMENT_ARRAY_BUFFER, F);
    gl.bindVertexArray(null);
    view.mesh = { V, F, sphere, vao, center, radius, count: F.length, position, buffers: [position, normal, index], lines: null, colors: null, contours: null, drawn: [0, 0] };
  }

  // values: one number per vertex (NaN: none, grey), or colours (Uint8Array, RGBA)
  setValues(i, values) {
    const gl = this.gl, m = this.views[i].mesh;
    if (!m) return;
    if (m.colors) { gl.deleteBuffer(m.colors); m.buffers = m.buffers.filter(b => b !== m.colors); }
    gl.bindVertexArray(m.vao); gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3); m.colors = null;
    if (values) {
      m.colors = values instanceof Uint8Array ? this._buffer(gl.ARRAY_BUFFER, values, 3, 4, gl.UNSIGNED_BYTE, true) : this._buffer(gl.ARRAY_BUFFER, values.some(Number.isNaN) ? values.map(v => (Number.isNaN(v) ? 1e37 : v)) : values, 2, 1, gl.FLOAT, false);
      m.buffers.push(m.colors);
    }
    m.mode = !values ? 4 : values instanceof Uint8Array ? 1 : 0;
    gl.bindVertexArray(null);
  }

  // two maps whose contours are drawn, of the reference and of the moving surface (null: none)
  setContours(i, reference, moving) {
    const gl = this.gl, m = this.views[i].mesh, n = m && m.V.length / 3;
    if (!m) return;
    if (m.contours) { gl.deleteBuffer(m.contours); m.buffers = m.buffers.filter(b => b !== m.contours); m.contours = null; }
    gl.bindVertexArray(m.vao); gl.disableVertexAttribArray(4); m.drawn = [+!!reference, +!!moving];
    if (reference || moving) {
      const x = new Float32Array(2 * n); [reference, moving].forEach((a, k) => { if (a) for (let j = 0; j < n; j++) x[2 * j + k] = a[j]; });
      m.contours = this._buffer(gl.ARRAY_BUFFER, x, 4, 2, gl.FLOAT, false); m.buffers.push(m.contours);
    }
    gl.bindVertexArray(null);
  }

  _lines(m) {
    const gl = this.gl, E = new Uint32Array(m.F.length); let n = 0;
    for (let t = 0; t < m.F.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.F[t + k], b = m.F[t + (k + 1) % 3]; if (a < b) { E[n++] = a; E[n++] = b; } }
    m.lines = gl.createVertexArray(); gl.bindVertexArray(m.lines);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.position); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    m.buffers.push(this._buffer(gl.ELEMENT_ARRAY_BUFFER, E.subarray(0, n))); m.nlines = n;
    gl.bindVertexArray(null);
  }

  box(i) {
    const c = this.cells[i], w = this.canvas.width, h = this.canvas.height; if (!c) return null;
    const [l, r] = [0, 1].map(k => Math.round(w * (c[0] + k) / this.cols)), [t, b] = [0, 1].map(k => Math.round(h * (c[1] + k) / this.rows)); return [l, h - b, r - l, b - t];
  }

  draw() { if (!this.pending) { this.pending = true; requestAnimationFrame(() => { this.pending = false; this._draw(); }); } }

  // the surfaces are drawn at the same scale, and so are the spheres, a bit smaller than their views
  extent(i) { const { sphere } = this.views[i].mesh; return (sphere ? 1.3 : 1) * Math.max(...this.views.map(v => (v.mesh?.sphere === sphere ? v.mesh.radius : 0))); }

  _place(i, b = this.box(i)) {
    const { mesh: m, frame } = this.views[i], c = this.camera, [, , w, h] = b, d = Math.min(w, h), s = 0.84 * c.zoom * d / this.extent(i);
    return { m, turn: mul(c.turn, frame), sx: s / w, sy: s / h, shift: [c.shift[0] * d / w, c.shift[1] * d / h] };
  }

  _draw() {
    const gl = this.gl, at = this.at, r = window.devicePixelRatio || 1, cv = this.canvas, W = Math.round(cv.clientWidth * r), H = Math.round(cv.clientHeight * r);
    if (!W || !H) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    this.views.forEach((_, i) => { const b = this.box(i); if (b) this._paint(i, b, r); });
    gl.bindVertexArray(null);
    this.onscale(this.views.map((_, i) => this.scale(i, this.box(i), r)));
  }

  scale(i, b, r) { const { mesh, size } = this.views[i]; return b && mesh ? { pixels: 0.42 * this.camera.zoom * Math.min(b[2], b[3]) / (r * this.extent(i) * size), room: Math.min(b[2], b[3]) / (4 * r) } : null; }

  // One view alone, w x h pixels, drawn by use(canvas) before the page is drawn again; r: pixels of a unit of the marks and lines
  shot(i, w, h, r, use) {
    const cv = this.canvas; cv.width = w; cv.height = h; this._paint(i, [0, 0, w, h], r, false); this.gl.bindVertexArray(null); use(cv); this._draw();
  }

  _paint(i, b, r, cursor = true) {
      const gl = this.gl, at = this.at, view = this.views[i];
      gl.viewport(...b); gl.scissor(...b); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!view.mesh) return;
      const { m, turn, sx, sy, shift } = this._place(i, b);
      gl.uniformMatrix3fv(at.turn, true, turn); gl.uniform2fv(at.shift, shift); gl.uniform3fv(at.center, m.center); gl.uniform2f(at.scale, sx, sy); gl.uniform1f(at.depth, 0.45 / m.radius);
      gl.uniform2fv(at.range, this.range); gl.uniform1f(at.bias, 0); gl.uniform1i(at.mode, m.mode ?? 4);
      gl.uniform2fv(at.drawn, m.drawn); gl.uniform1f(at.level, this.level); gl.uniform1f(at.width, 0.75 * r); gl.uniform1f(at.plain, +((m.mode ?? 4) === 4 || (m.mode === 0 && this.grey))); gl.uniform3fv(at.inks, this.inks);
      gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
      if (this.edges) {
        if (!m.lines) this._lines(m);
        gl.enable(gl.BLEND); gl.uniform1i(at.mode, 2); gl.uniform4f(at.ink, 0, 0, 0, 0.4); gl.uniform1f(at.bias, 0.0006);
        gl.bindVertexArray(m.lines); gl.drawElements(gl.LINES, m.nlines, gl.UNSIGNED_INT, 0); gl.disable(gl.BLEND);
      }
      const marks = cursor && view.cursor ? [...view.marks, { p: view.cursor, ink: [1, 1, 1], number: 0 }] : view.marks;
      if (marks.length) {   // faint where the surface hides them
        gl.bindVertexArray(null); gl.disableVertexAttribArray(0); gl.uniform1i(at.mode, 3); gl.enable(gl.BLEND);
        for (const hidden of [true, false]) {
          hidden ? gl.disable(gl.DEPTH_TEST) : gl.enable(gl.DEPTH_TEST); gl.uniform1f(at.bias, hidden ? 0 : 0.02);
          for (const { p, ink, number } of marks) { gl.uniform1f(at.size, (number ? 21 : 11) * r); gl.vertexAttrib3fv(0, p); gl.uniform4f(at.ink, ...ink, hidden ? 0.3 : 1); gl.uniform1f(at.number, number); gl.drawArrays(gl.POINTS, 0, 1); }
        }
        gl.disable(gl.BLEND);
      }
  }

  // size: length in the files of a unit of the mesh; onscale: receives the pixels of a unit of the files in each view, and the longest scale bar
  onscale() {}

  look(name) { this.camera.turn = new Float32Array(VIEWS[name]); this.draw(); }
  reset() { this.camera = { turn: new Float32Array(VIEWS.Left), zoom: 1, shift: [0, 0] }; this.draw(); }

  // Turn the camera so that the point p of the view i faces the viewer.
  face(i, p0) {
    const { mesh: m, frame } = this.views[i], c = this.camera; if (!m || !p0) return;
    const d = unit(p0.map((x, k) => x - m.center[k])), T = mul(c.turn, frame);
    const p = [0, 1, 2].map(k => T[3 * k] * d[0] + T[3 * k + 1] * d[1] + T[3 * k + 2] * d[2]), a = cross(p, [0, 0, 1]), s = Math.hypot(...a);
    if (s > 1e-6) c.turn = mul(rotation(unit(a), Math.atan2(s, p[2])), c.turn);
    else if (p[2] < 0) c.turn = mul(rotation([0, 1, 0], Math.PI), c.turn);
    c.shift = [0, 0]; this.draw();
  }

  _at(e) {
    const r = this.canvas.getBoundingClientRect(), n = this.rows, w = this.cols, x = (e.clientX - r.left) / r.width * w, y = (e.clientY - r.top) / r.height * n;
    const i = Math.min(w - 1, Math.max(0, Math.floor(x))), k = Math.min(n - 1, Math.max(0, Math.floor(y)));
    return { i: this.cells.findIndex(c => c && c[0] === i && c[1] === k), x: (x - i) * 2 - 1, y: 1 - (y - k) * 2 };
  }

  // Vertex in front of everything under the pointer.
  pick(i, px, py) {
    if (!this.views[i]?.mesh) return -1;
    const { m, turn: T, sx, sy, shift } = this._place(i), { V, F, center: o } = m, n = V.length / 3, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const a = V[3 * k] - o[0], b = V[3 * k + 1] - o[1], d = V[3 * k + 2] - o[2];
      X[k] = (T[0] * a + T[1] * b + T[2] * d) * sx + shift[0] - px; Y[k] = (T[3] * a + T[4] * b + T[5] * d) * sy + shift[1] - py; Z[k] = T[6] * a + T[7] * b + T[8] * d;
    }
    let best = -Infinity, hit = -1;
    for (let t = 0; t < F.length; t += 3) {
      const a = F[t], b = F[t + 1], d = F[t + 2], u = X[b] * Y[d] - X[d] * Y[b], v = X[d] * Y[a] - X[a] * Y[d], w = X[a] * Y[b] - X[b] * Y[a], s = u + v + w;
      if (s > 0 && u >= 0 && v >= 0 && w >= 0) { const z = (u * Z[a] + v * Z[b] + w * Z[d]) / s; if (z > best) { best = z; hit = u >= v && u >= w ? a : v >= w ? b : d; } }
    }
    return hit;
  }

  _input() {
    const el = this.canvas; let drag = null, hover = null;
    el.addEventListener('pointerleave', () => { hover = null; this.onhover(-1, -1); });
    el.addEventListener('pointerdown', e => { drag = { ...this._at(e), px: e.clientX, py: e.clientY, moved: 0, pan: e.button === 2 || e.shiftKey }; el.setPointerCapture(e.pointerId); el.classList.add('dragging'); });
    el.addEventListener('pointermove', e => {
      if (!drag) { const first = !hover; hover = e; if (first) requestAnimationFrame(() => { const h = hover; hover = null; if (h && !drag) { const a = this._at(h); this.onhover(a.i, this.pick(a.i, a.x, a.y)); } }); return; }
      const dx = e.clientX - drag.px, dy = e.clientY - drag.py, r = Math.hypot(dx, dy); drag.moved += r;
      if (drag.moved < 4 || !r) return;
      drag.px = e.clientX; drag.py = e.clientY;
      const c = this.camera;
      if (drag.pan) { const R = el.getBoundingClientRect(), d = Math.min(R.width / this.cols, R.height / this.rows) / 2; c.shift = [c.shift[0] + dx / d, c.shift[1] - dy / d]; this.draw(); return; }
      c.turn = mul(rotation([dy / r, dx / r, 0], r * 0.008 / Math.sqrt(c.zoom)), c.turn); this.onturn(); this.draw();
    });
    el.addEventListener('pointerup', () => { el.classList.remove('dragging'); if (drag && drag.moved < 4 && !drag.pan) this.onpick(drag.i, this.pick(drag.i, drag.x, drag.y)); drag = null; });
    el.addEventListener('pointercancel', () => { el.classList.remove('dragging'); drag = null; });
    el.addEventListener('wheel', e => { e.preventDefault(); const c = this.camera; 
      const a = this._at(e), w = el.width / this.cols, h = el.height / this.rows, d = Math.min(w, h), p = [a.x * w / d, a.y * h / d], z = Math.min(20, Math.max(0.4, c.zoom * Math.exp(-e.deltaY * 0.0015)));
      c.shift = c.shift.map((x, k) => p[k] + (x - p[k]) * z / c.zoom); c.zoom = z;   // the point under the pointer stays there
      this.draw(); }, { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
}
