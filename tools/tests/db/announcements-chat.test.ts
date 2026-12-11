import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, TEAM_B, withModules, type TestDb } from './harness';

describe('announcements+chat feed', () => {
  let db: TestDb;
  let mentor: string, captain: string, member: string, memberB: string;
  let general: string, teamA: string, teamB: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['announcements', 'chat']), true);
    mentor = await db.user('Mentor', { [TEAM_A]: 'mentor', [TEAM_B]: 'mentor' });
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    member = await db.user('Member', { [TEAM_A]: 'member' });
    memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    [{ id: general }] = await db.admin(`select id from chat_channels where name = 'general'`);
    [{ id: teamA }] = await db.as(
      captain,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'a-news', $2) returning id`,
      [TEAM_A, captain],
    );
    [{ id: teamB }] = await db.as(
      mentor,
      `insert into chat_channels (team_id, name, created_by) values ($1, 'b-news', $2) returning id`,
      [TEAM_B, mentor],
    );
  });

  const feedMessages = (channel: string) =>
    db.admin(`select author, body from chat_messages where channel_id = $1 order by created_at`, [channel]);

  it('only channel managers choose feed channels', async () => {
    expect(
      await db.denied(member, `insert into ix_annchat_feeds (channel_id, created_by) values ($1, $2)`, [
        teamA,
        member,
      ]),
    ).toBe(true);
    expect(
      await db.denied(captain, `insert into ix_annchat_feeds (channel_id, created_by) values ($1, $2)`, [
        teamB,
        captain,
      ]),
    ).toBe(true);
    for (const ch of [general, teamA, teamB])
      await db.as(mentor, `insert into ix_annchat_feeds (channel_id, created_by) values ($1, $2)`, [
        ch,
        mentor,
      ]);
    expect((await db.as(member, `select channel_id from ix_annchat_feeds`)).length).toBe(2);
    expect((await db.as(memberB, `select channel_id from ix_annchat_feeds`)).length).toBe(2);
  });

  it('a team announcement only goes to that team’s feed channels, never to program-wide ones', async () => {
    const [{ id }] = await db.as(
      captain,
      `insert into ann_posts (team_id, title, created_by) values ($1, 'Pit crew list', $2) returning id`,
      [TEAM_A, captain],
    );
    expect(await feedMessages(teamA)).toEqual([
      { author: captain, body: `**New announcement: Pit crew list**\n<#announcements:post:${id}>` },
    ]);
    expect(await feedMessages(general)).toEqual([]);
    expect(await feedMessages(teamB)).toEqual([]);
    expect(await db.as(memberB, `select * from chat_messages where body like '%Pit crew%'`)).toEqual([]);
  });

  it('a program-wide announcement goes to every feed channel; must-read is labelled', async () => {
    const [{ id }] = await db.as(
      mentor,
      `insert into ann_posts (title, require_ack, created_by) values ('Travel **forms** <due>', true, $1) returning id`,
      [mentor],
    );
    for (const ch of [general, teamA, teamB]) {
      const msgs = await feedMessages(ch);
      expect(msgs[msgs.length - 1].body).toBe(
        `**New announcement: Travel forms due>** (must read)\n<#announcements:post:${id}>`,
      );
    }
  });

  it('a chat problem never blocks the announcement; archived channels are skipped', async () => {
    await db.as(
      captain,
      `insert into chat_filters (pattern, action, created_by) values ('scrimmage', 'block', $1)`,
      [captain],
    );
    await db.as(captain, `update chat_channels set archived = true where id = $1`, [teamA]);
    const before = (await feedMessages(teamA)).length;
    const [{ id }] = await db.as(
      mentor,
      `insert into ann_posts (title, created_by) values ('Scrimmage Saturday', $1) returning id`,
      [mentor],
    );
    expect(id).toBeTruthy();
    expect((await feedMessages(teamA)).length).toBe(before);
    expect((await feedMessages(general)).some((m) => m.body.includes(id))).toBe(false);
  });

  it('turning off a tab removes the feed but keeps both tabs’ data', async () => {
    await db.applyConfig(withModules(['chat']));
    expect((await db.admin(`select to_regclass('public.ix_annchat_feeds') t`))[0].t).toBeNull();
    expect((await db.admin(`select count(*)::int n from chat_messages`))[0].n).toBeGreaterThan(0);
  });
});
