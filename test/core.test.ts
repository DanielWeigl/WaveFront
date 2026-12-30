import { beforeAll, describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import Module from 'manifold-3d';
import { compile, globalNames, rand } from '../src/formula';
import { clip, planes, voronoi } from '../src/voronoi';
import { curvePoints } from '../src/curves';
import { Engine, type MeshData } from '../src/geometry';
import { COPY, EXAMPLE_GROUPS, EXAMPLE_IDS, KINDS, resolveGlobals, usedGlobals, SURFACES, VOLUMES, WARPS, example, exampleByName, fromPreset, parseDesign, type Design } from '../src/model';
import { LANGS, lang, setLang, t, type Lang } from '../src/i18n';
import { carving } from '../src/carving';
import { sunflower } from '../src/turing';
import { heightRange } from '../src/shade';
import { clearOfLevels, toSTL } from '../src/stl';
import { contacts, slice } from './slice';
import { decodeCfg, encodeCfg } from '../src/store';

const EXAMPLES = EXAMPLE_IDS.map(example);
const S: [number, number, number] = [10, 10, 10];
const ev = (f: string, x = 0, y = 0, p = {}) => compile(f).bind(p, S)(x, y);
describe('Formula', () => {
  it('uses the usual operator precedence', () => {
    expect(ev('-2^2')).toBe(-4); expect(ev('2^3^2')).toBe(512); expect(ev('2x + 3(y-1)', 4, 2)).toBe(11);
    expect(ev('6/2*3')).toBe(9); expect(ev('2^-1')).toBe(0.5); expect(ev('x > 1', 2)).toBe(1);
  });
  it('finds parameters but not constants', () => {
    expect(compile('höhe + A*sin(tau*x/länge) + höhe').params).toEqual(['höhe', 'A', 'länge']);
    expect(ev('a*x', 3, 0, { a: 2 })).toBe(6);
  });
  it('tri runs like sin', () => { expect(ev('tri(pi/2)')).toBeCloseTo(1); expect(ev('tri(0)')).toBeCloseTo(0); expect(ev('tri(-pi/2)')).toBeCloseTo(-1); });
  it('supports intermediate values', () => {
    expect(ev('w = x/2; v = w + a;\n w*v', 6, 0, { a: 1 })).toBe(12); expect(compile('w = x*size; w + top').params).toEqual(['size', 'top']);
    for (const f of ['w = x', 'w = x;', 'sin = 2; x', 'x = 2; x', 'w = 1; w = 2; w', 'a + (b = 2)', 'w = w; w']) expect(() => compile(f), f).toThrow();
  });
  it('cells is the distance to an offset grid', () => { expect(ev('cells(0, 0)')).toBe(0); expect(ev('cells(0.5, 1)')).toBe(0); expect(ev('cells(0.5, 0)')).toBe(0.5); expect(ev('cells(-0.5, -1)')).toBe(0); });
  it('reports errors', () => { for (const f of ['', '2+', 'sin x', 'foo(2)', '0,5', '(x', 'x $', 'z', 'constructor(1)']) expect(() => compile(f), f).toThrow(); });
});

/** Every directed edge must occur exactly once in the opposite direction. */
function watertight({ pos, idx }: MeshData) {
  const ids = new Map<string, number>(), e = new Map<string, number>();
  const id = (v: number) => { const k = `${pos[v * 3]},${pos[v * 3 + 1]},${pos[v * 3 + 2]}`; if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k)!; };
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = id(idx[t + k]), b = id(idx[t + ((k + 1) % 3)]);
    e.set(`${a}>${b}`, (e.get(`${a}>${b}`) ?? 0) + 1); e.set(`${b}>${a}`, (e.get(`${b}>${a}`) ?? 0) - 1);
  }
  return [...e.values()].every((v) => v === 0);
}
let eng: Engine;
beforeAll(async () => { const w = await Module(); w.setup(); eng = new Engine(w); });
const D = (items: [string, string, any][], size = [40, 30, 20] as [number, number, number], res = 1): Design =>
  ({ version: 1, name: 't', size, res, items: items.map(([id, kind, p]) => ({ id, kind, name: id, p: { ...KINDS[kind].make(size), ...p } })) });
const flat = (f: string, extra = {}) => ({ formula: { preset: '', f, params: {} }, ...extra });

describe('Geometry', () => {
  for (const ex of EXAMPLES) it(`Example ${ex.name}`, () => {
    const t0 = performance.now(), r = eng.evaluate(ex);
    console.log(ex.name, Math.round(performance.now() - t0) + ' ms', r.tris, 'triangles', r.parts, 'parts');
    expect(r.errors).toEqual({}); expect(r.notes).toEqual({}); expect(watertight(r.mesh!)).toBe(true);
    for (let i = 0; i < 3; i++) { expect(r.bounds!.min[i]).toBeGreaterThan((i < 2 ? -ex.size[i] / 2 : 0) - 1e-3); expect(r.bounds!.max[i]).toBeLessThan((i < 2 ? ex.size[i] / 2 : ex.size[2]) + 1e-3); }
    expect(new DataView(toSTL(r.mesh!)).getUint32(80, true)).toBe(r.tris);
    expect(parseDesign(JSON.parse(JSON.stringify(ex))).items.length).toBe(ex.items.length);
  });
  it('every example has a preview picture, and no picture is left over', () => {
    expect(readdirSync('public/examples').sort()).toEqual(EXAMPLE_IDS.map((id) => id + '.png').sort()); // made by scripts/previews.mjs
  });
  it('every example is listed exactly once, and together they show every item type', () => {
    expect(EXAMPLE_GROUPS.flatMap(([, l]) => l).sort()).toEqual([...EXAMPLE_IDS].sort());
    expect(new Set(EXAMPLES.flatMap((e) => e.items.map((i) => i.kind)))).toEqual(new Set(Object.keys(KINDS)));
    expect(new Set(EXAMPLES.map((e) => e.name)).size).toBe(EXAMPLES.length);
  });
  it('surface is placed correctly in every direction', () => {
    for (const [axis, vol, w] of [['z', 40 * 30 * 5, 2], ['x', 30 * 20 * 5, 0], ['y', 40 * 20 * 5, 1]] as const) {
      const r = eng.evaluate(D([['a', 'surface', flat('5', { axis })]]));
      expect(r.volume).toBeCloseTo(vol, 0); expect(r.bounds!.max[w] - r.bounds!.min[w]).toBeCloseTo(5);
      expect(r.bounds!.min[w]).toBeCloseTo([-20, -15, 0][w]);
    }
  });
  it('negative height gives holes', () => { expect(eng.evaluate(D([['a', 'surface', flat('x')]])).bounds!.min[0]).toBeCloseTo(0, 1); });
  it('shell keeps the wall thickness perpendicular to the surface', () => {
    const r = eng.evaluate(D([['a', 'surface', flat('10+x/2', { mode: 'sheet', thick: 2 })]], [16, 30, 20]));
    expect(r.volume).toBeCloseTo(2 * Math.sqrt(1.25) * 16 * 30, 0);
  });
  it('boolean, used items and ghost', () => {
    const items: [string, string, any][] = [['a', 'surface', flat('10')], ['b', 'extrude', { shape: 'rect', axis: 'z', w: 10, h: 10 }], ['c', 'boolean', { a: 'a', b: 'b' }]];
    const r = eng.evaluate(D(items), 'b');
    expect(r.volume).toBeCloseTo(12000 - 1000, 0); expect(r.ghost).not.toBeNull();
    const d = D(items); d.items[2].hidden = true;
    expect(eng.evaluate(d).volume).toBeCloseTo(12000 + 1000, 0);
  });
  it('solo shows only one object, even if used or hidden', () => {
    const d = D([['a', 'surface', flat('10')], ['b', 'extrude', { shape: 'rect', axis: 'z', w: 10, h: 10 }], ['c', 'boolean', { a: 'a', b: 'b' }]]);
    d.items[1].hidden = true;
    expect(eng.evaluate(d, 'b', 'b').volume).toBeCloseTo(2000, 0); expect(eng.evaluate(d).volume).toBeCloseTo(11000, 0);
  });
  it('repeat with count and fill', () => {
    const a: [string, string, any] = ['a', 'extrude', { shape: 'rect', axis: 'z', w: 2, h: 2, px: -18 }];
    expect(eng.evaluate(D([a, ['b', 'repeat', { a: 'a', dist: 5, fill: false, count: 3 }]])).parts).toBe(3);
    expect(eng.evaluate(D([a, ['b', 'repeat', { a: 'a', dist: 5 }]])).parts).toBe(8);
  });
  it('all operations run and stay watertight', () => {
    for (const [kind, k] of Object.entries(KINDS)) if (k.op) {
      const r = eng.evaluate(D([['a', 'extrude', { shape: 'star', axis: 'x', len: 20, full: false }], ['b', 'ellipsoid', {}], ['c', kind, { a: 'a', b: 'b' }]]));
      expect(r.errors, kind).toEqual({}); expect(watertight(r.mesh!), kind).toBe(true);
    }
  });
  it('only leaves out what lies outside the box: same result as with the complete item', () => {
    // Moving by 0 needs the whole item and serves as the reference
    const parts: [string, any][] = [
      ['weave', { angle: 30, er: 1, groove: 1 }], ['weave', { angle: 0, fill: true }], ['weave', { angle: -70, dist: 11, w: 8 }], ['weave', { pattern: 'braid', bw: 25, len: 40, w: 6, n: 3 }], ['weave', { pattern: 'twill', angle: 20, w: 6, dist: 7 }], ['weave', { pattern: 'three', angle: 10, w: 4, gap: 9 }], ['weave', { pattern: 'knit', angle: 15, sw: 18, rh: 12, w: 4 }],
      ['repeat', { a: 'e', dist: 5 }], ['repeat', { a: 'e', dist: 5, shift: 3 }], ['repeat', { a: 'e', dist: 5, fill: false, count: 30, shift: 3 }], ['repeat', { a: 'e', dist: 30, axis: 'y', fill: false, count: 4 }]];
    for (const [kind, p] of parts) {
      const base: [string, string, any][] = [['e', 'ellipsoid', { w: 9, d: 12, h: 8 }], ['w', kind, p]], a = eng.evaluate(D(base)), b = eng.evaluate(D([...base, ['t', 'transform', { a: 'w' }]])), what = kind + JSON.stringify(p);
      expect(a.errors, what).toEqual({}); expect(watertight(a.mesh!), what).toBe(true); expect(a.parts, what).toBe(b.parts);
      expect(a.volume / b.volume, what).toBeCloseTo(1, 4); for (const s of ['min', 'max'] as const) for (let i = 0; i < 3; i++) expect(a.bounds![s][i], what).toBeCloseTo(b.bounds![s][i], 2);
    }
  });
  it('reuses results, also after selecting, toggling and undo, and keeps the notes', () => {
    const d = D([['a', 'weave', { lift: 4, t: 4 }], ['b', 'ellipsoid', {}]]), first = eng.evaluate(d), hidden = structuredClone(d); hidden.items[1].hidden = true;
    expect(first.notes.a).toContain('2 mm'); expect(eng.evaluate(d, 'b').mesh).toBe(first.mesh);
    const h = eng.evaluate(hidden, 'b'); expect(h.meshId).not.toBe(first.meshId); expect(h.ghost).not.toBeNull();
    const back = eng.evaluate(d); expect(back.meshId).toBe(first.meshId); expect(back.notes).toEqual(first.notes);
    try { setLang('de'); expect(eng.evaluate(d).notes.a).not.toBe(first.notes.a); } finally { setLang('en'); }
  });
  it('reports errors on every run and still computes the rest', () => {
    const d = D([['a', 'surface', flat('2+')], ['b', 'ellipsoid', {}], ['c', 'warp', { a: '' }]]);
    for (let i = 0; i < 2; i++) { const r = eng.evaluate(d); expect(Object.keys(r.errors)).toEqual(['a', 'c']); expect(r.volume).toBeGreaterThan(0); }
  });
});

