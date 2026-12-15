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
  await box(page).evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(page.getByRole('button', { name: /latest/i })).toBeVisible();
  const input = page.getByRole('textbox', { name: /message/i }).last();
  await input.fill('On my way to the shop');
  await input.press('Enter');
  await expect(page.getByText('On my way to the shop')).toBeVisible();
  await expect.poll(() => fromBottom(page)).toBeLessThan(4);
});
