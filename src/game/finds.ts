// The finds of the arena: an accessory turns up on the water for a while and
// then goes. The schedule is computed from the group seed and the wall clock,
// so every member sees the same find at the same anchor without a server. Pure,
// so the timing can be tested.

import { FINDS } from './config';
import { accessoryIndexFor, clampAccessory } from './accessories';
import { hashString, mulberry32 } from './rng';

export type WorldFind = {
  /** Names the offer across clients: "<bucket>:<accessory>". */
  id: string;
  accessory: number;
  /** Index into `WorldLayout.pickups`, which is where the find stands. */
  anchor: number;
  /** Wall clock (`Date.now()`) in milliseconds. */
  appearsAt: number;
  expiresAt: number;
};

/**
 * The find on the water at `nowMs`, or `null` between two of them. The same
 * seed and moment always give the same answer, on every client.
 */
export function findAt(seed: number, nowMs: number, anchorCount: number): WorldFind | null {
  if (anchorCount < 1 || !Number.isFinite(nowMs)) {
    return null;
  }

  const bucket = Math.floor(nowMs / FINDS.bucketMs);
  const rng = mulberry32(hashString(`${seed}:finds:${bucket}`));

  // Every draw happens in the same order for the same bucket, so the schedule
  // does not depend on whether a find turned up.
  const present = rng() < FINDS.chance;
  const offset = rng() * Math.max(0, FINDS.bucketMs - FINDS.lifetimeMs);
  const accessory = accessoryIndexFor(rng());
  const anchor = Math.min(anchorCount - 1, Math.floor(rng() * anchorCount));

  const appearsAt = bucket * FINDS.bucketMs + Math.floor(offset);
  const expiresAt = appearsAt + FINDS.lifetimeMs;
  if (!present || nowMs < appearsAt || nowMs >= expiresAt) {
    return null;
  }

  return { id: `${bucket}:${accessory}`, accessory, anchor, appearsAt, expiresAt };
}

/**
 * The find a fish leaves behind by giving an accessory back: it lands on
 * `anchor`, lives as long as a scheduled find, and carries a name the whole
 * room shares, so a take hides the same offer everywhere.
 */
export function returnedFind(
  id: string,
  accessory: number,
  anchor: number,
  nowMs: number,
): WorldFind {
  const appearsAt = Number.isFinite(nowMs) ? nowMs : Date.now();
  const index = clampAccessory(accessory);

  return {
    id,
    accessory: index < 0 ? 0 : index,
    anchor: Math.max(0, Math.floor(anchor)),
    appearsAt,
    expiresAt: appearsAt + FINDS.lifetimeMs,
  };
}

/** How much of the find's life is left, from 1 to 0; 0 once it is gone. */
export function findLifeLeft(find: WorldFind, nowMs: number): number {
  const span = Math.max(1, find.expiresAt - find.appearsAt);
  return Math.min(1, Math.max(0, (find.expiresAt - nowMs) / span));
}