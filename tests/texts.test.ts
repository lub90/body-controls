import { describe, expect, it } from 'vitest';
import { bodyControlsTexts, TEXTS_DE, TEXTS_EN } from '../src/texts/texts';

const keys = (o: object, prefix = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [prefix + k] : keys(v as object, `${prefix}${k}.`)));

describe('library texts', () => {
  it('English and German have the same keys: every key the library code asks for', () => {
    expect(keys(TEXTS_EN)).toEqual([
      'slot.free', 'slot.ready', 'slot.keyboard', 'slot.missing', 'slot.registered',
      'register.gestureJoin', 'register.gestureReady', 'register.gestureBack', 'register.cameraFallback',
      'startup.noCameraApi',
      'portrait.thatsYou',
    ]);
    expect(keys(TEXTS_DE)).toEqual(keys(TEXTS_EN));
  });

  it('bodyControlsTexts holds both languages', () => {
    expect(bodyControlsTexts).toEqual({ en: TEXTS_EN, de: TEXTS_DE });
  });
});
