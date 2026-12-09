import { describe, expect, it } from 'vitest';
import { WORLD } from './config';
import { findSpawn, generateWorld, isInsideRock, resolvePosition } from './world';

describe('generateWorld', () => {
  const layout = generateWorld(20261209);

  it('is deterministic for the same seed', () => {
    expect(generateWorld(20261209)).toEqual(layout);
    expect(generateWorld(42)).not.toEqual(layout);
  });

  it('creates the expected amount of content', () => {
    expect(layout.rocks).toHaveLength(20);
    expect(layout.pickups).toHaveLength(36);
    expect(layout.pickups.filter((pickup) => pickup.kind === 'golden')).toHaveLength(6);
    expect(layout.spawnPoints).toHaveLength(12);
    expect(layout.trees.length).toBeGreaterThan(20);
    expect(layout.bankRocks.length).toBeGreaterThan(20);
    expect(layout.lilies.length).toBeGreaterThan(10);
    expect(layout.leaves.length).toBeGreaterThan(10);
  });

  it('keeps rocks and pickups inside the playable river', () => {
    for (const rock of layout.rocks) {
      expect(Math.abs(rock.x)).toBeLessThanOrEqual(WORLD.playX + 1);
      expect(Math.abs(rock.z)).toBeLessThanOrEqual(WORLD.playZ + 1);
      expect(rock.radius).toBeGreaterThan(0);
    }

    for (const pickup of layout.pickups) {
      expect(Math.abs(pickup.x)).toBeLessThanOrEqual(WORLD.playX);
      expect(Math.abs(pickup.z)).toBeLessThanOrEqual(WORLD.playZ);
      expect(isInsideRock(pickup.x, pickup.z, 1.1, layout.rocks)).toBe(false);
    }
  });

  it('places every spawn clear of rocks', () => {
    for (let playerId = 1; playerId <= 40; playerId += 1) {
      const spawn = findSpawn(layout, playerId);
      expect(isInsideRock(spawn.x, spawn.z, WORLD.fishRadius + 0.2, layout.rocks)).toBe(false);
      expect(Math.abs(spawn.x)).toBeLessThanOrEqual(WORLD.playX);
      expect(Math.abs(spawn.z)).toBeLessThanOrEqual(WORLD.playZ);
    }
  });
});

describe('resolvePosition', () => {
  it('clamps outside the arena', () => {
    const resolved = resolvePosition(WORLD.playX + 100, -WORLD.playZ - 100, 0.7, []);
    expect(resolved.x).toBe(WORLD.playX);
    expect(resolved.z).toBe(-WORLD.playZ);
  });

  it('pushes a fish out of a rock', () => {
    const resolved = resolvePosition(0.5, 0, 0.7, [
      { x: 0, z: 0, radius: 2, height: 2, rotation: 0, tint: 0.5 },
    ]);
    expect(Math.hypot(resolved.x, resolved.z)).toBeGreaterThanOrEqual(2.7 - 0.001);
  });
});
