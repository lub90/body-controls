import { bodyMetrics, type DetectedPose } from '../pose/poseTypes.js';

/** Holding both arms up, as if carrying something over the head. */
export interface ArmsUpConfig {
  /** Both wrists must be at least this far above the shoulders (torso lengths). */
  minRise: number;
  /** Down again once a wrist is less than this far above the shoulders (torso lengths). */
  releaseRise: number;
  /** Consecutive pose frames with both hands above minRise needed. */
  confirmFrames: number;
  /** Hands not seen for this long (s) still count as up (motion blur, hands above the picture's edge). */
  lostSeconds: number;
}

/** Holds `up` for as long as both arms are up. */
export class ArmsUpDetector {
  up = false;
  /** How far the lower of the two hands is above the shoulders now (torso lengths); helps tuning. */
  rise = 0;
  private framesUp = 0;
  private seenAt = 0;

  constructor(private readonly config: () => ArmsUpConfig) {}

  update(pose: DetectedPose, t: number): void {
    const c = this.config();
    const m = bodyMetrics(pose);
    const wrists = [pose.keypoints.left_wrist, pose.keypoints.right_wrist].filter((w) => w !== undefined);
    const rises = m ? wrists.map((w) => (m.shoulderMid.y - w.y) / m.torsoLength) : [];
    // One hand clearly down is enough to let go; both must be seen to lift.
    if (rises.some((r) => r < c.releaseRise)) {
      this.rise = Math.min(...rises);
      this.lost();
      return;
    }
    if (rises.length < 2) {
      if (t - this.seenAt > c.lostSeconds) this.lost();
      return;
    }
    this.seenAt = t;
    this.rise = Math.min(...rises);
    this.framesUp = this.rise >= c.minRise ? this.framesUp + 1 : 0;
    if (this.framesUp >= c.confirmFrames) this.up = true;
  }

  /** The player is not seen: the arms count as down. */
  lost(): void {
    this.up = false;
    this.framesUp = 0;
  }

  reset(): void {
    this.lost();
    this.rise = 0;
    this.seenAt = 0;
  }
}
