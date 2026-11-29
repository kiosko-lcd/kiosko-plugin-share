import type { Localized } from '@kiosko/sdk';

/** A text in the plugin's five languages: English, Spanish, German, Simplified and Traditional Chinese. */
export const L = (en: string, es: string, de: string, hans: string, hant: string): Localized => ({ en, es, de, 'zh-Hans': hans, 'zh-Hant': hant });

export const LANGUAGES = ['en', 'es', 'de', 'zh-Hant', 'zh-Hans'];

/** Puts values into a localized template: `fill(L('{n} min', …), { n: 3 })`. */
export function fill(text: Localized, values: Record<string, string | number>): Localized {
  if (typeof text === 'string') return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
  const out: Record<string, string> = {};
  for (const [lang, s] of Object.entries(text)) if (typeof s === 'string') out[lang] = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
  return out as Localized;
}
