import { describe, expect, it } from 'vitest';
import { BAIT, WORLD } from './config';
import { baitHit, baitPhase, baitView, baitsAt, type WorldBait } from './baits';
import { generateWorld, type WorldLayout } from './world';

const SEED = 20261209;

/** A moment a bait is actually on the water for this seed. */
function busyMoment(layout: WorldLayout): number {
  for (let window = 0; window < 400; window += 1) {
    const at = window * BAIT.windowMs + 5_000;
    if (baitsAt(layout, at).length > 0) {
      return at;
    }
  }

  throw new Error('no bait in four hundred windows');
}

function busyBait(layout: WorldLayout): WorldBait {
  const [bait] = baitsAt(layout, busyMoment(layout));
  if (!bait) {
    throw new Error('missing bait');
  }

  return bait;
}

describe('baitsAt', () => {
  const layout = generateWorld(SEED);
  const at = busyMoment(layout);

  it('is deterministic for the same seed and moment', () => {
    expect(baitsAt(layout, at)).toEqual(baitsAt(layout, at));

    // A different world puts its fishermen elsewhere, so the floats move too.
    const other = generateWorld(42);
    const times = [at, at + BAIT.windowMs, at + BAIT.windowMs * 2];
    const differs = times.some(
      (time) => JSON.stringify(baitsAt(other, time)) !== JSON.stringify(baitsAt(layout, time)),
    );
    expect(differs).toBe(true);
  });

  it('throws one bait per fisherman, named by its window', () => {
    const baits = baitsAt(layout, at);
    const fishers = new Set(baits.map((bait) => bait.fisher));

    expect(baits.length).toBeGreaterThan(0);
    expect(fishers.size).toBe(baits.length);

    const window = Math.floor(at / BAIT.windowMs);
    for (const bait of baits) {
      expect(bait.id).toBe(`${bait.fisher}:${window}`);
      expect(bait.expiresAt - bait.landsAt).toBe(BAIT.floatMs);
      expect(bait.landsAt - bait.castStartAt).toBe(BAIT.castMs);
    }
  });

  it('lands every float in the fishable water, on its own side of the stream', () => {
    for (const bait of baitsAt(layout, at)) {
      const fisher = layout.fishers[bait.fisher];
      expect(fisher, bait.id).toBeTruthy();
      if (!fisher) {
        continue;
      }

      expect(Math.abs(bait.x)).toBeLessThanOrEqual(WORLD.playX);
      expect(Math.abs(bait.z)).toBeLessThanOrEqual(WORLD.playZ);
      expect(Math.sign(bait.x)).toBe(fisher.side);

      const reachX = Math.abs(bait.x - fisher.x);
      expect(reachX).toBeGreaterThanOrEqual(BAIT.minReach - 0.001);
      expect(reachX).toBeLessThanOrEqual(BAIT.maxReach + 0.001);
      expect(Math.abs(bait.z - fisher.z)).toBeLessThanOrEqual(BAIT.spreadZ + 0.001);
    }
  });

  it('leaves quiet fishermen and quiet windows', () => {
    let fullest = 0;
    let quieter = 0;

    for (let window = 0; window < 600; window += 1) {
      const count = baitsAt(layout, window * BAIT.windowMs + 5_000).length;
      fullest = Math.max(fullest, count);
      if (count < layout.fishers.length) {
        quieter += 1;
      }
    }

    expect(fullest).toBeGreaterThan(0);
    expect(quieter).toBeGreaterThan(0);
  });

  it('has nothing to throw without fishermen or with a broken clock', () => {
    expect(baitsAt({ ...layout, fishers: [] }, at)).toEqual([]);
    expect(baitsAt(layout, Number.NaN)).toEqual([]);
  });
});

describe('bait phases and the hook', () => {
  const layout = generateWorld(SEED);
  const bait = busyBait(layout);

  it('flies first and then floats', () => {
    expect(baitPhase(bait, bait.castStartAt - 1)).toBe('gone');
    expect(baitPhase(bait, bait.castStartAt)).toBe('cast');
    expect(baitPhase(bait, bait.landsAt - 1)).toBe('cast');
    expect(baitPhase(bait, bait.landsAt)).toBe('float');
    expect(baitPhase(bait, bait.expiresAt - 1)).toBe('float');
    expect(baitPhase(bait, bait.expiresAt)).toBe('gone');

    expect(baitView(bait, bait.castStartAt)?.flight).toBe(0);
    expect(baitView(bait, bait.landsAt)?.flight).toBe(1);
    expect(baitView(bait, bait.expiresAt)).toBeNull();
  });

  it('hooks only a fish that touches a float on the water', () => {
    const floating = baitView(bait, bait.landsAt + 10);
    expect(floating?.phase).toBe('float');
    if (!floating) {
      return;
    }

    expect(baitHit(bait.x, bait.z, floating)).toBe(true);
    expect(baitHit(bait.x + BAIT.hitRadius + 0.2, bait.z, floating)).toBe(false);
    expect(baitHit(bait.x, bait.z + BAIT.hitRadius + 0.2, floating)).toBe(false);

    // A bait still in the air cannot catch anything.
    const flying = baitView(bait, bait.castStartAt + 10);
    expect(flying?.phase).toBe('cast');
    if (flying) {
      expect(baitHit(bait.x, bait.z, flying)).toBe(false);
    }
  });
});
