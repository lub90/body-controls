// Characterization tests: pin exact numbers of the rider portrait crop
// (src/ui/portraitCrop.ts) and the split-screen layout (src/render/layout.ts).
import { describe, expect, it } from 'vitest';
import type { DetectedPose, KeypointName } from '../src/pose/poseTypes';
import { splitLayout } from '../src/ui/layout';
import { portraitCrop } from '../src/ui/portraitCrop';

function pose(points: Partial<Record<KeypointName, [number, number]>>): DetectedPose {
  const keypoints: DetectedPose['keypoints'] = {};
  for (const [name, [x, y]] of Object.entries(points)) keypoints[name as KeypointName] = { x, y, score: 0.9 };
  return { trackId: 1, keypoints, center: { x: 0.5, y: 0.5 } };
}

function expectRect(actual: { x: number; y: number; w: number; h: number } | null, x: number, y: number, w: number, h: number) {
  expect(actual).not.toBeNull();
  expect(actual!.x).toBeCloseTo(x, 6);
  expect(actual!.y).toBeCloseTo(y, 6);
  expect(actual!.w).toBeCloseTo(w, 6);
  expect(actual!.h).toBeCloseTo(h, 6);
}

describe('portraitCrop – exact current geometry', () => {
  it('null without any shoulder, and null with only one shoulder', () => {
    expect(portraitCrop(pose({ nose: [640, 200] }), 1280, 720, 1)).toBeNull();
    expect(portraitCrop(pose({ nose: [640, 200], left_shoulder: [600, 300] }), 1280, 720, 1)).toBeNull();
    expect(portraitCrop(pose({ nose: [640, 200], right_shoulder: [700, 300] }), 1280, 720, 1)).toBeNull();
  });

  it('nose missing → centred on the shoulder midpoint', () => {
    // sw 100, top 175, bottom 345, h 170 → w = max(170, 180) = 180.
    const crop = portraitCrop(pose({ left_shoulder: [600, 300], right_shoulder: [700, 300] }), 1280, 720, 1);
    expect(crop).toEqual({ x: 560, y: 170, w: 180, h: 180 });
  });

  it('with a nose → centred horizontally on the nose, vertically unchanged', () => {
    const crop = portraitCrop(pose({ nose: [620, 10], left_shoulder: [600, 300], right_shoulder: [700, 300] }), 1280, 720, 1);
    expect(crop).toEqual({ x: 530, y: 170, w: 180, h: 180 });
  });

  it('shoulder order does not matter (absolute width)', () => {
    const crop = portraitCrop(pose({ left_shoulder: [700, 300], right_shoulder: [600, 300] }), 1280, 720, 1);
    expect(crop).toEqual({ x: 560, y: 170, w: 180, h: 180 });
  });

  it('wide aspect: width from the height, height = width / aspect', () => {
    // h 170 → w = max(170*2, 180) = 340, h = 170; cy 260.
    const crop = portraitCrop(pose({ left_shoulder: [600, 300], right_shoulder: [700, 300] }), 1280, 720, 2);
    expectRect(crop, 650 - 170, 260 - 85, 340, 170);
  });

  it('shoulder width is floored at 3 % of the video width', () => {
    // Shoulders 10 px apart, floor 0.03 * 1280 = 38.4.
    // top = 300 - 48 = 252, bottom = 300 + 17.28 = 317.28, h 65.28 → w = max(65.28, 69.12) = 69.12.
    const crop = portraitCrop(pose({ left_shoulder: [640, 300], right_shoulder: [650, 300] }), 1280, 720, 1);
    expectRect(crop, 645 - 34.56, 284.64 - 34.56, 69.12, 69.12);
  });

  it('a crop larger than the video is scaled down to fit, then clamped inside', () => {
    // sw 200 → w = h = 360 > video 200x100 → fit 100/360 → 100x100; cx 100 → x 50; cy -30 → y 0.
    const crop = portraitCrop(pose({ left_shoulder: [0, 50], right_shoulder: [200, 50] }), 200, 100, 1);
    expectRect(crop, 50, 0, 100, 100);
  });

  it('clamped at the right and bottom edges', () => {
    const crop = portraitCrop(pose({ left_shoulder: [1250, 700], right_shoulder: [1350, 700] }), 1280, 720, 1)!;
    expectRect(crop, 1280 - 180, 720 - 180, 180, 180);
  });
});

describe('splitLayout – current edge cases', () => {
  it('count 0 (and negative) gives one full-screen viewport', () => {
    expect(splitLayout(0, 800, 600)).toEqual({ players: [{ x: 0, y: 0, w: 800, h: 600 }], spare: null });
    expect(splitLayout(-1, 800, 600)).toEqual({ players: [{ x: 0, y: 0, w: 800, h: 600 }], spare: null });
  });

  it('default gap is 4 px', () => {
    expect(splitLayout(2, 104, 50)).toEqual({
      players: [
        { x: 0, y: 0, w: 50, h: 50 },
        { x: 54, y: 0, w: 50, h: 50 },
      ],
      spare: null,
    });
  });

  it('3 players: 2×2 grid, bottom-right quadrant is the spare', () => {
    expect(splitLayout(3, 104, 54)).toEqual({
      players: [
        { x: 0, y: 0, w: 50, h: 25 },
        { x: 54, y: 0, w: 50, h: 25 },
        { x: 0, y: 29, w: 50, h: 25 },
      ],
      spare: { x: 54, y: 29, w: 50, h: 25 },
    });
  });

  it('more than 4 players still gives four viewports and no spare', () => {
    const l = splitLayout(6, 104, 54, 0);
    expect(l.players).toHaveLength(4);
    expect(l.spare).toBeNull();
    expect(l.players[3]).toEqual({ x: 52, y: 27, w: 52, h: 27 });
  });
});
