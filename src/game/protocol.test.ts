import { describe, expect, it } from 'vitest';
import { ACCESSORY, EMOTE, LOOK, MESSAGE, WORLD } from './config';
import {
  lerpAngle,
  normalizeHeading,
  parseLiveMessage,
  sampleSnapshots,
  shortestAngleDelta,
} from './protocol';

describe('parseLiveMessage', () => {
  it('accepts and clamps a state message', () => {
    const message = parseLiveMessage({
      t: 's',
      r: 'run-1',
      x: 9_999,
      z: -9_999,
      h: -Math.PI,
      s: 12.6,
    });

    expect(message).toEqual({
      t: 's',
      r: 'run-1',
      x: WORLD.playX + 2,
      z: -WORLD.playZ - 2,
      h: Math.PI,
      s: 13,
      // A message from before the look existed still reads as a plain fish.
      c: 0,
      a: -1,
    });
  });

  it('carries and clamps the look of a fish', () => {
    const message = parseLiveMessage({
      t: 's',
      r: 'run-1',
      x: 0,
      z: 0,
      h: 0,
      s: 1,
      c: 99,
      a: 99,
    });

    expect(message).toMatchObject({ c: LOOK.palette.length - 1, a: ACCESSORY.count - 1 });

    expect(
      parseLiveMessage({ t: 's', r: 'run-1', x: 0, z: 0, h: 0, s: 1, c: -3, a: -9 }),
    ).toMatchObject({ c: 0, a: -1 });
  });

  it('accepts and clamps a take message', () => {
    expect(parseLiveMessage({ t: 'k', r: 'run-1', a: 99 })).toEqual({
      t: 'k',
      r: 'run-1',
      a: 63,
    });
  });

  it('accepts and clamps an emote message', () => {
    expect(parseLiveMessage({ t: 'e', r: 'run-1', i: 99 })).toEqual({
      t: 'e',
      r: 'run-1',
      i: EMOTE.count - 1,
    });
    expect(parseLiveMessage({ t: 'e', r: 'run-1', i: -4 })).toEqual({ t: 'e', r: 'run-1', i: 0 });
    expect(parseLiveMessage({ t: 'e', r: 'run-1', i: 2.4 })).toEqual({ t: 'e', r: 'run-1', i: 2 });
  });

  it('accepts and normalizes a dash message', () => {
    expect(parseLiveMessage({ t: 'd', r: 'run-1', h: -Math.PI / 2 })).toEqual({
      t: 'd',
      r: 'run-1',
      h: (Math.PI * 3) / 2,
    });
  });

  it('accepts a find message and rejects a nameless one', () => {
    expect(parseLiveMessage({ t: 'a', r: 'run-1', s: '812:4' })).toEqual({
      t: 'a',
      r: 'run-1',
      s: '812:4',
    });
    expect(parseLiveMessage({ t: 'a', r: 'run-1' })).toBeNull();
    expect(parseLiveMessage({ t: 'a', r: 'run-1', s: '' })).toBeNull();
    expect(parseLiveMessage({ t: 'a', r: 'run-1', s: 4 })).toBeNull();
  });

  it('accepts a returned find and clamps its anchor', () => {
    expect(parseLiveMessage({ t: 'r', r: 'run-1', a: 2, n: 9, i: 'run-1:2:1' })).toEqual({
      t: 'r',
      r: 'run-1',
      a: 2,
      n: 9,
      i: 'run-1:2:1',
    });
    expect(parseLiveMessage({ t: 'r', r: 'run-1', a: 99, n: 99, i: 'x' })).toMatchObject({
      a: ACCESSORY.count - 1,
      n: 63,
    });
    expect(parseLiveMessage({ t: 'r', r: 'run-1', a: 1, n: 1 })).toBeNull();
    expect(parseLiveMessage({ t: 'r', r: 'run-1', a: 1, i: 'x' })).toBeNull();
    expect(parseLiveMessage({ t: 'r', r: 'run-1', n: 1, i: 'x' })).toBeNull();
    expect(parseLiveMessage({ t: 'r', r: 'run-1', a: 1, n: 1, i: '' })).toBeNull();
  });

  it('accepts a message and cleans its text', () => {
    expect(parseLiveMessage({ t: 'm', r: 'run-1', m: '  hej   tamo  ' })).toEqual({
      t: 'm',
      r: 'run-1',
      m: 'hej tamo',
    });

    const long = parseLiveMessage({ t: 'm', r: 'run-1', m: 'x'.repeat(300) });
    expect(long?.t).toBe('m');
    if (long?.t === 'm') {
      expect(long.m).toHaveLength(MESSAGE.maxLength);
    }
  });

  it('rejects a message that carries no text', () => {
    expect(parseLiveMessage({ t: 'm', r: 'run-1' })).toBeNull();
    expect(parseLiveMessage({ t: 'm', r: 'run-1', m: 7 })).toBeNull();
    expect(parseLiveMessage({ t: 'm', r: 'run-1', m: '   ' })).toBeNull();
  });

  it('rejects malformed or untrusted values', () => {
    expect(parseLiveMessage(null)).toBeNull();
    expect(parseLiveMessage([])).toBeNull();
    expect(parseLiveMessage({ t: 's', r: '', x: 0, z: 0, h: 0, s: 0 })).toBeNull();
    expect(parseLiveMessage({ t: 's', r: 'run', x: Number.NaN, z: 0, h: 0, s: 0 })).toBeNull();
    expect(parseLiveMessage({ t: 'k', r: 'run', a: '4' })).toBeNull();
    expect(parseLiveMessage({ t: 'e', r: 'run' })).toBeNull();
    expect(parseLiveMessage({ t: 'e', r: 'run', i: '2' })).toBeNull();
    expect(parseLiveMessage({ t: 'd', r: 'run' })).toBeNull();
    expect(parseLiveMessage({ t: 'd', r: 'run', h: 'north' })).toBeNull();
    expect(parseLiveMessage({ t: 'other', r: 'run' })).toBeNull();
  });
});

describe('snapshot interpolation', () => {
  const snapshots = [
    { at: 0, x: 0, z: 0, h: 0 },
    { at: 100, x: 10, z: 20, h: Math.PI / 2 },
  ];

  it('returns the first and last snapshot outside the buffer', () => {
    expect(sampleSnapshots(snapshots, -10)).toEqual({ x: 0, z: 0, h: 0 });
    expect(sampleSnapshots(snapshots, 150)).toEqual({ x: 10, z: 20, h: Math.PI / 2 });
  });

  it('interpolates position and heading', () => {
    const sampled = sampleSnapshots(snapshots, 50);
    expect(sampled?.x).toBeCloseTo(5);
    expect(sampled?.z).toBeCloseTo(10);
    expect(sampled?.h).toBeCloseTo(Math.PI / 4);
  });

  it('handles empty buffers', () => {
    expect(sampleSnapshots([], 0)).toBeNull();
  });
});

describe('angle helpers', () => {
  it('normalizes negative headings', () => {
    expect(normalizeHeading(-Math.PI)).toBeCloseTo(Math.PI);
    expect(normalizeHeading(Math.PI * 3)).toBeCloseTo(Math.PI);
  });

  it('takes the short way around the circle', () => {
    expect(shortestAngleDelta(3, -3)).toBeCloseTo(0.283, 2);
    expect(lerpAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 2);
  });
});
