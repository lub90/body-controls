import { bodyMetrics, type DetectedPose } from '../pose/poseTypes.js';

/** Which way a hand was pulled, in the mirrored image the players see (their own right is on the right). */
export type SwipeDirection = 'left' | 'right';

/** A swipe: a hand pulled sideways fast at chest height, e.g. to turn a carousel. */
export interface SwipeConfig {
  /** Wrist speed relative to the shoulder middle (torso lengths per second). */
  minSpeed: number;
  /** Sideways way the wrist travels (torso lengths). */
  minDistance: number;
  /** The way is measured over at most this time (s). */
  windowSeconds: number;
  /** After a swipe, no other one for this long (s). */
  cooldownSeconds: number;
  /** The sideways way must be at least this many times the way up or down (an arm raised out to the side is not a swipe). */
  minSideways: number;
  /** After a wrist was above the shoulders (an arm raised), no swipe with that hand for this long (s). */
  afterRaiseSeconds: number;
}

interface Sample {
  t: number;
  /** Wrist x minus shoulder middle x, in torso lengths. */
  dx: number;
  /** Wrist y minus shoulder middle y, in torso lengths. */
  dy: number;
}

/**
 * Turns poses into swipes. Only a wrist between the shoulder line and the hips counts, moving mostly sideways, and not
 * just after it was up: so a raised arm (sign-in, ready, back), on its way up or down, never swipes, and a swipe never
 * raises an arm above the head.
 */
export class SwipeDetector {
  private samples: Record<'left' | 'right', Sample[]> = { left: [], right: [] };
  private quietUntil = -Infinity;
  private raisedAt: Record<'left' | 'right', number> = { left: -Infinity, right: -Infinity };

  constructor(private readonly config: () => SwipeConfig) {}

  /** Feeds a pose (null = the player is not seen); returns a swipe in the frame it is made. */
  update(pose: DetectedPose | null, t: number): SwipeDirection | null {
    const m = pose ? bodyMetrics(pose) : null;
    if (!pose || !m) {
      this.reset();
      return null;
    }
    const c = this.config();
    let fired: SwipeDirection | null = null;
    for (const side of ['left', 'right'] as const) {
      const wrist = pose.keypoints[`${side}_wrist`];
      const list = this.samples[side];
      if (wrist && wrist.y < m.shoulderMid.y) this.raisedAt[side] = t;
      // A movement made during the cooldown never counts, not even its end after it.
      const quiet = t < this.quietUntil || t - this.raisedAt[side] < c.afterRaiseSeconds;
      if (!wrist || wrist.y < m.shoulderMid.y || wrist.y > m.hipMid.y || quiet) {
        list.length = 0;
        continue;
      }
      const dx = (wrist.x - m.shoulderMid.x) / m.torsoLength;
      const dy = (wrist.y - m.shoulderMid.y) / m.torsoLength;
      list.push({ t, dx, dy });
      while (list.length > 0 && t - list[0].t > c.windowSeconds) list.shift();
      if (fired) continue;
      for (const s of list) {
        const way = dx - s.dx;
        const dt = t - s.t;
        const sideways = Math.abs(way) >= c.minSideways * Math.abs(dy - s.dy);
        if (dt > 0 && sideways && Math.abs(way) >= c.minDistance && Math.abs(way) / dt >= c.minSpeed) {
          fired = way > 0 ? 'right' : 'left';
          break;
        }
      }
    }
    if (fired) {
      this.quietUntil = t + c.cooldownSeconds;
      this.samples.left.length = 0;
      this.samples.right.length = 0;
    }
    return fired;
  }

  reset(): void {
    this.samples.left.length = 0;
    this.samples.right.length = 0;
  }
}
