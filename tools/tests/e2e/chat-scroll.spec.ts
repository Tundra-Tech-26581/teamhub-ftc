/**
 * Chat stays at the latest message (Tundra Tech customization): when anything changes size while you're at the
 * bottom, after "Jump to latest", and when you send. Set SHOTS=<folder> for screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ME, mockSupabase, watchErrors } from './mock';

const OTHER = '22222222-0000-4000-8000-000000000002';
const start = Date.now() - 60 * 60_000;
const CHANNEL = {
  id: 'c1',
  team_id: null,
  name: 'general',
  description: '',
  post_mode: 'everyone',
  kind: 'text',
  notify_default: 'all',
  archived: false,
  sort: 0,
  created_by: ME,
  created_at: new Date(start - 86_400_000).toISOString(),
};
const MESSAGES = Array.from({ length: 40 }, (_, i) => ({
  id: `m${i}`,
  channel_id: 'c1',
  team_id: null,
  author: i % 3 ? OTHER : ME,
  body: `Message number ${i}: checking the intake before practice`,
  reply_to: null,
  images: [],
  pinned: false,
  created_at: new Date(start + i * 60_000).toISOString(),
  edited_at: null,
  deleted_at: null,
  deleted_by: null,
  chat_reactions: [],
}));

async function open(page: Page) {
  await mockSupabase(page, { tables: { chat_channels: [CHANNEL], chat_messages: MESSAGES } });
  await page.goto('/chat?c=c1');
  await expect(page.getByText('Message number 39:')).toBeVisible();
}

/** The message list's scrolling box. */
const box = (page: Page) =>
  page
    .locator('[data-message]')
    .first()
    .locator('xpath=ancestor::div[contains(@class,"overflow-y-auto")][1]');
const fromBottom = (page: Page) =>
  box(page).evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
/** Something in the list gets taller without a new message (like a picture finishing loading). */
const grow = (page: Page, px = 600) =>
  box(page).evaluate((el, h) => {
    const d = document.createElement('div');
    d.style.height = `${h}px`;
    el.firstElementChild!.appendChild(d);
  }, px);

test('stays at the latest message when the list grows', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await expect.poll(() => fromBottom(page)).toBeLessThan(4);
  await grow(page);
  await expect.poll(() => fromBottom(page)).toBeLessThan(4);
  expect(errors).toEqual([]);
});

test('leaves you where you are when you scrolled up', async ({ page }) => {
  await open(page);
  await box(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(page.getByRole('button', { name: /latest/i })).toBeVisible();
  await grow(page);
  await page.waitForTimeout(200);
  expect(await box(page).evaluate((el) => el.scrollTop)).toBeLessThan(4);
});

test('Jump to latest gets there even if the list grows on the way', async ({ page }) => {
  await open(page);
  await box(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await page.getByRole('button', { name: /latest/i }).click();
  await grow(page);
  await expect.poll(() => fromBottom(page), { timeout: 3000 }).toBeLessThan(4);
  await grow(page, 300);
  await expect.poll(() => fromBottom(page)).toBeLessThan(4);
});

test('sending takes you to the latest message', async ({ page }) => {
  await open(page);
  // Like a real network: the message shows (faded) while it's being saved. The mock never returns it afterwards, so
  // without the wait it could disappear before the test looks.
  await page.route(/\/rest\/v1\/chat_messages/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await new Promise((r) => setTimeout(r, 4000));
    return route.fulfill({ status: 201, body: '' });
  });
  await box(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(page.getByRole('button', { name: /latest/i })).toBeVisible();
  const input = page.getByRole('textbox', { name: /message/i }).last();
  await input.fill('On my way to the shop');
  await input.press('Enter');
  await expect(page.getByText('On my way to the shop')).toBeVisible();
  await expect.poll(() => fromBottom(page)).toBeLessThan(4);
});

// ── Opening a linked message (a notification or a search result) ────────────────────────────────────────────────

const many = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    ...MESSAGES[0],
    id: `m${i}`,
    author: i % 3 ? OTHER : ME,
    body: `Message number ${i}: checking the intake before practice`,
    created_at: new Date(start + i * 60_000).toISOString(),
  }));

