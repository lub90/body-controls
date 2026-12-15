import { FRAME_H, FRAME_W } from '../../src/testing/poseFactory';
import { toDetectedPose, type DetectedPose, type RawPose } from '../../src/pose/poseTypes';

// A player with arms in 3D before a camera, so a punch straight at the camera looks as it does in a real picture: the
// hand hardly moves, the elbow comes up and the forearm gets short. Units are torso lengths from the middle of the
// shoulders: x to the player's right (the picture is mirrored), y down, z towards the camera.

export type Vec = [number, number, number];
export interface Arms { left: Vec; right: Vec }
export interface Moment { hands: Arms; /** Whole body moved sideways / down (torso lengths). */ dx?: number; dy?: number; lean?: number }

const UPPER = 0.6;
const FORE = 0.6;
const SHOULDER = 0.375;
const CAMERA = 4.5;

const add = (a: Vec, b: Vec, f = 1): Vec => [a[0] + b[0] * f, a[1] + b[1] * f, a[2] + b[2] * f];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vec, f: number): Vec => [a[0] * f, a[1] * f, a[2] * f];
const unit = (a: Vec) => scale(a, 1 / (Math.hypot(...a) || 1));
export const mix = (a: Vec, b: Vec, f: number): Vec => add(a, add(b, a, -1), f);
/** 0 before `from`, 1 after `from + seconds`, smooth between. */
export const ease = (t: number, from: number, seconds: number) => {
  const f = Math.min(1, Math.max(0, (t - from) / seconds));
  return f * f * (3 - 2 * f);
};

/** The elbow of an arm whose hand is at `hand`: bent downwards and a little outwards. */
function elbow(shoulder: Vec, hand: Vec, out: number): { elbow: Vec; hand: Vec } {
  const way = add(hand, shoulder, -1);
  const reach = Math.min(Math.hypot(...way), UPPER + FORE - 0.01);
  const along = unit(way);
  const a = (UPPER ** 2 - FORE ** 2 + reach ** 2) / (2 * reach);
  const bend = Math.sqrt(Math.max(0, UPPER ** 2 - a ** 2));
  const pole: Vec = [out * 0.45, 1, -0.2];
  const side = unit(add(pole, along, -dot(pole, along)));
  return { elbow: add(add(shoulder, along, a), side, bend), hand: add(shoulder, along, reach) };
}

/** A small repeatable random generator. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The pose a camera sees; `noise` in pixels, `lost` = the sides whose hand the model missed in this frame. */
export function seen(m: Moment, options: { torso?: number; noise?: number; random?: () => number; lost?: ('left' | 'right')[] } = {}): DetectedPose {
  const { torso = 120, noise = 0, random = () => 0.5, lost = [] } = options;
  const keypoints: RawPose['keypoints'][number][] = [];
  const put = (name: string, [x, y, z]: Vec, score = 0.9) => {
    const near = CAMERA / (CAMERA - z);
    const jitter = () => (random() + random() - 1) * noise;
    // Pixels as the camera gives them: not mirrored yet.
    keypoints.push({ name, score, x: FRAME_W - (FRAME_W / 2 + (x * near + (m.dx ?? 0)) * torso + jitter()), y: FRAME_H / 2 + (y * near + (m.dy ?? 0)) * torso + jitter() });
  };
  const lean = m.lean ?? 0;
  put('nose', [lean, -0.35, 0.15]);
  for (const [side, out] of [['left', -1], ['right', 1]] as const) {
    const shoulder: Vec = [out * SHOULDER + lean, 0, 0];
    const arm = elbow(shoulder, add(m.hands[side], [lean, 0, 0]), out);
    put(`${side}_shoulder`, shoulder);
    put(`${side}_elbow`, arm.elbow);
    put(`${side}_wrist`, arm.hand, lost.includes(side) ? 0.1 : 0.9);
    put(`${side}_hip`, [out * 0.26, 1, 0]);
  }
  return toDetectedPose({ keypoints } as RawPose, FRAME_W, FRAME_H, 0.3, true)!;
}

