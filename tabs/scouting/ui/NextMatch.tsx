/**
 * Our teams' next matches at this event, with the expected time (printed time + how late the event runs) and when to
 * queue, plus a one-tap "on the field now" so a small crew keeps the timing right without scouting every match.
 * Also copies FTCScout's schedule (with times) into TeamHub when it has one, so the server can send match notifications.
 */
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BellRing, ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton, cn, toast } from '@teamhub/ui';
import { friendlyError, useCan, useMe, useModuleSettings, useSupabase } from '@teamhub/sdk';
import { clockText, delayMinutes, scheduleFromFtc } from '../flow';
import type { EventContext } from './event';
import { RankLine } from './ranks';

const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function NextMatch({ ctx }: { ctx: EventContext }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const canScout = useCan('scouting.scout');
  const { queueMinutes = 15 } = useModuleSettings<{ queueMinutes?: number }>('scouting');
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  const quals = ctx.matches.filter((m) => m.tournamentLevel === 'Quals');
  const ourInEvent = ctx.ours.filter((n) => quals.some((m) => m.teams.some((t) => t.teamNumber === n)));

  // FTCScout has the schedule: keep TeamHub's copy (times, match on the field) in step, at most once a minute.
  const lastCopy = useRef('');
  const ftc = ctx.scheduleSource === 'ftcscout' && ctx.event ? scheduleFromFtc(ctx.event.matches, ctx.event.timezone) : null;
  const ftcJson = ftc ? JSON.stringify(ftc) : '';
  useEffect(() => {
    if (!ftc || !canScout || !ctx.code || !ourInEvent.length || !ftc.schedule.some((m) => m.at)) return;
    const saved = ctx.manual;
    const nowPlaying = Math.max(saved?.now_playing ?? 0, ftc.nowPlaying ?? 0) || null;
    if (JSON.stringify(saved?.schedule ?? []) === JSON.stringify(ftc.schedule) && nowPlaying === (saved?.now_playing ?? null)) return;
    if (lastCopy.current === ftcJson) return;
    lastCopy.current = ftcJson;
    void sb
      .from('sct_events')
      .upsert(
        { code: ctx.code, name: saved?.name ?? (ctx.name || ctx.code), schedule: ftc.schedule, now_playing: nowPlaying, ...(saved ? {} : { created_by: me.id }) },
        { onConflict: 'season,code' },
      )
      .then(({ error }) => {
        if (!error) void qc.invalidateQueries({ queryKey: ['scouting', 'manual-events'] });
      });
  }, [ftcJson, canScout, ctx.code, ourInEvent.length, ctx.manual?.now_playing]);

  if (!ourInEvent.length || !quals.length) return null;

  const firstUnplayed = quals.find((m) => !m.hasBeenPlayed)?.matchNum ?? null;
  const onField = ctx.manual?.now_playing ?? (quals.some((m) => m.hasBeenPlayed) ? firstUnplayed : null);
  const late = delayMinutes(quals, ctx.manual?.now_playing ?? null, ctx.manual?.now_playing_at);
  const last = quals.at(-1)!.matchNum;

  const setOnField = async (n: number | null) => {
    const { error } = await sb
      .from('sct_events')
      .upsert(
        { code: ctx.code, name: ctx.manual?.name ?? (ctx.name || ctx.code), now_playing: n, ...(ctx.manual ? {} : { created_by: me.id }) },
        { onConflict: 'season,code' },
      );
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['scouting', 'manual-events'] });
  };

  const rows = ourInEvent.map((team) => {
    const m = quals.find((x) => x.matchNum >= (onField ?? 1) && x.teams.some((t) => t.teamNumber === team));
    if (!m) return { team, m: null };
    const mine = m.teams.find((t) => t.teamNumber === team)!;
    const partner = m.teams.filter((t) => t.alliance === mine.alliance && t.teamNumber !== team).map((t) => t.teamNumber);
    const printed = m.scheduledStartTime ? new Date(m.scheduledStartTime) : null;
    const eta = printed ? new Date(printed.getTime() + late * 60_000) : null;
    const away = eta ? Math.round((eta.getTime() - Date.now()) / 60_000) : null;
    const matchesAway = onField != null ? m.matchNum - onField : null;
    return { team, m, mine, partner, eta, away, matchesAway };
  });

  return (
    <div className="mb-4 space-y-1.5 rounded-xl border border-border bg-surface p-3">
      {rows.map((r) =>
        r.m ? (
          <div key={r.team} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13.5px]">
            <span className="font-semibold tabular">{r.team}</span>
            <span>
              next: <b>Q{r.m.matchNum}</b>{' '}
              <span className={cn('font-medium', r.mine!.alliance === 'Red' ? 'text-red-600 dark:text-red-400' : 'text-blue-600 dark:text-blue-400')}>
                {r.mine!.alliance}
              </span>
              {r.partner!.length > 0 && <> with {r.partner!.join(', ')}</>}
            </span>
            <span className="text-muted">
              {r.matchesAway === 0
                ? 'on the field now'
                : r.eta
                  ? `${r.away! > 0 ? `in about ${r.away} min` : 'any minute'} (${clockText(minutesOfDay(r.eta))})`
                  : r.matchesAway != null
                    ? `${r.matchesAway} match${r.matchesAway === 1 ? '' : 'es'} away`
                    : ''}
            </span>
            <RankLine team={r.team} ctx={ctx} className="basis-full" />
            {r.eta && r.away! > 0 && queueMinutes > 0 && (
              <span className={cn('inline-flex items-center gap-1 text-[12.5px]', r.away! <= queueMinutes ? 'font-semibold text-warning' : 'text-muted')}>
                <BellRing className="size-3.5" aria-hidden />
                {r.away! <= queueMinutes ? 'queue now' : `queue at ${clockText(minutesOfDay(new Date(r.eta.getTime() - queueMinutes * 60_000)))}`}
              </span>
            )}
          </div>
        ) : (
          <p key={r.team} className="text-[13.5px] text-muted">
            <span className="font-semibold tabular text-fg">{r.team}</span> has played all its qualification matches.{' '}
            <RankLine team={r.team} ctx={ctx} />
          </p>
        ),
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-2 text-[12.5px] text-muted">
        <span>On the field:</span>
        {canScout && (
          <IconButton label="Back one match" size="sm" disabled={!onField || onField <= 1} onClick={() => setOnField(onField! - 1)}>
            <ChevronLeft className="size-4" />
          </IconButton>
        )}
        <b className="tabular text-fg">{onField ? `Q${onField}` : 'not started'}</b>
        {canScout && (
          <IconButton label="Next match is on the field" size="sm" disabled={(onField ?? 0) >= last} onClick={() => setOnField(Math.min(last, (onField ?? 0) + 1))}>
            <ChevronRight className="size-4" />
          </IconButton>
        )}
        {late >= 3 && <span className="text-warning">running {late} min late</span>}
        {late <= -3 && <span>running {-late} min early</span>}
        {canScout && <span className="basis-full text-[11.5px] text-faint sm:basis-auto">Tap › as each match starts to keep times on track.</span>}
      </div>
    </div>
  );
}
