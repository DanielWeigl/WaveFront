/** Datenmodell: Bausteine, ihre Eingabefelder und mitgelieferte Entwürfe. */
export type Axis = 'x' | 'y' | 'z';
export interface FParam { value: number; min: number; max: number }
export type Params = Record<string, any>;
export interface Item { id: string; kind: string; name: string; hidden?: boolean; p: Params }
export interface Design { version: 1; name: string; size: [number, number, number]; res: number; items: Item[]; mill?: Mill }
/** Einstellungen der Fräsprüfung, Durchmesser und Toleranz in mm */
export interface Mill { on: boolean; flip: boolean; flatOn: boolean; flat: number; ballOn: boolean; ball: number; tol: number }
export const MILL: Mill = { on: false, flip: false, flatOn: true, flat: 6, ballOn: true, ball: 6, tol: 0.3 };

interface Base { key: string; label: string; show?: (p: Params) => boolean; hint?: string }
export type Field = Base & (
  | { type: 'num'; min: number; max: number; step: number; unit?: string }
  | { type: 'axis' } | { type: 'bool' } | { type: 'ref' }
 | { type: 'select'; options: [string, string][] }
  | { type: 'formula'; vars: 'xy' | 'xyz'; presets: Preset[] }
);
export interface Preset { id: string; label: string; f: string; params: Record<string, FParam> }
export interface Kind { label: string; op: boolean; about: string; fields: Field[]; make: (size: Design['size']) => Params }

const P = (value: number, min: number, max: number): FParam => ({ value, min, max });

export const SURFACES: Preset[] = [
  { id: 'sinus', label: 'Sinuswelle', f: 'höhe + amplitude*sin(tau*x/länge)', params: { höhe: P(12, 0, 40), amplitude: P(5, 0, 20), länge: P(30, 4, 120) } },
  { id: 'kreuz', label: 'Kreuzwelle', f: 'höhe + amplitude*sin(tau*x/länge_x)*sin(tau*y/länge_y)', params: { höhe: P(12, 0, 40), amplitude: P(6, 0, 20), länge_x: P(40, 4, 120), länge_y: P(40, 4, 120) } },
  { id: 'fluss', label: 'Geschwungene Wellen', f: 'höhe + amplitude*sin(tau*(x + schwung*sin(tau*y/länge_y))/länge)', params: { höhe: P(12, 0, 40), amplitude: P(5, 0, 20), länge: P(20, 4, 120), schwung: P(10, 0, 40), länge_y: P(90, 10, 300) } },
  { id: 'ring', label: 'Ringwelle', f: 'höhe + amplitude*cos(tau*r/länge)*exp(-dämpfung*r/100)', params: { höhe: P(12, 0, 40), amplitude: P(7, 0, 20), länge: P(22, 4, 120), dämpfung: P(1, 0, 5) } },
  { id: 'interferenz', label: 'Interferenz', f: 'höhe + amplitude*(sin(tau*hypot(x-abstand, y)/länge) + sin(tau*hypot(x+abstand, y)/länge))/2', params: { höhe: P(12, 0, 40), amplitude: P(7, 0, 20), abstand: P(35, 0, 120), länge: P(16, 4, 80) } },
  { id: 'spirale', label: 'Spirale', f: 'höhe + amplitude*sin(arme*phi + tau*r/länge)*smoothstep(0, 15, r)', params: { höhe: P(12, 0, 40), amplitude: P(5, 0, 20), arme: P(3, 0, 12), länge: P(30, 4, 120) } },
  { id: 'noppen', label: 'Sechseck-Noppen', f: 'höhe + amplitude*(cos(tau*x/länge) + cos(tau*(x/2+0.866*y)/länge) + cos(tau*(x/2-0.866*y)/länge))/3', params: { höhe: P(10, 0, 40), amplitude: P(8, 0, 20), länge: P(22, 4, 120) } },
  { id: 'rippen', label: 'Spitze Rippen', f: 'höhe + amplitude*tri(tau*x/länge)', params: { höhe: P(12, 0, 40), amplitude: P(5, 0, 20), länge: P(16, 4, 120) } },
  { id: 'duenen', label: 'Dünen (Rauschen)', f: 'höhe + amplitude*noise(x/größe, y/(größe*streckung), variante)', params: { höhe: P(12, 0, 40), amplitude: P(8, 0, 20), größe: P(18, 3, 100), streckung: P(2, 0.2, 6), variante: P(1, 0, 20) } },
];
const gy = (f: string) => f.replace(/\b([xyz])\b/g, '(tau*$1/zelle)');
export const VOLUMES: Preset[] = [
  { id: 'gyroid', label: 'Gyroid', f: `wand - abs(${gy('sin(x)*cos(y) + sin(y)*cos(z) + sin(z)*cos(x)')})`, params: { wand: P(0.4, 0.05, 1.4), zelle: P(30, 8, 100) } },
  { id: 'schwarz', label: 'Schwarz P', f: `wand - abs(${gy('cos(x) + cos(y) + cos(z)')})`, params: { wand: P(0.5, 0.05, 2), zelle: P(30, 8, 100) } },
  { id: 'diamant', label: 'Diamant', f: `wand - abs(${gy('sin(x)*sin(y)*sin(z) + sin(x)*cos(y)*cos(z) + cos(x)*sin(y)*cos(z) + cos(x)*cos(y)*sin(z)')})`, params: { wand: P(0.4, 0.05, 1.2), zelle: P(36, 8, 100) } },
  { id: 'blasen', label: 'Blasen (Rauschen)', f: 'noise(x/größe, y/größe, z/größe + variante) - schwelle', params: { größe: P(12, 3, 60), schwelle: P(0, -0.8, 0.8), variante: P(1, 0, 20) } },
];
export const WARPS: Preset[] = [
  { id: 'schlangen', label: 'Schlangenlinie', f: 'amplitude*sin(tau*y/länge)', params: { amplitude: P(6, -30, 30), länge: P(60, 5, 300) } },
  { id: 'kippen', label: 'Kippende Kämme', f: 'stärke*(max(z - ab, 0)/10)^2', params: { stärke: P(8, -40, 40), ab: P(4, 0, 50) } },
  { id: 'scheren', label: 'Schräg stellen', f: 'neigung*z', params: { neigung: P(0.5, -2, 2) } },
  { id: 'unruhe', label: 'Unruhe (Rauschen)', f: 'stärke*noise(x/größe, y/größe, z/größe)', params: { stärke: P(5, 0, 30), größe: P(20, 3, 100) } },
];
const fromPreset = (q: Preset) => ({ preset: q.id, f: q.f, params: structuredClone(q.params) });

