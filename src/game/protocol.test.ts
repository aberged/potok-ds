import { describe, expect, it } from 'vitest';
import { WORLD } from './config';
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
    });
  });

  it('accepts and clamps a take message', () => {
    expect(parseLiveMessage({ t: 'k', r: 'run-1', a: 99 })).toEqual({
      t: 'k',
      r: 'run-1',
      a: 63,
    });
  });

  it('rejects malformed or untrusted values', () => {
    expect(parseLiveMessage(null)).toBeNull();
    expect(parseLiveMessage([])).toBeNull();
    expect(parseLiveMessage({ t: 's', r: '', x: 0, z: 0, h: 0, s: 0 })).toBeNull();
    expect(parseLiveMessage({ t: 's', r: 'run', x: Number.NaN, z: 0, h: 0, s: 0 })).toBeNull();
    expect(parseLiveMessage({ t: 'k', r: 'run', a: '4' })).toBeNull();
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
