// The text rules for a message: one sanitizer and one cooldown, shared by the
// HUD input, the wire format and the bubble above the fish.

import { MESSAGE } from './config';

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const WHITESPACE = /\s+/g;

/**
 * Cleans a message for the room: no control characters, no runs of whitespace
 * and at most `MESSAGE.maxLength` characters. Empty means there is nothing to
 * send.
 *
 * The cap counts code points, not UTF-16 units, so a message never ends in half
 * an emoji. Nothing here escapes HTML: the text only ever reaches a canvas and
 * an `input`, never `innerHTML`.
 */
export function normalizeMessage(raw: string): string {
  const text = raw.replace(CONTROL_CHARS, ' ').replace(WHITESPACE, ' ').trim();
  if (text.length === 0) {
    return '';
  }

  const points = Array.from(text);
  if (points.length <= MESSAGE.maxLength) {
    return text;
  }

  return points.slice(0, MESSAGE.maxLength).join('').trimEnd();
}

/** Messages are rate limited like the rest: one send, one message. */
export function canSendMessage(lastAt: number, now: number): boolean {
  return lastAt <= 0 || now - lastAt >= MESSAGE.cooldownMs;
}
