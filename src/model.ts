/** Data model: item types, their input fields and the included designs. All related texts are in src/locales. */
import { globalNames, type Vars } from './formula';
import { LANGS, t, type Lang } from './i18n';

export type Axis = 'x' | 'y' | 'z';
export interface FParam { value: number; min: number; max: number }
export type Params = Record<string, any>;
export interface Item { id: string; kind: string; name: string; hidden?: boolean; p: Params }
export interface Design { version: 1; name: string; size: [number, number, number]; res: number; items: Item[]; mill?: Mill; optimize?: Optimize; /** parameters shared by all formulas, their names start with $ */ globals?: Record<string, FParam> }
/** Fewer triangles: `tol` is how far the surface may move in mm, with `late` only the export is optimized */
export interface Optimize { on: boolean; tol: number; late: boolean }
export const OPTIMIZE: Optimize = { on: false, tol: 0.1, late: false };
/** Settings of the milling check, diameters and tolerance in mm */
export interface Mill { on: boolean; flip: boolean; flatOn: boolean; flat: number; ballOn: boolean; ball: number; tol: number }
export const MILL: Mill = { on: false, flip: false, flatOn: true, flat: 6, ballOn: true, ball: 6, tol: 0.3 };

interface Base { key: string; /** starts a section with this heading */ group?: string; show?: (p: Params) => boolean; hint?: boolean }
export type Field = Base & (
  | { type: 'num'; min: number; max: number; step: number; unit?: string; /** parameter with the choice between 'round' and 'chamfer' */ corner?: string; /** never below `min`, and whole numbers if it is a count */ strict?: boolean }
  | { type: 'axis' } | { type: 'bool' } | { type: 'ref' }
  | { type: 'select'; options: string[] }
  | { type: 'formula'; vars: Vars; presets: Preset[]; /** one of several formulas: small and without presets */ compact?: boolean }
);
export interface Preset { id: string; f: string; params: Record<string, FParam> }
export interface Formula { preset: string; f: string; params: Record<string, FParam> }
export interface Kind { op: boolean; fields: Field[]; make: (size: Design['size']) => Params }

const P = (value: number, min: number, max: number): FParam => ({ value, min, max });

export const SURFACES: Preset[] = [
  { id: 'sinus', f: 'height + amplitude*sin(tau*x/length)', params: { height: P(12, 0, 40), amplitude: P(5, 0, 20), length: P(30, 4, 120) } },
  { id: 'kreuz', f: 'height + amplitude*sin(tau*x/length_x)*sin(tau*y/length_y)', params: { height: P(12, 0, 40), amplitude: P(6, 0, 20), length_x: P(40, 4, 120), length_y: P(40, 4, 120) } },
  { id: 'fluss', f: 'height + amplitude*sin(tau*(x + sway*sin(tau*y/length_y))/length)', params: { height: P(12, 0, 40), amplitude: P(5, 0, 20), length: P(20, 4, 120), sway: P(10, 0, 40), length_y: P(90, 10, 300) } },
  { id: 'ring', f: 'height + amplitude*cos(tau*r/length)*exp(-damping*r/100)', params: { height: P(12, 0, 40), amplitude: P(7, 0, 20), length: P(22, 4, 120), damping: P(1, 0, 5) } },
  { id: 'interferenz', f: 'height + amplitude*(sin(tau*hypot(x-spacing_x, y-spacing_y)/length_1) + sin(tau*hypot(x+spacing_x, y+spacing_y)/length_2))/2', params: { height: P(12, 0, 40), amplitude: P(7, 0, 20), spacing_x: P(35, 0, 120), spacing_y: P(0, 0, 120), length_1: P(16, 4, 80), length_2: P(16, 4, 80) } },
  { id: 'spirale', f: 'height + amplitude*sin(arms*phi + tau*r/length)*smoothstep(0, 15, r)', params: { height: P(12, 0, 40), amplitude: P(5, 0, 20), arms: P(3, 0, 12), length: P(30, 4, 120) } },
  { id: 'noppen', f: 'height + amplitude*(cos(tau*x/length) + cos(tau*(x/2+0.866*y)/length) + cos(tau*(x/2-0.866*y)/length))/3', params: { height: P(10, 0, 40), amplitude: P(8, 0, 20), length: P(22, 4, 120) } },
  { id: 'rippen', f: 'height + amplitude*tri(tau*x/length)', params: { height: P(12, 0, 40), amplitude: P(5, 0, 20), length: P(16, 4, 120) } },
  { id: 'duenen', f: 'height + amplitude*noise(x/size, y/(size*stretch), variant)', params: { height: P(12, 0, 40), amplitude: P(8, 0, 20), size: P(18, 3, 100), stretch: P(2, 0.2, 6), variant: P(1, 0, 20) } },
  { id: 'hammered', f: 'height + depth*min(0, 2.5*cells(x/size, y/(size*stretch), jitter)^2 - 1)', params: { height: P(14, 0, 40), depth: P(3, 0, 12), size: P(12, 3, 60), stretch: P(1.3, 0.3, 4), jitter: P(0.5, 0, 1) } },
  { id: 'pockets', f: `w = 1 + flare*(2*y/sy)^2;
a = x/(size*w); b = y/(size*stretch);
u = mod(a + b, 1); v = mod(a - b, 1);
d = 2*w*depth*max(min(u, 1-u, v, 1-v) - ridge, 0);
height - terrace*floor(d/terrace)`, params: { height: P(18, 0, 40), depth: P(8, 0, 30), size: P(22, 5, 80), stretch: P(1.2, 0.3, 4), flare: P(1, 0, 4), ridge: P(0.03, 0, 0.3), terrace: P(0.05, 0.05, 4) } },
  { id: 'plaid', f: `p = 2*x/sx; q = 2*y/sy;
a = count*p*(1 + bulge*p^2);
b = count*q*(1 + bulge*q^2)*sy/sx/stretch;
u = mod(a + b, 1); v = mod(a - b, 1);
c = min(u, abs(u-gap), abs(u-2*gap), 1-u);
d = min(v, abs(v-gap), abs(v-2*gap), 1-v);
height - 3*depth*max(min(c, d) - ridge, 0)/(1 + 3*bulge*max(p^2, q^2))`, params: { height: P(16, 0, 40), depth: P(12, 0, 30), count: P(1.5, 0.5, 8), stretch: P(1.3, 0.3, 4), gap: P(0.22, 0, 0.33), ridge: P(0.02, 0, 0.2), bulge: P(0.3, 0, 2) } },
  { id: 'terraces', f: `p = (y + sway*sin(tau*x/length))/spacing + uneven*noise(x/size, y/size, variant);
s = mod(p, 1);
height - depth*(1 - min(s/edge, (1-s)/(1-edge)))`, params: { height: P(16, 0, 40), depth: P(5, 0, 20), spacing: P(18, 3, 80), sway: P(16, 0, 60), length: P(280, 20, 600), uneven: P(1.5, 0, 4), size: P(90, 10, 300), variant: P(1, 0, 20), edge: P(0.08, 0.02, 0.5) } },
  { id: 'stars', f: `a = 2*abs(mod(x/length_x, 1) - 0.5);
b = 2*abs(mod(y/length_y, 1) - 0.5);
height - depth*max(hypot(1-a, 1-b) - 1 - gap, 0)/(sqrt(2) - 1 - gap)`, params: { height: P(18, 0, 40), depth: P(9, 0, 30), length_x: P(100, 10, 300), length_y: P(100, 10, 300), gap: P(0.02, 0, 0.3) } },
  { id: 'stacked', f: `row = floor(x/width); u = mod(x/width, 1);
c = 0.5 + sway*sin(tau*(y/length + shift*row));
k = layers*min(u/c, (1-u)/(1-c));
height + depth*((floor(k) + min(mod(k, 1)/edge, 1))/layers - 1)`, params: { height: P(20, 0, 40), depth: P(16, 0, 40), width: P(32, 5, 120), length: P(70, 10, 200), sway: P(0.33, 0, 0.45), shift: P(0.5, 0, 1), layers: P(6, 1, 15), edge: P(0.2, 0.05, 1) } },
  { id: 'rings', f: `a = hypot(x - x_1, (y - y_1)/stretch, core) - core;
b = hypot(x - x_2, (y - y_2)/stretch, core) - core;
d = -blend*ln(exp(-a/blend) + exp(-b/blend));
s = mod(d/length + uneven*noise(x/size, y/size, variant)*(1 - exp(-abs(d)/length)), 1);
k = min(s/skew, (1-s)/(1-skew));
height - depth*(1 - mix((1 - cos(pi*k))/2, k^2, sharp))`, params: { height: P(20, 0, 40), depth: P(10, 0, 30), length: P(24, 4, 100), x_1: P(-20, -200, 200), y_1: P(30, -200, 200), x_2: P(20, -200, 200), y_2: P(-50, -200, 200), stretch: P(1.2, 0.3, 4), core: P(12, 0, 60), blend: P(12, 1, 60), uneven: P(0.8, 0, 3), size: P(50, 10, 200), variant: P(1, 0, 20), skew: P(0.5, 0.05, 0.95), sharp: P(0, 0, 1) } },
];
const gy = (f: string) => f.replace(/\b([xyz])\b/g, '(tau*$1/cell)');
export const VOLUMES: Preset[] = [
  { id: 'gyroid', f: `wall - abs(${gy('sin(x)*cos(y) + sin(y)*cos(z) + sin(z)*cos(x)')})`, params: { wall: P(0.4, 0.05, 1.4), cell: P(30, 8, 100) } },
  { id: 'schwarz', f: `wall - abs(${gy('cos(x) + cos(y) + cos(z)')})`, params: { wall: P(0.5, 0.05, 2), cell: P(30, 8, 100) } },
  { id: 'diamant', f: `wall - abs(${gy('sin(x)*sin(y)*sin(z) + sin(x)*cos(y)*cos(z) + cos(x)*sin(y)*cos(z) + cos(x)*cos(y)*sin(z)')})`, params: { wall: P(0.4, 0.05, 1.2), cell: P(36, 8, 100) } },
  { id: 'blasen', f: 'noise(x/size, y/size, z/size + variant) - threshold', params: { size: P(12, 3, 60), threshold: P(0, -0.8, 0.8), variant: P(1, 0, 20) } },
];
export const WARPS: Preset[] = [
  { id: 'schlangen', f: 'amplitude*sin(tau*y/length)', params: { amplitude: P(6, -30, 30), length: P(60, 5, 300) } },
  { id: 'kippen', f: 'strength*(max(z - from, 0)/10)^2', params: { strength: P(8, -40, 40), from: P(4, 0, 50) } },
  { id: 'scheren', f: 'slope*z', params: { slope: P(0.5, -2, 2) } },
  { id: 'unruhe', f: 'strength*noise(x/size, y/size, z/size)', params: { strength: P(5, 0, 30), size: P(20, 3, 100) } },
];
export const fromPreset = (q: Preset): Formula => ({ preset: q.id, f: q.f, params: structuredClone(q.params) });

