import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, TEAM_B, withModules, type TestDb } from '../../tools/tests/db/harness';

describe('chat RLS and moderation', () => {
  let db: TestDb;
  let mentor: string, captain: string, member: string, member2: string, memberB: string;
  let general: string, teamA: string, news: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['chat']), true);
    mentor = await db.user('Mentor', { [TEAM_A]: 'mentor' });
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    member2 = await db.user('Member Two', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    [{ id: general }] = await db.admin(`select id from chat_channels where name = 'general'`);
  });

  const send = (user: string, channel: string, body: string) =>
    db.as(
      user,
      `insert into chat_messages (channel_id, author, body) values ($1, $2, $3) returning id, team_id`,
      [channel, user, body],
    );

  it('starts with a program-wide general channel everyone can use', async () => {
    const [m] = await send(member, general, 'Hi all');
    expect(m.team_id).toBeNull();
    expect((await db.as(memberB, `select body from chat_messages`)).map((r) => r.body)).toEqual(['Hi all']);
  });

  it('only channel managers create channels; team channels stay inside the team', async () => {
    expect(
      await db.denied(member, `insert into chat_channels (name, created_by) values ('random', $1)`, [member]),
    ).toBe(true);
    [{ id: teamA }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'build', $2) returning id`,
      [TEAM_A, captain],
    );
    [{ id: news }] = await db.as(
      mentor,
      `insert into chat_channels (team_id, name, post_mode, created_by) values ($1, 'news', 'moderators', $2) returning id`,
      [TEAM_A, mentor],
    );
    await send(member, teamA, 'Gearbox is done');
    expect(await db.as(memberB, `select * from chat_channels where id = $1`, [teamA])).toEqual([]);
    expect(await db.as(memberB, `select * from chat_messages where channel_id = $1`, [teamA])).toEqual([]);
    expect(
      await db.denied(
        memberB,
        `insert into chat_messages (channel_id, author, body) values ($1, $2, 'sneaky')`,
        [teamA, memberB],
      ),
    ).toBe(true);
    expect(await db.denied(member, `delete from chat_channels where id = $1 returning id`, [teamA])).toBe(
      true,
    );
    expect(await db.denied(mentor, `delete from chat_channels where id = $1 returning id`, [teamA])).toBe(
      true,
    );
  });

  it('enforces authorship, post mode and archived channels', async () => {
    expect(
      await db.denied(
        member,
        `insert into chat_messages (channel_id, author, body) values ($1, $2, 'as you')`,
        [teamA, member2],
      ),
    ).toBe(true);
    expect(
      await db.denied(
        member,
        `insert into chat_messages (channel_id, author, body) values ($1, $2, 'hello')`,
        [news, member],
      ),
    ).toBe(true);
    await send(captain, news, 'Meeting moved to 5pm');
    await db.as(captain, `update chat_channels set archived = true where id = $1`, [news]);
    expect(
      await db.denied(
        captain,
        `insert into chat_messages (channel_id, author, body) values ($1, $2, 'late')`,
        [news, captain],
      ),
    ).toBe(true);
    await expect(send(member, teamA, '   ')).rejects.toThrow(/Type a message/);
  });

  it('authors edit only their own text, and the old text is kept for mentors', async () => {
    const [{ id }] = await send(member, teamA, 'Practice at 4');
    expect(
      await db.denied(member2, `update chat_messages set body = 'hacked' where id = $1 returning id`, [id]),
    ).toBe(true);
    await db.as(
      member,
      `update chat_messages set body = 'Practice at 5', pinned = true, channel_id = $2 where id = $1`,
      [id, general],
    );
    const [row] = await db.admin(
      `select body, pinned, channel_id, edited_at from chat_messages where id = $1`,
      [id],
    );
    expect(row).toMatchObject({ body: 'Practice at 5', pinned: false, channel_id: teamA });
    expect(row.edited_at).not.toBeNull();
    expect(await db.as(mentor, `select action, body from chat_history where message_id = $1`, [id])).toEqual([
      { action: 'edited', body: 'Practice at 4' },
    ]);
    expect(await db.as(captain, `select * from chat_history`)).toEqual([]);
    expect(await db.as(member, `select * from chat_history`)).toEqual([]);
  });

  it('deleting hides the text from everyone but keeps it for mentors; moderators can delete anything', async () => {
    const [{ id: own }] = await send(member, teamA, 'oops wrong channel');
    const [{ id: bad }] = await send(member2, teamA, 'something rude');
    expect(await db.denied(member, `delete from chat_messages where id = $1 returning id`, [own])).toBe(true);
    await expect(db.as(member, `select chat_delete_message($1)`, [bad])).rejects.toThrow(
      /author or a moderator/,
    );
    await db.as(member, `select chat_delete_message($1)`, [own]);
    await db.as(captain, `select chat_delete_message($1)`, [bad]);
    const rows = await db.as(member, `select id, body, deleted_by from chat_messages where id = any($1)`, [
      [own, bad],
    ]);
    expect(rows.every((r) => r.body === '')).toBe(true);
    expect(rows.find((r) => r.id === bad)?.deleted_by).toBe(captain);
    const history = await db.as(
      mentor,
      `select body, done_by from chat_history where action = 'deleted' order by done_at, id`,
    );
    expect(history).toEqual([
      { body: 'oops wrong channel', done_by: member },
      { body: 'something rude', done_by: captain },
    ]);
    await expect(
      db.as(member, `update chat_messages set body = 'back' where id = $1`, [own]),
    ).resolves.toEqual([]);
    expect((await db.admin(`select body from chat_messages where id = $1`, [own]))[0].body).toBe('');
  });

  it('only moderators pin', async () => {
    const [{ id }] = await send(member, teamA, 'Robot rules link');
    await expect(db.as(member, `select chat_set_pinned($1, true)`, [id])).rejects.toThrow(/moderators/);
    await db.as(captain, `select chat_set_pinned($1, true)`, [id]);
    expect((await db.as(member, `select pinned from chat_messages where id = $1`, [id]))[0].pinned).toBe(
      true,
    );
  });

  it('reports notify the team moderators; only moderators close them', async () => {
    const [{ id }] = await send(member2, teamA, 'mean comment');
    await db.as(member, `select chat_report_message($1, 'Not kind')`, [id]);
    await db.as(member, `select chat_report_message($1, 'Again')`, [id]);
    expect(await db.as(member, `select reason from chat_reports`)).toEqual([{ reason: 'Not kind' }]);
    expect(await db.as(member2, `select * from chat_reports`)).toEqual([]);
    expect(
      (await db.as(captain, `select ref from notifications where type = 'chat.report'`)).map((r) => r.ref),
    ).toEqual([`chat:message:${id}`]);
    expect((await db.as(mentor, `select ref from notifications where type = 'chat.report'`)).length).toBe(1);
    expect(await db.as(member2, `select * from notifications where type = 'chat.report'`)).toEqual([]);
    expect(await db.as(memberB, `select * from notifications where type = 'chat.report'`)).toEqual([]);
    const [{ id: report }] = await db.as(captain, `select id from chat_reports`);
    await expect(db.as(member, `select chat_resolve_report($1)`, [report])).rejects.toThrow(/moderators/);
    await db.as(captain, `select chat_resolve_report($1)`, [report]);
    expect(
      (await db.admin(`select resolved_by from chat_reports where id = $1`, [report]))[0].resolved_by,
    ).toBe(captain);
    expect(
      await db.denied(member, `insert into chat_reports (message_id, reported_by) values ($1, $2)`, [
        id,
        member,
      ]),
    ).toBe(true);
  });

  it('mutes stop posting until they end; captains cannot mute mentors', async () => {
    await expect(db.as(member, `select chat_mute($1, $2, 10, '')`, [member2, TEAM_A])).rejects.toThrow(
      /moderators/,
    );
    await expect(db.as(captain, `select chat_mute($1, $2, 10, '')`, [mentor, TEAM_A])).rejects.toThrow(
      /below you/,
    );
    await db.as(captain, `select chat_mute($1, $2, 10, 'Cool off')`, [member2, TEAM_A]);
    expect(
      await db.denied(
        member2,
        `insert into chat_messages (channel_id, author, body) values ($1, $2, 'hey')`,
        [teamA, member2],
      ),
    ).toBe(true);
    expect((await db.as(member2, `select reason from chat_mutes`)).map((r) => r.reason)).toEqual([
      'Cool off',
    ]);
    expect(await db.as(member, `select * from chat_mutes`)).toEqual([]);
    await db.as(captain, `select chat_unmute($1, $2)`, [member2, TEAM_A]);
    await send(member2, teamA, 'sorry');
  });

  it('history and mutes cannot be written from the website', async () => {
    const [{ id }] = await send(member, teamA, 'x');
    expect(
      await db.denied(
        mentor,
        `insert into chat_history (message_id, action, body) values ($1, 'edited', 'fake')`,
        [id],
      ),
    ).toBe(true);
    expect(await db.denied(mentor, `delete from chat_history returning id`)).toBe(true);
    expect(
      await db.denied(
        captain,
        `insert into chat_mutes (user_id, until, created_by) values ($1, now() + interval '1 day', $2)`,
        [member, captain],
      ),
    ).toBe(true);
  });

  it('deleting an account keeps its messages (author cleared), even deleted ones', async () => {
    const gone = await db.user('Leaving', { [TEAM_A]: 'member' });
    const [{ id }] = await send(gone, teamA, 'bye');
    await db.as(gone, `select chat_delete_message($1)`, [id]);
    await db.admin(`delete from profiles where id = $1`, [gone]);
    expect(
      (
        await db.admin(`select author, deleted_at is not null as deleted from chat_messages where id = $1`, [
          id,
        ])
      )[0],
    ).toEqual({ author: null, deleted: true });
  });
  // Tundra Tech customization: read receipts and status (009).
  it('read receipts: you can only move your own forward, and only people who see the channel see them', async () => {
    const at = new Date().toISOString();
    await db.as(member, `select chat_set_read($1, $2)`, [teamA, at]);
    await db.as(member, `select chat_set_read($1, $2)`, [teamA, '2020-01-01T00:00:00Z']); // never goes back
    const [r] = await db.as(member2, `select user_id, read_at from chat_reads where channel_id = $1`, [
      teamA,
    ]);
    expect(r.user_id).toBe(member);
    expect(new Date(r.read_at).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(await db.as(memberB, `select * from chat_reads where channel_id = $1`, [teamA])).toEqual([]);
    // Another team's channel: nothing recorded.
    await db.as(memberB, `select chat_set_read($1, $2)`, [teamA, at]);
    expect(await db.admin(`select * from chat_reads where user_id = $1`, [memberB])).toEqual([]);
    // No direct writes, and signed-out visitors can't call it.
    expect(
      await db.denied(
        member,
        `insert into chat_reads (user_id, channel_id, read_at) values ($1, $2, now())`,
        [member2, teamA],
      ),
    ).toBe(true);
    expect(await db.denied(member, `update chat_reads set read_at = now() returning user_id`)).toBe(true);
    expect(await db.denied(null, `select chat_set_read($1, now())`, [general])).toBe(true);
  });

  it('status: others see your status and tab, except when invisible; only you change yours', async () => {
    await db.as(member, `select chat_set_presence('driver-practice')`);
    await db.as(member, `select chat_set_status('dnd')`);
    expect(
      await db.as(memberB, `select user_id, status, tab from chat_presence where user_id = $1`, [member]),
    ).toEqual([{ user_id: member, status: 'dnd', tab: 'driver-practice' }]);
    await db.as(member, `select chat_set_status('invisible')`);
    expect(await db.as(memberB, `select * from chat_presence where user_id = $1`, [member])).toEqual([]);
    expect(
      (await db.as(member, `select status from chat_presence where user_id = $1`, [member]))[0].status,
    ).toBe('invisible');
    expect(await db.denied(member, `select chat_set_status('away')`)).toBe(true); // not a status
    expect(await db.denied(member, `select chat_set_presence('Not A Tab!')`)).toBe(true);
    expect(await db.denied(member, `update chat_presence set status = 'online' returning user_id`)).toBe(
      true,
    );
    expect(
      await db.denied(member2, `insert into chat_presence (user_id, status) values ($1, 'online')`, [member]),
    ).toBe(true);
    expect(await db.denied(null, `select chat_set_status('online')`)).toBe(true);
    await db.as(member, `select chat_set_status('online')`);
  });
});

describe('chat spam protection and filters', () => {
  let db: TestDb;
  let captain: string, member: string, member2: string, memberB: string, mentorB: string;
  let general: string, teamA: string, teamB: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(
      withModules(['chat'], {
        modules: { chat: { state: 'active', settings: { maxPerMinute: 3, blockRepeats: true } } },
      }),
      true,
    );
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    member2 = await db.user('Member Two', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    mentorB = await db.user('Mentor B', { [TEAM_B]: 'mentor' });
    [{ id: general }] = await db.admin(`select id from chat_channels where name = 'general'`);
    [{ id: teamA }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'build', $2) returning id`,
      [TEAM_A, captain],
    );
    [{ id: teamB }] = await db.as(
      mentorB,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'b-build', $2) returning id`,
      [TEAM_B, mentorB],
    );
  });
  // Each test starts with nobody near the rate limit.
  beforeEach(() => db.admin(`update chat_messages set created_at = created_at - interval '1 hour'`));

  const send = (user: string, channel: string, body: string) =>
    db.as(user, `insert into chat_messages (channel_id, author, body) values ($1, $2, $3) returning id`, [
      channel,
      user,
      body,
    ]);

  it('limits how fast people post, but not moderators', async () => {
    await send(member, general, 'one');
    await send(member, general, 'two');
    await send(member, general, 'three');
    await expect(send(member, general, 'four')).rejects.toThrow(/too fast/);
    for (const b of ['a1', 'a2', 'a3', 'a4', 'a5']) await send(captain, general, b);
  });

  it('blocks the same text sent twice in a row, ignoring case and spacing', async () => {
    await send(member2, general, 'Anyone have the 3D printer key?');
    await expect(send(member2, general, 'anyone  have the 3d printer key?')).rejects.toThrow(/just sent/);
    await send(member, general, 'Anyone have the 3D printer key?');
  });

  it('only moderators see and change filters; members cannot call the matcher', async () => {
    expect(
      await db.denied(member, `insert into chat_filters (pattern, created_by) values ('darn', $1)`, [member]),
    ).toBe(true);
    await db.as(
      captain,
      `insert into chat_filters (pattern, action, created_by) values ('darn', 'block', $1)`,
      [captain],
    );
    await db.as(
      captain,
      `insert into chat_filters (team_id, pattern, action, created_by) values ($1, 'free robux', 'flag', $2)`,
      [TEAM_A, captain],
    );
    expect(
      await db.denied(
        captain,
        `insert into chat_filters (team_id, pattern, created_by) values ($1, 'nope', $2)`,
        [TEAM_B, captain],
      ),
    ).toBe(true);
    expect(await db.as(member, `select * from chat_filters`)).toEqual([]);
    expect(
      (await db.as(captain, `select pattern from chat_filters order by pattern`)).map((r) => r.pattern),
    ).toEqual(['darn', 'free robux']);
    await expect(db.as(member, `select chat_filter_match('darn', null)`)).rejects.toThrow(
      /permission denied/,
    );
  });

  it('blocked words stop the message, including simple disguises, but only as whole words', async () => {
    await expect(send(member2, teamA, 'oh DARN it')).rejects.toThrow(/blocked/);
    await expect(send(member2, teamA, 'd4rn!')).rejects.toThrow(/blocked/);
    await send(member2, teamA, 'darned gearbox');
    const [{ id }] = await send(member2, teamA, 'fixed it');
    await expect(
      db.as(member2, `update chat_messages set body = 'darn' where id = $1`, [id]),
    ).rejects.toThrow(/blocked/);
  });

  it('flagged phrases are sent and reported to the team moderators; team filters stay in their team', async () => {
    const [{ id }] = await send(member, teamA, 'get FREE   Robux here');
    expect(
      await db.as(captain, `select message_id, reported_by, reason from chat_reports where message_id = $1`, [
        id,
      ]),
    ).toEqual([{ message_id: id, reported_by: null, reason: 'Matched the filter "free robux"' }]);
    expect(
      (await db.as(captain, `select ref from notifications where type = 'chat.report'`)).map((r) => r.ref),
    ).toContain(`chat:message:${id}`);
    const [{ id: bMsg }] = await send(memberB, teamB, 'free robux');
    expect(await db.admin(`select * from chat_reports where message_id = $1`, [bMsg])).toEqual([]);
  });

  it('moderators can remove filters', async () => {
    await db.as(captain, `delete from chat_filters where pattern = 'darn'`);
    await send(member2, teamA, 'darn');
  });
});

describe('chat pictures', () => {
  let db: TestDb;
  let admin: string, mentor: string, captain: string, member: string, memberB: string;
  let teamA: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['chat']), true);
    admin = await db.user('Admin', { [TEAM_A]: 'mentor' }, { admin: true });
    mentor = await db.user('Mentor', { [TEAM_A]: 'mentor' });
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    [{ id: teamA }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'cad', $2) returning id`,
      [TEAM_A, captain],
    );
  });

  const id = () => crypto.randomUUID();
  const sendPics = (user: string, msgId: string, body: string, images: string[]) =>
    db.as(
      user,
      `insert into chat_messages (id, channel_id, author, body, images) values ($1, $2, $3, $4, $5) returning id`,
      [msgId, teamA, user, body, images],
    );

  it('sends picture-only messages stored under the message folder, and two in a row are not "repeats"', async () => {
    const a = id();
    await sendPics(member, a, '', [`${TEAM_A}/${a}/one.webp`, `${TEAM_A}/${a}/two.webp`]);
    const b = id();
    await sendPics(member, b, '', [`${TEAM_A}/${b}/three.webp`]);
    expect(
      (await db.as(member, `select images from chat_messages where id = $1`, [a]))[0].images,
    ).toHaveLength(2);
    expect(await db.as(memberB, `select * from chat_messages where id = $1`, [a])).toEqual([]);
  });

  it('rejects pictures from another folder, too many pictures, and empty messages', async () => {
    const m = id();
    await expect(sendPics(member, m, 'look', [`${TEAM_A}/${id()}/x.webp`])).rejects.toThrow(
      /uploaded for this message/,
    );
    await expect(sendPics(member, m, 'look', [`program/${m}/x.webp`])).rejects.toThrow(
      /uploaded for this message/,
    );
    await expect(sendPics(member, m, 'look', [`${TEAM_A}/${m}/../../${TEAM_B}/x.webp`])).rejects.toThrow(
      /uploaded for this message/,
    );
    await expect(
      sendPics(
        member,
        m,
        'look',
        [1, 2, 3, 4, 5].map((n) => `${TEAM_A}/${m}/${n}.webp`),
      ),
    ).rejects.toThrow(/images_max/);
    await expect(sendPics(member, m, '  ', [])).rejects.toThrow(/Type a message/);
  });

  it('editing keeps the pictures; deleting hides them and keeps them in the record', async () => {
    const m = id();
    const pic = `${TEAM_A}/${m}/gearbox.webp`;
    await sendPics(member, m, 'new gearbox', [pic]);
    await db.as(member, `update chat_messages set body = 'new gearbox v2', images = '{}' where id = $1`, [m]);
    expect((await db.admin(`select images from chat_messages where id = $1`, [m]))[0].images).toEqual([pic]);
    await db.as(member, `select chat_delete_message($1)`, [m]);
    expect((await db.as(member, `select images from chat_messages where id = $1`, [m]))[0].images).toEqual(
      [],
    );
    expect(
      await db.as(
        mentor,
        `select body, images from chat_history where message_id = $1 and action = 'deleted'`,
        [m],
      ),
    ).toEqual([{ body: 'new gearbox v2', images: [pic] }]);
  });

  it('only admins can delete stored chat pictures; other buckets keep their own rules', async () => {
    const path = `${TEAM_A}/${id()}/robot.webp`;
    await db.admin(`insert into storage.buckets (id, name) values ('other', 'other') on conflict do nothing`);
    await db.admin(
      `insert into storage.objects (bucket_id, name, owner_id) values ('chat', $1, $2), ('other', 'x/y.webp', $2)`,
      [path, member],
    );
    expect(await db.denied(member, `delete from storage.objects where bucket_id = 'chat' returning id`)).toBe(
      true,
    );
    expect(
      await db.denied(captain, `delete from storage.objects where bucket_id = 'chat' returning id`),
    ).toBe(true);
    expect(
      (await db.as(member, `select name from storage.objects where bucket_id = 'chat'`)).map((r) => r.name),
    ).toEqual([path]);
    expect(await db.as(memberB, `select name from storage.objects where bucket_id = 'chat'`)).toEqual([]);
    expect(
      (await db.as(admin, `delete from storage.objects where bucket_id = 'chat' returning name`)).map(
        (r) => r.name,
      ),
    ).toEqual([path]);
  });
});

