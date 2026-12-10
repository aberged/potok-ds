import { describe, expect, it } from 'vitest';
import { MESSAGE } from './config';
import { canSendMessage, normalizeMessage } from './messages';

describe('normalizeMessage', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeMessage('  hej   tamo \n kako ')).toBe('hej tamo kako');
  });

  it('drops control characters', () => {
    expect(normalizeMessage('hej\u0000\u001ftamo')).toBe('hej tamo');
  });

  it('keeps a message inside the limit', () => {
    expect(normalizeMessage('a'.repeat(300))).toBe('a'.repeat(MESSAGE.maxLength));
    expect(normalizeMessage('a'.repeat(MESSAGE.maxLength))).toBe('a'.repeat(MESSAGE.maxLength));
  });

  it('never cuts an emoji in half', () => {
    const emoji = '🐟';
    const text = normalizeMessage(emoji.repeat(MESSAGE.maxLength + 5));

    expect(Array.from(text)).toHaveLength(MESSAGE.maxLength);
    expect(text.endsWith(emoji)).toBe(true);
  });

  it('reads blank text as nothing to send', () => {
    expect(normalizeMessage('')).toBe('');
    expect(normalizeMessage('   ')).toBe('');
    expect(normalizeMessage(' \n\t ')).toBe('');
  });
});

describe('canSendMessage', () => {
  it('holds the cooldown between two messages', () => {
    expect(canSendMessage(0, 10_000)).toBe(true);
    expect(canSendMessage(10_000, 10_000)).toBe(false);
    expect(canSendMessage(10_000, 10_000 + MESSAGE.cooldownMs - 1)).toBe(false);
    expect(canSendMessage(10_000, 10_000 + MESSAGE.cooldownMs)).toBe(true);
  });
});
