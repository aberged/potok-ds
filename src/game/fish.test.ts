import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ACCESSORIES } from './accessories';
import { WORLD } from './config';
import { createAccessoryMesh, FISH_BODY } from './fish';

// An accessory the body swallows cannot be seen from any angle, so most of its
// vertices have to sit outside the body's ellipsoid. The body mesh is a sphere
// scaled into that ellipsoid, so the two stay in step through `FISH_BODY`.
const HALF = {
  x: FISH_BODY.radius * FISH_BODY.scale.x,
  y: FISH_BODY.radius * FISH_BODY.scale.y,
  z: FISH_BODY.radius * FISH_BODY.scale.z,
} as const;

/** Above 1 the point is outside the body, below 1 it is inside it. */
function bodyValue(point: THREE.Vector3): number {
  return (
    (point.x / HALF.x) ** 2 +
    (point.y / HALF.y) ** 2 +
    ((point.z - FISH_BODY.centerZ) / HALF.z) ** 2
  );
}

// The camera keeps one fixed angle (`WORLD.cameraOffset` in `scene.ts`), so a
// point is on screen unless the body sits between it and the camera.
const CAMERA = new THREE.Vector3(
  WORLD.cameraOffset.x,
  WORLD.cameraOffset.y,
  WORLD.cameraOffset.z,
).normalize();
const PROBE_STEP = 0.03;

function cameraSees(point: THREE.Vector3): boolean {
  const probe = new THREE.Vector3();

  for (let step = PROBE_STEP; step < 5; step += PROBE_STEP) {
    probe.copy(point).addScaledVector(CAMERA, step);
    if (bodyValue(probe) < 1) {
      return false;
    }
  }

  return true;
}

/** The share of a mesh's vertices that satisfies `predicate`. */
function share(mesh: THREE.Group, predicate: (point: THREE.Vector3) => boolean): number {
  mesh.updateMatrixWorld(true);

  const point = new THREE.Vector3();
  let total = 0;
  let hits = 0;

  mesh.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) {
      return;
    }

    const position = child.geometry.getAttribute('position');
    for (let index = 0; index < position.count; index += 1) {
      point.fromBufferAttribute(position, index).applyMatrix4(child.matrixWorld);
      total += 1;
      if (predicate(point)) {
        hits += 1;
      }
    }
  });

  return total === 0 ? 0 : hits / total;
}

describe('accessory meshes', () => {
  it('pokes out of the fish body, where the camera can see it', () => {
    for (const accessory of ACCESSORIES) {
      const mesh = createAccessoryMesh(accessory.id);
      expect(mesh, accessory.name).not.toBeNull();
      if (!mesh) {
        continue;
      }

      expect(share(mesh, (point) => bodyValue(point) > 1), accessory.name).toBeGreaterThan(0.3);
      expect(share(mesh, cameraSees), accessory.name).toBeGreaterThan(0.3);
    }
  });
});
