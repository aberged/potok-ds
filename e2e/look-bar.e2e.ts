import { expect, test, type Page } from '@playwright/test';
import { ACCESSORIES } from '../src/game/accessories';
import { collectErrors } from './helpers';

/** The profile the dev mock gives `?viewer=member`. */
const MEMBER_ID = 3;
const LOOK_KEY = `potok-look-v1:${MEMBER_ID}`;

/**
 * Gives the viewer two accessories, the first one worn, as if it had found them
 * in an earlier session.
 */
async function seedWardrobe(page: Page): Promise<void> {
  await page.goto('/?viewer=member');
  await page.evaluate((key) => {
    const record = {
      v: 1,
      kind: 'look',
      playerId: 3,
      color: 1,
      owned: [0, 1],
      found: [1, 1, 0, 0, 0, 0],
      spent: [0, 0, 0, 0, 0, 0],
      worn: 0,
      at: new Date().toISOString(),
    };
    localStorage.setItem(String(key), JSON.stringify(record));
  }, LOOK_KEY);
  await page.reload();
}

test.describe('accessory palette in the arena', () => {
  test('changes what the fish wears without leaving the stream', async ({ page }) => {
    const errors = collectErrors(page);
    await seedWardrobe(page);

    await page.locator('#btn-join').click();
    await expect(page.locator('#hud')).toBeVisible();

    const bar = page.locator('#look-bar');
    await expect(bar).toBeHidden();

    await page.locator('#btn-look').click();
    await expect(bar).toBeVisible();

    // The bare chip plus every type; only the two found ones can be worn.
    const chips = bar.locator('.look-chip');
    await expect(chips).toHaveCount(1 + ACCESSORIES.length);
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(chips.nth(2)).toBeEnabled();
    await expect(chips.nth(3)).toBeDisabled();

    await chips.nth(2).click();
    await expect(chips.nth(2)).toHaveAttribute('aria-pressed', 'true');
    // Picking one closes the palette and leaves the fish in the water.
    await expect(bar).toBeHidden();
    await expect(page.locator('#hud')).toBeVisible();

    // The choice belongs to the profile, so a reload keeps it.
    await page.reload();
    await expect(page.locator('#look-accessories .look-chip').nth(2)).toHaveClass(/is-active/);
    expect(errors).toEqual([]);
  });

  test('opens with C and closes with C or Escape', async ({ page }) => {
    const errors = collectErrors(page);
    await seedWardrobe(page);

    await page.locator('#btn-join').click();
    await expect(page.locator('#hud')).toBeVisible();

    const bar = page.locator('#look-bar');
    const open = page.locator('#btn-look');

    await page.keyboard.press('KeyC');
    await expect(bar).toBeVisible();
    await expect(open).toHaveAttribute('aria-expanded', 'true');

    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await expect(open).toHaveAttribute('aria-expanded', 'false');

    await page.keyboard.press('KeyC');
    await expect(bar).toBeVisible();
    await page.keyboard.press('KeyC');
    await expect(bar).toBeHidden();
    expect(errors).toEqual([]);
  });
});
