import { describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, withModules } from '../../tools/tests/db/harness';

describe('scouting', () => {
  it('scouting lead builds versioned forms; members scout; pick list per team', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting'], { positions: [{ id: 'pos_scouting_lead', name: 'Scouting Lead', grantsPermissions: true }] }), true);
    const lead = await db.user('Lead', { [TEAM_A]: 'member' }, { positions: ['pos_scouting_lead'] });
    const member = await db.user('Member', { [TEAM_A]: 'member' });
    expect(await db.denied(member, `insert into sct_templates (kind, fields) values ('match', '[]')`)).toBe(true);
    const [{ id }] = await db.as(lead, `insert into sct_templates (kind, fields) values ('match', '[{"id":"f1","label":"Cycles","type":"counter"}]') returning id`);
    await db.as(lead, `update sct_templates set fields = '[]' where id = $1`, [id]);
    expect((await db.admin('select version from sct_templates'))[0].version).toBe(2);
    await db.as(member, `insert into sct_entries (template_id, event_code, team_number, scout) values ($1, 'EV1', 1234, $2)`, [id, member]);
    // The offline queue makes each entry's id on the phone: a retry after a lost response is refused, not doubled.
    const queued = '6f1c2b0a-1d2e-4f3a-8b4c-5d6e7f8a9b0c';
    await db.as(member, `insert into sct_entries (id, template_id, event_code, match_label, team_number, scout) values ($1, $2, 'EV1', 'Q1', 1234, $3)`, [queued, id, member]);
    expect(await db.denied(member, `insert into sct_entries (id, template_id, event_code, match_label, team_number, scout) values ($1, $2, 'EV1', 'Q1', 1234, $3)`, [queued, id, member])).toBe(true);
    expect((await db.admin(`select count(*)::int n from sct_entries where id = $1`, [queued]))[0].n).toBe(1);
    expect(await db.denied(member, `insert into sct_picklist (event_code, team_id) values ('EV1', $1)`, [TEAM_A])).toBe(true);
    await db.as(lead, `insert into sct_picklist (event_code, team_id, ranking) values ('EV1', $1, '[{"team":1234}]')`, [TEAM_A]);
    expect(await db.denied(null, 'select * from sct_entries')).toBe(true);
  });
});

describe('past events are kept; only admins delete them', () => {
  it('summarizes past events and lets only admins delete one', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const admin = await db.user('Admin', { [TEAM_A]: 'mentor' }, { admin: true });
    const captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    for (const code of ['OLD1', 'OLD1', 'NEW2']) await db.as(captain, `insert into sct_entries (event_code, team_number, scout) values ($1, 1234, $2)`, [code, captain]);
    await db.as(captain, `insert into sct_events (code, name, teams) values ('OLD1', 'Scrimmage', '{1234}')`);
    const sum = await db.as(captain, 'select event_code, entries, name from sct_event_summary() order by event_code');
    expect(sum).toEqual([{ event_code: 'NEW2', entries: 1, name: null }, { event_code: 'OLD1', entries: 2, name: 'Scrimmage' }]);
    expect(await db.denied(captain, `select sct_delete_event('OLD1', '2026–27')`)).toBe(true);
    expect(await db.denied(captain, `delete from sct_events returning code`)).toBe(true);
    expect((await db.as(admin, `select sct_delete_event('OLD1', '2026–27') n`))[0].n).toBe(2);
    expect((await db.admin('select count(*)::int n from sct_entries'))[0].n).toBe(1);
    expect(await db.admin('select * from sct_events')).toEqual([]);
  });
});

describe('schedules typed in at the event', () => {
  it('scouts save the schedule; scouting a match marks the earlier ones played', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const member = await db.user('Member', { [TEAM_A]: 'member' });
    const [{ id }] = await db.admin(`insert into sct_templates (kind, fields) values ('match', '[]') returning id`);
    const schedule = JSON.stringify([{ n: 1, red: [11111, 22222], blue: [33333, 44444] }, { n: 2, red: [55555, 66666], blue: [77777, 88888] }]);
    await db.as(member, `insert into sct_events (code, name, schedule) values ('AKCMP', 'Alaska Championship', $1::jsonb)`, [schedule]);
    expect(await db.denied(member, `update sct_events set schedule = '{"n":1}'::jsonb where code = 'AKCMP' returning code`)).toBe(true);
    await db.as(member, `insert into sct_entries (template_id, event_code, match_label, team_number, scout) values ($1, 'akcmp', 'Q2', 55555, $2)`, [id, member]);
    expect((await db.admin(`select now_playing from sct_events where code = 'AKCMP'`))[0].now_playing).toBe(3);
    // Catching up on an earlier match never moves it backwards.
    await db.as(member, `insert into sct_entries (template_id, event_code, match_label, team_number, scout) values ($1, 'AKCMP', 'Q1', 11111, $2)`, [id, member]);
    expect((await db.admin(`select now_playing from sct_events where code = 'AKCMP'`))[0].now_playing).toBe(3);
  });
});