describe('Share link', () => {
  it('transfers every example design unchanged, also with umlauts', () => {
    for (const ex of EXAMPLES) { const d = { ...ex, name: 'Größe „ß“ 🌊' }, c = encodeCfg(d); expect(c).toMatch(/^#cfg=[\w-]+$/); expect(decodeCfg('https://x.y/a?b=1' + c)).toEqual(parseDesign(JSON.parse(JSON.stringify(d)))); }
  });
  it('is standard gzip, also reads plain Base64 and reports broken input', () => {
    const d = parseDesign(JSON.parse(JSON.stringify(EXAMPLES[1]))), of = (v: string | Buffer) => '#cfg=' + (typeof v === 'string' ? gzipSync(v) : v).toString('base64'), b = of(JSON.stringify(d));
    expect(gunzipSync(Buffer.from(encodeCfg(d).slice(5), 'base64url')).toString()).toBe(JSON.stringify(d)); expect(encodeCfg(d)).toBe(encodeCfg(d));
    expect(decodeCfg(b)).toEqual(d); expect(decodeCfg('#anders')).toBeNull();
    const huge = gzipSync('0'.repeat(20_000_000)), lying = Buffer.from(huge); lying.writeUInt32LE(100, lying.length - 4); // claims to be small
    for (const x of ['#cfg=abc', '#cfg=%%%', b.slice(0, 90), b.slice(0, -12), of('{"version":2}'), of(huge), of(lying), '#cfg=' + btoa(JSON.stringify(d))]) expect(() => decodeCfg(x), x.slice(0, 40)).toThrow('link');
  });
  it('is clearly shorter than without compression', () => {
    for (const ex of EXAMPLES) expect(encodeCfg(ex).length / Buffer.from(JSON.stringify(ex)).toString('base64url').length, ex.name).toBeLessThan(ex.items.length > 1 ? 0.75 : 0.95);
  });
});

describe('Formula: rand and global parameters', () => {
  it('rand is deterministic, spread evenly and lies between 0 and 1', () => {
    const v = Array.from({ length: 20000 }, (_, i) => rand(i - 10000)); expect(Math.min(...v)).toBeGreaterThanOrEqual(0); expect(Math.max(...v)).toBeLessThan(1); expect(new Set(v).size).toBeGreaterThan(19900);
    for (let k = 0; k < 10; k++) expect(v.filter((q) => Math.floor(q * 10) === k).length).toBeGreaterThan(1800);
    let c = 0; for (let i = 1; i < v.length; i++) c += (v[i] - 0.5) * (v[i - 1] - 0.5); expect(Math.abs(c / v.length * 12)).toBeLessThan(0.03); // neighbors are independent
    expect(rand(0.1 + 0.2)).toBe(rand(0.3)); expect(rand(-0)).toBe(rand(0)); expect(rand(1.5)).not.toBe(rand(1)); expect(ev('rand(7)')).toBe(rand(7)); expect(ev('rand(floor(x))', 3.7)).toBe(rand(3)); expect(() => compile('rand()')).toThrow(); expect(() => compile('rand(1, 2)')).toThrow();
  });
  it('names with $ are parameters of their own', () => {
    expect(compile('$a*x + a + 2$größe_1').params).toEqual(['$a', 'a', '$größe_1']); expect(ev('$x*x', 3, 0, { $x: 2 })).toBe(6); expect(globalNames('$a + ($b*')).toEqual(['$a', '$b']);
    for (const f of ['$', '$ a', '$1', '$sin(x)', '$w = 2; x']) expect(() => compile(f), f).toThrow();
  });
  const two = (g: object): any => ({ version: 1, name: 'g', size: [40, 40, 20], res: 2, ...g, items: ['a', 'b'].map((id, k) => ({ id, kind: 'surface', name: id, p: { formula: { preset: '', f: k ? '$h*(x > 0)' : '$h/2 + own', params: { own: { value: 1, min: 0, max: 5 } } } } })) });
  it('several items use the same value, and a change reaches all of them', () => {
    const d = parseDesign(two({ globals: { $h: { value: 8, min: 2, max: 12 }, $unused: { value: 3 } } })), text = JSON.stringify(d); expect(d.globals).toEqual({ $h: { value: 8, min: 2, max: 12 } }); expect(usedGlobals(d.items)).toEqual(['$h']);
    const vol = () => { const r = eng.evaluate(d); expect(r.errors).toEqual({}); return r.volume; }; expect(eng.evaluate(d).bounds!.max[2]).toBeCloseTo(8); const v = vol(); expect(JSON.stringify(d)).toBe(text);
    d.globals!.$h.value = 12; expect(eng.evaluate(d).bounds!.max[2]).toBeCloseTo(12); expect(vol()).toBeGreaterThan(v * 1.3); expect(decodeCfg(encodeCfg(d))).toEqual(d);
  });
  it('missing or broken global parameters get defaults, designs without them stay as they were', () => {
    for (const g of [{}, { globals: null }, { globals: { $h: 'x' } }, { globals: { $h: { value: 'x' } } }]) expect(parseDesign(two(g)).globals).toEqual({ $h: { value: 1, min: 0, max: 10 } });
    expect('globals' in parseDesign(example('weave'))).toBe(false);
  });
});
describe('Parametric copy', () => {
  const S3: [number, number, number] = [200, 200, 200], fs = (o: Record<string, string | number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? { preset: '', f: v, params: {} } : v]));
  const box = { ...KINDS.extrude.make(S3), shape: 'rect', axis: 'z', w: 8, h: 4, full: false, len: 6, pz: 50 };
  const run = (o: object, more: any[] = []) => eng.evaluate({ ...D([['a', 'extrude', box], ['c', 'copy', { ...KINDS.copy.make(S3), i: 0, j: 0, k: 0, x: { preset: '', f: 'x', params: {} }, y: { preset: '', f: 'y', params: {} }, z: { preset: '', f: 'z', params: {} }, a: 'a', ...o }], ...more]), size: S3 });
  it('counts i, j and k from 0 up to and including the maximum', () => {
    const r = run(fs({ i: 3, j: 2, k: 1, x: '20*i', y: '10*j', z: '50 + 12*k' })); expect(r.errors).toEqual({}); expect(r.parts).toBe(24); expect(r.volume).toBeCloseTo(24 * 192, 0); expect(watertight(r.mesh!)).toBe(true);
    expect(r.bounds!.min.map((v) => Math.round(v))).toEqual([-4, -2, 47]); expect(r.bounds!.max.map((v) => Math.round(v))).toEqual([64, 22, 65]);
    expect(run(fs({ i: 4, x: '10*i/i_max + j_max + k_max' })).bounds!.max[0]).toBeCloseTo(14);
  });
  it('places, scales and rotates each copy like Transform', () => {
    const want = eng.evaluate({ ...D([['a', 'extrude', box], ['c', 'transform', { a: 'a', dx: 10, dy: -5, dz: 7, rx: 20, ry: 35, rz: 50, s: 150 }]]), size: S3 }).bounds!;
    const got = run(fs({ x: '10', y: '-5', z: 'z + 7', scale_x: '1.5', scale_y: '1.5', scale_z: '1.5', rotation_x: '20', rotation_y: '35', rotation_z: '50' })).bounds!;
    for (const k of ['min', 'max'] as const) for (let n = 0; n < 3; n++) expect(got[k][n]).toBeCloseTo(want[k][n], 3);
  });
  it('scales each axis, mirrors with negative values and leaves out copies of size 0', () => {
    const r = run(fs({ i: 2, x: '30*i', scale_x: 'i*2', scale_y: '-1' })); expect(r.errors).toEqual({}); expect(r.parts).toBe(2); expect(r.volume).toBeCloseTo(192 * 6, 0); expect(watertight(r.mesh!)).toBe(true);
    const none = run(fs({ scale_x: '0' })); expect(none.errors).toEqual({}); expect(none.tris).toBe(0);
  });
  it('reports invalid numbers, too many copies and leaves i alone in other formulas', () => {
    expect(run(fs({ i: 1, y: '1/i' })).errors.c).toContain('Position Y'); expect(run(fs({ i: 99, j: 99, k: 99 })).errors.c).toContain('Too many'); expect(run(fs({ i: 60, j: 60, x: '3*i - 90', y: '3*j - 90' })).notes.c).toContain('2000');
    expect(compile('i + i_max*x').params).toEqual(['i', 'i_max']); expect(compile('i + i_max*x', 'ijk').params).toEqual([]); expect(() => compile('i = 2; i', 'ijk')).toThrow();
  });
  it('leaving out copies outside the box does not change the result', () => {
    const o = fs({ i: 12, j: 12, x: '40*(i - 6)', y: '40*(j - 6)', rotation_z: '45*i', rotation_x: '30*j', z: '50' }), a = run(o), b = run(o, [['q', 'circular', { a: 'c', axis: 'z', count: 1, angle: 360 }]]);
    expect(a.volume).toBeCloseTo(b.volume, 2); expect(a.parts).toBe(b.parts);
  });
});
describe('Share link and corners', () => {
  it('keeps the corner shapes and falls back to rounded', () => {
    const kinds = Object.entries(KINDS).filter(([, K]) => K.fields.some((f) => f.type === 'num' && f.corner)).map(([k]) => k); expect(kinds.sort()).toEqual(['curve', 'fractal', 'frame', 'quantize', 'turing', 'voronoi']);
    for (const kind of kinds) {
      const keys = KINDS[kind].fields.flatMap((f) => (f.type === 'num' && f.corner ? [f.corner] : [])), of = (v: unknown) => parseDesign({ version: 1, size: [50, 50, 10], items: [{ id: 'a', kind, p: Object.fromEntries(keys.map((k) => [k, v])) }] });
      for (const [v, want] of [['chamfer', 'chamfer'], ['round', 'round'], ['x', 'round'], [undefined, 'round']]) expect(keys.map((k) => decodeCfg(encodeCfg(of(v)))!.items[0].p[k]), kind).toEqual(keys.map(() => want));
    }
  });
});
describe('Slicing for CAM', () => {
  // CAM programs slice a tiny bit above round heights and reject models whose surfaces touch there
  const touching = (m: MeshData, levels: number[]) => { const p = clearOfLevels(m); return levels.flatMap((z) => slice(p, m.idx, Math.fround(z) + 3e-6, 1e-6).bad); };
  const framed = (frame: object): Design => parseDesign({ version: 1, name: '', size: [80, 100, 20], res: 1, items: [
    { id: 'a', kind: 'extrude', name: 'a', hidden: false, p: { shape: 'rect', axis: 'z', w: 200, h: 200, full: false, len: 20, pz: 10 } },
    { id: 'f', kind: 'frame', name: 'f', hidden: false, p: { thick: 10, full: true, ro: 14, ri: 11, eo: 5, ...frame } }] });
  it('examples are clean at every tenth of a millimeter', () => {
    for (const id of ['lattice-panel', 'perforated-plate', 'voronoi-dunes', 'twisted-rods']) { const r = eng.evaluate(example(id)), levels = Array.from({ length: Math.ceil(r.bounds!.max[2] * 10) - 1 }, (_, i) => (i + 1) / 10); expect(touching(r.mesh!, levels), id).toEqual([]); }
  }, 30000);
  it('content does not touch the rounded or chamfered edge of a frame', () => {
    for (const p of [{ ei: 1.1 }, { ei: 2 }, { ei: 1.1, eiT: 'chamfer' }]) {
      const r = eng.evaluate(framed(p)), what = JSON.stringify(p); expect(r.errors, what).toEqual({}); expect(watertight(r.mesh!), what).toBe(true);
      expect(contacts(r.mesh!.pos, r.mesh!.idx), what).toBe(0); for (const z of [5, 20 - p.ei - 0.1, 20 - p.ei, 20 - p.ei / 2]) expect(slice(r.mesh!.pos, r.mesh!.idx, Math.fround(z) + 3e-6, 1e-5).bad, `${what} ${z}`).toEqual([]);
    }
  });
  it('surfaces that touch are separated', () => { const m = eng.evaluate(example('bubble-plate')).mesh!; expect(contacts(m.pos, m.idx)).toBe(0); });
  it('examples have no contacts at round heights', () => {
    for (const [id, z] of [['custom-formula', 5], ['perforated-plate', 8], ['perforated-plate', 6.2], ['pinched-diamonds', 10.2]] as [string, number][]) expect(touching(eng.evaluate(example(id)).mesh!, [z]), id).toEqual([]);
  });
  it('the export moves points by less than a micrometer', () => {
    const m = eng.evaluate(example('perforated-plate')).mesh!, p = clearOfLevels(m); let most = 0;
    for (let i = 0; i < p.length; i++) most = Math.max(most, Math.abs(p[i] - m.pos[i]));
    expect(most).toBeGreaterThan(0); expect(most).toBeLessThan(1e-3);
  });
});
describe('Optimize mesh', () => {
  const opt = (id: string, optimize?: object) => eng.evaluate({ ...example(id), ...(optimize && { optimize: { on: true, tol: 0.1, late: false, ...optimize } }) } as Design);
  it('reduces triangles, keeps the shape and stays clean when sliced', () => {
    for (const id of ['hexagon-cane', 'turing-screen', 'interference', 'knitted-board', 'celtic-knot', 'spiral-coaster']) {
      const a = opt(id); let before = a.tris;
      for (const tol of [0.02, 0.1, 0.5]) {
        const b = opt(id, { tol }), top = b.bounds!.max[2]; expect(b.errors).toEqual({}); expect(b.full).toBe(a.tris); expect(b.tris, `${id} ${tol}`).toBeLessThan(before); before = b.tris;
        expect(b.parts).toBe(a.parts); expect(watertight(b.mesh!)).toBe(true); expect(contacts(b.mesh!.pos, b.mesh!.idx)).toBe(0); expect(Math.abs(b.volume / a.volume - 1)).toBeLessThan(tol / 10 + 1e-4);
        for (let k = 0; k < 3; k++) { expect(b.bounds!.max[k]).toBeLessThanOrEqual(a.bounds!.max[k] + 1e-5); expect(Math.abs(b.bounds!.max[k] - a.bounds!.max[k])).toBeLessThanOrEqual(tol); }
        const p = clearOfLevels(b.mesh!); for (let z = 1; z < top; z += 2) expect(slice(p, b.mesh!.idx, Math.fround(z) + 3e-6, 1e-6).bad, `${id} ${tol} ${z}`).toEqual([]);
      }
    }
  }, 60000);
  it('keeps flat areas exactly flat and never exceeds the original size', () => {
    const flat = (m: MeshData) => { const at = new Map<number, number>(); for (let t = 0; t < m.idx.length; t += 3) { const [i, j, k] = [m.idx[t] * 3, m.idx[t + 1] * 3, m.idx[t + 2] * 3], z = m.pos[i + 2]; if (m.pos[j + 2] === z && m.pos[k + 2] === z) at.set(z, (at.get(z) ?? 0) + Math.abs((m.pos[j] - m.pos[i]) * (m.pos[k + 1] - m.pos[i + 1]) - (m.pos[k] - m.pos[i]) * (m.pos[j + 1] - m.pos[i + 1])) / 2); } return at; };
    for (const id of ['herringbone-tray', 'hexagon-cane', 'topographic-map']) {
      const a = opt(id), b = opt(id, { tol: 0.2 }), before = flat(a.mesh!), after = flat(b.mesh!);
      // narrow rings on rounded edges may merge with a larger area next to them
      const own = [...before].filter(([z, area]) => area > 100 && ![...before].some(([y, more]) => y !== z && Math.abs(y - z) <= 0.2 && more > area)); expect(own.length).toBeGreaterThan(1);
      for (const [z, area] of own) expect(Math.abs(after.get(z)! / area - 1), `${id} ${z}`).toBeLessThan(0.06);
      for (let k = 0; k < 3; k++) { expect(b.bounds!.max[k]).toBeLessThanOrEqual(a.bounds!.max[k] + 1e-5); expect(b.bounds!.min[k]).toBeGreaterThanOrEqual(a.bounds!.min[k] - 1e-5); }
    }
  });
  it('leaves no contacts at the height of flat areas and no splinters', () => {
    for (const [id, tol, z] of [['sunflower', 0.1, 8], ['fractal-tree', 0.1, 6], ['hilbert-relief', 0.3, 7], ['koch-snowflake', 0.3, 5], ['hex-knots', 0.3, 2.5], ['turing-screen', 0.3, 3]] as const) {
      const r = opt(id, { tol }); expect(r.parts, id).toBe(1); expect(watertight(r.mesh!)).toBe(true); expect(slice(clearOfLevels(r.mesh!), r.mesh!.idx, z + 3e-6, 1e-6).bad, id).toEqual([]);
    }
  }, 30000);
  it('a slice that touches itself is found, a corner is not', () => {
    // Two boxes that share an upright edge, and a single box
    const box = (x: number, y: number) => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [x + (i & 1), y + ((i >> 1) & 1), i >> 2]);
    const tri = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5], bad = (pos: number[], idx: number[]) => slice(new Float32Array(pos), new Uint32Array(idx), 0.4, 1e-6).bad.length;
    expect(bad(box(0, 0), tri)).toBe(0); expect(bad([...box(0, 0), ...box(1, 1)], [...tri, ...tri.map((v) => v + 8)])).toBe(1);
  });
  it('leaves the model alone when it is off or only meant for the export', () => {
    const a = opt('scales'); for (const q of [{ on: false }, { late: true }]) { const b = opt('scales', q); expect(b.tris).toBe(a.tris); expect(b.full).toBe(a.tris); expect(b.meshId).toBe(a.meshId); }
    expect(opt('scales', { tol: 0.2 }).tris).toBeLessThan(a.tris); expect(opt('scales').tris).toBe(a.tris);
  });
  it('is stored with the design and limited to sensible values', () => {
    const d = { ...example('scales'), optimize: { on: true, tol: 99, late: true } }; expect(parseDesign(JSON.parse(JSON.stringify(d))).optimize).toEqual({ on: true, tol: 2, late: true });
    expect('optimize' in parseDesign(example('scales'))).toBe(false); expect(parseDesign({ ...d, optimize: { tol: 'x' } }).optimize).toEqual({ on: false, tol: 0.1, late: false });
  });
});
describe('Carving', () => {
  const S: [number, number, number] = [130, 105, 12], make = (p: object = {}) => ({ ...KINDS.carving.make(S), hand: 0, ...p }), run = (p: object = {}, res = 1.5) => eng.evaluate(D([['a', 'carving', make(p)]], S, res)), none = { rose: 0, score: 0, leaves: 0, dots: 0, corner: 0, notch: 0 };
  const g = { lu: 130, lv: 105, nu: 260, nv: 210 }, map = (p: object) => carving(make(p) as any, g), at = (h: Float64Array, x: number, y: number) => h[Math.round((y + 52.5) * 2) * 261 + Math.round((x + 65) * 2)];
  it('is watertight, in one piece and never deeper than chosen', () => {
    for (const p of [{}, { hand: 100, seed: 7 }, { layers: 6, veins: 5, petals: 48, both: true }, { layers: 0 }, { flutes: 0 }, { knob: 0 }, { edge: 0, corner: 60 }, { thorns: 6, leaves: 32 }, { t: 5, depth: 3 }]) {
      const r = run(p), s = JSON.stringify(p), top = 'depth' in p ? 5 : 12, depth = make(p).depth; expect(r.errors, s).toEqual({}); expect(r.notes, s).toEqual({}); expect(r.parts, s).toBe(1); expect(watertight(r.mesh!), s).toBe(true); expect(r.bounds!.max[2], s).toBeCloseTo(top, 3);
      const h = map(p); expect(h.every((q) => q >= 0 && q <= depth + 1e-9), s).toBe(true);
    }
    const thin = run({ t: 2, depth: 5 }); expect(thin.notes.a).toContain('1.9'); expect(thin.parts).toBe(1);
  });
  it('0 removes every part, and all of them together leave a plain plate', () => {
    expect(run(none).volume).toBeCloseTo(130 * 105 * 12, 0); expect(map(none).every((q) => q === 0)).toBe(true);
    const cut = (p: object) => map(p).reduce((a, b) => a + b, 0), all = cut({}); for (const k of Object.keys(none)) { expect(cut({ [k]: 0 }), k).toBeLessThan(all); expect(cut({ ...none, [k]: make()[k] }), k).toBeGreaterThan(0); }
    for (const k of ['layers', 'veins', 'knob', 'flutes', 'thorns', 'leaf', 'leafw', 'dot', 'depth', 'circle', 'petals', 'pitch', 'edge', 'rough', 'flute']) { const r = run({ [k]: 0 }); expect(r.errors, k).toEqual({}); expect(watertight(r.mesh!), k).toBe(true); expect(map({ [k]: 0 }).every(Number.isFinite), k).toBe(true); }
  });
  it('puts the parts where they belong', () => {
    const m = make(), dots = map({ ...none, dots: 8 }), a = Math.PI / 8; expect(at(dots, m.circle * Math.sin(a), m.circle * Math.cos(a))).toBeGreaterThan(m.depth * 0.5); expect(at(dots, 0, m.circle)).toBe(0);
    const leaves = map({ ...none, leaves: 8 }); expect(at(leaves, 1.5, m.circle + m.leaf * 0.45)).toBeGreaterThan(m.depth * 0.3); expect(at(leaves, 0, m.circle + m.leaf + 1)).toBe(0);
    const corner = map({ ...none, corner: 20, rough: 0 }); expect(at(corner, 65 - m.edge - 8, 52.5 - m.edge - 8)).toBeCloseTo(m.depth / 2, 5); expect(at(corner, 0, 0)).toBe(0);
    const knob = map({ ...none, rose: m.rose }); expect(at(knob, 0, 0)).toBeLessThan(m.depth * 0.1); expect(at(knob, m.knob + 1, 0)).toBeGreaterThan(m.depth * 0.5);
  });
  it.each(['old-door', 'old-rose', 'flower-medallion'])('%s can be sliced, also after optimizing', (id) => {
    for (const optimize of [undefined, { on: true, tol: 0.1, late: false }]) {
      const d = example(id), m = eng.evaluate({ ...d, optimize } as any); expect(m.errors).toEqual({}); expect(m.parts).toBe(1); expect(watertight(m.mesh!)).toBe(true); expect(contacts(m.mesh!.pos, m.mesh!.idx)).toBe(0);
      if (optimize) { expect(m.tris).toBeLessThan(m.full! / 2); }
      const p = clearOfLevels(m.mesh!); for (const z of [2, 11, 12.5, 14, 15.5, 17, 17.9]) expect(slice(p, m.mesh!.idx, Math.fround(z) + 3e-6, 1e-5).bad, `${z}`).toEqual([]);
    }
  });
  const bare = { type: 'rose', long: 0, short: 0, cuts: 0, boss: 0, score: 0, sprigs: 0, spots: 0, notch: 0 };
  it('Rose: is watertight and in one piece, and 0 removes every part', () => {
    for (const p of [{}, { hand: 100, seed: 5 }, { long: 9, short: 9, cuts: 18, rib: 0, marks: 100 }, { sprigs: 12, stretch: 100, thorns: 6 }, { sides: true, both: true }, { t: 5, depth: 3 }]) {
      const q = { type: 'rose', ...p }, r = run(q), s = JSON.stringify(p); expect(r.errors, s).toEqual({}); expect(r.notes, s).toEqual({}); expect(r.parts, s).toBe(1); expect(watertight(r.mesh!), s).toBe(true);
      const depth = make(q).depth; expect(map(q).every((v) => v >= 0 && v <= depth + 1e-9), s).toBe(true);
    }
    expect(map(bare).every((q) => q === 0)).toBe(true); const cut = (p: object) => map(p).reduce((a, b) => a + b, 0), all = cut({ type: 'rose' });
    for (const k of Object.keys(bare).slice(1)) { if (k === 'boss') expect(cut({ type: 'rose', [k]: 0 })).not.toBe(all); /* the knob is wood left standing */ else expect(cut({ type: 'rose', [k]: 0 }), k).toBeLessThan(all); expect(cut({ ...bare, [k]: make()[k] }), k).toBeGreaterThan(0); }
    for (const k of ['longl', 'longw', 'shortl', 'shortw', 'cutl', 'cutw', 'ring', 'far', 'stretch', 'leaf', 'leafw', 'thorns', 'away', 'dot', 'pitch', 'edge', 'depth']) { const h = map({ type: 'rose', [k]: 0 }); expect(h.every((q) => Number.isFinite(q) && q >= 0), k).toBe(true); }
  });
  it('Rose: puts the parts where they belong', () => {
    const m = make({ type: 'rose' }), long = map({ ...bare, long: 4 }), w = m.longw / 4; for (const [x, y] of [[w, 1], [1, w]]) expect(at(long, x === w ? w : m.longl * 0.5, y === w ? w : m.longl * 0.5)).toBeGreaterThan(m.depth * 0.3);
    expect(at(long, m.longl * 0.6, m.longl * 0.6)).toBe(0); expect(at(map({ ...bare, long: 4, rib: 100 }), 0, m.longl * 0.5)).toBeLessThan(at(long, w, m.longl * 0.5));
    const spots = map({ ...bare, spots: 2 }); expect(at(spots, 0, m.away)).toBeGreaterThan(m.depth * 0.5); expect(at(spots, 0, -m.away)).toBeGreaterThan(m.depth * 0.5); expect(at(spots, m.away, 0)).toBe(0);
    const line = map({ ...bare, notch: m.notch, sides: true }); let top = 0; for (let x = -45; x <= 45; x++) top += at(line, x, 52.5 - m.edge - 1); expect(top).toBe(0); expect(map({ ...bare, notch: m.notch }).reduce((a, b) => a + b, 0)).toBeGreaterThan(line.reduce((a, b) => a + b, 0));
  });
  it('the seed only matters with irregularity', () => {
    const same = (a: object, b: object) => { const x = map(a), y = map(b); return x.every((q, i) => q === y[i]); };
    expect(same({ rough: 0, seed: 1 }, { rough: 0, seed: 2 })).toBe(true); expect(same({ hand: 50, seed: 1 }, { hand: 50, seed: 2 })).toBe(false); expect(same({ hand: 50, seed: 2 }, { hand: 50, seed: 2 })).toBe(true);
  });
});
describe('Weave types', () => {
  const S: [number, number, number] = [90, 90, 20], we = (p: any) => eng.evaluate(D([['a', 'weave', { angle: 0, pz: 10, ...p }]], S));
  /** Highest point of the surface near a position */
  const top = (m: any, x: number, y: number) => { let z = -1; const v = m.pos, T = m.idx, q = (i: number) => [v[T[i] * 3], v[T[i] * 3 + 1], v[T[i] * 3 + 2]];
    for (let i = 0; i < T.length; i += 3) { const [a, b, c] = [q(i), q(i + 1), q(i + 2)], det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(det) < 1e-9) continue;
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det, w = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det; if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) z = Math.max(z, u * a[2] + w * b[2] + (1 - u - w) * c[2]); }
    return z; };
  it('are watertight and in one piece in many variants', () => {
    for (const p of [{ pattern: 'twill' }, { pattern: 'twill', over: 4, under: 1, shift: 2, ratio: 50 }, { pattern: 'twill', group: 2, shift: 2, fill: true }, { pattern: 'twill', turn: 3, flat: 70, er: 1, groove: 1 },
      { pattern: 'three', w: 8, gap: 16 }, { pattern: 'three', w: 6, gap: 14, tri: 30, flat: 50, fill: true, dome: 0.5 }, { pattern: 'knit', w: 6, sw: 26, rh: 18 }, { pattern: 'knit', w: 7, sw: 28, rh: 20, dome: 1, groove: 1, fill: true, angle: 25 }]) {
      const r = we(p), s = JSON.stringify(p); expect(r.errors, s).toEqual({}); expect(r.notes, s).toEqual({}); expect(r.parts, s).toBe(1); expect(watertight(r.mesh!), s).toBe(true);
    }
  });
  it('twill with over 1 and under 1 equals the panel', () => {
    const p = { w: 12, dist: 16, t: 5, lift: 2 }; expect(we({ ...p, pattern: 'twill', over: 1, under: 1, shift: 1 }).volume / we({ ...p, pattern: 'grid' }).volume).toBeCloseTo(1, 2);
  });
  it('twill lets a strand float over two crossings', () => {
    const m = we({ pattern: 'twill', w: 8, dist: 14, t: 5, lift: 2 }).mesh!; // strand 0 is on top at 0 and 1, below at 2 and 3
    for (const y of [0, 7, 14]) expect(top(m, 0, y)).toBeCloseTo(14.5, 1);
    expect(top(m, -7, 28)).toBeCloseTo(14.5, 1); expect(top(m, 7, 28)).toBeCloseTo(12.5, 1); expect(we({ pattern: 'twill', shift: 4 }).notes.a).toContain('loose');
  });
  it('knitted loops interlock and say so when they cannot', () => {
    expect(we({ pattern: 'knit', w: 6, sw: 26, rh: 18, bulge: 20 }).notes.a).toContain('interlock');
  });
});
describe('Braid', () => {
  const br = (p: any, size: [number, number, number] = [90, 150, 20]) => eng.evaluate(D([['a', 'weave', { pattern: 'braid', dir: 'y', n: 4, bw: 70, len: 110, w: 12, t: 4, lift: 2, pz: 10, ...p }]], size));
  it('is watertight and connected for various strand counts and tight bends', () => {
    for (const p of [{ n: 2 }, { n: 3 }, { n: 5 }, { n: 6, w: 6 }, { len: 60, w: 16 }, { straight: 80 }, { fill: true, groove: 1, dome: 0.5 }, { fill: true, len: 50, w: 18, groove: 1 }]) {
      const r = br(p); expect(r.errors, JSON.stringify(p)).toEqual({}); expect(watertight(r.mesh!), JSON.stringify(p)).toBe(true); expect(r.parts, JSON.stringify(p)).toBe(1);
      expect(r.bounds!.max[0]).toBeCloseTo(35, 0); expect(r.volume).toBeGreaterThan(0);
    }
  });
  it('strands alternate over and under at every crossing, so they are separate with a large lift', () => {
    // 4 strands without contact stay 4 parts; if two were at the same height at a crossing, there would be fewer
    for (const n of [2, 3, 4, 5]) expect(br({ n, t: 1, lift: 4, w: 6, len: 160 }, [90, 300, 20]).parts, 'n=' + n).toBe(n);
  });
  it('edge rounding removes exactly the quarter circle at both top edges', () => {
    // Panel without lift, strands apart: one strand per direction in the window, the crossing counts once
    const one = (er: number, x: any = {}) => eng.evaluate(D([['a', 'weave', { w: 10, dist: 100, t: 6, lift: 0, angle: 0, pz: 10, er, ...x }]], [60, 60, 20]));
    const area = 2 * (1 - Math.PI / 4) * 4, lost = one(0).volume - one(2).volume;
    expect(lost).toBeGreaterThan(area * 98); expect(lost).toBeLessThan(area * 122); expect(watertight(one(2).mesh!)).toBe(true);
    expect(one(2).bounds!.min[2]).toBeCloseTo(7); expect(one(2).bounds!.max[2]).toBeCloseTo(13);
    expect(one(9).notes.a).toContain('5 mm'); // half the strand width
  });
  it('groove position: -1 left, +1 right, same depth and on the same side in both strand directions', () => {
    const S3: [number, number, number] = [60, 60, 20], run = (gp: number, x: any = {}) => eng.evaluate(D([['a', 'weave', { w: 10, dist: 100, t: 6, lift: 0, angle: 0, pz: 10, groove: 2, gw: 2, gp, ...x }]], S3)).mesh!;
    // lowest point of the top side along the cut edge at the border of the plate
    const low = (m: MeshData, edge: 'x' | 'y') => { let z = 99, at = 0; for (let i = 0; i < m.pos.length; i += 3) { const [x, y, h] = m.pos.slice(i, i + 3), [e, u] = edge === 'y' ? [y, x] : [x, y]; if (Math.abs(e - 30) < 0.01 && Math.abs(u) < 4.99 && h > 8 && h < z) { z = h; at = u; } } return [at, z]; };
    for (const [gp, u] of [[-1, -4], [0, 0], [1, 4]]) {
      const m = run(gp), a = low(m, 'y'), b = low(m, 'x');
      expect(a[0]).toBeCloseTo(u, 2); expect(a[1]).toBeCloseTo(11, 2); // strand towards +y: right is +x
      expect(b[0]).toBeCloseTo(-u, 2); expect(b[1]).toBeCloseTo(11, 2); // strand towards +x: right is -y
      expect(watertight(m)).toBe(true);
    }
  });
  it('offset groove stays watertight in the braid, also with edge rounding', () => {
    for (const p of [{ gp: -1 }, { gp: 1, er: 1.5, dome: 0.4 }]) { const r = br({ groove: 1.5, gw: 3, fill: true, ...p }); expect(r.errors).toEqual({}); expect(watertight(r.mesh!)).toBe(true); expect(r.parts).toBe(1); }
  }, 20000);
  it('braid and panel stay watertight when rounded', () => {
    for (const p of [{ er: 1.5 }, { er: 6, fill: true }, { er: 2, fill: true, groove: 1, dome: 0.5, len: 55, w: 16 }, { pattern: 'grid', er: 2, dist: 18, angle: 45 }]) {
      const r = br(p); expect(r.errors).toEqual({}); expect(watertight(r.mesh!), JSON.stringify(p)).toBe(true); expect(r.parts).toBe(1);
    }
  }, 20000); // four large models
  it('also runs along X', () => { const b = br({ dir: 'x' }, [150, 90, 20]).bounds!; expect(b.max[0]).toBeCloseTo(75, 1); expect(b.max[1]).toBeCloseTo(35, 0); });
  it('runs around the edge as one watertight ring that fills the design size', () => {
    for (const p of [{ n: 3, w: 8 }, { n: 4 }, { n: 2, len: 40, w: 9 }]) {
      const r = br({ dir: 'loop', bw: 30, len: 60, w: 7, fill: true, ...p }, [160, 120, 20]); expect(r.errors, JSON.stringify(p)).toEqual({}); expect(watertight(r.mesh!)).toBe(true); expect(r.parts).toBe(1);
      expect(r.bounds!.max[0]).toBeGreaterThan(79); expect(r.bounds!.max[1]).toBeGreaterThan(59); expect(r.volume).toBeLessThan(160 * 120 * 14 * 0.65);
    }
    expect(br({ dir: 'loop', n: 3, t: 1, lift: 4, w: 5, bw: 30, len: 100 }, [160, 120, 20]).errors).toEqual({});
  }, 20000);
  it('weaves two strand widths and stays unchanged without them', () => {
    const g = (p: any) => br({ pattern: 'grid', dist: 23, w: 15, angle: 40, ...p }), same = g({}), two = g({ alt: true, w: 27, w2: 9, flat: 60 });
    expect(g({ alt: true, w2: 15 }).volume).toBeCloseTo(same.volume, 0); expect(two.errors).toEqual({}); expect(watertight(two.mesh!)).toBe(true); expect(two.parts).toBe(1);
  }, 20000);
  it('has no undercut when filled', () => {
    const d = D([['a', 'weave', { pattern: 'braid', n: 4, bw: 70, len: 110, w: 12, t: 4, lift: 2, pz: 10, fill: true, dir: 'y' }]], [90, 150, 20]);
    d.mill = { on: true, flip: false, flatOn: true, flat: 3, ballOn: true, ball: 3, tol: 0.3 }; expect(eng.evaluate(d).mill!.hidden).toBeLessThan(0.003);
  });
});

