import { describe, expect, it } from 'vitest';
import { DEFAULT_ACTIONS, defaultBodyControlsConfig } from '../src/config/defaults';
import { KEY_BINDINGS, KeyboardInput } from '../src/keys/keyboardInput';
import { GestureAnalyzer } from '../src/locomotion/gestureAnalyzer';
import { mergeInputs, NEUTRAL_INPUT, type PlayerAction } from '../src/locomotion/playerInput';
import type { Point } from '../src/pose/math';
import { makePose, simulate, type PersonSpec } from '../src/testing/poseFactory';
import { DEFAULTS } from './helpers/defaults';

// The standing person of the pose factory: body center x 640, torso 120 px, hips at y 450, shoulders at y 330,
// shoulder width 90 px (shoulders at x 595 and 685). Image y points down; x is mirrored (the player's right = right).
const X = 640;
const SHOULDER_Y = 330;
const LEFT_SHOULDER: Point = { x: 595, y: SHOULDER_Y };
const RIGHT_SHOULDER: Point = { x: 685, y: SHOULDER_Y };

const lerpPoint = (a: Point, b: Point, f: number): Point => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
/** The elbow halfway between shoulder and wrist: a straight arm. */
const straight = (shoulder: Point, wrist: Point): Point => lerpPoint(shoulder, wrist, 0.5);
const ease = (t: number, from: number, seconds: number) => Math.min(1, Math.max(0, (t - from) / seconds));

/** Feeds a person whose spec changes over time and records every action with its time. */
function run(seconds: number, spec: (t: number) => PersonSpec | null, g = new GestureAnalyzer(defaultBodyControlsConfig())) {
  const actions: { t: number; action: PlayerAction }[] = [];
  simulate(seconds, (t) => {
    const s = spec(t);
    g.update(s ? makePose(s) : null, t);
    const action = g.read().action;
    if (action) actions.push({ t, action });
  });
  return { g, actions };
}

/** Both hands at chest height in front of the body, `gap` px apart. */
const handsAt = (gap: number, y = 360): PersonSpec => ({
  x: X,
  wrists: { left: { x: X - gap / 2, y }, right: { x: X + gap / 2, y } },
});

/** Hands snap from `from` px apart to `to` px apart within `seconds`, starting at `start`. */
const snap = (from: number, to: number, seconds: number, start = 0.4) => (t: number) =>
  handsAt(from + (to - from) * ease(t, start, seconds));

/** One straight arm swinging from `a` to `b` within `seconds`, starting at `start`; the other hand hangs down. */
const swing = (side: 'left' | 'right', a: Point, b: Point, seconds: number, start = 0.4) => (t: number): PersonSpec => {
  const wrist = lerpPoint(a, b, ease(t, start, seconds));
  const shoulder = side === 'left' ? LEFT_SHOULDER : RIGHT_SHOULDER;
  return { x: X, wrists: { [side]: wrist }, elbows: { [side]: straight(shoulder, wrist) } };
};

const hookRight = swing('right', { x: 700, y: 390 }, { x: 830, y: 335 }, 0.12);
const hookLeft = swing('left', { x: 580, y: 390 }, { x: 450, y: 335 }, 0.12);

describe('bite: both hands snap together in front of the chest', () => {
  it('a quick snap from apart to together is one bite', () => {
    const { actions } = run(1.5, snap(130, 16, 0.2));
    expect(actions.map((a) => a.action)).toEqual([{ kind: 'bite', direction: 'front' }]);
    expect(actions[0].t).toBeGreaterThan(0.5);
    expect(actions[0].t).toBeLessThan(0.7);
  });

  it('a slow clap is not a bite', () => {
    expect(run(2.5, snap(130, 16, 1.0)).actions).toEqual([]);
  });

  it('hands that only come halfway together are not a bite', () => {
    expect(run(1.5, snap(130, 60, 0.15)).actions).toEqual([]);
  });

  it('hands snapping together at the hips are not a bite', () => {
    expect(run(1.5, (t) => handsAt(130 + (16 - 130) * ease(t, 0.4, 0.2), 440)).actions).toEqual([]);
  });

  it('works the same for a small child far away', () => {
    const small = (t: number): PersonSpec => {
      const gap = 75 - 66 * ease(t, 0.4, 0.2);
      return { x: X, torso: 70, wrists: { left: { x: X - gap / 2, y: 397 }, right: { x: X + gap / 2, y: 397 } } };
    };
    expect(run(1.5, small).actions.map((a) => a.action.kind)).toEqual(['bite']);
  });

  it('a second bite needs the hands apart again and the cooldown over', () => {
    // Snap, open again, snap again quickly: 0.3 s apart is within the cooldown, 0.8 s apart is not.
    const twice = (gapSeconds: number) => (t: number) => {
      const second = 0.4 + gapSeconds;
      const open = ease(t, 0.62, 0.05); // hands open fast right after the first snap
      if (t < second) return handsAt(130 + (16 - 130) * (ease(t, 0.4, 0.2) - open));
      return handsAt(130 + (16 - 130) * ease(t, second, 0.2));
    };
    expect(run(2, twice(0.3)).actions).toHaveLength(1);
    expect(run(2, twice(0.8)).actions).toHaveLength(2);
  });

  it('holding the hands together does not bite again', () => {
    expect(run(3, snap(130, 16, 0.2)).actions).toHaveLength(1);
  });
});

