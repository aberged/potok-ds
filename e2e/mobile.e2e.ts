import { expect, test } from '@playwright/test';
import { collectErrors, joinArena } from './helpers';

test.describe('phone layout', () => {
  test('shows the joystick and the dash button', async ({ page }) => {
    const errors = collectErrors(page);

    await joinArena(page);

    await expect(page.locator('#joystick')).toBeVisible();
    const action = page.locator('#btn-action');
    await expect(action).toBeVisible();

    await action.tap();
    await expect(page.locator('#hud')).toBeVisible();

    await page.waitForTimeout(400);
    expect(errors).toEqual([]);
  });
});