export const HANG: Arms = { left: [-0.5, 1.1, 0.1], right: [0.5, 1.1, 0.1] };
export const GUARD: Arms = { left: [-0.16, -0.1, 0.42], right: [0.16, -0.1, 0.42] };

/** Out from `from` to `to` (through `via`) and back, starting at `start`. */
export function strike(from: Vec, to: Vec, t: number, start: number, out = 0.16, back = 0.25, via?: Vec): Vec {
  const go = ease(t, start, out);
  const home = ease(t, start + out + 0.05, back);
  const f = go * (1 - home);
  // Back home straight.
  if (!via || home > 0) return mix(from, to, f);
  return mix(mix(from, via, f), mix(via, to, f), f);
}

/** Arms pumping as in running, `rate` steps per second, the hands between the waist and the chest. */
export function pumping(t: number, rate = 2.5): Arms {
  const s = Math.sin(Math.PI * rate * t);
  const hand = (out: number, p: number): Vec => [out * 0.35, 0.62 - 0.2 * p, 0.35 + 0.3 * p];
  return { left: hand(-1, s), right: hand(1, -s) };
}
export const bob = (t: number, rate = 2.5) => 0.05 * Math.abs(Math.sin(Math.PI * rate * t));

/** Every way of hitting the game must understand, as hands over time; the strike starts at 0.6 s. */
export const PUNCHES: Record<string, (t: number) => Moment> = {
  'straight at the camera from the guard': (t) => ({ hands: { ...GUARD, right: strike(GUARD.right, [0.1, -0.05, 1.15], t, 0.6) } }),
  'straight with the left': (t) => ({ hands: { ...GUARD, left: strike(GUARD.left, [-0.1, -0.05, 1.15], t, 0.6) } }),
  'straight at belly height': (t) => ({ hands: { ...GUARD, right: strike(GUARD.right, [0.15, 0.25, 1.1], t, 0.6) } }),
  'straight from the hip': (t) => ({ hands: { ...HANG, right: strike([0.42, 0.6, 0.1], [0.15, 0, 1.15], t, 0.6) } }),
  'straight from a hanging arm': (t) => ({ hands: { ...HANG, right: strike(HANG.right, [0.2, 0, 1.15], t, 0.6, 0.2) } }),
  'a gentle child’s punch': (t) => ({ hands: { ...GUARD, right: strike(GUARD.right, [0.2, 0, 1.0], t, 0.6, 0.24, 0.35) } }),
  hook: (t) => ({ hands: { ...GUARD, right: strike([0.3, 0, 0.35], [-0.25, -0.05, 0.7], t, 0.6, 0.2, 0.3, [1.1, 0, 0.5]) } }),
  'swing to the side': (t) => ({ hands: { ...HANG, right: strike([0.4, 0.4, 0.3], [1.45, 0, 0.2], t, 0.6) } }),
  uppercut: (t) => ({ hands: { ...GUARD, right: strike([0.35, 0.5, 0.3], [0.15, -0.4, 0.7], t, 0.6) } }),
  'hammer from above': (t) => ({ hands: { ...HANG, right: mix([0.35, -0.9, 0.3], [0.2, 0.2, 0.95], ease(t, 0.6, 0.18)) } }),
  'straight while running': (t) => {
    const arms = pumping(t);
    return { hands: { ...arms, right: strike(arms.right, [0.1, 0, 1.15], t, 0.6) }, dy: bob(t) };
  },
};

/** What must not count as a hit. */
export const NO_PUNCH: Record<string, (t: number) => Moment> = {
  standing: () => ({ hands: HANG }),
  'standing in the guard': () => ({ hands: GUARD }),
  running: (t) => ({ hands: pumping(t), dy: bob(t) }),
  'running fast': (t) => ({ hands: pumping(t, 3.6), dy: bob(t, 3.6) }),
  'running with hanging arms': (t) => ({ hands: HANG, dy: bob(t) }),
  leaning: (t) => ({ hands: HANG, lean: 0.45 * Math.sin(2 * Math.PI * 0.7 * t) }),
  jumping: (t) => ({ hands: HANG, dy: -0.5 * Math.max(0, Math.sin(2 * Math.PI * 0.8 * t)) }),
};
