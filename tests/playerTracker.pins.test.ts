import { describe, expect, it } from 'vitest';
import type { PlayerTracker } from '../src/players/playerTracker';
import { FRAME_W, makeFrame, makePose, simulate, type PersonSpec } from '../src/testing/poseFactory';
import { feed, newTracker } from '../src/testing/tracker';

// Characterization tests for PlayerTracker at the default thresholds: each
// threshold is probed just below and just above.

/** Registers one child (arm up 1.2 s, then arms down 0.4 s); returns the end time. */
function registerOne(tr: PlayerTracker, spec: PersonSpec) {
  let { t } = feed(tr, 1.2, () => [{ ...spec, arm: 'right' }], 'register');
  ({ t } = feed(tr, 0.4, () => [{ ...spec, arm: 'none' }], 'register', t));
  expect(tr.slots).toHaveLength(1);
  return t;
}

/** One race frame with the given people. */
const raceFrame = (tr: PlayerTracker, t: number, people: PersonSpec[]) => tr.update(makeFrame(t, people.map(makePose)), 'play');

describe('PlayerTracker pins – dropping players (dropAfterSeconds 3)', () => {
  it('2.9 s unseen keeps the player, 3.1 s drops it and reports lastDropped', () => {
    const tr = newTracker();
    registerOne(tr, { x: 640, trackId: 1 });
    const seen = tr.slots[0].lastSeen;
    tr.update(makeFrame(seen + 2.9, []), 'register');
    expect(tr.slots).toHaveLength(1);
    expect(tr.lastDropped).toBe(0);
    tr.update(makeFrame(seen + 3.1, []), 'register');
    expect(tr.slots).toHaveLength(0);
    expect(tr.lastDropped).toBe(1);
    tr.update(makeFrame(seen + 3.2, []), 'register');
    expect(tr.lastDropped).toBe(0);
  });

  it('keyboard slots never drop', () => {
    const tr = newTracker();
    tr.addKeyboardPlayer();
    tr.update(makeFrame(1000, []), 'register');
    expect(tr.slots).toHaveLength(1);
    expect(tr.lastDropped).toBe(0);
  });

  it('loading does not drop players who are missing', () => {
    const tr = newTracker();
    const t = registerOne(tr, { x: 640, trackId: 1 });
    feed(tr, 10, () => [], 'loading', t);
    expect(tr.slots).toHaveLength(1);
    expect(tr.lastDropped).toBe(0);
  });
});

