// The look of a fish: one colour from the fixed palette and one accessory that
// has been found. Kept pure (no three.js) so the rules and the stored record
// can be tested; the meshes are built in `fish.ts`.

import { ACCESSORY, LOOK } from './config';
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

/**
 * What a profile has found and what it has given back to the stream. Both
 * lists only ever grow, so a merge never loses a copy and a returned copy never
 * comes back: the copies the fish owns are the difference between the two.
 */
export type Wardrobe = {
  look: FishLook;
  /** Copies found, per accessory id. */
  found: number[];
  /** Copies given back, per accessory id. */
  spent: number[];
  /** Orders two copies of the same wardrobe. */
  at: string;
};

export type LookRecord = {
  v: 1;
  kind: 'look';
  playerId: number;
  color: number;
  /**
   * Which accessories are owned, derived from `found`/`spent`; written so a
   * reader that only knows the older shape still sees the wardrobe.
   */
  owned: number[];
  found: number[];
  spent: number[];
  worn: number;
  at: string;
};

export const LOOK_KIND = 'look';

/** Before any wardrobe was saved: keeps a real record newer than a default. */
export const EPOCH_ISO = new Date(0).toISOString();

/** Counting stops here, so a broken record cannot store a huge number. */
const MAX_COPIES = 99;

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

/** Zero copies of every accessory, ready to be counted. */
export function emptyCopies(): number[] {
  return new Array<number>(ACCESSORY.count).fill(0);
}

