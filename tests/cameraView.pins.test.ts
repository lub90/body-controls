/**
 * Characterization tests: pin what CameraView draws today, call by call, with
 * a recording fake 2D context (no DOM library). The sign-in UI is about to be
 * moved into a reusable component; these tests must keep passing unchanged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraView, placeLabel, placeRing } from '../src/ui/cameraView';
import type { PlayerTracker } from '../src/players/playerTracker';
import type { DetectedPose, Keypoint, KeypointName } from '../src/pose/poseTypes';

type Op = { kind: 'call'; name: string; args: unknown[] } | { kind: 'set'; name: string; value: unknown };

/** 2D context that records every method call and property assignment in order. */
function recordingContext() {
  const ops: Op[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return (...args: unknown[]) => {
        ops.push({ kind: 'call', name: prop, args });
        // Label width: 10 px per character (UTF-16 units).
        if (prop === 'measureText') return { width: String(args[0]).length * 10 };
        return undefined;
      };
    },
    set(target, prop: string, value) {
      ops.push({ kind: 'set', name: prop, value });
      target[prop] = value;
      return true;
    },
  });
  const calls = (name: string) => ops.filter((o): o is Extract<Op, { kind: 'call' }> => o.kind === 'call' && o.name === name);
  return { ctx, ops, calls };
}

function fakeParent() {
  const props = new Map<string, string>();
  const setProperty = vi.fn((k: string, v: string) => props.set(k, v));
  return { style: { getPropertyValue: (k: string) => props.get(k) ?? '', setProperty }, props, setProperty };
}

function setup(opts: { cw?: number; ch?: number; vw?: number; vh?: number; connected?: boolean } = {}) {
  const rec = recordingContext();
  const parent = fakeParent();
  const canvas = {
    className: '',
    isConnected: opts.connected ?? true,
    clientWidth: opts.cw ?? 1400,
    clientHeight: opts.ch ?? 960,
    width: 300,
    height: 150,
    parentElement: parent,
    getContext: (type: string) => (type === '2d' ? rec.ctx : null),
  };
  vi.stubGlobal('document', { createElement: (tag: string) => (tag === 'canvas' ? canvas : null) });
  const video = { videoWidth: opts.vw ?? 640, videoHeight: opts.vh ?? 480 };
  const view = new CameraView(video as unknown as HTMLVideoElement);
  return { view, canvas, video, parent, ...rec };
}

const kp = (x: number, y: number): Keypoint => ({ x, y, score: 0.9 });
const pose = (points: Partial<Record<KeypointName, [number, number]>>): DetectedPose => ({
  trackId: 1,
  center: { x: 0.5, y: 0.5 },
  keypoints: Object.fromEntries(Object.entries(points).map(([k, [x, y]]) => [k, kp(x, y)])),
});

/** Nose and both shoulders: exactly one bone (shoulder–shoulder) can be drawn. */
const simplePose = (x = 320, y = 240) => pose({ nose: [x, y], left_shoulder: [x - 50, y + 60], right_shoulder: [x + 50, y + 60] });

type FakeSlot = {
  number: number;
  pose: DetectedPose | null;
  ready: boolean;
  arms: { progress: number; holding: 0 | 1 | 2 };
};
const slot = (s: Partial<FakeSlot> & { number: number }): FakeSlot => ({
  pose: simplePose(),
  ready: false,
  arms: { progress: 0, holding: 0 },
  ...s,
});
const tracker = (candidates: { pose: DetectedPose; progress: number }[], slots: FakeSlot[]) =>
  ({ candidates, slots }) as unknown as PlayerTracker;

const NAMES = ['Blitz', 'Sternchen', 'Donner', 'Wolke'];
const COLORS = ['#e63946', '#2a9df4', '#2ec27e', '#f4a259'];

// Default geometry: canvas 1400×960, video 640×480 → scale 2, vw 1280, vh 960, ox 60, oy 0.
const SCALE = 2;
const OX = 60;
const OY = 0;
const map = (x: number, y: number) => [OX + x * SCALE, OY + y * SCALE];

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe('CameraView – element', () => {
  it('creates its canvas via document.createElement with class camera-view', () => {
    const { view, canvas } = setup();
    expect(view.canvas).toBe(canvas);
    expect(canvas.className).toBe('camera-view');
  });
});

