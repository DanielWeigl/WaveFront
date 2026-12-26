import type { MeshData } from './geometry';
/** Binäres STL in Millimetern. */
export function toSTL({ pos, idx }: Pick<MeshData, 'pos' | 'idx'>): ArrayBuffer {
  const n = idx.length / 3, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  new Uint8Array(buf).set(new TextEncoder().encode('WaveFront STL, Einheit mm'));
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
