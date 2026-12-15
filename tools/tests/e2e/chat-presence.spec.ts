/**
 * Tundra Tech customization: status (Online / Do not disturb / Invisible), who's where in the menu, and read
 * receipts in chat. Set SHOTS=<folder> for screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { ME, mockSupabase, watchErrors } from './mock';

const ALEX = '22222222-0000-4000-8000-000000000002';
const now = new Date().toISOString();
const start = Date.now() - 60 * 60_000;
const PROFILES = [
  {
    id: ME,
    display_name: 'Sam Rivera',
    avatar_path: null,
    is_admin: true,
    status: 'active',
    details: {},
    home_prefs: null,
    created_at: now,
  },
  {
    id: ALEX,
    display_name: 'Alex Kim',
    avatar_path: null,
    is_admin: false,
    status: 'active',
    details: {},
    home_prefs: null,
    created_at: now,
  },
];
const PRESENCE = [
  { user_id: ALEX, status: 'dnd', tab: 'driver-practice', seen_at: now },
  { user_id: ME, status: 'online', tab: 'home', seen_at: now },
];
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
const MESSAGES = Array.from({ length: 12 }, (_, i) => ({
  id: `m${i}`,
  channel_id: 'c1',
  team_id: null,
  author: i % 2 ? ALEX : ME,
  body: `Message number ${i}`,
  reply_to: null,
  images: [],
  pinned: false,
  created_at: new Date(start + i * 10 * 60_000).toISOString(),
  edited_at: null,
  deleted_at: null,
  deleted_by: null,
  chat_reactions: [],
}));

/** Calls to a database function, with what was sent. */
function rpcCalls(page: Page, fn: string) {
  const out: Record<string, unknown>[] = [];
  page.on('request', (r) => {
    if (r.url().includes(`/rpc/${fn}`)) out.push(r.postDataJSON() ?? {});
  });
  return out;
}

test('the menu shows who is where, and you can set your status', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page, { tables: { profiles: PROFILES, chat_presence: PRESENCE } });
  const beats = rpcCalls(page, 'chat_set_presence');
  const statuses = rpcCalls(page, 'chat_set_status');
  await page.goto('/');
  // Your heartbeat says which tab you're in (just the tab).
  await expect.poll(() => beats.at(-1)).toEqual({ p_tab: 'home' });
  // Alex is in Driver Practice: a face beside it in the menu, and not beside Home (you're not shown).
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.locator('[data-tab-presence="driver-practice"]').first()).toBeVisible();
  await expect(menu.locator('[data-tab-presence="home"]')).toHaveCount(0);
  const button = menu.locator('[data-status-button]');
  await expect(button).toContainText('Online');
  await expect(button).toContainText('1 online');
  await button.click();
  const panel = page.locator('[data-status-panel]');
  await expect(panel.getByRole('link', { name: /Alex Kim/ })).toContainText('Driver Practice');
  if (process.env.SHOTS) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${process.env.SHOTS}/status-panel.png` });
  }
  await panel.getByRole('button', { name: /Do not disturb/ }).click();
  await expect.poll(() => statuses.at(-1)).toEqual({ p_status: 'dnd' });
  await expect(button).toContainText('Do not disturb');
  expect(errors).toEqual([]);
});

test('nobody shows when the others have closed TeamHub', async ({ page }) => {
  const old = new Date(Date.now() - 5 * 60_000).toISOString();
  await mockSupabase(page, {
    tables: { profiles: PROFILES, chat_presence: [{ ...PRESENCE[0], seen_at: old }, PRESENCE[1]] },
  });
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.locator('[data-status-button]')).toContainText('nobody else online');
  await expect(menu.locator('[data-tab-presence]')).toHaveCount(0);
});

test('read receipts: faces under the last message each person saw, and Seen by', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page, {
    tables: {
      profiles: PROFILES,
      chat_channels: [CHANNEL],
      chat_messages: MESSAGES,
      chat_reads: [{ user_id: ALEX, channel_id: 'c1', team_id: null, read_at: MESSAGES[8].created_at }],
    },
  });
  const reads = rpcCalls(page, 'chat_set_read');
  await page.goto('/chat?c=c1');
  await expect(page.getByText('Message number 11')).toBeVisible();
  // You've seen up to the newest message on screen.
  await expect.poll(() => reads.at(-1)).toEqual({ p_channel: 'c1', p_at: MESSAGES[11].created_at });
  // Alex has read up to message 8: the faces sit right after it.
  const row = page.locator('[data-seen-row]');
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute('title', 'Seen by Alex Kim');
  const afterM8 = page.locator('[data-message="m8"]').locator('xpath=ancestor::*[.//*[@data-seen-row]][1]');
  await expect(afterM8.locator('[data-seen-row]')).toHaveCount(1);
  await row.click();
  const dialog = page.getByRole('dialog', { name: 'Seen by' });
  await expect(dialog.locator('[data-seen-by]')).toContainText('Alex Kim');
  await expect(dialog).toContainText('Everyone who can see this channel');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/seen-by.png` });
  await dialog.getByRole('button', { name: 'Close' }).first().click();
  expect(errors).toEqual([]);
});
