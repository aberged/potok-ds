import { PLAYER, RULES, WORLD } from './config';
import { hashString, mulberry32, range } from './rng';

export type PickupKind = 'common' | 'golden';

export type WorldRock = {
  x: number;
  z: number;
  radius: number;
  height: number;
  rotation: number;
  tint: number;
};

export type WorldPickup = {
  id: number;
  x: number;
  z: number;
  kind: PickupKind;
  phase: number;
  scale: number;
};

export type WorldTree = {
  x: number;
  z: number;
  scale: number;
  rotation: number;
  pine: boolean;
};

export type BankRock = {
  x: number;
  z: number;
  scale: number;
  rotation: number;
};

export type WorldLily = {
  x: number;
  z: number;
  scale: number;
  rotation: number;
  phase: number;
};

export type WorldLeaf = {
  x: number;
  z: number;
  scale: number;
  speed: number;
  phase: number;
  rotation: number;
};

/**
 * A fisherman on the bank. The seed decides where each one stands, so every
 * member of the room sees the same rods over the same water.
 */
export type WorldFisher = {
  id: number;
  /** `-1` left bank, `1` right bank. */
  side: -1 | 1;
  x: number;
  z: number;
  /** Offsets the idle sway of the rod. */
  phase: number;
};

/**
 * A piece of moving water: a whirl circles its centre, a rapid pushes
 * downstream (`+z`, the way the leaves drift). Both fade out at `radius`.
 */
export type WorldCurrentZone = {
  kind: 'whirl' | 'rapid';
  x: number;
  z: number;
  radius: number;
  /** Tangential speed for a whirl (`-` turns the other way); push for a rapid. */
  strength: number;
};

export type WorldLayout = {
  seed: number;
  rocks: WorldRock[];
  pickups: WorldPickup[];
  currents: WorldCurrentZone[];
  trees: WorldTree[];
  bankRocks: BankRock[];
  lilies: WorldLily[];
  leaves: WorldLeaf[];
  fishers: WorldFisher[];
  spawnPoints: { x: number; z: number }[];
};

