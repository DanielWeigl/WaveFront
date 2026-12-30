import './style.css';
import MeshWorker from './worker?worker&inline';
import { compile, FUNCTION_NAMES, type Vars } from './formula';
import type { Result } from './geometry';
import { LANGS, fmt, lang, setLang, t, type Lang } from './i18n';
import { COPY, EXAMPLE_GROUPS, EXAMPLE_IDS, KINDS, MILL, OPTIMIZE, consumed, example, exampleByName, fromPreset, kindLabel, nextName, parseDesign, refsOf, uid, usedGlobals, type Design, type Field, type FParam, type Item } from './model';
import { toSTL } from './stl';
import { decodeCfg, deleteLocal, encodeCfg, isSaved, openSaved, savedNames, saveLocal } from './store';
import { LOOK, type Look } from './shade';
import { Viewer } from './viewer';

type Kid = Node | string | null | false | undefined;
/** Small DOM helper. Texts are always inserted as text, never as HTML. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k.includes('-') || k === 'for') e.setAttribute(k, v);
    else (e as any)[k] = v;
  }
  e.append(...kids.filter((k): k is Node | string => !!k)); return e;
}
const ICONS: Record<string, string> = {
  copy: 'M3 3h5v5H3zM12 4l4.5-1 1 4.5-4.500 1zM4 12l4.500 1.500-1.500 4.500-4.500-1.500zM14 11.500l3.500 3.500-3.500 3.500-3.500-3.500z',
  round: 'M4 17v-3A10 10 0 0114 4h3', chamfer: 'M4 17v-5l8-8h5',
  surface: 'M2 12c3-8 5-8 8 0s5 8 8 0', extrude: 'M3 13l5-9h8l-5 9zM3 13v3h8v-3m0 3l5-9V4', ellipsoid: 'M10 3a7 7 0 100 14 7 7 0 000-14zM3 10c3 3 11 3 14 0',
  volume: 'M3 6c5-5 9 5 14 0M3 11c5-5 9 5 14 0M3 16c5-5 9 5 14 0', weave: 'M3 7h4m6 0h4M3 13h9m3 0h2M7 3v9m0 3v2M13 3v2m0 3v9',
  boolean: 'M8 4a5 5 0 100 10A5 5 0 008 4zM12 6a5 5 0 100 10 5 5 0 000-10z', repeat: 'M2 6h4v8H2zM8 6h4v8H8zM14 6h4v8h-4z', circular: 'M10 2v4M10 14v4M2 10h4M14 10h4M4 4l3 3M13 13l3 3M16 4l-3 3M7 13l-3 3',
  transform: 'M10 2v16M2 10h16M10 2L8 4m2-2l2 2M18 10l-2-2m2 2l-2 2', mirror: 'M10 2v16M7 5L2 15h5zM13 5l5 10h-5z', warp: 'M4 3c5 5-3 9 2 14M10 3c5 5-3 9 2 14M16 3c5 5-3 9 2 14', twist: 'M5 3c0 7 10 7 10 14M15 3c0 7-10 7-10 14M6 3h8M6 17h8',
  invert: 'M3 3h14v14H3zM10 6a4 4 0 100 8 4 4 0 000-8z', frame: 'M2 3h16v14H2zM6 7h8v6H6z', carving: 'M10 10m-2 0a2 2 0 104 0 2 2 0 10-4 0M10 8c-2-3-1-5 0-6 1 1 2 3 0 6M10 12c-2 3-1 5 0 6 1-1 2-3 0-6M8 10c-3-2-5-1-6 0 1 1 3 2 6 0M12 10c3-2 5-1 6 0-1 1-3 2-6 0M4 4l1.500 1.500M16 4l-1.500 1.500M4 16l1.500-1.500M16 16l-1.500-1.500', turing: 'M2 6c3-4 5 3 8 0s5-3 8 0M2 11c3 3 4-3 7 0s5 3 9-1M2 16c4-3 5 2 8 0s5 1 8-1', spiral: 'M10 9a1 1 0 100 2 1 1 0 000-2M13 6a1.2 1.2 0 100 2 1.2 1.2 0 000-2M6 7a1.2 1.2 0 100 2 1.2 1.2 0 000-2M9 13a1.4 1.4 0 100 2.8 1.4 1.4 0 000-2.8M15 11a1.5 1.5 0 100 3 1.5 1.5 0 000-3M9 2a1.5 1.5 0 100 3 1.5 1.5 0 000-3M3.5 12a1.5 1.5 0 100 3 1.5 1.5 0 000-3', relief: 'M2 15c3 0 3-9 8-9s5 9 8 9zM10 6V3M6 9L4 7M14 9l2-2', terrain: 'M1 16l6-10 4 6 2-3 6 7z', fractal: 'M10 2l3 5h6l-3 5 3 5h-6l-3 2-3-2H1l3-5-3-5h6z', quantize: 'M2 17v-4h5V9h5V5h6v12z', voronoi: 'M3 3h14v14H3zM9 3l-1 6-5 3M8 9l5 2 4-3M13 11l-2 6', curve: 'M3 17V3h5v5h4V3h5v9h-5v5H8v-5', kumiko: 'M10 2l8 8-8 8-8-8zM10 2v16M2 10h16', look: 'M10 2.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15M10 2.5v15M10 6h6.3M10 10h7.5M10 14h6.3', reset: 'M4 4v4h4M4.5 8a6.5 6.5 0 1 1-.8 4', back: 'M17 10H4M9 4l-6 6 6 6', only: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4M10 7a3 3 0 100 6 3 3 0 000-6z', eye: 'M2 10c4-6 12-6 16 0-4 6-12 6-16 0zM10 8a2 2 0 100 4 2 2 0 000-4z', closed: 'M2 9c4 5 12 5 16 0M5 12l-1 3M10 13v3M15 12l1 3',
};
function icon(k: string) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path') as SVGPathElement;
  for (const [a, b] of [['viewBox', '0 0 20 20'], ['width', '20'], ['height', '20'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.5'], ['stroke-linejoin', 'round'], ['stroke-linecap', 'round'], ['aria-hidden', 'true']]) s.setAttribute(a, b);
  p.setAttribute('d', ICONS[k]); s.append(p); return s;
}
const $ = (id: string) => document.getElementById(id)!;
const left = $('left'), right = $('right');
const clone = <T>(v: T): T => structuredClone(v);

// ---------- State, undo, saving ----------
const KEY = 'wavefront.design.v1', ORIGIN = 'wavefront.origin.v1', LANG = 'wavefront.lang', VIEW = 'wavefront.view';
try { setLang(localStorage.getItem(LANG) as Lang); } catch { /* private mode */ }
let D: Design = example(EXAMPLE_IDS[0]), sel = 'a', menu: '' | 'prim' | 'op' = '', last: Result | null = null, busy = false;
let solo = ''; // view only, not part of the design
let savedAs = ''; // name of the local save that the design belongs to
/** Values each item had when the design was opened or the item was added. Resetting a slider leads back to them. */
type Origin = Record<string, Item['p']>;
let origin: Origin = {};
/** The entry `$` holds the global parameters. */
const originOf = (d: Design): Origin => ({ ...Object.fromEntries(d.items.map((i) => [i.id, clone(i.p)])), $: clone(d.globals ?? {}) });
interface Step { text: string; origin: Origin }
let undo: Step[] = [], redo: Step[] = [], base: Step = { text: '', origin }, timer = 0;
const hot = (window as any).claude?.hot;