const num = (key: string, label: string, min: number, max: number, step = 0.5, unit = 'mm', show?: Base['show']): Field => ({ type: 'num', key, label, min, max, step, unit, show });
const axis = (label = 'Achse', key = 'axis'): Field => ({ type: 'axis', key, label });
const ref = (key = 'a', label = 'Objekt'): Field => ({ type: 'ref', key, label });
const pos: Field[] = [num('px', 'Position X', -200, 200), num('py', 'Position Y', -200, 200), num('pz', 'Position Z', -50, 200)];

export const KINDS: Record<string, Kind> = {
  surface: {
    label: 'Formelfläche', op: false, about: 'Höhe aus einer Formel in x und y',
    fields: [
      { type: 'formula', key: 'formula', label: 'z =', vars: 'xy', presets: SURFACES },
      { type: 'select', key: 'mode', label: 'Körper', options: [['solid', 'Gefüllt bis zum Boden'], ['sheet', 'Schale mit Wandstärke']] },
      num('thick', 'Wandstärke', 0.4, 30, 0.1, 'mm', (p) => p.mode === 'sheet'),
      { ...axis('Höhe zeigt in'), hint: 'x und y der Formel liegen auf den beiden anderen Achsen.' } as Field,
      num('margin', 'Überstand', 0, 60, 1),
    ],
    make: () => ({ formula: fromPreset(SURFACES[0]), mode: 'solid', thick: 3, axis: 'z', margin: 0 }),
  },
  extrude: {
    label: 'Extrusion', op: false, about: 'Querschnitt, in die Länge gezogen',
    fields: [
      { type: 'select', key: 'shape', label: 'Querschnitt', options: [['circle', 'Kreis'], ['rect', 'Rechteck'], ['tri', 'Dreieck'], ['poly', 'Vieleck'], ['star', 'Stern'], ['ring', 'Ring']] },
      axis('Richtung'),
      num('w', 'Breite', 0.5, 200), num('h', 'Höhe', 0.5, 200),
      num('n', 'Ecken', 3, 16, 1, '', (p) => p.shape === 'poly' || p.shape === 'star'),
      num('inner', 'Innen', 5, 95, 1, '%', (p) => p.shape === 'star' || p.shape === 'ring'),
      { type: 'bool', key: 'full', label: 'Durch die ganze Größe' },
      num('len', 'Länge', 0.5, 300, 0.5, 'mm', (p) => !p.full),
      num('rot', 'Querschnitt drehen', -180, 180, 1, '°'),
      num('twist', 'Verdrillung', -720, 720, 5, '°'),
      num('taper', 'Verjüngung', 0, 200, 1, '%'),
      ...pos,
    ],
    make: (s) => ({ shape: 'circle', axis: 'y', w: 10, h: 10, n: 6, inner: 50, full: true, len: 40, rot: 0, twist: 0, taper: 100, px: 0, py: 0, pz: s[2] / 2 }),
  },
  ellipsoid: {
    label: 'Kugel', op: false, about: 'Kugel oder Ellipsoid',
    fields: [num('w', 'Größe X', 0.5, 200), num('d', 'Größe Y', 0.5, 200), num('h', 'Größe Z', 0.5, 200), ...pos],
    make: (s) => ({ w: 20, d: 20, h: 20, px: 0, py: 0, pz: s[2] / 2 }),
  },
  volume: {
    label: 'Volumenformel', op: false, about: 'Gitter und Hohlräume aus x, y und z',
    fields: [{ type: 'formula', key: 'formula', label: 'Material, wo > 0', vars: 'xyz', presets: VOLUMES }],
    make: () => ({ formula: fromPreset(VOLUMES[0]) }),
  },
  weave: {
    label: 'Geflecht', op: false, about: 'Gekreuzte Bänder als Fläche oder als Zopf',
    fields: [
      { type: 'select', key: 'pattern', label: 'Muster', options: [['grid', 'Fläche'], ['braid', 'Zopf (keltisch)']] },
      { type: 'select', key: 'dir', label: 'Verlauf', options: [['y', 'Entlang Y'], ['x', 'Entlang X']], show: (p) => p.pattern === 'braid' },
      num('n', 'Stränge', 2, 9, 1, '', (p) => p.pattern === 'braid'),
      num('bw', 'Zopfbreite', 5, 200, 0.5, 'mm', (p) => p.pattern === 'braid'),
      num('len', 'Länge je Umlauf', 10, 400, 1, 'mm', (p) => p.pattern === 'braid'),
      num('straight', 'Gerade Kreuzungen', 0, 100, 1, '%', (p) => p.pattern === 'braid'),
      num('w', 'Bandbreite', 1, 100), num('dist', 'Bandabstand', 2, 120, 0.5, 'mm', (p) => p.pattern !== 'braid'), num('t', 'Banddicke', 0.5, 40),
      num('lift', 'Auf und ab', 0, 40, 0.1), num('dome', 'Wölbung', 0, 20, 0.1),
      num('er', 'Kantenrundung oben', 0, 20, 0.1),
      num('groove', 'Rille, Tiefe', 0, 10, 0.1), num('gw', 'Rille, Breite', 0.5, 40, 0.1, 'mm', (p) => p.groove > 0),
      num('gp', 'Rille, Position', -1, 1, 0.05, '', (p) => p.groove > 0),
      { type: 'bool', key: 'fill', label: 'Bis zum Boden füllen' },
      num('angle', 'Winkel', -90, 90, 1, '°', (p) => p.pattern !== 'braid'), num('pz', 'Position Z', -50, 200),
    ],
    make: (s) => ({
      pattern: 'grid', dir: s[0] > s[1] ? 'x' : 'y', n: 4, bw: Math.round(Math.min(s[0], s[1]) * 0.8), len: Math.round(Math.min(s[0], s[1]) * 1.2), straight: 0,
      w: 15, dist: 18, t: 6, lift: 2.8, dome: 0, er: 0, groove: 0, gw: 3, gp: 0, fill: false, angle: 45, pz: s[2] / 2,
    }),
  },
  frame: {
    label: 'Rahmen', op: false, about: 'Fasst den Stapel darüber ein',
    fields: [
      num('thick', 'Rahmendicke', 1, 60),
      { type: 'bool', key: 'full', label: 'Volle Höhe' }, num('h', 'Rahmenhöhe', 1, 100, 0.5, 'mm', (p) => !p.full),
      num('ro', 'Eckrundung außen', 0, 80), num('ri', 'Eckrundung innen', 0, 80),
      num('eo', 'Kantenrundung außen', 0, 20, 0.1), num('ei', 'Kantenrundung innen', 0, 20, 0.1),
      { type: 'select', key: 'edges', label: 'Kanten runden', options: [['top', 'Nur oben'], ['both', 'Oben und unten']] },
      { type: 'bool', key: 'trim', label: 'Stapel darüber am Rahmen abschneiden' },
    ],
    make: (s) => ({ full: true, h: Math.round(s[2] / 2), thick: 10, ro: 8, ri: 4, eo: 2, ei: 2, edges: 'top', trim: true }),
  },
  boolean: {
    label: 'Boolean', op: true, about: 'Zwei Objekte verbinden oder schneiden',
    fields: [
      { type: 'select', key: 'mode', label: 'Art', options: [['subtract', 'A minus B'], ['union', 'A und B verbinden'], ['intersect', 'Nur die Schnittmenge']] },
      ref('a', 'Objekt A'), ref('b', 'Objekt B'),
    ],
    make: () => ({ mode: 'subtract', a: '', b: '' }),
  },
  repeat: {
    label: 'Wiederholung', op: true, about: 'Kopien entlang einer Achse',
    fields: [
      ref(), axis(), num('dist', 'Abstand', 0.5, 200),
      { type: 'bool', key: 'fill', label: 'Ganze Größe füllen' },
      num('count', 'Anzahl', 1, 100, 1, '', (p) => !p.fill),
      num('shift', 'Jede zweite versetzen', -100, 100, 0.5),
      { ...axis('Versatz in', 'shiftAxis'), show: (p) => p.shift !== 0 } as Field,
      num('rot', 'Drehung je Kopie', -90, 90, 1, '°'),
      num('scale', 'Größe je Kopie', 50, 150, 1, '%', (p) => !p.fill),
    ],
    make: () => ({ a: '', axis: 'x', dist: 20, fill: true, count: 5, shift: 0, shiftAxis: 'y', rot: 0, scale: 100 }),
  },
  circular: {
    label: 'Kreismuster', op: true, about: 'Kopien rund um eine Achse',
    fields: [ref(), axis('Um Achse'), num('count', 'Anzahl', 1, 120, 1, ''), num('angle', 'Gesamtwinkel', 10, 360, 5, '°')],
    make: () => ({ a: '', axis: 'z', count: 8, angle: 360 }),
  },
  transform: {
    label: 'Bewegen', op: true, about: 'Verschieben, drehen, skalieren',
    fields: [
      ref(), num('dx', 'Verschieben X', -200, 200), num('dy', 'Verschieben Y', -200, 200), num('dz', 'Verschieben Z', -200, 200),
      num('rx', 'Drehen um X', -180, 180, 1, '°'), num('ry', 'Drehen um Y', -180, 180, 1, '°'), num('rz', 'Drehen um Z', -180, 180, 1, '°'),
      num('s', 'Größe', 5, 400, 1, '%'),
    ],
    make: () => ({ a: '', dx: 0, dy: 0, dz: 0, rx: 0, ry: 0, rz: 0, s: 100 }),
  },
  mirror: {
    label: 'Spiegeln', op: true, about: 'An der Mitte spiegeln',
    fields: [ref(), axis('Entlang'), { type: 'bool', key: 'keep', label: 'Original behalten' }],
    make: () => ({ a: '', axis: 'x', keep: true }),
  },
  warp: {
    label: 'Verformen', op: true, about: 'Per Formel verschieben, auch zu Überhängen',
    fields: [ref(), axis('Verschieben in'), { type: 'formula', key: 'formula', label: 'um', vars: 'xyz', presets: WARPS }],
    make: () => ({ a: '', axis: 'x', formula: fromPreset(WARPS[0]) }),
  },
  twist: {
    label: 'Verdrehen', op: true, about: 'Um eine Achse verwinden',
    fields: [ref(), axis('Um Achse'), num('angle', 'Winkel auf 100 mm', -720, 720, 5, '°')],
    make: () => ({ a: '', axis: 'y', angle: 90 }),
  },
  invert: {
    label: 'Negativ', op: true, about: 'Voller Block minus Objekt, etwa für Gussformen',
    fields: [ref()], make: () => ({ a: '' }),
  },
};

