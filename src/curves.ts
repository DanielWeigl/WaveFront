/** Space-filling curves, described as L-systems and traced on a grid with step length 1. */
export type Pt = [number, number];
interface Curve { axiom: string; rules: Record<string, string>; angle: number; draw: string; closed?: boolean; /** first direction in units of the angle */ start?: number; /** largest useful depth */ max: number; /** distance between neighboring passes in steps */ gap: number }
export const CURVES: Record<string, Curve> = {
  hilbert: { axiom: 'A', rules: { A: '+BF-AFA-FB+', B: '-AF+BFB+FA-' }, angle: 90, draw: 'F', max: 7, gap: 1 },
  moore: { axiom: 'AFA+F+AFA', rules: { A: '-BF+AFA+FB-', B: '+AF-BFB-FA+' }, angle: 90, draw: 'F', closed: true, max: 7, gap: 1 },
  peano: { axiom: 'A', rules: { A: 'AFBFA-F-BFAFB+F+AFBFA', B: 'BFAFB+F+AFBFA-F-BFAFB' }, angle: 90, draw: 'F', max: 4, gap: 1 },
  gosper: { axiom: 'A', rules: { A: 'A-B--B+A++AA+B-', B: '+A-BB--B-A++A+B' }, angle: 60, draw: 'AB', max: 5, gap: Math.sqrt(3) / 2 },
  sierpinski: { axiom: 'F--XF--F--XF', rules: { X: 'XF+G+XF--F--XF+G+X' }, angle: 45, start: 1, draw: 'FG', closed: true, max: 6, gap: 1 },
};

/** Radius of the largest circle inside a Gosper curve of depth 0, relative to the step length; it grows by √7 per depth. */
export const INNER = 0.42;

/** Corner points of a curve. For closed curves, the first point is not repeated at the end. */
export function curvePoints(kind: string, depth: number): Pt[] {
  const c = CURVES[kind], pts: Pt[] = [[0, 0]], rad = (c.angle * Math.PI) / 180; let x = 0, y = 0, a = c.start ?? 0;
  const walk = (s: string, n: number) => {
    for (const ch of s) {
      if (ch === '+') a++; else if (ch === '-') a--;
      else if (n > 0 && c.rules[ch]) walk(c.rules[ch], n - 1);
      else if (c.draw.includes(ch)) { x += Math.cos(a * rad); y += Math.sin(a * rad); pts.push([x, y]); }
    }
  };
  walk(c.axiom, kind === 'moore' ? depth - 1 : depth);
  if (c.closed && Math.hypot(x, y) < 1e-6) pts.pop();
  return pts;
}

/** Corner of a path: unit vectors of the incoming and outgoing stretch, turn (positive to the left) and lengths of the stretches */
interface Corner { p: Pt; u: Pt; v: Pt; turn: number; l: number }
export interface Path { pts: Pt[]; closed: boolean }

/** Path without the points on straight stretches. */
export function corners(pts: Pt[], closed: boolean): Path {
  const n = pts.length;
  return { closed, pts: pts.filter((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return true;
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], x = p[0] - a[0], y = p[1] - a[1], X = b[0] - p[0], Y = b[1] - p[1];
    return Math.abs(x * Y - y * X) > 1e-6 * Math.hypot(x, y) * Math.hypot(X, Y);
  }) };
}
function describe({ pts, closed }: Path): Corner[] {
  const n = pts.length, dir = (i: number): [Pt, number] => { const a = pts[(i + n) % n], b = pts[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [[(b[0] - a[0]) / l, (b[1] - a[1]) / l], l]; };
  return pts.map((p, i) => {
    const first = !closed && i === 0, last = !closed && i === n - 1, [u] = dir(first ? 0 : i - 1), [v, l] = dir(last ? n - 2 : i);
    return { p, u, v, l, turn: Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) };
  });
}
/** Extends both ends of an open path by `h`, so that it also fills the corners. */
export function extend({ pts, closed }: Path, h: number): Path {
  if (closed || pts.length < 2) return { pts, closed };
  const out = (a: Pt, b: Pt): Pt => { const l = Math.hypot(a[0] - b[0], a[1] - b[1]); return [a[0] + ((a[0] - b[0]) / l) * h, a[1] + ((a[1] - b[1]) / l) * h]; };
  return { closed, pts: [out(pts[0], pts[1]), ...pts.slice(1, -1), out(pts.at(-1)!, pts.at(-2)!)] };
}
/** Largest path width at which the inner sides of two bends in a row do not run into each other. */
export function widest(path: Path): number {
  const c = describe(path), n = c.length; let h = Infinity;
  for (let i = 0; i < (path.closed ? n : n - 1); i++) {
    const a = c[i].turn, b = c[(i + 1) % n].turn;
    for (const s of [1, -1]) { const k = Math.max(0, Math.tan((s * a) / 2)) + Math.max(0, Math.tan((s * b) / 2)); if (k > 1e-9) h = Math.min(h, c[i].l / k); }
  }
  return 2 * h;
}

/**
 * Moves a cross-section along the path. `profile` lists [offset to the right, height] counterclockwise when looking against the direction of travel.
 * `round` is the length that a bend takes up on each stretch, `parts(turn, radius)` the number of pieces per bend.
 * Where a bend is tighter than the offset, the inner side stays a sharp corner, so that nothing folds over.
 */
export function sweepPath(path: Path, profile: Pt[], round: number, parts: (turn: number, radius: number) => number): { v: Float32Array; t: Uint32Array } {
  const v: number[] = [], m = profile.length; let rings = 0;
  for (const { p, u, v: w, turn } of describe(path)) {
    const T = Math.abs(turn), s = Math.sign(turn), tan = Math.tan(T / 2);
    // Very pointed bends always get a round outer side, otherwise the tip would reach the neighboring pass
    const r = T < 1e-6 ? 0 : Math.max(round / tan, T > 1.8 ? 1e-4 : 0), k = r ? Math.max(parts(T, r), T > 1.8 ? 2 : 1) : 0;
    const nx = u[1] + w[1], ny = -u[0] - w[0], q = Math.hypot(nx, ny), cos = Math.cos(T / 2), bx = nx / q, by = ny / q; // bisector to the right
    for (let j = 0; j <= k; j++, rings++) {
      const a = r ? turn * (j / k) : 0, dx = u[1] * Math.cos(a) + u[0] * Math.sin(a), dy = -u[0] * Math.cos(a) + u[1] * Math.sin(a); // to the right of the direction at this point
      const cx = p[0] - (s * bx * r) / cos, cy = p[1] - (s * by * r) / cos; // center of the arc
      for (const [o, z] of profile) {
        const e = r + s * o; // distance from the center
        if (!r || e <= 0) v.push(p[0] + (bx * o) / cos, p[1] + (by * o) / cos, z);
        else v.push(cx + s * dx * e, cy + s * dy * e, z);
      }
    }
  }
  const t: number[] = [];
  for (let i = 0; i < (path.closed ? rings : rings - 1); i++) for (let j = 0; j < m; j++) {
    const a = i * m + j, b = i * m + ((j + 1) % m), c = ((i + 1) % rings) * m; t.push(a, c + ((j + 1) % m), b, a, c + j, c + ((j + 1) % m));
  }
  if (!path.closed) { const o = (rings - 1) * m; for (let j = 1; j + 1 < m; j++) t.push(0, j, j + 1, o, o + j + 1, o + j); }
  return { v: new Float32Array(v), t: new Uint32Array(t) };
}
