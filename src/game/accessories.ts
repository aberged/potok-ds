// The accessories a fish can wear. Pure data: names and glyphs for the HUD,
// weights for how rarely one turns up in the stream. The meshes are built in
// `fish.ts`, so this module stays testable without three.js.

import { ACCESSORY } from './config';

export type Accessory = {
  id: number;
  name: string;
  /** Glyph shown on the HUD button; the 3D version is built in `fish.ts`. */
  glyph: string;
  /** Relative chance of turning up in the stream. */
  weight: number;
};

export const ACCESSORIES: readonly Accessory[] = [
  { id: 0, name: 'Cilindar', glyph: '🎩', weight: 3 },
  { id: 1, name: 'Kačket', glyph: '🧢', weight: 4 },
  { id: 2, name: 'Kruna', glyph: '👑', weight: 1 },
  { id: 3, name: 'Mašna', glyph: '🎀', weight: 3 },
  { id: 4, name: 'Naočare', glyph: '🕶', weight: 2 },
  { id: 5, name: 'Zvonca', glyph: '🔔', weight: 3 },
];

/** Keeps `-1` for "nothing" and puts every other index inside the list. */
export function clampAccessory(index: number): number {
  if (!Number.isFinite(index)) {
    return -1;
  }

  const rounded = Math.round(index);
  return rounded < 0 || rounded >= ACCESSORY.count ? -1 : rounded;
}

export function accessoryName(index: number): string {
  return ACCESSORIES.find((item) => item.id === clampAccessory(index))?.name ?? 'Aksesoar';
}

export function accessoryGlyph(index: number): string {
  return ACCESSORIES.find((item) => item.id === clampAccessory(index))?.glyph ?? '✨';
}

/** Picks an accessory from `roll` in `[0, 1)`, favouring the common ones. */
export function accessoryIndexFor(roll: number): number {
  const total = ACCESSORIES.reduce((sum, item) => sum + item.weight, 0);
  if (total <= 0) {
    return 0;
  }

  const clamped = Math.min(0.999_999, Math.max(0, Number.isFinite(roll) ? roll : 0));
  let target = clamped * total;

  for (const item of ACCESSORIES) {
    if (target < item.weight) {
      return item.id;
    }
    target -= item.weight;
  }

  return ACCESSORIES[ACCESSORIES.length - 1]?.id ?? 0;
}