describe('hit: a fist goes out', () => {
  it('a hook to the right is a hit to the right', () => {
    expect(run(1.2, hookRight).actions.map((a) => a.action)).toEqual([{ kind: 'hit', direction: 'right', hand: 'right' }]);
  });

  it('a hook to the left is a hit to the left', () => {
    expect(run(1.2, hookLeft).actions.map((a) => a.action)).toEqual([{ kind: 'hit', direction: 'left', hand: 'left' }]);
  });

  it('an upward punch is a hit to the front', () => {
    const up = swing('right', { x: 705, y: 400 }, { x: 705, y: 200 }, 0.15);
    expect(run(1.2, up).actions.map((a) => a.action)).toEqual([{ kind: 'hit', direction: 'front', hand: 'right' }]);
  });

  it('a slow arm movement is not a hit', () => {
    expect(run(2.5, swing('right', { x: 700, y: 390 }, { x: 830, y: 335 }, 1.2)).actions).toEqual([]);
  });

  it('a fast movement with a bent arm is a hit too', () => {
    const bent = (t: number): PersonSpec => {
      const wrist = lerpPoint({ x: 700, y: 390 }, { x: 790, y: 335 }, ease(t, 0.4, 0.12));
      // Elbow far out and down: about a right angle at the elbow.
      return { x: X, wrists: { right: wrist }, elbows: { right: { x: 760, y: 420 } } };
    };
    expect(run(1.2, bent).actions.map((a) => a.action.kind)).toEqual(['hit']);
  });

  it('a quick lean with the hands hanging down is not a hit', () => {
    const lean = (t: number): PersonSpec => {
      const shift = 50 * ease(t, 0.4, 0.12);
      const left = { x: X - 63 + shift * 0.6, y: 440 };
      const right = { x: X + 63 + shift * 0.6, y: 440 };
      return {
        x: X,
        lean: shift,
        wrists: { left, right },
        elbows: { left: straight({ x: 595 + shift, y: SHOULDER_Y }, left), right: straight({ x: 685 + shift, y: SHOULDER_Y }, right) },
      };
    };
    const { g, actions } = run(1.2, lean);
    expect(actions).toEqual([]);
    expect(g.steer).toBeGreaterThan(0.2);
  });

  it('the swing back does not hit again within the cooldown', () => {
    const outAndBack = (t: number) => (t < 0.6 ? hookRight(t) : swing('right', { x: 830, y: 335 }, { x: 700, y: 390 }, 0.12, 0.6)(t));
    expect(run(1.5, outAndBack).actions).toHaveLength(1);
  });

  it('two hooks further apart than the cooldown are two hits', () => {
    // Out fast, back slowly (1 s, below the speed threshold), out fast again.
    const back = swing('right', { x: 830, y: 335 }, { x: 700, y: 390 }, 1.0, 0.7);
    const again = swing('right', { x: 700, y: 390 }, { x: 830, y: 335 }, 0.12, 1.8);
    const twice = (t: number) => (t < 0.7 ? hookRight(t) : t < 1.8 ? back(t) : again(t));
    expect(run(2.5, twice).actions.map((a) => a.action.direction)).toEqual(['right', 'right']);
  });

  it('a whole body moving (a jump) with straight arms is not a hit', () => {
    const jump = (t: number): PersonSpec => {
      const rise = 60 * Math.sin(Math.PI * ease(t, 0.4, 0.3));
      const hipY = 450 - rise;
      const left = { x: 540, y: hipY - 125 };
      const right = { x: 740, y: hipY - 125 };
      return {
        x: X,
        hipY,
        wrists: { left, right },
        elbows: { left: straight({ x: 595, y: hipY - 120 }, left), right: straight({ x: 685, y: hipY - 120 }, right) },
      };
    };
    expect(run(1.2, jump).actions).toEqual([]);
  });
});