describe('PlayerTracker pins – candidates (candidateKeepSeconds 0.6)', () => {
  const ARM: PersonSpec = { x: 640, arm: 'right', trackId: 1 };

  /** Arm up 0.4 s, then not detected (empty frames) up to lastSeen + `lastEmpty`, back at lastSeen + `lastEmpty` + 0.04. */
  function withGap(lastEmpty: number) {
    const tr = newTracker();
    let { t } = feed(tr, 0.4, () => [ARM], 'register');
    const seen = t - 0.04;
    ({ t } = feed(tr, lastEmpty, () => [], 'register', t));
    const back = seen + lastEmpty + 0.04;
    tr.update(makeFrame(back, [makePose(ARM)]), 'register');
    return { tr, back };
  }

  it('last empty frame 0.56 s after last seen: progress is kept, registers on the first frame back', () => {
    const { tr } = withGap(0.56);
    expect(tr.slots).toHaveLength(1);
  });

  it('last empty frame 0.64 s after last seen: the hold restarts from zero', () => {
    const { tr, back } = withGap(0.64);
    expect(tr.slots).toHaveLength(0);
    expect(tr.candidates).toHaveLength(1);
    expect(tr.candidates[0].progress).toBe(0);
    let { t } = feed(tr, 0.72, () => [ARM], 'register', back + 0.04);
    expect(tr.slots).toHaveLength(0);
    feed(tr, 0.12, () => [ARM], 'register', t);
    expect(tr.slots).toHaveLength(1);
  });

  it('both arms up: candidate progress stays 0 and nobody registers', () => {
    const tr = newTracker();
    feed(tr, 0.5, () => [{ x: 640, arm: 'both', trackId: 1 }], 'register');
    expect(tr.candidates).toHaveLength(1);
    expect(tr.candidates[0].progress).toBe(0);
  });

  it('when full: progress stays 0, no fifth registration, and a freed slot needs the arm lowered first', () => {
    const tr = newTracker();
    const xs = [150, 400, 650, 900];
    const four = (arm: PersonSpec['arm']) => xs.map((x, i) => ({ x, arm, trackId: i + 1 }));
    let { t } = feed(tr, 1.2, () => four('right'), 'register');
    ({ t } = feed(tr, 0.4, () => four('none'), 'register', t));
    expect(tr.isFull).toBe(true);
    const fifth: PersonSpec = { x: 1150, arm: 'right', trackId: 5 };
    const progress: number[] = [];
    t = simulate(2, (time) => {
      tr.update(makeFrame(time, [...four('none'), fifth].map(makePose)), 'register');
      progress.push(...tr.candidates.map((c) => c.progress));
    }, t);
    expect(tr.slots).toHaveLength(4);
    expect(progress.every((p) => p === 0)).toBe(true);

    // A slot becomes free, but the fifth child's hold already "fired" while full.
    tr.unregister(tr.slots[0]);
    ({ t } = feed(tr, 2, () => [...four('none'), fifth], 'register', t));
    expect(tr.slots).toHaveLength(3);
    ({ t } = feed(tr, 0.4, () => [...four('none'), { ...fifth, arm: 'none' }], 'register', t));
    feed(tr, 1.2, () => [...four('none'), fifth], 'register', t);
    expect(tr.slots).toHaveLength(4);
    expect(tr.slots[0].trackId).toBe(5);
  });

  it('clear() empties slots and candidates and also forgets pending progress', () => {
    const tr = newTracker();
    const { t } = feed(tr, 0.6, () => [ARM], 'register');
    expect(tr.candidates[0].progress).toBeGreaterThan(0.6);
    tr.clear();
    expect(tr.slots).toEqual([]);
    expect(tr.candidates).toEqual([]);
    tr.update(makeFrame(t, [makePose(ARM)]), 'register');
    expect(tr.candidates[0].progress).toBe(0);
  });

  it('race mode clears pending progress', () => {
    const tr = newTracker();
    let { t } = feed(tr, 0.6, () => [ARM], 'register');
    tr.update(makeFrame(t, [makePose(ARM)]), 'play');
    expect(tr.candidates).toEqual([]);
    tr.update(makeFrame(t + 0.04, [makePose(ARM)]), 'register');
    expect(tr.candidates[0].progress).toBe(0);
  });

  it('loading mode clears pending progress', () => {
    const tr = newTracker();
    const { t } = feed(tr, 0.6, () => [ARM], 'register');
    tr.update(makeFrame(t, [makePose(ARM)]), 'loading');
    expect(tr.candidates).toEqual([]);
    tr.update(makeFrame(t + 0.04, [makePose(ARM)]), 'register');
    expect(tr.candidates[0].progress).toBe(0);
  });
});

describe('PlayerTracker pins – matching distances', () => {
  const W = FRAME_W;

  it('maxMatchDistance 0.18 without ids: 0.17·W matches, 0.19·W does not', () => {
    for (const [d, matched] of [[0.17, true], [0.19, false]] as const) {
      const tr = newTracker();
      const t = registerOne(tr, { x: 640 });
      raceFrame(tr, t, [{ x: 640 + d * W }]);
      expect(tr.slots[0].pose !== null, `d=${d}`).toBe(matched);
    }
  });

  it('same tracker id allows twice the distance: 0.35·W matches, 0.37·W does not', () => {
    for (const [d, matched] of [[0.35, true], [0.37, false]] as const) {
      const tr = newTracker();
      const t = registerOne(tr, { x: 640, trackId: 1 });
      raceFrame(tr, t, [{ x: 640 - d * W, trackId: 1 }]);
      expect(tr.slots[0].pose !== null, `d=${d}`).toBe(matched);
    }
  });

  it('idChangeMaxDistance 0.06: a new id 0.055·W away is taken over, 0.065·W away not', () => {
    for (const [d, matched] of [[0.055, true], [0.065, false]] as const) {
      const tr = newTracker();
      const t = registerOne(tr, { x: 640, trackId: 1 });
      raceFrame(tr, t, [{ x: 640 + d * W, trackId: 2 }]);
      expect(tr.slots[0].pose !== null, `d=${d}`).toBe(matched);
      expect(tr.slots[0].trackId, `d=${d}`).toBe(matched ? 2 : 1);
    }
  });

  it('same-id bonus wins a tie (equal distances, other pose listed first)', () => {
    const tr = newTracker();
    const t = registerOne(tr, { x: 640, trackId: 1 });
    raceFrame(tr, t, [{ x: 590, trackId: 9 }, { x: 690, trackId: 1 }]);
    expect(tr.slots[0].pose!.center.x * W).toBeCloseTo(690, 6);
  });

  it('same-id bonus is half the match distance (0.09): beats a no-id pose 0.05 away at 0.135, not at 0.145', () => {
    for (const [d, sameIdWins] of [[0.135, true], [0.145, false]] as const) {
      const tr = newTracker();
      const t = registerOne(tr, { x: 640, trackId: 1 });
      raceFrame(tr, t, [{ x: 640 + 0.05 * W }, { x: 640 - d * W, trackId: 1 }]);
      const x = tr.slots[0].pose!.center.x * W;
      expect(x, `d=${d}`).toBeCloseTo(sameIdWins ? 640 - d * W : 640 + 0.05 * W, 6);
    }
  });

  it('anchorFollow 0.3: a 100 px jump moves the anchor by 30 px', () => {
    const tr = newTracker();
    const t = registerOne(tr, { x: 640, trackId: 1 });
    expect(tr.slots[0].anchor!.x * W).toBeCloseTo(640, 6);
    raceFrame(tr, t, [{ x: 740, trackId: 1 }]);
    expect(tr.slots[0].anchor!.x * W).toBeCloseTo(670, 6);
  });
});