/** Answers chat_messages like the real database: newest first, `limit` rows. `rows()` can change between requests. */
async function serveMessages(page: Page, rows: (url: string) => typeof MESSAGES) {
  await page.route(/\/rest\/v1\/chat_messages\?/, (route) => {
    const url = new URL(route.request().url());
    const limit = Number(url.searchParams.get('limit') ?? 1000);
    const list = [...rows(decodeURIComponent(route.request().url()))]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
    return route.fulfill({ json: list, headers: { 'content-range': `0-${list.length - 1}/${list.length}` } });
  });
}

/** How far the message is from the middle of the list's box (0 = centered). */
const offCenter = (page: Page, id: string) =>
  box(page).evaluate((el, mid) => {
    const m = el.querySelector<HTMLElement>(`[data-message="${mid}"]`);
    if (!m) return 9999;
    const b = el.getBoundingClientRect();
    const r = m.getBoundingClientRect();
    return Math.round(Math.abs(r.top + r.height / 2 - (b.top + b.height / 2)));
  }, id);

test('a linked message on screen is scrolled to, and stays put as the list grows', async ({ page }) => {
  await mockSupabase(page, { tables: { chat_channels: [CHANNEL], chat_messages: MESSAGES } });
  await page.goto('/chat?c=c1&m=m12');
  await expect.poll(() => offCenter(page, 'm12')).toBeLessThan(60);
  await grow(page);
  await page.waitForTimeout(200);
  expect(await offCenter(page, 'm12')).toBeLessThan(60);
});

test('a linked message further back loads older messages until it shows', async ({ page }) => {
  const rows = many(130);
  await mockSupabase(page, { tables: { chat_channels: [CHANNEL], chat_messages: rows } });
  await serveMessages(page, () => rows);
  await page.goto('/chat?c=c1&m=m20'); // 110 messages back: needs older pages
  await expect.poll(() => offCenter(page, 'm20'), { timeout: 8000 }).toBeLessThan(60);
});

test('a notification for a message the chat did not have yet still goes to it', async ({ page }) => {
  // A busy channel (more than a page). The first answer is a full page without the notification's message, like the
  // copy this device saved last time; the next answers have it. The number of messages shown stays the same.
  const rows = many(150);
  const arrived = {
    ...rows[0],
    id: 'mNew',
    author: OTHER,
    body: 'Robot ships Friday, everyone check the cart',
    created_at: new Date(start + 200 * 60_000).toISOString(),
  };
  let first = true;
  await mockSupabase(page, { tables: { chat_channels: [CHANNEL], chat_messages: rows } });
  await serveMessages(page, (url) => {
    if (!url.includes('chat_reactions')) return [...rows, arrived];
    const out = first ? rows : [...rows, arrived];
    first = false;
    return out;
  });
  await page.goto('/chat?c=c1&m=mNew');
  const msg = page.locator('[data-message="mNew"]');
  await expect(msg).toBeInViewport({ timeout: 8000 });
  await expect(msg).toContainText('Robot ships Friday');
});

test('older messages loaded by "Show older messages" are not counted as new', async ({ page }) => {
  // 155 messages: the first page is the newest 100, the second page only 55 more.
  const rows = many(155);
  await mockSupabase(page, { tables: { chat_channels: [CHANNEL], chat_messages: rows } });
  await serveMessages(page, () => rows);
  await page.goto('/chat?c=c1');
  await expect(page.getByText('Message number 154:')).toBeVisible();
  await box(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await page.getByRole('button', { name: 'Show older messages' }).click();
  await expect(page.getByText('Message number 0:')).toBeAttached();
  const jump = page.getByRole('button', { name: /Jump to latest|new message/ });
  await expect(jump).toBeVisible();
  await page.waitForTimeout(500);
  await expect(jump).toHaveText('Jump to latest');
});
