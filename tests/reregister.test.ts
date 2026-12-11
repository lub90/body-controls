import { describe, expect, it } from 'vitest';
import { Lobby } from '../src/menu/lobby';
import { makeFrame, makePose, simulate, type PersonSpec } from '../src/testing/poseFactory';
import { newTracker } from '../src/testing/tracker';

/** Registration screen with the lobby rules, like the app. */
function lobbyScene() {
  const tracker = newTracker();
  const lobby = new Lobby(tracker);
  let t = 0;
  const hold = (seconds: number, people: PersonSpec[]) => {
    t = simulate(seconds, (time) => lobby.handle(tracker.update(makeFrame(time, people.map(makePose)), 'register'), 'register'), t);
  };
  return { tracker, hold };
}

const A: PersonSpec = { x: 640, trackId: 1 };

describe('PlayerTracker – registering again after unregistering', () => {
  it('arms down after unregistering, then one arm up', () => {
    const s = lobbyScene();
    s.hold(1.2, [{ ...A, arm: 'left' }]);
    s.hold(0.5, [A]);
    expect(s.tracker.slots).toHaveLength(1);
    s.hold(1.3, [{ ...A, arm: 'both' }]);
    expect(s.tracker.slots).toHaveLength(0);
    s.hold(0.6, [A]);
    s.hold(1.5, [{ ...A, arm: 'left' }]);
    expect(s.tracker.slots).toHaveLength(1);
  });

  it('both arms kept up for a long time after unregistering', () => {
    const s = lobbyScene();
    s.hold(1.2, [{ ...A, arm: 'left' }]);
    s.hold(0.5, [A]);
    s.hold(4, [{ ...A, arm: 'both' }]);
    expect(s.tracker.slots).toHaveLength(0);
    s.hold(0.6, [A]);
    s.hold(1.5, [{ ...A, arm: 'left' }]);
    expect(s.tracker.slots).toHaveLength(1);
  });

  it('new tracker id after unregistering', () => {
    const s = lobbyScene();
    s.hold(1.2, [{ ...A, arm: 'left' }]);
    s.hold(0.5, [A]);
    s.hold(1.3, [{ ...A, arm: 'both' }]);
    s.hold(0.6, [{ ...A, trackId: 7 }]);
    s.hold(1.5, [{ ...A, trackId: 7, arm: 'left' }]);
    expect(s.tracker.slots).toHaveLength(1);
  });

  it('a second child is registered, the first unregisters and comes back', () => {
    const s = lobbyScene();
    const B: PersonSpec = { x: 900, trackId: 2 };
    s.hold(1.2, [{ ...A, arm: 'left' }, B]);
    s.hold(0.5, [A, B]);
    s.hold(1.2, [A, { ...B, arm: 'left' }]);
    s.hold(0.5, [A, B]);
    s.hold(1.3, [{ ...A, arm: 'both' }, B]);
    expect(s.tracker.slots.map((x) => x.number)).toEqual([1]);
    s.hold(0.6, [A, B]);
    s.hold(1.5, [{ ...A, arm: 'left' }, B]);
    expect(s.tracker.slots).toHaveLength(2);
  });
});

describe('PlayerTracker – a neighbour never takes over the pose of a child who unregistered', () => {
  it('B is briefly not detected while A (just unregistered) stands right next to B', () => {
    const s = lobbyScene();
    const A2: PersonSpec = { x: 640, trackId: 1 };
    const B: PersonSpec = { x: 820, trackId: 2 };
    s.hold(1.2, [{ ...A2, arm: 'left' }, B]);
    s.hold(0.5, [A2, B]);
    s.hold(1.2, [A2, { ...B, arm: 'left' }]);
    s.hold(0.5, [A2, B]);
    s.hold(1.3, [{ ...A2, arm: 'both' }, B]);
    expect(s.tracker.slots).toHaveLength(1);
    const b = s.tracker.slots[0];
    s.hold(0.6, [A2, B]);
    // MoveNet misses B for a few frames.
    s.hold(0.2, [A2]);
    s.hold(0.4, [A2, B]);
    expect(Math.round(b.anchor!.x * 1280)).toBeCloseTo(820, -1);
    s.hold(1.5, [{ ...A2, arm: 'left' }, B]);
    expect(s.tracker.slots).toHaveLength(2);
  });
});

describe('PlayerTracker – after unregistering, the arms must come down first', () => {
  it('lowering only one arm right after unregistering does not register again by accident', () => {
    const s = lobbyScene();
    s.hold(1.2, [{ ...A, arm: 'left' }]);
    s.hold(0.5, [A]);
    s.hold(1.05, [{ ...A, arm: 'both' }]);
    expect(s.tracker.slots).toHaveLength(0);
    s.hold(2, [{ ...A, arm: 'left' }]);
    expect(s.tracker.slots).toHaveLength(0);
    // Arms down, one arm up: registered again.
    s.hold(0.5, [A]);
    s.hold(1.5, [{ ...A, arm: 'left' }]);
    expect(s.tracker.slots).toHaveLength(1);
  });
});
