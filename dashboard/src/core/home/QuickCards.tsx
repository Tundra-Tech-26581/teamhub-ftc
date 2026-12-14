/**
 * Quick access Home cards (Tundra Tech customization, CUSTOMIZATIONS.md): Favorites, Recently used and Season stats.
 * Each person sets theirs up from the card's own settings button; it's saved with their Home layout (home_prefs).
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BarChart3, History, Settings2, Star, Trophy } from 'lucide-react';
import { seasonYear } from '@teamhub/config-schema/util';
import {
  Button,
  Card,
  CardHeader,
  Checkbox,
  Dialog,
  Field,
  IconButton,
  RelativeTime,
  Select,
  StatTile,
  Switch,
  cn,
} from '@teamhub/ui';
import {
  awardLabel,
  getQuickStats,
  getStateRank,
  isModuleEnabled,
  ordinal,
  runtime,
  useFtcTeam,
  useFtcTeamEvents,
  useMe,
  useSeason,
  useSupabase,
  useViewableTeams,
} from '@teamhub/sdk';
import { summarizeSeason } from './seasonSummary';
import {
  clearRecent,
  favoritesOf,
  quickOf,
  quickPages,
  useRecent,
  useSaveHomePrefs,
  type QuickPage,
} from './quick';

// ── Favorites ───────────────────────────────────────────────────────────────

export function FavoritesCard() {
  const me = useMe();
  const [editing, setEditing] = useState(false);
  const pages = new Map(quickPages(me).map((p) => [p.id, p]));
  const favs = favoritesOf(me)
    .map((id) => pages.get(id))
    .filter((p): p is QuickPage => !!p);
  return (
    <Card>
      <CardHeader
        icon={<Star className="size-4" />}
        title="Favorites"
        action={
          <IconButton label="Choose favorites" size="sm" onClick={() => setEditing(true)}>
            <Settings2 className="size-4" />
          </IconButton>
        }
      />
      <div className="px-3 pb-3">
        {favs.length ? (
          // Columns follow the card's width (a narrow Home column or a wide phone card), not the window.
          <div className="@container">
            <div className="grid grid-cols-3 gap-2 @md:grid-cols-4">
              {favs.map((p) => (
                <FavoriteTile key={p.id} p={p} />
              ))}
            </div>
          </div>
        ) : (
          <div className="px-1 pb-1">
            <p className="text-[13px] text-muted">
              Pin the tabs you use most. Hover a tab in the side menu and click its star, or pick them here.
            </p>
            <Button
              size="sm"
              className="mt-2"
              icon={<Star className="size-4" />}
              onClick={() => setEditing(true)}
            >
              Choose favorites
            </Button>
          </div>
        )}
      </div>
      {editing && <FavoritesDialog onClose={() => setEditing(false)} />}
    </Card>
  );
}

function FavoriteTile({ p }: { p: QuickPage }) {
  const count = p.useBadge?.();
  const Icon = p.icon;
  return (
    <Link
      to={p.href}
      className="group relative flex min-w-0 flex-col items-center gap-1.5 rounded-lg border border-border bg-surface px-1.5 pb-2 pt-2.5 text-center transition-colors hover:border-accent/40 hover:bg-accent-soft"
    >
      <span className="grid size-9 place-items-center rounded-lg bg-accent-soft text-accent transition-colors group-hover:bg-surface">
        <Icon className="size-[18px]" />
      </span>
      <span className="line-clamp-2 text-[12.5px] font-medium leading-tight">{p.name}</span>
      {!!count && (
        <span className="tabular absolute right-1.5 top-1.5 rounded-full bg-accent px-1.5 text-[10.5px] font-semibold leading-[18px] text-accent-fg">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}

function FavoritesDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const save = useSaveHomePrefs();
  const pages = quickPages(me);
  const [list, setList] = useState(() => favoritesOf(me).filter((id) => pages.some((p) => p.id === id)));
  const [sidebar, setSidebar] = useState(quickOf(me).sidebar !== false);
  const byId = new Map(pages.map((p) => [p.id, p]));
  const move = (i: number, d: number) => {
    const n = [...list];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    setList(n);
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Your favorites"
      description="Only you see these. They show on this card and, if you like, at the top of the side menu."
      footer={
        <Button
          variant="primary"
          onClick={() => {
            void save((p) => ({ ...p, favorites: list, quick: { ...p.quick, sidebar } }));
            onClose();
          }}
        >
          Save
        </Button>
      }
    >
      <div className="space-y-4">
        {list.length > 0 && (
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold uppercase tracking-wide text-muted">
              In this order
            </p>
            <ul className="divide-y divide-border rounded-md border border-border">
              {list.map((id, i) => {
                const p = byId.get(id)!;
                const Icon = p.icon;
                return (
                  <li key={id} className="flex items-center gap-2 px-3 py-1.5 text-[13.5px]">
                    <Icon className="size-4 text-muted" />
                    <span className="flex-1">{p.name}</span>
                    <IconButton label="Move up" size="sm" disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp className="size-4" />
                    </IconButton>
                    <IconButton
                      label="Move down"
                      size="sm"
                      disabled={i === list.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown className="size-4" />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <div>
          <p className="mb-1.5 text-[12.5px] font-semibold uppercase tracking-wide text-muted">
            Pick your favorites
          </p>
          <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {pages.map((p) => (
              <Checkbox
                key={p.id}
                checked={list.includes(p.id)}
                onChange={(on) => setList(on ? [...list, p.id] : list.filter((x) => x !== p.id))}
                label={p.name}
              />
            ))}
          </div>
        </div>
        <Switch checked={sidebar} onChange={setSidebar} label="Show favorites at the top of the side menu" />
      </div>
    </Dialog>
  );
}

// ── Recently used ───────────────────────────────────────────────────────────

export function RecentCard() {
  const me = useMe();
  const visits = useRecent(me.id);
  const prefs = quickOf(me);
  const [editing, setEditing] = useState(false);
  const pages = new Map(quickPages(me).map((p) => [p.id, p]));
  const favs = new Set(prefs.recentSkipFavorites === false ? [] : favoritesOf(me));
  const shown = visits.filter((v) => pages.has(v.id) && !favs.has(v.id)).slice(0, prefs.recentCount ?? 6);
  return (
    <Card>
      <CardHeader
        icon={<History className="size-4" />}
        title="Recently used"
        subtitle="On this device"
        action={
          <IconButton label="Recently used settings" size="sm" onClick={() => setEditing(true)}>
            <Settings2 className="size-4" />
          </IconButton>
        }
      />
      {shown.length ? (
        <ul className="px-1 pb-2">
          {shown.map((v) => {
            const p = pages.get(v.id)!;
            const Icon = p.icon;
            return (
              <li key={v.id}>
                <Link
                  to={p.href}
                  className="flex items-center gap-2.5 rounded-md px-3 py-1.5 text-[13.5px] hover:bg-bg-subtle"
                >
                  <Icon className="size-4 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <RelativeTime
                    date={new Date(v.at).toISOString()}
                    className="shrink-0 text-[11.5px] text-faint"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 pb-4 text-[13px] text-muted">
          {visits.length
            ? 'Everything you opened lately is already in your favorites.'
            : 'Tabs you open on this device show up here.'}
        </p>
      )}
      {editing && <RecentDialog onClose={() => setEditing(false)} />}
    </Card>
  );
}

function RecentDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const save = useSaveHomePrefs();
  const prefs = quickOf(me);
  const [count, setCount] = useState(prefs.recentCount ?? 6);
  const [skip, setSkip] = useState(prefs.recentSkipFavorites !== false);
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Recently used"
      description="The list is kept on this device only (each phone, tablet or laptop has its own), and nobody else sees it."
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              clearRecent(me.id);
              onClose();
            }}
          >
            Clear the list
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              void save((p) => ({
                ...p,
                quick: { ...p.quick, recentCount: count, recentSkipFavorites: skip },
              }));
              onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="How many to show">
          {(id) => (
            <Select id={id} value={count} onChange={(e) => setCount(Number(e.target.value))} className="w-32">
              {[3, 4, 5, 6, 8, 10, 12].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Checkbox
          checked={skip}
          onChange={setSkip}
          label="Leave out my favorites (they're already on Home)"
        />
      </div>
    </Dialog>
  );
}

// ── Season standings ────────────────────────────────────────────────────────

/** Everything the card can show; people pick which, and in what order. All "where we stand now", not personal bests. */
export const STATS: { id: string; label: string }[] = [
  { id: 'league', label: 'League rank' },
  { id: 'state', label: 'State rank' },
  { id: 'world', label: 'World rank' },
  { id: 'record', label: 'Win-loss record' },
  { id: 'opr', label: 'Season OPR' },
  { id: 'latest', label: 'Rank at the latest event' },
  { id: 'avg', label: 'Average score at the latest event' },
  { id: 'events', label: 'Events played' },
  { id: 'matches', label: 'Qualification matches played' },
  { id: 'awards', label: 'Awards' },
];
export const STATS_DEFAULT = ['league', 'state', 'world', 'record', 'opr', 'latest', 'awards'];

