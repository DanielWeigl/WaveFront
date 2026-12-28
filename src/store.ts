/** Locally saved designs and share links. */
import { gunzipSync, gzipSync, strToU8 } from 'fflate';
import { lang, t } from './i18n';
import { parseDesign, type Design } from './model';

const KEY = 'wavefront.saved.v1';
type Saved = Record<string, unknown>;
const read = (): Saved => { try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };

export const savedNames = () => Object.keys(read()).sort((a, b) => a.localeCompare(b, lang(), { numeric: true }));
export const isSaved = (name: string) => Object.hasOwn(read(), name);
export const openSaved = (name: string): Design => parseDesign(read()[name]);
/** Throws if the browser refuses to save or there is not enough space. */
export function saveLocal(d: Design) { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(read()).filter(([n]) => n !== d.name), [d.name, d]]))); }
export function deleteLocal(name: string) { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(read()).filter(([n]) => n !== name)))); }

/** More than any real design needs. Keeps a manipulated link from filling the memory. */
const MAX_JSON = 5_000_000;
/** JSON, compressed with gzip, as Base64 in the URL-safe variant, so that chats and mails do not break the link. */
export function encodeCfg(d: Design) {
  let s = ''; for (const b of gzipSync(strToU8(JSON.stringify(d)), { level: 9, mtime: 0 })) s += String.fromCharCode(b);
  return '#cfg=' + btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** Finds #cfg=… in an address or a text. Returns null if there is none and throws if the content is unreadable. */
export function decodeCfg(text: string): Design | null {
  const m = /#cfg=([^\s&#]+)/.exec(text);
  if (!m) return null;
  try {
    const zip = Uint8Array.from(atob(decodeURIComponent(m[1]).replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    const size = new DataView(zip.buffer).getUint32(zip.length - 4, true); if (size > MAX_JSON) throw 0; // the last four bytes are the length of the content
    const raw = gunzipSync(zip, { out: new Uint8Array(size) }); if (raw.length !== size) throw 0; // cut off
    return parseDesign(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)));
  } catch { throw new Error(t('error.badLink')); }
}
