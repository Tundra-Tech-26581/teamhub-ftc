/**
 * Our teams' ranks in the order the event scoreboard cares about: league rank first (what FTC shows at league meets),
 * then the rank at this event, then state and world (FTCScout's season OPR ranks).
 * League rank: typed in from the scoreboard today, else FIRST's published league rankings (synced on the server).
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { Button, Dialog, IconButton, Input, cn, toast } from '@teamhub/ui';
import { friendlyError, gql, ordinal, useCan, useMe, useSupabase } from '@teamhub/sdk';
import type { EventContext } from './event';

interface LeagueStatus {
  connected: boolean;
  synced_at: string | null;
  error: string | null;
  leagues: { team: number; region: string; league: string; ranked: number }[];
  waiting: number;
}

export interface LeagueRank {
  rank: number;
  source: 'scoreboard' | 'first';
  at: string;
  region: string | null;
  league: string | null;
}

export function useLeagueRank(team: number) {
  const sb = useSupabase();
  return useQuery({
    queryKey: ['scouting', 'league-rank', team],
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    queryFn: async () => (((await sb.rpc('sct_league_rank', { p_team: team })).data ?? []) as LeagueRank[])[0] ?? null,
  });
}

/**
 * The team's season OPR rank among teams in its region (state), from FTCScout, if FTCScout's API offers a region filter
 * for quick stats and knows this region. Otherwise null (and the state rank isn't shown).
 */
async function stateOprRank(team: number, season: number, region: string): Promise<number | null> {
  const t = await gql<{ __type: { fields: { name: string; args: { name: string; type: { name: string | null; ofType: { name: string | null } | null } }[] }[] } | null }>(
    `{ __type(name: "Team") { fields { name args { name type { name ofType { name } } } } } }`,
  );
  const arg = t.__type?.fields.find((f) => f.name === 'quickStats')?.args.find((a) => a.name === 'region');
  const enumName = arg?.type.name ?? arg?.type.ofType?.name;
  if (!enumName) return null;
  const e = await gql<{ __type: { enumValues: { name: string }[] | null } | null }>(`query($n: String!) { __type(name: $n) { enumValues { name } } }`, { n: enumName });
  const value = e.__type?.enumValues?.find((v) => v.name.toUpperCase() === region.toUpperCase())?.name;
  if (!value) return null;
  const d = await gql<{ teamByNumber: { quickStats: { tot: { rank: number } | null } | null } | null }>(
    `query($n: Int!, $s: Int!) { teamByNumber(number: $n) { quickStats(season: $s, region: ${value}) { tot { rank } } } }`,
    { n: team, s: season },
  );
  return d.teamByNumber?.quickStats?.tot?.rank ?? null;
}

export function useStateRank(team: number, season: number, region: string | null | undefined) {
  return useQuery({
    queryKey: ['ftcscout', 'state-rank', team, season, region],
    enabled: !!region,
    staleTime: 30 * 60_000,
    retry: false,
    queryFn: () => stateOprRank(team, season, region!).catch(() => null),
  });
}

/** "League 4th · Event 2nd · State #12 · World #1,234" with a pencil to type the scoreboard's league rank. */
export function RankLine({ team, ctx, className }: { team: number; ctx: EventContext; className?: string }) {
  const league = useLeagueRank(team);
  const state = useStateRank(team, ctx.season, league.data?.region);
  const canScout = useCan('scouting.scout');
  const [typing, setTyping] = useState(false);
  const t = ctx.teams.find((x) => x.number === team);
  const parts: { label: string; value: string; title?: string; main?: boolean }[] = [];
  if (league.data)
    parts.push({
      label: 'League',
      value: ordinal(league.data.rank),
      title: league.data.source === 'scoreboard' ? 'Typed in from the scoreboard today' : 'From FIRST’s published league rankings',
      main: true,
    });
  if (t?.stats?.rank) parts.push({ label: 'Event', value: ordinal(t.stats.rank) });
  if (state.data) parts.push({ label: 'State', value: `#${state.data}`, title: 'Season OPR rank among teams in the region (FTCScout)' });
  if (t?.season?.tot) parts.push({ label: 'World', value: `#${t.season.tot.rank.toLocaleString()}`, title: 'Season OPR rank among all teams (FTCScout)' });
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted', className)}>
      {parts.length ? (
        parts.map((p, i) => (
          <span key={p.label} title={p.title} className="whitespace-nowrap">
            {i > 0 && <span className="mr-2 text-faint">·</span>}
            {p.label}{' '}
            <b className={cn('tabular', p.main ? 'text-[14px] text-fg' : 'font-medium text-fg')}>{p.value}</b>
            {p.main && league.data?.source === 'scoreboard' && <span className="ml-1 text-[11px] text-faint">(scoreboard)</span>}
          </span>
        ))
      ) : (
        <span>No ranks yet</span>
      )}
      {canScout && (
        <IconButton label={`Type ${team}'s league rank from the scoreboard`} size="sm" onClick={() => setTyping(true)}>
          <Pencil className="size-3.5" />
        </IconButton>
      )}
      {typing && <TypeLeagueRank team={team} ctx={ctx} current={league.data?.rank ?? null} onClose={() => setTyping(false)} />}
    </span>
  );
}