describe('PlayerTracker pins – gestures and modes', () => {
  it('blockGestures(): a running hold is blocked until the arms come down', () => {
    const tr = newTracker();
    const A: PersonSpec = { x: 640, trackId: 1 };
    let t = registerOne(tr, A);
    ({ t } = feed(tr, 0.4, () => [{ ...A, arm: 'left' }], 'register', t));
    expect(tr.slots[0].arms.progress).toBeGreaterThan(0);
    tr.blockGestures();
    expect(tr.slots[0].arms.progress).toBe(0);
    let r = feed(tr, 2, () => [{ ...A, arm: 'left' }], 'register', t);
    expect(r.events).toEqual([]);
    ({ t } = feed(tr, 0.4, () => [A], 'register', r.t));
    r = feed(tr, 1.2, () => [{ ...A, arm: 'left' }], 'register', t);
    expect(r.events.map((e) => e.action)).toEqual(['one']);
  });

  it("'loading' reports 'one' and 'both' events of registered players", () => {
    for (const arm of ['left', 'both'] as const) {
      const tr = newTracker();
      const t = registerOne(tr, { x: 640, trackId: 1 });
      const { events } = feed(tr, 1.2, () => [{ x: 640, arm, trackId: 1 }], 'loading', t);
      expect(events.map((e) => e.action)).toEqual([arm === 'both' ? 'both' : 'one']);
    }
  });

  it("'play' updates the analysers of every pose slot, also without a pose (steer decays)", () => {
    const tr = newTracker();
    let { t } = feed(tr, 1.2, () => [300, 980].map((x, i) => ({ x, arm: 'right' as const, trackId: i + 1 })), 'register');
    expect(tr.slots).toHaveLength(2);
    const lean = Math.tan((20 * Math.PI) / 180) * 120;
    ({ t } = feed(tr, 0.5, () => [{ x: 300, lean, trackId: 1 }, { x: 980, trackId: 2 }], 'play', t));
    const before = tr.slots[0].gestures.steer;
    expect(before).toBeGreaterThan(0.3);
    feed(tr, 0.25, () => [{ x: 980, trackId: 2 }], 'play', t);
    expect(tr.slots[0].pose).toBeNull();
    expect(tr.slots[0].gestures.tracked).toBe(false);
    // 6 frames of 0.04 s: steer · e^(−4 · 0.24).
    expect(tr.slots[0].gestures.steer).toBeCloseTo(before * Math.exp(-4 * 0.24), 6);
    expect(tr.slots[1].gestures.tracked).toBe(true);
  });

  it("keyboard slots' analysers are never updated", () => {
    const tr = newTracker();
    tr.addKeyboardPlayer();
    feed(tr, 0.5, () => [], 'play');
    expect(tr.slots[0].gestures.lastSeen).toBe(Number.NEGATIVE_INFINITY);
  });

  it('every slot gets its own fresh analyser and arm detector', () => {
    const tr = newTracker();
    const lean = Math.tan((20 * Math.PI) / 180) * 120;
    let { t } = feed(tr, 1.2, () => [{ x: 300, arm: 'right', trackId: 1 }], 'register');
    ({ t } = feed(tr, 0.5, () => [{ x: 300, lean, trackId: 1 }], 'play', t));
    expect(tr.slots[0].gestures.steer).toBeGreaterThan(0.3);
    feed(tr, 1.2, () => [{ x: 300, trackId: 1 }, { x: 980, arm: 'right', trackId: 2 }], 'register', t);
    expect(tr.slots).toHaveLength(2);
    const [a, b] = tr.slots;
    expect(a.gestures).not.toBe(b.gestures);
    expect(a.arms).not.toBe(b.arms);
    expect(b.gestures.steer).toBeCloseTo(0, 6);
  });
});
