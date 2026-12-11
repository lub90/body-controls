import { describe, expect, it } from 'vitest';
import { approach, clamp, damp, distance, lerp, midpoint } from '../src/pose/math';
import { bodyMetrics, isArmRaised, raisedArmCount, toDetectedPose, type DetectedPose, type Keypoint, type KeypointName } from '../src/pose/poseTypes';

// Characterization tests for the pose primitives and the math helpers.

const kp = (x: number, y: number): Keypoint => ({ x, y, score: 0.9 });

/** A pose built directly from keypoints (no score filtering). */
const pose = (keypoints: Partial<Record<KeypointName, Keypoint>>): DetectedPose => ({
  trackId: undefined,
  keypoints,
  center: { x: 0.5, y: 0.5 },
});

/** Shoulders at y=300, hips at y=400: torso 100, fallback limit = 300 − 0.4·100 = 260. */
const torso = {
  left_shoulder: kp(600, 300),
  right_shoulder: kp(680, 300),
  left_hip: kp(610, 400),
  right_hip: kp(670, 400),
};

describe('raisedArmCount', () => {
  it('without a nose: limit is shoulderMid.y − 0.4·torso (1 px above counts, 1 px below not)', () => {
    expect(raisedArmCount(pose({ ...torso, right_wrist: kp(700, 259) }))).toBe(1);
    expect(raisedArmCount(pose({ ...torso, right_wrist: kp(700, 261) }))).toBe(0);
    expect(raisedArmCount(pose({ ...torso, right_wrist: kp(700, 260) }))).toBe(0);
  });

  it('without a nose and without hips: 0 (no body metrics)', () => {
    expect(raisedArmCount(pose({ left_shoulder: kp(600, 300), right_wrist: kp(700, 0) }))).toBe(0);
  });

  it('with a nose: a wrist exactly at nose height is not raised, 1 px above is', () => {
    expect(raisedArmCount(pose({ ...torso, nose: kp(640, 250), left_wrist: kp(560, 250) }))).toBe(0);
    expect(raisedArmCount(pose({ ...torso, nose: kp(640, 250), left_wrist: kp(560, 249) }))).toBe(1);
  });

  it('the nose wins over the shoulder fallback (wrist above fallback limit, below nose)', () => {
    expect(raisedArmCount(pose({ ...torso, nose: kp(640, 200), left_wrist: kp(560, 230) }))).toBe(0);
  });

  it('a nose alone suffices (no torso needed)', () => {
    expect(raisedArmCount(pose({ nose: kp(640, 200), left_wrist: kp(560, 100) }))).toBe(1);
  });

  it('both wrists raised → 2; no wrists → 0', () => {
    expect(raisedArmCount(pose({ ...torso, left_wrist: kp(560, 100), right_wrist: kp(720, 100) }))).toBe(2);
    expect(raisedArmCount(pose({ ...torso, nose: kp(640, 250) }))).toBe(0);
    expect(isArmRaised(pose({ ...torso, left_wrist: kp(560, 100), right_wrist: kp(720, 100) }))).toBe(true);
    expect(isArmRaised(pose({ ...torso, left_wrist: kp(560, 300) }))).toBe(false);
  });
});

describe('toDetectedPose', () => {
  const raw = (score?: number) => ({
    id: 7,
    keypoints: [
      { name: 'left_shoulder', x: 600, y: 330, score: 0.9 },
      { name: 'right_shoulder', x: 680, y: 330, score: 0.9 },
      { name: 'left_hip', x: 610, y: 450, score: 0.9 },
      { name: 'right_hip', x: 670, y: 450, score: 0.9 },
      { name: 'nose', x: 640, y: 250, score },
    ],
  });

  it('keeps a keypoint with score == minScore, drops one below, drops a missing score', () => {
    expect(toDetectedPose(raw(0.3), 1280, 720, 0.3)!.keypoints.nose).toEqual({ x: 640, y: 250, score: 0.3 });
    expect(toDetectedPose(raw(0.29), 1280, 720, 0.3)!.keypoints.nose).toBeUndefined();
    expect(toDetectedPose(raw(undefined), 1280, 720, 0.3)!.keypoints.nose).toBeUndefined();
    // A missing score counts as 0: kept only with minScore 0.
    expect(toDetectedPose(raw(undefined), 1280, 720, 0)!.keypoints.nose).toEqual({ x: 640, y: 250, score: 0 });
  });

  it('skips unnamed keypoints', () => {
    const p = toDetectedPose({ keypoints: [{ x: 1, y: 2, score: 1 }, ...raw(0.9).keypoints] }, 1280, 720, 0.3)!;
    expect(Object.keys(p.keypoints).sort()).toEqual(['left_hip', 'left_shoulder', 'nose', 'right_hip', 'right_shoulder']);
  });

  it('normalizes the torso centre: shoulders+hips around (640, 390) in 1280×720 → (0.5, 0.5417)', () => {
    const p = toDetectedPose(raw(0.9), 1280, 720, 0.3)!;
    expect(p.center.x).toBeCloseTo(0.5, 10);
    expect(p.center.y).toBeCloseTo(390 / 720, 10);
    expect(p.center.y).toBeCloseTo(0.5417, 4);
    expect(p.trackId).toBe(7);
  });

  it('shoulders only → centre at shoulder height; hips only → centre at hip height', () => {
    const shouldersOnly = toDetectedPose({ keypoints: raw(0.9).keypoints.slice(0, 2) }, 1280, 720, 0.3)!;
    expect(shouldersOnly.center).toEqual({ x: 0.5, y: 330 / 720 });
    expect(shouldersOnly.trackId).toBeUndefined();
    const oneHip = toDetectedPose({ keypoints: [raw(0.9).keypoints[2]] }, 1280, 720, 0.3)!;
    expect(oneHip.center).toEqual({ x: 610 / 1280, y: 450 / 720 });
  });

  it('no shoulders and no hips → null', () => {
    expect(toDetectedPose({ keypoints: [{ name: 'nose', x: 640, y: 250, score: 0.9 }] }, 1280, 720, 0.3)).toBeNull();
  });

  it('mirror defaults to false; mirror=true flips x (keypoints and centre)', () => {
    const plain = toDetectedPose(raw(0.9), 1280, 720, 0.3)!;
    expect(plain.keypoints.left_shoulder!.x).toBe(600);
    const mirrored = toDetectedPose(raw(0.9), 1280, 720, 0.3, true)!;
    expect(mirrored.keypoints.left_shoulder).toEqual({ x: 680, y: 330, score: 0.9 });
    expect(mirrored.keypoints.nose!.x).toBe(640);
    const shifted = toDetectedPose({ keypoints: [{ name: 'left_hip', x: 100, y: 450, score: 1 }] }, 1280, 720, 0.3, true)!;
    expect(shifted.center.x).toBeCloseTo(1180 / 1280, 10);
  });
});

