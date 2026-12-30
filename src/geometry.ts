/** Turns a design into a closed solid. Runs in the worker and in the tests. */
import { optimize } from './optimize';
import { fmt, t as tr } from './i18n';
import type { Manifold as M, ManifoldToplevel, CrossSection } from 'manifold-3d';
import { CURVES, INNER, corners, curvePoints, extend, sweepPath, widest, type Pt } from './curves';
import { compile } from './formula';
import { carpet, koch, tree, triangle } from './fractals';
import { escape, soften, terrain, type Grid } from './relief';
import { carving, type Carving } from './carving';
import { sunflower, turing, turingCost } from './turing';
import { Lofts, clip, planes, shrink, voronoi, type Pt as Point } from './voronoi';
import { checkMill, type MillResult } from './mill';
import { COPY, consumed, refsOf, resolveGlobals, type Axis, type Design, type Item, type Mill } from './model';

type V3 = [number, number, number];
const IX: Record<Axis, number> = { x: 0, y: 1, z: 2 };
/** Local axes (u, v, w) to world axes: w is the chosen axis, u and v are the other two in alphabetical order. */
const FRAME: Record<Axis, V3> = { x: [1, 2, 0], y: [0, 2, 1], z: [0, 1, 2] };
const MAX_TRI = 1_500_000;

export interface MeshData { pos: Float32Array; nor: Float32Array; idx: Uint32Array }
export interface Result {
  mesh: MeshData | null; ghost: MeshData | null;
  volume: number; tris: number; /** triangles before optimizing the mesh */ full: number; parts: number; bounds: { min: V3; max: V3 } | null;
  /** Separate, more finely divided mesh with the classification per vertex */
  mill: (MeshData & MillResult) | null;
  errors: Record<string, string>; notes: Record<string, string>;
  /** Id of the mesh and the milling mesh: same number, same content */
  meshId: number; millId: number;
}
type Shape = Pick<Result, 'mesh' | 'volume' | 'tris' | 'full' | 'parts' | 'bounds'>;
/** A computed item. The note is a function so that it appears in the new language after a language switch. */
interface Entry { m: M; tris: number; note?: () => string }

/** Cross line of a strand: center, direction across the strand, height; `max` shortens the side `side`. */
interface Row { x: number; y: number; nx: number; ny: number; z: number; max?: number; side?: number }
interface Cross { us: number[]; top: (u: number) => number; bottom: (u: number) => number; /** fixed bottom edge */ fill: number | null }

/** Operations that, outside the design box, only change things that stay outside afterwards. */
const LOCAL = new Set(['boolean', 'mirror', 'invert']);
/** This many triangles stay in memory for earlier settings, so that undo, showing and hiding are instant. */
const KEEP_TRIS = 1_000_000;

/** Remembers results and drops the least recently used ones once the limit is exceeded. */
class Lru<T> {
  private map = new Map<string, T>();
  constructor(private limit: number, private weight: (v: T) => number, private drop: (v: T) => void = () => {}) {}
  get(k: string) { const v = this.map.get(k); if (v !== undefined) { this.map.delete(k); this.map.set(k, v); } return v; }
  set(k: string, v: T) { this.map.set(k, v); return v; }
  /** Entries in `used` always stay. */
  trim(used?: Set<string>) {
    let sum = 0; for (const v of this.map.values()) sum += this.weight(v);
    for (const [k, v] of this.map) { if (sum <= this.limit) break; if (used?.has(k)) continue; sum -= this.weight(v); this.map.delete(k); this.drop(v); }
  }
}

export class Engine {
  private cache = new Lru<Entry>(KEEP_TRIS, (e) => e.tris + 1000, (e) => e.m.delete());
  private shapes = new Lru<{ id: number; r: Shape }>(KEEP_TRIS, (q) => q.r.tris + 1000);
  private mills = new Lru<{ id: number; r: MeshData & MillResult }>(KEEP_TRIS, (q) => q.r.idx.length / 3 + 1000);
  private ids = new Map<string, number>();
  private serial = 0;
  constructor(private wasm: ManifoldToplevel) {}

  /** Short number for a long key. Otherwise nested keys would grow with every operation. */
  private id(key: unknown) {
    const k = JSON.stringify(key); let n = this.ids.get(k);
    if (n === undefined) this.ids.set(k, (n = ++this.serial));
    return String(n);
  }

  /**
   * With `solo`, only this one object is in the result, even if it is hidden or used by an operation.
   * `draft` omits the number of parts for the preview. The meshes in the result belong to the cache and must not be modified.
   */
  evaluate(design: Design, selected?: string, solo?: string, draft = false): Result {
    const d = resolveGlobals(design);
    const { Manifold } = this.wasm;
    const errors: Record<string, string> = {}, notes: Record<string, string> = {};
    const used = new Set<string>(), out = new Map<string, M>(), keys = new Map<string, string>(), broken: M[] = [];
    // Items whose parts outside the box are never visible may leave those parts out
    const local = new Map<string, boolean>();
    for (const it of [...d.items].reverse()) local.set(it.id, d.items.every((q) => !refsOf(q).includes(it.id) || (LOCAL.has(q.kind) && local.get(q.id) === true)));
    for (const it of d.items) {
      const inside = (it.kind === 'weave' || it.kind === 'repeat' || it.kind === 'copy') && local.get(it.id)!;
      const key = this.id([it.kind, it.p, d.size, d.res, inside, refsOf(it).map((r) => keys.get(r) ?? '')]);
      keys.set(it.id, key);
      let q = this.cache.get(key);
      if (!q) {
        const temp = new Set<M | CrossSection>(), inputs = new Set<unknown>(out.values());
        const t = <T extends M | CrossSection>(v: T) => (temp.add(v), v);
        let m: M, note: Entry['note'];
        try { m = this.build(it, d, out, t, (s) => (note = s), inside); q = { m, tris: m.numTri(), note }; }
        catch (e) { errors[it.id] = e instanceof Error ? e.message : String(e); m = new Manifold(emptyMesh(this.wasm)); }
        temp.delete(m);
        for (const v of temp) if (!inputs.has(v)) v.delete();
        if (inputs.has(m)) { m = m.translate(0, 0, 0); if (q) q.m = m; } // own handle, so that nothing is freed twice
        // Do not keep failed items, otherwise their message would be lost on the next run
        if (q) this.cache.set(key, q); else { broken.push(m); q = { m, tris: 0 }; }
      }
      used.add(key);
      if (q.note) notes[it.id] = q.note();
      out.set(it.id, q.m);
    }

    const eaten = consumed(d.items);
    const shown = d.items.filter((i) => (solo ? i.id === solo : !i.hidden && !eaten.has(i.id)));
    const shape = this.shape(shown, d, out, keys, errors, draft, !solo && d.mill?.on && (d.mill.flatOn || d.mill.ballOn) ? d.mill : undefined, used);
    const res: Result = { ...shape.r, ghost: null, mill: shape.mill?.r ?? null, errors, notes, meshId: shape.id, millId: shape.mill?.id ?? 0 };
    const sel = d.items.find((i) => i.id === selected);
    if (sel && !solo && (sel.hidden || eaten.has(sel.id))) res.ghost = this.shape([sel], d, out, keys, errors, true).r.mesh;
    broken.forEach((m) => m.delete());
    this.cache.trim(used); this.shapes.trim(); this.mills.trim();
    if (this.ids.size > 20_000) this.ids.clear(); // the numbers keep counting, old entries simply age out
    return res;
  }

  /** Unites the objects, clips them to the box and turns the result into the mesh for view and export. */
  private shape(items: Item[], d: Design, out: Map<string, M>, keys: Map<string, string>, errors: Record<string, string>, draft: boolean, mill?: Mill, used?: Set<string>) {
    const { Manifold } = this.wasm, tol = used && d.optimize?.on && !d.optimize.late ? Math.max(d.optimize.tol, 0) : 0, parts = items.map((i) => (errors[i.id] ? 0 : keys.get(i.id)));
    const key = this.id(['shape', draft, d.size, d.res, parts, tol]), fullKey = this.id(['full', d.size, d.res, parts]);
    const millKey = mill && this.id(['mill', key, mill]);
    let hit = this.shapes.get(key), cut = millKey ? this.mills.get(millKey) : undefined;
    if (hit && (cut || !mill || !hit.r.mesh)) return { ...hit, mill: cut };

    // A frame trims everything above it in the stack, so that nothing sticks out through its rounded edges
    const temp: M[] = [], keep = (m: M) => (temp.push(m), m);
    const unite = () => {
      let top: M[] = [];
      for (const it of items) {
        if (it.kind === 'frame' && it.p.trim && top.length && !errors[it.id])
          top = [keep(keep(Manifold.union(top)).intersect(keep(this.frameInside(it.p, d))))];
        top.push(out.get(it.id)!);
      }
      const all = keep(Manifold.union(top)), B = all.boundingBox(), S = d.size, eps = 1e-5;
      const fits = [0, 1, 2].every((i) => B.min[i] >= (i < 2 ? -S[i] / 2 : 0) - eps && B.max[i] <= (i < 2 ? S[i] / 2 : S[2]) + eps);
      return fits ? all : keep(all.intersect(keep(this.box(S)))); // Clipping costs as much as uniting
    };
    // The complete model stays in memory while optimizing, so that moving the slider only repeats the last step
    let whole = tol ? this.cache.get(fullKey)?.m : undefined;
    if (!whole) { whole = unite(); if (tol) { whole.numTri(); temp.splice(temp.indexOf(whole), 1); this.cache.set(fullKey, { m: whole, tris: whole.numTri() }); } }
    if (tol) used!.add(fullKey);
    let model = whole;
    if (tol && !whole.isEmpty()) { const less = keep(optimize(this.wasm, whole, tol)); if (!less.isEmpty()) model = less; }
    if (!hit) {
      const r: Shape = { mesh: null, volume: 0, tris: 0, full: 0, parts: 0, bounds: null };
      if (!model.isEmpty()) {
        r.volume = model.volume(); r.tris = model.numTri(); r.full = whole.numTri();
        const bb = model.boundingBox();
        r.bounds = { min: [...bb.min] as V3, max: [...bb.max] as V3 };
        if (!draft) { const parts = model.decompose(); r.parts = parts.length; parts.forEach((p) => p.delete()); }
        r.mesh = toMesh(model);
      }
      hit = this.shapes.set(key, { id: ++this.serial, r });
    }
    if (mill && hit.r.mesh) {
      const len = Math.max(d.res * 1.5, 1, Math.sqrt((model.surfaceArea() * 2.5) / 500_000));
      const fine = keep(model.refineToLength(len)), m = toMesh(fine);
      cut = this.mills.set(millKey!, { id: ++this.serial, r: { ...m, ...checkMill(m, d.size, mill) } });
    }
    temp.forEach((m) => m.delete());
    return { ...hit, mill: cut };
  }

