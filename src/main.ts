import './style.css';
import MeshWorker from './worker?worker&inline';
import { compile, FUNCTION_NAMES } from './formula';
import type { Result } from './geometry';
import { EXAMPLES, EXAMPLE_GROUPS, KINDS, MILL, consumed, nextName, parseDesign, refsOf, uid, type Design, type Field, type FParam, type Item } from './model';
import { toSTL } from './stl';
import { decodeCfg, deleteLocal, encodeCfg, isSaved, openSaved, savedNames, saveLocal } from './store';
import { Viewer } from './viewer';

type Kid = Node | string | null | false | undefined;
/** Kleiner DOM-Baukasten. Texte landen immer als Text, nie als HTML. */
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
  surface: 'M2 12c3-8 5-8 8 0s5 8 8 0', extrude: 'M3 13l5-9h8l-5 9zM3 13v3h8v-3m0 3l5-9V4', ellipsoid: 'M10 3a7 7 0 100 14 7 7 0 000-14zM3 10c3 3 11 3 14 0',
  volume: 'M3 6c5-5 9 5 14 0M3 11c5-5 9 5 14 0M3 16c5-5 9 5 14 0', weave: 'M3 7h4m6 0h4M3 13h9m3 0h2M7 3v9m0 3v2M13 3v2m0 3v9',
  boolean: 'M8 4a5 5 0 100 10A5 5 0 008 4zM12 6a5 5 0 100 10 5 5 0 000-10z', repeat: 'M2 6h4v8H2zM8 6h4v8H8zM14 6h4v8h-4z', circular: 'M10 2v4M10 14v4M2 10h4M14 10h4M4 4l3 3M13 13l3 3M16 4l-3 3M7 13l-3 3',
  transform: 'M10 2v16M2 10h16M10 2L8 4m2-2l2 2M18 10l-2-2m2 2l-2 2', mirror: 'M10 2v16M7 5L2 15h5zM13 5l5 10h-5z', warp: 'M4 3c5 5-3 9 2 14M10 3c5 5-3 9 2 14M16 3c5 5-3 9 2 14', twist: 'M5 3c0 7 10 7 10 14M15 3c0 7-10 7-10 14M6 3h8M6 17h8',
  invert: 'M3 3h14v14H3zM10 6a4 4 0 100 8 4 4 0 000-8z', frame: 'M2 3h16v14H2zM6 7h8v6H6z', back: 'M17 10H4M9 4l-6 6 6 6', only: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4M10 7a3 3 0 100 6 3 3 0 000-6z', eye: 'M2 10c4-6 12-6 16 0-4 6-12 6-16 0zM10 8a2 2 0 100 4 2 2 0 000-4z', closed: 'M2 9c4 5 12 5 16 0M5 12l-1 3M10 13v3M15 12l1 3',
};
function icon(k: string) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path') as SVGPathElement;
  for (const [a, b] of [['viewBox', '0 0 20 20'], ['width', '20'], ['height', '20'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.5'], ['stroke-linejoin', 'round'], ['stroke-linecap', 'round'], ['aria-hidden', 'true']]) s.setAttribute(a, b);
  p.setAttribute('d', ICONS[k]); s.append(p); return s;
}
const $ = (id: string) => document.getElementById(id)!;
const left = $('left'), right = $('right');
const clone = <T>(v: T): T => structuredClone(v);
const de = (v: number, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d });

// ---------- Zustand, Rückgängig, Speichern ----------
const KEY = 'wavefront.design.v1';
let D: Design = clone(EXAMPLES[0]), sel = 'a', menu: '' | 'prim' | 'op' = '', last: Result | null = null, busy = false;
let solo = ''; // nur Ansicht, gehört nicht zum Entwurf
let savedAs = ''; // Name des lokalen Speicherstands, zu dem der Entwurf gehört
let undo: string[] = [], redo: string[] = [], base = '', timer = 0;
const hot = (window as any).claude?.hot;

function commit() { // fasst schnelle Änderungen, etwa am Regler, zu einem Schritt zusammen
  clearTimeout(timer); timer = 0;
  const now = JSON.stringify(D);
  if (now === base) return;
  undo.push(base); if (undo.length > 100) undo.shift(); redo = []; base = now;
  try { localStorage.setItem(KEY, now); } catch { /* privater Modus */ }
  syncUndo();
}
/** Hinzufügen, Löschen und Umordnen sind je ein eigener Schritt für „Zurück“. */
function structural(fn: () => void) { dropHash(); commit(); fn(); commit(); compute(); renderStack(); }
function changed() { dropHash(); clearTimeout(timer); timer = window.setTimeout(commit, 400); compute(); }
function load(d: Design, s = d.items.at(-1)?.id ?? '', keepSolo = false) { D = d; setSolo(keepSolo && d.items.some((i) => i.id === solo) ? solo : ''); sel = s; menu = ''; viewer.setSize(D.size); render(); compute(); }
/** Öffnet einen anderen Entwurf. „Zurück“ holt den bisherigen wieder. */
function open(d: Design, from = '') { commit(); load(d); savedAs = from; changed(); commit(); renderLeft(); viewer.look('frei'); }
/** Nach einer Änderung passt der Teilen-Link in der Adresszeile nicht mehr zum Entwurf. */
function dropHash() { if (location.hash.startsWith('#cfg=')) setHash(''); }
function setHash(v: string) { try { history.replaceState(null, '', location.pathname + location.search + v); return true; } catch { return false; } }
function step(from: string[], to: string[]) {
  dropHash(); commit(); const s = from.pop(); if (!s) return;
  to.push(base); base = s; const d = JSON.parse(s) as Design;
  try { localStorage.setItem(KEY, s); } catch { /* privater Modus */ }
  load(d, d.items.some((i) => i.id === sel) ? sel : undefined, true);
}
const syncUndo = () => { ($('undo') as HTMLButtonElement).disabled = !undo.length; ($('redo') as HTMLButtonElement).disabled = !redo.length; };
let toastT = 0;
function toast(s: string) { $('toast').textContent = s; clearTimeout(toastT); toastT = window.setTimeout(() => ($('toast').textContent = ''), 5000); }

// ---------- Rechnen im Hintergrund ----------
const worker = new MeshWorker(), wait = new Map<number, [(r: Result) => void, (e: Error) => void]>();
let seq = 0, running = false, again = false;
worker.onmessage = ({ data }) => {
  if (data.fatal) { toast('Der 3D-Kern konnte nicht starten: ' + data.fatal); return; }
  const w = wait.get(data.id); wait.delete(data.id); data.error ? w?.[1](new Error(data.error)) : w?.[0](data.result);
};
worker.onerror = (e) => { toast('Der 3D-Kern konnte nicht starten. Bitte die Seite neu laden. ' + (e.message ?? '')); clearTimeout(toastT); };
const ask = (m: object) => new Promise<Result>((ok, no) => { wait.set(++seq, [ok, no]); worker.postMessage({ id: seq, ...m }); });
/** Kreisel erst nach kurzer Wartezeit, damit er bei schnellen Änderungen nicht flackert. */
let spinT = 0, jobs = 0;
function work(on: boolean) {
  jobs += on ? 1 : -1;
  if (on && jobs === 1) spinT = window.setTimeout(() => ($('spin').hidden = false), 250);
  if (!jobs) { clearTimeout(spinT); $('spin').hidden = true; }
}
async function compute() {
  if (running) { again = true; return; } // nur der neueste Stand zählt
  running = true; work(true);
  do {
    again = false; busy = true; info();
    if (solo && !D.items.some((i) => i.id === solo)) { setSolo(''); renderStack(); }
    try { last = await ask({ design: clone(D), selected: sel, solo }); viewer.set('mesh', last.mill ?? last.mesh, last.mill?.cls); viewer.set('ghost', last.ghost); }
    catch (e) { toast('Berechnung fehlgeschlagen: ' + (e as Error).message); }
    busy = false; info(); messages();
  } while (again);
  running = false; work(false);
}

// ---------- Bedienelemente ----------
function numInput(v: number, on: (v: number) => void, o: { min?: number; step?: number; label?: string; id?: string } = {}) {
  const i = h('input', { type: 'text', inputMode: 'decimal', value: String(+v.toFixed(4)), 'aria-label': o.label ?? '' });
  if (o.id) i.id = o.id;
  const take = () => {
    const n = Number(i.value.trim().replace(',', '.'));
    if (i.value.trim() && Number.isFinite(n)) on(o.min === undefined ? n : Math.max(n, o.min)); else i.value = String(v);
  };
  i.addEventListener('change', take);
  i.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault(); const n = Number(i.value.replace(',', '.')) + (e.key === 'ArrowUp' ? 1 : -1) * (o.step ?? 1) * (e.shiftKey ? 10 : 1);
    i.value = String(+n.toFixed(4)); take();
  });
  return i;
}
function slider(id: string, name: string | Node, get: () => number, put: (v: number) => void, o: { min: number; max: number; step: number; unit?: string; hard?: number; text: string }) {
  const r = h('input', { type: 'range', id }); r.min = String(Math.min(o.min, get())); r.max = String(Math.max(o.max, get())); r.step = String(o.step); r.value = String(get());
  const n = numInput(get(), (v) => { put(v); r.min = String(Math.min(o.min, v)); r.max = String(Math.max(o.max, v)); r.value = String(v); n.value = String(+v.toFixed(4)); changed(); }, { min: o.hard, step: o.step, label: o.text, id: id + '-n' });
  r.addEventListener('input', () => { put(Number(r.value)); n.value = String(+Number(r.value).toFixed(4)); changed(); });
  return h('div', { class: 'row' }, typeof name === 'string' ? h('label', { for: id }, name) : name, h('span', { class: 'num' }, n, o.unit ?? ''), r);
}
const seg = (opts: string[], val: string, on: (v: string) => void, label: string) =>
  h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...opts.map((o) => h('button', { 'aria-pressed': String(o === val), onclick: () => on(o) }, o.toUpperCase())));