describe('bodyMetrics', () => {
  it('torso shorter than 1 px → null; exactly 1 px → metrics', () => {
    const at = (hipY: number) => pose({ left_shoulder: kp(600, 300), right_shoulder: kp(680, 300), left_hip: kp(610, hipY), right_hip: kp(670, hipY) });
    expect(bodyMetrics(at(300.9))).toBeNull();
    expect(bodyMetrics(at(301))!.torsoLength).toBe(1);
  });

  it('missing shoulders or hips → null', () => {
    expect(bodyMetrics(pose({ left_hip: kp(610, 400) }))).toBeNull();
    expect(bodyMetrics(pose({ left_shoulder: kp(600, 300) }))).toBeNull();
  });

  it('full torso: midpoints, torso length and shoulder width', () => {
    expect(bodyMetrics(pose(torso))).toEqual({
      shoulderMid: { x: 640, y: 300 },
      hipMid: { x: 640, y: 400 },
      torsoLength: 100,
      shoulderWidth: 80,
    });
  });

  it('torso length is the absolute vertical distance (hips above shoulders still work)', () => {
    const m = bodyMetrics(pose({ left_shoulder: kp(600, 400), right_shoulder: kp(680, 400), left_hip: kp(610, 300) }))!;
    expect(m.torsoLength).toBe(100);
  });

  it('one shoulder → shoulderWidth = 0.8·torso', () => {
    const m = bodyMetrics(pose({ left_shoulder: kp(600, 300), left_hip: kp(610, 400), right_hip: kp(670, 400) }))!;
    expect(m.shoulderWidth).toBeCloseTo(80, 10);
    // With one shoulder, shoulderMid is that keypoint object itself (score included).
    expect(m.shoulderMid).toEqual({ x: 600, y: 300, score: 0.9 });
  });

  it('shoulder width has a floor of 0.3·torso', () => {
    const width = (w: number) =>
      bodyMetrics(pose({ left_shoulder: kp(640 - w / 2, 300), right_shoulder: kp(640 + w / 2, 300), left_hip: kp(640, 400) }))!.shoulderWidth;
    expect(width(29)).toBeCloseTo(30, 10);
    expect(width(31)).toBeCloseTo(31, 10);
    expect(width(0)).toBeCloseTo(30, 10);
  });
});

describe('math helpers', () => {
  it('midpoint: both sides → average, one side → that point itself, none → null', () => {
    const a = { x: 1, y: 2 };
    const b = { x: 3, y: 6 };
    expect(midpoint(a, b)).toEqual({ x: 2, y: 4 });
    expect(midpoint(a, undefined)).toBe(a);
    expect(midpoint(undefined, b)).toBe(b);
    expect(midpoint(undefined, undefined)).toBeNull();
  });

  it('damp is frame-rate independent', () => {
    let fine = 0;
    for (let i = 0; i < 10; i++) fine = damp(fine, 1, 3, 0.01);
    expect(damp(0, 1, 3, 0.1)).toBeCloseTo(fine, 12);
    expect(damp(0, 1, 1, 1)).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(damp(0.4, 1, 5, 0)).toBe(0.4);
  });

  it('approach moves by at most maxDelta and never overshoots', () => {
    expect(approach(0, 1, 0.3)).toBeCloseTo(0.3, 12);
    expect(approach(0.9, 1, 0.3)).toBe(1);
    expect(approach(1, 0, 0.3)).toBeCloseTo(0.7, 12);
    expect(approach(0.1, 0, 0.3)).toBe(0);
    expect(approach(0.5, 0.5, 0.3)).toBe(0.5);
  });

  it('clamp, lerp, distance', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
    // lo > hi: hi wins.
    expect(clamp(0.5, 1, 0)).toBe(0);
    expect(lerp(2, 4, 0.25)).toBe(2.5);
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});