const num = (key: string, min: number, max: number, step = 0.5, unit = 'mm', show?: Base['show']): Field => ({ type: 'num', key, min, max, step, unit, show });
const own = (f: string, params: Formula['params'] = {}): Formula => ({ preset: '', f, params });
/** Formula fields of the parametric copy, the last of each group explains it. */
export const COPY = ['', 'scale_', 'rotation_'].flatMap((g) => ['x', 'y', 'z'].map((a) => g + a));
/** Number of the primitive "Carving": 0 leaves the part out */
const part = (key: string, max: number, step = 0.5, unit = 'mm', show?: Base['show'], group?: string): Field => ({ type: 'num', key, min: 0, max, step, unit, show, strict: true, ...(group && { group }) });
/** Fields that only one type of the carving has */
const only = (type: string, ...f: Field[]): Field[] => f.map((q) => ({ ...q, show: (p: Params) => p.type === type && (!q.show || q.show(p)) }));
const leafy = (p: Params) => (p.type === 'rose' ? p.sprigs : p.leaves) > 0;
const axis = (key = 'axis'): Field => ({ type: 'axis', key });
/** Size of a corner or edge plus the choice between rounding and chamfer, which is stored in the parameter `key` + 'T'. */
const corner = (...a: Parameters<typeof num>): Field => ({ ...num(...a), corner: a[0] + 'T' } as Field);
const ref = (key = 'a'): Field => ({ type: 'ref', key });
const pos: Field[] = [num('px', -200, 200), num('py', -200, 200), num('pz', -50, 200)];

