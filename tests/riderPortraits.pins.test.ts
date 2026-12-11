/**
 * Characterization tests: pin what RiderPortraits does today with hand-made
 * fakes for document, elements and canvas (no DOM library).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from './helpers/texts';
import { RiderPortraits } from '../src/ui/riderPortraits';
import { portraitCrop, type CropRect } from '../src/ui/portraitCrop';
import type { PlayerSlot } from '../src/players/playerTracker';
import type { DetectedPose, KeypointName } from '../src/pose/poseTypes';

type Call = { name: string; args: unknown[] };

function fakeCanvas(cw = 200, ch = 100) {
  const calls: Call[] = [];
  const rec = (name: string) => (...args: unknown[]) => void calls.push({ name, args });
  const ctx = { save: rec('save'), restore: rec('restore'), translate: rec('translate'), scale: rec('scale'), drawImage: rec('drawImage') };
  const canvas = {
    clientWidth: cw,
    clientHeight: ch,
    width: 300,
    height: 150,
    getContext: vi.fn(() => ctx),
    toDataURL: vi.fn((type: string, q: number) => `data:${type};q=${q}`),
  };
  return { canvas, calls };
}

function fakeDiv() {
  const style: Record<string, string> & { setProperty: (k: string, v: string) => void } = {
    setProperty(k: string, v: string) {
      style[k] = v;
    },
  } as never;
  const classes = new Set<string>();
  const toggles: [string, boolean][] = [];
  const { canvas, calls } = fakeCanvas();
  const el = {
    className: '',
    innerHTML: '',
    style,
    classList: {
      toggle: (c: string, on: boolean) => {
        toggles.push([c, on]);
        if (on) classes.add(c);
        else classes.delete(c);
      },
      contains: (c: string) => classes.has(c),
    },
    querySelector: (sel: string) => (sel === 'canvas' ? canvas : null),
    remove: vi.fn(),
  };
  return { el, canvas, calls, toggles };
}

let divs: ReturnType<typeof fakeDiv>[] = [];
beforeEach(() => {
  divs = [];
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      if (tag !== 'div') throw new Error(`unexpected element ${tag}`);
      const d = fakeDiv();
      divs.push(d);
      return d.el;
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const COLORS = ['#e63946', '#2a9df4', '#2ec27e'];
/** The game's icons (Giddy Hop: horse SVGs); RiderPortraits inserts them as they are. */
const ICONS = ['<svg class="icon">1</svg>', '<svg class="icon">2</svg>', '<svg class="icon">3</svg>'];

function setup(videoW = 1280, videoH = 720) {
  const container = { appendChild: vi.fn() };
  const video = { videoWidth: videoW, videoHeight: videoH };
  const portraits = new RiderPortraits(container as unknown as HTMLElement, video as unknown as HTMLVideoElement, t);
  return { portraits, container, video };
}

const pose = (points: Partial<Record<KeypointName, [number, number]>>): DetectedPose => ({
  trackId: 1,
  center: { x: 0.5, y: 0.5 },
  keypoints: Object.fromEntries(Object.entries(points).map(([k, [x, y]]) => [k, { x, y, score: 0.9 }])),
});
const child = (x: number, y = 300) => pose({ nose: [x, y - 60], left_shoulder: [x - 60, y], right_shoulder: [x + 60, y] });
const poseSlot = (p: DetectedPose | null) => ({ kind: 'pose', pose: p }) as unknown as PlayerSlot;
const keyboardSlot = () => ({ kind: 'keyboard', pose: null }) as unknown as PlayerSlot;

describe('RiderPortraits – cards', () => {
  it('one card per name with --player colour, horse icon, "Du reitest" text and escaped name', () => {
    const { portraits, container } = setup();
    expect(portraits.visible).toBe(false);
    portraits.show(['Blitz', '<b>Tom & "Jo"</b>'], COLORS, ICONS);
    expect(portraits.visible).toBe(true);
    expect(divs).toHaveLength(2);
    expect(container.appendChild).toHaveBeenCalledTimes(2);
    const { el } = divs[1];
    expect(el.className).toBe('portrait');
    expect(el.style['--player']).toBe(COLORS[1]);
    expect(el.innerHTML).toContain('<div class="portrait-frame"><canvas></canvas><div class="portrait-horse">');
    expect(el.innerHTML).toContain(ICONS[1]);
    expect(el.innerHTML).toContain('<div class="portrait-name">Du reitest ');
    expect(el.innerHTML).toContain('&#60;b&#62;Tom &#38; &#34;Jo&#34;&#60;/b&#62;');
    expect(el.innerHTML).not.toContain('<b>');
  });

  it('show() replaces earlier cards; hide() removes them', () => {
    const { portraits } = setup();
    portraits.show(['A'], COLORS, ICONS);
    const first = divs[0];
    portraits.show(['B', 'C'], COLORS, ICONS);
    expect(first.el.remove).toHaveBeenCalledTimes(1);
    portraits.hide();
    expect(divs[1].el.remove).toHaveBeenCalled();
    expect(divs[2].el.remove).toHaveBeenCalled();
    expect(portraits.visible).toBe(false);
  });

  it('layout() positions each card in pixels', () => {
    const { portraits } = setup();
    portraits.show(['A', 'B'], COLORS, ICONS);
    portraits.layout([{ x: 1, y: 2, w: 300, h: 200 }]);
    expect(divs[0].el.style).toMatchObject({ left: '1px', top: '2px', width: '300px', height: '200px' });
    expect(divs[1].el.style.left).toBeUndefined();
  });
});