describe('Frame', () => {
  const fr = (p: any, more: [string, string, any][] = []) => eng.evaluate(D([...more, ['r', 'frame', { thick: 5, ro: 0, ri: 0, eo: 0, ei: 0, ...p }]]));
  const q = 1 - Math.PI / 4;
  it('has the exact volume and full size without rounding', () => {
    const r = fr({}); expect(r.volume).toBeCloseTo((40 * 30 - 30 * 20) * 20, 1); expect(r.bounds).toEqual({ min: [-20, -15, 0], max: [20, 15, 20] }); expect(r.notes).toEqual({});
  });
  it('rounds outer and inner corners', () => { expect(Math.abs(fr({ ro: 8, ri: 4 }).volume - (600 - 4 * q * 64 + 4 * q * 16) * 20)).toBeLessThan(20); });
  it('rounds edges on one side and on both sides', () => {
    const a = fr({}).volume - fr({ eo: 2 }).volume, b = fr({}).volume - fr({ eo: 2, edges: 'both' }).volume;
    expect(a).toBeGreaterThan(q * 4 * 125); expect(a).toBeLessThan(q * 4 * 142); expect(b / a).toBeCloseTo(2, 3);
    const i = fr({}).volume - fr({ ei: 2 }).volume; expect(i).toBeGreaterThan(q * 4 * 98); expect(i).toBeLessThan(q * 4 * 110);
  });
  it('chamfers outer and inner corners exactly', () => {
    expect(fr({ ro: 6, ri: 4, roT: 'chamfer', riT: 'chamfer' }).volume).toBeCloseTo((600 - 2 * 36 + 2 * 16) * 20, 0);
  });
  it('chamfers edges exactly on sharp corners', () => {
    // Truncated pyramids: outer edge inset by 2, opening widened by 2
    const fru = (a: number, b: number, s: number) => 2 * a * b + s * 2 * (a + b) + (4 * s * s) * 2 / 3 * 1, v = fr({}).volume;
    expect(v - fr({ eo: 2, eoT: 'chamfer' }).volume).toBeCloseTo(40 * 30 * 2 - (fru(36, 26, 2) + 0), 0);
    expect(fr({ ei: 2, eiT: 'chamfer' }).volume).toBeCloseTo(v - (fru(30, 20, 2) - 1200), 0);
  });
  it('combines rounding and chamfer in every way, watertight and in one piece', () => {
    const block: [string, string, any] = ['a', 'surface', flat('20')], T = ['round', 'chamfer'];
    for (const roT of T) for (const riT of T) for (const eoT of T) for (const eiT of T) for (const edges of ['top', 'both']) {
      const r = fr({ ro: 7, ri: 3, eo: 2, ei: 1.5, roT, riT, eoT, eiT, edges }, [block]); expect(r.errors).toEqual({}); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true);
    }
  });
  it('limits a large outer chamfer so that it does not cut the frame apart', () => {
    const r = fr({ ro: 14, roT: 'chamfer', eo: 1, ei: 1 }); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true); expect(r.notes.r).toContain('limited');
  });
  it('keeps an outside margin on every side and trims the stack above to the smaller frame', () => {
    const r = fr({ margin: 4 }); expect(r.volume).toBeCloseTo((32 * 22 - 22 * 12) * 20, 1); expect(r.bounds).toEqual({ min: [-16, -11, 0], max: [16, 11, 20] }); expect(r.notes).toEqual({});
    const block: [string, string, any] = ['a', 'surface', flat('20')];
    for (const T of ['round', 'chamfer']) {
      const p = { margin: 4, ro: 5, ri: 2, eo: 2, ei: 1, roT: T, riT: T, eoT: T, eiT: T, edges: 'both' }, a = fr(p, [block]);
      expect(a.parts).toBe(1); expect(watertight(a.mesh!)).toBe(true); expect(a.bounds!.max[0]).toBeCloseTo(16, 3); expect(a.bounds!.min[1]).toBeCloseTo(-11, 3);
      const low = fr({ ...p, full: false, h: 8 }, [block]); expect(low.parts).toBe(1); expect(watertight(low.mesh!)).toBe(true); expect(low.bounds!.max[0]).toBeCloseTo(16, 3);
    }
    // Without trimming, and for anything below the frame in the stack, the design still fills its full size
    expect(fr({ margin: 4, trim: false }, [block]).bounds!.max).toEqual([20, 15, 20]); expect(eng.evaluate(D([['r', 'frame', { margin: 4 }], block])).bounds!.max).toEqual([20, 15, 20]);
    const big = fr({ margin: 90 }); expect(big.errors).toEqual({}); expect(big.volume).toBeGreaterThan(0); expect(big.notes.r).toContain('limited');
    const old: any = D([['r', 'frame', {}]]); delete old.items[0].p.margin; expect(parseDesign(old).items[0].p.margin).toBe(0);
  });
  it('trims only the stack above and merges with it', () => {
    const block: [string, string, any] = ['a', 'surface', flat('20')], p = { ro: 8, ri: 3, eo: 3, ei: 1 };
    const r = fr(p, [block]); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true);
    expect(r.volume).toBeLessThan(24000 - 4 * q * 64 * 20); expect(r.volume).toBeGreaterThan(22000);
    expect(fr({ ...p, trim: false }, [block]).volume).toBeCloseTo(24000, 0);
    expect(eng.evaluate(D([['r', 'frame', p], block])).volume).toBeCloseTo(24000, 0);
  });
  it('can be lower than the content, which stays standing above it in the opening', () => {
    const block: [string, string, any] = ['a', 'surface', flat('20')];
    expect(fr({ full: false, h: 8 }).bounds!.max[2]).toBeCloseTo(8);
    const r = fr({ full: false, h: 8 }, [block]); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true);
    expect(r.volume).toBeCloseTo(30 * 20 * 20 + 600 * 8, 0);
    const q2 = fr({ full: false, h: 8, ro: 6, ri: 3, eo: 2, ei: 2, edges: 'both' }, [block]); expect(q2.parts).toBe(1); expect(watertight(q2.mesh!)).toBe(true);
    expect(fr({ full: false, h: 50 }).notes.r).toContain('limited');
  });
  it('limits values that are too large and stays watertight', () => {
    for (const p of [{ thick: 50, ro: 90, ri: 90, eo: 40, ei: 40 }, { eo: 5, ei: 5, edges: 'both' }, { ro: 1, eo: 3 }]) {
      const r = fr(p, [['a', 'ellipsoid', { w: 60, d: 60, h: 10 }]]); expect(r.errors).toEqual({}); expect(watertight(r.mesh!)).toBe(true);
    }
    expect(fr({ thick: 50 }).notes.r).toContain('limited');
  });
});

