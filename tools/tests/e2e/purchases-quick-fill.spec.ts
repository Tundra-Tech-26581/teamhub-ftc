/**
 * Tundra Tech customization: quick filling purchase requests (tabs/purchases/ui/QuickFill.tsx, shared common-parts
 * list in '@teamhub/sdk/ftc-parts'). Set SHOTS=<folder> for screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ME, mockSupabase, watchErrors } from './mock';

const now = new Date().toISOString();
const OPEN = {
  id: '33333333-0000-4000-8000-000000000001',
  team_id: null,
  item: 'goBILDA Axon MAX servo MK2 (2004-0025-0002)',
  url: null,
  qty: 2,
  est_price: 50,
  reason: null,
  urgency: 1,
  status: 'requested',
  requested_by: ME,
  handled_by: null,
  ordered_at: null,
  received_at: null,
  note: null,
  created_at: now,
};

function inserts(page: Page) {
  const out: Record<string, unknown>[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/rest/v1/pur_requests')) {
      const b = r.postDataJSON();
      out.push(...(Array.isArray(b) ? b : [b]));
    }
  });
  return out;
}

const openForm = async (page: Page) => {
  await page.goto('/purchases');
  await page.getByRole('button', { name: 'Request a purchase', exact: true }).click();
  return page.getByRole('dialog', { name: 'Request a purchase' });
};

test('pick a common part: item and link filled in', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 }); // Fire HD 10, portrait
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { pur_requests: [OPEN] } });
  const sent = inserts(page);
  const dialog = await openForm(page);
  await dialog.getByLabel('Item').fill('312 yellow');
  const list = dialog.locator('[data-request-suggestions]');
  await list.getByRole('button', { name: /312 RPM/ }).click();
  await expect(list).toHaveCount(0);
  await expect(dialog.getByLabel('Item')).toHaveValue(
    'goBILDA Yellow Jacket motor 5203, 312 RPM (19.2:1) (5203-2402-0019)',
  );
  await expect(dialog.getByLabel('Link')).toHaveValue(/312-rpm/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/purchases-quick-fill.png` });
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({
    item: 'goBILDA Yellow Jacket motor 5203, 312 RPM (19.2:1) (5203-2402-0019)',
    qty: 1,
  });
  expect(errors).toEqual([]);
});

test('something already requested opens that request instead', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { pur_requests: [OPEN] } });
  const dialog = await openForm(page);
  await dialog.getByLabel('Item').fill('axon max');
  const list = dialog.locator('[data-request-suggestions]');
  await expect(list).toContainText('Already requested');
  await list.getByRole('button', { name: /Needs ordering/ }).click();
  await expect(page.getByRole('dialog', { name: 'Request a purchase' })).toHaveCount(0);
  await expect(
    page.getByRole('dialog').getByText('goBILDA Axon MAX servo MK2 (2004-0025-0002)').first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('a pasted product link fills in the item', async ({ page }) => {
  await mockSupabase(page, { tables: { pur_requests: [] } });
  const dialog = await openForm(page);
  await dialog.getByLabel('Link').fill('https://www.revrobotics.com/rev-31-1557/');
  await expect(dialog.getByLabel('Item')).toHaveValue('REV Robotics Color Sensor V3 (REV-31-1557)');
  await dialog.getByLabel('Link').fill('https://www.mcmaster.com/91290A115/');
  await expect(dialog.getByLabel('Item')).toHaveValue('REV Robotics Color Sensor V3 (REV-31-1557)'); // not replaced once filled
});
