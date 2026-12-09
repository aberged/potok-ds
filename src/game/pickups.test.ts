import { describe, expect, it } from 'vitest';
import {
  createPickups,
  dropOnAnchor,
  hidePickup,
  moveToFreeAnchor,
  pickupPhase,
  respawnMs,
} from './pickups';
import type { PickupKind, WorldPickup } from './world';

function anchor(id: number, x: number, z: number, kind: PickupKind = 'common'): WorldPickup {
  return { id, x, z, kind, phase: 0, scale: 1 };
}

const anchors = [anchor(0, 0, 0), anchor(1, 10, 0), anchor(2, 20, 0), anchor(3, 30, 0)];

describe('arena drops', () => {
  it('starts one visible drop on every anchor', () => {
    const drops = createPickups(anchors);

    expect(drops.map((drop) => drop.anchor)).toEqual([0, 1, 2, 3]);
    expect(drops.map((drop) => `${drop.x}:${drop.z}`)).toEqual(['0:0', '10:0', '20:0', '30:0']);
    expect(drops.every((drop) => drop.awayUntil === 0)).toBe(true);
    expect(drops.every((drop) => pickupPhase(drop.awayUntil, 1_000) === 'here')).toBe(true);
  });

  it('tells a gone drop from one that just came back', () => {
    expect(pickupPhase(150, 100)).toBe('away');
    expect(pickupPhase(150, 149)).toBe('away');
    expect(pickupPhase(150, 150)).toBe('back');
    expect(pickupPhase(150, 900)).toBe('back');
    expect(pickupPhase(0, 900)).toBe('here');
  });

  it('waits longer for a golden drop', () => {
    const [common, golden] = createPickups([anchor(0, 0, 0), anchor(1, 1, 1, 'golden')]);
    expect(common && golden).toBeTruthy();
    if (!common || !golden) {
      return;
    }

    hidePickup(common, 1_000);
    hidePickup(golden, 1_000);

    expect(common.awayUntil).toBe(1_000 + respawnMs('common'));
    expect(golden.awayUntil).toBe(1_000 + respawnMs('golden'));
    expect(respawnMs('golden')).toBeGreaterThan(respawnMs('common'));
  });
});

describe('moveToFreeAnchor', () => {
  it('never comes back to the spot it was taken from', () => {
    const drops = createPickups(anchors);
    const [taken, first, second, third] = drops;
    if (!taken || !first || !second || !third) {
      throw new Error('missing drop');
    }

    // Drops 0 and 2 are gone, so only anchors 1 and 3 are on the water and the
    // free one is the anchor of drop 2.
    hidePickup(taken, 0);
    hidePickup(second, 0);
    moveToFreeAnchor(drops, taken, anchors, () => 0);

    expect(taken.anchor).toBe(2);
    expect(taken.x).toBe(20);
    expect(taken.z).toBe(0);
    expect(dropOnAnchor(drops, 2)).toBe(taken);
    expect(dropOnAnchor(drops, 0)).toBeUndefined();
    expect(dropOnAnchor(drops, 1)).toBe(first);
    expect(dropOnAnchor(drops, 3)).toBe(third);
  });

  it('skips anchors of drops still on the water', () => {
    const drops = createPickups(anchors);
    const [taken, first, second, third] = drops;
    if (!taken || !first || !second || !third) {
      throw new Error('missing drop');
    }

    // Only anchor 1 stays taken, so free anchors are 2 and 3; a random close to
    // one takes the last of them.
    hidePickup(taken, 0);
    hidePickup(second, 0);
    hidePickup(third, 0);
    moveToFreeAnchor(drops, taken, anchors, () => 0.999);

    expect(taken.anchor).toBe(3);
    expect(dropOnAnchor(drops, 1)).toBe(first);
  });

  it('stays put when every other anchor is taken', () => {
    const drops = createPickups(anchors);
    const taken = drops[0];
    if (!taken) {
      throw new Error('missing drop');
    }

    hidePickup(taken, 0);
    moveToFreeAnchor(drops, taken, anchors, () => 0);

    expect(taken.anchor).toBe(0);
    expect(taken.x).toBe(0);
  });

  it('keeps the kind of the drop', () => {
    const goldenAnchors = [anchor(0, 0, 0, 'golden'), anchor(1, 10, 0), anchor(2, 20, 0)];
    const drops = createPickups(goldenAnchors);
    const [golden, neighbour] = drops;
    if (!golden || !neighbour) {
      throw new Error('missing drop');
    }

    // Anchor 2 is the only one on the water, so the free anchor is 1.
    hidePickup(golden, 0);
    hidePickup(neighbour, 0);
    moveToFreeAnchor(drops, golden, goldenAnchors, () => 0);

    expect(golden.kind).toBe('golden');
    expect(golden.anchor).toBe(1);
  });
});
