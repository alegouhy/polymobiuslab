import { isRegions } from './io.js?v=4002e472';
import { ask as asked } from './users.js?v=4002e472';
import { Viewer, mul, ramp } from './viewer.js?v=4002e472';

const $ = s => document.querySelector(s), ROLES = ['reference', 'moving'], other = r => ROLES[r === 'reference' ? 1 : 0];
const STAGES = { before: 'Before', rotation: 'Rotation', mobius: 'Möbius', full: 'Polymöbius', live: 'Live' };
let state = null, seen = false, layout = '01', step = 'load', stage = 'before', points = [], chosen = null, fixed = null, solo = null, split = false, hover = null, blink = null, hadResult = null, busy = false, arrays = new Map();

// the session, in a thread of its own

const session = new Worker(new URL('./server.js?v=4002e472', import.meta.url), { type: 'module' }), waiting = new Map(); let calls = 0;
session.onmessage = ({ data: { id, x, error } }) => { const [ok, no] = waiting.get(id); waiting.delete(id); error === undefined ? ok(x) : no(new Error(error)); };
session.onerror = () => { for (const [, no] of waiting.values()) no(new Error('This browser is too old for polymöbiuslab: update it, or use another one.')); waiting.clear(); };
const post = (path, a) => new Promise((ok, no) => { waiting.set(++calls, [ok, no]); session.postMessage({ id: calls, path, a }); });
const query = o => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
function array(o) {
  const key = state.revision + '?' + query(o);
  if (!arrays.has(key)) {
    const p = post('array', o);
    p.catch(() => arrays.delete(key)); arrays.set(key, p);
  }
  return arrays.get(key);
}
const attempt = f => async (...a) => { try { await f(...a); } catch (e) { toast(e); } };
const formats = {};   // chosen for the files to save: { reference, moving, result: { mesh, map } }
const save = attempt(async what => {   // by the browser
  const a = el('a', { href: URL.createObjectURL(new Blob([await post('download', { what, formats, k: rings() })])), download: nameOf(what) + '.zip' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});
let toastTimer;
function toast(e, good = false) { $('#toast').textContent = e.message || e; $('#toast').classList.toggle('good', good); $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 9000); }

// page

function el(tag, props = {}, ...children) { const e = Object.assign(document.createElement(tag), props); e.append(...children.filter(c => c !== null && c !== undefined)); return e; }
const number = n => n.toLocaleString('en-US');
const options = (select, items, value) => { select.replaceChildren(...items.map(([v, t]) => el('option', { value: v, textContent: t }))); if (items.some(([v]) => v === value)) select.value = value; };

const title = r => r === 'reference' ? 'Reference' : 'Moving', running = () => !!state.job?.running;
const shared = () => { const [r, m] = ROLES.map(k => state.subjects[k]); return r && m ? r.maps.filter(n => m.maps.includes(n)) : []; };
const moves = () => !!(state.result || state.live || state.compared.length);   // is there a moved sphere to show?
const stageName = s => STAGES[s] || state.compared.find(c => c.id === s)?.name || s;
const wrap = t => t.split('/').flatMap((x, i, a) => (i < a.length - 1 ? [x + '/', el('wbr')] : [x]));   // long names break after the folder
const label = s => (s.folder && ROLES.every(r => state.subjects[r]?.name === s.name) ? s.folder + '/' : '') + s.name;   // the folder only where the names are the same
function segmented(box, items, value, pick) {
  const buttons = items.map(([v, t, tip]) => el('button', { textContent: t, role: 'radio', title: tip || '', ariaChecked: String(v === value), onclick: () => { for (const b of buttons) b.ariaChecked = String(b === buttons[items.findIndex(i => i[0] === v)]); pick(v); } }));
  box.replaceChildren(...buttons);
}
function confirmed(heading, text, button) {
  const d = $('#ask'); $('#ask-title').textContent = heading; $('#ask-hint').textContent = text; $('#ask-ok').textContent = button; $('#ask-value').hidden = true; d.returnValue = ''; d.showModal();
  return new Promise(done => { d.onclose = () => done(d.returnValue === 'ok'); });
}
async function copied(button, text) {   // to the clipboard
  const old = button.textContent; let ok = await navigator.clipboard?.writeText(text).then(() => true, () => false);
  if (!ok) { const x = el('textarea', { value: text }); (button.closest('dialog') || document.body).append(x); x.select(); ok = document.execCommand('copy'); x.remove(); }
  button.textContent = ok ? 'Copied' : 'Not copied'; setTimeout(() => { button.textContent = old; }, 2000);
}
const tabbed = rows => rows.map(r => r.join('\t')).join('\n');
function asking(heading, text, button, value) {   // the text given, null if cancelled or empty
  const d = $('#ask'), x = $('#ask-value'); $('#ask-title').textContent = heading; $('#ask-hint').textContent = text; $('#ask-ok').textContent = button; x.hidden = false; x.value = value; d.returnValue = ''; d.showModal(); x.select();
  return new Promise(done => { d.onclose = () => done((d.returnValue === 'ok' && x.value.trim()) || null); });
}
const rename = async (name, hint) => { const n = await asking(`Rename ${name}`, hint, 'Rename', name); return n === name ? null : n; };
const ask = (text, role, kind, className = '') => el('button', { textContent: text, className, disabled: running(), title: running() ? 'Not during a computation' : '', onclick: e => { e.stopPropagation(); choose(role, kind); } });

// Undo a step, for one surface or for the registrations; asks first if registrations would be lost
const undo = (what, role) => el('button', { textContent: 'Reset', className: 'quiet', disabled: running(), title: { load: `Remove the ${role} surface`, spherify: `Back to what was loaded: removes the sphere and the maps computed for the ${role} surface`, register: 'Remove the registrations made here' }[what], onclick: e => { e.stopPropagation(); reset(what, role); } });
const reset = attempt(async (what, role) => {
  const s = role && state.subjects[role], runs = (state.result ? 1 : 0) + state.compared.filter(c => c.run).length, others = state.compared.length - state.compared.filter(c => c.run).length;
  const sphere = what === 'spherify' && s.made.includes('sphere') && s.report.origin === 'computed', lost = what === 'register' ? [runs, 0] : what === 'load' || sphere ? [runs, others] : [0, 0];
  const text = [[lost[0], 'registration'], [lost[1], 'result to compare', 'results to compare']].filter(([n]) => n).map(([n, one, all]) => `${n} ${n > 1 ? all || one + 's' : one}`).join(' and ');
  if (text && !await confirmed({ load: `Remove the ${role} surface?`, spherify: `Reset the spherification of the ${role} surface?`, register: 'Reset the registration?' }[what], `This removes ${text}. Files already saved stay where they are.`, 'Reset')) return;
  await update(await post('reset', { what, role }));
});

// left side: the steps

function select(name) {
  const apart = splitting(), left = step === 'inspect' && name !== step && !!state?.result && !seen; if (left) seen = true;
  step = name;
  for (const e of document.querySelectorAll('.step')) e.toggleAttribute('aria-current', e.dataset.step === step);
  for (const e of document.querySelectorAll('[data-panel]')) e.hidden = e.dataset.panel !== step;
  $('#panels').scrollTop = 0;
  if (state) { if (left) steps(); jobCard(); foot(); }
  if (state) { extents(); if (splitting() !== apart) { solo = null; display(); refresh(); } }
}

function missing() {
  const [r, m] = ROLES.map(k => state.subjects[k]);
  return !r || !m ? 'Needs two surfaces.' : !r.sphere || !m.sphere ? 'Needs the sphere of both surfaces.' : shared().length ? '' : r.maps.length && m.maps.length ? 'Needs a map with the same name on both: in Loading, click a map to rename it.' : 'Needs a map with the same name on both.';
}

const flipped = (q, s = q.stages.at(-1)) => { const n = q.flips[s], b = q.flips.before; return `${number(n)} flipped triangles` + (n === 0 ? '' : n === b ? ', as before' : `, ${number(b)} before`); };
function steps() {
  const subjects = ROLES.map(r => state.subjects[r]), both = subjects.every(Boolean), q = state.result, run = running(), f = x => x?.toFixed(2) ?? '–';
  ROLES.forEach((role, k) => {
    const s = subjects[k], box = document.querySelector(`.file[data-role=${role}]`); box.classList.toggle('loaded', !!s);
    box.replaceChildren(...(s ? [el('div', { className: 'line' }, el('b', { textContent: title(role) }), ask('Change…', role, 'surface', 'quiet'), undo('load', role)), el('span', {}, ...wrap(label(s)))] : [el('b', { textContent: title(role) }), el('span', { textContent: ' not loaded' })]));
    const start = document.querySelector(`[data-start=${role}]`); start.hidden = !!s;
    if (!start.children.length) start.append(el('button', { textContent: `Load the ${role} surface…`, onclick: () => choose(role, 'surface') }), el('p', { className: 'hint', textContent: 'or drop its files here' }));
  });
  $('#pair').replaceChildren(...(both ? [el('b', { className: 'moving', textContent: label(subjects[1]) }), ' → ', el('b', { className: 'reference', textContent: label(subjects[0]) })] : []));
  $('#spheres').replaceChildren(...ROLES.flatMap((role, k) => {
    const s = subjects[k]; if (!s) return [];
    return [el('div', { className: 'made' }, el('div', { className: 'line' }, el('b', { className: role, textContent: title(role) }), s.made.length ? undo('spherify', role) : null), el('span', {}, s.sphere ? ({ conformal: 'conformal sphere', min_distortion: 'minimal-distortion sphere' })[s.report.method] || `sphere ${s.report.origin}` : 'no sphere yet', s.report.flips ? el('span', { className: 'warn', textContent: `, ${number(s.report.flips)} flipped triangles` }) : null))];
  }));
  $('#reset-registration').hidden = !q; $('#reset-registration').disabled = run;
  $('#needs').replaceChildren(el('div', { className: 'line' }, el('span', { textContent: run && state.job.kind === 'register' ? '' : q?.saved ? `Driven by ${q.features.join(', ')}, ${clock(q.seconds)}` : q ? 'From a saved transform' : both ? missing() : '' }), q ? undo('register') : null)); if (!$('#needs').textContent) $('#needs').replaceChildren();
  $('#summary').replaceChildren(...(q ? [...shared().map(n => el('p', {}, `${n} correlation ${f(q.cc.before?.[n])} → `, el('strong', { textContent: f(q.cc[q.stages.at(-1)]?.[n]) }))), el('p', { textContent: flipped(q) })] : []));
  $('#compare-summary').replaceChildren(...(state.compared.length ? [el('p', { textContent: [[state.compared.filter(c => c.run).length, 'earlier run'], [state.compared.filter(c => !c.run).length, 'other result']].filter(([n]) => n).map(([n, t]) => `${n} ${t}${n > 1 ? 's' : ''}`).join(', ') })] : []));
  const done = { load: both, spherify: both && !missing(), register: !!q, inspect: !!q && seen, compare: state.compared.length > 0, save: false }, next = Object.keys(done).find(k => !done[k] && k !== 'compare');   // the comparison is optional
  for (const e of document.querySelectorAll('.step')) { e.classList.toggle('done', done[e.dataset.step]); e.classList.toggle('next', e.dataset.step === next); }
  $('#axes-open').parentNode.hidden = $('#swap').hidden = !subjects.some(Boolean); $('#swap').disabled = run || !subjects.some(Boolean); $('#open-transform').disabled = run || !both || !subjects.every(s => s.sphere);
}

const now = j => { const s = j.steps.find(x => x.state === 'running'); return s ? s.name + (s.total ? `, iteration ${Math.min(s.done + 1, s.total)} of ${s.total}` : '') : j.steps.every(x => x.state === 'done') ? 'finishing' : 'starting'; };
const clock = t => (t < 60 ? `${t.toFixed(0)} s` : `${Math.floor(t / 60)} min ${String(Math.floor(t % 60)).padStart(2, '0')} s`);
function jobCard() {
  const j = state.job, bar = $('#overall');
  bar.hidden = !j?.running; $('#job').hidden = !j || (!j.running && step !== j.kind);   // once finished, only with its step
  for (const e of document.querySelectorAll('.step')) e.classList.toggle('running', !!j?.running && e.dataset.step === j.kind);
  if (!j) return;
  const home = document.querySelector(`.step[data-step=${j.kind}]`); if ($('#job').parentNode !== home) home.append($('#job'));
  bar.max = j.steps.length; bar.value = j.steps.reduce((a, s) => a + (s.state === 'done' ? 1 : s.state === 'running' && s.total ? s.done / s.total : 0), 0);
  $('#job-time').textContent = `${clock(j.seconds)}${j.running ? '' : j.error === 'Stopped.' ? ', stopped' : j.error ? ', failed' : ''}`;
  $('#job-error').textContent = j.error && j.error !== 'Stopped.' ? j.error : '';
  const list = $('#progress'), id = j.start + '';
  if (list.dataset.job !== id) { list.dataset.job = id; list.replaceChildren(...j.steps.map(s => el('li', {}, el('span', { textContent: s.name }), el('span'), el('progress', { ariaLabel: s.name })))); }
  j.steps.forEach((s, k) => {
    const li = list.children[k], bar = li.lastChild, unknown = s.state === 'running' && !s.total && j.running; li.dataset.state = s.state === 'running' && !j.running ? 'waiting' : s.state;
    li.children[1].textContent = s.state === 'waiting' ? '' : s.state === 'running' ? (s.total ? `${s.done} / ${s.total}` : '') : (s.total ? `${s.done} / ${s.total}, ` : '') + `${s.seconds.toFixed(s.seconds < 10 ? 1 : 0)} s`;
    li.title = s.total && s.state === 'done' && s.done < s.total ? 'Stopped before the largest number of iterations: no more improvement' : '';
    bar.max = s.total || 1; if (unknown) bar.removeAttribute('value'); else bar.value = s.state === 'done' ? bar.max : s.done;
  });
  const log = $('#log'), text = [...j.log, ...(j.error ? [j.error] : [])].join('\n');
  if (log.textContent !== text) { log.textContent = text; log.scrollTop = log.scrollHeight; }
}

// The foot of the right side always has the next thing to do, and why it is not possible yet.
const STEPS = { load: 'Loading', spherify: 'Spherification', register: 'Registration', inspect: 'Inspection', compare: 'Comparison', save: 'Saving' };
const doing = j => (j.kind === 'load' ? 'Remeshing' : STEPS[j.kind]);
const go = name => [STEPS[name] + ' →', () => select(name)];
function advice() {
  const j = state.job, subjects = ROLES.map(r => state.subjects[r]), empty = ROLES.filter((r, k) => !subjects[k]), need = missing(), spheres = subjects.every(s => s?.sphere), q = state.result;
  if (j?.running && j.kind === step) return { note: `${now(j)} (${clock(j.seconds)})`, go: ['Stop', attempt(async () => update(await post('cancel', {})))], stop: true };
  if (step === 'save') { const what = ticked(), all = $('#saves').querySelectorAll('h3 input:enabled').length; return { note: !all ? 'Nothing to save yet.' : what.length ? '' : 'Nothing is ticked.', go: [what.length < all ? `Download ticked (${what.length})` : 'Download all', what.length && !j?.running ? () => save(ticked()) : null] }; }
  if (empty.length && (step !== 'spherify' || empty.length === 2)) return { note: step === 'load' ? (empty.length === 2 ? '' : `The ${empty[0]} surface is missing.`) : 'Needs two surfaces.', go: step === 'load' ? [`Load ${empty[0]}…`, () => choose(empty[0], 'surface')] : go('load'), also: step === 'load' && empty.length === 1 ? go('spherify') : null };
  if (step === 'load') return need ? { note: need, go: go('spherify') } : { note: 'Both have a sphere and a map in common.', go: go('register'), also: go('spherify') };
  if (j?.running && ['spherify', 'register'].includes(step)) return { note: `${doing(j)} is running.`, go: go(j.kind) };
  if (step === 'spherify') {
    const todo = plan(), who = [...new Set(todo.map(t => t[0]))]; if (!todo.length && empty.length) return { note: `Nothing more to compute. The ${empty[0]} surface is missing.`, go: [`Load ${empty[0]}…`, () => choose(empty[0], 'surface')] };
    if (!todo.length) return need ? { note: `${need} Tick what to compute, or load it from files.`, go: ['Spherify'] } : { note: 'Nothing more to compute.', go: go('register') };
    return { note: 'To compute: ' + ROLES.map(r => [r, todo.filter(t => t[0] === r).map(t => t[1])]).filter(([, x]) => x.length).map(([r, x]) => `${r} ${x.join(', ')}`).join('; ') + '.' + (q && todo.some(t => t[1] === 'sphere') ? ' A new sphere removes the registrations.' : ''), go: [who.length > 1 ? 'Spherify both' : 'Spherify', spherify], also: need ? null : go('register') };
  }
  if (step === 'register') {
    if (need) return { note: need, go: go('spherify') };
    if (!transforms().length) return { note: 'Tick at least one transformation.', go: ['Register'] };
    if (!drivers.chosen().length) return { note: 'Tick at least one map to drive it.', go: ['Register'] };
    return { note: q?.saved ? `${runName(q)} is kept in Comparison.` : q ? 'Replaces the saved transform.' : '', go: [q ? 'Register again' : 'Register', registration], also: q ? go('inspect') : null };
  }
  if (step === 'inspect') return q ? { note: '', go: go('save'), also: go('compare') } : { note: '', go: go(spheres ? 'register' : 'spherify') };
  if (step === 'compare') return spheres ? { note: '', go: ['Add results…', () => choose('reference', 'result')], also: go('save') } : { note: 'Needs the sphere of both surfaces.', go: go('spherify') };
  return null;
}
function foot() {
  const a = advice(); $('#foot').hidden = !a; if (!a) return;
  $('#go-note').textContent = a.note; $('#go').textContent = a.go[0]; $('#go').onclick = a.go[1]; $('#go').disabled = !a.go[1] || (running() && /…$/.test(a.go[0])); $('#go').classList.toggle('stop', !!a.stop);
  $('#also').hidden = !a.also; if (a.also) [$('#also').textContent, $('#also').onclick] = a.also;
}

// right side: the parameters

const short = x => String(Number(x.toPrecision(2)));
const triangles = s => (s.original ? el('span', { textContent: `remeshed, 99% within ${short(s.original.distance[0])}`, title: `Distance to the original surface, of ${number(s.original.vertices)} vertices: below ${short(s.original.distance[0])} for 99% of it, at most ${short(s.original.distance[1])}` })
  : el('span', { className: s.thin > 0.05 ? 'warn' : '', textContent: `${(100 * s.thin).toFixed(s.thin < 0.095 ? 1 : 0)}% thin`, title: 'Triangles with an angle below 20°. When there are many, the maps and the sphere are less reliable: remesh the surface' }));
const removes = () => { const n = (state.result ? 1 : 0) + state.compared.length; return n ? ` The ${n > 1 ? `${n} registrations and results to compare are` : 'registration is'} removed.` : ''; };
const remesh = attempt(async role => {
  const s = state.subjects[role], n = await asking(`Remesh the ${role} surface`, `Even triangles on the same surface. Maps and regions are carried over; the sphere has to be computed again.${removes()} Number of vertices:`, 'Remesh', String(s.original?.vertices ?? s.vertices));
  if (n) await update(await post('remesh', { role, vertices: Number(n.replace(/[\s,]/g, '')) || 0 }));
});
const unmesh = attempt(async role => { if (!removes() || await confirmed(`Back to the original triangles of the ${role} surface?`, removes().trim(), 'Go back')) await update(await post('unmesh', { role })); });
function details(role) {
  const s = state.subjects[role], run = running(), head = el('h3', { textContent: title(role) });
  if (!s) return [head, el('p', { className: 'hint', textContent: 'Not loaded' })];
  const row = (name, value, button) => [el('dt', { textContent: name }), el('dd', {}, ...[value].flat()), button];
  head.append(el('span', {}, ask('Change…', role, 'surface', 'quiet'), undo('load', role)));
  return [head, el('p', { className: 'name' }, ...wrap(label(s))), el('dl', {},
    ...row('Size', `${number(s.vertices)} vertices`, el('span')),
    ...row('Mesh', triangles(s), el('span', { className: 'stack' }, el('button', { className: 'quiet', textContent: 'Remesh…', disabled: run, onclick: () => remesh(role) }),
      s.original ? el('button', { className: 'quiet', textContent: 'Original', title: 'Back to the original triangles, with the sphere and maps they had', disabled: run, onclick: () => unmesh(role) }) : null)),
    ...row('Sphere', s.sphere ? s.report.origin : 'none', ask(s.sphere ? 'Change…' : 'Load…', role, 'sphere', 'quiet')),
    ...row('Maps', s.maps.length ? el('div', { className: 'maps' }, ...s.maps.map(n => el('button', { textContent: n, title: 'Rename', disabled: run, onclick: attempt(async () => {
      const name = await rename(n, 'Maps with the same name on both surfaces are compared.');
      if (name) update(await post('rename', { role, old: n, new: name }));
    }) }))) : 'none', ask('Add…', role, 'map', 'quiet')),
    ...row('Regions', s.labels ? `${number(Object.keys(s.legend).length)} labels` : 'none', ask(s.labels ? 'Change…' : 'Load…', role, 'map', 'quiet')),
    ...row('Mask', s.mask ? `keeps ${(100 * s.mask.kept).toFixed(s.mask.kept > 0.995 ? 1 : 0)}%` : 'none', s.mask || s.labels ? el('button', { className: 'quiet', textContent: s.mask ? 'Change…' : 'Set…', disabled: run, onclick: () => masker(role) }) : ask('Load…', role, 'mask', 'quiet')))];
}
const OUTSIDE = /^$|unknown|medial.?wall|corpus.?callosum|^\?+$/i;   // regions that are usually left out
function masker(role) {   // the regions to leave out, or a file
  const s = state.subjects[role], o = state.subjects[other(role)], names = l => [...new Map(Object.values(l).map(([n, c]) => [n, c]))].sort((a, b) => OUTSIDE.test(b[0]) - OUTSIDE.test(a[0]) || a[0].localeCompare(b[0])), last = s.mask?.from[0] === 'regions' ? s.mask.from[1] : null;
  const act = a => attempt(async () => { update(await post('mask', { role, ...a })); $('#mask').close(); }), list = () => [...$('#mask-regions').querySelectorAll('input:checked')].map(e => e.value), ready = () => { $('#mask-ok').disabled = !list().length; };
  $('#mask-title').replaceChildren(el('span', {}, 'Mask of the ', el('span', { className: role, textContent: role }), ' surface'));
  $('#mask-choice').hidden = $('#mask-ok').hidden = !s.labels; $('#mask-both').parentNode.hidden = !(o?.labels && names(o.legend).some(([n]) => names(s.legend).some(([m]) => m === n)));
  $('#mask-regions').replaceChildren(...(s.labels ? names(s.legend).map(([n, c]) => el('label', { className: 'check' }, el('input', { type: 'checkbox', value: n, checked: last ? last.includes(n) : OUTSIDE.test(n), onchange: ready }), el('i', { style: `background: rgb(${c})` }), n || 'without a label')) : []));
  $('#mask-file').onclick = () => { $('#mask').close(); choose(role, 'mask'); }; $('#mask-invert').hidden = $('#mask-remove').hidden = !s.mask; $('#mask-invert').onclick = act({ invert: true }); $('#mask-remove').onclick = act({});
  $('#mask-ok').onclick = () => act({ regions: list(), both: !$('#mask-both').parentNode.hidden && $('#mask-both').checked })(); ready(); $('#mask').showModal();
}
$('#mask-cancel').onclick = () => $('#mask').close();

const transforms = () => checked('#transforms > label input'), local = () => checked('#local-levels input').map(Number);
const checked = q => [...document.querySelectorAll(q)].filter(e => e.checked).map(e => e.value);
let which = 'both';   // surfaces to spherify
const chosenRoles = () => { const there = ROLES.filter(r => state.subjects[r]); return there.length < 2 || which === 'both' ? there : [which]; };
function plan() {   // what Spherify would do: [role, item]
  const maps = checked('.feature'), sphere = $('#do-sphere').checked, all = $('#replace').checked, radius = Number($('#radius').value);
  return chosenRoles().flatMap(r => { const s = state.subjects[r];
    return [...(sphere ? (all || !s.sphere || ![null, $('#method').value].includes(s.report.method) ? [[r, 'sphere']] : s.radius !== radius ? [[r, 'radius']] : []) : []), ...maps.filter(n => all || !s.maps.includes(n)).map(n => [r, n])]; });
}

function have() {   // what each surface has, and what would be computed
  const todo = plan(), roles = chosenRoles(), there = ROLES.filter(r => state.subjects[r]);
  segmented($('#which'), [['both', 'Both'], ['reference', 'Reference'], ['moving', 'Moving']], there.length === 1 ? there[0] : which, v => { which = v; have(); foot(); });
  for (const b of $('#which').children) b.disabled = there.length < 2;
  ROLES.forEach((r, k) => { for (const row of [$('#have').tHead.rows[0], ...$('#have').tBodies[0].rows]) row.cells[k + 1].classList.toggle('dim', !roles.includes(r)); });
  $('#undo').hidden = !there.some(r => state.subjects[r].made.length);
  ROLES.forEach((r, k) => $('#undo').cells[k + 1].replaceChildren(...(state.subjects[r]?.made.length ? [undo('spherify', r)] : [])));
  for (const row of document.querySelectorAll('#have tbody tr')) ROLES.forEach((r, k) => {
    const s = state.subjects[r], n = row.dataset.item, there = s && (n === 'sphere' ? s.sphere : s.maps.includes(n)), will = todo.some(t => t[0] === r && (t[1] === n || (n === 'sphere' && t[1] === 'radius')));
    row.cells[k + 1].textContent = will ? (todo.some(t => t[0] === r && t[1] === 'radius') && n === 'sphere' ? 'new radius' : 'to compute') : !there ? '–' : n === 'sphere' ? s.report.origin : s.computed?.includes(n) ? 'computed' : 'loaded';
    row.cells[k + 1].className = (will ? 'will' : there ? '' : 'hint') + (roles.includes(r) ? '' : ' dim');
  });
  ROLES.forEach((r, k) => $('#have').tFoot.rows[0].cells[k + 1].replaceChildren(...(state.subjects[r] ? [ask('Sphere…', r, 'sphere'), ask('Maps…', r, 'map')] : [ask('Surface…', r, 'surface')])));
}

function reports() {
  const roles = ROLES.filter(r => state.subjects[r]?.sphere), row = (name, tip, f) => el('tr', { title: tip }, el('th', { textContent: name }), ...ROLES.map(r => { const s = state.subjects[r]; return s?.sphere ? el('td', { textContent: f(s), className: name === 'Flipped triangles' && s.report.flips ? 'warn' : '' }) : el('td', { textContent: '–', className: 'hint' }); }));
  $('#reports').replaceChildren(...(roles.length ? [el('h3', { textContent: 'Quality of the spheres' }), el('table', { id: 'sphere-report' }, el('tr', {}, el('th'), ...ROLES.map(r => el('th', {}, el('b', { className: r, textContent: title(r) })))),
    row('Flipped triangles', 'Triangles turned over on the sphere', s => number(s.report.flips)), row('Area distortion', 'Median of |log det J| from the surface to its sphere, both with the same total area', s => s.report.distortion.toFixed(2)), row('Shape distortion', 'Median of the log of the ratio of the two stretches of a triangle, from the surface to its sphere (0: conformal)', s => s.report.shape.toFixed(2)), row('Radius', 'In the files saved', s => s.radius))] : []));
}

function drivers() {
  const names = shared(), body = $('#drivers tbody'), before = Object.fromEntries([...body.rows].map(t => [t.dataset.map, [t.querySelector('[type=checkbox]').checked, t.querySelector('[type=number]').value]]));
  $('#masked').parentNode.hidden = !ROLES.some(r => state.subjects[r]?.mask); $('#drivers').hidden = !names.length; $('#no-driver').hidden = !!names.length;
  if (Object.keys(before).join() === names.join()) return;
  const first = names.includes('sulc') ? 'sulc' : names[0], none = !drivers.touched || !names.some(n => before[n]?.[0]);   // sulc, until another choice is made
  body.replaceChildren(...names.map(n => {
    const [on, w] = none ? [n === first, before[n]?.[1] ?? 1] : before[n] || [false, 1];
    const row = el('tr', {}, el('td', {}, el('label', {}, el('input', { type: 'checkbox', checked: on }), n)), el('td', {}, el('input', { type: 'number', min: 0, step: 0.1, value: w, ariaLabel: 'Weight of ' + n })));
    row.dataset.map = n; return row;
  }));
  weights();
}
drivers.chosen = () => [...$('#drivers tbody').rows].filter(t => t.querySelector('[type=checkbox]').checked);
const weights = () => { for (const t of $('#drivers tbody').rows) t.querySelector('[type=number]').disabled = !t.querySelector('[type=checkbox]').checked; };

const LEVELS = { iterations: ['Iterations', 'Largest number of iterations'], ring: ['Block k', 'Size of the blocks: the k-ring of the block centre on the working mesh, whose edges are a quarter of the block spacing (k = 3: 37 vertices). Larger blocks are slower'],
  smooth: ['Map σ', 'Smoothing of the maps'], sigma_fusion: ['Fusion σ', 'Width of the blending of the block updates'],
  sigma: ['Field σ', 'Width of the kernels of the velocity field'], sigma_elastic: ['Elastic σ', 'Smoothing of the field after each update: larger is more regular'], spin_max: ['Spin cap (°)', 'Largest rotation of the field about each block centre'] };
const tuned = () => [...document.querySelectorAll('#levels input')];
const isChanged = e => e.value !== '' && Number(e.value) !== Number(e.dataset.value || NaN);
function levels(reset) {   // values typed by the user are kept, the others follow the variant
  const lv = state.settings.levels[$('#variant').value], old = reset ? {} : Object.fromEntries(tuned().filter(isChanged).map(e => [e.name, e.value]));
  $('#levels thead').replaceChildren(el('tr', {}, el('th', { textContent: 'Level' }), ...lv.map((_, i) => el('th', { textContent: i }))));
  $('#levels tbody').replaceChildren(...Object.entries(LEVELS).map(([key, [name, tip]]) => el('tr', { title: tip }, el('th', { textContent: name }), ...lv.map((x, i) => {
    if (!(key in x)) return el('td');
    const [min, max] = state.settings.bounds[key], e = el('input', { type: 'number', name: `${key} ${i}`, min, max, step: ['iterations', 'ring'].includes(key) ? 1 : 'any', value: old[`${key} ${i}`] ?? x[key] ?? '', ariaLabel: `${name}, level ${i}` });
    e.dataset.value = x[key] ?? ''; return el('td', {}, e);
  }))));
  if (reset) { $('#max_angle').value = state.settings.max_angle; $('#fold_guard').checked = true; }
  const all = lv.map((x, i) => i).filter(i => 'sigma' in lv[i]), name = i => `Level ${i}`;
  if (!$('#local-levels').children.length) $('#local-levels').replaceChildren(...all.map(i => el('label', { className: 'pill', title: 'Each level starts from the result of the coarser ones' }, el('input', { type: 'checkbox', value: i, checked: true }), name(i))));
  changed();
}
function changed() {
  const all = $('#local-levels').children.length, some = local().length, whole = $('#transforms [value=polymobius]');
  whole.checked = some > 0; whole.indeterminate = some > 0 && some < all;
  const on = transforms(), levels = local(), lv = state.settings.levels[$('#variant').value];
  tuned().forEach(e => { e.classList.toggle('changed', isChanged(e)); const i = Number(e.name.split(' ')[1]); e.disabled = 'sigma' in lv[i] ? !levels.includes(i) : !on.includes('mobius'); });
  const n = tuned().filter(isChanged).length + ($('#variant').value !== $('#variant').options[0].value) + (Number($('#max_angle').value) !== state.settings.max_angle) + !$('#fold_guard').checked;
  $('#defaults').hidden = $('#changes').hidden = !n; $('#changes').textContent = `${n} changed`; $('#max_angle').disabled = !on.includes('rotation'); foot();
}

const show = s => { stage = s; display(); resultCard(); refresh(); };
const runName = q => q.name || (q.run ? `Run ${q.run}` : 'Saved transform');
const inner = t => Object.entries(t).map(([k, v]) => `${(LEVELS[k]?.[0] || k).replace(/ \(.*/, '')} ${v}`).join(', ');
function settingsOf(q) {   // of a registration, for reading: [name, value]
  const c = q.changed;
  return [['Maps', q.features.map((n, i) => (q.features.length > 1 ? `${n} × ${q.weights[i]}` : n)).join(', ')], ['Transformations', q.transformations.map(t => STAGES[t === 'polymobius' ? 'full' : t]).join(', ')], ...(q.levels.length ? [['Local levels', q.levels.join(', ')]] : []),
    ['Similarity', [...$('#metric').options].find(o => o.value === q.metric)?.text ?? q.metric], ['Deformed', q.symmetric ? 'both, halfway' : 'the moving one'], ...(q.masks ? [['Masks', 'used']] : []), ['Variant', q.variant],
    ...Object.entries(c).map(([k, v]) => (k.startsWith('level ') ? ['Level ' + k.slice(6), inner(v)] : k === 'max_angle' ? ['Largest rotation', `${v}°`] : ['Flipped triangles', 'not prevented'])), ['Time', clock(q.seconds)]];
}
const against = (q, r) => { const a = settingsOf(q), b = new Map(r ? settingsOf(r) : []), n = new Set(a.map(x => x[0])); return [...a.filter(([k, v]) => k !== 'Time' && b.get(k) !== v), ...[...b.keys()].filter(k => !n.has(k)).map(k => [k === 'Local levels' ? 'no' : k, k === 'Local levels' ? 'local levels' : 'default'])].map(([k, v]) => `${k.toLowerCase()} ${v}`).join('; '); };
function reuse(q) {   // the form takes the settings of a registration
  drivers.touched = true;
  for (const t of $('#drivers tbody').rows) { const i = q.features.indexOf(t.dataset.map); t.querySelector('[type=checkbox]').checked = i >= 0; if (i >= 0) t.querySelector('[type=number]').value = q.weights[i]; }
  $('#variant').value = q.variant; levels(true); $('#metric').value = q.metric; $('#symmetric').value = q.symmetric ? '1' : '0'; $('#masked').checked = q.masks || !ROLES.some(r => state.subjects[r]?.mask);
  for (const e of document.querySelectorAll('#transforms > label input')) e.checked = q.transformations.includes(e.value);
  for (const e of document.querySelectorAll('#local-levels input')) e.checked = q.levels.includes(Number(e.value));
  for (const e of tuned()) { const [k, i] = e.name.split(' '), v = q.changed[`level ${i}`]?.[k]; if (v !== undefined) e.value = v; }
  $('#max_angle').value = q.changed.max_angle ?? state.settings.max_angle; $('#fold_guard').checked = q.changed.fold_guard ?? true;
  weights(); changed(); select('register');
}
// Correlation of the maps, over the whole surface or the mean of that over the k-ring of each vertex
let extent = localStorage.extent === 'patches' ? 'patches' : 'global';
const means = {}, rings = () => Math.max(1, Math.min(10, Math.round(Number($('#rings').value)) || 3));
$('#rings').value = localStorage.rings || 3;
function extents() {   // the choice is that of the inspection and of the comparison, and shown in the current one
  const row = $('#extent-row'), on = $('#show').value === 'patch', home = step === 'compare' ? $('#comparison').parentNode : $('#scores'); if (row.nextElementSibling !== home) home.before(row);
  row.hidden = !shared().length || (step === 'compare' && results().length < 2); if (row.hidden) return;
  segmented($('#extent'), [['global', 'Global', 'Correlation over the whole surface'], ['patches', 'Patches', 'Mean of the correlations over the patch around each vertex']], extent, v => { localStorage.extent = extent = v; correlations(); });
  $('#rings-label').hidden = $('#patch-map').hidden = extent === 'global' && !on; $('#patch-map').ariaPressed = String(on);
}
function correlations() { resultCard(); compareCard(); if (splitting() || $('#show').value === 'patch') refresh(); }
$('#rings').onchange = () => { $('#rings').value = localStorage.rings = rings(); saves(); correlations(); };
$('#patch-map').onclick = () => { $('#show').value = $('#show').value === 'patch' ? 'own' : 'patch'; $('#show').onchange(); };
const patched = (role, stages, then) => {   // { stage: { map: mean } }, empty until it is computed; then: what shows it
  const key = () => [state.revision, rings(), stages].join(' '), k = key(); if (means[role]?.key === k) return means[role].x;
  attempt(async () => { const x = await Promise.all(stages.map(stage => array({ what: 'means', role, stage, show: 'patch', k: rings() }))); if (key() !== k) return; means[role] = { key: k, x: Object.fromEntries(stages.map((s, i) => [s, x[i]])) }; then(); })(); return {};
};
function resultCard() {
  const q = state.result; $('#result').hidden = !q; $('#no-result').hidden = !!q; if (!q) return;
  const names = shared(), dice = Object.values(q.dice).some(x => x !== null), f = x => x === undefined || x === null ? '–' : x.toFixed(3);
  extents(); const cc = extent === 'global' || !names.length ? q.cc : patched('reference', q.stages, resultCard);
  $('#scores').replaceChildren(el('tr', {}, el('th', { textContent: 'Correlation' }), ...names.map(n => el('th', { textContent: n })), dice ? el('th', { textContent: 'Dice' }) : null, el('th', { textContent: 'Flips' })),
    ...q.stages.map(s => { const row = el('tr', {}, el('th', { textContent: STAGES[s] }), ...names.map(n => el('td', { textContent: f(cc[s]?.[n]) })), dice ? el('td', { textContent: f(q.dice[s]) }) : null, el('td', { textContent: number(q.flips[s]) })); row.toggleAttribute('aria-current', s === stage); row.onclick = () => show(s); return row; }));
  $('#result-settings').hidden = !q.saved; $('#result-name').textContent = runName(q); $('#reuse').disabled = running();
  $('#result-note').replaceChildren(...(q.saved ? settingsOf(q).flatMap(([n, v]) => [el('dt', { textContent: n }), el('dd', { textContent: v })]) : []));
}

// The results to compare: [id, name, stage]; side by side, those that are ticked have each its views
const results = () => [['before', 'Before', 'before'], ...(state.result ? [['result', runName(state.result), state.result.stages.at(-1)]] : []), ...state.compared.map(x => [x.id, x.name, x.id])].filter(([k]) => state.comparison[k]);
const aside = new Set(['before']), splitting = () => split && step === 'compare' && !!state && results().length > 1;
function tick(k) { aside[aside.has(k) ? 'delete' : 'add'](k); solo = null; display(); refresh(); }
function compareCard() {
  extents(); const q = state.result, names = shared(), rows = results(), patches = extent === 'patches' && names.length && rows.length > 1, r = patches ? patched('moving', rows.map(x => x[2]), compareCard) : null;
  const c = patches ? Object.fromEntries(rows.map(([k, , at]) => [k, { ...state.comparison[k], cc: r[at] }])) : state.comparison, dice = Object.values(c).some(x => x.dice !== undefined && x.dice !== null), run = running();
  const apart = splitting();
  $('#split').hidden = $('#comparison').hidden = $('#comparison-note').hidden = $('#copy-comparison').hidden = rows.length < 2; if (rows.length < 2) return;
  segmented($('#split'), [[false, 'One at a time', 'The row clicked, in the usual views'], [true, 'Side by side', 'The rows ticked, each in its own view']], split, v => { split = v; solo = null; display(); refresh(); });
  const cols = [...names.map(n => [n, x => x.cc?.[n], 1, 3]), ...(dice ? [['Dice', x => x.dice, 1, 3]] : []), ['Flips', x => x.flips, -1, 0, 'Triangles turned over that were not on the sphere'], ['Area sd', x => x.area_sd, -1, 2, 'Standard deviation of log det J, the log area change'], ['Area 1%', x => x.area_p99, -1, 2, 'Largest 1% of log det J, the log area change, in absolute value'], ['Grad 5%', x => x.grad_p95, -1, 3, 'Largest 5% of ‖∇ log det J‖, how abruptly the area change varies, per unit of a sphere of radius 100']];
  const round = (v, d) => (v === undefined || v === null ? null : Number(v.toFixed(d)));   // the best as shown
  $('#copy-comparison').onclick = e => copied(e.target, tabbed([['Method', ...cols.map((x, i) => (patches && i < names.length ? `${x[0]} (patches, k = ${rings()})` : x[0]))], ...rows.map(([k, name]) => [name, ...cols.map(([, get]) => get(c[k]) ?? '')])]));
  const best = cols.map(([, get, sign, d]) => Math.max(...rows.filter(([k]) => k !== 'before').map(([k]) => sign * (round(get(c[k]), d) ?? -Infinity))));
  const shownAs = k => (k === 'result' ? q.stages.at(-1) : k);
  $('#comparison').replaceChildren(el('tr', {}, el('th', { textContent: 'Method' }), ...cols.map(([n, , , , tip]) => el('th', { textContent: n, title: tip || `Correlation of ${n}` }))),
    ...rows.flatMap(([k, name]) => {
      const x = state.compared.find(e => e.id === k), cells = cols.map(([, get, sign, d], i) => { const v = get(c[k]); return el('td', { textContent: v === undefined || v === null ? '–' : d ? v.toFixed(d) : number(v), className: k !== 'before' && round(v, d) !== null && sign * round(v, d) === best[i] ? 'best' : '' }); });
      const tools = x ? el('span', { className: 'tools' }, x.run ? el('button', { className: 'quiet', textContent: 'Use', title: 'Inspect and save this one', disabled: run, onclick: attempt(async e => { e.stopPropagation(); const s = await post('compared', { id: k, current: true }); stage = 'result'; await update(s); }) }) : null, ...(x.ambiguous ? [el('button', { className: 'quiet', textContent: '⇄', title: `Read as the ${other(x.direction)} surface's vertices on the ${x.direction} sphere`, disabled: run, onclick: attempt(async e => { e.stopPropagation(); update(await post('compared', { id: k, reverse: true })); }) })] : []),
        el('button', { className: 'quiet', textContent: '×', ariaLabel: `Remove ${name}`, disabled: run, onclick: attempt(async e => { e.stopPropagation(); update(await post('compared', { id: k, remove: true })); }) })) : null;
      const r = k === 'result' ? (q.saved ? q : null) : x?.run ? x : null, diff = r && r !== q && q?.saved ? against(r, q) : '';
      const head = el('th', {}, el('span', {}, apart ? el('input', { type: 'checkbox', checked: !aside.has(k), ariaLabel: `Show ${name}`, onclick: e => { e.stopPropagation(); tick(k); } }) : null, name)); head.title = r ? settingsOf(r).map(s => s.join(': ')).join('\n') + '\nDouble-click to rename' : x ? `${x.file}\n${x.direction === 'both' ? 'transform' : `${x.direction} vertices on the ${other(x.direction)} sphere`}. Double-click to rename` : '';
      if (x || r) head.ondblclick = attempt(async e => { e.stopPropagation(); const n = await rename(name, 'Name of this result in the table and in the views.'); if (n) update(await post('compared', { id: k, name: n })); });
      const row = el('tr', { onclick: () => (apart ? tick(k) : show(shownAs(k))) }, head, ...cells);
      row.toggleAttribute('aria-current', !apart && shownAs(k) === stage);
      return diff || tools ? [row, el('tr', { className: 'note', onclick: row.onclick }, el('td', { colSpan: cols.length + 1 }, el('div', {}, el('span', { textContent: diff || '' }), tools)))] : [row];
    }));
}

function format(what, kind) {   // menu of the formats of an item to save, by default that of the surface
  const s = state.subjects[what === 'result' ? 'moving' : what], items = Object.entries(state.settings.formats[kind]).map(([e, n]) => [e, e ? `${n} (${e})` : n]);
  const menu = el('select', { ariaLabel: `Format of the ${kind === 'mesh' ? 'sphere' : 'maps'}: ${what}`, onchange: e => { (formats[what] ||= {})[kind] = e.target.value; } });
  options(menu, items, formats[what]?.[kind] ?? s.formats[kind]); return menu;
}
const unticked = new Set(), ticked = () => checked('#saves h3 input');
const tip = (textContent, title) => el('span', { textContent, title });
function saves() {
  const q = state.result, part = (name, className, text, what) => { const there = Array.isArray(text);
    return el('section', { className: 'card ' + className }, el('h3', {}, el('label', { className: 'check' }, el('input', { type: 'checkbox', value: what, checked: there && !unticked.has(what), disabled: !there, onchange: e => { unticked[e.target.checked ? 'delete' : 'add'](what); foot(); } }), el('b', { textContent: name })),
      there ? el('button', { className: 'quiet', textContent: 'Download', ariaLabel: `Download: ${name}`, disabled: running(), onclick: () => save([what]) }) : null),
    there ? el('ul', {}, ...text.map(t => el('li', {}, ...[t].flat()))) : el('p', { className: 'hint', textContent: text })); };
  $('#saves').replaceChildren(...ROLES.map(r => { const s = state.subjects[r];
    return part(title(r), r, s?.sphere ? [[s.original ? `Remeshed surface; sphere, radius ${s.radius}` : `Sphere, radius ${s.radius}`, format(r, 'mesh')], ...(s.original ? ['Sphere of the original vertices'] : []), ...(s.maps.length ? [[`Maps: ${s.maps.join(', ')}`, format(r, 'map')]] : [])] : s ? 'No sphere yet.' : 'Not loaded.', r); }),
  part(q?.saved ? `Registration, ${runName(q)}` : 'Registration', '', q?.saved ? [[tip('Moved spheres, matched surfaces', 'Each sphere moved onto the other; each surface with the vertices and triangles of the other, so that the same vertex is at the same place on both'), format('result', 'mesh')], [tip(ROLES.some(r => state.subjects[r].maps.length) ? 'Carried maps, area changes' : 'Area changes', 'The maps of each surface on the other; the area change made by the registration on the sphere (log det J), its gradient, and the area change from each surface to the other (natural logarithms)'), format('result', 'map')], ...(shared().length ? [tip(`Patch correlations (k = ${rings()})`, 'Correlation of each map with that of the other surface over the k-ring of each vertex; k is chosen in Inspection')] : []), ...(ROLES.some(r => state.subjects[r].labels) ? [tip('Carried regions', 'The regions of each surface on the other, in the format of their file')] : []), `Transformations: ${q.stages.slice(1).map(s => STAGES[s]).join(', ')} (.npz)`, 'Settings and scores (registration.json)', ...(ROLES.some(r => state.subjects[r].original) ? ['The same on the original vertices of the remeshed surfaces'] : [])]
    : q ? 'This registration comes from a saved transform.' : 'No registration yet.', 'result'));
}
function nameOf(what) {   // proposed for the folder made for these items
  const safe = s => label(s).replace(/(\.surf)?\.(gii|vt[kp]|ply|obj)$/i, '').replace(/[^\w.-]+/g, '_'), [r, m] = ROLES.map(k => state.subjects[k]), one = what.length === 1 && what[0], both = r && m ? `${safe(m)}_to_${safe(r)}` : safe(r || m);
  return one === 'result' ? both + '_registration' : one ? safe(state.subjects[one]) + '_sphere' : both;
}

function display() {
  const q = state.result, [r, m] = ROLES.map(k => state.subjects[k]), own = [...(q ? q.stages : []), ...(state.live ? ['live'] : [])], spheres = !!(r?.sphere || m?.sphere);
  const stages = [...own, ...(!q && state.compared.length ? ['before'] : []), ...state.compared.map(c => c.id)];
  if (!stages.includes(stage)) stage = 'before';
  segmented($('#stages'), own.map((s, i) => [s, STAGES[s], `Key ${i + 1}`]), stage, show);
  const items = [['own', 'Own map']];
  if (moves()) items.push(['other', 'Map of the other'], ['difference', 'Moving − reference'], ...(shared().length ? [['patch', 'Patch correlation']] : []), ['area', 'log det J transfo.'], ['gradient', '‖∇ log det J‖ transfo.'], ['surfaces', 'log det J surfaces']);
  if (spheres) items.push(['distortion', 'log det J spherif.']);
  if (r?.labels || m?.labels) { items.push(['labels', 'Regions']); if (moves()) items.push(['otherlabels', 'Regions of the other']); }
  items.push(['none', 'Nothing']);
  options($('#show'), items, $('#show').value || 'own');
  const what = $('#show').value, lines = $('#contours').checked, names = what === 'own' ? [...new Set(ROLES.flatMap(k => state.subjects[k]?.maps || []))] : shared();
  options($('#map'), names.map(n => [n, n]), $('#map').value || 'sulc');
  $('#map-label').classList.toggle('off', !(lines || ['own', 'other', 'difference', 'patch'].includes(what)) || !names.length); $('#level-label').hidden = !lines;
  extents(); arrange(what, lines, spheres); compareCard();
}

// The views: { role, sphere, at: stage (null: the current one), own: only its own map }. Usually the two surfaces above their spheres; side by side,
// a column for each result, on the moving surface, after what it should match.
const USUAL = [0, 1, 2, 3].map(i => ({ key: 'view ' + i, role: ROLES[i % 2], sphere: i > 1, at: null, col: i % 2 }));
let panes = USUAL, extra = [];
const boxes = () => (panes === USUAL ? [...document.querySelectorAll('.view:not(.extra)')] : extra);
function arrange(what, lines, spheres) {
  const apart = splitting(), differ = lines || ['other', 'difference', 'otherlabels', ...CHANGES].includes(what), usual = apart && !differ ? '1' : layout;   // the surfaces are the same for all the results otherwise
  if (apart) {
    const list = results().filter(([k]) => !aside.has(k)).map(([k, name, at]) => ({ role: 'moving', id: k, name, at }));
    if (!['difference', ...CHANGES].includes(what) || !list.length) { const role = ['other', 'otherlabels'].includes(what) ? 'moving' : 'reference'; list.unshift({ role, own: true, name: title(role), at: null }); }
    const next = list.flatMap((p, col) => [false, true].map(sphere => ({ ...p, sphere, col, key: [p.role, p.own ? 'own' : p.at, sphere].join(' ') }))), keys = l => l.map(p => p.key + p.name).join('\n');
    if (panes === USUAL || keys(next) !== keys(panes)) {
      panes = next; for (const e of extra) e.remove();
      extra = panes.map((p, i) => el('div', { className: `view extra ${p.role}` }, el('b', { textContent: p.own ? `${p.name} ${p.sphere ? 'sphere' : 'surface'}` : p.name }), el('span'), el('button', { className: 'solo quiet', onclick: () => enlarge(i) }), el('i', { className: 'scalebar', hidden: true })));
      $('#views').append(...extra);
    }
  } else if (panes !== USUAL) { panes = USUAL; for (const e of extra) e.remove(); extra = []; }
  segmented($('#rows'), [['01', 'Both', 'The surfaces above their spheres'], ['0', 'Surfaces'], ['1', 'Spheres']], usual, v => { layout = v; display(); });
  for (const b of $('#rows').children) { b.disabled = !spheres || usual !== layout || (apart && !differ); if (apart && !differ) b.title = 'These colours are the same on the surface for all the results'; }
  if (solo !== null && (!panes[solo] || (panes[solo].sphere && !spheres))) solo = null;
  const rows = spheres ? [...usual].map(Number) : [0], n = panes.at(-1).col + 1, area = $('#views').getBoundingClientRect(); let grid = [n, rows.length];
  if (apart && rows.length === 1) { const side = c => Math.min(area.width / c, area.height / Math.ceil(n / c)), c = [...Array(n)].map((_, k) => k + 1).reduce((a, b) => (side(b) > side(a) + 1 ? b : a)); grid = [c, Math.ceil(n / c)]; }
  const cells = panes.map((p, i) => (solo !== null ? (i === solo ? [0, 0] : null) : !rows.includes(+p.sphere) ? null : rows.length === 1 ? [p.col % grid[0], Math.floor(p.col / grid[0])] : [p.col, +p.sphere]));
  if (solo !== null) grid = [1, 1];
  $('#views').classList.toggle('solo', solo !== null); $('#views').style.gridTemplateColumns = apart ? `repeat(${grid[0]}, minmax(0, 1fr))` : ''; $('#views').style.gridTemplateRows = apart ? `repeat(${grid[1]}, minmax(0, 1fr))` : '';
  for (const e of document.querySelectorAll('.view:not(.extra)')) e.hidden = apart;
  boxes().forEach((e, i) => { const c = cells[i], b = e.querySelector('.solo'); e.hidden = !c; b.textContent = solo === null ? 'Enlarge' : 'All views'; b.hidden = !state.subjects[panes[i].role];
    if (apart && c) Object.assign(e.style, { gridColumn: c[0] + 1, gridRow: c[1] + 1, borderLeftWidth: c[0] ? '1px' : 0, borderTopWidth: c[1] ? '1px' : 0,
      borderRightWidth: rows.length === 1 && i >> 1 === n - 1 && c[0] < grid[0] - 1 ? '1px' : 0, borderBottomWidth: rows.length === 1 && c[1] === grid[1] - 2 && (i >> 1) + grid[0] >= n ? '1px' : 0 }); });
  viewer?.arrange(panes.map(p => p.key), cells, grid);
}
const enlarge = i => { solo = solo === null ? i : null; display(); };
function score(p, r) {   // of a result, for what is shown; r: means of the patch correlations, if they are
  const x = state.comparison[p.id], what = $('#show').value, map = $('#map').value, f = (n, v) => (v === undefined || v === null ? '' : `${n} = ${v.toFixed(3)}`);
  return !x ? '' : what === 'area' ? f('sd', x.area_sd) : what === 'gradient' ? f('largest 5%', x.grad_p95) : what === 'surfaces' ? '' : what.includes('labels') ? f('Dice', x.dice) : ['none', 'distortion'].includes(what) && !$('#contours').checked ? '' : r ? f('mean r', r[map]) : f('r', x.cc?.[map]);
}

async function update(s) {
  const old = state; state = s;
  if (!old) $('#method').value = ROLES.map(r => s.subjects[r]?.report.method).find(Boolean) || 'conformal';
  if (old?.revision !== s.revision) arrays = new Map();
  const news = old?.revision !== s.revision, jobs = old?.job?.running !== s.job?.running;
  if (!old) { levels(true); $('#metric').value = s.settings.metric; $('#version').textContent = s.version; }
  if (!s.result || (s.job?.running && s.job.kind === 'register')) seen = false;
  if (news || jobs) { for (const r of ROLES) document.querySelector(`[data-details=${r}]`).replaceChildren(...details(r)); steps(); have(); reports(); drivers(); saves(); compareCard(); changed(); }
  $('#example-row').hidden = ROLES.some(r => s.subjects[r]);
  jobCard(); foot();
  if (old?.job?.running && !s.job.running && s.job.error && s.job.error !== 'Stopped.' && step !== s.job.kind) toast(s.job.error);
  if (old?.job?.running && !s.job.running && !s.job.error) toast(`${doing(s.job)} done in ${clock(s.job.seconds)}.`, true);
  const now = s.live, newLive = now?.id !== old?.live?.id || !now !== !old?.live;
  if (newLive) {
    for (const k of arrays.keys()) if (k.includes('stage=live')) arrays.delete(k);
    if (now && !old?.live) stage = 'live';
    if (!now && stage === 'live') stage = s.result ? s.result.stages.at(-1) : 'before';
  }
  if (news) {
    const same = r => old?.subjects[r]?.id === s.subjects[r]?.id;   // points and colour range go with the surfaces
    if (stage === 'result') stage = s.result ? s.result.stages.at(-1) : 'before';
    points = points.filter(p => same(p.role)); if (!points.includes(chosen)) chosen = points.at(-1) || null; if (!ROLES.every(same)) fixed = null;
    const id = s.result && s.result.stages.join(); if (id && old?.job?.running && !s.job.running && s.job.kind === 'register') { stage = s.result.stages.at(-1); if (step === 'register') select('inspect'); } else if (id && !hadResult) { stage = s.result.stages.at(-1); select('inspect'); } hadResult = id;
    display(); resultCard(); refresh();
  } else if (newLive) { if (!now !== !old?.live) { display(); resultCard(); } if (stage === 'live' || !now) refresh(); }
  if (s.job?.running && !busy) { busy = true; setTimeout(poll, now ? 250 : 600); }
}
async function poll() {
  busy = false;
  try { await update(await post('state')); } catch (e) { toast(e); if (state?.job?.running && !busy) { busy = true; setTimeout(poll, 3000); } }
}

// views

const viewer = (() => { try { return new Viewer($('#gl'), attempt(pick), () => sides(''), (view, vertex) => probe(view, vertex)); } catch (e) { toast(e); return null; } })();
const sides = name => segmented($('#sides'), ['Left', 'Right', 'Front', 'Back', 'Top', 'Bottom'].map(v => [v, v]), name, v => viewer.look(v));

const CHANGES = ['area', 'gradient', 'surfaces', 'patch'], FLOOR = { area: 0.01, surfaces: 0.01, distortion: 0.01, gradient: 0.001 };   // smallest ranges, so that rounding errors are not shown
function limits(list, symmetric, show) {
  const x = []; for (const a of list) { const k = Math.max(1, Math.floor(a.length / 20000)); for (let i = 0; i < a.length; i += k) if (Number.isFinite(a[i])) x.push(a[i]); }
  if (!x.length) return [-1, 1];
  x.sort((a, b) => a - b); const lo = x[Math.floor(0.02 * (x.length - 1))], hi = x[Math.floor(0.98 * (x.length - 1))], s = Math.max(-lo, hi, FLOOR[show] || 0) || 1;
  if (show === 'gradient') return [0, s];
  return symmetric || (lo < 0 && hi > 0) ? [-s, s] : hi > lo ? [lo, hi] : [lo, lo + 1];
}

function palette(labels, legend) {
  const out = new Uint8Array(labels.length * 4);
  for (let i = 0; i < labels.length; i++) out.set([...(legend[labels[i]]?.[1] || [128, 128, 128]), 255], 4 * i);
  return out;
}

async function overlay(role, show, map, stage) {   // grey outside the masks
  const x = await colours(role, show, map, stage); if (!(x instanceof Float32Array) || show === 'patch' || !ROLES.some(r => state.subjects[r]?.mask)) return x;
  const m = ['other', 'difference'].includes(show) ? await array({ what: 'used', role, stage }) : state.subjects[role].mask ? await array({ what: 'mask', role }) : null; return m ? x.map((v, i) => (m[i] ? v : NaN)) : x;
}
async function colours(role, show, map, stage) {
  const s = state.subjects[role], o = state.subjects[other(role)];
  if (!s || show === 'none') return null;
  if (show === 'labels') return s.labels ? palette(await array({ what: 'labels', role }), s.legend) : null;
  if (show === 'otherlabels') return o?.labels ? palette(await array({ what: 'labels', role, stage, show: 'other' }), o.legend) : null;
  if (show === 'distortion') return s.sphere ? array({ what: 'values', role, show }) : null;
  if (show === 'patch') return shared().includes(map) ? array({ what: 'values', role, stage, show, map, k: rings() }) : null;
  if (CHANGES.includes(show)) return array({ what: 'values', role, stage, show });
  if (show === 'other') return array({ what: 'values', role, stage, show, map });
  if (!map || !s.maps.includes(map)) return null;
  const own = await array({ what: 'values', role, map });
  if (show === 'own') return own;
  const x = await array({ what: 'values', role, stage, show: 'other', map }), sign = role === 'reference' ? 1 : -1;
  return own.map((v, i) => sign * (x[i] - v));
}

const lines = new Set((localStorage.lines || 'reference').split(' '));   // whose contours are drawn once registered: one, or both
const toggle = r => { lines[lines.has(r) ? 'delete' : 'add'](r); if (!lines.size) lines.add(other(r)); localStorage.lines = [...lines].join(' '); refresh(); };
async function contours(role, map, stage, own) {   // the map of the reference and that of the moving surface, on this surface; before a registration, or if own, only its own
  const drawn = r => (own || !moves() ? r === role : lines.has(r));
  return Promise.all(ROLES.map(r => (drawn(r) && state.subjects[r]?.maps.includes(map) ? array(r === role ? { what: 'values', role, map } : { what: 'values', role, stage, show: 'other', map }) : null)));
}

// Orientation: the camera sees every surface with x to the right, y to the front and z to the top of the brain.
const AXES = ['+x', '−x', '+y', '−y', '+z', '−z'], CONVENTION = { x: ['+y', '+z'], y: ['+x', '−z'], z: ['+x', '+y'] };   // [front, top] for each left-right axis
const axes = s => { try { return JSON.parse(localStorage['axes ' + s.sides]); } catch { return CONVENTION[s.sides]; } };
const vector = a => [0, 1, 2].map(k => (AXES.indexOf(a) >> 1 === k ? (a[0] === '+' ? 1 : -1) : 0));
function anatomical(s) { const [f, t] = axes(s).map(vector); return [f[1] * t[2] - f[2] * t[1], f[2] * t[0] - f[0] * t[2], f[0] * t[1] - f[1] * t[0], ...f, ...t]; }
function frames() {
  const [r, m] = ROLES.map(k => state.subjects[k]);
  panes.forEach((p, i) => {   // after a registration both spheres are in the frame of the reference
    const v = viewer.views[i], s = state.subjects[p.role], f = moves() && !p.own ? r : s; if (!s || !v) return;
    v.frame = p.sphere ? mul(anatomical(f), f.frame) : anatomical(s); if (p.sphere) v.size = (p.role === 'moving' && moves() && !p.own && (p.at ?? stage) !== 'before' ? r : s).radius;
  });
  const s = r || m; $('#axes-open').disabled = !s; if (s) [$('#front').value, $('#top').value] = axes(s);
}
function scalebars(views) {   // the same length on all the surfaces, and on all the spheres, unless one is too small for it
  const bars = boxes().map(e => e.querySelector('.scalebar')), round = x => { const p = 10 ** Math.floor(Math.log10(x)); return p * [5, 2, 1].find(k => k * p <= x * (1 + 1e-9)); };
  views.forEach((v, i) => { if (!bars[i]) return; bars[i].hidden = !v; if (!v) return;
    const both = round(v.room / Math.max(...views.map((w, k) => (w && panes[k].sphere === panes[i].sphere ? w.pixels : 0)))), length = both * v.pixels < 20 ? round(v.room / v.pixels) : both;
    bars[i].style.setProperty('--length', length * v.pixels + 'px'); bars[i].textContent = Number(length.toPrecision(1)); });
}
function orient(e) {
  const s = state.subjects.reference || state.subjects.moving, old = axes(s), now = [$('#front').value, $('#top').value], k = e.target.id === 'front' ? 1 : 0;
  if (now[0][1] === now[1][1]) now[k] = old[1 - k][1] === now[1 - k][1] ? AXES.find(a => a[1] !== now[0][1]) : old[1 - k];   // front and top must be different axes
  localStorage['axes ' + s.sides] = JSON.stringify(now); frames(); viewer.draw();
}

// The colour map is chosen separately for values around zero, for the others, and under contours.
const ramps = { around: localStorage['ramp around'] || 'managua', above: localStorage['ramp above'] || 'batlow', lines: localStorage['ramp lines'] || 'grey' }, side = () => ($('#contours').checked ? 'lines' : viewer.range[0] < 0 ? 'around' : 'above');
let turnOf = 0;
const refresh = async () => { try { await redraw(); } catch (e) { if (stage !== 'live') toast(e); } };   // an iteration may be over before it is shown
const redraw = async () => {
  if (!viewer || !state) return;
  const id = ++turnOf, list = panes, cols = list.filter(p => !p.sphere); $('#views').ariaBusy = 'true';
  const show = $('#show').value, map = $('#map').value, q = moves(), lines = $('#contours').checked;
  const load = async ({ role, at, own }) => {
    const s = state.subjects[role], t = at ?? stage; if (!s) return [null, null, null, null];
    return Promise.all([array({ what: 'faces', role }), array({ what: 'surface', role }), s.sphere ? array(q && role === 'moving' && !own ? { what: 'moved', role, stage: t } : { what: 'sphere', role }) : null,
      overlay(role, own ? { other: 'own', otherlabels: 'labels' }[show] || show : show, map, t), lines ? contours(role, map, t, own) : [null, null]]);
  };
  const L = await Promise.all(cols.map(load));
  if (id !== turnOf) return;
  list.forEach((p, i) => {
    const [F, V, S, values, c] = L[cols.findIndex(x => x.col === p.col)];
    viewer.setMesh(i, p.sphere ? S : V, F, p.sphere); viewer.setValues(i, values); viewer.setContours(i, ...(c || [null, null]));
  });
  const drawn = ROLES.filter((_, k) => L.some(x => x[4]?.[k])); $('#legend').hidden = !drawn.length; $('#legend').classList.toggle('plain', show === 'none' || ramps[side()] === 'grey'); viewer.level = Number($('#level').value);
  $('#legend').replaceChildren(`${map} = ${viewer.level}`, ...(drawn.length && q ? ROLES : drawn).map(r => el('button', { className: `quiet ${r}`, textContent: r, ariaPressed: String(drawn.includes(r)), disabled: !q, title: q ? `${drawn.includes(r) ? 'Hide' : 'Show'} the contours of the ${r} surface` : '', onclick: () => toggle(r) })));
  const numeric = L.map(x => x[3]).filter(a => a instanceof Float32Array), symmetric = ['difference', 'area', 'surfaces', 'distortion'].includes(show);
  frames();
  $('#range').classList.toggle('off', !numeric.length);
  if (numeric.length) {
    const [lo, hi] = viewer.range = fixed || (show === 'patch' ? [-1, 1] : limits(numeric, symmetric, show)), name = ramps[side()], d = Math.max(0, Math.min(3, 2 - Math.floor(Math.log10(hi - lo))));
    viewer.setRamp(name); for (const b of $('#ramp-list').querySelectorAll('button')) b.ariaPressed = String(b.dataset.ramp === name); $('#lo').value = fixed ? lo : lo.toFixed(d); $('#hi').value = fixed ? hi : hi.toFixed(d); $('#auto').disabled = !fixed;
    $('#bar').getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(ramp(name)), 256, 1), 0, 0);
  }
  const spans = boxes().map(e => e.querySelector('span'));
  if (list !== USUAL) { const r = show === 'patch' || extent === 'patches' ? await Promise.all(list.map(p => (p.own ? null : array({ what: 'means', role: 'moving', stage: p.at, show: 'patch', k: rings() })))) : []; if (id !== turnOf) return;
    list.forEach((p, i) => { spans[i].textContent = p.own ? '' : score(p, r[i]); }); }
  else {
  ROLES.forEach((r, k) => { const s = state.subjects[r]; spans[k].textContent = s ? label(s) : ''; });
  spans[3].textContent = q && L[1][2] ? (stage === 'live' ? iteration() : stage === 'before' ? 'not registered' : `after ${stageName(stage)}`) : '';
  ROLES.forEach((r, k) => { spans[k + 2].textContent ||= state.subjects[r] && !state.subjects[r].sphere ? 'not made yet' : ''; });
  if (!(state.subjects.reference && !state.subjects.reference.sphere)) spans[2].textContent = '';
  }
  await mark(); viewer.draw(); $('#views').ariaBusy = 'false';
};
function iteration() {
  const x = state.live; if (!x || x.stage === 'before') return 'not registered yet';
  return (x.stage === 'full' ? `Level ${x.level}` : STAGES[x.stage]) + (x.iteration ? `, iteration ${x.iteration}` : '');
}

