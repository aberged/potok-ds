// The chain of drops taken one after another. A drop inside the window keeps
// the chain alive and raises the multiplier, a pause resets it. Kept pure (no
// clock, no scene) so the scoring rule can be tested on its own.

import { RULES } from './config';

export type ComboState = {
  /** Drops taken in a row inside the window; 0 when there is no chain. */
  chain: number;
  /** What a drop is worth right now, from 1 to `RULES.comboMax`. */
  multiplier: number;
  /** `performance.now()` when the chain lapses; 0 when there is no chain. */
  expiresAt: number;
};

export const COMBO_IDLE: ComboState = { chain: 0, multiplier: 1, expiresAt: 0 };

/** The multiplier a chain of `chain` drops is worth. */
export function comboMultiplier(chain: number): number {
  if (chain <= 0) {
    return 1;
  }

  const step = Math.max(1, RULES.comboStep);
  return Math.min(RULES.comboMax, 1 + Math.floor((chain - 1) / step));
}

export function comboActive(state: ComboState, now: number): boolean {
  return state.chain > 0 && now < state.expiresAt;
}

/** Milliseconds the chain still has; 0 once it lapsed. */
export function comboRemainingMs(state: ComboState, now: number): number {
  return comboActive(state, now) ? Math.max(0, state.expiresAt - now) : 0;
}

/** Adds one drop to the chain, or starts a new one after a pause. */
export function registerPickup(state: ComboState, now: number): ComboState {
  const chain = comboActive(state, now) ? state.chain + 1 : 1;
  return { chain, multiplier: comboMultiplier(chain), expiresAt: now + RULES.comboWindowMs };
}

/** Points one drop is worth with the current multiplier. */
export function comboValue(base: number, multiplier: number): number {
  return Math.round(base * Math.max(1, multiplier));
}
