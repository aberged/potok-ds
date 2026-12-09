import { describe, expect, it } from 'vitest';
import type { PotokSdk } from '../potok';
import {
  dedupeHall,
  flushPending,
  loadHall,
  makeHallRecord,
  parseHallRecord,
  queuePending,
  readPending,
  removePending,
  saveScore,
  type HallRecord,
  type StorageLike,
} from './hof';

class MemoryStorage implements StorageLike {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

function record(playerId: number, username: string, score: number, runId: string): HallRecord {
  return {
    v: 1,
    kind: 'hiscore',
    runId,
    playerId,
    username,
    score,
    at: '2026-12-09T00:00:00.000Z',
  };
}

describe('hall of fame records', () => {
  it('rejects zero scores and parses valid values', () => {
    expect(makeHallRecord(1, 'Ana', 0, 'run')).toBeNull();

    const created = makeHallRecord(1, 'Ana', 12, 'run');
    expect(created).not.toBeNull();
    expect(parseHallRecord(created)).toEqual(created);
    expect(parseHallRecord({ ...created, score: '12' })).toBeNull();
    expect(parseHallRecord({ ...created, at: 'not-a-date' })).toBeNull();
  });

  it('keeps the best score per player', () => {
    const best = dedupeHall([
      record(1, 'Ana', 4, 'a1'),
      record(2, 'Boris', 20, 'b1'),
      record(1, 'Ana', 11, 'a2'),
      record(3, 'Ceca', 7, 'c1'),
    ]);

    expect(best.map((entry) => entry.username)).toEqual(['Boris', 'Ana', 'Ceca']);
    expect(best[1]?.score).toBe(11);
  });
});

describe('pending score backlog', () => {
  it('replaces a pending run instead of duplicating it', () => {
    const storage = new MemoryStorage();
    queuePending(record(1, 'Ana', 5, 'run'), storage);
    queuePending(record(1, 'Ana', 9, 'run'), storage);

    const pending = readPending(storage);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.score).toBe(9);

    removePending('run', storage);
    expect(readPending(storage)).toEqual([]);
  });

  it('flushes successful inserts and keeps failures', async () => {
    const storage = new MemoryStorage();
    queuePending(record(1, 'Ana', 5, 'good'), storage);
    queuePending(record(2, 'Boris', 9, 'bad'), storage);

    const sdk = {
      insertValue: async (value: HallRecord) =>
        value.runId === 'good' ? { ok: true as const, value: {} } : { ok: false as const, error: 'rate_limited' as const },
    } as unknown as PotokSdk;

    await expect(flushPending(sdk, storage)).resolves.toBe(1);
    expect(readPending(storage).map((entry) => entry.runId)).toEqual(['bad']);
  });

  it('queues a failed final save', async () => {
    const storage = new MemoryStorage();
    const sdk = {
      insertValue: async () => ({ ok: false as const, error: 'disconnected' as const }),
    } as unknown as PotokSdk;

    await expect(saveScore(sdk, record(1, 'Ana', 3, 'run'), storage)).resolves.toBe(false);
    expect(readPending(storage)).toHaveLength(1);
  });
});

describe('loadHall', () => {
  it('pages through scores and returns the best run per player', async () => {
    let calls = 0;
    const sdk = {
      listValues: async (options: { offset?: number }) => {
        calls += 1;
        if ((options.offset ?? 0) === 0) {
          return {
            ok: true as const,
            values: [
              { data: record(2, 'Boris', 20, 'b1') },
              { data: record(1, 'Ana', 8, 'a1') },
            ],
            has_more: true,
            total: 3,
          };
        }

        return {
          ok: true as const,
          values: [{ data: record(1, 'Ana', 5, 'a0') }],
          has_more: false,
          total: 3,
        };
      },
    } as unknown as PotokSdk;

    const hall = await loadHall(sdk, 10);
    expect(calls).toBe(2);
    expect(hall.map((entry) => entry.username)).toEqual(['Boris', 'Ana']);
    expect(hall[1]?.score).toBe(8);
  });

  it('ranks by number even when the server sent text order', async () => {
    // The server sorts a data key as text, so "9" comes before "200" and the
    // first row of a player is not necessarily their best run.
    const sdk = {
      listValues: async () => ({
        ok: true as const,
        values: [
          { data: record(1, 'Ana', 9, 'a1') },
          { data: record(1, 'Ana', 200, 'a2') },
          { data: record(2, 'Boris', 100, 'b1') },
        ],
        has_more: false,
        total: 3,
      }),
    } as unknown as PotokSdk;

    const hall = await loadHall(sdk, 10);
    expect(hall.map((entry) => `${entry.username}:${entry.score}`)).toEqual(['Ana:200', 'Boris:100']);
  });

  it('stops at the requested number of players', async () => {
    const sdk = {
      listValues: async () => ({
        ok: true as const,
        values: [record(1, 'Ana', 30, 'a1'), record(2, 'Boris', 20, 'b1'), record(3, 'Ceca', 10, 'c1')].map(
          (data) => ({ data }),
        ),
        has_more: false,
        total: 3,
      }),
    } as unknown as PotokSdk;

    const hall = await loadHall(sdk, 2);
    expect(hall.map((entry) => entry.username)).toEqual(['Ana', 'Boris']);
  });
});