const INKS = [[0.95, 0.89, 0.45], [0.55, 0.8, 0.6], [0.9, 0.62, 0.72], [0.56, 0.78, 0.92], [0.94, 0.66, 0.4], [0.74, 0.68, 0.9], [0.95, 0.95, 0.95], [0.75, 0.8, 0.45]];
async function pick(view, vertex) {   // each click adds a point
  if (vertex < 0) return;
  const numbers = points.map(p => p.number); let n = 1; while (numbers.includes(n)) n++;
  if (n > 99) throw new Error('At most 99 points.');
  chosen = { role: panes[view].role, vertex, number: n, ink: INKS[(n - 1) % INKS.length] }; points.push(chosen); $('#views').ariaBusy = 'true';
  const then = stage;
  try { await mark(); } catch (e) { if (then !== 'live') throw e; } finally { $('#views').ariaBusy = 'false'; }
}

const at = (a, i) => [a[3 * i], a[3 * i + 1], a[3 * i + 2]];
async function place(role, vertex, { role: on, sphere, at: t, own }) {   // where a vertex is in a view, null if it is not there
  const s = state.subjects[role], q = moves(), then = t ?? stage; if (role !== on && (!q || own)) return null;
  if (!sphere) return at(await array(role === on ? { what: 'surface', role } : { what: 'match', role, stage: then }), vertex);
  return s.sphere ? at(await array(q && role === 'moving' && !own ? { what: 'moved', role, stage: then } : { what: 'sphere', role }), vertex) : null;
}
async function across({ role, vertex: i }, map) {   // side by side: the value of a point, and that found on the other surface by each result
  const s = state.subjects[role], f = x => x[i].toFixed(3), own = s.maps.includes(map) ? f(await array({ what: 'values', role, map })) : null; if (!own || !state.subjects[other(role)].maps.includes(map)) return '';
  const list = panes.filter(p => p.at !== null && !p.sphere); return `${map}: ${own}, on the ${other(role)}: ` + (await Promise.all(list.map(async p => `${p.name} ${f(await array({ what: 'values', role, stage: p.at, show: 'other', map }))}`))).join(', ');
}
let markId = 0;
async function mark() {
  const id = ++markId, q = moves(), on = panes;
  $('#turn').hidden = !chosen; $('#clear').hidden = $('#copy-points').hidden = !points.length;
  for (const last of q && points.length ? [false, true] : [true]) {   // the matching points on the other surface take longer
    const marks = await Promise.all(on.map(async pane => (await Promise.all(points.map(async ({ role, vertex, ink, number }) => ({ p: last || pane.sphere || pane.role === role ? await place(role, vertex, pane) : null, ink, number })))).filter(m => m.p)));
    if (id !== markId || on !== panes) return;
    viewer.views.forEach((v, k) => { v.marks = marks[k]; }); viewer.draw();
  }
  await list(id);
}

