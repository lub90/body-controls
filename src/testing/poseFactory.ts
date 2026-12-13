import type { Point } from '../pose/math.js';
import { toDetectedPose, type DetectedPose, type KeypointName, type PoseFrame, type RawPose } from '../pose/poseTypes.js';

export const FRAME_W = 1280;
export const FRAME_H = 720;
/** Pose frames per second used in the simulations (realistic for MoveNet MultiPose on a laptop). */
export const POSE_FPS = 25;

export interface PersonSpec {
  /** Horizontal body center in pixels. */
  x: number;
  /** Hip height in pixels (image y, downwards). */
  hipY?: number;
  /** Shoulder–hip distance in pixels (≈ how close the child stands). */
  torso?: number;
  /** Shoulder width relative to the torso length (children ≈ 0.6, adults ≈ 0.8–1). */
  shoulderRatio?: number;
  /** Sideways shoulder shift relative to the hips in pixels (positive = leaning right). */
  lean?: number;
  /** Extra vertical shoulder offset in pixels (simulates rocking towards the camera). */
  shoulderDrop?: number;
  arm?: 'none' | 'left' | 'right' | 'both';
  /** Knee lift in pixels (positive = left knee up, negative = right knee up); the ankle on that side rises too. */
  kneeLift?: number;
  /** Wrist positions in pixels, overriding the hanging (or raised) default per side. */
  wrists?: Partial<Record<'left' | 'right', Point>>;
  /** Elbow positions in pixels; without them the pose has no elbows. */
  elbows?: Partial<Record<'left' | 'right', Point>>;
  /** Keypoints the model missed in this frame. */
  hide?: readonly KeypointName[];
  trackId?: number;
}

/** Builds a synthetic MoveNet-like pose for a child standing upright facing the camera. */
export function makePose(spec: PersonSpec): DetectedPose {
  const torso = spec.torso ?? 120;
  const hipY = spec.hipY ?? 450;
  const lean = spec.lean ?? 0;
  const shY = hipY - torso + (spec.shoulderDrop ?? 0);
  const sw = torso * (spec.shoulderRatio ?? 0.75);
  const x = spec.x;
  const wristUpY = shY - torso;
  const leftLift = Math.max(0, spec.kneeLift ?? 0);
  const rightLift = Math.max(0, -(spec.kneeLift ?? 0));
  const kp = (name: KeypointName, px: number, py: number) => ({ name, x: px, y: py, score: spec.hide?.includes(name) ? 0 : 0.9 });
  const raw: RawPose = {
    id: spec.trackId,
    keypoints: [
      kp('nose', x + lean, shY - torso * 0.35),
      kp('left_shoulder', x + lean - sw / 2, shY),
      kp('right_shoulder', x + lean + sw / 2, shY),
      kp('left_hip', x - sw * 0.35, hipY),
      kp('right_hip', x + sw * 0.35, hipY),
      kp('left_wrist', spec.wrists?.left?.x ?? x - sw * 0.7, spec.wrists?.left?.y ?? (spec.arm === 'left' || spec.arm === 'both' ? wristUpY : hipY - 10)),
      kp('right_wrist', spec.wrists?.right?.x ?? x + sw * 0.7, spec.wrists?.right?.y ?? (spec.arm === 'right' || spec.arm === 'both' ? wristUpY : hipY - 10)),
      ...(['left', 'right'] as const).flatMap((side) => {
        const elbow = spec.elbows?.[side];
        return elbow ? [kp(`${side}_elbow`, elbow.x, elbow.y)] : [];
      }),
      kp('left_knee', x - sw * 0.3, hipY + torso * 0.8 - leftLift),
      kp('right_knee', x + sw * 0.3, hipY + torso * 0.8 - rightLift),
      kp('left_ankle', x - sw * 0.3, hipY + torso * 1.6 - leftLift),
      kp('right_ankle', x + sw * 0.3, hipY + torso * 1.6 - rightLift),
    ],
  };
  const pose = toDetectedPose(raw, FRAME_W, FRAME_H, 0.3);
  if (!pose) throw new Error('synthetic pose has no torso');
  return pose;
}

let frameId = 0;
export function makeFrame(time: number, poses: DetectedPose[]): PoseFrame {
  return { id: ++frameId, time, width: FRAME_W, height: FRAME_H, poses };
}

/** Runs `fn` for every pose frame in [from, from + seconds). */
export function simulate(seconds: number, fn: (t: number, step: number) => void, from = 0): number {
  const n = Math.round(seconds * POSE_FPS);
  for (let i = 0; i < n; i++) fn(from + i / POSE_FPS, i);
  return from + n / POSE_FPS;
}