export const KINDS: Record<string, Kind> = {
  surface: {
    op: false,
    fields: [
      { type: 'formula', key: 'formula', vars: 'xy', presets: SURFACES },
      { type: 'select', key: 'mode', options: ['solid', 'sheet'] },
      num('thick', 0.4, 30, 0.1, 'mm', (p) => p.mode === 'sheet'),
      { ...axis(), hint: true } as Field,
      num('margin', 0, 60, 1),
    ],
    make: () => ({ formula: fromPreset(SURFACES[0]), mode: 'solid', thick: 3, axis: 'z', margin: 0 }),
  },
  extrude: {
    op: false,
    fields: [
      { type: 'select', key: 'shape', options: ['circle', 'rect', 'tri', 'poly', 'star', 'ring'] },
      axis(),
      num('w', 0.5, 200), num('h', 0.5, 200),
      num('n', 3, 16, 1, '', (p) => p.shape === 'poly' || p.shape === 'star'),
      num('inner', 5, 95, 1, '%', (p) => p.shape === 'star' || p.shape === 'ring'),
      { type: 'bool', key: 'full' },
      num('len', 0.5, 300, 0.5, 'mm', (p) => !p.full),
      num('rot', -180, 180, 1, '°'),
      num('twist', -720, 720, 5, '°'),
      num('taper', 0, 200, 1, '%'),
      ...pos,
    ],
    make: (s) => ({ shape: 'circle', axis: 'y', w: 10, h: 10, n: 6, inner: 50, full: true, len: 40, rot: 0, twist: 0, taper: 100, px: 0, py: 0, pz: s[2] / 2 }),
  },
  ellipsoid: {
    op: false,
    fields: [num('w', 0.5, 200), num('d', 0.5, 200), num('h', 0.5, 200), ...pos],
    make: (s) => ({ w: 20, d: 20, h: 20, px: 0, py: 0, pz: s[2] / 2 }),
  },
  volume: {
    op: false,
    fields: [{ type: 'formula', key: 'formula', vars: 'xyz', presets: VOLUMES }],
    make: () => ({ formula: fromPreset(VOLUMES[0]) }),
  },
  relief: {
    op: false,
    fields: [
      { type: 'select', key: 'set', options: ['mandelbrot', 'julia'] }, { type: 'select', key: 'look', options: ['slope', 'lines'] },
      num('zoom', 0, 16, 0.1, ''), num('x', -2, 2, 0.001, ''), num('y', -2, 2, 0.001, ''),
      num('jx', -1.5, 1.5, 0.001, '', (p) => p.set === 'julia'), num('jy', -1.5, 1.5, 0.001, '', (p) => p.set === 'julia'),
      num('power', 2, 8, 1, ''), num('n', 5, 500, 1, ''),
      num('base', 0, 60), num('depth', 0.5, 60), { type: 'bool', key: 'invert' },
      num('w', 0.2, 20, 0.1, 'mm', (p) => p.look === 'lines'), num('angle', -180, 180, 1, '°'), axis(),
    ],
    make: (s) => ({ set: 'mandelbrot', look: 'slope', zoom: 0, x: -0.6, y: 0, jx: -0.8, jy: 0.156, power: 2, n: 60, base: Math.round(s[2] * 0.3), depth: Math.round(s[2] * 0.6), invert: false, w: 3, angle: 0, axis: 'z' }),
  },
  terrain: {
    op: false,
    fields: [
      { type: 'select', key: 'type', options: ['hills', 'ridges', 'billows'] }, num('seed', 1, 100, 1, ''),
      num('s', 5, 300, 1), num('n', 1, 10, 1, ''), num('rough', 0, 100, 1, '%'), num('valley', 0, 100, 1, '%'), num('warp', 0, 100, 1, '%'),
      num('stretch', 0.1, 10, 0.1, ''), num('angle', -90, 90, 1, '°'),
      num('base', 0, 60), num('depth', 0.5, 80), { type: 'bool', key: 'invert' }, axis(),
    ],
    make: (s) => ({ type: 'ridges', seed: 1, s: Math.round(Math.min(s[0], s[1]) * 0.6), n: 5, rough: 45, valley: 20, warp: 25, stretch: 1, angle: 0, base: Math.round(s[2] * 0.2), depth: Math.round(s[2] * 0.75), invert: false, axis: 'z' }),
  },
  turing: {
    op: false,
    fields: [
      { type: 'select', key: 'look', options: ['soft', 'walls'] }, num('s', 2, 60, 0.5), num('share', 10, 90, 1, '%'), num('seed', 1, 100, 1, ''),
      { type: 'select', key: 'flow', options: ['free', 'lines', 'rings', 'rays', 'swirl'] },
      num('order', 0, 100, 1, '%', (p) => p.flow !== 'free'), num('warp', 0, 100, 1, '%', (p) => p.flow !== 'free'), num('angle', -90, 90, 1, '°', (p) => p.flow !== 'free'),
      num('base', 0, 60), num('depth', 0.5, 60),
      corner('er', 0, 20, 0.1, 'mm', (p) => p.look === 'walls'), axis(),
    ],
    make: (s) => ({ look: 'soft', s: 12, share: 50, seed: 1, flow: 'free', order: 60, warp: 30, angle: 0, base: Math.round(s[2] * 0.4), depth: Math.round(s[2] * 0.4), er: 1, erT: 'round', axis: 'z' }),
  },
  carving: {
    op: false,
    fields: [
      { type: 'select', key: 'type', options: ['door', 'rose'] },
      part('depth', 40, 0.1), part('t', 100), part('hand', 100, 1, '%'), num('seed', 1, 100, 1, '', (p) => p.hand > 0 || (p.type === 'door' && p.corner > 0 && p.rough > 0)),
      ...only('door', part('rose', 200, 0.5, 'mm', undefined, 'rosette'), part('layers', 6, 1, '', (p) => p.rose > 0), part('petals', 48, 1, '', (p) => p.rose > 0 && p.layers > 0), part('fewer', 12, 1, '', (p) => p.rose > 0 && p.layers > 1),
        part('veins', 5, 1, '', (p) => p.rose > 0 && p.layers > 0), part('knob', 60, 0.5, 'mm', (p) => p.rose > 0), part('flutes', 96, 1, '', (p) => p.rose > 0), part('flute', 60, 0.5, 'mm', (p) => p.rose > 0 && p.flutes > 0)),
      ...only('rose', part('long', 16, 1, '', undefined, 'flower'), part('longl', 200, 0.5, 'mm', (p) => p.long > 0), part('longw', 100, 0.5, 'mm', (p) => p.long > 0), part('short', 16, 1, ''), part('shortl', 200, 0.5, 'mm', (p) => p.short > 0), part('shortw', 100, 0.5, 'mm', (p) => p.short > 0),
        part('cuts', 32, 1, ''), part('cutl', 200, 0.5, 'mm', (p) => p.cuts > 0), part('cutw', 40, 0.5, 'mm', (p) => p.cuts > 0), part('rib', 100, 1, '%', (p) => p.long > 0 || p.short > 0), part('marks', 100, 1, '%', (p) => p.long > 0 || p.short > 0), part('boss', 60)),
      ...only('door', part('circle', 250, 0.5, 'mm', undefined, 'around')), ...only('rose', part('ring', 250)), part('score', 5, 0.1, 'mm', (p) => (p.type === 'rose' ? p.ring : p.circle) > 0),
      ...only('door', part('leaves', 32, 1, '')), ...only('rose', part('sprigs', 32, 1, ''), part('far', 250, 0.5, 'mm', (p) => p.sprigs > 0), part('stretch', 400, 5, '%', (p) => p.sprigs > 0)),
      part('leaf', 150, 0.5, 'mm', leafy), part('leafw', 80, 0.5, 'mm', leafy), part('thorns', 6, 1, '', leafy),
      ...only('door', part('dots', 48, 1, '')), ...only('rose', part('spots', 48, 1, ''), part('away', 250, 0.5, 'mm', (p) => p.spots > 0)), part('dot', 30, 0.5, 'mm', (p) => (p.type === 'rose' ? p.spots : p.dots) > 0),
      ...only('door', part('corner', 150, 0.5, 'mm', undefined, 'border'), part('rough', 100, 1, '%', (p) => p.corner > 0)), part('notch', 30, 0.5), { ...part('pitch', 40, 0.5, 'mm', (p) => p.notch > 0), min: 1 } as Field, { type: 'bool', key: 'both', show: (p) => p.notch > 0 },
      ...only('rose', { type: 'bool', key: 'sides', show: (p) => p.notch > 0 }), part('edge', 80, 0.5, 'mm', (p) => p.notch > 0 || (p.type === 'door' && p.corner > 0)),
      { ...axis(), group: 'plate' } as Field,
    ],
    make: (s) => {
      const m = Math.min(s[0], s[1]), q = (f: number) => Math.max(Math.round(m * f * 2) / 2, 0.5);
      return { type: 'door', depth: Math.max(Math.round(Math.min(s[2] * 0.6, m * 0.035) * 10) / 10, 0.5), t: 0, hand: 25, seed: 1, rose: q(0.255), layers: 2, petals: 17, fewer: 4, veins: 1, knob: q(0.032), flutes: 38, flute: q(0.04),
        circle: q(0.3), score: 0.8, leaves: 8, leaf: q(0.14), leafw: q(0.07), thorns: 2, dots: 8, dot: q(0.027), corner: q(0.19), rough: 60, notch: q(0.024), pitch: q(0.036), both: false, edge: q(0.05), axis: 'z',
        long: 4, longl: q(0.26), longw: q(0.12), short: 4, shortl: q(0.19), shortw: q(0.08), cuts: 8, cutl: q(0.165), cutw: q(0.024), rib: 80, marks: 35, boss: q(0.052),
        ring: q(0.25), sprigs: 4, far: q(0.36), stretch: Math.min(Math.max(Math.round((s[1] / s[0]) * 20) * 5, 50), 400), spots: 2, away: q(0.37), sides: false };
    },
  },
  fractal: {
    op: false,
    fields: [
      { type: 'select', key: 'shape', options: ['koch', 'triangle', 'carpet', 'tree'] }, { type: 'select', key: 'mode', options: ['lines', 'filled'], show: (p) => p.shape !== 'tree' },
      num('n', 0, 8, 1, ''),
      num('sides', 3, 12, 1, '', (p) => p.shape === 'koch'), { type: 'bool', key: 'inward', show: (p) => p.shape === 'koch' },
      num('b', 1, 6, 1, '', (p) => p.shape === 'tree'), num('spread', 0, 270, 1, '°', (p) => p.shape === 'tree'), num('ratio', 30, 95, 1, '%', (p) => p.shape === 'tree'),
      num('vary', 0, 100, 1, '%', (p) => p.shape === 'tree'), num('seed', 1, 100, 1, '', (p) => p.shape === 'tree'),
      num('w', 0.4, 40, 0.1, 'mm', (p) => p.mode === 'lines' || p.shape === 'triangle' || p.shape === 'tree'), num('t', 0.3, 60, 0.1), corner('er', 0, 20, 0.1),
      num('margin', 0, 60), { type: 'bool', key: 'full' }, num('angle', -180, 180, 1, '°'), axis(), num('at', -100, 100),
    ],
    make: () => ({ shape: 'koch', mode: 'lines', n: 3, sides: 3, inward: false, b: 2, spread: 60, ratio: 72, vary: 20, seed: 1, w: 3, t: 6, er: 1, erT: 'round', margin: 5, full: false, angle: 0, axis: 'z', at: 0 }),
  },
  weave: {
    op: false,
    fields: [
      { type: 'select', key: 'pattern', options: ['grid', 'twill', 'three', 'knit', 'braid'] },
      { type: 'select', key: 'dir', options: ['y', 'x', 'loop'], show: (p) => p.pattern === 'braid' },
      num('n', 2, 9, 1, '', (p) => p.pattern === 'braid'),
      num('bw', 5, 200, 0.5, 'mm', (p) => p.pattern === 'braid'),
      num('len', 10, 400, 1, 'mm', (p) => p.pattern === 'braid'),
      num('straight', 0, 100, 1, '%', (p) => p.pattern === 'braid'),
      num('over', 1, 8, 1, '', (p) => p.pattern === 'twill'), num('under', 1, 8, 1, '', (p) => p.pattern === 'twill'),
      num('shift', 1, 8, 1, '', (p) => p.pattern === 'twill'), num('group', 1, 6, 1, '', (p) => p.pattern === 'twill'), num('turn', 0, 20, 1, '', (p) => p.pattern === 'twill'),
      num('sw', 8, 150, 0.5, 'mm', (p) => p.pattern === 'knit'), num('rh', 5, 120, 0.5, 'mm', (p) => p.pattern === 'knit'),
      num('ov', 30, 95, 1, '%', (p) => p.pattern === 'knit'), num('bulge', 70, 150, 1, '%', (p) => p.pattern === 'knit'),
      num('w', 1, 100), { type: 'bool', key: 'alt', show: (p) => p.pattern === 'grid' }, num('w2', 1, 100, 0.5, 'mm', (p) => p.pattern === 'grid' && p.alt),
      num('ratio', 10, 100, 1, '%', (p) => p.pattern === 'twill'), num('gap', 1, 150, 0.5, 'mm', (p) => p.pattern === 'three'), num('tri', 15, 85, 1, '%', (p) => p.pattern === 'three'),
      num('dist', 2, 120, 0.5, 'mm', (p) => p.pattern === 'grid' || p.pattern === 'twill'), num('t', 0.5, 40),
      num('lift', 0, 40, 0.1), num('flat', 0, 100, 1, '%', (p) => p.pattern !== 'braid' && p.pattern !== 'knit'), num('dome', 0, 20, 0.1),
      num('er', 0, 20, 0.1),
      num('groove', 0, 10, 0.1), num('gw', 0.5, 40, 0.1, 'mm', (p) => p.groove > 0),
      num('gp', -1, 1, 0.05, '', (p) => p.groove > 0),
      { type: 'bool', key: 'fill' },
      num('angle', -90, 90, 1, '°', (p) => p.pattern !== 'braid'), num('pz', -50, 200),
    ],
    make: (s) => ({
      pattern: 'grid', dir: s[0] > s[1] ? 'x' : 'y', n: 4, bw: Math.round(Math.min(s[0], s[1]) * 0.8), len: Math.round(Math.min(s[0], s[1]) * 1.2), straight: 0,
      over: 2, under: 2, shift: 1, group: 1, turn: 0, sw: 52, rh: 38, ov: 65, bulge: 110,
      w: 15, alt: false, w2: 6, ratio: 100, gap: 30, tri: 50, dist: 18, t: 6, lift: 2.8, flat: 0, dome: 0, er: 0, groove: 0, gw: 3, gp: 0, fill: false, angle: 45, pz: s[2] / 2,
    }),
  },
  voronoi: {
    op: false,
    fields: [
      { type: 'select', key: 'mode', options: ['walls', 'cells'] },
      num('seed', 1, 100, 1, ''), num('s', 4, 100), num('vary', 0, 100, 1, '%'), num('jitter', 0, 100, 1, '%'),
      num('w', 0.4, 30, 0.1), num('t', 0.3, 60, 0.1), corner('er', 0, 20, 0.1), num('rc', 0, 40, 0.1), num('min', 0, 30, 0.5),
      { type: 'select', key: 'edge', options: ['open', 'rect', 'round'] }, num('margin', 0, 60, 0.5, 'mm', (p) => p.edge !== 'open'),
      num('stretch', 0.2, 5, 0.05, ''), num('angle', -90, 90, 1, '°', (p) => p.stretch !== 1),
      { type: 'axis', key: 'axis', hint: true }, num('at', -100, 100),
    ],
    make: (s) => ({ mode: 'walls', seed: 1, s: Math.max(8, Math.round(Math.min(s[0], s[1]) / 6)), vary: 30, jitter: 80, w: 3, t: 6, er: 1, erT: 'round', rc: 3, min: 3, edge: 'rect', margin: 0, stretch: 1, angle: 0, axis: 'z', at: 0 }),
  },
  curve: {
    op: false,
    fields: [
      { type: 'select', key: 'curve', options: ['hilbert', 'moore', 'peano', 'gosper', 'sierpinski'] },
      num('n', 1, 7, 1, ''),
      { type: 'axis', key: 'axis', hint: true },
      { type: 'select', key: 'fit', options: ['stretch', 'inside', 'cover', 'spacing'] },
      num('dist', 1, 60, 0.1, 'mm', (p) => p.fit === 'spacing'), num('margin', 0, 60, 0.5, 'mm', (p) => p.fit !== 'spacing'),
      num('w', 0.3, 40, 0.1), num('t', 0.3, 40, 0.1), corner('er', 0, 20, 0.1),
      num('round', 0, 100, 1, '%'), num('angle', -180, 180, 1, '°'), num('at', -100, 100),
    ],
    make: (s) => ({ curve: 'hilbert', n: 4, axis: 'z', fit: 'stretch', dist: 8, margin: 5, w: 4, t: 6, er: 1, erT: 'round', round: 60, angle: 0, at: 0 }),
  },
  kumiko: {
    op: false,
    fields: [
      num('s', 5, 100), num('gap', 0, 100), num('n', 0, 8, 1, '', (p) => p.gap > 0), { type: 'bool', key: 'star' },
      num('w', 0.5, 20, 0.1), num('t', 0.5, 40), num('angle', -90, 90, 1, '°'), num('pz', -50, 200),
    ],
    make: (s) => ({ s: Math.max(5, Math.round(Math.min(s[0], s[1]) / 5)), gap: Math.max(5, Math.round(Math.min(s[0], s[1]) / 5)), n: 2, star: true, w: 2, t: 6, angle: 45, pz: s[2] / 2 }),
  },
  frame: {
    op: false,
    fields: [
      num('thick', 1, 60), num('margin', 0, 100),
      { type: 'bool', key: 'full' }, num('h', 1, 100, 0.5, 'mm', (p) => !p.full),
      corner('ro', 0, 80), corner('ri', 0, 80),
      corner('eo', 0, 20, 0.1), corner('ei', 0, 20, 0.1),
      { type: 'select', key: 'edges', options: ['top', 'both'] },
      { type: 'bool', key: 'trim' },
    ],
    make: (s) => ({ full: true, h: Math.round(s[2] / 2), thick: 10, margin: 0, ro: 8, ri: 4, eo: 2, ei: 2, roT: 'round', riT: 'round', eoT: 'round', eiT: 'round', edges: 'top', trim: true }),
  },
  boolean: {
    op: true,
    fields: [
      { type: 'select', key: 'mode', options: ['subtract', 'union', 'intersect'] },
      ref('a'), ref('b'),
    ],
    make: () => ({ mode: 'subtract', a: '', b: '' }),
  },
  repeat: {
    op: true,
    fields: [
      ref(), axis(), num('dist', 0.5, 200),
      { type: 'bool', key: 'fill' },
      num('count', 1, 100, 1, '', (p) => !p.fill),
      num('shift', -100, 100, 0.5),
      { ...axis('shiftAxis'), show: (p) => p.shift !== 0 } as Field,
      num('rot', -90, 90, 1, '°'),
      num('scale', 50, 150, 1, '%', (p) => !p.fill),
    ],
    make: () => ({ a: '', axis: 'x', dist: 20, fill: true, count: 5, shift: 0, shiftAxis: 'y', rot: 0, scale: 100 }),
  },
  circular: {
    op: true,
    fields: [ref(), axis(), num('count', 1, 120, 1, ''), num('angle', 10, 360, 5, '°')],
    make: () => ({ a: '', axis: 'z', count: 8, angle: 360 }),
  },
  spiral: {
    op: true,
    fields: [
      ref(), num('count', 1, 400, 1, ''), num('dist', 1, 60, 0.1), num('turn', 90, 180, 0.1, '°'), num('skip', 0, 100, 1, ''),
      num('s0', 10, 300, 1, '%'), num('s1', 10, 300, 1, '%'), { type: 'bool', key: 'face' },
      num('tilt0', -90, 90, 1, '°', (p) => p.face), num('tilt1', -90, 90, 1, '°', (p) => p.face), num('drop', -60, 60), axis(),
    ],
    make: () => ({ a: '', count: 120, dist: 12, turn: 137.508, skip: 0, s0: 50, s1: 100, face: true, tilt0: 0, tilt1: 0, drop: 0, axis: 'z' }),
  },
  copy: {
    op: true,
    fields: [
      ref(), num('i', 0, 50, 1, ''), num('j', 0, 50, 1, ''), num('k', 0, 50, 1, ''),
      ...COPY.map((key): Field => ({ type: 'formula', key, vars: 'ijk', presets: [], compact: true, hint: key.endsWith('z') })),
    ],
    make: (s) => ({
      a: '', i: 4, j: 4, k: 0,
      ...Object.fromEntries(COPY.map((key, n) => [key, n < 3 ? own(`${key} + spacing*(${'ijk'[n]} - ${'ijk'[n]}_max/2)`, { spacing: P(Math.max(1, Math.round(s[n] / 5)), 0, Math.max(50, s[n])) }) : own(n < 6 ? '1' : '0')])),
    }),
  },
  transform: {
    op: true,
    fields: [
      ref(), num('dx', -200, 200), num('dy', -200, 200), num('dz', -200, 200),
      num('rx', -180, 180, 1, '°'), num('ry', -180, 180, 1, '°'), num('rz', -180, 180, 1, '°'),
      num('s', 5, 400, 1, '%'),
    ],
    make: () => ({ a: '', dx: 0, dy: 0, dz: 0, rx: 0, ry: 0, rz: 0, s: 100 }),
  },
  mirror: {
    op: true,
    fields: [ref(), axis(), { type: 'bool', key: 'keep' }],
    make: () => ({ a: '', axis: 'x', keep: true }),
  },
  warp: {
    op: true,
    fields: [ref(), axis(), { type: 'formula', key: 'formula', vars: 'xyz', presets: WARPS }],
    make: () => ({ a: '', axis: 'x', formula: fromPreset(WARPS[0]) }),
  },
  twist: {
    op: true,
    fields: [ref(), axis(), num('angle', -720, 720, 5, '°')],
    make: () => ({ a: '', axis: 'y', angle: 90 }),
  },
  quantize: {
    op: true,
    fields: [ref(), num('step', 0.5, 20, 0.1), corner('er', 0, 10, 0.1), num('min', 0, 500, 1, 'mm²')],
    make: () => ({ a: '', step: 3, er: 0.5, erT: 'round', min: 20 }),
  },
  invert: {
    op: true,
    fields: [ref()], make: () => ({ a: '' }),
  },
};

