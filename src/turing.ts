/** Turing patterns: spots, stripes and mazes that organize themselves out of noise, as on zebras, corals and fingertips. */
import { hash } from './formula';
import { gradient, type Grid } from './relief';

export interface Turing { seed: number; /** distance between neighboring ridges in mm */ size: number; /** share of the raised area, 0 to 1 */ share: number; flow: 'free' | 'lines' | 'rings' | 'rays' | 'swirl'; /** 0 to 1 */ order: number; warp: number; /** radians */ angle: number; /** ridges and valleys both reach 1 and -1; leaves a slight bend at 0 */ even: boolean }
const PER = 9, ROUNDS = 36; // squares per ridge distance; repetitions until the pattern has settled

function blur(src: Float32Array, n: number, m: number, s: number): Float32Array {
  const r = Math.ceil(s * 2.6), w = Array.from({ length: r + 1 }, (_, i) => Math.exp((-i * i) / (2 * s * s))), sum = w.reduce((a, b, i) => a + (i ? 2 * b : b), 0);
  let from = src;
  for (const [len, lines, step, across] of [[n, m, 1, n], [m, n, n, 1]]) {
    const out = new Float32Array(src.length);
    for (let j = 0; j < lines; j++) for (let i = 0; i < len; i++) {
      const o = j * across; let q = from[o + i * step] * w[0];
      for (let k = 1; k <= r; k++) q += w[k] * (from[o + (i > k ? i - k : 0) * step] + from[o + (i + k < len ? i + k : len - 1) * step]);
      out[o + i * step] = q / sum;
    }
    from = out;
  }
  return from;
}
/** Number of squares that the calculation needs */
export const turingCost = (size: number, lu: number, lv: number) => ((lu / size + 4) * PER) * ((lv / size + 4) * PER);
/** Fills a grid with values around 0; raised areas are positive. The pattern does not depend on the resolution of the grid. */
export function turing(o: Turing, g: Grid): Float64Array {
  const e = o.size / PER, nu = Math.ceil((g.lu / 2 + 2 * o.size) / e), nv = Math.ceil((g.lv / 2 + 2 * o.size) / e), n = 2 * nu + 1, m = 2 * nv + 1, seed = Math.round(o.seed) * 8;
  let u: Float32Array = new Float32Array(n * m); for (let j = 0, k = 0; j < m; j++) for (let i = 0; i < n; i++, k++) u[k] = hash(i - nu, j - nv, seed);
  // Smoothing along a direction makes the ridges follow it
  const reach = o.flow === 'free' ? 0 : o.order * PER * 0.9, STEPS = 3, near = new Int32Array(reach ? n * m * 2 * STEPS : 0);
  if (reach) for (let j = 0, k = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const x = (i - nu) * e, y = (j - nv) * e, polar = Math.atan2(y, x);
    const a = (o.flow === 'lines' ? 0 : o.flow === 'rays' ? polar : o.flow === 'rings' ? polar + Math.PI / 2 : polar + Math.PI / 4) + o.angle + o.warp * 1.6 * gradient(x / o.size / 5 + 3.7, y / o.size / 5 - 1.9, seed + 1);
    for (let q = -STEPS; q <= STEPS; q++) if (q) near[k++] = Math.min(Math.max(Math.round(j + (Math.sin(a) * reach * q) / STEPS), 0), m - 1) * n + Math.min(Math.max(Math.round(i + (Math.cos(a) * reach * q) / STEPS), 0), n - 1);
  }
  // Close by, points support each other, a little further away they suppress each other
  const s = PER / 5.72, bias = (o.share - 0.5) * 1.7;
  let f: Float32Array = u;
  for (let r = 0; r < ROUNDS; r++) {
    if (reach) { const v = new Float32Array(n * m); for (let k = 0, q = 0; k < v.length; k++) { let t = u[k]; for (let i = 0; i < 2 * STEPS; i++) t += u[near[q++]]; v[k] = t / (2 * STEPS + 1); } u = v; }
    const a = blur(u, n, m, s), b = blur(u, n, m, s * 1.6); f = a; for (let k = 0; k < f.length; k++) f[k] -= b[k];
    u = new Float32Array(n * m); for (let k = 0; k < u.length; k++) u[k] = Math.tanh(9 * f[k] + bias);
  }
  // Move the zero line so that the raised area has the wanted share, and even out the height of the ridges
  const sorted = Float32Array.from(f).sort(), at = (q: number) => sorted[Math.min(Math.max(Math.round(q * (sorted.length - 1)), 0), sorted.length - 1)], level = at(1 - o.share), up = Math.max(at(0.98) - level, 1e-6), down = Math.max(level - at(0.02), 1e-6);
  const out = new Float64Array((g.nu + 1) * (g.nv + 1)), w = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
  for (let j = 0, k = 0; j <= g.nv; j++) {
    const y = (-g.lv / 2 + (g.lv * j) / g.nv) / e + nv, J = Math.floor(y), wy = w(y - J);
    for (let i = 0; i <= g.nu; i++, k++) {
      const x = (-g.lu / 2 + (g.lu * i) / g.nu) / e + nu, I = Math.floor(x), wx = w(x - I); let q = 0;
      for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) q += wy[b] * wx[a] * f[(J + b - 1) * n + I + a - 1];
      q -= level; out[k] = q / (q > 0 || !o.even ? up : down);
    }
  }
  return out;
}

export interface Seed { /** distance from the center */ r: number; /** radians */ angle: number; scale: number; /** 0 in the center, 1 at the rim */ out: number }
/** Points like the seeds of a sunflower: each one is turned by the same angle and lies a little further out, matching its size. */
export function sunflower(count: number, spacing: number, turn: number, skip: number, inner: number, outer: number): Seed[] {
  const all: Seed[] = []; let area = 0; // in units of the area that one seed takes up when packed tightly
  for (let k = 0; k < count + skip; k++) {
    const out = Math.max(k - skip, 0) / Math.max(count - 1, 1), scale = inner + (outer - inner) * out; area += 0.5 * scale * scale;
    if (k >= skip) all.push({ r: spacing * Math.sqrt((area * 0.866) / Math.PI), angle: k * turn, scale, out }); area += 0.5 * scale * scale;
  }
  return all;
}