  /**
   * Unites n identical copies, each offset by `step`. Two halves that are already united are joined each time,
   * so the work at the overlaps does not have to be repeated for every copy. `extra` is added on top.
   */
  private row(unit: M, n: number, step: V3, t: <T extends M | CrossSection>(v: T) => T, extra?: M): M {
    const at = (m: M, k: number) => (k ? t(m.translate(step[0] * k, step[1] * k, step[2] * k)) : m);
    let block = unit, size = 1, sum = extra, done = 0;
    for (;;) {
      if (n & size) { const q = at(block, done); sum = sum ? t(sum.add(q)) : q; sum.numTri(); done += size; }
      if (done >= n) return sum!;
      block = t(block.add(at(block, size))); block.numTri(); size *= 2;
    }
  }

  private box(s: V3, margin = 0) {
    const c = this.wasm.Manifold.cube([s[0] + 2 * margin, s[1] + 2 * margin, s[2]], true);
    const r = c.translate(0, 0, s[2] / 2); c.delete(); return r;
  }

  /** Sweeps a strand cross-section along a series of cross lines. `ylim` limits the piece in y, so that tight bends do not fold over on the inside. `map` bends the finished piece in the plane. */
  private sweep(rows: Row[], c: Cross, ylim?: [number, number], map?: (x: number, y: number) => [number, number]): M {
    const J = c.us.length, W = 2 * J, v = new Float32Array(rows.length * W * 3), t: number[] = [], e = 0.03;
    rows.forEach((r, i) => c.us.forEach((u0, j) => {
      let u = u0;
      if (r.max && Math.abs(u) > r.max && u * r.side! > 0) u = r.max * Math.sign(u);
      let y = r.y + u * r.ny;
      if (ylim) {
        const [a, b] = ylim;
        if (y > b) { if (r.ny) u = (b - r.y) / r.ny; y = b; } else if (y < a) { if (r.ny) u = (a - r.y) / r.ny; y = a; }
        // Let the end faces stick out a little, so that neighboring pieces merge reliably
        if (y > b - 1e-6) y = b + e; else if (y < a + 1e-6) y = a - e;
      }
      let x = r.x + u * r.nx; if (map) [x, y] = map(x, y);
      const top = r.z + c.top(u), low = c.fill ?? r.z + c.bottom(u), k = (i * W + j) * 3;
      v.set([x, y, Math.max(top, low + 0.2)], k); v.set([x, y, low], k + J * 3);
    }));
    const quad = (a: number, b: number, q: number, d: number) => t.push(a, b, q, a, q, d);
    for (let i = 0; i + 1 < rows.length; i++) {
      const o = i * W, n = o + W;
      for (let j = 0; j + 1 < J; j++) { quad(o + j, o + j + 1, n + j + 1, n + j); quad(o + J + j + 1, o + J + j, n + J + j, n + J + j + 1); }
      quad(o + J, o, n, n + J); quad(o + J - 1, o + W - 1, n + W - 1, n + J - 1);
    }
    const z = (rows.length - 1) * W;
    for (let j = 0; j + 1 < J; j++) { quad(J + j, J + j + 1, j + 1, j); quad(z + j, z + j + 1, z + J + j + 1, z + J + j); }
    return new this.wasm.Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: v, triVerts: new Uint32Array(t) }));
  }
  /**
   * Flat braid: n identical strands swing between the edges with a phase offset. Two strands meet at θ = π/2 ± πk/n,
   * where each one alternates between over and under. A strand consists of a forward and a return path, everything else is shifted copies.
   */
  private braid(p: any, d: Design, cross: Cross, t: <T extends M | CrossSection>(v: T) => T, note: (s: () => string) => void, inside: boolean): M {
    const loop = p.dir === 'loop' ? this.edgePath(d.size, p.bw) : null, turns = loop ? Math.max(1, Math.round(loop.length / Math.max(p.len, 5))) : 0;
    const n = Math.max(2, Math.round(p.n)), L = loop ? loop.length / turns : Math.max(p.len, 5), A = Math.max((p.bw - p.w) / 2, 0.5), hw = p.w / 2, span = p.dir === 'x' ? d.size[0] : d.size[1];
    const k = Math.min(Math.max((p.straight / 100) * 0.98, 0.001), 0.98), as = Math.asin(k), dy = L / (2 * Math.PI);
    const R = dy * dy / ((A * k) / Math.sqrt(1 - k * k) / as); // bend radius at the turning point
    const height = (th: number) => {
      const f = ((th + Math.PI / 2) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), up = f <= Math.PI, a = Math.abs(Math.PI - f), b = Math.PI - a, g = Math.PI / n;
      const h = a < g ? -Math.sin((n * a) / 2) : b < g ? (n & 1 ? 1 : -1) * Math.sin((n * b) / 2) : Math.cos(n * a);
      return p.lift * Math.sin((Math.PI / 2) * h) * (up ? 1 : -1); // flat over a slightly wider stretch at the crossings
    };
    const m = clampInt(Math.hypot(4 * A, L) / 2 / Math.max(d.res, 0.3), 24, 400);
    const leg = (t0: number, inner0: number, map?: (x: number, y: number) => [number, number]) => {
      const rows: Row[] = Array.from({ length: m + 1 }, (_, i) => {
        const th = t0 + (Math.PI * i) / m, end = i === 0 || i === m, dx = end ? 0 : (A * k * Math.cos(th)) / Math.sqrt(1 - (k * Math.sin(th)) ** 2) / as, l = Math.hypot(dx, dy);
        return { x: (A * Math.asin(k * Math.sin(th))) / as, y: dy * th, nx: dy / l, ny: -dx / l, z: height(th), ...(end && R < hw ? { max: R, side: i ? -inner0 : inner0 } : {}) };
      });
      return t(this.sweep(rows, cross, [dy * t0, dy * (t0 + Math.PI)], map));
    };
    if (loop) { // around the edge every piece is bent differently, so each one is built on its own
      const pieces: M[] = [], total = n * turns;
      if (total > 300) throw new Error(tr('error.loopTooFine'));
      for (let j = 0; j < total; j++) for (const [t0, side] of [[-Math.PI / 2, 1], [Math.PI / 2, -1]]) pieces.push(leg(t0, side, (x, y) => loop.at(x, y + (j * L) / n)));
      return t(t(this.wasm.Manifold.union(pieces)).translate(0, 0, p.pz));
    }
    const strand = t(leg(-Math.PI / 2, 1).add(leg(Math.PI / 2, -1))), step = L / n; // reaches from -L/4 to 3L/4
    let lo = -Math.ceil((span / 2 + L) / step), hi = -lo;
    if (hi > 150) { hi = 150; lo = -150; note(() => tr('note.braidLimit')); }
    if (inside) { // leave out strands that lie completely outside the box
      lo = Math.max(lo, Math.floor((-span / 2 - 0.75 * L - 1) / step)); hi = Math.min(hi, Math.ceil((span / 2 + 0.25 * L + 1) / step));
    }
    const all = this.row(t(strand.translate(0, lo * step, 0)), hi - lo + 1, [0, step, 0], t);
    return t((p.dir === 'x' ? t(all.rotate(0, 0, -90)) : all).translate(0, 0, p.pz));
  }
  /**
   * Straight parallel strands along the direction `angle`. `height(k, s)` gives the level from -1 to 1 of strand k at the position s along it,
   * `at(k)` its distance from the center to the right, seen along the strand.
   */
  private strands(d: Design, angle: number, dist: number, at: (k: number) => number, height: (k: number, s: number) => number, lift: number, knot: number, cross: Cross, t: <T extends M | CrossSection>(v: T) => T, note: (s: () => string) => void, inside: boolean): M {
    const S = d.size, tx = Math.cos(angle), ty = Math.sin(angle), nx = ty, ny = -tx, diag = Math.hypot(S[0], S[1]), hw = Math.max(-cross.us[0], cross.us.at(-1)!), all: M[] = [];
    let n = Math.ceil((diag / 2 + hw) / dist) + 1; if (n > 80) { n = 80; note(() => tr('note.strandLimit')); }
    const quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = (a * S[0]) / 2, y = (b * S[1]) / 2; return [x * nx + y * ny, x * tx + y * ty]; });
    const step = Math.max(knot / clampInt(knot / Math.max(d.res, knot / 40), 6, 40), diag / 900);
    for (let k = -n; k <= n; k++) {
      const off = at(k), r = inside ? span(quad, off - hw - 0.1, off + hw + 0.1) : [-diag / 2 - 2 * dist, diag / 2 + 2 * dist]; if (!r) continue;
      const a = Math.floor(r[0] / step) - 1, b = Math.ceil(r[1] / step) + 1;
      all.push(t(this.sweep(Array.from({ length: b - a + 1 }, (_, i) => { const s = (a + i) * step; return { x: off * nx + s * tx, y: off * ny + s * ty, nx, ny, z: lift * height(k, s) }; }), cross)));
    }
    return t(this.wasm.Manifold.union(all));
  }
  /** Weave with a pattern: every strand runs over `over` and under `under` crossing strands, and the next one is shifted by `shift`. */
  private twill(p: any, d: Design, cross: Cross, cross2: Cross, t: <T extends M | CrossSection>(v: T) => T, note: (s: () => string) => void, inside: boolean): M {
    const int = (v: number) => Math.max(1, Math.round(v)), over = int(p.over), all = over + int(p.under), shift = int(p.shift), group = int(p.group), turn = Math.max(0, Math.round(p.turn)), dist = Math.max(p.dist, 1), angle = (p.angle * Math.PI) / 180;
    const mod = (a: number, b: number) => ((a % b) + b) % b, up = (i: number, j: number) => {
      const g = Math.floor(i / group), q = turn ? mod(g, 2 * turn) : g; // with `turn`, the diagonal runs back again after that many steps
      return mod(j - (turn && q > turn ? 2 * turn - q : q) * shift, all) < over ? 1 : -1;
    };
    // A crossing strand that always stays on the same side would lie loose
    for (let j = 0, len = group * (turn ? 2 * turn : all); j < all; j++) if (Array.from({ length: len }, (_, i) => up(i, j)).every((v, _, l) => v === l[0])) { note(() => tr('note.looseStrands')); break; }
    const steep = 1 / Math.max(1 - p.flat / 100, 0.08), level = (f: (k: number) => number, s: number) => {
      const k = Math.floor(s / dist + 1e-9), a = f(k), b = f(k + 1); if (a === b) return a;
      const h = a * Math.cos(Math.PI * (s / dist - k)); return p.flat > 0 ? Math.sin((Math.PI / 2) * Math.min(Math.max(h * steep, -1), 1)) : h;
    };
    const warp = this.strands(d, angle + Math.PI / 2, dist, (i) => i * dist, (i, s) => level((j) => up(i, j), s), p.lift, dist, cross, t, note, inside);
    const weft = this.strands(d, angle, dist, (j) => -j * dist, (j, s) => -level((i) => up(i, j), s), p.lift, dist, cross2, t, note, inside);
    return t(t(warp.add(weft)).translate(0, 0, p.pz));
  }
  /** Three directions at 120° to each other. Each one runs over the next and under the one after that, so every strand alternates. */
  private threeWay(p: any, d: Design, cross: Cross, t: <T extends M | CrossSection>(v: T) => T, note: (s: () => string) => void, inside: boolean): M {
    const dist = Math.max(p.w + p.gap, 1), c = 1 - Math.min(Math.max(p.tri, 5), 95) / 100, q = Math.sin(Math.PI / 3), steep = 1 / Math.max(1 - p.flat / 100, 0.08);
    // The three shifts add up to 1 - c of the spacing. At 0 all strands would meet in one point, at 1/2 the openings are regular hexagons.
    const at = (f: number) => (k: number) => (k + (f === 2 ? 1 - c : 0)) * dist;
    const all = [0, 1, 2].map((f) => this.strands(d, (p.angle * Math.PI) / 180 + (f * 2 * Math.PI) / 3, dist, at(f), (k, s) => {
      const v0 = (s * q) / dist - at(f)(k) / dist / 2 - (f === 1 ? 1 - c : 0), v = v0 - Math.floor(v0); // 0 where the next direction crosses, c where the other one does
      const h = Math.cos(Math.PI * (v < c ? v / c : 1 + (v - c) / (1 - c)));
      return p.flat > 0 ? Math.sin((Math.PI / 2) * Math.min(Math.max(h * steep, -1), 1)) : h;
    }, p.lift, (dist / q) * Math.min(c, 1 - c), cross, t, note, inside));
    return t(t(t(all[0].add(all[1])).add(all[2])).translate(0, 0, p.pz));
  }
  /** Knitted loops: x = θ + a·sin 2θ, y = cos θ. The legs of every loop lie on top, its head and its feet run behind the neighboring rows. */
  private knit(p: any, d: Design, cross: Cross, t: <T extends M | CrossSection>(v: T) => T, note: (s: () => string) => void, inside: boolean): M {
    const S = d.size, sw = Math.max(p.sw, 2), rh = Math.max(p.rh, 2), H = (rh * (100 + Math.max(p.ov, 0))) / 200, a = Math.max(p.bulge, 0) / 100, k = sw / (2 * Math.PI), hw = Math.max(-cross.us[0], cross.us.at(-1)!);
    // Where a loop crosses the row above it: once with its head (t0), once with its leg (t1)
    const g = (u: number) => u + a * Math.sin(2 * u), mate = (u: number) => Math.acos(Math.min(Math.max(rh / H - Math.cos(u), -1), 1)), F = (u: number) => g(u) + g(mate(u)) - Math.PI, end = Math.acos(Math.min(rh / H / 2, 1));
    let t0 = -1; for (let i = 0; i < 200 && t0 < 0; i++) { let lo = (end * i) / 201, hi = (end * (i + 1)) / 201; if (F(lo) * F(hi) < 0) { for (let j = 0; j < 40; j++) { const c = (lo + hi) / 2; if (F(lo) * F(c) <= 0) hi = c; else lo = c; } t0 = lo; } }
    let t1 = t0 < 0 ? 0 : mate(t0); if (t0 < 0) { t0 = 0.4; t1 = 1.1; note(() => tr('note.loopsApart')); }
    const height = (u: number) => { const v = Math.min(u, Math.PI - u); return v <= t0 ? -1 : v >= t1 ? 1 : -Math.cos((Math.PI * (v - t0)) / (t1 - t0)); };
    const m = clampInt((2 * H + sw) / Math.max(d.res, 0.3), 24, 200), e = 0.03;
    const half = (o: number) => {
      const rows: Row[] = Array.from({ length: m + 1 }, (_, i) => {
        const u = (Math.PI * i) / m, s = o ? -1 : 1, dx = k * (1 + 2 * a * Math.cos(2 * u)), dy = i === 0 || i === m ? 0 : -s * H * Math.sin(u), l = Math.hypot(dx, dy) || 1e-9;
        const bend = (dx * -s * H * Math.cos(u) + dy * 4 * k * a * Math.sin(2 * u)) / l ** 3, R = 1 / Math.max(Math.abs(bend), 1e-9); // in tight bends the inner edge stops at the center
        return { x: o + k * g(u), y: s * H * Math.cos(u), nx: dy / l, ny: -dx / l, z: p.lift * height(u), ...(R < hw && { max: R, side: bend > 0 ? -1 : 1 }) };
      });
      // Let the ends stick out a little, so that neighboring pieces merge reliably
      return t(this.sweep([{ ...rows[0], x: rows[0].x - e }, ...rows, { ...rows[m], x: rows[m].x + e }], cross));
    };
    const ca = Math.cos((p.angle * Math.PI) / 180), sa = Math.sin((p.angle * Math.PI) / 180), diag = Math.hypot(S[0], S[1]) / 2;
    const hx = inside ? (Math.abs(S[0] * ca) + Math.abs(S[1] * sa)) / 2 : diag, hy = inside ? (Math.abs(S[0] * sa) + Math.abs(S[1] * ca)) / 2 : diag;
    let nx = Math.ceil((hx + hw) / sw) + 1, ny = Math.ceil((hy + H + hw) / rh); if (nx > 40 || ny > 40) { nx = Math.min(nx, 40); ny = Math.min(ny, 40); note(() => tr('note.loopLimit')); }
    const line = this.row(t(t(half(0).add(half(sw / 2))).translate(-nx * sw, 0, 0)), 2 * nx, [sw, 0, 0], t);
    return t(t(this.row(t(line.translate(0, -ny * rh, 0)), 2 * ny + 1, [0, rh, 0], t).rotate(0, 0, p.angle)).translate(0, 0, p.pz));
  }
  /** Center line of a band of width `bw` along the edge of the design, with just enough corner radius. `at` maps offset and length to a point. */
  private edgePath(S: V3, bw: number) {
    const least = Math.min(S[0], S[1]), b = Math.min(bw, least * 0.45), R = Math.min(b * 0.56, (least - b) / 2), w = S[0] - b - 2 * R, h = S[1] - b - 2 * R, q = (Math.PI / 2) * R, length = 2 * (w + h) + 4 * q;
    // Counterclockwise from the lower end of the right side: [length, corner center after the straight part]
    const sides = [[h, w / 2, h / 2], [w, -w / 2, h / 2], [h, -w / 2, -h / 2], [w, w / 2, -h / 2]];
    const at = (x: number, y: number): [number, number] => {
      let s = ((y % length) + length) % length, k = 0;
      while (k < 3 && s >= sides[k][0] + q) { s -= sides[k][0] + q; k++; }
      const [l, cx, cy] = sides[k], a = (Math.PI / 2) * k + Math.max(s - l, 0) / R, c = Math.cos(a), n = Math.sin(a), back = Math.min(s - l, 0);
      return [cx + (R + x) * c - back * n, cy + (R + x) * n + back * c];
    };
    return { length, at };
  }
  /** Dimensions of the frame, limited to what is possible. */
  private frameDims(p: any, S: V3) {
    // Outer size W x D: the design size without the margin on every side
    const margin = Math.min(Math.max(p.margin ?? 0, 0), Math.min(S[0], S[1]) * 0.45), W = S[0] - 2 * margin, D = S[1] - 2 * margin;
    const H = p.full ? S[2] : Math.min(p.h, S[2]), least = Math.min(W, D) / 2, th = Math.min(p.thick, least * 0.95);
    const cap = Math.min(th, p.edges === 'both' ? H / 2 : H) * 0.98;
    let eo = Math.min(p.eo, cap), ei = Math.min(p.ei, cap);
    if (eo + ei > th * 0.98) { const k = (th * 0.98) / (eo + ei); eo *= k; ei *= k; }
    const ri = Math.min(p.ri, (least - th) * 0.999);
    // A chamfered outer corner must not cut through to the opening: keep part of the wall along the diagonal
    const reach = th * Math.SQRT2 + ri * (p.riT === 'chamfer' ? Math.SQRT1_2 : Math.SQRT2 - 1) - Math.max(th * 0.3, eo + ei + 0.02 * th);
    const ro = Math.min(p.ro, least * 0.999, p.roT === 'chamfer' ? reach * Math.SQRT2 : Infinity);
    const cut = (!p.full && p.h > S[2]) || [[margin, p.margin ?? 0], [th, p.thick], [eo, p.eo], [ei, p.ei], [ro, p.ro], [ri, p.ri]].some(([a, b]) => a < b - 1e-6);
    // How much the corner size changes when the outline moves by 1: a chamfer grows more slowly than a radius, a sharp corner stays sharp
    const grow = (size: number, style: string) => (style !== 'chamfer' ? 1 : size > 0 ? 2 - Math.SQRT2 : 0);
    return { W, D, H, th, ro, ri, eo, ei, cut, grow };
  }
  /** Solid made of stacked rectangles with rounded or chamfered corners: [z, width, depth, corner size]. */
  private loft(layers: [number, number, number, number][], res: number, chamfer = false): M {
    const R = Math.max(...layers.map((l) => l[3])), k = R > 0 ? chamfer ? 1 : clampInt((R * Math.PI) / 2 / Math.min(res, 1), 4, 48) : 0, n = 4 * (k + 1);
    const v: number[] = [], t: number[] = [];
    for (const [z, w, h, r0] of layers) {
      const r = k ? Math.max(r0, 0.01) : 0;
      for (let q = 0; q < 4; q++) for (let i = 0; i <= k; i++) {
        const a = (Math.PI / 2) * (q + (k ? i / k : 0)), sx = q === 0 || q === 3 ? 1 : -1, sy = q < 2 ? 1 : -1;
        v.push(sx * (w / 2 - r) + r * Math.cos(a), sy * (h / 2 - r) + r * Math.sin(a), z);
      }
    }
    for (let l = 0; l + 1 < layers.length; l++) for (let i = 0; i < n; i++) {
      const a = l * n + i, b = l * n + ((i + 1) % n); t.push(a, b, b + n, a, b + n, a + n);
    }
    const o = (layers.length - 1) * n;
    for (let i = 1; i + 1 < n; i++) t.push(0, i + 1, i, o, o + i, o + i + 1);
    return new this.wasm.Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(v), triVerts: new Uint32Array(t) }));
  }
  /**
   * Solid with vertical walls over any area, with rounded or chamfered upper edges.
   * The edge is built from outlines that move inwards step by step; the strips between them are divided into triangles.
   */
  private plateau(area: CrossSection, zb: number, zt: number, er: number, style: string, res: number): M | null {
    const base = area.toPolygons() as Point[][]; if (!base.length) return null;
    const many = base.reduce((n, l) => n + l.length, 0) > 8000; // coarser edges keep very detailed areas fast
    er = Math.min(er, (zt - zb) * 0.98); const m = er < 1e-3 ? 0 : style === 'chamfer' ? 1 : clampInt((er * Math.PI) / 2 / Math.min(res, 0.8), many ? 2 : 3, many ? 2 : 7);
    const v: number[] = [], tri: number[] = [];
    const put = (loops: Point[][], z: number) => { const o = v.length / 3; for (const l of loops) for (const [x, y] of l) v.push(x, y, z); return o; };
    const cap = (loops: Point[][], o: number, up: boolean) => { for (const [a, b, c] of this.wasm.triangulate(loops)) up ? tri.push(o + a, o + b, o + c) : tri.push(o + a, o + c, o + b); };
    const b0 = put(base, zb); cap(base, b0, false);
    let loops = base, o = put(base, zt - (m ? er : 0));
    let k = 0; for (const l of base) { for (let i = 0; i < l.length; i++) { const a = k + i, b = k + ((i + 1) % l.length); tri.push(b0 + a, b0 + b, o + b, b0 + a, o + b, o + a); } k += l.length; }
    for (let i = 1; i <= m && loops.length; i++) {
      const a = (Math.PI / 2) * (i / m), c = area.offset(-er * (1 - Math.cos(a)), 'Round', 2, many ? 8 : 24), next = c.toPolygons() as Point[][]; c.delete();
      const q = put(next, zt - er * (1 - Math.sin(a))), n = loops.reduce((s, l) => s + l.length, 0);
      // The strip lies between the outer outline and the reversed inner one
      const back = next.map((l) => [...l].reverse()), index: number[] = []; for (let j = 0; j < n; j++) index.push(o + j);
      let at = q; for (const l of next) { for (let j = l.length - 1; j >= 0; j--) index.push(at + j); at += l.length; }
      for (const f of this.wasm.triangulate([...loops, ...back])) tri.push(index[f[0]], index[f[1]], index[f[2]]);
      loops = next; o = q;
    }
    if (loops.length) cap(loops, o, true);
    try { return new this.wasm.Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(v), triVerts: new Uint32Array(tri) })); }
    catch { const e = area.extrude(zt - zb), r = e.translate(0, 0, zb); r.numTri(); e.delete(); return r; } // sharp edges are better than no result
  }
  /** Solid under a height map; `h` holds the heights above the base. */
  private heightSolid(h: Float64Array, g: Grid, plain = false): M {
    if (plain) return this.plate(h, g);
    const N = h.length, v = new Float32Array(N * 6);
    for (let j = 0, k = 0; j <= g.nv; j++) for (let i = 0; i <= g.nu; i++, k++) { const x = -g.lu / 2 + (g.lu * i) / g.nu, y = -g.lv / 2 + (g.lv * j) / g.nv; v.set([x, y, Math.max(h[k], 0.01)], k * 3); v.set([x, y, 0], (N + k) * 3); }
    return new this.wasm.Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: v, triVerts: new Uint32Array(gridTriangles(g.nu, g.nv)) }));
  }
  /** The same with a bottom made of few triangles */
  private plate(h: Float64Array, g: Grid): M {
    const N = h.length, nu = g.nu, nv = g.nv, id = (i: number, j: number) => j * (nu + 1) + i, x = (i: number) => -g.lu / 2 + (g.lu * i) / nu, y = (j: number) => -g.lv / 2 + (g.lv * j) / nv;
    const rim: [number, number][] = []; for (let i = 0; i < nu; i++) rim.push([i, 0]); for (let j = 0; j < nv; j++) rim.push([nu, j]); for (let i = nu; i > 0; i--) rim.push([i, nv]); for (let j = nv; j > 0; j--) rim.push([0, j]);
    const v = new Float32Array((N + rim.length + 1) * 3), tri = new Uint32Array(nu * nv * 6 + rim.length * 9); let o = 0; const add = (...q: number[]) => { for (const k of q) tri[o++] = k; };
    for (let j = 0, k = 0; j <= nv; j++) for (let i = 0; i <= nu; i++, k++) v.set([x(i), y(j), Math.max(h[k], 0.01)], k * 3);
    // Split every square along the diagonal with the smaller difference in height, so that slanted edges stay smooth
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), e = id(i, j + 1); if (Math.abs(h[a] - h[c]) <= Math.abs(h[b] - h[e])) add(a, b, c, a, c, e); else add(a, b, e, b, c, e); }
    const mid = N + rim.length; rim.forEach(([i, j], k) => { v.set([x(i), y(j), 0], (N + k) * 3); const l = (k + 1) % rim.length, a = id(i, j), b = id(...rim[l]); add(a, N + k, N + l, a, N + l, b, mid, N + l, N + k); });
    return new this.wasm.Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: v, triVerts: tri }));
  }
  /**
   * Space inside the frame opening. Up to the height of the frame it reaches slightly into the frame and follows its rounded or chamfered edges.
   * With a straight wall, content and rounding would touch along a line with a gap of zero width above it, which CAM programs reject.
   */
  private frameInside(p: any, d: Design): M {
    const S = d.size, dims = this.frameDims(p, S), { W, D, th, ri } = dims, cut = p.riT === 'chamfer', w = W - 2 * th, h = D - 2 * th, e = Math.min(0.05, th / 4);
    const hole = this.frameHole(p, d, dims, e), [first] = hole;
    const a = this.loft([[-1, w, h, ri], [S[2] + 1, w, h, ri]], d.res, cut), b = this.loft([[-1, first[1], first[2], first[3]], ...hole], d.res, cut);
    const r = a.add(b); r.numTri(); a.delete(); b.delete(); return r;
  }
  /** Quarter circle or chamfer as a series of [height below the edge, inset] */
  private frameArc(r: number, style: string, res: number) {
    if (style === 'chamfer') return [[r, 0], [0, r]];
    const m = clampInt((r * Math.PI) / 2 / Math.min(res, 0.5), 4, 24); return Array.from({ length: m + 1 }, (_, i) => { const a = (Math.PI / 2) * (i / m); return [r * (1 - Math.sin(a)), r * (1 - Math.cos(a))]; });
  }
  /** Layers from z = 0 to H, narrowed or widened along the upper and, if chosen, the lower edge */
  private frameStack(p: any, d: Design, H: number, r: number, style: string, f: (z: number, q: number) => [number, number, number, number]) {
    if (!r) return [f(0, 0), f(H, 0)];
    const arc = this.frameArc(r, style, d.res), up = arc.map(([y, q]) => f(H - y, q)), down = [...arc].reverse().map(([y, q]) => f(y, q));
    return p.edges === 'both' ? [...down, ...up] : [f(0, 0), ...up];
  }
  /** Opening of the frame, widened by `more` on every side */
  private frameHole(p: any, d: Design, { W, D, H, th, ri, ei, grow }: { W: number; D: number; H: number; th: number; ri: number; ei: number; grow: (r: number, style: string) => number }, more = 0) {
    const w = W - 2 * th, h = D - 2 * th, gi = !ri && p.eiT === 'chamfer' ? 0 : grow(ri, p.riT);
    return this.frameStack(p, d, H, ei, p.eiT, (z, q) => [z, w + 2 * (q + more), h + 2 * (q + more), ri + (q + more) * gi]);
  }

  private build(it: Item, d: Design, objs: Map<string, M>, t: <T extends M | CrossSection>(v: T) => T, note: (s: () => string) => void, inside: boolean): M {
    const { Manifold, CrossSection } = this.wasm, p = it.p, S = d.size, C: V3 = [0, 0, S[2] / 2];
    const get = (k: string) => {
      const m = p[k] && objs.get(p[k]);
      if (!m) throw new Error(k === 'b' ? tr('error.chooseB') : tr('error.choose'));
      return m;
    };
    const place = (m: M, ax: Axis, at: V3) => {
      const f = FRAME[ax], a = new Array(16).fill(0);
      f.forEach((world, local) => (a[local * 4 + world] = 1));
      a[12] = at[0]; a[13] = at[1]; a[14] = at[2]; a[15] = 1;
      return t(m.transform(a as any));
    };
    const values = (q: any) => Object.fromEntries(Object.entries<any>(q.params).map(([k, v]) => [k, v.value]));
    const refine = (m: M) => {
      let len = d.res * 1.5;
      const est = (m.surfaceArea() / (len * len)) * 2.5;
      if (est > MAX_TRI / 2) { len *= Math.sqrt(est / (MAX_TRI / 2)); note(() => tr('note.coarser')); }
      return t(m.refineToLength(len));
    };

    switch (it.kind) {
      case 'surface': {
        const f = compile(p.formula.f, 'xy').bind(values(p.formula), S);
        const [U, V, W] = FRAME[p.axis as Axis], mg = p.margin;
        const lu = S[U] + 2 * mg, lv = S[V] + 2 * mg, H = S[W];
        // Along the height, z counts from the base; across it, from the center
        const cu = U === 2 ? S[2] / 2 : 0, cv = V === 2 ? S[2] / 2 : 0, w0 = W === 2 ? 0 : -H / 2;
        const nu = clampInt(lu / d.res, 2, 700), nv = clampInt(lv / d.res, 2, 700), N = (nu + 1) * (nv + 1);
        const top = new Float64Array(N); let bad = 0, lo = 0;
        const at = (u: number, v: number) => {
          let z = f(u, v);
          if (!Number.isFinite(z)) { bad++; z = 0; }
          return Math.min(Math.max(z, -4 * H), 5 * H);
        };
        const vp = new Float32Array(N * 6), sheet = p.mode === 'sheet', e = Math.max(d.res * 0.25, 0.01);
        for (let j = 0, k = 0; j <= nv; j++) for (let i = 0; i <= nu; i++, k++) {
          const u = -lu / 2 + (lu * i) / nu, v = -lv / 2 + (lv * j) / nv;
          top[k] = at(u, v); if (top[k] < lo) lo = top[k];
          let half = 0;
          if (sheet) { // stretch the vertical thickness so that the wall is right perpendicular to the surface
            const gu = (at(u + e, v) - at(u - e, v)) / (2 * e), gv = (at(u, v + e) - at(u, v - e)) / (2 * e);
            half = (p.thick / 2) * Math.min(Math.sqrt(1 + gu * gu + gv * gv), 8);
          }
          vp.set([u, v, top[k] + half], k * 3); vp.set([u, v, top[k] - half], (N + k) * 3);
        }
        if (!sheet) for (let k = 0; k < N; k++) vp[(N + k) * 3 + 2] = lo - 1;
        if (bad) note(() => tr('note.noValueZero'));
        const tri = gridTriangles(nu, nv);
        const raw = t(new Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: vp, triVerts: new Uint32Array(tri) })));
        const cu0 = t(Manifold.cube([lu, lv, H])), clip = t(cu0.translate(-lu / 2, -lv / 2, 0));
        const o: V3 = [0, 0, 0]; o[U] = cu; o[V] = cv; o[W] = w0;
        return place(t(raw.intersect(clip)), p.axis, o);
      }
      case 'extrude': {
        const n = p.shape === 'tri' ? 3 : p.shape === 'poly' || p.shape === 'star' ? Math.round(p.n) : 0;
        const seg = clampInt((Math.PI * Math.max(p.w, p.h)) / d.res, 24, 256);
        const ngon = (k: number, r = (_: number) => 1) => Array.from({ length: k }, (_, i) => {
          const a = Math.PI / 2 + (i / k) * 2 * Math.PI; return [Math.cos(a) * r(i), Math.sin(a) * r(i)] as [number, number];
        });
        let pts: [number, number][][];
        if (p.shape === 'rect') pts = [[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]];
        else {
          const outer = p.shape === 'star' ? ngon(n * 2, (i) => (i & 1 ? p.inner / 100 : 1)) : ngon(n || seg);
          pts = [outer.map(([a, b]) => [a / 2, b / 2])];
          if (p.shape === 'tri') pts = [[[0, 0.5], [-0.5, -0.5], [0.5, -0.5]]]; // fills width and height exactly
          if (p.shape === 'ring') pts.push(ngon(seg).map(([a, b]) => [(a * p.inner) / 200, (b * p.inner) / 200] as [number, number]).reverse());
        }
        const ca = Math.cos((p.rot * Math.PI) / 180), sa = Math.sin((p.rot * Math.PI) / 180);
        const poly = pts.map((c) => c.map(([a, b]) => { const u = a * p.w, v = b * p.h; return [u * ca - v * sa, u * sa + v * ca] as [number, number]; }));
        const cs = t(new CrossSection(poly)), w = IX[p.axis as Axis];
        const len = p.full ? S[w] + 2 : p.len, div = p.twist ? clampInt(Math.max(Math.abs(p.twist) / 4, len / (d.res * 2)), 1, 400) : 0;
        const at: V3 = [p.px, p.py, p.pz]; if (p.full) at[w] = C[w];
        return place(t(cs.extrude(len, div, p.twist, p.taper / 100, true)), p.axis, at);
      }
      case 'ellipsoid': {
        const s = t(Manifold.sphere(0.5, clampInt((Math.PI * Math.max(p.w, p.d, p.h)) / d.res, 24, 256)));
        return t(t(s.scale([p.w, p.d, p.h])).translate(p.px, p.py, p.pz));
      }
      case 'volume': {
        const f = compile(p.formula.f, 'xyz').bind(values(p.formula), S);
        let h = d.res * 1.2; const cells = (S[0] * S[1] * S[2]) / h ** 3;
        if (cells > 4e6) { h *= Math.cbrt(cells / 4e6); note(() => tr('note.coarser')); }
        let bad = false; const g = 2 * h;
        const m = t(Manifold.levelSet((q) => { const v = f(q[0], q[1], q[2]); if (Number.isFinite(v)) return v; bad = true; return -1; },
          { min: [-S[0] / 2 - g, -S[1] / 2 - g, -g], max: [S[0] / 2 + g, S[1] / 2 + g, S[2] + g] }, h));
        if (bad) note(() => tr('note.noValueEmpty'));
        return t(m.intersect(t(this.box(S))));
      }
      case 'weave': {
        let least = Infinity;
        const profile = (w: number): Cross => {
          const hw = w / 2, dome = Math.min(p.dome, p.t / 2 - 0.1), gd = Math.min(p.groove, p.t * 0.9), gw = Math.min(p.gw, w * 0.9), us = new Set<number>([-hw, hw]);
          const gc = Math.min(Math.max(p.gp, -1), 1) * (hw - gw / 2); // at ±1 the groove lies right at the edge, but still completely within the strand
          if (dome > 0) for (let i = 1; i < 10; i++) us.add(-hw + (w * i) / 10);
          if (gd > 0) for (let i = -4; i <= 4; i++) us.add(Math.min(Math.max(gc + (gw * i) / 8, -hw), hw));
          // Rounding of the top edges: at most half the strand width, and no deeper than the strand is thick at its edge
          const side = (p.fill ? p.pz - p.lift + p.t / 2 : p.t - Math.max(dome, 0)) - Math.max(dome, 0) - 0.2;
          const er = Math.max(0, Math.min(p.er, hw, side)), ea = hw - er;
          if (er < p.er - 1e-6 && er < least) { least = er; note(() => tr('note.edgeLimit', { mm: fmt(least) })); }
          if (er > 0) for (let i = 0, q = clampInt((er * Math.PI) / 2 / Math.min(d.res, 1), 4, 12); i < q; i++) { const u = ea + er * Math.sin((Math.PI / 2) * (i / q)); us.add(u); us.add(-u); }
          return {
            us: [...us].sort((a, b) => a - b).filter((u, i, l) => !i || u - l[i - 1] > 1e-4), fill: p.fill ? -p.pz : null,
            top: (u) => p.t / 2 - Math.max(dome, 0) * (u / hw) ** 2 - (gd > 0 && Math.abs(u - gc) < gw / 2 ? gd * Math.cos((Math.PI * (u - gc)) / gw) ** 2 : 0)
              - (er > 0 && Math.abs(u) > ea ? er - Math.sqrt(Math.max(er * er - (Math.abs(u) - ea) ** 2, 0)) : 0),
            bottom: (u) => -p.t / 2 + Math.max(dome, 0) * (u / hw) ** 2,
          };
        };
        const cross = profile(p.w), second = p.alt && p.pattern !== 'braid' ? profile(p.w2) : null; // every other strand can have its own width
        if (!p.fill && 2 * p.lift > p.t) note(() => tr('note.strandsApart', { mm: fmt(p.t / 2, 2) }));
        if (p.pattern === 'braid') return this.braid(p, d, cross, t, note, inside);
        if (p.pattern === 'knit') return this.knit(p, d, cross, t, note, inside);
        if (p.pattern === 'twill') return this.twill(p, d, cross, profile((p.w * Math.min(Math.max(p.ratio, 5), 100)) / 100), t, note, inside);
        if (p.pattern === 'three') return this.threeWay(p, d, cross, t, note, inside);

        const dist = Math.max(p.dist, 1), diag = Math.hypot(S[0], S[1]);
        let n = Math.ceil(diag / 2 / dist) + 1;
        if (n > 80) { n = 80; note(() => tr('note.strandLimit')); }
        const L = 2 * (diag / 2 + (n + 2) * dist), m = clampInt(L / Math.max(d.res, dist / 40), 8, 900);
        // Strand along y; shifted by one spacing, the wave runs exactly in opposite phase
        const ca = Math.cos((p.angle * Math.PI) / 180), sa = Math.sin((p.angle * Math.PI) / 180);
        // Height from -1 to 1. With two widths, the change of level lies in the middle of the gap between a wide and a narrow strand.
        const turn = second ? Math.min(Math.max((p.w / 2 + dist - p.w2 / 2) / 2, dist * 0.1), dist * 0.9) : dist / 2, steep = 1 / Math.max(1 - p.flat / 100, 0.08);
        const wave = (y: number, odd: number) => {
          const k = Math.floor(y / dist), s = y / dist - k, c = turn / dist, near = (k + odd) & 1 ? 1 - c : c;
          const h = Math.cos(Math.PI * (s < near ? (0.5 * s) / near : 0.5 + (0.5 * (s - near)) / (1 - near))) * (k & 1 ? -1 : 1);
          return p.flat > 0 ? Math.sin((Math.PI / 2) * Math.min(Math.max(h * steep, -1), 1)) : h;
        };
        // Corners of the plate, rotated back into the unrotated weave
        const plate = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = (a * S[0]) / 2, y = (b * S[1]) / 2; return [x * ca + y * sa, y * ca - x * sa]; });
        const set = (sign: number, c0: Cross, c1: Cross | null, swap: boolean) => {
          const path = (odd: number): Row[] => Array.from({ length: m + 1 }, (_, i) => { const y = -L / 2 + (L * i) / m; return { x: 0, y, nx: 1, ny: 0, z: sign * p.lift * wave(y, odd) }; });
          const rows = path(0), rows1 = c1 ? path(1) : rows;
          const whole = inside ? null : t(this.sweep(rows, c0)), whole1 = inside || !c1 ? whole : t(this.sweep(rows1, c1)), copies: M[] = [], quad = plate.map(([x, y]) => (swap ? [y, x] : [x, y]));
          for (let i = -n; i <= n; i++) {
            const x = i * dist, y = (i & 1) * dist;
            const c = c1 && i & 1 ? c1 : c0, hw = c.us.at(-1)!;
            if (whole) { copies.push(t((i & 1 ? whole1! : whole).translate(x, y, 0))); continue; }
            // Only build the piece of the strand that lies over the plate
            const r = span(quad, x - hw - 0.1, x + hw + 0.1); if (!r) continue;
            const a = Math.max(0, Math.floor(((r[0] - y + L / 2) * m) / L) - 1), b = Math.min(m, Math.ceil(((r[1] - y + L / 2) * m) / L) + 1);
            if (b > a) copies.push(t(t(this.sweep((i & 1 ? rows1 : rows).slice(a, b + 1), c)).translate(x, y, 0)));
          }
          return t(Manifold.union(copies));
        };
        // The other direction results from swapping x and y. This swaps left and right, so mirror first.
        const flip = (c: Cross): Cross => ({ ...c, us: c.us.map((u) => -u).reverse(), top: (u) => c.top(-u) });
        const other = t(set(-1, flip(cross), second && flip(second), true).transform([0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
        return t(t(t(set(1, cross, second, false).add(other)).rotate(0, 0, p.angle)).translate(0, 0, p.pz));
      }
      case 'relief': case 'terrain': {
        const ax = p.axis as Axis, [U, V, W] = FRAME[ax], g: Grid = { lu: S[U], lv: S[V], nu: clampInt(S[U] / d.res, 2, 700), nv: clampInt(S[V] / d.res, 2, 700) }, angle = (p.angle * Math.PI) / 180;
        let h = it.kind === 'relief'
          ? escape({ set: p.set, look: p.look, power: p.power, x: p.x, y: p.y, zoom: p.zoom, n: p.n, jx: p.jx, jy: p.jy, w: p.w, angle }, g)
          : terrain({ type: p.type, seed: p.seed, size: Math.max(p.s, 0.5), layers: p.n, rough: Math.min(Math.max(p.rough, 0), 100) / 100, warp: p.warp / 100, valley: Math.min(Math.max(p.valley, 0), 100) / 100, stretch: Math.min(Math.max(p.stretch, 0.1), 10), angle, res: d.res }, g);
        if (it.kind === 'relief') h = soften(h, g, 2.5 * d.res); // finer than the grid can show, it would only be spikes
        const at: V3 = [...C]; at[W] = W === 2 ? 0 : -S[W] / 2;
        return place(t(this.heightSolid(h.map((q) => p.base + p.depth * (p.invert ? 1 - q : q)), g)), ax, at);
      }
      case 'carving': {
        const ax = p.axis as Axis, [U, V, W] = FRAME[ax], fine = Math.max(d.res * 0.5, Math.sqrt((S[U] * S[V]) / 200_000)), g: Grid = { lu: S[U], lv: S[V], nu: clampInt(S[U] / fine, 2, 1200), nv: clampInt(S[V] / fine, 2, 1200) };
        const thick = p.t > 0 ? Math.min(p.t, S[W]) : S[W], depth = Math.min(Math.max(p.depth, 0), thick * 0.95); if (depth < p.depth - 1e-6) note(() => tr('note.carvingDepth', { mm: fmt(depth) }));
        const at: V3 = [...C]; at[W] = W === 2 ? 0 : -S[W] / 2;
        return place(t(this.heightSolid(carving({ ...(p as Carving), depth }, g).map((q) => thick - q), g, true)), ax, at);
      }
      case 'turing': {
        const ax = p.axis as Axis, [U, V, W] = FRAME[ax], size = Math.max(p.s, 0.5), fine = p.look === 'walls' ? Math.min(d.res / 2, size / 20) : d.res, // walls need smooth outlines
          g: Grid = { lu: S[U], lv: S[V], nu: clampInt(S[U] / fine, 2, 800), nv: clampInt(S[V] / fine, 2, 800) }, share = Math.min(Math.max(p.share, 5), 95) / 100;
        if (turingCost(size, S[U], S[V]) > 900000) throw new Error(tr('error.turingTooFine'));
        const h = turing({ seed: p.seed, size, share, flow: p.flow, order: Math.min(Math.max(p.order, 0), 100) / 100, warp: p.warp / 100, angle: (p.angle * Math.PI) / 180, even: p.look === 'soft' }, g);
        const at: V3 = [...C]; at[W] = W === 2 ? 0 : -S[W] / 2; const base = Math.max(p.base, 0), depth = Math.max(p.depth, 0.05);
        if (p.look === 'soft') return place(t(this.heightSolid(h.map((q) => base + (depth * (Math.sin((Math.min(Math.max(q, -1), 1) * Math.PI) / 2) + 1)) / 2), g)), ax, at);
        // The outline of the raised area is a cut through the height map at its zero line
        const area = t(t(t(this.heightSolid(h.map((q) => 20 + 10 * Math.min(Math.max(q, -1), 1)), g)).slice(20)).simplify(Math.min(d.res * 0.05, 0.05)));
        const er = Math.min(p.er, depth * 0.98), m = this.plateau(area, 0, base + depth, er, p.erT, d.res), floor = base > 0 ? t(t(this.wasm.Manifold.cube([S[U], S[V], base], true)).translate(0, 0, base / 2)) : null;
        if (!m && !floor) throw new Error(tr('error.fractalEmpty'));
        return place(m ? (floor ? t(t(m).add(floor)) : t(m)) : floor!, ax, at);
      }
      case 'fractal': {
        const ax = p.axis as Axis, [U, V, W] = FRAME[ax], kind = p.shape as string, filled = kind !== 'tree' && p.mode === 'filled', w = Math.max(p.w, 0.05), n = Math.max(Math.round(p.n), 0), notes: (() => string)[] = [];
        const branches = clampInt(p.b, 1, 6), most = ({ koch: 6, triangle: 7, carpet: 5 } as Record<string, number>)[kind] ?? Math.min(10, Math.floor(Math.log(5000) / Math.log(Math.max(branches, 2)))), depth = Math.min(n, most);
        if (n > most) notes.push(() => tr('note.fractalDepth', { max: most }));
        const pad = filled ? 0 : kind === 'koch' || kind === 'triangle' ? w : w / 2, rad = (p.angle * Math.PI) / 180, co = Math.cos(rad), si = Math.sin(rad), turn = ([x, y]: Point): Point => [x * co - y * si, x * si + y * co];
        /** Turns the shape and scales it to the available area */
        const fit = (all: Point[]) => {
          const b = [Infinity, -Infinity, Infinity, -Infinity]; for (const q of all) { const [x, y] = turn(q); b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y); }
          let kx = Math.max(S[U] - 2 * (p.margin + pad), 1) / Math.max(b[1] - b[0], 1e-6), ky = Math.max(S[V] - 2 * (p.margin + pad), 1) / Math.max(b[3] - b[2], 1e-6); if (!p.full) kx = ky = Math.min(kx, ky);
          return (q: Point): Point => { const [x, y] = turn(q); return [(x - (b[0] + b[1]) / 2) * kx, (y - (b[2] + b[3]) / 2) * ky]; };
        };
        const big = (q: Point[], inset: number) => shrink(q, planes(q), inset + 0.025).length > 0;
        const inset = (list: Point[][], by: number) => list.filter((q) => big(q, by)).map((q) => (by ? shrink(q, planes(q), by) : q));
        const band = (a: CrossSection) => t(t(a.offset(w / 2, 'Miter', 3)).subtract(t(a.offset(-w / 2, 'Miter', 3))));
        let area: CrossSection;
        if (kind === 'koch') {
          const sides = clampInt(p.sides, 3, 12); const q = koch(sides, depth, p.inward), f = fit(q);
          const c = t(new CrossSection([q.map(f)])); area = filled ? c : band(c);
        } else if (kind === 'triangle') {
          const q = triangle(depth), f = fit(q.outer), map = (l: Point[][]) => l.map((r) => r.map(f)), o = t(new CrossSection([q.outer.map(f)]));
          const holes = inset(map(filled ? q.holes : [...q.holes, ...q.rest]), w / 2); area = t((filled ? o : t(o.offset(w / 2, 'Miter', 4))).subtract(t(new CrossSection(holes))));
        } else if (kind === 'carpet') {
          const q = carpet(depth), f = fit(q.outer), holes = q.holes.map((r) => r.map(f)), o = t(new CrossSection([q.outer.map(f)]));
          area = filled ? t(o.subtract(t(new CrossSection(inset(holes, 0))))) : t(band(o).add(band(t(new CrossSection(holes.filter((h) => big(h, w / 2)))))));
        } else {
          const q = tree(depth, branches, (p.spread * Math.PI) / 180, Math.min(Math.max(p.ratio, 20), 95) / 100, Math.min(Math.max(p.vary, 0), 100) / 100, Math.round(p.seed) * 2, 0.05 / w), f = fit(q.flatMap((b) => [b.a, b.b]));
          const polys: Point[][] = [], dot = (c: Point, r: number) => { const m = clampInt((2 * Math.PI * r) / Math.min(d.res, 0.8), 10, 40); polys.push(Array.from({ length: m }, (_, i) => [c[0] + r * Math.cos((i * 2 * Math.PI) / m), c[1] + r * Math.sin((i * 2 * Math.PI) / m)])); };
          for (const b of q) {
            const a = f(b.a), e = f(b.b), l = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1, x = (e[1] - a[1]) / l / 2, y = (a[0] - e[0]) / l / 2, u = b.wa * w, v = b.wb * w;
            polys.push([[a[0] + x * u, a[1] + y * u], [e[0] + x * v, e[1] + y * v], [e[0] - x * v, e[1] - y * v], [a[0] - x * u, a[1] - y * u]]); dot(e, v / 2); if (b === q[0]) dot(a, u / 2);
          }
          area = t(new CrossSection(polys));
        }
        const er = Math.min(p.er, p.t * 0.98, filled ? Infinity : w * 0.49); if (er < p.er - 1e-6) notes.push(() => tr('note.edgeLimit', { mm: fmt(er, 1) }));
        if (notes.length) note(() => notes.map((q) => q()).join(' '));
        const m = this.plateau(area, 0, p.t, er, p.erT, d.res); if (!m) throw new Error(tr('error.fractalEmpty'));
        const at: V3 = [...C]; at[W] = p.at; return place(t(m), ax, at);
      }
      case 'voronoi': {
        const ax = p.axis as Axis, [U, V, W] = FRAME[ax], stones = p.mode === 'cells', w = Math.max(p.w, 0.05), size = Math.max(p.s, 0.5), notes: (() => string)[] = [];
        const A = Math.max(S[U] / 2 - (p.edge === 'open' ? 0 : p.margin), 1), B = Math.max(S[V] / 2 - (p.edge === 'open' ? 0 : p.margin), 1);
        if ((4 * A * B) / (size * size * 0.866) > 6000) throw new Error(tr('error.voronoiTooFine'));
        const cells = voronoi({ seed: p.seed, size, vary: Math.min(Math.max(p.vary, 0), 100) / 100, jitter: Math.min(Math.max(p.jitter, 0), 100) / 100, stretch: Math.min(Math.max(p.stretch, 0.2), 5), angle: (p.angle * Math.PI) / 180 }, Math.hypot(A, B) + w);
        const lim = Math.min(p.t * 0.98, stones ? Infinity : w * 0.49), er = Math.min(p.er, lim); if (er < p.er - 1e-6) notes.push(() => tr('note.edgeLimit', { mm: fmt(er, 1) }));
        const fine = Math.min(d.res, 0.8), many = cells.length > 1500; let m = p.erT === 'chamfer' ? 1 : clampInt((er * Math.PI) / 2 / fine, 3, many ? 4 : 8);
        const parts = (turn: number, r: number) => clampInt((turn * r) / fine, 1, many ? 4 : 16);
        /** Steps of the upper edge: [share of the edge size inwards or outwards, share of it below the top] */
        const edge = Array.from({ length: m + 1 }, (_, i) => { const a = (Math.PI / 2) * (i / m); return [1 - Math.cos(a), 1 - Math.sin(a)]; });
        const solid = (e: number): [number, number][] => (e < 1e-3 ? [[0, 0], [0, p.t]] : [[0, 0], ...edge.map(([q, z]): [number, number] => [-q * e, p.t - z * e])]);
        const hole = (): [number, number][] => [[0, -1], ...(er < 1e-3 ? [] : edge.map(([q, z]): [number, number] => [q * er, p.t - z * er])), [er < 1e-3 ? 0 : er, p.t + 1]];
        // Border: half-planes around the area, for the round shape as a polygon with many sides
        const k = clampInt((Math.PI * 2 * Math.max(A, B)) / Math.max(d.res, 0.5), 48, 160);
        const area: Point[] = p.edge === 'round' ? Array.from({ length: k }, (_, i) => [A * Math.cos((i / k) * 2 * Math.PI), B * Math.sin((i / k) * 2 * Math.PI)]) : [[-A, -B], [A, -B], [A, B], [-A, B]];
        const rim = p.edge === 'open' ? [] : planes(area), all = new Lofts(); let any = false;
        for (let c of cells) {
          for (const h of rim) { c = clip(c, h, stones ? -w / 2 : w / 2); if (!c.length) break; }
          if (c.length && all.add(c, w / 2, p.rc, stones ? er : 0, stones ? solid : hole, parts, p.min)) any = true;
        }
        const mesh = (q: Lofts) => t(new Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(q.v), triVerts: new Uint32Array(q.t) })));
        if (notes.length) note(() => notes.map((f) => f()).join(' '));
        const at: V3 = [...C]; at[W] = p.at;
        if (stones) { if (!any) throw new Error(tr('error.voronoiEmpty')); return place(mesh(all), ax, at); }
        const slab = new Lofts(), a = A + 2, b = B + 2;
        if (p.edge === 'open') slab.add([[-a, -b], [a, -b], [a, b], [-a, b]], 0, 0, 0, () => solid(0), parts); else slab.add(area, 0, 0, er, solid, parts);
        return place(any ? t(mesh(slab).subtract(mesh(all))) : mesh(slab), ax, at);
      }
      case 'curve': {
        const c = CURVES[p.curve], want = Math.round(p.n), n = Math.min(Math.max(want, 1), c.max), ax = p.axis as Axis, [U, V, W] = FRAME[ax], notes: (() => string)[] = [];
        if (want > c.max) notes.push(() => tr('note.curveDepth', { max: c.max }));
        const A = S[U] / 2 - p.margin, B = S[V] / 2 - p.margin, rad = (p.angle * Math.PI) / 180, co = Math.cos(rad), si = Math.sin(rad);
        const raw = curvePoints(p.curve, n), box = (q: Pt[]) => { const b = [Infinity, -Infinity, Infinity, -Infinity]; for (const [x, y] of q) { b[0] = Math.min(b[0], x); b[1] = Math.max(b[1], x); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y); } return b; };
        const own = box(raw), tight = p.fit === 'stretch' || p.fit === 'inside', island = p.curve === 'gosper' && !tight;
        const mid = [0, 1].map((k) => (island ? raw.reduce((s, q) => s + q[k], 0) / raw.length : (own[2 * k] + own[2 * k + 1]) / 2));
        const turned = raw.map(([x, y]): Pt => [(x - mid[0]) * co - (y - mid[1]) * si, (x - mid[0]) * si + (y - mid[1]) * co]), b = box(turned);
        const off = tight ? [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2] : [0, 0];
        /** Scale in both directions for a path width */
        const scale = (w: number): Pt => {
          if (tight) { // the path lies completely inside, including its own width
            const kx = Math.max(2 * A - w, 0.1) / Math.max(b[1] - b[0], 1e-6), ky = Math.max(2 * B - w, 0.1) / Math.max(b[3] - b[2], 1e-6), k = Math.min(kx, ky);
            return p.fit === 'inside' ? [k, k] : [kx, ky];
          }
          const u = Math.max(A, 0.1), v = Math.max(B, 0.1), hx = Math.abs(co) * u + Math.abs(si) * v, hy = Math.abs(si) * u + Math.abs(co) * v;
          const k = p.fit === 'spacing' ? Math.max(p.dist, 0.1) / c.gap : island ? Math.hypot(u, v) / (INNER * 7 ** (n / 2)) : Math.max((2 * hx) / (own[1] - own[0] + 1), (2 * hy) / (own[3] - own[2] + 1));
          return [k, k];
        };
        const lay = (w: number) => {
          const [kx, ky] = scale(w), path = corners(turned.map(([x, y]) => [(x - off[0]) * kx, (y - off[1]) * ky]), !!c.closed), step = Math.min(kx, ky);
          return { path, step, w, fits: w <= 0.98 * Math.min(step * c.gap, widest(path)) };
        };
        // A wider path leaves less room for the curve, so the largest possible width is found by halving
        let plan = lay(Math.max(p.w, 0.01));
        if (!plan.fits) { let lo = 0, hi = plan.w; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (lay(m).fits) lo = m; else hi = m; } plan = lay(lo); }
        const { step, w } = plan, h = w / 2, path = extend(plan.path, h);
        if (w < p.w - 1e-6) notes.push(() => tr('note.curveWidth', { mm: fmt(w, 1) }));
        const er = Math.min(p.er, h, p.t * 0.98); if (er < p.er - 1e-6) notes.push(() => tr('note.edgeLimit', { mm: fmt(er, 1) }));
        const profile = (m: number): Pt[] => {
          const side: Pt[] = er < 1e-3 ? [[h, p.t]] : Array.from({ length: m + 1 }, (_, i) => { const a = (Math.PI / 2) * (i / m); return [h - er + er * Math.cos(a), p.t - er + er * Math.sin(a)]; });
          const left = side.map(([o, z]): Pt => [-o, z]).reverse(); if (er > h - 1e-6) left.shift();
          return [[-h, 0], [h, 0], ...side, ...left];
        };
        const fine = Math.min(d.res, 0.8); let m = p.erT === 'chamfer' ? 1 : clampInt((er * Math.PI) / 2 / fine, 3, 8), k = 12;
        const round = (Math.min(Math.max(p.round, 0), 100) / 200) * step * 0.999;
        const size = () => path.pts.length * (k + 1) * profile(m).length * 2;
        // Fine curves consist of very many bends: divide each of them less
        const need = clampInt(((round + h) * Math.PI) / 2 / fine, 2, 12); k = need;
        while (size() > MAX_TRI / 2 && (k > 2 || m > 2)) { if (k > 2) k--; if (m > 2) m--; }
        if (k < need) notes.push(() => tr('note.coarser'));
        const { v, t: tri } = sweepPath(path, profile(m), round, (turn) => clampInt((k * turn) / (Math.PI / 2), 1, 24));
        if (notes.length) note(() => notes.map((f) => f()).join(' '));
        const at: V3 = [...C]; at[W] = p.at;
        return place(t(new Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: v, triVerts: tri }))), ax, at);
      }
      case 'kumiko': {
        // Drawn in the rotated plane and large enough to cover the design at any angle
        const s = Math.max(p.s, 0.1), g = Math.max(p.gap, 0), n = g ? Math.max(0, Math.round(p.n)) : 0, P = 2 * s + g, R = Math.hypot(S[0], S[1]) / 2 + p.w, K = Math.ceil((R + s) / P);
        if ((R / P) ** 2 > 900) throw new Error(tr('error.kumikoTooFine'));
        const polys: [number, number][][] = [];
        const strip = (ax: number, ay: number, bx: number, by: number) => {
          const l = Math.hypot(bx - ax, by - ay), u = ((by - ay) / l) * (p.w / 2), v = ((ax - bx) / l) * (p.w / 2);
          polys.push([[ax + u, ay + v], [bx + u, by + v], [bx - u, by - v], [ax - u, ay - v]]);
        };
        // Straight strips: through the star centers, along the star edges and evenly spread in the gap
        const at = [0, s, ...Array.from({ length: n }, (_, i) => s + (g * (i + 1)) / (n + 1)), ...(g ? [s + g] : [])];
        for (let k = -K - 1; k <= K; k++) for (const o of at) { const c = k * P + o; if (Math.abs(c) < R) { strip(c, -R, c, R); strip(-R, c, R, c); } }
        // Leaves: every square next to a star center gets its diagonal and two hinges that meet in the incenter of each half
        const q = s * Math.SQRT1_2, r = s - q, dot = Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6) * (p.w / 2), Math.sin((i * Math.PI) / 6) * (p.w / 2)]);
        if (p.star) for (let i = -K; i <= K; i++) for (let j = -K; j <= K; j++) {
          const x = i * P, y = j * P; if (Math.hypot(x, y) > R + s * 1.5) continue;
          for (const a of [-1, 1]) for (const b of [-1, 1]) {
            const tx = x + a * s, ty = y + b * s; strip(x, y, tx, ty);
            for (const [hx, hy, cx, cy] of [[x + a * q, y + b * r, tx, y], [x + a * r, y + b * q, x, ty]]) {
              strip(x, y, hx, hy); strip(tx, ty, hx, hy); strip(cx, cy, hx, hy); polys.push(dot.map(([u, v]) => [hx + u, hy + v]));
            }
          }
        }
        const cs = t(new CrossSection(polys)), round = t(CrossSection.circle(R, 96));
        return t(t(t(cs.intersect(round)).rotate(p.angle)).extrude(p.t, 0, 0, 1, true)).translate(0, 0, p.pz);
      }
      case 'frame': {
        const dims = this.frameDims(p, S), { W, D, H, ro, eo, cut, grow } = dims, go = grow(ro, p.roT);
        if (cut) note(() => tr('note.frameLimit'));
        const outer = t(this.loft(this.frameStack(p, d, H, eo, p.eoT, (z, q) => [z, W - 2 * q, D - 2 * q, Math.max(ro - q * go, 0)]), d.res, p.roT === 'chamfer'));
        const hole = this.frameHole(p, d, dims);
        const [first, last] = [hole[0], hole.at(-1)!];
        const inner = t(this.loft([[-1, first[1], first[2], first[3]], ...hole, [H + 1, last[1], last[2], last[3]]], d.res, p.riT === 'chamfer'));
        return t(outer.subtract(inner));
      }
      case 'boolean': {
        const a = get('a'), b = get('b');
        return t(p.mode === 'union' ? a.add(b) : p.mode === 'intersect' ? a.intersect(b) : a.subtract(b));
      }
      case 'repeat': {
        const m = get('a'); if (m.isEmpty()) return m;
        const w = IX[p.axis as Axis], bb = m.boundingBox(), dist = Math.max(Math.abs(p.dist), 0.1);
        const lo = w === 2 ? 0 : -S[w] / 2, hi = w === 2 ? S[2] : S[w] / 2;
        let k0 = 0, k1 = Math.max(1, Math.round(p.count)) - 1;
        if (p.fill) { k0 = Math.ceil((lo - bb.max[w]) / dist) - 1; k1 = Math.floor((hi - bb.min[w]) / dist) + 1; }
        if (inside && !p.rot && (p.fill || p.scale === 100)) { // leave out copies that lie completely outside the box
          k0 = Math.max(k0, Math.floor((lo - bb.max[w]) / dist)); k1 = Math.min(k1, Math.ceil((hi - bb.min[w]) / dist));
          if (k0 > k1) k1 = k0;
        }
        if (k1 - k0 > 400) { note(() => tr('note.copyLimit')); const c = Math.round((k0 + k1) / 2); if (p.fill) { k0 = c - 200; k1 = c + 200; } else k1 = 400; }
        const c = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2) as V3, copies: M[] = [], n = k1 - k0 + 1;
        const off = (k: number) => { const o: V3 = [0, 0, 0]; o[w] = k * dist; if (k & 1) o[IX[p.shiftAxis as Axis]] += p.shift; return o; };
        // Pure translation: with an offset, the pattern only repeats after two copies
        if (!p.rot && (p.fill || p.scale === 100) && bb.max[w] - bb.min[w] > dist) {
          const two = p.shift ? 2 : 1, step: V3 = [0, 0, 0]; step[w] = two * dist;
          const first = t(m.translate(off(k0))); if (n < two) return first;
          return this.row(two === 2 ? t(first.add(t(m.translate(off(k0 + 1))))) : first, Math.floor(n / two), step, t, two === 2 && n & 1 ? t(m.translate(off(k1))) : undefined);
        }
        for (let k = k0; k <= k1; k++) {
          let q = m;
          if (p.rot || (!p.fill && p.scale !== 100)) {
            const r: V3 = [0, 0, 0]; r[w] = p.rot * k;
            q = t(t(t(t(q.translate(-c[0], -c[1], -c[2])).scale(p.fill ? 1 : (p.scale / 100) ** k)).rotate(r)).translate(c));
          }
          copies.push(t(q.translate(off(k))));
        }
        return t(Manifold.union(copies));
      }
      case 'circular': {
        const m = get('a'), n = Math.max(1, Math.round(p.count)), w = IX[p.axis as Axis], copies: M[] = [];
        const step = p.angle >= 360 ? 360 / n : p.angle / Math.max(1, n - 1), c0 = t(m.translate(-C[0], -C[1], -C[2]));
        for (let k = 0; k < n; k++) { const r: V3 = [0, 0, 0]; r[w] = step * k; copies.push(t(t(c0.rotate(r)).translate(C))); }
        return t(Manifold.union(copies));
      }
      case 'spiral': {
        const m = get('a'); if (m.isEmpty()) return m;
        const F = FRAME[p.axis as Axis], [U, V, W] = F, bb = m.boundingBox(), mid = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2) as V3, c0 = t(m.translate(-mid[0], -mid[1], -mid[2])), rad = Math.PI / 180;
        const n = clampInt(p.count, 1, 600), copies: M[] = []; if (Math.round(p.count) > n) note(() => tr('note.spiralLimit', { n }));
        for (const q of sunflower(n, Math.max(p.dist, 0.1), p.turn * rad, clampInt(p.skip, 0, 2000), Math.max(p.s0, 1) / 100, Math.max(p.s1, 1) / 100)) {
          const co = Math.cos(q.angle), si = Math.sin(q.angle), a = p.face ? (p.tilt0 + (p.tilt1 - p.tilt0) * q.out) * rad : 0, ct = Math.cos(a) * q.scale, st = Math.sin(a) * q.scale, [c, s] = p.face ? [co, si] : [1, 0];
          // Directions of the copy: outwards, sideways and up. Tilting leans "up" outwards
          const out: V3 = [0, 0, 0], side: V3 = [0, 0, 0], up: V3 = [0, 0, 0], to: V3 = [0, 0, 0], mat = new Array(16).fill(0); mat[15] = 1;
          out[U] = c * ct; out[V] = s * ct; out[W] = -st; side[U] = -s * q.scale; side[V] = c * q.scale; up[U] = c * st; up[V] = s * st; up[W] = ct;
          to[U] = C[U] + q.r * co; to[V] = C[V] + q.r * si; to[W] = mid[W] - p.drop * q.out * q.out;
          for (let i = 0; i < 3; i++) { mat[U * 4 + i] = out[i]; mat[V * 4 + i] = side[i]; mat[W * 4 + i] = up[i]; mat[12 + i] = to[i]; }
          copies.push(t(c0.transform(mat as any)));
        }
        return t(Manifold.union(copies));
      }
      case 'copy': {
        const m = get('a'); if (m.isEmpty()) return m;
        const bb = m.boundingBox(), c = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2) as V3, half = [0, 1, 2].map((i) => (bb.max[i] - bb.min[i]) / 2), c0 = t(m.translate(-c[0], -c[1], -c[2]));
        const max = ['i', 'j', 'k'].map((q) => clampInt(p[q], 0, 999)), fs = COPY.map((q) => compile(p[q].f, 'ijk').bind(values(p[q]), S, max));
        const most = Math.min(2000, Math.max(1, Math.floor(6e6 / m.numTri()))), copies: M[] = [];
        if ((max[0] + 1) * (max[1] + 1) * (max[2] + 1) > 200_000) throw new Error(tr('error.tooManyCopies'));
        all: for (let k = 0; k <= max[2]; k++) for (let j = 0; j <= max[1]; j++) for (let i = 0; i <= max[0]; i++) {
          const v = fs.map((f, n) => { const q = f(c[0], c[1], c[2], i, j, k); if (!Number.isFinite(q)) throw new Error(tr('error.copyNumber', { field: tr(`kinds.copy.fields.${COPY[n]}`), i, j, k })); return q; });
          if (v.slice(3, 6).some((s) => Math.abs(s) < 1e-4)) continue; // size 0 leaves out the copy
          // scale first, then rotate around X, Y and Z, as in "Transform"
          const [a, b, g] = v.slice(6).map((w) => (w * Math.PI) / 180), [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
          const rot = [[cg * cb, sg * cb, -sb], [cg * sb * sa - sg * ca, sg * sb * sa + cg * ca, cb * sa], [cg * sb * ca + sg * sa, sg * sb * ca - cg * sa, cb * ca]].map((q, n) => q.map((w) => w * v[3 + n]));
          if (inside && [0, 1, 2].some((q) => { const r = half.reduce((s, h, n) => s + h * Math.abs(rot[n][q]), 0); return Math.abs(v[q] - C[q]) - r > S[q] / 2; })) continue; // completely outside the box
          if (copies.length === most) { note(() => tr('note.spiralLimit', { n: most })); break all; }
          copies.push(t(c0.transform([...rot[0], 0, ...rot[1], 0, ...rot[2], 0, v[0], v[1], v[2], 1] as any)));
        }
        return t(copies.length ? Manifold.union(copies) : new Manifold(emptyMesh(this.wasm)));
      }
      case 'transform': {
        const m = get('a'); if (m.isEmpty()) return m;
        const bb = m.boundingBox(), c = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2) as V3;
        const r = t(t(t(m.translate(-c[0], -c[1], -c[2])).scale(Math.max(p.s, 0.1) / 100)).rotate([p.rx, p.ry, p.rz]));
        return t(r.translate(c[0] + p.dx, c[1] + p.dy, c[2] + p.dz));
      }
      case 'mirror': {
        const m = get('a'), n: V3 = [0, 0, 0]; n[IX[p.axis as Axis]] = 1;
        const q = t(t(t(m.translate(-C[0], -C[1], -C[2])).mirror(n)).translate(C));
        return p.keep ? t(m.add(q)) : q;
      }
      case 'warp': {
        const f = compile(p.formula.f, 'xyz').bind(values(p.formula), S), m = get('a'), w = IX[p.axis as Axis];
        if (m.isEmpty()) return m;
        let bad = false;
        const q = t(refine(m).warpBatch((v, n) => {
          for (let i = 0; i < n; i++) { const o = f(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); if (Number.isFinite(o)) v[i * 3 + w] += o; else bad = true; }
        }));
        if (bad) note(() => tr('note.noValueStill'));
        return q;
      }
      case 'twist': {
        const m = get('a'); if (m.isEmpty()) return m;
        const w = IX[p.axis as Axis], u = (w + 1) % 3, v = (w + 2) % 3, k = (p.angle * Math.PI) / 18000;
        return t(refine(m).warpBatch((a, n) => {
          for (let i = 0; i < n; i++) {
            const q = i * 3, g = (a[q + w] - C[w]) * k, c = Math.cos(g), s = Math.sin(g), x = a[q + u] - C[u], y = a[q + v] - C[v];
            a[q + u] = C[u] + x * c - y * s; a[q + v] = C[v] + x * s + y * c;
          }
        }));
      }
      case 'quantize': {
        const a = get('a'); if (a.isEmpty()) return t(a.translate(0, 0, 0));
        const bb = a.boundingBox(), zb = bb.min[2], zt = bb.max[2], step = Math.max(p.step, 0.05), from = zb < 0 ? 0 : zb, n = Math.max(1, Math.round((zt - from) / step));
        if (n > 200) throw new Error(tr('error.tooManySteps'));
        const er = Math.min(p.er, step * 0.98); if (er < p.er - 1e-6) note(() => tr('note.edgeLimit', { mm: fmt(er, 1) }));
        const parts: M[] = [], SUB = 4; let raw: CrossSection | null = null;
        // From top to bottom: everything that lies above a height belongs to its step, also above undercuts
        for (let k = n - 1; k >= 0; k--) {
          for (let i = SUB; i >= 1; i--) {
            const z = from + (k + 0.5 + (i - 1) / SUB) * step; if (z >= zt) continue;
            const s = t(a.slice(Math.max(z, zb + 1e-4))); raw = raw ? t(raw.add(s)) : s;
          }
          if (!raw) continue;
          // Small islands disappear and small holes are filled. Whatever lies inside a small outline is even smaller
          const size = (q: Point[]) => Math.abs(q.reduce((s, e, i) => { const f = q[(i + 1) % q.length]; return s + (e[0] * f[1] - f[0] * e[1]) / 2; }, 0));
          const loops = (t(raw.simplify(Math.min(d.res * 0.05, 0.05))).toPolygons() as Point[][]).filter((q) => size(q) >= Math.max(p.min, 1e-3)); if (!loops.length) continue;
          const m = this.plateau(t(new CrossSection(loops)), k ? from + k * step - er - 0.31 * (step - er) : zb, from + (k + 1) * step, er, p.erT, d.res); if (m) parts.push(t(m));
        }
        if (!parts.length) throw new Error(tr('error.noSteps'));
        return t(Manifold.union(parts));
      }
      case 'invert': return t(t(this.box(S)).subtract(get('a')));
    }
    throw new Error(tr('error.unknownKind', { kind: it.kind }));
  }
}

