import { describe, expect, it } from 'vitest';
import { ArmGestureDetector } from '../src/players/armGesture';
import { simulate } from '../src/testing/poseFactory';
import { DEFAULTS } from './helpers/defaults';

// Characterization tests for ArmGestureDetector with the default hold (0.8 s)
// and flicker filter (0.2 s), as the tracker uses it.

const HOLD = DEFAULTS.tracking.registerHoldSeconds;
const FLICKER = DEFAULTS.tracking.armFlickerSeconds;

type Arms = 0 | 1 | 2;

/** Runs at 25 fps; returns fired actions with their time and per-frame state. */
function run(det: ArmGestureDetector, arms: (t: number) => Arms, seconds: number, from = 0) {
  const actions: { action: string; t: number }[] = [];
  const frames: { t: number; progress: number; holding: number }[] = [];
  const end = simulate(seconds, (t) => {
    const a = det.update(arms(t), t, HOLD, FLICKER);
    if (a) actions.push({ action: a, t });
    frames.push({ t, progress: det.progress, holding: det.holding });
  }, from);
  return { actions, frames, end };
}

const at = <F extends { t: number }>(frames: F[], t: number): F => frames.find((f) => Math.abs(f.t - t) < 1e-9)!;

describe('ArmGestureDetector – pinned timing at defaults', () => {
  it('defaults are hold 0.8 s and flicker 0.2 s', () => {
    expect([HOLD, FLICKER]).toEqual([0.8, 0.2]);
  });

  it('one arm from t=0 fires "one" at 0.8 s: the flicker delay is backdated', () => {
    const { actions, frames } = run(new ArmGestureDetector(), () => 1, 2);
    expect(actions).toHaveLength(1);
    expect(actions[0].action).toBe('one');
    expect(actions[0].t).toBeCloseTo(0.8, 9);
    // Nothing is shown until the flicker filter accepted the arm …
    expect(at(frames, 0.16)).toMatchObject({ progress: 0, holding: 0 });
    // … then progress counts from when the arm actually went up.
    expect(at(frames, 0.2).progress).toBeCloseTo(0.25, 9);
    expect(at(frames, 0.2).holding).toBe(1);
  });

  it('second arm at 0.5 s: "both" fires about 1.3 s (not before 1.25), never "one"', () => {
    const { actions } = run(new ArmGestureDetector(), (t) => (t < 0.5 ? 1 : 2), 3);
    expect(actions.map((a) => a.action)).toEqual(['both']);
    expect(actions[0].t).toBeGreaterThanOrEqual(1.25);
    expect(actions[0].t).toBeLessThanOrEqual(1.37);
  });

  it('downgrade both→one before firing restarts the timer: "one" ~0.8 s after the drop', () => {
    const { actions } = run(new ArmGestureDetector(), (t) => (t < 0.4 ? 2 : 1), 3);
    expect(actions.map((a) => a.action)).toEqual(['one']);
    // The drop is seen first at 0.4 s; the timer restarts from there.
    expect(actions[0].t).toBeGreaterThanOrEqual(1.15);
    expect(actions[0].t).toBeLessThanOrEqual(1.25);
  });

  it('progress and holding drive the rings: one arm at 0.4 s → 0.5 / 1; both → 0.5 / 2', () => {
    const one = run(new ArmGestureDetector(), () => 1, 0.44);
    expect(at(one.frames, 0.4).progress).toBeCloseTo(0.5, 9);
    expect(at(one.frames, 0.4).holding).toBe(1);
    const both = run(new ArmGestureDetector(), () => 2, 0.44);
    expect(at(both.frames, 0.4).progress).toBeCloseTo(0.5, 9);
    expect(at(both.frames, 0.4).holding).toBe(2);
  });

  it('after firing, progress and holding are 0 until the arms come down', () => {
    const { frames } = run(new ArmGestureDetector(), () => 1, 2);
    expect(frames.filter((f) => f.t >= 0.8).every((f) => f.progress === 0 && f.holding === 0)).toBe(true);
  });

  it('block() while idle: nothing fires until the arms are down at least the flicker time', () => {
    const det = new ArmGestureDetector();
    det.block();
    expect([det.progress, det.holding]).toEqual([0, 0]);
    let r = run(det, () => 1, 2);
    expect(r.actions).toEqual([]);
    expect(r.frames.every((f) => f.progress === 0)).toBe(true);
    // Arms down for 0.16 s (shorter than the flicker filter): still blocked.
    r = run(det, (t) => (t < r.end + 0.16 ? 0 : 1), 2, r.end);
    expect(r.actions).toEqual([]);
    // Arms down for 0.28 s: released, then one arm fires again after 0.8 s.
    const down = r.end;
    r = run(det, (t) => (t < down + 0.28 ? 0 : 1), 2, down);
    expect(r.actions.map((a) => a.action)).toEqual(['one']);
    const raised = r.frames.find((f) => f.t >= down + 0.28)!.t;
    // 0.8 s after the raise; at this time offset floating point may push it one frame later.
    expect(r.actions[0].t - raised).toBeGreaterThan(0.8 - 1e-6);
    expect(r.actions[0].t - raised).toBeLessThan(0.84 + 1e-6);
  });

  it('block() mid-hold resets progress and blocks the running hold', () => {
    const det = new ArmGestureDetector();
    let r = run(det, () => 1, 0.44);
    expect(det.progress).toBeCloseTo(0.5, 9);
    det.block();
    expect([det.progress, det.holding]).toEqual([0, 0]);
    r = run(det, () => 1, 2, r.end);
    expect(r.actions).toEqual([]);
    const down = r.end;
    r = run(det, (t) => (t < down + 0.28 ? 0 : 1), 2, down);
    expect(r.actions.map((a) => a.action)).toEqual(['one']);
  });

  it('exact boundary: the first frame with t − since >= hold fires', () => {
    const det = new ArmGestureDetector();
    const fired: number[] = [];
    for (const t of [0, 0.1, 0.2, 0.3, 0.5, 0.7, 0.79, 0.799999, 0.8, 0.9]) {
      if (det.update(1, t, HOLD, FLICKER)) fired.push(t);
    }
    expect(fired).toEqual([0.8]);
  });
});
