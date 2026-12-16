import { clamp, damp, lerp } from '../pose/math.js';
import { DEFAULT_ACTIONS, DEFAULT_ARMS_UP, DEFAULT_DUCK, DEFAULT_RUN } from '../config/defaults.js';
import { bodyMetrics, type DetectedPose } from '../pose/poseTypes.js';
import { ActionDetector, type ActionsConfig } from './actionDetector.js';
import { ArmsUpDetector, type ArmsUpConfig } from './armsUpDetector.js';
import { DuckDetector, type DuckConfig } from './duckDetector.js';
import type { PlayerAction, PlayerInput } from './playerInput.js';

/** Steering by the sideways tilt of the upper body. */
export interface SteerConfig {
  /** Tilt at which steering reaches full lock (degrees). */
  fullLeanDegrees: number;
  /** steer = (tilt / fullLean) ^ exponent. */
  curveExponent: number;
  /** Smoothing per pose frame (0 = sluggish, 1 = immediate). */
  smoothing: number;
}

/** Speed from the bounce cadence. */
export interface GallopConfig {
  /** Up/down movement smaller than this (torso lengths) is noise. */
  minAmplitude: number;
  /** Also ignore wiggles smaller than this fraction of the player's recent bounce size. */
  adaptiveHysteresis: number;
  /** Number of recent half cycles whose median gives the cadence. */
  halfCyclesAveraged: number;
  /** Cadence (Hz) at which drive starts to rise. */
  cadenceMin: number;
  /** Cadence (Hz) for full drive. */
  cadenceFull: number;
  /** Smoothing of the vertical position. */
  positionSmoothing: number;
  /** How fast drive follows the cadence (per second). */
  responsePerSecond: number;
}

/** Jumping: hips and shoulders rise above the standing height. */
export interface JumpConfig {
  /** Rise needed (torso lengths). */
  minRise: number;
  /** The standing height is the lowest position within this window (s). */
  windowSeconds: number;
  /** Consecutive pose frames above minRise needed. */
  confirmFrames: number;
  cooldownSeconds: number;
}

/** Speed from running on the spot: the knees lift in turn. */
export interface RunConfig {
  /** Height difference between the knees (torso lengths) that counts as a step. */
  minKneeLift: number;
  /** Smoothing of the knee difference per pose frame against keypoint jitter (0 = sluggish, 1 = raw). */
  smoothing: number;
  /** Consecutive pose frames a knee must stay up before it counts as a step. */
  confirmFrames: number;
  /** Number of recent steps whose median gives the cadence. */
  stepsAveraged: number;
  /** Cadence (Hz, full left + right cycles) at which drive starts to rise. */
  cadenceMin: number;
  /** Cadence (Hz) for full drive. */
  cadenceFull: number;
  /** How fast drive follows the cadence (per second). */
  responsePerSecond: number;
}

/** How a player moves forward: bouncing / hopping (Giddy Hop's horses) or running on the spot. */
export type Gait = 'hop' | 'run';

/** Read every frame, so changes (debug panel) take effect at once: pass the live objects, not copies. */
export interface GestureConfig {
  steer: SteerConfig;
  gallop: GallopConfig;
  jump: JumpConfig;
  /** Only needed for the `run` gait; missing = DEFAULT_RUN. */
  run?: RunConfig;
  /** Bite and hit; missing = DEFAULT_ACTIONS. */
  actions?: ActionsConfig;
  /** Ducking; missing = DEFAULT_DUCK. */
  duck?: DuckConfig;
  /** Holding both arms up; missing = DEFAULT_ARMS_UP. */
  armsUp?: ArmsUpConfig;
}

interface HeightSample {
  t: number;
  hip: number;
  shoulder: number;
}

/** Without a new bounce for this long, the cadence counts as zero. */
const CADENCE_TIMEOUT = 1.5;
/** A pause longer than this many typical half cycles counts as slowing down / stopping. */
const PAUSE_HALF_CYCLES = 2;
/** How fast the remembered bounce size fades when bounces get smaller (per second). */
const SWING_DECAY = 0.7;

/**
 * Height difference of the legs in pixels: right knee y − left knee y (image y points down, so positive = left knee
 * higher). Falls back to the ankles when a knee is missing; null when neither pair is detected.
 */
function kneeDifference(pose: DetectedPose): number | null {
  const k = pose.keypoints;
  if (k.left_knee && k.right_knee) return k.right_knee.y - k.left_knee.y;
  if (k.left_ankle && k.right_ankle) return k.right_ankle.y - k.left_ankle.y;
  return null;
}