describe('CameraView – early returns', () => {
  it('draws nothing (and does not resize) when the canvas is not connected', () => {
    const { view, canvas, ops } = setup({ connected: false });
    view.draw(tracker([], []), NAMES, COLORS);
    expect(ops).toEqual([]);
    expect(canvas.width).toBe(300);
  });

  it('draws nothing when the canvas has width 0', () => {
    const { view, canvas, ops } = setup({ cw: 0 });
    view.draw(tracker([], []), NAMES, COLORS);
    expect(ops).toEqual([]);
    expect(canvas.height).toBe(150);
  });

  it('without a video picture: only a black fill, no aspect variable, no skeletons', () => {
    const { view, ops, parent, canvas } = setup({ vw: 0, vh: 0 });
    view.draw(tracker([{ pose: simplePose(), progress: 0.5 }], [slot({ number: 0 })]), NAMES, COLORS);
    expect(ops).toEqual([
      { kind: 'set', name: 'fillStyle', value: '#000' },
      { kind: 'call', name: 'fillRect', args: [0, 0, 1400, 960] },
    ]);
    expect(parent.setProperty).not.toHaveBeenCalled();
    // The backing store follows the CSS size even then.
    expect([canvas.width, canvas.height]).toEqual([1400, 960]);
  });
});

describe('CameraView – video picture', () => {
  it('resizes the backing store, fills black, then draws the video mirrored and contain-fitted (pillarbox)', () => {
    const { view, ops, canvas } = setup();
    view.draw(tracker([], []), NAMES, COLORS);
    expect([canvas.width, canvas.height]).toEqual([1400, 960]);
    expect(ops).toEqual([
      { kind: 'set', name: 'fillStyle', value: '#000' },
      { kind: 'call', name: 'fillRect', args: [0, 0, 1400, 960] },
      { kind: 'call', name: 'save', args: [] },
      { kind: 'call', name: 'translate', args: [60 + 1280, 0] },
      { kind: 'call', name: 'scale', args: [-1, 1] },
      { kind: 'call', name: 'drawImage', args: [expect.anything(), 0, 0, 1280, 960] },
      { kind: 'call', name: 'restore', args: [] },
    ]);
  });

  it('letterbox: vertical offset when the canvas is taller than the video', () => {
    const { view, calls, video } = setup({ cw: 640, ch: 600 });
    view.draw(tracker([], []), NAMES, COLORS);
    expect(calls('translate')[0].args).toEqual([640, 60]);
    expect(calls('drawImage')[0].args).toEqual([video, 0, 0, 640, 480]);
  });

  it('sets --camera-aspect on the parent (4 decimals) and does not set it again when unchanged', () => {
    const { view, parent } = setup();
    view.draw(tracker([], []), NAMES, COLORS);
    view.draw(tracker([], []), NAMES, COLORS);
    expect(parent.setProperty).toHaveBeenCalledTimes(1);
    expect(parent.setProperty).toHaveBeenCalledWith('--camera-aspect', '1.3333');
  });

  it('updates --camera-aspect when the camera aspect changes', () => {
    const { view, parent, video } = setup();
    view.draw(tracker([], []), NAMES, COLORS);
    video.videoWidth = 1280;
    video.videoHeight = 720;
    view.draw(tracker([], []), NAMES, COLORS);
    expect(parent.setProperty).toHaveBeenLastCalledWith('--camera-aspect', '1.7778');
  });
});

/** Ops after the video picture (index of `restore` + 1). */
const overlayOps = (ops: Op[]) => ops.slice(ops.findIndex((o) => o.kind === 'call' && o.name === 'restore') + 1);