export const uid = () => Math.random().toString(36).slice(2, 9);
export const refsOf = (it: Item): string[] => KINDS[it.kind].fields.filter((f) => f.type === 'ref').map((f) => it.p[f.key]).filter(Boolean);
/** Objekte, die eine sichtbare Operation weiterverarbeitet und die daher nicht mehr einzeln im Modell stehen. */
export function consumed(items: Item[]): Map<string, Item> {
  const m = new Map<string, Item>();
  for (const it of items) if (!it.hidden) for (const r of refsOf(it)) if (!m.has(r)) m.set(r, it);
  return m;
}
export function nextName(items: Item[], kind: string) {
  let n = 1;
  const used = new Set(items.map((i) => i.name));
  while (used.has(`${KINDS[kind].label} ${n}`)) n++;
  return `${KINDS[kind].label} ${n}`;
}

type Raw = [id: string, kind: string, name: string, p: Params];
const design = (name: string, size: Design['size'], res: number, raw: Raw[]): Design => ({
  version: 1, name, size, res,
  items: raw.map(([id, kind, n, p]) => ({ id, kind, name: n, p: { ...KINDS[kind].make(size), ...p } })),
});
const F = (list: Preset[], id: string, over: Record<string, number> = {}) => {
  const q = fromPreset(list.find((x) => x.id === id)!);
  for (const k in over) q.params[k].value = over[k];
  return q;
};
export const EXAMPLES: Design[] = [
  design('Geflecht', [150, 200, 16], 1, [
    ['a', 'weave', 'Geflecht', { w: 17, dist: 22, t: 8, lift: 3.4, dome: 0.5 }],
  ]),
  design('Kippende Wellen', [160, 100, 30], 1, [
    ['a', 'surface', 'Wellen', { margin: 25, formula: F(SURFACES, 'fluss', { höhe: 13, amplitude: 9, länge: 32, schwung: 7, länge_y: 100 }) }],
    ['b', 'warp', 'Kämme kippen', { a: 'a', axis: 'x', formula: F(WARPS, 'kippen', { stärke: 5, ab: 4 }) }],
  ]),
  design('Durchbrochene Platte', [140, 100, 16], 1, [
    ['a', 'surface', 'Platte', { formula: F(SURFACES, 'kreuz', { höhe: 11, amplitude: 4, länge_x: 70, länge_y: 100 }) }],
    ['b', 'extrude', 'Sechskant', { shape: 'poly', n: 6, axis: 'z', w: 12, h: 12, pz: 8, rot: 30, twist: 30 }],
    ['c', 'repeat', 'Reihe', { a: 'b', axis: 'x', dist: 15 }],
    ['d', 'repeat', 'Versetzte Reihen', { a: 'c', axis: 'y', dist: 13, shift: 7.5, shiftAxis: 'x' }],
    ['e', 'boolean', 'Löcher', { mode: 'subtract', a: 'a', b: 'd' }],
  ]),
  design('Gyroid auf Grundplatte', [120, 80, 24], 1.2, [
    ['a', 'volume', 'Gitter', { formula: F(VOLUMES, 'gyroid', { zelle: 26, wand: 0.45 }) }],
    ['b', 'extrude', 'Grundplatte', { shape: 'rect', axis: 'x', w: 200, h: 6, pz: 0 }],
  ]),
  design('Geschwungene Lamellen', [160, 100, 30], 1.2, [
    ['a', 'extrude', 'Lamelle', { shape: 'rect', axis: 'y', w: 3.5, h: 60, pz: 0 }],
    ['b', 'repeat', 'Lamellen', { a: 'a', axis: 'x', dist: 8 }],
    ['c', 'warp', 'Schwung', { a: 'b', axis: 'x', formula: F(WARPS, 'schlangen', { amplitude: 8, länge: 80 }) }],
    ['d', 'surface', 'Hüllform', { formula: F(SURFACES, 'kreuz', { höhe: 18, amplitude: 11, länge_x: 130, länge_y: 160 }) }],
    ['e', 'boolean', 'Oben formen', { mode: 'intersect', a: 'c', b: 'd' }],
    ['f', 'extrude', 'Grundplatte', { shape: 'rect', axis: 'x', w: 200, h: 8, pz: 0 }],
  ]),
  design('Interferenz', [150, 150, 20], 1, [
    ['a', 'surface', 'Wellenfeld', { formula: F(SURFACES, 'interferenz', { höhe: 11, amplitude: 7 }) }],
  ]),
  design('Geflecht im Rahmen', [150, 200, 18], 1, [
    ['a', 'weave', 'Geflecht', { w: 17, dist: 22, t: 8, lift: 3.4, dome: 0.5, pz: 8 }],
    ['b', 'frame', 'Rahmen', { thick: 12, ro: 14, ri: 5, eo: 4, ei: 2 }],
  ]),
  design('Keltischer Knoten', [90, 260, 18], 1, [
    ['a', 'extrude', 'Grundplatte', { shape: 'rect', axis: 'y', w: 200, h: 8, pz: 0 }],
    ['b', 'extrude', 'Leiste', { shape: 'rect', axis: 'y', w: 12, h: 30, px: -45, pz: 0 }],
    ['c', 'mirror', 'Leisten', { a: 'b', axis: 'x', keep: true }],
    ['d', 'weave', 'Zopf', { pattern: 'braid', dir: 'y', n: 3, bw: 74, len: 102, straight: 0, w: 14, t: 6, lift: 2.8, dome: 0.4, groove: 1.4, gw: 2.4, fill: true, pz: 12 }],
  ]),
  design('Dünen im flachen Rahmen', [180, 120, 24], 1, [
    ['a', 'surface', 'Dünen', { formula: F(SURFACES, 'duenen', { höhe: 13, amplitude: 9, größe: 20, streckung: 2.5 }) }],
    ['b', 'frame', 'Rahmen', { full: false, h: 12, thick: 9, ro: 10, ri: 6, eo: 4, ei: 0 }],
  ]),
  design('Wellenschale', [140, 140, 30], 1, [
    ['a', 'surface', 'Schale', { mode: 'sheet', thick: 2.4, formula: F(SURFACES, 'kreuz', { höhe: 15, amplitude: 12, länge_x: 70, länge_y: 70 }) }],
  ]),
  design('Eigene Formel', [150, 100, 20], 1, [
    ['a', 'surface', 'Scharfe Grate', { formula: { preset: '', f: 'höhe + hub*abs(sin(pi*(x + bogen*sin(tau*y/sy))/weite))^schärfe', params: { höhe: P(5, 0, 20), hub: P(12, 0, 20), bogen: P(14, -40, 40), weite: P(25, 5, 80), schärfe: P(0.7, 0.2, 6) } } }],
  ]),
  design('Spiral-Untersetzer', [110, 110, 12], 1, [
    ['a', 'surface', 'Spirale', { formula: F(SURFACES, 'spirale', { höhe: 7, amplitude: 2, arme: 5, länge: 32 }) }],
    ['b', 'extrude', 'Scheibe', { shape: 'circle', axis: 'z', w: 100, h: 100, pz: 6 }],
    ['c', 'boolean', 'Rund schneiden', { mode: 'intersect', a: 'a', b: 'b' }],
    ['d', 'extrude', 'Randring', { shape: 'ring', axis: 'z', w: 108, h: 108, inner: 92, pz: 6 }],
  ]),
  design('Wellenkante', [160, 90, 14], 1, [
    ['a', 'extrude', 'Brett', { shape: 'rect', axis: 'x', w: 200, h: 24, pz: 0 }],
    ['b', 'surface', 'Kante als Welle', { axis: 'y', formula: F(SURFACES, 'sinus', { höhe: 74, amplitude: 12, länge: 80 }) }],
    ['c', 'boolean', 'Kontur schneiden', { mode: 'intersect', a: 'a', b: 'b' }],
  ]),
  design('Rosette', [130, 130, 18], 0.8, [
    ['a', 'extrude', 'Scheibe', { shape: 'circle', axis: 'z', w: 126, h: 126, full: false, len: 6, pz: 3 }],
    ['b', 'ellipsoid', 'Blatt', { w: 44, d: 15, h: 16, px: 33, py: 0, pz: 6 }],
    ['c', 'circular', 'Blütenblätter', { a: 'b', axis: 'z', count: 12 }],
    ['d', 'ellipsoid', 'Mitte', { w: 26, d: 26, h: 22, pz: 6 }],
    ['e', 'extrude', 'Perlrand', { shape: 'ring', axis: 'z', w: 126, h: 126, inner: 93, full: false, len: 10, pz: 5 }],
  ]),
  design('Schuppen', [140, 140, 20], 1, [
    ['a', 'ellipsoid', 'Schuppe', { w: 25, d: 36, h: 9, pz: 8 }],
    ['b', 'transform', 'Anstellen', { a: 'a', rx: 16 }],
    ['c', 'repeat', 'Reihe', { a: 'b', axis: 'x', dist: 22 }],
    ['d', 'repeat', 'Versetzte Reihen', { a: 'c', axis: 'y', dist: 16, shift: 11, shiftAxis: 'x' }],
    ['e', 'extrude', 'Grundplatte', { shape: 'rect', axis: 'y', w: 200, h: 14, pz: 0 }],
  ]),
  design('Verdrillte Stäbe', [150, 110, 18], 1, [
    ['a', 'extrude', 'Sternstab', { shape: 'star', axis: 'y', w: 15, h: 15, n: 5, inner: 62, twist: 360, pz: 9 }],
    ['b', 'repeat', 'Stäbe', { a: 'a', axis: 'x', dist: 15 }],
    ['c', 'extrude', 'Grundplatte', { shape: 'rect', axis: 'y', w: 200, h: 14, pz: 0 }],
  ]),
  design('Gedrehter Stufenturm', [110, 110, 84], 1, [
    ['a', 'extrude', 'Unterste Stufe', { shape: 'rect', axis: 'z', w: 74, h: 74, full: false, len: 6, pz: 3 }],
    ['b', 'repeat', 'Stufen', { a: 'a', axis: 'z', dist: 4, fill: false, count: 20, rot: 5, scale: 98 }],
  ]),
  design('Organische Grate', [160, 110, 20], 1.2, [
    ['a', 'extrude', 'Dreiecksgrat', { shape: 'tri', axis: 'y', w: 11, h: 14, len: 200, full: false, pz: 11 }],
    ['b', 'repeat', 'Grate', { a: 'a', axis: 'x', dist: 10 }],
    ['c', 'warp', 'Unruhe', { a: 'b', axis: 'x', formula: F(WARPS, 'unruhe', { stärke: 9, größe: 30 }) }],
    ['d', 'extrude', 'Grundplatte', { shape: 'rect', axis: 'y', w: 200, h: 10, pz: 0 }],
    ['e', 'frame', 'Rahmen', { thick: 8, ro: 8, ri: 4, eo: 3, ei: 2, edges: 'both' }],
  ]),
  design('Gussform für Noppen', [120, 120, 20], 1, [
    ['a', 'surface', 'Noppen', { formula: F(SURFACES, 'noppen', { höhe: 9, amplitude: 7, länge: 26 }) }],
    ['b', 'invert', 'Form', { a: 'a' }],
    ['c', 'transform', 'Umdrehen', { a: 'b', rx: 180, dz: -5.5 }],
  ]),
  design('Schwarz P im Rahmen', [130, 130, 24], 1.2, [
    ['a', 'volume', 'Gitter', { formula: F(VOLUMES, 'schwarz', { wand: 0.45, zelle: 24 }) }],
    ['b', 'frame', 'Rahmen', { thick: 8, ro: 12, ri: 6, eo: 3, ei: 1 }],
  ]),
  design('Blasenplatte', [140, 100, 14], 1, [
    ['a', 'extrude', 'Platte', { shape: 'rect', axis: 'y', w: 200, h: 40, pz: 0 }],
    ['b', 'volume', 'Blasen', { formula: F(VOLUMES, 'blasen', { größe: 13, schwelle: 0.25 }) }],
    ['c', 'boolean', 'Aushöhlen', { mode: 'subtract', a: 'a', b: 'b' }],
  ]),
  design('Verdrehter Gitterturm', [80, 80, 130], 1.4, [
    ['a', 'volume', 'Diamantgitter', { formula: F(VOLUMES, 'diamant', { wand: 0.45, zelle: 40 }) }],
    ['b', 'extrude', 'Quadratsäule', { shape: 'rect', axis: 'z', w: 50, h: 50, pz: 65 }],
    ['c', 'boolean', 'Säule aus Gitter', { mode: 'intersect', a: 'a', b: 'b' }],
    ['d', 'twist', 'Verdrehen', { a: 'c', axis: 'z', angle: 90 }],
    ['e', 'extrude', 'Sockel', { shape: 'circle', axis: 'z', w: 78, h: 78, full: false, len: 8, taper: 92, pz: 4 }],
  ]),
  { ...design('Fünfer-Zopf mit Fräsprüfung', [240, 90, 18], 1, [
    ['a', 'extrude', 'Grundplatte', { shape: 'rect', axis: 'x', w: 200, h: 8, pz: 0 }],
    ['b', 'weave', 'Zopf', { pattern: 'braid', dir: 'x', n: 5, bw: 80, len: 150, straight: 45, w: 11, t: 6, lift: 2.6, er: 2, groove: 1.2, gw: 2.5, gp: 0.7, fill: true, pz: 12 }],
  ]), mill: { ...MILL, on: true, flat: 3, ball: 3 } },
];

