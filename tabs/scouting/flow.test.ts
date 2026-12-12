import { describe, expect, it } from 'vitest';
import type { FtcMatch } from '@teamhub/sdk/ftcscout';
import {
  coverage,
  matchesBehind,
  newId,
  nextMatch,
  clockMinutes,
  clockText,
  delayMinutes,
  isoInZone,
  parseSchedule,
  scheduleFromFtc,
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
  it('reads clock times', () => {
    expect([clockMinutes('10:30AM'), clockMinutes('12:01 PM'), clockMinutes('12:15 am'), clockMinutes('1:05'), clockMinutes('13:05')]).toEqual([630, 721, 15, 785, 785]);
    expect([clockText(630), clockText(721), clockText(0)]).toEqual(['10:30 AM', '12:01 PM', '12:00 AM']);
  });
  it('reads FTC printouts with times, fields and surrogate marks', () => {
    const text = `Qualification Match Schedule
Match  Start    Field  Red 1   Red 2   Blue 1  Blue 2
Q1     9:00 AM  1      11111   22222   33333*  44444
Q2     9:07 AM  2      55555   66666   77777   25681
3 10:14 11111 33333 55555 77777
Page 1 of 3`;
    const r = parseSchedule(text);
    expect(r.matches).toEqual([
      { n: 1, red: [11111, 22222], blue: [33333, 44444], time: 9 * 60 },
      { n: 2, red: [55555, 66666], blue: [77777, 25681], time: 9 * 60 + 7 },
      { n: 3, red: [11111, 33333], blue: [55555, 77777], time: 10 * 60 + 14 },
    ]);
    expect(r.skipped).toEqual(['Match  Start    Field  Red 1   Red 2   Blue 1  Blue 2', 'Page 1 of 3']);
  });
  it('numbers lines of just four teams in order, and keeps the last copy of a repeated match', () => {
    expect(parseSchedule('1 101 102 103 104\n201 202 203 204\n1 19 18 17 16').matches).toEqual([
      { n: 1, red: [19, 18], blue: [17, 16] },
      { n: 2, red: [201, 202], blue: [203, 204] },
    ]);
  });
  it('reads Google Lens text of a photographed schedule, one cell per line', () => {
    // Real Lens output from a tilted photo: header cells jumbled, some Blue 2 numbers read a row early, and one
    // cell (Q17 Blue 1) garbled into another script.
    const text = `Southcentral League Meet 2 Qualification Schedule
Matches: 24
Teams: 19
Matches Per Team:
Blue 2
Start
Match
Field
Red 1
Red 2
Blue 1
38152
10:30AM
Qualification 1
1
29707
27970
3825
22323
10:37AM
Qualification
2
18848
20130
29659
12656
10:44 AM
Qualification 3
1
12651
26581
37454
16660
10:51 AM
Qualification 4
2
19953
20139
36460
10:58 AM
Qualification 5
1
30503
25625
27970
20129
11:05AM
Qualification 6
36460
29659
3825
26581
2
11:12AM
Qualification 7
1
12656
18848
29707
30503
11:19AM
Qualification 8
2
22323
37454
20139
25625
11:26 AM
Qualification 9
1
38152
12651
20130
19953
11:33 AM
Qualification 10
2
16660
29659
12656
20129
11:40 AM
Qualification 11
1
20139*
3825
19953
18848
11:47 AM
Qualification 12
2
16660
30503
26581
38152
11:54AM
Qualification 13
1
20130
37454
36460
27970
12:01 PM
Qualification 14
2
20129
12651
29707
22323
12:08 PM
Qualification 15
1
25625
3825
16660
20130
12:15 PM
Qualification 16
2
22323
12656
27970
19953
12:22 PM
Qualification 17
L
20139
30503
કંઠડ1
29659
12:29PM
Qualification 18
2
20129
37454
18848
38152
12:36 PM
Qualification 19
1
25625
29707
26581
36460
12:43 PM
Qualification 20
2
27970
16660
18848
12651
12:50 PM
Qualification 21
1
38152
20139
25625
12656`;
    const want = `29707 27970 3825 38152
18848 20130 29659 22323
12651 26581 37454 12656
19953 20139 36460 16660
30503 25625 27970 20129
36460 29659 3825 26581
12656 18848 29707 30503
22323 37454 20139 25625
38152 12651 20130 19953
16660 29659 12656 20129
20139 3825 19953 18848
16660 30503 26581 38152
20130 37454 36460 27970
20129 12651 29707 22323
25625 3825 16660 20130
22323 12656 27970 19953
20129 37454 18848 38152
25625 29707 26581 36460
27970 16660 18848 12651
38152 20139 25625 12656`
      .split('\n')
      .map((l) => l.split(' ').map(Number));
    const ns = [...Array(21)].map((_, i) => i + 1).filter((n) => n !== 17);
    const r = parseSchedule(text);
    // Every 7 minutes from 10:30 AM.
    const time = (n: number) => 10 * 60 + 30 + 7 * (n - 1);
    expect(r.matches).toEqual(ns.map((n, i) => ({ n, red: want[i].slice(0, 2), blue: want[i].slice(2), time: time(n) })));
    expect(r.incomplete).toEqual([{ n: 17, slots: [20139, 30503, null, 29659], time: time(17) }]);
    expect(r.skipped).toContain('Teams: 19');
  });
});

