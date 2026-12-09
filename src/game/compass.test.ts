import { describe, expect, it } from 'vitest';
import { findPointer, groundToScreen } from './compass';

describe('groundToScreen', () => {
  it('puts +x on the right of the screen and +z on the left', () => {
    expect(groundToScreen(1, 0).right).toBeGreaterThan(0);
    expect(groundToScreen(0, 1).right).toBeLessThan(0);
    expect(groundToScreen(1, 0).right).toBeCloseTo(-groundToScreen(0, 1).right, 6);
  });

  it('turns both ground axes downwards, because the camera looks down at them', () => {
    expect(groundToScreen(1, 0).up).toBeLessThan(0);
    expect(groundToScreen(0, 1).up).toBeLessThan(0);
  });

  it('sends the ground away from the camera straight up the screen', () => {
    const away = groundToScreen(-1, -1);
    expect(away.right).toBeCloseTo(0, 6);
    expect(away.up).toBeGreaterThan(0);
  });

  it('has an answer for a broken direction', () => {
    expect(groundToScreen(Number.NaN, 0)).toEqual({ right: 0, up: 0 });
    expect(groundToScreen(0, Number.POSITIVE_INFINITY)).toEqual({ right: 0, up: 0 });
  });
});

describe('findPointer', () => {
  it('keeps the arrow still once the fish is on the find', () => {
    expect(findPointer({ x: 3, z: 4 }, { x: 3, z: 4 })).toEqual({ angle: 0, distance: 0 });
  });

  it('measures the ground distance', () => {
    expect(findPointer({ x: 0, z: 0 }, { x: 3, z: 4 }).distance).toBeCloseTo(5, 6);
  });

  it('answers a find to the screen right with a clockwise quarter turn', () => {
    // +x is the right of the screen, so the HUD rotation passes a quarter turn
    // and stays short of a half one (the ground there is lower on screen).
    const pointer = findPointer({ x: 0, z: 0 }, { x: 12, z: 0 });
    expect(pointer.angle).toBeGreaterThan(Math.PI / 2);
    expect(pointer.angle).toBeLessThan(Math.PI);
  });

  it('answers a find the other way across the water to the upper left', () => {
    // -x is the left of the screen, and that far corner is also higher up.
    const pointer = findPointer({ x: 0, z: 0 }, { x: -12, z: 0 });
    expect(pointer.angle).toBeGreaterThan(-Math.PI / 2);
    expect(pointer.angle).toBeLessThan(0);
  });

  it('answers a find towards the far bank up and to the right', () => {
    const pointer = findPointer({ x: 0, z: 0 }, { x: 0, z: -12 });
    expect(pointer.angle).toBeGreaterThan(0);
    expect(pointer.angle).toBeLessThan(Math.PI / 2);
  });

  it('sends a fish swimming against the arrow straight back', () => {
    const there = findPointer({ x: 0, z: 0 }, { x: 10, z: 6 }).angle;
    const back = findPointer({ x: 10, z: 6 }, { x: 0, z: 0 }).angle;
    const gap = Math.abs(there - back);
    expect(Math.min(gap, Math.PI * 2 - gap)).toBeCloseTo(Math.PI, 5);
  });

  it('has an answer for a broken position', () => {
    expect(findPointer({ x: 0, z: 0 }, { x: Number.NaN, z: 0 })).toEqual({
      angle: 0,
      distance: 0,
    });
  });
});