describe('actions: reading, settings and the player leaving', () => {
  it('an action is delivered for exactly one read', () => {
    const g = new GestureAnalyzer(defaultBodyControlsConfig());
    let seen = 0;
    simulate(1.2, (t) => {
      g.update(makePose(hookRight(t)), t);
      if (g.consumeAction()) seen++;
    });
    expect(seen).toBe(1);
    expect(g.read().action).toBeNull();
  });

  it('reads the thresholds live from config.actions', () => {
    const config = defaultBodyControlsConfig();
    const g = new GestureAnalyzer(config);
    config.actions.hit.minSpeed = 20;
    expect(run(1.2, hookRight, g).actions).toEqual([]);
  });

  it('a config without an actions section uses the defaults', () => {
    const g = new GestureAnalyzer(structuredClone(DEFAULTS));
    expect(run(1.2, hookRight, g).actions).toHaveLength(1);
  });

  it('defaults: bite and hit with a 0.4 s cooldown', () => {
    expect(DEFAULT_ACTIONS.bite.cooldownSeconds).toBe(0.4);
    expect(DEFAULT_ACTIONS.hit.cooldownSeconds).toBe(0.4);
    expect(DEFAULT_ACTIONS.bite.openRatio).toBe(0.9);
    expect(DEFAULT_ACTIONS.bite.closeRatio).toBe(0.35);
    expect(DEFAULT_ACTIONS.bite.windowSeconds).toBe(0.35);
    expect(DEFAULT_ACTIONS.hit.minSpeed).toBe(2.3);
    expect(DEFAULT_ACTIONS.hit.minThrust).toBe(2);
  });

  it('a player lost in the middle of a snap does not bite when they come back with the hands together', () => {
    const lost = (t: number) => (t > 0.45 && t < 0.9 ? null : snap(130, 16, 0.2)(t));
    expect(run(1.5, lost).actions).toEqual([]);
  });

  it('wrists the model missed are no action', () => {
    expect(run(1.5, (t) => ({ ...snap(130, 16, 0.2)(t), hide: ['left_wrist', 'right_wrist'] })).actions).toEqual([]);
  });
});

describe('keys: bite and hit per player', () => {
  it('binds Q/E, U/O, ./- and numpad 7/9', () => {
    expect(KEY_BINDINGS.map((b) => [b.bite, b.hit])).toEqual([
      ['KeyQ', 'KeyE'],
      ['KeyU', 'KeyO'],
      ['Period', 'Slash'],
      ['Numpad7', 'Numpad9'],
    ]);
  });

  it('a key press is one action to the front, delivered once', () => {
    const k = new KeyboardInput();
    k.press('KeyE');
    expect(k.read(0)).toEqual({ drive: 0, steer: 0, jump: false, action: { kind: 'hit', direction: 'front' }, armsUp: true });
    k.release('KeyE');
    expect(k.read(0)).toBeNull();
    k.press('Numpad7');
    expect(k.read(3)?.action).toEqual({ kind: 'bite', direction: 'front' });
    expect(k.read(0)).toBeNull();
  });

  it('bindings without bite and hit keys still work', () => {
    const k = new KeyboardInput([{ gallop: 'KeyZ', left: 'KeyX', right: 'KeyC', jump: 'KeyV' }]);
    k.press('KeyZ');
    expect(k.read(0)).toEqual({ drive: 1, steer: 0, jump: false, action: null });
  });
});

describe('mergeInputs with actions', () => {
  const bite: PlayerAction = { kind: 'bite', direction: 'front' };
  const hitLeft: PlayerAction = { kind: 'hit', direction: 'left' };

  it('NEUTRAL_INPUT has no action', () => {
    expect(NEUTRAL_INPUT.action).toBeNull();
  });

  it("takes the body's action, else the keys'", () => {
    const body = { drive: 0, steer: 0, jump: false, action: hitLeft };
    expect(mergeInputs(body, { drive: 0, steer: 0, jump: false, action: bite }).action).toEqual(hitLeft);
    expect(mergeInputs({ ...body, action: null }, { drive: 0, steer: 0, jump: false, action: bite }).action).toEqual(bite);
    expect(mergeInputs(body, null).action).toEqual(hitLeft);
  });
});
