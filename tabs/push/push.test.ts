import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, TEAM_B, withModules, type TestDb } from '../../tools/tests/db/harness';

describe('phone notifications', () => {
  let db: TestDb;
  let mentor: string, member: string, memberB: string;
  const sub = (n: number) => [
    `https://push.example/endpoint-${n}`,
    'p256dh-key-xxxxxxxxxxxxxxxxxxxxx',
    'auth-secret',
    'Pixel 7',
  ];

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['push']), true);
    mentor = await db.user('Mentor', { [TEAM_A]: 'mentor' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
  });

  it('people register their own devices and only see their own', async () => {
    await db.as(member, `select push_register($1, $2, $3, $4)`, sub(1));
    await db.as(memberB, `select push_register($1, $2, $3, $4)`, sub(2));
    expect((await db.as(member, `select endpoint from push_subscriptions`)).map((r) => r.endpoint)).toEqual([
      sub(1)[0],
    ]);
    expect(
      await db.denied(
        member,
        `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://x/y', 'p256dh-key-xxxxxxxxxxxxxxxxx', 'auth-secret')`,
        [memberB],
      ),
    ).toBe(true);
    expect(
      await db.denied(member, `delete from push_subscriptions where user_id = $1 returning id`, [memberB]),
    ).toBe(true);
    await expect(
      db.as(
        member,
        `select push_register('http://insecure/x', 'p256dh-key-xxxxxxxxxxxxxxxxx', 'auth-secret', '')`,
      ),
    ).rejects.toThrow();
  });

  it('a shared device moves to whoever signs it up last', async () => {
    await db.as(memberB, `select push_register($1, $2, $3, $4)`, sub(1));
    expect(await db.as(member, `select * from push_subscriptions`)).toEqual([]);
    expect((await db.as(memberB, `select endpoint from push_subscriptions order by endpoint`)).length).toBe(
      2,
    );
    await db.as(memberB, `select push_unregister($1)`, [sub(1)[0]]);
    expect((await db.as(memberB, `select endpoint from push_subscriptions`)).length).toBe(1);
  });

  it('the push keys are locked away; only the public half is readable', async () => {
    await db.admin(`insert into push_vapid (public_key, private_key) values ('PUBLIC', 'PRIVATE')`);
    await expect(db.as(member, `select private_key from push_vapid`)).rejects.toThrow(/permission denied/);
    expect((await db.as(member, `select push_public_key() k`))[0].k).toBe('PUBLIC');
  });

  it('new notifications for signed-up people are sent to the push function in one call per statement', async () => {
    await db.admin(`create schema if not exists net`);
    await db.admin(`create table if not exists public.push_test_calls (url text, headers jsonb, body jsonb)`);
    await db.admin(
      `create or replace function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into public.push_test_calls values (url, headers, body) returning 1::bigint $$`,
    );
    await db.admin(
      `insert into teamhub_private.config (key, value) values ('functions_url', 'https://proj.supabase.co/functions/v1'), ('cleanup_secret', 's3cret') on conflict (key) do update set value = excluded.value`,
    );
    await db.as(member, `select push_register($1, $2, $3, $4)`, sub(3));
    await db.admin(
      `insert into notifications (user_id, type, ref) values ($1, 'tasks.assigned', 'tasks:task:1'), ($2, 'tasks.assigned', 'tasks:task:2'), ($3, 'tasks.assigned', 'tasks:task:3')`,
      [member, mentor, memberB],
    );
    const calls = await db.admin(
      `select url, headers->>'x-teamhub-secret' secret, jsonb_array_length(body->'ids') n from push_test_calls`,
    );
    // memberB has a device (endpoint-2) and member has endpoint-3; the mentor has none.
    expect(calls).toEqual([{ url: 'https://proj.supabase.co/functions/v1/push', secret: 's3cret', n: 2 }]);
    await db.admin(
      `insert into notifications (user_id, type, ref) values ($1, 'tasks.assigned', 'tasks:task:4')`,
      [mentor],
    );
    expect((await db.admin(`select count(*)::int c from push_test_calls`))[0].c).toBe(1);
  });

  it('a broken push call never blocks the notification', async () => {
    await db.admin(
      `create or replace function net.http_post(url text, headers jsonb, body jsonb) returns bigint language plpgsql as $$ begin raise exception 'network down'; end $$`,
    );
    await db.admin(
      `insert into notifications (user_id, type, ref) values ($1, 'tasks.assigned', 'tasks:task:5')`,
      [member],
    );
    expect(
      (await db.as(member, `select count(*)::int c from notifications where ref = 'tasks:task:5'`))[0].c,
    ).toBe(1);
  });

  it('test notifications go to yourself, at most every 30 seconds; stats are for managers', async () => {
    await db.as(member, `select push_test()`);
    await expect(db.as(member, `select push_test()`)).rejects.toThrow(/Wait/);
    expect((await db.as(member, `select type from notifications where type = 'push.test'`)).length).toBe(1);
    expect((await db.as(mentor, `select devices::int, people::int from push_stats()`))[0]).toEqual({
      devices: 2,
      people: 2,
    });
    expect((await db.as(member, `select devices::int from push_stats()`))[0].devices).toBe(0);
  });
  // Tundra Tech customization: pausing phone notifications (003).
  it('a paused person still gets bell notifications but nothing is sent to their phone', async () => {
    await db.admin(`delete from push_test_calls`);
    await db.admin(
      `create or replace function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into public.push_test_calls values (url, headers, body) returning 1::bigint $$`,
    );
    await db.as(member, `insert into push_quiet (user_id) values ($1)`, [member]);
    await db.admin(
      `insert into notifications (user_id, type, ref) values ($1, 'tasks.assigned', 'tasks:task:9')`,
      [member],
    );
    expect((await db.admin(`select count(*)::int c from push_test_calls`))[0].c).toBe(0);
    expect(
      (await db.admin(`select count(*)::int c from notifications where ref = 'tasks:task:9'`))[0].c,
    ).toBe(1);
    // A pause that has run out doesn't count.
    await db.as(member, `update push_quiet set until = now() - interval '1 minute' where user_id = $1`, [
      member,
    ]);
    await db.admin(
      `insert into notifications (user_id, type, ref) values ($1, 'tasks.assigned', 'tasks:task:10')`,
      [member],
    );
    expect((await db.admin(`select count(*)::int c from push_test_calls`))[0].c).toBe(1);
  });

  it('only you pause or resume your own, and not pauses another feature set', async () => {
    expect(await db.as(memberB, `select * from push_quiet`)).toEqual([]);
    expect(await db.denied(memberB, `insert into push_quiet (user_id) values ($1)`, [member])).toBe(true);
    await db.admin(`insert into push_quiet (user_id, source) values ($1, 'chat-status')`, [memberB]);
    expect(
      await db.denied(memberB, `delete from push_quiet where source = 'chat-status' returning user_id`),
    ).toBe(true);
    expect(
      await db.denied(memberB, `insert into push_quiet (user_id, source) values ($1, 'other')`, [memberB]),
    ).toBe(true);
    expect(await db.denied(member, `select push_is_quiet($1)`, [member])).toBe(true);
  });
});

