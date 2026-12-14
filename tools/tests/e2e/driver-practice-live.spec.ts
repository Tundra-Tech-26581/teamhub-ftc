/**
 * Live practice scoring (Tundra Tech customization) on the screens it's used on: the scorer on a phone, a Fire HD 10
 * tablet and a laptop, and the TV display. Fails on page errors or anything wider than the screen.
 * Set SHOTS=<folder> to save screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { biobuzzRules } from '../../../tabs/driver-practice/scoring';
import { ME, mockSupabase, watchErrors } from './mock';

const RULES = '33333333-3333-4333-8333-333333333333';
const MATCH = '44444444-4444-4444-8444-444444444444';

async function setup(
  page: Page,
  two: boolean,
  startedSecondsAgo: number,
  state = 'running',
  updatedSecondsAgo = 0,
) {
  const r = biobuzzRules();
  const now = Date.now();
  const { config } = await mockSupabase(page, {
    tables: {
      drv_rulesets: [
        {
          id: RULES,
          name: 'BIOBUZZ',
          season: '2026–27',
          periods: r.periods,
          elements: r.elements,
          penalty_mode: 'opponent',
          archived: false,
          updated_by: ME,
          updated_at: new Date(now - 3_600_000).toISOString(),
        },
      ],
      drv_ruleset_history: [],
      drv_matches: [
        {
          id: MATCH,
          team_id: null,
          ruleset_id: RULES,
          rules: { periods: r.periods, elements: r.elements, penaltyMode: 'opponent' },
          kind: 'full',
          two_alliances: two,
          our_alliance: 'red',
          red_label: '26581 Tundra Tech',
          blue_label: two ? '32062 Circat Breakers' : null,
          state,
          started_at: new Date(now - startedSecondsAgo * 1000).toISOString(),
          paused_at: null,
          paused_ms: 0,
          counts: {
            'red|leave@auto': 1,
            'red|tip@auto': 1,
            'red|cell@teleop': 7,
            'red|flower@teleop': 3,
            'red|minor': 1,
            'blue|tip@auto': 2,
            'blue|garden@teleop': 5,
          },
          log: [
            [3000, 'red|tip@auto', 1],
            [9000, 'blue|tip@auto', 1],
            [14000, 'blue|tip@auto', 1],
            [31000, 'red|leave@auto', 1],
            [60000, 'red|minor', 1],
            [130000, 'red|flower@teleop', 3],
            [150000, 'blue|garden@teleop', 5],
            [159000, 'red|cell@teleop', 7],
          ],
          driver: ME,
          operator: null,
          run_id: null,
          created_by: ME,
          created_at: new Date(now - 200_000).toISOString(),
          updated_at: new Date(now - updatedSecondsAgo * 1000).toISOString(),
        },
      ],
      drv_runs: [],
      drv_fields: [{ id: 1, fields: [] }],
    },
    rpc: { drv_now: new Date(now).toISOString() },
  });
  return config;
}

async function noOverflow(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(wide, 'page is wider than the screen').toBeLessThanOrEqual(1);
}

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(900); // let the entrance animations finish
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

for (const [name, size] of [
  ['phone', { width: 412, height: 915 }],
  ['fire-hd10', { width: 800, height: 1280 }],
  ['laptop', { width: 1360, height: 860 }],
] as const) {
  test(`scorer works on a ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    const errors = watchErrors(page);
    await setup(page, true, 100);
    await page.goto(`/driver-practice/live/${MATCH}`);
    await expect(page.getByRole('button', { name: 'Add one to Pollen/nectar in a cell' })).toBeVisible();
    await expect(page.getByText('Driver-controlled', { exact: false }).first()).toBeVisible();
    await noOverflow(page);
    await shot(page, `scorer-${name}`);
    expect(errors).toEqual([]);
  });
}

test('TV display: two alliances, warning time', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = watchErrors(page);
  await setup(page, true, 142);
  await page.goto('/driver-practice/display');
  await expect(page.getByText('32062 Circat Breakers')).toBeVisible();
  await noOverflow(page);
  await shot(page, 'display-two');
  expect(errors).toEqual([]);
});

test('TV display: our robot alone', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await setup(page, false, 12);
  await page.goto('/driver-practice/display');
  await expect(page.getByText('Autonomous').first()).toBeVisible();
  await shot(page, 'display-solo');
});

test('rules editor with preview', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors = watchErrors(page);
  await setup(page, false, 0);
  await page.goto(`/driver-practice/rules/${RULES}`);
  await expect(page.getByRole('heading', { name: '3. Ways to score' })).toBeVisible();
  await page.getByRole('button', { name: 'Add one to Hive tip' }).click();
  await expect(page.getByText('20 auto')).toBeVisible();
  await noOverflow(page);
  await shot(page, 'rules-editor');
  await page.setViewportSize({ width: 412, height: 915 });
  await noOverflow(page);
  await shot(page, 'rules-editor-phone');
  expect(errors).toEqual([]);
});

test('setup screen', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await setup(page, false, 0);
  await page.goto('/driver-practice/live');
  await page.getByRole('radio', { name: 'Two alliances' }).click();
  await expect(page.getByLabel('Other alliance')).toBeVisible();
  await noOverflow(page);
  await shot(page, 'setup');
});

test('TV display: last five seconds, counting, final score with winner', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = watchErrors(page);
  await setup(page, true, 155);
  await page.goto('/driver-practice/display');
  await expect(page.getByText('0:03')).toBeVisible();
  await shot(page, 'display-last-seconds');
  expect(errors).toEqual([]);
});

test('TV display: counting the final score', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await setup(page, true, 200);
  await page.goto('/driver-practice/display');
  await expect(page.getByText('Counting the final score')).toBeVisible();
  await shot(page, 'display-counting');
});

test('TV display: final score and winner', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await setup(page, true, 200, 'saved');
  await page.goto('/driver-practice/display');
  await expect(page.getByText('32062 Circat Breakers wins')).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, 'display-final');
});

test('TV display: transition', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await setup(page, false, 33);
  await page.goto('/driver-practice/display');
  await expect(page.getByText('Drivers, pick up your controllers')).toBeVisible();
  await shot(page, 'display-transition');
});

test('scorer: after the buzzer, the After the match tab opens', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  const errors = watchErrors(page);
  await setup(page, false, 200);
  await page.goto(`/driver-practice/live/${MATCH}`);
  await expect(page.getByRole('radio', { name: 'After the match' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Add one to Pollen/nectar in our garden' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save run' })).toBeVisible();
  await noOverflow(page);
  await shot(page, 'scorer-final');
  expect(errors).toEqual([]);
});

test('scorer: during the transition, auto end items are ready to count', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await setup(page, false, 33);
  await page.goto(`/driver-practice/live/${MATCH}`);
  await expect(page.getByText('Autonomous is over: count these now')).toBeVisible();
  await shot(page, 'scorer-transition');
});

test('TV display: announcer countdown shows 3, 2, 1, GO', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = watchErrors(page);
  await setup(page, true, -2); // Start pressed with the announcer; the clock starts in 2 s
  await page.goto('/driver-practice/display');
  await expect(page.getByText('This match begins in')).toBeVisible();
  await expect(page.getByText(/^[123]$/)).toBeVisible();
  await shot(page, 'display-countdown');
  expect(errors).toEqual([]);
});

test('TV display: turning sound on loads the recorded field sounds', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const errors = watchErrors(page);
  await setup(page, false, 10);
  const loaded = new Set<string>();
  page.on('response', (r) => {
    if (/\.mp3(\?|$)/.test(r.url()) && r.ok())
      loaded.add(
        r
          .url()
          .split('/')
          .pop()!
          .replace(/-[\w-]{8}\.mp3$/, ''),
      );
  });
  await page.goto('/driver-practice/display');
  await page.getByRole('button', { name: 'Turn sounds on' }).click();
  await expect.poll(() => loaded.size, { timeout: 10_000 }).toBe(12);
  expect([...loaded].sort()).toEqual([
    'announce-countdown',
    'auto-end',
    'charge',
    'chimes',
    'foghorn',
    'match-end',
    'pick-up-controllers',
    'results',
    'teleop-321',
    'teleop-start',
    'unmute',
    'whistle',
  ]);
  expect(errors).toEqual([]);
});

test('TV display: GO! as the clock starts', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await setup(page, false, -0.6);
  await page.goto('/driver-practice/display');
  await expect(page.getByText('GO!')).toBeVisible();
});

test('TV display: goes back to waiting once the saved final score is old', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await setup(page, true, 900, 'saved', 600); // saved 10 minutes ago (default: show it for 5)
  await page.goto('/driver-practice/display');
  await expect(page.getByText('Waiting for a practice match')).toBeVisible();
  await expect(page.getByText(/Last match: 26581 Tundra Tech 43 – 50 32062 Circat Breakers/)).toBeVisible();
  await shot(page, 'display-waiting-last');
});

test('TV display: a match nobody finished is dropped after a while', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await setup(page, false, 3600, 'running', 1800); // clock ran out an hour ago, never saved
  await page.goto('/driver-practice/display');
  await expect(page.getByText('Waiting for a practice match')).toBeVisible();
});

test('TV display: hold the score after the buzzer until the final score is saved', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addInitScript(() =>
    localStorage.setItem('teamhub:drv:display', JSON.stringify({ hold: true, finalMinutes: 5 })),
  );
  // Opened after the buzzer: the score is rebuilt from the tap log as it stood at the buzzer (0:00 = 158 s). Red's
  // 7 pieces in a cell were counted after it (159 s), so red shows 29, not the live 43; blue's 50 doesn't change.
  await setup(page, true, 200);
  await page.goto('/driver-practice/display');
  await expect(page.getByText('Final score coming up')).toBeVisible();
  await expect(page.getByText('29', { exact: true })).toBeVisible();
  await expect(page.getByText('50', { exact: true })).toBeVisible();
  await expect(page.getByText('43', { exact: true })).toHaveCount(0);
  await shot(page, 'display-held');
  await page.getByRole('button', { name: 'Display settings' }).click();
  await expect(page.getByRole('menuitem', { name: /Hold the score after the buzzer/ })).toBeVisible();
});