export const kindLabel = (kind: string) => t(`kinds.${kind}.label`);
export const uid = () => Math.random().toString(36).slice(2, 9);
export const refsOf = (it: Item): string[] => KINDS[it.kind].fields.filter((f) => f.type === 'ref').map((f) => it.p[f.key]).filter(Boolean);
/** Objects that a visible operation processes further and that therefore no longer appear on their own in the model. */
export function consumed(items: Item[]): Map<string, Item> {
  const m = new Map<string, Item>();
  for (const it of items) if (!it.hidden) for (const r of refsOf(it)) if (!m.has(r)) m.set(r, it);
  return m;
}
export function nextName(items: Item[], kind: string) {
  let n = 1;
  const used = new Set(items.map((i) => i.name));
  while (used.has(`${kindLabel(kind)} ${n}`)) n++;
  return `${kindLabel(kind)} ${n}`;
}

type Raw = [id: string, kind: string, p: Params];
interface Example { id: string; size: Design['size']; res: number; items: Raw[]; mill?: Mill; globals?: Design['globals'] }
const raw = (id: string, size: Design['size'], res: number, items: Raw[]): Example => ({ id, size, res, items });
const F = (list: Preset[], id: string, over: Record<string, number> = {}): Formula => {
  const q = list.find((x) => x.id === id)!, params = structuredClone(q.params);
  for (const k in over) params[k].value = over[k];
  return { preset: id, f: q.f, params };
};
const EXAMPLES: Example[] = [
  raw('weave', [150, 200, 16], 1, [
    ['a', 'weave', { w: 17, dist: 22, t: 8, lift: 3.4, dome: 0.5 }],
  ]),
  raw('leaning-waves', [160, 100, 30], 1, [
    ['a', 'surface', { margin: 25, formula: F(SURFACES, 'fluss', { height: 13, amplitude: 9, length: 32, sway: 7, length_y: 100 }) }],
    ['b', 'warp', { a: 'a', axis: 'x', formula: F(WARPS, 'kippen', { strength: 5, from: 4 }) }],
  ]),
  raw('perforated-plate', [140, 100, 16], 1, [
    ['a', 'surface', { formula: F(SURFACES, 'kreuz', { height: 11, amplitude: 4, length_x: 70, length_y: 100 }) }],
    ['b', 'extrude', { shape: 'poly', n: 6, axis: 'z', w: 12, h: 12, pz: 8, rot: 30, twist: 30 }],
    ['c', 'repeat', { a: 'b', axis: 'x', dist: 15 }],
    ['d', 'repeat', { a: 'c', axis: 'y', dist: 13, shift: 7.5, shiftAxis: 'x' }],
    ['e', 'boolean', { mode: 'subtract', a: 'a', b: 'd' }],
  ]),
  raw('gyroid-base', [120, 80, 24], 1.2, [
    ['a', 'volume', { formula: F(VOLUMES, 'gyroid', { cell: 26, wall: 0.45 }) }],
    ['b', 'extrude', { shape: 'rect', axis: 'x', w: 200, h: 6, pz: 0 }],
  ]),
  raw('curved-slats', [160, 100, 30], 1.2, [
    ['a', 'extrude', { shape: 'rect', axis: 'y', w: 3.5, h: 60, pz: 0 }],
    ['b', 'repeat', { a: 'a', axis: 'x', dist: 8 }],
    ['c', 'warp', { a: 'b', axis: 'x', formula: F(WARPS, 'schlangen', { amplitude: 8, length: 80 }) }],
    ['d', 'surface', { formula: F(SURFACES, 'kreuz', { height: 18, amplitude: 11, length_x: 130, length_y: 160 }) }],
    ['e', 'boolean', { mode: 'intersect', a: 'c', b: 'd' }],
    ['f', 'extrude', { shape: 'rect', axis: 'x', w: 200, h: 8, pz: 0 }],
  ]),
  raw('interference', [150, 150, 20], 1, [
    ['a', 'surface', { formula: F(SURFACES, 'interferenz', { height: 11, amplitude: 7, spacing_x: 30, spacing_y: 25, length_1: 14, length_2: 20 }) }],
  ]),
  raw('framed-weave', [150, 200, 18], 1, [
    ['a', 'weave', { w: 17, dist: 22, t: 8, lift: 3.4, dome: 0.5, pz: 8 }],
    ['b', 'frame', { thick: 12, ro: 14, ri: 5, eo: 4, ei: 2 }],
  ]),
  raw('celtic-knot', [90, 260, 18], 1, [
    ['a', 'extrude', { shape: 'rect', axis: 'y', w: 200, h: 8, pz: 0 }],
    ['b', 'extrude', { shape: 'rect', axis: 'y', w: 12, h: 30, px: -45, pz: 0 }],
    ['c', 'mirror', { a: 'b', axis: 'x', keep: true }],
    ['d', 'weave', { pattern: 'braid', dir: 'y', n: 3, bw: 74, len: 102, straight: 0, w: 14, t: 6, lift: 2.8, dome: 0.4, groove: 1.4, gw: 2.4, fill: true, pz: 12 }],
  ]),
  raw('framed-dunes', [180, 120, 24], 1, [
    ['a', 'surface', { formula: F(SURFACES, 'duenen', { height: 13, amplitude: 9, size: 20, stretch: 2.5 }) }],
    ['b', 'frame', { full: false, h: 12, thick: 9, ro: 10, ri: 6, eo: 4, ei: 0 }],
  ]),
  raw('wave-shell', [140, 140, 30], 1, [
    ['a', 'surface', { mode: 'sheet', thick: 2.4, formula: F(SURFACES, 'kreuz', { height: 15, amplitude: 12, length_x: 70, length_y: 70 }) }],
  ]),
  raw('custom-formula', [150, 100, 20], 1, [
    ['a', 'surface', { formula: { preset: '', f: 'height + lift*abs(sin(pi*(x + bend*sin(tau*y/sy))/width))^sharpness', params: { height: P(5, 0, 20), lift: P(12, 0, 20), bend: P(14, -40, 40), width: P(25, 5, 80), sharpness: P(0.7, 0.2, 6) } } }],
  ]),
  { ...raw('crossed-planks', [160, 160, 20], 0.5, [
    ['a', 'surface', { formula: { preset: '', f: 'u = mod(x/$width, 1) - 0.5;\nheight + $lift*rand(floor(x/$width) + 100*$seed) - $groove*(2*u)^6', params: { height: P(7, 1, 20) } } }],
    ['b', 'surface', { formula: { preset: '', f: 'u = mod(y/$width, 1) - 0.5;\nheight + $lift*rand(floor(y/$width) + 100*$seed + 50) - $groove*(2*u)^6', params: { height: P(7, 1, 20) } } }],
  ]), globals: { $width: P(20, 5, 60), $lift: P(9, 0, 15), $groove: P(1.5, 0, 6), $seed: P(3, 0, 50) } },
  raw('spiral-coaster', [110, 110, 12], 1, [
    ['a', 'surface', { formula: F(SURFACES, 'spirale', { height: 7, amplitude: 2, arms: 5, length: 32 }) }],
    ['b', 'extrude', { shape: 'circle', axis: 'z', w: 100, h: 100, pz: 6 }],
    ['c', 'boolean', { mode: 'intersect', a: 'a', b: 'b' }],
    ['d', 'extrude', { shape: 'ring', axis: 'z', w: 108, h: 108, inner: 92, pz: 6 }],
  ]),
  raw('wavy-edge', [160, 90, 14], 1, [
    ['a', 'extrude', { shape: 'rect', axis: 'x', w: 200, h: 24, pz: 0 }],
    ['b', 'surface', { axis: 'y', formula: F(SURFACES, 'sinus', { height: 74, amplitude: 12, length: 80 }) }],
    ['c', 'boolean', { mode: 'intersect', a: 'a', b: 'b' }],
  ]),
  raw('rosette', [130, 130, 18], 0.8, [
    ['a', 'extrude', { shape: 'circle', axis: 'z', w: 126, h: 126, full: false, len: 6, pz: 3 }],
    ['b', 'ellipsoid', { w: 44, d: 15, h: 16, px: 33, py: 0, pz: 6 }],
    ['c', 'circular', { a: 'b', axis: 'z', count: 12 }],
    ['d', 'ellipsoid', { w: 26, d: 26, h: 22, pz: 6 }],
    ['e', 'extrude', { shape: 'ring', axis: 'z', w: 126, h: 126, inner: 93, full: false, len: 10, pz: 5 }],
  ]),
  raw('scales', [140, 140, 20], 1, [
    ['a', 'ellipsoid', { w: 25, d: 36, h: 9, pz: 8 }],
    ['b', 'transform', { a: 'a', rx: 16 }],
    ['c', 'repeat', { a: 'b', axis: 'x', dist: 22 }],
    ['d', 'repeat', { a: 'c', axis: 'y', dist: 16, shift: 11, shiftAxis: 'x' }],
    ['e', 'extrude', { shape: 'rect', axis: 'y', w: 200, h: 14, pz: 0 }],
  ]),
  raw('twisted-rods', [150, 110, 18], 1, [
    ['a', 'extrude', { shape: 'star', axis: 'y', w: 15, h: 15, n: 5, inner: 62, twist: 360, pz: 9 }],
    ['b', 'repeat', { a: 'a', axis: 'x', dist: 15 }],
    ['c', 'extrude', { shape: 'rect', axis: 'y', w: 200, h: 14, pz: 0 }],
  ]),
  raw('stepped-tower', [110, 110, 84], 1, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 74, h: 74, full: false, len: 6, pz: 3 }],
    ['b', 'repeat', { a: 'a', axis: 'z', dist: 4, fill: false, count: 20, rot: 5, scale: 98 }],
  ]),
  raw('organic-ridges', [160, 110, 20], 1.2, [
    ['a', 'extrude', { shape: 'tri', axis: 'y', w: 11, h: 14, len: 200, full: false, pz: 11 }],
    ['b', 'repeat', { a: 'a', axis: 'x', dist: 10 }],
    ['c', 'warp', { a: 'b', axis: 'x', formula: F(WARPS, 'unruhe', { strength: 9, size: 30 }) }],
    ['d', 'extrude', { shape: 'rect', axis: 'y', w: 200, h: 10, pz: 0 }],
    ['e', 'frame', { thick: 8, ro: 8, ri: 4, eo: 3, ei: 2, edges: 'both' }],
  ]),
  raw('bump-mold', [120, 120, 20], 1, [
    ['a', 'surface', { formula: F(SURFACES, 'noppen', { height: 9, amplitude: 7, length: 26 }) }],
    ['b', 'invert', { a: 'a' }],
    ['c', 'transform', { a: 'b', rx: 180, dz: -5.5 }],
  ]),
  raw('framed-schwarz', [130, 130, 24], 1.2, [
    ['a', 'volume', { formula: F(VOLUMES, 'schwarz', { wall: 0.45, cell: 24 }) }],
    ['b', 'frame', { thick: 9, ro: 14, ri: 8, eo: 3, ei: 2, roT: 'chamfer', riT: 'chamfer', eoT: 'chamfer', eiT: 'chamfer' }],
  ]),
  raw('bubble-plate', [140, 100, 14], 1, [
    ['a', 'extrude', { shape: 'rect', axis: 'y', w: 200, h: 40, pz: 0 }],
    ['b', 'volume', { formula: F(VOLUMES, 'blasen', { size: 13, threshold: 0.25 }) }],
    ['c', 'boolean', { mode: 'subtract', a: 'a', b: 'b' }],
  ]),
  raw('lattice-tower', [80, 80, 130], 1.4, [
    ['a', 'volume', { formula: F(VOLUMES, 'diamant', { wall: 0.45, cell: 40 }) }],
    ['b', 'extrude', { shape: 'rect', axis: 'z', w: 50, h: 50, pz: 65 }],
    ['c', 'boolean', { mode: 'intersect', a: 'a', b: 'b' }],
    ['d', 'twist', { a: 'c', axis: 'z', angle: 90 }],
    ['e', 'extrude', { shape: 'circle', axis: 'z', w: 78, h: 78, full: false, len: 8, taper: 92, pz: 4 }],
  ]),
  { ...raw('five-braid', [240, 90, 18], 1, [
    ['a', 'extrude', { shape: 'rect', axis: 'x', w: 200, h: 8, pz: 0 }],
    ['b', 'weave', { pattern: 'braid', dir: 'x', n: 5, bw: 80, len: 150, straight: 45, w: 11, t: 6, lift: 2.6, er: 2, groove: 1.2, gw: 2.5, gp: 0.7, fill: true, pz: 12 }],
  ]), mill: { ...MILL, on: true, flat: 3, ball: 3 } },
  raw('lattice-panel', [90, 260, 16], 1, [
    ['a', 'weave', { w: 27, alt: true, w2: 9, dist: 23, t: 5, lift: 2.5, flat: 60, angle: 42, pz: 6.5 }],
    ['b', 'frame', { thick: 9, ro: 1, ri: 0, eo: 0.6, ei: 0 }],
  ]),
  raw('herringbone-tray', [240, 160, 18], 1, [
    ['a', 'weave', { pattern: 'twill', over: 2, under: 2, shift: 1, turn: 5, w: 10.4, ratio: 100, dist: 11, t: 5, lift: 1.8, flat: 40, er: 1, fill: true, angle: 0, pz: 9 }],
    ['b', 'frame', { thick: 9, ro: 12, ri: 4, eo: 3, ei: 1.5 }],
  ]),
  raw('basket-weave', [180, 180, 14], 1, [
    ['a', 'weave', { pattern: 'twill', over: 3, under: 3, shift: 3, group: 3, w: 9, ratio: 100, dist: 10, t: 5, lift: 2, dome: 0.8, angle: 45, pz: 7 }],
    ['b', 'frame', { thick: 8, ro: 3, ri: 0, eo: 1.5, ei: 0 }],
  ]),
  raw('hexagon-cane', [220, 160, 12], 1, [
    ['a', 'weave', { pattern: 'three', w: 9, gap: 21, tri: 50, t: 4.6, lift: 1.9, flat: 40, dome: 0.4, angle: 0, pz: 6 }],
    ['b', 'frame', { thick: 9, ro: 16, ri: 8, eo: 3, ei: 1 }],
  ]),
  raw('knitted-board', [200, 200, 20], 1, [
    ['a', 'weave', { pattern: 'knit', sw: 40, rh: 27, ov: 70, bulge: 115, w: 9.6, t: 7, lift: 2.4, dome: 2, fill: true, angle: 0, pz: 13 }],
    ['b', 'extrude', { shape: 'rect', axis: 'z', full: false, w: 200, h: 200, len: 7, pz: 3.5 }],
    ['c', 'frame', { thick: 7, ro: 14, ri: 8, eo: 3, ei: 1 }],
  ]),
  raw('braided-frame', [220, 180, 16], 1, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 194, h: 154, full: false, len: 9, pz: 4.5 }],
    ['b', 'extrude', { shape: 'rect', axis: 'z', w: 144, h: 104, full: false, len: 20, pz: 15 }],
    ['c', 'boolean', { mode: 'subtract', a: 'a', b: 'b' }],
    ['d', 'weave', { pattern: 'braid', dir: 'loop', n: 3, bw: 34, len: 62, straight: 30, w: 9, t: 5, lift: 2, dome: 0.4, groove: 1, gw: 2.2, fill: true, pz: 11.5 }],
  ]),
  raw('hammered-board', [130, 220, 16], 1, [
    ['a', 'surface', { formula: F(SURFACES, 'hammered', {}) }],
  ]),
  raw('pinched-diamonds', [220, 160, 22], 0.6, [
    ['a', 'surface', { formula: F(SURFACES, 'pockets', {}) }],
    ['b', 'frame', { full: false, h: 20, thick: 6, ro: 1, ri: 0, eo: 0, ei: 0 }],
  ]),
  raw('hex-knots', [200, 176, 14], 0.8, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 300, h: 300, full: false, len: 14, pz: 7 }],
    ['b', 'extrude', { shape: 'poly', n: 6, axis: 'z', w: 62, h: 62, full: false, len: 14, pz: 9.5 }],
    ['c', 'extrude', { shape: 'rect', axis: 'x', w: 9, h: 24, full: false, len: 68, pz: -3.5 }],
    ['d', 'warp', { a: 'c', axis: 'y', formula: { preset: '', f: 'y*flare*(x/10)^2', params: { flare: P(0.05, 0, 1) } } }],
    ['e', 'warp', { a: 'd', axis: 'z', formula: { preset: '', f: 'lift*sin(pi*x/24)', params: { lift: P(3.4, 0, 8) } } }],
    ['f', 'transform', { a: 'e', dy: 6 }],
    ['g', 'circular', { a: 'f', axis: 'z', count: 3 }],
    ['h', 'boolean', { mode: 'subtract', a: 'b', b: 'g' }],
    ['i', 'repeat', { a: 'h', axis: 'x', dist: 60 }],
    ['j', 'repeat', { a: 'i', axis: 'y', dist: 52, shift: 30, shiftAxis: 'x' }],
    ['k', 'boolean', { mode: 'subtract', a: 'a', b: 'j' }],
    ['l', 'frame', { thick: 7, ro: 2, ri: 0, eo: 0.6, ei: 0 }],
  ]),
  raw('plaid-diamonds', [130, 240, 20], 0.6, [
    ['a', 'surface', { formula: F(SURFACES, 'plaid', {}) }],
    ['b', 'frame', { full: false, h: 17, thick: 6, ro: 1, ri: 0, eo: 0, ei: 0 }],
  ]),  raw('flowing-steps', [320, 130, 18], 0.7, [
    ['a', 'surface', { formula: F(SURFACES, 'terraces', {}) }],
  ]),
  raw('kumiko-panel', [134, 362, 16], 1, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 134, h: 362, full: false, len: 4, pz: 2 }],
    ['b', 'kumiko', { s: 26.87, gap: 26.87, n: 2, w: 2.2, t: 9, angle: 45, pz: 8 }],
    ['c', 'frame', { thick: 10, ro: 0, ri: 0, eo: 0.8, ei: 0.8, eoT: 'chamfer', eiT: 'chamfer' }],
  ]),
  raw('star-pockets', [240, 180, 18], 0.7, [
    ['a', 'surface', { formula: F(SURFACES, 'stars', { length_x: 114, length_y: 84 }) }],
  ]),
  raw('stacked-waves', [160, 240, 20], 0.6, [
    ['a', 'surface', { formula: F(SURFACES, 'stacked', {}) }],
  ]),
  raw('carved-eye', [110, 240, 20], 0.7, [
    ['a', 'surface', { formula: F(SURFACES, 'rings', { x_1: -14, y_1: 0, x_2: -50, y_2: -110, length: 22, skew: 0.75, sharp: 0.8, uneven: 1, size: 65, core: 10 }) }],
  ]),
  raw('growth-rings', [130, 380, 26], 0.8, [
    ['a', 'surface', { formula: F(SURFACES, 'rings', { height: 25, depth: 13, x_1: -30, y_1: 65, x_2: 25, y_2: -75, length: 26, stretch: 1.15, uneven: 1.1, size: 70 }) }],
  ]),
  raw('voronoi-screen', [160, 220, 10], 0.8, [
    ['a', 'voronoi', { seed: 7, s: 27, vary: 45, jitter: 85, w: 4.5, t: 10, er: 2, rc: 6, min: 6, edge: 'rect' }],
  ]),
  raw('pebbles', [200, 140, 16], 0.8, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 200, h: 140, full: false, len: 6, pz: 3 }],
    ['b', 'voronoi', { mode: 'cells', seed: 12, s: 22, vary: 60, jitter: 80, w: 2.5, t: 10, er: 6, rc: 7, min: 7, edge: 'rect', margin: 5, at: 5 }],
  ]),
  raw('voronoi-coaster', [110, 110, 8], 0.6, [
    ['a', 'extrude', { shape: 'circle', axis: 'z', w: 110, h: 110, full: false, len: 3, pz: 1.5 }],
    ['b', 'voronoi', { seed: 4, s: 16, vary: 35, jitter: 90, w: 2.4, t: 5.5, er: 0.8, rc: 2.5, edge: 'round', at: 2.5 }],
  ]),
  raw('dragonfly', [240, 90, 8], 0.7, [
    ['a', 'voronoi', { seed: 21, s: 13, vary: 50, jitter: 75, w: 1.8, t: 8, er: 0.6, rc: 1.5, edge: 'round', stretch: 1.9, angle: 0 }],
  ]),
  raw('voronoi-dunes', [180, 180, 26], 0.8, [
    ['a', 'surface', { formula: F(SURFACES, 'duenen', { height: 16, amplitude: 9, size: 55, stretch: 1.3, variant: 4 }) }],
    ['b', 'voronoi', { seed: 9, s: 24, vary: 40, jitter: 85, w: 4, t: 26, er: 0, rc: 5, min: 6, edge: 'rect' }],
    ['c', 'boolean', { mode: 'intersect', a: 'a', b: 'b' }],
    ['d', 'extrude', { shape: 'rect', axis: 'z', w: 180, h: 180, full: false, len: 3, pz: 1.5 }],
  ]),
  raw('honeycomb', [150, 130, 12], 1, [
    ['a', 'voronoi', { seed: 1, s: 18, vary: 0, jitter: 0, w: 2.4, t: 12, er: 0.8, erT: 'chamfer', rc: 0, edge: 'rect' }],
  ]),
  raw('mandelbrot-relief', [200, 170, 24], 0.6, [
    ['a', 'relief', { x: -0.65, base: 5, depth: 18, n: 80 }],
  ]),
  raw('seahorse-valley', [200, 160, 22], 0.6, [
    ['a', 'relief', { x: -0.7453, y: 0.1127, zoom: 7.5, n: 400, base: 5, depth: 16 }],
  ]),
  raw('julia-filigree', [220, 140, 14], 0.5, [
    ['a', 'relief', { set: 'julia', look: 'lines', x: 0, y: 0, jx: -0.79, jy: 0.15, zoom: 0.35, n: 250, base: 6, depth: 7, w: 2.2 }],
    ['b', 'frame', { thick: 6, full: false, h: 12, ro: 3, ri: 1, eo: 1, ei: 0.6 }],
  ]),
  raw('mountains', [200, 200, 40], 0.8, [
    ['a', 'terrain', { type: 'ridges', seed: 5, s: 120, n: 6, rough: 46, valley: 35, warp: 30, base: 4, depth: 35 }],
  ]),
  raw('bark', [120, 260, 18], 0.7, [
    ['a', 'terrain', { type: 'billows', seed: 3, s: 34, n: 5, rough: 48, valley: 0, warp: 35, stretch: 5, angle: 90, base: 6, depth: 11 }],
  ]),
  raw('topographic-map', [200, 200, 34], 0.8, [
    ['a', 'terrain', { type: 'hills', seed: 8, s: 110, n: 4, rough: 42, valley: 10, warp: 30, base: 3, depth: 30 }],
    ['b', 'quantize', { a: 'a', step: 2.5, er: 0.8, min: 60 }],
  ]),
  raw('stepped-waves', [180, 140, 24], 0.8, [
    ['a', 'surface', { formula: F(SURFACES, 'interferenz', { height: 12, amplitude: 10, spacing_x: 35, spacing_y: 20, length_1: 48, length_2: 60 }) }],
    ['b', 'quantize', { a: 'a', step: 4, er: 1.5, min: 40 }],
  ]),
  { ...raw('drifting-tiles', [140, 240, 16], 1, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 140, h: 240, full: false, len: 6, pz: 3 }],
    ['b', 'extrude', { shape: 'rect', axis: 'z', w: 10, h: 10, full: false, len: 8, pz: 8 }],
    ['c', 'copy', { a: 'b', i: 9, j: 17, k: 0,
      x: own('$grid*(i - i_max/2) + $drift*$disorder*(j/j_max)^2*(rand(i + 100*j) - 0.5)'),
      y: own('$grid*(j_max/2 - j) + $drift*$disorder*(j/j_max)^2*(rand(i + 100*j + 0.5) - 0.5)'),
      z: own('z + lift*$disorder*(j/j_max)^2*rand(i + 100*j + 0.25)', { lift: P(3.5, 0, 6) }),
      rotation_z: own('turn*$disorder*(j/j_max)^2*(rand(i + 100*j + 0.75) - 0.5)', { turn: P(110, 0, 360) }) }],
  ]), globals: { $grid: P(12, 6, 30), $disorder: P(1, 0, 2), $drift: P(14, 0, 40) } },
  { ...raw('pin-wave', [180, 180, 30], 0.8, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 180, h: 180, full: false, len: 4, pz: 2 }],
    ['b', 'extrude', { shape: 'poly', sides: 6, axis: 'z', w: 9, h: 9, full: false, len: 20, pz: 13 }],
    ['c', 'copy', { a: 'b', i: 15, j: 17, k: 0,
      x: own('$spacing*(i - i_max/2 + mod(j, 2)/2 - 0.25)'),
      y: own('$spacing*0.866*(j - j_max/2)'),
      z: own('3 + 10*(0.62 + 0.38*cos(tau*hypot(i - i_max/2 + mod(j, 2)/2 - 0.25, 0.866*(j - j_max/2))/$waves))'),
      scale_z: own('0.62 + 0.38*cos(tau*hypot(i - i_max/2 + mod(j, 2)/2 - 0.25, 0.866*(j - j_max/2))/$waves)') }],
  ]), globals: { $spacing: P(11, 5, 30), $waves: P(7, 2, 20) } },
  { ...raw('log-tower', [120, 120, 170], 1, [
    ['a', 'extrude', { shape: 'circle', axis: 'x', w: 9, h: 9, full: false, len: 92, py: 0, pz: 4.5 }],
    ['b', 'copy', { a: 'a', i: 0, j: 3, k: 20,
      x: own('-sin((90 + $twist)*k*pi/180)*$spacing*(j - j_max/2)'),
      y: own('cos((90 + $twist)*k*pi/180)*$spacing*(j - j_max/2)'),
      z: own('z + 8*k'), rotation_z: own('(90 + $twist)*k') }],
  ]), globals: { $twist: P(4, -15, 15), $spacing: P(24, 5, 60) } },
  { ...raw('spiral-staircase', [130, 130, 170], 0.8, [
    ['a', 'extrude', { shape: 'circle', axis: 'z', w: 16, h: 16, full: false, len: 166, pz: 83 }],
    ['b', 'extrude', { shape: 'rect', axis: 'z', w: 56, h: 17, full: false, len: 4, pz: 4 }],
    ['c', 'copy', { a: 'b', i: 24, j: 0, k: 0,
      x: own('32*cos($turn*i*pi/180)'), y: own('32*sin($turn*i*pi/180)'), z: own('z + $rise*i'), rotation_z: own('$turn*i') }],
    ['d', 'extrude', { shape: 'circle', axis: 'z', w: 3.6, h: 3.6, full: false, len: 30, pz: 20 }],
    ['e', 'copy', { a: 'd', i: 24, j: 0, k: 0,
      x: own('57*cos($turn*i*pi/180)'), y: own('57*sin($turn*i*pi/180)'), z: own('z + $rise*i') }],
    ['f', 'ellipsoid', { w: 7, d: 7, h: 7, pz: 36 }],
    ['g', 'copy', { a: 'f', i: 192, j: 0, k: 0,
      x: own('57*cos($turn*i/8*pi/180)'), y: own('57*sin($turn*i/8*pi/180)'), z: own('z + $rise*i/8') }],
    ['h', 'extrude', { shape: 'circle', axis: 'z', w: 130, h: 130, full: false, len: 3, pz: 1.5 }],
  ]), globals: { $turn: P(20, 5, 45), $rise: P(5.4, 3, 5.4) } },
  { ...raw('op-art-dimples', [200, 200, 16], 0.8, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 200, h: 200, full: false, len: 16, pz: 8 }],
    ['b', 'ellipsoid', { w: 10, d: 10, h: 10, pz: 16 }],
    ['c', 'copy', { a: 'b', i: 16, j: 16, k: 0,
      x: own('u = i - i_max/2; v = j - j_max/2;\n$grid*u*(1 + $bulge*exp(-(u^2 + v^2)/$reach^2))'),
      y: own('u = i - i_max/2; v = j - j_max/2;\n$grid*v*(1 + $bulge*exp(-(u^2 + v^2)/$reach^2))'),
      z: own('z'),
      scale_x: own('u = i - i_max/2; v = j - j_max/2;\n0.6 + 1.2*$bulge*exp(-2*(u^2 + v^2)/$reach^2)'),
      scale_y: own('u = i - i_max/2; v = j - j_max/2;\n0.6 + 1.2*$bulge*exp(-2*(u^2 + v^2)/$reach^2)'),
      scale_z: own('u = i - i_max/2; v = j - j_max/2;\n0.6 + 1.2*$bulge*exp(-2*(u^2 + v^2)/$reach^2)') }],
    ['d', 'boolean', { mode: 'subtract', a: 'a', b: 'c' }],
  ]), globals: { $grid: P(11, 6, 20), $bulge: P(0.7, 0, 1.2), $reach: P(4.5, 1, 10) } },
  raw('koch-snowflake', [160, 180, 12], 0.8, [
    ['a', 'fractal', { shape: 'koch', mode: 'filled', n: 4, t: 5, er: 1, margin: 1 }],
    ['b', 'fractal', { shape: 'koch', mode: 'lines', n: 4, w: 2.4, t: 8, er: 0.8, margin: 9, at: 3 }],
    ['c', 'fractal', { shape: 'koch', mode: 'lines', n: 3, w: 2.4, t: 8, er: 0.8, margin: 38, at: 3 }],
  ]),
  raw('sierpinski-trivet', [180, 156, 10], 0.8, [
    ['a', 'fractal', { shape: 'triangle', mode: 'filled', n: 4, w: 3, t: 10, er: 1, margin: 0 }],
  ]),
  raw('sierpinski-carpet', [162, 162, 10], 0.8, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 162, h: 162, full: false, len: 4, pz: 2 }],
    ['b', 'fractal', { shape: 'carpet', mode: 'filled', n: 3, t: 7, er: 0.8, erT: 'chamfer', margin: 0, at: 3 }],
  ]),
  raw('fractal-tree', [200, 200, 14], 0.7, [
    ['a', 'extrude', { shape: 'circle', axis: 'z', w: 200, h: 200, full: false, len: 6, pz: 3 }],
    ['b', 'fractal', { shape: 'tree', n: 8, b: 2, spread: 58, ratio: 77, vary: 45, seed: 4, w: 14, t: 9, er: 3, margin: 22, at: 5 }],
  ]),
  raw('hilbert-relief', [160, 160, 14], 0.8, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 160, h: 160, full: false, len: 7, pz: 3.5 }],
    ['b', 'curve', { curve: 'hilbert', n: 4, margin: 7, w: 5.5, t: 7.5, er: 2.7, round: 100, at: 6 }],
  ]),
  raw('moore-grooves', [140, 140, 12], 0.8, [
    ['a', 'extrude', { shape: 'circle', axis: 'z', w: 140, h: 140, full: false, len: 12, pz: 6 }],
    ['b', 'curve', { curve: 'moore', n: 4, fit: 'cover', margin: 0, w: 4, t: 8, er: 0, round: 100, at: 8 }],
    ['c', 'extrude', { shape: 'circle', axis: 'z', w: 124, h: 124, full: false, len: 20, pz: 10 }],
    ['d', 'boolean', { mode: 'intersect', a: 'b', b: 'c' }],
    ['e', 'boolean', { mode: 'subtract', a: 'a', b: 'd' }],
  ]),
  raw('gosper-island', [170, 170, 12], 0.8, [
    ['a', 'extrude', { shape: 'circle', axis: 'z', w: 170, h: 170, full: false, len: 5, pz: 2.5 }],
    ['b', 'curve', { curve: 'gosper', n: 3, fit: 'inside', margin: 9, w: 4.4, t: 8, er: 2, round: 100, at: 4 }],
  ]),
  raw('sierpinski-screen', [200, 200, 16], 0.8, [
    ['a', 'extrude', { shape: 'rect', axis: 'z', w: 200, h: 200, full: false, len: 5, pz: 2.5 }],
    ['b', 'curve', { curve: 'sierpinski', n: 4, margin: 12, w: 2.4, t: 9, er: 0.7, erT: 'chamfer', round: 0, at: 4 }],
    ['c', 'frame', { thick: 9, ro: 6, ri: 3, eo: 2, ei: 1 }],
  ]),
  raw('coral', [180, 180, 20], 0.8, [
    ['a', 'turing', { s: 13, share: 50, seed: 4, base: 6, depth: 12 }],
  ]),
  raw('zebra', [220, 150, 14], 0.8, [
    ['a', 'turing', { look: 'walls', s: 15, share: 48, seed: 7, flow: 'lines', order: 55, warp: 70, angle: 80, base: 7, depth: 6, er: 1.2 }],
  ]),
  raw('fingerprint', [120, 160, 12], 0.6, [
    ['a', 'turing', { s: 6.5, share: 52, seed: 3, flow: 'swirl', order: 70, warp: 60, angle: 35, base: 6, depth: 4.5 }],
    ['b', 'extrude', { shape: 'circle', axis: 'z', w: 118, h: 158, full: false, len: 24, taper: 88, pz: 4 }],
    ['c', 'boolean', { mode: 'intersect', a: 'a', b: 'b' }],
  ]),
  raw('turing-screen', [160, 220, 12], 0.8, [
    ['a', 'turing', { look: 'walls', s: 17, share: 62, seed: 11, base: 0, depth: 9, er: 1.5 }],
    ['b', 'frame', { thick: 9, ro: 10, ri: 5, eo: 2, ei: 1.5 }],
  ]),
  raw('sunflower', [180, 180, 16], 0.8, [
    ['a', 'extrude', { shape: 'circle', axis: 'z', w: 178, h: 178, full: false, len: 8, pz: 4 }],
    ['b', 'ellipsoid', { w: 11, d: 11, h: 9, pz: 8 }],
    ['c', 'spiral', { a: 'b', count: 220, dist: 11.6, s0: 45, s1: 135 }],
  ]),
  raw('dahlia', [190, 190, 34], 1.6, [
    ['a', 'ellipsoid', { w: 42, d: 18, h: 5, pz: 16 }],
    ['b', 'spiral', { a: 'a', count: 90, dist: 17, skip: 2, s0: 40, s1: 120, tilt0: -75, tilt1: -14, drop: 8 }],
    ['c', 'extrude', { shape: 'circle', axis: 'z', w: 150, h: 150, full: false, len: 9, pz: 4.5 }],
  ]),
  raw('old-door', [260, 210, 18], 1, [
    ['a', 'carving', { depth: 7, hand: 30, seed: 3, rose: 51, layers: 2, petals: 17, fewer: 4, veins: 1, knob: 6, flutes: 38, flute: 8, circle: 61, score: 0.8, leaves: 8, leaf: 30, leafw: 14, thorns: 2, dots: 8, dot: 6, corner: 42, rough: 70, notch: 5.5, pitch: 8, both: false, edge: 11 }],
  ]),
  raw('old-rose', [150, 340, 18], 0.8, [
    ['a', 'carving', { type: 'rose', depth: 7, hand: 30, seed: 4, long: 4, longl: 47, longw: 23, short: 4, shortl: 33, shortw: 15, cuts: 8, cutl: 30, cutw: 4.5, rib: 85, marks: 35, boss: 9.5, ring: 45, score: 0.7,
      sprigs: 4, far: 42, stretch: 310, leaf: 45, leafw: 25, thorns: 2, spots: 2, away: 74, dot: 9, notch: 6, pitch: 9, both: false, sides: true, edge: 6 }],
  ]),
  raw('flower-medallion', [160, 160, 18], 0.8, [
    ['a', 'carving', { depth: 10, hand: 10, rose: 74, layers: 4, petals: 24, fewer: 4, veins: 2, knob: 8, flutes: 60, flute: 9, circle: 0, score: 0, leaves: 0, dots: 0, corner: 0, notch: 0 }],
    ['b', 'extrude', { shape: 'circle', axis: 'z', w: 160, h: 160, full: true }],
    ['c', 'boolean', { mode: 'intersect', a: 'a', b: 'b' }],
  ]),
  raw('golden-trivet', [180, 180, 10], 0.8, [
    ['a', 'extrude', { shape: 'circle', axis: 'z', w: 180, h: 180, full: false, len: 10, pz: 5 }],
    ['b', 'extrude', { shape: 'circle', axis: 'z', w: 8, h: 8, full: false, len: 40, pz: 5 }],
    ['c', 'spiral', { a: 'b', count: 90, dist: 18.6, skip: 1, s0: 45, s1: 130 }],
    ['d', 'boolean', { mode: 'subtract', a: 'a', b: 'c' }],
  ]),
];