const ROCK_COUNT = 20;
const COMMON_PICKUPS = 30;
const GOLDEN_PICKUPS = 6;
const WHIRL_COUNT = 3;
const RAPID_COUNT = 2;
const SPAWN_COUNT = 12;
const FISHER_COUNT = 6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function distanceSquared(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/** Bank scenery keeps clear of a fisherman, so nobody stands inside a tree. */
function nearFisher(
  x: number,
  z: number,
  fishers: readonly WorldFisher[],
  clearance: number,
): boolean {
  for (const fisher of fishers) {
    if (distanceSquared(x, z, fisher.x, fisher.z) < clearance * clearance) {
      return true;
    }
  }
  return false;
}

export function generateWorld(seed: number): WorldLayout {
  const rng = mulberry32(seed);
  const rocks: WorldRock[] = [];

  for (let attempt = 0; attempt < 2_000 && rocks.length < ROCK_COUNT; attempt += 1) {
    const radius = range(rng, 1.05, 2.25);
    const x = range(rng, -WORLD.playX + 2, WORLD.playX - 2);
    const z = range(rng, -WORLD.playZ + 4, WORLD.playZ - 4);

    // Keep the middle open for spawning and to avoid trapping new players.
    if (distanceSquared(x, z, 0, 0) < 13 * 13) {
      continue;
    }

    let clear = true;
    for (const rock of rocks) {
      const gap = rock.radius + radius + 1.8;
      if (distanceSquared(x, z, rock.x, rock.z) < gap * gap) {
        clear = false;
        break;
      }
    }

    if (!clear) {
      continue;
    }

    rocks.push({
      x,
      z,
      radius,
      height: range(rng, 1.1, 2.4),
      rotation: range(rng, 0, Math.PI * 2),
      tint: rng(),
    });
  }

  const spawnPoints: { x: number; z: number }[] = [];
  for (let index = 0; index < SPAWN_COUNT; index += 1) {
    const angle = (index / SPAWN_COUNT) * Math.PI * 2 + range(rng, -0.12, 0.12);
    const radius = range(rng, 3.5, 7);
    spawnPoints.push({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius });
  }

  const pickups: WorldPickup[] = [];
  for (let attempt = 0; attempt < 4_000 && pickups.length < COMMON_PICKUPS + GOLDEN_PICKUPS; attempt += 1) {
    const x = range(rng, -WORLD.playX + 1.2, WORLD.playX - 1.2);
    const z = range(rng, -WORLD.playZ + 3, WORLD.playZ - 3);

    let clear = true;
    for (const rock of rocks) {
      const gap = rock.radius + 1.35;
      if (distanceSquared(x, z, rock.x, rock.z) < gap * gap) {
        clear = false;
        break;
      }
    }

    if (clear) {
      for (const pickup of pickups) {
        if (distanceSquared(x, z, pickup.x, pickup.z) < 2.8 * 2.8) {
          clear = false;
          break;
        }
      }
    }

    if (!clear) {
      continue;
    }

    pickups.push({
      id: pickups.length,
      x,
      z,
      kind: 'common',
      phase: range(rng, 0, Math.PI * 2),
      scale: range(rng, 0.9, 1.1),
    });
  }

  const goldenIndexes = new Set<number>();
  while (goldenIndexes.size < GOLDEN_PICKUPS && pickups.length > 0) {
    goldenIndexes.add(Math.floor(rng() * pickups.length));
  }
  for (const index of goldenIndexes) {
    const pickup = pickups[index];
    if (pickup) {
      pickup.kind = 'golden';
      pickup.scale = range(rng, 1.25, 1.55);
    }
  }

  const currents: WorldCurrentZone[] = [];
  for (let attempt = 0; attempt < 2_000 && currents.length < WHIRL_COUNT + RAPID_COUNT; attempt += 1) {
    const whirl = currents.length < WHIRL_COUNT;
    const radius = whirl ? range(rng, 5, 7.5) : range(rng, 6, 9);
    const x = range(rng, -WORLD.playX + radius * 0.5, WORLD.playX - radius * 0.5);
    const z = range(rng, -WORLD.playZ + radius * 0.5, WORLD.playZ - radius * 0.5);

    let clear = true;
    for (const zone of currents) {
      const minimum = (zone.radius + radius) * 0.6;
      if (distanceSquared(x, z, zone.x, zone.z) < minimum * minimum) {
        clear = false;
        break;
      }
    }

    // A zone over a rock would pin a fish against it, so the centre stays clear.
    if (clear) {
      for (const rock of rocks) {
        const gap = rock.radius + 1.4;
        if (distanceSquared(x, z, rock.x, rock.z) < gap * gap) {
          clear = false;
          break;
        }
      }
    }

    if (!clear) {
      continue;
    }

    currents.push({
      kind: whirl ? 'whirl' : 'rapid',
      x,
      z,
      radius,
      // A whirl turns one way or the other; a rapid only pushes downstream.
      strength: whirl ? range(rng, 2.6, 3.6) * (rng() < 0.5 ? -1 : 1) : range(rng, 2.4, 3.4),
    });
  }

  const fishers: WorldFisher[] = [];
  const fishersPerSide = FISHER_COUNT / 2;
  for (let index = 0; index < FISHER_COUNT; index += 1) {
    const side = index % 2 === 0 ? -1 : 1;
    const slot = Math.floor(index / 2);
    const z =
      -WORLD.playZ + ((slot + 0.5) * (WORLD.playZ * 2)) / fishersPerSide + range(rng, -4, 4);
    fishers.push({
      id: index,
      side,
      // On the sand, just past the lip of the bank, facing the water.
      x: side * (WORLD.waterWidth / 2 + 3.2),
      z: clamp(z, -WORLD.playZ + 5, WORLD.playZ - 5),
      phase: range(rng, 0, Math.PI * 2),
    });
  }

  const trees: WorldTree[] = [];
  for (let index = 0; index < 28; index += 1) {
    const side = index % 2 === 0 ? -1 : 1;
    const x = side * range(rng, WORLD.waterWidth / 2 + 3.5, WORLD.waterWidth / 2 + 11);
    const z = range(rng, -WORLD.playZ - 2, WORLD.playZ + 2);
    if (nearFisher(x, z, fishers, 2.8)) {
      continue;
    }

    trees.push({
      x,
      z,
      scale: range(rng, 0.75, 1.7),
      rotation: range(rng, 0, Math.PI * 2),
      pine: rng() < 0.55,
    });
  }

  const bankRocks: BankRock[] = [];
  for (let index = 0; index < 52; index += 1) {
    const side = index % 2 === 0 ? -1 : 1;
    const x = side * range(rng, WORLD.waterWidth / 2 - 0.2, WORLD.waterWidth / 2 + 1.8);
    const z = range(rng, -WORLD.playZ - 3, WORLD.playZ + 3);
    if (nearFisher(x, z, fishers, 2.2)) {
      continue;
    }

    bankRocks.push({
      x,
      z,
      scale: range(rng, 0.35, 1.15),
      rotation: range(rng, 0, Math.PI * 2),
    });
  }

  const lilies: WorldLily[] = [];
  for (let index = 0; index < 18; index += 1) {
    const side = index % 2 === 0 ? -1 : 1;
    lilies.push({
      x: side * range(rng, 12, 20.5),
      z: range(rng, -WORLD.playZ + 3, WORLD.playZ - 3),
      scale: range(rng, 0.5, 1.15),
      rotation: range(rng, 0, Math.PI * 2),
      phase: range(rng, 0, Math.PI * 2),
    });
  }

  const leaves: WorldLeaf[] = [];
  for (let index = 0; index < 20; index += 1) {
    leaves.push({
      x: range(rng, -WORLD.playX + 1, WORLD.playX - 1),
      z: range(rng, -WORLD.playZ, WORLD.playZ),
      scale: range(rng, 0.45, 1.15),
      speed: range(rng, 0.45, 1.4),
      phase: range(rng, 0, Math.PI * 2),
      rotation: range(rng, 0, Math.PI * 2),
    });
  }

  return { seed, rocks, pickups, currents, trees, bankRocks, lilies, leaves, fishers, spawnPoints };
}

export function findSpawn(layout: WorldLayout, playerId: number): { x: number; z: number } {
  if (layout.spawnPoints.length === 0) {
    return { x: 0, z: 0 };
  }

  const start = hashString(String(playerId)) % layout.spawnPoints.length;
  for (let offset = 0; offset < layout.spawnPoints.length; offset += 1) {
    const point = layout.spawnPoints[(start + offset) % layout.spawnPoints.length];
    if (!point) {
      continue;
    }

    let blocked = false;
    for (const rock of layout.rocks) {
      const gap = rock.radius + WORLD.fishRadius + 0.4;
      if (distanceSquared(point.x, point.z, rock.x, rock.z) < gap * gap) {
        blocked = true;
        break;
      }
    }

    if (!blocked) {
      return point;
    }
  }

  return { x: 0, z: 0 };
}

/**
 * The anchor closest to a fish: where an accessory given back lands, so it
 * goes into the water where it was returned. `-1` when the world has no
 * anchors at all.
 */
export function nearestAnchor(layout: WorldLayout, x: number, z: number): number {
  let nearest = -1;
  let nearestDistance = Number.POSITIVE_INFINITY;

  layout.pickups.forEach((pickup, index) => {
    const distance = distanceSquared(x, z, pickup.x, pickup.z);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = index;
    }
  });

  return nearest;
}

