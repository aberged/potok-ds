import { describe, expect, it } from 'vitest';
import { ACCESSORY, LOOK } from './config';
import type { StorageLike } from './hof';
import {
  EPOCH_ISO,
  accessoryCopies,
  clampColor,
  copiesFromOwned,
  defaultLook,
  defaultWardrobe,
  findAccessory,
  loadWardrobe,
  makeLookRecord,
  mergeWardrobe,
  normalizeCopies,
  normalizeLook,
  normalizeOwned,
  ownedAccessories,
  paletteColorName,
  paletteCss,
  paletteHue,
  parseLookRecord,
  readLocalWardrobe,
  spendAccessory,
  totalAccessories,
  writeLocalWardrobe,
  type Wardrobe,
} from './looks';

function storage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

/** Copies of each accessory, `0` everywhere it is not named. */
function copies(entries: Record<number, number> = {}): number[] {
  const list = new Array<number>(ACCESSORY.count).fill(0);
  for (const [index, count] of Object.entries(entries)) {
    list[Number(index)] = count;
  }
  return list;
}

function wardrobe(
  color: number,
  accessory: number,
  found: number[],
  at: string,
  spent: number[] = copies(),
): Wardrobe {
  return { look: { color, accessory }, found, spent, at };
}

describe('look palette', () => {
  it('names every hue and wraps indexes safely', () => {
    expect(LOOK.names).toHaveLength(LOOK.palette.length);
    expect(paletteHue(0)).toBe(LOOK.palette[0]);
    expect(paletteHue(-5)).toBe(LOOK.palette[0]);
    expect(paletteHue(999)).toBe(LOOK.palette[LOOK.palette.length - 1]);
    expect(clampColor(Number.NaN)).toBe(0);
    expect(paletteCss(3)).toBe(`hsl(${LOOK.palette[3]} 68% 58%)`);
    expect(paletteColorName(2)).toBe('Zlatna');
  });

  it('gives a profile a stable default colour and no accessory', () => {
    const first = defaultLook(42);
    expect(first).toEqual(defaultLook(42));
    expect(first.accessory).toBe(-1);
    expect(first.color).toBeGreaterThanOrEqual(0);
    expect(first.color).toBeLessThan(LOOK.palette.length);
  });

  it('normalizes a look from the wire', () => {
    expect(normalizeLook({ color: 99, accessory: 99 })).toEqual({
      color: LOOK.palette.length - 1,
      accessory: -1,
    });
    expect(normalizeLook({ color: -2, accessory: 1.6 })).toEqual({ color: 0, accessory: 2 });
    expect(normalizeLook(null)).toEqual({ color: 0, accessory: -1 });
  });
});

describe('wardrobe copies', () => {
  it('keeps one whole count per accessory and drops junk', () => {
    expect(normalizeCopies([3, -2, 1.6, 'x', Number.NaN, 1_000])).toEqual([3, 0, 2, 0, 0, 99]);
    expect(normalizeCopies(null)).toEqual(copies());
    expect(normalizeCopies('all')).toEqual(copies());
  });

  it('reads an old owned list as one copy of each type', () => {
    expect(copiesFromOwned([3, 1, 3, -1, 99, 'x'])).toEqual(copies({ 1: 1, 3: 1 }));
    expect(copiesFromOwned(null)).toEqual(copies());
    expect(normalizeOwned([3, 1, 3])).toEqual([1, 3]);
  });

  it('adds a copy of a type the fish already has', () => {
    const base = defaultWardrobe(7);
    const two = findAccessory(findAccessory(base, 2), 2);

    expect(accessoryCopies(two)[2]).toBe(2);
    expect(ownedAccessories(two)).toEqual([2]);
    expect(totalAccessories(two)).toBe(2);
    // Nothing to add when the id is junk, and the wardrobe is left alone.
    expect(findAccessory(two, -1)).toBe(two);
  });

  it('gives one copy back and keeps the type while another copy remains', () => {
    const worn = wardrobe(1, 3, copies({ 0: 1, 3: 2 }), EPOCH_ISO);
    const after = spendAccessory(worn);

    expect(after).not.toBeNull();
    expect(accessoryCopies(after ?? worn)).toEqual(copies({ 0: 1, 3: 1 }));
    expect(after?.look.accessory).toBe(3);
    expect(after?.spent).toEqual(copies({ 3: 1 }));

    const last = spendAccessory(after ?? worn);
    expect(accessoryCopies(last ?? worn)[3]).toBe(0);
    expect(ownedAccessories(last ?? worn)).toEqual([0]);
    // The last copy gone: the fish wears nothing, and nothing is left to give.
    expect(last?.look).toEqual({ color: 1, accessory: -1 });
    expect(spendAccessory(last ?? worn)).toBeNull();
  });

  it('has nothing to give back when the fish is bare', () => {
    expect(spendAccessory(defaultWardrobe(7))).toBeNull();
    expect(spendAccessory(wardrobe(1, 2, copies(), EPOCH_ISO))).toBeNull();
  });
});