describe('CameraView – candidates (not registered)', () => {
  it('white skeleton at alpha 0.45, width 2, round caps; pose pixels mapped by scale and offset', () => {
    const { view, ops } = setup();
    view.draw(tracker([{ pose: simplePose(), progress: 0 }], []), NAMES, COLORS);
    expect(overlayOps(ops)).toEqual([
      { kind: 'set', name: 'strokeStyle', value: 'rgba(255,255,255,0.45)' },
      { kind: 'set', name: 'lineWidth', value: 2 },
      { kind: 'set', name: 'lineCap', value: 'round' },
      { kind: 'call', name: 'beginPath', args: [] },
      { kind: 'call', name: 'moveTo', args: map(270, 300) },
      { kind: 'call', name: 'lineTo', args: map(370, 300) },
      { kind: 'call', name: 'stroke', args: [] },
    ]);
  });

  it('draws one line per skeleton bone whose two keypoints are both present', () => {
    const { view, calls } = setup();
    const full = pose({
      nose: [300, 100], left_eye: [290, 90], right_eye: [310, 90],
      left_shoulder: [250, 200], right_shoulder: [350, 200], left_hip: [270, 350], right_hip: [330, 350],
      left_elbow: [220, 260], left_wrist: [210, 320],
    });
    view.draw(tracker([{ pose: full, progress: 0 }], []), NAMES, COLORS);
    // shoulders, hips, 2 torso sides, left upper + lower arm, 2 eye bones = 8 (no right arm, no legs).
    expect(calls('stroke')).toHaveLength(8);
  });

  it('no ring while progress is 0', () => {
    const { view, calls } = setup();
    view.draw(tracker([{ pose: simplePose(), progress: 0 }], []), NAMES, COLORS);
    expect(calls('arc')).toHaveLength(0);
  });

  it('ring in #ffd24a over a dark full circle; head = nose 60 video px higher; arc from -π/2 by 2π·progress', () => {
    const { view, ops } = setup();
    view.draw(tracker([{ pose: simplePose(320, 240), progress: 0.25 }], []), NAMES, COLORS);
    const [hx, hy] = map(320, 240 - 60); // (700, 360) – not 480 - 60
    const ring = overlayOps(ops).slice(7);
    expect(ring).toEqual([
      { kind: 'set', name: 'lineWidth', value: 6 },
      { kind: 'set', name: 'strokeStyle', value: 'rgba(0,0,0,0.4)' },
      { kind: 'call', name: 'beginPath', args: [] },
      { kind: 'call', name: 'arc', args: [hx, hy, 18, 0, Math.PI * 2] },
      { kind: 'call', name: 'stroke', args: [] },
      { kind: 'set', name: 'strokeStyle', value: '#ffd24a' },
      { kind: 'call', name: 'beginPath', args: [] },
      { kind: 'call', name: 'arc', args: [hx, hy, 18, -Math.PI / 2, -Math.PI / 2 + 0.25 * Math.PI * 2] },
      { kind: 'call', name: 'stroke', args: [] },
    ]);
  });

  it('head point falls back to the left shoulder, then the right shoulder (also −60 video px)', () => {
    const left = setup();
    left.view.draw(tracker([{ pose: pose({ left_shoulder: [300, 200], right_shoulder: [400, 210] }), progress: 0.5 }], []), NAMES, COLORS);
    expect(left.calls('arc')[0].args.slice(0, 2)).toEqual(map(300, 140));

    const right = setup();
    right.view.draw(tracker([{ pose: pose({ right_shoulder: [400, 210], left_hip: [300, 400] }), progress: 0.5 }], []), NAMES, COLORS);
    expect(right.calls('arc')[0].args.slice(0, 2)).toEqual(map(400, 150));
  });

  it('without nose and shoulders there is no ring even with progress', () => {
    const { view, calls } = setup();
    view.draw(tracker([{ pose: pose({ left_hip: [300, 400], right_hip: [360, 400] }), progress: 0.9 }], []), NAMES, COLORS);
    expect(calls('arc')).toHaveLength(0);
    expect(calls('stroke')).toHaveLength(1); // the hip bone only
  });

  it('ring position is clamped into the canvas (placeRing without label)', () => {
    const { view, calls } = setup();
    view.draw(tracker([{ pose: simplePose(5, 10), progress: 0.5 }], []), NAMES, COLORS);
    const [hx, hy] = map(5, -50);
    const expected = placeRing(hx, hy, 1400, 960);
    expect(calls('arc')[0].args.slice(0, 2)).toEqual([expected.x, expected.y]);
  });
});