// Values of a point on the reference and on the moving surface: [name, reference, moving]
async function values({ role, vertex: i }, names) {
  const s = state.subjects[role], o = state.subjects[other(role)], q = moves(), there = { stage, show: 'other' }, pair = (a, b) => (role === 'reference' ? [a, b] : [b, a]);
  const value = async (n, extra) => (await array({ what: 'values', role, map: n, ...extra }))[i].toFixed(3), region = async (x, extra) => x.legend[(await array({ what: 'labels', role, ...extra }))[i]]?.[0] || 'none';
  return Promise.all(names.map(async n => (n === null ? ['region', ...pair(s.labels ? await region(s) : '–', q && o.labels ? await region(o, there) : '–')]
    : [n, ...pair(s.maps.includes(n) ? await value(n) : '–', q && o.maps.includes(n) ? await value(n, there) : '–')])));
}

// The point under the pointer, on every view, and its values in the line under the views
async function probe(view, vertex) {
  const id = hover = {}, clear = () => { for (const v of viewer.views) v.cursor = null; viewer.draw(); };
  if (vertex < 0 || !state) { if (viewer.views.some(v => v.cursor)) { clear(); await list(++markId); } return; }
  const on = panes, { role, at: t } = on[view], q = moves(), at3 = stage, map = $('#map').value || null;
  try {
    const p = await Promise.all(on.map(pane => place(role, vertex, pane)));
    const x = { role, vertex }, show = $('#show').value, [v] = await values(x, [show.includes('labels') || !map ? null : map]), extra = ['distortion', 'difference', ...CHANGES].includes(show) ? await overlay(role, show, map, t ?? stage) : null, wide = on !== USUAL ? await across(x, map) : '';
    if (id !== hover || at3 !== stage || on !== panes) return;
    viewer.views.forEach((e, i) => { e.cursor = p[i]; }); viewer.draw(); markId++;
    const text = wide ? `   ${wide}` : (v[0] === 'region' && v[1] === '–' && v[2] === '–' ? '' : `   ${v[0]}: ${v[1]} on the reference, ${v[2]} on the moving`);
    $('#point').replaceChildren(el('strong', { textContent: `${title(role)} vertex ${number(vertex)}` }), text + (extra ? `   ${$('#show').selectedOptions[0].text}: ${Number.isNaN(extra[vertex]) ? '–' : extra[vertex].toFixed(3)}` : ''));
  } catch (e) { if (stage !== 'live' && at3 === stage) throw e; }
}