describe('FTCScout schedule copied for match notifications', () => {
  it('keeps the event clock time and offset, and finds the match on the field', () => {
    expect(isoInZone('2026-12-12T19:30:00Z', 'America/Anchorage')).toBe('2026-12-12T10:30:00-09:00');
    expect(isoInZone('2026-07-01T16:00:00Z', 'America/New_York')).toBe('2026-07-01T12:00:00-04:00');
    const m = (n: number, played: boolean, at: string | null) => ({
      id: n, matchNum: n, series: 0, tournamentLevel: 'Quals' as const, description: null, hasBeenPlayed: played,
      scheduledStartTime: at, actualStartTime: null, scores: null,
      teams: [
        { teamNumber: n * 10 + 2, alliance: 'Red' as const, station: 'Two' },
        { teamNumber: n * 10 + 1, alliance: 'Red' as const, station: 'One' },
        { teamNumber: n * 10 + 3, alliance: 'Blue' as const, station: 'One' },
        { teamNumber: n * 10 + 4, alliance: 'Blue' as const, station: 'Two' },
      ],
    });
    const r = scheduleFromFtc([m(2, false, null), m(1, true, '2026-12-12T19:30:00Z')], 'America/Anchorage');
    expect(r.schedule).toEqual([
      { n: 1, red: [11, 12], blue: [13, 14], at: '2026-12-12T10:30:00-09:00' },
      { n: 2, red: [21, 22], blue: [23, 24] },
    ]);
    expect(r.nowPlaying).toBe(2);
    expect(scheduleFromFtc([m(1, false, null)], null).nowPlaying).toBeNull();
  });
});

describe('how late the event is running', () => {
  it('compares when the match on the field was marked with its printed time', () => {
    const now = Date.parse('2026-12-12T20:00:00Z');
    const ms = [{ matchNum: 5, tournamentLevel: 'Quals' as const, scheduledStartTime: '2026-12-12T10:58:00-09:00' }];
    expect(delayMinutes(ms, 5, '2026-12-12T20:10:00Z', now)).toBe(12);
    expect(delayMinutes(ms, 5, '2026-12-11T20:10:00Z', now)).toBe(0); // yesterday
    expect(delayMinutes(ms, 6, '2026-12-12T20:10:00Z', now)).toBe(0); // no printed time
    expect(delayMinutes(ms, null, null, now)).toBe(0);
  });
});
