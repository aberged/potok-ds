// The drops of the arena. A drop is taken by whoever reaches it first, waits a
// while and comes back on an anchor no other drop uses, so nobody camps a spot.
// Kept pure (no scene, no clock) so the rule can be tested.

import { RULES } from './config';
import type { PickupKind, WorldPickup } from './world';

export type ArenaPickup = {
  id: number;
  /** The anchor the drop sits on now; it changes when the drop comes back. */
  anchor: number;
  x: number;
  z: number;
  kind: PickupKind;
  phase: number;
  scale: number;
  /** `performance.now()` when it comes back; 0 while the drop lies on the water. */
  awayUntil: number;
};

/** `away` while it is gone, `back` on the first look after that, then `here`. */
export type PickupPhase = 'away' | 'back' | 'here';

/** One drop per anchor of the seeded world, all of them on the water. */
export function createPickups(anchors: readonly WorldPickup[]): ArenaPickup[] {
  return anchors.map((anchor) => ({
    id: anchor.id,
    anchor: anchor.id,
    x: anchor.x,
    z: anchor.z,
    kind: anchor.kind,
    phase: anchor.phase,
    scale: anchor.scale,
    awayUntil: 0,
  }));
}

/** An ordinary drop comes back sooner than a golden one. */
export function respawnMs(kind: PickupKind): number {
  return kind === 'golden' ? RULES.goldenRespawnMs : RULES.commonRespawnMs;
}

export function pickupPhase(awayUntil: number, now: number): PickupPhase {
  if (awayUntil <= 0) {
    return 'here';
  }

  return now < awayUntil ? 'away' : 'back';
}

export function hidePickup(drop: ArenaPickup, now: number): void {
  drop.awayUntil = now + respawnMs(drop.kind);
}

/** The drop standing on an anchor now, if any: the index in a `'k'` message. */
export function dropOnAnchor(drops: readonly ArenaPickup[], anchor: number): ArenaPickup | undefined {
  return drops.find((drop) => drop.anchor === anchor);
}

/**
 * Moves a drop that came back to an anchor no other drop on the water uses, and
 * never back to the one it was taken from. With every other drop out there, its
 * own anchor is the only free one, and there it stays.
 */
export function moveToFreeAnchor(
  drops: readonly ArenaPickup[],
  drop: ArenaPickup,
  anchors: readonly WorldPickup[],
  random: () => number,
): void {
  const taken = new Set<number>();
  for (const other of drops) {
    if (other !== drop && other.awayUntil <= 0) {
      taken.add(other.anchor);
    }
  }

  const free: number[] = [];
  for (const anchor of anchors) {
    if (anchor.id === drop.anchor || taken.has(anchor.id)) {
      continue;
    }
    free.push(anchor.id);
  }

  if (free.length === 0) {
    return;
  }

  const index = Math.min(free.length - 1, Math.floor(random() * free.length));
  const next = anchors[free[index] ?? drop.anchor];
  if (!next) {
    return;
  }

  drop.anchor = next.id;
  drop.x = next.x;
  drop.z = next.z;
}
