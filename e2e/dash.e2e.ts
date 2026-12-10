import { expect, test } from '@playwright/test';
import { collectErrors, countDashes, joinArena } from './helpers';

test.describe('dash on hold', () => {
  test('holding Space keeps firing the dash on its cooldown', async ({ page }) => {
    const errors = collectErrors(page);

    await joinArena(page);
    await page.keyboard.down('Space');
    // Four seconds hold three or four dashes at a 1.2 s cooldown, and at most
    // two at the old 2.4 s one.
    const dashes = await countDashes(page, 4_000);
    await page.keyboard.up('Space');

    expect(dashes).toBeGreaterThanOrEqual(3);

    // Let go: the ring fills up to full and stays there, so nothing dashes on.
    await expect(page.locator('#btn-action')).toHaveClass(/is-ready/, { timeout: 5_000 });
    expect(await countDashes(page, 1_500)).toBe(0);
    expect(errors).toEqual([]);
  });
});
