import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CAMERA,
  DEFAULT_DETECTION,
  DEFAULT_GALLOP,
  DEFAULT_JUMP,
  DEFAULT_STEER,
  DEFAULT_TRACKING,
} from '../src/config/defaults';
import { GestureAnalyzer, type GestureConfig } from '../src/locomotion/gestureAnalyzer';
import { PlayerTracker, type TrackerOptions } from '../src/players/playerTracker';
import { EMPTY_FRAME, KEYPOINT_NAMES, SKELETON_EDGES } from '../src/pose/poseTypes';
import { makePose, type PersonSpec } from '../src/testing/poseFactory';
import { feed } from '../src/testing/tracker';
import { DEFAULTS } from './helpers/defaults';

// Characterization tests: they pin the defaults (Giddy Hop's tuned values) and the "live config"
// behaviour (a tuning UI mutates the config objects, which the tracker and the
// analysers read every frame) so a refactor cannot change them silently.

describe('defaults (body-control sections)', () => {
  it('tracking', () => {
    expect(DEFAULT_TRACKING).toEqual({
      maxMatchDistance: 0.18,
      idChangeMaxDistance: 0.06,
      anchorFollow: 0.3,
      registerHoldSeconds: 0.8,
      dropAfterSeconds: 3,
      candidateKeepSeconds: 0.6,
      armFlickerSeconds: 0.2,
    });
  });

  it('detection', () => {
    expect(DEFAULT_DETECTION).toEqual({ minKeypointScore: 0.3, multiPoseMaxDimension: 256 });
  });

  it('steer', () => {
    expect(DEFAULT_STEER).toEqual({ fullLeanDegrees: 26, curveExponent: 2, smoothing: 0.45 });
  });

  it('gallop', () => {
    expect(DEFAULT_GALLOP).toEqual({
      minAmplitude: 0.03,
      adaptiveHysteresis: 0.35,
      halfCyclesAveraged: 6,
      cadenceMin: 0.6,
      cadenceFull: 2.2,
      positionSmoothing: 0.5,
      responsePerSecond: 1.8,
    });
  });

  it('jump', () => {
    expect(DEFAULT_JUMP).toEqual({ minRise: 0.35, windowSeconds: 0.5, confirmFrames: 2, cooldownSeconds: 0.8 });
  });

  it('camera', () => {
    expect(DEFAULT_CAMERA).toEqual({ width: 1280, height: 720 });
  });

  it('exported pose constants', () => {
    expect(KEYPOINT_NAMES).toEqual([
      'nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear',
      'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow',
      'left_wrist', 'right_wrist', 'left_hip', 'right_hip',
      'left_knee', 'right_knee', 'left_ankle', 'right_ankle',
    ]);
    expect(SKELETON_EDGES).toEqual([
      ['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip'],
      ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
      ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'],
      ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
      ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'],
      ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'],
      ['nose', 'left_eye'], ['nose', 'right_eye'],
    ]);
    expect(EMPTY_FRAME).toEqual({ id: 0, time: 0, width: 1, height: 1, poses: [] });
  });
});

const ONE_ARM: PersonSpec = { x: 640, arm: 'right', trackId: 1 };

/** A person tilting their upper body sideways by `degrees`. */
const tiltedPose = (degrees: number) =>
  makePose({ x: 640, torso: 120, lean: Math.tan((degrees * Math.PI) / 180) * 120, trackId: 1 });

/** Holding one arm up registers after `registerHoldSeconds`: not yet at 1.9 s, but by 2.1 s. */
function expectRegistersAfterTwoSeconds(tr: PlayerTracker) {
  const { t } = feed(tr, 1.9, () => [ONE_ARM], 'register');
  expect(tr.slots).toHaveLength(0);
  feed(tr, 0.2, () => [ONE_ARM], 'register', t);
  expect(tr.slots).toHaveLength(1);
}

describe('live config: injected sections are read every frame (references, not copies)', () => {
  it('PlayerTracker: registerHoldSeconds changed after construction', () => {
    const c = structuredClone(DEFAULTS);
    const tr = new PlayerTracker({ tracking: c.tracking, maxPlayers: 4, analyzer: () => new GestureAnalyzer(c) });
    c.tracking.registerHoldSeconds = 2;
    expectRegistersAfterTwoSeconds(tr);
  });

  it('GestureAnalyzer: fullLeanDegrees changed after construction', () => {
    const c = structuredClone(DEFAULTS);
    const g = new GestureAnalyzer(c);
    c.steer.fullLeanDegrees = 13;
    g.update(tiltedPose(13), 0);
    // 13° is full lock now: first frame = smoothing · 1.
    expect(g.steer).toBeCloseTo(0.45, 6);
  });
});

/** Built from the shared default objects themselves, like a game that passes them to a tuning UI. */
describe('live config: built from the default objects, which a tuning UI changes', () => {
  const gesture: GestureConfig = { steer: DEFAULT_STEER, gallop: DEFAULT_GALLOP, jump: DEFAULT_JUMP };
  const options = (): TrackerOptions<GestureAnalyzer> => ({
    tracking: DEFAULT_TRACKING,
    maxPlayers: 4,
    analyzer: () => new GestureAnalyzer(gesture),
  });
  let saved: typeof DEFAULTS;
  beforeEach(() => {
    saved = structuredClone(DEFAULTS);
  });
  afterEach(() => {
    // Restore in place: the objects are shared references.
    Object.assign(DEFAULT_TRACKING, saved.tracking);
    Object.assign(DEFAULT_STEER, saved.steer);
  });

  it('tracker: DEFAULT_TRACKING.registerHoldSeconds changed after construction', () => {
    const tr = new PlayerTracker(options());
    DEFAULT_TRACKING.registerHoldSeconds = 2;
    expectRegistersAfterTwoSeconds(tr);
  });

  it('tracker: the default hold is 0.8 s', () => {
    const tr = new PlayerTracker(options());
    const { t } = feed(tr, 0.76, () => [ONE_ARM], 'register');
    expect(tr.slots).toHaveLength(0);
    feed(tr, 0.08, () => [ONE_ARM], 'register', t);
    expect(tr.slots).toHaveLength(1);
  });

  it('tracker: slot analysers read DEFAULT_STEER live', () => {
    const tr = new PlayerTracker(options());
    const { t } = feed(tr, 1.2, () => [ONE_ARM], 'register');
    expect(tr.slots).toHaveLength(1);
    DEFAULT_STEER.fullLeanDegrees = 13;
    tr.update({ id: 9999, time: t, width: 1280, height: 720, poses: [tiltedPose(13)] }, 'play');
    expect(tr.slots[0].gestures.steer).toBeCloseTo(0.45, 6);
  });

  it('analyser: DEFAULT_STEER.fullLeanDegrees changed after construction', () => {
    const g = new GestureAnalyzer(gesture);
    DEFAULT_STEER.fullLeanDegrees = 13;
    g.update(tiltedPose(13), 0);
    expect(g.steer).toBeCloseTo(0.45, 6);
  });

  it('analyser: default steer for 13° is 0.45 · 0.25 on the first frame', () => {
    const g = new GestureAnalyzer(gesture);
    g.update(tiltedPose(13), 0);
    expect(g.steer).toBeCloseTo(0.1125, 6);
  });
});
