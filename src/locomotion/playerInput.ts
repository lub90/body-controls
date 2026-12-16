/**
 * A one-frame action: `bite` (both hands snap together in front of the chest) or `hit` (a fist goes out, in any direction).
 * `direction` is where it goes, as the player sees it in the mirrored picture: sideways = `left` / `right`, upwards
 * (and every key press and bite) = `front`.
 */
export interface PlayerAction {
  kind: 'bite' | 'hit';
  direction: 'left' | 'right' | 'front';
  /** The hand that hit, as the player has them; missing for bites and keys. */
  hand?: 'left' | 'right';
}

/** What a player "wants" each frame – regardless of body or keyboard control. */
export interface PlayerInput {
  /** 0 = standstill … 1 = full speed */
  drive: number;
  /** -1 = full left … +1 = full right */
  steer: number;
  /** true for exactly one frame when a jump was triggered */
  jump: boolean;
  /** Set for exactly one frame when a bite or hit was triggered, else null. */
  action: PlayerAction | null;
  /** true as long as the player ducks (squats); missing = standing. */
  duck?: boolean;
  /** true as long as the player holds both arms up (carrying something over the head); missing = down. */
  armsUp?: boolean;
}

export const NEUTRAL_INPUT: Readonly<PlayerInput> = { drive: 0, steer: 0, jump: false, action: null };

/** Combines body and keyboard input: the keyboard wins for steering while it is used; the body's action wins. */
export function mergeInputs(body: PlayerInput, keys: PlayerInput | null): PlayerInput {
  if (!keys) return body;
  return {
    drive: Math.max(body.drive, keys.drive),
    steer: keys.steer !== 0 ? keys.steer : body.steer,
    jump: body.jump || keys.jump,
    action: body.action ?? keys.action,
    ...((body.duck || keys.duck) && { duck: true }),
    ...((body.armsUp || keys.armsUp) && { armsUp: true }),
  };
}
