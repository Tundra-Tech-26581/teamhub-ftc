import { describe, expect, it } from 'vitest';
import type { FtcTeamEvent } from '@teamhub/sdk';
import { summarizeSeason } from '../../../dashboard/src/core/home/seasonSummary';

const ev = (
  code: string,
  end: string,
  stats: Partial<NonNullable<FtcTeamEvent['stats']>> | null,
  awards: FtcTeamEvent['awards'] = [],
  finished = !!stats,
): FtcTeamEvent => ({
  eventCode: code,
  event: {
    code,
    name: `Meet ${code}`,
    start: end,
    end,
    type: 'LeagueMeet',
    timezone: null,
    location: null,
    finished,
  },
  stats: stats
    ? {
        rank: null,
        rp: null,
        wins: 0,
        losses: 0,
        ties: 0,
        qualMatchesPlayed: 0,
        opr: null,
        avg: null,
        ...stats,
      }
    : null,
  awards,
});

describe('season stats card (quick access)', () => {
  it('adds up the record and matches, takes standings from the latest event and lists awards', () => {
    const s = summarizeSeason(
      [
        ev('M1', '2026-11-08', {
          rank: 6,
          wins: 3,
          losses: 2,
          qualMatchesPlayed: 5,
          opr: { totalPointsNp: 61.2 },
          avg: { totalPointsNp: 70 },
        }),
        ev(
          'M2',
          '2026-12-06',
          {
            rank: 2,
            wins: 4,
            losses: 1,
            ties: 1,
            qualMatchesPlayed: 6,
            opr: { totalPointsNp: 58.4 },
            avg: { totalPointsNp: 82.5 },
          },
          [{ type: 'Think', placement: 2 }],
        ),
        ev('M3', '2027-01-17', null),
      ],
      (a) => `${a.type} #${a.placement}`,
      new Date('2026-12-13T12:00:00'),
    );
    expect(s).toMatchObject({ played: 2, upcoming: 1, wins: 7, losses: 3, ties: 1, matches: 11 });
    // Standings: the latest event, not the best one (M1 had the better OPR, M2 is newer).
    expect(s.latest).toEqual({ event: 'Meet M2', rank: 2, opr: 58.4, avg: 82.5 });
    expect(s.awards).toEqual([{ label: 'Think #2', event: 'Meet M2' }]);
  });

  it('an event that ended without results is neither played nor upcoming', () => {
    const s = summarizeSeason([ev('OLD', '2026-10-01', null, [], true)], () => '', new Date('2026-12-13'));
    expect([s.played, s.upcoming]).toEqual([0, 0]);
  });
});
