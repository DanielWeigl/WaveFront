import type { Manifold, ManifoldToplevel } from 'manifold-3d';

/** Flat areas parallel to the sides of the design that are at least this large in mm² stay exactly where they are. */
const FLAT = 1;
/**
 * Fewer triangles: joins points as long as the surface moves by at most `tol` millimeters. Joined points move to the best place between them,
 * which would leave flat areas a little uneven. So every flat area is marked, stays separate from its surroundings and is put back into its plane afterwards.
 */
export function optimize(wasm: ManifoldToplevel, model: Manifold, tol: number): Manifold {
  const { Manifold, Mesh } = wasm, g = model.getMesh(), s = g.numProp, P = g.vertProperties, I = g.triVerts, n = I.length / 3;
  // Planes as [axis, position], and for every triangle the number of its plane, 0 for none
  const found = new Map<string, { at: [number, number]; area: number; tris: number[] }>();
  for (let t = 0; t < n; t++) {
    const [a, b, c] = [I[t * 3] * s, I[t * 3 + 1] * s, I[t * 3 + 2] * s];
    for (let k = 0; k < 3; k++) {
      const v = P[a + k]; if (P[b + k] !== v || P[c + k] !== v) continue;
      const u = (k + 1) % 3, w = (k + 2) % 3, key = `${k}:${v}`; let q = found.get(key); if (!q) found.set(key, (q = { at: [k, v], area: 0, tris: [] }));
      q.area += Math.abs((P[b + u] - P[a + u]) * (P[c + w] - P[a + w]) - (P[c + u] - P[a + u]) * (P[b + w] - P[a + w])) / 2; q.tris.push(t); break;
    }
  }
  const planes = [...found.values()].filter((q) => q.area >= FLAT), rest = new Uint8Array(n).fill(1); for (const q of planes) for (const t of q.tris) rest[t] = 0;
  const groups = [Array.from(rest.keys()).filter((t) => rest[t]), ...planes.map((q) => q.tris)], first = Manifold.reserveIDs(groups.length);
  const pos = new Float32Array((P.length / s) * 3), tri = new Uint32Array(n * 3), runIndex: number[] = [0], runOriginalID: number[] = [];
  for (let i = 0; i < pos.length / 3; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = P[i * s + k];
  let o = 0; groups.forEach((list, i) => { if (!list.length) return; for (const t of list) { tri.set(I.subarray(t * 3, t * 3 + 3), o); o += 3; } runIndex.push(o); runOriginalID.push(first + i); });
  const marked = new Manifold(new Mesh({ numProp: 3, vertProperties: pos, triVerts: tri, runIndex: new Uint32Array(runIndex), runOriginalID: new Uint32Array(runOriginalID), mergeFromVert: g.mergeFromVert, mergeToVert: g.mergeToVert }));
  const less = marked.simplify(tol), r = less.getMesh(), Q = r.vertProperties, box = model.boundingBox(); marked.delete(); less.delete();
  // Points that the mesh lists several times have to move together
  const same = new Uint32Array(Q.length / r.numProp).map((_, i) => i); r.mergeFromVert?.forEach((v, i) => (same[v] = r.mergeToVert![i]));
  const out = new Float32Array(same.length * 3); for (let i = 0; i < same.length; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = Math.min(Math.max(Q[same[i] * r.numProp + k], box.min[k]), box.max[k]);
  const put = new Map<number, number>();
  for (let i = 0; i + 1 < r.runIndex.length; i++) {
    const plane = planes[r.runOriginalID[i] - first - 1]; if (!plane) continue;
    const [k, v] = plane.at; for (let j = r.runIndex[i]; j < r.runIndex[i + 1]; j++) put.set(same[r.triVerts[j]] * 3 + k, v);
  }
  for (let i = 0; i < same.length; i++) for (let k = 0; k < 3; k++) { const v = put.get(same[i] * 3 + k); if (v !== undefined) out[i * 3 + k] = v; }
  const joined = r.triVerts.map((v) => same[v]), on = new Set<number>(); for (const [k, v] of put) if (k % 3 === 2 && out[k] === Math.fround(v)) on.add((k - 2) / 3);
  const fixed = unpinch(out, joined, on), used = new Map<number, number>(), pts: number[] = [];
  const tris = fixed.map((v) => { let q = used.get(v); if (q === undefined) { used.set(v, (q = used.size)); pts.push(out[v * 3], out[v * 3 + 1], out[v * 3 + 2]); } return q; });
  const result = new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(pts), triVerts: tris }));
  // Now and then a splinter without volume comes off
  const parts = result.decompose(), real = parts.filter((q) => q.volume() > 1e-3), clean = real.length && real.length < parts.length ? Manifold.union(real) : null;
  parts.forEach((q) => q.delete()); if (!clean) return result;
  result.delete(); return clean;
}
/**
 * CAM programs slice right above flat areas and reject outlines that touch there. Joining points can cause that in two ways:
 * two raised shapes share a corner on the flat area, or a slit without width remains. The corner sinks a little, the slit is closed.
 * `on` are the points in horizontal flat areas. Changes `pos` and returns the triangles.
 */
function unpinch(pos: Float32Array, idx: Uint32Array, on: Set<number>, sink = 0.005): Uint32Array {
  const z = (v: number) => pos[v * 3 + 2];
  /** Neighbors of every point in order, with the information whether they lie above it */
  const rings = () => {
    const next = new Map<number, Map<number, number>>(); for (const v of on) next.set(v, new Map());
    for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) next.get(idx[t + k])?.set(idx[t + ((k + 1) % 3)], idx[t + ((k + 2) % 3)]);
    return next;
  };
  const order = (n: Map<number, number>) => { const l: number[] = [], [first] = n.keys(); let c: number | undefined = first; do { l.push(c!); c = n.get(c!); } while (c !== undefined && c !== first && l.length <= n.size); return l; };
  const all = rings(), gone = new Map<number, number>();
  for (const [v, n] of all) { // the tip of a slit has only a single neighbor that is not above it
    if (n.size < 3) continue; const low = [...n.keys()].filter((q) => z(q) <= z(v)); if (low.length !== 1) continue;
    const [w] = low, m = all.get(w); if (!m || z(w) !== z(v) || gone.has(w) || [...gone.values()].includes(v)) continue;
    if ([...n.keys()].filter((q) => m.has(q)).length === 2) gone.set(v, w); // otherwise the surface would touch itself
  }
  if (gone.size) {
    const l: number[] = []; for (let t = 0; t < idx.length; t += 3) { const q = [0, 1, 2].map((k) => gone.get(idx[t + k]) ?? idx[t + k]); if (q[0] !== q[1] && q[1] !== q[2] && q[2] !== q[0]) l.push(...q); }
    idx = new Uint32Array(l); for (const v of gone.keys()) on.delete(v);
  }
  const down: number[] = [];
  for (const [v, n] of rings()) { const l = order(n).map((q) => z(q) > z(v)); if (l.filter((up, i) => up && !l[(i + 1) % l.length]).length > 1) down.push(v); }
  for (const v of down) pos[v * 3 + 2] -= sink;
  return idx;
}
