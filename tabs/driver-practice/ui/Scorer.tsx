import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ListChecks,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  Badge,
  Banner,
  Button,
  Card,
  Checkbox,
  CardHeader,
  Dialog,
  EmptyState,
  Field,
  FormRenderer,
  Input,
  Segmented,
  Select,
  Spinner,
  Textarea,
  cn,
  emptyValues,
  toDateInput,
  toast,
  useConfirm,
  type FieldDef,
  type FormValues,
} from '@teamhub/ui';
import {
  friendlyError,
  ModuleHeader,
  PersonPicker,
  TeamScopePicker,
  useCan,
  useMe,
  useRows,
  useSupabase,
  useTeamScope,
  useTeams,
} from '@teamhub/sdk';
import {
  ANNOUNCE,
  allianceKey,
  countdownWord,
  clock,
  countsFor,
  formatClock,
  isEndScored,
  matchScores,
  segments,
  problems,
  tap,
  type Alliance,
  type Element,
} from '../scoring';
import { FINAL_TAB, ScorePad } from './ScorePad';
import {
  MATCH_COLS,
  allianceLabel,
  playRules,
  rulesOfSet,
  useMatch,
  useMatchActions,
  useNow,
  playCue,
  unlockAudio,
  useRulesets,
  useWakeLock,
  type DrvMatch,
} from './live';
import { useCueSounds } from './Display';

const KINDS = [
  { value: 'full' as const, label: 'Full match' },
  { value: 'auto' as const, label: 'Auto only' },
  { value: 'teleop' as const, label: 'Driver-controlled only' },
];
const LAST = 'teamhub:drv:last-setup';
type Setup = {
  ruleset_id: string;
  kind: 'full' | 'auto' | 'teleop';
  two: boolean;
  ours: Alliance;
  other: string;
};

function lastSetup(): Partial<Setup> {
  try {
    return JSON.parse(localStorage.getItem(LAST) ?? '{}') as Partial<Setup>;
  } catch {
    return {};
  }
}

