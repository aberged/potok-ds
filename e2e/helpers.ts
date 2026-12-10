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

/**
 * Counts the dashes the local fish makes in `ms` by watching the ring on the
 * dash button: every dash starts the cooldown over, which empties the ring.
 * The HUD leaves no other trace of a dash, so this is what a test can see.
 */
export async function countDashes(page: Page, ms: number): Promise<number> {
  return page.evaluate(async (duration) => {
    const button = document.getElementById('btn-action');
    if (!button) {
      return -1;
    }

    const read = (): number => Number.parseFloat(button.style.getPropertyValue('--dash')) || 0;
    let dashes = 0;
    let previous = read();
    const until = performance.now() + duration;

    while (performance.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const value = read();
      if (previous - value > 25) {
        dashes += 1;
      }
      previous = value;
    }

    return dashes;
  }, ms);
}

