/** A slider: [min, max, step]. */
export type Range = [min: number, max: number, step?: number];

/** Sliders for the body-control settings (sections and fields as in the game's config). */
export const GESTURE_TUNABLES: Record<'steer' | 'gallop' | 'run' | 'jump' | 'tracking' | 'detection', Record<string, Range>> = {
  steer: { fullLeanDegrees: [5, 45, 0.5], curveExponent: [1, 3, 0.1], smoothing: [0.05, 1, 0.05] },
  gallop: {
    minAmplitude: [0.005, 0.15, 0.005],
    adaptiveHysteresis: [0, 0.8, 0.05],
    halfCyclesAveraged: [2, 12, 1],
    cadenceMin: [0, 2, 0.05],
    cadenceFull: [0.8, 4, 0.05],
    positionSmoothing: [0.1, 1, 0.05],
    responsePerSecond: [0.5, 10, 0.5],
  },
  run: {
    minKneeLift: [0.03, 0.5, 0.01],
    smoothing: [0.1, 1, 0.05],
    confirmFrames: [1, 5, 1],
    stepsAveraged: [2, 12, 1],
    cadenceMin: [0, 2, 0.05],
    cadenceFull: [0.5, 4, 0.05],
    responsePerSecond: [0.5, 10, 0.5],
  },
  jump: {
    minRise: [0.1, 1, 0.01],
    windowSeconds: [0.2, 1.5, 0.05],
    confirmFrames: [1, 5, 1],
    cooldownSeconds: [0.2, 2, 0.05],
  },
  tracking: { maxMatchDistance: [0.05, 0.4, 0.01], registerHoldSeconds: [0.2, 3, 0.1] },
  detection: { minKeypointScore: [0.1, 0.8, 0.05] },
};

/** Sliders for the bite and hit settings, the sections of `config.actions`. */
export const ACTION_TUNABLES: Record<'bite' | 'hit', Record<string, Range>> = {
  bite: {
    openRatio: [0.4, 2, 0.05],
    closeRatio: [0.1, 0.8, 0.05],
    windowSeconds: [0.1, 1, 0.05],
    cooldownSeconds: [0.1, 2, 0.05],
  },
  hit: {
    minSpeed: [0.5, 6, 0.1],
    minThrust: [0.5, 8, 0.1],
    windowSeconds: [0.04, 0.3, 0.02],
    cooldownSeconds: [0.1, 2, 0.05],
  },
};

/** Sliders for the menu gestures: the swipe and the side choice (`config.swipe`, `config.sideChoice`). */
export const MENU_TUNABLES: Record<'swipe' | 'sideChoice', Record<string, Range>> = {
  swipe: {
    minSpeed: [0.5, 6, 0.1],
    minDistance: [0.2, 2, 0.05],
    windowSeconds: [0.1, 1, 0.05],
    cooldownSeconds: [0.1, 2, 0.05],
    minSideways: [0.5, 5, 0.1],
    afterRaiseSeconds: [0, 1.5, 0.05],
  },
  sideChoice: { holdSeconds: [0.3, 3, 0.1] },
};
