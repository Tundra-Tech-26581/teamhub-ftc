/**
 * Competition Day's league rank strip: the rank FTC shows on the scoreboard at league meets, from Scouting's league
 * ranks (typed from the scoreboard today, else FIRST's published rankings), with a button to type it in.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trophy } from 'lucide-react';
import { Button, Card, Dialog, Input, toast } from '@teamhub/ui';
import { canWith, friendlyError, ordinal, useMe, useSupabase } from '@teamhub/sdk';

interface LeagueRank {
  rank: number;
  source: 'scoreboard' | 'first';
  at: string;
}

export default function LeagueRankStrip({ eventCode, teamNumber }: { eventCode: string; teamNumber: number }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['scouting', 'league-rank', teamNumber],
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    queryFn: async () => (((await sb.rpc('sct_league_rank', { p_team: teamNumber })).data ?? []) as LeagueRank[])[0] ?? null,
  });
  const [open, setOpen] = useState(false);
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const can = canWith(me, 'scouting.scout');
  const save = async () => {
    setBusy(true);
    const { error } = await sb.rpc('sct_type_league_rank', { p_team: teamNumber, p_rank: Number(v), p_event: eventCode });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('League rank updated. The team gets a notification.');
    qc.invalidateQueries({ queryKey: ['scouting', 'league-rank', teamNumber] });
    setOpen(false);
  };
  const r = q.data;
  if (q.isLoading || (!r && !can)) return null;
  return (
    <Card className="flex items-center gap-3 p-4">
      <Trophy className="size-5 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold uppercase tracking-wider text-faint">League rank</p>
        <p className="text-[13px] text-muted">
          {r ? (
            <>
              <b className="mr-1.5 text-[28px] leading-none text-fg tabular">{ordinal(r.rank)}</b>
              {r.source === 'scoreboard' ? 'from the scoreboard' : 'FIRST’s league rankings'}
            </>
          ) : (
            'Not known yet: type it in when the scoreboard shows it.'
          )}
        </p>
      </div>
      {can && (
        <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => (setV(r ? String(r.rank) : ''), setOpen(true))}>
          Update
        </Button>
      )}
      {open && (
        <Dialog
          open
          onOpenChange={(o) => !o && setOpen(false)}
          title="League rank from the scoreboard"
          footer={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} disabled={!(Number(v) >= 1 && Number(v) <= 999)} onClick={save}>
                Save
              </Button>
            </>
          }
        >
          <div className="space-y-2 text-[13.5px]">
            <p>Everyone on {teamNumber} gets a notification. It’s used until tomorrow, then FIRST’s published ranking takes over.</p>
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
      )}
    </Card>
  );
}
