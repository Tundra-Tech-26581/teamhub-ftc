import { expect, test } from '@playwright/test';
import { mockScoutingEvent } from './scouting-fixture';

// Tundra Tech customization (CUSTOMIZATIONS.md): two events in one day; the second offers to copy the first's scouting.
test('offers to copy scouting from an event earlier today @phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const summary = [{ event_code: 'USAKSCM1', season: '2026–27', entries: 34, pit: 11, last_at: new Date(Date.now() - 40 * 60_000).toISOString(), name: 'Southcentral League Meet 1' }];
  await mockScoutingEvent(page, 'insights', { sct_event_summary: summary, sct_copy_entries: 45 });
  let sent: Record<string, unknown> | null = null;
  await page.route('**/rest/v1/rpc/sct_copy_entries', async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: 45 });
  });
  await page.goto('/scouting');
  await expect(page.getByText('Scouted Southcentral League Meet 1 earlier today?')).toBeVisible();
  await page.getByRole('button', { name: 'Copy it here' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Pit interviews (11)')).toBeVisible();
  await expect(dialog.getByText('Only teams at this event (12)')).toBeVisible();
  await dialog.getByRole('button', { name: /^Copy to/ }).click();
  await expect(page.getByText('Copied 45 entries from Southcentral League Meet 1')).toBeVisible();
  expect(sent).toMatchObject({ p_from: 'USAKSCM1', p_to: 'USAKFIX', p_pit: true, p_match: true });
  expect((sent as unknown as { p_teams: number[] }).p_teams).toHaveLength(12);
});
