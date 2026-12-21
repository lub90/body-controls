import { describe, expect, it } from 'vitest';
import { defaultBodyControlsConfig } from '../src/config/defaults';
import { SideChoice } from '../src/menu/sideChoice';
import type { SwipeDirection } from '../src/menu/swipe';
import { makePose, simulate } from '../src/testing/poseFactory';
import type { PersonSpec } from '../src/testing/poseFactory';

function run(seconds: number, arm: (t: number) => PersonSpec['arm']) {
  const config = defaultBodyControlsConfig();
  const choice = new SideChoice(() => config.sideChoice);
  const fired: Array<{ t: number; side: SwipeDirection }> = [];
  let progress = 0;
  simulate(seconds, (t) => {
    const side = choice.update(makePose({ x: 640, arm: arm(t) }), t);
    progress = choice.progress;
    if (side) fired.push({ t, side });
  });
  return { fired, progress, choice };
}

describe('side choice', () => {
  it('fires "right" when the right hand is held up for a second', () => {
    const { fired } = run(2, (t) => (t > 0.2 ? 'right' : 'none'));
    expect(fired.map((f) => f.side)).toEqual(['right']);
    expect(fired[0].t).toBeGreaterThan(1.1);
    expect(fired[0].t).toBeLessThan(1.35);
  });

  it('fires "left" for the left hand', () => {
    expect(run(2, (t) => (t > 0.2 ? 'left' : 'none')).fired.map((f) => f.side)).toEqual(['left']);
  });

  it('fills its ring while held and fires nothing before the second is up', () => {
    const { fired, progress, choice } = run(1, (t) => (t > 0.2 ? 'right' : 'none'));
    expect(fired).toEqual([]);
    expect(progress).toBeGreaterThan(0.6);
    expect(progress).toBeLessThan(0.9);
    expect(choice.side).toBe('right');
  });

  it('fires nothing for both hands up', () => {
    expect(run(3, () => 'both').fired).toEqual([]);
  });

  it('needs the hands down before the next choice', () => {
    expect(run(4, (t) => (t > 0.2 ? 'right' : 'none')).fired.length).toBe(1);
    expect(run(4, (t) => (t > 0.2 && t < 1.6) || t > 2 ? 'left' : 'none').fired.length).toBe(2);
  });
});
