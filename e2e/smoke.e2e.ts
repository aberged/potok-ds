import { expect, test } from '@playwright/test';
import { collectErrors, joinArena } from './helpers';

test.describe('arena smoke', () => {
  test('joins the stream and draws the scene', async ({ page }) => {
    const errors = collectErrors(page);

    await joinArena(page);

    await expect(page.locator('#start-screen')).toBeHidden();
    await expect(page.locator('#hud-score')).toHaveText('0');
    await expect(page.locator('#start-status')).not.toContainText('WebGL');
    await expect(page.locator('#hud-room')).not.toBeEmpty();
    await expect(page.locator('#hud-players')).toContainText('u toku');
    // The find chip lives in the HUD from the start; whether it is on screen is
    // up to the schedule, which the unit tests of `finds.ts` cover.
    await expect(page.locator('#hud-find')).toHaveCount(1);

    const canvas = page.locator('#scene-host canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(0);
    expect(box?.height ?? 0).toBeGreaterThan(0);

    // Give the arena a few frames to move the fish and send state.
    await page.waitForTimeout(700);
    expect(errors).toEqual([]);
  });
});
