/**
 * Events a team signed up for that FIRST hasn't listed it at yet (Tundra Tech customization, see CUSTOMIZATIONS.md).
 * The shared FTCScout loader (getTeamEvents in the SDK) adds these to the team's events everywhere; this file is the
 * Events tab's way to add and remove them.
 */
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Banner, Button, Dialog, EmptyState, SearchInput, Spinner, formatDate, toast } from '@teamhub/ui';
import {
  canWith,
  friendlyError,
  searchEvents,
  useMe,
  useRows,
  useSupabase,
  type FtcEventSummary,
} from '@teamhub/sdk';

export interface Signup {
  team_id: string;
  season: number;
  event_code: string;
  source: 'manual' | 'calendar';
  added_by: string | null;
  added_at: string;
}

export function useSignups(season: number) {
  return useRows<Signup>(['events', 'signups', season], (sb) =>
    sb.from('evt_signups').select('*').eq('season', season),
  );
}

/** After a change: the saved list and every cached FTCScout event list (they include signed-up events). */
function useRefresh(season: number) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['events', 'signups', season] });
    qc.invalidateQueries({ queryKey: ['ftcscout', 'team-events'] });
  };
}

/** "Add an event we signed up for": search FTCScout's event list and save one for this team. */
export function AddSignup({
  teamId,
  teamLabel,
  season,
}: {
  teamId: string;
  teamLabel: string;
  season: number;
}) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  if (!canWith(me, 'events.signups', teamId)) return null;
  return (
    <>
      <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
        Add an event we signed up for
      </Button>
      {open && (
        <AddDialog teamId={teamId} teamLabel={teamLabel} season={season} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function AddDialog({
  teamId,
  teamLabel,
  season,
  onClose,
}: {
  teamId: string;
  teamLabel: string;
  season: number;
  onClose: () => void;
}) {
  const sb = useSupabase();
  const me = useMe();
  const refresh = useRefresh(season);
  const signups = useSignups(season);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => setQ(text.trim()), 300);
    return () => window.clearTimeout(t);
  }, [text]);
  const results = useQuery({
    queryKey: ['ftcscout', 'search', season, q],
    staleTime: 5 * 60_000,
    queryFn: () => searchEvents(season, q),
  });
  const saved = new Set((signups.data ?? []).filter((s) => s.team_id === teamId).map((s) => s.event_code));

  const add = async (e: FtcEventSummary) => {
    setBusy(e.code);
    const { error } = await sb
      .from('evt_signups')
      .insert({ team_id: teamId, season, event_code: e.code, added_by: me.id });
    setBusy(null);
    if (error && error.code !== '23505') return toast.error(friendlyError(error));
    toast.success(`${e.name} added for ${teamLabel}`);
    refresh();
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Add an event we signed up for"
      description={`For ${teamLabel}. FIRST often publishes an event's team list late, so until then FTCScout doesn't know you're going. Adding it here shows it in Events, the calendar, Scouting and Competition Day right away.`}
    >
      <div className="space-y-3">
        <SearchInput value={text} onChange={setText} placeholder="Event name, city or code" autoFocus />
        {results.isLoading ? (
          <Spinner />
        ) : results.error ? (
          <Banner tone="danger">FTCScout is unavailable right now. Try again in a bit.</Banner>
        ) : !(results.data ?? []).length ? (
          <EmptyState
            title="No events found"
            body="Try the event's code from the FTC Events site, or part of its name."
          />
        ) : (
          <ul className="relative max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {(results.data ?? []).map((e) => {
              const already = saved.has(e.code.toUpperCase());
              return (
                <li key={e.code} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium">{e.name}</p>
                    <p className="truncate text-[12px] text-muted">
                      {formatDate(e.start, { month: 'short', day: 'numeric' })}
                      {' · '}
                      {[e.location?.city, e.location?.state].filter(Boolean).join(', ')} · {e.code}
                    </p>
                  </div>
                  <Button size="sm" disabled={already} loading={busy === e.code} onClick={() => add(e)}>
                    {already ? 'Added' : 'Add'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/**
 * On an event's page when FTCScout doesn't list the team: says so plainly, and whether the team signed up (with a
 * way to remove a sign-up added by hand).
 */
export function NotListedBanner({
  teamId,
  teamNumber,
  season,
  code,
}: {
  teamId: string | undefined;
  teamNumber: number;
  season: number;
  code: string;
}) {
  const sb = useSupabase();
  const me = useMe();
  const refresh = useRefresh(season);
  const signups = useSignups(season);
  const mine = (signups.data ?? []).find((s) => s.team_id === teamId && s.event_code === code.toUpperCase());
  if (!mine) return <Banner tone="info">Team #{teamNumber} isn't registered for this event.</Banner>;
  const remove = async () => {
    const { error } = await sb
      .from('evt_signups')
      .delete()
      .eq('team_id', mine.team_id)
      .eq('season', season)
      .eq('event_code', mine.event_code);
    if (error) return toast.error(friendlyError(error));
    toast.success('Removed');
    refresh();
  };
  const canRemove = mine.source === 'manual' && teamId && canWith(me, 'events.signups', teamId);
  return (
    <Banner
      tone="success"
      title={`Team #${teamNumber} signed up for this event`}
      action={
        canRemove ? (
          <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} onClick={remove}>
            Not going
          </Button>
        ) : undefined
      }
    >
      FIRST hasn't published this event's team list yet, so FTCScout doesn't show your team here. Matches,
      rankings and awards appear once it does.
      {mine.source === 'calendar' && ' (From the competition on the calendar; edit or delete it there.)'}
    </Banner>
  );
}
