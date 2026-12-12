import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, ClipboardPaste, Keyboard, Trash2, TriangleAlert } from 'lucide-react';
import {
  Banner,
  Button,
  Dialog,
  IconButton,
  Input,
  Segmented,
  Select,
  Textarea,
  cn,
  toast,
} from '@teamhub/ui';
import { friendlyError, useMe, useSupabase } from '@teamhub/sdk';
import { parseSchedule, type ParsedMatch } from '../flow';
import type { EventContext } from './event';

/**
 * The match schedule from the paper handed out at the event (or a PDF), for when FTCScout doesn't have it yet.
 * Paste it (a phone's camera can copy the text from a photo) or type matches as they're announced. Saved for every
 * scout; FTCScout's schedule replaces it automatically if it's published later.
 */
export function ScheduleDialog({ ctx, onClose }: { ctx: EventContext; onClose: () => void }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const [schedule, setSchedule] = useState<ParsedMatch[]>(ctx.manual?.schedule ?? []);
  const [nowPlaying, setNowPlaying] = useState<number | null>(ctx.manual?.now_playing ?? null);
  const [mode, setMode] = useState<'paste' | 'type'>(schedule.length ? 'type' : 'paste');
  const [text, setText] = useState('');
  // Team numbers typed in for cells the photo text missed, keyed "match-seat".
  const [fills, setFills] = useState<Record<string, string>>({});
  const [row, setRow] = useState({ n: String((schedule.at(-1)?.n ?? 0) + 1), t: ['', '', '', ''] });
  const firstBox = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  // A likely misread: a team FTCScout's team list doesn't have, or (in a full schedule, where every team plays several
  // matches) a team that appears only once.
  const known = new Set((ctx.event?.teams ?? []).map((t) => t.teamNumber));
  const plays = new Map<number, number>();
  for (const m of schedule) for (const n of [...m.red, ...m.blue]) plays.set(n, (plays.get(n) ?? 0) + 1);
  const parsed = text.trim() ? parseSchedule(text) : null;
  const SEATS = ['Red 1', 'Red 2', 'Blue 1', 'Blue 2'];
  const filled = (parsed?.incomplete ?? []).map((m) => ({
    n: m.n,
    slots: m.slots.map((t, i) => t ?? (Number(fills[`${m.n}-${i}`]) || null)),
  }));
  const fixed: ParsedMatch[] = filled
    .filter((m) => m.slots.every((t) => t != null && t >= 10))
    .map((m) => ({ n: m.n, red: m.slots.slice(0, 2) as number[], blue: m.slots.slice(2) as number[] }));
  const toAdd = parsed ? [...parsed.matches, ...fixed].sort((a, b) => a.n - b.n) : [];
  const unknown = (m: ParsedMatch) =>
    [...m.red, ...m.blue].some(
      (n) => (known.size > 0 && !known.has(n)) || (schedule.length >= 10 && plays.get(n) === 1),
    );

  const merge = (add: ParsedMatch[]) => {
    const byN = new Map(schedule.map((m) => [m.n, m]));
    for (const m of add) byN.set(m.n, m);
    setSchedule([...byN.values()].sort((a, b) => a.n - b.n));
  };
  const addTyped = () => {
    const n = Number(row.n);
    const t = row.t.map(Number);
    if (!(n > 0) || t.some((x) => !(x > 0)))
      return toast.error('Fill in the match number and all four teams');
    merge([{ n, red: t.slice(0, 2), blue: t.slice(2) }]);
    setRow({ n: String(n + 1), t: ['', '', '', ''] });
    firstBox.current?.focus();
  };
  const save = async () => {
    setBusy(true);
    const teams = [
      ...new Set([...(ctx.manual?.teams ?? []), ...schedule.flatMap((m) => [...m.red, ...m.blue])]),
    ]
      .sort((a, b) => a - b)
      .slice(0, 200);
    const { error } = await sb.from('sct_events').upsert(
      {
        code: ctx.code,
        name: ctx.manual?.name ?? (ctx.name || ctx.code),
        teams,
        schedule,
        now_playing: nowPlaying,
        created_by: ctx.manual ? undefined : me.id,
      },
      { onConflict: 'season,code' },
    );
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(`Schedule saved: ${schedule.length} matches. Every scout sees it now.`);
    qc.invalidateQueries({ queryKey: ['scouting', 'manual-events'] });
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title="Match schedule"
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>
            Save schedule ({schedule.length})
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {ctx.scheduleSource === 'ftcscout' && (
          <Banner tone="info">
            FTCScout has this event’s schedule, so TeamHub is using that one. This copy is only a backup.
          </Banner>
        )}
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'paste', label: 'Paste or photo', icon: <ClipboardPaste className="size-3.5" /> },
            { value: 'type', label: 'Type matches', icon: <Keyboard className="size-3.5" /> },
          ]}
        />

        {mode === 'paste' ? (
          <div className="space-y-2">
            <div className="flex gap-2 rounded-lg border border-border p-3 text-[12.5px]">
              <Camera className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              <p>
                <b>From the paper schedule:</b> open your camera and use <b>Google Lens</b> on the page (on
                iPhone, Live Text), tap <b>Select all</b> or select the table, then <b>Copy text</b> and paste
                it below. Do one page at a time; matches are added by number, so paste page 2 after page 1. Check the
                list against the paper, since Lens sometimes misreads a digit.
              </p>
            </div>
            <Textarea
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'Q1  9:00 AM  11111  22222  33333  44444\nQ2  9:07 AM  55555  66666  77777  25681'}
              aria-label="Pasted schedule"
              className="font-mono text-[12.5px]"
            />
            {parsed && (
              <div className="space-y-2">
                <p className="text-[13px]">
                  Read <b>{toAdd.length}</b> match{toAdd.length === 1 ? '' : 'es'}
                  {toAdd.length > 0 && ` (Q${toAdd[0].n} to Q${toAdd.at(-1)!.n})`}.
                  {parsed.skipped.length > 0 &&
                    ` Skipped ${parsed.skipped.length} line${parsed.skipped.length === 1 ? '' : 's'} that didn't look like a match.`}
                </p>
                {parsed.incomplete.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-warning/50 p-2.5">
                    <p className="text-[12.5px]">
                      The photo text missed {parsed.incomplete.length === 1 ? 'a team' : 'some teams'} here. Type
                      {parsed.incomplete.length === 1 ? ' it' : ' them'} in from the paper:
                    </p>
                    {filled.map((m) => (
                      <div key={m.n} className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
                        <span className="w-9 font-medium tabular-nums">Q{m.n}</span>
                        {parsed.incomplete
                          .find((x) => x.n === m.n)!
                          .slots.map((t, i) =>
                            t != null ? (
                              <span key={i} className="w-12 tabular-nums" title={SEATS[i]}>
                                {t}
                              </span>
                            ) : (
                              <Input
                                key={i}
                                inputMode="numeric"
                                className="h-7 w-[4.5rem]"
                                placeholder={SEATS[i]}
                                aria-label={`Q${m.n} ${SEATS[i]}`}
                                value={fills[`${m.n}-${i}`] ?? ''}
                                onChange={(e) =>
                                  setFills({ ...fills, [`${m.n}-${i}`]: e.target.value.replace(/\D/g, '') })
                                }
                              />
                            ),
                          )}
                      </div>
                    ))}
                  </div>
                )}
                {toAdd.length > 0 && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => (merge(toAdd), setText(''), setFills({}), setMode('type'))}
                  >
                    Add these {toAdd.length} matches
                  </Button>
                )}
                {parsed.skipped.length > 0 && (
                  <details className="text-[12px] text-muted">
                    <summary className="cursor-pointer">Skipped lines</summary>
                    <pre className="relative mt-1 max-h-28 overflow-auto rounded bg-bg-subtle p-2 whitespace-pre-wrap">
                      {parsed.skipped.join('\n')}
                    </pre>
                  </details>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <p className="text-[12.5px] text-muted">
              One match per row, Red 1, Red 2, Blue 1, Blue 2. Enter on the last box adds it.
            </p>
            <div className="grid grid-cols-[4rem_repeat(4,minmax(0,1fr))_auto] items-end gap-1.5">
              <Input
                aria-label="Match number"
                inputMode="numeric"
                value={row.n}
                onChange={(e) => setRow({ ...row, n: e.target.value.replace(/\D/g, '') })}
                className="tabular text-center"
              />
              {(['Red 1', 'Red 2', 'Blue 1', 'Blue 2'] as const).map((label, i) => (
                <Input
                  key={label}
                  ref={i === 0 ? firstBox : undefined}
                  aria-label={label}
                  placeholder={label.replace(/ed |lue /, '')}
                  inputMode="numeric"
                  value={row.t[i]}
                  onChange={(e) =>
                    setRow({
                      ...row,
                      t: row.t.map((v, j) => (j === i ? e.target.value.replace(/\D/g, '') : v)),
                    })
                  }
                  onKeyDown={(e) => i === 3 && e.key === 'Enter' && addTyped()}
                  className={cn('tabular', i < 2 ? 'border-red-500/50' : 'border-blue-500/50')}
                />
              ))}
              <Button onClick={addTyped}>Add</Button>
            </div>
          </div>
        )}

        {schedule.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-[13px] font-semibold">{schedule.length} matches</p>
              <label className="flex items-center gap-2 text-[12.5px] text-muted">
                On the field now
                <Select
                  value={nowPlaying ?? ''}
                  onChange={(e) => setNowPlaying(e.target.value ? Number(e.target.value) : null)}
                  className="h-8 w-32"
                  aria-label="On the field now"
                >
                  <option value="">Not started</option>
                  {schedule.map((m) => (
                    <option key={m.n} value={m.n}>
                      Q{m.n}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <div className="relative max-h-64 overflow-auto rounded-lg border border-border">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-surface text-[11.5px] text-muted">
                  <tr>
                    <th className="px-2 py-1 text-left font-medium">Match</th>
                    <th className="px-2 py-1 font-medium text-red-600 dark:text-red-400">Red</th>
                    <th className="px-2 py-1 font-medium text-blue-600 dark:text-blue-400">Blue</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="tabular divide-y divide-border">
                  {schedule.map((m) => (
                    <tr key={m.n} className={cn(nowPlaying != null && m.n < nowPlaying && 'text-muted')}>
                      <td className="px-2 py-1 font-semibold">
                        Q{m.n}
                        {unknown(m) && (
                          <TriangleAlert
                            className="ml-1 inline size-3.5 text-warning"
                            aria-label="Check this match for a misread team number"
                          />
                        )}
                      </td>
                      <td className="px-2 py-1 text-center">{m.red.join('  ')}</td>
                      <td className="px-2 py-1 text-center">{m.blue.join('  ')}</td>
                      <td className="w-8 px-1">
                        <IconButton
                          label={`Remove Q${m.n}`}
                          size="sm"
                          onClick={() => setSchedule(schedule.filter((x) => x.n !== m.n))}
                        >
                          <Trash2 className="size-3.5" />
                        </IconButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {schedule.some(unknown) && (
              <p className="flex items-center gap-1 text-[12px] text-warning">
                <TriangleAlert className="size-3.5" aria-hidden /> Marked matches have a team that plays only
                once or isn’t in the event’s team list. Check for a misread digit.
              </p>
            )}
            <p className="text-[12px] text-muted">
              “On the field now” also moves forward by itself as scouts submit matches.
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
