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

/** Hit: a fist goes out, in any direction: across the picture, up, down from above, or straight at the camera. */
export interface HitConfig {
  /** Wrist speed relative to the shoulders (torso lengths per second). */
  minSpeed: number;
  /**
   * Straight at the camera the hand hardly moves in the picture: the elbow comes up and the forearm gets short. Both
   * together at least this fast (torso lengths per second) are a hit too.
   */
  minThrust: number;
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
/** Both hands snap: the slower one moves at least this share of the other's way (a hook past a resting hand is no bite). */
const BITE_SHARE = 0.25;
/** A hitting fist is at most this far below the shoulders (torso lengths): a hanging or running hand never hits. */
const FIST_BELOW_SHOULDERS = 0.45;
/** Both hands as fast as each other are running arms, unless both are up in a boxer's guard (this far below the shoulders). */
const GUARD_BELOW_SHOULDERS = 0.3;
/** "As fast": at least this fraction of the faster hand's speed. */
const OTHER_HAND_RATIO = 0.6;
/** A blow from above starts at least this far above the shoulders (torso lengths). */
const ABOVE_SHOULDERS = 0.2;
/** A thrust at the camera ends at most this far above the shoulders; higher it is an arm being raised. */
const THRUST_ABOVE_SHOULDERS = 0.4;
/** After a hit the same fist hits again only from near where it started (torso lengths), not on its way back … */
const HOME_REACH = 0.4;
/** … unless this long (s) has passed. */
const RETURN_SECONDS = 0.8;
/** A hand the model missed for longer than this (s) starts anew; shorter gaps (a fast hand is blurred) are bridged. */
const GAP_SECONDS = 0.25;

interface ArmSample {
  t: number;
  /** Relative to the middle of the shoulders, so moving the whole body (lean, jump, run) is no hit. */
  wrist: Point;
  elbow: Point | null;
  /** Length of the forearm in the picture. */
  forearm: number;
}

/** How an arm moved over the window, in torso lengths per second. */
interface ArmMove {
  speed: number;
  v: Point;
  /** The elbow rising plus the forearm getting short: a fist coming at the camera. */
  thrust: number;
  from: Point;
  to: Point;
}

type Side = 'left' | 'right';
const SIDES: readonly Side[] = ['left', 'right'];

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
  /** Where the hands were then, relative to the middle of the shoulders. */
  private open: Record<Side, number> = { left: 0, right: 0 };
  private lastBiteAt = Number.NEGATIVE_INFINITY;
  private lastHitAt = Number.NEGATIVE_INFINITY;
  private readonly arms: Record<Side, ArmSample[]> = { left: [], right: [] };
  /** The last hit of each arm, to tell the fist coming back from a new hit. */
  private readonly lastHits: Record<Side, { t: number; home: Point } | null> = { left: null, right: null };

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
    this.arms.left = [];
    this.arms.right = [];
    this.lastHits.left = this.lastHits.right = null;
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
      this.open = { left: left.x - m.shoulderMid.x, right: right.x - m.shoulderMid.x };
      return null;
    }
    if (gap >= cfg.closeRatio) return null;
    const ways = [left.x - m.shoulderMid.x - this.open.left, right.x - m.shoulderMid.x - this.open.right].map(Math.abs);
    const both = Math.min(...ways) >= BITE_SHARE * Math.max(...ways);
    const quick = both && t - this.lastOpenAt <= cfg.windowSeconds;
    this.lastOpenAt = Number.NEGATIVE_INFINITY;
    if (!quick || t - this.lastBiteAt < cfg.cooldownSeconds) return null;
    this.lastBiteAt = t;
    return { kind: 'bite', direction: 'front' };
  }

  /**
   * A hit is a fist going out: the wrist moves fast relative to the shoulders at punching height, or the arm thrusts at
   * the camera. No hit: both hands moving alike (running arms, a clap), a hand dropping, the fist coming back.
   */
  private detectHit(pose: DetectedPose, m: BodyMetrics, torso: number, t: number, cfg: HitConfig): PlayerAction | null {
    const moves = { left: this.track(pose, 'left', m, torso, t, cfg), right: this.track(pose, 'right', m, torso, t, cfg) };
    this.wristSpeed = Math.max(moves.left?.speed ?? 0, moves.right?.speed ?? 0);
    if (t - this.lastHitAt < cfg.cooldownSeconds) return null;

    let best: { side: Side; strength: number; move: ArmMove } | null = null;
    for (const side of SIDES) {
      const move = moves[side];
      if (!move || move.to.y > FIST_BELOW_SHOULDERS) continue;
      const thrust = move.to.y > -THRUST_ABOVE_SHOULDERS ? move.thrust : 0;
      const strength = Math.max(move.speed / cfg.minSpeed, thrust / cfg.minThrust);
      if (strength < 1) continue;
      if (thrust < cfg.minThrust && move.v.y > Math.abs(move.v.x) && move.from.y > -ABOVE_SHOULDERS) continue; // a hand dropping
      if (this.alike(move, moves[side === 'left' ? 'right' : 'left'])) continue;
      const last = this.lastHits[side];
      if (last && t - last.t < RETURN_SECONDS && !this.goesOut(move, last.home)) continue;
      if (!best || strength > best.strength) best = { side, strength, move };
    }
    if (!best) return null;
    const { side, move } = best;
    this.lastHitAt = t;
    this.lastHits[side] = { t, home: move.from };
    const sideways = move.speed >= cfg.minSpeed && Math.abs(move.v.x) >= Math.abs(move.v.y);
    return { kind: 'hit', direction: sideways ? (move.v.x > 0 ? 'right' : 'left') : 'front', hand: side };
  }

  /** Takes an arm's place in this frame and returns how it moved over the window; null when it is not seen (yet). */
  private track(pose: DetectedPose, side: Side, m: BodyMetrics, torso: number, t: number, cfg: HitConfig): ArmMove | null {
    const samples = this.arms[side];
    const wrist = pose.keypoints[`${side}_wrist`];
    const elbow = pose.keypoints[`${side}_elbow`];
    if (samples.length > 0 && t - samples[samples.length - 1].t > GAP_SECONDS) samples.length = 0;
    if (!wrist) return null;
    const rel = (p: Point): Point => ({ x: (p.x - m.shoulderMid.x) / torso, y: (p.y - m.shoulderMid.y) / torso });
    const now: ArmSample = { t, wrist: rel(wrist), elbow: elbow ? rel(elbow) : null, forearm: elbow ? distance(wrist, elbow) / torso : 0 };
    samples.push(now);
    while (samples.length > 2 && samples[1].t <= t - cfg.windowSeconds + 1e-6) samples.shift();
    const first = samples[0];
    const dt = t - first.t;
    // A single short step is mostly jitter.
    if (dt < cfg.windowSeconds / 2) return null;
    const v = { x: (now.wrist.x - first.wrist.x) / dt, y: (now.wrist.y - first.wrist.y) / dt };
    let thrust = 0;
    if (now.elbow && first.elbow) {
      const rising = (first.elbow.y - now.elbow.y) / dt;
      const shortening = (first.forearm - now.forearm) / dt;
      if (rising > 0 && shortening > 0) thrust = rising + shortening;
    }
    return { speed: Math.hypot(v.x, v.y), v, thrust, from: first.wrist, to: now.wrist };
  }

  /** A fist that starts near `home` and goes away from it, not one coming back to it. */
  private goesOut(move: ArmMove, home: Point): boolean {
    const from = distance(move.from, home);
    return from <= HOME_REACH && distance(move.to, home) > from;
  }

  /** Both hands move alike: mirrored (a clap, both arms thrown up) or in turn below the guard (running). */
  private alike(move: ArmMove, other: ArmMove | null): boolean {
    if (!other || other.speed < OTHER_HAND_RATIO * move.speed) return false;
    const mirrored = Math.hypot(move.v.x + other.v.x, move.v.y - other.v.y) < 0.5 * move.speed;
    const boxing = move.to.y < GUARD_BELOW_SHOULDERS && other.to.y < GUARD_BELOW_SHOULDERS;
    return mirrored || !boxing;
  }
}
