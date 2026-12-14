import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Copy,
  History,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Menu,
  RelativeTime,
  Segmented,
  Select,
  Spinner,
  toast,
  cn,
  VisibilityNote,
} from '@teamhub/ui';
import { friendlyError, ModuleHeader, useCan, usePeople, useSeason, useSupabase } from '@teamhub/sdk';
import {
  biobuzzRules,
  countdownOf,
  blankRules,
  matchScores,
  newId,
  normalize,
  problems,
  type ChoiceOption,
  type Element,
  type ElementKind,
  type Period,
  type Rules,
} from '../scoring';
import { ScorePad } from './ScorePad';
import { rulesOfSet, useRulesets, type DrvRuleset } from './live';

const KIND_LABEL: Record<ElementKind, string> = {
  counter: 'Count how many',
  toggle: 'Done or not done',
  choice: 'Pick one of several',
  penalty: 'Foul (penalty)',
};

/** Rule sets: one per game or variant. Anyone allowed (by default everyone) can create and edit them. */
export function RulesList() {
  const sb = useSupabase();
  const nav = useNavigate();
  const qc = useQueryClient();
  const season = useSeason();
  const people = usePeople();
  const canEdit = useCan('driver-practice.edit_rules');
  const sets = useRulesets();
  const [showArchived, setShowArchived] = useState(false);
  const list = (sets.data ?? []).filter((s) => showArchived || !s.archived);
  const create = async (name: string, rules: Rules) => {
    const { data, error } = await sb
      .from('drv_rulesets')
      .insert({
        name,
        season,
        periods: rules.periods,
        elements: rules.elements,
        penalty_mode: rules.penaltyMode,
      })
      .select('id')
      .single();
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['driver-practice', 'rulesets'] });
    nav(`/driver-practice/rules/${data.id}`);
  };
  return (
    <div>
      <ModuleHeader
        moduleId="driver-practice"
        title="Scoring rules"
        subtitle="Points and match timing for live scoring."
        actions={
          <>
            <Link to="/driver-practice/live" className="text-[13px] text-muted hover:text-fg">
              Score live
            </Link>
            {canEdit && (
              <Menu
                trigger={
                  <Button variant="primary" icon={<Plus className="size-4" />}>
                    New rules
                  </Button>
                }
                items={[
                  {
                    label: 'Start from BIOBUZZ (2026-27)',
                    hint: 'Point values from the Competition Manual',
                    onSelect: () => create('BIOBUZZ', biobuzzRules()),
                  },
                  {
                    label: 'Start blank',
                    hint: '30 s auto, 8 s transition, 2:00 driver-controlled',
                    onSelect: () => create('New game', blankRules()),
                  },
                ]}
              />
            )}
          </>
        }
      />
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-5 sm:px-6">
        <p className="text-[13.5px] text-muted">
          The points and match timing used by live scoring. Each new season, start a new set (or copy last
          season's) and change the points to match the game manual. Every change is kept, so a mistake is easy
          to undo.
        </p>
        <VisibilityNote>
          Everyone in the program can see the scoring rules and their history. People allowed to "Edit live
          scoring rules" (members, captains and mentors unless your admin changed it) can change them.
        </VisibilityNote>
        {sets.isLoading ? (
          <Spinner />
        ) : !list.length ? (
          <EmptyState
            icon={<ListChecks />}
            title="No scoring rules yet"
            body={
              canEdit
                ? 'Start from BIOBUZZ or from a blank game with New rules.'
                : 'Ask a captain to set them up.'
            }
          />
        ) : (
          <Card>
            <ul className="divide-y divide-border">
              {list.map((s) => {
                const r = rulesOfSet(s);
                const issues = problems(r);
                return (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold">
                        {s.name}
                        <Badge>{s.season}</Badge>
                        {s.archived && <Badge tone="neutral">Archived</Badge>}
                        {issues.length > 0 && <Badge tone="warning">Not finished</Badge>}
                      </p>
                      <p className="truncate text-[12.5px] text-muted">
                        {r.periods.map((p) => p.name).join(', ')} · {r.elements.length} items · changed{' '}
                        <RelativeTime date={s.updated_at} />
                        {s.updated_by && people.data?.get(s.updated_by)
                          ? ` by ${people.data.get(s.updated_by)!.name.split(' ')[0]}`
                          : ''}
                      </p>
                    </div>
                    {canEdit && (
                      <>
                        <IconButton label="Edit" onClick={() => nav(`/driver-practice/rules/${s.id}`)}>
                          <Pencil className="size-4" />
                        </IconButton>
                        <IconButton label="Copy" onClick={() => create(`${s.name} (copy)`, r)}>
                          <Copy className="size-4" />
                        </IconButton>
                        <IconButton
                          label={s.archived ? 'Bring back' : 'Archive'}
                          onClick={async () => {
                            const { error } = await sb
                              .from('drv_rulesets')
                              .update({ archived: !s.archived })
                              .eq('id', s.id);
                            if (error) toast.error(friendlyError(error));
                            qc.invalidateQueries({ queryKey: ['driver-practice', 'rulesets'] });
                          }}
                        >
                          {s.archived ? (
                            <ArchiveRestore className="size-4" />
                          ) : (
                            <Archive className="size-4" />
                          )}
                        </IconButton>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        {(sets.data ?? []).some((s) => s.archived) && (
          <Checkbox checked={showArchived} onChange={setShowArchived} label="Show archived rules" />
        )}
      </div>
    </div>
  );
}

/** The rule editor: name, match periods, scoring items, and a working preview of the scoring screen. */
export function RulesEditor() {
  const { id } = useParams();
  const sb = useSupabase();
  const qc = useQueryClient();
  const nav = useNavigate();
  const canEdit = useCan('driver-practice.edit_rules');
  const sets = useRulesets();
  const set = sets.data?.find((s) => s.id === id);
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<Rules | null>(null);
  const [history, setHistory] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (set && !draft) {
      setDraft(rulesOfSet(set));
      setName(set.name);
    }
  }, [set, draft]);
  if (sets.isLoading) return <Spinner />;
  if (!set)
    return (
      <EmptyState
        title="Rules not found"
        action={<Button onClick={() => nav('/driver-practice/rules')}>Back to rules</Button>}
      />
    );
  if (!draft) return <Spinner />;
  const saved = rulesOfSet(set);
  const dirty = name !== set.name || JSON.stringify(draft) !== JSON.stringify(saved);
  const issues = problems(draft);
  const save = async () => {
    setSaving(true);
    const { error } = await sb
      .from('drv_rulesets')
      .update({
        name: name.trim() || set.name,
        periods: draft.periods,
        elements: draft.elements,
        penalty_mode: draft.penaltyMode,
      })
      .eq('id', set.id);
    setSaving(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('Rules saved. New matches use them.');
    qc.invalidateQueries({ queryKey: ['driver-practice', 'rulesets'] });
    qc.invalidateQueries({ queryKey: ['driver-practice', 'history', set.id] });
  };
  return (
    <div>
      <ModuleHeader
        moduleId="driver-practice"
        title={`Rules: ${set.name}`}
        subtitle="Changes apply to new matches. Anyone on the team can edit."
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              icon={<History className="size-4" />}
              onClick={() => setHistory(true)}
            >
              Earlier versions
            </Button>
            <Link to="/driver-practice/rules" className="text-[13px] text-muted hover:text-fg">
              All rules
            </Link>
          </>
        }
      />
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {!canEdit && (
            <Banner tone="info">You can look, but you don't have permission to change scoring rules.</Banner>
          )}
          <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
            <Card className="space-y-3 p-4">
              <h3 className="text-[14px] font-semibold">1. Basics</h3>
              <Field label="Name">
                {(fid) => (
                  <Input id={fid} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
                )}
              </Field>
              <Field
                label="Foul points"
                hint="In FTC, a foul gives points to the other alliance. Practicing alone, you may want fouls to cost you instead."
              >
                {() => (
                  <Segmented
                    value={draft.penaltyMode}
                    onChange={(penaltyMode) => setDraft({ ...draft, penaltyMode })}
                    options={[
                      { value: 'opponent' as const, label: 'Go to the other alliance' },
                      { value: 'subtract' as const, label: 'Come off our score' },
                    ]}
                  />
                )}
              </Field>
            </Card>
            <PeriodsCard rules={draft} onChange={setDraft} />
            <ElementsCard rules={draft} onChange={setDraft} />
          </fieldset>
          <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface/95 p-3 shadow-md backdrop-blur">
            {issues.length > 0 ? (
              <p className="flex-1 text-[13px] text-warning">
                {issues[0]}
                {issues.length > 1 && ` (and ${issues.length - 1} more)`}
              </p>
            ) : (
              <p className="flex-1 text-[13px] text-muted">
                {dirty
                  ? 'Not saved yet. Matches already played keep the rules they started with.'
                  : 'All changes saved.'}
              </p>
            )}
            {dirty && (
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft(saved);
                  setName(set.name);
                }}
              >
                Undo changes
              </Button>
            )}
            <Button variant="primary" loading={saving} disabled={!canEdit || !dirty} onClick={save}>
              Save rules
            </Button>
          </div>
        </div>
        <Preview rules={draft} />
      </div>
      {history && (
        <HistoryDialog
          set={set}
          onClose={() => setHistory(false)}
          onRestore={(r, n) => {
            setDraft(r);
            setName(n);
            setHistory(false);
            toast.success('Loaded into the editor. Save rules to use it.');
          }}
        />
      )}
    </div>
  );
}

function PeriodsCard({ rules, onChange }: { rules: Rules; onChange: (r: Rules) => void }) {
  const set = (i: number, p: Partial<Period>) =>
    onChange({ ...rules, periods: rules.periods.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const move = (i: number, d: number) => {
    const ps = [...rules.periods];
    [ps[i], ps[i + d]] = [ps[i + d], ps[i]];
    onChange({ ...rules, periods: ps });
  };
  return (
    <Card>
      <CardHeader
        title="2. Match periods"
        subtitle="In order. Most FTC games: Autonomous 30 s, an 8 s transition, then Driver-controlled 2:00."
      />
      <div className="space-y-2 px-4 pb-4">
        {rules.periods.map((p, i) => (
          <div key={p.id} className="space-y-2 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Name" className="min-w-40 flex-1">
                {(id) => (
                  <Input
                    id={id}
                    maxLength={40}
                    value={p.name}
                    onChange={(e) => set(i, { name: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Seconds" className="w-24">
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={600}
                    value={p.seconds || ''}
                    onChange={(e) => set(i, { seconds: Number(e.target.value) })}
                  />
                )}
              </Field>
              {i < rules.periods.length - 1 && (
                <Field label="Break after (s)" className="w-28" optional>
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={60}
                      value={p.breakAfter ?? ''}
                      onChange={(e) =>
                        set(i, { breakAfter: e.target.value === '' ? undefined : Number(e.target.value) })
                      }
                    />
                  )}
                </Field>
              )}
              <div className="flex gap-1 pb-0.5">
                <IconButton label="Move up" size="sm" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton
                  label="Move down"
                  size="sm"
                  disabled={i === rules.periods.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="size-4" />
                </IconButton>
                <IconButton
                  label={`Remove ${p.name}`}
                  size="sm"
                  disabled={rules.periods.length === 1}
                  onClick={() => onChange({ ...rules, periods: rules.periods.filter((x) => x.id !== p.id) })}
                >
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Checkbox
                checked={!!p.auto}
                onChange={(auto) => set(i, { auto })}
                label="Autonomous (counts as the auto score)"
              />
              <label className="flex items-center gap-2 text-[13px]">
                Warning sound with
                <CuesInput period={p} onChange={(cues) => set(i, { cues })} />
                seconds left
              </label>
              <label className="flex items-center gap-2 text-[13px]">
                Countdown beeps for the last
                <Input
                  className="w-16"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={10}
                  aria-label={`Countdown beeps for ${p.name}`}
                  value={countdownOf(p)}
                  onChange={(e) =>
                    set(i, { countdown: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })
                  }
                />
                seconds
              </label>
            </div>
          </div>
        ))}
        <Button
          size="sm"
          icon={<Plus className="size-4" />}
          onClick={() =>
            onChange({
              ...rules,
              periods: [
                ...rules.periods,
                { id: newId('p'), name: `Period ${rules.periods.length + 1}`, seconds: 30 },
              ],
            })
          }
        >
          Add a period
        </Button>
      </div>
    </Card>
  );
}

function ElementsCard({ rules, onChange }: { rules: Rules; onChange: (r: Rules) => void }) {
  const set = (i: number, e: Partial<Element>) =>
    onChange({ ...rules, elements: rules.elements.map((x, j) => (j === i ? { ...x, ...e } : x)) });
  const move = (i: number, d: number) => {
    const es = [...rules.elements];
    [es[i], es[i + d]] = [es[i + d], es[i]];
    onChange({ ...rules, elements: es });
  };
  const add = (kind: ElementKind) => {
    const first = rules.periods[rules.periods.length - 1]?.id;
    const el: Element =
      kind === 'penalty'
        ? { id: newId('f'), label: '', kind, value: 5 }
        : kind === 'choice'
          ? {
              id: newId('c'),
              label: '',
              kind,
              period: first,
              options: [
                { id: newId('o'), label: 'None', points: 0 },
                { id: newId('o'), label: '', points: 5 },
              ],
            }
          : { id: newId('e'), label: '', kind, points: first ? { [first]: kind === 'toggle' ? 5 : 1 } : {} };
    onChange({ ...rules, elements: [...rules.elements, el] });
  };
  return (
    <Card>
      <CardHeader
        title="3. Ways to score"
        subtitle="Each thing a robot can do for points, and what it's worth in each period. Leave a period blank if it can't be scored then."
      />
      <div className="space-y-2 px-4 pb-4">
        {rules.elements.map((el, i) => (
          <div
            key={el.id}
            className={cn(
              'space-y-2 rounded-md border p-3',
              el.kind === 'penalty' ? 'border-warning/40' : 'border-border',
            )}
          >
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Name" className="min-w-40 flex-1">
                {(id) => (
                  <Input
                    id={id}
                    maxLength={50}
                    value={el.label}
                    placeholder="e.g. Pollen in a cell"
                    onChange={(e) => set(i, { label: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Kind" className="w-48">
                {(id) => (
                  <Select
                    id={id}
                    value={el.kind}
                    onChange={(e) => set(i, convert(el, e.target.value as ElementKind, rules))}
                  >
                    {(Object.keys(KIND_LABEL) as ElementKind[]).map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="flex gap-1 pb-0.5">
                <IconButton label="Move up" size="sm" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton
                  label="Move down"
                  size="sm"
                  disabled={i === rules.elements.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="size-4" />
                </IconButton>
                <IconButton
                  label={`Remove ${el.label || 'this item'}`}
                  size="sm"
                  onClick={() =>
                    onChange({ ...rules, elements: rules.elements.filter((x) => x.id !== el.id) })
                  }
                >
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
            </div>
            {(el.kind === 'counter' || el.kind === 'toggle') && (
              <div className="flex flex-wrap items-end gap-2">
                {rules.periods.map((p) => (
                  <Field key={p.id} label={`Points in ${p.name}`} className="w-36" optional>
                    {(id) => (
                      <Input
                        id={id}
                        type="number"
                        inputMode="numeric"
                        value={el.points?.[p.id] ?? ''}
                        onChange={(e) => {
                          const points = { ...(el.points ?? {}) };
                          if (e.target.value === '') delete points[p.id];
                          else points[p.id] = Number(e.target.value);
                          set(i, { points });
                        }}
                      />
                    )}
                  </Field>
                ))}
                {el.kind === 'counter' && (
                  <Field label="Most per period" className="w-32" optional>
                    {(id) => (
                      <Input
                        id={id}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={el.max ?? ''}
                        onChange={(e) =>
                          set(i, { max: e.target.value === '' ? null : Number(e.target.value) })
                        }
                      />
                    )}
                  </Field>
                )}
              </div>
            )}
            {el.kind === 'penalty' && (
              <Field label="Points per foul" className="w-36">
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={el.value ?? ''}
                    onChange={(e) => set(i, { value: Number(e.target.value) })}
                  />
                )}
              </Field>
            )}
            {el.kind === 'choice' && <ChoiceEditor el={el} rules={rules} onChange={(e) => set(i, e)} />}
            {el.kind !== 'penalty' && (
              <Field
                label="When it's counted"
                hint="Things the referees judge once everything has stopped moving (pieces left in a goal, parking) are easier to count after the period than live."
              >
                {() => (
                  <Segmented
                    value={el.when === 'end' ? 'end' : 'live'}
                    onChange={(when) => set(i, { when: when === 'end' ? 'end' : undefined })}
                    options={[
                      { value: 'live', label: 'Live, as it happens' },
                      { value: 'end', label: 'After the period ends' },
                    ]}
                  />
                )}
              </Field>
            )}
            <Field label="Hint for scorers" optional>
              {(id) => (
                <Input
                  id={id}
                  maxLength={80}
                  value={el.hint ?? ''}
                  placeholder="e.g. Fully inside the zone"
                  onChange={(e) => set(i, { hint: e.target.value || undefined })}
                />
              )}
            </Field>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => add('counter')}>
            Something to count
          </Button>
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => add('toggle')}>
            Done / not done
          </Button>
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => add('choice')}>
            Pick one (e.g. park level)
          </Button>
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => add('penalty')}>
            Foul
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** Switching an item's kind keeps what still makes sense. */
function convert(el: Element, kind: ElementKind, rules: Rules): Partial<Element> {
  if (kind === el.kind) return {};
  const last = rules.periods[rules.periods.length - 1]?.id;
  if (kind === 'penalty') return { kind, value: el.value ?? 5 };
  if (kind === 'choice')
    return {
      kind,
      period: el.period ?? last,
      options: el.options?.length
        ? el.options
        : [
            { id: newId('o'), label: 'None', points: 0 },
            { id: newId('o'), label: '', points: 5 },
          ],
    };
  return {
    kind,
    points:
      el.points && Object.keys(el.points).length
        ? el.points
        : last
          ? { [last]: kind === 'toggle' ? 5 : 1 }
          : {},
  };
}

function ChoiceEditor({
  el,
  rules,
  onChange,
}: {
  el: Element;
  rules: Rules;
  onChange: (e: Partial<Element>) => void;
}) {
  const opts = el.options ?? [];
  const setOpt = (i: number, o: Partial<ChoiceOption>) =>
    onChange({ options: opts.map((x, j) => (j === i ? { ...x, ...o } : x)) });
  return (
    <div className="space-y-2">
      <Field label="Scored in" className="w-56">
        {(id) => (
          <Select id={id} value={el.period ?? ''} onChange={(e) => onChange({ period: e.target.value })}>
            {rules.periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {opts.map((o, i) => (
        <div key={o.id} className="flex items-center gap-2">
          <Input
            aria-label="Option"
            className="flex-1"
            maxLength={30}
            placeholder="e.g. Full park"
            value={o.label}
            onChange={(e) => setOpt(i, { label: e.target.value })}
          />
          <Input
            aria-label={`Points for ${o.label || 'this option'}`}
            className="w-24"
            type="number"
            inputMode="numeric"
            value={o.points}
            onChange={(e) => setOpt(i, { points: Number(e.target.value) })}
          />
          <span className="text-[12.5px] text-muted">pts</span>
          <IconButton
            label={`Remove ${o.label || 'option'}`}
            size="sm"
            disabled={opts.length <= 1}
            onClick={() => onChange({ options: opts.filter((x) => x.id !== o.id) })}
          >
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        icon={<Plus className="size-4" />}
        onClick={() => onChange({ options: [...opts, { id: newId('o'), label: '', points: 0 }] })}
      >
        Add an option
      </Button>
    </div>
  );
}

/** Try the rules out: the same buttons scorers will see, with a running total. Nothing here is saved. */
function Preview({ rules }: { rules: Rules }) {
  const [counts, setCounts] = useState<Record<string, number | string>>({});
  const shown = useMemo(
    () => normalize({ ...rules, elements: rules.elements.filter((e) => e.label.trim()) }),
    [rules],
  );
  const s = matchScores(
    shown,
    Object.fromEntries(Object.entries(counts).map(([k, v]) => [`red|${k}`, v])),
    false,
  ).red;
  return (
    <div className="lg:sticky lg:top-4 lg:self-start">
      <Card className="p-4">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex-1">
            <h3 className="text-[14px] font-semibold">Try it</h3>
            <p className="text-[12.5px] text-muted">
              What scorers will see. Tap around to check the math; nothing is saved.
            </p>
          </div>
          <div className="rounded-md bg-red-600 px-3 py-1 text-center text-white">
            <p className="tabular text-[22px] font-bold leading-none">{s.total}</p>
            <p className="text-[11px] text-white/85">{s.auto} auto</p>
          </div>
          <IconButton label="Clear the preview" onClick={() => setCounts({})}>
            <RotateCcw className="size-4" />
          </IconButton>
        </div>
        <ScorePad
          rules={shown}
          counts={counts}
          onTap={(el, key, change) =>
            setCounts((c) => {
              const next = { ...c };
              if ('delta' in change) {
                const n = Math.max(0, (typeof c[key] === 'number' ? (c[key] as number) : 0) + change.delta);
                next[key] = el.max && el.max > 0 ? Math.min(el.max, n) : n;
              } else if (change.value == null) delete next[key];
              else next[key] = change.value;
              return next;
            })
          }
        />
      </Card>
    </div>
  );
}

interface Version {
  id: number;
  name: string;
  periods: unknown;
  elements: unknown;
  penalty_mode: string;
  changed_by: string | null;
  changed_at: string;
}

function HistoryDialog({
  set,
  onClose,
  onRestore,
}: {
  set: DrvRuleset;
  onClose: () => void;
  onRestore: (r: Rules, name: string) => void;
}) {
  const sb = useSupabase();
  const people = usePeople();
  const versions = useQuery({
    queryKey: ['driver-practice', 'history', set.id],
    queryFn: async () => {
      const { data, error } = await sb
        .from('drv_ruleset_history')
        .select('*')
        .eq('ruleset_id', set.id)
        .order('id', { ascending: false })
        .limit(50);
      if (error) throw error;
      return data as Version[];
    },
  });
  const who = (id: string | null) => (id ? (people.data?.get(id)?.name ?? 'Someone') : 'Someone');
  const total = (v: Version) => normalize(v).elements.length;
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title="Earlier versions"
      description="Every saved change keeps the version before it (the last 50). Loading one puts it in the editor; nothing changes until you save."
      size="lg"
    >
      {versions.isLoading ? (
        <Spinner />
      ) : !versions.data?.length ? (
        <p className="text-[13.5px] text-muted">
          No earlier versions yet. They appear after the first change is saved.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {versions.data.map((v) => (
            <li key={v.id} className="flex items-center gap-3 py-2 text-[13.5px]">
              <span className="flex-1">
                <span className="font-medium">{v.name}</span>
                <span className="block text-[12.5px] text-muted">
                  {who(v.changed_by)} · <RelativeTime date={v.changed_at} /> · {total(v)} items
                </span>
              </span>
              <Button
                size="sm"
                onClick={() =>
                  onRestore(
                    normalize({ periods: v.periods, elements: v.elements, penalty_mode: v.penalty_mode }),
                    v.name,
                  )
                }
              >
                Load
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

/** Warning times typed as "60, 20": kept as typed while editing, saved as numbers when the box loses focus. */
function CuesInput({ period, onChange }: { period: Period; onChange: (cues: number[]) => void }) {
  const saved = (period.cues ?? []).join(', ');
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  const commit = () => {
    const cues = [
      ...new Set(
        text
          .split(/[,\s]+/)
          .map(Number)
          .filter((n) => n > 0 && n < 600),
      ),
    ].sort((a, b) => b - a);
    onChange(cues);
    setText(cues.join(', '));
  };
  return (
    <Input
      className="w-28"
      aria-label={`Warning times for ${period.name}`}
      placeholder="e.g. 60, 20"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}
