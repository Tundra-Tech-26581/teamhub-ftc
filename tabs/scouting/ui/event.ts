/**
 * Everything about the event being scouted, kept live: FTCScout event (rankings, schedule, results, awards) polled
 * every 60 s while it's happening and the page is visible, merged with manually-entered events and season summaries.
 */
import { useQuery } from '@tanstack/react-query';
import { seasonYear } from '@teamhub/config-schema/util';
import { getEvent, getTeamsSummary, runtime, usePageVisible, useRows, useSeason, type FtcEventDetail, type FtcMatch, type FtcStats, type TeamSeasonSummary } from '@teamhub/sdk';
import { toDateInput } from '@teamhub/ui';

export interface ManualEvent {
  season: string;
  code: string;
  name: string;
  start_date: string | null;
  teams: number[];
  /** Typed or pasted in at the event when FTCScout has no schedule yet. */
  schedule: ManualMatch[];
  now_playing: number | null;
  /** When now_playing last changed (how late the event is running). */
  now_playing_at?: string | null;
}

export interface ManualMatch {
  n: number;
  red: number[];
  blue: number[];
  /** Printed start time with the event's UTC offset ("2026-12-12T10:30:00-09:00"); used for match notifications. */
  at?: string;
}

/** A typed-in schedule in FTCScout's shape, so station mode and coverage work the same either way. */
export function manualMatches(schedule: ManualMatch[], nowPlaying: number | null): FtcMatch[] {
  return [...schedule]
    .sort((a, b) => a.n - b.n)
    .map((m) => ({
      id: m.n,
      matchNum: m.n,
      series: 0,
      tournamentLevel: 'Quals' as const,
      description: null,
      hasBeenPlayed: nowPlaying != null && m.n < nowPlaying,
      scheduledStartTime: m.at ?? null,
      actualStartTime: null,
      scores: null,
      teams: [
        ...m.red.slice(0, 2).map((teamNumber, i) => ({ teamNumber, alliance: 'Red' as const, station: i ? 'Two' : 'One' })),
        ...m.blue.slice(0, 2).map((teamNumber, i) => ({ teamNumber, alliance: 'Blue' as const, station: i ? 'Two' : 'One' })),
      ],
    }));
}

export interface EventTeam {
  number: number;
  name: string | null;
  city: string | null;
  stats: FtcStats | null;
  season: TeamSeasonSummary['quick'];
}

export function useManualEvents() {
  const season = useSeason();
  return useRows<ManualEvent>(['scouting', 'manual-events', season], (sb) => sb.from('sct_events').select('*').eq('season', season).order('start_date', { ascending: false }));
}

export function isLiveDay(e: Pick<FtcEventDetail, 'start' | 'end' | 'ongoing'> | null | undefined): boolean {
  if (!e) return false;
  const today = toDateInput(new Date());
  return !!e.ongoing || (e.start <= today && today <= e.end);
}

export function useEventContext(code: string | null) {
  const label = useSeason();
  const season = seasonYear(label);
  const visible = usePageVisible();
  const manual = useManualEvents();
  const man = manual.data?.find((e) => e.code.toUpperCase() === code?.toUpperCase()) ?? null;
  const ftc = useQuery({
    queryKey: ['ftcscout', 'event', season, code],
    enabled: !!code,
    retry: false,
    staleTime: 30_000,
    queryFn: () => getEvent(season, code!),
    // Live during the event while the page is visible; otherwise refresh occasionally.
    refetchInterval: (q) => (visible ? (isLiveDay(q.state.data as FtcEventDetail | null) ? 60_000 : 10 * 60_000) : false),
    refetchIntervalInBackground: false,
  });
  // FTCScout's schedule once it has one; until then, the one typed in at the event.
  const ftcHasSchedule = (ftc.data?.matches ?? []).some((m) => m.tournamentLevel === 'Quals');
  const matches = ftcHasSchedule ? ftc.data!.matches : manualMatches(man?.schedule ?? [], man?.now_playing ?? null);
  const scheduleTeams = (man?.schedule ?? []).flatMap((m) => [...m.red, ...m.blue]);
  const numbers = [...new Set([...(ftc.data?.teams.map((t) => t.teamNumber) ?? []), ...(man?.teams ?? []), ...(ftcHasSchedule ? [] : scheduleTeams)])].sort((a, b) => a - b);
  const summaries = useQuery({
    queryKey: ['ftcscout', 'summaries', season, numbers.join(',')],
    enabled: numbers.length > 0,
    staleTime: 30 * 60_000,
    retry: false,
    queryFn: () => getTeamsSummary(numbers, season),
  });
  const teams: EventTeam[] = numbers.map((n) => {
    const t = ftc.data?.teams.find((x) => x.teamNumber === n);
    const s = summaries.data?.get(n);
    return { number: n, name: t?.team.name ?? s?.name ?? null, city: s?.city ?? null, stats: t?.stats ?? null, season: s?.quick ?? null };
  });
  const ours = runtime().config.teams.map((t) => t.number).filter((n): n is number => !!n && numbers.includes(n));
  return {
    code,
    season,
    name: ftc.data?.name ?? man?.name ?? code ?? '',
    event: ftc.data ?? null,
    manual: man,
    source: ftc.data ? (man ? 'both' : 'ftcscout') : man ? 'manual' : 'none',
    teams,
    matches,
    scheduleSource: (ftcHasSchedule ? 'ftcscout' : man?.schedule?.length ? 'manual' : 'none') as 'ftcscout' | 'manual' | 'none',
    awards: ftc.data?.awards ?? [],
    ours,
    live: isLiveDay(ftc.data) && visible,
    updatedAt: ftc.dataUpdatedAt,
    loading: ftc.isLoading || manual.isLoading,
    ftcError: ftc.error,
    refresh: () => ftc.refetch(),
  };
}
export type EventContext = ReturnType<typeof useEventContext>;
