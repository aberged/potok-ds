import { describe, expect, it } from 'vitest';
import { RULES } from './config';
import {
  COMBO_IDLE,
  comboActive,
  comboMultiplier,
  comboRemainingMs,
  comboValue,
  registerPickup,
} from './combo';

describe('combo chain', () => {
  it('starts a chain with the first drop', () => {
    const state = registerPickup(COMBO_IDLE, 1_000);

    expect(state.chain).toBe(1);
    expect(state.multiplier).toBe(1);
    expect(state.expiresAt).toBe(1_000 + RULES.comboWindowMs);
    expect(comboActive(state, 1_000)).toBe(true);
    expect(comboRemainingMs(state, 1_000)).toBe(RULES.comboWindowMs);
  });

  it('keeps the chain alive while drops come inside the window', () => {
    const first = registerPickup(COMBO_IDLE, 1_000);
    const second = registerPickup(first, 1_000 + RULES.comboWindowMs - 1);

    expect(second.chain).toBe(2);
    expect(second.expiresAt).toBe(1_000 + RULES.comboWindowMs - 1 + RULES.comboWindowMs);
    expect(comboRemainingMs(second, second.expiresAt - 10)).toBe(10);
  });

  it('breaks the chain after the window', () => {
    const first = registerPickup(COMBO_IDLE, 1_000);
    const late = registerPickup(first, first.expiresAt);

    expect(comboActive(first, first.expiresAt)).toBe(false);
    expect(comboRemainingMs(first, first.expiresAt)).toBe(0);
    expect(late.chain).toBe(1);
    expect(late.multiplier).toBe(1);
  });

  it('raises the multiplier every comboStep drops and caps it', () => {
    expect(comboMultiplier(0)).toBe(1);
    expect(comboMultiplier(1)).toBe(1);
    expect(comboMultiplier(RULES.comboStep)).toBe(1);
    expect(comboMultiplier(RULES.comboStep + 1)).toBe(2);

    const capped = 1 + RULES.comboStep * (RULES.comboMax - 1);
    expect(comboMultiplier(capped)).toBe(RULES.comboMax);
    expect(comboMultiplier(capped + 100)).toBe(RULES.comboMax);
  });

  it('applies the multiplier to both kinds of drop', () => {
    expect(comboValue(RULES.commonScore, 1)).toBe(RULES.commonScore);
    expect(comboValue(RULES.commonScore, 3)).toBe(RULES.commonScore * 3);
    expect(comboValue(RULES.goldenScore, RULES.comboMax)).toBe(RULES.goldenScore * RULES.comboMax);
    expect(comboValue(RULES.commonScore, 0)).toBe(RULES.commonScore);
  });
});