export function isInsideRock(x: number, z: number, radius: number, rocks: readonly WorldRock[]): boolean {
  for (const rock of rocks) {
    const gap = rock.radius + radius;
    if (distanceSquared(x, z, rock.x, rock.z) < gap * gap) {
      return true;
    }
  }
  return false;
}

export function resolvePosition(
  x: number,
  z: number,
  radius: number,
  rocks: readonly WorldRock[],
): { x: number; z: number } {
  let nextX = clamp(x, -WORLD.playX, WORLD.playX);
  let nextZ = clamp(z, -WORLD.playZ, WORLD.playZ);

  for (let iteration = 0; iteration < 3; iteration += 1) {
    let pushed = false;

    for (const rock of rocks) {
      const dx = nextX - rock.x;
      const dz = nextZ - rock.z;
      const minimum = rock.radius + radius;
      const distance = Math.hypot(dx, dz);
      if (distance >= minimum) {
        continue;
      }

      pushed = true;
      const nx = distance > 0.0001 ? dx / distance : 1;
      const nz = distance > 0.0001 ? dz / distance : 0;
      nextX = rock.x + nx * minimum;
      nextZ = rock.z + nz * minimum;
    }

    nextX = clamp(nextX, -WORLD.playX, WORLD.playX);
    nextZ = clamp(nextZ, -WORLD.playZ, WORLD.playZ);

    if (!pushed) {
      break;
    }
  }

  return { x: nextX, z: nextZ };
}

