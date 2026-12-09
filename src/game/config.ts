// Central gameplay and rendering constants. Keeping the numbers here makes the
// simulation and the tests agree about the shape of the arena.

export const WORLD = {
  waterWidth: 48,
  waterLength: 150,
  playX: 21.5,
  playZ: 70,
  fishY: 0.62,
  fishRadius: 0.72,
  cameraOffset: { x: 26, y: 32, z: 26 },
  baseViewHeight: 38,
  minViewWidth: 26,
  pickupRadius: 0.95,
  maxScore: 1_000_000,
} as const;

export const PLAYER = {
  acceleration: 28,
  maxSpeed: 9,
  drag: 8,
  turnSpeed: 12,
  spawnClearance: 3,
} as const;

export const RULES = {
  commonScore: 1,
  goldenScore: 5,
  commonRespawnMs: 6_000,
  goldenRespawnMs: 12_000,
  scoreScaleScore: 240,
  scoreScaleMax: 0.35,
} as const;

export const NET = {
  stateHz: 12,
  interpolationMs: 120,
  staleMs: 3_000,
  // Potok allows 60 broadcasts a second per page. State messages take 12 and
  // every pickup one more, so 25 leaves room for a burst without hitting the
  // server's limit.
  maxSendPerSecond: 25,
  bucketSize: 20,
} as const;

export const HALL = {
  pageSize: 200,
  maxPages: 3,
  limit: 5,
  pendingKey: 'potok-hof-pending-v1',
  pendingLimit: 10,
} as const;

export const RENDER = {
  /** Frames a second while nobody plays: the start screen only needs a drift. */
  idleFps: 12,
} as const;
