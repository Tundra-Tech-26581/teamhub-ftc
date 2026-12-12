import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, withModules, type TestDb } from './harness';

describe('events+calendar: calendar competitions count as signed up', () => {
  let db: TestDb;
  let captain: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['events', 'calendar']), true);
    captain = await db.user('Captain', { [TEAM_A]: 'captain' });
  });

  const signups = () => db.admin(`select season, event_code, source from evt_signups order by event_code`);
  const addComp = (code: string | null, at: string, team: string | null = TEAM_A, kind = 'competition') =>
    db.as(
      captain,
      `insert into cal_events (team_id, title, kind, starts_at, all_day, event_code, created_by)
       values ($1, 'Qualifier', $2, $3, true, $4, $5) returning id`,
      [team, kind, at, code, captain],
    );

  it('adds a team competition with a code, in the right season, and follows edits and deletes', async () => {
    const [{ id }] = await addComp('usakq1', '2027-01-16T00:00:00Z');
    expect(await signups()).toEqual([{ season: 2026, event_code: 'USAKQ1', source: 'calendar' }]);
    await db.as(captain, `update cal_events set event_code = 'USAKQ2' where id = $1`, [id]);
    expect(await signups()).toEqual([{ season: 2026, event_code: 'USAKQ2', source: 'calendar' }]);
    await db.as(captain, `delete from cal_events where id = $1`, [id]);
    expect(await signups()).toEqual([]);
  });

  it('skips practices, events without a code and program-wide events; keeps a hand-added sign-up', async () => {
    await addComp('USAKP1', '2026-10-01T00:00:00Z', TEAM_A, 'practice');
    await addComp(null, '2026-10-01T00:00:00Z');
    await addComp('USAKW1', '2026-10-01T00:00:00Z', null);
    expect(await signups()).toEqual([]);
    await db.as(
      captain,
      `insert into evt_signups (team_id, season, event_code, added_by) values ($1, 2026, 'USAKM1', $2)`,
      [TEAM_A, captain],
    );
    const [{ id }] = await addComp('USAKM1', '2026-11-01T00:00:00Z');
    await db.as(captain, `delete from cal_events where id = $1`, [id]);
    expect(await signups()).toEqual([{ season: 2026, event_code: 'USAKM1', source: 'manual' }]);
  });
});