describe('chat reactions', () => {
  let db: TestDb;
  let captain: string, member: string, member2: string, memberB: string;
  let teamA: string, news: string, msg: string, newsMsg: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['chat']), true);
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    member2 = await db.user('Member Two', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    [{ id: teamA }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'build', $2) returning id`,
      [TEAM_A, captain],
    );
    [{ id: news }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, post_mode, created_by) values ($1, 'news', 'moderators', $2) returning id`,
      [TEAM_A, captain],
    );
    [{ id: msg }] = await db.as(
      member,
      `insert into chat_messages (channel_id, author, body) values ($1, $2, 'Robot drives!') returning id`,
      [teamA, member],
    );
    [{ id: newsMsg }] = await db.as(
      captain,
      `insert into chat_messages (channel_id, author, body) values ($1, $2, 'Meet moved') returning id`,
      [news, captain],
    );
  });

  const react = (user: string, message: string, emoji: string) =>
    db.as(
      user,
      `insert into chat_reactions (message_id, user_id, emoji) values ($1, $2, $3) returning channel_id, team_id`,
      [message, user, emoji],
    );

  it('team members react with emoji, once each, including in moderators-only channels', async () => {
    const [r] = await react(member2, msg, '🎉');
    expect(r).toEqual({ channel_id: teamA, team_id: TEAM_A });
    await react(member2, msg, '👍');
    await react(member, msg, '🎉');
    await react(member, newsMsg, '👀');
    await react(member, msg, '❤️');
    await react(member, msg, '👨‍👩‍👧');
    await expect(react(member, msg, '🎉')).rejects.toThrow(/duplicate key|unique/);
    expect(
      (await db.as(member2, `select emoji from chat_reactions where message_id = $1 and emoji = '🎉'`, [msg]))
        .length,
    ).toBe(2);
    expect(await db.as(memberB, `select * from chat_reactions`)).toEqual([]);
  });

  it('only emoji are allowed, and only for yourself', async () => {
    await expect(react(member, msg, 'lol')).rejects.toThrow(/emoji/);
    await expect(react(member, msg, '<b>')).rejects.toThrow(/emoji/);
    await expect(react(member, msg, '日本')).rejects.toThrow(/emoji/);
    await expect(react(member, msg, '')).rejects.toThrow(/emoji/);
    expect(
      await db.denied(
        member,
        `insert into chat_reactions (message_id, user_id, emoji) values ($1, $2, '😂')`,
        [msg, member2],
      ),
    ).toBe(true);
    expect(
      await db.denied(
        memberB,
        `insert into chat_reactions (message_id, user_id, emoji) values ($1, $2, '😂')`,
        [msg, memberB],
      ),
    ).toBe(true);
  });

  it('people remove their own reactions; moderators can remove anyone’s', async () => {
    expect(
      await db.denied(
        member,
        `delete from chat_reactions where user_id = $1 and emoji = '👍' returning emoji`,
        [member2],
      ),
    ).toBe(true);
    await db.as(member2, `delete from chat_reactions where user_id = $1 and emoji = '👍'`, [member2]);
    await db.as(
      captain,
      `delete from chat_reactions where user_id = $1 and emoji = '🎉' and message_id = $2`,
      [member, msg],
    );
    expect(
      (await db.admin(`select emoji from chat_reactions where message_id = $1 order by emoji`, [msg])).map(
        (r) => r.emoji,
      ),
    ).toEqual(['❤️', '🎉', '👨‍👩‍👧'].sort());
  });

  it('muted people and deleted or archived messages take no new reactions', async () => {
    await db.as(captain, `select chat_mute($1, $2, 10, '')`, [member2, TEAM_A]);
    expect(
      await db.denied(
        member2,
        `insert into chat_reactions (message_id, user_id, emoji) values ($1, $2, '😮')`,
        [msg, member2],
      ),
    ).toBe(true);
    const [{ id: gone }] = await db.as(
      member,
      `insert into chat_messages (channel_id, author, body) values ($1, $2, 'oops') returning id`,
      [teamA, member],
    );
    await db.as(member, `select chat_delete_message($1)`, [gone]);
    expect(
      await db.denied(
        member,
        `insert into chat_reactions (message_id, user_id, emoji) values ($1, $2, '😮')`,
        [gone, member],
      ),
    ).toBe(true);
    await db.as(captain, `update chat_channels set archived = true where id = $1`, [news]);
    expect(
      await db.denied(
        member,
        `insert into chat_reactions (message_id, user_id, emoji) values ($1, $2, '😮')`,
        [newsMsg, member],
      ),
    ).toBe(true);
  });

  it('a message can have at most 20 different emoji', async () => {
    const emoji = [
      '😀',
      '😁',
      '😂',
      '🤣',
      '😃',
      '😄',
      '😅',
      '😆',
      '😉',
      '😊',
      '😋',
      '😎',
      '😍',
      '😘',
      '🥰',
      '😗',
      '😙',
    ];
    for (const e of emoji) await react(captain, msg, e);
    await expect(react(captain, msg, '🤖')).rejects.toThrow(/20 different/);
    await react(captain, msg, '🎉');
  });
});

