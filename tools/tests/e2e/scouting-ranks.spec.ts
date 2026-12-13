import { expect, test } from '@playwright/test';
import { mockSupabase } from './mock';
import { fixtureData, mockScoutingEvent } from './scouting-fixture';

// Tundra Tech customization (CUSTOMIZATIONS.md): league rank comes first, like the FTC scoreboard at league meets.
test('league rank comes first in Scouting and on Competition Day @phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const league = [{ rank: 4, source: 'scoreboard', at: new Date().toISOString(), region: 'USAK', league: 'SC' }];
  await mockScoutingEvent(page, 'event', { sct_league_rank: league, sct_league_status: { connected: true, synced_at: new Date().toISOString(), error: null, leagues: [{ team: 12345, region: 'USAK', league: 'SC', ranked: 14 }], waiting: 0 } });
  await page.goto('/scouting');
  await expect(page.getByText('4th').first()).toBeVisible();
  await expect(page.getByText('(scoreboard)').first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /League/ })).toBeVisible();
  await expect(page.getByText(/League ranks from FIRST: connected/)).toBeVisible();
  await expect(page.getByText('12345: USAK SC league (14 teams ranked)')).toBeVisible();

  const { config } = await mockSupabase(page, { rpc: { sct_league_rank: league }, tables: { comp_active: [] } });
  await mockSupabase(page, {
    rpc: { sct_league_rank: league },
    tables: { comp_active: [{ team_id: config.teams[0].id, event_code: 'USAKFIX', season: 2026, pit_notes: '', updated_by: null, started_at: new Date().toISOString(), updated_at: new Date().toISOString() }] },
  });
  const { event } = fixtureData();
  await page.route('https://api.ftcscout.org/**', async (route) => {
    const q = String(route.request().postDataJSON()?.query ?? '');
    if (q.includes('possibleTypes')) return route.fulfill({ json: { data: { __type: { possibleTypes: [{ name: 'TeamEventStats2026' }, { name: 'MatchScores2026' }] } } } });
    if (q.includes('eventByCode')) return route.fulfill({ json: { data: { eventByCode: event } } });
    return route.fulfill({ json: { data: {} } });
  });
  await page.goto('/competition-day');
  await expect(page.getByText('League rank', { exact: true })).toBeVisible();
  await expect(page.getByText('Event rank')).toBeVisible();
});
