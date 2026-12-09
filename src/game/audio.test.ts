import { describe, expect, it } from 'vitest';
import { pickupTone } from './audio';

describe('pickupTone', () => {
  it('starts at the base tone of each kind of drop', () => {
    expect(pickupTone(0, false)).toBe(440);
    expect(pickupTone(0, true)).toBe(660);
  });

  it('climbs with the chain', () => {
    expect(pickupTone(3, false)).toBeGreaterThan(pickupTone(1, false));
    expect(pickupTone(3, true)).toBeGreaterThan(pickupTone(1, true));
  });

  it('stops climbing on a very long chain', () => {
    const capped = pickupTone(24, false);
    expect(pickupTone(400, false)).toBe(capped);
  });

  it('survives a broken chain value', () => {
    expect(pickupTone(Number.NaN, false)).toBe(440);
    expect(pickupTone(-5, false)).toBe(440);
    expect(pickupTone(2.4, true)).toBe(pickupTone(2, true));
  });
});
