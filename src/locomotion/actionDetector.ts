import { distance, type Point } from '../pose/math.js';
import type { BodyMetrics, DetectedPose, Keypoint } from '../pose/poseTypes.js';
import type { PlayerAction } from './playerInput.js';

/** Bite: both hands snap together in front of the chest. Distances in shoulder widths. */
export interface BiteConfig {
  /** The hands count as apart above this distance. */
  openRatio: number;
  /** The hands count as together below this distance. */
  closeRatio: number;
  /** From apart to together within this time (s); slower is a clap, not a bite. */
  windowSeconds: number;
  cooldownSeconds: number;
}

/** Hit: one wrist moves fast with the arm nearly straight. */
export interface HitConfig {
  /** Wrist speed relative to the shoulders (torso lengths per second). */
  minSpeed: number;
  /** Smallest angle at the elbow (degrees, 180 = straight). */
  minElbowAngle: number;
  /** The speed is measured over this time (s), against keypoint jitter. */
  windowSeconds: number;
  cooldownSeconds: number;
}

export interface ActionsConfig {
  bite: BiteConfig;
  hit: HitConfig;
}

/** Wrists at chest height: from this far above the shoulders (torso lengths) … */
const CHEST_ABOVE_SHOULDERS = 0.5;
/** … to this far below them. */
const CHEST_BELOW_SHOULDERS = 0.6;
/** "In front of the torso": the middle between the hands at most this far from the body's middle (shoulder widths). */
const CHEST_SIDEWAYS = 0.5;
/** A hitting wrist is above the belly: at least this far above the hips (torso lengths). A hanging hand never hits. */
const HIT_ABOVE_HIPS = 0.5;
/** Without a detected elbow, an arm reaching this far from the shoulder (torso lengths) counts as straight. */
const STRAIGHT_REACH = 0.85;
/** "One wrist moves": the other wrist must be slower than this fraction (both hands together = clap or bite). */
const OTHER_HAND_RATIO = 0.6;

interface WristSample {
  t: number;
  /** Position relative to the middle of the shoulders, so moving the whole body (lean, jump, run) is no hit. */
  rel: Point;
}

type Side = 'left' | 'right';
const SIDES: readonly Side[] = ['left', 'right'];

/** Angle at the elbow between upper arm and forearm in degrees (180 = straight). */
function elbowAngle(shoulder: Point, elbow: Point, wrist: Point): number {
  const ax = shoulder.x - elbow.x;
  const ay = shoulder.y - elbow.y;
  const bx = wrist.x - elbow.x;
  const by = wrist.y - elbow.y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < 1e-6 || lb < 1e-6) return 180;
  const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Detects the one-frame actions bite and hit from the hands. Sizes are shoulder widths or torso lengths, so a small
 * child far away and an adult up close are the same. The settings are read every frame (live config).
 */
export class ActionDetector {
  /** Distance between the wrists in shoulder widths; null when a wrist is not detected. */
  handGap: number | null = null;
  /** Speed of the faster wrist relative to the shoulders (torso lengths per second). */
  wristSpeed = 0;

  private pending: PlayerAction | null = null;
  private lastOpenAt = Number.NEGATIVE_INFINITY;
  private lastBiteAt = Number.NEGATIVE_INFINITY;
  private lastHitAt = Number.NEGATIVE_INFINITY;
  private readonly wrists: Record<Side, WristSample[]> = { left: [], right: [] };

  constructor(private readonly config: () => ActionsConfig) {}

  /** Call for every pose frame with the pose's metrics and the (smoothed) torso length; `pose` null = not seen. */
  update(pose: DetectedPose | null, m: BodyMetrics | null, torso: number, t: number): void {
    if (!pose || !m) {
      this.reset();
      return;
    }
    const cfg = this.config();
    const k = pose.keypoints;
    const bite = this.detectBite(k.left_wrist, k.right_wrist, m, torso, t, cfg.bite);
    const hit = this.detectHit(pose, m, torso, t, cfg.hit);
    if (bite) this.pending = bite;
    else if (hit) this.pending = hit;
  }

  /** The action of this frame, delivered once. */
  consume(): PlayerAction | null {
    const a = this.pending;
    this.pending = null;
    return a;
  }

  reset(): void {
    this.pending = null;
    this.lastOpenAt = Number.NEGATIVE_INFINITY;
    this.wrists.left = [];
    this.wrists.right = [];
    this.handGap = null;
    this.wristSpeed = 0;
  }

