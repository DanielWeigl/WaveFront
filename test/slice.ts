/** Finds points that several surfaces share after welding by exact position, as a program does that only gets the STL. */
export function contacts(pos: Float32Array, idx: Uint32Array) {
  const ids = new Map<string, number>(), w = new Uint32Array(pos.length / 3);
  for (let i = 0; i < w.length; i++) { const k = `${pos[i * 3] + 0},${pos[i * 3 + 1] + 0},${pos[i * 3 + 2] + 0}`; let n = ids.get(k); if (n === undefined) ids.set(k, (n = ids.size)); w[i] = n; }
  const fans = new Map<number, [number, number][]>();
  for (let i = 0; i < idx.length; i += 3) {
    const t = [w[idx[i]], w[idx[i + 1]], w[idx[i + 2]]]; if (new Set(t).size < 3) continue;
    for (let k = 0; k < 3; k++) { const f = fans.get(t[k]) ?? []; f.push([t[(k + 1) % 3], t[(k + 2) % 3]]); fans.set(t[k], f); }
  }
  let found = 0; // the triangles around a point have to form exactly one ring
  for (const f of fans.values()) { const next = new Map(f); let c: number | undefined = f[0][0], n = 0; do { c = next.get(c!); n++; } while (c !== undefined && c !== f[0][0] && n <= f.length); if (next.size !== f.length || n !== f.length) found++; }
  return found;
}
/** Slices triangles like a CAM program and returns the points where more than two lines meet, after joining points closer than tol. */
export function slice(pos: Float32Array, idx: Uint32Array, z: number, tol: number, fine = 2e-5) {
  const seg: number[][][] = [], deg = new Map<number, number>(), where: number[][] = [];
  const cut = (a: number, b: number) => { const [p, q] = a < b ? [a * 3, b * 3] : [b * 3, a * 3], t = (z - pos[p + 2]) / (pos[q + 2] - pos[p + 2]); return [pos[p] + t * (pos[q] - pos[p]), pos[p + 1] + t * (pos[q + 1] - pos[p + 1])]; };
  for (let i = 0; i < idx.length; i += 3) {
    const v = [idx[i], idx[i + 1], idx[i + 2]], up = v.map((k) => pos[k * 3 + 2] > z), pts: number[][] = [];
    for (let k = 0; k < 3; k++) if (up[k] !== up[(k + 1) % 3]) pts.push(cut(v[k], v[(k + 1) % 3]));
    if (pts.length === 2) seg.push(pts);
  }
  // Joins all points that are connected by steps shorter than tol. It must not depend on the order, otherwise one point could end up in two groups.
  const group: number[] = [], root = (i: number) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; }, cells = new Map<string, number[]>();
  const id = (p: number[]) => {
    const n = where.length, X = Math.round(p[0] / tol), Y = Math.round(p[1] / tol); where.push(p); group.push(n);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const m of cells.get(`${X + a},${Y + b}`) ?? []) if (Math.hypot(where[m][0] - p[0], where[m][1] - p[1]) < tol) group[root(n)] = root(m);
    const key = `${X},${Y}`, l = cells.get(key); if (l) l.push(n); else cells.set(key, [n]); return n;
  };
  const ends = seg.map(([a, b]) => [id(a), id(b)]);
  // Steps along an outline that are finer than an STL can store only belong to a corner. Without them, a corner next to a slicing height looks like a contact.
  seg.forEach(([a, b], i) => { if (Math.hypot(a[0] - b[0], a[1] - b[1]) < fine) group[root(ends[i][0])] = root(ends[i][1]); });
  for (const [a, b] of ends) { const i = root(a), j = root(b); if (i !== j) for (const k of [i, j]) deg.set(k, (deg.get(k) ?? 0) + 1); }
  return { seg: seg.length, bad: [...deg].filter(([, n]) => n > 2).map(([i, n]) => [...where[i], n]) };
}
