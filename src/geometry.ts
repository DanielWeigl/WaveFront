/** Rechnet einen Entwurf in einen geschlossenen Körper um. Läuft im Worker und in den Tests. */
import type { Manifold as M, ManifoldToplevel, CrossSection } from 'manifold-3d';
import { compile } from './formula';
import { checkMill, type MillResult } from './mill';
import { KINDS, consumed, refsOf, type Axis, type Design, type Item } from './model';

type V3 = [number, number, number];
const IX: Record<Axis, number> = { x: 0, y: 1, z: 2 };
/** Lokale Achsen (u, v, w) auf Weltachsen: w ist die gewählte Achse, u und v die übrigen in alphabetischer Folge. */
const FRAME: Record<Axis, V3> = { x: [1, 2, 0], y: [0, 2, 1], z: [0, 1, 2] };
const MAX_TRI = 1_500_000;

export interface MeshData { pos: Float32Array; nor: Float32Array; idx: Uint32Array }
export interface Result {
  mesh: MeshData | null; ghost: MeshData | null;
  volume: number; tris: number; parts: number; bounds: { min: V3; max: V3 } | null;
  /** Eigenes, feiner geteiltes Netz mit der Einstufung je Ecke */
  mill: (MeshData & MillResult) | null;
  errors: Record<string, string>; notes: Record<string, string>;
}

/** Querlinie eines Bandes: Mitte, Richtung quer zum Band, Höhe; `max` kürzt die Seite `side`. */
interface Row { x: number; y: number; nx: number; ny: number; z: number; max?: number; side?: number }
interface Cross { us: number[]; top: (u: number) => number; bottom: (u: number) => number; /** feste Unterkante */ fill: number | null }

export class Engine {
  private cache = new Map<string, M>();
  private lastMill?: { key: string; r: MeshData & MillResult };
  constructor(private wasm: ManifoldToplevel) {}

  /** Mit `solo` steht nur dieses eine Objekt im Ergebnis, auch wenn es ausgeblendet oder weiterverarbeitet ist. */
  evaluate(d: Design, selected?: string, solo?: string): Result {
    const { Manifold } = this.wasm;
    const errors: Record<string, string> = {}, notes: Record<string, string> = {};
    const fresh = new Map<string, M>(), out = new Map<string, M>(), keys = new Map<string, string>();
    for (const it of d.items) {
      const deps = refsOf(it).map((r) => keys.get(r) ?? '');
      const key = JSON.stringify([it.kind, it.p, d.size, d.res, deps]);
      keys.set(it.id, key);
      let m = fresh.get(key) ?? this.cache.get(key);
      if (!m) {
        const temp = new Set<M | CrossSection>();
        const t = <T extends M | CrossSection>(v: T) => (temp.add(v), v);
        try { m = this.build(it, d, out, t, (s) => (notes[it.id] = s)); m.numTri(); }
        catch (e) { errors[it.id] = e instanceof Error ? e.message : String(e); m = new Manifold(emptyMesh(this.wasm)); }
        temp.delete(m);
        const inputs = new Set<unknown>(out.values());
        for (const v of temp) if (!inputs.has(v)) v.delete();
        if (inputs.has(m)) m = m.translate(0, 0, 0); // eigenes Handle, damit nichts doppelt freigegeben wird
      }
      if (!errors[it.id] || !fresh.has(key)) fresh.set(key, m);
      out.set(it.id, m);
    }
    for (const [k, m] of this.cache) if (!fresh.has(k)) m.delete();
    this.cache = fresh;
    // Fehlerhafte Bausteine nicht behalten, sonst ginge ihre Meldung beim nächsten Lauf verloren
    const dropKeys = new Set([...Object.keys(errors), ...Object.keys(notes)].map((id) => keys.get(id)!));

    const used = consumed(d.items);
    const shown = d.items.filter((i) => (solo ? i.id === solo : !i.hidden && !used.has(i.id)));
    // Ein Rahmen schneidet alles ab, was im Stapel über ihm steht, damit nichts durch seine Rundungen ragt
    let top: M[] = []; const temp: M[] = [], keep = (m: M) => (temp.push(m), m);
    for (const it of shown) {
      if (it.kind === 'frame' && it.p.trim && top.length && !errors[it.id])
        top = [keep(keep(Manifold.union(top)).intersect(keep(this.frameInside(it.p, d))))];
      top.push(out.get(it.id)!);
    }
    const all = Manifold.union(top), box = this.box(d.size), model = all.intersect(box);
    const res: Result = { mesh: null, ghost: null, volume: 0, tris: 0, parts: 0, bounds: null, mill: null, errors, notes };
    if (!model.isEmpty()) {
      res.volume = model.volume(); res.tris = model.numTri();
      const bb = model.boundingBox();
      res.bounds = { min: [...bb.min] as V3, max: [...bb.max] as V3 };
      const parts = model.decompose(); res.parts = parts.length; parts.forEach((p) => p.delete());
      res.mesh = toMesh(model);
      if (!solo && d.mill?.on && (d.mill.flatOn || d.mill.ballOn)) {
        const key = JSON.stringify([d.items, d.size, d.res, d.mill]);
        if (this.lastMill?.key !== key) {
        const len = Math.max(d.res * 1.5, 1, Math.sqrt((model.surfaceArea() * 2.5) / 500_000));
        const fine = model.refineToLength(len), m = toMesh(fine); fine.delete();
        this.lastMill = { key, r: { ...m, ...checkMill(m, d.size, d.mill) } };
        }
        const q = this.lastMill!.r; // Kopie, weil der Worker die Puffer abgibt
        res.mill = { ...q, pos: q.pos.slice(), nor: q.nor.slice(), idx: q.idx.slice(), cls: q.cls.slice() };
      }
    }
    const sel = d.items.find((i) => i.id === selected);
    if (sel && !solo && (sel.hidden || used.has(sel.id))) {
      const g = out.get(sel.id)!.intersect(box);
      if (!g.isEmpty()) res.ghost = toMesh(g);
      g.delete();
    }
    temp.forEach((m) => m.delete()); all.delete(); box.delete(); model.delete();
    for (const k of dropKeys) { const m = this.cache.get(k); if (m) { m.delete(); this.cache.delete(k); } }
    return res;
  }

