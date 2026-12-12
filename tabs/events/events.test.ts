import { describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, TEAM_B, withModules, type TestDb } from '../../tools/tests/db/harness';

describe('events notes RLS', () => {
  let db: TestDb;
  it('captains write notes for their team only; other teams cannot read them', async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['events']), true);
    const captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    const member = await db.user('Member', { [TEAM_A]: 'member' });
    const memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    await db.as(captain, `insert into evt_notes (team_id, season, event_code, notes) values ($1, 2026, 'USNYQ1', 'Bring spare servos')`, [TEAM_A]);
    expect(await db.denied(captain, `insert into evt_notes (team_id, season, event_code) values ($1, 2026, 'X')`, [TEAM_B])).toBe(true);
    expect(await db.denied(member, `update evt_notes set notes = 'x' returning team_id`)).toBe(true);
    expect((await db.as(member, 'select notes from evt_notes')).length).toBe(1);
    expect(await db.as(memberB, 'select * from evt_notes')).toEqual([]);
  });
});

describe('events the team signed up for (before FIRST lists it)', () => {
  it('captains add and remove their own team’s; everyone in the program can see them', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['events']), true);
    const captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    const member = await db.user('Member', { [TEAM_A]: 'member' });
    const memberB = await db.user('Member B', { [TEAM_B]: 'member' });
    await db.as(captain, `insert into evt_signups (team_id, season, event_code, added_by) values ($1, 2026, ' usakq1 ', $2)`, [TEAM_A, captain]);
    expect((await db.as(memberB, 'select event_code, source from evt_signups'))).toEqual([{ event_code: 'USAKQ1', source: 'manual' }]);
    // Members can't add; captains can't add for another team, as someone else, or pretend it came from the calendar.
    expect(await db.denied(member, `insert into evt_signups (team_id, season, event_code, added_by) values ($1, 2026, 'X1', $2)`, [TEAM_A, member])).toBe(true);
    expect(await db.denied(captain, `insert into evt_signups (team_id, season, event_code, added_by) values ($1, 2026, 'X1', $2)`, [TEAM_B, captain])).toBe(true);
    expect(await db.denied(captain, `insert into evt_signups (team_id, season, event_code, added_by) values ($1, 2026, 'X2', $2)`, [TEAM_A, member])).toBe(true);
    expect(await db.denied(captain, `insert into evt_signups (team_id, season, event_code, added_by, source) values ($1, 2026, 'X3', $2, 'calendar')`, [TEAM_A, captain])).toBe(true);
    await expect(db.as(captain, `insert into evt_signups (team_id, season, event_code, added_by) values ($1, 2026, 'bad code!', $2)`, [TEAM_A, captain])).rejects.toThrow();
    expect(await db.denied(member, `delete from evt_signups returning event_code`)).toBe(true);
    expect(await db.as(captain, `delete from evt_signups returning event_code`)).toEqual([{ event_code: 'USAKQ1' }]);
  });
});