function commit() { // combines quick changes, such as dragging a slider, into one step
  clearTimeout(timer); timer = 0;
  const text = JSON.stringify(D);
  if (text === base.text) return;
  undo.push(base); if (undo.length > 100) undo.shift(); redo = []; base = { text, origin };
  try { localStorage.setItem(KEY, text); localStorage.setItem(ORIGIN, JSON.stringify(origin)); } catch { /* private mode */ }
  syncUndo();
}
/** Adding, deleting and reordering are each their own undo step. */
function structural(fn: () => void) { dropHash(); commit(); fn(); commit(); compute(); renderStack(); }
function changed(wait = 400) { dropHash(); clearTimeout(timer); timer = window.setTimeout(commit, wait); compute(true); }
function load(d: Design, s = d.items.at(-1)?.id ?? '', keepSolo = false) { D = d; setSolo(keepSolo && d.items.some((i) => i.id === solo) ? solo : ''); sel = s; menu = ''; viewer.setSize(D.size); render(); compute(); }
/** Opens another design. Undo brings the previous one back. */
function open(d: Design, from = '') { commit(); origin = originOf(d); load(d); savedAs = from; changed(); commit(); renderLeft(); viewer.look('frei'); }
/** After a change, the share link in the address bar no longer matches the design. */
function dropHash() { if (location.hash.startsWith('#cfg=')) setHash(''); }
function setHash(v: string) { try { history.replaceState(null, '', location.pathname + location.search + v); return true; } catch { return false; } }
function step(from: Step[], to: Step[]) {
  dropHash(); commit(); const s = from.pop(); if (!s) return;
  to.push(base); base = s; origin = s.origin; const d = JSON.parse(s.text) as Design;
  try { localStorage.setItem(KEY, s.text); localStorage.setItem(ORIGIN, JSON.stringify(origin)); } catch { /* private mode */ }
  load(d, d.items.some((i) => i.id === sel) ? sel : undefined, true);
}
const syncUndo = () => { ($('undo') as HTMLButtonElement).disabled = !undo.length; ($('redo') as HTMLButtonElement).disabled = !redo.length; };
let toastT = 0;
function toast(s: string) { $('toast').textContent = s; clearTimeout(toastT); toastT = window.setTimeout(() => ($('toast').textContent = ''), 5000); }

// ---------- Background computation ----------
type Ask = (m: object) => Promise<{ r: Result; ms: number }>;
/** Starts a compute core. It does not send unchanged meshes again; the last one received stays valid then. */
function core(failed: (text: string) => void): Ask {
  const worker = new MeshWorker(), wait = new Map<number, [(r: { r: Result; ms: number }) => void, (e: Error) => void]>();
  let seq = 0, mesh: Result['mesh'] = null, mill: Result['mill'] = null;
  worker.onmessage = ({ data }) => {
    if (data.fatal) { failed(t('toast.coreFailed', { error: data.fatal })); return; }
    const w = wait.get(data.id); wait.delete(data.id);
    if (data.error) { w?.[1](new Error(data.error)); return; }
    const r: Result = data.result;
    if (r.mesh === undefined) r.mesh = mesh; else if (r.mesh) mesh = r.mesh;
    if (r.mill === undefined) r.mill = mill; else if (r.mill) mill = r.mill;
    w?.[0]({ r, ms: data.ms });
  };
  worker.onerror = (e) => failed(t('toast.coreReload', { error: e.message ?? '' }));
  return (m) => new Promise((ok, no) => { wait.set(++seq, [ok, no]); worker.postMessage({ id: seq, lang: lang(), ...m }); });
}
const ask = core((s) => { toast(s); clearTimeout(toastT); });
/** Show the spinner only after a short delay, so that it does not flicker on quick changes. */
let spinT = 0, jobs = 0;
function work(on: boolean) {
  jobs += on ? 1 : -1;
  if (on && jobs === 1) spinT = window.setTimeout(() => ($('spin').hidden = false), 250);
  if (!jobs) { clearTimeout(spinT); $('spin').hidden = true; }
}
/** Running numbers: latest state of the design, last state shown and last state computed exactly. */
let now = 0, shown = 0, exact = 0;
let cost = 0, exactT = 0, draftT = 0, running = false, again = false;
/**
 * Computes the current state. If that takes a while, a second compute core shows a coarser preview in the meantime.
 * For quick sequences such as slider drags (`more`), the exact computation waits for a short pause, because it cannot be aborted.
 */
function compute(more = false) {
  if (exact === now) work(true);
  now++; busy = true; info(); clearTimeout(exactT); clearTimeout(draftT);
  if (solo && !D.items.some((i) => i.id === solo)) { setSolo(''); renderStack(); }
  if (more && cost > 250) { exactT = window.setTimeout(computeExact, 250); computeDraft(); }
  else { computeExact(); draftT = window.setTimeout(computeDraft, 150); }
}
function show(r: Result, at: number) {
  if (at < shown) return; shown = at;
  viewer.set('mesh', r.mill ?? r.mesh, r.mill?.cls); viewer.set('ghost', r.ghost);
}
async function computeExact() {
  if (running) { again = true; return; } // only the latest state counts
  running = true;
  do {
    again = false; const at = now;
    try {
      const { r, ms } = await ask({ design: clone(D), selected: sel, solo });
      if (ms > 30) cost = ms; // cache hits say nothing about the effort
      last = r; show(r, at);
    } catch (e) { toast(t('toast.computeFailed', { error: (e as Error).message })); }
    exact = at;
    if (exact === now) { busy = false; work(false); }
    info(); messages();
  } while (again);
  running = false;
}
let askDraft: Ask | undefined, drafting = false, draftAgain = false, noDraft = false;
async function computeDraft() {
  if (noDraft || exact === now) return;
  if (drafting) { draftAgain = true; return; }
  drafting = true; askDraft ??= core(() => (noDraft = true)); // it also works without a preview
  do {
    draftAgain = false; const at = now, design = { ...clone(D), res: Math.max(D.res, Math.min(D.res * 3, 3)), mill: undefined };
    try { const { r } = await askDraft({ design, selected: sel, solo, draft: true }); if (r.mesh && exact < at) show(r, at); } catch { /* the exact computation reports the error */ }
  } while (draftAgain && exact !== now);
  drafting = false;
}

// ---------- Controls ----------
function numInput(v: number, on: (v: number) => void, o: { min?: number; step?: number; label?: string; id?: string } = {}) {
  const i = h('input', { type: 'text', inputMode: 'decimal', value: String(+v.toFixed(6)), 'aria-label': o.label ?? '' });
  if (o.id) i.id = o.id;
  const take = () => {
    const n = Number(i.value.trim().replace(',', '.'));
    if (i.value.trim() && Number.isFinite(n)) on(o.min === undefined ? n : Math.max(n, o.min)); else i.value = String(v);
  };
  i.addEventListener('change', take);
  i.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault(); const n = Number(i.value.replace(',', '.')) + (e.key === 'ArrowUp' ? 1 : -1) * (o.step ?? 1) * (e.shiftKey ? 10 : 1);
    i.value = String(+n.toFixed(6)); take();
  });
  return i;
}
/**
 * Covers a slider on touch screens, so that a finger can scroll across it. Only a sideways drag moves the slider, starting from its current value.
 * The browser keeps vertical movements for scrolling (touch-action) and reports them as cancelled.
 */
