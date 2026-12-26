/** Voronoi cells of a scattered, endless point pattern, and solids with rounded corners and edges made from them. */
import { hash } from './formula';

export type Pt = [number, number];
/** Half-plane x*nx + y*ny <= c with a unit normal pointing outwards */
export interface Plane { x: number; y: number; c: number }

/** Part of a convex, counterclockwise polygon on the inner side of a half-plane. */
export function clip(poly: Pt[], h: Plane, inset = 0): Pt[] {
  const out: Pt[] = [], d = poly.map((p) => p[0] * h.x + p[1] * h.y - h.c + inset);
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length, a = poly[i], b = poly[j];
    if (d[i] <= 0) out.push(a);
    if (d[i] < 0 !== d[j] < 0 && d[i] !== 0 && d[j] !== 0) { const k = d[i] / (d[i] - d[j]); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
  }
  return out.length > 2 ? out : [];
}
/** Half-planes of the edges of a convex, counterclockwise polygon. */
export const planes = (poly: Pt[]): Plane[] => poly.flatMap((a, i) => {
  const b = poly[(i + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-7) return [];
  const x = (b[1] - a[1]) / l, y = (a[0] - b[0]) / l; return [{ x, y, c: a[0] * x + a[1] * y }];
});
/** Moves all sides of a convex polygon inwards by `d`. Empty if nothing is left. */
export function shrink(poly: Pt[], h: Plane[], d: number): Pt[] {
  let q = poly; for (const p of h) { q = clip(q, p, d); if (!q.length) return []; }
  const r = q.filter((p, i) => { const o = q[(i + 1) % q.length]; return Math.hypot(p[0] - o[0], p[1] - o[1]) > 1e-6; });
  return r.length > 2 ? r : [];
}

export interface Pattern { seed: number; /** mean cell size in mm */ size: number; /** 0 to 1 */ vary: number; /** 0: honeycomb, 1: fully scattered */ jitter: number; stretch: number; /** radians */ angle: number }
/**
 * All cells that reach into a circle with radius `R` around the center.
 * The points are a honeycomb grid that is scattered. For different sizes, some points are left out and the others get a weight that moves their borders outwards or inwards.
 */
export function voronoi(o: Pattern, R: number): Pt[][] {
  const co = Math.cos(o.angle), si = Math.sin(o.angle), long = Math.sqrt(o.stretch), reach = (R * Math.max(long, 1 / long)) / o.size + 3, H = Math.sqrt(3) / 2;
  const rows = Math.ceil(reach / H) + 6, cols = Math.ceil(reach) + 6, seed = Math.round(o.seed) * 4;
  const at = (i: number, j: number): [number, number, number] | null => {
    if (hash(i, j, seed) < o.vary * 0.8 - 1) return null;
    const q = o.jitter * 0.55;
    return [i + (j & 1) / 2 + q * hash(i, j, seed + 1), (j + q * hash(i, j, seed + 2)) * H, o.vary * 0.3 * hash(i, j, seed + 3)];
  };
  const grid = new Map<number, [number, number, number]>(), key = (i: number, j: number) => (j + rows) * (2 * cols + 1) + i + cols;
  for (let j = -rows; j <= rows; j++) for (let i = -cols; i <= cols; i++) { const p = at(i, j); if (p) grid.set(key(i, j), p); }
  const out: Pt[][] = [];
  for (let j = -rows + 6; j <= rows - 6; j++) for (let i = -cols + 5; i <= cols - 5; i++) {
    const p = grid.get(key(i, j)); if (!p || Math.hypot(p[0], p[1]) > reach) continue;
    let c: Pt[] = [[p[0] - 3, p[1] - 3], [p[0] + 3, p[1] - 3], [p[0] + 3, p[1] + 3], [p[0] - 3, p[1] + 3]];
    for (let b = -6; b <= 6 && c.length; b++) for (let a = -5; a <= 5 && c.length; a++) {
      const q = (a || b) && grid.get(key(i + a, j + b)); if (!q) continue;
      const x = q[0] - p[0], y = q[1] - p[1], l = Math.hypot(x, y);
      if (l < 1e-6) { if (b < 0 || (!b && a < 0)) c = []; continue; }
      c = clip(c, { x: x / l, y: y / l, c: (q[0] ** 2 + q[1] ** 2 - p[0] ** 2 - p[1] ** 2 + p[2] - q[2]) / (2 * l) });
    }
    if (!c.length) continue;
    const poly = c.map(([x, y]): Pt => { const u = x * o.size * long, v = (y * o.size) / long; return [u * co - v * si, u * si + v * co]; });
    if (poly.some((q) => Math.hypot(q[0], q[1]) < R) || clipsCircle(poly, R)) out.push(poly);
  }
  return out;
}
const clipsCircle = (poly: Pt[], R: number) => planes(poly).every((h) => h.c > -R);

/** Collects lofted solids in one mesh. Each layer is the same outline, moved outwards by a different distance. */
export class Lofts {
  readonly v: number[] = []; readonly t: number[] = [];
  /**
   * `poly` is a convex polygon, `inset` its distance to the side walls and `corner` the wanted corner radius there.
   * `layers` returns [distance outwards from the side wall, height] from bottom to top; it receives the largest distance that may go inwards.
   * Outlines into which no circle with diameter `least` fits are left out; the return value is false then.
   */
  add(poly: Pt[], inset: number, corner: number, inwards: number, layers: (inwards: number) => [number, number][], parts: (turn: number, radius: number) => number, least = 0.1): boolean {
    const h = planes(poly); if (!shrink(poly, h, inset + Math.max(least, 0.1) / 2).length) return false;
    let r = Math.max(corner, inwards), core = shrink(poly, h, inset + r);
    if (!core.length) { // small cell: round it as far as possible
      let lo = 0, hi = r;
      for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (shrink(poly, h, inset + m).length) lo = m; else hi = m; }
      r = lo * 0.98; core = shrink(poly, h, inset + r); if (!core.length) return false;
    }
    const L = layers(Math.min(inwards, r)), far = r + Math.max(...L.map((l) => l[0])), n = planes(core), dirs: [Pt, number, number][] = [];
    if (n.length !== core.length) return false;
    core.forEach((p, i) => {
      const a = n[(i + n.length - 1) % n.length], b = n[i], turn = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y), k = far < 1e-3 ? 0 : parts(turn, far);
      for (let j = 0; j <= k; j++) { const w = k ? (turn * j) / k : 0; dirs.push([p, a.x * Math.cos(w) - a.y * Math.sin(w), a.x * Math.sin(w) + a.y * Math.cos(w)]); }
    });
    const m = dirs.length, o = this.v.length / 3;
    for (const [e, z] of L) for (const [p, x, y] of dirs) this.v.push(p[0] + x * (r + e), p[1] + y * (r + e), z);
    for (let l = 0; l + 1 < L.length; l++) for (let i = 0; i < m; i++) { const a = o + l * m + i, b = o + l * m + ((i + 1) % m); this.t.push(a, b, b + m, a, b + m, a + m); }
    const top = o + (L.length - 1) * m; for (let i = 1; i + 1 < m; i++) this.t.push(o, o + i + 1, o + i, top, top + i, top + i + 1);
    return true;
  }
}