describe('chat mentions and typing', () => {
  let db: TestDb;
  let captain: string, member: string, member2: string, memberB: string, mentorB: string;
  let general: string, teamA: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['chat']), true);
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    member2 = await db.user('Member Two', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    mentorB = await db.user('Mentor B', { [TEAM_B]: 'mentor' });
    [{ id: general }] = await db.admin(`select id from chat_channels where name = 'general'`);
    [{ id: teamA }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'build', $2) returning id`,
      [TEAM_A, captain],
    );
  });

  const send = (user: string, channel: string, body: string) =>
    db.as(user, `insert into chat_messages (channel_id, author, body) values ($1, $2, $3) returning id`, [
      channel,
      user,
      body,
    ]);
  const mentionsFor = async (user: string) =>
    (await db.as(user, `select ref from notifications where type = 'chat.mention' order by id`)).map(
      (r) => r.ref,
    );

  it('notifies the people mentioned, but only if they can read the channel', async () => {
    const [{ id }] = await send(
      member,
      teamA,
      `<@${member2}> and <@${memberB}> can you check the arm? <@${member}>`,
    );
    expect(await mentionsFor(member2)).toEqual([`chat:message:${id}`]);
    expect(await mentionsFor(memberB)).toEqual([]);
    expect(await mentionsFor(member)).toEqual([]);
  });

  it('only moderators can use @everyone, which tells everyone who can read the channel', async () => {
    await expect(send(member, teamA, 'hey @everyone')).rejects.toThrow(/Only moderators/);
    await send(member, teamA, 'email me at someone@everyone.org');
    const [{ id }] = await send(captain, teamA, '@everyone practice moved to 5');
    expect(await mentionsFor(member)).toEqual([`chat:message:${id}`]);
    expect(await mentionsFor(memberB)).toEqual([]);
    const [{ id: all }] = await send(captain, general, '@everyone welcome!');
    expect(await mentionsFor(mentorB)).toEqual([`chat:message:${all}`]);
  });

  it('edits only notify newly added mentions; at most 20 people per message', async () => {
    const [{ id }] = await send(member2, teamA, `thanks <@${member}>`);
    const before = (await mentionsFor(member)).length;
    await db.as(member2, `update chat_messages set body = $2 where id = $1`, [id, `thanks <@${member}>!`]);
    expect((await mentionsFor(member)).length).toBe(before);
    await db.as(member2, `update chat_messages set body = $2 where id = $1`, [
      id,
      `thanks <@${member}> and <@${captain}>`,
    ]);
    expect(await mentionsFor(captain)).toEqual([`chat:message:${id}`]);
    const many = Array.from({ length: 21 }, () => `<@${crypto.randomUUID()}>`).join(' ');
    await expect(send(member, teamA, many)).rejects.toThrow(/at most 20/);
  });

  it('typing: people mark only themselves, only where they could post, and the team sees it', async () => {
    await db.as(member, `insert into chat_typing (channel_id, user_id) values ($1, $2)`, [teamA, member]);
    await db.as(
      member,
      `insert into chat_typing (channel_id, user_id) values ($1, $2) on conflict (channel_id, user_id) do update set at = now()`,
      [teamA, member],
    );
    expect((await db.as(member2, `select user_id from chat_typing`)).map((r) => r.user_id)).toEqual([member]);
    expect(await db.as(memberB, `select * from chat_typing`)).toEqual([]);
    expect(
      await db.denied(member, `insert into chat_typing (channel_id, user_id) values ($1, $2)`, [
        teamA,
        member2,
      ]),
    ).toBe(true);
    expect(
      await db.denied(memberB, `insert into chat_typing (channel_id, user_id) values ($1, $2)`, [
        teamA,
        memberB,
      ]),
    ).toBe(true);
    await db.as(captain, `select chat_mute($1, $2, 10, '')`, [member2, TEAM_A]);
    expect(
      await db.denied(member2, `insert into chat_typing (channel_id, user_id) values ($1, $2)`, [
        teamA,
        member2,
      ]),
    ).toBe(true);
    expect(
      await db.denied(member2, `delete from chat_typing where user_id = $1 returning user_id`, [member]),
    ).toBe(true);
    await db.as(member, `delete from chat_typing where user_id = $1`, [member]);
    expect(await db.admin(`select * from chat_typing`)).toEqual([]);
  });
});

describe('chat notification levels', () => {
  let db: TestDb;
  let captain: string, member: string, member2: string, memberB: string;
  let build: string, news: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['chat']), true);
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    member2 = await db.user('Member Two', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    [{ id: build }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'build', $2) returning id`,
      [TEAM_A, captain],
    );
    [{ id: news }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, notify_default, created_by) values ($1, 'news', 'all', $2) returning id`,
      [TEAM_A, captain],
    );
  });

  const send = (user: string, channel: string, body: string) =>
    db.as(user, `insert into chat_messages (channel_id, author, body) values ($1, $2, $3) returning id`, [
      channel,
      user,
      body,
    ]);
  const notes = async (user: string, type: string) =>
    (await db.as(user, `select ref from notifications where type = $1 order by id`, [type])).map(
      (r) => r.ref,
    );

  it('defaults: mentions only, unless the channel says all messages', async () => {
    const [{ id: a }] = await send(captain, build, 'plain message');
    expect(await notes(member, 'chat.message')).toEqual([]);
    const [{ id: b }] = await send(captain, news, 'meeting moved');
    expect(await notes(member, 'chat.message')).toEqual([`chat:message:${b}`]);
    expect(await notes(captain, 'chat.message')).toEqual([]);
    expect(await notes(memberB, 'chat.message')).toEqual([]);
    expect(a).toBeTruthy();
  });

  it('people choose their own level per channel; mentioned people get only the mention', async () => {
    await db.as(member, `insert into chat_notify (channel_id, user_id, level) values ($1, $2, 'all')`, [
      build,
      member,
    ]);
    await db.as(member2, `insert into chat_notify (channel_id, user_id, level) values ($1, $2, 'none')`, [
      build,
      member2,
    ]);
    const [{ id }] = await send(captain, build, `hey <@${member}> and <@${member2}>`);
    expect(await notes(member, 'chat.mention')).toEqual([`chat:message:${id}`]);
    expect((await notes(member, 'chat.message')).includes(`chat:message:${id}`)).toBe(false);
    expect(await notes(member2, 'chat.mention')).toEqual([]);
    const [{ id: next }] = await send(captain, build, 'another one');
    expect((await notes(member, 'chat.message')).includes(`chat:message:${next}`)).toBe(true);
    await db.as(captain, `update chat_messages set body = 'another one!' where id = $1`, [next]);
    expect((await notes(member, 'chat.message')).filter((r) => r === `chat:message:${next}`).length).toBe(1);
  });

  it('nothing in a channel also silences @everyone there', async () => {
    await db.as(member2, `update chat_notify set level = 'none' where channel_id = $1`, [build]);
    await send(captain, build, '@everyone practice moved');
    expect(await notes(member2, 'chat.mention')).toEqual([]);
    expect((await notes(member, 'chat.mention')).length).toBe(2);
  });

  it('levels are private and only for channels you can read', async () => {
    expect(await db.as(member2, `select * from chat_notify where user_id = $1`, [member])).toEqual([]);
    expect(
      await db.denied(
        memberB,
        `insert into chat_notify (channel_id, user_id, level) values ($1, $2, 'all')`,
        [build, memberB],
      ),
    ).toBe(true);
    expect(
      await db.denied(member, `insert into chat_notify (channel_id, user_id, level) values ($1, $2, 'all')`, [
        news,
        member2,
      ]),
    ).toBe(true);
    expect(
      await db.denied(member, `update chat_channels set notify_default = 'all' where id = $1 returning id`, [
        build,
      ]),
    ).toBe(true);
  });
});

describe('chat: no notifications for the channel you are looking at', () => {
  let db: TestDb;
  let captain: string, member: string, member2: string, memberB: string;
  let news: string, build: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['chat']), true);
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    member2 = await db.user('Member Two', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    [{ id: news }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, notify_default, created_by) values ($1, 'news', 'all', $2) returning id`,
      [TEAM_A, captain],
    );
    [{ id: build }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'build', $2) returning id`,
      [TEAM_A, captain],
    );
  });
  beforeEach(async () => {
    await db.admin(`update chat_messages set created_at = created_at - interval '10 minutes'`);
  });

  const send = (body: string, channel = news) =>
    db.as(captain, `insert into chat_messages (channel_id, author, body) values ($1, $2, $3) returning id`, [
      channel,
      captain,
      body,
    ]);
  const refs = async (user: string) =>
    (await db.as(user, `select ref from notifications where type like 'chat.%' order by id`)).map(
      (r) => r.ref,
    );

  it('skips messages and mentions in the open channel, only for the person watching', async () => {
    await db.as(member, `select chat_set_viewing($1)`, [news]);
    const [{ id: a }] = await send('meeting moved');
    const [{ id: b }] = await send(`<@${member}> can you bring the battery?`);
    expect(await refs(member)).toEqual([]);
    expect(await refs(member2)).toEqual([`chat:message:${a}`, `chat:message:${b}`]);
    // Another channel still notifies.
    const [{ id: c }] = await send(`<@${member}> over here`, build);
    expect(await refs(member)).toEqual([`chat:message:${c}`]);
  });

  it('notifies again after leaving the channel, or when the app stopped checking in', async () => {
    await db.as(member, `select chat_set_viewing(null)`);
    const [{ id: a }] = await send('left already');
    expect((await refs(member)).includes(`chat:message:${a}`)).toBe(true);
    await db.as(member, `select chat_set_viewing($1)`, [news]);
    await db.admin(`update chat_viewing set at = now() - interval '2 minutes'`);
    const [{ id: b }] = await send('phone died without saying goodbye');
    expect((await refs(member)).includes(`chat:message:${b}`)).toBe(true);
  });

  it('opening a channel marks its chat notifications read, and nobody else’s', async () => {
    const unread = async (user: string, channel: string) =>
      (
        await db.as(
          user,
          `select count(*)::int as n from notifications n join chat_messages m on n.ref = 'chat:message:' || m.id
           where n.read_at is null and m.channel_id = $1`,
          [channel],
        )
      )[0].n;
    expect(await unread(member, news)).toBeGreaterThan(0);
    expect(await unread(member, build)).toBeGreaterThan(0);
    const before = await unread(member2, news);
    await db.as(member, `select chat_mark_read($1)`, [news]);
    expect(await unread(member, news)).toBe(0);
    expect(await unread(member, build)).toBeGreaterThan(0);
    expect(await unread(member2, news)).toBe(before);
  });

  it('nobody can read or write who is watching, and only channels you can read count', async () => {
    await db.as(member, `select chat_set_viewing($1)`, [news]);
    expect(await db.as(member2, `select * from chat_viewing`)).toEqual([]);
    expect(await db.as(member, `select * from chat_viewing`)).toEqual([]);
    expect(
      await db.denied(member2, `insert into chat_viewing (user_id, channel_id) values ($1, $2)`, [
        member2,
        news,
      ]),
    ).toBe(true);
    await db.as(memberB, `select chat_set_viewing($1)`, [news]);
    expect(await db.admin(`select * from chat_viewing where user_id = $1`, [memberB])).toEqual([]);
    expect(await db.denied(null, `select chat_set_viewing($1)`, [news])).toBe(true);
  });
});

describe('chat voice channels', () => {
  let db: TestDb;
  let captain: string, member: string, mentor: string, memberB: string;
  let voice: string, voiceB: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['chat']), true);
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    mentor = await db.user('Mentor', { [TEAM_A]: 'mentor' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    [{ id: voice }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, kind, created_by) values ($1, 'build-room', 'voice', $2) returning id`,
      [TEAM_A, captain],
    );
    [{ id: voiceB }] = await db.admin(
      `insert into chat_channels (team_id, name, kind) values ($1, 'b-room', 'voice') returning id`,
      [TEAM_B],
    );
  });

  const ticket = async (user: string, channel: string) =>
    (await db.as(user, `select chat_voice_ticket($1) as t`, [channel]))[0].t;

  it('managers make voice channels; they take no messages and can’t turn into text channels', async () => {
    expect(
      await db.denied(member, `insert into chat_messages (channel_id, author, body) values ($1, $2, 'hi')`, [
        voice,
        member,
      ]),
    ).toBe(true);
    await expect(
      db.as(captain, `update chat_channels set kind = 'text' where id = $1`, [voice]),
    ).rejects.toThrow(/switch between text and voice/);
    const [{ kind }] = await db.as(member, `select kind from chat_channels where name = 'general'`);
    expect(kind).toBe('text');
  });

  it('gives a join ticket to people who can post in the team, marking mentors as adults', async () => {
    const t = await ticket(member, voice);
    expect(t).toMatchObject({
      room: `teamhub-voice-${voice}`,
      user: member,
      adult: false,
      rule: 'no_one_on_one',
    });
    expect((await ticket(mentor, voice)).adult).toBe(true);
    await expect(ticket(memberB, voice)).rejects.toThrow(/isn.t for your team/);
    await expect(ticket(member, voiceB)).rejects.toThrow(/isn.t for your team/);
    expect(await db.denied(null, `select chat_voice_ticket($1)`, [voice])).toBe(true);
  });

  it('muted people and archived rooms get no ticket; text channels are not rooms', async () => {
    await db.as(mentor, `select chat_mute($1, $2, 10, 'cool off')`, [member, TEAM_A]);
    await expect(ticket(member, voice)).rejects.toThrow(/muted/);
    await db.admin(`delete from chat_mutes`);
    const [{ id: general }] = await db.admin(`select id from chat_channels where name = 'general'`);
    await expect(ticket(member, general)).rejects.toThrow(/doesn.t exist/);
    await db.as(captain, `update chat_channels set archived = true where id = $1`, [voice]);
    await expect(ticket(member, voice)).rejects.toThrow(/archived/);
    await db.as(captain, `update chat_channels set archived = false where id = $1`, [voice]);
  });

  it('who is in a call and the call record are visible to the team only, and written only by the server', async () => {
    await db.admin(`insert into chat_voice_presence (channel_id, user_id, team_id) values ($1, $2, $3)`, [
      voice,
      member,
      TEAM_A,
    ]);
    await db.admin(
      `insert into chat_voice_log (channel_id, team_id, user_id, action) values ($1, $2, $3, 'joined')`,
      [voice, TEAM_A, member],
    );
    expect(await db.as(mentor, `select user_id from chat_voice_presence`)).toEqual([{ user_id: member }]);
    expect((await db.as(captain, `select action from chat_voice_log`)).map((r) => r.action)).toEqual([
      'joined',
    ]);
    expect(await db.as(memberB, `select * from chat_voice_presence`)).toEqual([]);
    expect(await db.as(memberB, `select * from chat_voice_log`)).toEqual([]);
    expect(
      await db.denied(
        member,
        `insert into chat_voice_presence (channel_id, user_id, team_id) values ($1, $2, $3)`,
        [voice, captain, TEAM_A],
      ),
    ).toBe(true);
    expect(await db.denied(mentor, `delete from chat_voice_log returning id`)).toBe(true);
    expect(await db.denied(member, `select chat_is_adult($1)`, [mentor])).toBe(false);
    expect(await db.denied(null, `select chat_is_adult($1)`, [mentor])).toBe(true);
  });
});
