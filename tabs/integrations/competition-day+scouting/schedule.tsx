/**
 * Competition Day when FTCScout has nothing for the event: our next match and our matches from the schedule typed in
 * from the paper in Scouting, with the expected time (shifted by how late the event runs) and a one-tap
 * "on the field" so the drive team's screen stays right without anyone scouting every match.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { BellRing, ChevronLeft, ChevronRight, ClipboardList } from 'lucide-react';
import { Badge, Button, Card, CardHeader, IconButton, cn, toast } from '@teamhub/ui';
import { canWith, friendlyError, useMe, useModuleSettings, useRows, useSeason, useSupabase } from '@teamhub/sdk';

interface SavedEvent {
  season: string;
  code: string;
  name: string;
  schedule: { n: number; red: number[]; blue: number[]; at?: string }[];
  now_playing: number | null;
  now_playing_at: string | null;
}

const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** 630 → "10:30 AM". (Same as Scouting's; integrations share tables, not code.) */
function clockText(min: number): string {
  const h = Math.floor(min / 60) % 24;
  return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Minutes late, judged the same way as the server's match notifications (see tabs/scouting/flow.ts delayMinutes). */
function delayMinutes(e: SavedEvent): number {
  if (e.now_playing == null || !e.now_playing_at) return 0;
  const marked = Date.parse(e.now_playing_at);
  const at = e.schedule.find((m) => m.n === e.now_playing)?.at;
  if (!at || Number.isNaN(marked) || marked < Date.now() - 12 * 3600_000) return 0;
  return Math.max(-30, Math.min(180, Math.round((marked - Date.parse(at)) / 60_000)));
}

export default function PaperSchedule({ eventCode, teamNumber }: { eventCode: string; teamNumber: number }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const nav = useNavigate();
  const season = useSeason();
  const { queueMinutes = 15 } = useModuleSettings<{ queueMinutes?: number }>('scouting');
  const ev = useRows<SavedEvent>(['scouting', 'manual-events', season, 'comp', eventCode], (s) =>
    s.from('sct_events').select('season, code, name, schedule, now_playing, now_playing_at').eq('season', season).ilike('code', eventCode),
  );
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  const e = ev.data?.[0];
  const openScouting = (tab: string) => {
    try {
      localStorage.setItem('teamhub-scouting-event', JSON.stringify(e?.code ?? eventCode));
      localStorage.setItem('teamhub-scouting-tab', JSON.stringify(tab));
    } catch {}
    nav('/scouting');
  };
  if (ev.isLoading) return null;
  const sched = [...(e?.schedule ?? [])].sort((a, b) => a.n - b.n);
  const ours = sched.filter((m) => m.red.includes(teamNumber) || m.blue.includes(teamNumber));
  if (!ours.length)
    return (
      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <ClipboardList className="size-5 shrink-0 text-accent max-sm:hidden" aria-hidden />
        <p className="min-w-0 flex-1 text-[13.5px]">
          <b>Have the paper schedule?</b> Add it in Scouting (a photo with Google Lens works) and our matches, times and
          match notifications show up here.
        </p>
        <Button size="sm" variant="primary" className="self-start sm:self-auto" onClick={() => openScouting('scout')}>
          Add the schedule
        </Button>
      </Card>
    );

  const late = delayMinutes(e!);
  const onField = e!.now_playing;
  const eta = (m: (typeof sched)[number]) => (m.at ? new Date(Date.parse(m.at) + late * 60_000) : null);
  const next = ours.find((m) => m.n >= (onField ?? 1));
  const can = canWith(me, 'scouting.scout');
  const last = sched.at(-1)!.n;
  const setOnField = async (n: number) => {
    const { error } = await sb.from('sct_events').update({ now_playing: n }).eq('season', e!.season).eq('code', e!.code);
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['scouting', 'manual-events'] });
  };
  const sideOf = (m: (typeof sched)[number]) => (m.red.includes(teamNumber) ? 'Red' : 'Blue');
  const partners = (m: (typeof sched)[number]) => (sideOf(m) === 'Red' ? m.red : m.blue).filter((t) => t !== teamNumber);
  const opponents = (m: (typeof sched)[number]) => (sideOf(m) === 'Red' ? m.blue : m.red);

  const nextEta = next ? eta(next) : null;
  const away = nextEta ? Math.round((nextEta.getTime() - Date.now()) / 60_000) : null;
  return (
    <div className="space-y-4">
      {next ? (
        <Card className={cn('p-4', sideOf(next) === 'Red' ? 'border-red-500/50' : 'border-blue-500/50')}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="shrink-0">
              <p className="text-[12px] font-semibold uppercase tracking-wider text-faint">Next match</p>
              <p className="text-[32px] font-bold leading-none">Q{next.n}</p>
              <p className="mt-1 text-[13px] text-muted">
                {onField === next.n
                  ? 'on the field now'
                  : nextEta
                    ? `${away! > 0 ? `in ~${away} min` : 'any minute now'} (${clockText(minutesOfDay(nextEta))})`
                    : onField
                      ? `${next.n - onField} match${next.n - onField === 1 ? '' : 'es'} away`
                      : 'time not on the schedule'}{' '}
                · we're{' '}
                <strong className={sideOf(next) === 'Red' ? 'text-red-600 dark:text-red-400' : 'text-blue-600 dark:text-blue-400'}>{sideOf(next)}</strong>
              </p>
              {nextEta && away! > 0 && queueMinutes > 0 && (
                <p className={cn('mt-1 inline-flex items-center gap-1 text-[12.5px]', away! <= queueMinutes ? 'font-semibold text-warning' : 'text-muted')}>
                  <BellRing className="size-3.5" aria-hidden />
                  {away! <= queueMinutes ? 'Queue now' : `Queue at ${clockText(minutesOfDay(new Date(nextEta.getTime() - queueMinutes * 60_000)))}`}
                </p>
              )}
            </div>
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 text-[14px] sm:gap-3">
              {(['Red', 'Blue'] as const).map((side) => (
                <div key={side} className={cn('min-w-0 rounded-md p-2', side === 'Red' ? 'bg-red-500/10' : 'bg-blue-500/10')}>
                  <p className="mb-1 text-[11.5px] font-semibold uppercase">{side === sideOf(next) ? 'With us' : 'Against us'}</p>
                  {(side === 'Red' ? next.red : next.blue).map((t) => (
                    <p key={t} className={cn('tabular', t === teamNumber && 'font-semibold')}>
                      {t}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-2 text-[12.5px] text-muted">
            <span>On the field:</span>
            {can && (
              <IconButton label="Back one match" size="sm" disabled={!onField || onField <= 1} onClick={() => setOnField(onField! - 1)}>
                <ChevronLeft className="size-4" />
              </IconButton>
            )}
            <b className="tabular text-fg">{onField ? `Q${onField}` : 'not started'}</b>
            {can && (
              <IconButton label="Next match is on the field" size="sm" disabled={(onField ?? 0) >= last} onClick={() => setOnField(Math.min(last, (onField ?? 0) + 1))}>
                <ChevronRight className="size-4" />
              </IconButton>
            )}
            {late >= 3 && <span className="text-warning">running {late} min late</span>}
            <span className="flex-1" />
            <Button size="sm" variant="ghost" onClick={() => openScouting('scout')}>
              Scout Q{next.n}
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="p-4 text-[13.5px]">We've played all our qualification matches. Watch for alliance selection.</Card>
      )}
      <Card>
        <CardHeader title="Our matches" subtitle={<>From the paper schedule in Scouting · {e!.name}</>} />
        <ul className="divide-y divide-border px-4 pb-2 text-[13px]">
          {ours.map((m) => {
            const played = onField != null && m.n < onField;
            const t = eta(m);
            return (
              <li key={m.n} className={cn('flex items-center gap-3 py-2', played && 'text-muted')}>
                <span className="w-10 shrink-0 font-semibold">Q{m.n}</span>
                <span className="min-w-0 flex-1">
                  <span className={sideOf(m) === 'Red' ? 'text-red-600 dark:text-red-400' : 'text-blue-600 dark:text-blue-400'}>{sideOf(m)}</span>{' '}
                  <span className="text-muted">with {partners(m).join(', ')}</span>
                  <span className="block text-[12px] text-faint sm:inline"> vs {opponents(m).join(', ')}</span>
                </span>
                <span className="shrink-0 text-[12px] text-faint">
                  {played ? 'played' : m.n === onField ? <Badge tone="warning">on the field</Badge> : t ? `~${clockText(minutesOfDay(t))}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
