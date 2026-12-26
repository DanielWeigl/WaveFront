import Module from 'manifold-3d';
import wasm from '../node_modules/manifold-3d/manifold.wasm?url&inline';
import { Engine } from './geometry';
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
let live: Engine;
onmessage = async ({ data: { id, design, selected, solo, once, lang } }) => {
  try {
    const m = await ready;
    if (lang) setLang(lang);
    live ??= new Engine(m);
    const r = (once ? new Engine(m) : live).evaluate(design, selected, solo);
    const buf = [r.mesh, r.ghost, r.mill].flatMap((q) => (q ? [q.pos.buffer, q.nor.buffer, q.idx.buffer] : []));
    (postMessage as any)({ id, result: r }, buf);
  } catch (e) { postMessage({ id, error: e instanceof Error ? e.message : String(e) }); }
};
