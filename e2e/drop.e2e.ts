import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

/** The profile the dev mock gives `?viewer=member`. */
const MEMBER_ID = 3;
const LOOK_KEY = `potok-look-v1:${MEMBER_ID}`;

/**
 * Gives the viewer a wardrobe holding `copies` of the first accessory, worn, as
 * if it had found it in an earlier session.
 */
async function seedWardrobe(page: Page, copies: number): Promise<void> {
  await page.goto('/?viewer=member');
  await page.evaluate(
    ([key, count]) => {
      const found = [count, 0, 0, 0, 0, 0];
      const record = {
        v: 1,
        kind: 'look',
        playerId: 3,
        color: 1,
        owned: count > 0 ? [0] : [],
        found,
        spent: [0, 0, 0, 0, 0, 0],
        worn: count > 0 ? 0 : -1,
        at: new Date().toISOString(),
      };
      localStorage.setItem(String(key), JSON.stringify(record));
    },
    [LOOK_KEY, copies] as const,
  );
  await page.reload();
}

/** The score as the HUD shows it; drops may add to it on their own. */
async function score(page: Page): Promise<number> {
  return Number.parseInt((await page.locator('#hud-score').textContent()) ?? '0', 10);
}

test.describe('returning an accessory', () => {
  test('counts copies, pays 15 and keeps the cooldown', async ({ page }) => {
    const errors = collectErrors(page);
    await seedWardrobe(page, 2);

    const count = page.locator('#look-count');
    const chip = page.locator('#look-accessories .look-chip').nth(1);
    await expect(count).toHaveText('2 kom · 1/6 vrsta');
    await expect(chip).toBeEnabled();
    await expect(chip).toHaveAttribute('title', 'Cilindar ×2');
    await expect(chip.locator('.look-chip-count')).toHaveText('×2');

    await page.locator('#btn-join').click();
    await expect(page.locator('#hud')).toBeVisible();
    await expect(page.locator('#hud-score')).toHaveText('0');

    const first = await score(page);
    await page.keyboard.press('KeyF');
    await expect(count).toHaveText('1 kom · 1/6 vrsta');
    await expect.poll(() => score(page)).toBeGreaterThanOrEqual(first + 15);

    // Inside the cooldown the wardrobe does not move, so a held key cannot farm.
    await page.keyboard.press('KeyF');
    await page.waitForTimeout(300);
    await expect(count).toHaveText('1 kom · 1/6 vrsta');

    // The last copy goes back, and the type leaves the wardrobe with it.
    await page.waitForTimeout(900);
    const second = await score(page);
    await page.keyboard.press('KeyF');
    await expect(count).toHaveText('0 kom · 0/6 vrsta');
    await expect.poll(() => score(page)).toBeGreaterThanOrEqual(second + 15);
    await expect(chip).toBeDisabled();
    expect(errors).toEqual([]);
  });

  test('does nothing without an accessory to give back', async ({ page }) => {
    const errors = collectErrors(page);
    await seedWardrobe(page, 0);

    await expect(page.locator('#look-count')).toHaveText('0 kom · 0/6 vrsta');
    await page.locator('#btn-join').click();
    await expect(page.locator('#hud')).toBeVisible();

    const before = await score(page);
    await page.keyboard.press('KeyF');
    await page.waitForTimeout(400);

    // No copy, no points: only the drops of the arena can move the score.
    expect(await score(page)).toBeLessThan(before + 15);
    expect(errors).toEqual([]);
  });
});
