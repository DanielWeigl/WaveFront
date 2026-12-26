import Module from 'manifold-3d';
import wasm from '../node_modules/manifold-3d/manifold.wasm?url&inline';
import { Engine, type MeshData } from './geometry';
import { setLang } from './i18n';

const ready = (async () => {
  // Das WASM steckt als data:-URL im Skript, so braucht die App keine weitere Datei
  const bytes = Uint8Array.from(atob(wasm.slice(wasm.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  const m = await Module({
    locateFile: () => 'manifold.wasm',
    instantiateWasm(info: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) {
      WebAssembly.instantiate(bytes, info).then((r) => done(r.instance, r.module), (e) => postMessage({ fatal: String(e) }));
      return {};
    },
  } as any);
  m.setup();
  return m;
})();
let live: Engine, sentMesh = 0, sentMill = 0;
const copy = <T extends MeshData>(m: T): T => ({ ...m, pos: m.pos.slice(), nor: m.nor.slice(), idx: m.idx.slice() });
onmessage = async ({ data: { id, design, selected, solo, draft, lang } }) => {
  try {
    const m = await ready;
    if (lang) setLang(lang);
    live ??= new Engine(m);
    const t0 = performance.now(), r = live.evaluate(design, selected, solo, draft);
    // Unveränderte Netze nicht noch einmal schicken: `undefined` heißt, dass das zuletzt gesendete weiter gilt.
    // Gesendet werden Kopien, weil die Puffer beim Übergeben hier verloren gehen.
    const mesh = r.mesh && (r.meshId === sentMesh ? undefined : copy(r.mesh)), mill = r.mill && (r.millId === sentMill ? undefined : copy(r.mill)), ghost = r.ghost && copy(r.ghost);
    if (r.mesh) sentMesh = r.meshId; if (r.mill) sentMill = r.millId;
    const buf = [mesh, ghost, mill].flatMap((q) => (q ? [q.pos.buffer, q.nor.buffer, q.idx.buffer] : []));
    (postMessage as any)({ id, ms: performance.now() - t0, result: { ...r, mesh, mill, ghost } }, buf);
  } catch (e) { postMessage({ id, error: e instanceof Error ? e.message : String(e) }); }
};