/** Selection list: groups and examples in their order. */
export const EXAMPLE_GROUPS: [group: string, ids: string[]][] = [
  ['surfaces', ['interference', 'custom-formula', 'crossed-planks', 'framed-dunes', 'wave-shell', 'leaning-waves', 'wavy-edge', 'spiral-coaster', 'hammered-board', 'pinched-diamonds', 'plaid-diamonds', 'flowing-steps', 'star-pockets', 'stacked-waves', 'carved-eye', 'growth-rings']],
  ['weaves', ['weave', 'framed-weave', 'celtic-knot', 'five-braid', 'lattice-panel', 'braided-frame', 'herringbone-tray', 'basket-weave', 'hexagon-cane', 'knitted-board', 'kumiko-panel']],
  ['repetition', ['perforated-plate', 'scales', 'rosette', 'twisted-rods', 'stepped-tower', 'curved-slats', 'organic-ridges', 'hex-knots', 'drifting-tiles', 'pin-wave', 'log-tower', 'spiral-staircase', 'op-art-dimples']],
  ['voronoi', ['voronoi-screen', 'pebbles', 'voronoi-coaster', 'dragonfly', 'voronoi-dunes', 'honeycomb']],
  ['fractals', ['mandelbrot-relief', 'seahorse-valley', 'julia-filigree', 'mountains', 'bark', 'koch-snowflake', 'sierpinski-trivet', 'sierpinski-carpet', 'fractal-tree']],
  ['turing', ['coral', 'zebra', 'fingerprint', 'turing-screen']],
  ['spirals', ['sunflower', 'dahlia', 'golden-trivet']],
  ['carvings', ['old-door', 'old-rose', 'flower-medallion']],
  ['steps', ['topographic-map', 'stepped-waves']],
  ['curves', ['hilbert-relief', 'moore-grooves', 'gosper-island', 'sierpinski-screen']],
  ['lattices', ['gyroid-base', 'framed-schwarz', 'bubble-plate', 'lattice-tower', 'bump-mold']],
];
export const EXAMPLE_IDS = EXAMPLES.map((e) => e.id);
/** Builds an example with names in the chosen language. Formula parameters are always in English. */
export function example(id: string): Design {
  const e = EXAMPLES.find((x) => x.id === id)!;
  return structuredClone({
    version: 1, name: t(`examples.${id}.name`), size: e.size, res: e.res, ...(e.mill && { mill: e.mill }), ...(e.globals && { globals: e.globals }),
    items: e.items.map(([k, kind, p]) => ({ id: k, kind, name: t(`examples.${id}.items.${k}`), p: { ...KINDS[kind].make(e.size), ...p } })),
  });
}
/** Finds the example for a design name, no matter in which language it was created. */
export const exampleByName = (name: string) => EXAMPLE_IDS.find((id) => (Object.keys(LANGS) as Lang[]).some((l) => t(`examples.${id}.name`, {}, l) === name));