async function list(id) {
  if (!points.length) {
    $('#point').textContent = ROLES.some(r => state.subjects[r]) ? 'Drag to rotate, right-drag to move, scroll to zoom, click to keep a point.' : '';
    $('#points').replaceChildren(el('p', { className: 'hint', textContent: 'Click points of the surfaces or of the spheres. After a registration, each one is shown where it ends up on the others.' })); $('#details').replaceChildren(); return;
  }
  const regions = $('#show').value.includes('labels'), name = regions ? null : $('#map').value || null, rows = await Promise.all(points.map(async p => (await values(p, [name]))[0]));
  const all = [...new Set(ROLES.flatMap(r => state.subjects[r]?.maps || []))].slice(0, 12), one = await values(chosen, [...all, ...(ROLES.some(r => state.subjects[r]?.labels) ? [null] : [])]);
  if (id !== markId) return;
  $('#copy-points').onclick = attempt(async e => { const b = e.target, table = []; for (const p of points) table.push([p.number, p.role, p.vertex, ...(await values(p, all)).flatMap(v => v.slice(1))]); await copied(b, tabbed([['point', 'surface', 'vertex', ...all.flatMap(n => [n + ' reference', n + ' moving'])], ...table])); });
  const heads = () => ROLES.map(r => el('th', {}, el('b', { className: r, textContent: title(r) })));
  $('#points').replaceChildren(el('table', {}, el('thead', {}, el('tr', {}, el('th'), el('th', { textContent: rows[0][0] }), ...heads(), el('th'))), el('tbody', {}, ...points.map((p, k) => {
    const dot = el('span', { className: 'dot', textContent: p.number }); dot.style.background = `rgb(${p.ink.map(x => Math.round(255 * x))})`;
    const row = el('tr', { title: `${title(p.role)} vertex ${number(p.vertex)}`, onclick: () => { chosen = p; list(markId); } }, el('td', {}, dot), el('td', { textContent: `on ${p.role}`, className: 'hint' }), el('td', { textContent: rows[k][1] }), el('td', { textContent: rows[k][2] }),
      el('td', {}, el('button', { className: 'quiet', textContent: '×', ariaLabel: `Remove point ${p.number}`, onclick: e => { e.stopPropagation(); points = points.filter(x => x !== p); if (chosen === p) chosen = points.at(-1) || null; mark(); } })));
    row.ariaSelected = String(p === chosen); return row;
  }))));
  $('#details').replaceChildren(el('p', { textContent: `Point ${chosen.number}: ${chosen.role} vertex ${number(chosen.vertex)}` }), el('dl', {}, el('dt'), ...ROLES.map(r => el('dd', {}, el('b', { className: r, textContent: title(r) }))),
    ...one.flatMap(r => [el('dt', { textContent: r[0] }), el('dd', { textContent: r[1] }), el('dd', { textContent: r[2] })])));
  const shown = rows[points.indexOf(chosen)], wide = panes !== USUAL && !regions ? await across(chosen, name) : ''; if (id !== markId) return;
  $('#point').replaceChildren(el('strong', { textContent: `Point ${chosen.number}` }), `  ${title(chosen.role)} vertex ${number(chosen.vertex)}` + (wide ? `, ${wide}` : (shown[0] === 'region' && !regions ? '' : `, ${shown[0]}: ${shown[1]} on the reference, ${shown[2]} on the moving`)));
}

