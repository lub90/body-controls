import { DEFAULT_GALLOP, DEFAULT_JUMP, DEFAULT_STEER, DEFAULT_TRACKING } from '../config/defaults.js';
import { GestureAnalyzer } from '../locomotion/gestureAnalyzer.js';
import { PlayerTracker, type PoseAnalyzer, type SlotEvent, type TrackerMode } from '../players/playerTracker.js';
import { makeFrame, makePose, simulate, type PersonSpec } from './poseFactory.js';

/** A tracker with fresh copies of the default settings and a GestureAnalyzer per player (Giddy Hop has 4 players). */
export const newTracker = (maxPlayers = 4) => {
  const c = structuredClone({ tracking: DEFAULT_TRACKING, steer: DEFAULT_STEER, gallop: DEFAULT_GALLOP, jump: DEFAULT_JUMP });
  return new PlayerTracker({ tracking: c.tracking, maxPlayers, analyzer: () => new GestureAnalyzer(c) });
};

/** Feeds a scene (list of people, may vary over time) into the tracker; returns the end time and all events. */
export function feed<A extends PoseAnalyzer>(tracker: PlayerTracker<A>, seconds: number, scene: (t: number) => PersonSpec[], mode: TrackerMode, from = 0) {
  const events: SlotEvent<A>[] = [];
  const t = simulate(seconds, (time) => events.push(...tracker.update(makeFrame(time, scene(time).map(makePose)), mode)), from);
  return { t, events };
}
