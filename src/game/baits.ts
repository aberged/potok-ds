// The fishermen's baits: every fisherman casts on a schedule computed from the
// group seed and the wall clock, so the whole room sees the same float at the
// same spot. Pure, so the timing and the hit rule can be tested on their own.

import { BAIT, WORLD } from './config';
import { hashString, mulberry32, range } from './rng';
import { isInsideRock, type WorldFisher, type WorldLayout } from './world';

export type WorldBait = {
  /** Names the cast across clients: "<fisher>:<window>". */
  id: string;
  fisher: number;
  x: number;
  z: number;
  /** Wall clock (`Date.now()`) in milliseconds. */
  castStartAt: number;
  landsAt: number;
  expiresAt: number;
};

/** `cast` while the bait is in the air, `float` while it lies on the water. */
export type BaitPhase = 'cast' | 'float';

/** One bait as the scene draws it and the game checks it. */
export type BaitView = {
  id: string;
  fisher: number;
  x: number;
  z: number;
  phase: BaitPhase;
  /** `0..1` while the bait is in the air; `1` once it floats. */
  flight: number;
  expiresAt: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Where one cast lands: near the fisherman's bank and clear of the rocks. */
function landingSpot(
  layout: WorldLayout,
  fisher: WorldFisher,
  rng: () => number,
): { x: number; z: number } {
  let x = fisher.x;
  let z = fisher.z;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const reach = range(rng, BAIT.minReach, BAIT.maxReach);
    x = clamp(fisher.x - fisher.side * reach, -WORLD.playX + 0.5, WORLD.playX - 0.5);
    z = clamp(
      fisher.z + range(rng, -BAIT.spreadZ, BAIT.spreadZ),
      -WORLD.playZ + 1,
      WORLD.playZ - 1,
    );

    if (!isInsideRock(x, z, 0.6, layout.rocks)) {
      break;
    }
  }

  return { x, z };
}

/** The cast of one fisherman in one window, or `null` when the window is quiet. */
function castInWindow(
  layout: WorldLayout,
  fisher: WorldFisher,
  window: number,
  windowStart: number,
): WorldBait | null {
  const rng = mulberry32(hashString(`${layout.seed}:baits:${fisher.id}:${window}`));

  // Every draw happens in the same order for the same window, so the schedule
  // does not depend on whether a bait was thrown.
  const present = rng() < BAIT.chance;
  const offset = range(rng, 0, Math.max(0, BAIT.windowMs - BAIT.castMs - BAIT.floatMs));
  const spot = landingSpot(layout, fisher, rng);

  if (!present) {
    return null;
  }

  // A window is exactly long enough for one cast and its float, so no fisherman
  // has two baits on the water and none crosses into the next window.
  const castStartAt = windowStart + Math.floor(offset);
  return {
    id: `${fisher.id}:${window}`,
    fisher: fisher.id,
    x: spot.x,
    z: spot.z,
    castStartAt,
    landsAt: castStartAt + BAIT.castMs,
    expiresAt: castStartAt + BAIT.castMs + BAIT.floatMs,
  };
}

/** Every bait in the air or on the water at `nowMs`, on any client. */
export function baitsAt(layout: WorldLayout, nowMs: number): WorldBait[] {
  if (!Number.isFinite(nowMs) || layout.fishers.length === 0) {
    return [];
  }

  const window = Math.floor(nowMs / BAIT.windowMs);
  const windowStart = window * BAIT.windowMs;
  const baits: WorldBait[] = [];

  for (const fisher of layout.fishers) {
    const bait = castInWindow(layout, fisher, window, windowStart);
    if (bait && nowMs >= bait.castStartAt && nowMs < bait.expiresAt) {
      baits.push(bait);
    }
  }

  return baits;
}

/** The phase of one bait; `gone` before the cast and after the line is pulled in. */
export function baitPhase(bait: WorldBait, nowMs: number): BaitPhase | 'gone' {
  if (!Number.isFinite(nowMs) || nowMs < bait.castStartAt || nowMs >= bait.expiresAt) {
    return 'gone';
  }

  return nowMs < bait.landsAt ? 'cast' : 'float';
}

/** The bait as the scene and the game read it, or `null` once it is gone. */
export function baitView(bait: WorldBait, nowMs: number): BaitView | null {
  const phase = baitPhase(bait, nowMs);
  if (phase === 'gone') {
    return null;
  }

  const flight =
    phase === 'cast'
      ? clamp((nowMs - bait.castStartAt) / Math.max(1, BAIT.castMs), 0, 1)
      : 1;

  return {
    id: bait.id,
    fisher: bait.fisher,
    x: bait.x,
    z: bait.z,
    phase,
    flight,
    expiresAt: bait.expiresAt,
  };
}

/**
 * Whether a fish at `x`/`z` is on the hook: only a floating bait catches, and a
 * bait that is still in the air is out of reach.
 */
export function baitHit(x: number, z: number, view: BaitView): boolean {
  if (view.phase !== 'float') {
    return false;
  }

  const dx = x - view.x;
  const dz = z - view.z;
  return dx * dx + dz * dz <= BAIT.hitRadius * BAIT.hitRadius;
}