// choosing files

let wanted = null, picked = new Map();   // name -> { name, kind, file }
const KINDS = { surface: 'Surface', sphere: 'Sphere', map: 'Map', mask: 'Mask', transform: 'Transform', result: 'Result' }, ORDER = Object.keys(KINDS);
function kindOf(name, head = '') {   // from the name, and the first bytes for the files of FreeSurfer
  if (/\.(npz|pt)$/i.test(name)) return 'transform'; if (/\.label$|(^|[._-])mask([._-]|$)/i.test(name)) return 'mask';
  if (isRegions(name) || /\.(txt|csv|txt\.gz|(shape|func)\.gii)$/i.test(name)) return 'map';
  if (/\.(vtk|vtp|ply|obj|gii)$/i.test(name) || head === 'fffffe') return /sphere/i.test(name) ? 'sphere' : 'surface';
  return head === 'ffffff' || /(^|[._-])(sulc|curv|thickness|area|volume|myelin)$/i.test(name) ? 'map' : null;
}
function choose(role, kind) {
  wanted = { role, kind }; picked = new Map();
  const who = el('span', { className: role, textContent: role });
  $('#chooser-title').replaceChildren(...{ surface: ['Load the ', who, ' surface'], sphere: ['Load the sphere of the ', who, ' surface'], map: ['Add maps or regions to the ', who, ' surface'], mask: ['Load the mask of the ', who, ' surface'], transform: ['Open a saved transform'], result: ['Add results to compare'] }[kind]);
  note(); pickedList(); $('#chooser').showModal(); $('#file').click();
}
function note(text = '', error = false) { $('#chooser-note').textContent = text; $('#chooser-note').classList.toggle('error', error); }
function add(path, x) {   // one surface and one sphere at most
  if (x.kind !== 'map' && x.kind !== 'result') for (const [p, o] of picked) if (o.kind === x.kind) picked.delete(p);
  picked.set(path, x);
}
function pickedList() {
  const s = state.subjects[wanted.role], kinds = [...picked.values()].map(x => x.kind), hint = { surface: 'Select the surface, with its sphere and its maps if you have them.', sphere: 'Select the sphere.', map: 'Select one or several maps.', mask: 'Select a label of FreeSurfer, such as cortex.label, or a map that is 0 at the vertices to leave out.', transform: 'Select the transform.npz of a registration of these surfaces.', result: 'Select one or several results: registered spheres (such as sphere.reg) or transform.npz files.' }[wanted.kind];
  $('#picked').replaceChildren(...(picked.size ? [...picked].map(([path, x]) => {
    const li = el('li', { title: path }, el('span', { textContent: x.name })), choice = el('select', { ariaLabel: `Kind of ${x.name}`, onchange: e => { picked.delete(path); add(path, { ...x, kind: e.target.value, failed: false }); note(); pickedList(); } });
    if (wanted.kind === 'surface') { options(choice, ['surface', 'sphere', 'map', 'mask'].map(k => [k, k === 'map' && isRegions(x.name) ? 'Regions' : KINDS[k]]), x.kind); li.append(choice); }
    li.append(el('button', { className: 'quiet', textContent: '×', ariaLabel: `Remove ${x.name}`, onclick: () => { picked.delete(path); note(); pickedList(); } }));
    li.toggleAttribute('data-failed', !!x.failed); return li;
  }) : [el('li', { className: 'hint', textContent: hint })]));
  const alone = wanted.kind === 'surface' && picked.size && !kinds.includes('surface');
  $('#load-files').disabled = !picked.size || (alone && !s && !kinds.includes('sphere')); $('#load-files').textContent = picked.size > 1 ? `Load ${picked.size} files` : 'Load';
  if (wanted.kind === 'surface' && state.result && !$('#chooser-note').classList.contains('error') && kinds.includes('surface')) note('Another surface removes the registrations.');
  if (alone && !$('#chooser-note').classList.contains('error')) note(s ? `For the surface already loaded, ${label(s)}.` : kinds.includes('sphere') ? 'Without a surface, the sphere is shown in its place.' : 'Select the surface too.');
}
async function send(role, files) {   // the surface first, then its sphere and its maps; what is loaded is removed from files
  let s = null;
  if (!state.subjects[role] && ![...files.values()].some(x => x.kind === 'surface')) { const x = [...files.values()].find(x => x.kind === 'sphere'); if (x) x.kind = 'surface'; }   // a sphere alone
  try {
    for (const [path, x] of [...files].sort((a, b) => ORDER.indexOf(a[1].kind) - ORDER.indexOf(b[1].kind))) {
      try {
        s = await post('load', { role, kind: x.kind, file: x.file });
        files.delete(path);
      } catch (e) { x.failed = true; throw new Error(e.message.includes(x.name) ? e.message : `${x.name}: ${e.message}`); }
    }
  } finally { if (s) await update(s); }
}
async function loadPicked() {
  const b = $('#load-files'); if (b.disabled) return;
  b.disabled = true; b.textContent = 'Loading…'; note();
  try {
    await send(wanted.role, picked); $('#chooser').close();
    if (wanted.kind === 'result' && state.compared.length) { stage = state.compared.at(-1).id; display(); resultCard(); refresh(); }
  } catch (e) { note(e.message, true); pickedList(); }
}
async function fromBrowser(files, kind = 'surface') {   // files of the system window, or dropped
  return Promise.all([...files].map(async f => {
    const head = [...new Uint8Array(await f.slice(0, 3).arrayBuffer())].map(b => b.toString(16).padStart(2, '0')).join('');
    return [f.name, { name: f.name, kind: kind === 'surface' ? kindOf(f.name, head) || 'map' : kind === 'map' && /\.label$/i.test(f.name) ? 'mask' : kind, file: f }];
  }));
}
async function receive(files) {
  for (const [path, x] of await fromBrowser(files, wanted.kind)) add(path, x);
  note(); pickedList(); await loadPicked();
}
$('#local').onclick = () => $('#file').click(); $('#file').oncancel = () => { if (!picked.size) $('#chooser').close(); };
$('#file').onchange = async e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) await attempt(receive)(files); };
$('#chooser-close').onclick = () => $('#chooser').close();
$('#load-files').onclick = loadPicked;
$('#chooser').ondrop = attempt(async e => { e.preventDefault(); if (e.dataTransfer.files.length) await receive(e.dataTransfer.files); });
const views = $('#views'), under = e => { const r = views.getBoundingClientRect(); return ROLES[e.clientX < r.left + r.width / 2 ? 0 : 1]; }, aim = role => { for (const v of document.querySelectorAll('.view')) v.classList.toggle('drop', v.classList.contains(role)); };
views.ondragover = e => { e.preventDefault(); aim(under(e)); };
views.ondragleave = e => { if (!views.contains(e.relatedTarget)) aim(''); };
views.ondrop = attempt(async e => { e.preventDefault(); aim(''); await send(under(e), new Map(await fromBrowser(e.dataTransfer.files))); });
for (const card of document.querySelectorAll('[data-role], [data-details]')) {
  card.ondragover = e => { e.preventDefault(); card.classList.add('drop'); };
  card.ondragleave = () => card.classList.remove('drop');
  card.ondrop = attempt(async e => { e.preventDefault(); card.classList.remove('drop'); const role = card.dataset.role || card.dataset.details; await send(role, new Map(await fromBrowser(e.dataTransfer.files))); });
}
for (const t of ['dragover', 'drop']) window.addEventListener(t, e => e.preventDefault());

