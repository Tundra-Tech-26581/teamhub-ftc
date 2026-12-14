import { describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, TEAM_B, withModules } from '../../tools/tests/db/harness';

describe('live practice scoring (RLS + functions)', () => {
  it('everyone edits rules with history; team members run and score matches; others cannot', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['driver-practice']), true);
    const member = await db.user('Member', { [TEAM_A]: 'member' });
    const other = await db.user('Other', { [TEAM_B]: 'member' });

    // Rules: a member creates and edits; the old version is kept with who made it.
    const [{ id: rid }] = await db.as(
      member,
      `insert into drv_rulesets (name, periods, elements) values ('Test', $1, $2) returning id`,
      [
        JSON.stringify([
          { id: 'auto', name: 'Auto', seconds: 30, auto: true },
          { id: 'teleop', name: 'TeleOp', seconds: 120 },
        ]),
        JSON.stringify([{ id: 'tip', label: 'Tip', kind: 'counter', points: { auto: 20, teleop: 20 } }]),
      ],
    );
    await db.as(member, `update drv_rulesets set name = 'Test v2', created_by = null where id = $1`, [rid]);
    const [rs] = await db.admin(`select name, created_by from drv_rulesets where id = $1`, [rid]);
    expect(rs).toEqual({ name: 'Test v2', created_by: member });
    const hist = await db.as(
      member,
      `select name, changed_by from drv_ruleset_history where ruleset_id = $1`,
      [rid],
    );
    expect(hist).toEqual([{ name: 'Test', changed_by: member }]);
    expect(
      await db.denied(
        member,
        `insert into drv_ruleset_history (ruleset_id, name, periods, elements, penalty_mode, changed_at) values ($1, 'x', '[]', '[]', 'opponent', now())`,
        [rid],
      ),
    ).toBe(true);

    // A match: rules are copied in at the start, taps add up and stay within 0..max.
    const [{ id: mid }] = await db.as(
      member,
      `insert into drv_matches (team_id, ruleset_id, two_alliances, created_by) values ($1, $2, true, $3) returning id`,
      [TEAM_A, rid, member],
    );
    const [started] = await db.as(
      member,
      `select state, rules -> 'elements' -> 0 ->> 'id' tip from drv_match_control($1, 'start')`,
      [mid],
    );
    expect(started).toEqual({ state: 'running', tip: 'tip' });
    await db.as(member, `select drv_match_score($1, 'red|tip@auto', 1)`, [mid]);
    await db.as(member, `select drv_match_score($1, 'red|tip@auto', 1)`, [mid]);
    await db.as(member, `select drv_match_score($1, 'blue|tip@auto', 5, 3)`, [mid]);
    await db.as(member, `select drv_match_score($1, 'red|park@teleop', 0, null, '1')`, [mid]);
    await db.as(member, `select drv_match_score($1, 'blue|park@teleop', -3)`, [mid]);
    const [m] = await db.as(
      member,
      `select counts, jsonb_array_length(log) taps from drv_matches where id = $1`,
      [mid],
    );
    expect(m.counts).toEqual({
      'red|tip@auto': 2,
      'blue|tip@auto': 3,
      'red|park@teleop': 1,
      'blue|park@teleop': 0,
    });
    expect(m.taps).toBe(5);
    await expect(db.as(member, `select drv_match_score($1, 'green|x', 1)`, [mid])).rejects.toThrow(
      /Unknown scoring item/,
    );

    // Pause and resume keep track of paused time; actions in the wrong state are refused.
    await db.as(member, `select drv_match_control($1, 'pause')`, [mid]);
    await expect(db.as(member, `select drv_match_control($1, 'pause')`, [mid])).rejects.toThrow(/moved on/);
    await db.admin(`update drv_matches set paused_at = now() - interval '5 seconds' where id = $1`, [mid]);
    const [resumed] = await db.as(member, `select state, paused_ms from drv_match_control($1, 'resume')`, [
      mid,
    ]);
    expect(resumed.state).toBe('running');
    expect(resumed.paused_ms).toBeGreaterThanOrEqual(4900);

    // Another team can't see or touch it.
    expect(await db.as(other, `select id from drv_matches`)).toEqual([]);
    await expect(db.as(other, `select drv_match_score($1, 'red|tip@auto', 1)`, [mid])).rejects.toThrow(
      /closed/,
    );
    await expect(db.as(other, `select drv_match_control($1, 'abort')`, [mid])).rejects.toThrow(/moved on/);

    // Saving a run closes the match for scoring.
    const [{ id: run }] = await db.as(
      member,
      `insert into drv_runs (team_id, score, match_id, breakdown, created_by) values ($1, 40, $2, '{}', $3) returning id`,
      [TEAM_A, mid, member],
    );
    await db.as(member, `update drv_matches set state = 'saved', run_id = $2 where id = $1`, [mid, run]);
    await expect(db.as(member, `select drv_match_score($1, 'red|tip@auto', 1)`, [mid])).rejects.toThrow(
      /closed/,
    );
    await expect(db.as(member, `select drv_match_control($1, 'reset')`, [mid])).rejects.toThrow(/moved on/);
    expect((await db.as(member, `select drv_now() is not null ok`))[0].ok).toBe(true);

    // 003: Start with the announcer puts the clock's start a few seconds ahead (capped at 15 s); other actions still work.
    const [{ id: m2 }] = await db.as(
      member,
      `insert into drv_matches (team_id, ruleset_id, created_by) values ($1, $2, $3) returning id`,
      [TEAM_A, rid, member],
    );
    const [lead] = await db.as(
      member,
      `select state, extract(epoch from started_at - now())::numeric(6,2) ahead from drv_match_control($1, 'start', 5680)`,
      [m2],
    );
    expect(lead.state).toBe('running');
    expect(Number(lead.ahead)).toBeCloseTo(5.68, 1);
    expect((await db.as(member, `select state from drv_match_control($1, 'pause', 0)`, [m2]))[0].state).toBe(
      'paused',
    );
    const [{ id: m3 }] = await db.as(
      member,
      `insert into drv_matches (team_id, ruleset_id, created_by) values ($1, $2, $3) returning id`,
      [TEAM_A, rid, member],
    );
    const [capped] = await db.as(
      member,
      `select extract(epoch from started_at - now())::int ahead from drv_match_control($1, 'start', 999999)`,
      [m3],
    );
    expect(capped.ahead).toBe(15);
    await expect(db.as(other, `select drv_match_control($1, 'start', 0)`, [m3])).rejects.toThrow(/moved on/);
  });
});
