/** Hand carvings as a depth map. "door": the front of an old chest or door with a rosette, leaves, dots, corner pieces and a notched border.
 * "rose": a flower with long and short petals, gouge cuts between them and a knob, framed by leaves, dots and notches. */
import { hash } from './formula';
import type { Grid } from './relief';

/** Lengths in mm. A count or a size of 0 leaves the part out. */
export interface Carving {
  type: string; depth: number; hand: number; seed: number;
  rose: number; layers: number; petals: number; fewer: number; veins: number; knob: number; flutes: number; flute: number;
  leaves: number; circle: number; leaf: number; leafw: number; thorns: number; dots: number; dot: number; score: number;
  corner: number; rough: number; notch: number; pitch: number; edge: number; both: boolean;
  long: number; longl: number; longw: number; short: number; shortl: number; shortw: number; cuts: number; cutl: number; cutw: number; rib: number; marks: number; boss: number;
  ring: number; sprigs: number; far: number; stretch: number; spots: number; away: number; sides: boolean;
}
const TAU = 2 * Math.PI, clamp = (v: number, a = 0, b = 1) => Math.min(Math.max(v, a), b), whole = (v: number, max: number) => clamp(Math.round(v), 0, max);

/** Depth of the carving at every point of the grid, from 0 to `depth`. */
export function carving(o: Carving, g: Grid): Float64Array {
  const cell = Math.max(g.lu / g.nu, g.lv / g.nv), wall = 1.5 * cell, D = Math.max(o.depth, 0), hand = clamp(o.hand / 100), seed = Math.round(o.seed) * 16;
  /** 0 to 1 across an upright cut, so that its edge does not become a staircase */
  const cut = (d: number) => clamp(d / wall + 0.5);
  /** Irregularity from -1 to 1 for the piece `i` of the part `part` */
  const wobble = (part: number, i: number, k = 0) => hand * hash(i, k, seed + part);
  const noise = (x: number, y: number, part: number) => {
    const i = Math.floor(x), j = Math.floor(y), s = (q: number) => q * q * (3 - 2 * q), u = s(x - i), v = s(y - j), at = (a: number, b: number) => hash(i + a, j + b, seed + part);
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
  /** Thumbnail cut: upright at n = 0, rising to its round end at n = h. `s` runs from -1 to 1 across the cut. */
  const thumb = (s: number, n: number, h: number) => { const reach = h * Math.sqrt(Math.max(1 - s * s, 0)); return n >= reach || reach < 1e-6 ? 0 : (1 - n / reach) ** 0.8 * (0.35 + 0.65 * (1 - s * s)) * cut(n + wall / 2); };
  /** Divides a length into equal cuts: number of the cut and position within it from -1 to 1 */
  const divide = (at: number, length: number, pitch: number): [number, number] => { const n = Math.max(1, Math.round(length / pitch)), q = clamp(at / length, 0, 0.999999) * n, i = Math.floor(q); return [i, 2 * (q - i) - 1]; };

  // Rosette
  const R = Math.max(o.rose, 0), flutes = whole(o.flutes, 200), ring = flutes ? clamp(o.flute, 0, R * 0.8) : 0, R0 = R - ring, knob = clamp(o.knob, 0, R0 * 0.8), layers = whole(o.layers, 6), veins = whole(o.veins, 7);
  const petals = Array.from({ length: layers }, (_, l) => Math.max(3, whole(o.petals, 90) - l * whole(o.fewer, 30)));
  const radius = Array.from({ length: layers }, (_, l) => knob + (R0 - knob) * (1 - l / layers) ** 0.95);
  const rosette = (r: number, a: number): number => {
    if (r > R + wall) return 0;
    let z = 0;
    if (ring > 0) {
      const q = ((a / TAU + 1) % 1) * flutes, i = Math.floor(q), s = 2 * (q - i) - 1, end = R - Math.min((Math.PI * R) / flutes, ring * 0.8) * (1 - Math.sqrt(1 - s * s)) * 0.8 + wobble(1, i) * ring * 0.08;
      const k = clamp((end - r) / ring); z = 0.62 * D * (1 - (1 - k) ** 2.2) * (0.5 + 0.5 * (1 - s * s)) * (1 + 0.12 * wobble(2, i));
    } else if (!layers) z = 0.6 * D * cut(R0 - r) * Math.sqrt(clamp(1 - (r / R0) ** 2 * 0.9));
    for (let l = 0; l < layers; l++) {
      const n = petals[l], w = (Math.PI * radius[l]) / n, q = ((a / TAU + 1 + (l & 1 ? 0.5 / n : 0)) % 1) * n, i = Math.floor(q), s = 2 * (q - i) - 1;
      const edge = radius[l] - Math.min(w, radius[l] * 0.4) * 0.75 * (1 - Math.sqrt(1 - s * s)) + wobble(3 + l, i) * w * 0.06, inside = cut(edge - r); if (!inside) break;
      const foot = l + 1 < layers ? radius[l + 1] * 0.9 : knob, t = clamp((radius[l] - r) / Math.max(radius[l] - foot, 1e-6)); // 0 at the edge, 1 at the foot of the next layer
      // Every petal is slightly round, with a groove towards its neighbors and shorter ones along it
      const half = (w * r) / radius[l]; let groove = 0.2 * clamp(1 - ((1 - Math.abs(s)) * half) / Math.max(w * 0.22, cell)) * clamp(t * 4);
      for (let v = 0; v < veins; v++) { const c = ((2 * (v + 1)) / (veins + 1) - 1) * 0.92, len = 0.78 + 0.12 * wobble(9 + l, i, v); groove = Math.max(groove, 0.26 * clamp(1 - (Math.abs(s - c) * half) / Math.max((w * 0.36) / (veins + 1), cell)) * clamp(5 * (t - 1 + len)) * clamp(1.6 - t)); }
      const top = D * clamp(0.1 + 0.58 * t ** 1.2 + 0.07 * s * s + groove); z += (top - z) * inside;
    }
    if (knob > 0) { const k = 0.72 * D * Math.sqrt(clamp(1 - (r / knob) ** 2)); z += (0.75 * D - k - z) * cut(knob - r); }
    return Math.max(z, 0);
  };

  // Flower
  const boss = Math.max(o.boss, 0), rib = clamp(o.rib / 100), marks = clamp(o.marks / 100);
  const long = { n: whole(o.long, 32), L: Math.max(o.longl, 0), W: Math.max(o.longw, 0) / 2, from: 0, id: 50 }, short = { n: whole(o.short, 32), L: Math.max(o.shortl, 0), W: Math.max(o.shortw, 0) / 2, from: 0.5, id: 60 };
  const cuts = { n: whole(o.cuts, 64), L: Math.max(o.cutl, 0), W: Math.max(o.cutw, 0) / 2, from: 0.5, id: 70 };
  /** The nearest of `n` pieces around the center: its number, and the position along and across it */
  const nearest = (r: number, a: number, e: typeof long): [number, number, number] => { const i = Math.round((a / TAU) * e.n - e.from), id = ((i % e.n) + e.n) % e.n, b = ((i + e.from) * TAU) / e.n + 0.05 * wobble(e.id, id); return [id, r * Math.cos(a - b), r * Math.sin(a - b)]; };
  const flower = (r: number, a: number): number => {
    let z = 0;
    for (const e of [long, short]) {
      if (!e.n || !e.L || !e.W || r > e.L * 1.2) continue;
      const [i, x, y] = nearest(r, a, e), L = e.L * (1 + 0.07 * wobble(e.id + 1, i)), W = e.W * (1 + 0.1 * wobble(e.id + 2, i)), k = x / L; if (k <= 0 || k >= 1) continue;
      const h = W * Math.sin(Math.min(1, 0.3 + 1.35 * k) * (Math.PI / 2)) * (1 - k ** 5) ** 0.62, q = Math.abs(y) / Math.max(h, 1e-6); if (q >= 1) continue;
      // Two hollows side by side, between them a rib that reaches almost up to the surface; the gouge leaves small steps across
      const ridge = clamp(1 - Math.abs(y) / Math.max(W * 0.17, 1.2 * cell)), step = (x + 0.25 * Math.abs(y)) / Math.max(e.L / 13, 2 * cell), chip = 2 * (step - Math.floor(step)) - 1;
      z = Math.max(z, D * (0.84 - 0.34 * k) * (1 - q ** 2.6) ** 0.75 * (1 - 0.8 * rib * ridge) * (1 - 0.16 * marks * chip * chip * (1 - ridge)));
    }
    if (cuts.n && cuts.L && cuts.W && r < cuts.L * 1.2) {
      const [i, x, y] = nearest(r, a, cuts), L = cuts.L * (1 + 0.08 * wobble(71, i)), W = Math.min(cuts.W * (1 + 0.1 * wobble(72, i)), L / 2), q = Math.hypot(Math.max(x - L + W, 0), y) / W;
      if (x > 0 && q < 1) z = Math.max(z, 0.68 * D * Math.sqrt(1 - q * q));
    }
    if (boss > 0) {
      z = Math.max(z, 0.9 * D * clamp(1 - (r - boss) / Math.max(boss * 0.22, wall)));
      // The knob is cut with flat strokes, so it is a little angular
      const flat = hand * 0.05 * Math.cos(5 * a + seed) * clamp(r / boss), k = 0.86 * D * Math.sqrt(clamp(1 - (r / boss) ** 2 - flat)); z += (0.9 * D - k - z) * cut(boss - r);
    }
    return Math.max(z, 0);
  };

  // Leaves and dots around it
  const leaves = whole(o.leaves, 60), dots = whole(o.dots, 120), C = Math.max(o.circle, 0), len = Math.max(o.leaf, 0), wide = Math.max(o.leafw, 0) / 2, thorns = whole(o.thorns, 8), dot = Math.max(o.dot, 0), score = Math.max(o.score, 0);
  const leafAt = (t: number, s: number, i: number): number => {
    const L = len * (1 + 0.1 * wobble(20, i)), W = wide * (1 + 0.12 * wobble(21, i)), base = W * 0.55 * (1 - clamp((s / W) ** 2)), k = t / L; let z = 0;
    if (t > -W && t < L) {
      const h = W * (1 - clamp(k) ** 2.4) ** 0.8 * (0.86 + 0.14 * Math.sin(clamp(k) * Math.PI)), q = Math.abs(s) / Math.max(h, 1e-6);
      if (q < 1) z = 0.72 * D * (1 - 0.6 * clamp(k)) * Math.sqrt(1 - q * q) * (1 - 0.45 * clamp(1 - Math.abs(s) / Math.max(W * 0.2, cell))) * cut(t - base);
    }
    for (let j = 0; j < thorns; j++) for (const side of [-1, 1]) {
      const l = W * 1.1 * (1 + 0.25 * wobble(22, i, 2 * j + (side > 0 ? 1 : 0))), at = L * (0.16 + (0.44 * j) / Math.max(thorns - 1, 1)), a = 0.62 + 0.2 * wobble(23, i, 2 * j + (side > 0 ? 1 : 0)), x = t - at, y = side * s - W * (1 - (at / L) ** 2.4) * 0.72;
      const u = (x * Math.cos(a) + y * Math.sin(a)) / l, v = (y * Math.cos(a) - x * Math.sin(a)) / (l * 0.17); if (u <= 0 || u >= 1) continue;
      const lens = Math.sin(Math.PI * u ** 0.75); if (Math.abs(v) < lens) z = Math.max(z, 0.42 * D * lens * (1 - Math.abs(v) / lens));
    }
    return z;
  };
  const dent = (d: number, i: number) => { const q = d / (dot * (1 + 0.12 * wobble(26, i))); return q < 1 ? 0.6 * D * Math.sqrt(1 - q * q) : 0; };
  const circle = (r: number, c: number) => (score > 0 && c > 0 ? Math.min(0.3 * D, score) * clamp(1 - Math.abs(r - c) / Math.max(score / 2, cell)) : 0);
  // The leaves of the flower stand on an ellipse, halfway between pointing away from the center and standing upright on it
  const sprigs = len > 0 && wide > 0 ? Array.from({ length: whole(o.sprigs, 60) }, (_, i) => {
    const b = ((i + 0.5) * TAU) / whole(o.sprigs, 60), up = Math.max(o.stretch, 0) / 100, x = o.far * Math.sin(b), y = o.far * up * Math.cos(b), out = Math.atan2(x, y); let turn = b - out; turn -= TAU * Math.round(turn / TAU);
    const a = out + turn / 2 + 0.08 * wobble(24, i); return { x, y, s: Math.sin(a), c: Math.cos(a) };
  }) : [];
  const spots = dot > 0 ? Array.from({ length: whole(o.spots, 120) }, (_, i) => { const b = (i * TAU) / whole(o.spots, 120), e = Math.max(o.away, 0) * (1 + 0.03 * wobble(25, i)); return [e * Math.sin(b), e * Math.cos(b)]; }) : [];
  const beside = (x: number, y: number, r: number): number => {
    let z = circle(r, o.ring);
    sprigs.forEach((l, i) => { const dx = x - l.x, dy = y - l.y; if (dx * dx + dy * dy < (1.3 * len + 3 * wide) ** 2) z = Math.max(z, leafAt(dx * l.s + dy * l.c, dx * l.c - dy * l.s, i)); });
    spots.forEach(([u, v], i) => { z = Math.max(z, dent(Math.hypot(x - u, y - v), i)); });
    return z;
  };
  const around = (x: number, y: number, r: number, a: number): number => {
    let z = circle(r, C);
    if (leaves && len > 0 && wide > 0) { const i = Math.round((a / TAU) * leaves), b = (i * TAU) / leaves + 0.05 * wobble(24, ((i % leaves) + leaves) % leaves), id = ((i % leaves) + leaves) % leaves; z = Math.max(z, leafAt(r * Math.cos(a - b) - C, r * Math.sin(a - b), id)); }
    if (dots && dot > 0) {
      const i = Math.floor((a / TAU) * dots), id = ((i % dots) + dots) % dots, b = ((i + 0.5) * TAU) / dots, e = C * (1 + 0.03 * wobble(25, id));
      z = Math.max(z, dent(Math.hypot(x - e * Math.sin(b), y - e * Math.cos(b)), id));
    }
    return z;
  };

  // Corner pieces and border
  const rose = o.type === 'rose', inset = Math.max(o.edge, 0), X = g.lu / 2 - inset, Y = g.lv / 2 - inset, K = rose ? 0 : clamp(o.corner, 0, Math.min(X, Y) * 0.95), notch = Math.max(o.notch, 0), pitch = Math.max(o.pitch, 0.5), rough = clamp(o.rough / 100);
  const border = (x: number, y: number): number => {
    const u = X - Math.abs(x), v = Y - Math.abs(y), c = Math.hypot(u, v), quarter = (x > 0 ? 1 : 0) + (y > 0 ? 2 : 0); let z = 0;
    if (K > 0 && u > -wall && v > -wall) {
      const inside = Math.min(cut(K - c), cut(u), cut(v));
      if (inside > 0) z = inside * D * 0.5 * (1 + rough * (0.55 * noise(x / 13, y / 2.6, 40) + 0.3 * noise(x / 5, y / 1.7, 41)));
      if (notch > 0 && c > K - wall && c < K + notch && u > 0 && v > 0) { const [i, s] = divide(Math.atan2(v, u) * K, (Math.PI / 2) * K, pitch); z = Math.max(z, 0.55 * D * thumb(s, c - K, notch * (1 + 0.15 * wobble(30, i, quarter)))); }
    }
    if (notch <= 0) return z;
    // Along the four sides, on the inner side only between the corner pieces
    for (const [n, at, half, side] of rose && o.sides ? [[u, y, g.lv / 2, x > 0 ? 0 : 1]] : [[u, y, Y, x > 0 ? 0 : 1], [v, x, X, y > 0 ? 2 : 3]]) {
      if (Math.abs(at) > half) continue;
      const free = half - K, inner = n >= 0; if (Math.abs(n) > notch * 1.2 + wall || (!inner && !o.both && n < -wall) || (inner && Math.abs(at) > free)) continue;
      const [i, s] = inner ? divide(at + free, 2 * free, pitch) : divide(at + half, 2 * half, pitch), h = notch * (1 + 0.15 * wobble(31, i, side + (inner ? 0 : 4)));
      z = Math.max(z, 0.55 * D * (inner ? thumb(s, n, h) : o.both ? thumb(s, -n, h) : 0));
    }
    return z;
  };

  const out = new Float64Array((g.nu + 1) * (g.nv + 1));
  for (let j = 0, k = 0; j <= g.nv; j++) for (let i = 0; i <= g.nu; i++, k++) {
    const x = -g.lu / 2 + (g.lu * i) / g.nu, y = -g.lv / 2 + (g.lv * j) / g.nv, r = Math.hypot(x, y), a = Math.atan2(x, y); // the angle starts at the top
    out[k] = Math.min(rose ? Math.max(flower(r, a), beside(x, y, r), border(x, y)) : Math.max(r < R + wall && R > 0 ? rosette(r, a) : 0, around(x, y, r, a), border(x, y)), D);
  }
  // Sharp edges run at any angle across the grid and would look like a saw blade. Averaging with the neighbors makes them even.
  for (const [step, n, lines, across] of [[1, g.nu + 1, g.nv + 1, g.nu + 1], [g.nu + 1, g.nv + 1, g.nu + 1, 1]]) for (let j = 0; j < lines; j++) {
    let before = out[j * across]; for (let i = 0; i < n; i++) { const k = j * across + i * step, here = out[k]; out[k] = (before + 2 * here + (i + 1 < n ? out[k + step] : here)) / 4; before = here; }
  }
  return out;
}
