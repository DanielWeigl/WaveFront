/** Prüft, welche Stellen eine 3-Achs-Fräse mit Zylinder- oder Kugelfräser nicht erreicht. */
import type { MeshData } from './geometry';
import type { Mill } from './model';

export interface MillResult { /** je Ecke: 0 erreichbar, 1 zu eng für den Fräser, 2 von der Fräserseite aus verdeckt */ cls: Uint8Array; narrow: number; hidden: number; depth: number; px: number }

export function checkMill({ pos, nor, idx }: MeshData, size: [number, number, number], mill: Mill): MillResult {
  const tools: { r: number; ball: boolean }[] = [];
  if (mill.flatOn) tools.push({ r: mill.flat / 2, ball: false });
  if (mill.ballOn) tools.push({ r: mill.ball / 2, ball: true });
  const rMax = Math.max(...tools.map((t) => t.r), 0.1), rMin = Math.min(...tools.map((t) => t.r), rMax);
  // Raster fein genug für den kleinsten Fräser, aber begrenzt, damit große Platten flott bleiben
  const px = Math.max(Math.max(size[0], size[1]) / 600, Math.min(rMin / 5, 0.5), rMax / 12);
  const pad = Math.ceil(rMax / px) + 2, nx = Math.ceil(size[0] / px) + 2 * pad, ny = Math.ceil(size[1] / px) + 2 * pad;
  const x0 = -(nx * px) / 2, y0 = -(ny * px) / 2;
  // Neben und unter dem Teil darf der Fräser um seinen Radius in die Opferplatte tauchen, sonst bliebe am Rand immer eine Kehle.
  // Von unten gefräst ist dasselbe wie von oben mit gespiegeltem z
  const sides = (mill.flip ? [1, -1] : [1]).map((s) => {
    const base = (s > 0 ? 0 : -size[2]) - rMax, H = heights(pos, idx, s, nx, ny, x0, y0, px, base);
    return { s, H, C: tools.map((t) => close(H, nx, ny, px, t, base)) };
  });
  const n = pos.length / 3, cls = new Uint8Array(n);
  let top = -Infinity, low = Infinity;
  for (let i = 0; i < n; i++) {
    const z = pos[i * 3 + 2], N = nor[i * 3 + 2];
    if (z > top) top = z; if (z < low) low = z;
    if (!mill.flip && z < 0.01 && N < -0.9) continue; // Auflagefläche
    // Ein Stück nach außen gehen, damit senkrechte Wände nicht ihre eigene Oberkante treffen
    const h = Math.hypot(nor[i * 3], nor[i * 3 + 1]), k = h > 0.05 ? (1.3 * px) / h : 0;
    const cx = Math.floor((pos[i * 3] + nor[i * 3] * k - x0) / px), cy = Math.floor((pos[i * 3 + 1] + nor[i * 3 + 1] * k - y0) / px);
    let rest = Infinity, cover = Infinity;
    for (const { s, H, C } of sides) {
      cover = Math.min(cover, around(H, cx, cy, nx, ny) - s * z);
      for (const c of C) rest = Math.min(rest, around(c, cx, cy, nx, ny) - s * z);
    }
    if (cover > mill.tol) cls[i] = 2; else if (rest > mill.tol) cls[i] = 1;
  }
  let area = 0; const part = [0, 0, 0];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const A = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; area += A;
    for (const q of [a, b, c]) part[cls[q / 3]] += A / 3;
  }
  return { cls, narrow: part[1] / (area || 1), hidden: part[2] / (area || 1), depth: n ? top - low : 0, px };
}

