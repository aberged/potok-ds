import { describe, expect, it } from 'vitest';
import { ACCESSORY, FINDS } from './config';
import { findAt, findLifeLeft, returnedFind } from './finds';

const SEED = 20261209;
const ANCHORS = 36;

/** A moment a find is actually on the water for this seed. */
function busyMoment(offsetFromStart = 1): number {
  for (let bucket = 0; bucket < 400; bucket += 1) {
    const start = bucket * FINDS.bucketMs;
    for (let step = 0; step < FINDS.bucketMs; step += 1_000) {
      const found = findAt(SEED, start + step, ANCHORS);
      if (found) {
        return Math.min(found.expiresAt - 1, start + step + offsetFromStart);
      }
    }
  }

  throw new Error('no find in four hundred buckets');
}

describe('findAt', () => {
  it('answers the same for the same seed and moment', () => {
    const at = busyMoment();
    expect(findAt(SEED, at, ANCHORS)).toEqual(findAt(SEED, at, ANCHORS));
  });

  it('puts the find on a real anchor, for a real accessory', () => {
    const found = findAt(SEED, busyMoment(), ANCHORS);
    expect(found).not.toBeNull();
    if (!found) {
      return;
    }

    expect(found.anchor).toBeGreaterThanOrEqual(0);
    expect(found.anchor).toBeLessThan(ANCHORS);
    expect(found.accessory).toBeGreaterThanOrEqual(0);
    expect(found.accessory).toBeLessThan(ACCESSORY.count);
    expect(found.expiresAt - found.appearsAt).toBe(FINDS.lifetimeMs);
    expect(found.id).toBe(`${Math.floor(found.appearsAt / FINDS.bucketMs)}:${found.accessory}`);
  });

  it('appears only for its lifetime', () => {
    const found = findAt(SEED, busyMoment(), ANCHORS);
    if (!found) {
      throw new Error('missing find');
    }

    expect(findAt(SEED, found.appearsAt - 1, ANCHORS)).toBeNull();
    expect(findAt(SEED, found.expiresAt, ANCHORS)).toBeNull();
    expect(findAt(SEED, found.appearsAt, ANCHORS)?.id).toBe(found.id);
  });

  it('leaves real gaps between the finds', () => {
    let busy = 0;
    const buckets = 600;

    for (let bucket = 0; bucket < buckets; bucket += 1) {
      const start = bucket * FINDS.bucketMs;
      const found = findAt(SEED, start + FINDS.bucketMs - FINDS.lifetimeMs, ANCHORS);
      if (found) {
        busy += 1;
      }
    }

    expect(busy).toBeGreaterThan(0);
    expect(busy).toBeLessThan(buckets);
  });

  it('has nothing to offer without anchors or with a broken clock', () => {
    expect(findAt(SEED, busyMoment(), 0)).toBeNull();
    expect(findAt(SEED, Number.NaN, ANCHORS)).toBeNull();
  });

  it('counts down from one to zero', () => {
    const found = findAt(SEED, busyMoment(), ANCHORS);
    if (!found) {
      throw new Error('missing find');
    }

    expect(findLifeLeft(found, found.appearsAt)).toBe(1);
    expect(findLifeLeft(found, found.expiresAt)).toBe(0);
    expect(findLifeLeft(found, found.expiresAt + 5_000)).toBe(0);
    expect(findLifeLeft(found, found.expiresAt - FINDS.lifetimeMs / 2)).toBeCloseTo(0.5, 2);
  });
});

describe('returnedFind', () => {
  it('lands on the anchor the fish picked and lives like a find', () => {
    const found = returnedFind('run-1:2:1', 2, 7, 1_000);

    expect(found).toEqual({
      id: 'run-1:2:1',
      accessory: 2,
      anchor: 7,
      appearsAt: 1_000,
      expiresAt: 1_000 + FINDS.lifetimeMs,
    });
    expect(findLifeLeft(found, 1_000)).toBe(1);
    expect(findLifeLeft(found, 1_000 + FINDS.lifetimeMs)).toBe(0);
  });

  it('keeps a broken accessory or anchor inside the world', () => {
    expect(returnedFind('x', 99, 4, 0).accessory).toBe(0);
    expect(returnedFind('x', 1, -4, 0).anchor).toBe(0);
    expect(returnedFind('x', 1, 2.7, 0).anchor).toBe(2);
    expect(returnedFind('x', 1, 3, Number.NaN).expiresAt).toBeGreaterThan(0);
  });
});
