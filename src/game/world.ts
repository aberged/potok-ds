import { WORLD } from './config';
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

export type WorldLayout = {
  seed: number;
  rocks: WorldRock[];
  pickups: WorldPickup[];
  trees: WorldTree[];
  bankRocks: BankRock[];
  lilies: WorldLily[];
  leaves: WorldLeaf[];
  spawnPoints: { x: number; z: number }[];
};

const ROCK_COUNT = 20;
const COMMON_PICKUPS = 30;
const GOLDEN_PICKUPS = 6;
const SPAWN_COUNT = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function distanceSquared(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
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

  const trees: WorldTree[] = [];
  for (let index = 0; index < 28; index += 1) {
    const side = index % 2 === 0 ? -1 : 1;
    trees.push({
      x: side * range(rng, WORLD.waterWidth / 2 + 3.5, WORLD.waterWidth / 2 + 11),
      z: range(rng, -WORLD.playZ - 2, WORLD.playZ + 2),
      scale: range(rng, 0.75, 1.7),
      rotation: range(rng, 0, Math.PI * 2),
      pine: rng() < 0.55,
    });
  }

  const bankRocks: BankRock[] = [];
  for (let index = 0; index < 52; index += 1) {
    const side = index % 2 === 0 ? -1 : 1;
    bankRocks.push({
      x: side * range(rng, WORLD.waterWidth / 2 - 0.2, WORLD.waterWidth / 2 + 1.8),
      z: range(rng, -WORLD.playZ - 3, WORLD.playZ + 3),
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

  return { seed, rocks, pickups, trees, bankRocks, lilies, leaves, spawnPoints };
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

export function pickupDistanceSquared(
  fishX: number,
  fishZ: number,
  pickup: Pick<WorldPickup, 'x' | 'z'>,
): number {
  return distanceSquared(fishX, fishZ, pickup.x, pickup.z);
}