/** Triangles of a closed solid between two grids of (nu+1) x (nv+1) points: the top comes first, then the bottom. */
function gridTriangles(nu: number, nv: number): number[] {
  const N = (nu + 1) * (nv + 1);
  const tri: number[] = [], id = (i: number, j: number) => j * (nu + 1) + i;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), e2 = id(i, j + 1);
    if ((i + j) & 1) tri.push(a, b, c, a, c, e2, N + a, N + c, N + b, N + a, N + e2, N + c);
    else tri.push(a, b, e2, b, c, e2, N + a, N + e2, N + b, N + b, N + e2, N + c);
  }
  const wall = (a: number, b: number) => tri.push(a, N + a, N + b, a, N + b, b);
  for (let i = 0; i < nu; i++) { wall(id(i, 0), id(i + 1, 0)); wall(id(i + 1, nv), id(i, nv)); }
  for (let j = 0; j < nv; j++) { wall(id(nu, j), id(nu, j + 1)); wall(id(0, j + 1), id(0, j)); }
  return tri;
}

/** Range in y that a convex polygon covers between x = a and x = b. */
function span(poly: number[][], a: number, b: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity; const add = (y: number) => { if (y < lo) lo = y; if (y > hi) hi = y; };
  poly.forEach(([x, y], i) => {
    const [u, v] = poly[(i + 1) % poly.length];
    if (x >= a && x <= b) add(y);
    for (const e of [a, b]) if ((x < e && u > e) || (x > e && u < e)) add(y + ((v - y) * (e - x)) / (u - x));
  });
  return lo <= hi ? [lo, hi] : null;
}
const clampInt = (v: number, lo: number, hi: number) => Math.min(Math.max(Math.ceil(v), lo), hi);
const emptyMesh = (w: ManifoldToplevel) => new w.Mesh({ numProp: 3, vertProperties: new Float32Array(0), triVerts: new Uint32Array(0) });

