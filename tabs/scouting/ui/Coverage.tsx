import { useState } from 'react';
import { Check, Clock } from 'lucide-react';
import { Button, Card, Meter, Segmented, cn } from '@teamhub/ui';
import { matchLabel } from '@teamhub/sdk';
import { STATIONS, coverage, slotKey, type CellState } from '../flow';
import type { EventContext } from './event';
import { useOutbox } from './outbox';
import { ScheduleDialog } from './Schedule';
import type { useScoutingStats } from './stats';

const CELL: Record<CellState, string> = {
  done: 'border-success/40 bg-success-soft',
  waiting: 'border-warning/40 bg-warning-soft',
  missing: 'border-danger/50 bg-danger-soft',
  upcoming: 'border-border bg-surface',
  ours: 'border-dashed border-border bg-bg-subtle text-faint',
};

/**
 * Every robot in every match: green = scouted, yellow = on a phone waiting to upload, red = played and nobody
 * scouted it, plain = still to come. Lets the scouting lead spot gaps while there's still time to cover them.
 * Tap a cell to scout that robot in that match.
 */
export function Coverage({
  ctx,
  stats,
  onScout,
}: {
  ctx: EventContext;
  stats: ReturnType<typeof useScoutingStats>;
  onScout: (team: number, match: string) => void;
}) {
  const outbox = useOutbox();
  const [show, setShow] = useState<'gaps' | 'all'>('gaps');
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const scouted = new Set(
    stats.entries
      .filter((e) => e.kind === 'match' && e.match_label && !e.copied_from)
      .map((e) => slotKey(e.match_label!, e.team_number)),
  );
  const waiting = new Set(
    outbox.items
      .filter((e) => e.kind === 'match' && e.event_code === ctx.code && e.match_label)
      .map((e) => slotKey(e.match_label!, e.team_number)),
  );
  const cov = coverage(ctx.matches, matchLabel, scouted, waiting, ctx.ours);
  const firstUnplayed = cov.rows.findIndex((r) => !r.match.hasBeenPlayed);
  // Gaps: played matches with a missing robot, plus the next 3 matches so the lead can plan who watches what.
  const rows =
    show === 'all'
      ? cov.rows
      : cov.rows.filter(
          (r, i) =>
            r.cells.some((c) => c.state === 'missing') ||
            (firstUnplayed >= 0 && i >= firstUnplayed && i < firstUnplayed + 3),
        );
  if (!cov.rows.length)
    return (
      <div className="space-y-3 py-8 text-center text-[13.5px] text-muted">
        <p>No match schedule yet: FTCScout hasn't published it for this event.</p>
        <Button variant="primary" onClick={() => setScheduleOpen(true)}>
          Add it from the paper schedule
        </Button>
        {scheduleOpen && <ScheduleDialog ctx={ctx} onClose={() => setScheduleOpen(false)} />}
      </div>
    );
  return (
    <div className="space-y-4">
      <Card className="space-y-2 p-4">
        <Meter
          label="Robots scouted in played matches"
          value={cov.done}
          max={Math.max(1, cov.played)}
          format={(n) => String(Math.round(n))}
        />
        <p className="text-[12.5px] text-muted">
          {cov.missing
            ? `${cov.missing} missed so far. Tap a red one to scout it from video or notes.`
            : cov.played
              ? 'Nothing missed so far.'
              : 'No matches played yet.'}
        </p>
      </Card>
      <Segmented
        size="sm"
        value={show}
        onChange={setShow}
        options={[
          { value: 'gaps', label: 'Gaps and next 3' },
          { value: 'all', label: 'Every match' },
        ]}
      />
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[22rem] border-separate border-spacing-1 text-[13px]">
          <thead>
            <tr className="text-[11.5px] text-muted">
              <th className="w-12 text-left font-medium">Match</th>
              {STATIONS.map((s) => (
                <th
                  key={s}
                  className={cn(
                    'font-medium',
                    s.startsWith('Red')
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-blue-600 dark:text-blue-400',
                  )}
                >
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.match.id}>
                <th scope="row" className="text-left font-semibold">
                  {r.label}
                </th>
                {STATIONS.map((s) => {
                  const c = r.cells.find((x) => x.station === s);
                  if (!c) return <td key={s} />;
                  return (
                    <td key={s}>
                      <button
                        type="button"
                        disabled={c.state === 'ours'}
                        onClick={() => onScout(c.team, r.label)}
                        title={
                          c.state === 'ours'
                            ? 'Your team'
                            : c.state === 'done'
                              ? 'Scouted'
                              : c.state === 'waiting'
                                ? 'Waiting to upload'
                                : c.state === 'missing'
                                  ? 'Missed: tap to scout'
                                  : 'Tap to scout'
                        }
                        className={cn(
                          'tabular flex w-full items-center justify-center gap-1 rounded-md border px-1 py-1.5 font-semibold',
                          CELL[c.state],
                        )}
                      >
                        {c.team}
                        {c.state === 'done' && (
                          <Check className="size-3.5 text-success" aria-label="scouted" />
                        )}
                        {c.state === 'waiting' && (
                          <Clock className="size-3.5" aria-label="waiting to upload" />
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
