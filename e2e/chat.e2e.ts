import { expect, test } from '@playwright/test';
import { collectErrors, joinArena } from './helpers';

test.describe('poruke', () => {
  test('opens the field, counts the characters and sends', async ({ page }) => {
    const errors = collectErrors(page);
    await joinArena(page);

    const form = page.locator('#chat-form');
    const input = page.locator('#chat-input');
    const button = page.locator('#btn-chat');

    await expect(form).not.toHaveClass(/is-open/);
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    await button.click();
    await expect(form).toHaveClass(/is-open/);
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('maxlength', '128');

    await input.fill('Hej iz potoka');
    await expect(page.locator('#chat-count')).toHaveText('13/128');

    await input.press('Enter');
    await expect(form).not.toHaveClass(/is-open/);
    await expect(input).toHaveValue('');

    await page.waitForTimeout(400);
    expect(errors).toEqual([]);
  });

  test('opens with T and closes with Escape without sending', async ({ page }) => {
    await joinArena(page);

    const form = page.locator('#chat-form');
    const input = page.locator('#chat-input');

    await page.keyboard.press('t');
    await expect(form).toHaveClass(/is-open/);
    await expect(input).toBeFocused();

    await input.fill('ništa');
    await input.press('Escape');

    await expect(form).not.toHaveClass(/is-open/);
    await expect(input).toHaveValue('');
  });
});
