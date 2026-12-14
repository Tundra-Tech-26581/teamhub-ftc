/**
 * Tundra Tech customization: quick adding parts (tabs/inventory/ui/QuickAdd.tsx, catalog.ts).
 * Set SHOTS=<folder> for screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

const now = new Date().toISOString();
const MOTOR = {
  id: '11111111-0000-4000-8000-000000000001',
  team_id: null,
  name: 'Drive motor 435',
  sku: '5203-2402-0014',
  vendor: 'goBILDA',
  url: null,
  location: 'A1',
  qty: 4,
  low_at: null,
  category: 'Motors & servos',
  notes: null,
  updated_at: now,
};

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** The rows the page asked to add. */
function inserts(page: Page) {
  const out: Record<string, unknown>[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/rest/v1/inv_items')) {
      const b = r.postDataJSON();
      out.push(...(Array.isArray(b) ? b : [b]));
    }
  });
  return out;
}

test('pick a common part, then Save and add another', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 }); // Fire HD 10, portrait
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { inv_items: [MOTOR] } });
  const added = inserts(page);
  await page.goto('/inventory');
  await page.getByRole('button', { name: 'Add part', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a part' });
  await dialog.getByLabel('Name').fill('312 yellow');
  const list = dialog.locator('[data-part-suggestions]');
  await expect(list).toContainText('Yellow Jacket motor 5203, 312 RPM (19.2:1)');
  await shot(page, 'inventory-suggestions');
  await list.getByRole('button', { name: /312 RPM/ }).click();
  await expect(list).toHaveCount(0);
  await expect(dialog.getByLabel('SKU / part number')).toHaveValue('5203-2402-0019');
  await expect(dialog.getByLabel('Vendor')).toHaveValue('goBILDA');
  await expect(dialog.getByLabel('Product link')).toHaveValue(/312-rpm/);
  await expect(dialog.getByLabel('Category')).toHaveValue('Motors & servos');
  await dialog.getByLabel('Bin / location').fill('A2');
  await dialog.getByLabel('Quantity').fill('6');
  await dialog.getByRole('button', { name: 'Save and add another' }).click();
  await expect.poll(() => added.length).toBe(1);
  expect(added[0]).toMatchObject({
    name: 'Yellow Jacket motor 5203, 312 RPM (19.2:1)',
    sku: '5203-2402-0019',
    vendor: 'goBILDA',
    location: 'A2',
    qty: 6,
  });
  // Still open for the next part, with the supplier, category and bin kept.
  await expect(dialog.getByLabel('Name')).toHaveValue('');
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await expect(dialog.getByLabel('Vendor')).toHaveValue('goBILDA');
  await expect(dialog.getByLabel('Bin / location')).toHaveValue('A2');
  await expect(dialog.getByLabel('SKU / part number')).toHaveValue('');
  expect(errors).toEqual([]);
});

test('a pasted link fills in what it can', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { inv_items: [] } });
  await page.goto('/inventory');
  await page.getByRole('button', { name: 'Add part', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a part' });
  await dialog.getByLabel('Product link').fill('https://www.revrobotics.com/rev-31-1557/');
  await expect(dialog.getByLabel('Name')).toHaveValue('Color Sensor V3');
  await expect(dialog.getByLabel('SKU / part number')).toHaveValue('REV-31-1557');
  await expect(dialog.getByLabel('Vendor')).toHaveValue('REV Robotics');
  await expect(dialog.locator('[data-part-suggestions]')).toHaveCount(0);
  await shot(page, 'inventory-pasted-link');
  expect(errors).toEqual([]);
});

test('a part you already have opens instead of being added twice', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { inv_items: [MOTOR] } });
  await page.goto('/inventory');
  await page.getByRole('button', { name: 'Add part', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a part' });
  await dialog.getByLabel('Name').fill('drive motor');
  await dialog
    .locator('[data-part-suggestions]')
    .getByRole('button', { name: /Drive motor 435/ })
    .click();
  const edit = page.getByRole('dialog', { name: 'Edit Drive motor 435' });
  await expect(edit.getByLabel('Bin / location')).toHaveValue('A1');
  await expect(edit.getByRole('button', { name: 'Save and add another' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