/** A wardrobe with nothing found yet. */
export function defaultWardrobe(profileId: number): Wardrobe {
  return { look: defaultLook(profileId), found: emptyCopies(), spent: emptyCopies(), at: EPOCH_ISO };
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

/** Copies per accessory, one slot per accessory, whole numbers within bounds. */
export function normalizeCopies(value: unknown): number[] {
  const copies = emptyCopies();
  if (!Array.isArray(value)) {
    return copies;
  }

  for (let index = 0; index < copies.length; index += 1) {
    const entry = value[index];
    if (finiteNumber(entry)) {
      copies[index] = Math.min(MAX_COPIES, Math.max(0, Math.round(entry)));
    }
  }

  return copies;
}

/**
 * A record from before the counting only knew which types were owned, so it
 * reads as one copy of each.
 */
export function copiesFromOwned(value: unknown): number[] {
  const copies = emptyCopies();
  for (const accessory of normalizeOwned(value)) {
    copies[accessory] = 1;
  }
  return copies;
}

/** Given-back copies can never outnumber the found ones. */
function normalizeSpent(found: readonly number[], value: unknown): number[] {
  return normalizeCopies(value).map((copies, index) => Math.min(copies, found[index] ?? 0));
}

/** Copies in the wardrobe: what was found minus what was given back. */
export function accessoryCopies(wardrobe: Pick<Wardrobe, 'found' | 'spent'>): number[] {
  const found = normalizeCopies(wardrobe.found);
  const spent = normalizeSpent(found, wardrobe.spent);
  return found.map((copies, index) => copies - (spent[index] ?? 0));
}

export function ownedAccessories(wardrobe: Pick<Wardrobe, 'found' | 'spent'>): number[] {
  return accessoryCopies(wardrobe)
    .map((copies, index) => (copies > 0 ? index : -1))
    .filter((index) => index >= 0);
}

/** Every copy of every accessory, for the count next to the wardrobe. */
export function totalAccessories(wardrobe: Pick<Wardrobe, 'found' | 'spent'>): number {
  return accessoryCopies(wardrobe).reduce((sum, copies) => sum + copies, 0);
}

/** One more copy of `accessory`: a find landed in the wardrobe. */
export function findAccessory(wardrobe: Wardrobe, accessory: number): Wardrobe {
  const id = clampAccessory(accessory);
  if (id < 0) {
    return wardrobe;
  }

  const found = normalizeCopies(wardrobe.found);
  found[id] = Math.min(MAX_COPIES, (found[id] ?? 0) + 1);
  return { ...wardrobe, found };
}

/**
 * Gives one copy of the worn accessory back to the stream. `null` when the fish
 * wears nothing or has no copy left. While another copy remains the fish keeps
 * wearing the same accessory; with the last copy gone it is bare.
 */
export function spendAccessory(wardrobe: Wardrobe): Wardrobe | null {
  const worn = clampAccessory(wardrobe.look.accessory);
  if (worn < 0) {
    return null;
  }

  const found = normalizeCopies(wardrobe.found);
  const spent = normalizeSpent(found, wardrobe.spent);
  if ((found[worn] ?? 0) - (spent[worn] ?? 0) < 1) {
    return null;
  }

  spent[worn] = Math.min(MAX_COPIES, (spent[worn] ?? 0) + 1);
  const remaining = (found[worn] ?? 0) - (spent[worn] ?? 0);

  return {
    look: { color: wardrobe.look.color, accessory: remaining > 0 ? worn : -1 },
    found,
    spent,
    at: wardrobe.at,
  };
}

export function makeLookRecord(
  playerId: number,
  wardrobe: Wardrobe,
  at = new Date().toISOString(),
): LookRecord {
  const found = normalizeCopies(wardrobe.found);
  const spent = normalizeSpent(found, wardrobe.spent);
  const owned = ownedAccessories({ found, spent });
  const worn = clampAccessory(wardrobe.look.accessory);

  return {
    v: 1,
    kind: LOOK_KIND,
    playerId: Math.round(playerId),
    color: clampColor(wardrobe.look.color),
    owned,
    found,
    spent,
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

  // A type named in `owned` is never lost to a shorter `found`, so a record
  // written next to this one cannot make an accessory disappear.
  const legacy = copiesFromOwned(value.owned);
  const found = Array.isArray(value.found) ? normalizeCopies(value.found) : legacy;
  for (let index = 0; index < found.length; index += 1) {
    found[index] = Math.max(found[index] ?? 0, legacy[index] ?? 0);
  }

  const spent = normalizeSpent(found, value.spent);
  const owned = ownedAccessories({ found, spent });
  const worn = clampAccessory(value.worn);

  return {
    v: 1,
    kind: LOOK_KIND,
    playerId: Math.round(value.playerId),
    color: clampColor(value.color),
    owned,
    found,
    spent,
    worn: worn >= 0 && owned.includes(worn) ? worn : -1,
    at: new Date(String(value.at)).toISOString(),
  };
}

export function wardrobeFromRecord(record: LookRecord): Wardrobe {
  return {
    look: { color: record.color, accessory: record.worn },
    found: record.found,
    spent: record.spent,
    at: record.at,
  };
}

/** Both lists keep the larger count per accessory. */
function mergeCopies(left: unknown, right: unknown): number[] {
  const first = normalizeCopies(left);
  const second = normalizeCopies(right);
  return first.map((copies, index) => Math.max(copies, second[index] ?? 0));
}

/**
 * Two copies of the same wardrobe: the newer `at` decides the colour and the
 * worn accessory, while copies found and copies given back are merged per
 * accessory. Both lists only grow, so a copy found on either side stays found
 * and a copy given back stays given back, however often the two copies meet.
 */
export function mergeWardrobe(local: Wardrobe | null, remote: Wardrobe | null): Wardrobe | null {
  if (!local) {
    return remote;
  }
  if (!remote) {
    return local;
  }

  const newer = remote.at > local.at ? remote : local;
  const found = mergeCopies(local.found, remote.found);
  const spent = mergeCopies(local.spent, remote.spent).map((copies, index) =>
    Math.min(copies, found[index] ?? 0),
  );
  const owned = ownedAccessories({ found, spent });
  const worn = clampAccessory(newer.look.accessory);

  return {
    look: { color: newer.look.color, accessory: worn >= 0 && owned.includes(worn) ? worn : -1 },
    found,
    spent,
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
