/**
 * The UI texts of the library in English and German, nested like i18next resources. A game adds them to its own
 * i18next resources (e.g. merged into its translation namespace) and passes its `t` to the UI parts.
 */

export const TEXTS_EN = {
  slot: {
    free: 'free',
    ready: '✅ ready!',
    keyboard: '⌨️ Keyboard',
    missing: '👀 where are you?',
    registered: '✋ Raise an arm again = ready',
  },
  register: {
    gestureJoin: '✋ <b>Hold one arm up</b> = join',
    gestureReady: '✋ <b>again</b> = ready',
    gestureBack: '🙌 <b>both arms</b> = back',
    cameraFallback: 'Camera',
  },
  startup: {
    noCameraApi: 'This browser does not allow camera access here (localhost or https required).',
  },
  portrait: {
    thatsYou: 'You ride',
  },
} as const;

export const TEXTS_DE = {
  slot: {
    free: 'frei',
    ready: '✅ bereit!',
    keyboard: '⌨️ Tastatur',
    missing: '👀 wo bist du?',
    registered: '✋ Nochmal Arm heben = bereit',
  },
  register: {
    gestureJoin: '✋ <b>Einen Arm hochhalten</b> = mitmachen',
    gestureReady: '✋ <b>nochmal</b> = bereit',
    gestureBack: '🙌 <b>beide Arme</b> = zurück',
    cameraFallback: 'Kamera',
  },
  startup: {
    noCameraApi: 'Dieser Browser erlaubt hier keinen Kamerazugriff (localhost oder https nötig).',
  },
  portrait: {
    thatsYou: 'Du reitest',
  },
} as const;

/** All languages, for i18next resources: `{ en: { translation: { ...gameTexts.en, ...bodyControlsTexts.en } } }`. */
export const bodyControlsTexts = { en: TEXTS_EN, de: TEXTS_DE };
