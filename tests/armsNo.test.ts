import { describe, expect, it } from 'vitest';
import { ArmGestureDetector } from '../src/players/armGesture';
import { raisedArmCount, type DetectedPose, type Keypoint, type KeypointName } from '../src/pose/poseTypes';
import { simulate } from '../src/testing/poseFactory';
import { DEFAULT_GALLOP, DEFAULT_JUMP, DEFAULT_STEER, DEFAULT_TRACKING } from '../src/config/defaults';
import { GestureAnalyzer } from '../src/locomotion/gestureAnalyzer';
import { PlayerTracker } from '../src/players/playerTracker';
import { feed } from '../src/testing/tracker';

/** A tracker whose signed-in players hold one arm 1.5 s for "one". */
function slowOneTracker() {
  const c = structuredClone({ tracking: { ...DEFAULT_TRACKING, oneArmHoldSeconds: 1.5 }, steer: DEFAULT_STEER, gallop: DEFAULT_GALLOP, jump: DEFAULT_JUMP });
  return new PlayerTracker({ tracking: c.tracking, maxPlayers: 4, analyzer: () => new GestureAnalyzer(c) });
}

// "Both arms = no" must win over "one arm = yes" when a child raises the arms one after the other, and an arm
// stretched up so high that its hand leaves the picture still counts.

const HOLD = 0.8;
const FLICKER = 0.2;

function actions(det: ArmGestureDetector, arms: (t: number) => 0 | 1 | 2, seconds: number, oneHold?: number) {
  const out: { action: string; t: number }[] = [];
  simulate(seconds, (t) => {
    const a = det.update(arms(t), t, HOLD, FLICKER, oneHold);
    if (a) out.push({ action: a, t });
  });
  return out;
}

describe('ArmGestureDetector – a longer hold for one arm', () => {
  it('without it, one arm fires at the common hold (as before)', () => {
    expect(actions(new ArmGestureDetector(), () => 1, 3)[0].t).toBeCloseTo(0.8, 9);
  });

  it('one arm fires only after its own hold', () => {
    const fired = actions(new ArmGestureDetector(), () => 1, 3, 1.5);
    expect(fired.map((a) => a.action)).toEqual(['one']);
    expect(fired[0].t).toBeGreaterThanOrEqual(1.5 - 1e-9);
    expect(fired[0].t).toBeLessThanOrEqual(1.54);
  });

  it('a second arm a second after the first still says "both", never "one"', () => {
    const fired = actions(new ArmGestureDetector(), (t) => (t < 1 ? 1 : 2), 4, 1.5);
    expect(fired.map((a) => a.action)).toEqual(['both']);
  });

  it('both arms together keep the common hold', () => {
    const fired = actions(new ArmGestureDetector(), () => 2, 3, 1.5);
    expect(fired.map((a) => a.action)).toEqual(['both']);
    expect(fired[0].t).toBeCloseTo(0.8, 9);
  });

  it('the ring fills over the one-arm hold while one arm is up', () => {
    const det = new ArmGestureDetector();
    simulate(0.75, (t) => det.update(1, t, HOLD, FLICKER, 1.5));
    expect(det.holding).toBe(1);
    expect(det.progress).toBeCloseTo(0.5, 1);
  });
});

describe('PlayerTracker – oneArmHoldSeconds for registered players', () => {
  it('a registered child raising one arm, then the other a second later, says "both"', () => {
    const tr = slowOneTracker();
    let { t } = feed(tr, 1.6, () => [{ x: 640, arm: 'right', trackId: 1 }], 'register');
    expect(tr.slots).toHaveLength(1);
    ({ t } = feed(tr, 0.3, () => [{ x: 640, trackId: 1 }], 'loading', t));
    const start = t;
    const { events } = feed(tr, 3, (time) => [{ x: 640, arm: time - start < 1 ? 'right' : 'both', trackId: 1 }], 'loading', t);
    expect(events.map((e) => e.action)).toEqual(['both']);
  });

  it('signing in with one arm keeps the common hold', () => {
    const tr = slowOneTracker();
    feed(tr, 1.0, () => [{ x: 640, arm: 'right', trackId: 1 }], 'register');
    expect(tr.slots).toHaveLength(1);
  });
});

const kp = (x: number, y: number): Keypoint => ({ x, y, score: 0.9 });
const pose = (keypoints: Partial<Record<KeypointName, Keypoint>>): DetectedPose => ({ trackId: undefined, keypoints, center: { x: 0.5, y: 0.5 } });
const body = { nose: kp(640, 250), left_shoulder: kp(600, 300), right_shoulder: kp(680, 300), left_hip: kp(610, 400), right_hip: kp(670, 400) };

describe('raisedArmCount – a hand out of the picture', () => {
  it('an arm whose wrist is not seen counts when its elbow is above the nose', () => {
    expect(raisedArmCount(pose({ ...body, left_elbow: kp(580, 200), right_wrist: kp(720, 100) }))).toBe(2);
  });

  it('an elbow below the nose without a wrist does not count', () => {
    expect(raisedArmCount(pose({ ...body, left_elbow: kp(580, 320) }))).toBe(0);
  });

  it('a seen wrist decides, whatever the elbow does', () => {
    expect(raisedArmCount(pose({ ...body, left_elbow: kp(580, 200), left_wrist: kp(560, 300) }))).toBe(0);
  });
});
