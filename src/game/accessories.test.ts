import { describe, expect, it } from 'vitest';
import { ACCESSORY } from './config';
import {
  ACCESSORIES,
  accessoryGlyph,
  accessoryIndexFor,
  accessoryName,
  clampAccessory,
} from './accessories';

describe('accessories', () => {
  it('has a name and a glyph for every slot', () => {
    expect(ACCESSORIES).toHaveLength(ACCESSORY.count);
    expect(ACCESSORIES.map((item) => item.id)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(ACCESSORIES.every((item) => item.name.length > 0 && item.glyph.length > 0)).toBe(true);
    expect(ACCESSORIES.every((item) => item.weight > 0)).toBe(true);
  });

  it('clamps an index and keeps -1 for nothing', () => {
    expect(clampAccessory(-4)).toBe(-1);
    expect(clampAccessory(ACCESSORY.count)).toBe(-1);
    expect(clampAccessory(2.4)).toBe(2);
    expect(clampAccessory(Number.NaN)).toBe(-1);
  });

  it('names what it clamps', () => {
    expect(accessoryName(2)).toBe('Kruna');
    expect(accessoryGlyph(2)).toBe('👑');
    expect(accessoryName(-1)).toBe('Aksesoar');
  });

  it('picks every accessory from some roll, common ones more often', () => {
    const seen = new Map<number, number>();
    for (let step = 0; step < 1_000; step += 1) {
      const id = accessoryIndexFor(step / 1_000);
      seen.set(id, (seen.get(id) ?? 0) + 1);
    }

    expect([...seen.keys()].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    // The crown is the rarest (weight 1 against 3 and 4 for the others).
    expect(seen.get(2) ?? 0).toBeLessThan(seen.get(1) ?? 0);
    expect(seen.get(2) ?? 0).toBeLessThan(seen.get(0) ?? 0);
  });

  it('is deterministic and survives a broken roll', () => {
    expect(accessoryIndexFor(0.42)).toBe(accessoryIndexFor(0.42));
    expect(accessoryIndexFor(Number.NaN)).toBe(0);
    expect(accessoryIndexFor(1.9)).toBe(ACCESSORIES[ACCESSORIES.length - 1]?.id);
  });
});
