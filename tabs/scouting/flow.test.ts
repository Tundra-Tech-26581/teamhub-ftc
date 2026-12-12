import { describe, expect, it } from 'vitest';
import type { FtcMatch } from '@teamhub/sdk/ftcscout';
import {
  coverage,
  matchesBehind,
  newId,
  nextMatch,
  parseSchedule,
  scoutableMatches,
  slotKey,
  stationsOf,
  teamAt,
  uploadOutcome,
} from './flow';

const m = (
  n: number,
  teams: [number, number, number, number],
  played = false,
  level: FtcMatch['tournamentLevel'] = 'Quals',
): FtcMatch =>
  ({
    id: n,
    matchNum: n,
    series: 0,
    tournamentLevel: level,
    description: '',
    hasBeenPlayed: played,
    teams: [
      // Deliberately out of order: stations come from the data, not the list order.
      { teamNumber: teams[1], alliance: 'Red', station: 'Two' },
      { teamNumber: teams[0], alliance: 'Red', station: 'One' },
      { teamNumber: teams[3], alliance: 'Blue', station: 'Two' },
      { teamNumber: teams[2], alliance: 'Blue', station: 'One' },
    ],
  }) as unknown as FtcMatch;
const label = (x: FtcMatch) => `Q${x.matchNum}`;

describe('scouting stations', () => {
  it('orders teams Red 1, Red 2, Blue 1, Blue 2 from the station names', () => {
    expect(stationsOf(m(1, [11, 12, 13, 14])).map((s) => `${s.station}:${s.team.teamNumber}`)).toEqual([
      'Red 1:11',
      'Red 2:12',
      'Blue 1:13',
      'Blue 2:14',
    ]);
    expect(teamAt(m(1, [11, 12, 13, 14]), 'Blue 2')).toBe(14);
    expect(teamAt(undefined, 'Red 1')).toBeNull();
    expect(teamAt(m(1, [11, 12, 13, 14]), null)).toBeNull();
  });
});

describe('moving through the schedule', () => {
  const list = scoutableMatches([
    m(3, [1, 2, 3, 4]),
    m(1, [1, 2, 3, 4], true),
    m(2, [1, 2, 3, 4], true),
    m(4, [1, 2, 3, 4]),
  ]);
  it('goes to the next match in schedule order', () => {
    expect(list.map(label)).toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
    expect(nextMatch(list, 'Q2', label)?.matchNum).toBe(3);
    expect(nextMatch(list, 'Q4', label)).toBeNull();
  });
  it('counts how far behind the field a scout is', () => {
    expect(matchesBehind(list, 'Q1', label)).toBe(1); // Q2 also played; Q3 is next on the field
    expect(matchesBehind(list, 'Q3', label)).toBe(0);
    expect(matchesBehind(list, 'Q4', label)).toBe(0);
  });
});

describe('coverage', () => {
  it('marks every robot slot scouted, waiting, missing, upcoming or ours', () => {
    const matches = [m(1, [11, 12, 13, 99], true), m(2, [11, 12, 13, 14])];
    const cov = coverage(matches, label, new Set([slotKey('q1', 11)]), new Set([slotKey('Q1', 12)]), [99]);
    expect(cov.rows[0].cells.map((c) => c.state)).toEqual(['done', 'waiting', 'missing', 'ours']);
    expect(cov.rows[1].cells.every((c) => c.state === 'upcoming')).toBe(true);
    expect({ done: cov.done, missing: cov.missing, played: cov.played }).toEqual({
      done: 2,
      missing: 1,
      played: 3,
    });
  });
});

describe('offline queue uploads', () => {
  it('treats a duplicate as already uploaded, permission problems as needing the scout, the rest as retry', () => {
    expect(uploadOutcome(null)).toBe('uploaded');
    expect(uploadOutcome({ code: '23505' })).toBe('uploaded');
    expect(uploadOutcome({ code: '42501' })).toBe('needs-attention');
    expect(uploadOutcome({ code: '', message: 'TypeError: Failed to fetch' })).toBe('retry');
  });
  it('makes valid UUIDs', () => {
    expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('reading a pasted match schedule', () => {
  it('reads FTC printouts with times, fields and surrogate marks', () => {
    const text = `Qualification Match Schedule
Match  Start    Field  Red 1   Red 2   Blue 1  Blue 2
Q1     9:00 AM  1      11111   22222   33333*  44444
Q2     9:07 AM  2      55555   66666   77777   25681
3 10:14 11111 33333 55555 77777
Page 1 of 3`;
    const r = parseSchedule(text);
    expect(r.matches).toEqual([
      { n: 1, red: [11111, 22222], blue: [33333, 44444] },
      { n: 2, red: [55555, 66666], blue: [77777, 25681] },
      { n: 3, red: [11111, 33333], blue: [55555, 77777] },
    ]);
    expect(r.skipped).toEqual(['Match  Start    Field  Red 1   Red 2   Blue 1  Blue 2', 'Page 1 of 3']);
  });
  it('numbers lines of just four teams in order, and keeps the last copy of a repeated match', () => {
    expect(parseSchedule('1 101 102 103 104\n201 202 203 204\n1 19 18 17 16').matches).toEqual([
      { n: 1, red: [19, 18], blue: [17, 16] },
      { n: 2, red: [201, 202], blue: [203, 204] },
    ]);
  });
});
