import type { MeshData } from './geometry';

const GRID = 0.01, BELOW = 3e-4, FROM = 2e-4, TO = 1e-3;
/**
 * CAM programs slice at round heights such as 18.9 mm. If a groove or a saddle starts exactly there, its two sides lie so close together
 * in the slice that they count as touching. So points close to a multiple of 0.01 mm move up by at most half a micrometer.
 * The order of all heights stays the same. Flat areas, the bottom and the top keep their exact height.
 */
export function clearOfLevels({ pos, idx }: Pick<MeshData, 'pos' | 'idx'>): Float32Array {
  const flat = new Map<number, number>(), out = pos.slice(); let lo = Infinity, hi = -Infinity;
  for (let i = 2; i < pos.length; i += 3) { if (pos[i] < lo) lo = pos[i]; if (pos[i] > hi) hi = pos[i]; }
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], z = pos[a + 2]; if (pos[b + 2] !== z || pos[c + 2] !== z) continue;
    flat.set(z, (flat.get(z) ?? 0) + Math.abs((pos[b] - pos[a]) * (pos[c + 1] - pos[a + 1]) - (pos[c] - pos[a]) * (pos[b + 1] - pos[a + 1])) / 2);
  }
  // Points right next to a flat area belong to it, 1 mm² and more counts as one
  const keep = new Set<number>(), key = (z: number) => Math.round(z / BELOW); for (const [z, area] of flat) if (area > 1) for (const k of [-1, 0, 1]) keep.add(key(z) + k);
  for (let i = 2; i < pos.length; i += 3) {
    const z = pos[i], level = Math.round(z / GRID) * GRID, d = z - level;
    if (d < -BELOW || d > TO || z - lo < TO || hi - z < TO || keep.has(key(z))) continue;
    out[i] = level + FROM + ((d + BELOW) / (TO + BELOW)) * (TO - FROM);
  }
  return out;
}
/** Binary STL in millimeters. */
export function toSTL(mesh: Pick<MeshData, 'pos' | 'idx'>): ArrayBuffer {
  const pos = clearOfLevels(mesh), { idx } = mesh;
  const n = idx.length / 3, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  new Uint8Array(buf).set(new TextEncoder().encode('WaveFront STL, units: mm'));
  dv.setUint32(80, n, true);
  for (let t = 0, o = 84; t < n; t++, o += 50) {
    const [a, b, c] = [idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3];
    const u = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), v = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]);
    const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m) || 1;
    for (let k = 0; k < 3; k++) {
      dv.setFloat32(o + k * 4, m[k] / l, true);
      dv.setFloat32(o + 12 + k * 4, pos[a + k], true); dv.setFloat32(o + 24 + k * 4, pos[b + k], true); dv.setFloat32(o + 36 + k * 4, pos[c + k], true);
    }
  }
  return buf;
}
