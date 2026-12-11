import { describe, expect, it } from 'vitest';
import { GestureAnalyzer } from '../src/locomotion/gestureAnalyzer';
import { makePose, simulate } from '../src/testing/poseFactory';
import { DEFAULTS } from './helpers/defaults';

// Characterization tests for GestureAnalyzer at the default config.

const cfg = () => structuredClone(DEFAULTS);
const TORSO = 120;
const BASE_HIP = 450;

const tiltedPose = (degrees: number) =>
  makePose({ x: 640, torso: TORSO, lean: Math.tan((degrees * Math.PI) / 180) * TORSO });

/** Whole body raised by `rise` torso lengths. */
const raised = (rise: number) => makePose({ x: 640, torso: TORSO, hipY: BASE_HIP - rise * TORSO });

describe('GestureAnalyzer pins – steering', () => {
  it('13° tilt → target 0.25 (26° full lock, exponent 2); first frame = 0.45 · target', () => {
    const g = new GestureAnalyzer(cfg());
    g.update(tiltedPose(13), 0);
    expect(g.leanDegrees).toBeCloseTo(13, 9);
    expect(g.steer).toBeCloseTo(0.1125, 9);
    g.update(tiltedPose(13), 0.04);
    expect(g.steer).toBeCloseTo(0.1125 + 0.45 * (0.25 - 0.1125), 9);
    simulate(1, (t) => g.update(tiltedPose(13), t), 0.08);
    expect(g.steer).toBeCloseTo(0.25, 6);
  });

  it('full lock at 26°, clamped above, symmetric to the left', () => {
    const steady = (deg: number) => {
      const g = new GestureAnalyzer(cfg());
      simulate(1, (t) => g.update(tiltedPose(deg), t));
      return g.steer;
    };
    expect(steady(26)).toBeCloseTo(1, 6);
    expect(steady(24)).toBeCloseTo((24 / 26) ** 2, 6);
    expect(steady(35)).toBeCloseTo(1, 6);
    expect(steady(-13)).toBeCloseTo(-0.25, 6);
  });

  it('undetected pose: steer decays with rate 4/s (after 0.24 s: · e^−0.96)', () => {
    const g = new GestureAnalyzer(cfg());
    let end = simulate(1, (t) => g.update(tiltedPose(13), t));
    const before = g.steer;
    end = simulate(0.25, (t) => g.update(null, t), end);
    expect(g.tracked).toBe(false);
    expect(g.steer).toBeCloseTo(before * Math.exp(-4 * 0.24), 9);
  });
});

/**
 * Triangle-wave bouncing at 100 fps with exactly `halfFrames` frames per half
 * cycle, so the measured cadence is exactly 50 / halfFrames Hz.
 */
function bounce(g: GestureAnalyzer, halfFrames: number, seconds: number, amp = 0.3) {
  const n = Math.round(seconds * 100);
  for (let i = 0; i < n; i++) {
    const phase = i % (2 * halfFrames);
    const tri = phase < halfFrames ? phase / halfFrames : 2 - phase / halfFrames;
    g.update(makePose({ x: 640, torso: TORSO, hipY: BASE_HIP + (tri - 0.5) * 2 * amp * TORSO }), i / 100);
  }
  return n / 100;
}

describe('GestureAnalyzer pins – drive from cadence (0.6 Hz … 2.2 Hz)', () => {
  it('0.595 Hz → drive 0; 0.602 Hz → drive just above 0', () => {
    const slow = new GestureAnalyzer(cfg());
    bounce(slow, 84, 15);
    expect(slow.cadence).toBeCloseTo(50 / 84, 2);
    expect(slow.drive).toBeLessThan(1e-3);
    const justAbove = new GestureAnalyzer(cfg());
    bounce(justAbove, 83, 15);
    expect(justAbove.cadence).toBeCloseTo(50 / 83, 2);
    expect(justAbove.drive).toBeGreaterThan(0.0005);
    expect(justAbove.drive).toBeLessThan(0.005);
  });

  it('1.25 Hz → drive (1.25 − 0.6) / 1.6 ≈ 0.406', () => {
    const g = new GestureAnalyzer(cfg());
    bounce(g, 40, 15);
    expect(g.cadence).toBeCloseTo(1.25, 2);
    expect(g.drive).toBeCloseTo(0.40625, 2);
  });

  it('2.17 Hz → drive ≈ 0.98; 2.27 Hz → drive 1', () => {
    const below = new GestureAnalyzer(cfg());
    bounce(below, 23, 12);
    expect(below.drive).toBeCloseTo((50 / 23 - 0.6) / 1.6, 2);
    expect(below.drive).toBeLessThan(0.99);
    const above = new GestureAnalyzer(cfg());
    bounce(above, 22, 12);
    expect(above.drive).toBeCloseTo(1, 3);
  });

  it('after the last bounce the cadence fades as 1/elapsed and drops to 0 at 1.5 s', () => {
    const g = new GestureAnalyzer(cfg());
    let t = bounce(g, 50, 6);
    const cadences: number[] = [];
    for (let i = 0; i < 400; i++, t += 0.01) {
      g.update(makePose({ x: 640, torso: TORSO, hipY: BASE_HIP }), t);
      cadences.push(g.cadence);
    }
    const lastNonZero = cadences.findLastIndex((c) => c > 0);
    expect(lastNonZero).toBeGreaterThan(0);
    expect(cadences.slice(lastNonZero + 1).every((c) => c === 0)).toBe(true);
    // cadence = 1 / elapsed just before the timeout: elapsed in (1.49, 1.5).
    expect(cadences[lastNonZero]).toBeGreaterThan(1 / 1.5);
    expect(cadences[lastNonZero]).toBeLessThan(1 / 1.485);
  });
});

