import type { Translate } from '../pose/translate.js';
import type { PlayerSlot } from '../players/playerTracker.js';
import { escapeHtml } from '../pose/html.js';

/**
 * The parts of a sign-in screen every body-controlled game shares: the camera slot, the gesture hints and one
 * card per player. Texts come through `t` (keys slot.*, register.gesture*), names, colours and icons from the game.
 * The HTML is the same as Giddy Hop's start and loading screens use.
 */

export interface CardStatus {
  text: string;
  /** CSS state class of the card. */
  state: 'free' | 'registered' | 'ready' | 'missing';
}

/** What a player card says. */
export function cardStatus(slot: PlayerSlot | undefined, t: Translate): CardStatus {
  if (!slot) return { text: t('slot.free'), state: 'free' };
  if (slot.ready) return { text: t('slot.ready'), state: 'ready' };
  if (slot.kind === 'keyboard') return { text: t('slot.keyboard'), state: 'registered' };
  if (!slot.pose) return { text: t('slot.missing'), state: 'missing' };
  return { text: t('slot.registered'), state: 'registered' };
}

/** How a player number looks: name, card colour and icon (HTML, e.g. an SVG). */
export interface SignInPlayer {
  name: string;
  color: string;
  icon: string;
}

/** One card per player number (`players[n]` for number n), free or taken. */
export function slotCards(slots: readonly PlayerSlot[], maxPlayers: number, players: readonly SignInPlayer[], t: Translate): string {
  const cards: string[] = [];
  for (let n = 0; n < maxPlayers; n++) {
    const status = cardStatus(slots.find((s) => s.number === n), t);
    const { name, color, icon } = players[n];
    cards.push(
      `<div class="slot ${status.state}" style="--player:${color}">
           <div class="slot-name">${n + 1}. ${icon} ${escapeHtml(name)}</div><div class="slot-state">${status.text}</div>
         </div>`,
    );
  }
  return cards.join('');
}

/** The three sign-in gestures: join, ready, back. */
export function gestureHints(t: Translate): string {
  return `<ul class="gestures">
             <li>${t('register.gestureJoin')}</li>
             <li>${t('register.gestureReady')}</li>
             <li>${t('register.gestureBack')}</li>
           </ul>`;
}

/** Where the camera preview goes (mount it into `.camera-slot`), or the camera problem instead. */
export function cameraArea(problem: string | null): string {
  return problem ? `<p class="hint err">${escapeHtml(problem)}</p>` : '<div class="camera-slot"></div>';
}