describe('RiderPortraits – drawing', () => {
  it('a keyboard rider gets class no-picture and nothing is drawn', () => {
    const { portraits } = setup();
    portraits.show(['A'], COLORS, ICONS);
    portraits.draw([keyboardSlot()]);
    expect(divs[0].toggles).toEqual([['no-picture', true]]);
    expect(divs[0].canvas.getContext).not.toHaveBeenCalled();
    // The backing store is still sized to the CSS size.
    expect([divs[0].canvas.width, divs[0].canvas.height]).toEqual([200, 100]);
  });

  it('a pose rider: mirrored draw with source x = videoW − crop.x − crop.w', () => {
    const { portraits, video } = setup();
    portraits.show(['A'], COLORS, ICONS);
    const p = child(400);
    portraits.draw([poseSlot(p)]);
    const c = portraitCrop(p, 1280, 720, 200 / 100)!;
    expect(divs[0].toggles).toEqual([['no-picture', false]]);
    expect(divs[0].calls).toEqual([
      { name: 'save', args: [] },
      { name: 'translate', args: [200, 0] },
      { name: 'scale', args: [-1, 1] },
      { name: 'drawImage', args: [video, 1280 - c.x - c.w, c.y, c.w, c.h, 0, 0, 200, 100] },
      { name: 'restore', args: [] },
    ]);
  });

  it('the crop follows the child at rate 0.2 per frame', () => {
    const { portraits } = setup();
    portraits.show(['A'], COLORS, ICONS);
    const a = portraitCrop(child(400), 1280, 720, 2)!;
    const b = portraitCrop(child(800, 350), 1280, 720, 2)!;
    portraits.draw([poseSlot(child(400))]);
    portraits.draw([poseSlot(child(800, 350))]);
    const lerp = (k: keyof CropRect) => a[k] + (b[k] - a[k]) * 0.2;
    const args = divs[0].calls.filter((c) => c.name === 'drawImage')[1].args;
    expect(args[1]).toBeCloseTo(1280 - lerp('x') - lerp('w'), 9);
    expect(args.slice(2, 5) as number[]).toEqual([lerp('y'), lerp('w'), lerp('h')].map((v) => expect.closeTo(v, 9)));
  });

  it('once a picture was seen, a lost pose keeps the last crop (still drawn, no no-picture)', () => {
    const { portraits } = setup();
    portraits.show(['A'], COLORS, ICONS);
    portraits.draw([poseSlot(child(400))]);
    portraits.draw([poseSlot(null)]);
    expect(divs[0].toggles).toEqual([['no-picture', false], ['no-picture', false]]);
    expect(divs[0].calls.filter((c) => c.name === 'drawImage')).toHaveLength(2);
  });

  it('no picture before the video has a size', () => {
    const { portraits, video } = setup(0, 0);
    portraits.show(['A'], COLORS, ICONS);
    portraits.draw([poseSlot(child(400))]);
    expect(divs[0].toggles).toEqual([['no-picture', true]]);
    video.videoWidth = 1280;
    video.videoHeight = 720;
    portraits.draw([poseSlot(child(400))]);
    expect(divs[0].toggles.at(-1)).toEqual(['no-picture', false]);
  });

  it('cards with zero CSS size are skipped entirely', () => {
    const { portraits } = setup();
    portraits.show(['A'], COLORS, ICONS);
    divs[0].canvas.clientWidth = 0;
    portraits.draw([poseSlot(child(400))]);
    expect(divs[0].toggles).toEqual([]);
    expect(divs[0].canvas.width).toBe(300);
  });

  it('cards are matched to slots by index (race order)', () => {
    const { portraits } = setup();
    portraits.show(['A', 'B'], COLORS, ICONS);
    portraits.draw([keyboardSlot(), poseSlot(child(400))]);
    expect(divs[0].toggles).toEqual([['no-picture', true]]);
    expect(divs[1].toggles).toEqual([['no-picture', false]]);
  });
});

describe('RiderPortraits – snapshot', () => {
  it('JPEG (quality 0.85) for riders with a picture, null for keyboard riders', () => {
    const { portraits } = setup();
    portraits.show(['A', 'B'], COLORS, ICONS);
    expect(portraits.snapshot()).toEqual([null, null]);
    portraits.draw([poseSlot(child(400)), keyboardSlot()]);
    expect(portraits.snapshot()).toEqual(['data:image/jpeg;q=0.85', null]);
    expect(divs[1].canvas.toDataURL).not.toHaveBeenCalled();
  });
});
