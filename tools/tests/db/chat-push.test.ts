/** chat+push integration (Tundra Tech customization): Do not disturb pauses phone notifications. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, withModules, type TestDb } from './harness';

describe('chat+push: Do not disturb', () => {
  let db: TestDb;
  let member: string;
  const quiet = () =>
    db.admin(`select source, until from push_quiet where user_id = $1 order by source`, [member]);

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['chat', 'push']), true);
    member = await db.user('Member', { [TEAM_A]: 'member' });
  });

  it('pauses phone notifications while the status is Do not disturb', async () => {
    await db.as(member, `select chat_set_status('dnd')`);
    expect(await quiet()).toEqual([{ source: 'chat-status', until: null }]);
    await db.as(member, `select chat_set_presence('chat')`); // heartbeats don't change it
    expect(await quiet()).toEqual([{ source: 'chat-status', until: null }]);
    await db.as(member, `select chat_set_status('online')`);
    expect(await quiet()).toEqual([]);
  });

  it('leaves a pause you set yourself alone', async () => {
    await db.as(member, `insert into push_quiet (user_id) values ($1)`, [member]);
    await db.as(member, `select chat_set_status('dnd')`);
    await db.as(member, `select chat_set_status('invisible')`);
    expect(await quiet()).toEqual([{ source: 'self', until: null }]);
  });
});
