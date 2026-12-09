// Where a point of the arena lies on screen, for the HUD pointer to the find.
// The camera is orthographic and keeps one fixed angle (the `WORLD.cameraOffset`
// that `scene.ts` adds to its target), so the ground plane maps to the screen
// with a constant basis. No matrices, and the pointing is pure, so the pointer
// can be tested without a renderer.

import { WORLD } from './config';

export type FindPointer = {
  /** HUD rotation: 0 points up the screen, and it grows clockwise. */
  angle: number;
  /** Distance along the ground, in world units. */
  distance: number;
};

type Ground = { x: number; z: number };

/**
 * The camera axes of the arena, projected onto the ground plane. `lookAt` puts
 * the camera's right axis along cross(up, eye - target) and its up axis along
 * cross(eye - target, right), and the eye sits at the target plus the offset.
 */
const SCREEN = (() => {
  const { x, y, z } = WORLD.cameraOffset;
  const length = Math.hypot(x, y, z) || 1;
  const back = { x: x / length, y: y / length, z: z / length };

  const rightLength = Math.hypot(back.z, back.x) || 1;
  const right = { x: back.z / rightLength, z: -back.x / rightLength };

  return {
    right,
    up: { x: back.y * right.z, z: -back.y * right.x },
  };
})();

/** A ground direction as the screen sees it: right, and upwards. */
export function groundToScreen(dx: number, dz: number): { right: number; up: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) {
    return { right: 0, up: 0 };
  }

  return {
    right: SCREEN.right.x * dx + SCREEN.right.z * dz,
    up: SCREEN.up.x * dx + SCREEN.up.z * dz,
  };
}

/**
 * The arrow that points from `from` to `to`: a rotation for the HUD (0 is up,
 * positive turns clockwise) and the ground distance the fish has to cover.
 */
export function findPointer(from: Ground, to: Ground): FindPointer {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) {
    return { angle: 0, distance: 0 };
  }

  const distance = Math.hypot(dx, dz);
  if (distance === 0) {
    // The fish is on the find: there is no direction to point in, and the screen
    // axes of a zero vector are signed zeros, which `atan2` would read as a
    // half turn.
    return { angle: 0, distance: 0 };
  }

  const screen = groundToScreen(dx, dz);
  return {
    // A target straight up the screen gives 0, one to the right gives a quarter
    // turn clockwise, which is what CSS `rotate()` expects.
    angle: Math.atan2(screen.right, screen.up),
    distance,
  };
}
