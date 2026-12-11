import { TEXTS_DE, TEXTS_EN } from '../../src/texts/texts';

/** Stand-in for a game's i18next: looks a key up in the library's own texts. German by default (see setup.ts). */
const TEXTS = { de: TEXTS_DE, en: TEXTS_EN };
let language: keyof typeof TEXTS = 'de';

export function setLanguage(lang: keyof typeof TEXTS): void {
  language = lang;
}

export function t(key: string): string {
  let value: unknown = TEXTS[language];
  for (const part of key.split('.')) value = (value as Record<string, unknown> | undefined)?.[part];
  if (typeof value !== 'string') throw new Error(`Unknown text key: ${key}`);
  return value;
}
