// Characterization tests: pin the current keyboard fallback behaviour before the
// input modules are refactored and moved into a library.
import { describe, expect, it, vi } from 'vitest';
import { KEY_BINDINGS, KeyboardInput } from '../src/keys/keyboardInput';
import { mergeInputs, NEUTRAL_INPUT } from '../src/locomotion/playerInput';

type Listener = (e: unknown) => void;

/** Minimal stand-in for `window`: records listeners and lets tests fire events. */
function fakeTarget() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    listeners,
    addEventListener: vi.fn((type: string, fn: Listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: Listener) => listeners.get(type)?.delete(fn)),
    fire(type: string, event: unknown = {}) {
      for (const fn of listeners.get(type) ?? []) fn(event);
    },
    count() {
      let n = 0;
      for (const set of listeners.values()) n += set.size;
      return n;
    },
  };
}

interface FakeKeyOptions {
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
}

function key(code: string, opts: FakeKeyOptions = {}) {
  return {
    code,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    repeat: false,
    ...opts,
    preventDefault: vi.fn(),
  };
}

function attached() {
  const target = fakeTarget();
  const k = new KeyboardInput();
  const detach = k.attach(target as unknown as Window);
  return { target, k, detach };
}

describe('KEY_BINDINGS – exact table', () => {
  it('is the four-player layout WASD / IJKL / arrows / numpad', () => {
    expect(KEY_BINDINGS).toEqual([
      { gallop: 'KeyW', left: 'KeyA', right: 'KeyD', jump: 'KeyS', bite: 'KeyQ', hit: 'KeyE' },
      { gallop: 'KeyI', left: 'KeyJ', right: 'KeyL', jump: 'KeyK', bite: 'KeyU', hit: 'KeyO' },
      { gallop: 'ArrowUp', left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowDown', bite: 'Period', hit: 'Slash' },
      { gallop: 'Numpad8', left: 'Numpad4', right: 'Numpad6', jump: 'Numpad5', bite: 'Numpad7', hit: 'Numpad9' },
    ]);
  });
});

describe('KeyboardInput.attach – event wiring', () => {
  it('listens to keydown, keyup and blur, and detach removes exactly those', () => {
    const { target, detach } = attached();
    expect([...target.listeners.keys()].sort()).toEqual(['blur', 'keydown', 'keyup']);
    expect(target.count()).toBe(3);
    detach();
    expect(target.count()).toBe(0);
    expect(target.removeEventListener).toHaveBeenCalledTimes(3);
  });

  it('after detach, key events no longer steer', () => {
    const { target, k, detach } = attached();
    detach();
    target.fire('keydown', key('KeyW'));
    expect(k.read(0)).toBeNull();
  });

  it('a plain bound keydown presses the key and calls preventDefault', () => {
    const { target, k } = attached();
    const e = key('KeyD');
    target.fire('keydown', e);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
    expect(k.read(0)).toEqual({ drive: 0, steer: 1, jump: false, action: null });
  });

  it.each([
    ['ctrlKey' as const],
    ['altKey' as const],
    ['metaKey' as const],
  ])('ignores keydown with %s (no press, no preventDefault)', (mod) => {
    const { target, k } = attached();
    const e = key('KeyD', { [mod]: true });
    target.fire('keydown', e);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(k.read(0)).toBeNull();
  });

  it('Ctrl+Alt+D (debug toggle) does not steer player 1 right', () => {
    const { target, k } = attached();
    const e = key('KeyD', { ctrlKey: true, altKey: true });
    target.fire('keydown', e);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(k.read(0)).toBeNull();
  });

  it('Shift alone is NOT a filtered modifier: Shift+D still steers right', () => {
    const { target, k } = attached();
    target.fire('keydown', key('KeyD', { shiftKey: true }));
    expect(k.read(0)?.steer).toBe(1);
  });

  it('keyup is not filtered by modifiers: Ctrl+keyup still releases the key', () => {
    const { target, k } = attached();
    target.fire('keydown', key('KeyD'));
    target.fire('keyup', key('KeyD', { ctrlKey: true }));
    expect(k.read(0)).toBeNull();
  });

  it('preventDefault only for bound keys', () => {
    const { target } = attached();
    const unbound = key('KeyZ');
    target.fire('keydown', unbound);
    expect(unbound.preventDefault).not.toHaveBeenCalled();
    for (const code of ['KeyW', 'KeyJ', 'ArrowDown', 'Numpad6']) {
      const e = key(code);
      target.fire('keydown', e);
      expect(e.preventDefault).toHaveBeenCalledTimes(1);
    }
    // Numpad keys outside the bindings are not bound.
    const np2 = key('Numpad2');
    target.fire('keydown', np2);
    expect(np2.preventDefault).not.toHaveBeenCalled();
  });

  it('auto-repeat keydown does not queue a second jump, but is still preventDefault-ed', () => {
    const { target, k } = attached();
    target.fire('keydown', key('KeyS'));
    expect(k.read(0)?.jump).toBe(true);
    const rep = key('KeyS', { repeat: true });
    target.fire('keydown', rep);
    expect(rep.preventDefault).toHaveBeenCalledTimes(1);
    // S is still held but has no other meaning -> nothing in use.
    expect(k.read(0)).toBeNull();
  });

  it('an auto-repeat keydown alone does not press a key (e.g. held through a blur)', () => {
    const { target, k } = attached();
    target.fire('keydown', key('KeyW'));
    target.fire('blur');
    target.fire('keydown', key('KeyW', { repeat: true }));
    expect(k.read(0)).toBeNull();
  });

  it('blur releases held keys, but a queued jump survives and is delivered once', () => {
    const { target, k } = attached();
    target.fire('keydown', key('KeyW'));
    target.fire('keydown', key('KeyA'));
    target.fire('keydown', key('KeyS'));
    target.fire('blur');
    expect(k.read(0)).toEqual({ drive: 0, steer: 0, jump: true, action: null });
    expect(k.read(0)).toBeNull();
  });
});

describe('KeyboardInput.read – current semantics', () => {
  it('player 4 uses the numpad in all four directions', () => {
    const k = new KeyboardInput();
    k.press('Numpad8');
    expect(k.read(3)).toEqual({ drive: 1, steer: 0, jump: false, action: null });
    k.press('Numpad4');
    expect(k.read(3)).toEqual({ drive: 1, steer: -1, jump: false, action: null });
    k.release('Numpad4');
    k.press('Numpad6');
    expect(k.read(3)).toEqual({ drive: 1, steer: 1, jump: false, action: null });
    k.release('Numpad8');
    k.release('Numpad6');
    k.press('Numpad5');
    expect(k.read(3)).toEqual({ drive: 0, steer: 0, jump: true, action: null });
    expect(k.read(3)).toBeNull();
    // Numpad keys never affect the other players.
    expect(k.read(0)).toBeNull();
    expect(k.read(1)).toBeNull();
    expect(k.read(2)).toBeNull();
  });

  it('A and D together steer 0 – and without gallop/jump that reads as "not in use" (null)', () => {
    const k = new KeyboardInput();
    k.press('KeyA');
    k.press('KeyD');
    expect(k.read(0)).toBeNull();
    k.press('KeyW');
    expect(k.read(0)).toEqual({ drive: 1, steer: 0, jump: false, action: null });
  });

  it('out-of-range player indices read null', () => {
    const k = new KeyboardInput();
    for (const code of ['KeyW', 'KeyI', 'ArrowUp', 'Numpad8']) k.press(code);
    expect(k.read(4)).toBeNull();
    expect(k.read(-1)).toBeNull();
    expect(k.read(99)).toBeNull();
  });

  it('releasing the jump key does not cancel a queued jump', () => {
    const k = new KeyboardInput();
    k.press('KeyK');
    k.release('KeyK');
    expect(k.read(1)).toEqual({ drive: 0, steer: 0, jump: true, action: null });
    expect(k.read(1)).toBeNull();
  });

  it('pressing jump twice before a read queues only one jump', () => {
    const k = new KeyboardInput();
    k.press('KeyS');
    k.release('KeyS');
    k.press('KeyS');
    expect(k.read(0)?.jump).toBe(true);
    // S still held, no other meaning.
    expect(k.read(0)).toBeNull();
  });

  it('jump while galloping: jump true for one read, drive stays', () => {
    const k = new KeyboardInput();
    k.press('KeyW');
    k.press('KeyS');
    expect(k.read(0)).toEqual({ drive: 1, steer: 0, jump: true, action: null });
    expect(k.read(0)).toEqual({ drive: 1, steer: 0, jump: false, action: null });
  });

  it('custom bindings replace the defaults', () => {
    const k = new KeyboardInput([{ gallop: 'KeyZ', left: 'KeyX', right: 'KeyC', jump: 'KeyV' }]);
    k.press('KeyW');
    expect(k.read(0)).toBeNull();
    k.press('KeyZ');
    expect(k.read(0)).toEqual({ drive: 1, steer: 0, jump: false, action: null });
    expect(k.read(1)).toBeNull();
  });
});

describe('playerInput – constants and merging', () => {
  it('NEUTRAL_INPUT is drive 0, steer 0, no jump', () => {
    expect(NEUTRAL_INPUT).toEqual({ drive: 0, steer: 0, jump: false, action: null });
  });

  it('keyboard steer 0 falls back to the body steer even when keys are in use', () => {
    expect(mergeInputs({ drive: 0.2, steer: -0.7, jump: false, action: null }, { drive: 1, steer: 0, jump: false, action: null })).toEqual({
      drive: 1,
      steer: -0.7,
      jump: false,
      action: null,
    });
  });

  it('a body jump survives a keyboard input without jump', () => {
    expect(mergeInputs({ drive: 0.5, steer: 0, jump: true, action: null }, { drive: 0, steer: 1, jump: false, action: null })).toEqual({
      drive: 0.5,
      steer: 1,
      jump: true,
      action: null,
    });
  });
});
