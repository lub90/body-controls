import { mergeInputs, NEUTRAL_INPUT, type PlayerInput } from '../locomotion/playerInput.js';
import type { GestureAnalyzer } from '../locomotion/gestureAnalyzer.js';
import type { PlayerSlot } from '../players/playerTracker.js';
import type { KeyboardInput } from './keyboardInput.js';

/**
 * Input per player in the order of `slots`: the body (camera players) merged with the keys of the player's number,
 * so a player keeps their keys; keyboard players have only their keys. Consumes pending jumps.
 */
export function readPlayerInputs(slots: readonly PlayerSlot<GestureAnalyzer>[], keyboard: KeyboardInput): PlayerInput[] {
  return slots.map((slot) => mergeInputs(slot.kind === 'pose' ? slot.gestures.read() : NEUTRAL_INPUT, keyboard.read(slot.number)));
}