describe('Kumiko', () => {
  const k = (p: any) => eng.evaluate(D([['a', 'kumiko', { s: 10, gap: 10, n: 2, w: 1, t: 5, angle: 0, pz: 5, ...p }]]));
  it('has the exact volume as a plain lattice', () => {
    // Lattice lines every 10 mm in a 40 x 30 box: 3 inner lines at x and 3 at y plus half lines on the edges in x
    const r = k({ star: false, gap: 0 }), A = 40 * 30 - 4 * 9 * 1 * (9 * 1); expect(r.errors).toEqual({}); expect(watertight(r.mesh!)).toBe(true);
    expect(r.bounds!.min[2]).toBeCloseTo(2.5); expect(r.bounds!.max[2]).toBeCloseTo(7.5); expect(r.volume).toBeLessThan(A * 5);
    expect(r.volume).toBeCloseTo((40 * 30 - (4 * 9) * (2 * 9 + 2 * 4.5)) * 5, 0);
  });
  it('adds star leaves in one watertight piece at any angle', () => {
    const plain = k({ star: false }).volume;
    for (const angle of [0, 30, 45]) { const r = k({ angle }); expect(r.errors).toEqual({}); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true); expect(r.volume).toBeGreaterThan(plain * 1.2); }
  });
  it('reports a pattern that is too fine', () => { expect(k({ s: 0.1, gap: 0 }).errors.a).toContain('too fine'); });
});

