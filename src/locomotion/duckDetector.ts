import { lerp } from '../pose/math.js';

/** Ducking: the shoulders sink clearly below the standing height (a squat or a deep bow). */
export interface DuckConfig {
  /** Drop of the shoulders needed (torso lengths). */
  minDrop: number;
  /** Up again once the drop is smaller than this (torso lengths). */
  releaseDrop: number;
  /** Consecutive pose frames below minDrop needed. */
  confirmFrames: number;
  /** How fast the standing height follows the player (per second) while they stand. */
  followPerSecond: number;
  /** Down for longer than this (s) becomes the new standing height (the player stepped back or sat down). */
  maxSeconds: number;
}

/** Holds `ducked` for as long as the player is down. Heights are image pixels, y pointing down. */
export class DuckDetector {
  ducked = false;
  /** Current drop below the standing height (torso lengths); helps tuning. */
  drop = 0;
  private standing: number | null = null;
  private lastTime = 0;
  private framesBelow = 0;
  private downSince = 0;

  constructor(private readonly config: () => DuckConfig) {}

  update(shoulderY: number, torso: number, t: number): void {
    const c = this.config();
    if (this.standing === null) this.standing = shoulderY;
    const dt = Math.max(0, t - this.lastTime);
    this.lastTime = t;
    this.drop = (shoulderY - this.standing) / torso;
    this.framesBelow = this.drop >= c.minDrop ? this.framesBelow + 1 : 0;
    if (!this.ducked && this.framesBelow >= c.confirmFrames) {
      this.ducked = true;
      this.downSince = t;
    } else if (this.ducked && this.drop < c.releaseDrop) this.ducked = false;
    if (this.ducked && t - this.downSince > c.maxSeconds) {
      this.standing = shoulderY;
      this.ducked = false;
    }
    // On the way down the standing height must not follow.
    if (!this.ducked && this.drop < c.releaseDrop) this.standing = lerp(this.standing, shoulderY, Math.min(1, c.followPerSecond * dt));
  }

  /** The player is not seen: not ducking, the standing height is kept. */
  lost(): void {
    this.ducked = false;
    this.framesBelow = 0;
  }

  reset(): void {
    this.lost();
    this.standing = null;
    this.drop = 0;
  }
}
