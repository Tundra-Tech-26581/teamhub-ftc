import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CloudOff,
  CloudUpload,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import {
  Banner,
  Button,
  EmptyState,
  FormRenderer,
  IconButton,
  Input,
  Segmented,
  Select,
  VisibilityNote,
  cn,
  emptyValues,
  formatTime,
  toast,
  useConfirm,
  type FormValues,
} from '@teamhub/ui';
import { canWith, matchLabel, useLocalStorage, useMe } from '@teamhub/sdk';
import {
  STATIONS,
  matchesBehind,
  newId,
  nextMatch,
  scoutableMatches,
  slotKey,
  stationsOf,
  teamAt,
  type Station,
} from '../flow';
import type { EventContext } from './event';
import { useOutbox, useWakeLock } from './outbox';
import { ScheduleDialog } from './Schedule';
import { estimateStart, type Kind, type Template, type useScoutingStats } from './stats';

/**
 * Phone-first entry. Pick your station once ("Red 1") and every match fills in its team by itself; after Submit the
 * next match is ready. Answers are kept on the phone while you fill them in, and submitted entries wait in an
 * upload queue until there's signal, so bad venue Wi-Fi never stops scouting.
 */
export function Scout({
  ctx,
  stats,
  templates,
  canForms,
  goForms,
  initial,
}: {
  ctx: EventContext;
  stats: ReturnType<typeof useScoutingStats>;
  templates: Template[];
  canForms: boolean;
  goForms: () => void;
  initial?: { kind: Kind; team: number; match?: string } | null;
}) {
  const me = useMe();
  const outbox = useOutbox();
  const [kind, setKind] = useState<Kind>(initial?.kind ?? 'match');
  const t = templates.find((x) => x.kind === kind);
  const [station, setStation] = useLocalStorage<Station | ''>(`teamhub-scout-station:${ctx.code}`, '');
  const [draft, setDraft] = useLocalStorage<{ team: string; match: string; values: FormValues } | null>(
    `teamhub-scout-draft:${ctx.code}:${kind}`,
    null,
  );
  const list = scoutableMatches(ctx.matches);
  const firstUnplayed = list.find((m) => !m.hasBeenPlayed);
  const startMatch = initial?.match ?? draft?.match ?? (firstUnplayed ? matchLabel(firstUnplayed) : '');
  const [match, setMatchRaw] = useState(kind === 'match' ? startMatch : '');
  const current = list.find((m) => matchLabel(m) === match);
  const [team, setTeam] = useState(
    initial ? String(initial.team) : (draft?.team ?? teamAt(current, station || null)?.toString() ?? ''),
  );
  const [values, setValues] = useState<FormValues>(draft?.values ?? (t ? emptyValues(t.fields) : {}));
  const [manual, setManual] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  useWakeLock(true);

  useEffect(() => {
    if (
      team ||
      match ||
      Object.values(values).some(
        (v) => v !== null && v !== 0 && v !== false && !(Array.isArray(v) && !v.length),
      )
    )
      setDraft({ team, match, values });
  }, [team, match, values]);
  useEffect(() => {
    if (!draft && t) setValues(emptyValues(t.fields));
  }, [t?.id, kind]);

  /** Moving to a match fills in the team at your station (or clears it so you pick one). */
  const goTo = (label: string) => {
    setMatchRaw(label);
    const m = list.find((x) => matchLabel(x) === label);
    const n = teamAt(m, station || null);
    setTeam(n ? String(n) : '');
  };
  const chooseStation = (s: Station | '') => {
    setStation(s);
    const n = teamAt(current, s || null);
    if (n) setTeam(String(n));
  };

  if (!canWith(me, 'scouting.scout'))
    return <Banner tone="info">You don't have scouting access. Ask a captain.</Banner>;
  if (!t || !t.fields.length)
    return (
      <EmptyState
        icon={<ClipboardCheck />}
        title={`No ${kind} scouting form yet`}
        body="Your scouting lead builds this season's form first."
        action={canForms && <Button onClick={goForms}>Build the form</Button>}
      />
    );

  const teamName = (n: number) => ctx.teams.find((x) => x.number === n)?.name ?? '';
  const queued = (n: number) =>
    outbox.items.some(
      (e) =>
        e.event_code === ctx.code &&
        e.kind === kind &&
        e.team_number === n &&
        (kind === 'pit' || slotKey(e.match_label ?? '', n) === slotKey(match, n)),
    );
  const already = (n: number) =>
    queued(n) ||
    stats.entries.some(
      (e) =>
        e.kind === kind &&
        e.team_number === n &&
        // A pit interview copied from another event today counts; a copied match is another event's match.
        (kind === 'pit' || (!e.copied_from && slotKey(e.match_label ?? '', n) === slotKey(match, n))),
    );
  const idx = list.findIndex((m) => matchLabel(m) === match);
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx >= 0 ? list[idx + 1] : firstUnplayed;
  const behind = matchesBehind(list, match, matchLabel);
  const est = current && !current.hasBeenPlayed ? estimateStart(current, ctx.matches) : null;
  const slot = current ? stationsOf(current).find((s) => String(s.team.teamNumber) === team) : null;
  const hasSchedule = kind === 'match' && list.length > 0;

  const submit = () => {
    const n = Number(team);
    outbox.add({
      id: newId(),
      template_id: t.id,
      template_version: t.version,
      kind,
      season: t.season,
      event_code: ctx.code!,
      match_label: kind === 'match' ? match || null : null,
      team_number: n,
      data: values,
      scout: me.id,
      queued_at: new Date().toISOString(),
    });
    toast.success(
      `Saved ${kind === 'match' ? `${match} ` : 'pit '}#${n}${navigator.onLine ? '' : ' on this phone: it uploads when you have signal'}`,
    );
    setDraft(null);
    setValues(emptyValues(t.fields));
    setManual(false);
    if (kind === 'match') {
      const nm = nextMatch(list, match, matchLabel);
      if (nm) return goTo(matchLabel(nm));
    }
    setTeam('');
  };

  return (
    <div className="mx-auto max-w-xl space-y-4 pb-2">
      <UploadStatus outbox={outbox} />
      {scheduleOpen && <ScheduleDialog ctx={ctx} onClose={() => setScheduleOpen(false)} />}
      <Segmented
        value={kind}
        onChange={(k) => (setKind(k), setMatchRaw(k === 'match' ? startMatch : ''))}
        options={[
          { value: 'match', label: 'Match scouting' },
          { value: 'pit', label: 'Pit scouting' },
        ]}
      />

      {kind === 'match' && !hasSchedule && ctx.code && (
        <Banner
          tone="info"
          title="No match schedule yet"
          action={
            <Button size="sm" variant="primary" onClick={() => setScheduleOpen(true)}>
              Add the schedule
            </Button>
          }
        >
          FTCScout hasn’t published it. Add it from the paper schedule (a phone photo works) and every scout
          gets their robot filled in each match. Until then, type the team and match below.
        </Banner>
      )}

      {hasSchedule && (
        <>
          <div>
            <p className="mb-1.5 text-[12.5px] font-medium text-muted">
              Your station (the robot you watch every match)
            </p>
            <div className="grid grid-cols-5 gap-1.5">
              {(['', ...STATIONS] as const).map((s) => (
                <button
                  key={s || 'any'}
                  type="button"
                  aria-pressed={station === s}
                  onClick={() => chooseStation(s)}
                  className={cn(
                    'h-11 rounded-lg border-2 text-[13px] font-semibold',
                    s.startsWith('Red')
                      ? 'border-red-500/40'
                      : s.startsWith('Blue')
                        ? 'border-blue-500/40'
                        : 'border-border',
                    station === s &&
                      (s.startsWith('Red')
                        ? 'bg-red-500/15'
                        : s.startsWith('Blue')
                          ? 'bg-blue-500/15'
                          : 'bg-bg-subtle'),
                  )}
                >
                  {s || 'Any'}
                </button>
              ))}
            </div>
          </div>

          {/* The match bar stays at the top while you scroll the form. */}
          <div className="sticky top-0 z-10 -mx-4 border-b border-border bg-bg/95 px-4 py-2 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
            <div className="flex items-center gap-2">
              <IconButton
                label="Previous match"
                disabled={!prev}
                onClick={() => prev && goTo(matchLabel(prev))}
              >
                <ChevronLeft className="size-5" />
              </IconButton>
              <Select
                value={match}
                onChange={(e) => goTo(e.target.value)}
                className="h-11 flex-1 text-[16px] font-semibold"
                aria-label="Match"
              >
                <option value="">Choose a match…</option>
                {list.map((m) => {
                  const e = estimateStart(m, ctx.matches);
                  return (
                    <option key={m.id} value={matchLabel(m)}>
                      {matchLabel(m)} {m.hasBeenPlayed ? '(played)' : e ? `· ~${formatTime(e)}` : ''}
                    </option>
                  );
                })}
              </Select>
              <IconButton label="Next match" disabled={!next} onClick={() => next && goTo(matchLabel(next))}>
                <ChevronRight className="size-5" />
              </IconButton>
            </div>
            {current && (
              <p className="mt-1 text-center text-[12px] text-muted">
                {current.hasBeenPlayed
                  ? 'Already played'
                  : est
                    ? `Starts about ${formatTime(est)}`
                    : 'Not played yet'}
                {ctx.scheduleSource === 'manual' && (
                  <>
                    {' · '}
                    <button type="button" className="underline" onClick={() => setScheduleOpen(true)}>
                      schedule from paper: edit
                    </button>
                  </>
                )}
                {behind > 0 && firstUnplayed && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      className="font-medium text-warning underline"
                      onClick={() => goTo(matchLabel(firstUnplayed))}
                    >
                      {behind} behind: jump to {matchLabel(firstUnplayed)}
                    </button>
                  </>
                )}
              </p>
            )}
          </div>

          {current &&
            (station && !manual ? (
              team && ctx.ours.includes(Number(team)) ? (
                <Banner
                  tone="info"
                  title={`${station} in ${match} is your own team (#${team})`}
                  action={
                    next && (
                      <Button size="sm" variant="primary" onClick={() => goTo(matchLabel(next))}>
                        Skip to {matchLabel(next)}
                      </Button>
                    )
                  }
                >
                  Take a break, or{' '}
                  <button type="button" className="text-accent underline" onClick={() => setManual(true)}>
                    scout another robot
                  </button>
                  .
                </Banner>
              ) : team ? (
                <div
                  className={cn(
                    'rounded-xl border-2 px-4 py-3',
                    slot?.team.alliance === 'Blue'
                      ? 'border-blue-500/50 bg-blue-500/10'
                      : 'border-red-500/50 bg-red-500/10',
                  )}
                >
                  <p className="text-[12px] font-medium text-muted">
                    {station} in {match}
                  </p>
                  <p className="tabular text-[28px] leading-tight font-bold">#{team}</p>
                  <p className="truncate text-[13.5px]">{teamName(Number(team)) || ' '}</p>
                  <button
                    type="button"
                    className="mt-1 text-[12.5px] text-accent underline"
                    onClick={() => setManual(true)}
                  >
                    Scouting a different robot?
                  </button>
                </div>
              ) : (
                <Banner tone="info">This match has no team at {station}. Pick one below.</Banner>
              )
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {(['Red', 'Blue'] as const).map((side) => (
                  <div key={side} className="space-y-1.5">
                    {stationsOf(current)
                      .filter((s) => s.team.alliance === side)
                      .map(({ station: st, team: x }) => (
                        <button
                          key={x.teamNumber}
                          type="button"
                          onClick={() => (setTeam(String(x.teamNumber)), setManual(false))}
                          className={cn(
                            'w-full rounded-lg border-2 px-3 py-2 text-left',
                            side === 'Red' ? 'border-red-500/40' : 'border-blue-500/40',
                            team === String(x.teamNumber) &&
                              (side === 'Red' ? 'bg-red-500/15' : 'bg-blue-500/15'),
                          )}
                        >
                          <span className="block text-[11px] text-muted">{st}</span>
                          <span className="tabular block text-[18px] font-bold">{x.teamNumber}</span>
                          <span className="block truncate text-[12px] text-muted">
                            {teamName(x.teamNumber)} {already(x.teamNumber) && '(scouted)'}
                          </span>
                        </button>
                      ))}
                  </div>
                ))}
              </div>
            ))}
        </>
      )}

      {/* Typing a team number is the fallback: pit scouting, or events FTCScout has no schedule for. */}
      {!hasSchedule && (
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-[13px] font-medium">Team #</span>
            <Input
              inputMode="numeric"
              list="sct-teams"
              className="h-12 text-[20px] font-semibold"
              value={team}
              onChange={(e) => setTeam(e.target.value.replace(/\D/g, ''))}
            />
            <datalist id="sct-teams">
              {ctx.teams.map((x) => (
                <option key={x.number} value={x.number}>
                  {x.name}
                </option>
              ))}
            </datalist>
            {team && (
              <span className="block truncate text-[12px] text-muted">
                {teamName(Number(team)) || 'Not in this event’s team list'}
              </span>
            )}
          </label>
          {kind === 'match' && (
            <label className="space-y-1">
              <span className="text-[13px] font-medium">Match</span>
              <Input
                className="h-12 text-[20px] font-semibold"
                value={match}
                onChange={(e) => setMatchRaw(e.target.value.toUpperCase())}
                placeholder="Q12"
                maxLength={20}
              />
            </label>
          )}
        </div>
      )}

      {team && already(Number(team)) && (
        <Banner tone="warning">
          Someone already scouted #{team}
          {kind === 'match' ? ` in ${match}` : "'s pit"}. Submitting adds a second entry.
        </Banner>
      )}
      <FormRenderer fields={t.fields} values={values} onChange={setValues} />
      <VisibilityNote>Visible to your program's scouts and mentors. Keep it respectful.</VisibilityNote>

      {/* Submit stays at the bottom of the screen, reachable with a thumb. */}
      <div className="sticky bottom-0 z-10 -mx-4 flex gap-2 border-t border-border bg-bg/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
        <Button
          variant="primary"
          size="lg"
          className="flex-1"
          disabled={!team || (kind === 'match' && !match)}
          onClick={submit}
        >
          {team ? `Submit #${team}` : 'Submit'}
        </Button>
        <Button
          size="lg"
          onClick={() => (
            setDraft(null),
            setValues(emptyValues(t.fields)),
            setTeam(station ? (teamAt(current, station)?.toString() ?? '') : '')
          )}
        >
          Clear
        </Button>
      </div>
    </div>
  );
}