// report a problem: an email to complete, without anything of the data
let mailing = false;
$('#report').onclick = () => {
  mailing = true; setTimeout(() => { mailing = false; }, 1000);   // the page stays: no warning about leaving it
  const error = state?.job?.error || (!$('#toast').hidden && !$('#toast').classList.contains('good') ? $('#toast').textContent : ''), size = r => state?.subjects[r] && `${r}: ${number(state.subjects[r].vertices)} vertices`;
  const body = ['What I was doing, and what happened:', '', '', '', '--', `polymöbiuslab ${state?.version || ''}, step ${document.querySelector('.step[aria-current] .head')?.textContent.replace(/^\d/, '') || '?'}`, `Browser: ${navigator.userAgent}`, ...ROLES.map(size).filter(Boolean), ...(error ? [`Message: ${error}`] : [])].join('\r\n');
  location.href = `mailto:alegouhy@proton.me?subject=${encodeURIComponent('polymöbiuslab: a problem')}&body=${encodeURIComponent(body)}`;
};

// about

$('#lab').onclick = $('#about-open').onclick = () => $('#about').showModal();
$('#about-close').onclick = () => $('#about').close();
$('#about').onclick = e => { if (e.target === $('#about')) { const r = e.target.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close(); } };
$('#copy-bibtex').onclick = async e => {
  await copied(e.target, $('#bibtex').textContent);
};

