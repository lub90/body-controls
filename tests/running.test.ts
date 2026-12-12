import { describe, expect, it } from 'vitest';
import { DEFAULT_RUN } from '../src/config/defaults';
import { GestureAnalyzer } from '../src/locomotion/gestureAnalyzer';
import { makePose, simulate, type PersonSpec } from '../src/testing/poseFactory';
import { DEFAULTS } from './helpers/defaults';

const cfg = () => structuredClone({ ...DEFAULTS, run: DEFAULT_RUN });

const runner = () => {
  const g = new GestureAnalyzer(cfg());
  g.gait = 'run';
  return g;
};

/** Feeds a person whose spec may change over time into an analyzer. */
function feed(seconds: number, spec: (t: number) => PersonSpec | null, g: GestureAnalyzer, from = 0) {
  let jumps = 0;
  const end = simulate(seconds, (t) => {
    const s = spec(t);
    g.update(s ? makePose(s) : null, t);
    if (g.consumeJump()) jumps++;
  }, from);
  return { g, jumps, end };
}

/** Running on the spot: the knees lift in turn, `lift` in torso lengths, `hz` full cycles (left + right) per second. */
const running = (hz: number, lift = 0.4, torso = 120, extra: Partial<PersonSpec> = {}) => (t: number): PersonSpec => ({
  x: 640,
  torso,
  kneeLift: Math.sin(t * 2 * Math.PI * hz) * lift * torso,
  ...extra,
});

const standing = (): PersonSpec => ({ x: 640, torso: 120 });

describe('GestureAnalyzer – running on the spot', () => {
  it('hops by default, so games that never set a gait keep the old behaviour', () => {
    expect(new GestureAnalyzer(cfg()).gait).toBe('hop');
  });

  it('drives from knees lifting in turn', () => {
    const { g } = feed(4, running(1.2), runner());
    expect(g.cadence).toBeCloseTo(1.2, 1);
    expect(g.stepRate).toBeCloseTo(2.4, 1);
    expect(g.drive).toBeGreaterThan(0.5);
    expect(g.steps).toBeGreaterThan(8);
  });

  it('runs faster with a faster cadence', () => {
    const slow = feed(4, running(0.8), runner()).g.drive;
    const fast = feed(4, running(1.6), runner()).g.drive;
    expect(fast).toBeGreaterThan(slow + 0.2);
  });

  it('works the same for a small child far away and an adult up close', () => {
    const far = feed(4, running(1.2, 0.4, 70), runner()).g.drive;
    const near = feed(4, running(1.2, 0.4, 200), runner()).g.drive;
    expect(Math.abs(far - near)).toBeLessThan(0.1);
  });

  it('slows to a stop when the player stops running', () => {
    const g = runner();
    const { end } = feed(4, running(1.2), g);
    feed(3, standing, g, end);
    expect(g.drive).toBeLessThan(0.1);
    expect(g.cadence).toBe(0);
  });

  it('ignores small knee wobbles while standing', () => {
    const { g } = feed(4, running(1.5, 0.05), runner());
    expect(g.steps).toBe(0);
    expect(g.drive).toBeLessThan(0.05);
  });

  it('does not run when the whole body hops and the knees move together', () => {
    const hop = (t: number): PersonSpec => ({ x: 640, torso: 120, hipY: 450 + Math.sin(t * 2 * Math.PI * 2) * 0.15 * 120 });
    const { g } = feed(4, hop, runner());
    expect(g.drive).toBeLessThan(0.1);
  });

  it('does not hop-drive from running when the gait is hop', () => {
    const { g } = feed(4, running(1.2), new GestureAnalyzer(cfg()));
    expect(g.drive).toBeLessThan(0.1);
  });

  it('uses the ankles when the knees are not detected', () => {
    const { g } = feed(4, running(1.2, 0.4, 120, { hide: ['left_knee', 'right_knee'] }), runner());
    expect(g.drive).toBeGreaterThan(0.5);
  });

  it('fades out when neither knees nor ankles are detected', () => {
    const g = runner();
    const { end } = feed(4, running(1.2), g);
    feed(3, running(1.2, 0.4, 120, { hide: ['left_knee', 'right_knee', 'left_ankle', 'right_ankle'] }), g, end);
    expect(g.drive).toBeLessThan(0.1);
  });

  it('forgets the cadence when the gait changes, so drive does not jump', () => {
    const g = runner();
    feed(4, running(1.2), g);
    g.gait = 'hop';
    expect(g.cadence).toBe(0);
    expect(g.steps).toBe(0);
  });

  it('still steers by leaning while running', () => {
    const lean = Math.tan((22 * Math.PI) / 180) * 120;
    const { g } = feed(3, running(1.2, 0.4, 120, { lean }), runner());
    expect(g.steer).toBeGreaterThan(0.5);
    expect(g.drive).toBeGreaterThan(0.4);
  });

  it('still jumps while the gait is run', () => {
    const jump = (t: number): PersonSpec => ({ x: 640, torso: 120, hipY: t > 1 && t < 1.3 ? 450 - 0.6 * 120 : 450 });
    expect(feed(2, jump, runner()).jumps).toBe(1);
  });

  it('works with a config that has no run section (older games)', () => {
    const g = new GestureAnalyzer(structuredClone(DEFAULTS));
    g.gait = 'run';
    feed(4, running(1.2), g);
    expect(g.drive).toBeGreaterThan(0.5);
  });
});

/** Deterministic pseudo-random jitter like real keypoint noise, in [-0.5, 0.5). */
function noise(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff - 0.5;
  };
}

describe('GestureAnalyzer – running on the spot with keypoint noise', () => {
  it('does not walk a small, far-away child who stands still while the knees jitter', () => {
    const r = noise(7);
    // Torso 60 px, ±12 px of jitter on the knee difference every frame (MoveNet at 256 px input, child far away).
    const { g } = feed(10, () => ({ x: 640, torso: 60, kneeLift: r() * 24 }), runner());
    expect(g.drive).toBeLessThan(0.1);
  });

  it('does not walk a close child who stands still with strong jitter', () => {
    const r = noise(11);
    const { g } = feed(10, () => ({ x: 640, torso: 120, kneeLift: r() * 56 }), runner());
    expect(g.drive).toBeLessThan(0.1);
  });

  it('still runs through the same jitter when the knees really lift in turn', () => {
    const r = noise(3);
    const spec = running(1.2, 0.4, 60);
    const { g } = feed(5, (t) => ({ ...spec(t), kneeLift: spec(t).kneeLift! + r() * 24 }), runner());
    expect(g.drive).toBeGreaterThan(0.5);
    expect(g.cadence).toBeCloseTo(1.2, 0);
  });

  it('still counts fast running (1.6 Hz) with the filter', () => {
    const { g } = feed(4, running(1.6), runner());
    expect(g.cadence).toBeCloseTo(1.6, 1);
  });
});
