import { describe, expect, it } from 'vitest';
import { defaultBodyControlsConfig } from '../src/config/defaults';
import { GestureAnalyzer } from '../src/locomotion/gestureAnalyzer';
import type { PlayerAction } from '../src/locomotion/playerInput';
import { dice, ease, GUARD, HANG, mix, NO_PUNCH, PUNCHES, seen, strike, type Moment } from './helpers/boxer';

// Punches as a camera sees them (arms in 3D), with keypoint jitter, hands the model misses now and then, and the pose
// rates of slow and fast computers. Until v0.5 only the hook of these was found.

const RATES = [12, 18, 25, 30];
const RUNS = 40;

function play(move: (t: number) => Moment, seconds: number, fps: number, seed: number): { t: number; action: PlayerAction }[] {
  const random = dice(seed);
  const g = new GestureAnalyzer(defaultBodyControlsConfig());
  const found: { t: number; action: PlayerAction }[] = [];
  for (let t = random() / fps; t < seconds; t += 1 / fps) {
    const lost = (['left', 'right'] as const).filter(() => random() < 0.08);
    g.update(seen(move(t), { noise: 5, random, lost }), t);
    const action = g.consumeAction();
    if (action) found.push({ t, action });
  }
  return found;
}
const runs = (move: (t: number) => Moment, seconds: number, fps: number) => Array.from({ length: RUNS }, (_, seed) => play(move, seconds, fps, seed + 1));

describe('every way of punching is a hit', () => {
  for (const [name, move] of Object.entries(PUNCHES)) {
    it.each(RATES)(`${name}, at %i poses a second`, (fps) => {
      const all = runs(move, 1.8, fps);
      const right = all.filter((found) => found.some(({ t, action }) => action.kind === 'hit' && t > 0.58 && t < 1)).length;
      // A gentle punch at a slow pose rate leaves few pictures of it.
      expect(right / RUNS).toBeGreaterThanOrEqual(fps === 12 ? 0.65 : 0.88);
      // One punch, one hit.
      expect(all.filter((found) => found.length > 1).length / RUNS).toBeLessThanOrEqual(0.15);
    });
  }

  it('says which fist it was', () => {
    expect(play(PUNCHES['straight with the left'], 1.8, 25, 1)[0].action.hand).toBe('left');
    expect(play(PUNCHES['straight at the camera from the guard'], 1.8, 25, 1)[0].action.hand).toBe('right');
  });

  it('boxing left and right in turn: every punch counts', () => {
    const at = [0.6, 1.2, 1.8, 2.4, 3.0, 3.6];
    const move = (t: number): Moment => {
      const hands = { ...GUARD };
      at.forEach((start, i) => {
        const side = i % 2 ? 'left' : 'right';
        if (t >= start && t < start + 0.6) hands[side] = strike(GUARD[side], [i % 2 ? -0.1 : 0.1, -0.05, 1.15], t, start);
      });
      return { hands };
    };
    for (const fps of [18, 25, 30]) {
      const counts = runs(move, 4.4, fps).map((found) => found.length);
      expect(counts.reduce((a, b) => a + b, 0) / RUNS).toBeGreaterThan(5.5);
      expect(Math.max(...counts)).toBeLessThanOrEqual(8);
    }
  });
});

describe('what is no punch', () => {
  for (const [name, move] of Object.entries(NO_PUNCH)) {
    it.each(RATES)(`${name}, at %i poses a second`, (fps) => {
      const hits = runs(move, 5, fps).flat().filter(({ action }) => action.kind === 'hit').length;
      // At most one by mistake in a minute.
      expect(hits / ((RUNS * 5) / 60)).toBeLessThanOrEqual(1);
    });
  }

  it('an arm raised or lowered over two and a half seconds', () => {
    // In an arc out before the body, the arm nearly stretched. (Folded tightly on the way down it still hits in 15 % of the runs.)
    const raised = (f: number): Moment => ({ hands: { ...HANG, right: mix(mix(HANG.right, [1, 0, 1.5], f), mix([1, 0, 1.5], [0.4, -1.1, 0.1], f), f) } });
    const up = (t: number) => raised(ease(t, 0.3, 2.5));
    const down = (t: number) => raised(1 - ease(t, 0.3, 2.5));
    for (const move of [up, down]) expect(runs(move, 3, 25).flat().length).toBeLessThanOrEqual(RUNS * 0.1);
  });
});
