import { HALL, WORLD } from './config';
import type { PotokError, PotokSdk } from '../potok';

export type HallRecord = {
  v: 1;
  kind: 'hiscore';
  runId: string;
  playerId: number;
  username: string;
  score: number;
  at: string;
};

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function parseHallRecord(value: unknown): HallRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  if (value.v !== 1 || value.kind !== 'hiscore') {
    return null;
  }

  if (
    typeof value.runId !== 'string' ||
    value.runId.length < 1 ||
    value.runId.length > 64 ||
    !finiteNumber(value.playerId) ||
    value.playerId < 1 ||
    typeof value.username !== 'string'
  ) {
    return null;
  }

  if (!finiteNumber(value.score) || !Number.isFinite(new Date(String(value.at)).getTime())) {
    return null;
  }

  return {
    v: 1,
    kind: 'hiscore',
    runId: value.runId,
    playerId: Math.round(value.playerId),
    username: value.username.trim().slice(0, 80),
    score: Math.round(Math.min(Math.max(value.score, 0), WORLD.maxScore)),
    at: new Date(String(value.at)).toISOString(),
  };
}

export function makeRunId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    // Fall through to the timestamp fallback.
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function makeHallRecord(
  playerId: number,
  username: string,
  score: number,
  runId: string,
): HallRecord | null {
  if (score <= 0) {
    return null;
  }

  return {
    v: 1,
    kind: 'hiscore',
    runId,
    playerId,
    username: username.trim().slice(0, 80),
    score: Math.min(Math.round(score), WORLD.maxScore),
    at: new Date().toISOString(),
  };
}

export function safeLocalStorage(): StorageLike | null {
  try {
    const storage = window.localStorage;
    const probe = '__potok_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

export function dedupeHall(records: readonly HallRecord[], limit: number = HALL.limit): HallRecord[] {
  const best = new Map<number, HallRecord>();

  for (const record of records) {
    const previous = best.get(record.playerId);
    if (!previous || record.score > previous.score) {
      best.set(record.playerId, record);
    }
  }

  return [...best.values()]
    .sort((left, right) => right.score - left.score || left.username.localeCompare(right.username))
    .slice(0, limit);
}

export function readPending(storage: StorageLike | null): HallRecord[] {
  if (!storage) {
    return [];
  }

  try {
    const raw = storage.getItem(HALL.pendingKey);
    if (!raw) {
      return [];
    }

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    const records = new Map<string, HallRecord>();
    for (const entry of parsed) {
      const record = parseHallRecord(entry);
      if (!record) {
        continue;
      }

      const previous = records.get(record.runId);
      if (!previous || record.score >= previous.score) {
        records.set(record.runId, record);
      }
    }

    return [...records.values()].slice(-HALL.pendingLimit);
  } catch {
    return [];
  }
}

export function writePending(records: readonly HallRecord[], storage: StorageLike | null): void {
  if (!storage) {
    return;
  }

  try {
    storage.setItem(HALL.pendingKey, JSON.stringify(records.slice(-HALL.pendingLimit)));
  } catch {
    // A blocked or full localStorage only loses the crash-safety net.
  }
}

export function queuePending(record: HallRecord, storage: StorageLike | null): void {
  if (!storage) {
    return;
  }

  const records = readPending(storage);
  const index = records.findIndex((entry) => entry.runId === record.runId);
  if (index >= 0) {
    const existing = records[index];
    if (!existing || record.score >= existing.score) {
      records[index] = record;
    }
  } else {
    records.push(record);
  }

  writePending(records, storage);
}

export function removePending(runId: string, storage: StorageLike | null): void {
  if (!storage) {
    return;
  }

  const records = readPending(storage).filter((record) => record.runId !== runId);
  writePending(records, storage);
}

export async function flushPending(sdk: PotokSdk, storage: StorageLike | null): Promise<number> {
  const records = readPending(storage);
  if (records.length === 0) {
    return 0;
  }

  const remaining: HallRecord[] = [];
  let flushed = 0;

  for (const record of records) {
    try {
      const reply = await sdk.insertValue(record);
      if (reply.ok) {
        flushed += 1;
      } else {
        remaining.push(record);
      }
    } catch {
      remaining.push(record);
    }
  }

  writePending(remaining, storage);
  return flushed;
}

export async function saveScore(
  sdk: PotokSdk,
  record: HallRecord | null,
  storage: StorageLike | null,
): Promise<boolean> {
  if (!record) {
    return true;
  }

  try {
    const reply = await sdk.insertValue(record);
    if (reply.ok) {
      removePending(record.runId, storage);
      return true;
    }
  } catch {
    // Keep the pending record for the next open.
  }

  queuePending(record, storage);
  return false;
}

export async function loadHall(sdk: PotokSdk, limit: number = HALL.limit): Promise<HallRecord[]> {
  const records: HallRecord[] = [];

  for (let page = 0; page < HALL.maxPages; page += 1) {
    const reply = await sdk.listValues({
      match: { v: 1, kind: 'hiscore' },
      // The server sorts a data key as text, so this only leans the pages
      // toward the bigger numbers. `dedupeHall` below ranks by score and keeps
      // the best run of each player, which the server order cannot be trusted
      // with ("9" sorts above "100").
      orderBy: 'score',
      orderDir: 'desc',
      limit: HALL.pageSize,
      offset: page * HALL.pageSize,
    });

    if (!reply.ok) {
      if (page === 0) {
        throw new Error(errorText(reply));
      }
      break;
    }

    for (const value of reply.values) {
      const record = parseHallRecord(value.data);
      if (record) {
        records.push(record);
      }
    }

    if (!reply.has_more) {
      break;
    }
  }

  return dedupeHall(records, limit);
}

function errorText(reply: PotokError): string {
  return reply.message ?? reply.error;
}
