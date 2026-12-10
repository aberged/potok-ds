import { expect, test } from '@playwright/test';
import { collectErrors, countDashes, joinArena } from './helpers';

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

  test('keeps dashing while the button is held', async ({ page }) => {
    const errors = collectErrors(page);

    await joinArena(page);

    const box = await page.locator('#btn-action').boundingBox();
    if (!box) {
      throw new Error('the dash button has no box');
    }

    // A mouse press is a pointer press, so it walks the same handler as a finger.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const dashes = await countDashes(page, 4_000);
    await page.mouse.up();

    expect(dashes).toBeGreaterThanOrEqual(3);
    expect(errors).toEqual([]);
  });

  test('opens the message field above the joystick', async ({ page }) => {
    await joinArena(page);

    await page.locator('#btn-chat').tap();

    const form = page.locator('#chat-form');
    await expect(form).toBeVisible();
    await expect(page.locator('#chat-input')).toBeFocused();

    // The field sits where the emote palette does, clear of the thumb controls.
    const bar = await form.boundingBox();
    const joystick = await page.locator('#joystick').boundingBox();
    if (!bar || !joystick) {
      throw new Error('the chat bar or the joystick has no box');
    }

    expect(bar.y + bar.height).toBeLessThanOrEqual(joystick.y);
  });
});