export type MoveResult = {
  x: number;
  z: number;
  /** The arena edge or a rock stopped the fish on that axis. */
  blockedX: boolean;
  blockedZ: boolean;
};

/**
 * One frame of movement. A long step (a dash, or a frame that arrived late) is
 * walked in pieces, so the endpoint cannot land on the far side of a rock, and
 * the axes are reported apart: a fish stopped by a bank still slides along it.
 */
export function advancePosition(
  x: number,
  z: number,
  vx: number,
  vz: number,
  delta: number,
  radius: number,
  rocks: readonly WorldRock[],
): MoveResult {
  const stepLength = Math.hypot(vx, vz) * delta;
  const maxStep = radius * 0.8;
  const subSteps = stepLength > maxStep ? Math.min(4, Math.ceil(stepLength / maxStep)) : 1;
  let movedX = x;
  let movedZ = z;
  let blockedX = false;
  let blockedZ = false;

  for (let step = 0; step < subSteps; step += 1) {
    const stepX = movedX + (vx * delta) / subSteps;
    const stepZ = movedZ + (vz * delta) / subSteps;
    const resolved = resolvePosition(stepX, stepZ, radius, rocks);

    if (Math.abs(resolved.x - stepX) > 0.001) {
      blockedX = true;
    }
    if (Math.abs(resolved.z - stepZ) > 0.001) {
      blockedZ = true;
    }

    movedX = resolved.x;
    movedZ = resolved.z;
  }

  return { x: movedX, z: movedZ, blockedX, blockedZ };
}

/**
 * What is left of the swim speed on an axis that was stopped. A fish only loses
 * speed when it was swimming into the obstacle: if it swims away while the
 * stream presses it on, the speed has to build up or the stream pins it there.
 */
export function dragBlockedSwim(swim: number, drift: number, blocked: boolean): number {
  return blocked && swim * drift > 0 ? swim * PLAYER.bumpDrag : swim;
}

export function pickupDistanceSquared(
  fishX: number,
  fishZ: number,
  pickup: Pick<WorldPickup, 'x' | 'z'>,
): number {
  return distanceSquared(fishX, fishZ, pickup.x, pickup.z);
}

/**
 * The stream itself: it runs downstream (`+z`) and slows toward both banks, so
 * the middle carries a fish and the edges are calm.
 */
export function channelCurrent(x: number): { x: number; z: number } {
  const edge = Math.min(1, Math.abs(x) / WORLD.playX);
  const bite = 1 - edge * edge;
  return { x: 0, z: RULES.currentStrength * bite };
}

/** The water a fish at `x`/`z` is sitting in: the stream plus every zone. */
export function currentAt(layout: WorldLayout, x: number, z: number): { x: number; z: number } {
  const flow = channelCurrent(x);
  let currentX = flow.x;
  let currentZ = flow.z;

  for (const zone of layout.currents) {
    const dx = x - zone.x;
    const dz = z - zone.z;
    const distance = Math.hypot(dx, dz);
    if (distance >= zone.radius) {
      continue;
    }

    const falloff = 1 - (distance / zone.radius) ** 2;
    if (zone.kind === 'rapid') {
      currentZ += zone.strength * falloff;
      continue;
    }

    // Right on the eye of a whirl there is no tangent to follow.
    if (distance < 0.001) {
      continue;
    }

    currentX += (-dz / distance) * zone.strength * falloff;
    currentZ += (dx / distance) * zone.strength * falloff;
  }

  const speed = Math.hypot(currentX, currentZ);
  if (speed > RULES.maxDriftSpeed) {
    const scale = RULES.maxDriftSpeed / speed;
    currentX *= scale;
    currentZ *= scale;
  }

  return { x: currentX, z: currentZ };
}

/** How much of its own speed a fish keeps: lily pads drag on it. */
export function slowFactorAt(layout: WorldLayout, x: number, z: number): number {
  let factor = 1;

  for (const lily of layout.lilies) {
    const radius = 0.8 * lily.scale + WORLD.fishRadius * 0.6;
    if (distanceSquared(x, z, lily.x, lily.z) <= radius * radius) {
      factor = Math.min(factor, RULES.lilySlow);
    }
  }

  return factor;
}
