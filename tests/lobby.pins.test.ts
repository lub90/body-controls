import { describe, expect, it } from 'vitest';
import { Lobby } from '../src/menu/lobby';
import { makeFrame } from '../src/testing/poseFactory';
import { newTracker } from '../src/testing/tracker';

// Characterization tests for the Lobby rules, driven by hand-made events on
// keyboard slots (the lobby does not care where the events come from).

function setup(n: number) {
  const tracker = newTracker();
  for (let i = 0; i < n; i++) tracker.addKeyboardPlayer();
  const lobby = new Lobby(tracker);
  const [a, b, c] = tracker.slots as ((typeof tracker.slots)[number] | undefined)[];
  return { tracker, lobby, a: a!, b: b!, c };
}

describe('Lobby pins', () => {
  it('quirk: unregistering the last not-ready player while the others are ready does NOT start loading', () => {
    const { tracker, lobby, a, b } = setup(2);
    a.ready = true;
    expect(lobby.handle([{ slot: b, action: 'both' }], 'register')).toBeNull();
    expect(tracker.slots).toEqual([a]);
    expect(lobby.allReady).toBe(true);
    // The next (empty) frame does not start either.
    const events = tracker.update(makeFrame(100, []), 'register');
    expect(lobby.handle(events, 'register')).toBeNull();
  });

  it('walking away (lastDropped) with everyone else ready does start loading', () => {
    const { tracker, lobby, a } = setup(1);
    a.ready = true;
    tracker.lastDropped = 1;
    expect(lobby.handle([], 'register')).toBe('startLoading');
  });

  it('never starts loading with zero slots', () => {
    const { tracker, lobby, a } = setup(1);
    tracker.unregister(a);
    tracker.lastDropped = 1;
    expect(lobby.allReady).toBe(false);
    expect(lobby.handle([], 'register')).toBeNull();
  });

  it("allowReady=false: 'one' does nothing", () => {
    const { lobby, a } = setup(1);
    expect(lobby.handle([{ slot: a, action: 'one' }], 'register', false)).toBeNull();
    expect(a.ready).toBe(false);
  });

  it("allowReady=false: 'both' still unregisters a not-ready player and takes back a ready", () => {
    const { tracker, lobby, a, b } = setup(2);
    b.ready = true;
    expect(lobby.handle([{ slot: a, action: 'both' }, { slot: b, action: 'both' }], 'register', false)).toBeNull();
    expect(tracker.slots).toEqual([b]);
    expect(b.ready).toBe(false);
  });

  it("two events in one frame: A 'one' (ready) and B 'both' (unregister) → start loading", () => {
    const { tracker, lobby, a, b } = setup(2);
    expect(lobby.handle([{ slot: a, action: 'one' }, { slot: b, action: 'both' }], 'register')).toBe('startLoading');
    expect(tracker.slots).toEqual([a]);
    expect(a.ready).toBe(true);
  });

  it("two events in one frame: ready B 'both' (takes back) and A 'one' → no start", () => {
    const { tracker, lobby, a, b } = setup(2);
    b.ready = true;
    expect(lobby.handle([{ slot: b, action: 'both' }, { slot: a, action: 'one' }], 'register')).toBeNull();
    expect(tracker.slots).toHaveLength(2);
    expect([a.ready, b.ready]).toEqual([true, false]);
  });

  it("'one' of an already ready player does not trigger a start", () => {
    const { lobby, a } = setup(1);
    a.ready = true;
    expect(lobby.handle([{ slot: a, action: 'one' }], 'register')).toBeNull();
  });

  it("loading: 'one' does nothing, 'both' cancels and resets everyone's ready", () => {
    const { lobby, a, b } = setup(2);
    a.ready = b.ready = true;
    expect(lobby.handle([{ slot: a, action: 'one' }], 'loading')).toBeNull();
    expect([a.ready, b.ready]).toEqual([true, true]);
    expect(lobby.handle([{ slot: a, action: 'one' }, { slot: b, action: 'both' }], 'loading')).toBe('cancelLoading');
    expect([a.ready, b.ready]).toEqual([false, false]);
  });
});