/** "3 waiting to upload" while offline, and any entry the server refused, with retry and discard. */
export function UploadStatus({ outbox }: { outbox: ReturnType<typeof useOutbox> }) {
  const confirm = useConfirm();
  const stuck = outbox.items.filter((e) => e.problem);
  if (!outbox.items.length) return null;
  return (
    <div className="space-y-2">
      {outbox.waiting > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-[13px]">
          {navigator.onLine ? (
            <CloudUpload className="size-4 shrink-0" aria-hidden />
          ) : (
            <CloudOff className="size-4 shrink-0" aria-hidden />
          )}
          <span className="flex-1">
            {outbox.waiting} waiting to upload
            {navigator.onLine ? '' : ': no signal, they upload by themselves when it comes back'}. Keep
            scouting.
          </span>
          <Button size="sm" variant="ghost" onClick={() => void outbox.flush()}>
            Retry now
          </Button>
        </div>
      )}
      {stuck.map((e) => (
        <div
          key={e.id}
          className="flex items-center gap-2 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-[13px]"
        >
          <TriangleAlert className="size-4 shrink-0 text-danger" aria-hidden />
          <span className="min-w-0 flex-1">
            {e.match_label ?? 'Pit'} #{e.team_number} couldn't be saved: {e.problem}
          </span>
          <IconButton label="Try again" size="sm" onClick={() => outbox.retry(e.id)}>
            <RotateCcw className="size-4" />
          </IconButton>
          <IconButton
            label="Discard this entry"
            size="sm"
            onClick={async () => {
              if (
                await confirm({
                  title: `Throw away the ${e.match_label ?? 'pit'} entry for #${e.team_number}?`,
                  body: 'It was never saved to TeamHub, so this can’t be undone.',
                  confirmLabel: 'Throw away',
                  danger: true,
                })
              )
                outbox.remove(e.id);
            }}
          >
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
