import type { DetectionConfig } from '../camera/poseService.js';
import type { GallopConfig, JumpConfig, RunConfig, SteerConfig } from '../locomotion/gestureAnalyzer.js';
import type { ArmsUpConfig } from '../locomotion/armsUpDetector.js';
import type { DuckConfig } from '../locomotion/duckDetector.js';
import type { ActionsConfig } from '../locomotion/actionDetector.js';
import type { TrackingConfig } from '../players/playerTracker.js';
import type { SideChoiceConfig } from '../menu/sideChoice.js';
import type { SwipeConfig } from '../menu/swipe.js';

/**
 * Default settings, equal to Giddy Hop's tuned values.
 *
 * The classes read their config objects every frame, so a game passes the same objects to them and to a tuning UI
 * (e.g. lil-gui with GESTURE_TUNABLES). These constants are shared: clone them (`structuredClone`) if a game
 * changes values and must not affect other users of the defaults.
 */

/** Requested webcam size, passed to startCamera(video, width, height, …). */
export interface CameraConfig {
  width: number;
  height: number;
}

export const DEFAULT_CAMERA: CameraConfig = {
  width: 1280,
  height: 720,
};

export const DEFAULT_DETECTION: DetectionConfig = {
  /** Keypoints below this confidence are ignored. */
  minKeypointScore: 0.3,
  /** Input size for MoveNet MultiPose (multiple of 32). Larger = more accurate, slower. Needs reload. */
  multiPoseMaxDimension: 256,
};

export const DEFAULT_TRACKING: TrackingConfig = {
  /** Max distance (in image widths) over which a person stays assigned to a player. */
  maxMatchDistance: 0.18,
  /**
   * A pose with another MoveNet tracker id is only taken over this close (in image
   * widths) – MoveNet gave the same child a new id. A neighbouring child is further
   * away, so a player never jumps to another child (e.g. one who just unregistered).
   */
  idChangeMaxDistance: 0.06,
  /** How fast a player's remembered position follows the person (0..1 per frame). */
  anchorFollow: 0.3,
  /** How long an arm (or both arms) must be held up for a gesture: register, ready, back. */
  registerHoldSeconds: 0.8,
  /** During registration: a player is removed when not seen for this long. */
  dropAfterSeconds: 3,
  /** During registration: someone raising an arm keeps their progress when not detected this long. */
  candidateKeepSeconds: 0.6,
  /** Arm up/down changes shorter than this are ignored (wrist missed by the pose model). */
  armFlickerSeconds: 0.2,
};

export const DEFAULT_STEER: SteerConfig = {
  // Steering uses the sideways tilt angle of the upper body (shoulder center vs.
  // hip center). An angle is independent of body size and camera distance, so
  // kids and adults steer the same way.
  /** Tilt at which steering reaches full lock (degrees). */
  fullLeanDegrees: 26,
  /**
   * Shape of the response curve: steer = (tilt / fullLean) ^ exponent.
   * 1 = linear, 2 = small tilts count very little (6° → 5 %, 12° → 21 %, 18° → 48 %).
   */
  curveExponent: 2,
  /** Smoothing per pose frame (0 = sluggish, 1 = immediate). */
  smoothing: 0.45,
};

export const DEFAULT_GALLOP: GallopConfig = {
  // Speed is driven by the bounce cadence (cycles per second), not by how big the bounce is.
  /** Up/down movement smaller than this (torso lengths) is always treated as noise. */
  minAmplitude: 0.03,
  /** Additionally ignore wiggles smaller than this fraction of the player's own recent bounce size. */
  adaptiveHysteresis: 0.35,
  /** Number of recent half cycles whose median gives the cadence (more = steadier, slower to react). */
  halfCyclesAveraged: 6,
  /** Cadence (Hz) at which drive starts to rise. */
  cadenceMin: 0.6,
  /** Cadence (Hz) for full drive. */
  cadenceFull: 2.2,
  /** Smoothing of the vertical position against measurement noise. */
  positionSmoothing: 0.5,
  /** How fast the drive value follows the cadence (per second). Lower = steadier. */
  responsePerSecond: 1.8,
};

export const DEFAULT_JUMP: JumpConfig = {
  /** Hips and shoulders must rise this far above the standing height (torso lengths). */
  minRise: 0.35,
  /** The standing height is the lowest body position within this time window (s). */
  windowSeconds: 0.5,
  /** Number of consecutive pose frames above `minRise` needed (filters single-frame glitches). */
  confirmFrames: 2,
  cooldownSeconds: 0.8,
};

