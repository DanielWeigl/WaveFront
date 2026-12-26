/** Kleiner Formel-Compiler. Kommt ohne eval aus, damit er auch unter strenger CSP läuft. */
import { t as tr } from './i18n';

export type Env = Float64Array;
type Fn = (e: Env) => number;

export interface Compiled {
  /** Namen aller Parameter, in der Reihenfolge ihres Auftretens. */
  params: string[];
  /** Liefert eine Auswertungsfunktion für feste Parameterwerte. */
  bind(values: Record<string, number>, size: [number, number, number]): (x: number, y: number, z?: number) => number;
}
export class FormulaError extends Error {}

const TAU = Math.PI * 2;
const mod = (a: number, b: number) => a - b * Math.floor(a / b);
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

function hash(x: number, y: number, z: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483647.5 - 1;
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Glattes Wertrauschen im Bereich -1 bis 1. */
export function noise(x: number, y = 0, z = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const u = fade(x - X), v = fade(y - Y), w = fade(z - Z);
  const row = (j: number, k: number) => mix(hash(X, Y + j, Z + k), hash(X + 1, Y + j, Z + k), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

/** [Funktion, minimale Argumentzahl, maximale Argumentzahl] */
const FUNCS: Record<string, [(...a: number[]) => number, number, number]> = {
  sin: [Math.sin, 1, 1], cos: [Math.cos, 1, 1], tan: [Math.tan, 1, 1],
  asin: [Math.asin, 1, 1], acos: [Math.acos, 1, 1], atan: [Math.atan, 1, 1], atan2: [Math.atan2, 2, 2],
  sinh: [Math.sinh, 1, 1], cosh: [Math.cosh, 1, 1], tanh: [Math.tanh, 1, 1],
  sqrt: [Math.sqrt, 1, 1], abs: [Math.abs, 1, 1], exp: [Math.exp, 1, 1],
  ln: [Math.log, 1, 1], log: [Math.log10, 1, 1], pow: [Math.pow, 2, 2],
  floor: [Math.floor, 1, 1], ceil: [Math.ceil, 1, 1], round: [Math.round, 1, 1], sign: [Math.sign, 1, 1],
  min: [Math.min, 1, 9], max: [Math.max, 1, 9], hypot: [Math.hypot, 1, 9],
  mod: [mod, 2, 2], clamp: [clamp, 3, 3], mix: [mix, 3, 3],
  step: [(a, v) => (v >= a ? 1 : 0), 2, 2],
  smoothstep: [(a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, 3, 3],
  // Periodische Wellen mit Periode 2π und Werten von -1 bis 1, passend zu sin
  tri: [(v) => 1 - 4 * Math.abs(mod(v / TAU + 0.25, 1) - 0.5), 1, 1],
  saw: [(v) => 2 * mod(v / TAU, 1) - 1, 1, 1],
  square: [(v) => (mod(v / TAU, 1) < 0.5 ? 1 : -1), 1, 1],
  noise: [noise, 1, 3],
};
export const FUNCTION_NAMES = Object.keys(FUNCS);

const CONSTS: Record<string, number> = { pi: Math.PI, tau: TAU, e: Math.E };
// feste Plätze in der Umgebung
const VARS: Record<string, number> = { x: 0, y: 1, z: 2, r: 3, phi: 4, sx: 5, sy: 6, sz: 7 };
const FIRST = 8;

type Tok = { t: 'num' | 'id' | 'op' | 'end'; v: string; at: number };
function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s+|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([\p{L}_][\p{L}\p{N}_]*)|(<=|>=|\*\*|[-+*/^(),<>])/uy;
  while (re.lastIndex < s.length) {
    const at = re.lastIndex, m = re.exec(s);
    if (!m) throw new FormulaError(tr('syntax.badChar', { char: s[at], at: at + 1 }));
    if (m[1]) out.push({ t: 'num', v: m[1], at });
    else if (m[2]) out.push({ t: 'id', v: m[2], at });
    else if (m[3]) out.push({ t: 'op', v: m[3] === '**' ? '^' : m[3], at });
  }
  out.push({ t: 'end', v: '', at: s.length });
  return out;
}

const cache = new Map<string, Compiled>();
export function compile(src: string, vars: 'xy' | 'xyz' = 'xy'): Compiled {
  const key = vars + '|' + src;
  const hit = cache.get(key);
  if (hit) return hit;
  const toks = tokenize(src.normalize('NFC'));
  const params: string[] = [], used = new Set<string>();
  let i = 0;
  const is = (v: string) => toks[i].t === 'op' && toks[i].v === v;
  const eat = (v: string) => (is(v) ? (i++, true) : false);
  const need = (v: string) => {
    if (eat(v)) return;
    const t = toks[i];
    throw new FormulaError(t.t === 'end' ? tr('syntax.missingEnd', { token: v }) : tr('syntax.expected', { token: v, at: t.at + 1 }));
  };

  const cmp = (): Fn => {
    let a = sum();
    for (;;) {
      const l = a;
      if (eat('<')) { const b = sum(); a = (e) => (l(e) < b(e) ? 1 : 0); }
      else if (eat('>')) { const b = sum(); a = (e) => (l(e) > b(e) ? 1 : 0); }
      else if (eat('<=')) { const b = sum(); a = (e) => (l(e) <= b(e) ? 1 : 0); }
      else if (eat('>=')) { const b = sum(); a = (e) => (l(e) >= b(e) ? 1 : 0); }
      else return a;
    }
  };
  const sum = (): Fn => {
    let a = prod();
    for (;;) {
      const l = a;
      if (eat('+')) { const b = prod(); a = (e) => l(e) + b(e); }
      else if (eat('-')) { const b = prod(); a = (e) => l(e) - b(e); }
      else return a;
    }
  };
  const prod = (): Fn => {
    let a = unary();
    for (;;) {
      const l = a;
      if (eat('*')) { const b = unary(); a = (e) => l(e) * b(e); }
      else if (eat('/')) { const b = unary(); a = (e) => l(e) / b(e); }
      else if (toks[i].t === 'id' || toks[i].t === 'num' || is('(')) { const b = power(); a = (e) => l(e) * b(e); } // 2x, 3(x+1)
      else return a;
    }
  };
  const unary = (): Fn => {
    if (eat('-')) { const a = unary(); return (e) => -a(e); }
    if (eat('+')) return unary();
    return power();
  };
  const power = (): Fn => {
    const a = atom();
    if (!eat('^')) return a;
    const b = unary();
    return (e) => Math.pow(a(e), b(e));
  };
  const atom = (): Fn => {
    const t = toks[i++];
    if (t.t === 'num') { const v = Number(t.v); return () => v; }
    if (t.t === 'op' && t.v === '(') { const a = cmp(); need(')'); return a; }
    if (t.t === 'id') {
      if (Object.hasOwn(FUNCS, t.v)) {
        if (!is('(')) throw new FormulaError(tr('syntax.needsParen', { name: t.v }));
        i++;
        const args = [cmp()];
        while (eat(',')) args.push(cmp());
        need(')');
        const [f, lo, hi] = FUNCS[t.v];
        if (args.length < lo || args.length > hi)
          throw new FormulaError(lo === hi ? tr('syntax.argCount', { name: t.v, count: lo, given: args.length }) : tr('syntax.argRange', { name: t.v, min: lo, max: hi, given: args.length }));
        const [a, b, c] = args;
        if (args.length === 1) { // in Rastern bleibt das Argument oft über viele Punkte gleich, etwa bei sin(x) entlang z
          let last = NaN, res = NaN;
          return (e) => { const v = a(e); if (v !== last) { res = f(v); last = v; } return res; };
        }
        if (args.length === 2) return (e) => f(a(e), b(e));
        if (args.length === 3) return (e) => f(a(e), b(e), c(e));
        return (e) => f(...args.map((g) => g(e)));
      }
      if (is('(')) throw new FormulaError(tr('syntax.noFunction', { name: t.v }));
      if (Object.hasOwn(CONSTS, t.v)) { const v = CONSTS[t.v]; return () => v; }
      if (Object.hasOwn(VARS, t.v)) {
        if (t.v === 'z' && vars === 'xy') throw new FormulaError(tr('syntax.zIsResult'));
        used.add(t.v); const k = VARS[t.v]; return (e) => e[k];
      }
      let k = params.indexOf(t.v);
      if (k < 0) k = params.push(t.v) - 1;
      const slot = FIRST + k;
      return (e) => e[slot];
    }
    if (t.t === 'end') throw new FormulaError(src.trim() ? tr('syntax.incomplete') : tr('syntax.empty'));
    throw new FormulaError(tr('syntax.unexpected', { token: t.v, at: t.at + 1 }));
  };

  const root = cmp();
  if (toks[i].t !== 'end') {
    const t = toks[i];
    throw new FormulaError(t.v === ',' ? tr('syntax.comma') : tr('syntax.unexpected', { token: t.v, at: t.at + 1 }));
  }
  const res: Compiled = {
    params,
    bind(values, size) {
      const e = new Float64Array(FIRST + params.length);
      e.set(size, 5);
      params.forEach((p, k) => (e[FIRST + k] = values[p] ?? 1));
      const r = used.has('r'), phi = used.has('phi');
      return (x, y, z = 0) => {
        e[0] = x; e[1] = y; e[2] = z; if (r) e[3] = Math.sqrt(x * x + y * y); if (phi) e[4] = Math.atan2(y, x);
        return root(e);
      };
    },
  };
  if (cache.size > 200) cache.clear();
  cache.set(key, res);
  return res;
}
