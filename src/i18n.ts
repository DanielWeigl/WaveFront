/** Übersetzungen. Alle sichtbaren Texte stehen in src/locales/<sprache>.json, Englisch ist Standard und Rückfall. */
import de from './locales/de.json';
import en from './locales/en.json';

/** Eine neue Sprache braucht nur eine Datei mit denselben Schlüsseln und einen Eintrag hier. */
export const LANGS = { en, de };
export type Lang = keyof typeof LANGS;
let current: Lang = 'en';
export const lang = () => current;
/** Unbekannte Werte lassen die Sprache unverändert. */
export function setLang(l: string | null | undefined) { if (l && Object.hasOwn(LANGS, l)) current = l as Lang; }

const find = (key: string, l: Lang) => { let o: any = LANGS[l]; for (const k of key.split('.')) o = o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined; return typeof o === 'string' ? o : undefined; };
/** Text zu einem Schlüssel wie `stack.usedIn`. Platzhalter wie {name} kommen aus `vars`. */
export function t(key: string, vars: Record<string, string | number> = {}, l = current): string {
  return (find(key, l) ?? find(key, 'en') ?? key).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
}
/** Parametername einer Vorlage in der gewählten Sprache. Andere Namen bleiben, wie sie sind. */
export const paramName = (name: string) => (Object.hasOwn(en.params, name) ? t('params.' + name) : name);
export const fmt = (v: number, digits = 1) => v.toLocaleString(current, { maximumFractionDigits: digits });
