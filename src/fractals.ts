/** Recursive shapes in the plane, in units of their own; the caller scales them to the design. */
import { hash } from './formula';
import type { Pt } from './voronoi';

/** Outline of a regular polygon whose sides are repeatedly replaced by a side with a triangle on it, counterclockwise. */
export function koch(sides: number, depth: number, inward: boolean): Pt[] {
  let p: Pt[] = Array.from({ length: sides }, (_, i) => { const a = Math.PI / 2 + (i * 2 * Math.PI) / sides + (sides % 2 ? 0 : Math.PI / sides); return [Math.cos(a), Math.sin(a)]; });
  const s = (inward ? -1 : 1) * (Math.sqrt(3) / 2);
  for (let d = 0; d < depth; d++) p = p.flatMap((a, i): Pt[] => {
    const b = p[(i + 1) % p.length], x = (b[0] - a[0]) / 3, y = (b[1] - a[1]) / 3;
    return [a, [a[0] + x, a[1] + y], [a[0] + 1.5 * x + y * s, a[1] + 1.5 * y - x * s], [a[0] + 2 * x, a[1] + 2 * y]];
  });
  return p;
}
/** Sierpiński triangle: outer triangle, removed triangles of all levels and the small triangles that remain. */
export function triangle(depth: number): { outer: Pt[]; holes: Pt[][]; rest: Pt[][] } {
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], outer: Pt[] = [[-1, 0], [1, 0], [0, Math.sqrt(3)]], holes: Pt[][] = []; let rest = [outer];
  for (let d = 0; d < depth; d++) rest = rest.flatMap(([a, b, c]) => { const x = mid(a, b), y = mid(b, c), z = mid(c, a); holes.push([x, y, z]); return [[a, x, z], [x, b, y], [z, y, c]]; });
  return { outer, holes, rest };
}
/** Sierpiński carpet: outer square and removed squares of all levels. */
export function carpet(depth: number): { outer: Pt[]; holes: Pt[][] } {
  const sq = (x: number, y: number, s: number): Pt[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], holes: Pt[][] = [];
  let rest: [number, number][] = [[0, 0]];
  for (let d = 0, s = 1 / 3; d < depth; d++, s /= 3) rest = rest.flatMap(([x, y]) => {
    holes.push(sq(x + s, y + s, s)); return [0, 1, 2, 3, 5, 6, 7, 8].map((k): [number, number] => [x + (k % 3) * s, y + Math.floor(k / 3) * s]);
  });
  return { outer: sq(0, 0, 1), holes };
}
export interface Branch { a: Pt; b: Pt; /** share of the trunk width at both ends */ wa: number; wb: number }
/** Tree whose branches split into `n` thinner and shorter ones. `least` is the smallest share of the trunk width. */
export function tree(depth: number, n: number, spread: number, ratio: number, vary: number, seed: number, least: number): Branch[] {
  const out: Branch[] = []; let id = 0;
  const grow = (a: Pt, dir: number, l: number, w: number, d: number) => {
    const b: Pt = [a[0] - Math.sin(dir) * l, a[1] + Math.cos(dir) * l], next = w * ratio; out.push({ a, b, wa: w, wb: next });
    if (d >= depth || next < least) return;
    for (let k = 0; k < n; k++) { const q = ++id; grow(b, dir + spread * (n > 1 ? k / (n - 1) - 0.5 : 0) + vary * 0.6 * hash(q, d, seed), l * ratio * (1 + vary * 0.4 * hash(q, d, seed + 1)), next, d + 1); }
  };
  grow([0, 0], 0, 1, 1, 0); return out;
}