// actions

for (const e of document.querySelectorAll('.step')) e.onclick = () => select(e.dataset.step);
const spherify = attempt(async () => update(await post('spherify', { roles: chosenRoles(), sphere: $('#do-sphere').checked, maps: checked('.feature'), replace: $('#replace').checked,
  sulc_time: $('#sulc_time').value / 1000, curv_ring: Number($('#curv_ring').value), curv_time: $('#curv_time').value / 1000, radius: Number($('#radius').value), method: $('#method').value })));
const registration = () => (state.example ? register() : asked(register)), register = attempt(async () => {
  const rows = drivers.chosen(), lv = state.settings.levels[$('#variant').value].map(() => ({}));
  for (const e of tuned().filter(isChanged)) { const [key, i] = e.name.split(' '); lv[i][key] = Number(e.value); }
  update(await post('register', { maps: rows.map(t => t.dataset.map), weights: rows.map(t => Number(t.querySelector('[type=number]').value)), transforms: transforms(), levels: local(),
    variant: $('#variant').value, metric: $('#metric').value, symmetric: $('#symmetric').value === '1', masks: $('#masked').checked,
    settings: { levels: lv, max_angle: Number($('#max_angle').value), fold_guard: $('#fold_guard').checked } }));
});
document.querySelector('[data-panel=spherify]').oninput = () => { have(); foot(); };
$('#drivers').oninput = () => { drivers.touched = true; weights(); foot(); };
$('#max_angle').oninput = $('#fold_guard').onchange = changed;
$('#variant').onchange = () => levels(false);
$('#levels').oninput = changed;
$('#transforms').onchange = e => { if (e.target.value === 'polymobius') for (const x of document.querySelectorAll('#local-levels input')) x.checked = e.target.checked; changed(); };
$('#defaults').onclick = () => { $('#variant').selectedIndex = 0; levels(true); };
$('#example').onclick = attempt(async e => { const b = e.target; b.disabled = true; try { await update(await post('example')); } finally { b.disabled = false; } });
$('#swap').onclick = attempt(async () => update(await post('swap', {})));
$('#ask-cancel').onclick = () => $('#ask').close();
$('#reset-registration').onclick = () => reset('register');
$('#open-transform').onclick = () => choose('reference', 'transform');
$('#show').onchange = () => { fixed = null; display(); refresh(); };
$('#map').onchange = () => { fixed = null; refresh(); };
$('#clear').onclick = () => { points = []; chosen = null; mark(); };
$('#lo').onchange = $('#hi').onchange = e => { if (e.target.value === '') { fixed = null; refresh(); return; } const x = [$('#lo'), $('#hi')].map(e => Number(e.value)); if (x[0] < x[1]) fixed = x; else toast('The lowest value must be below the highest.'); refresh(); };
for (const [name, all] of Object.entries({ 'Diverging, light centre': ['vik', 'bam', 'broc', 'cork', 'delphi', 'roma'], 'Diverging, dark centre': ['managua', 'lisbon', 'berlin', 'ston', 'tofino', 'vanimo'], Sequential: ['batlow', 'grey'] })) {
  $('#ramp-list').append(el('h4', { textContent: name }), ...all.map(n => {
    const c = el('canvas', { width: 256, height: 1 }), b = el('button', { onclick: () => { localStorage['ramp ' + side()] = ramps[side()] = n; refresh(); } }, c, n);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(ramp(n)), 256, 1), 0, 0); b.dataset.ramp = n; return b;
  }));
}
for (const p of document.querySelectorAll('[popover]')) p.ontoggle = e => {   // above its button, or below
  if (e.newState !== 'open') return;
  const r = document.querySelector(`[popovertarget=${p.id}]`).getBoundingClientRect(); p.style.left = Math.max(8, Math.min(r.left + r.width / 2 - p.offsetWidth / 2, innerWidth - p.offsetWidth - 8)) + 'px'; p.style.top = (r.top > p.offsetHeight + 18 ? r.top - p.offsetHeight - 10 : r.bottom + 6) + 'px';
};
$('#auto').onclick = () => { fixed = null; refresh(); };
for (const i of ['#front', '#top']) { options($(i), AXES.map(a => [a, a])); $(i).onchange = orient; }
$('#reset').onclick = () => { viewer.reset(); sides('Left'); };
$('#contours').onchange = () => { display(); refresh(); };
$('#level').onchange = refresh;
$('#reuse').onclick = () => reuse(state.result);
document.querySelectorAll('.solo').forEach((b, i) => { b.onclick = () => enlarge(i); });
window.addEventListener('resize', () => { if (splitting()) display(); });

