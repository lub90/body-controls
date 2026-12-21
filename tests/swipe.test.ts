import { describe, expect, it } from 'vitest';
import { defaultBodyControlsConfig } from '../src/config/defaults';
import { SwipeDetector, type SwipeDirection } from '../src/menu/swipe';
import { PlayerTracker } from '../src/players/playerTracker';
import { makeFrame, makePose, simulate } from '../src/testing/poseFactory';
import type { DetectedPose } from '../src/pose/poseTypes';

const TORSO = 120;
const CHEST_Y = 450 - TORSO * 0.6;

/** The right wrist goes from `fromX` to `toX` (offsets from the body middle, torso lengths) at height `y` between `start` and `start + seconds`. */
function swipePose(t: number, fromX: number, toX: number, start: number, seconds: number, y = CHEST_Y): DetectedPose {
  const k = Math.min(1, Math.max(0, (t - start) / seconds));
  const x = 640 + (fromX + (toX - fromX) * k) * TORSO;
  return makePose({ x: 640, torso: TORSO, wrists: { right: { x, y } } });
}

function run(seconds: number, pose: (t: number) => DetectedPose | null): Array<{ t: number; dir: SwipeDirection }> {
  const config = defaultBodyControlsConfig();
  const detector = new SwipeDetector(() => config.swipe);
  const fired: Array<{ t: number; dir: SwipeDirection }> = [];
  simulate(seconds, (t) => {
    const dir = detector.update(pose(t), t);
    if (dir) fired.push({ t, dir });
  });
  return fired;
}

describe('swipe', () => {
  it('fires "right" once when a wrist at chest height is pulled a torso length to the right within 0.25 s', () => {
    const fired = run(2, (t) => swipePose(t, -0.5, 0.5, 0.5, 0.25));
    expect(fired.map((f) => f.dir)).toEqual(['right']);
    expect(fired[0].t).toBeGreaterThan(0.5);
    expect(fired[0].t).toBeLessThan(0.85);
  });

  it('fires "left" for the same pull to the left', () => {
    expect(run(2, (t) => swipePose(t, 0.5, -0.5, 0.5, 0.25)).map((f) => f.dir)).toEqual(['left']);
  });

  it('fires nothing for a raised arm moving sideways above the head', () => {
    expect(run(2, (t) => swipePose(t, -0.5, 0.5, 0.5, 0.25, 450 - TORSO * 2))).toEqual([]);
  });

  it('fires nothing for an arm raised out to the side (to sign in or say ready)', () => {
    // From hanging at the hip, out and up above the head within 0.3 s.
    const raise = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - 0.5) / 0.3));
      return makePose({ x: 640, torso: TORSO, wrists: { right: { x: 640 + (0.3 + 1.2 * Math.min(1, k * 2.5)) * TORSO, y: 440 - k * TORSO * 2.2 } } });
    };
    expect(run(2, raise)).toEqual([]);
    // And the arm coming down again the same way.
    expect(run(2, (t) => raise(1.6 - t))).toEqual([]);
  });

  it('fires nothing right after an arm was up, even for a sideways pull', () => {
    const fired = run(2, (t) => (t < 0.5 ? makePose({ x: 640, torso: TORSO, arm: 'right' }) : swipePose(t, -0.5, 0.5, 0.55, 0.2)));
    expect(fired).toEqual([]);
  });

  it('fires nothing for a slow drift', () => {
    expect(run(3, (t) => swipePose(t, -0.5, 0.5, 0.5, 2))).toEqual([]);
  });

  it('fires nothing for a short fast twitch', () => {
    expect(run(2, (t) => swipePose(t, 0, 0.3, 0.5, 0.06))).toEqual([]);
  });

  it('waits out its cooldown before the next swipe', () => {
    const quick = run(2, (t) => (t < 0.9 ? swipePose(t, -0.5, 0.5, 0.5, 0.2) : swipePose(t, 0.5, -0.5, 0.9, 0.2)));
    expect(quick.map((f) => f.dir)).toEqual(['right']);
    const later = run(3, (t) => (t < 1.8 ? swipePose(t, -0.5, 0.5, 0.5, 0.2) : swipePose(t, 0.5, -0.5, 1.8, 0.2)));
    expect(later.map((f) => f.dir)).toEqual(['right', 'left']);
  });

  it('does not join the movement across a frame without the player', () => {
    const fired = run(2, (t) => (t > 0.55 && t < 0.65 ? null : swipePose(t, -0.5, 0.5, 0.5, 0.25)));
    expect(fired).toEqual([]);
  });
});

describe('tracker player limit', () => {
  it('lets a second person register once the limit is raised', () => {
    const tracker = new PlayerTracker({ tracking: defaultBodyControlsConfig().tracking, maxPlayers: 1, analyzer: () => ({ update() {} }) });
    const people = (arm: 'none' | 'right') => [makePose({ x: 320, trackId: 1, arm }), makePose({ x: 960, trackId: 2, arm })];
    let t = simulate(2, (time) => tracker.update(makeFrame(time, people('right')), 'register'));
    expect(tracker.slots.length).toBe(1);
    t = simulate(1, (time) => tracker.update(makeFrame(time, people('none')), 'register'), t);
    tracker.setMaxPlayers(2);
    expect(tracker.isFull).toBe(false);
    simulate(2, (time) => tracker.update(makeFrame(time, people('right')), 'register'), t);
    expect(tracker.slots.length).toBe(2);
  });
});
