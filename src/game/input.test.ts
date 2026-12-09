import { describe, expect, it } from 'vitest';
import { screenAxesToWorld } from './input';

describe('screenAxesToWorld', () => {
  it('maps W to the top-left of the isometric view', () => {
    const world = screenAxesToWorld(0, 1);
    expect(world.x).toBeCloseTo(-Math.SQRT1_2);
    expect(world.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('maps D to the top-right of the isometric view', () => {
    const world = screenAxesToWorld(1, 0);
    expect(world.x).toBeCloseTo(Math.SQRT1_2);
    expect(world.z).toBeCloseTo(-Math.SQRT1_2);
  });

  it('keeps a neutral input neutral', () => {
    const world = screenAxesToWorld(0, 0);
    expect(Math.abs(world.x)).toBe(0);
    expect(Math.abs(world.z)).toBe(0);
  });
});
