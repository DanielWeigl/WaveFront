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
  return new Manifold(new Mesh({ numProp: 3, vertProperties: out, triVerts: r.triVerts, mergeFromVert: r.mergeFromVert, mergeToVert: r.mergeToVert }));
}