  /**
   * A bite is both wrists at chest height in front of the torso going from apart to together within the window.
   * Reaching "together" uses up the "apart" moment, so holding the hands together bites once.
   */
  private detectBite(
    left: Keypoint | undefined,
    right: Keypoint | undefined,
    m: BodyMetrics,
    torso: number,
    t: number,
    cfg: BiteConfig,
  ): PlayerAction | null {
    if (!left || !right) {
      this.handGap = null;
      return null;
    }
    const gap = distance(left, right) / m.shoulderWidth;
    this.handGap = gap;
    const top = m.shoulderMid.y - CHEST_ABOVE_SHOULDERS * torso;
    const bottom = m.shoulderMid.y + CHEST_BELOW_SHOULDERS * torso;
    const atChest =
      left.y >= top && left.y <= bottom && right.y >= top && right.y <= bottom &&
      Math.abs((left.x + right.x) / 2 - m.shoulderMid.x) <= CHEST_SIDEWAYS * m.shoulderWidth;
    if (!atChest) return null;
    if (gap > cfg.openRatio) {
      this.lastOpenAt = t;
      return null;
    }
    if (gap >= cfg.closeRatio) return null;
    const quick = t - this.lastOpenAt <= cfg.windowSeconds;
    this.lastOpenAt = Number.NEGATIVE_INFINITY;
    if (!quick || t - this.lastBiteAt < cfg.cooldownSeconds) return null;
    this.lastBiteAt = t;
    return { kind: 'bite', direction: 'front' };
  }

  /**
   * A hit is one wrist moving fast relative to the shoulders, above the belly, with the arm nearly straight, while the
   * other hand moves much slower. Sideways movement hits left or right, upwards to the front; moving down is no hit
   * (an arm dropping back).
   */
  private detectHit(pose: DetectedPose, m: BodyMetrics, torso: number, t: number, cfg: HitConfig): PlayerAction | null {
    const speeds: Record<Side, { speed: number; v: Point } | null> = { left: null, right: null };
    for (const side of SIDES) {
      const wrist = pose.keypoints[`${side}_wrist`];
      const samples = this.wrists[side];
      if (!wrist) {
        samples.length = 0;
        continue;
      }
      samples.push({ t, rel: { x: wrist.x - m.shoulderMid.x, y: wrist.y - m.shoulderMid.y } });
      while (samples.length > 1 && samples[1].t <= t - cfg.windowSeconds - 1e-6) samples.shift();
      const first = samples[0];
      const dt = t - first.t;
      if (dt <= 0) continue;
      const v = { x: (samples[samples.length - 1].rel.x - first.rel.x) / dt, y: (samples[samples.length - 1].rel.y - first.rel.y) / dt };
      speeds[side] = { speed: Math.hypot(v.x, v.y) / torso, v };
    }
    this.wristSpeed = Math.max(speeds.left?.speed ?? 0, speeds.right?.speed ?? 0);
    if (t - this.lastHitAt < cfg.cooldownSeconds) return null;

    let best: { side: Side; speed: number; v: Point } | null = null;
    for (const side of SIDES) {
      const s = speeds[side];
      if (!s || s.speed < cfg.minSpeed) continue;
      const other = speeds[side === 'left' ? 'right' : 'left'];
      if (other && other.speed >= OTHER_HAND_RATIO * s.speed) continue;
      if (s.v.y > Math.abs(s.v.x)) continue; // moving down
      if (!this.armReady(pose, side, m, torso, cfg)) continue;
      if (!best || s.speed > best.speed) best = { side, ...s };
    }
    if (!best) return null;
    this.lastHitAt = t;
    const sideways = Math.abs(best.v.x) >= -best.v.y;
    return { kind: 'hit', direction: sideways ? (best.v.x > 0 ? 'right' : 'left') : 'front' };
  }

  /** The wrist is above the belly and the arm nearly straight (elbow angle, or the reach when the elbow is missed). */
  private armReady(pose: DetectedPose, side: Side, m: BodyMetrics, torso: number, cfg: HitConfig): boolean {
    const k = pose.keypoints;
    const wrist = k[`${side}_wrist`];
    const shoulder = k[`${side}_shoulder`];
    const elbow = k[`${side}_elbow`];
    if (!wrist || !shoulder) return false;
    if (wrist.y > m.hipMid.y - HIT_ABOVE_HIPS * torso) return false;
    if (elbow) return elbowAngle(shoulder, elbow, wrist) >= cfg.minElbowAngle;
    return distance(shoulder, wrist) >= STRAIGHT_REACH * torso;
  }
}