function touchPad(r: HTMLInputElement) {
  const pad = h('span', { class: 'pad', 'aria-hidden': 'true' });
  let from: { id: number; x: number; y: number; value: number; min: number; max: number; on: boolean } | null = null;
  const put = (v: number) => { const old = r.value; r.value = String(v); if (r.value !== old) r.dispatchEvent(new Event('input')); };
  pad.addEventListener('pointerdown', (e) => { if (!from) from = { id: e.pointerId, x: e.clientX, y: e.clientY, value: +r.value, min: +r.min, max: +r.max, on: false }; });
  pad.addEventListener('pointermove', (e) => {
    if (from?.id !== e.pointerId) return;
    const dx = e.clientX - from.x;
    if (!from.on) { if (Math.abs(dx) < 8 || Math.abs(dx) < 1.5 * Math.abs(e.clientY - from.y)) return; from.on = true; from.x = e.clientX; pad.setPointerCapture(e.pointerId); return; }
    put(Math.min(Math.max(from.value + (dx / Math.max(pad.clientWidth - 16, 1)) * (from.max - from.min), from.min), from.max));
  });
  pad.addEventListener('pointerup', (e) => { if (from?.id === e.pointerId) from = null; });
  pad.addEventListener('pointercancel', (e) => { if (from?.id !== e.pointerId) return; const { on, value } = from; from = null; if (on) put(value); }); // it was a scroll after all
  pad.addEventListener('dblclick', () => r.dispatchEvent(new Event('dblclick')));
  return h('span', { class: 'track' }, r, pad);
}
/** `init` is the value to go back to. Only when the current value differs, a dot appears next to the name that resets it. */
function slider(id: string, name: string | Node, get: () => number, put: (v: number) => void, o: { min: number; max: number; step: number; unit?: string; hard?: number; text: string; init?: () => number | undefined; extra?: Node }) {
  const r = h('input', { type: 'range', id }); r.min = String(Math.min(o.min, get())); r.max = String(Math.max(o.max, get())); r.step = String(o.step);
  const n = numInput(get(), (v) => { put(v); sync(); changed(); }, { min: o.hard, step: o.step, label: o.text, id: id + '-n' });
  const dot = h('button', { class: 'reset', id: id + '-reset', onclick: () => { commit(); reset(); } }, icon('reset'));
  const differs = () => { const d = o.init?.(); return d !== undefined && Math.abs(d - get()) > 1e-9 ? d : undefined; };
  const sync = () => {
    const v = get(), d = differs(); r.min = String(Math.min(+r.min, v)); r.max = String(Math.max(+r.max, v)); r.value = String(v); n.value = String(+v.toFixed(6));
    dot.hidden = d === undefined; if (d === undefined) return;
    const value = `${+d.toFixed(6)}${o.unit ? ' ' + o.unit : ''}`; dot.title = t('stack.reset', { value }); dot.setAttribute('aria-label', t('stack.resetName', { name: o.text, value }));
  };
  const reset = () => { const d = differs(); if (d === undefined) return; const focused = document.activeElement === dot; put(d); sync(); changed(); commit(); if (focused) r.focus({ preventScroll: true }); };
  // Waits longer than a double-click takes, so that its first click does not become an undo step of its own
  r.addEventListener('input', () => { put(Number(r.value)); sync(); changed(700); });
  r.addEventListener('dblclick', reset);
  sync();
  return Object.assign(h('div', { class: 'row' }, h('span', { class: 'lb' }, typeof name === 'string' ? h('label', { for: id }, name) : name, o.extra, dot), h('span', { class: 'num' }, n, o.unit ?? ''), touchPad(r)), { sync });
}
/** Two icons to choose between a rounded and a chamfered corner. One of them is always selected. */
function corner(id: string, name: string, get: () => string, put: (v: string) => void) {
  const all = ([['round', t('stack.round')], ['chamfer', t('stack.chamfer')]] as const).map(([v, text]) => h('button', { id: `${id}-${v}`, title: text, 'aria-label': text, onclick: () => { if (get() === v) return; put(v); sync(); changed(); } }, icon(v)));
  const sync = () => all.forEach((b, i) => b.setAttribute('aria-pressed', String((get() === 'chamfer') === (i === 1))));
  sync(); return h('span', { class: 'corner', role: 'group', 'aria-label': t('stack.cornerShape', { name }) }, ...all);
}
const seg = (opts: string[], val: string, on: (v: string) => void, label: string) =>
  h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...opts.map((o) => h('button', { 'aria-pressed': String(o === val), onclick: () => on(o) }, o.toUpperCase())));