describe('Space-filling curve', () => {
  const c = (p: any, size: any = [40, 30, 20]) => eng.evaluate(D([['a', 'curve', { curve: 'hilbert', n: 2, axis: 'z', fit: 'stretch', margin: 2, w: 2, t: 4, er: 0, round: 0, at: 3, ...p }]], size));
  it('visits every grid point exactly once', () => {
    for (const [k, count, closed] of [['hilbert', 256, false], ['moore', 256, true], ['peano', 6561, false], ['gosper', 2402, false], ['sierpinski', 1024, true]] as const) {
      const p = curvePoints(k, 4); expect(p.length).toBe(count); expect(new Set(p.map((q) => q.map((v) => Math.round(v * 1000)).join())).size).toBe(count);
      const end = Math.hypot(p[0][0] - p.at(-1)![0], p[0][1] - p.at(-1)![1]); if (closed) expect(end).toBeCloseTo(1, 6); else expect(end).toBeGreaterThan(1.5);
    }
  });
  it('fills the area up to the margin and has the exact volume', () => {
    const r = c({}); expect(r.errors).toEqual({}); expect(r.notes).toEqual({}); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true);
    r.bounds!.min.forEach((v, i) => expect(v).toBeCloseTo([-18, -13, 3][i], 3)); r.bounds!.max.forEach((v, i) => expect(v).toBeCloseTo([18, 13, 7][i], 3));
    // 15 stretches: along x with length 34/3, along y with length 24/3; sharp corners keep area = length x width
    const p = curvePoints('hilbert', 2); let l = 2; for (let i = 1; i < p.length; i++) l += Math.abs(p[i][0] - p[i - 1][0]) * (34 / 3) + Math.abs(p[i][1] - p[i - 1][1]) * 8;
    expect(r.volume).toBeCloseTo(l * 2 * 4, 0);
  });
  it('is one watertight piece for every curve, edge shape and plane', () => {
    for (const curve of ['hilbert', 'moore', 'peano', 'gosper', 'sierpinski']) for (const [axis, round, er, erT] of [['z', 100, 1, 'round'], ['x', 50, 0.5, 'chamfer'], ['y', 0, 9, 'round']]) {
      const r = c({ curve, axis, round, er, erT, w: 1.5, at: axis === 'z' ? 3 : -2, fit: 'inside' }, [60, 60, 60]); expect(r.errors).toEqual({}); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true); expect(r.volume).toBeGreaterThan(0);
      const w = { x: 0, y: 1, z: 2 }[axis as 'x']; expect(r.bounds!.max[w] - r.bounds!.min[w]).toBeCloseTo(4, 3);
    }
  });
  it('rounds the upper edges', () => { const v = c({}).volume, q = c({ er: 1 }).volume; expect(q).toBeLessThan(v * 0.96); expect(q).toBeGreaterThan(v * 0.85); });
  it('covers the whole area and limits width and depth', () => {
    for (const curve of ['hilbert', 'gosper', 'sierpinski']) { const r = c({ curve, n: 3, fit: 'cover', margin: 0, w: 1, angle: 20 }); expect(r.bounds!.min[0]).toBeCloseTo(-20); expect(r.bounds!.max[1]).toBeCloseTo(15); }
    const r = c({ curve: 'peano', n: 7, w: 9 }); expect(r.notes.a).toContain('limited to 4'); expect(r.notes.a).toContain('path width'); expect(r.parts).toBe(1); expect(r.bounds!.max[0]).toBeCloseTo(18, 1);
  });
});

