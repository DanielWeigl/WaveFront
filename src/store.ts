/** Locally saved designs and share links. */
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

/** JSON as Base64 in the URL-safe variant, so that chats and mails do not break the link. */
export function encodeCfg(d: Design) {
  let s = ''; for (const b of new TextEncoder().encode(JSON.stringify(d))) s += String.fromCharCode(b);
  return '#cfg=' + btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** Finds #cfg=… in an address or a text. Returns null if there is none and throws if the content is unreadable. */
export function decodeCfg(text: string): Design | null {
  const m = /#cfg=([^\s&#]+)/.exec(text);
  if (!m) return null;
  try {
    const raw = atob(decodeURIComponent(m[1]).replaceAll('-', '+').replaceAll('_', '/'));
    return parseDesign(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))));
  } catch { throw new Error(t('error.badLink')); }
}