/** Auswahlliste: Gruppe, dann Name des Beispiels und was es zeigt. */
export const EXAMPLE_GROUPS: [string, Record<string, string>][] = [
  ['Flächen', {
    'Interferenz': 'Formelfläche mit Vorlage und Reglern', 'Eigene Formel': 'Selbst geschriebene Formel, eigene Namen werden zu Reglern', 'Dünen im flachen Rahmen': 'Rauschen, Rahmen mit eigener Höhe',
    'Wellenschale': 'Formelfläche als Schale mit Wandstärke', 'Kippende Wellen': 'Verformen mit Überhang, Überstand', 'Wellenkante': 'Formelfläche in Y-Richtung als Kontur', 'Spiral-Untersetzer': 'Schnittmenge, Kreis und Ring',
  }],
  ['Geflechte', { 'Geflecht': 'Bänder als Fläche', 'Geflecht im Rahmen': 'Rahmen schneidet den Stapel zu', 'Keltischer Knoten': 'Zopf mit Rille, Spiegeln der Leisten', 'Fünfer-Zopf mit Fräsprüfung': 'Zopf entlang X, Kantenrundung, versetzte Rille, Fräsprüfung' }],
  ['Wiederholung', {
    'Durchbrochene Platte': 'Versetzte Reihen, Boolean', 'Schuppen': 'Kugel, Bewegen, versetzte Reihen', 'Rosette': 'Kreismuster aus Ellipsoiden', 'Verdrillte Stäbe': 'Stern-Querschnitt mit Verdrillung',
    'Gedrehter Stufenturm': 'Feste Anzahl, jede Kopie gedreht und kleiner', 'Geschwungene Lamellen': 'Verformen und Hüllform', 'Organische Grate': 'Dreiecke mit Unruhe, Rahmenkanten beidseitig rund',
  }],
  ['Gitter und Formen', { 'Gyroid auf Grundplatte': 'Volumenformel', 'Schwarz P im Rahmen': 'Volumenformel mit Rahmen', 'Blasenplatte': 'Hohlräume aus Rauschen abziehen', 'Verdrehter Gitterturm': 'Verdrehen, nur für 3D-Druck', 'Gussform für Noppen': 'Negativ, mit Bewegen umgedreht' }],
];

