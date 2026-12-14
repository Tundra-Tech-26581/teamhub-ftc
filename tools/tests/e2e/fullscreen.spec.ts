/** Full screen from the account menu (Tundra Tech customization, for Fire tablets that can't install TeamHub). */
import { expect, test } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

test('account menu: Full screen, and Always full screen on this device', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = watchErrors(page);
  await mockSupabase(page);
  await page.goto('/');
  const openMenu = () => page.getByRole('button', { name: 'Account menu' }).click();

  await openMenu();
  await page.getByRole('menuitem', { name: 'Full screen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await openMenu();
  await page.getByRole('menuitem', { name: 'Leave full screen' }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);

  // "Always": remembered on this device; after reopening TeamHub, the first tap goes full screen.
  await openMenu();
  await page.getByRole('menuitem', { name: /Always full screen on this device/ }).click();
  expect(await page.evaluate(() => localStorage.getItem('teamhub:fullscreen'))).toBe('on');
  await page.reload();
  await page.getByRole('main').click({ position: { x: 20, y: 20 } });
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);

  // Turning it off stops it.
  await page.evaluate(() => document.exitFullscreen());
  await openMenu();
  await page.getByRole('menuitem', { name: /Always full screen on this device/ }).click();
  expect(await page.evaluate(() => localStorage.getItem('teamhub:fullscreen'))).toBeNull();
  expect(errors).toEqual([]);
});