const median = (values: number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Translates a player's body posture into game input:
 *  - Steer:  sideways tilt angle of the upper body, mapped through a soft curve
 *  - Speed:  gait `hop`: bounce cadence = how many up/down cycles per second (rocking or hopping);
 *            gait `run`: running on the spot = how many left + right knee lifts per second
 *  - Jump:   hips and shoulders rise clearly above the recent standing height
 *  - Duck:   the shoulders sink clearly below the standing height (held while down)
 *  - Arms up: both hands clearly above the shoulders (held while up)
 *  - Action: bite (both hands snap together in front of the chest) or hit (a fist goes out, in any direction)
 *
 * All quantities are angles, frequencies or measured in torso lengths, so they
 * do not depend on how tall a person is (child or adult) or how far from the
 * camera they stand.
 */
export class GestureAnalyzer {
  steer = 0;
  drive = 0;
  /** Current sideways tilt of the upper body in degrees (positive = right). */
  leanDegrees = 0;
  /** Cadence in cycles per second (Hz): bounces (hop) or left + right steps (run). */
  cadence = 0;
  /** Steps per second while running on the spot (two per cycle); 0 for the hop gait. */
  stepRate = 0;
  /** Steps counted since the last reset or gait change. */
  steps = 0;
  /** Current rise above the recent standing height (torso lengths). */
  rise = 0;
  /** Highest rise since the last reset (helps tuning the jump threshold). */
  peakRise = 0;
  tracked = false;
  lastSeen = Number.NEGATIVE_INFINITY;

  private torso: number | null = null;
  private lastTime: number | null = null;

  // Gallop: turning points of the vertical bounce movement.
  private smoothY: number | null = null;
  /** +1 = body moving down (image y increasing), -1 = moving up. */
  private direction: 1 | -1 = 1;
  private extremeY = 0;
  private extremeT = 0;
  /** Height of the previous turning point (to measure the swing of a half cycle). */
  private turnY = 0;
  /** Typical swing of recent half cycles in pixels (for the adaptive noise threshold). */
  private swing = 0;
  private turns: number[] = [];

  // Run: times of recent steps (each step is half a cycle) and which knee was up last.
  private stepTimes: number[] = [];
  /** +1 = left knee was up last, -1 = right knee, 0 = none yet. */
  private stepSide: -1 | 0 | 1 = 0;
  /** Smoothed knee difference in pixels; null until the legs are seen. */
  private smoothKnees: number | null = null;
  /** The side currently above the threshold and for how many frames in a row. */
  private upSide: -1 | 0 | 1 = 0;
  private upFrames = 0;
  private currentGait: Gait = 'hop';

  // Jump: recent heights and trigger state.
  private heights: HeightSample[] = [];
  private framesAbove = 0;
  private jumpArmed = true;
  private lastJumpAt = Number.NEGATIVE_INFINITY;
  private jumpPending = false;

  private readonly actions: ActionDetector;
  private readonly ducking: DuckDetector;
  private readonly lifting: ArmsUpDetector;

  constructor(private readonly cfg: GestureConfig) {
    this.actions = new ActionDetector(() => this.cfg.actions ?? DEFAULT_ACTIONS);
    this.ducking = new DuckDetector(() => this.cfg.duck ?? DEFAULT_DUCK);
    this.lifting = new ArmsUpDetector(() => this.cfg.armsUp ?? DEFAULT_ARMS_UP);
  }

  /** Distance between the wrists in shoulder widths (null = a wrist not seen); helps tuning the bite. */
  get handGap(): number | null {
    return this.actions.handGap;
  }

  /** Speed of the faster wrist relative to the shoulders (torso lengths per second); helps tuning the hit. */
  get wristSpeed(): number {
    return this.actions.wristSpeed;
  }

  /** How the player moves forward; the game sets it per player. Changing it forgets the cadence so far. */
  get gait(): Gait {
    return this.currentGait;
  }

  set gait(gait: Gait) {
    if (gait === this.currentGait) return;
    this.currentGait = gait;
    this.clearCadence();
  }

  /** Call for every new pose frame; `pose` is null when the player was not detected. */
  update(pose: DetectedPose | null, t: number): void {
    const dt = this.lastTime === null ? 0 : Math.max(0, t - this.lastTime);
    this.lastTime = t;
    const m = pose ? bodyMetrics(pose) : null;

    if (!m) {
      this.tracked = false;
      this.steer = damp(this.steer, 0, 4, dt);
      this.updateDrive(t, dt);
      this.framesAbove = 0;
      this.actions.update(null, null, 0, t);
      this.ducking.lost();
      this.lifting.lost();
      return;
    }
    this.tracked = true;
    this.lastSeen = t;
    this.torso = this.torso === null ? m.torsoLength : lerp(this.torso, m.torsoLength, 0.1);

    // Tilt angle of the upper body: horizontal shoulder offset vs. vertical torso extent.
    this.updateSteer((Math.atan2(m.shoulderMid.x - m.hipMid.x, m.torsoLength) * 180) / Math.PI);

    // Heights stay in pixels; only differences are scaled by the torso length.
    // (Dividing absolute positions by a torso length that changes while rocking
    // would make a resting hip look like it moves.)
    this.updateJump(m.hipMid.y, m.shoulderMid.y, this.torso, t);
    if (this.currentGait === 'run') this.trackSteps(kneeDifference(pose!), this.torso, t);
    else this.trackBounce((m.hipMid.y + m.shoulderMid.y) / 2, this.torso, t, dt);
    this.updateDrive(t, dt);
    this.actions.update(pose, m, this.torso, t);
    this.ducking.update(m.shoulderMid.y, this.torso, t);
    this.lifting.update(pose!, t);
  }

  /** Returns true exactly once per detected jump. */
  consumeJump(): boolean {
    const j = this.jumpPending;
    this.jumpPending = false;
    return j;
  }

  /** Returns a detected bite or hit exactly once, else null. */
  consumeAction(): PlayerAction | null {
    return this.actions.consume();
  }

  /** Current input (consumes a pending jump and action). */
  read(): PlayerInput {
    return { drive: this.drive, steer: this.steer, jump: this.consumeJump(), action: this.consumeAction(), ...(this.ducking.ducked && { duck: true }), ...(this.lifting.up && { armsUp: true }) };
  }

  reset(): void {
    this.steer = 0;
    this.drive = 0;
    this.rise = 0;
    this.peakRise = 0;
    this.clearCadence();
    this.heights = [];
    this.framesAbove = 0;
    this.jumpArmed = true;
    this.jumpPending = false;
    this.lastJumpAt = Number.NEGATIVE_INFINITY;
    this.actions.reset();
    this.ducking.reset();
    this.lifting.reset();
  }

  /** Forgets bounces and steps (drive itself fades out smoothly). */
  private clearCadence(): void {
    this.cadence = 0;
    this.stepRate = 0;
    this.steps = 0;
    this.smoothY = null;
    this.swing = 0;
    this.turns = [];
    this.stepTimes = [];
    this.stepSide = 0;
    this.smoothKnees = null;
    this.upSide = 0;
    this.upFrames = 0;
  }

  /**
   * Running on the spot: a step is when one knee is clearly higher than the other, and the knees must alternate,
   * so a knee held up or jitter around one level counts once. Each step is half a cycle. Against keypoint jitter the
   * difference is smoothed and a knee must stay up for a few frames: a child standing still does not walk.
   * `difference` is (right knee y − left knee y) in pixels, positive = left knee up; null = legs not detected.
   */
  private trackSteps(difference: number | null, torso: number, t: number): void {
    if (difference === null) return;
    const run = this.runConfig();
    this.smoothKnees = this.smoothKnees === null ? difference : lerp(this.smoothKnees, difference, run.smoothing);
    const lift = run.minKneeLift * torso;
    const side = this.smoothKnees > lift ? 1 : this.smoothKnees < -lift ? -1 : 0;
    this.upFrames = side !== 0 && side === this.upSide ? this.upFrames + 1 : 1;
    this.upSide = side;
    if (side === 0 || side === this.stepSide || this.upFrames < run.confirmFrames) return;
    this.stepSide = side;
    this.steps++;
    this.stepTimes.push(t);
    if (this.stepTimes.length > this.runConfig().stepsAveraged + 1) this.stepTimes.shift();
  }

  private runConfig(): RunConfig {
    return this.cfg.run ?? DEFAULT_RUN;
  }

  /** Soft response curve: small tilts count very little, then steering rises smoothly. */
  private updateSteer(degrees: number): void {
    const { fullLeanDegrees, curveExponent, smoothing } = this.cfg.steer;
    this.leanDegrees = degrees;
    const x = Math.min(1, Math.abs(degrees) / Math.max(1, fullLeanDegrees));
    const target = Math.sign(degrees) * Math.pow(x, curveExponent);
    this.steer = lerp(this.steer, target, smoothing);
  }

  /**
   * Detects turning points of the vertical movement with hysteresis. Every
   * turning point is half a bounce cycle. The noise threshold adapts to the
   * player's own bounce size, so jitter cannot create extra turning points.
   */
  private trackBounce(y: number, torso: number, t: number, dt: number): void {
    const g = this.cfg.gallop;
    if (this.smoothY === null) {
      this.smoothY = y;
      this.extremeY = y;
      this.extremeT = t;
      this.turnY = y;
      return;
    }
    this.smoothY = lerp(this.smoothY, y, g.positionSmoothing);
    this.swing *= Math.exp(-SWING_DECAY * dt);
    const v = this.smoothY;
    const h = Math.max(g.minAmplitude * torso, g.adaptiveHysteresis * this.swing);
    const reversed = this.direction === 1 ? v < this.extremeY - h : v > this.extremeY + h;
    if (reversed) {
      this.swing = lerp(this.swing, Math.abs(this.extremeY - this.turnY), 0.5);
      this.turnY = this.extremeY;
      this.turns.push(this.extremeT);
      if (this.turns.length > g.halfCyclesAveraged + 1) this.turns.shift();
      this.direction = this.direction === 1 ? -1 : 1;
      this.extremeY = v;
      this.extremeT = t;
    } else if (this.direction === 1 ? v > this.extremeY : v < this.extremeY) {
      this.extremeY = v;
      this.extremeT = t;
    }
  }

  /**
   * Cadence → drive. The cadence is the median of the recent half cycles, so a
   * single missed or extra turning point does not change the speed. Only a clear
   * pause (much longer than a typical half cycle) lets the cadence fade out.
   */
  private updateDrive(t: number, dt: number): void {
    const running = this.currentGait === 'run';
    const g = running ? this.runConfig() : this.cfg.gallop;
    const turns = running ? this.stepTimes : this.turns;
    const last = turns[turns.length - 1];
    let cadence = 0;
    if (turns.length >= 2 && t - last < CADENCE_TIMEOUT) {
      const halves = turns.slice(1).map((turn, i) => turn - turns[i]);
      const typicalHalf = Math.max(median(halves), 0.05);
      cadence = 0.5 / typicalHalf;
      // Continuous fade-out once the pause is clearly longer than usual.
      const pauseLimit = PAUSE_HALF_CYCLES * typicalHalf;
      const elapsed = t - last;
      if (elapsed > pauseLimit) cadence *= pauseLimit / elapsed;
    }
    if (turns.length > 0 && t - last >= CADENCE_TIMEOUT) {
      if (running) this.stepTimes = [];
      else this.turns = [];
    }
    this.cadence = cadence;
    this.stepRate = running ? cadence * 2 : 0;
    const target = clamp((cadence - g.cadenceMin) / (g.cadenceFull - g.cadenceMin), 0, 1);
    this.drive = damp(this.drive, target, g.responsePerSecond, dt);
  }

  /**
   * A jump is a clear rise of hips AND shoulders above the standing height of
   * the last moments, confirmed over several frames. After a jump the player
   * has to land before the next one counts.
   */
  private updateJump(hip: number, shoulder: number, torso: number, t: number): void {
    const j = this.cfg.jump;
    this.heights.push({ t, hip, shoulder });
    while (this.heights.length > 0 && this.heights[0].t < t - j.windowSeconds) this.heights.shift();

    // Image y points down: the standing (lowest) position has the largest y.
    let groundHip = hip;
    let groundShoulder = shoulder;
    for (const s of this.heights) {
      groundHip = Math.max(groundHip, s.hip);
      groundShoulder = Math.max(groundShoulder, s.shoulder);
    }
    this.rise = Math.min(groundHip - hip, groundShoulder - shoulder) / torso;
    this.peakRise = Math.max(this.peakRise, this.rise);

    if (this.rise >= j.minRise) this.framesAbove++;
    else this.framesAbove = 0;
    if (!this.jumpArmed && this.rise < j.minRise * 0.3) this.jumpArmed = true;

    if (this.jumpArmed && this.framesAbove >= j.confirmFrames && t - this.lastJumpAt >= j.cooldownSeconds) {
      this.jumpPending = true;
      this.jumpArmed = false;
      this.lastJumpAt = t;
    }
  }
}
