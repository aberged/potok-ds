import { describe, expect, it } from 'vitest';
import { EMOTE } from './config';
import { canEmote, clampEmote, EMOTE_GLYPHS, EMOTE_LABELS } from './emotes';

describe('emotes', () => {
  it('has a glyph and a label for every slot', () => {
    expect(EMOTE_GLYPHS).toHaveLength(EMOTE.count);
    expect(EMOTE_LABELS).toHaveLength(EMOTE.count);
    expect(EMOTE_GLYPHS.every((glyph) => glyph.length > 0)).toBe(true);
  });

  it('clamps any index into the palette', () => {
    expect(clampEmote(-3)).toBe(0);
    expect(clampEmote(99)).toBe(EMOTE.count - 1);
    expect(clampEmote(2.6)).toBe(3);
    expect(clampEmote(Number.NaN)).toBe(0);
  });

  it('holds the cooldown between two emotes', () => {
    expect(canEmote(0, 10_000)).toBe(true);
    expect(canEmote(10_000, 10_000)).toBe(false);
    expect(canEmote(10_000, 10_000 + EMOTE.cooldownMs - 1)).toBe(false);
    expect(canEmote(10_000, 10_000 + EMOTE.cooldownMs)).toBe(true);
  });
});
