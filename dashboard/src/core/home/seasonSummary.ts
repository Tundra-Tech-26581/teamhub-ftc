/** Season stats math for the Home card (Tundra Tech customization). No React or network here, so it's easy to test. */
import type { FtcAward, FtcTeamEvent } from '@teamhub/sdk';

export interface SeasonSummary {
  played: number;
  upcoming: number;
  wins: number;
  losses: number;
  ties: number;
  matches: number;
  bestRank: { rank: number; event: string } | null;
  bestOpr: { value: number; event: string } | null;
  bestAvg: { value: number; event: string } | null;
  awards: { label: string; event: string }[];
}

/** Adds up a team's season from its FTCScout events. Pure, for tests. */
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
    bestRank: null,
    bestOpr: null,
    bestAvg: null,
    awards: [],
  };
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
    if (st.rank != null && (!s.bestRank || st.rank < s.bestRank.rank))
      s.bestRank = { rank: st.rank, event: e.event.name };
    const opr = st.opr?.totalPointsNp;
    if (opr != null && (!s.bestOpr || opr > s.bestOpr.value)) s.bestOpr = { value: opr, event: e.event.name };
    const avg = st.avg?.totalPointsNp;
    if (avg != null && (!s.bestAvg || avg > s.bestAvg.value)) s.bestAvg = { value: avg, event: e.event.name };
    for (const a of e.awards) s.awards.push({ label: awardName(a), event: e.event.name });
  }
  return s;
}
