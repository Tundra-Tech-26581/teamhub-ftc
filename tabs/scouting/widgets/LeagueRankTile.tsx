import { useQuery } from '@tanstack/react-query';
import { StatTile } from '@teamhub/ui';
import { ordinal, useSupabase } from '@teamhub/sdk';

/**
 * League rank tile for Home's Season standings card (Tundra Tech customization, slot `core.home.league-rank`): from
 * Scouting's league sync (FIRST's published rankings, or the scoreboard rank typed in today).
 */
export default function LeagueRankTile({ teamNumber }: { teamNumber: number }) {
  const sb = useSupabase();
  const q = useQuery({
    queryKey: ['scouting', 'league-rank', teamNumber],
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await sb.rpc('sct_league_rank', { p_team: teamNumber });
      if (error) return null;
      return (
        ((data ?? []) as { rank: number; source: 'scoreboard' | 'first'; league: string | null }[])[0] ?? null
      );
    },
  });
  const r = q.data;
  return (
    <StatTile
      label="League rank"
      value={r ? ordinal(r.rank) : '–'}
      hint={
        r
          ? r.source === 'scoreboard'
            ? "From today's scoreboard"
            : `${r.league ?? 'League'} · from FIRST`
          : 'Not published yet'
      }
    />
  );
}
