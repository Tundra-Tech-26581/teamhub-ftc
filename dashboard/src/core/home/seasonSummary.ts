/** Season standings math for the Home card (Tundra Tech customization). No React or network here, so it's easy to test. */
import type { FtcAward, FtcTeamEvent } from '@teamhub/sdk';

export interface SeasonSummary {
  played: number;
  upcoming: number;
  wins: number;
  losses: number;
  ties: number;
  matches: number;
  /** The most recent event with results: where the team stands now, not its best. */
  latest: { event: string; rank: number | null; opr: number | null; avg: number | null } | null;
  awards: { label: string; event: string }[];
}

/** Adds up a team's season so far from its FTCScout events. */
export function summarizeSeason(
  events: FtcTeamEvent[],
  awardName: (a: FtcAward) => string,
  now = new Date(),
): SeasonSummary {
  const s: SeasonSummary = {
    played: 0,
    upcoming: 0,
    wins: 0,
    losses: 0,
    ties: 0,
    matches: 0,
    latest: null,
    awards: [],
  };
  let latestStart = '';
  for (const e of events) {
    const st = e.stats;
    if (!st) {
      if (!e.event.finished && new Date(`${e.event.end}T23:59:59`) >= now) s.upcoming++;
      continue;
    }
    s.played++;
    s.wins += st.wins;
    s.losses += st.losses;
    s.ties += st.ties;
    s.matches += st.qualMatchesPlayed;
    if (e.event.start >= latestStart) {
      latestStart = e.event.start;
      s.latest = {
        event: e.event.name,
        rank: st.rank,
        opr: st.opr?.totalPointsNp ?? null,
        avg: st.avg?.totalPointsNp ?? null,
      };
    }
    for (const a of e.awards) s.awards.push({ label: awardName(a), event: e.event.name });
  }
  return s;
}