/** Dimensions for which 0 or less would not give a solid. */
const POSITIVE = new Set(['w', 'h', 'd', 't', 'thick', 'len', 'dist', 's', 'scale', 'inner', 'count', 'n', 'bw', 'gw', 'w2', 's', 'stretch', 'step']);
const COUNTS = new Set(['i', 'j', 'k']);
/** Shows only the settings that currently matter, also while a slider moves. */
function syncFields(it: Item) {
  for (const f of KINDS[it.kind].fields) { const row = f.show && document.querySelector<HTMLElement>(`.item.open [data-field="${f.key}"]`); if (row) row.hidden = !f.show!(it.p); }
  heads(document.querySelector('.item.open .edit'));
}
/** A heading without visible settings below it is hidden */
function heads(box: Element | null) {
  let head: HTMLElement | null = null; for (const e of box?.querySelectorAll<HTMLElement>('h3.part, [data-field]') ?? []) { if (e.matches('h3.part')) (head = e).hidden = true; else if (head && !e.hidden) head.hidden = false; }
}
function field(it: Item, f: Field): Node | null {
  const p = it.p, id = `${it.id}-${f.key}`, K = `kinds.${it.kind}`, label = t(`${K}.fields.${f.key}`);
  const set = (v: any) => { p[f.key] = v; changed(); renderStack(); };
  switch (f.type) {
    case 'num': return slider(id, label, () => p[f.key], (v) => (p[f.key] = f.key === 'gp' ? Math.min(Math.max(v, -1), 1) : f.key === 'n' ? Math.min(Math.max(f.min, Math.round(v)), 64) : COUNTS.has(f.key) ? Math.min(Math.max(Math.round(v), 0), 999) : f.strict ? Math.max(f.step === 1 && !f.unit ? Math.round(v) : v, f.min) : v, syncFields(it)),
      { ...f, text: label, extra: f.corner ? corner(`${id}T`, label, () => p[f.corner!], (v) => (p[f.corner!] = v)) : undefined, init: () => origin[it.id]?.[f.key], hard: f.strict ? f.min : POSITIVE.has(f.key) ? Math.min(f.min, 0.1) : ['margin', 'dome', 'taper', 'ro', 'ri', 'eo', 'ei', 'groove', 'straight', 'lift', 'er', 'round', 'rc', 'vary', 'jitter', 'min', 'rough', 'valley', 'warp', 'base', 'share', 'order', 'skip', 's0', 's1'].includes(f.key) ? 0 : undefined });
    case 'axis': return h('div', { class: 'stackd' }, h('span', { class: 'lab' }, label), seg(['x', 'y', 'z'], p[f.key], set, label), f.hint ? h('p', { class: 'hint' }, t(`${K}.hints.${f.key}`)) : null);
    case 'bool': return h('label', { class: 'check' }, h('input', { type: 'checkbox', id, checked: p[f.key], onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), label);
    case 'select': return h('div', { class: 'stackd' }, h('label', { for: id }, label), pick(id, f.options.map((o): [string, string] => [o, t(`${K}.options.${f.key}.${o}`)]), p[f.key], set));
    case 'ref': {
      const before = D.items.slice(0, D.items.indexOf(it));
      return h('div', { class: 'stackd' }, h('label', { for: id }, label), pick(id, [['', t('stack.choose')], ...before.map((q): [string, string] => [q.id, q.name])], p[f.key], set));
    }
    case 'formula': return formula(it, f);
  }
}
const pick = (id: string, opts: [string, string][], val: string, on: (v: string) => void) => {
  const s = h('select', { id }, ...opts.map(([v, l]) => h('option', { value: v }, l))); s.value = val; s.onchange = () => on(s.value); return s;
};
const rangeOpen = new Set<string>();
/** Slider of a formula parameter. A click on its name opens the range; `redraw` builds the sliders around it again. */
function paramRow(id: string, key: string, n: string, v: FParam, init: () => number, redraw: () => void) {
  const global = n[0] === '$', name = h('button', { class: 'nm', title: t('formula.range'), 'aria-expanded': String(rangeOpen.has(key)), onclick: () => { rangeOpen.has(key) ? rangeOpen.delete(key) : rangeOpen.add(key); redraw(); } }, n.replaceAll('_', ' '));
  const row = slider(id, name, () => v.value, (x) => { v.value = x; if (global) for (const q of document.querySelectorAll<HTMLElement & { sync(): void }>('.global')) q.sync(); }, { min: v.min, max: v.max, step: niceStep(v.max - v.min), text: n, init });
  row.classList.add('param'); if (global) row.classList.add('global');
  if (rangeOpen.has(key)) row.append(h('div', { class: 'rng' }, ...(['min', 'max'] as const).map((m) => h('label', {}, t(m === 'min' ? 'formula.from' : 'formula.to'), numInput(v[m], (x) => { v[m] = x; changed(); redraw(); if (global) { renderGlobals(); renderStack(); } }, { label: t(`formula.${m}`, { name: n }) })))));
  return row;
}
const globalParam = (n: string) => ((D.globals ??= {})[n] ??= { value: 1, min: 0, max: 10 });
const globalInit = (n: string) => origin.$?.[n]?.value ?? 1;
/** Global parameters appear in the design panel as well, no matter which item is open. */
function renderGlobals() {
  const box = $('globals'); if (!box) return;
  const names = usedGlobals(D.items), focus = box.contains(document.activeElement) ? document.activeElement!.id : '';
  box.replaceChildren(...(names.length ? [h('h2', {}, t('design.globals')), ...names.map((n) => paramRow('global-' + n, '$/' + n, n, globalParam(n), () => globalInit(n), renderGlobals))] : []));
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
/** Preset that an edited formula started from */
const startedFrom = new Map<string, string>();
function formula(it: Item, f: Extract<Field, { type: 'formula' }>) {
  const q = it.p[f.key], id = `${it.id}-${f.compact ? f.key : 'f'}`, box = h('div'), err = h('p', { class: 'err', id: id + '-err' });
  const used = () => { try { const c = compile(q.f, f.vars); err.textContent = ''; return c.params; } catch (e) { err.textContent = (e as Error).message; return null; } };
  const initial = (n: string): number => {
    const o = origin[it.id]?.[f.key], id = q.preset || startedFrom.get(it.id), x = id && id !== o?.preset ? f.presets.find((y) => y.id === id) : undefined;
    return (x ? x.params[n] : o?.params[n])?.value ?? 1; // 1 is the start value of new names
  };
  const sliders = () => {
    const names = used(); if (!names) return; // keep the old sliders while the formula is incomplete
    for (const n of names) if (n[0] !== '$') q.params[n] ??= { value: 1, min: 0, max: 10 } satisfies FParam;
    box.replaceChildren(...names.map((n, k) => paramRow(`${id}-${k}`, `${it.id}/${f.key}/${n}`, n, n[0] === '$' ? globalParam(n) : q.params[n], () => (n[0] === '$' ? globalInit(n) : initial(n)), sliders)));
  };
  const ta = h('textarea', { id, value: q.f, spellcheck: false, autocapitalize: 'off', oninput: () => { q.f = ta.value; fit(); if (q.preset) startedFrom.set(it.id, q.preset); q.preset = ''; sel2.value = ''; sliders(); renderGlobals(); if (!err.textContent) changed(); else { clearTimeout(timer); timer = window.setTimeout(commit, 800); } } });
  const sel2 = pick(id + '-preset', [['', t('formula.custom')], ...f.presets.map((x): [string, string] => [x.id, t(`presets.${x.id}`)])], f.presets.some((x) => x.id === q.preset) ? q.preset : '', (v) => {
    const x = f.presets.find((y) => y.id === v); if (!x) return;
    const y = fromPreset(x); q.preset = x.id; q.f = y.f; q.params = { ...q.params, ...y.params }; ta.value = y.f; fit(); sliders(); renderGlobals(); changed();
  });
  const fit = () => { ta.rows = Math.min(Math.max(f.compact ? 1 : 2, ta.value.split('\n').reduce((n, l) => n + Math.ceil((l.length + 1) / (f.compact ? 23 : 30)), 0)), 16); };
  sel2.setAttribute('aria-label', t('formula.preset')); fit();
  sliders();
  const name = h('label', { for: id }, t(`kinds.${it.kind}.fields.${f.key}`));
  if (f.compact) return h('div', { class: 'formula small' }, name, ta, err, box, f.hint ? h('p', { class: 'hint' }, t(`kinds.${it.kind}.hints.${f.key}`)) : null, f.key === COPY.at(-1) ? formulaHelp(f.vars) : null);
  return h('div', { class: 'formula' }, sel2, name, ta, err, box, formulaHelp(f.vars));
}
const formulaHelp = (vars: Vars) => h('details', {}, h('summary', {}, t('formula.help')),
  h('p', {}, t(vars === 'xy' ? 'formula.varsXy' : vars === 'xyz' ? 'formula.varsXyz' : 'formula.varsIjk')),
  h('p', {}, t('formula.names')), h('p', {}, t('formula.globals')), h('p', {}, t('formula.steps')), h('p', {}, t('formula.functions', { list: FUNCTION_NAMES.join(', ') })));
const niceStep = (r: number) => (r <= 3 ? 0.01 : r <= 25 ? 0.1 : r <= 150 ? 0.5 : 1);

// ---------- Right panel: stack ----------
function setSolo(id: string) {
  solo = id; const it = D.items.find((i) => i.id === id), box = $('solo'); box.hidden = !it;
  box.replaceChildren(...(it ? [h('span', {}, t('stack.onlyVisible', { name: it.name })), h('button', { id: 'solo-off', onclick: () => toggleSolo('') }, t('stack.showAll'))] : []));
}
function toggleSolo(id: string) { setSolo(solo === id ? '' : id); renderStack(); compute(); }
function select(id: string) { sel = sel === id ? '' : id; menu = ''; renderStack(); compute(); }
function add(kind: string) {
  const K = KINDS[kind], it: Item = { id: uid(), kind, name: nextName(D.items, kind), p: K.make(D.size) }, used = consumed(D.items);
  if (K.op) { // preselect the most suitable inputs
    const free = D.items.filter((i) => !i.hidden && !used.has(i.id)), s = D.items.find((i) => i.id === sel);
    if ('b' in it.p) { it.p.b = free.at(-1)?.id ?? ''; it.p.a = free.at(-2)?.id ?? ''; } else it.p.a = (s && free.includes(s) ? s : free.at(-1) ?? s)?.id ?? '';
  }
  origin[it.id] = clone(it.p);
  structural(() => { D.items.push(it); sel = it.id; menu = ''; }); right.querySelector('.open')?.scrollIntoView({ block: 'nearest' });
}
function remove(it: Item) {
  structural(() => {
  D.items = D.items.filter((i) => i !== it);
  for (const i of D.items) for (const f of KINDS[i.kind].fields) if (f.type === 'ref' && i.p[f.key] === it.id) i.p[f.key] = it.p.a ?? ''; // skip the operation
  sel = '';
  });
}
function move(it: Item, by: number) {
  const i = D.items.indexOf(it), o = D.items[i + by]; if (!o) return;
  structural(() => { D.items[i] = o; D.items[i + by] = it; });
}
const canMove = (it: Item, by: number) => { const o = D.items[D.items.indexOf(it) + by]; return !!o && !(by < 0 ? refsOf(it).includes(o.id) : refsOf(o).includes(it.id)); };

let listTop = 0; // scroll position of the stack while the menu is open
function renderStack() {
  const scroll = $('list')?.scrollTop ?? listTop, used = consumed(D.items), focus = document.activeElement?.id;
  const cards = D.items.map((it) => {
    const open = it.id === sel, u = used.get(it.id), K = KINDS[it.kind];
    const card = h('div', { class: `item${open ? ' open' : ''}${u ? ' used' : ''}${it.hidden ? ' off' : ''}`, 'data-id': it.id },
      h('div', { class: 'top' }, h('span', { class: 'ic' }, icon(it.kind)),
        h('button', { class: 'ttl', id: it.id + '-ttl', 'aria-expanded': String(open), onclick: () => select(it.id) }, h('b', {}, it.name), h('span', {}, u ? t('stack.usedIn', { name: u.name }) : it.hidden ? t('stack.hidden') : kindLabel(it.kind))),
        h('button', { class: 'only', id: it.id + '-only', title: t(solo === it.id ? 'stack.showAll' : 'stack.showOnly'), 'aria-label': t('stack.showOnlyName', { name: it.name }), 'aria-pressed': String(solo === it.id), onclick: () => toggleSolo(it.id) }, icon('only')),
        h('button', { class: 'eye', title: t(it.hidden ? 'stack.show' : 'stack.hide'), 'aria-label': t(it.hidden ? 'stack.showName' : 'stack.hideName', { name: it.name }), onclick: () => { it.hidden = !it.hidden; changed(); renderStack(); } }, icon(it.hidden ? 'closed' : 'eye'))));
    const m = h('p', { class: 'err msg' }); m.style.margin = '0 10px 8px 30px';
    if (open) card.append(h('div', { class: 'edit' }, h('input', { id: it.id + '-name', value: it.name, 'aria-label': t('stack.name'), onchange: (e: Event) => { it.name = (e.target as HTMLInputElement).value.trim().slice(0, 60) || kindLabel(it.kind); setSolo(solo); changed(); renderStack(); } }),
      ...K.fields.flatMap((f) => { const row = field(it, f); if (!row) return []; (row as HTMLElement).dataset.field = f.key; (row as HTMLElement).hidden = !!f.show && !f.show(it.p); return f.group ? [h('h3', { class: 'part' }, t(`kinds.${it.kind}.groups.${f.group}`)), row] : [row]; }),
      h('div', { class: 'tools' },
        h('button', { title: t('stack.up'), 'aria-label': t('stack.up'), disabled: !canMove(it, -1), onclick: () => move(it, -1) }, '↑'), h('button', { title: t('stack.down'), 'aria-label': t('stack.down'), disabled: !canMove(it, 1), onclick: () => move(it, 1) }, '↓'),
        h('button', { onclick: () => structural(() => { const c = clone(it); c.id = uid(); origin[c.id] = clone(c.p); c.name = nextName(D.items, it.kind); D.items.splice(D.items.indexOf(it) + 1, 0, c); sel = c.id; }) }, t('stack.copy')),
        h('button', { onclick: () => remove(it) }, t('stack.delete')))));
    heads(card); card.append(m); return card;
  });
  const opt = (k: string) => h('button', { onclick: () => add(k) }, icon(k), h('b', {}, kindLabel(k)), h('span', {}, t(`kinds.${k}.about`)));
  const show = (m: typeof menu) => { menu = m; renderStack(); (m ? $('menu-back') : $('add-prim')).focus({ preventScroll: true }); };
  listTop = scroll;
  if (menu) { // the menu replaces the stack, the arrow leads back without a new entry
    right.replaceChildren(h('div', { class: 'head' }, h('h2', {}, t(menu === 'op' ? 'stack.operationMenu' : 'stack.primitiveMenu')),
      h('button', { class: 'quiet back', id: 'menu-back', title: t('stack.back'), 'aria-label': t('stack.back'), onclick: () => show('') }, icon('back'))),
      h('div', { class: 'menu' }, ...Object.keys(KINDS).filter((k) => KINDS[k].op === (menu === 'op')).map(opt)));
    return;
  }
  right.replaceChildren(h('div', { class: 'head' }, h('h2', {}, t('stack.title'))),
    h('div', { id: 'list' }, ...(cards.length ? cards : [h('p', { class: 'empty' }, t('stack.empty'))])),
    h('div', { class: 'add' }, h('button', { class: 'quiet', id: 'add-prim', onclick: () => show('prim') }, t('stack.addPrimitive')), h('button', { class: 'quiet', id: 'add-op', onclick: () => show('op') }, t('stack.addOperation'))));
  $('list').scrollTop = scroll; if (focus) document.getElementById(focus)?.focus({ preventScroll: true }); messages(); renderGlobals();
}
function messages() {
  for (const c of right.querySelectorAll<HTMLElement>('.item')) {
    const id = c.dataset.id!, e = last?.errors[id] ?? '', m = c.querySelector('.msg')!; c.classList.toggle('bad', !!e);
    m.className = e ? 'err msg' : 'hint msg'; m.textContent = e || last?.notes[id] || '';
  }
}

// ---------- List of designs ----------
function openDesign(v: string) {
  try { open(v === 'neu' ? { version: 1, name: t('design.new'), size: [150, 150, 20], res: 1, items: [] } : v.startsWith('s:') ? openSaved(v.slice(2)) : example(v.slice(2)), v.startsWith('s:') ? v.slice(2) : ''); }
  catch (e) { toast((e as Error).message); }
}
/** The pictures are made by scripts/previews.mjs and lie next to the page. Without them, only the text is shown. */
const picture = (id: string) => h('img', { alt: '', loading: 'lazy', decoding: 'async', src: `examples/${id}.png`, onerror: (e: Event) => (e.target as HTMLElement).remove() });
/** List with a preview of the example under the pointer or the keyboard focus. */
function openPicker(from: HTMLElement) {
  const option = (value: string, label: string) => h('button', { role: 'option', tabIndex: -1, 'aria-selected': 'false', 'data-v': value, onclick: () => { closePicker(); openDesign(value); $('example').focus({ preventScroll: true }); } },
    value.startsWith('e:') ? picture(value.slice(2)) : null, h('span', {}, label));
  const names = savedNames(), group = (label: string, ...kids: HTMLElement[]) => h('div', { role: 'group', 'aria-label': label }, h('b', {}, label), ...kids);
  const list = h('div', { role: 'listbox', class: 'list', 'aria-label': t('design.open') }, option('neu', t('design.empty')),
    group(t('design.saved'), ...(names.length ? names.map((n) => option('s:' + n, n)) : [h('p', { class: 'hint' }, t('design.nothingSaved'))])),
    ...EXAMPLE_GROUPS.map(([g, ids]) => group(t('design.examples', { group: t(`exampleGroups.${g}`) }), ...ids.map((id) => option('e:' + id, t(`examples.${id}.name`))))));
  const card = h('div', { class: 'card', hidden: true, 'aria-hidden': 'true' }), box = h('div', { id: 'picker' }, list, card);
  const all = [...list.querySelectorAll<HTMLButtonElement>('button')]; let at = '', typed = '', last = 0;
  const show = (b: HTMLElement | null | undefined) => {
    const v = b?.dataset.v ?? ''; if (v === at) return; at = v; card.hidden = !v.startsWith('e:'); if (card.hidden) return;
    const id = v.slice(2), r = b!.getBoundingClientRect(); card.replaceChildren(picture(id), h('b', {}, t(`examples.${id}.name`)), h('span', {}, t(`examples.${id}.about`)));
    card.style.top = `${Math.max(8, Math.min(r.top - 60, innerHeight - card.offsetHeight - 8))}px`;
  };
  list.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch') show((e.target as HTMLElement).closest('button')); });
  list.addEventListener('focusin', (e) => show((e.target as HTMLElement).closest('button')));
  list.addEventListener('pointerleave', () => show(null));
  list.addEventListener('keydown', (e) => {
    const i = all.indexOf(document.activeElement as HTMLButtonElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, PageDown: i + 10, PageUp: i - 10, Home: 0, End: all.length - 1 }[e.key];
    let next = to === undefined ? undefined : all[Math.min(Math.max(to, 0), all.length - 1)];
    if (e.key === 'Tab') { closePicker(); from.focus({ preventScroll: true }); return; }
    if (!next && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { // typing jumps to a name
      typed = (e.timeStamp - last < 800 ? typed : '') + e.key.toLowerCase(); last = e.timeStamp;
      const from = typed.length > 1 ? Math.max(i, 0) : i + 1; next = [...all.slice(from), ...all.slice(0, from)].find((b) => b.textContent!.toLowerCase().startsWith(typed));
    }
    if (next) { e.preventDefault(); next.focus(); }
  });
  const r = from.getBoundingClientRect(), below = innerHeight - r.bottom, up = below < 260 && r.top > below;
  Object.assign(list.style, { left: `${r.left}px`, minWidth: `${r.width}px`, maxHeight: `${(up ? r.top : below) - 16}px`, ...(up ? { bottom: `${innerHeight - r.top + 4}px` } : { top: `${r.bottom + 4}px` }) });
  document.body.append(box); from.setAttribute('aria-expanded', 'true'); card.style.left = `${list.getBoundingClientRect().right + 8}px`;
  const now = savedAs ? 's:' + savedAs : 'e:' + (exampleByName(D.name) ?? ''), start = all.find((b) => b.dataset.v === now); start?.setAttribute('aria-selected', 'true');
  (start ?? all[0]).focus({ preventScroll: true }); (start ?? all[0]).scrollIntoView({ block: 'nearest' }); at = ''; if (start) show(start);
}
function closePicker() { const p = $('picker'); p?.remove(); $('example')?.setAttribute('aria-expanded', 'false'); return !!p; }

// ---------- Left panel: design ----------
const RES = [[2, 'coarse'], [1.2, 'medium'], [1, 'normal'], [0.6, 'fine'], [0.4, 'finest']] as const;
function renderLeft() {
  const size = (i: number) => h('label', {}, 'XYZ'[i], numInput(D.size[i], (v) => { D.size[i] = Math.min(v, 2000); viewer.setSize(D.size); viewer.look('frei'); changed(); renderLeft(); }, { min: 1, label: t('design.sizeOf', { axis: 'XYZ'[i] }), id: 'size-' + i }));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => { try { open(parseDesign(JSON.parse(await file.files![0].text()))); } catch (e) { toast(e instanceof SyntaxError ? t('error.notWaveFront') : (e as Error).message); } file.value = ''; } });
  const shown = savedAs ? undefined : exampleByName(D.name);
  const ex = h('button', { id: 'example', class: 'open-list', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onclick: () => ($('picker') ? closePicker() : openPicker(ex)) }, t('design.open'));
  const res = pick('res', [...RES, ...(RES.some(([v]) => v === D.res) ? [] : [[D.res, 'custom'] as const])].map(([v, k]): [string, string] => [String(v), t(`resolution.${k}`, { mm: fmt(v, 2) })]), String(D.res), (v) => { D.res = +v; changed(); });
  left.replaceChildren(h('div', { class: 'body' }, h('div', { class: 'brand' }, h('h1', {}, 'WaveFront'), langPicker()),
    h('input', { id: 'dname', value: D.name, 'aria-label': t('design.name'), onchange: (e: Event) => { D.name = (e.target as HTMLInputElement).value.slice(0, 80); changed(); } }), h('div', { style: '' }, h('div', { class: 'stackd' }, ex), h('p', { class: 'hint', id: 'about' }, shown ? t('design.shows', { about: t(`examples.${shown}.about`) }) : '')),
    h('h2', {}, t('design.size')), h('div', { class: 'sizes' }, size(0), size(1), size(2)),
    h('div', { class: 'stackd' }, h('label', { for: 'res' }, t('design.resolution')), res), optimizePanel(), h('div', { id: 'globals' }),
    h('h2', {}, t('result.title')), h('dl', { id: 'info' }), h('p', { class: 'hint', id: 'partnote' }),
    millPanel(),
    h('button', { class: 'main', id: 'stl', onclick: exportSTL }, t('action.exportStl')),
    h('div', { class: 'pair' }, h('button', { class: 'quiet', id: 'save', onclick: saveHere }, t('action.save')), h('button', { class: 'quiet', id: 'share', onclick: share }, t('action.share'))),
    savedAs && savedAs === D.name ? h('button', { class: 'quiet wide', id: 'unsave', onclick: () => twice($('unsave') as HTMLButtonElement, t('action.confirmDelete'), () => { deleteLocal(savedAs); toast(t('toast.unsaved', { name: savedAs })); savedAs = ''; renderLeft(); }) }, t('action.unsave')) : null,
    h('div', { class: 'pair' }, h('button', { class: 'quiet', id: 'json', onclick: () => save(new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' }), fileName('json')) }, t('action.exportJson')), h('button', { class: 'quiet', onclick: () => file.click() }, t('action.importJson'))),
    h('div', { class: 'pair' }, h('button', { class: 'quiet', id: 'undo', onclick: () => step(undo, redo) }, t('action.undo')), h('button', { class: 'quiet', id: 'redo', onclick: () => step(redo, undo) }, t('action.redo'))), file));
  syncUndo(); info(); renderGlobals();
}
function optimizePanel() {
  const o = D.optimize ?? OPTIMIZE, set = (q: Partial<typeof OPTIMIZE>) => { D.optimize = { ...(D.optimize ?? OPTIMIZE), ...q }; changed(); };
  const check = (id: string, l: string, v: boolean, on: (v: boolean) => void) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id, checked: v, onchange: (e: Event) => on((e.target as HTMLInputElement).checked) }), l);
  return h('div', { id: 'optimize' }, check('opt-on', t('optimize.on'), o.on, (v) => { set({ on: v }); renderLeft(); $('opt-on')?.focus({ preventScroll: true }); }),
    ...(o.on ? [slider('opt-tol', t('optimize.tol'), () => (D.optimize ?? OPTIMIZE).tol, (v) => { D.optimize = { ...(D.optimize ?? OPTIMIZE), tol: Math.min(v, 2) }; }, { min: 0.01, max: 0.5, step: 0.01, unit: 'mm', hard: 0.01, text: t('optimize.tol'), init: () => OPTIMIZE.tol }),
      h('div', { class: 'ends hint', 'aria-hidden': 'true' }, h('span', {}, t('optimize.detail')), h('span', {}, t('optimize.fewer'))),
      check('opt-late', t('optimize.late'), o.late, (v) => set({ late: v }))] : []));
}
function millPanel() {
  const m = D.mill ?? MILL, set = (q: Partial<typeof MILL>) => { D.mill = { ...m, ...q }; changed(); renderLeft(); };
  const check = (id: string, l: string, v: boolean, on: (v: boolean) => void) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id, checked: v, onchange: (e: Event) => on((e.target as HTMLInputElement).checked) }), l);
  const tool = (l: string, on: 'flatOn' | 'ballOn', d: 'flat' | 'ball') => h('div', { class: 'tool' }, check('mill-' + on, l, m[on], (v) => set({ [on]: v })), h('span', { class: 'num' }, 'Ø', numInput(m[d], (v) => set({ [d]: Math.min(v, 100) }), { min: 0.2, step: 0.5, label: t('mill.diameter', { tool: l }), id: 'mill-' + d })));
  return h('div', {}, h('h2', {}, t('mill.title')), check('mill-on', t('mill.check'), m.on, (v) => set({ on: v })),
    ...(m.on ? [h('div', { class: 'stackd' }, h('label', { for: 'mill-side' }, t('mill.sides')), pick('mill-side', [['1', t('mill.oneSide')], ['2', t('mill.twoSides')]], m.flip ? '2' : '1', (v) => set({ flip: v === '2' }))),
      tool(t('mill.flat'), 'flatOn', 'flat'), tool(t('mill.ball'), 'ballOn', 'ball'),
      h('div', { class: 'tool' }, h('span', { class: 'hint' }, t('mill.tolerance')), h('span', { class: 'num' }, numInput(m.tol, (v) => set({ tol: Math.min(v, 5) }), { min: 0.05, step: 0.1, label: t('mill.toleranceMm'), id: 'mill-tol' }), 'mm')),
      h('div', { class: 'key', id: 'millkey' }), h('p', { class: 'hint', id: 'millnote' })] : []));
}
const pct = (v: number) => (v > 0 && v < 0.001 ? '< ' + fmt(0.1) : fmt(v * 100)) + ' %';
function info() {
  const el = $('info'); if (!el) return;
  const r = last, b = r?.bounds, rows: [string, string][] = [
    [t('result.dimensions'), b ? [0, 1, 2].map((i) => fmt(b.max[i] - b.min[i])).join(' × ') : t('result.empty')], [t('result.volume'), r ? fmt(r.volume / 1000) + ' cm³' : ''], [t('result.triangles'), r ? fmt(r.tris, 0) + (r.tris < r.full ? ` (−${fmt((1 - r.tris / r.full) * 100, 0)} %)` : '') : ''], [t('result.parts'), r ? fmt(r.parts, 0) : '']];
  el.replaceChildren(...rows.flatMap(([a, c]) => [h('dt', {}, a), h('dd', {}, c)])); el.style.opacity = busy ? '.5' : '1';
  $('partnote').textContent = r && r.parts > 1 ? t('result.loose') : '';
  const k = $('millkey'), q = r?.mill;
  if (k) {
    k.style.opacity = busy ? '.5' : '1';
    k.replaceChildren(...(q ? ([['--narrow', t('mill.narrow'), q.narrow], ['--hidden', t('mill.hidden'), q.hidden]] as const).flatMap(([c, l, v]) => { const i = h('i'); i.style.background = `var(${c})`; return [i, h('span', {}, l), h('b', {}, pct(v))]; }) : []));
    const m = D.mill!;
    $('millnote').textContent = solo ? t('mill.paused') : !m.flatOn && !m.ballOn ? t('mill.noTool') : q ? t(m.flip ? 'mill.depthFlip' : 'mill.depth', { depth: fmt(q.depth) }) : '';
  }
  ($('stl') as HTMLButtonElement).disabled = !r?.mesh;
}
/** Runs something only on the second click. */
function twice(b: HTMLButtonElement, ask: string, act: () => void) {
  if (b.dataset.sure) { act(); return; }
  const old = b.textContent; b.dataset.sure = '1'; b.textContent = ask;
  setTimeout(() => { delete b.dataset.sure; b.textContent = old; }, 4000);
}
function saveHere() {
  D.name = D.name.trim() || t('design.fallback');
  const act = () => {
    try { saveLocal(D); savedAs = D.name; renderLeft(); toast(t('toast.saved', { name: D.name })); }
    catch { toast(t('toast.saveFailed')); }
  };
  if (isSaved(D.name) && savedAs !== D.name) twice($('save') as HTMLButtonElement, t('action.confirmOverwrite'), act); else act();
}
async function share() {
  commit(); const cfg = encodeCfg(D), hosted = !!(window as any).claude?.use;
  // claude.ai does not pass #cfg on to the page, so there is only the code to paste there
  const shown = !hosted && setHash(cfg);
  try {
    await navigator.clipboard.writeText(hosted ? cfg : location.href.split('#')[0] + cfg);
    toast(hosted ? t('toast.codeCopied') : location.protocol === 'file:' ? t('toast.fileLinkCopied') : t('toast.linkCopied'));
  } catch { toast(shown ? t('toast.linkInAddress') : t('toast.copyFailed')); }
}
function openCfg(text: string) { try { const d = decodeCfg(text); if (d) { const h = location.hash; open(d); if (h.startsWith('#cfg=')) setHash(h); } return !!d; } catch (e) { toast((e as Error).message); return true; } }
const fileName = (ext: string) => `${D.name.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || t('design.fallback')}.${ext}`;
async function save(data: Blob, filename: string) {
  const claude = (window as any).claude;
  if (claude?.use) { // as a page on claude.ai, downloads go through its interface
    const d = await claude.use('downloads').catch(() => null);
    if (!d) { toast(t('toast.downloadUnavailable')); return; }
    try { await d.save({ filename, data }); } catch { toast(t('toast.downloadFailed')); }
    return;
  }
  const a = h('a', { href: URL.createObjectURL(data), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function exportSTL() {
  const b = $('stl') as HTMLButtonElement; b.disabled = true; b.textContent = t('action.computing'); work(true);
  try { // always the current state, even if the view is still computing
    const { r } = await ask({ design: { ...clone(D), mill: undefined, ...(D.optimize && { optimize: { ...D.optimize, late: false } }) } });
    if (!r.mesh) toast(t('toast.modelEmpty'));
    else if (Object.keys(r.errors).length) toast(t('toast.fixErrors'));
    else { await save(new Blob([toSTL(r.mesh)], { type: 'model/stl' }), fileName('stl')); if (r.tris < r.full) toast(t('toast.optimized', { count: fmt(r.tris, 0), full: fmt(r.full, 0) })); }
  } catch (e) { toast(t('toast.exportFailed', { error: (e as Error).message })); }
  finally { work(false); b.disabled = false; b.textContent = t('action.exportStl'); }
}
function render() { renderStatic(); renderLeft(); renderStack(); }

// ---------- Language ----------
/** Texts outside the two panels. */
function renderStatic() {
  document.documentElement.lang = lang();
  for (const [id, key] of [['view', 'app.model'], ['left', 'design.title'], ['right', 'stack.title'], ['spin', 'app.computing']]) $(id).setAttribute('aria-label', t(key));
  for (const b of $('tabs').querySelectorAll('button')) b.textContent = t(b.dataset.tab === 'left' ? 'design.title' : 'stack.title');
  $('bar').replaceChildren(...([['frei', 'free'], ['oben', 'top'], ['vorne', 'front'], ['seite', 'side']] as const).map(([v, k]) => h('button', { onclick: () => viewer.look(v) }, t(`view.${k}`))), lookMenu());
}
/** How the model is displayed; belongs to the browser, not to the design. */
const look = { ...LOOK };
try { const q = JSON.parse(localStorage.getItem(VIEW) ?? '{}'); for (const k of Object.keys(LOOK) as (keyof Look)[]) if (typeof q?.[k] === 'boolean') look[k] = q[k]; } catch { /* private mode */ }
function lookMenu() {
  const box = (Object.keys(LOOK) as (keyof Look)[]).map((k) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'look-' + k, checked: look[k], onchange: (e: Event) => {
    look[k] = (e.target as HTMLInputElement).checked; viewer.setLook(look); try { localStorage.setItem(VIEW, JSON.stringify(look)); } catch { /* private mode */ }
  } }), t(`view.${k}`)));
  return h('details', { id: 'look' }, h('summary', { title: t('view.options'), 'aria-label': t('view.options') }, icon('look')), h('div', {}, ...box));
}
const closeLook = () => { const d = $('look') as HTMLDetailsElement | null, was = !!d?.open; if (d) d.open = false; return was; };
function langPicker() {
  const s = pick('lang', Object.entries(LANGS).map(([k, l]): [string, string] => [k, l.languageName]), lang(), (v) => switchLang(v as Lang));
  s.setAttribute('aria-label', t('app.language')); return s;
}
/** Names and formulas in the design belong to the user and stay. Only an unchanged example is reopened in the new language. */
function switchLang(l: Lang) {
  const id = savedAs ? undefined : exampleByName(D.name), same = id && JSON.stringify(parseDesign(D)) === JSON.stringify(parseDesign(example(id))), keep = sel;
  setLang(l); try { localStorage.setItem(LANG, l); } catch { /* private mode */ }
  if (id && same) { commit(); load(example(id), keep, true); changed(); commit(); } else { render(); setSolo(solo); compute(); }
  $('lang').focus({ preventScroll: true });
}

