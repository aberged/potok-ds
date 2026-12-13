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
  /** What is left of the swim speed after a fish bumps into a bank or a rock. */
  bumpDrag: 0.28,
} as const;

export const DASH = {
  /** Speed of a dash on its own; the stream is added on top. */
  speed: 17,
  durationMs: 170,
  /**
   * One cooldown for both a press and a held key, so the dash is a rhythm:
   * about fifty boosts a minute, and holding Space keeps that beat going.
   */
  cooldownMs: 1_200,
} as const;

export const RULES = {
  commonScore: 1,
  goldenScore: 5,
  commonRespawnMs: 6_000,
  goldenRespawnMs: 12_000,
  scoreScaleScore: 240,
  scoreScaleMax: 0.35,
  // Drops taken one after another inside this window build a chain. Every
  // `comboStep` drops raise the multiplier by one, up to `comboMax`.
  comboWindowMs: 2_600,
  comboStep: 3,
  comboMax: 5,
  // The stream carries a fish downstream, strongest in the middle. Lily pads
  // drag on it, so the calm water near the banks costs speed.
  currentStrength: 2.2,
  maxDriftSpeed: 14,
  lilySlow: 0.62,
  /** What giving one accessory back to the stream pays, flat and without combo. */
  returnScore: 15,
  /** What a bait takes from the score; the score never drops below zero. */
  baitPenalty: 3,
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

export const EMOTE = {
  /** Glyphs in the palette; the HUD keys are 1 to `count`. */
  count: 6,
  cooldownMs: 1_200,
  showMs: 2_400,
} as const;

export const MESSAGE = {
  /** Characters a message may hold; the input, the counter and the bubble agree. */
  maxLength: 128,
  /** How long the speech bubble stays above the fish. */
  showMs: 5_000,
  /** One message per this window, so a held Enter cannot flood the room. */
  cooldownMs: 1_500,
} as const;

export const LOOK = {
  /** Fish hues, in degrees. The water is teal, so that band is left out. */
  palette: [4, 26, 48, 90, 130, 205, 232, 262, 300, 336],
  /** Labels for the colour picker. */
  names: [
    'Crvena',
    'Narandžasta',
    'Zlatna',
    'Limeta',
    'Zelena',
    'Plava',
    'Indigo',
    'Ljubičasta',
    'Roze',
    'Magenta',
  ],
  /** Where the wardrobes of the profiles are kept in `localStorage`. */
  storageKey: 'potok-look-v1',
} as const;

export const ACCESSORY = {
  /** How many accessories there are; the list itself is in `accessories.ts`. */
  count: 6,
} as const;

export const FINDS = {
  /** One offer per bucket of this length; a bucket fits exactly one lifetime. */
  bucketMs: 120_000,
  /**
   * How long a find stays on the water before it goes. A find lands on a random
   * anchor of the arena, so it needs long enough for a fish to swim to the HUD
   * pointer that names it.
   */
  lifetimeMs: 60_000,
  /** Share of the buckets that hold a find at all. */
  chance: 0.9,
} as const;

export const RETURN = {
  /**
   * One accessory goes back per this window, so a held key cannot turn the
   * wardrobe into a stream of points.
   */
  cooldownMs: 1_000,
} as const;

export const BAIT = {
  /** One cast per fisherman per this window; not every window lands a bait. */
  windowMs: 11_000,
  /** Share of the windows that hold a cast at all. */
  chance: 0.6,
  /** How long the bait flies from the rod to the water. */
  castMs: 900,
  /** How long the float stays on the water. */
  floatMs: 6_000,
  /** A fish closer than this to a floating bait is hooked. */
  hitRadius: 1.55,
  /** A hooked fish cannot paddle for this long while the line reels it in. */
  hookedMs: 1_400,
  /** Speed the line drags a hooked fish toward its bank. */
  pullSpeed: 4.2,
  /** A fish that just came off the hook cannot be hooked again at once. */
  immunityMs: 2_000,
  /** Where a float lands, measured from the fisherman toward the water. */
  minReach: 4,
  maxReach: 18,
  /** How far along the bank a cast may land from the fisherman. */
  spreadZ: 8,
} as const;

export const RENDER = {
  /** Frames a second while nobody plays: the start screen only needs a drift. */
  idleFps: 12,
} as const;
