import { describe, expect, it } from 'vitest';
import { PLAYER, RULES, WORLD } from './config';
import {
  advancePosition,
  channelCurrent,
  currentAt,
  dragBlockedSwim,
  findSpawn,
  generateWorld,
  isInsideRock,
  nearestAnchor,
  resolvePosition,
  slowFactorAt,
  type WorldLayout,
} from './world';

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

  it('creates three whirls and two rapids inside the river', () => {
    expect(layout.currents).toHaveLength(5);
    expect(layout.currents.filter((zone) => zone.kind === 'whirl')).toHaveLength(3);
    expect(layout.currents.filter((zone) => zone.kind === 'rapid')).toHaveLength(2);

    for (const zone of layout.currents) {
      expect(zone.radius).toBeGreaterThan(0);
      expect(Math.abs(zone.x)).toBeLessThan(WORLD.playX);
      expect(Math.abs(zone.z)).toBeLessThan(WORLD.playZ);
    }
  });

  it('puts six fishermen on the two banks, clear of the water', () => {
    expect(layout.fishers).toHaveLength(6);
    expect(layout.fishers.filter((fisher) => fisher.side === -1)).toHaveLength(3);
    expect(layout.fishers.filter((fisher) => fisher.side === 1)).toHaveLength(3);

    for (const fisher of layout.fishers) {
      expect(Math.abs(fisher.x)).toBeGreaterThan(WORLD.waterWidth / 2);
      expect(Math.abs(fisher.x)).toBeLessThan(WORLD.waterWidth / 2 + 10);
      expect(Math.abs(fisher.z)).toBeLessThanOrEqual(WORLD.playZ);
      expect(Math.sign(fisher.x)).toBe(fisher.side);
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

describe('advancePosition', () => {
  it('moves freely in open water', () => {
    const moved = advancePosition(0, 0, 5, -4, 0.016, WORLD.fishRadius, []);

    expect(moved.x).toBeCloseTo(0.08);
    expect(moved.z).toBeCloseTo(-0.064);
    expect(moved.blockedX).toBe(false);
    expect(moved.blockedZ).toBe(false);
  });

  it('stops at the bank but still slides along it', () => {
    // Pushed into the left bank while also moving downstream.
    const moved = advancePosition(-WORLD.playX, 0, -4, 6, 0.05, WORLD.fishRadius, []);

    expect(moved.x).toBe(-WORLD.playX);
    expect(moved.z).toBeCloseTo(0.3);
    expect(moved.blockedX).toBe(true);
    expect(moved.blockedZ).toBe(false);
  });

  it('reports the two axes apart at a corner', () => {
    const moved = advancePosition(-WORLD.playX, WORLD.playZ, -4, 6, 0.05, WORLD.fishRadius, []);

    expect(moved.x).toBe(-WORLD.playX);
    expect(moved.z).toBe(WORLD.playZ);
    expect(moved.blockedX).toBe(true);
    expect(moved.blockedZ).toBe(true);
  });

  it('cannot dash through a rock in one frame', () => {
    const rock = { x: 0, z: 0, radius: 1.6, height: 2, rotation: 0, tint: 0.5 };
    const moved = advancePosition(-6, 0, 40, 0, 0.1, WORLD.fishRadius, [rock]);

    expect(Math.hypot(moved.x, moved.z)).toBeGreaterThanOrEqual(rock.radius + WORLD.fishRadius - 0.001);
  });
});

describe('dragBlockedSwim', () => {
  it('keeps all of the speed when nothing was in the way', () => {
    expect(dragBlockedSwim(6, 6, false)).toBe(6);
  });

  it('drops most of the speed when the fish swims into the obstacle', () => {
    expect(dragBlockedSwim(6, 9, true)).toBeCloseTo(6 * PLAYER.bumpDrag);
    expect(dragBlockedSwim(-6, -9, true)).toBeCloseTo(-6 * PLAYER.bumpDrag);
  });

  it('does not pin a fish swimming away from a stream that presses it on', () => {
    // Against the downstream bank: the fish swims upstream (-), while the
    // stream and a rapid push downstream (+).
    expect(dragBlockedSwim(-1.2, 5.6, true)).toBe(-1.2);
  });

  it('lets a fish swim out of a stream pressed against the bank', () => {
    const flow = RULES.currentStrength + 3;
    const wall: number = WORLD.playZ;
    const delta = 1 / 60;
    let swim = 0;
    let z: number = wall;

    for (let frame = 0; frame < 120; frame += 1) {
      swim = Math.max(-PLAYER.maxSpeed, swim - PLAYER.acceleration * delta);
      const drift = swim + flow;
      const moved = advancePosition(0, z, 0, drift, delta, WORLD.fishRadius, []);
      swim = dragBlockedSwim(swim, drift, moved.blockedZ);
      z = moved.z;

      if (z < wall - 1) {
        break;
      }
    }

    expect(z).toBeLessThan(wall - 1);
  });
});

describe('stream', () => {
  const layout = generateWorld(20261209);

  it('runs downstream and calms down toward the banks', () => {
    expect(channelCurrent(0).z).toBe(RULES.currentStrength);
    expect(channelCurrent(0).z).toBeGreaterThan(channelCurrent(WORLD.playX - 3).z);
    expect(channelCurrent(WORLD.playX).z).toBe(0);
    expect(channelCurrent(-6)).toEqual(channelCurrent(6));
    expect(channelCurrent(0).x).toBe(0);
  });

  it('adds the stream and the zones together', () => {
    const still: WorldLayout = { ...layout, currents: [] };
    const whirl: WorldLayout = {
      ...layout,
      currents: [{ kind: 'whirl', x: 0, z: 0, radius: 10, strength: 3 }],
    };

    const calm = currentAt(still, 3, 4);
    const spun = currentAt(whirl, 3, 4);

    expect(calm.x).toBe(0);
    expect(calm.z).toBeGreaterThan(0);
    // The whirl only turns: its push is perpendicular to the radius.
    const tangentX = spun.x - calm.x;
    const tangentZ = spun.z - calm.z;
    expect(Math.hypot(tangentX, tangentZ)).toBeGreaterThan(0.5);
    expect(Math.abs(tangentX * 3 + tangentZ * 4) / 5).toBeLessThan(1e-9);
  });

  it('never carries a fish faster than the drift limit', () => {
    const rapid: WorldLayout = {
      ...layout,
      currents: [{ kind: 'rapid', x: 0, z: 0, radius: 20, strength: 999 }],
    };

    const flow = currentAt(rapid, 0, 0);
    expect(Math.hypot(flow.x, flow.z)).toBeCloseTo(RULES.maxDriftSpeed, 5);
  });

  it('drags a fish that crosses a lily pad', () => {
    const lily = layout.lilies[0];
    if (!lily) {
      throw new Error('missing lily');
    }

    expect(slowFactorAt(layout, lily.x, lily.z)).toBeCloseTo(RULES.lilySlow);
    expect(slowFactorAt(layout, WORLD.playX, -WORLD.playZ)).toBe(1);
  });
});

describe('nearestAnchor', () => {
  const layout = generateWorld(20261209);

  it('names the anchor closest to the fish', () => {
    const target = layout.pickups[5];
    if (!target) {
      throw new Error('missing anchor');
    }

    expect(nearestAnchor(layout, target.x, target.z)).toBe(5);
  });

  it('has nothing to name without anchors', () => {
    expect(nearestAnchor({ ...layout, pickups: [] }, 0, 0)).toBe(-1);
  });
});
