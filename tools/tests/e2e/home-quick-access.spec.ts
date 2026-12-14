/**
 * Quick access on Home (Tundra Tech customization): Favorites (defaults, sidebar star), Recently used, Season stats.
 * Set SHOTS=<folder> to save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ME, mockSupabase, watchErrors } from './mock';

const YEARS = [2024, 2025, 2026, 2027, 2028];

async function setup(page: Page, homePrefs: unknown = null) {
  const now = new Date().toISOString();
  await mockSupabase(page, {
    // My profile, with saved Home settings when the test gives some (the mock's default row has none).
    tables: {
      profiles: [
        {
          id: ME,
          display_name: 'Sam Rivera',
          avatar_path: null,
          is_admin: true,
          status: 'active',
          details: { grade: '11' },
          home_prefs: homePrefs,
          created_at: now,
        },
      ],
    },
  });
  const events = [
    {
      eventCode: 'USAKM1',
      event: ev('USAKM1', 'Glennallen League Meet 1', '2026-11-08', true),
      stats: stats(6, 3, 2, 61.2, 70.4),
      awards: [],
    },
    {
      eventCode: 'USAKM2',
      event: ev('USAKM2', 'Glennallen League Meet 2', '2026-12-06', true),
      stats: stats(2, 4, 1, 58.4, 82.5),
      awards: [{ type: 'Think', placement: 2 }],
    },
    {
      eventCode: 'USAKCMP',
      event: ev('USAKCMP', 'Alaska Championship', '2027-02-20', false),
      stats: null,
      awards: [],
    },
  ];
  await page.route('https://api.ftcscout.org/**', async (route) => {
    const q = String(route.request().postDataJSON()?.query ?? '');
    if (q.includes('__type'))
      return route.fulfill({
        json: {
          data: {
            __type: {
              possibleTypes: YEARS.flatMap((y) => [
                { name: `TeamEventStats${y}` },
                { name: `MatchScores${y}` },
              ]),
            },
          },
        },
      });
    if (q.includes('quickStats'))
      return route.fulfill({
        json: { data: { teamByNumber: { quickStats: { tot: { value: 61.2, rank: 412 }, count: 7360 } } } },
      });
    if (q.includes('events(season')) return route.fulfill({ json: { data: { teamByNumber: { events } } } });
    return route.fulfill({ json: { data: { teamByNumber: null } } });
  });
}

const ev = (code: string, name: string, date: string, finished: boolean) => ({
  code,
  name,
  start: date,
  end: date,
  type: 'LeagueMeet',
  timezone: 'America/Anchorage',
  location: null,
  finished,
  ongoing: false,
});
const stats = (rank: number, wins: number, losses: number, opr: number, avg: number) => ({
  rank,
  rp: 2,
  wins,
  losses,
  ties: 0,
  qualMatchesPlayed: wins + losses,
  opr: { totalPointsNp: opr },
  avg: { totalPointsNp: avg },
});

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

test('Home: default favorites, recently used, season stats', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors = watchErrors(page);
  await setup(page);
  // Open a couple of tabs first so Recently used has something.
  await page.goto('/tasks');
  await expect(page.getByRole('heading', { name: 'Tasks' }).first()).toBeVisible();
  await page.goto('/calendar');
  await expect(page.getByRole('heading', { name: 'Calendar' }).first()).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Favorites', exact: true }).first()).toBeVisible();
  // The team's defaults (Chat is off in the demo, so it's skipped).
  for (const name of ['Driver Practice', 'Code Hub', 'Scouting', 'Attendance'])
    await expect(page.getByRole('main').getByRole('link', { name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recently used' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /Calendar/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Season stats' })).toBeVisible();
  await expect(page.getByText('7-3')).toBeVisible();
  await expect(page.getByText('#412')).toBeVisible();
  await expect(page.getByText('2nd', { exact: true })).toBeVisible();
  // The side menu lists favorites at the top too.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByText('Favorites')).toBeVisible();
  await shot(page, 'home-quick');
  expect(errors).toEqual([]);
});

test('side menu: hovering a tab shows its star', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setup(page);
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Tasks' }).hover();
  await expect(nav.getByRole('button', { name: 'Add Tasks to favorites' })).toBeVisible();
  await shot(page, 'sidebar-star');
});

test('saved favorites and stats choices replace the defaults', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setup(page, { favorites: ['tasks', 'people'], quick: { stats: ['opr', 'awards'], sidebar: false } });
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Tasks' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'People' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Scouting' })).toHaveCount(0);
  await expect(page.getByText('Think Award 2nd place').or(page.getByText(/Think/))).toBeVisible();
  await expect(page.getByText('Best OPR')).toBeVisible();
  await expect(page.getByText('Record')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByText('Favorites')).toHaveCount(0);
});

test('Home on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  const errors = watchErrors(page);
  await setup(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Season stats' })).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide).toBeLessThanOrEqual(1);
  await shot(page, 'home-quick-phone');
  expect(errors).toEqual([]);
});
