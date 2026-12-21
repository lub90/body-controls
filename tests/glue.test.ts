import { describe, expect, it } from 'vitest';
import { defaultBodyControlsConfig } from '../src/config/defaults';
import { KeyboardInput, readPlayerInputs } from '../src/keys';
import { GestureAnalyzer } from '../src/locomotion/gestureAnalyzer';
import { PlayerTracker } from '../src/players/playerTracker';
import { makeFrame, makePose, simulate } from '../src/testing/poseFactory';

describe('defaultBodyControlsConfig', () => {
  it('has every section the classes read', () => {
    expect(Object.keys(defaultBodyControlsConfig()).sort()).toEqual(['actions', 'armsUp', 'detection', 'duck', 'gallop', 'jump', 'run', 'sideChoice', 'steer', 'swipe', 'tracking']);
  });

  it('is a fresh copy each time, so tuning one game does not change the shared defaults', () => {
    const a = defaultBodyControlsConfig();
    a.run.minKneeLift = 0.9;
    a.steer.fullLeanDegrees = 1;
    const b = defaultBodyControlsConfig();
    expect(b.run.minKneeLift).not.toBe(0.9);
    expect(b.steer.fullLeanDegrees).not.toBe(1);
  });
});

describe('readPlayerInputs', () => {
  const tracker = () => {
    const config = defaultBodyControlsConfig();
    return new PlayerTracker({ tracking: config.tracking, maxPlayers: 2, analyzer: () => new GestureAnalyzer(config) });
  };

  it('reads a keyboard player by their player number', () => {
    const t = tracker();
    t.addKeyboardPlayer();
    t.addKeyboardPlayer();
    const keys = new KeyboardInput();
    keys.press('KeyI');
    keys.press('KeyJ');
    expect(readPlayerInputs(t.slots, keys)).toEqual([
      { drive: 0, steer: 0, jump: false, action: null },
      { drive: 1, steer: -1, jump: false, action: null },
    ]);
  });

  it('reads a camera player from their body, and their keys win for steering while used', () => {
    const t = tracker();
    simulate(1.2, (time) => t.update(makeFrame(time, [makePose({ x: 640, arm: 'right', lean: 40 })]), 'register'));
    const keys = new KeyboardInput();
    expect(readPlayerInputs(t.slots, keys)[0].steer).toBeGreaterThan(0.2);
    keys.press('KeyA');
    expect(readPlayerInputs(t.slots, keys)[0].steer).toBe(-1);
  });
});
