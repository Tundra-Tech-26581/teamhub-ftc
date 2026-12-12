import { expect, test, type Page } from '@playwright/test';
import { mockSupabase } from './mock';
import { fixtureData, mockScoutingEvent } from './scouting-fixture';

/**
 * Tundra Tech customization (CUSTOMIZATIONS.md): competition data has to be readable on a phone. Long scouting
 * questions once squeezed answers into a column a few pixels wide (one letter per line). This walks the review screens
 * with a long-worded form and fails if any text is broken into lines of 4 characters or fewer.
 */
async function squeezedText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent!.trim();
      const letters = text.replace(/\s/g, '').length;
      if (letters < 4) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
      if (lines >= 3 && letters / lines <= 4) out.push(`"${text.slice(0, 40)}" in ${lines} lines`);
    }
    return out;
  });
}

for (const [name, width, height] of [['phone', 375, 800], ['tablet', 768, 1000]] as const) {
  test(`scouting review screens keep text readable on a ${name} @phone`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    for (const tab of ['event', 'teams', 'scout', 'insights']) {
      await mockScoutingEvent(page, tab);
      await page.goto('/scouting');
      await expect(page.locator('main h1').first()).toBeVisible();
      await page.waitForTimeout(800);
      expect(await squeezedText(page), `${tab} on a ${name}`).toEqual([]);
      if (tab === 'scout') {
        // The match form and the pit form, with long questions.
        await page.getByRole('radio', { name: 'Pit scouting' }).click();
        await page.waitForTimeout(300);
        expect(await squeezedText(page), `pit form on a ${name}`).toEqual([]);
      }
    }
    // A team's details, with long questions, notes and a pit interview.
    await page.getByText('Northern Lights Robotics').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Scouted, match by match')).toBeVisible();
    await expect(dialog.getByText(/hook slips on Level 3/)).toBeVisible();
    await dialog.getByText(/Edit or delete an entry/).click();
    expect(await squeezedText(page), `team details on a ${name}`).toEqual([]);
  });
}

for (const [name, width, height] of [['phone', 375, 800], ['tablet', 768, 1000]] as const) {
  for (const onFtcScout of [true, false]) {
    test(`competition day keeps text readable on a ${name} (${onFtcScout ? 'FTCScout data' : 'paper schedule'}) @phone`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const { config } = await mockSupabase(page);
      const { event } = fixtureData();
      const us = config.teams[0].number as number;
      const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
      const schedule = Array.from({ length: 8 }, (_, i) => ({ n: i + 1, red: i % 3 ? [29707, 27970] : [us, 27970], blue: [3825, 38152], at: at(-20 + i * 7) }));
      await mockSupabase(page, {
        tables: {
          comp_active: [{ team_id: config.teams[0].id, event_code: 'USAKFIX', season: 2026, pit_notes: 'Intake servo replaced. Test before Q14.', updated_by: null, started_at: at(-60), updated_at: at(-5) }],
          sct_events: [{ season: '2026–27', code: 'USAKFIX', name: 'League Meet 2', start_date: null, teams: [], schedule, now_playing: 3, now_playing_at: at(-2), ranks: {} }],
        },
      });
      await page.route('https://api.ftcscout.org/**', async (route) => {
        const q = String(route.request().postDataJSON()?.query ?? '');
        if (q.includes('__type')) return route.fulfill({ json: { data: { __type: { possibleTypes: [{ name: 'TeamEventStats2026' }, { name: 'MatchScores2026' }] } } } });
        if (q.includes('eventByCode')) return route.fulfill({ json: { data: { eventByCode: onFtcScout ? event : null } } });
        return route.fulfill({ json: { data: {} } });
      });
      await page.goto('/competition-day');
      await expect(page.getByText(/Next match/i).first()).toBeVisible();
      if (!onFtcScout) await expect(page.getByText('From the paper schedule in Scouting', { exact: false })).toBeVisible();
      await page.waitForTimeout(500);
      expect(await squeezedText(page)).toEqual([]);
    });
  }
}