/** Prüft und bereinigt geladene Entwürfe, damit eine fremde Datei nichts kaputt macht. */
export function parseDesign(o: any): Design {
  const fail = () => { throw new Error('Das ist keine WaveFront-Datei.'); };
  if (!o || o.version !== 1 || !Array.isArray(o.items) || !Array.isArray(o.size)) fail();
  const n = (v: any, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : d);
  const size = [0, 1, 2].map((i) => n(o.size[i], 100, 1, 2000)) as Design['size'];
  const items: Item[] = [];
  for (const it of o.items.slice(0, 200)) {
    if (!it || !Object.hasOwn(KINDS, it.kind) || typeof it.id !== 'string' || items.some((q) => q.id === it.id)) continue;
    const def = KINDS[it.kind].make(size), p: Params = {};
    for (const f of KINDS[it.kind].fields) {
      const v = it.p?.[f.key], d = def[f.key];
      if (f.type === 'num') p[f.key] = n(v, d, -1e5, 1e5);
      else if (f.type === 'bool') p[f.key] = typeof v === 'boolean' ? v : d;
      else if (f.type === 'axis') p[f.key] = ['x', 'y', 'z'].includes(v) ? v : d;
      else if (f.type === 'select') p[f.key] = f.options.some(([k]) => k === v) ? v : d;
      else if (f.type === 'ref') p[f.key] = items.some((q) => q.id === v) ? v : '';
      else {
        const params: Record<string, FParam> = {};
        for (const [k, q] of Object.entries<any>(v?.params ?? {})) params[k] = P(n(q?.value, 1, -1e6, 1e6), n(q?.min, 0, -1e6, 1e6), n(q?.max, 10, -1e6, 1e6));
        p[f.key] = typeof v?.f === 'string' ? { preset: String(v.preset ?? ''), f: v.f.slice(0, 2000), params } : d;
      }
    }
    items.push({ id: it.id, kind: it.kind, name: String(it.name ?? '').slice(0, 60) || KINDS[it.kind].label, hidden: !!it.hidden, p });
  }
  const b = (v: any, d: boolean) => (typeof v === 'boolean' ? v : d), q = o.mill;
  const mill: Mill | undefined = q && typeof q === 'object' ? { on: b(q.on, false), flip: b(q.flip, false), flatOn: b(q.flatOn, true), ballOn: b(q.ballOn, true), flat: n(q.flat, 6, 0.2, 100), ball: n(q.ball, 6, 0.2, 100), tol: n(q.tol, 0.3, 0.05, 5) } : undefined;
  return { ...(mill && { mill }), version: 1, name: String(o.name ?? 'Entwurf').slice(0, 80), size, res: n(o.res, 1, 0.2, 10), items };
}