describe('notification preferences', () => {
  let db: TestDb;
  let member: string, other: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['push']), true);
    member = await db.user('Member', { [TEAM_A]: 'member' });
    other = await db.user('Other', { [TEAM_A]: 'member' });
    await db.admin(`create schema if not exists net`);
    await db.admin(`create table if not exists public.push_test_calls (body jsonb)`);
    await db.admin(
      `create or replace function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into public.push_test_calls values (body) returning 1::bigint $$`,
    );
    await db.admin(
      `insert into teamhub_private.config (key, value) values ('functions_url', 'https://x/functions/v1'), ('cleanup_secret', 's') on conflict (key) do update set value = excluded.value`,
    );
    await db.as(
      member,
      `select push_register('https://push.example/m', 'p256dh-key-xxxxxxxxxxxxxxxxxxxxx', 'auth-secret', '')`,
    );
  });

  const notify = (type: string) =>
    db.admin(`insert into notifications (user_id, type, ref, actor) values ($1, $2, 'tasks:task:1', $3)`, [
      member,
      type,
      other,
    ]);
  const sentIds = async () =>
    (await db.admin(`select jsonb_array_elements(body->'ids')::bigint id from push_test_calls`)).map((r) =>
      Number(r.id),
    );

  it('off: the notification is never created; bell only: created but not sent to phones', async () => {
    await db.as(
      member,
      `insert into push_prefs (user_id, type, level) values ($1, 'tasks.comment', 'off'), ($1, 'tasks.assigned', 'bell')`,
      [member],
    );
    await notify('tasks.comment');
    await notify('tasks.assigned');
    await notify('purchases.status');
    const bell = await db.as(member, `select id, type from notifications order by id`);
    expect(bell.map((r) => r.type)).toEqual(['tasks.assigned', 'purchases.status']);
    expect(await sentIds()).toEqual([Number(bell[1].id)]);
  });

  it('preferences are private and checked', async () => {
    expect(await db.as(other, `select * from push_prefs`)).toEqual([]);
    expect(
      await db.denied(
        other,
        `insert into push_prefs (user_id, type, level) values ($1, 'tasks.assigned', 'off')`,
        [member],
      ),
    ).toBe(true);
    await expect(
      db.as(
        member,
        `insert into push_prefs (user_id, type, level) values ($1, 'Robert''); drop table x;--', 'off')`,
        [member],
      ),
    ).rejects.toThrow(/check/);
    await db.as(member, `delete from push_prefs where type = 'tasks.comment'`);
    await notify('tasks.comment');
    expect((await db.as(member, `select type from notifications where type = 'tasks.comment'`)).length).toBe(
      1,
    );
  });
});