describe('look records', () => {
  it('writes the copies and the types they add up to', () => {
    const record = makeLookRecord(
      7,
      wardrobe(2, 1, copies({ 1: 3, 4: 1 }), EPOCH_ISO),
      '2026-01-01T00:00:00.000Z',
    );

    expect(record).toMatchObject({ v: 1, kind: 'look', playerId: 7, color: 2 });
    expect(record.found).toEqual(copies({ 1: 3, 4: 1 }));
    expect(record.spent).toEqual(copies());
    expect(record.owned).toEqual([1, 4]);
    expect(record.worn).toBe(1);
  });

  it('never wears an accessory it has no copy of', () => {
    const bare = makeLookRecord(
      7,
      wardrobe(2, 4, copies({ 1: 1 }), EPOCH_ISO),
      '2026-01-01T00:00:00.000Z',
    );
    expect(bare.worn).toBe(-1);
  });

  it('reads a record from before the counting as one copy of each type', () => {
    const old = {
      v: 1,
      kind: 'look',
      playerId: 7,
      color: 2,
      owned: [1, 4],
      worn: 4,
      at: '2026-01-01T00:00:00.000Z',
    };

    expect(parseLookRecord(old)).toMatchObject({
      found: copies({ 1: 1, 4: 1 }),
      spent: copies(),
      owned: [1, 4],
      worn: 4,
    });
  });

  it('never counts given-back copies below zero', () => {
    const record = parseLookRecord({
      v: 1,
      kind: 'look',
      playerId: 7,
      color: 0,
      owned: [0],
      found: copies({ 0: 1 }),
      spent: copies({ 0: 5 }),
      worn: 0,
      at: '2026-01-01T00:00:00.000Z',
    });

    expect(record?.spent).toEqual(copies({ 0: 1 }));
    expect(record?.owned).toEqual([]);
    expect(record?.worn).toBe(-1);
  });

  it('rejects records of another kind or with a broken date', () => {
    const good = makeLookRecord(
      7,
      wardrobe(1, 0, copies({ 0: 1 }), EPOCH_ISO),
      '2026-01-01T00:00:00.000Z',
    );

    expect(parseLookRecord(good)).toEqual(good);
    expect(parseLookRecord({ ...good, kind: 'hiscore' })).toBeNull();
    expect(parseLookRecord({ ...good, v: 2 })).toBeNull();
    expect(parseLookRecord({ ...good, at: 'juče' })).toBeNull();
    expect(parseLookRecord({ ...good, playerId: 0 })).toBeNull();
  });
});


describe('merging wardrobes', () => {
  it('takes the newer colour but adds everything found', () => {
    const older = wardrobe(1, -1, copies({ 0: 1 }), '2026-01-01T00:00:00.000Z');
    const newer = wardrobe(5, 2, copies({ 2: 1, 4: 1 }), '2026-01-02T00:00:00.000Z');
    const expected = {
      look: { color: 5, accessory: 2 },
      found: copies({ 0: 1, 2: 1, 4: 1 }),
      spent: copies(),
      at: newer.at,
    };

    expect(mergeWardrobe(older, newer)).toEqual(expected);
    expect(mergeWardrobe(newer, older)).toEqual(expected);
  });

  it('keeps a copy given back gone even next to an older copy', () => {
    const local = wardrobe(
      1,
      3,
      copies({ 3: 1 }),
      '2026-01-02T00:00:00.000Z',
      copies({ 3: 1 }),
    );
    const remote = wardrobe(1, 3, copies({ 3: 1 }), '2026-01-01T00:00:00.000Z');
    const merged = mergeWardrobe(local, remote);

    expect(accessoryCopies(merged ?? local)).toEqual(copies());
    expect(merged?.look.accessory).toBe(-1);
  });

  it('keeps the age when only one side has a wardrobe', () => {
    const only = wardrobe(3, -1, copies(), EPOCH_ISO);
    expect(mergeWardrobe(null, only)).toBe(only);
    expect(mergeWardrobe(only, null)).toBe(only);
    expect(mergeWardrobe(null, null)).toBeNull();
  });

  it('drops a worn accessory the merged wardrobe does not own', () => {
    const local = wardrobe(1, 5, copies(), '2026-01-01T00:00:00.000Z');
    const remote = wardrobe(2, -1, copies({ 1: 1 }), '2026-01-02T00:00:00.000Z');
    expect(mergeWardrobe(local, remote)?.look.accessory).toBe(-1);
  });
});

describe('stored wardrobe', () => {
  it('round-trips through localStorage and survives junk', () => {
    const store = storage();
    const record = makeLookRecord(
      9,
      wardrobe(4, 3, copies({ 3: 2 }), EPOCH_ISO),
      '2026-01-01T00:00:00.000Z',
    );

    writeLocalWardrobe(store, record);
    expect(readLocalWardrobe(store, 9)).toEqual({
      look: { color: 4, accessory: 3 },
      found: copies({ 3: 2 }),
      spent: copies(),
      at: record.at,
    });
    expect(readLocalWardrobe(store, 10)).toBeNull();

    store.setItem(`${LOOK.storageKey}:9`, '{not json');
    expect(readLocalWardrobe(store, 9)).toBeNull();
    expect(readLocalWardrobe(null, 9)).toBeNull();
  });

  it('asks the group for the newest record of one profile', async () => {
    const asked: unknown[] = [];
    const record = makeLookRecord(
      4,
      wardrobe(6, 1, copies({ 1: 1 }), EPOCH_ISO),
      '2026-01-01T00:00:00.000Z',
    );
    const sdk = {
      listValues: async (options: unknown) => {
        asked.push(options);
        return { ok: true as const, values: [{ id: 1, data: record }], has_more: false, total: 1 };
      },
    };

    const loaded = await loadWardrobe(sdk as never, 4);
    expect(loaded?.look).toEqual({ color: 6, accessory: 1 });
    expect(asked[0]).toMatchObject({
      match: { v: 1, kind: 'look', playerId: 4 },
      orderBy: 'at',
      orderDir: 'desc',
      limit: 1,
    });
  });

  it('treats a failed or empty read as no wardrobe', async () => {
    const failing = {
      listValues: async () => ({ ok: false as const, error: 'unavailable' as const }),
    };
    expect(await loadWardrobe(failing as never, 1)).toBeNull();

    const empty = {
      listValues: async () => ({ ok: true as const, values: [], has_more: false, total: 0 }),
    };
    expect(await loadWardrobe(empty as never, 1)).toBeNull();
  });
});
