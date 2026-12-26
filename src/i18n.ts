/** Translations. All visible texts are in src/locales/<language>.json, English is the default and the fallback. */
import de from './locales/de.json';
import en from './locales/en.json';

/** A new language only needs a file with the same keys and an entry here. */
export const LANGS = { en, de };
export type Lang = keyof typeof LANGS;
let current: Lang = 'en';
export const lang = () => current;
/** Unknown values leave the language unchanged. */
export function setLang(l: string | null | undefined) { if (l && Object.hasOwn(LANGS, l)) current = l as Lang; }

const find = (key: string, l: Lang) => { let o: any = LANGS[l]; for (const k of key.split('.')) o = o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined; return typeof o === 'string' ? o : undefined; };
/** Text for a key such as `stack.usedIn`. Placeholders such as {name} come from `vars`. */
export function t(key: string, vars: Record<string, string | number> = {}, l = current): string {
  return (find(key, l) ?? find(key, 'en') ?? key).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
}
/** Parameter name of a preset in the chosen language. Other names stay as they are. */
export const paramName = (name: string) => (Object.hasOwn(en.params, name) ? t('params.' + name) : name);
export const fmt = (v: number, digits = 1) => v.toLocaleString(current, { maximumFractionDigits: digits });