interface LeagueRank {
  rank: number;
  source: 'scoreboard' | 'first';
  region: string | null;
  league: string | null;
}

/**
 * League rank from Scouting's league sync (FIRST's published rankings, or the scoreboard rank typed in today), when the
 * Scouting tab is on and FIRST's API is connected there. Null otherwise.
 */
function useLeagueRank(team: number | null | undefined) {
  const sb = useSupabase();
  return useQuery({
    queryKey: ['scouting', 'league-rank', team],
    enabled: !!team && isModuleEnabled('scouting'),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await sb.rpc('sct_league_rank', { p_team: team });
      if (error) return null;
      return ((data ?? []) as LeagueRank[])[0] ?? null;
    },
  });
}

/** FTCScout's region code for a team, e.g. "USAK" (from the league sync, or the team's state on FTCScout). */
function regionOf(
  league: LeagueRank | null | undefined,
  team: { location: { state: string | null; country: string | null } | null } | null | undefined,
) {
  if (league?.region) return league.region;
  const loc = team?.location;
  if (loc?.state && /^(USA?|United States)$/i.test(loc.country ?? '')) return `US${loc.state}`;
  return null;
}

export function SeasonStatsCard({ teamId }: { teamId: string | null }) {
  const me = useMe();
  const prefs = quickOf(me);
  const label = useSeason();
  const season = seasonYear(label);
  const [editing, setEditing] = useState(false);
  const teams = runtime().config.teams.filter((t) => t.number);
  const mine = useViewableTeams();
  const team =
    teams.find((t) => t.id === prefs.statsTeam) ??
    teams.find((t) => t.id === teamId) ??
    teams.find((t) => mine.some((m) => m.id === t.id)) ??
    teams[0];
  const events = useFtcTeamEvents(team?.number, season);
  const world = useQuery({
    queryKey: ['ftcscout', 'quick-stats', team?.number, season],
    enabled: !!team?.number,
    staleTime: 30 * 60_000,
    queryFn: () => getQuickStats(team!.number!, season),
  });
  const show = (prefs.stats?.length ? prefs.stats : STATS_DEFAULT).filter((id) =>
    STATS.some((x) => x.id === id),
  );
  const ftcTeam = useFtcTeam(team?.number);
  const league = useLeagueRank(show.includes('league') || show.includes('state') ? team?.number : null);
  const region = regionOf(league.data, ftcTeam.data);
  const state = useQuery({
    queryKey: ['ftcscout', 'state-rank', team?.number, season, region],
    enabled: !!team?.number && !!region && show.includes('state'),
    staleTime: 30 * 60_000,
    retry: false,
    queryFn: () => getStateRank(team!.number!, season, region!).catch(() => null),
  });
  if (!team) return null;
  const s = events.data ? summarizeSeason(events.data, awardLabel) : null;
  const tiles = show.filter((id) => id !== 'awards');
  const stateName = region?.replace(/^US/, '') ?? null;
  const tile = (id: string) => {
    if (!s) return null;
    switch (id) {
      case 'league':
        return (
          <StatTile
            key={id}
            label="League rank"
            value={league.data ? ordinal(league.data.rank) : '–'}
            hint={
              league.data
                ? league.data.source === 'scoreboard'
                  ? "From today's scoreboard"
                  : `${league.data.league ?? 'League'} · from FIRST`
                : isModuleEnabled('scouting')
                  ? 'Not published yet'
                  : 'Needs the Scouting tab'
            }
          />
        );
      case 'state':
        return (
          <StatTile
            key={id}
            label="State rank"
            value={state.data ? `#${state.data}` : '–'}
            hint={state.data ? `By OPR in ${stateName}` : region ? 'Not ranked yet' : 'Location unknown'}
          />
        );
      case 'world': {
        const tot = world.data?.tot;
        return (
          <StatTile
            key={id}
            label="World rank"
            value={tot ? `#${tot.rank.toLocaleString()}` : '–'}
            hint={
              tot && world.data?.count
                ? `By OPR, of ${world.data.count.toLocaleString()} teams`
                : 'Not ranked yet'
            }
          />
        );
      }
      case 'record':
        return (
          <StatTile
            key={id}
            label="Record"
            value={s.played ? `${s.wins}-${s.losses}${s.ties ? `-${s.ties}` : ''}` : '–'}
            hint={s.played ? `${pct(s.wins, s.wins + s.losses + s.ties)} won this season` : 'No matches yet'}
          />
        );
      case 'opr': {
        const tot = world.data?.tot;
        const v = tot?.value ?? s.latest?.opr ?? null;
        return (
          <StatTile
            key={id}
            label="Season OPR"
            value={v != null ? v.toFixed(1) : '–'}
            hint="Points per match, no penalties"
          />
        );
      }
      case 'latest':
        return (
          <StatTile
            key={id}
            label="Latest event"
            value={s.latest?.rank != null ? ordinal(s.latest.rank) : '–'}
            hint={s.latest?.event ?? 'No results yet'}
          />
        );
      case 'avg':
        return (
          <StatTile
            key={id}
            label="Latest average"
            value={s.latest?.avg != null ? s.latest.avg.toFixed(1) : '–'}
            hint={s.latest?.event ?? 'No results yet'}
          />
        );
      case 'events':
        return (
          <StatTile
            key={id}
            label="Events"
            value={s.played}
            hint={s.upcoming ? `${s.upcoming} coming up` : 'played'}
          />
        );
      case 'matches':
        return <StatTile key={id} label="Qual matches" value={s.matches} hint="played" />;
      default:
        return null;
    }
  };
  const hasEvents = runtime().modules.some((m) => m.manifest.id === 'events');
  return (
    <Card>
      <CardHeader
        icon={<BarChart3 className="size-4" />}
        title="Season standings"
        subtitle={`${teams.length > 1 ? `${team.name} #${team.number} · ` : ''}${label}`}
        action={
          <IconButton label="Season standings settings" size="sm" onClick={() => setEditing(true)}>
            <Settings2 className="size-4" />
          </IconButton>
        }
      />
      <div className="space-y-3 px-4 pb-4">
        {events.isLoading ? (
          <div className="grid grid-cols-2 gap-2">
            {tiles.slice(0, 4).map((id) => (
              <div
                key={id}
                className="h-[74px] animate-pulse rounded-lg bg-bg-subtle motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : events.isError ? (
          <p className="text-[13px] text-muted">
            FTCScout didn't answer. Standings show again once it's reachable.
          </p>
        ) : (
          <>
            {tiles.length > 0 && (
              <div className="grid grid-cols-2 gap-2 [&>div]:shadow-none">{tiles.map(tile)}</div>
            )}
            {show.includes('awards') && s && (
              <div>
                <p className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <Trophy className="size-3.5" /> Awards
                </p>
                {s.awards.length ? (
                  <ul className="space-y-0.5 text-[13px]">
                    {s.awards.map((a, i) => (
                      <li key={i}>
                        <span className="font-medium">{a.label}</span>{' '}
                        <span className="text-muted">· {a.event}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-muted">None yet this season.</p>
                )}
              </div>
            )}
            {s && !s.played && (
              <p className="text-[12.5px] text-muted">
                No results yet
                {s.upcoming ? `; ${s.upcoming} event${s.upcoming > 1 ? 's' : ''} coming up` : ''}. Standings
                fill in as each event's results are published.
              </p>
            )}
          </>
        )}
        {hasEvents && (
          <Link to="/events" className="inline-block text-[12.5px] font-medium text-accent hover:underline">
            All events and results
          </Link>
        )}
      </div>
      {editing && <StatsDialog onClose={() => setEditing(false)} />}
    </Card>
  );
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');

function StatsDialog({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const save = useSaveHomePrefs();
  const prefs = quickOf(me);
  const teams = runtime().config.teams.filter((t) => t.number);
  const [team, setTeam] = useState<string>(prefs.statsTeam ?? '');
  const [list, setList] = useState<string[]>(() => {
    const on = (prefs.stats?.length ? prefs.stats : STATS_DEFAULT).filter((id) =>
      STATS.some((x) => x.id === id),
    );
    return [...on, ...STATS.map((x) => x.id).filter((id) => !on.includes(id))];
  });
  const [on, setOn] = useState<Set<string>>(() => new Set(prefs.stats?.length ? prefs.stats : STATS_DEFAULT));
  const move = (i: number, d: number) => {
    const n = [...list];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    setList(n);
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Season standings"
      description="Ranks and results come from FTCScout (league rank from FIRST, through Scouting). These choices only change your own Home."
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              void save((p) => ({ ...p, quick: { ...p.quick, stats: undefined, statsTeam: undefined } }));
              onClose();
            }}
          >
            Reset
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              void save((p) => ({
                ...p,
                quick: { ...p.quick, statsTeam: team || null, stats: list.filter((id) => on.has(id)) },
              }));
              onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {teams.length > 1 && (
          <Field label="Team">
            {(id) => (
              <Select id={id} value={team} onChange={(e) => setTeam(e.target.value)}>
                <option value="">The team picked at the top of the menu</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} #{t.number}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <div>
          <p className="mb-1.5 text-[13px] font-medium">Show</p>
          <ul className="divide-y divide-border rounded-md border border-border">
            {list.map((id, i) => (
              <li key={id} className={cn('flex items-center gap-2 px-3 py-1.5', !on.has(id) && 'opacity-60')}>
                <Checkbox
                  checked={on.has(id)}
                  onChange={(v) => {
                    const n = new Set(on);
                    if (v) n.add(id);
                    else n.delete(id);
                    setOn(n);
                  }}
                  label={STATS.find((x) => x.id === id)!.label}
                />
                <span className="flex-1" />
                <IconButton label="Move up" size="sm" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton
                  label="Move down"
                  size="sm"
                  disabled={i === list.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="size-4" />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  );
}
