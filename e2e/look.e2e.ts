import { expect, test } from '@playwright/test';
import { ACCESSORIES } from '../src/game/accessories';
import { LOOK } from '../src/game/config';
import { joinArena } from './helpers';

test.describe('fish look', () => {
  test('picks a colour, paints the fish and keeps it after a reload', async ({ page }) => {
    await page.goto('/?viewer=member');

    const block = page.locator('#look-block');
    await expect(block).toBeVisible();

    const swatches = block.locator('.look-swatch');
    await expect(swatches).toHaveCount(LOOK.palette.length);

    // The wardrobe starts empty: a "nothing" chip and six locked accessories.
    const chips = block.locator('.look-chip');
    await expect(chips).toHaveCount(1 + ACCESSORIES.length);
    await expect(page.locator('#look-count')).toHaveText(`0 kom · 0/${ACCESSORIES.length} vrsta`);
    for (let index = 1; index <= ACCESSORIES.length; index += 1) {
      await expect(chips.nth(index)).toBeDisabled();
    }

    const chosen = 3;
    await expect(swatches.nth(chosen)).toHaveAttribute('aria-pressed', 'false');
    await swatches.nth(chosen).click();
    await expect(swatches.nth(chosen)).toHaveAttribute('aria-pressed', 'true');

    await joinArena(page);

    // The dot of the player's own row in the ranking uses the chosen colour.
    const dot = page.locator('#leader-list .leader-row.is-self .leader-dot');
    await expect(dot).toBeVisible();

    const painted = await dot.evaluate((node) => getComputedStyle(node).backgroundColor);
    const expected = await page.evaluate((hue) => {
      const probe = document.createElement('span');
      probe.style.background = `hsl(${hue} 68% 58%)`;
      document.body.appendChild(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    }, LOOK.palette[chosen]);
    expect(painted).toBe(expected);

    // The choice belongs to the profile, so a reload keeps it.
    await page.reload();
    await expect(page.locator('#look-block')).toBeVisible();
    await expect(page.locator('.look-swatch').nth(chosen)).toHaveAttribute('aria-pressed', 'true');
  });
});