describe('Voronoi', () => {
  const v = (p: any, size: any = [80, 60, 20]) => eng.evaluate(D([['a', 'voronoi', { mode: 'walls', seed: 3, s: 14, vary: 40, jitter: 80, w: 2, t: 6, er: 0, erT: 'round', rc: 0, min: 0, edge: 'rect', margin: 0, stretch: 1, angle: 0, axis: 'z', at: 2, ...p }]], size));
  const area = (q: [number, number][]) => q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + (a[0] * b[1] - b[0] * a[1]) / 2; }, 0);
  it('covers the plane without gaps and overlaps', () => {
    const box = planes([[-50, -50], [50, -50], [50, 50], [-50, 50]]);
    for (const seed of [1, 2, 3]) for (const [vary, jitter, stretch] of [[0, 0, 1], [0, 1, 1], [1, 1, 1], [0.5, 0.7, 2.5]]) {
      let sum = 0; for (const c of voronoi({ seed, size: 12, vary, jitter, stretch, angle: 0.4 }, 75)) { let q = c; for (const h of box) q = q.length ? clip(q, h) : q; if (q.length) sum += area(q); }
      expect(sum).toBeCloseTo(10000, 3);
    }
  });
  it('gives walls of the right size in one watertight piece', () => {
    for (const p of [{}, { er: 0.8, rc: 3 }, { er: 0.8, erT: 'chamfer', rc: 1, edge: 'round' }, { edge: 'open', rc: 2 }, { stretch: 2.5, angle: 30, vary: 100, jitter: 100, rc: 40 }]) {
      const r = v(p); expect(r.errors).toEqual({}); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true);
      r.bounds!.min.forEach((x, i) => expect(x).toBeCloseTo([-40, -30, 2][i], 1)); r.bounds!.max.forEach((x, i) => expect(x).toBeCloseTo([40, 30, 8][i], 1));
    }
  });
  it('changes with the seed and stays the same for the same seed', () => { const a = v({}).volume; expect(v({ seed: 4 }).volume).not.toBeCloseTo(a, 1); expect(v({}).volume).toBe(a); });
  it('rounding removes material at the edges and adds it in the inner corners', () => { const a = v({}).volume; expect(v({ er: 1 }).volume).toBeLessThan(a); expect(v({ rc: 4 }).volume).toBeGreaterThan(a); });
  it('fills the cells as separate stones, also standing upright', () => {
    const r = v({ mode: 'cells', er: 3, rc: 2 }); expect(r.errors).toEqual({}); expect(r.parts).toBeGreaterThan(15); expect(watertight(r.mesh!)).toBe(true); expect(r.bounds!.max[0]).toBeCloseTo(40, 1);
    const x = v({ axis: 'x', at: -3 }, [20, 80, 60]); expect(x.parts).toBe(1); expect(x.bounds!.min[0]).toBeCloseTo(-3); expect(x.bounds!.max[0]).toBeCloseTo(3); expect(x.volume).toBeGreaterThan(0);
  });
  it('walls and stones without rounding add up to the whole plate', () => { const a = v({ edge: 'open' }).volume, b = v({ edge: 'open', mode: 'cells' }).volume; expect((a + b) / (80 * 60 * 6)).toBeCloseTo(1, 2); });
  it('leaves out very small cells', () => { expect(v({ mode: 'cells', min: 6 }).parts).toBeLessThan(v({ mode: 'cells' }).parts); expect(v({ min: 6 }).volume).toBeGreaterThan(v({}).volume); });
  it('reports cells that are too small', () => { expect(v({ s: 0.5 }).errors.a).toContain('Too many'); expect(v({ mode: 'cells', w: 30 }).errors.a).toContain('wider'); });
});

