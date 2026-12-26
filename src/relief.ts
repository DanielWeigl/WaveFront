/** Height maps from fractals. All functions fill a grid with values from 0 to 1. */
import { hash } from './formula';

/** Grid over an area of `lu` x `lv` mm, centered at 0, with nu x nv squares */
export interface Grid { nu: number; nv: number; lu: number; lv: number }
const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);
function fill(g: Grid, f: (u: number, v: number) => number): Float64Array {
  const out = new Float64Array((g.nu + 1) * (g.nv + 1));
  for (let j = 0, k = 0; j <= g.nv; j++) for (let i = 0; i <= g.nu; i++, k++) out[k] = f(-g.lu / 2 + (g.lu * i) / g.nu, -g.lv / 2 + (g.lv * j) / g.nv);
  return out;
}
/** Softens a height map (Gaussian), so that shapes smaller than about `size` mm disappear. */
export function soften(h: Float64Array, g: Grid, size: number): Float64Array {
  const pass = (src: Float64Array, n: number, m: number, step: number, across: number, s: number) => {
    const r = Math.min(Math.ceil(s * 3), n); if (s < 0.2) return src;
    const w = Array.from({ length: r + 1 }, (_, i) => Math.exp((-i * i) / (2 * s * s))), sum = w.reduce((a, b, i) => a + (i ? 2 * b : b), 0), out = new Float64Array(src.length);
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
      let q = src[j * across + i * step] * w[0];
      for (let k = 1; k <= r; k++) q += w[k] * (src[j * across + Math.max(i - k, 0) * step] + src[j * across + Math.min(i + k, n) * step]);
      out[j * across + i * step] = q / sum;
    }
    return out;
  };
  const s = size / 3, row = g.nu + 1;
  return pass(pass(h, g.nu, g.nv, 1, row, (s * g.nu) / g.lu), g.nv, g.nu, row, 1, (s * g.nv) / g.lv);
}

export interface Escape { set: 'mandelbrot' | 'julia'; look: 'slope' | 'lines'; power: number; x: number; y: number; /** doublings */ zoom: number; n: number; jx: number; jy: number; /** line width in mm */ w: number; /** radians */ angle: number }
/** Mandelbrot or Julia set for z^power + c. `slope` rises towards the set, `lines` raises the set and its fine branches to an even height. */
export function escape(o: Escape, g: Grid): Float64Array {
  const d = Math.min(Math.max(Math.round(o.power), 2), 8), N = Math.min(Math.max(Math.round(o.n), 5), 1000), unit = 3 / 2 ** o.zoom / Math.min(g.lu, g.lv), co = Math.cos(o.angle), si = Math.sin(o.angle);
  const inside = -1, lines = o.look === 'lines';
  const h = fill(g, (u, v) => {
    const px = o.x + (u * co + v * si) * unit, py = o.y + (v * co - u * si) * unit, julia = o.set === 'julia', cx = julia ? o.jx : px, cy = julia ? o.jy : py;
    let x = julia ? px : 0, y = julia ? py : 0, dx = julia ? 1 : 0, dy = 0;
    for (let n = 0; n < N; n++) {
      let a = 1, b = 0; for (let k = 1; k < d; k++) { const q = a * x - b * y; b = a * y + b * x; a = q; } // z^(d-1)
      if (lines) { const q = d * (a * dx - b * dy) + (julia ? 0 : 1); dy = d * (a * dy + b * dx); dx = q; }
      const q = a * x - b * y + cx; y = a * y + b * x + cy; x = q;
      const m = x * x + y * y;
      if (m > 1e6) {
        if (!lines) return n + 1 - Math.log(Math.log(m) / 2 / Math.log(1000)) / Math.log(d);
        const l = Math.sqrt(m); return (l * Math.log(l)) / Math.max(Math.hypot(dx, dy), 1e-300) / unit; // distance to the set in mm
      }
    }
    return inside;
  });
  if (lines) return h.map((q) => (q === inside ? 1 : 1 - clamp01(q / Math.max(o.w, 1e-3)) ** 2)).map((q) => q * q * (3 - 2 * q));
  let lo = Infinity; for (const q of h) if (q !== inside && q < lo) lo = q;
  const top = Math.log(1 + Math.max(N - lo, 1));
  return h.map((q) => (q === inside ? 1 : clamp01(Math.log(1 + Math.max(q - lo, 0)) / top)));
}

/** Smooth gradient noise, about -1 to 1. */
export function gradient(x: number, y: number, seed: number): number {
  const X = Math.floor(x), Y = Math.floor(y), u = x - X, v = y - Y, f = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const dot = (i: number, j: number) => { const a = hash(X + i, Y + j, seed) * Math.PI; return Math.cos(a) * (u - i) + Math.sin(a) * (v - j); };
  const p = f(u), a = dot(0, 0), b = dot(1, 0), c = dot(0, 1), d = dot(1, 1);
  const q = a + (b - a) * p, r = c + (d - c) * p; return (q + (r - q) * f(v)) * 1.5;
}
export interface Terrain { type: 'hills' | 'ridges' | 'billows'; seed: number; /** size of the largest shapes in mm */ size: number; layers: number; /** 0 to 1 */ rough: number; warp: number; valley: number; stretch: number; angle: number; /** grid spacing in mm */ res: number }
/** Layered noise: every layer has half the size and a share of the height of the one before. */
export function terrain(o: Terrain, g: Grid): Float64Array {
  const co = Math.cos(o.angle), si = Math.sin(o.angle), long = Math.sqrt(o.stretch), seed = Math.round(o.seed) * 32;
  // Layers finer than two grid squares would only add noise
  const layers = Math.max(1, Math.min(Math.round(o.layers), 10, 1 + Math.floor(Math.log2(Math.max(o.size / (2 * o.res), 1)))));
  // Every layer is turned a little, so that the grid of the noise does not show
  const rot = Array.from({ length: layers }, (_, k) => [Math.cos(k * 0.65 + 0.4), Math.sin(k * 0.65 + 0.4)]);
  const h = fill(g, (u, v) => {
    let x = ((u * co + v * si) / long / o.size), y = ((v * co - u * si) * long) / o.size;
    if (o.warp) { const a = gradient(x + 7.3, y - 2.1, seed + 30), b = gradient(x - 4.7, y + 9.2, seed + 31); x += a * o.warp; y += b * o.warp; }
    let sum = 0, amp = 1, carry = 1;
    for (let k = 0, f = 1; k < layers; k++, f *= 2, amp *= o.rough) {
      const [c, s] = rot[k], n = gradient((x * c - y * s) * f + k * 17.1, (x * s + y * c) * f - k * 9.7, seed + k);
      if (o.type === 'hills') sum += amp * n;
      else if (o.type === 'billows') sum += amp * Math.sqrt(n * n + 0.002);
      else { const r = (1 - Math.sqrt(n * n + 0.0004)) ** 2; sum += amp * r * carry; carry = clamp01(r * 1.6); } // details mainly on the ridges
    }
    return sum;
  });
  let lo = Infinity, hi = -Infinity; for (const q of h) { if (q < lo) lo = q; if (q > hi) hi = q; }
  return h.map((q) => ((q - lo) / Math.max(hi - lo, 1e-9)) ** (1 + 2 * o.valley));
}
