import type { PlayerAction, PlayerInput } from '../locomotion/playerInput.js';

export interface KeyBinding {
  gallop: string;
  left: string;
  right: string;
  jump: string;
  /** Optional: bindings without it have no bite key. */
  bite?: string;
  /** Optional: bindings without it have no hit key. Held down it is both arms up. */
  hit?: string;
}

/** Keyboard fallback for testing without a camera (KeyboardEvent.code). */
export const KEY_BINDINGS: readonly KeyBinding[] = [
  { gallop: 'KeyW', left: 'KeyA', right: 'KeyD', jump: 'KeyS', bite: 'KeyQ', hit: 'KeyE' },
  { gallop: 'KeyI', left: 'KeyJ', right: 'KeyL', jump: 'KeyK', bite: 'KeyU', hit: 'KeyO' },
  { gallop: 'ArrowUp', left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowDown', bite: 'Period', hit: 'Slash' },
  { gallop: 'Numpad8', left: 'Numpad4', right: 'Numpad6', jump: 'Numpad5', bite: 'Numpad7', hit: 'Numpad9' },
];

/**
 * Holds the key state. Testable without the DOM: `attach` wires
 * `press`/`release` to real keyboard events.
 */
export class KeyboardInput {
  private readonly down = new Set<string>();
  private readonly jumpQueued = new Set<number>();
  /** The last bite or hit key pressed per player and not read yet. */
  private readonly actionQueued = new Map<number, PlayerAction>();

  constructor(private readonly bindings: readonly KeyBinding[] = KEY_BINDINGS) {}

  attach(target: Window): () => void {
    const onDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (this.isBound(e.code)) e.preventDefault();
      if (!e.repeat) this.press(e.code);
    };
    const onUp = (e: KeyboardEvent) => this.release(e.code);
    const onBlur = () => this.down.clear();
    target.addEventListener('keydown', onDown);
    target.addEventListener('keyup', onUp);
    target.addEventListener('blur', onBlur);
    return () => {
      target.removeEventListener('keydown', onDown);
      target.removeEventListener('keyup', onUp);
      target.removeEventListener('blur', onBlur);
    };
  }

  press(code: string): void {
    this.down.add(code);
    this.bindings.forEach((b, i) => {
      if (b.jump === code) this.jumpQueued.add(i);
      if (b.bite === code) this.actionQueued.set(i, { kind: 'bite', direction: 'front' });
      if (b.hit === code) this.actionQueued.set(i, { kind: 'hit', direction: 'front' });
    });
  }

  release(code: string): void {
    this.down.delete(code);
  }

  /** Input for player `index`, or null when none of their keys is in use. */
  read(index: number): PlayerInput | null {
    const b = this.bindings[index];
    if (!b) return null;
    const jump = this.jumpQueued.delete(index);
    const action = this.actionQueued.get(index) ?? null;
    this.actionQueued.delete(index);
    const gallop = this.down.has(b.gallop);
    const steer = (this.down.has(b.right) ? 1 : 0) - (this.down.has(b.left) ? 1 : 0);
    const armsUp = b.hit !== undefined && this.down.has(b.hit);
    if (!gallop && steer === 0 && !jump && !action && !armsUp) return null;
    return { drive: gallop ? 1 : 0, steer, jump, action, ...(armsUp && { armsUp: true }) };
  }

  private isBound(code: string): boolean {
    return this.bindings.some(
      (b) => b.gallop === code || b.left === code || b.right === code || b.jump === code || b.bite === code || b.hit === code,
    );
  }
}
