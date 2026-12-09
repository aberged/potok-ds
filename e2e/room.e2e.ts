import { expect, test } from '@playwright/test';
import { joinArena } from './helpers';

test.describe('live room', () => {
  test('two members see each other and the room empties when one leaves', async ({ page, context }) => {
    const other = await context.newPage();

    await joinArena(page, 'editor');
    await joinArena(other, 'member');

    await expect(page.locator('#hud-players')).toContainText('2 u toku');
    await expect(other.locator('#hud-players')).toContainText('2 u toku');

    const list = page.locator('#leader-list');
    await expect(list).toContainText('dev-user');
    await expect(list).toContainText('dev-member');

    await other.close();
    await expect(page.locator('#hud-players')).toContainText('1 u toku', { timeout: 12_000 });
  });

  test('remembers the mute choice', async ({ page }) => {
    await joinArena(page);

    const sound = page.locator('#btn-sound');
    await expect(sound).not.toHaveClass(/is-muted/);
    await sound.click();
    await expect(sound).toHaveClass(/is-muted/);

    await page.reload();
    await expect(page.locator('#btn-sound')).toHaveClass(/is-muted/);
  });

  test('opens the emote palette', async ({ page }) => {
    await joinArena(page);

    const bar = page.locator('#emote-bar');
    await expect(bar).not.toHaveClass(/is-open/);

    await page.locator('#btn-emote').click();
    await expect(bar).toHaveClass(/is-open/);
    await expect(bar.locator('.emote-btn')).toHaveCount(6);

    await bar.locator('.emote-btn').first().click();
    await expect(bar).not.toHaveClass(/is-open/);
  });
});