describe('Height quantization', () => {
  const run = (src: [string, string, any][], p: any, size: any = [40, 30, 20]) => eng.evaluate(D([...src, ['q', 'quantize', { a: src.at(-1)![0], step: 4, er: 0, erT: 'round', min: 0, ...p }]], size));
  const flatTops = (r: any, step: number) => { const z = new Set<number>(); const { pos, idx } = r.mesh; for (let i = 0; i < idx.length; i += 3) { const q = [0, 1, 2].map((k) => pos[idx[i + k] * 3 + 2]); if (Math.max(...q) - Math.min(...q) < 1e-4) z.add(+q[0].toFixed(3)); } for (const v of z) expect(Math.abs(v / step - Math.round(v / step))).toBeLessThan(1e-3); return z; };
  const ramp: [string, string, any] = ['a', 'surface', { formula: { preset: '', f: '10 + x/2', params: {} } }];
  it('turns a ramp into steps of the right height', () => {
    const r = run([ramp], {}); expect(r.errors).toEqual({}); expect(watertight(r.mesh!)).toBe(true); expect(flatTops(r, 4).size).toBe(6);
    expect(r.volume).toBeCloseTo(40 * 30 * 10, -2); expect(r.bounds!.max[2]).toBeCloseTo(20);
  });
  it('rounds and chamfers the upper edges', () => {
    const v = run([ramp], {}).volume; for (const erT of ['round', 'chamfer']) { const r = run([ramp], { er: 1, erT }); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true); expect(r.volume).toBeLessThan(v - 20); expect(r.volume).toBeGreaterThan(v * 0.95); }
  });
  it('removes small islands and fills small holes', () => {
    const base: [string, string, any] = ['a', 'extrude', { shape: 'rect', axis: 'z', w: 60, h: 60, full: false, len: 8, pz: 4 }];
    const pin: [string, string, any] = ['b', 'extrude', { shape: 'rect', axis: 'z', w: 5, h: 5, full: false, len: 16, pz: 8 }];
    const up = [base, pin, ['c', 'boolean', { mode: 'union', a: 'a', b: 'b' }]] as [string, string, any][], down = [base, pin, ['c', 'boolean', { mode: 'subtract', a: 'a', b: 'b' }]] as [string, string, any][];
    expect(run(up, { min: 20 }).bounds!.max[2]).toBeCloseTo(16); expect(run(up, { min: 30 }).bounds!.max[2]).toBeCloseTo(8);
    expect(run(down, { min: 20 }).volume).toBeCloseTo((1200 - 25) * 8, 0); expect(run(down, { min: 30 }).volume).toBeCloseTo(1200 * 8, 0);
  });
  it('leaves no undercuts', () => {
    const r = run([['a', 'ellipsoid', { w: 24, d: 24, h: 16, pz: 10 }]], { er: 0.5 }); expect(r.errors).toEqual({}); expect(watertight(r.mesh!)).toBe(true);
    const slab = Math.PI * 12 * 12 * 6; expect(r.volume).toBeGreaterThan(slab); // the lower half is filled down to the bottom of the object
  });
  it('reports too many steps', () => { expect(run([ramp], { step: 0.01 }).errors.q).toContain('200'); });
});

describe('Fractals', () => {
  const one = (kind: string, p: any, size: any = [60, 50, 20], res = 1) => eng.evaluate(D([['a', kind, { ...KINDS[kind].make(size), ...p }]], size, res));
  it('fills the height range of a relief and a terrain', () => {
    for (const [k, p] of [['relief', {}], ['relief', { set: 'julia', look: 'lines' }], ['relief', { power: 4, invert: true }], ['terrain', {}], ['terrain', { type: 'hills', axis: 'x' }], ['terrain', { type: 'billows', stretch: 4, invert: true }]] as const) {
      const r = one(k, { base: 3, depth: 10, ...p }); expect(r.errors).toEqual({}); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true); expect(r.volume).toBeGreaterThan(0);
      if (!('axis' in p)) { expect(r.bounds!.max[2]).toBeLessThanOrEqual(13.001); expect(r.bounds!.max[2]).toBeGreaterThan(9); }
    }
    const a = one('terrain', { seed: 1 }).volume; expect(one('terrain', { seed: 2 }).volume).not.toBeCloseTo(a, 0); expect(one('terrain', { seed: 1 }).volume).toBe(a);
  });
  it('has the exact area of the known shapes', () => {
    const f = (p: any, size = [90, 90, 20]) => one('fractal', { mode: 'filled', er: 0, t: 2, margin: 0, w: 0.05, ...p }, size).volume / 2;
    for (const n of [1, 2, 3]) expect(f({ shape: 'carpet', n }) / (8100 * (8 / 9) ** n)).toBeCloseTo(1, 4);
    const side = 90, tri = (Math.sqrt(3) / 4) * side * side; for (const n of [1, 3]) expect(f({ shape: 'triangle', n }) / (tri * 0.75 ** n)).toBeCloseTo(1, 1);
    // Snowflake: 1 + 1/3 * sum of (4/9)^k times the triangle; from depth 1 it is 4/3 of the side high
    const s = (90 / (4 / 3)) / (Math.sqrt(3) / 2), t0 = (Math.sqrt(3) / 4) * s * s; expect(f({ shape: 'koch', n: 3 }) / (t0 * (1 + (1 / 3) * (1 + 4 / 9 + 16 / 81)))).toBeCloseTo(1, 3);
  });
  it('builds every shape watertight with rounded edges', () => {
    for (const shape of ['koch', 'triangle', 'carpet', 'tree']) for (const mode of ['lines', 'filled']) for (const erT of ['round', 'chamfer']) {
      const r = one('fractal', { shape, mode, erT, n: 3, er: 0.6, w: 1.6 }, [120, 120, 20]); expect(r.errors).toEqual({}); expect(watertight(r.mesh!)).toBe(true); if (shape !== 'carpet' || mode === 'filled') expect(r.parts).toBe(1);
      expect(r.bounds!.min[0]).toBeGreaterThan(-55.1); expect(r.bounds!.max[2]).toBeCloseTo(6);
    }
    for (const p of [{ sides: 4, inward: true }, { sides: 6, full: true, angle: 20 }, { shape: 'tree', b: 3, n: 12, vary: 100 }]) { const r = one('fractal', { n: 3, ...p }, [120, 90, 20]); expect(r.errors).toEqual({}); expect(watertight(r.mesh!)).toBe(true); }
  });
  it('stops at the largest depth', () => { expect(one('fractal', { shape: 'carpet', n: 8 }).notes.a).toContain('limited to 5'); });
});

describe('Milling check', () => {
  const run = (items: [string, string, any][], mill: any) => {
    const d = D(items); d.mill = { on: true, flip: false, flatOn: true, flat: 6, ballOn: false, ball: 6, tol: 0.3, ...mill };
    const r = eng.evaluate(d); expect(r.errors).toEqual({}); return r.mill!;
  };
  // Block with a continuous slot along y, slot floor at z = 10
  const slot = (w: number): [string, string, any][] => [['a', 'surface', flat('20')], ['b', 'extrude', { shape: 'rect', axis: 'y', w, h: 20, pz: 20 }], ['c', 'boolean', { a: 'a', b: 'b' }]];
  it('a smooth block is clear', () => { const m = run([['a', 'surface', flat('12')]], {}); expect(m.narrow + m.hidden).toBe(0); });
  it('a slot wider than the flat end mill works, a narrower one does not', () => {
    const ok = run(slot(8), {}); expect(ok.narrow + ok.hidden).toBeLessThan(0.002);
    const no = run(slot(4), {}); expect(no.narrow).toBeGreaterThan(0.1); expect(no.hidden).toBeLessThan(0.002);
    expect(run(slot(4), { flat: 3 }).narrow).toBeLessThan(0.002);
  });
  it('the ball end mill leaves the slot corners, the flat end mill clears them', () => {
    const ball = run(slot(12), { flatOn: false, ballOn: true }).narrow; expect(ball).toBeGreaterThan(0.01); expect(ball).toBeLessThan(0.2);
    expect(run(slot(12), { ballOn: true }).narrow).toBeLessThan(0.002);
  });
  it('the ball end mill fits into a wave with a larger radius', () => {
    const w = (l: number) => run([['a', 'surface', flat(`10+3*sin(tau*x/${l})`)]], { flatOn: false, ballOn: true }).narrow;
    expect(w(20)).toBeLessThan(0.002); expect(w(8)).toBeGreaterThan(0.1); // radius in the valley 3.4 mm versus 0.5 mm
  });
  it('a cross hole is an undercut, a pocket below only works with flipping', () => {
    const hole: [string, string, any][] = [['a', 'surface', flat('20')], ['b', 'extrude', { axis: 'y' }], ['c', 'boolean', { a: 'a', b: 'b' }]];
    expect(run(hole, {}).hidden).toBeGreaterThan(0.1); expect(run(hole, { flip: true }).hidden).toBeGreaterThan(0.1);
    const pocket: [string, string, any][] = [['a', 'surface', flat('20')], ['b', 'extrude', { shape: 'rect', axis: 'y', w: 10, h: 10, pz: 0 }], ['c', 'boolean', { a: 'a', b: 'b' }]];
    expect(run(pocket, {}).hidden).toBeGreaterThan(0.03); const f = run(pocket, { flip: true }); expect(f.hidden + f.narrow).toBeLessThan(0.002);
  });
  it('examples with the milling check stay fast', () => {
    for (const ex of EXAMPLES.slice(0, 6)) for (const flip of [false, true]) {
      const d = { ...ex, mill: { on: true, flip, flatOn: true, flat: 6, ballOn: true, ball: 6, tol: 0.3 } }, t0 = performance.now(), m = eng.evaluate(d).mill!;
      console.log(ex.name, flip ? 'both sides' : 'above', Math.round(performance.now() - t0) + ' ms', 'narrow', (m.narrow * 100).toFixed(1), 'hidden', (m.hidden * 100).toFixed(1));
    }
  }, 60000);
});

