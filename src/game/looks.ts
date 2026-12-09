// The look of a fish: one colour from the fixed palette and one accessory that
// has been found. Kept pure (no three.js) so the rules and the stored record
// can be tested; the meshes are built in `fish.ts`.

import { LOOK } from './config';
import { clampAccessory } from './accessories';
import type { PotokSdk } from '../potok';
import type { StorageLike } from './hof';
import { hashUnit } from './rng';

export type FishLook = {
  /** Index into `LOOK.palette`. */
  color: number;
  /** Index into `ACCESSORIES`; `-1` when the fish wears nothing. */
  accessory: number;
};

/** What a profile owns and wears; `at` orders two copies of the same wardrobe. */
export type Wardrobe = {
  look: FishLook;
  owned: number[];
  at: string;
};

export type LookRecord = {
  v: 1;
  kind: 'look';
  playerId: number;
  color: number;
  owned: number[];
  worn: number;
  at: string;
};

export const LOOK_KIND = 'look';

/** Before any wardrobe was saved: keeps a real record newer than a default. */
export const EPOCH_ISO = new Date(0).toISOString();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function clampColor(index: number): number {
  if (!Number.isFinite(index)) {
    return 0;
  }

  return Math.min(LOOK.palette.length - 1, Math.max(0, Math.round(index)));
}

export function paletteHue(index: number): number {
  return LOOK.palette[clampColor(index)] ?? LOOK.palette[0];
}

export function paletteColorName(index: number): string {
  return LOOK.names[clampColor(index)] ?? 'Boja';
}

export function paletteCss(index: number): string {
  return `hsl(${paletteHue(index)} 68% 58%)`;
}

/** The colour a profile gets before it picks one: varied, but stable. */
export function defaultLook(profileId: number): FishLook {
  return { color: clampColor(hashUnit(profileId) * LOOK.palette.length), accessory: -1 };
}

export function normalizeLook(value: unknown): FishLook {
  if (!isRecord(value)) {
    return { color: 0, accessory: -1 };
  }

  return {
    color: finiteNumber(value.color) ? clampColor(value.color) : 0,
    accessory: finiteNumber(value.accessory) ? clampAccessory(value.accessory) : -1,
  };
}

/** Owned accessories, without duplicates and in palette order. */
export function normalizeOwned(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const owned = new Set<number>();
  for (const entry of value) {
    if (finiteNumber(entry)) {
      const accessory = clampAccessory(entry);
      if (accessory >= 0) {
        owned.add(accessory);
      }
    }
  }

  return [...owned].sort((left, right) => left - right);
}

export function makeLookRecord(
  playerId: number,
  wardrobe: Wardrobe,
  at = new Date().toISOString(),
): LookRecord {
  const owned = normalizeOwned(wardrobe.owned);
  const worn = clampAccessory(wardrobe.look.accessory);

  return {
    v: 1,
    kind: LOOK_KIND,
    playerId: Math.round(playerId),
    color: clampColor(wardrobe.look.color),
    owned,
    // A fish cannot wear what it does not own, whatever the caller asked for.
    worn: worn >= 0 && owned.includes(worn) ? worn : -1,
    at,
  };
}

export function parseLookRecord(value: unknown): LookRecord | null {
  if (!isRecord(value) || value.v !== 1 || value.kind !== LOOK_KIND) {
    return null;
  }

  if (
    !finiteNumber(value.playerId) ||
    value.playerId < 1 ||
    !finiteNumber(value.color) ||
    !finiteNumber(value.worn)
  ) {
    return null;
  }

  if (!Number.isFinite(new Date(String(value.at)).getTime())) {
    return null;
  }

  const owned = normalizeOwned(value.owned);
  const worn = clampAccessory(value.worn);

  return {
    v: 1,
    kind: LOOK_KIND,
    playerId: Math.round(value.playerId),
    color: clampColor(value.color),
    owned,
    worn: worn >= 0 && owned.includes(worn) ? worn : -1,
    at: new Date(String(value.at)).toISOString(),
  };
}

export function wardrobeFromRecord(record: LookRecord): Wardrobe {
  return {
    look: { color: record.color, accessory: record.worn },
    owned: record.owned,
    at: record.at,
  };
}

/**
 * Two copies of the same wardrobe: the newer `at` decides the colour and the
 * worn accessory, while what was found is only ever added.
 */
export function mergeWardrobe(local: Wardrobe | null, remote: Wardrobe | null): Wardrobe | null {
  if (!local) {
    return remote;
  }
  if (!remote) {
    return local;
  }

  const newer = remote.at > local.at ? remote : local;
  const owned = normalizeOwned([...local.owned, ...remote.owned]);
  const worn = clampAccessory(newer.look.accessory);

  return {
    look: { color: newer.look.color, accessory: worn >= 0 && owned.includes(worn) ? worn : -1 },
    owned,
    at: newer.at,
  };
}

function localKey(playerId: number): string {
  return `${LOOK.storageKey}:${Math.round(playerId)}`;
}

export function readLocalWardrobe(storage: StorageLike | null, playerId: number): Wardrobe | null {
  if (!storage) {
    return null;
  }

  try {
    const raw = storage.getItem(localKey(playerId));
    if (!raw) {
      return null;
    }

    const record = parseLookRecord(JSON.parse(raw));
    if (!record || record.playerId !== Math.round(playerId)) {
      return null;
    }

    return wardrobeFromRecord(record);
  } catch {
    return null;
  }
}

export function writeLocalWardrobe(storage: StorageLike | null, record: LookRecord): void {
  if (!storage) {
    return;
  }

  try {
    storage.setItem(localKey(record.playerId), JSON.stringify(record));
  } catch {
    // A blocked or full localStorage only loses the offline copy.
  }
}

/** The newest wardrobe this profile saved in the group, if any. */
export async function loadWardrobe(sdk: PotokSdk, playerId: number): Promise<Wardrobe | null> {
  try {
    const reply = await sdk.listValues({
      match: { v: 1, kind: LOOK_KIND, playerId: Math.round(playerId) },
      // ISO dates sort as text the way they sort in time, so the newest record
      // of this player comes first.
      orderBy: 'at',
      orderDir: 'desc',
      limit: 1,
    });

    if (!reply.ok) {
      return null;
    }

    const first = reply.values[0];
    const record = first ? parseLookRecord(first.data) : null;
    return record ? wardrobeFromRecord(record) : null;
  } catch {
    return null;
  }
}

export async function saveWardrobe(sdk: PotokSdk, record: LookRecord): Promise<boolean> {
  try {
    const reply = await sdk.insertValue(record);
    return reply.ok;
  } catch {
    return false;
  }
}
