// The emote palette. Pure data, used both by the HUD buttons and by the bubble
// above a fish, so a glyph looks the same in both places.

import { EMOTE } from './config';

export const EMOTE_GLYPHS: readonly string[] = ['😀', '❤', '😮', '😡', '👍', '❓'];
export const EMOTE_LABELS: readonly string[] = ['Smeh', 'Srce', 'Vau', 'Ljut', 'Bravo', 'Pitanje'];

/** Puts any index inside the palette, so a bad message cannot paint nothing. */
export function clampEmote(index: number): number {
  if (!Number.isFinite(index)) {
    return 0;
  }

  return Math.min(EMOTE.count - 1, Math.max(0, Math.round(index)));
}

/** Emotes are rate limited like the rest: one press, one message. */
export function canEmote(lastAt: number, now: number): boolean {
  return lastAt <= 0 || now - lastAt >= EMOTE.cooldownMs;
}