  private box(s: V3, margin = 0) {
    const c = this.wasm.Manifold.cube([s[0] + 2 * margin, s[1] + 2 * margin, s[2]], true);
    const r = c.translate(0, 0, s[2] / 2); c.delete(); return r;
  }

  /** Zieht einen Bandquerschnitt an einer Folge von Querlinien entlang. `ylim` begrenzt das Stück in y, damit enge Bögen innen nicht überschlagen. */
  private sweep(rows: Row[], c: Cross, ylim?: [number, number]): M {
    const J = c.us.length, W = 2 * J, v = new Float32Array(rows.length * W * 3), t: number[] = [], e = 0.03;
    rows.forEach((r, i) => c.us.forEach((u0, j) => {
      let u = u0;
      if (r.max && Math.abs(u) > r.max && u * r.side! > 0) u = r.max * Math.sign(u);
      let y = r.y + u * r.ny;
      if (ylim) {
        const [a, b] = ylim;
        if (y > b) { if (r.ny) u = (b - r.y) / r.ny; y = b; } else if (y < a) { if (r.ny) u = (a - r.y) / r.ny; y = a; }
        // Die Endflächen ein wenig überstehen lassen, damit benachbarte Stücke sicher verschmelzen
        if (y > b - 1e-6) y = b + e; else if (y < a + 1e-6) y = a - e;
      }
      const x = r.x + u * r.nx, top = r.z + c.top(u), low = c.fill ?? r.z + c.bottom(u), k = (i * W + j) * 3;
      v.set([x, y, Math.max(top, low + 0.2)], k); v.set([x, y, low], k + J * 3);
    }));
    const quad = (a: number, b: number, q: number, d: number) => t.push(a, b, q, a, q, d);
    for (let i = 0; i + 1 < rows.length; i++) {
      const o = i * W, n = o + W;
      for (let j = 0; j + 1 < J; j++) { quad(o + j, o + j + 1, n + j + 1, n + j); quad(o + J + j + 1, o + J + j, n + J + j, n + J + j + 1); }
      quad(o + J, o, n, n + J); quad(o + J - 1, o + W - 1, n + W - 1, n + J - 1);
    }
    const z = (rows.length - 1) * W;
    for (let j = 0; j + 1 < J; j++) { quad(J + j, J + j + 1, j + 1, j); quad(z + j, z + j + 1, z + J + j + 1, z + J + j); }
    return new this.wasm.Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: v, triVerts: new Uint32Array(t) }));
  }
  /**
   * Flacher Zopf: n gleiche Stränge pendeln versetzt zwischen den Rändern. Zwei Stränge treffen sich bei θ = π/2 ± πk/n,
   * dort läuft jeder abwechselnd oben und unten. Ein Strang besteht aus Hin- und Rückweg, alles Weitere sind verschobene Kopien.
   */
  private braid(p: any, d: Design, cross: Cross, t: <T extends M | CrossSection>(v: T) => T, note: (s: string) => void): M {
    const n = Math.max(2, Math.round(p.n)), L = Math.max(p.len, 5), A = Math.max((p.bw - p.w) / 2, 0.5), hw = p.w / 2, span = p.dir === 'x' ? d.size[0] : d.size[1];
    const k = Math.min(Math.max((p.straight / 100) * 0.98, 0.001), 0.98), as = Math.asin(k), dy = L / (2 * Math.PI);
    const R = dy * dy / ((A * k) / Math.sqrt(1 - k * k) / as); // Bogenradius am Umkehrpunkt
    const height = (th: number) => {
      const f = ((th + Math.PI / 2) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), up = f <= Math.PI, a = Math.abs(Math.PI - f), b = Math.PI - a, g = Math.PI / n;
      const h = a < g ? -Math.sin((n * a) / 2) : b < g ? (n & 1 ? 1 : -1) * Math.sin((n * b) / 2) : Math.cos(n * a);
      return p.lift * Math.sin((Math.PI / 2) * h) * (up ? 1 : -1); // an den Kreuzungen etwas breiter eben
    };
    const m = clampInt(Math.hypot(4 * A, L) / 2 / Math.max(d.res, 0.3), 24, 400);
    const leg = (t0: number, inner0: number) => {
      const rows: Row[] = Array.from({ length: m + 1 }, (_, i) => {
        const th = t0 + (Math.PI * i) / m, end = i === 0 || i === m, dx = end ? 0 : (A * k * Math.cos(th)) / Math.sqrt(1 - (k * Math.sin(th)) ** 2) / as, l = Math.hypot(dx, dy);
        return { x: (A * Math.asin(k * Math.sin(th))) / as, y: dy * th, nx: dy / l, ny: -dx / l, z: height(th), ...(end && R < hw ? { max: R, side: i ? -inner0 : inner0 } : {}) };
      });
      return t(this.sweep(rows, cross, [dy * t0, dy * (t0 + Math.PI)]));
    };
    const legs = [leg(-Math.PI / 2, 1), leg(Math.PI / 2, -1)], step = L / n, copies: M[] = [];
    let c = Math.ceil((span / 2 + L) / step);
    if (c > 150) { c = 150; note('Auf 301 Bandstücke je Richtung begrenzt.'); }
    for (let i = -c; i <= c; i++) for (const q of legs) copies.push(t(q.translate(0, i * step, 0)));
    const all = t(this.wasm.Manifold.union(copies));
    return t((p.dir === 'x' ? t(all.rotate(0, 0, -90)) : all).translate(0, 0, p.pz));
  }
  /** Maße des Rahmens, auf das Mögliche begrenzt. */
  private frameDims(p: any, S: V3) {
    const H = p.full ? S[2] : Math.min(p.h, S[2]), least = Math.min(S[0], S[1]) / 2, th = Math.min(p.thick, least * 0.95);
    const cap = Math.min(th, p.edges === 'both' ? H / 2 : H) * 0.98;
    let eo = Math.min(p.eo, cap), ei = Math.min(p.ei, cap);
    if (eo + ei > th * 0.98) { const k = (th * 0.98) / (eo + ei); eo *= k; ei *= k; }
    const ro = Math.min(p.ro, least * 0.999), ri = Math.min(p.ri, (least - th) * 0.999);
    const cut = (!p.full && p.h > S[2]) || [[th, p.thick], [eo, p.eo], [ei, p.ei], [ro, p.ro], [ri, p.ri]].some(([a, b]) => a < b - 1e-6);
    return { H, th, ro, ri, eo, ei, cut };
  }
  /** Körper aus übereinanderliegenden Rechtecken mit gerundeten Ecken: [z, Breite, Tiefe, Eckradius]. */
  private loft(layers: [number, number, number, number][], res: number): M {
    const R = Math.max(...layers.map((l) => l[3])), k = R > 0 ? clampInt((R * Math.PI) / 2 / Math.min(res, 1), 4, 48) : 0, n = 4 * (k + 1);
    const v: number[] = [], t: number[] = [];
    for (const [z, w, h, r0] of layers) {
      const r = k ? Math.max(r0, 0.01) : 0;
      for (let q = 0; q < 4; q++) for (let i = 0; i <= k; i++) {
        const a = (Math.PI / 2) * (q + (k ? i / k : 0)), sx = q === 0 || q === 3 ? 1 : -1, sy = q < 2 ? 1 : -1;
        v.push(sx * (w / 2 - r) + r * Math.cos(a), sy * (h / 2 - r) + r * Math.sin(a), z);
      }
    }
    for (let l = 0; l + 1 < layers.length; l++) for (let i = 0; i < n; i++) {
      const a = l * n + i, b = l * n + ((i + 1) % n); t.push(a, b, b + n, a, b + n, a + n);
    }
    const o = (layers.length - 1) * n;
    for (let i = 1; i + 1 < n; i++) t.push(0, i + 1, i, o, o + i, o + i + 1);
    return new this.wasm.Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(v), triVerts: new Uint32Array(t) }));
  }
  /** Raum innerhalb der Rahmenöffnung; im geraden Teil der Wand etwas größer, damit Inhalt und Rahmen sicher verschmelzen. */
  private frameInside(p: any, d: Design): M {
    const S = d.size, { H, th, ri, ei } = this.frameDims(p, S), w = S[0] - 2 * th, h = S[1] - 2 * th, e = Math.min(0.05, th / 4);
    const lo = p.edges === 'both' ? ei : -1, hi = H - ei;
    const a = this.loft([[-1, w, h, ri], [S[2] + 1, w, h, ri]], d.res), b = this.loft([[lo, w + 2 * e, h + 2 * e, ri + e], [hi, w + 2 * e, h + 2 * e, ri + e]], d.res);
    const r = a.add(b); r.numTri(); a.delete(); b.delete(); return r;
  }

  private build(it: Item, d: Design, objs: Map<string, M>, t: <T extends M | CrossSection>(v: T) => T, note: (s: string) => void): M {
    const { Manifold, CrossSection } = this.wasm, p = it.p, S = d.size, C: V3 = [0, 0, S[2] / 2];
    const get = (k: string) => {
      const m = p[k] && objs.get(p[k]);
      if (!m) throw new Error(k === 'b' ? 'Bitte Objekt B wählen.' : 'Bitte ein Objekt wählen.');
      return m;
    };
    const place = (m: M, ax: Axis, at: V3) => {
      const f = FRAME[ax], a = new Array(16).fill(0);
      f.forEach((world, local) => (a[local * 4 + world] = 1));
      a[12] = at[0]; a[13] = at[1]; a[14] = at[2]; a[15] = 1;
      return t(m.transform(a as any));
    };
    const values = (q: any) => Object.fromEntries(Object.entries<any>(q.params).map(([k, v]) => [k, v.value]));
    const refine = (m: M) => {
      let len = d.res * 1.5;
      const est = (m.surfaceArea() / (len * len)) * 2.5;
      if (est > MAX_TRI / 2) { len *= Math.sqrt(est / (MAX_TRI / 2)); note('Für diese Größe etwas gröber gerechnet.'); }
      return t(m.refineToLength(len));
    };

    switch (it.kind) {
      case 'surface': {
        const f = compile(p.formula.f, 'xy').bind(values(p.formula), S);
        const [U, V, W] = FRAME[p.axis as Axis], mg = p.margin;
        const lu = S[U] + 2 * mg, lv = S[V] + 2 * mg, H = S[W];
        // Entlang der Höhe zählt z ab dem Boden, quer dazu ab der Mitte
        const cu = U === 2 ? S[2] / 2 : 0, cv = V === 2 ? S[2] / 2 : 0, w0 = W === 2 ? 0 : -H / 2;
        const nu = clampInt(lu / d.res, 2, 700), nv = clampInt(lv / d.res, 2, 700), N = (nu + 1) * (nv + 1);
        const top = new Float64Array(N); let bad = 0, lo = 0;
        const at = (u: number, v: number) => {
          let z = f(u, v);
          if (!Number.isFinite(z)) { bad++; z = 0; }
          return Math.min(Math.max(z, -4 * H), 5 * H);
        };
        const vp = new Float32Array(N * 6), sheet = p.mode === 'sheet', e = Math.max(d.res * 0.25, 0.01);
        for (let j = 0, k = 0; j <= nv; j++) for (let i = 0; i <= nu; i++, k++) {
          const u = -lu / 2 + (lu * i) / nu, v = -lv / 2 + (lv * j) / nv;
          top[k] = at(u, v); if (top[k] < lo) lo = top[k];
          let half = 0;
          if (sheet) { // senkrechte Dicke so strecken, dass die Wand quer zur Fläche stimmt
            const gu = (at(u + e, v) - at(u - e, v)) / (2 * e), gv = (at(u, v + e) - at(u, v - e)) / (2 * e);
            half = (p.thick / 2) * Math.min(Math.sqrt(1 + gu * gu + gv * gv), 8);
          }
          vp.set([u, v, top[k] + half], k * 3); vp.set([u, v, top[k] - half], (N + k) * 3);
        }
        if (!sheet) for (let k = 0; k < N; k++) vp[(N + k) * 3 + 2] = lo - 1;
        if (bad) note('Die Formel hat an manchen Stellen keinen Wert. Dort gilt 0.');
        const tri: number[] = [], id = (i: number, j: number) => j * (nu + 1) + i;
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
          const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), e2 = id(i, j + 1);
          if ((i + j) & 1) tri.push(a, b, c, a, c, e2, N + a, N + c, N + b, N + a, N + e2, N + c);
          else tri.push(a, b, e2, b, c, e2, N + a, N + e2, N + b, N + b, N + e2, N + c);
        }
        const wall = (a: number, b: number) => tri.push(a, N + a, N + b, a, N + b, b);
        for (let i = 0; i < nu; i++) { wall(id(i, 0), id(i + 1, 0)); wall(id(i + 1, nv), id(i, nv)); }
        for (let j = 0; j < nv; j++) { wall(id(nu, j), id(nu, j + 1)); wall(id(0, j + 1), id(0, j)); }
        const raw = t(new Manifold(new this.wasm.Mesh({ numProp: 3, vertProperties: vp, triVerts: new Uint32Array(tri) })));
        const cu0 = t(Manifold.cube([lu, lv, H])), clip = t(cu0.translate(-lu / 2, -lv / 2, 0));
        const o: V3 = [0, 0, 0]; o[U] = cu; o[V] = cv; o[W] = w0;
        return place(t(raw.intersect(clip)), p.axis, o);
      }
      case 'extrude': {
        const n = p.shape === 'tri' ? 3 : p.shape === 'poly' || p.shape === 'star' ? Math.round(p.n) : 0;
        const seg = clampInt((Math.PI * Math.max(p.w, p.h)) / d.res, 24, 256);
        const ngon = (k: number, r = (_: number) => 1) => Array.from({ length: k }, (_, i) => {
          const a = Math.PI / 2 + (i / k) * 2 * Math.PI; return [Math.cos(a) * r(i), Math.sin(a) * r(i)] as [number, number];
        });
        let pts: [number, number][][];
        if (p.shape === 'rect') pts = [[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]];
        else {
          const outer = p.shape === 'star' ? ngon(n * 2, (i) => (i & 1 ? p.inner / 100 : 1)) : ngon(n || seg);
          pts = [outer.map(([a, b]) => [a / 2, b / 2])];
          if (p.shape === 'tri') pts = [[[0, 0.5], [-0.5, -0.5], [0.5, -0.5]]]; // füllt Breite und Höhe genau
          if (p.shape === 'ring') pts.push(ngon(seg).map(([a, b]) => [(a * p.inner) / 200, (b * p.inner) / 200] as [number, number]).reverse());
        }
        const ca = Math.cos((p.rot * Math.PI) / 180), sa = Math.sin((p.rot * Math.PI) / 180);
        const poly = pts.map((c) => c.map(([a, b]) => { const u = a * p.w, v = b * p.h; return [u * ca - v * sa, u * sa + v * ca] as [number, number]; }));
        const cs = t(new CrossSection(poly)), w = IX[p.axis as Axis];
        const len = p.full ? S[w] + 2 : p.len, div = p.twist ? clampInt(Math.max(Math.abs(p.twist) / 4, len / (d.res * 2)), 1, 400) : 0;
        const at: V3 = [p.px, p.py, p.pz]; if (p.full) at[w] = C[w];
        return place(t(cs.extrude(len, div, p.twist, p.taper / 100, true)), p.axis, at);
      }
      case 'ellipsoid': {
        const s = t(Manifold.sphere(0.5, clampInt((Math.PI * Math.max(p.w, p.d, p.h)) / d.res, 24, 256)));
        return t(t(s.scale([p.w, p.d, p.h])).translate(p.px, p.py, p.pz));
      }
      case 'volume': {
        const f = compile(p.formula.f, 'xyz').bind(values(p.formula), S);
        let h = d.res * 1.2; const cells = (S[0] * S[1] * S[2]) / h ** 3;
        if (cells > 4e6) { h *= Math.cbrt(cells / 4e6); note('Für diese Größe etwas gröber gerechnet.'); }
        let bad = false; const g = 2 * h;
        const m = t(Manifold.levelSet((q) => { const v = f(q[0], q[1], q[2]); if (Number.isFinite(v)) return v; bad = true; return -1; },
          { min: [-S[0] / 2 - g, -S[1] / 2 - g, -g], max: [S[0] / 2 + g, S[1] / 2 + g, S[2] + g] }, h));
        if (bad) note('Die Formel hat an manchen Stellen keinen Wert. Dort bleibt es leer.');
        return t(m.intersect(t(this.box(S))));
      }
      case 'weave': {
        const hw = p.w / 2, dome = Math.min(p.dome, p.t / 2 - 0.1), gd = Math.min(p.groove, p.t * 0.9), gw = Math.min(p.gw, p.w * 0.9), us = new Set<number>([-hw, hw]);
        const gc = Math.min(Math.max(p.gp, -1), 1) * (hw - gw / 2); // bei ±1 liegt die Rille ganz am Rand, aber noch vollständig im Band
        if (dome > 0) for (let i = 1; i < 10; i++) us.add(-hw + (p.w * i) / 10);
        if (gd > 0) for (let i = -4; i <= 4; i++) us.add(Math.min(Math.max(gc + (gw * i) / 8, -hw), hw));
        // Rundung der Oberkanten: höchstens halbe Bandbreite und so tief, wie das Band an der Kante dick ist
        const side = (p.fill ? p.pz - p.lift + p.t / 2 : p.t - Math.max(dome, 0)) - Math.max(dome, 0) - 0.2;
        const er = Math.max(0, Math.min(p.er, hw, side)), ea = hw - er;
        if (er < p.er - 1e-6) note(`Die Kantenrundung ist hier auf ${Math.round(er * 10) / 10} mm begrenzt.`);
        if (er > 0) for (let i = 0, q = clampInt((er * Math.PI) / 2 / Math.min(d.res, 1), 4, 12); i < q; i++) { const u = ea + er * Math.sin((Math.PI / 2) * (i / q)); us.add(u); us.add(-u); }
        const cross: Cross = {
          us: [...us].sort((a, b) => a - b).filter((u, i, l) => !i || u - l[i - 1] > 1e-4), fill: p.fill ? -p.pz : null,
          top: (u) => p.t / 2 - Math.max(dome, 0) * (u / hw) ** 2 - (gd > 0 && Math.abs(u - gc) < gw / 2 ? gd * Math.cos((Math.PI * (u - gc)) / gw) ** 2 : 0)
            - (er > 0 && Math.abs(u) > ea ? er - Math.sqrt(Math.max(er * er - (Math.abs(u) - ea) ** 2, 0)) : 0),
          bottom: (u) => -p.t / 2 + Math.max(dome, 0) * (u / hw) ** 2,
        };
        if (!p.fill && 2 * p.lift > p.t) note(`Die Bänder liegen an den Kreuzungen nicht aufeinander. Zum Fräsen aus einem Stück „Auf und ab“ höchstens ${p.t / 2} mm wählen oder bis zum Boden füllen.`);
        if (p.pattern === 'braid') return this.braid(p, d, cross, t, note);

        const dist = Math.max(p.dist, 1), diag = Math.hypot(S[0], S[1]);
        let n = Math.ceil(diag / 2 / dist) + 1;
        if (n > 80) { n = 80; note('Auf 161 Bänder je Richtung begrenzt.'); }
        const L = 2 * (diag / 2 + (n + 2) * dist), m = clampInt(L / Math.max(d.res, dist / 40), 8, 900);
        // Band entlang y; um einen Abstand verschoben läuft die Welle genau gegengleich
        const set = (sign: number, c: Cross) => {
          const rows: Row[] = Array.from({ length: m + 1 }, (_, i) => { const y = -L / 2 + (L * i) / m; return { x: 0, y, nx: 1, ny: 0, z: sign * p.lift * Math.cos((Math.PI * y) / dist) }; });
          const wave = t(this.sweep(rows, c)), copies: M[] = [];
          for (let i = -n; i <= n; i++) copies.push(t(wave.translate(i * dist, (i & 1) * dist, 0)));
          return t(Manifold.union(copies));
        };
        // Die Gegenrichtung entsteht durch Tausch von x und y. Das vertauscht links und rechts, also vorher spiegeln.
        const flipped: Cross = { ...cross, us: cross.us.map((u) => -u).reverse(), top: (u) => cross.top(-u) };
        const other = t(set(-1, flipped).transform([0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
        return t(t(t(set(1, cross).add(other)).rotate(0, 0, p.angle)).translate(0, 0, p.pz));
      }
      case 'frame': {
        const { H, th, ro, ri, eo, ei, cut } = this.frameDims(p, S), both = p.edges === 'both', w = S[0] - 2 * th, h = S[1] - 2 * th;
        if (cut) note('Einige Werte sind für diese Größe zu groß und wurden begrenzt.');
        // Viertelkreis als Folge von [Höhe unter der Kante, Rücksprung]
        const arc = (r: number) => { const m = clampInt((r * Math.PI) / 2 / Math.min(d.res, 0.5), 4, 24); return Array.from({ length: m + 1 }, (_, i) => { const a = (Math.PI / 2) * (i / m); return [r * (1 - Math.sin(a)), r * (1 - Math.cos(a))]; }); };
        const stack = (r: number, f: (z: number, q: number) => [number, number, number, number]) => {
          if (!r) return [f(0, 0), f(H, 0)];
          const up = arc(r).map(([y, q]) => f(H - y, q)), down = arc(r).reverse().map(([y, q]) => f(y, q));
          return both ? [...down, ...up] : [f(0, 0), ...up];
        };
        const outer = t(this.loft(stack(eo, (z, q) => [z, S[0] - 2 * q, S[1] - 2 * q, Math.max(ro - q, 0)]), d.res));
        const hole = stack(ei, (z, q) => [z, w + 2 * q, h + 2 * q, ri + q]);
        const [first, last] = [hole[0], hole.at(-1)!];
        const inner = t(this.loft([[-1, first[1], first[2], first[3]], ...hole, [H + 1, last[1], last[2], last[3]]], d.res));
        return t(outer.subtract(inner));
      }
      case 'boolean': {
        const a = get('a'), b = get('b');
        return t(p.mode === 'union' ? a.add(b) : p.mode === 'intersect' ? a.intersect(b) : a.subtract(b));
      }
      case 'repeat': {
        const m = get('a'); if (m.isEmpty()) return m;
        const w = IX[p.axis as Axis], bb = m.boundingBox(), dist = Math.max(Math.abs(p.dist), 0.1);
        const lo = w === 2 ? 0 : -S[w] / 2, hi = w === 2 ? S[2] : S[w] / 2;
        let k0 = 0, k1 = Math.max(1, Math.round(p.count)) - 1;
        if (p.fill) { k0 = Math.ceil((lo - bb.max[w]) / dist) - 1; k1 = Math.floor((hi - bb.min[w]) / dist) + 1; }
        if (k1 - k0 > 400) { note('Auf 400 Kopien begrenzt.'); const c = Math.round((k0 + k1) / 2); if (p.fill) { k0 = c - 200; k1 = c + 200; } else k1 = 400; }
        const c = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2) as V3, copies: M[] = [];
        for (let k = k0; k <= k1; k++) {
          let q = m;
          if (p.rot || (!p.fill && p.scale !== 100)) {
            const r: V3 = [0, 0, 0]; r[w] = p.rot * k;
            q = t(t(t(t(q.translate(-c[0], -c[1], -c[2])).scale(p.fill ? 1 : (p.scale / 100) ** k)).rotate(r)).translate(c));
          }
          const o: V3 = [0, 0, 0]; o[w] = k * dist; if (k & 1) o[IX[p.shiftAxis as Axis]] += p.shift;
          copies.push(t(q.translate(o)));
        }
        return t(Manifold.union(copies));
      }
      case 'circular': {
        const m = get('a'), n = Math.max(1, Math.round(p.count)), w = IX[p.axis as Axis], copies: M[] = [];
        const step = p.angle >= 360 ? 360 / n : p.angle / Math.max(1, n - 1), c0 = t(m.translate(-C[0], -C[1], -C[2]));
        for (let k = 0; k < n; k++) { const r: V3 = [0, 0, 0]; r[w] = step * k; copies.push(t(t(c0.rotate(r)).translate(C))); }
        return t(Manifold.union(copies));
      }
      case 'transform': {
        const m = get('a'); if (m.isEmpty()) return m;
        const bb = m.boundingBox(), c = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2) as V3;
        const r = t(t(t(m.translate(-c[0], -c[1], -c[2])).scale(Math.max(p.s, 0.1) / 100)).rotate([p.rx, p.ry, p.rz]));
        return t(r.translate(c[0] + p.dx, c[1] + p.dy, c[2] + p.dz));
      }
      case 'mirror': {
        const m = get('a'), n: V3 = [0, 0, 0]; n[IX[p.axis as Axis]] = 1;
        const q = t(t(t(m.translate(-C[0], -C[1], -C[2])).mirror(n)).translate(C));
        return p.keep ? t(m.add(q)) : q;
      }
      case 'warp': {
        const f = compile(p.formula.f, 'xyz').bind(values(p.formula), S), m = get('a'), w = IX[p.axis as Axis];
        if (m.isEmpty()) return m;
        let bad = false;
        const q = t(refine(m).warpBatch((v, n) => {
          for (let i = 0; i < n; i++) { const o = f(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]); if (Number.isFinite(o)) v[i * 3 + w] += o; else bad = true; }
        }));
        if (bad) note('Die Formel hat an manchen Stellen keinen Wert. Dort wird nicht verschoben.');
        return q;
      }
      case 'twist': {
        const m = get('a'); if (m.isEmpty()) return m;
        const w = IX[p.axis as Axis], u = (w + 1) % 3, v = (w + 2) % 3, k = (p.angle * Math.PI) / 18000;
        return t(refine(m).warpBatch((a, n) => {
          for (let i = 0; i < n; i++) {
            const q = i * 3, g = (a[q + w] - C[w]) * k, c = Math.cos(g), s = Math.sin(g), x = a[q + u] - C[u], y = a[q + v] - C[v];
            a[q + u] = C[u] + x * c - y * s; a[q + v] = C[v] + x * s + y * c;
          }
        }));
      }
      case 'invert': return t(t(this.box(S)).subtract(get('a')));
    }
    throw new Error(`Unbekannter Baustein ${KINDS[it.kind]?.label ?? it.kind}`);
  }
}

const clampInt = (v: number, lo: number, hi: number) => Math.min(Math.max(Math.ceil(v), lo), hi);
const emptyMesh = (w: ManifoldToplevel) => new w.Mesh({ numProp: 3, vertProperties: new Float32Array(0), triVerts: new Uint32Array(0) });

function toMesh(m: M): MeshData {
  const n = m.calculateNormals(35), g = n.getMesh(), c = g.numVert, s = g.numProp, v = g.vertProperties;
  const pos = new Float32Array(c * 3), nor = new Float32Array(c * 3);
  for (let i = 0; i < c; i++) for (let k = 0; k < 3; k++) { pos[i * 3 + k] = v[i * s + k]; nor[i * 3 + k] = v[i * s + 3 + k]; }
  const idx = new Uint32Array(g.triVerts); n.delete();
  return { pos, nor, idx };
}
