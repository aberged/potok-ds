import { expect, type Page } from '@playwright/test';

/**
 * Joins the stream as the viewer the dev mock gives this page. `editor` is the
 * default viewer, `member` is the second member it can play against.
 */
export async function joinArena(page: Page, viewer = 'member'): Promise<void> {
  await page.goto(`/?viewer=${viewer}`);

  const join = page.locator('#btn-join');
  await expect(join).toBeEnabled();
  await join.click();
  await expect(page.locator('#hud')).toBeVisible();
}

/**
 * Collects the errors a page throws or logs, so a test can assert the arena
 * stayed quiet. Attach it before the first navigation.
 */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];

  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });

  page.on('console', (message) => {
    if (message.type() !== 'error') {
      return;
    }

    const text = message.text();
    const url = message.location().url;
    // The browser asks for a favicon on its own; a 404 for it is not the app.
    if (text.includes('favicon') || url.includes('favicon')) {
      return;
    }

    errors.push(`console: ${text}${url ? ` (${url})` : ''}`);
  });

  return errors;
}