export const DEFAULT_RUN: RunConfig = {
  // Running on the spot: speed from how often the knees lift in turn. First guesses, to be tuned with recordings.
  /** One knee must be this much higher than the other (torso lengths) for a step. */
  minKneeLift: 0.15,
  /** Smoothing of the knee difference per pose frame against keypoint jitter (0 = sluggish, 1 = raw). */
  smoothing: 0.5,
  /** A knee must stay up this many pose frames in a row before it counts as a step. */
  confirmFrames: 2,
  /** Number of recent steps whose median gives the cadence. */
  stepsAveraged: 6,
  /** Cadence (Hz, full left + right cycles) at which drive starts to rise. */
  cadenceMin: 0.5,
  /** Cadence (Hz) for full drive. */
  cadenceFull: 1.6,
  /** How fast the drive value follows the cadence (per second). */
  responsePerSecond: 2.5,
};

export const DEFAULT_DUCK: DuckConfig = {
  // First guesses, to be tuned with recordings.
  /** The shoulders must sink this far below the standing height (torso lengths). */
  minDrop: 0.45,
  /** Up again once the drop is smaller than this (torso lengths). */
  releaseDrop: 0.28,
  /** Consecutive pose frames below minDrop needed. */
  confirmFrames: 2,
  /** How fast the standing height follows the player while they stand (per second). */
  followPerSecond: 1.5,
  /** Down for longer than this (s) becomes the new standing height. */
  maxSeconds: 4,
};

export const DEFAULT_ARMS_UP: ArmsUpConfig = {
  // First guesses, to be tuned with recordings.
  /** Both wrists must be at least this far above the shoulders (torso lengths; the nose is at about 0.35). */
  minRise: 0.4,
  /** Down again once a wrist is less than this far above the shoulders (torso lengths). */
  releaseRise: 0.15,
  /** Consecutive pose frames with both hands up needed. */
  confirmFrames: 2,
  /** Hands not seen for this long (s) still count as up. */
  lostSeconds: 0.5,
};

export const DEFAULT_SWIPE: SwipeConfig = {
  // First guesses, to be tuned with recordings.
  minSpeed: 2.5,
  minDistance: 0.8,
  windowSeconds: 0.35,
  cooldownSeconds: 0.5,
  minSideways: 2,
  afterRaiseSeconds: 0.4,
};

export const DEFAULT_SIDE_CHOICE: SideChoiceConfig = {
  /** As long as a dialog choice in the games (about a second, with a ring filling). */
  holdSeconds: 1,
};

export const DEFAULT_ACTIONS: ActionsConfig = {
  // One-frame actions. First guesses, to be tuned with recordings.
  bite: {
    /** The hands count as apart above this distance (shoulder widths). */
    openRatio: 0.9,
    /** The hands count as together below this distance (shoulder widths). */
    closeRatio: 0.35,
    /** From apart to together within this time (s); a slower clap is no bite. */
    windowSeconds: 0.35,
    cooldownSeconds: 0.4,
  },
  hit: {
    /** Wrist speed relative to the shoulders (torso lengths per second). */
    minSpeed: 2.3,
    /** The elbow rising plus the forearm getting short: a fist straight at the camera (torso lengths per second). */
    minThrust: 2,
    /** The speed is measured over this time (s), against keypoint jitter. */
    windowSeconds: 0.1,
    cooldownSeconds: 0.4,
  },
};

/**
 * All body-control settings in one fresh object (a deep copy of the defaults), sections as the classes read them:
 * pass `config.tracking` to the PlayerTracker, the whole object to GestureAnalyzer, the sections to a tuning UI.
 */
export function defaultBodyControlsConfig() {
  return structuredClone({
    tracking: DEFAULT_TRACKING,
    detection: DEFAULT_DETECTION,
    steer: DEFAULT_STEER,
    gallop: DEFAULT_GALLOP,
    run: DEFAULT_RUN,
    jump: DEFAULT_JUMP,
    actions: DEFAULT_ACTIONS,
    duck: DEFAULT_DUCK,
    armsUp: DEFAULT_ARMS_UP,
    swipe: DEFAULT_SWIPE,
    sideChoice: DEFAULT_SIDE_CHOICE,
  });
}

export type BodyControlsConfig = ReturnType<typeof defaultBodyControlsConfig>;
