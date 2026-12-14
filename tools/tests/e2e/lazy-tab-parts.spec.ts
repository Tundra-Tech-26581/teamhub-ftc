/**
 * Parts of the Chat and Push tabs that load only when needed (CONTRIBUTING.md rule 6, Tundra Tech customization):
 * Push's settings in the Notifications panel and Chat's message text in search results.
 */
import { expect, test } from '@playwright/test';
import { mockSupabase, watchErrors } from './mock';

test('Push settings still show in the Notifications panel', async ({ page }) => {
  const errors = watchErrors(page);
  await mockSupabase(page);
  await page.goto('/');
  await page
    .getByRole('button', { name: /^Notifications/ })
    .first()
    .click();
  await expect(
    page
      .getByText(
        /Get these on this device|Notifications are (on|blocked)|need a secure connection|can't show TeamHub notifications/,
      )
      .first(),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('Chat messages still show in search, as plain text', async ({ page }) => {
  const errors = watchErrors(page);
  const at = new Date().toISOString();
  await mockSupabase(page, {
    tables: {
      chat_messages: [
        {
          id: 'm1',
          channel_id: 'c1',
          author: null,
          body: 'Bring the **spare** intake roller',
          created_at: at,
          deleted_at: null,
        },
      ],
    },
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: /Search/ })
    .first()
    .click();
  await page.getByPlaceholder('Search, jump to a tab, or run an action…').fill('spare');
  await expect(page.getByText('Bring the spare intake roller')).toBeVisible();
  expect(errors).toEqual([]);
});