function TypeLeagueRank({ team, ctx, current, onClose }: { team: number; ctx: EventContext; current: number | null; onClose: () => void }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const [v, setV] = useState(current ? String(current) : '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await sb.rpc('sct_type_league_rank', { p_team: team, p_rank: Number(v), p_event: ctx.code });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(`${team} is ${ordinal(Number(v))} in the league. The team gets a notification.`);
    qc.invalidateQueries({ queryKey: ['scouting', 'league-rank', team] });
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${team}'s league rank`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!(Number(v) >= 1 && Number(v) <= 999)} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-[13.5px]">
        <p>Type the league rank shown on the event scoreboard. Everyone on {team} gets a notification, and it’s used until tomorrow (then FIRST’s published ranking takes over again).</p>
        <Input
          autoFocus
          inputMode="numeric"
          aria-label="League rank"
          value={v}
          onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 3))}
          onKeyDown={(e) => e.key === 'Enter' && Number(v) >= 1 && save()}
          className="w-24 text-center text-[18px] font-semibold"
        />
      </div>
    </Dialog>
  );
}

/** Admins: connect FIRST's FTC Events API so league rankings sync automatically. */
export function LeagueApiSetup() {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['scouting', 'ftc-api'],
    refetchInterval: (q) => ((q.state.data as { waiting?: number } | null)?.waiting ? 15_000 : false),
    queryFn: async () => {
      const r = await sb.rpc('sct_league_status');
      if (!r.error) return r.data as LeagueStatus | null;
      // Before database update 009: the older, shorter status.
      const old = (((await sb.rpc('sct_ftc_api_status')).data ?? []) as { connected: boolean; synced_at: string | null; error: string | null }[])[0];
      return old ? { ...old, leagues: [], waiting: 0 } : null;
    },
  });
  const [checking, setChecking] = useState(false);
  const checkNow = async () => {
    setChecking(true);
    const { error } = await sb.rpc('sct_league_sync_now');
    setChecking(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('Asked FIRST. League ranks update within a minute or two.');
    setTimeout(() => qc.invalidateQueries({ queryKey: ['scouting'] }), 20_000);
    qc.invalidateQueries({ queryKey: ['scouting', 'ftc-api'] });
  };
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  if (!me.isAdmin) return null;
  const save = async (clear = false) => {
    setBusy(true);
    const { error } = await sb.rpc('sct_set_ftc_api_key', { p_username: clear ? '' : user, p_key: clear ? '' : key });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(clear ? 'Disconnected from FIRST' : 'Saved. League ranks appear within about 20 minutes.');
    setKey('');
    qc.invalidateQueries({ queryKey: ['scouting', 'ftc-api'] });
    setOpen(false);
  };
  const s = status.data;
  return (
    <>
      <div className="space-y-0.5 text-[12px] text-muted">
        <p>
          League ranks from FIRST:{' '}
          {s?.connected ? (
            <>
              connected{s.synced_at ? `, last update ${new Date(s.synced_at).toLocaleString()}` : ', waiting for the first update'}
              {s.waiting > 0 && ' · asking FIRST…'}
            </>
          ) : (
            'not connected'
          )}{' '}
          {s?.connected && (
            <button className="font-medium text-accent hover:underline disabled:opacity-50" disabled={checking} onClick={checkNow}>
              Check now
            </button>
          )}{' '}
          <button className="font-medium text-accent hover:underline" onClick={() => setOpen(true)}>
            {s?.connected ? 'Change key' : 'Connect'}
          </button>
        </p>
        {s?.connected && s.leagues.length > 0 && (
          <p>
            {s.leagues.map((l) => `${l.team}: ${l.region} ${l.league} league (${l.ranked} teams ranked)`).join(' · ')}
          </p>
        )}
        {s?.error && <p className="text-warning">{s.error}</p>}
      </div>
      {open && (
        <Dialog
          open
          onOpenChange={(o) => !o && setOpen(false)}
          title="League ranks from FIRST"
          footer={
            <>
              {s?.connected && (
                <Button variant="ghost" onClick={() => save(true)} loading={busy}>
                  Disconnect
                </Button>
              )}
              <Button variant="primary" loading={busy} disabled={!user.trim() || !key.trim()} onClick={() => save()}>
                Save
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-[13.5px]">
            <p>
              League rankings come from FIRST’s FTC Events API. Register for a free key at{' '}
              <a className="text-accent hover:underline" href="https://ftc-events.firstinspires.org/services/API" target="_blank" rel="noreferrer">
                ftc-events.firstinspires.org/services/API
              </a>
              , then enter the username and key from FIRST’s email.
            </p>
            <Input aria-label="API username" placeholder="Username" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" />
            <Input aria-label="API key" placeholder="Authorization key" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
            <p className="text-[12px] text-muted">
              Stored in your database’s private settings. Nobody can read it back, not even admins; only the server uses it.
              FIRST usually publishes league rankings after each meet, so during a meet the rank someone types in from the
              scoreboard is used.
            </p>
          </div>
        </Dialog>
      )}
    </>
  );
}
