import { describe, expect, it } from 'vitest';
import { defaultBodyControlsConfig } from '../src/config/defaults';
import { KeyboardInput } from '../src/keys/keyboardInput';
import { GestureAnalyzer } from '../src/locomotion/gestureAnalyzer';
import { mergeInputs, NEUTRAL_INPUT } from '../src/locomotion/playerInput';
import { makePose, simulate, type PersonSpec } from '../src/testing/poseFactory';

/** Feeds a person over time; returns the times at which both arms counted as up. */
function ups(seconds: number, person: (t: number) => Partial<PersonSpec>): number[] {
  const g = new GestureAnalyzer(defaultBodyControlsConfig());
  const times: number[] = [];
  simulate(seconds, (t) => {
    g.update(makePose({ x: 640, ...person(t) }), t);
    if (g.read().armsUp) times.push(t);
  });
  return times;
}

describe('both arms up', () => {
  it('is held while both arms are up and ends when they come down', () => {
    const times = ups(4, (t) => ({ arm: t > 1 && t < 3 ? 'both' : 'none' }));
    expect(times[0]).toBeGreaterThan(1);
    expect(times[0]).toBeLessThan(1.2);
    expect(times.at(-1)!).toBeGreaterThan(2.9);
    expect(times.at(-1)!).toBeLessThan(3.05);
  });

  it('works the same for a small child far away', () => {
    expect(ups(4, (t) => ({ torso: 50, arm: t > 1 && t < 3 ? 'both' : 'none' })).length).toBeGreaterThan(40);
  });

  it('is not one arm, hanging arms or hands at the shoulders', () => {
    expect(ups(2, () => ({ arm: 'left' }))).toEqual([]);
    expect(ups(2, () => ({ arm: 'none' }))).toEqual([]);
    expect(ups(2, () => ({ hipY: 450, torso: 120, wrists: { left: { x: 600, y: 325 }, right: { x: 680, y: 325 } } }))).toEqual([]);
  });

  it('survives hands lost for a moment, not for long', () => {
    const hidden = (from: number, to: number) => ups(4, (t) => ({ arm: 'both', hide: t > from && t < to ? ['left_wrist', 'right_wrist'] : [] }));
    expect(hidden(1, 1.25).length).toBeGreaterThan(95);
    expect(hidden(1, 4).at(-1)!).toBeLessThan(1.6);
  });

  it('does not hit or bite on the way up', () => {
    const g = new GestureAnalyzer(defaultBodyControlsConfig());
    const actions: unknown[] = [];
    simulate(2, (t) => {
      const k = Math.min(1, Math.max(0, (t - 1) / 0.3));
      const y = 440 - k * 230;
      g.update(makePose({ x: 640, wrists: { left: { x: 577, y }, right: { x: 703, y } } }), t);
      const { action } = g.read();
      if (action) actions.push(action);
    });
    expect(actions).toEqual([]);
  });

  it('is held on the keyboard with the hit key, after the hit itself', () => {
    const k = new KeyboardInput();
    k.press('KeyE');
    expect(k.read(0)).toEqual({ drive: 0, steer: 0, jump: false, action: { kind: 'hit', direction: 'front' }, armsUp: true });
    expect(k.read(0)).toEqual({ drive: 0, steer: 0, jump: false, action: null, armsUp: true });
    k.release('KeyE');
    expect(k.read(0)).toBeNull();
  });

  it('stays out of the input otherwise, and is merged from either side', () => {
    expect('armsUp' in new GestureAnalyzer(defaultBodyControlsConfig()).read()).toBe(false);
    expect(mergeInputs({ ...NEUTRAL_INPUT, armsUp: true }, { ...NEUTRAL_INPUT }).armsUp).toBe(true);
    expect(mergeInputs(NEUTRAL_INPUT, { ...NEUTRAL_INPUT, armsUp: true }).armsUp).toBe(true);
    expect('armsUp' in mergeInputs(NEUTRAL_INPUT, { ...NEUTRAL_INPUT })).toBe(false);
  });
});