// Image of the views, with their titles, scale bars, colour bar and the legend of the contours
function figure() {
  const w = Math.round(Math.max(200, Math.min(3000, Number($('#figure-size').value) || 1000))), back = $('#figure-back').value, all = $('#figure-text').checked, ink = back === '#000000' ? '#f2f2f2' : '#111', f = w / 36;
  const { rows, cols, cells } = viewer, box = viewer.box(cells.findIndex(Boolean)), h = Math.round(w * Math.min(1.2, Math.max(0.6, box[3] / box[2]))), top = all ? 2 * f : 0, bar = !$('#range').classList.contains('off'), lines = !$('#legend').hidden, foot = all && (bar || lines) ? 3.4 * f : 0;
  const c = el('canvas', { width: w * cols, height: Math.round((h + top) * rows + foot) }), g = c.getContext('2d'), views = boxes();
  if (back) { g.fillStyle = back; g.fillRect(0, 0, c.width, c.height); }
  const write = (t, x, y, align = 'left', weight = 400) => { g.font = `${weight} ${f}px Helvetica, Arial, sans-serif`; g.textAlign = align; g.fillStyle = ink; g.fillText(t, x, y); return g.measureText(t).width; };
  cells.forEach((cell, v) => {
    if (!cell || !viewer.views[v].mesh) return; const x = cell[0] * w, y = Math.round(cell[1] * (h + top) + top), px = w / 480;
    viewer.shot(v, w, h, px, cv => g.drawImage(cv, x, y)); if (!all) return;
    const n = write(views[v].querySelector('b').textContent, x + 0.8 * f, y - 0.6 * f, 'left', 600), note = panes[v].sphere || panes !== USUAL ? views[v].querySelector('span').textContent : ''; if (note) write(note, x + 1.6 * f + n, y - 0.6 * f);
    const s = viewer.scale(v, [0, 0, w, h], 1), p = 10 ** Math.floor(Math.log10(s.room / s.pixels)), length = p * [5, 2, 1].find(q => q * p <= s.room / s.pixels * (1 + 1e-9));
    g.fillStyle = ink; g.fillRect(x + 0.8 * f, y + h - f, length * s.pixels, f / 7); write(String(Number(length.toPrecision(1))), x + 1.3 * f + length * s.pixels, y + h - 0.6 * f);
  });
  if (foot) {
    const y = c.height - 1.9 * f; let x = 0.8 * f;
    if (bar) {
      const show = $('#show').value, name = ['own', 'other', 'difference', 'patch'].includes(show) ? $('#map').value + ({ difference: ', moving − reference', patch: `, patch correlation (k = ${rings()})` }[show] || '') : show === 'gradient' ? '‖∇ log det J‖' : 'log det J';
      x += write(name, x, y + 0.85 * f) + f; x += write($('#lo').value, x, y + 0.85 * f) + 0.5 * f; g.imageSmoothingEnabled = false; g.drawImage($('#bar'), x, y, 8 * f, f); g.strokeStyle = ink; g.lineWidth = f / 20; g.strokeRect(x, y, 8 * f, f); x += 8.5 * f; x += write($('#hi').value, x, y + 0.85 * f) + 2.5 * f;
    }
    if (lines) { const plain = $('#legend').classList.contains('plain'); x += write(`${$('#map').value} = ${viewer.level}`, x, y + 0.85 * f) + f;
      for (const [n, col] of [['reference', plain ? (back === '#000000' ? '#777' : '#111') : '#fff'], ['moving', '#ed731f']].filter(([n]) => $(`#legend .${n}[aria-pressed=true]`))) { if (!plain) { g.fillStyle = '#111'; g.fillRect(x, y + 0.36 * f, 2 * f, 0.36 * f); } g.fillStyle = col; g.fillRect(x, y + 0.44 * f, 2 * f, 0.2 * f); x += 2.5 * f; x += write(n, x, y + 0.85 * f) + 1.2 * f; } }
  }
  return new Promise(done => c.toBlob(done, 'image/png'));
}
$('#figure-save').onclick = attempt(async () => {
  const a = el('a', { href: URL.createObjectURL(await figure()), download: [...ROLES.map(r => state.subjects[r]).filter(Boolean).map(label).reverse(), splitting() ? 'comparison' : moves() ? stageName(stage) : '', $('#show').value === 'own' ? $('#map').value : $('#show').value === 'patch' ? `${$('#map').value}_patch_corr_k${rings()}` : $('#show').value].filter(Boolean).join('_').replace(/[^\wö.-]+/g, '_') + '.png' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); $('#figure').hidePopover();
});
$('#figure-copy').onclick = attempt(async e => { const b = e.target; try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': figure() })]); } catch { throw new Error('The browser did not allow copying: save the image instead.'); } b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 2000); });

const theme = t => { document.documentElement.dataset.theme = t; $('#theme').textContent = t === 'dark' ? 'Light' : 'Dark'; };
theme(localStorage.look || 'dark'); $('#theme').onclick = () => theme(localStorage.look = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('#edges').onchange = e => { viewer.edges = e.target.checked; viewer.draw(); };
$('#turn').onclick = () => { const on = i => viewer.views[i].marks.some(m => m.number === chosen.number), all = panes.map((_, i) => i).filter(on), i = all.find(i => panes[i].sphere && panes[i].role === chosen.role) ?? all[0]; if (i === undefined) return; viewer.face(i, viewer.views[i].marks.find(m => m.number === chosen.number)?.p); sides(''); };
const SIDES = { l: 'Left', r: 'Right', f: 'Front', b: 'Back', u: 'Top', d: 'Bottom' };
const KEYS = [['1 – 5', 'Stages of the registration'], ['Space (hold)', 'Before the registration, to compare'], ['C', 'Contours of the map'], ['T', 'Triangles'], ['O', 'Own map, or that of the other surface'], ['L  R  F  B  U  D', 'Side seen: left, right, front, back, up (top), down (bottom)'], ['0', 'First view, without zoom'], ['V', 'Surfaces and spheres, surfaces, or spheres'], ['P', 'Hide or show the panels'], ['Delete', 'Remove the chosen point'], ['?', 'Help']];
$('#key-list').replaceChildren(...KEYS.flatMap(([k, t]) => [el('dt', { textContent: k }), el('dd', { textContent: t })]));
// help: a page per step, opened at the current one
const pages = [...document.querySelectorAll('[data-help]')], read = name => {
  for (const p of pages) p.hidden = p.dataset.help !== name;
  for (const b of $('#help-tabs').children) { b.ariaSelected = String(b.dataset.page === name); b.tabIndex = b.dataset.page === name ? 0 : -1; }
  $('#help-pages').scrollTop = 0;
};
for (const p of pages) { p.role = 'tabpanel'; p.ariaLabel = p.dataset.name; const b = el('button', { textContent: p.dataset.name, role: 'tab', onclick: () => { read(p.dataset.help); b.focus(); } }); b.dataset.page = p.dataset.help; $('#help-tabs').append(b); }
$('#help-tabs').onkeydown = e => { const b = { ArrowDown: e.target.nextSibling, ArrowUp: e.target.previousSibling }[e.key]; if (b) { e.preventDefault(); b.click(); } };
const help = () => { read(step === 'load' && !ROLES.some(r => state?.subjects[r]) ? 'start' : step); $('#help').showModal(); $('#help-tabs [aria-selected=true]').focus(); };
$('#help-open').onclick = help; $('#help-close').onclick = () => $('#help').close();
const free = e => !(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'checkbox') && !document.querySelector('dialog[open]') && !e.ctrlKey && !e.metaKey && !e.altKey;
window.addEventListener('keydown', e => {
  if (!free(e)) return;
  const k = e.key.toLowerCase(), b = $('#stages').children[Number(k) - 1];
  if (k === ' ' && !e.target.matches(':focus-visible')) { e.preventDefault(); if (!e.repeat && blink === null && !splitting() && moves() && !['before', 'live'].includes(stage)) { blink = stage; show('before'); } }
  else if (e.repeat) return;
  else if (b) b.click(); else if (k === '0') $('#reset').click(); else if (k === 'c') $('#contours').click(); else if (k === 't') $('#edges').click();
  else if (SIDES[k]) { viewer.look(SIDES[k]); sides(SIDES[k]); }
  else if (k === 'o') { const s = $('#show'); if ([...s.options].some(o => o.value === 'other')) { s.value = s.value === 'other' ? 'own' : 'other'; s.onchange(); } }
  else if (k === 'v') { const all = [...$('#rows').children], i = all.findIndex(x => x.ariaChecked === 'true'); all[(i + 1) % all.length].click(); }
  else if (k === 'p') document.body.classList.toggle('wide'); else if (k === '?') help();
  else if (['delete', 'backspace'].includes(k) && chosen) { points = points.filter(x => x !== chosen); chosen = points.at(-1) || null; mark(); }
});
window.addEventListener('keyup', e => { if (e.key === ' ' && blink !== null) { const s = blink; blink = null; show(s); } });
window.addEventListener('blur', () => { if (blink !== null) { const s = blink; blink = null; show(s); } });
if (viewer) viewer.onscale = scalebars;
select('load'); sides('Left');
try { await update(await post('state')); } catch (e) { toast(e); clearTimeout(toastTimer); }   // stays: nothing works without the session
window.addEventListener('beforeunload', e => { if (state && !mailing && (running() || state.result?.saved)) e.preventDefault(); });   // nothing is kept once the page is closed