function toMesh(m: M): MeshData {
  const n = m.calculateNormals(35), g = n.getMesh(), c = g.numVert, s = g.numProp, v = g.vertProperties;
  const pos = new Float32Array(c * 3), nor = new Float32Array(c * 3);
  for (let i = 0; i < c; i++) for (let k = 0; k < 3; k++) { pos[i * 3 + k] = v[i * s + k]; nor[i * 3 + k] = v[i * s + 3 + k]; }
  const idx = new Uint32Array(g.triVerts), same = new Uint32Array(c); n.delete();
  for (let i = 0; i < c; i++) same[i] = i; // points that are only split because of their normals belong together
  g.mergeFromVert?.forEach((from, i) => { same[from] = g.mergeToVert![i]; });
  separate(pos, idx, same);
  return { pos, nor, idx };
}
/**
 * Surfaces may touch in a point or along an edge without being connected. In an STL, which only knows positions, they would be welded there,
 * and CAM programs reject that. So each of them moves back a few micrometers into its own corner.
 */
export function separate(pos: Float32Array, idx: Uint32Array, same: Uint32Array, gap = 0.003) {
  const at = new Map<string, number>(), touching = new Set<number>();
  same.forEach((to, i) => { if (to !== i) return; const k = `${pos[i * 3]},${pos[i * 3 + 1]},${pos[i * 3 + 2]}`, o = at.get(k); if (o === undefined) at.set(k, i); else { touching.add(i); touching.add(o); } });
  if (!touching.size) return;
  const way = new Map<number, V3>();
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const v = same[idx[t + k]]; if (!touching.has(v)) continue;
    const a = idx[t + ((k + 1) % 3)] * 3, b = idx[t + ((k + 2) % 3)] * 3, d = [0, 1, 2].map((i) => (pos[a + i] + pos[b + i]) / 2 - pos[v * 3 + i]), l = Math.hypot(...d) || 1, w = way.get(v) ?? [0, 0, 0];
    way.set(v, [w[0] + d[0] / l, w[1] + d[1] / l, w[2] + d[2] / l]);
  }
  for (const w of way.values()) { const l = Math.hypot(...w); for (let i = 0; i < 3; i++) w[i] *= l > 1e-6 ? gap / l : 0; }
  same.forEach((to, i) => { const w = way.get(to); if (w) for (let k = 0; k < 3; k++) pos[i * 3 + k] += w[k]; });
}
