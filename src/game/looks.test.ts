import { describe, expect, it } from 'vitest';
import { LOOK } from './config';
import type { StorageLike } from './hof';
import {
  EPOCH_ISO,
  clampColor,
  defaultLook,
  loadWardrobe,
  makeLookRecord,
  mergeWardrobe,
  normalizeLook,
  normalizeOwned,
  paletteColorName,
  paletteCss,
  paletteHue,
  parseLookRecord,
  readLocalWardrobe,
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

function wardrobe(color: number, accessory: number, owned: number[], at: string): Wardrobe {
  return { look: { color, accessory }, owned, at };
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

describe('look records', () => {
  it('keeps owned accessories unique and sorted', () => {
    expect(normalizeOwned([3, 1, 3, -1, 99, 'x'])).toEqual([1, 3]);
    expect(normalizeOwned(null)).toEqual([]);
  });

  it('never wears an accessory that is not owned', () => {
    const record = makeLookRecord(7, wardrobe(2, 4, [1], EPOCH_ISO), '2026-01-01T00:00:00.000Z');
    expect(record.worn).toBe(-1);

    const owned = makeLookRecord(7, wardrobe(2, 1, [1], EPOCH_ISO), '2026-01-01T00:00:00.000Z');
    expect(owned.worn).toBe(1);
    expect(owned).toMatchObject({ v: 1, kind: 'look', playerId: 7, color: 2 });
  });

  it('rejects records of another kind or with a broken date', () => {
    const good = makeLookRecord(7, wardrobe(1, 0, [0], EPOCH_ISO), '2026-01-01T00:00:00.000Z');

    expect(parseLookRecord(good)).toEqual(good);
    expect(parseLookRecord({ ...good, kind: 'hiscore' })).toBeNull();
    expect(parseLookRecord({ ...good, v: 2 })).toBeNull();
    expect(parseLookRecord({ ...good, at: 'juče' })).toBeNull();
    expect(parseLookRecord({ ...good, playerId: 0 })).toBeNull();
    expect(parseLookRecord({ ...good, owned: 'all' })).toEqual({ ...good, owned: [], worn: -1 });
  });
});


describe('merging wardrobes', () => {
  it('takes the newer colour but adds everything found', () => {
    const older = wardrobe(1, -1, [0], '2026-01-01T00:00:00.000Z');
    const newer = wardrobe(5, 2, [2, 4], '2026-01-02T00:00:00.000Z');

    expect(mergeWardrobe(older, newer)).toEqual({
      look: { color: 5, accessory: 2 },
      owned: [0, 2, 4],
      at: newer.at,
    });
    expect(mergeWardrobe(newer, older)).toEqual({
      look: { color: 5, accessory: 2 },
      owned: [0, 2, 4],
      at: newer.at,
    });
  });

  it('keeps the age when only one side has a wardrobe', () => {
    const only = wardrobe(3, -1, [], EPOCH_ISO);
    expect(mergeWardrobe(null, only)).toBe(only);
    expect(mergeWardrobe(only, null)).toBe(only);
    expect(mergeWardrobe(null, null)).toBeNull();
  });

  it('drops a worn accessory the merged wardrobe does not own', () => {
    const local = wardrobe(1, 5, [], '2026-01-01T00:00:00.000Z');
    const remote = wardrobe(2, -1, [1], '2026-01-02T00:00:00.000Z');
    expect(mergeWardrobe(local, remote)?.look.accessory).toBe(-1);
  });
});

describe('stored wardrobe', () => {
  it('round-trips through localStorage and survives junk', () => {
    const store = storage();
    const record = makeLookRecord(9, wardrobe(4, 3, [3], EPOCH_ISO), '2026-01-01T00:00:00.000Z');

    writeLocalWardrobe(store, record);
    expect(readLocalWardrobe(store, 9)).toEqual({
      look: { color: 4, accessory: 3 },
      owned: [3],
      at: record.at,
    });
    expect(readLocalWardrobe(store, 10)).toBeNull();

    store.setItem(`${LOOK.storageKey}:9`, '{not json');
    expect(readLocalWardrobe(store, 9)).toBeNull();
    expect(readLocalWardrobe(null, 9)).toBeNull();
  });

  it('asks the group for the newest record of one profile', async () => {
    const asked: unknown[] = [];
    const record = makeLookRecord(4, wardrobe(6, 1, [1], EPOCH_ISO), '2026-01-01T00:00:00.000Z');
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
