/** Lokal gespeicherte Entwürfe und Teilen-Links. */
import { parseDesign, type Design } from './model';

const KEY = 'wavefront.saved.v1';
type Saved = Record<string, unknown>;
const read = (): Saved => { try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };

export const savedNames = () => Object.keys(read()).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
export const isSaved = (name: string) => Object.hasOwn(read(), name);
export const openSaved = (name: string): Design => parseDesign(read()[name]);
/** Wirft, wenn der Browser das Speichern verweigert oder der Platz nicht reicht. */
export function saveLocal(d: Design) { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(read()).filter(([n]) => n !== d.name), [d.name, d]]))); }
export function deleteLocal(name: string) { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(read()).filter(([n]) => n !== name)))); }

/** JSON als Base64 in der URL-sicheren Schreibweise, damit Chats und Mails den Link nicht zerlegen. */
export function encodeCfg(d: Design) {
  let s = ''; for (const b of new TextEncoder().encode(JSON.stringify(d))) s += String.fromCharCode(b);
  return '#cfg=' + btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** Findet #cfg=… in einer Adresse oder einem Text. Liefert null, wenn keins da ist, und wirft bei unlesbarem Inhalt. */
export function decodeCfg(text: string): Design | null {
  const m = /#cfg=([^\s&#]+)/.exec(text);
  if (!m) return null;
  try {
    const raw = atob(decodeURIComponent(m[1]).replaceAll('-', '+').replaceAll('_', '/'));
    return parseDesign(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))));
  } catch { throw new Error('Der Link enthält keinen lesbaren Entwurf. Vielleicht wurde er beim Kopieren gekürzt.'); }
}
