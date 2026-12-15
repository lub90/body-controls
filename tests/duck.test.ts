import { describe, expect, it } from 'vitest';
import { mergeInputs, NEUTRAL_INPUT } from '../src/locomotion/playerInput';
import { GestureAnalyzer } from '../src/locomotion/gestureAnalyzer';
import { makePose, simulate } from '../src/testing/poseFactory';
import { defaultBodyControlsConfig } from '../src/config/defaults';

/** Feeds heights (torso lengths below standing) over time; returns the times at which the player counted as ducked. */
function ducks(seconds: number, down: (t: number) => number, torso = 120): number[] {
  const g = new GestureAnalyzer(defaultBodyControlsConfig());
  const times: number[] = [];
  simulate(seconds, (t) => {
    g.update(makePose({ x: 640, torso, hipY: 450 + down(t) * torso }), t);
    if (g.read().duck) times.push(t);
  });
  return times;
}

describe('ducking', () => {
  it('is held while the player squats and ends when they stand up', () => {
    const times = ducks(4, (t) => (t > 2 && t < 3 ? 0.7 : 0));
    expect(times[0]).toBeGreaterThan(2);
    expect(times[0]).toBeLessThan(2.3);
    expect(times.at(-1)!).toBeGreaterThan(2.8);
    expect(times.at(-1)!).toBeLessThan(3.1);
  });

  it('works the same for a small child far away', () => {
    expect(ducks(4, (t) => (t > 2 && t < 3 ? 0.7 : 0), 50).length).toBeGreaterThan(10);
  });

  it('is not set off by bouncing on the spot or by standing', () => {
    expect(ducks(6, (t) => Math.sin(t * 2 * Math.PI * 2) * 0.15)).toEqual([]);
    expect(ducks(3, () => 0)).toEqual([]);
  });

  it('takes a lasting lower position as the new standing height', () => {
    const times = ducks(12, (t) => (t > 2 ? 0.7 : 0));
    expect(times.at(-1)!).toBeLessThan(8);
  });

  it('stays out of the input when nobody ducks, and is merged from either side', () => {
    expect('duck' in new GestureAnalyzer(defaultBodyControlsConfig()).read()).toBe(false);
    expect(mergeInputs({ ...NEUTRAL_INPUT, duck: true }, { ...NEUTRAL_INPUT }).duck).toBe(true);
    expect('duck' in mergeInputs(NEUTRAL_INPUT, { ...NEUTRAL_INPUT })).toBe(false);
  });
});