describe('GestureAnalyzer pins – jump', () => {
  /** Stands still 1 s at 25 fps; returns the next frame time. */
  const stand = (g: GestureAnalyzer, from = 0) => simulate(1, (t) => g.update(raised(0), t), from);

  /** Feeds a sequence of rise values (one per 25 fps frame); returns jumps and next time. */
  function rises(g: GestureAnalyzer, values: number[], from: number) {
    const fired: number[] = [];
    values.forEach((r, i) => {
      const t = from + i * 0.04;
      g.update(raised(r), t);
      if (g.consumeJump()) fired.push(t);
    });
    return { fired, end: from + values.length * 0.04 };
  }

  it('confirmFrames 2: one frame above minRise is ignored, two frames jump (on the second)', () => {
    const g = new GestureAnalyzer(cfg());
    let t = stand(g);
    let r = rises(g, [0.4, 0, 0, 0], t);
    expect(r.fired).toEqual([]);
    t = r.end;
    r = rises(g, [0.4, 0.4, 0, 0], t);
    expect(r.fired).toEqual([t + 0.04]);
  });

  it('minRise 0.35: 0.36 jumps, 0.34 does not', () => {
    for (const [rise, jumps] of [[0.36, 1], [0.34, 0]] as const) {
      const g = new GestureAnalyzer(cfg());
      const t = stand(g);
      expect(rises(g, [rise, rise, rise, 0, 0], t).fired, `rise=${rise}`).toHaveLength(jumps);
    }
  });

  it('cooldownSeconds 0.8: a second jump confirmed 0.76 s later is blocked, 0.84 s later allowed', () => {
    for (const [gap, jumps] of [[0.76, 1], [0.84, 2]] as const) {
      const g = new GestureAnalyzer(cfg());
      const t = stand(g);
      const landFrames = Math.round(gap / 0.04) - 2;
      const seq = [0.4, 0.4, ...Array(landFrames).fill(0), 0.4, 0.4, 0, 0, 0];
      const { fired } = rises(g, seq, t);
      expect(fired, `gap=${gap}`).toHaveLength(jumps);
      if (jumps === 2) expect(fired[1] - fired[0]).toBeCloseTo(gap, 6);
    }
  });

  it('re-arm needs the rise below 0.3 · minRise (0.105): 0.11 stays disarmed, 0.10 re-arms', () => {
    for (const [hover, jumps] of [[0.11, 1], [0.1, 2]] as const) {
      const c = cfg();
      c.jump.cooldownSeconds = 0; // isolate the re-arm rule from the cooldown
      const g = new GestureAnalyzer(c);
      const t = stand(g);
      // Everything within the 0.5 s window, so the ground stays the standing height.
      const { fired } = rises(g, [0.4, 0.4, hover, hover, hover, 0.4, 0.4], t);
      expect(fired, `hover=${hover}`).toHaveLength(jumps);
    }
  });

  it('reset() clears a queued jump', () => {
    const g = new GestureAnalyzer(cfg());
    let t = stand(g);
    g.update(raised(0.4), t);
    g.update(raised(0.4), t + 0.04);
    g.reset();
    expect(g.consumeJump()).toBe(false);
    // Without reset the jump would have been there.
    const h = new GestureAnalyzer(cfg());
    t = stand(h);
    h.update(raised(0.4), t);
    h.update(raised(0.4), t + 0.04);
    expect(h.read().jump).toBe(true);
    expect(h.consumeJump()).toBe(false);
  });
});