/** Größen, bei denen 0 oder weniger keinen Körper ergäbe. */
const POSITIVE = new Set(['w', 'h', 'd', 't', 'thick', 'len', 'dist', 's', 'scale', 'inner', 'count', 'n', 'bw', 'gw']);
function field(it: Item, f: Field): Node | null {
  const p = it.p, id = `${it.id}-${f.key}`;
  if (f.show && !f.show(p)) return null;
  const set = (v: any) => { p[f.key] = v; changed(); renderStack(); };
  switch (f.type) {
    case 'num': return slider(id, f.label, () => p[f.key], (v) => (p[f.key] = f.key === 'gp' ? Math.min(Math.max(v, -1), 1) : f.key === 'n' ? Math.min(Math.max(f.min, Math.round(v)), 64) : v),
      { ...f, text: f.label, hard: POSITIVE.has(f.key) ? Math.min(f.min, 0.1) : ['margin', 'dome', 'taper', 'ro', 'ri', 'eo', 'ei', 'groove', 'straight', 'lift', 'er'].includes(f.key) ? 0 : undefined });
    case 'axis': return h('div', { class: 'stackd' }, h('span', { class: 'lab' }, f.label), seg(['x', 'y', 'z'], p[f.key], set, f.label), f.hint ? h('p', { class: 'hint' }, f.hint) : null);
    case 'bool': return h('label', { class: 'check' }, h('input', { type: 'checkbox', id, checked: p[f.key], onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), f.label);
    case 'select': return h('div', { class: 'stackd' }, h('label', { for: id }, f.label), pick(id, f.options, p[f.key], set));
    case 'ref': {
      const before = D.items.slice(0, D.items.indexOf(it));
      return h('div', { class: 'stackd' }, h('label', { for: id }, f.label), pick(id, [['', 'Bitte wählen'], ...before.map((q): [string, string] => [q.id, q.name])], p[f.key], set));
    }
    case 'formula': return formula(it, f);
  }
}
const pick = (id: string, opts: [string, string][], val: string, on: (v: string) => void) => {
  const s = h('select', { id }, ...opts.map(([v, l]) => h('option', { value: v }, l))); s.value = val; s.onchange = () => on(s.value); return s;
};
const rangeOpen = new Set<string>();
function formula(it: Item, f: Extract<Field, { type: 'formula' }>) {
  const q = it.p[f.key], id = `${it.id}-f`, box = h('div'), err = h('p', { class: 'err', id: id + '-err' });
  const used = () => { try { const c = compile(q.f, f.vars); err.textContent = ''; return c.params; } catch (e) { err.textContent = (e as Error).message; return null; } };
  const sliders = () => {
    const names = used(); if (!names) return; // bei halbfertiger Formel die alten Regler stehen lassen
    for (const n of names) q.params[n] ??= { value: 1, min: 0, max: 10 } satisfies FParam;
    box.replaceChildren(...names.map((n, k) => {
      const v: FParam = q.params[n], key = it.id + '/' + n;
      const name = h('button', { class: 'nm', title: 'Bereich ändern', 'aria-expanded': String(rangeOpen.has(key)), onclick: () => { rangeOpen.has(key) ? rangeOpen.delete(key) : rangeOpen.add(key); sliders(); } }, n.replaceAll('_', ' '));
      const row = slider(`${id}-${k}`, name, () => v.value, (x) => (v.value = x), { min: v.min, max: v.max, step: niceStep(v.max - v.min), text: n });
      row.classList.add('param');
      if (rangeOpen.has(key)) row.append(h('div', { class: 'rng' }, ...(['min', 'max'] as const).map((m) => h('label', {}, m === 'min' ? 'von' : 'bis', numInput(v[m], (x) => { v[m] = x; changed(); sliders(); }, { label: `${n} ${m}` })))));
      return row;
    }));
  };
  const ta = h('textarea', { id, value: q.f, spellcheck: false, autocapitalize: 'off', oninput: () => { q.f = ta.value; q.preset = ''; sel2.value = ''; sliders(); if (!err.textContent) changed(); else { clearTimeout(timer); timer = window.setTimeout(commit, 800); } } });
  const sel2 = pick(id + '-preset', [['', 'Eigene Formel'], ...f.presets.map((x): [string, string] => [x.id, x.label])], f.presets.some((x) => x.id === q.preset) ? q.preset : '', (v) => {
    const x = f.presets.find((y) => y.id === v); if (!x) return;
    q.preset = x.id; q.f = x.f; q.params = { ...q.params, ...clone(x.params) }; ta.value = x.f; sliders(); changed();
  });
  sel2.setAttribute('aria-label', 'Vorlage');
  sliders();
  return h('div', { class: 'formula' }, sel2, h('label', { for: id }, f.label), ta, err, box, h('details', {}, h('summary', {}, 'Was kann in der Formel stehen?'),
    h('p', {}, `${f.vars === 'xy' ? 'x und y' : 'x, y und z'} in mm. x und y zählen ab der Mitte${f.vars === 'xyz' ? ', z ab dem Boden' : ''}. Dazu r (Abstand zur Mitte), phi (Winkel), sx, sy, sz (Größe des Entwurfs), pi und tau.`),
    h('p', {}, 'Jeder andere Name wird zum Regler. Ein Klick auf den Namen ändert dessen Bereich.'), h('p', {}, 'Funktionen: ' + FUNCTION_NAMES.join(', '))));
}
const niceStep = (r: number) => (r <= 3 ? 0.01 : r <= 25 ? 0.1 : r <= 150 ? 0.5 : 1);

// ---------- Leiste rechts: Stapel ----------
function setSolo(id: string) {
  solo = id; const it = D.items.find((i) => i.id === id), box = $('solo'); box.hidden = !it;
  box.replaceChildren(...(it ? [h('span', {}, `Nur „${it.name}“ sichtbar`), h('button', { id: 'solo-off', onclick: () => toggleSolo('') }, 'Alles zeigen')] : []));
}
function toggleSolo(id: string) { setSolo(solo === id ? '' : id); renderStack(); compute(); }
function select(id: string) { sel = sel === id ? '' : id; menu = ''; renderStack(); compute(); }
function add(kind: string) {
  const K = KINDS[kind], it: Item = { id: uid(), kind, name: nextName(D.items, kind), p: K.make(D.size) }, used = consumed(D.items);
  if (K.op) { // die passendsten Eingaben gleich vorbelegen
    const free = D.items.filter((i) => !i.hidden && !used.has(i.id)), s = D.items.find((i) => i.id === sel);
    if ('b' in it.p) { it.p.b = free.at(-1)?.id ?? ''; it.p.a = free.at(-2)?.id ?? ''; } else it.p.a = (s && free.includes(s) ? s : free.at(-1) ?? s)?.id ?? '';
  }
  structural(() => { D.items.push(it); sel = it.id; menu = ''; }); right.querySelector('.open')?.scrollIntoView({ block: 'nearest' });
}
function remove(it: Item) {
  structural(() => {
  D.items = D.items.filter((i) => i !== it);
  for (const i of D.items) for (const f of KINDS[i.kind].fields) if (f.type === 'ref' && i.p[f.key] === it.id) i.p[f.key] = it.p.a ?? ''; // Operation überspringen
  sel = '';
  });
}
function move(it: Item, by: number) {
  const i = D.items.indexOf(it), o = D.items[i + by]; if (!o) return;
  structural(() => { D.items[i] = o; D.items[i + by] = it; });
}
const canMove = (it: Item, by: number) => { const o = D.items[D.items.indexOf(it) + by]; return !!o && !(by < 0 ? refsOf(it).includes(o.id) : refsOf(o).includes(it.id)); };

let listTop = 0; // Rollstand des Stapels, während die Auswahl offen ist
function renderStack() {
  const scroll = $('list')?.scrollTop ?? listTop, used = consumed(D.items), focus = document.activeElement?.id;
  const cards = D.items.map((it) => {
    const open = it.id === sel, u = used.get(it.id), K = KINDS[it.kind];
    const card = h('div', { class: `item${open ? ' open' : ''}${u ? ' used' : ''}${it.hidden ? ' off' : ''}`, 'data-id': it.id },
      h('div', { class: 'top' }, h('span', { class: 'ic' }, icon(it.kind)),
        h('button', { class: 'ttl', id: it.id + '-ttl', 'aria-expanded': String(open), onclick: () => select(it.id) }, h('b', {}, it.name), h('span', {}, u ? `steckt in ${u.name}` : it.hidden ? 'ausgeblendet' : K.label)),
        h('button', { class: 'only', id: it.id + '-only', title: solo === it.id ? 'Alles zeigen' : 'Nur dieses Objekt zeigen', 'aria-label': `Nur ${it.name} zeigen`, 'aria-pressed': String(solo === it.id), onclick: () => toggleSolo(it.id) }, icon('only')),
        h('button', { class: 'eye', title: it.hidden ? 'Einblenden' : 'Ausblenden', 'aria-label': `${it.name} ${it.hidden ? 'einblenden' : 'ausblenden'}`, onclick: () => { it.hidden = !it.hidden; changed(); renderStack(); } }, icon(it.hidden ? 'closed' : 'eye'))));
    const m = h('p', { class: 'err msg' }); m.style.margin = '0 10px 8px 30px';
    if (open) card.append(h('div', { class: 'edit' }, h('input', { id: it.id + '-name', value: it.name, 'aria-label': 'Name', onchange: (e: Event) => { it.name = (e.target as HTMLInputElement).value.trim().slice(0, 60) || K.label; setSolo(solo); changed(); renderStack(); } }),
      ...K.fields.map((f) => field(it, f)),
      h('div', { class: 'tools' },
        h('button', { title: 'Nach oben', 'aria-label': 'Nach oben', disabled: !canMove(it, -1), onclick: () => move(it, -1) }, '↑'), h('button', { title: 'Nach unten', 'aria-label': 'Nach unten', disabled: !canMove(it, 1), onclick: () => move(it, 1) }, '↓'),
        h('button', { onclick: () => structural(() => { const c = clone(it); c.id = uid(); c.name = nextName(D.items, it.kind); D.items.splice(D.items.indexOf(it) + 1, 0, c); sel = c.id; }) }, 'Kopieren'),
        h('button', { onclick: () => remove(it) }, 'Löschen'))));
    card.append(m); return card;
  });
  const opt = (k: string) => h('button', { onclick: () => add(k) }, icon(k), h('b', {}, KINDS[k].label), h('span', {}, KINDS[k].about));
  const show = (m: typeof menu) => { menu = m; renderStack(); (m ? $('menu-back') : $('add-prim')).focus({ preventScroll: true }); };
  listTop = scroll;
  if (menu) { // Auswahl ersetzt den Stapel, der Pfeil führt ohne neuen Eintrag zurück
    right.replaceChildren(h('div', { class: 'head' }, h('h2', {}, menu === 'op' ? 'Operation hinzufügen' : 'Primitiv hinzufügen'),
      h('button', { class: 'quiet back', id: 'menu-back', title: 'Zurück zum Stapel', 'aria-label': 'Zurück zum Stapel', onclick: () => show('') }, icon('back'))),
      h('div', { class: 'menu' }, ...Object.keys(KINDS).filter((k) => KINDS[k].op === (menu === 'op')).map(opt)));
    return;
  }
  right.replaceChildren(h('div', { class: 'head' }, h('h2', {}, 'Stapel')),
    h('div', { id: 'list' }, ...(cards.length ? cards : [h('p', { class: 'empty' }, 'Noch leer. Füge unten ein Primitiv hinzu, zum Beispiel eine Formelfläche.')])),
    h('div', { class: 'add' }, h('button', { class: 'quiet', id: 'add-prim', onclick: () => show('prim') }, '+ Primitiv'), h('button', { class: 'quiet', id: 'add-op', onclick: () => show('op') }, '+ Operation')));
  $('list').scrollTop = scroll; if (focus) document.getElementById(focus)?.focus({ preventScroll: true }); messages();
}
function messages() {
  for (const c of right.querySelectorAll<HTMLElement>('.item')) {
    const id = c.dataset.id!, e = last?.errors[id] ?? '', m = c.querySelector('.msg')!; c.classList.toggle('bad', !!e);
    m.className = e ? 'err msg' : 'hint msg'; m.textContent = e || last?.notes[id] || '';
  }
}

// ---------- Leiste links: Entwurf ----------
function renderLeft() {
  const size = (i: number) => h('label', {}, 'XYZ'[i], numInput(D.size[i], (v) => { D.size[i] = Math.min(v, 2000); viewer.setSize(D.size); viewer.look('frei'); changed(); renderLeft(); }, { min: 1, label: `Größe ${'XYZ'[i]} in mm`, id: 'size-' + i }));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => { try { open(parseDesign(JSON.parse(await file.files![0].text()))); } catch (e) { toast(e instanceof SyntaxError ? 'Das ist keine WaveFront-Datei.' : (e as Error).message); } file.value = ''; } });
  const group = (label: string, opts: [string, string][]) => h('optgroup', { label }, ...opts.map(([value, l]) => h('option', { value }, l)));
  const names = savedNames(), ex = h('select', { id: 'example', 'aria-label': 'Entwurf öffnen' }, h('option', { value: '' }, 'Entwurf öffnen'), h('option', { value: 'neu' }, 'Leerer Entwurf'),
    names.length ? group('Lokal gespeichert', names.map((n) => ['s:' + n, n])) : h('optgroup', { label: 'Lokal gespeichert' }, h('option', { disabled: true }, 'Noch nichts gespeichert')),
    ...EXAMPLE_GROUPS.map(([g, list]) => group('Beispiele: ' + g, Object.keys(list).map((n) => [String(EXAMPLES.findIndex((e) => e.name === n)), n]))));
  const about = EXAMPLE_GROUPS.map(([, l]) => l).find((l) => Object.hasOwn(l, D.name))?.[D.name];
  ex.onchange = () => {
    const v = ex.value;
    try { open(v === 'neu' ? { version: 1, name: 'Neuer Entwurf', size: [150, 150, 20], res: 1, items: [] } : v.startsWith('s:') ? openSaved(v.slice(2)) : clone(EXAMPLES[+v]), v.startsWith('s:') ? v.slice(2) : ''); }
    catch (e) { toast((e as Error).message); ex.value = ''; }
  };
  const res = pick('res', [['2', 'Grob, 2 mm'], ['1.2', 'Mittel, 1.2 mm'], ['1', 'Normal, 1 mm'], ['0.6', 'Fein, 0.6 mm'], ['0.4', 'Sehr fein, 0.4 mm'], ...([2, 1.2, 1, 0.6, 0.4].includes(D.res) ? [] : [[String(D.res), `${D.res} mm`] as [string, string]])], String(D.res), (v) => { D.res = +v; changed(); });
  left.replaceChildren(h('div', { class: 'body' }, h('h1', {}, 'WaveFront'),
    h('input', { id: 'dname', value: D.name, 'aria-label': 'Name des Entwurfs', onchange: (e: Event) => { D.name = (e.target as HTMLInputElement).value.slice(0, 80); changed(); } }), h('div', { style: '' }, h('div', { class: 'stackd' }, ex), h('p', { class: 'hint', id: 'about' }, about && !savedAs ? 'Zeigt: ' + about : '')),
    h('h2', {}, 'Größe in mm'), h('div', { class: 'sizes' }, size(0), size(1), size(2)),
    h('div', { class: 'stackd' }, h('label', { for: 'res' }, 'Auflösung'), res),
    h('h2', {}, 'Ergebnis'), h('dl', { id: 'info' }), h('p', { class: 'hint', id: 'partnote' }),
    millPanel(),
    h('button', { class: 'main', id: 'stl', onclick: exportSTL }, 'STL exportieren'),
    h('div', { class: 'pair' }, h('button', { class: 'quiet', id: 'save', onclick: saveHere }, 'Speichern'), h('button', { class: 'quiet', id: 'share', onclick: share }, 'Teilen')),
    savedAs && savedAs === D.name ? h('button', { class: 'quiet wide', id: 'unsave', onclick: () => twice($('unsave') as HTMLButtonElement, 'Wirklich löschen?', () => { deleteLocal(savedAs); toast(`„${savedAs}“ ist nicht mehr gespeichert. Der Entwurf bleibt geöffnet.`); savedAs = ''; renderLeft(); }) }, 'Gespeicherten Stand löschen') : null,
    h('div', { class: 'pair' }, h('button', { class: 'quiet', id: 'json', onclick: () => save(new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' }), fileName('json')) }, 'JSON-Export'), h('button', { class: 'quiet', onclick: () => file.click() }, 'JSON-Import')),
    h('div', { class: 'pair' }, h('button', { class: 'quiet', id: 'undo', onclick: () => step(undo, redo) }, 'Zurück'), h('button', { class: 'quiet', id: 'redo', onclick: () => step(redo, undo) }, 'Vor')), file));
  syncUndo(); info();
}
function millPanel() {
  const m = D.mill ?? MILL, set = (q: Partial<typeof MILL>) => { D.mill = { ...m, ...q }; changed(); renderLeft(); };
  const check = (id: string, l: string, v: boolean, on: (v: boolean) => void) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id, checked: v, onchange: (e: Event) => on((e.target as HTMLInputElement).checked) }), l);
  const tool = (l: string, on: 'flatOn' | 'ballOn', d: 'flat' | 'ball') => h('div', { class: 'tool' }, check('mill-' + on, l, m[on], (v) => set({ [on]: v })), h('span', { class: 'num' }, 'Ø', numInput(m[d], (v) => set({ [d]: Math.min(v, 100) }), { min: 0.2, step: 0.5, label: `${l} Durchmesser in mm`, id: 'mill-' + d })));
  return h('div', {}, h('h2', {}, 'Fräsen'), check('mill-on', 'Erreichbarkeit prüfen', m.on, (v) => set({ on: v })),
    ...(m.on ? [h('div', { class: 'stackd' }, pick('mill-side', [['1', 'Nur von oben'], ['2', 'Von oben und unten']], m.flip ? '2' : '1', (v) => set({ flip: v === '2' }))),
      tool('Zylinderfräser', 'flatOn', 'flat'), tool('Kugelfräser', 'ballOn', 'ball'),
      h('div', { class: 'tool' }, h('span', { class: 'hint' }, 'Erlaubter Rest'), h('span', { class: 'num' }, numInput(m.tol, (v) => set({ tol: Math.min(v, 5) }), { min: 0.05, step: 0.1, label: 'Erlaubter Rest in mm', id: 'mill-tol' }), 'mm')),
      h('div', { class: 'key', id: 'millkey' }), h('p', { class: 'hint', id: 'millnote' })] : []));
}
const pct = (v: number) => (v > 0 && v < 0.001 ? '< 0,1' : de(v * 100)) + ' %';
function info() {
  const el = $('info'); if (!el) return;
  const r = last, b = r?.bounds, rows: [string, string][] = [
    ['Maße', b ? [0, 1, 2].map((i) => de(b.max[i] - b.min[i])).join(' × ') : 'leer'], ['Volumen', r ? de(r.volume / 1000) + ' cm³' : ''], ['Dreiecke', r ? de(r.tris, 0) : ''], ['Einzelteile', r ? de(r.parts, 0) : '']];
  el.replaceChildren(...rows.flatMap(([a, c]) => [h('dt', {}, a), h('dd', {}, c)])); el.style.opacity = busy ? '.5' : '1';
  $('partnote').textContent = r && r.parts > 1 ? 'Das Modell besteht aus losen Teilen, die nicht verbunden sind.' : '';
  const k = $('millkey'), q = r?.mill;
  if (k) {
    k.style.opacity = busy ? '.5' : '1';
    k.replaceChildren(...(q ? ([['--narrow', 'Zu eng für den Fräser', q.narrow], ['--hidden', 'Verdeckt (Hinterschnitt)', q.hidden]] as const).flatMap(([c, l, v]) => { const i = h('i'); i.style.background = `var(${c})`; return [i, h('span', {}, l), h('b', {}, pct(v))]; }) : []));
    const m = D.mill!;
    $('millnote').textContent = solo ? 'Die Fräsprüfung pausiert, solange nur ein Objekt sichtbar ist.' : !m.flatOn && !m.ballOn ? 'Bitte mindestens einen Fräser wählen.' : q ? `Der Fräser muss ${de(q.depth)} mm tief reichen${m.flip ? ', beim Wenden je Seite weniger' : ''}. Unter dem Teil ist eine Opferplatte angenommen. Schaft und Spannfutter sind nicht berücksichtigt.` : '';
  }
  ($('stl') as HTMLButtonElement).disabled = !r?.mesh;
}
/** Führt etwas erst beim zweiten Klick aus. */
function twice(b: HTMLButtonElement, ask: string, act: () => void) {
  if (b.dataset.sure) { act(); return; }
  const old = b.textContent; b.dataset.sure = '1'; b.textContent = ask;
  setTimeout(() => { delete b.dataset.sure; b.textContent = old; }, 4000);
}
function saveHere() {
  D.name = D.name.trim() || 'Entwurf';
  const act = () => {
    try { saveLocal(D); savedAs = D.name; renderLeft(); toast(`„${D.name}“ ist in diesem Browser gespeichert.`); }
    catch { toast('Der Browser lässt das Speichern nicht zu oder der Platz ist voll. Nimm stattdessen den JSON-Export.'); }
  };
  if (isSaved(D.name) && savedAs !== D.name) twice($('save') as HTMLButtonElement, 'Überschreiben?', act); else act();
}
async function share() {
  commit(); const cfg = encodeCfg(D), hosted = !!(window as any).claude?.use;
  // claude.ai reicht #cfg nicht an die Seite durch, deshalb gibt es dort nur den Code zum Einfügen
  const shown = !hosted && setHash(cfg);
  try {
    await navigator.clipboard.writeText(hosted ? cfg : location.href.split('#')[0] + cfg);
    toast(hosted ? 'Code kopiert. In WaveFront mit Strg+V oder Cmd+V einfügen, dann öffnet sich der Entwurf.' : location.protocol === 'file:' ? 'Link kopiert. Er funktioniert nur dort, wo diese Datei am selben Ort liegt.' : 'Link kopiert.');
  } catch { toast(shown ? 'Kopieren war nicht möglich. Der Link steht in der Adresszeile.' : 'Kopieren war nicht möglich. Nimm stattdessen den JSON-Export.'); }
}
function openCfg(text: string) { try { const d = decodeCfg(text); if (d) { const h = location.hash; open(d); if (h.startsWith('#cfg=')) setHash(h); } return !!d; } catch (e) { toast((e as Error).message); return true; } }
const fileName = (ext: string) => `${D.name.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'entwurf'}.${ext}`;
async function save(data: Blob, filename: string) {
  const claude = (window as any).claude;
  if (claude?.use) { // als Seite in claude.ai laufen Downloads über deren Schnittstelle
    const d = await claude.use('downloads').catch(() => null);
    if (!d) { toast('Speichern ist in dieser Ansicht nicht möglich.'); return; }
    try { await d.save({ filename, data }); } catch { toast('Die Datei wurde nicht gespeichert.'); }
    return;
  }
  const a = h('a', { href: URL.createObjectURL(data), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function exportSTL() {
  const b = $('stl') as HTMLButtonElement; b.disabled = true; b.textContent = 'Wird berechnet …'; work(true);
  try { // immer der aktuelle Stand, auch wenn die Ansicht noch rechnet
    const r = await ask({ design: { ...clone(D), mill: undefined } });
    if (!r.mesh) toast('Das Modell ist leer.');
    else if (Object.keys(r.errors).length) toast('Bitte zuerst die rot markierten Bausteine korrigieren.');
    else await save(new Blob([toSTL(r.mesh)], { type: 'model/stl' }), fileName('stl'));
  } catch (e) { toast('Export fehlgeschlagen: ' + (e as Error).message); }
  finally { work(false); b.disabled = false; b.textContent = 'STL exportieren'; }
}
function render() { renderLeft(); renderStack(); }

// ---------- Start ----------
const narrow = matchMedia('(max-width:860px)');
const viewer = new Viewer($('view'), () => (narrow.matches ? { l: 0, r: 0, t: 50, b: document.querySelector('.panel.show') ? innerHeight * 0.52 + 60 : 60 } : { l: 262, r: 340, t: 0, b: 40 }));
$('bar').append(...([['frei', '3D'], ['oben', 'Oben'], ['vorne', 'Vorne'], ['seite', 'Seite']] as const).map(([v, l]) => h('button', { onclick: () => viewer.look(v) }, l)));
for (const b of $('tabs').querySelectorAll('button')) b.addEventListener('click', () => {
  const on = !$(b.dataset.tab!).classList.contains('show');
  for (const c of $('tabs').querySelectorAll('button')) { const s = on && c === b; $(c.dataset.tab!).classList.toggle('show', s); c.setAttribute('aria-pressed', String(s)); }
  viewer.resize(); viewer.look('frei');
});
addEventListener('keydown', (e) => {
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
  try { d = parseDesign(snap?.D ?? JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { /* erster Besuch */ }
  if (d) { D = d; sel = snap?.sel ?? ''; }
  base = JSON.stringify(D); viewer.setSize(D.size); render(); viewer.resize(); viewer.look('frei');
  if (!openCfg(location.hash) || !running) compute(); // der bisherige Entwurf bleibt über „Zurück“ erreichbar
}
hot?.snapshot?.(() => ({ D, sel }));
hot?.ready ? hot.ready(start) : start(hot?.data);