/** Live scoring, step 1: join a match in progress or set up a new one. */
export function ScorerSetup() {
  const sb = useSupabase();
  const me = useMe();
  const nav = useNavigate();
  const scope = useTeamScope();
  const teams = useTeams();
  const canLog = useCan('driver-practice.log');
  const sets = useRulesets();
  const active = (sets.data ?? []).filter((s) => !s.archived && !problems(rulesOfSet(s)).length);
  const open = useRows<DrvMatch>(['driver-practice', 'open-matches'], (q) =>
    q
      .from('drv_matches')
      .select(MATCH_COLS)
      .in('state', ['ready', 'running', 'paused', 'done'])
      .gte('created_at', new Date(Date.now() - 6 * 3_600_000).toISOString())
      .order('created_at', { ascending: false }),
  );
  const last = lastSetup();
  const [v, setV] = useState({
    ruleset_id: last.ruleset_id ?? '',
    kind: last.kind ?? 'full',
    two: last.two ?? false,
    ours: last.ours ?? 'red',
    other: last.other ?? '',
    team_id: scope,
    driver: [me.id] as string[],
    operator: [] as string[],
  });
  const rulesetId = active.some((s) => s.id === v.ruleset_id) ? v.ruleset_id : (active[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    const ourName = teams.find((t) => t.id === v.team_id);
    const label = ourName ? `${ourName.number} ${ourName.name}` : null;
    const { data, error } = await sb
      .from('drv_matches')
      .insert({
        team_id: v.team_id,
        ruleset_id: rulesetId,
        kind: v.kind,
        two_alliances: v.two,
        our_alliance: v.ours,
        red_label: v.ours === 'red' ? label : v.two ? v.other || null : null,
        blue_label: v.ours === 'blue' ? label : v.two ? v.other || null : null,
        driver: v.driver[0] ?? null,
        operator: v.operator[0] ?? null,
        created_by: me.id,
      })
      .select('id')
      .single();
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    try {
      localStorage.setItem(
        LAST,
        JSON.stringify({ ruleset_id: rulesetId, kind: v.kind, two: v.two, ours: v.ours, other: v.other }),
      );
    } catch {
      /* private browsing: just don't remember */
    }
    nav(`/driver-practice/live/${data.id}`);
  };
  return (
    <div>
      <ModuleHeader
        moduleId="driver-practice"
        title="Score a practice match"
        subtitle="Clock on the TV, +/- buttons here."
        actions={<BackToRuns />}
      />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-5 sm:px-6">
        {(open.data ?? []).length > 0 && (
          <Card>
            <CardHeader
              title="Matches going on now"
              subtitle="Join one to score on this device too (for example, one person per alliance)."
            />
            <ul className="divide-y divide-border px-4 pb-2">
              {(open.data ?? []).map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2 text-[13.5px]">
                  <span className="flex-1">
                    {allianceLabel(m, 'red')}
                    {m.two_alliances && ` vs ${allianceLabel(m, 'blue')}`} ·{' '}
                    {KINDS.find((k) => k.value === m.kind)?.label}
                  </span>
                  <Badge tone={m.state === 'running' ? 'success' : 'neutral'}>
                    {m.state === 'ready'
                      ? 'Not started'
                      : m.state === 'done'
                        ? 'Ended'
                        : m.state === 'paused'
                          ? 'Paused'
                          : 'Running'}
                  </Badge>
                  <Button size="sm" onClick={() => nav(`/driver-practice/live/${m.id}`)}>
                    Join
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {sets.isLoading ? (
          <Spinner />
        ) : !active.length ? (
          <EmptyState
            icon={<ListChecks />}
            title="No scoring rules yet"
            body="Set up this season's points first. Anyone on the team can do it, and there's a BIOBUZZ starter."
            action={
              <Button variant="primary" onClick={() => nav('/driver-practice/rules')}>
                Set up scoring rules
              </Button>
            }
          />
        ) : !canLog ? (
          <Banner tone="info">
            You can watch matches on the TV display, but you don't have permission to score them.
          </Banner>
        ) : (
          <Card className="space-y-4 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Scoring rules">
                {(id) => (
                  <Select
                    id={id}
                    value={rulesetId}
                    onChange={(e) => setV({ ...v, ruleset_id: e.target.value })}
                  >
                    {active.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="What to play">
                {(id) => (
                  <Select
                    id={id}
                    value={v.kind}
                    onChange={(e) => setV({ ...v, kind: e.target.value as Setup['kind'] })}
                  >
                    {KINDS.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <TeamScopePicker
              value={v.team_id}
              onChange={(team_id) => setV({ ...v, team_id })}
              perm="driver-practice.log"
              label="Our team"
            />
            <div className="space-y-2">
              <p className="text-[13px] font-medium">On the field</p>
              <Segmented
                value={v.two ? 'two' : 'one'}
                onChange={(x) => setV({ ...v, two: x === 'two' })}
                options={[
                  { value: 'one', label: 'Just our robot' },
                  { value: 'two', label: 'Two alliances' },
                ]}
              />
              {v.two && (
                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                  <Field label="We're on">
                    {() => (
                      <Segmented
                        value={v.ours}
                        onChange={(ours) => setV({ ...v, ours })}
                        options={[
                          { value: 'red' as const, label: 'Red' },
                          { value: 'blue' as const, label: 'Blue' },
                        ]}
                      />
                    )}
                  </Field>
                  <Field label="Other alliance" hint="A team number or name, shown on the TV." optional>
                    {(id) => (
                      <>
                        <Input
                          id={id}
                          list="drv-teams"
                          maxLength={60}
                          value={v.other}
                          onChange={(e) => setV({ ...v, other: e.target.value })}
                          placeholder="e.g. 32062 Circat Breakers"
                        />
                        <datalist id="drv-teams">
                          {teams
                            .filter((t) => t.id !== v.team_id)
                            .map((t) => (
                              <option key={t.id} value={`${t.number} ${t.name}`} />
                            ))}
                        </datalist>
                      </>
                    )}
                  </Field>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Driver" optional>
                {() => <PersonPicker value={v.driver} onChange={(driver) => setV({ ...v, driver })} />}
              </Field>
              <Field label="Operator" optional>
                {() => <PersonPicker value={v.operator} onChange={(operator) => setV({ ...v, operator })} />}
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="lg"
                loading={busy}
                disabled={!rulesetId}
                icon={<Play className="size-4" />}
                onClick={create}
              >
                Get ready
              </Button>
              <p className="text-[12.5px] text-muted">
                The clock starts when you press Start on the next screen. Open the TV display on the big
                screen first.
              </p>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function BackToRuns() {
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon={<Tv className="size-4" />}
        onClick={() => window.open(`${import.meta.env.BASE_URL}driver-practice/display`, '_blank')}
      >
        TV display
      </Button>
      <Link to="/driver-practice" className="text-[13px] text-muted hover:text-fg">
        Back to runs
      </Link>
    </>
  );
}

const SIDE = 'teamhub:drv:side';
const ANNOUNCE_KEY = 'teamhub:drv:announce';

/** Live scoring, step 2: the clock controls and +/- buttons. Works on a phone, tablet or laptop. */
export function ScorerMatch() {
  const { id } = useParams();
  const nav = useNavigate();
  const confirm = useConfirm();
  const sb = useSupabase();
  const me = useMe();
  const match = useMatch(id);
  const act = useMatchActions(match);
  const sets = useRulesets();
  const m = match.data;
  const rules = useMemo(() => (m ? playRules(m, sets.data) : null), [m, sets.data]);
  const [side, setSideState] = useState<Alliance>(() => (localStorage.getItem(SIDE) as Alliance) || 'red');
  const setSide = (a: Alliance) => {
    setSideState(a);
    try {
      localStorage.setItem(SIDE, a);
    } catch {
      /* fine */
    }
  };
  const [sound, setSound] = useState(false);
  const [announce, setAnnounceState] = useState(() => localStorage.getItem(ANNOUNCE_KEY) !== 'off');
  const setAnnounce = (on: boolean) => {
    setAnnounceState(on);
    try {
      localStorage.setItem(ANNOUNCE_KEY, on ? 'on' : 'off');
    } catch {
      /* fine */
    }
  };
  const [saving, setSaving] = useState(false);
  const live = m?.state === 'running';
  const now = useNow(!!m && (live || m.state === 'paused'), 200);
  useWakeLock(true);
  const view = rules && m ? clock(rules.periods, m, now) : null;
  useCueSounds(rules?.periods ?? [], m ?? null, now, sound);

  if (match.isLoading || sets.isLoading) return <Spinner />;
  if (!m || !rules || !view)
    return (
      <EmptyState
        title="Match not found"
        body="It may have been cancelled, or it's another team's match."
        action={<Button onClick={() => nav('/driver-practice/live')}>Back</Button>}
      />
    );

  const scorerSide: Alliance = m.two_alliances ? side : 'red';
  const scores = matchScores(rules, m.counts, m.two_alliances);
  const closed = m.state === 'saved' || m.state === 'aborted';
  const over = view.phase === 'over';
  const onTap = (el: Element, key: string, change: { delta: number } | { value: number | string | null }) => {
    const full = allianceKey(scorerSide, key);
    if ('delta' in change) {
      const next = tap(rules, countsFor(m.counts, scorerSide), key, change.delta);
      void act.score(m.id, full, change.delta, el.max && el.max > 0 ? el.max : null, undefined, (x) => ({
        ...x,
        counts: { ...x.counts, [full]: next },
      }));
    } else {
      void act.score(m.id, full, 0, null, change.value, (x) => {
        const counts = { ...x.counts };
        if (change.value == null) delete counts[full];
        else counts[full] = change.value;
        return { ...x, counts };
      });
    }
  };
  const seg = view.segment;
  // Periods whose end has passed: their end-of-period items (parking, pieces at rest) can be counted now.
  const settled = over
    ? rules.periods.map((p) => p.id)
    : segments(rules.periods)
        .filter((x) => !x.isBreak && x.endMs <= view.elapsedMs)
        .map((x) => x.period.id);
  const hasEnd = rules.elements.some(isEndScored);
  const nextMatch = async () => {
    const { data, error } = await sb
      .from('drv_matches')
      .insert({
        team_id: m.team_id,
        ruleset_id: m.ruleset_id,
        kind: m.kind,
        two_alliances: m.two_alliances,
        our_alliance: m.our_alliance,
        red_label: m.red_label,
        blue_label: m.blue_label,
        driver: m.driver,
        operator: m.operator,
        created_by: me.id,
      })
      .select('id')
      .single();
    if (error) return toast.error(friendlyError(error));
    nav(`/driver-practice/live/${data.id}`);
  };

  return (
    <div className="min-h-full pb-10">
      {/* The bar stays on screen while scrolling so the clock and buttons are always in reach. */}
      <div className="sticky top-0 z-10 border-b border-border bg-surface/95 px-3 py-2 backdrop-blur sm:px-5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0">
            <p
              className={cn(
                'tabular text-[34px] font-bold leading-none',
                view.warning && 'text-warning',
                view.phase === 'paused' && 'text-muted',
              )}
            >
              {(view.phase === 'countdown' && countdownWord(view.elapsedMs)) || formatClock(view.leftMs)}
            </p>
            <p className="text-[12px] text-muted">
              {view.phase === 'ready'
                ? 'Ready'
                : over
                  ? 'Match over'
                  : view.phase === 'countdown' || view.elapsedMs < 0
                    ? 'Starting…'
                    : seg?.isBreak
                      ? 'Transition'
                      : seg?.period.name}
              {view.phase === 'paused' && ' · paused'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {(['red', 'blue'] as Alliance[])
              .filter((a) => a === 'red' || m.two_alliances)
              .map((a) => (
                <div
                  key={a}
                  className={cn(
                    'rounded-md px-3 py-1 text-center text-white',
                    a === 'red' ? 'bg-red-600' : 'bg-blue-600',
                  )}
                >
                  <p className="tabular text-[24px] font-bold leading-none">{scores[a].total}</p>
                  <p className="max-w-28 truncate text-[11px] text-white/85">
                    {m.two_alliances ? allianceLabel(m, a) : 'Score'}
                  </p>
                </div>
              ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {m.state === 'ready' && (
              <Button
                variant="primary"
                size="lg"
                icon={<Play className="size-5" />}
                onClick={() => act.control(m.id, 'start', announce ? ANNOUNCE.leadMs : 0)}
              >
                Start
              </Button>
            )}
            {!over && m.state === 'running' && (
              <Button
                size="lg"
                icon={<Pause className="size-5" />}
                onClick={() => act.control(m.id, 'pause')}
              >
                Pause
              </Button>
            )}
            {!over && m.state === 'paused' && (
              <Button
                variant="primary"
                size="lg"
                icon={<Play className="size-5" />}
                onClick={() => act.control(m.id, 'resume')}
              >
                Resume
              </Button>
            )}
            {!over && (m.state === 'running' || m.state === 'paused') && (
              <Button
                size="lg"
                variant="ghost"
                icon={<Square className="size-4" />}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'End the match now?',
                      body: 'The clock stops. You can still fix the score before saving.',
                      confirmLabel: 'End match',
                    })
                  )
                    void act.control(m.id, 'finish');
                }}
              >
                End
              </Button>
            )}
            {over && !closed && (
              <Button
                variant="primary"
                size="lg"
                icon={<CheckCircle2 className="size-5" />}
                onClick={() => setSaving(true)}
              >
                Save run
              </Button>
            )}
            {m.state === 'saved' && (
              <Button variant="primary" size="lg" icon={<Plus className="size-5" />} onClick={nextMatch}>
                Next match
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-4 px-3 py-4 sm:px-5">
        {m.state === 'saved' && (
          <Banner tone="success" title="Run saved">
            It's in the practice log with the points for each item. Next match keeps the same drivers and
            settings.
          </Banner>
        )}
        {over && !closed && hasEnd && (
          <Banner tone="info" title="Final count">
            Once robots and pieces stop moving, count the items on the After the match tab, then Save run. The
            TV shows the final score when you save.
          </Banner>
        )}
        {m.state === 'aborted' && (
          <Banner tone="warning" title="This match was cancelled">
            Start a new one to keep practicing.
          </Banner>
        )}
        {m.two_alliances && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted">Scoring for</span>
            <Segmented
              value={side}
              onChange={setSide}
              options={(['red', 'blue'] as Alliance[]).map((a) => ({
                value: a,
                label: `${a === 'red' ? 'Red' : 'Blue'}: ${allianceLabel(m, a)}`,
              }))}
            />
            <span className="text-[12px] text-muted">
              Remembered on this device, so two people can each score one side.
            </span>
          </div>
        )}
        <ScorePad
          rules={rules}
          counts={countsFor(m.counts, scorerSide)}
          onTap={onTap}
          period={
            over
              ? hasEnd && !closed
                ? FINAL_TAB
                : null
              : seg && view.phase !== 'ready'
                ? seg.period.id
                : null
          }
          settled={settled}
          disabled={closed}
          tone={scorerSide}
        />

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button
            size="sm"
            variant="ghost"
            icon={<Tv className="size-4" />}
            onClick={() => window.open(`${import.meta.env.BASE_URL}driver-practice/display`, '_blank')}
          >
            Open TV display
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            onClick={() => {
              if (!sound) {
                unlockAudio();
                setTimeout(() => playCue('unmute'), 400);
              }
              setSound(!sound);
            }}
          >
            {sound ? 'Sounds on here' : 'Sounds off here'}
          </Button>
          {m.state === 'ready' && (
            <Checkbox
              checked={announce}
              onChange={setAnnounce}
              label='Start with "This match begins in 3, 2, 1, GO"'
            />
          )}
          {!closed && m.state !== 'ready' && (
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCcw className="size-4" />}
              onClick={async () => {
                if (
                  await confirm({
                    title: 'Reset this match?',
                    body: 'The clock and every score go back to zero.',
                    confirmLabel: 'Reset',
                    danger: true,
                  })
                )
                  void act.control(m.id, 'reset');
              }}
            >
              Reset
            </Button>
          )}
          {!closed && (
            <Button
              size="sm"
              variant="ghost"
              icon={<X className="size-4" />}
              onClick={async () => {
                if (
                  !(await confirm({
                    title: 'Cancel this match?',
                    body: 'Nothing is saved to the practice log.',
                    confirmLabel: 'Cancel match',
                    danger: true,
                  }))
                )
                  return;
                if (await act.control(m.id, 'abort')) nav('/driver-practice/live');
              }}
            >
              Cancel match
            </Button>
          )}
          <Link to="/driver-practice" className="ml-auto text-[13px] text-muted hover:text-fg">
            Practice log
          </Link>
        </div>
      </div>
      {saving && <SaveDialog match={m} onClose={() => setSaving(false)} />}
    </div>
  );
}

function SaveDialog({ match: m, onClose }: { match: DrvMatch; onClose: () => void }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const sets = useRulesets();
  const fields = useRows<{ fields: FieldDef[] }>(['driver-practice', 'fields-row'], (q) =>
    q.from('drv_fields').select('fields').eq('id', 1),
  );
  const defs = fields.data?.[0]?.fields ?? [];
  const rules = playRules(m, sets.data);
  const s = matchScores(rules, m.counts, m.two_alliances);
  const ours = s[m.our_alliance];
  const theirs = s[m.our_alliance === 'red' ? 'blue' : 'red'];
  const [v, setV] = useState({
    driver: m.driver ? [m.driver] : [],
    operator: m.operator ? [m.operator] : [],
    notes: '',
  });
  const [metrics, setMetrics] = useState<FormValues>(emptyValues(defs));
  const [busy, setBusy] = useState(false);
  const set = sets.data?.find((x) => x.id === m.ruleset_id);
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title="Save this run"
      description={`Saved to the practice log${m.team_id ? ' for our team' : ''}. Everyone who can see Driver Practice sees it.`}
      size="lg"
      footer={
        <Button
          variant="primary"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            const { data, error } = await sb
              .from('drv_runs')
              .insert({
                team_id: m.team_id,
                date: toDateInput(new Date(m.started_at ?? m.created_at)),
                driver: v.driver[0] ?? null,
                operator: v.operator[0] ?? null,
                kind: m.kind,
                score: ours.total,
                auto_score: m.kind === 'teleop' ? null : ours.auto,
                metrics,
                notes: v.notes || null,
                match_id: m.id,
                breakdown: {
                  rules: set?.name ?? null,
                  alliance: m.our_alliance,
                  opponent: m.two_alliances
                    ? {
                        label: allianceLabel(m, m.our_alliance === 'red' ? 'blue' : 'red'),
                        total: theirs.total,
                      }
                    : null,
                  byPeriod: ours.byPeriod,
                  byElement: ours.byElement,
                  penalties: ours.penalties,
                  fromFouls: ours.fromFouls,
                },
                created_by: me.id,
              })
              .select('id')
              .single();
            if (error) {
              setBusy(false);
              return toast.error(friendlyError(error));
            }
            const up = await sb
              .from('drv_matches')
              .update({
                state: 'saved',
                run_id: data.id,
                driver: v.driver[0] ?? null,
                operator: v.operator[0] ?? null,
              })
              .eq('id', m.id);
            setBusy(false);
            if (up.error) toast.error(friendlyError(up.error));
            qc.invalidateQueries({ queryKey: ['driver-practice'] });
            onClose();
          }}
        >
          Save run
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-border p-3">
          <p className="text-[13px] text-muted">{allianceLabel(m, m.our_alliance)}</p>
          <p className="tabular text-[30px] font-bold leading-tight">{ours.total} pts</p>
          <ul className="mt-1 text-[13px]">
            {rules.periods.map((p) => (
              <li key={p.id} className="flex justify-between">
                <span>{p.name}</span>
                <span className="tabular">{ours.byPeriod[p.id] ?? 0}</span>
              </li>
            ))}
            {ours.fromFouls > 0 && (
              <li className="flex justify-between">
                <span>Fouls by the other alliance</span>
                <span className="tabular">+{ours.fromFouls}</span>
              </li>
            )}
            {ours.penalties > 0 && (
              <li className="flex justify-between text-warning">
                <span>Our fouls{rules.penaltyMode === 'opponent' ? ' (given away)' : ''}</span>
                <span className="tabular">
                  {rules.penaltyMode === 'opponent' ? ours.penalties : -ours.penalties}
                </span>
              </li>
            )}
          </ul>
          {m.two_alliances && (
            <p className="mt-2 text-[13px] text-muted">
              {allianceLabel(m, m.our_alliance === 'red' ? 'blue' : 'red')}: {theirs.total} pts
            </p>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Driver" optional>
            {() => <PersonPicker value={v.driver} onChange={(driver) => setV({ ...v, driver })} />}
          </Field>
          <Field label="Operator" optional>
            {() => <PersonPicker value={v.operator} onChange={(operator) => setV({ ...v, operator })} />}
          </Field>
        </div>
        {defs.length > 0 && <FormRenderer fields={defs} values={metrics} onChange={setMetrics} />}
        <Field label="Notes" optional>
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              maxLength={1000}
              value={v.notes}
              onChange={(e) => setV({ ...v, notes: e.target.value })}
              placeholder="What went well, what broke…"
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