// ---------- Start ----------
const narrow = matchMedia('(max-width:860px)');
const viewer = new Viewer($('view'), () => (narrow.matches ? { l: 0, r: 0, t: 50, b: document.querySelector('.panel.show') ? innerHeight * 0.52 + 60 : 60 } : { l: 262, r: 340, t: 0, b: 40 }));
/** On narrow screens the stack can be closed. The highlight belongs to it and disappears with it. */
const syncHighlight = () => viewer.highlight(!narrow.matches || $('right').classList.contains('show'));
narrow.addEventListener('change', syncHighlight); syncHighlight();
for (const b of $('tabs').querySelectorAll('button')) b.addEventListener('click', () => {
  const on = !$(b.dataset.tab!).classList.contains('show');
  for (const c of $('tabs').querySelectorAll('button')) { const s = on && c === b; $(c.dataset.tab!).classList.toggle('show', s); c.setAttribute('aria-pressed', String(s)); }
  syncHighlight(); viewer.resize(); viewer.look('frei');
});
addEventListener('resize', () => closePicker());
addEventListener('pointerdown', (e) => { const q = e.target as Node; if (!$('picker')?.contains(q) && !$('example')?.contains(q)) closePicker(); if (!$('look')?.contains(e.target as Node)) closeLook(); }, true);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && closePicker()) { $('example').focus({ preventScroll: true }); return; }
  if (e.key === 'Escape' && closeLook()) { $('look').querySelector('summary')!.focus(); return; }
  if (e.key === 'Escape' && menu) { menu = ''; renderStack(); $('add-prim').focus({ preventScroll: true }); return; }
  if (e.key === 'Escape' && solo) { toggleSolo(''); return; }
  if (!(e.ctrlKey || e.metaKey) || e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
  const k = e.key.toLowerCase();
  if (k === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); } else if (k === 'y') { e.preventDefault(); step(redo, undo); }
});
addEventListener('pagehide', commit);
addEventListener('hashchange', () => openCfg(location.hash));
addEventListener('paste', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (openCfg(e.clipboardData?.getData('text') ?? '')) e.preventDefault();
});
function start(snap?: any) {
  let d: Design | null = null;
  try { d = parseDesign(snap?.D ?? JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { /* first visit */ }
  if (d) { D = d; sel = snap?.sel ?? ''; }
  origin = originOf(D);
  if (d) try { const o = snap?.origin ?? JSON.parse(localStorage.getItem(ORIGIN) ?? 'null'); for (const i of parseDesign({ ...D, items: D.items.filter((q) => o?.[q.id]).map((q) => ({ ...q, p: o[q.id] })) }).items) origin[i.id] = i.p; for (const [n, q] of Object.entries(origin.$)) if (Number.isFinite(o?.$?.[n]?.value)) q.value = o.$[n].value; } catch { /* the current values count as initial */ }
  base = { text: JSON.stringify(D), origin }; viewer.setSize(D.size); render(); viewer.resize(); viewer.look('frei');
  if (!openCfg(location.hash) || !now) compute(); // the previous design stays available through undo
}
hot?.snapshot?.(() => ({ D, sel, origin }));
viewer.setLook(look);
hot?.ready ? hot.ready(start) : start(hot?.data);