function around(H: Float32Array, cx: number, cy: number, nx: number, ny: number) {
  let m = Infinity;
  for (let j = Math.max(cy - 1, 0); j <= Math.min(cy + 1, ny - 1); j++) for (let i = Math.max(cx - 1, 0); i <= Math.min(cx + 1, nx - 1); i++) m = Math.min(m, H[j * nx + i]);
  return m;
}
/** Höchster Punkt des Modells über jeder Rasterzelle. */
function heights(pos: Float32Array, idx: Uint32Array, s: number, nx: number, ny: number, x0: number, y0: number, px: number, base: number) {
  const H = new Float32Array(nx * ny).fill(base);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ax = (pos[a] - x0) / px - 0.5, ay = (pos[a + 1] - y0) / px - 0.5, bx = (pos[b] - x0) / px - 0.5, by = (pos[b + 1] - y0) / px - 0.5, qx = (pos[c] - x0) / px - 0.5, qy = (pos[c + 1] - y0) / px - 0.5;
    const d = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
    if (d * s <= 1e-9) continue; // zeigt vom Fräser weg oder steht senkrecht
    for (let j = Math.max(0, Math.ceil(Math.min(ay, by, qy))); j <= Math.min(ny - 1, Math.max(ay, by, qy)); j++)
      for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, qx))); i <= Math.min(nx - 1, Math.max(ax, bx, qx)); i++) {
        const v = ((i - ax) * (qy - ay) - (j - ay) * (qx - ax)) / d, w = ((bx - ax) * (j - ay) - (by - ay) * (i - ax)) / d;
        if (v < -1e-6 || w < -1e-6 || v + w > 1 + 1e-6) continue;
        const z = s * (pos[a + 2] + v * (pos[b + 2] - pos[a + 2]) + w * (pos[c + 2] - pos[a + 2]));
        if (z > H[j * nx + i]) H[j * nx + i] = z;
      }
  }
  return H;
}
/** Oberfläche, die der Fräser höchstens freilegt: erst die tiefste Fräserlage je Punkt, dann deren Hüllfläche. */
function close(H: Float32Array, nx: number, ny: number, px: number, tool: { r: number; ball: boolean }, base: number) {
  const grow = (A: Float32Array, low: number) => (tool.ball ? growBall : growFlat)(A, new Float32Array(A.length).fill(low), nx, ny, px, tool.r);
  // Die Hüllfläche ist ein Minimum, also dasselbe mit umgekehrtem Vorzeichen
  const T = grow(H, base); for (let i = 0; i < T.length; i++) T[i] = -T[i];
  const C = grow(T, -Infinity); for (let i = 0; i < C.length; i++) C[i] = -C[i];
  return C;
}
/** Größter Wert unter der Fräserkugel, je Abstand um deren Anstieg vermindert. */
function growBall(A: Float32Array, out: Float32Array, nx: number, ny: number, px: number, r: number) {
  const R = Math.floor(r / px);
  for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
    const q = Math.hypot(di, dj) * px; if (q > r) continue;
    const lift = r - Math.sqrt(r * r - q * q), o = dj * nx + di, i0 = Math.max(0, -di), i1 = Math.min(nx, nx - di);
    for (let j = Math.max(0, -dj), e = Math.min(ny, ny - dj); j < e; j++)
      for (let p = j * nx + i0, end = j * nx + i1; p < end; p++) { const v = A[p + o] - lift; if (v > out[p]) out[p] = v; }
  }
  return out;
}
/** Größter Wert unter der Kreisscheibe. Je Zeile der Scheibe genügen zwei überlappende Fenster, deren Breite eine Zweierpotenz ist. */
function growFlat(A: Float32Array, out: Float32Array, nx: number, ny: number, px: number, r: number) {
  const R = Math.floor(r / px), W = nx + 2 * R, win: Float32Array[] = [new Float32Array(W * ny).fill(-Infinity)];
  for (let j = 0; j < ny; j++) win[0].set(A.subarray(j * nx, (j + 1) * nx), j * W + R);
  for (let w = 1; 2 * w <= 2 * R + 1; w *= 2) { // win[k][p] ist das Maximum der 2^k Werte ab p
    const a = win.at(-1)!, b = new Float32Array(a.length).fill(-Infinity);
    for (let j = 0; j < ny; j++) for (let p = j * W, e = p + W - 2 * w; p <= e; p++) b[p] = a[p] > a[p + w] ? a[p] : a[p + w];
    win.push(b);
  }
  for (let dj = -R; dj <= R; dj++) {
    let h = R; while (h > 0 && Math.hypot(h, dj) * px > r) h--;
    if (Math.hypot(h, dj) * px > r) continue;
    const k = Math.floor(Math.log2(2 * h + 1)), a = win[k], o1 = R - h, o2 = R + h + 1 - (1 << k);
    for (let j = Math.max(0, -dj), e = Math.min(ny, ny - dj); j < e; j++)
      for (let i = 0, p = j * nx, q = (j + dj) * W; i < nx; i++, p++, q++) { const u = a[q + o1], v = a[q + o2], m = u > v ? u : v; if (m > out[p]) out[p] = m; }
  }
  return out;
}