const formulas = (it: Item) => KINDS[it.kind].fields.filter((f) => f.type === 'formula').map((f) => f.key);
/** Names of all global parameters that the formulas of a design use. */
export const usedGlobals = (items: Item[]) => [...new Set(items.flatMap((i) => formulas(i).flatMap((k) => globalNames(i.p[k].f))))];
/** Copies the values of the global parameters into the formulas that use them, so that every item is complete on its own. */
export function resolveGlobals(d: Design): Design {
  if (!d.globals) return d;
  return { ...d, items: d.items.map((it) => {
    const p = { ...it.p }; let found = false;
    for (const k of formulas(it)) { const own = globalNames(p[k].f).filter((n) => d.globals![n]); if (own.length) { found = true; p[k] = { ...p[k], params: { ...p[k].params, ...Object.fromEntries(own.map((n) => [n, d.globals![n]])) } }; } }
    return found ? { ...it, p } : it;
  }) };
}

/** Checks and cleans loaded designs, so that a foreign file cannot break anything. */
export function parseDesign(o: any): Design {
  const fail = () => { throw new Error(t('error.notWaveFront')); };
  if (!o || o.version !== 1 || !Array.isArray(o.items) || !Array.isArray(o.size)) fail();
  const n = (v: any, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : d);
  const size = [0, 1, 2].map((i) => n(o.size[i], 100, 1, 2000)) as Design['size'];
  const param = (q: any) => P(n(q?.value, 1, -1e6, 1e6), n(q?.min, 0, -1e6, 1e6), n(q?.max, 10, -1e6, 1e6));
  const items: Item[] = [];
  for (const it of o.items.slice(0, 200)) {
    if (!it || !Object.hasOwn(KINDS, it.kind) || typeof it.id !== 'string' || items.some((q) => q.id === it.id)) continue;
    const def = KINDS[it.kind].make(size), p: Params = {};
    for (const f of KINDS[it.kind].fields) {
      const v = it.p?.[f.key], d = def[f.key];
      if (f.type === 'num') { p[f.key] = n(v, d, -1e5, 1e5); if (f.corner) p[f.corner] = ['round', 'chamfer'].includes(it.p?.[f.corner]) ? it.p[f.corner] : def[f.corner]; }
      else if (f.type === 'bool') p[f.key] = typeof v === 'boolean' ? v : d;
      else if (f.type === 'axis') p[f.key] = ['x', 'y', 'z'].includes(v) ? v : d;
      else if (f.type === 'select') p[f.key] = f.options.includes(v) ? v : d;
      else if (f.type === 'ref') p[f.key] = items.some((q) => q.id === v) ? v : '';
      else {
        const params: Record<string, FParam> = {};
        for (const [k, q] of Object.entries<any>(v?.params ?? {})) params[k] = param(q);
        p[f.key] = typeof v?.f === 'string' ? { preset: String(v.preset ?? ''), f: v.f.slice(0, 2000), params } : d;
      }
    }
    items.push({ id: it.id, kind: it.kind, name: String(it.name ?? '').slice(0, 60) || kindLabel(it.kind), hidden: !!it.hidden, p });
  }
  const b = (v: any, d: boolean) => (typeof v === 'boolean' ? v : d), q = o.mill;
  const mill: Mill | undefined = q && typeof q === 'object' ? { on: b(q.on, false), flip: b(q.flip, false), flatOn: b(q.flatOn, true), ballOn: b(q.ballOn, true), flat: n(q.flat, 6, 0.2, 100), ball: n(q.ball, 6, 0.2, 100), tol: n(q.tol, 0.3, 0.05, 5) } : undefined;
  const w = o.optimize, optimize: Optimize | undefined = w && typeof w === 'object' ? { on: b(w.on, false), tol: n(w.tol, OPTIMIZE.tol, 0.01, 2), late: b(w.late, false) } : undefined;
  const names = usedGlobals(items);
  return { ...(mill && { mill }), ...(optimize && { optimize }), version: 1, name: String(o.name ?? t('design.fallback')).slice(0, 80), size, res: n(o.res, 1, 0.2, 10), items, ...(names.length && { globals: Object.fromEntries(names.map((k) => [k, param(o.globals?.[k])])) }) };
}