describe('Turing pattern and sunflower spiral', () => {
  const one = (p: any, size: any = [80, 60, 20], res = 1) => eng.evaluate(D([['a', 'turing', { ...KINDS.turing.make(size), ...p }]], size, res));
  it('builds closed solids for every look, direction and axis', () => {
    for (const look of ['soft', 'walls']) for (const flow of ['free', 'lines', 'rings', 'rays', 'swirl']) { const r = one({ look, flow, base: 3, depth: 8 }); expect(r.errors).toEqual({}); expect(r.parts).toBe(1); expect(watertight(r.mesh!)).toBe(true); expect(r.bounds!.max[2]).toBeCloseTo(11, 0); }
    for (const axis of ['x', 'y']) { const r = one({ look: 'walls', axis }); expect(r.errors).toEqual({}); expect(watertight(r.mesh!)).toBe(true); }
  });
  it('keeps the share of the raised area and the pattern at any resolution', () => {
    const f = (share: number, res = 1) => one({ look: 'walls', share, s: 8, base: 0, depth: 5, er: 0 }, [120, 120, 20], res).volume / (120 * 120 * 5);
    for (const q of [25, 50, 75]) expect(Math.abs(f(q) - q / 100)).toBeLessThan(0.06); expect(Math.abs(f(50, 2) - f(50))).toBeLessThan(0.01);
    expect(one({ s: 0.5 }, [400, 400, 20]).errors.a).toContain('too close');
  });
  it('spaces the copies evenly and lets them grow, tilt and drop', () => {
    const q = sunflower(200, 10, 2.39996, 0, 1, 1); let least = Infinity; q.forEach((a, i) => q.slice(0, i).forEach((b) => { least = Math.min(least, Math.hypot(a.r * Math.cos(a.angle) - b.r * Math.cos(b.angle), a.r * Math.sin(a.angle) - b.r * Math.sin(b.angle))); })); expect(least).toBeGreaterThan(8); expect(least).toBeLessThan(10.5);
    for (const axis of ['x', 'y', 'z']) {
      const r = eng.evaluate(D([['a', 'ellipsoid', { ...KINDS.ellipsoid.make([200, 200, 200]), w: 6, d: 6, h: 6 }], ['b', 'spiral', { ...KINDS.spiral.make([200, 200, 200]), a: 'a', count: 20, dist: 12, s0: 100, s1: 100, tilt0: 20, tilt1: 60, axis }]], [200, 200, 200]));
      expect(r.errors).toEqual({}); expect(r.parts).toBe(20); expect(watertight(r.mesh!)).toBe(true); expect(r.volume / (36 * Math.PI)).toBeGreaterThan(18.5); expect(r.volume / (36 * Math.PI)).toBeLessThan(20.1);
    }
  });
});
describe('Languages and display', () => {
  it('the tint from below only looks at areas that face down', () => {
    const pos = [0, 0, 2, 0, 0, 5, 0, 0, 9, 0, 0, 0], nor = [0, 0, -1, 0, 0, -1, 0, 0, 1, 1, 0, 0]; expect(heightRange(pos, nor, true)).toEqual([2, 5]); expect(heightRange(pos, nor)).toEqual([9, 9]); expect(heightRange([0, 0, 3], [1, 0, 0], true)).toEqual([0, 0]);
  });
  it('measures the height tint only on surfaces that face upwards', () => {
    expect(heightRange([0, 0, 0, 0, 0, 5, 0, 0, 9, 0, 0, 12], [0, 0, -1, 0, 0, 1, 0, 0, 0.9, 1, 0, 0])).toEqual([5, 9]); expect(heightRange([], [])).toEqual([0, 0]);
  });
});
describe('Languages', () => {
  const flatten = (o: any, at = ''): [string, string][] => Object.entries(o).flatMap(([k, v]): [string, string][] => (typeof v === 'string' ? [[at + k, v]] : flatten(v, at + k + '.')));
  const en = new Map(flatten(LANGS.en)), codes = Object.keys(LANGS) as Lang[], holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  const inEach = (fn: (l: Lang) => void) => { try { for (const l of codes) { setLang(l); fn(l); } } finally { setLang('en'); } };
  it('English is the default, unknown values change nothing', () => { expect(lang()).toBe('en'); setLang('xx'); setLang(null); expect(lang()).toBe('en'); expect(t('stack.usedIn', { name: 'A' })).toBe('used in A'); });
  it('every language has the same keys and placeholders', () => {
    for (const l of codes) { const m = new Map(flatten(LANGS[l])); expect([...m.keys()].sort(), l).toEqual([...en.keys()].sort()); for (const [k, v] of m) { expect(v.trim(), k).not.toBe(''); expect(holes(v), l + ' ' + k).toEqual(holes(en.get(k)!)); } }
  });
  it('every key named in the code exists', () => {
    const src = Object.values(import.meta.glob('../src/*.ts', { query: '?raw', import: 'default', eager: true })).join('\n') as string, heads = new Set([...en.keys()].map((k) => k.split('.')[0]));
    const used = [...src.matchAll(/'([a-zA-Z]+)\.([a-zA-Z]+)'/g)].filter((m) => heads.has(m[1])).map((m) => m[1] + '.' + m[2]);
    expect(used.length).toBeGreaterThan(100); expect(used.filter((k) => !en.has(k))).toEqual([]);
    const plain = /^(app|view|design|resolution|optimize|result|mill|action|stack|formula|toast|error|note|syntax)\./, dynamic = /^(view|resolution)\.|^formula\.(min|max)$/;
    expect([...en.keys()].filter((k) => plain.test(k) && !dynamic.test(k) && !used.includes(k))).toEqual([]);
  });
  it('item types, presets and examples are fully named', () => {
    for (const [k, K] of Object.entries(KINDS)) {
      const need = ['label', 'about', ...K.fields.flatMap((f) => [`fields.${f.key}`, ...(f.hint ? [`hints.${f.key}`] : []), ...(f.group ? [`groups.${f.group}`] : []), ...(f.type === 'select' ? f.options.map((o) => `options.${f.key}.${o}`) : [])])];
      expect(need.filter((x) => !en.has(`kinds.${k}.${x}`)), k).toEqual([]);
    }
    for (const q of [...SURFACES, ...VOLUMES, ...WARPS]) expect(en.has('presets.' + q.id), q.id).toBe(true);
    for (const e of EXAMPLES) { const id = exampleByName(e.name)!; expect(en.has(`examples.${id}.about`)).toBe(true); for (const i of e.items) expect(en.has(`examples.${id}.items.${i.id}`), id + i.id).toBe(true); }
  });
  it('formulas of presets and examples match their sliders and stay the same in every language', () => {
    const val = (f: any) => compile(f.f, 'xyz').bind(Object.fromEntries(Object.entries<any>(f.params).map(([k, v]) => [k, v.value])), [100, 80, 20])(7, 11, 5);
    const all = () => [...[...SURFACES, ...VOLUMES, ...WARPS].map(fromPreset), ...EXAMPLE_IDS.map(example).map(resolveGlobals).flatMap((e) => e.items.flatMap((i) => (i.kind === 'copy' ? [] : [i.p.formula])).filter(Boolean))], want = all().map(val);
    inEach((l) => { all().forEach((f, i) => { expect([...compile(f.f, 'xyz').params].sort(), l + f.f).toEqual(Object.keys(f.params).sort()); expect(val(f)).toBeCloseTo(want[i], 9); }); });
    try { setLang('de'); expect(fromPreset(SURFACES[0]).f).toBe('height + amplitude*sin(tau*x/length)'); expect(example('weave').name).toBe('Geflecht'); expect(exampleByName('Weave')).toBe('weave'); } finally { setLang('en'); }
  });
  it('formulas of parametric copies match their sliders', () => { for (const id of EXAMPLE_IDS) for (const i of resolveGlobals(example(id)).items) if (i.kind === 'copy') for (const k of COPY) expect([...compile(i.p[k].f, 'ijk').params].sort(), id + k).toEqual(Object.keys(i.p[k].params).sort()); });
  it('messages from the 3D core arrive in the chosen language', () => {
    const msg = () => eng.evaluate(D([['a', 'surface', flat('2+')], ['c', 'warp', { a: '' }]])).errors;
    expect(msg()).toEqual({ a: 'The formula is not complete yet', c: 'Please choose an object.' });
    try { setLang('de'); expect(msg()).toEqual({ a: 'Die Formel ist noch nicht vollständig', c: 'Bitte ein Objekt wählen.' }); } finally { setLang('en'); }
  });
});