describe('CameraView – registered players', () => {
  it('skeleton in the player colour, width 4; then the label in the player colour with dark text', () => {
    const { view, ops } = setup();
    view.draw(tracker([], [slot({ number: 1 })]), NAMES, COLORS);
    const text = '2 Sternchen';
    const tw = text.length * 10 + 16;
    const [hx, hy] = map(320, 180);
    const l = placeLabel(hx, hy, tw, 1400, 960);
    expect(overlayOps(ops)).toEqual([
      { kind: 'set', name: 'strokeStyle', value: COLORS[1] },
      { kind: 'set', name: 'lineWidth', value: 4 },
      { kind: 'set', name: 'lineCap', value: 'round' },
      { kind: 'call', name: 'beginPath', args: [] },
      { kind: 'call', name: 'moveTo', args: map(270, 300) },
      { kind: 'call', name: 'lineTo', args: map(370, 300) },
      { kind: 'call', name: 'stroke', args: [] },
      { kind: 'set', name: 'font', value: 'bold 18px system-ui, sans-serif' },
      { kind: 'set', name: 'textAlign', value: 'center' },
      { kind: 'call', name: 'measureText', args: [text] },
      { kind: 'set', name: 'fillStyle', value: COLORS[1] },
      { kind: 'call', name: 'beginPath', args: [] },
      { kind: 'call', name: 'roundRect', args: [l.x - tw / 2, l.y - 14, tw, 28, 14] },
      { kind: 'call', name: 'fill', args: [] },
      { kind: 'set', name: 'fillStyle', value: '#111' },
      { kind: 'call', name: 'fillText', args: [text, l.x, l.y + 6] },
    ]);
  });

  it('label text is "<number+1> <name>" plus " ✅" when ready; names/colours are indexed by player number', () => {
    const { view, calls } = setup();
    view.draw(tracker([], [slot({ number: 0, ready: true }), slot({ number: 3, pose: simplePose(100, 240) })]), NAMES, COLORS);
    expect(calls('fillText').map((c) => c.args[0])).toEqual(['1 Blitz ✅', '4 Wolke']);
  });

  it('slots without a pose are skipped entirely', () => {
    const { view, ops } = setup();
    view.draw(tracker([], [slot({ number: 0, pose: null, arms: { progress: 0.7, holding: 1 } })]), NAMES, COLORS);
    expect(overlayOps(ops)).toEqual([]);
  });

  it('one arm: ring #ffd24a; both arms (holding 2): ring #ff6a4a; ring placed above the label', () => {
    for (const [holding, color] of [[1, '#ffd24a'], [2, '#ff6a4a'], [0, '#ffd24a']] as const) {
      const { view, ops, calls } = setup();
      view.draw(tracker([], [slot({ number: 0, arms: { progress: 0.5, holding } })]), NAMES, COLORS);
      const strokes = ops.filter((o) => o.kind === 'set' && o.name === 'strokeStyle').map((o) => (o as { value: unknown }).value);
      expect(strokes.slice(-2)).toEqual(['rgba(0,0,0,0.4)', color]);
      const text = '1 Blitz';
      const tw = text.length * 10 + 16;
      const [hx, hy] = map(320, 180);
      const l = placeLabel(hx, hy, tw, 1400, 960);
      const r = placeRing(hx, hy, 1400, 960, { x: l.x, y: l.y, w: tw, h: 28 });
      expect(calls('arc')[1].args).toEqual([r.x, r.y, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI]);
    }
  });

  it('no ring for a player whose arm progress is 0', () => {
    const { view, calls } = setup();
    view.draw(tracker([], [slot({ number: 0, arms: { progress: 0, holding: 1 } })]), NAMES, COLORS);
    expect(calls('arc')).toHaveLength(0);
  });

  it('a player without head points gets neither label nor ring (but a skeleton)', () => {
    const { view, calls } = setup();
    const headless = pose({ left_hip: [300, 400], right_hip: [360, 400] });
    view.draw(tracker([], [slot({ number: 0, pose: headless, arms: { progress: 0.5, holding: 1 } })]), NAMES, COLORS);
    expect(calls('fillText')).toHaveLength(0);
    expect(calls('arc')).toHaveLength(0);
    expect(calls('stroke')).toHaveLength(1);
  });

  it('candidates are drawn before players', () => {
    const { view, ops } = setup();
    view.draw(tracker([{ pose: simplePose(100, 240), progress: 0 }], [slot({ number: 0 })]), NAMES, COLORS);
    const styles = ops.filter((o) => o.kind === 'set' && o.name === 'strokeStyle').map((o) => (o as { value: unknown }).value);
    expect(styles).toEqual(['rgba(255,255,255,0.45)', COLORS[0]]);
  });
});
