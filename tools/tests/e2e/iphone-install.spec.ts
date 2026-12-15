/**
 * iPhone and iPad (Tundra Tech customization, tabs/push/ui/IosInstall.tsx): the "add to Home Screen" card, and the
 * Notifications panel saying notifications need the Home Screen icon. Set SHOTS=<folder> for screenshots.
 */
import { expect, test } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36';

test.describe('iPhone in Safari', () => {
  test.use({ userAgent: IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true });

  test('shows how to add TeamHub to the Home Screen, and "Not now" hides it', async ({ page }) => {
    const errors = watchErrors(page);
    // A Safari tab on iPhone has no push support until TeamHub is on the Home Screen.
    await page.addInitScript(() => delete (window as { PushManager?: unknown }).PushManager);
    await mockSupabase(page);
    await page.goto('/');
    const card = page.locator('[data-ios-install]');
    await expect(card).toContainText('Add to Home Screen');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/iphone-install-card.png` });

    // The Notifications panel says the same thing instead of "this browser can't".
    await page
      .getByRole('button', { name: /^Notifications/ })
      .first()
      .click();
    await expect(page.locator('[data-ios-push-hint]')).toBeVisible();
    await expect(page.getByText("This browser can't show TeamHub notifications")).toHaveCount(0);
    await page.keyboard.press('Escape');

    await card.getByRole('button', { name: 'Not now' }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Your tasks').or(page.locator('main')).first()).toBeVisible();
    await expect(page.locator('[data-ios-install]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('no card once it is opened from the Home Screen', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await mockSupabase(page);
    await page.goto('/');
    await expect(page.locator('main').first()).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('[data-ios-install]')).toHaveCount(0);
  });
});

test.describe('Android', () => {
  test.use({ userAgent: ANDROID, viewport: { width: 412, height: 915 }, hasTouch: true });

  test('never shows the iPhone card', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/');
    await expect(page.locator('main').first()).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('[data-ios-install]')).toHaveCount(0);
  });
});
