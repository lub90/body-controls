import { ArmGestureDetector } from '../players/armGesture.js';
import { bodyMetrics, raisedArmCount, type DetectedPose } from '../pose/poseTypes.js';
import type { SwipeDirection } from './swipe.js';

/** Choosing one of two options shown left and right: one hand held up on that side. */
export interface SideChoiceConfig {
  /** How long the hand is held up until the choice counts (s). */
  holdSeconds: number;
}

/**
 * One hand up on the left or the right half of the body, held for `holdSeconds`, chooses that side; `progress` fills
 * a ring meanwhile. Both hands up choose nothing (that is "back"). After a choice the hands come down before the next.
 */
export class SideChoice {
  /** How far the current hold is, 0..1. */
  progress = 0;
  /** The side being held, or null. */
  side: SwipeDirection | null = null;
  private readonly arms = new ArmGestureDetector();

  constructor(private readonly config: () => SideChoiceConfig) {}

  update(pose: DetectedPose | null, t: number): SwipeDirection | null {
    const count = pose ? raisedArmCount(pose) : 0;
    const side = pose && count === 1 ? raisedSide(pose) : null;
    // A hand that moves to the other side starts over.
    if (side !== this.side && this.side !== null && side !== null) this.arms.update(0, t, this.config().holdSeconds);
    const action = this.arms.update(count, t, this.config().holdSeconds);
    this.side = side;
    this.progress = this.arms.holding === 1 ? this.arms.progress : 0;
    return action === 'one' ? side : null;
  }

  reset(): void {
    this.arms.block();
    this.progress = 0;
    this.side = null;
  }
}

/** The side of the body's middle the higher wrist is on. */
function raisedSide(pose: DetectedPose): SwipeDirection | null {
  const m = bodyMetrics(pose);
  const k = pose.keypoints;
  const wrists = [k.left_wrist, k.right_wrist].filter((w) => w !== undefined);
  if (!m || wrists.length === 0) return null;
  const high = wrists.reduce((a, b) => (b.y < a.y ? b : a));
  return high.x >= m.shoulderMid.x ? 'right' : 'left';
}
