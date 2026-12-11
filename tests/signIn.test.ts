import { describe, expect, it } from 'vitest';
import type { PlayerSlot } from '../src/players/playerTracker';
import type { DetectedPose } from '../src/pose/poseTypes';
import { cameraArea, cardStatus, gestureHints, slotCards } from '../src/ui/signIn';

// The sign-in parts get their texts through `t`; this one shows which key was asked for.
const t = (key: string) => `[${key}]`;
const POSE = { trackId: 1, keypoints: {}, center: { x: 0.5, y: 0.5 } } as DetectedPose;
const slot = (over: Partial<PlayerSlot>): PlayerSlot => ({
  uid: 1, number: 0, kind: 'pose', anchor: null, trackId: 1, pose: POSE, lastSeen: 0, ready: false,
  gestures: { update: () => {} }, arms: {} as PlayerSlot['arms'], ...over,
});

describe('player card status', () => {
  it('free, registered, missing, ready and keyboard, with their text keys', () => {
    expect(cardStatus(undefined, t)).toEqual({ text: '[slot.free]', state: 'free' });
    expect(cardStatus(slot({}), t)).toEqual({ text: '[slot.registered]', state: 'registered' });
    expect(cardStatus(slot({ pose: null }), t)).toEqual({ text: '[slot.missing]', state: 'missing' });
    expect(cardStatus(slot({ pose: null, ready: true }), t)).toEqual({ text: '[slot.ready]', state: 'ready' });
    expect(cardStatus(slot({ kind: 'keyboard', pose: null }), t)).toEqual({ text: '[slot.keyboard]', state: 'registered' });
  });
});

describe('player cards', () => {
  it('one card per player number, with colour, icon and escaped name', () => {
    const players = [
      { name: 'A', color: '#111', icon: '<svg>1</svg>' },
      { name: '<b>', color: '#222', icon: '<svg>2</svg>' },
    ];
    expect(slotCards([slot({ number: 1, ready: true })], 2, players, t)).toBe(
      `<div class="slot free" style="--player:#111">
           <div class="slot-name">1. <svg>1</svg> A</div><div class="slot-state">[slot.free]</div>
         </div>` +
        `<div class="slot ready" style="--player:#222">
           <div class="slot-name">2. <svg>2</svg> &#60;b&#62;</div><div class="slot-state">[slot.ready]</div>
         </div>`,
    );
  });
});

describe('sign-in hints and camera', () => {
  it('lists the three gestures', () => {
    expect(gestureHints(t)).toBe(`<ul class="gestures">
             <li>[register.gestureJoin]</li>
             <li>[register.gestureReady]</li>
             <li>[register.gestureBack]</li>
           </ul>`);
  });

  it('shows the camera slot, or the camera problem instead', () => {
    expect(cameraArea(null)).toBe('<div class="camera-slot"></div>');
    expect(cameraArea('No <camera>')).toBe('<p class="hint err">No &#60;camera&#62;</p>');
  });
});
