/**
 * Tundra Tech customizations: each person's side menu (hide tabs, Customize menu) and QR labels that tie physical
 * things to TeamHub (inventory bins and parts, repair labels, a QR sign for any page). Set SHOTS=<folder> for screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ME, mockSupabase, watchErrors } from './mock';

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const now = new Date().toISOString();
const me = (homePrefs: unknown) => ({
  id: ME,
  display_name: 'Sam Rivera',
  avatar_path: null,
  is_admin: true,
  status: 'active',
  details: {},
  home_prefs: homePrefs,
  created_at: now,
});
const part = (
  id: string,
  name: string,
  location: string | null,
  qty: number,
  low_at: number | null = null,
) => ({
  id,
  team_id: null,
  name,
  sku: null,
  vendor: 'goBILDA',
  url: null,
  location,
  qty,
  low_at,
  category: 'Motion',
  notes: null,
  updated_at: now,
});
const PARTS = [
  part('11111111-0000-4000-8000-000000000001', 'Yellow Jacket motor 312 RPM', 'A1', 4),
  part('11111111-0000-4000-8000-000000000002', 'Torque servo', 'A1', 1, 2),
  part('11111111-0000-4000-8000-000000000003', 'M4 x 8 mm screws', 'B3', 200),
];

/** The body of each update to my profile (what would be saved). */
function profileWrites(page: Page) {
  const out: Record<string, unknown>[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && r.url().includes('/rest/v1/profiles')) out.push(r.postDataJSON());
  });
  return out;
}

test('a hidden tab moves into the closed Hidden fold', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { profiles: [me({ menuHidden: ['inventory', 'merch'] })] } });
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'Repair & Issue Log' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Parts Inventory' })).toHaveCount(0);
  await menu.getByRole('button', { name: /Hidden \(\d\)/ }).click();
  await expect(menu.getByRole('link', { name: 'Parts Inventory' })).toBeVisible();
  await shot(page, 'menu-hidden-fold');
  expect(errors).toEqual([]);
});

test('Customize menu hides a tab and works on a touch screen', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 }); // Fire HD 10, portrait
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { profiles: [me(null)] } });
  const writes = profileWrites(page);
  await page.goto('/');
  await page.getByRole('button', { name: /menu/i }).first().click();
  await page.getByRole('button', { name: 'Customize menu' }).click();
  const row = page.locator('[data-menu-row="inventory"]');
  await row.getByRole('switch').click();
  await expect.poll(() => writes.at(-1)?.home_prefs).toMatchObject({ menuHidden: ['inventory'] });
  await row.getByRole('button', { name: 'Add Parts Inventory to favorites' }).click();
  await expect
    .poll(() => (writes.at(-1)?.home_prefs as { favorites?: string[] })?.favorites)
    .toContain('inventory');
  await shot(page, 'menu-customize-fire');
  expect(errors).toEqual([]);
});

test('inventory: bin and part labels, and what a scan opens', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { inv_items: PARTS } });
  await page.goto('/inventory');
  await page.getByRole('button', { name: 'QR labels' }).click();
  const sheet = page.locator('[data-qr-labels]');
  await expect(sheet.getByText('A1', { exact: true })).toBeVisible();
  await expect(sheet.getByText('B3', { exact: true })).toBeVisible();
  await shot(page, 'qr-bins');
  await page.getByRole('radio', { name: /Parts/ }).click();
  await expect(sheet.getByText('Torque servo')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).first().click();

  // A bin label: only what's in that bin.
  await page.goto('/inventory?bin=A1');
  await expect(page.locator('[data-bin-banner]')).toContainText('Bin A1');
  await expect(page.getByText('Torque servo')).toBeVisible();
  await expect(page.getByText('M4 x 8 mm screws')).toHaveCount(0);

  // A part label: big Take / Return buttons.
  await page.goto(`/inventory?part=${PARTS[0].id}`);
  const card = page.getByRole('dialog', { name: 'Yellow Jacket motor 312 RPM' });
  await expect(card.locator('[data-scanned-part]')).toContainText('4');
  const adjust = page.waitForRequest((r) => r.url().includes('/rpc/inv_adjust'));
  await card.getByRole('button', { name: 'Take' }).click();
  expect((await adjust).postDataJSON()).toEqual({ p_item: PARTS[0].id, p_delta: -1 });
  await shot(page, 'qr-scanned-part');
  expect(errors).toEqual([]);
});

test('repairs: a robot label opens a report with the subsystem filled in', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page);
  await page.goto('/repairs');
  await page.getByRole('button', { name: 'QR labels' }).click();
  await expect(page.locator('[data-qr-labels]').getByText('Something broke?')).toBeVisible();
  await expect(page.locator('[data-qr-labels]').getByText('Intake', { exact: true })).toBeVisible();
  await page.goto('/repairs?new=1&subsystem=Intake');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByLabel('Subsystem')).toHaveValue('Intake');
  expect(errors).toEqual([]);
});

test('QR sign for this page', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page);
  await page.goto('/attendance');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: /QR sign for this page/ }).click();
  const dialog = page.getByRole('dialog', { name: 'QR sign for this page' });
  await expect(dialog.getByRole('textbox').first()).toHaveValue('Attendance');
  await expect(dialog.getByText(/\/attendance$/)).toBeVisible();
  await shot(page, 'qr-page-sign');
  expect(errors).toEqual([]);
});
